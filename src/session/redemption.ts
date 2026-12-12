// The invitation screen's states, and which one each answer of the
// redeem-invitation function selects. Kept apart from the screen that draws
// them and from the call that fetches the answer, as the sign-in screen's
// states are, so the harness can call the selection without a document or a
// network.
//
// The function answers 200 with an empty object, or a status outside 2xx
// with {"error":{"code":"…","message":"…"}}. Two answers share 409, so the
// code names the answer and the status does not. A malformed request is
// shown as an unrecognised invitation: a mistyped code is refused as
// malformed before anything is read and alike for every address, so the
// two being shown alike discloses nothing (Position 244). Every other answer,
// an answer that cannot be read and no answer at all are one state.

export type RedemptionState =
  | 'accepted'
  | 'not-recognised'
  | 'spent'
  | 'expired'
  | 'account-exists'
  | 'challenge-refused'
  | 'unavailable'

// What the call received: the status and the body as parsed, the body being
// undefined where it could not be read. No answer at all is undefined.
export interface RedemptionAnswer {
  status: number
  body: unknown
}

// The accepted state's line is drawn on the sign-in screen, above its form,
// once the screen has handed the address over.
export const REDEMPTION_MESSAGES: Record<RedemptionState, string> = {
  accepted: 'Your invitation is accepted and your account is ready. Request a sign-in code below.',
  'not-recognised': 'That code and address do not match an invitation. Check both and enter them again.',
  spent: 'That invitation has already been used. If the account is yours, sign in.',
  expired: 'That invitation has expired. Ask for a new one.',
  'account-exists': 'That address already has an account. Sign in instead.',
  'challenge-refused': 'The check did not complete. Try it again.',
  unavailable: 'Invitations cannot be reached just now. Try again in a few minutes.',
}

const BY_CODE: Record<string, RedemptionState> = {
  invitation_not_recognised: 'not-recognised',
  malformed_request: 'not-recognised',
  invitation_spent: 'spent',
  invitation_expired: 'expired',
  account_exists: 'account-exists',
  turnstile_refused: 'challenge-refused',
}

function codeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('error' in body)) return undefined
  const error = body.error
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

export function stateOfRedemption(answer: RedemptionAnswer | undefined): RedemptionState {
  if (!answer) return 'unavailable'
  if (answer.status === 200) return 'accepted'
  if (answer.status >= 200 && answer.status < 300) return 'unavailable'
  const code = codeOf(answer.body)
  return (code !== undefined && Object.hasOwn(BY_CODE, code) && BY_CODE[code]) || 'unavailable'
}
