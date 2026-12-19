import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { requestCode, verifyCode } from './auth.ts'
import Challenge, { type Check } from './Challenge.tsx'
import { INVITATION_PATH } from './gate.ts'
import { REDEMPTION_MESSAGES } from './redemption.ts'
import { SIGN_IN_MESSAGES, type SignInState } from './states.ts'

// The sign-in screen, in two steps: an address and a request for a code;
// then the code, typed here, in the browser that will hold the record. What
// follows either step never discloses whether the address has an account.
// The code's format is guarded loosely: its length is not relied upon, and
// the provider alone decides whether it is valid.
//
// The request waits on the widget's token. A widget that yields none says so
// here and offers another attempt; that failure happens before any request,
// is the same for every address, and so is told apart from the provider's
// outcomes without disclosing anything. Each request spends its token, and
// the widget is remounted for the next.
//
// An address handed over by the invitation screen, on acceptance, fills the
// field, with a line above the form saying the account is ready. It is held
// in memory alone, and no code is requested for it.
//
// A line from account deletion, handed over by the shell when a request or
// a mark has ended the session, stands in the same place, held in memory
// alone as the address is.

const CHALLENGE_FAILED = 'The check before sending a code did not complete. Try it again.'

function SignIn({ accepted, notice }: { accepted?: string; notice?: string }) {
  const [email, setEmail] = useState(accepted ?? '')
  const [step, setStep] = useState<'address' | 'code'>('address')
  const [state, setState] = useState<SignInState | undefined>()
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<Check>({ kind: 'pending' })
  const [round, setRound] = useState(0)

  function retry() {
    setCheck({ kind: 'pending' })
    setRound((r) => r + 1)
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || check.kind !== 'passed') return
    const address = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    setEmail(address)
    setBusy(true)
    const next = await requestCode(address, check.token)
    retry()
    setState(next)
    if (next === 'requested') setStep('code')
    setBusy(false)
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const token = String(new FormData(event.currentTarget).get('code') ?? '').replace(/\s/g, '')
    if (!token) return
    setBusy(true)
    setState(await verifyCode(email, token))
    setBusy(false)
  }

  function back() {
    setState(undefined)
    setStep('address')
  }

  const message = (
    <div aria-live="polite">
      {state && <p className="book-line">{SIGN_IN_MESSAGES[state]}</p>}
    </div>
  )

  return (
    <main className="screen">
      <header className="screen-header">
        <a className="back" href="https://thevinotheca.com/chronicle/">‹ The Library</a>
        <h1 className="screen-title">Sign in</h1>
      </header>

      <p className="book-line">
        The Book is a private record, open by invitation. A code is sent to an address that has
        been given one. An address that has not been given one receives nothing, and this
        screen says the same either way — that is deliberate, and not a fault.
      </p>

      {step === 'address' && accepted !== undefined && (
        <p className="book-line">{REDEMPTION_MESSAGES.accepted}</p>
      )}

      {step === 'address' && notice !== undefined && <p className="book-line">{notice}</p>}

      {step === 'address' ? (
        <form className="entry-form" onSubmit={send}>
          <div className="form-required">
            <label className="field">
              <span className="field-label">Email address</span>
              <input name="email" type="email" autoComplete="email" defaultValue={email} required />
            </label>
            <Challenge key={round} onCheck={setCheck} />
          </div>

          {message}
          <div aria-live="polite">
            {check.kind === 'failed' && <p className="book-line">{CHALLENGE_FAILED}</p>}
          </div>

          <ul className="screen-links">
            <li><Link to={INVITATION_PATH}>Have an invitation code? Enter it here.</Link></li>
          </ul>

          <nav className="screen-actions">
            {check.kind === 'failed' && (
              <button className="action" type="button" onClick={retry} disabled={busy}>Try again</button>
            )}
            <button className="action" type="submit" disabled={busy || check.kind !== 'passed'}>Send code</button>
          </nav>
        </form>
      ) : (
        <form className="entry-form" onSubmit={verify}>
          <div className="form-required">
            <p className="book-line">{email}</p>
            <ul className="screen-links">
              <li><button type="button" onClick={back} disabled={busy}>Use a different address</button></li>
            </ul>
            <label className="field">
              <span className="field-label">Code</span>
              <input
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoCapitalize="off"
                spellCheck={false}
                required
              />
            </label>
          </div>

          {message}

          <nav className="screen-actions">
            <button className="action" type="submit" disabled={busy}>Sign in</button>
          </nav>
        </form>
      )}
    </main>
  )
}

export default SignIn
