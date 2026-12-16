import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { onSession, type SessionState } from './auth.ts'
import { SessionContext } from './context.ts'
import { screenAt } from './gate.ts'
import Invitation from './Invitation.tsx'
import { notices, useNotices } from './notices.ts'
import SignIn from './SignIn.tsx'
import { setMarker } from './marker.ts'

// The shell: the session state, and the gate in front of every route. It
// draws nothing of its own; each screen carries its own navigation. While
// the state is not yet known it renders nothing at all.
//
// With no session the gate draws sign-in, or at /invitation the invitation
// screen. An accepted invitation's address is held here, in memory alone,
// and handed to sign-in at /; it is let go when a session arrives. Account
// deletion's line for sign-in is handed over the same way, from notices.ts,
// and the Book's notice of a restoration is let go once the member moves
// to another screen.

function Shell({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'unknown' })
  const [accepted, setAccepted] = useState<string | undefined>()
  const { signIn: notice } = useNotices()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (pathname !== '/') notices.seen()
  }, [pathname])

  useEffect(
    () =>
      onSession((next) => {
        setSession(next)
        if (next.status === 'present') setAccepted(undefined)
      }),
    [],
  )

  // The public site is told, yes or no, whether this browser is signed in.
  useEffect(() => setMarker(session.status), [session.status])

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
        <SignIn accepted={accepted} notice={notice} />
      ) : screen === 'invitation' ? (
        <Invitation onAccepted={handOver} />
      ) : screen === 'to-book' ? (
        <Navigate to="/" replace />
      ) : null}
    </SessionContext.Provider>
  )
}

export default Shell
