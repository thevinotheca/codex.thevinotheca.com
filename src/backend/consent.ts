// What this browser remembers about the pre-upgrade device record: the
// database every account wrote to before each account had its own. Held
// outside the entries store and never on an entry.
//
// The claim: the one account the record is offered to, set at the first
// sign-in that finds live entries in it. No other account is ever offered
// it. A claim that cannot be stored is not made, and then nobody is offered
// the record: held in memory alone it would be forgotten at the next load,
// and the next account to sign in would claim it.
//
// The answer: each account's own, under its own key, so no account reads
// another's. Confirmed is kept. Declined is cleared when that account's
// session ends, so the question returns at its next sign-in. Browser
// storage can be absent or refuse; an answer is then held for the life of
// the page.

export type Answer = 'confirmed' | 'declined'

export interface Consent {
  // Whether the record may be offered to this account: true if the claim is
  // this account's, or was absent and is now stored as this account's.
  claim(account: string): boolean
  get(account: string): Answer | undefined
  set(account: string, answer: Answer): void
  clearDecline(account: string): void
}

const CLAIM = 'codex.preUpgrade.account'
const answerKey = (account: string) => `codex.attach:${account}`

export function storedConsent(storage: () => Storage): Consent {
  const held = new Map<string, Answer>()
  const get = (account: string): Answer | undefined => {
    try {
      const value = storage().getItem(answerKey(account))
      return value === 'confirmed' || value === 'declined' ? value : held.get(account)
    } catch {
      return held.get(account)
    }
  }
  const write = (account: string, answer: Answer | undefined) => {
    if (answer === undefined) held.delete(account)
    else held.set(account, answer)
    try {
      if (answer === undefined) storage().removeItem(answerKey(account))
      else storage().setItem(answerKey(account), answer)
    } catch {
      // Held in memory alone.
    }
  }
  return {
    claim: (account) => {
      try {
        const s = storage()
        const claimed = s.getItem(CLAIM)
        if (claimed !== null) return claimed === account
        s.setItem(CLAIM, account)
        return s.getItem(CLAIM) === account
      } catch {
        return false
      }
    },
    get,
    set: write,
    clearDecline: (account) => {
      if (get(account) === 'declined') write(account, undefined)
    },
  }
}
