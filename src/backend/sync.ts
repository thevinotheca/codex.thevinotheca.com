import type { SupabaseClient } from '@supabase/supabase-js'
import { CODICES, specOf, type AnyEntry } from '../entries/index.ts'

// The sync client: two operations between the local store and the provider's
// entries relation, and no more. It is not an implementation of the seam and
// nothing here appears in the seam's signatures. A pull reads tombstones,
// which the seam's own reads never return, because a deletion has to reach
// the member's other devices.
//
// Both codices travel the same way, on the one relation: a wine and a
// winemaker differ only in the fields the payload holds, which codices.ts
// names for each.
//
// The row carries id, codex, updated_at and deleted_at as columns, and the
// rest of the entry in payload. user_id is never sent: the relation defaults
// it to the session's identity. created_at is never sent and is dropped on
// read: it is assigned by the server and must never order writes.

type Payload = Record<string, unknown>

export type EntryRow = {
  id: string
  codex: string
  updated_at: string
  deleted_at: string | null
  payload: Payload
  user_id: string
  created_at: string
}

type EntryInsert = Pick<EntryRow, 'id' | 'codex' | 'updated_at' | 'deleted_at' | 'payload'>
type EntryUpdate = Pick<EntryRow, 'updated_at' | 'deleted_at' | 'payload'>
type PulledRow = Pick<EntryRow, 'id' | 'codex' | 'updated_at' | 'deleted_at' | 'payload'>

export type Database = {
  public: {
    Tables: {
      entries: {
        Row: EntryRow
        Insert: EntryInsert
        Update: EntryUpdate
        Relationships: []
      }
      // The member's own profile, read and written by profile.ts alone. The
      // deletion mark is read and never written: the database refuses an
      // update naming it, and Update does not name it.
      profiles: {
        Row: {
          user_id: string
          display_name: string | null
          location: string | null
          deletion_requested_at: string | null
          created_at: string
        }
        Insert: never
        Update: {
          display_name?: string | null
          location?: string | null
        }
        Relationships: []
      }
    }
    Views: Record<never, never>
    // The two procedures of account deletion, called by profile.ts alone,
    // each for the signed-in member's own account.
    Functions: {
      request_account_deletion: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      restore_account: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
    }
  }
}

export type Backend = SupabaseClient<Database>

// Below the Data API's ceiling of one thousand rows a request.
export const PAGE_SIZE = 500

const COLUMNS = 'id,codex,updated_at,deleted_at,payload'

// The schema version, then the fields the record's own codex carries.
function payloadKeys(codex: string): readonly string[] {
  return ['schemaVersion', ...specOf(codex).fields]
}

// The relation's check admits the two codices, and the wire carries those
// two and no other.
function wireCodex(entry: AnyEntry): string {
  if (!CODICES.includes(entry.codex)) {
    throw new Error(`Entry ${entry.id} is in codex ${entry.codex}, which is not sent`)
  }
  return entry.codex
}

// The server returns timestamps in its own notation; the local store
// compares them as ISO strings, so they come back in that notation.
function instant(value: string): string {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) throw new Error(`Not a timestamp: ${value}`)
  return new Date(ms).toISOString()
}

function toPayload(entry: AnyEntry): Payload {
  const held = entry as unknown as Record<string, unknown>
  const payload: Payload = {}
  for (const key of payloadKeys(entry.codex)) {
    if (held[key] !== undefined) payload[key] = held[key]
  }
  return payload
}

export function toInsert(entry: AnyEntry): EntryInsert {
  return {
    id: entry.id,
    codex: wireCodex(entry),
    updated_at: entry.updatedAt,
    deleted_at: entry.deletedAt ?? null,
    payload: toPayload(entry),
  }
}

export function toUpdate(entry: AnyEntry): EntryUpdate {
  wireCodex(entry)
  return {
    updated_at: entry.updatedAt,
    deleted_at: entry.deletedAt ?? null,
    payload: toPayload(entry),
  }
}

// Only named columns are read, so created_at and user_id never reach the
// entry, whatever the row carries.
export function fromRow(row: PulledRow): AnyEntry {
  const entry: Record<string, unknown> = { id: row.id, codex: row.codex }
  for (const key of payloadKeys(row.codex)) {
    const value = row.payload[key]
    if (value !== undefined && value !== null) entry[key] = value
  }
  entry.updatedAt = instant(row.updated_at)
  if (row.deleted_at !== null) entry.deletedAt = instant(row.deleted_at)
  return entry as unknown as AnyEntry
}

// The member's whole record, both codices, tombstones included, paged by
// identifier. No high-water mark is kept.
export async function pull(client: Backend): Promise<AnyEntry[]> {
  const entries: AnyEntry[] = []
  let cursor: string | undefined
  for (;;) {
    let query = client.from('entries').select(COLUMNS).in('codex', [...CODICES])
    if (cursor !== undefined) query = query.gt('id', cursor)
    const { data, error } = await query.order('id').limit(PAGE_SIZE)
    if (error) throw error
    entries.push(...data.map(fromRow))
    if (data.length < PAGE_SIZE) return entries
    cursor = data[data.length - 1].id
  }
}

export interface Pending {
  insert: readonly AnyEntry[]
  update: readonly AnyEntry[]
}

export interface Pushed {
  // Identifiers whose conditional update matched no row: the server already
  // held this write or a later one. Not an error.
  superseded: string[]
}

// Writes the given rows. A deletion is an update carrying deleted_at; nothing
// is ever deleted. Every row is mapped before any request, so an entry the
// wire refuses sends nothing at all.
//
// An update lands only on a row whose updated_at is strictly less than the
// device's, and reads back what it changed. No row is ever removed, so an
// empty read-back means the row held an equal or greater updated_at: another
// device won, or this same write landed on an earlier attempt.
export async function push(client: Backend, { insert, update }: Pending): Promise<Pushed> {
  const inserts = insert.map(toInsert)
  const updates = update.map((entry) => [entry.id, toUpdate(entry)] as const)
  const superseded: string[] = []
  if (inserts.length > 0) {
    const { error } = await client.from('entries').insert(inserts)
    if (error) throw error
  }
  for (const [id, row] of updates) {
    const { data, error } = await client
      .from('entries')
      .update(row)
      .eq('id', id)
      .lt('updated_at', row.updated_at)
      .select('id')
    if (error) throw error
    if (data.length === 0) superseded.push(id)
  }
  return { superseded }
}
