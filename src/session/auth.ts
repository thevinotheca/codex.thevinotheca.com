import { backend } from '../backend/client.ts'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { stateOfRedemption, type RedemptionState } from './redemption.ts'
import {
  stateOfRequest,
  stateOfSession,
  stateOfVerification,
  type SessionState,
  type SignInState,
} from './states.ts'

// Every call the application makes to the provider's sign-in, and the one
// that redeems an invitation, in one place.
// The request carries no parameter restricting the code to an existing user:
// registration is refused by the provider's own setting alone. It carries no
// redirect target either: what the mail holds is a code, not a link, and
// which of the two it holds is the provider's template's to decide. It
// carries the widget's token, which the provider checks when its own
// bot-mitigation setting is on and ignores when it is off.

export type { SessionState }

export function onSession(listener: (state: SessionState) => void): () => void {
  const { data } = backend.auth.onAuthStateChange((_event, session) => {
    listener(stateOfSession(session))
  })
  return () => data.subscription.unsubscribe()
}

export async function requestCode(email: string, captchaToken: string): Promise<SignInState> {
  try {
    const { error } = await backend.auth.signInWithOtp({ email, options: { captchaToken } })
    return stateOfRequest(error)
  } catch {
    return 'unavailable'
  }
}

// A verified code establishes the session through the client, which tells
// the listener above; nothing here acts on success.
export async function verifyCode(email: string, token: string): Promise<SignInState | undefined> {
  try {
    const { error } = await backend.auth.verifyOtp({ email, token, type: 'email' })
    return stateOfVerification(error)
  } catch {
    return 'unavailable'
  }
}

// Redeeming an invitation creates the account and no session; signing in
// follows as for any member. The client returns an answer outside 2xx as an
// error holding the unread response, whose body carries the code that names
// the answer. A relay fault, a failed fetch and a success whose body does
// not parse are no answer from the function. Nothing here logs the code.
export async function redeemInvitation(code: string, address: string, token: string): Promise<RedemptionState> {
  try {
    const { error, response } = await backend.functions.invoke('redeem-invitation', {
      body: { code, address, token },
    })
    if (!error) return stateOfRedemption(response ? { status: response.status, body: undefined } : undefined)
    if (!(error instanceof FunctionsHttpError)) return stateOfRedemption(undefined)
    const answer: Response = error.context
    const body: unknown = await answer.json().catch(() => undefined)
    return stateOfRedemption({ status: answer.status, body })
  } catch {
    return 'unavailable'
  }
}

// Sign out ends the session on this device only. The client removes it
// before asking the provider to revoke it, so this never waits on the
// network; signing out everywhere would be a different control.
export async function signOut(): Promise<void> {
  await backend.auth.signOut({ scope: 'local' })
}
