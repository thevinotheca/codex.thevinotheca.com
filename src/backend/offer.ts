import { deleteDB } from 'idb'
import { CODEX, type AnyEntry, type Codex } from '../entries/index.ts'
import { LocalEntryStore } from '../entries/local.ts'
import type { Consent } from './consent.ts'

// The offer of the pre-upgrade device record to the account it belongs to.
//
// Before each account had its own database, every entry written on this
// browser went into one, whichever account wrote it: it is that account's
// device record, not an unclaimed one. It is offered once, to the first
// account to sign in that finds live entries in it that its own database
// does not hold, and to no other account ever (the claim, in consent.ts).
// Accepted, it is copied into the account's database, tombstones included,
// and deleted. Declined, it stays, and the same account is asked again at
// its next sign-in. Where it holds no live entry the account's database
// lacks, it is deleted and nothing is asked.
//
// That record was written before the winemakers' book existed, so it holds
// wines alone and is read as wines alone.
//
// This is not part of synchronisation and asks nothing of it beyond a run
// after the copy, which the seam's write listener would not otherwise start.

export interface OfferState {
  // Set while the account's answer is awaited: the live entries found that
  // the account's database does not hold.
  question?: { count: number }
}

// The account's database, as the store pointed at it reaches it.
export interface Target {
  // The identifier of every record it holds, tombstones included.
  readIds(codex: Codex): Promise<string[]>
  applyRecords(records: readonly AnyEntry[]): Promise<string[]>
}

export class Offer {
  private state: OfferState = {}
  // The account whose session is current, and the one being asked.
  private current?: string
  private asked?: string
  private readonly listeners = new Set<() => void>()
  private readonly target: Target
  private readonly consent: Consent
  private readonly preUpgrade: string
  private readonly requestSync: () => void

  constructor(target: Target, consent: Consent, preUpgrade: string, requestSync: () => void) {
    this.target = target
    this.consent = consent
    this.preUpgrade = preUpgrade
    this.requestSync = requestSync
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getState = (): OfferState => this.state

  private set(state: OfferState): void {
    this.state = state
    for (const listener of this.listeners) listener()
  }

  // At sign-in, once the store is pointed at the account's database. Never
  // rejects: an offer that cannot be made is not made.
  async consider(account: string): Promise<void> {
    this.current = account
    try {
      if (this.consent.get(account) !== undefined) return
      const records = await this.read()
      if (records === undefined) return
      const held = new Set(await this.target.readIds(CODEX))
      if (this.current !== account) return
      const count = records.filter((e) => e.deletedAt === undefined && !held.has(e.id)).length
      if (count === 0) {
        await deleteDB(this.preUpgrade)
        return
      }
      if (!this.consent.claim(account)) return
      if (this.current !== account) return
      this.asked = account
      this.set({ question: { count } })
    } catch {
      // Asked again at the next sign-in.
    }
  }

  // At the end of the account's session, before the store leaves its
  // database. A decline lasts until here.
  ended(account: string): void {
    if (this.current === account) this.current = undefined
    if (this.asked === account) {
      this.asked = undefined
      this.set({})
    }
    this.consent.clearDecline(account)
  }

  async accept(): Promise<void> {
    const account = this.asked
    if (account === undefined) return
    const records = (await this.read()) ?? []
    // The store is pointed elsewhere only after ended(), which clears this;
    // checked and written in one step, so the copy lands in this account's
    // database or nowhere.
    if (this.asked !== account) return
    await this.target.applyRecords(records)
    this.consent.set(account, 'confirmed')
    this.asked = undefined
    this.set({})
    this.requestSync()
    await deleteDB(this.preUpgrade)
  }

  decline(): void {
    const account = this.asked
    if (account === undefined) return
    this.consent.set(account, 'declined')
    this.asked = undefined
    this.set({})
  }

  // Every record in the pre-upgrade database, tombstones included, or
  // undefined where there is no such database; it is not created by asking.
  private async read(): Promise<AnyEntry[] | undefined> {
    if (typeof indexedDB.databases === 'function') {
      const names = await indexedDB.databases()
      if (!names.some((d) => d.name === this.preUpgrade)) return undefined
    }
    const store = new LocalEntryStore({ name: this.preUpgrade })
    try {
      return await store.readRecords(CODEX)
    } finally {
      await store.close()
    }
  }
}
