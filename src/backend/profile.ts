import { onMark } from '../account/deletion.ts'
import type { Backend } from './sync.ts'

// The member's own profile: the name and the place the Book's byline and
// copyright are drawn from. It is not the record and nothing here touches
// entries or their synchronisation.
//
// Read once when an account's session appears, never when a screen draws:
// the browser's cached copy first, at once and without the network, then the
// server's row, which replaces it. A reload with a live session is a session
// appearing, so an offline start draws from the cache. Written only by Save,
// one update to the member's own row: no queue and no retry. A write that
// fails is reported to the caller and changes nothing here.
//
// The cache is keyed to the account's identifier, never its address, so no
// account reads another's name. It outlives the session, for the next
// offline start of the same account.
//
// Absence has one representation, null: a cleared field is stored as null,
// as an unset one is. Whatever reads a value treats null, absent and the
// empty string alike as nothing, through isSet below and nowhere else.
//
// The read takes the account's deletion mark with the two fields, and the
// session's last sign-in comes with the account. Where a mark stands, what
// is done is deletion.ts's decision: a later sign-in restores the account,
// and the restoration is reported to `marks`; a device not signed in since
// is handed to `marks` to be signed out. A restoration that fails is tried
// again when a session next appears. An account with no mark is read as
// before and nothing more is sent for it. The mark is never written: Save
// names the two fields alone, and the update returns those two. Here too
// is the request for deletion, which reports the moment it returns.

export interface Member {
  name: string | null
  place: string | null
}

export interface ProfileState {
  // The signed-in member's profile, once the cache or the server has
  // answered; absent when neither has.
  member?: Member
}

// Whether a profile value is set: null, absent and the empty string are
// alike nothing. The one statement of that rule; the composers below and the
// Account screen's rows all ask it here.
export function isSet(value: string | null | undefined): value is string {
  return value !== undefined && value !== null && value !== ''
}

const COPYRIGHT_YEAR = 'MMXXVI'

// The byline, name · place, or the name alone without a place; nothing at
// all without a name.
export function bylineOf(member: Member | undefined): string | undefined {
  const name = member?.name
  if (!isSet(name)) return undefined
  const place = member?.place
  return isSet(place) ? `${name} · ${place}` : name
}

export function copyrightOf(member: Member | undefined): string {
  const name = member?.name
  return isSet(name) ? `© ${name} · ${COPYRIGHT_YEAR}` : `© ${COPYRIGHT_YEAR}`
}

const cacheKey = (account: string) => `codex.profile:${account}`

const COLUMNS = 'display_name,location'

// The read alone takes the mark; Save's update does not name it.
const READ = `${COLUMNS},deletion_requested_at`

// What a session with a mark leads to, beyond this module: the account
// restored, to be told on the Book; or this device to be signed out.
export interface Marks {
  restored(): void
  stale(): void
}

// A field as it is stored: trimmed, and null where nothing is left.
function stored(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export class Profile {
  private state: ProfileState = {}
  private current?: string
  // Advances with every write, so a read sent before one does not replace
  // what it wrote.
  private writes = 0
  private readonly listeners = new Set<() => void>()
  private readonly client: Backend
  private readonly storage: () => Storage
  private readonly defer: () => Promise<void>
  private readonly marks: Marks

  // `defer` is waited on before the client is used: the provider calls back
  // while holding its session lock.
  constructor(client: Backend, storage: () => Storage, defer: () => Promise<void>, marks: Marks) {
    this.client = client
    this.storage = storage
    this.defer = defer
    this.marks = marks
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getState = (): ProfileState => this.state

  private set(state: ProfileState): void {
    this.state = state
    for (const listener of this.listeners) listener()
  }

  // The account whose session is present, or undefined for none, with the
  // session's last sign-in as the provider gives it. Called from the
  // provider's callback, which repeats itself for one session; the same
  // account again does nothing. Never rejects: a profile that cannot be read
  // leaves what the cache gave, or nothing.
  async changed(account: string | undefined, lastSignIn?: string): Promise<void> {
    if (account === this.current) return
    this.current = account
    if (account === undefined) {
      this.set({})
      return
    }
    const cached = this.readCache(account)
    this.set(cached ? { member: cached } : {})
    try {
      await this.defer()
      if (this.current !== account) return
      const writes = this.writes
      const { data, error } = await this.client.from('profiles').select(READ).eq('user_id', account)
      if (error) throw error
      const row = data[0]
      if (row === undefined || this.current !== account) return
      if (this.writes === writes) {
        const member = { name: text(row.display_name), place: text(row.location) }
        this.writeCache(account, member)
        this.set({ member })
      }
      await this.settle(account, row.deletion_requested_at, lastSignIn)
    } catch {
      // Left as the cache gave it.
    }
  }

  private async settle(account: string, mark: unknown, lastSignIn: string | undefined): Promise<void> {
    switch (onMark(mark, lastSignIn)) {
      case 'restore': {
        const { data, error } = await this.client.rpc('restore_account')
        if (!error && data === true && this.current === account) this.marks.restored()
        return
      }
      case 'sign-out':
        this.marks.stale()
        return
      case 'nothing':
        return
    }
  }

  // The request for the member's own account to be deleted: the moment the
  // database returns, from which the account may be destroyed, or undefined
  // where the request failed and nothing was changed. Never rejects.
  async requestDeletion(): Promise<{ at: unknown } | undefined> {
    if (this.current === undefined) return undefined
    try {
      const { data, error } = await this.client.rpc('request_account_deletion')
      return error ? undefined : { at: data }
    } catch {
      return undefined
    }
  }

  // Save: the member's own row, read back. True only when the server holds
  // what was sent; then, and only then, the cache and the state take it.
  // An update that matched no row stored nothing and is a failure. Never
  // rejects.
  async save(name: string, place: string): Promise<boolean> {
    const account = this.current
    if (account === undefined) return false
    const update = { display_name: stored(name), location: stored(place) }
    try {
      const { data, error } = await this.client
        .from('profiles')
        .update(update)
        .eq('user_id', account)
        .select(COLUMNS)
      if (error || data.length === 0) return false
      const member = { name: text(data[0].display_name), place: text(data[0].location) }
      this.writes += 1
      this.writeCache(account, member)
      if (this.current === account) this.set({ member })
      return true
    } catch {
      return false
    }
  }

  private readCache(account: string): Member | undefined {
    try {
      const held = this.storage().getItem(cacheKey(account))
      if (held === null) return undefined
      const value = JSON.parse(held) as Record<string, unknown>
      return { name: text(value.name), place: text(value.place) }
    } catch {
      return undefined
    }
  }

  private writeCache(account: string, member: Member): void {
    try {
      this.storage().setItem(cacheKey(account), JSON.stringify(member))
    } catch {
      // Held for the page alone.
    }
  }
}
