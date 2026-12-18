import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import AtlasMap, { type Mark } from '../atlas/AtlasMap.tsx'
import { LOOKUP } from '../atlas/lookup.ts'
import { SIGNAL_LABELS, signalsOf, type Maker } from '../entries/index.ts'
import {
  ANY_SIGNAL,
  isMakerFiltered,
  makerCountsOf,
  NO_SIGNAL,
  signalCountsOf,
  type MakerFilters,
} from './filter.ts'
import { makerAtlasOf, makerUnplacedLine, type MakerPin } from './pins.ts'

// The winemakers' atlas, a section of their book's page: a panel of chips
// beside the map above 1100, the map above the panel below it, as the
// wines' atlas is laid out. The chips and the book's own panel are one
// choice, so the map draws the winemakers the list shows.
//
// Every pin is the same size and the same colour, whatever signals the
// entry carries: the map marks a meeting and never a rank.

const RADIUS = 8

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// The popup: the name, the estate, region and country, each signal marked,
// then the event and the date met. A pin always has a region.
function popupOf({ maker: m }: MakerPin): string {
  const place =
    escape(m.region ?? '') + (m.country === undefined ? '' : `<span class="sep">·</span>${escape(m.country)}`)
  const signals = signalsOf(m)
    .map((s) => `<div class="popup-meta popup-signal"><span class="signal signal-on">❧</span>${SIGNAL_LABELS[s]}</div>`)
    .join('')
  return (
    '<div class="popup">' +
    `<div class="popup-producer">${escape(m.name)}</div>` +
    (m.estate === undefined ? '' : `<div class="popup-wine">${escape(m.estate)}</div>`) +
    `<div class="popup-meta">${place}</div>` +
    signals +
    `<div class="popup-rating">${m.event === undefined ? '' : `${escape(m.event)} · `}met ${
      m.dateMet === undefined ? '—' : escape(m.dateMet)
    }</div>` +
    '</div>'
  )
}

function Chip({ active, onClick, count, children }: {
  active: boolean
  onClick: () => void
  count: number
  children: string
}) {
  return (
    <button className="chip" type="button" aria-pressed={active} onClick={onClick}>
      {children}
      <span className="chip-count">{count}</span>
    </button>
  )
}

// What is filtered: the count against the whole, then each filter in force.
function summaryOf(f: MakerFilters, showing: number, total: number): string {
  const parts: string[] = []
  if (f.search.trim()) parts.push(`“${f.search.trim()}”`)
  if (f.country) parts.push(f.country)
  if (f.region) parts.push(f.region)
  if (f.event) parts.push(f.event)
  if (f.signal === ANY_SIGNAL) parts.push('any signal')
  else if (f.signal === NO_SIGNAL) parts.push('no signals')
  else if (f.signal) parts.push(SIGNAL_LABELS[f.signal as keyof typeof SIGNAL_LABELS])
  return [`${showing} of ${total}`, ...parts].join(' · ')
}

function MakerAtlasSection({ makers, shown, filters, setFilters, clear, focus, call, fit }: {
  makers: Maker[]
  shown: Maker[]
  filters: MakerFilters
  setFilters: (f: MakerFilters) => void
  clear: () => void
  // The address's ?atlas= value: a winemaker's id, empty for the section
  // alone, null where the address does not name the atlas.
  focus: string | null
  call: string | null
  fit: number
}) {
  const sectionRef = useRef<HTMLElement>(null)
  const [whole, setWhole] = useState(0)
  const atlas = useMemo(() => makerAtlasOf(makers, LOOKUP), [makers])
  const marks = useMemo<Mark[]>(
    () =>
      atlas.pins.map((pin) => ({
        id: pin.maker.id,
        lat: pin.lat,
        lng: pin.lng,
        radius: RADIUS,
        className: 'pin pin-red',
        popup: popupOf(pin),
      })),
    [atlas],
  )
  const shownIds = useMemo(() => new Set(shown.map((m) => m.id)), [shown])
  const countries = useMemo(() => makerCountsOf(makers.map((m) => m.country)), [makers])
  const signals = useMemo(() => signalCountsOf(makers), [makers])

  const placedShown = atlas.pins.filter((p) => shownIds.has(p.maker.id))
  const line = makerUnplacedLine({
    makers: shown.length,
    pins: placedShown,
    unplaced: shown.length - placedShown.length,
  })

  useEffect(() => {
    if (focus === null) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sectionRef.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
  }, [focus, call])

  // A chip names one value, as the book's select does; pressed again, it
  // lets it go.
  const flip = (field: 'country' | 'signal') => (value: string) =>
    setFilters({ ...filters, [field]: filters[field] === value ? '' : value })
  const escapeKey = (e: KeyboardEvent) => e.key === 'Escape' && clear()

  return (
    <section className="section" id="atlas" ref={sectionRef}>
      <div className="section-head">
        <h2>The <em>atlas</em></h2>
        <div className="section-sub">— each encounter, plotted on the map</div>
      </div>
      <div className="explore">
        <aside className="atlas-panel" onKeyDown={escapeKey}>
          {isMakerFiltered(filters) && (
            <div className="reset-bar">
              <span role="status">{summaryOf(filters, shown.length, makers.length)}</span>
              <button className="reset-bar-button" type="button" onClick={clear}>Reset</button>
            </div>
          )}
          <div className="atlas-filter">
            <label className="atlas-filter-label" htmlFor="maker-atlas-search">Search</label>
            <input
              id="maker-atlas-search"
              className="atlas-search"
              type="search"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="Name, estate, region…"
              autoComplete="off"
              autoCapitalize="off"
              enterKeyHint="search"
            />
          </div>
          {countries.length > 0 && (
            <div className="atlas-filter" role="group" aria-label="Country">
              <div className="atlas-filter-label">Country</div>
              <div className="chip-grid">
                {countries.map(([value, count]) => (
                  <Chip key={value} active={filters.country === value} onClick={() => flip('country')(value)} count={count}>
                    {value}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          <div className="atlas-filter" role="group" aria-label="Signals">
            <div className="atlas-filter-label">Signals</div>
            <div className="chip-grid">
              {signals.map(([signal, count]) => (
                <Chip key={signal} active={filters.signal === signal} onClick={() => flip('signal')(signal)} count={count}>
                  {SIGNAL_LABELS[signal]}
                </Chip>
              ))}
            </div>
          </div>
          <p className="atlas-note">All pins are alike. The map marks a meeting, not a rank.</p>
        </aside>
        <div className="atlas-box">
          <AtlasMap pins={marks} shown={shownIds} focus={focus || null} call={call} fit={`${fit}:${whole}`} />
          <button className="atlas-whole" type="button" onClick={() => setWhole((n) => n + 1)}>
            Whole map
          </button>
          {line && <p className="atlas-unplaced">{line}</p>}
        </div>
      </div>
    </section>
  )
}

export default MakerAtlasSection
