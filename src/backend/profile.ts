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

  // `defer` is waited on before the client is used: the provider calls back
  // while holding its session lock.
  constructor(client: Backend, storage: () => Storage, defer: () => Promise<void>) {
    this.client = client
    this.storage = storage
    this.defer = defer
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

  // The account whose session is present, or undefined for none. Called
  // from the provider's callback, which repeats itself for one session; the
  // same account again does nothing. Never rejects: a profile that cannot be
  // read leaves what the cache gave, or nothing.
  async changed(account: string | undefined): Promise<void> {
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
      const { data, error } = await this.client.from('profiles').select(COLUMNS).eq('user_id', account)
      if (error) throw error
      const row = data[0]
      if (row === undefined || this.current !== account || this.writes !== writes) return
      const member = { name: text(row.display_name), place: text(row.location) }
      this.writeCache(account, member)
      this.set({ member })
    } catch {
      // Left as the cache gave it.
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
