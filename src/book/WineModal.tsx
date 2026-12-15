import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { LOOKUP } from '../atlas/lookup.ts'
import { placeOf } from '../atlas/pins.ts'
import { entryStore, type Entry } from '../entries/index.ts'
import { COLOUR_LABELS, colourOf, type Colour } from '../reference/grapes.ts'

// One wine over the Book, opened from its row: the Atlas popup's contents in
// a native dialog, and below them Show on the Atlas, Delete and Edit. Its
// markup is its own; it shares the popup's rules and not its HTML string.
//
// Region and country stand together with their separator, either alone
// without it, the line gone when neither is recorded. The grape's dot takes
// the row's colours, the page beneath it being the Book's. A stored colour
// other than the grape's own has a line of its own, the one case in which
// it says something the grape line does not. Show on the Atlas is drawn
// only for a wine the Atlas can place.
//
// Delete asks in the panel, naming the wine, the question taking the body's
// place. Every way of dismissing it, the close control, Escape and the
// backdrop alike, goes through onClose, which moves the address; the URL
// alone opens and closes the panel.

function Name({ entry }: { entry: Entry }) {
  return <>{entry.producer} <em>{entry.wine}</em> {entry.vintage}</>
}

function WineModal({ entry, unsynced, onClose, onDeleted }: {
  entry: Entry
  unsynced: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const nameId = useId()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()

  // The panel closes once, whichever way is taken first.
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

  // Opened as it mounts and gone when it unmounts; Escape asks the address
  // to move rather than closing the panel itself, and a close the browser
  // makes regardless, while the panel is still on the page, is taken as the
  // same request. The panel itself takes the focus on opening, so that the
  // close control is reached by Tab rather than landed on.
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

  // A tap on the backdrop reaches the dialog itself, outside its box.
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
      await entryStore.deleteEntry(entry.id)
      closed.current = true
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setDeleting(false)
    }
  }

  const grapeColour = entry.grape ? colourOf(entry.grape) : undefined
  const colourLine = entry.colour && entry.colour !== grapeColour
    ? COLOUR_LABELS[entry.colour as Colour] ?? entry.colour
    : undefined
  const placed = placeOf(entry, LOOKUP) !== undefined

  return (
    <dialog ref={dialogRef} className="wine-modal" tabIndex={-1} aria-labelledby={nameId} onClick={backdrop}>
      <button className="wine-modal-close" type="button" aria-label="Close" onClick={dismiss}>
        ×
      </button>
      {confirming ? (
        <>
          <div className="popup">
            <p className="entry-confirm" id={nameId}>Delete <Name entry={entry} />?</p>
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
            <h2 className="popup-producer" id={nameId}>{entry.producer}</h2>
            <div className="popup-wine">{entry.wine} · {entry.vintage}</div>
            {(entry.region || entry.country) && (
              <div className="popup-meta">
                {entry.region}
                {entry.region && entry.country && <span className="sep">·</span>}
                {entry.country}
              </div>
            )}
            {entry.grape && (
              <div className="popup-meta">
                <span className={`dot row-dot row-dot-${grapeColour ?? 'none'}`} aria-hidden="true" />
                {entry.grape}
              </div>
            )}
            {colourLine && <div className="popup-meta">{colourLine}</div>}
            <div className="popup-rating">
              <strong>{entry.rating.toFixed(1)}</strong> · tasted {entry.dateTasted === undefined ? '—' : entry.dateTasted}
            </div>
          </div>
          <div className="wine-modal-controls">
            {placed && (
              <Link className="action action-quiet wine-modal-atlas" to={`/?atlas=${entry.id}`} replace>
                Show on the Atlas
              </Link>
            )}
            <div className="action-pair">
              <button className="action action-quiet" type="button" onClick={() => setConfirming(true)}>
                Delete
              </button>
              <Link className="action" to={`/entries/${entry.id}/edit`}>Edit</Link>
            </div>
          </div>
        </>
      )}
    </dialog>
  )
}

export default WineModal
