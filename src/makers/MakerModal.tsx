import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { LOOKUP } from '../atlas/lookup.ts'
import { entryStore, SIGNAL_LABELS, signalsOf, type Maker } from '../entries/index.ts'
import { makerPlaceOf } from './pins.ts'

// One winemaker over the book, opened from their row: the wine panel's
// behaviour with the winemaker's contents. The name, the estate, region and
// country, the event and the date met, then each signal marked, by name;
// below them Show on the Atlas, Delete and Edit.
//
// Every way of dismissing it goes through onClose, which moves the address;
// the URL alone opens and closes the panel.

function MakerModal({ maker, unsynced, onClose, onDeleted }: {
  maker: Maker
  unsynced: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const nameId = useId()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()

  const closed = useRef(false)
  const latestOnClose = useRef(onClose)
  useEffect(() => {
    latestOnClose.current = onClose
  })
  function dismiss() {
    if (closed.current) return
    closed.current = true
    latestOnClose.current()
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) {
      dialog.showModal()
      dialog.focus()
    }
    const once = () => {
      if (closed.current || !dialog.isConnected) return
      closed.current = true
      latestOnClose.current()
    }
    const cancel = (event: Event) => {
      event.preventDefault()
      once()
    }
    dialog.addEventListener('cancel', cancel)
    dialog.addEventListener('close', once)
    return () => {
      dialog.removeEventListener('cancel', cancel)
      dialog.removeEventListener('close', once)
    }
  }, [])

  function backdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return
    const box = event.currentTarget.getBoundingClientRect()
    const inside =
      event.clientX >= box.left && event.clientX <= box.right &&
      event.clientY >= box.top && event.clientY <= box.bottom
    if (!inside) dismiss()
  }

  async function remove() {
    if (deleting) return
    setDeleting(true)
    setError(undefined)
    try {
      await entryStore.deleteEntry(maker.id)
      closed.current = true
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setDeleting(false)
    }
  }

  const signals = signalsOf(maker)
  const placed = makerPlaceOf(maker, LOOKUP) !== undefined

  return (
    <dialog ref={dialogRef} className="wine-modal" tabIndex={-1} aria-labelledby={nameId} onClick={backdrop}>
      <button className="wine-modal-close" type="button" aria-label="Close" onClick={dismiss}>
        ×
      </button>
      {confirming ? (
        <>
          <div className="popup">
            <p className="entry-confirm" id={nameId}>Delete {maker.name}?</p>
          </div>
          <div className="wine-modal-controls">
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="action-pair">
              <button
                className="action action-quiet"
                type="button"
                onClick={() => setConfirming(false)}
                disabled={deleting}
              >
                Keep
              </button>
              <button className="action" type="button" onClick={remove} disabled={deleting}>
                Delete
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="popup">
            {unsynced && <p className="entry-unsynced">Saved on this device; not yet synced.</p>}
            <h2 className="popup-producer" id={nameId}>{maker.name}</h2>
            {maker.estate && <div className="popup-wine">{maker.estate}</div>}
            {(maker.region || maker.country) && (
              <div className="popup-meta">
                {maker.region}
                {maker.region && maker.country && <span className="sep">·</span>}
                {maker.country}
              </div>
            )}
            {signals.map((s) => (
              <div key={s} className="popup-meta popup-signal">
                <span className="signal signal-on" aria-hidden="true">❧</span>
                {SIGNAL_LABELS[s]}
              </div>
            ))}
            <div className="popup-rating">
              {maker.event && <>{maker.event} · </>}met {maker.dateMet === undefined ? '—' : maker.dateMet}
            </div>
          </div>
          <div className="wine-modal-controls">
            {placed && (
              <Link className="action action-quiet wine-modal-atlas" to={`/vinitorum?atlas=${maker.id}`} replace>
                Show on the Atlas
              </Link>
            )}
            <div className="action-pair">
              <button className="action action-quiet" type="button" onClick={() => setConfirming(true)}>
                Delete
              </button>
              <Link className="action" to={`/vinitorum/${maker.id}/edit`}>Edit</Link>
            </div>
          </div>
        </>
      )}
    </dialog>
  )
}

export default MakerModal
