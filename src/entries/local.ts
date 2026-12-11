import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb'
import {
  SCHEMA_VERSION,
  validateFields,
  type Codex,
  type DistinctField,
  type Entry,
  type EntryDraft,
  type EntryPatch,
} from './entry.ts'
import type { EntryPage, EntryStore, Page } from './store.ts'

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
    value: Entry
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

const PATCHABLE = [
  'producer',
  'wine',
  'vintage',
  'rating',
  'grape',
  'colour',
  'country',
  'region',
  'dateTasted',
  'latitude',
  'longitude',
] as const

function isLive(entry: Entry | undefined): entry is Entry {
  return entry !== undefined && entry.deletedAt === undefined
}

// The updatedAt for a local write over an existing record: the clock, unless
// the clock is not past the record's, and then the record's advanced by a
// millisecond. The comparison is strict on both sides, so two writes to one
// entry under one timestamp would leave the second unsent. A floor, not a
// counter. Only local writes take it; records from the server keep theirs.
function stamp(existing: Entry): string {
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
      await cursor.update(record as unknown as Entry)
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

  async listEntries(codex: Codex, { limit, cursor }: Page): Promise<EntryPage> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error('limit must be a positive integer')
    }
    const db = await this.open()
    const range = IDBKeyRange.bound(
      [codex, cursor ?? ''],
      [codex, []],
      cursor !== undefined,
    )
    const entries: Entry[] = []
    let more = false
    let c = await db.transaction('entries').store.index('codex').openCursor(range)
    while (c) {
      if (isLive(c.value)) {
        if (entries.length === limit) {
          more = true
          break
        }
        entries.push(c.value)
      }
      c = await c.continue()
    }
    return { entries, nextCursor: more ? entries[entries.length - 1].id : undefined }
  }

  async getEntry(id: string): Promise<Entry | undefined> {
    const entry = await (await this.open()).get('entries', id)
    return isLive(entry) ? entry : undefined
  }

  async createEntry(codex: Codex, draft: EntryDraft): Promise<Entry> {
    validateFields(draft)
    const entry: Entry = {
      ...draft,
      codex,
      schemaVersion: this.schemaVersion,
      updatedAt: new Date().toISOString(),
    }
    await (await this.open()).add('entries', entry)
    return entry
  }

  async updateEntry(id: string, patch: EntryPatch): Promise<Entry> {
    const tx = (await this.open()).transaction('entries', 'readwrite')
    const existing = await tx.store.get(id)
    // Never held is not a member's situation and keeps an internal message.
    // Deleted, here or elsewhere, means the member's edit is about to be
    // lost, and they are told so.
    if (existing === undefined) throw new Error(`No entry ${id}`)
    if (!isLive(existing)) throw new Error('This wine is no longer in your book.')
    const entry: Entry = { ...existing }
    for (const key of PATCHABLE) {
      if (key in patch) Object.assign(entry, { [key]: patch[key] })
    }
    validateFields(entry)
    entry.updatedAt = stamp(existing)
    await tx.store.put(entry)
    await tx.done
    return entry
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

  async exportEntries(): Promise<Entry[]> {
    return (await (await this.open()).getAll('entries')).filter(isLive)
  }

  async listDistinct(field: DistinctField): Promise<string[]> {
    const values = new Set<string>()
    for (const entry of await this.exportEntries()) {
      const value = entry[field]
      if (value) values.add(value)
    }
    return [...values].sort((a, b) => a.localeCompare(b))
  }

  // What follows is not the seam and no screen reaches it: the EntryStore
  // interface does not carry it. It is for the synchroniser, which has to
  // read tombstones off the device and write records under the updatedAt
  // another device gave them, and for the offer of the pre-upgrade record,
  // which copies that record in and asks which identifiers are held.

  // Every record in the codex, tombstones included.
  async readRecords(codex: Codex): Promise<Entry[]> {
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
  async applyRecords(records: readonly Entry[]): Promise<string[]> {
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
