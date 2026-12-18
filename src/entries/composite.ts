import type { AnyEntry } from './codices.ts'
import type { Codex, DistinctField, Entry } from './entry.ts'
import type { LocalEntryStore } from './local.ts'
import type { DraftOf, EntryPage, EntryStore, Page, PatchOf } from './store.ts'

// The seam as the screens are given it: every method is the local store's,
// unchanged, and each write, once it has landed on the device, tells whoever
// is listening that a synchronisation is due. The write never waits on that,
// and nothing the listener does can fail it.
//
// The device's own records, tombstones included, are reached through
// `device`, which the EntryStore interface does not carry.

export class CompositeEntryStore implements EntryStore {
  private readonly listeners = new Set<() => void>()
  readonly device: LocalEntryStore

  constructor(device: LocalEntryStore) {
    this.device = device
  }

  // Called after every write through the seam. Returns the unsubscribe.
  onWrite(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private written(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // A listener cannot undo a write that has landed.
      }
    }
  }

  listEntries<E extends AnyEntry = Entry>(codex: Codex, page: Page): Promise<EntryPage<E>> {
    return this.device.listEntries<E>(codex, page)
  }

  getEntry<E extends AnyEntry = Entry>(id: string): Promise<E | undefined> {
    return this.device.getEntry<E>(id)
  }

  async createEntry<E extends AnyEntry = Entry>(codex: Codex, draft: DraftOf<E>): Promise<E> {
    const entry = await this.device.createEntry<E>(codex, draft)
    this.written()
    return entry
  }

  async updateEntry<E extends AnyEntry = Entry>(id: string, patch: PatchOf<E>): Promise<E> {
    const entry = await this.device.updateEntry<E>(id, patch)
    this.written()
    return entry
  }

  async deleteEntry(id: string): Promise<void> {
    await this.device.deleteEntry(id)
    this.written()
  }

  exportEntries(): Promise<AnyEntry[]> {
    return this.device.exportEntries()
  }

  listDistinct(codex: Codex, field: DistinctField): Promise<string[]> {
    return this.device.listDistinct(codex, field)
  }
}
