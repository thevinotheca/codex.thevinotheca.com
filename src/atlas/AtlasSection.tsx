import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  circleMarker,
  divIcon,
  latLngBounds,
  map as leafletMap,
  markerClusterGroup,
  tileLayer,
  type CircleMarker,
  type Map as LeafletMap,
  type MarkerClusterGroup,
} from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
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
// The basemap is CARTO's Positron raster tiles, served under a
// non-commercial key; self-hosted Protomaps on R2 is the destination, and
// the entity is its trigger. The tiles are the page's only outbound flow.

const TILES =
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=cb1_3ht4_1_da31ec5ffb0f8d25a53567d6'
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors ' +
  '&copy; <a href="https://carto.com/">CARTO</a>'

// The view with nothing to fit: the world, whole.
const DEFAULT_VIEW = { center: [20, 0] as [number, number], zoom: 2 }

// The closest the fit comes: a region and its neighbours, not a street.
const PLACE_ZOOM = 7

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

// The map. Made once and kept: the pins are drawn afresh when the record
// changes, and put on or taken off as the filters change.
function AtlasMap({ pins, shown, focus, call, fit }: {
  pins: Pin[]
  shown: ReadonlySet<string>
  focus: string | null
  call: string | null
  fit: string
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<LeafletMap>(null)
  const clusterRef = useRef<MarkerClusterGroup>(null)
  const markersRef = useRef(new Map<string, CircleMarker>())

  useEffect(() => {
    if (!boxRef.current) return
    const view = leafletMap(boxRef.current, { zoomControl: true, worldCopyJump: true })
    view.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)
    tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 18 }).addTo(view)
    const cluster = markerClusterGroup({
      maxClusterRadius: 45,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      iconCreateFunction: (c) => {
        const n = c.getChildCount()
        const size = n < 10 ? 30 : n < 30 ? 36 : 42
        return divIcon({
          html: `<div class="wine-cluster-dot" style="--n:${size}px">${n}</div>`,
          className: 'wine-cluster',
          iconSize: [size, size],
        })
      },
    })
    view.addLayer(cluster)
    viewRef.current = view
    clusterRef.current = cluster
    return () => {
      viewRef.current = null
      clusterRef.current = null
      view.remove()
    }
  }, [])

  // The record's pins, each drawn once.
  useEffect(() => {
    const markers = new Map<string, CircleMarker>()
    for (const pin of pins) {
      markers.set(
        pin.entry.id,
        circleMarker([pin.lat, pin.lng], {
          radius: radius(pin.entry.rating),
          className: `pin pin-${pin.colour ?? 'none'}`,
        }).bindPopup(popupOf(pin), { className: 'wine-popup' }),
      )
    }
    markersRef.current = markers
  }, [pins])

  // The pins of the wines showing, and no others.
  useEffect(() => {
    const cluster = clusterRef.current
    if (!cluster) return
    cluster.clearLayers()
    cluster.addLayers([...markersRef.current].filter(([id]) => shown.has(id)).map(([, marker]) => marker))
  }, [pins, shown])

  // What the address asks for, as of the last render, for the fit to read.
  const focusRef = useRef(focus)
  useEffect(() => {
    focusRef.current = focus
  })

  // The fit, over the whole record: as the map opens, when the record
  // changes, at Reset and at Whole map. An open popup is closed, since the
  // fit would bring it back into view.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.closePopup()
    // Where a wine is about to be opened in the same pass, the fit is set
    // without animation: an animated fit still running would end after the
    // wine's own view was set, and take the map back from it.
    const opening = focusRef.current !== null && markersRef.current.has(focusRef.current)
    if (pins.length === 0) view.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)
    else {
      view.fitBounds(latLngBounds(pins.map((p) => [p.lat, p.lng])), {
        padding: [48, 48],
        maxZoom: PLACE_ZOOM,
        animate: !opening,
      })
    }
  }, [pins, fit])

  // A wine named and showing opens on its own place, unanimated, so the
  // whole record is never drawn first; zoomToShowLayer then goes the rest
  // of the way. Once for each time the address names it: a filter changed
  // afterwards moves the pins and not the view.
  const shownRef = useRef(shown)
  useEffect(() => {
    shownRef.current = shown
  })
  useEffect(() => {
    const view = viewRef.current
    const cluster = clusterRef.current
    const marker = focus === null ? undefined : markersRef.current.get(focus)
    if (!view || !cluster || !marker || focus === null || !shownRef.current.has(focus)) return
    let live = true
    view.setView(marker.getLatLng(), PLACE_ZOOM, { animate: false })
    cluster.zoomToShowLayer(marker, () => live && marker.openPopup())
    return () => {
      live = false
    }
  }, [pins, focus, call])

  return <div className="atlas-map" ref={boxRef} />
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
          <AtlasMap pins={atlas.pins} shown={shownIds} focus={focus || null} call={call} fit={`${fit}:${whole}`} />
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
