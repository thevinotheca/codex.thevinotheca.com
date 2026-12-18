import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb'
import { specOf, type AnyEntry } from './codices.ts'
import { SCHEMA_VERSION, type Codex, type DistinctField, type Entry } from './entry.ts'
import type { DraftOf, EntryPage, EntryStore, Page, PatchOf } from './store.ts'

// The local implementation of the seam: IndexedDB through idb.
//
// The database version is the schema version. Opening at a higher version
// migrates every record in place, keyed to the schemaVersion the record
// carries. Deletion sets a tombstone; nothing is purged.
//
// The geocoding cache is created here as its own store, beside the entries
// and outside the seam: no owner, no synchronisation, no tombstones.

// A migration takes a record at version n to version n + 1.
export type Migration = (record: Record<string, unknown>) => Record<string, unknown>
export type Migrations = Record<number, Migration>

// Version 1 is the first schema; nothing precedes it.
export const MIGRATIONS: Migrations = {}

interface CodexDB extends DBSchema {
  entries: {
    key: string
    value: AnyEntry
    indexes: { codex: [string, string] }
  }
  geocode: {
    key: IDBValidKey
    value: unknown
  }
}

export interface LocalStoreOptions {
  name?: string
  schemaVersion?: number
  migrations?: Migrations
}

function isLive<E extends AnyEntry>(entry: E | undefined): entry is E {
  return entry !== undefined && entry.deletedAt === undefined
}

// The updatedAt for a local write over an existing record: the clock, unless
// the clock is not past the record's, and then the record's advanced by a
// millisecond. The comparison is strict on both sides, so two writes to one
// entry under one timestamp would leave the second unsent. A floor, not a
// counter. Only local writes take it; records from the server keep theirs.
function stamp(existing: AnyEntry): string {
  return new Date(Math.max(Date.now(), Date.parse(existing.updatedAt) + 1)).toISOString()
}

async function migrate(
  tx: IDBPTransaction<CodexDB, StoreNames<CodexDB>[], 'versionchange'>,
  target: number,
  migrations: Migrations,
) {
  let cursor = await tx.objectStore('entries').openCursor()
  while (cursor) {
    let record = cursor.value as unknown as Record<string, unknown>
    let version = record.schemaVersion as number
    if (version < target) {
      while (version < target) {
        const step = migrations[version]
        if (!step) throw new Error(`No migration from schema version ${version}`)
        record = step(record)
        version += 1
        record.schemaVersion = version
      }
      await cursor.update(record as unknown as AnyEntry)
    }
    cursor = await cursor.continue()
  }
}

export class LocalEntryStore implements EntryStore {
  private name: string
  private readonly schemaVersion: number
  private readonly migrations: Migrations
  private db?: Promise<IDBPDatabase<CodexDB>>

  constructor(options: LocalStoreOptions = {}) {
    this.name = options.name ?? 'codex'
    this.schemaVersion = options.schemaVersion ?? SCHEMA_VERSION
    this.migrations = options.migrations ?? MIGRATIONS
    for (let v = 1; v < this.schemaVersion; v++) {
      if (!this.migrations[v]) throw new Error(`No migration from schema version ${v}`)
    }
  }

  private open(): Promise<IDBPDatabase<CodexDB>> {
    if (this.db) return this.db
    const { schemaVersion, migrations } = this
    const opening: Promise<IDBPDatabase<CodexDB>> = openDB<CodexDB>(this.name, schemaVersion, {
      async upgrade(db, _oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains('entries')) {
          const entries = db.createObjectStore('entries', { keyPath: 'id' })
          entries.createIndex('codex', ['codex', 'id'])
        }
        if (!db.objectStoreNames.contains('geocode')) {
          db.createObjectStore('geocode')
        }
        // A failed migration aborts the upgrade, leaving the old version intact.
        await migrate(tx, schemaVersion, migrations).catch(() => tx.abort())
      },
      // Another connection wants this database upgraded or deleted. This
      // handle closes, and only this one: the store may have been pointed at
      // another database since it was opened.
      blocking: () => {
        if (this.db === opening) this.db = undefined
        void opening.then((db) => db.close())
      },
    })
    this.db = opening
    return opening
  }

  async close(): Promise<void> {
    const db = this.db
    this.db = undefined
    if (db) (await db).close()
  }

  // Points the store at another database, by name; what the name stands for
  // is decided elsewhere. The name and the handle change together, at once,
  // so no read begun after this call can reach the database it left. The
  // handle it left is closed once it has opened. Returns whether the
  // database changed.
  useDatabase(name: string): boolean {
    if (name === this.name) return false
    const left = this.db
    this.db = undefined
    this.name = name
    if (left) void left.then((db) => db.close(), () => undefined)
    return true
  }

  async listEntries<E extends AnyEntry = Entry>(codex: Codex, { limit, cursor }: Page): Promise<EntryPage<E>> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error('limit must be a positive integer')
    }
    const db = await this.open()
    const range = IDBKeyRange.bound(
      [codex, cursor ?? ''],
      [codex, []],
      cursor !== undefined,
    )
    const entries: E[] = []
    let more = false
    let c = await db.transaction('entries').store.index('codex').openCursor(range)
    while (c) {
      if (isLive(c.value)) {
        if (entries.length === limit) {
          more = true
          break
        }
        entries.push(c.value as E)
      }
      c = await c.continue()
    }
    return { entries, nextCursor: more ? entries[entries.length - 1].id : undefined }
  }

  async getEntry<E extends AnyEntry = Entry>(id: string): Promise<E | undefined> {
    const entry = await (await this.open()).get('entries', id)
    return isLive(entry) ? (entry as E) : undefined
  }

  // Checked as the codex it is written under requires.
  async createEntry<E extends AnyEntry = Entry>(codex: Codex, draft: DraftOf<E>): Promise<E> {
    specOf(codex).validate(draft)
    const entry = {
      ...draft,
      codex,
      schemaVersion: this.schemaVersion,
      updatedAt: new Date().toISOString(),
    } as unknown as AnyEntry
    await (await this.open()).add('entries', entry)
    return entry as E
  }

  // Patched and checked as the codex the record was written under requires:
  // a field that codex does not carry is not written, whatever the patch
  // names.
  async updateEntry<E extends AnyEntry = Entry>(id: string, patch: PatchOf<E>): Promise<E> {
    const tx = (await this.open()).transaction('entries', 'readwrite')
    const existing = await tx.store.get(id)
    // Never held is not a member's situation and keeps an internal message.
    // Deleted, here or elsewhere, means the member's edit is about to be
    // lost, and they are told so.
    if (existing === undefined) throw new Error(`No entry ${id}`)
    const spec = specOf(existing.codex)
    if (!isLive(existing)) throw new Error(spec.gone)
    const entry: AnyEntry = { ...existing }
    const changes = patch as Record<string, unknown>
    for (const key of spec.fields) {
      if (key in changes) Object.assign(entry, { [key]: changes[key] })
    }
    spec.validate(entry)
    entry.updatedAt = stamp(existing)
    await tx.store.put(entry)
    await tx.done
    return entry as E
  }

  async deleteEntry(id: string): Promise<void> {
    const tx = (await this.open()).transaction('entries', 'readwrite')
    const existing = await tx.store.get(id)
    // Never held is not a member's situation and keeps an internal message.
    // Already deleted is what the member asked for: nothing is written, and
    // neither updatedAt nor the tombstone moves. Restoring is not offered.
    if (existing === undefined) throw new Error(`No entry ${id}`)
    if (!isLive(existing)) return
    // The tombstone advances updatedAt, so it wins last-write-wins against
    // an earlier edit made elsewhere.
    const now = stamp(existing)
    await tx.store.put({ ...existing, deletedAt: now, updatedAt: now })
    await tx.done
  }

  async exportEntries(): Promise<AnyEntry[]> {
    return (await (await this.open()).getAll('entries')).filter(isLive)
  }

  // Within the one codex named: a value recorded in the other is never
  // offered.
  async listDistinct(codex: Codex, field: DistinctField): Promise<string[]> {
    const values = new Set<string>()
    for (const entry of await this.readRecords(codex)) {
      if (!isLive(entry)) continue
      const value = (entry as unknown as Record<string, unknown>)[field]
      if (typeof value === 'string' && value) values.add(value)
    }
    return [...values].sort((a, b) => a.localeCompare(b))
  }

  // What follows is not the seam and no screen reaches it: the EntryStore
  // interface does not carry it. It is for the synchroniser, which has to
  // read tombstones off the device and write records under the updatedAt
  // another device gave them, and for the offer of the pre-upgrade record,
  // which copies that record in and asks which identifiers are held.

  // Every record in the codex, tombstones included.
  async readRecords(codex: Codex): Promise<AnyEntry[]> {
    const range = IDBKeyRange.bound([codex, ''], [codex, []])
    return (await this.open()).getAllFromIndex('entries', 'codex', range)
  }

  // The identifier of every record in the codex, tombstones included.
  async readIds(codex: Codex): Promise<string[]> {
    const range = IDBKeyRange.bound([codex, ''], [codex, []])
    return (await this.open()).getAllKeysFromIndex('entries', 'codex', range)
  }

  // Writes each record whose updatedAt is strictly greater than the one the
  // device holds, or that the device does not hold. The comparison is made
  // inside the write, so an edit made since the record was pulled is kept.
  // Returns the identifiers written.
  async applyRecords(records: readonly AnyEntry[]): Promise<string[]> {
    if (records.length === 0) return []
    const tx = (await this.open()).transaction('entries', 'readwrite')
    const written: string[] = []
    for (const record of records) {
      const held = await tx.store.get(record.id)
      if (held === undefined || Date.parse(record.updatedAt) > Date.parse(held.updatedAt)) {
        await tx.store.put(record)
        written.push(record.id)
      }
    }
    await tx.done
    return written
  }
}
