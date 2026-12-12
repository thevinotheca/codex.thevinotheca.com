import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { redeemInvitation } from './auth.ts'
import Challenge, { type Check } from './Challenge.tsx'
import { REDEMPTION_MESSAGES, type RedemptionState } from './redemption.ts'

// The invitation screen: an address and the code an invitation carries,
// redeemed in one request that waits on the widget's token, as sign-in's
// request does. Each request spends its token, and the widget is remounted
// for the next. On acceptance the screen hands the address to sign-in, in
// memory alone, and requests no sign-in code itself.
//
// The screen reads nothing from its own address. The code is read from the
// field on submission and goes to the call and nowhere else: not into an
// address, not into storage, not onto the console. The field asks the
// browser to keep no history of it.

function Invitation({ onAccepted }: { onAccepted: (address: string) => void }) {
  const [state, setState] = useState<RedemptionState | undefined>()
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<Check>({ kind: 'pending' })
  const [round, setRound] = useState(0)

  function retry() {
    setCheck({ kind: 'pending' })
    setRound((r) => r + 1)
  }

  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || check.kind !== 'passed') return
    const form = new FormData(event.currentTarget)
    const address = String(form.get('address') ?? '')
    const code = String(form.get('code') ?? '').replace(/\s/g, '')
    setBusy(true)
    const next = await redeemInvitation(code, address, check.token)
    if (next === 'accepted') {
      onAccepted(address)
      return
    }
    retry()
    setState(next)
    setBusy(false)
  }

  return (
    <main className="screen">
      <header className="screen-header">
        <a className="back" href="https://thevinotheca.com/chronicle/">‹ The Library</a>
        <h1 className="screen-title">Invitation</h1>
      </header>

      <form className="entry-form" onSubmit={redeem}>
        <div className="form-required">
          <label className="field">
            <span className="field-label">Email address</span>
            <input name="address" type="email" autoComplete="email" required />
          </label>
          <label className="field">
            <span className="field-label">Invitation code</span>
            <input
              name="code"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              required
            />
          </label>
          <Challenge key={round} onCheck={setCheck} />
        </div>

        <div aria-live="polite">
          {state && <p className="book-line">{REDEMPTION_MESSAGES[state]}</p>}
          {check.kind === 'failed' && state !== 'challenge-refused' && <p className="book-line">{REDEMPTION_MESSAGES['challenge-refused']}</p>}
        </div>

        <ul className="screen-links">
          <li><Link to="/">Already have an account? Sign in.</Link></li>
        </ul>

        <nav className="screen-actions">
          {check.kind === 'failed' && (
            <button className="action" type="button" onClick={retry} disabled={busy}>Try again</button>
          )}
          <button className="action" type="submit" disabled={busy || check.kind !== 'passed'}>Redeem</button>
        </nav>
      </form>
    </main>
  )
}

export default Invitation
