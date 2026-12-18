import { useReducer, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { isSet } from '../backend/profile.ts'
import { profile, useProfile } from '../backend/runtime.ts'
import { entryStore } from '../entries/index.ts'
import { signOut, signOutEverywhere } from '../session/auth.ts'
import { useSession } from '../session/context.ts'
import { notices } from '../session/notices.ts'
import { dayOf, deletionDay, DELETION_MESSAGES, thirtyDaysFrom } from './deletion.ts'
import { details, SHOWING, shown } from './details.ts'
import { exportFile, exportFileName, importEntries, parseExport, type ImportResult } from './transfer.ts'

// Account: who the member is — name, place and the address signed in, shown
// as text with Edit and Sign out — then export and import of the whole record,
// and last, Delete account.
// Edit opens the name and the place in place, with Save and Cancel; what the
// block shows and what each action does are decided in details.ts. A field
// left empty clears what was set. A Save that fails is reported beside it and
// changes nothing; one that succeeds returns the block to text.
// Import writes what is new and skips every identifier the store already
// holds, deleted ones included. Signing out ends the session, and the
// shell's gate answers with the sign-in screen.
//
// Delete account asks first, the question taking the body's place as the
// panel's Delete does, with the day thirty days ahead; Cancel returns the
// screen as it was and sends nothing. Confirmed, the request is sent; one
// that fails is said in the question, and nothing has changed. One that
// succeeds hands sign-in its line, with the day the database returned,
// signs out on every device, and moves the address to the Book's,
// replacing this one, as the invitation hand-over does: sign-in is drawn at
// /, and the sign-in that follows lands on the Book, where a restoration is
// told. The move follows the sign-out, so the Book is not drawn while the
// provider is asked; the router's navigate still acts once this screen has
// gone. The device's store of entries is left as it is, for the restoration
// that a sign-in makes. Every sentence and every date is deletion.ts's.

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
  const navigate = useNavigate()
  // Back to whichever of the two books the member came from.
  const back = (useLocation().state as { from?: string } | null)?.from === '/vinitorum' ? '/vinitorum' : '/'
  const [busy, setBusy] = useState(false)
  const [block, dispatch] = useReducer(details, SHOWING)
  const [result, setResult] = useState<ImportResult>()
  const [error, setError] = useState<string>()
  // The deletion question, while it is asked: its day, and whether the last
  // request failed.
  const [deleting, setDeleting] = useState<{ day: string; failed: boolean }>()

  function askDeletion() {
    if (busy) return
    setDeleting({ day: dayOf(thirtyDaysFrom(new Date())), failed: false })
  }

  async function deleteAccount() {
    if (busy || !deleting) return
    setBusy(true)
    setDeleting({ ...deleting, failed: false })
    const sent = new Date()
    const answer = await profile.requestDeletion()
    if (!answer) {
      setDeleting((asked) => asked && { ...asked, failed: true })
      setBusy(false)
      return
    }
    notices.leaving(DELETION_MESSAGES.requested(dayOf(deletionDay(answer.at, sent))))
    await signOutEverywhere()
    navigate('/', { replace: true })
  }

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
        <Link className="back" to={back}>‹ The Book</Link>
        <h1 className="screen-title">Account</h1>
      </header>

      {deleting ? (
        <>
          <p className="entry-confirm">{DELETION_MESSAGES.confirm(deleting.day)}</p>
          <nav className="screen-actions">
            {deleting.failed && <p className="form-error" role="alert">{DELETION_MESSAGES['not-sent']}</p>}
            <div className="action-pair">
              <button
                className="action action-quiet"
                type="button"
                onClick={() => setDeleting(undefined)}
                disabled={busy}
              >
                Cancel
              </button>
              <button className="action" type="button" onClick={deleteAccount} disabled={busy}>
                Delete account
              </button>
            </div>
          </nav>
        </>
      ) : (
        <>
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
            <button className="action action-quiet account-delete" type="button" onClick={askDeletion} disabled={busy}>
              Delete account
            </button>
          </nav>
        </>
      )}
    </main>
  )
}

export default Account
