import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { onSession, type SessionState } from './auth.ts'
import { SessionContext } from './context.ts'
import { screenAt } from './gate.ts'
import Invitation from './Invitation.tsx'
import SignIn from './SignIn.tsx'

// The shell: the session state, and the gate in front of every route. It
// draws nothing of its own; each screen carries its own navigation. While
// the state is not yet known it renders nothing at all.
//
// With no session the gate draws sign-in, or at /invitation the invitation
// screen. An accepted invitation's address is held here, in memory alone,
// and handed to sign-in at /; it is let go when a session arrives.

function Shell({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'unknown' })
  const [accepted, setAccepted] = useState<string | undefined>()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  useEffect(
    () =>
      onSession((next) => {
        setSession(next)
        if (next.status === 'present') setAccepted(undefined)
      }),
    [],
  )

  function handOver(address: string) {
    setAccepted(address)
    navigate('/', { replace: true })
  }

  const screen = screenAt(session.status, pathname)
  return (
    <SessionContext.Provider value={session}>
      {screen === 'through' ? (
        children
      ) : screen === 'sign-in' ? (
        <SignIn accepted={accepted} />
      ) : screen === 'invitation' ? (
        <Invitation onAccepted={handOver} />
      ) : screen === 'to-book' ? (
        <Navigate to="/" replace />
      ) : null}
    </SessionContext.Provider>
  )
}

export default Shell
