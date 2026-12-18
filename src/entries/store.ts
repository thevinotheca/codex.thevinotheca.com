import type { AnyEntry } from './codices.ts'
import type { Codex, DistinctField, Entry, EntryDraft, EntryPatch } from './entry.ts'
import type { Maker, MakerDraft, MakerPatch } from './maker.ts'

// The seam. Every screen reaches entries through this interface and nothing
// else. Every method is async, whatever the implementation behind it. There
// is no owner parameter: the local store has one user, and the server will
// derive the owner from the session. No filter crosses the seam; filtering
// runs in memory.
//
// A record is a wine's unless the caller names the winemaker's, and the
// draft and the patch are then the winemaker's too. The codex a record was
// written under decides how it is checked, whatever the caller names.

export interface Page {
  limit: number
  cursor?: string
}

export interface EntryPage<E extends AnyEntry = Entry> {
  entries: E[]
  nextCursor?: string
}

export type DraftOf<E extends AnyEntry> = E extends Maker ? MakerDraft : EntryDraft
export type PatchOf<E extends AnyEntry> = E extends Maker ? MakerPatch : EntryPatch

export interface EntryStore {
  listEntries<E extends AnyEntry = Entry>(codex: Codex, page: Page): Promise<EntryPage<E>>
  getEntry<E extends AnyEntry = Entry>(id: string): Promise<E | undefined>
  createEntry<E extends AnyEntry = Entry>(codex: Codex, draft: DraftOf<E>): Promise<E>
  updateEntry<E extends AnyEntry = Entry>(id: string, patch: PatchOf<E>): Promise<E>
  deleteEntry(id: string): Promise<void>
  // Every live record, of both codices: the member's whole record.
  exportEntries(): Promise<AnyEntry[]>
  // The distinct values of one field within one codex.
  listDistinct(codex: Codex, field: DistinctField): Promise<string[]>
}
