// Account deletion's decisions, apart from the screens that draw them and
// from the client that sends them, as details.ts keeps the Account block's
// and redemption.ts the invitation screen's: nothing here touches React or
// the network.
//
// The database holds the rule, and this agrees with it: a deletion request
// is withdrawn by a sign-in later than it. A session that appears while a
// mark stands is therefore of one of two kinds. Signed in after the mark, it
// is the member come back, and the account is restored. Not signed in since,
// it is a device left signed in from before the request, and it is signed
// out. A sign-in at the very instant of the mark is not later than it.
// Anything absent or unreadable decides nothing: an account is neither
// restored nor signed out on a value this cannot read.

export type MarkAction = 'restore' | 'sign-out' | 'nothing'

// A timestamp as the database and the provider write it, ISO 8601 with up
// to nine fractional digits, as microseconds since the epoch. The database
// keeps microseconds; the provider's answer to a sign-in can carry
// nanoseconds. Both are compared to the microsecond, what the database
// holds: digits beyond the sixth are dropped, so a sign-in that differs from
// the mark only there is not later than it. A JavaScript date keeps
// milliseconds alone, and two instants within one millisecond are still
// two. Undefined for anything else, ten digits or more included.
function microseconds(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(value)
  if (!parts) return undefined
  const [, whole, fraction = '', zone] = parts
  const seconds = Date.parse(`${whole}${zone === 'Z' || zone.length > 3 ? zone : `${zone}:00`}`)
  if (Number.isNaN(seconds)) return undefined
  return seconds * 1000 + Number(fraction.slice(0, 6).padEnd(6, '0'))
}

// What to do with a session, given the account's mark and the session's last
// sign-in, each as read.
export function onMark(mark: unknown, lastSignIn: unknown): MarkAction {
  const marked = microseconds(mark)
  if (marked === undefined) return 'nothing'
  const signedIn = microseconds(lastSignIn)
  if (signedIn === undefined) return 'nothing'
  return signedIn > marked ? 'restore' : 'sign-out'
}

// The calendar day thirty days after a moment's own day, where it falls.
export function thirtyDaysFrom(moment: Date): Date {
  return new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + 30)
}

// The day the account may be destroyed after, from what the request
// returned; where that cannot be read, thirty days from the moment it was
// sent, which is what the database counts from.
export function deletionDay(returned: unknown, sent: Date): Date {
  const at = typeof returned === 'string' ? Date.parse(returned) : NaN
  return Number.isNaN(at) ? thirtyDaysFrom(sent) : new Date(at)
}

// A day as the member reads one: in their own locale, unless one is named,
// with the month as a word.
export function dayOf(moment: Date, locale?: string): string {
  return moment.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
}

// Every sentence of account deletion, written here once.
export const DELETION_MESSAGES = {
  // The confirmation on Account, in place of the screen's body.
  confirm: (day: string) =>
    `Your account and every wine in it will be destroyed after ${day}. Until then, signing in restores everything. You can export your record first, from this screen.`,
  // The confirmation's own line when the request fails.
  'not-sent': 'The request could not be sent, and nothing has changed. Try again in a few minutes.',
  // On sign-in, after the request.
  requested: (day: string) =>
    `Your account is set to be deleted after ${day}. Signing in before then restores it.`,
  // On sign-in, after a device signed in from before the request is signed out.
  stale: 'This account is set to be deleted. Signing in restores it.',
  // On the Book, once, after a sign-in has restored the account.
  restored: 'Your account was set to be deleted. Signing in has restored it, and nothing was lost.',
}
