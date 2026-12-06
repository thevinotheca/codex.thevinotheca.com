// Which database the device's store holds for which account, and the order
// in which a session's coming and going is acted on.
//
// Each account has its own database, so no account reads another's record
// and no synchronisation pushes another's identifiers. The database every
// account shared before that keeps its name, so nothing is migrated: it is
// the pre-upgrade device record, offered once to the account it belongs to
// (offer.ts).
//
// Keyed on the account's identifier, never its address, which a member can
// change.

export const PRE_UPGRADE = 'codex'

export function accountDatabase(account: string): string {
  return `codex-${account}`
}

export interface Store {
  useDatabase(name: string): boolean
}

export interface Sync {
  sessionChanged(present: boolean): Promise<void>
  deviceChanged(): void
}

export interface Offering {
  consider(account: string): Promise<void>
  ended(account: string): void
}

export class Accounts {
  private current?: string
  private pending = 0
  private queue: Promise<void> = Promise.resolve()
  private readonly store: Store
  private readonly sync: Sync
  private readonly offer: Offering
  private readonly defer: () => Promise<void>
  private readonly preUpgrade: string

  // `defer` is waited on before anything but the store's re-pointing: the
  // provider calls back while holding its session lock, and the
  // synchronisation must not use the client until it has let go.
  constructor(store: Store, sync: Sync, offer: Offering, defer: () => Promise<void>, preUpgrade = PRE_UPGRADE) {
    this.store = store
    this.sync = sync
    this.offer = offer
    this.defer = defer
    this.preUpgrade = preUpgrade
  }

  // The account whose session is present, or undefined for none. Called
  // from the provider's callback. Resolves when this change and every one
  // before it has been acted on.
  //
  // A sign-in with nothing before it still under way points the store at
  // the account's database here, at once, before the screens can have heard
  // of the session and read the store. Otherwise each change waits for the
  // one before it, and a session ending waits for the synchronisation it
  // was running, so no run ever writes into a database it did not start in.
  // Either way the synchroniser's revision advances whenever the database
  // changes, so a screen that read the store before the change reads it
  // again.
  changed(account: string | undefined): Promise<void> {
    if (account === this.current) return this.queue
    const previous = this.current
    this.current = account
    const pointed = account !== undefined && previous === undefined && this.pending === 0
    if (pointed) this.point(accountDatabase(account))
    this.pending += 1
    this.queue = this.queue
      .then(() => this.transition(previous, account, pointed))
      .catch(() => undefined)
      .finally(() => {
        this.pending -= 1
      })
    return this.queue
  }

  private point(name: string): void {
    if (this.store.useDatabase(name)) this.sync.deviceChanged()
  }

  private async transition(previous: string | undefined, account: string | undefined, pointed: boolean) {
    await this.defer()
    if (previous !== undefined) {
      await this.sync.sessionChanged(false)
      this.offer.ended(previous)
      this.point(this.preUpgrade)
    }
    if (account !== undefined) {
      if (!pointed) this.point(accountDatabase(account))
      await Promise.all([this.sync.sessionChanged(true), this.offer.consider(account)])
    }
  }
}
