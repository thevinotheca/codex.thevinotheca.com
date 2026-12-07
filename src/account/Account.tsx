import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Member } from '../backend/profile.ts'
import { profile, useProfile } from '../backend/runtime.ts'
import { entryStore } from '../entries/index.ts'
import { signOut } from '../session/auth.ts'
import { useSession } from '../session/context.ts'
import { exportFile, exportFileName, importEntries, parseExport, type ImportResult } from './transfer.ts'

// Account: the member's name and place for the Book's byline, the address
// signed in and Sign out, then export and import of the whole record.
// Account deletion is not drawn. Import writes what is new and skips every
// identifier the store already holds, deleted ones included. Signing out
// ends the session, and the shell's gate answers with the sign-in screen.

// The name and the place, and Save. A field left empty clears what was set.
// Drawn afresh whenever the stored profile changes, so the fields show what
// the server last answered. A Save that fails is reported here, beside it,
// and changes nothing.
function ProfileForm({ member, busy, setBusy }: {
  member?: Member
  busy: boolean
  setBusy: (busy: boolean) => void
}) {
  const [name, setName] = useState(member?.name ?? '')
  const [place, setPlace] = useState(member?.place ?? '')
  const [error, setError] = useState<string>()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(undefined)
    const saved = await profile.save(name, place)
    setBusy(false)
    if (!saved) setError('Not saved. Nothing was changed; try again.')
  }

  return (
    <form className="form-required" onSubmit={save}>
      <label className="field">
        <span className="field-label">Name</span>
        <input
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          autoCapitalize="words"
        />
      </label>
      <label className="field">
        <span className="field-label">Place</span>
        <input
          name="place"
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          autoComplete="off"
          autoCapitalize="words"
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="action" type="submit" disabled={busy}>Save</button>
    </form>
  )
}

function Account() {
  const { email } = useSession()
  const { member } = useProfile()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult>()
  const [error, setError] = useState<string>()

  function leave() {
    if (busy) return
    setBusy(true)
    void signOut()
  }

  async function exportRecord() {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      const url = URL.createObjectURL(await exportFile(entryStore))
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName()
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function importRecord(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file || busy) return
    setBusy(true)
    setError(undefined)
    setResult(undefined)
    try {
      setResult(await importEntries(entryStore, parseExport(await file.text())))
    } catch (e) {
      setError(e instanceof SyntaxError ? 'The file could not be read.' : e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="screen">
      <header className="screen-header">
        <Link className="back" to="/">‹ The Book</Link>
        <h1 className="screen-title">Account</h1>
      </header>

      <ProfileForm
        key={`${member?.name ?? ''}\n${member?.place ?? ''}`}
        member={member}
        busy={busy}
        setBusy={setBusy}
      />

      <dl className="transfer-result">
        <div className="transfer-count account-address">
          <dt>Signed in as</dt>
          <dd>{email}</dd>
        </div>
      </dl>

      <ul className="screen-links">
        <li>
          <button type="button" onClick={leave} disabled={busy}>Sign out</button>
        </li>
      </ul>

      {result && (
        <dl className="transfer-result" aria-live="polite">
          <div className="transfer-count">
            <dt>Written</dt>
            <dd>{result.written}</dd>
          </div>
          <div className="transfer-count">
            <dt>Skipped, already held</dt>
            <dd>{result.skipped}</dd>
          </div>
          {result.refused > 0 && (
            <div className="transfer-count">
              <dt>Refused</dt>
              <dd>{result.refused}</dd>
            </div>
          )}
        </dl>
      )}

      <nav className="screen-actions">
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="action-pair">
          <label className={`action action-quiet${busy ? ' action-busy' : ''}`}>
            Import
            <input
              className="transfer-file"
              type="file"
              accept=".json,application/json"
              onChange={importRecord}
              disabled={busy}
            />
          </label>
          <button className="action" type="button" onClick={exportRecord} disabled={busy}>
            Export
          </button>
        </div>
      </nav>
    </main>
  )
}

export default Account
