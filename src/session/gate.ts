// The gate's decision, apart from the routing. The client restores a stored
// session asynchronously, so a state not yet known is held rather than
// treated as absent: deciding early would show the sign-in screen to a
// signed-in member for a moment on every load.

export type SessionStatus = 'unknown' | 'absent' | 'present'

export type GateDecision = 'hold' | 'sign-in' | 'through'

export function decide(status: SessionStatus): GateDecision {
  switch (status) {
    case 'unknown':
      return 'hold'
    case 'absent':
      return 'sign-in'
    case 'present':
      return 'through'
  }
}

// The invitation screen is the one address the gate itself serves. With no
// session, /invitation draws it and every other address draws sign-in; with
// a session, /invitation goes to the Book, replacing itself. The router
// tolerates a trailing slash, and so does this.

export const INVITATION_PATH = '/invitation'

export type GateScreen = 'hold' | 'sign-in' | 'invitation' | 'through' | 'to-book'

export function screenAt(status: SessionStatus, path: string): GateScreen {
  const invitation = path === INVITATION_PATH || path === `${INVITATION_PATH}/`
  const decision = decide(status)
  if (decision === 'sign-in') return invitation ? 'invitation' : 'sign-in'
  if (decision === 'through') return invitation ? 'to-book' : 'through'
  return 'hold'
}
