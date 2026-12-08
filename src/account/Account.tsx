import { useReducer, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import { isSet } from '../backend/profile.ts'
import { profile, useProfile } from '../backend/runtime.ts'
import { entryStore } from '../entries/index.ts'
import { signOut } from '../session/auth.ts'
import { useSession } from '../session/context.ts'
import { details, SHOWING, shown } from './details.ts'
import { exportFile, exportFileName, importEntries, parseExport, type ImportResult } from './transfer.ts'

// Account: who the member is — name, place and the address signed in, shown
// as text with Edit and Sign out — then export and import of the whole record.
// Edit opens the name and the place in place, with Save and Cancel; what the
// block shows and what each action does are decided in details.ts. A field
// left empty clears what was set. A Save that fails is reported beside it and
// changes nothing; one that succeeds returns the block to text.
// Account deletion is not drawn. Import writes what is new and skips every
// identifier the store already holds, deleted ones included. Signing out
// ends the session, and the shell's gate answers with the sign-in screen.

// A row for the name or the place. An unset value, by profile.ts's isSet, is
// shown quietly as Not set, so a member can see the row is there to fill.
function Detail({ term, value }: { term: string; value: string | null | undefined }) {
  return (
    <div className="transfer-count account-detail">
      <dt>{term}</dt>
      <dd className={isSet(value) ? undefined : 'account-detail-unset'}>{shown(value)}</dd>
    </div>
  )
}

function Account() {
  const { email } = useSession()
  const { member } = useProfile()
  const [busy, setBusy] = useState(false)
  const [block, dispatch] = useReducer(details, SHOWING)
  const [result, setResult] = useState<ImportResult>()
  const [error, setError] = useState<string>()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !block.editing) return
    setBusy(true)
    dispatch({ type: 'saving' })
    const saved = await profile.save(block.name, block.place)
    setBusy(false)
    dispatch({ type: saved ? 'saved' : 'failed' })
  }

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

      {block.editing && (
        <form className="form-required" onSubmit={save}>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              name="name"
              value={block.name}
              onChange={(e) => dispatch({ type: 'change', field: 'name', value: e.target.value })}
              autoComplete="name"
              autoCapitalize="words"
            />
          </label>
          <label className="field">
            <span className="field-label">Place</span>
            <input
              name="place"
              value={block.place}
              onChange={(e) => dispatch({ type: 'change', field: 'place', value: e.target.value })}
              autoComplete="off"
              autoCapitalize="words"
            />
          </label>
          {block.error && <p className="form-error" role="alert">{block.error}</p>}
          <div className="action-pair">
            <button
              className="action action-quiet"
              type="button"
              onClick={() => dispatch({ type: 'cancel' })}
              disabled={busy}
            >
              Cancel
            </button>
            <button className="action" type="submit" disabled={busy}>Save</button>
          </div>
        </form>
      )}

      <dl className="transfer-result">
        {!block.editing && (
          <>
            <Detail term="Name" value={member?.name} />
            <Detail term="Place" value={member?.place} />
          </>
        )}
        <div className="transfer-count account-detail">
          <dt>Signed in as</dt>
          <dd>{email}</dd>
        </div>
      </dl>

      <ul className="screen-links">
        {!block.editing && (
          <li>
            <button type="button" onClick={() => dispatch({ type: 'edit', member })} disabled={busy}>
              Edit
            </button>
          </li>
        )}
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
