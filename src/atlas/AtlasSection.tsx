import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  chosen,
  countsOf,
  isFiltered,
  ratingBuckets,
  toggle,
  toggleRating,
  type Filters,
  type Shared,
} from '../book/filter.ts'
import type { Entry } from '../entries/entry.ts'
import { COLOUR_LABELS, COLOURS, colourOf, type Colour } from '../reference/grapes.ts'
import { LOOKUP } from './lookup.ts'
import AtlasMap, { type Mark } from './AtlasMap.tsx'
import { atlasOf, unplacedLine, type Pin } from './pins.ts'

// The atlas, a section of the Book's page as the published leaf has it: a
// panel of chips beside the map above 1100, the map above the panel below
// it. The chips and the Book's own panel are one choice, so the map draws
// the wines the list shows. A pin is sized by rating and coloured by the
// wine's colour, from the grape.
//
// The map opens fitted to the record's pins; one pin opens at a regional
// radius rather than at the street, and none opens at the named default
// view. Filtering changes the pins and leaves the view where the member put
// it; Reset fits it again, and so does Whole map, which stands on the map
// at all times and leaves the filters alone. A wine named in the address, ?atlas=<id>, brings
// the section into view and opens that wine's cluster and popup.
//
// The map itself is AtlasMap, which the winemakers' atlas draws on too.

// Rating 0.0 to 10.0, as a radius in pixels.
const radius = (rating: number) => 4 + rating

// Every member-entered field goes into an HTML string, so every one is
// escaped, whichever are validated to safe patterns.
const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// The popup: the leaf's contents, the member's fields and optionality. A
// pin always has a region, since atlasOf places none without one. Without
// a country the region stands alone; without a grape the line goes, dot
// and all; without a colour the dot is the neutral one; without a date the
// leaf's own dash. The date is drawn as stored.
function popupOf(pin: Pin): string {
  const e = pin.entry
  const place =
    escape(e.region ?? '') + (e.country === undefined ? '' : `<span class="sep">·</span>${escape(e.country)}`)
  const grape =
    e.grape === undefined
      ? ''
      : `<div class="popup-meta"><span class="dot pin-${pin.colour ?? 'none'}"></span>${escape(e.grape)}</div>`
  return (
    '<div class="popup">' +
    `<div class="popup-producer">${escape(e.producer)}</div>` +
    `<div class="popup-wine">${escape(e.wine)} · ${escape(e.vintage)}</div>` +
    `<div class="popup-meta">${place}</div>` +
    grape +
    `<div class="popup-rating"><strong>${e.rating.toFixed(1)}</strong> · tasted ${
      e.dateTasted === undefined ? '—' : escape(e.dateTasted)
    }</div>` +
    '</div>'
  )
}

function Chip({ active, onClick, dot, count, children, mono }: {
  active: boolean
  onClick: () => void
  dot?: string
  count: number
  children: string
  mono?: boolean
}) {
  return (
    <button
      className={mono ? 'chip chip-rating' : 'chip'}
      type="button"
      aria-pressed={active}
      onClick={onClick}
    >
      {dot && <span className={`chip-dot pin-${dot}`} aria-hidden="true" />}
      {children}
      <span className="chip-count">{count}</span>
    </button>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// What is filtered, in the leaf's words: the count against the whole, then
// each filter in force.
function summaryOf(f: Filters, showing: number, total: number): string {
  const parts: string[] = []
  if (f.search.trim()) parts.push(`“${f.search.trim()}”`)
  if (f.ratings.length) parts.push(plural(f.ratings.length, 'rating', 'ratings'))
  const colours = chosen(f, 'colour').length
  if (colours) parts.push(plural(colours, 'colour', 'colours'))
  const countries = chosen(f, 'country').length
  if (countries) parts.push(plural(countries, 'country', 'countries'))
  const grapes = chosen(f, 'grape').length
  if (grapes) parts.push(plural(grapes, 'grape', 'grapes'))
  if (f.region) parts.push(f.region)
  if (f.ratingMin || f.ratingMax) parts.push(`rating ${f.ratingMin || '…'}–${f.ratingMax || '…'}`)
  if (f.vintageMin || f.vintageMax) parts.push(`vintage ${f.vintageMin || '…'}–${f.vintageMax || '…'}`)
  return [`${showing} of ${total}`, ...parts].join(' · ')
}

function AtlasSection({ entries, shown, filters, setFilters, clear, focus, call, fit }: {
  // The whole record, and what the filters leave of it.
  entries: Entry[]
  shown: Entry[]
  filters: Filters
  setFilters: (f: Filters) => void
  clear: () => void
  // The address's ?atlas= value: a wine's id, empty for the section alone,
  // null where the address does not name the atlas.
  focus: string | null
  // A token that differs each time the address is arrived at, so that the
  // same wine asked for twice is shown twice.
  call: string | null
  fit: number
}) {
  const sectionRef = useRef<HTMLElement>(null)
  // Advanced by Whole map; the Book's own count is advanced by Reset.
  const [whole, setWhole] = useState(0)
  const atlas = useMemo(() => atlasOf(entries, LOOKUP, colourOf), [entries])
  const marks = useMemo<Mark[]>(
    () =>
      atlas.pins.map((pin) => ({
        id: pin.entry.id,
        lat: pin.lat,
        lng: pin.lng,
        radius: radius(pin.entry.rating),
        className: `pin pin-${pin.colour ?? 'none'}`,
        popup: popupOf(pin),
      })),
    [atlas],
  )
  const shownIds = useMemo(() => new Set(shown.map((e) => e.id)), [shown])

  const countries = useMemo(() => countsOf(entries.map((e) => e.country)), [entries])
  const grapes = useMemo(() => countsOf(entries.map((e) => e.grape)), [entries])
  const colours = useMemo(() => {
    const counts = new Map(countsOf(entries.map((e) => e.colour)))
    const known = COLOURS.filter((c) => counts.has(c)) as string[]
    const others = [...counts.keys()].filter((c) => !known.includes(c)).sort((a, b) => a.localeCompare(b))
    return [...known, ...others].map((c) => [c, counts.get(c) ?? 0] as [string, number])
  }, [entries])
  const ratings = useMemo(() => ratingBuckets(entries), [entries])

  const placedShown = atlas.pins.filter((p) => shownIds.has(p.entry.id))
  const line = unplacedLine({
    wines: shown.length,
    pins: placedShown,
    unplaced: shown.length - placedShown.length,
  })

  // The address names the atlas: bring it into view.
  useEffect(() => {
    if (focus === null) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sectionRef.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
  }, [focus, call])

  const flip = (field: Shared) => (value: string) => setFilters(toggle(filters, field, value))
  const escape = (e: KeyboardEvent) => e.key === 'Escape' && clear()

  return (
    <section className="section" id="atlas" ref={sectionRef}>
      <div className="section-head">
        <h2>The <em>atlas</em></h2>
        <div className="section-sub">— filter by country, grape, colour, or rating</div>
      </div>
      <div className="explore">
        <aside className="atlas-panel" onKeyDown={escape}>
          {isFiltered(filters) && (
            <div className="reset-bar">
              <span role="status">{summaryOf(filters, shown.length, entries.length)}</span>
              <button className="reset-bar-button" type="button" onClick={clear}>Reset</button>
            </div>
          )}
          <div className="atlas-filter">
            <label className="atlas-filter-label" htmlFor="atlas-search">Search</label>
            <input
              id="atlas-search"
              className="atlas-search"
              type="search"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="Producer, wine, region…"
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
                  <Chip
                    key={value}
                    active={chosen(filters, 'country').includes(value)}
                    onClick={() => flip('country')(value)}
                    count={count}
                  >
                    {value}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {grapes.length > 0 && (
            <div className="atlas-filter" role="group" aria-label="Grape / Category">
              <div className="atlas-filter-label">Grape / Category</div>
              <div className="chip-grid">
                {grapes.map(([value, count]) => (
                  <Chip
                    key={value}
                    active={chosen(filters, 'grape').includes(value)}
                    onClick={() => flip('grape')(value)}
                    dot={colourOf(value) ?? 'none'}
                    count={count}
                  >
                    {value}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {colours.length > 0 && (
            <div className="atlas-filter" role="group" aria-label="Colour">
              <div className="atlas-filter-label">Colour</div>
              <div className="chip-grid">
                {colours.map(([value, count]) => (
                  <Chip
                    key={value}
                    active={chosen(filters, 'colour').includes(value)}
                    onClick={() => flip('colour')(value)}
                    dot={(COLOURS as readonly string[]).includes(value) ? value : 'none'}
                    count={count}
                  >
                    {COLOUR_LABELS[value as Colour] ?? value}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          <div className="atlas-filter" role="group" aria-label="Rating">
            <div className="atlas-filter-label">Rating</div>
            <div className="chip-grid">
              {ratings.map((bucket) => (
                <Chip
                  key={bucket.key}
                  active={filters.ratings.includes(bucket.key)}
                  onClick={() => setFilters(toggleRating(filters, bucket.key))}
                  count={bucket.count}
                  mono
                >
                  {bucket.label}
                </Chip>
              ))}
            </div>
          </div>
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

export default AtlasSection
