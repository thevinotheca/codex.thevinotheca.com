import { SIGNAL_LABELS, SIGNALS, type Maker } from '../entries/index.ts'

// The three signals of one entry, always three marks in the one order: a
// fleuron where the signal is on, a faint point where it is not. They are
// named to a reader who cannot see them.
function Signals({ maker }: { maker: Maker }) {
  const on = SIGNALS.filter((s) => maker[s] === true)
  return (
    <span
      className="row-signals"
      role="img"
      aria-label={on.length ? on.map((s) => SIGNAL_LABELS[s]).join(', ') : 'No signals'}
    >
      {SIGNALS.map((s) => (
        <span key={s} className={maker[s] === true ? 'signal signal-on' : 'signal'} aria-hidden="true">
          {maker[s] === true ? '❧' : '·'}
        </span>
      ))}
    </span>
  )
}

export default Signals
