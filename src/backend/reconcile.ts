import { CODICES, type AnyEntry, type Codex } from '../entries/index.ts'
import { pull, push, type Backend, type Pending } from './sync.ts'

// The reconciler: one synchronisation is a pull of the whole record, wines
// and winemakers together, a
// comparison with what the device holds, the server's later records written
// onto the device, and the device's later records pushed. Nothing marks an
// entry as pending; pending is what the comparison finds. Last write wins on
// the device's updatedAt, strictly: greater wins, equal leaves the existing
// record alone, on either side. Tombstones travel as ordinary records.
//
// The device's database holds one account's record and no other's, so every
// synchronisation pushes: there is nothing to ask first.

export interface Device {
  readRecords(codex: Codex): Promise<AnyEntry[]>
  applyRecords(records: readonly AnyEntry[]): Promise<string[]>
}

// Every record the device holds, of both codices, tombstones included.
async function held(device: Device): Promise<AnyEntry[]> {
  return (await Promise.all(CODICES.map((codex) => device.readRecords(codex)))).flat()
}

export interface Plan extends Pending {
  // The server's records to write onto the device.
  apply: AnyEntry[]
}

function later(a: AnyEntry, b: AnyEntry): boolean {
  return Date.parse(a.updatedAt) > Date.parse(b.updatedAt)
}

export function plan(local: readonly AnyEntry[], remote: readonly AnyEntry[]): Plan {
  const held = new Map(remote.map((e) => [e.id, e]))
  const mine = new Map(local.map((e) => [e.id, e]))
  return {
    apply: remote.filter((r) => {
      const l = mine.get(r.id)
      return l === undefined || later(r, l)
    }),
    insert: local.filter((l) => !held.has(l.id)),
    update: local.filter((l) => {
      const r = held.get(l.id)
      return r !== undefined && later(l, r)
    }),
  }
}

export type Phase = 'idle' | 'syncing' | 'failed'

export interface SyncState {
  phase: Phase
  // Entries the device holds that the server does not, or holds earlier.
  // Absent until a pull has succeeded in this session: without one there is
  // nothing to compare against.
  pending?: ReadonlySet<string>
  // Advances whenever the server's records are written onto the device, and
  // whenever the device's store is pointed at another database.
  revision: number
}

export class Synchroniser {
  private session = false
  private running?: Promise<void>
  private again = false
  // The server's updatedAt for each identifier, as last read or written.
  private remote?: Map<string, string>
  private state: SyncState = { phase: 'idle', revision: 0 }
  private readonly listeners = new Set<() => void>()
  private readonly client: Backend
  private readonly device: Device

  constructor(client: Backend, device: Device) {
    this.client = client
    this.device = device
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getState = (): SyncState => this.state

  private set(change: Partial<SyncState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }

  // A session appearing starts a synchronisation. One ending lets the
  // synchronisation already running finish, starts no other, and forgets
  // what was read; it resolves only once nothing is running, so the device's
  // store can then be pointed elsewhere without a run writing into it.
  async sessionChanged(present: boolean): Promise<void> {
    if (!present) {
      this.session = false
      await this.running
      this.remote = undefined
      this.set({ phase: 'idle', pending: undefined })
      return
    }
    if (this.session) return
    this.session = true
    return this.request()
  }

  // The device's store has been pointed at another database: whatever was
  // read from the one it left is stale.
  deviceChanged(): void {
    this.set({ revision: this.state.revision + 1 })
  }

  // Runs a synchronisation, or one more after the one running. Never rejects.
  request(): Promise<void> {
    if (!this.session) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.loop().finally(() => {
      this.running = undefined
    })
    return this.running
  }

  private async loop(): Promise<void> {
    do {
      this.again = false
      await this.once()
    } while (this.again && this.session)
  }

  private snapshot(records: readonly AnyEntry[]): void {
    this.remote = new Map(records.map((e) => [e.id, e.updatedAt]))
  }

  private applied(ids: readonly string[]): void {
    if (ids.length > 0) this.set({ revision: this.state.revision + 1 })
  }

  private async once(): Promise<void> {
    this.set({ phase: 'syncing' })
    try {
      const remote = await pull(this.client)
      this.snapshot(remote)
      const local = await held(this.device)
      const work = plan(local, remote)
      this.applied(await this.device.applyRecords(work.apply))

      const { superseded } = await push(this.client, work)
      for (const e of [...work.insert, ...work.update]) {
        if (!superseded.includes(e.id)) this.remote?.set(e.id, e.updatedAt)
      }
      // The server already held this write or a later one; take what it
      // holds, which the strict comparison keeps from an equal record.
      if (superseded.length > 0) {
        const after = await pull(this.client)
        this.snapshot(after)
        this.applied(await this.device.applyRecords(after))
      }
      this.set({ phase: 'idle', pending: await this.pendingNow() })
    } catch {
      let pending = this.state.pending
      try {
        pending = await this.pendingNow()
      } catch {
        // Keep the last comparison.
      }
      this.set({ phase: 'failed', pending })
    }
  }

  private async pendingNow(): Promise<ReadonlySet<string> | undefined> {
    const remote = this.remote
    if (remote === undefined) return undefined
    const pending = new Set<string>()
    for (const e of await held(this.device)) {
      const held = remote.get(e.id)
      if (held === undefined || Date.parse(e.updatedAt) > Date.parse(held)) pending.add(e.id)
    }
    return pending
  }
}
