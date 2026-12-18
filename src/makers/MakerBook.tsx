import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { DELETION_MESSAGES } from '../account/deletion.ts'
import { bylineOf, copyrightOf } from '../backend/profile.ts'
import { useProfile, useSync } from '../backend/runtime.ts'
import { MAKER_DOCUMENTS, MAKER_ECOSYSTEM } from '../book/documents.ts'
import { SITE_LINKS } from '../book/siteLinks.ts'
import Switch from '../book/Switch.tsx'
import { SIGNAL_LABELS, SIGNALS, type Maker } from '../entries/index.ts'
import { useNotices } from '../session/notices.ts'
import {
  ANY_SIGNAL,
  DEFAULT_MAKER_SORT,
  filterMakers,
  isMakerFiltered,
  MAKER_SORT_FIELDS,
  makerOptionsOf,
  makerStatsOf,
  nextMakerSort,
  NO_MAKER_FILTERS,
  NO_SIGNAL,
  sortMakers,
  type MakerFilters,
  type MakerOptions,
  type MakerSort,
  type MakerSortField,
} from './filter.ts'
import MakerAtlasSection from './MakerAtlas.tsx'
import MakerCollectionSection from './MakerCollection.tsx'
import MakerModal from './MakerModal.tsx'
import { readMakers } from './read.ts'
import Signals from './Signals.tsx'

// The winemakers' book, laid out as the wines' is and as the published leaf
// lays out its page: the masthead, the stats row, then the book under its
// section head — the filters standing open, the results line, and the list
// under its sort row — then the atlas and the collection, and the footer
// last.
//
// A row opens its winemaker at /vinitorum?maker=<id>, marking the history
// entry it pushes as opened from the book, as a wine's row does.
const FROM_BOOK = { fromBook: true }

const HOME = '/vinitorum'

// A row as a record: the name, then the estate, then region and country on
// one line, then the event. The signals stand at the top right and the date
// met at the bottom right.
function Row({ maker, unsynced }: { maker: Maker; unsynced: boolean }) {
  const place = maker.region || maker.country
  const last = unsynced ? 'sync' : maker.event ? 'event' : place ? 'place' : maker.estate ? 'estate' : 'name'
  const cls = (base: string, line: string) => (last === line ? `${base} row-last` : base)
  return (
    <li>
      <Link className="row" to={`${HOME}?maker=${maker.id}`} state={FROM_BOOK}>
        <span className={cls('row-producer', 'name')}>{maker.name}</span>
        {maker.estate && <span className={cls('row-wine', 'estate')}>{maker.estate}</span>}
        {place && (
          <span className={cls('row-place', 'place')}>
            {maker.region && <span className="row-region">{maker.region}</span>}
            {maker.region && maker.country && <span className="row-sep"> · </span>}
            {maker.country && <span className="row-country">{maker.country}</span>}
          </span>
        )}
        {maker.event && <span className={cls('row-event', 'event')}>{maker.event}</span>}
        {unsynced && <span className="row-unsynced row-last">Not yet synced</span>}
        <Signals maker={maker} />
        <span className="row-date">{maker.dateMet || '—'}</span>
      </Link>
    </li>
  )
}

function Choice({ label, value, onChange, children }: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  )
}

const any = (values: string[]) => (
  <>
    <option value="">All</option>
    {values.map((v) => <option key={v} value={v}>{v}</option>)}
  </>
)

// The panel stands open: five controls. Escape clears every filter wherever
// a keyboard is.
function Panel({ filters, setFilters, clear, options }: {
  filters: MakerFilters
  setFilters: (f: MakerFilters) => void
  clear: () => void
  options: MakerOptions
}) {
  const set = (k: keyof MakerFilters) => (value: string) => setFilters({ ...filters, [k]: value })
  const escape = (e: KeyboardEvent) => e.key === 'Escape' && clear()
  return (
    <div className="filter-panel filter-panel-makers" onKeyDown={escape}>
      <label className="field">
        <span className="field-label">Search</span>
        <input
          type="search"
          value={filters.search}
          onChange={(e) => set('search')(e.target.value)}
          placeholder="Name, estate, region…"
          autoComplete="off"
          autoCapitalize="off"
          enterKeyHint="search"
        />
      </label>
      <Choice label="Country" value={filters.country} onChange={set('country')}>{any(options.country)}</Choice>
      <Choice label="Region" value={filters.region} onChange={set('region')}>{any(options.region)}</Choice>
      <Choice label="Event" value={filters.event} onChange={set('event')}>{any(options.event)}</Choice>
      <Choice label="Signals" value={filters.signal} onChange={set('signal')}>
        <option value="">All</option>
        <option value={ANY_SIGNAL}>Any signal marked</option>
        <option value={NO_SIGNAL}>No signals</option>
        {SIGNALS.map((s) => <option key={s} value={s}>{SIGNAL_LABELS[s]}</option>)}
      </Choice>
    </div>
  )
}

const SORT_LABELS: Record<MakerSortField, string> = {
  name: 'Name',
  estate: 'Estate',
  region: 'Region',
  country: 'Country',
  event: 'Event',
  met: 'Met',
}

// The sort row: the six fields, and the signals' heading beside them, which
// orders nothing.
function SortRow({ sort, setSort }: { sort: MakerSort; setSort: (s: MakerSort) => void }) {
  return (
    <div className="sort-row" role="group" aria-label="Sort">
      {MAKER_SORT_FIELDS.map((field) => {
        const active = field === sort.field
        return (
          <button
            key={field}
            className="sort"
            type="button"
            aria-pressed={active}
            aria-label={active
              ? `${SORT_LABELS[field]}, ${sort.direction === 'asc' ? 'ascending' : 'descending'}`
              : SORT_LABELS[field]}
            onClick={() => setSort(nextMakerSort(sort, field))}
          >
            {SORT_LABELS[field]}
            {active && <span className="sort-arrow" aria-hidden="true">{sort.direction === 'asc' ? '↑' : '↓'}</span>}
          </button>
        )
      })}
      <span className="sort sort-plain">Signals</span>
    </div>
  )
}

function StatsRow({ makers }: { makers: Maker[] }) {
  const stats = makerStatsOf(makers)
  const figures: [number, string][] = [
    [stats.makers, 'winemakers met'],
    [stats.countries, 'countries'],
    [stats.regions, 'regions'],
    [stats.events, 'events'],
    [stats.signals, 'signals noted'],
  ]
  return (
    <dl className="stats">
      {figures.map(([value, label]) => (
        <div className="stat" key={label}>
          <dt className="stat-label">{label}</dt>
          <dd className="stat-value">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const SYNC_LINES = {
  syncing: 'Synchronising. Every winemaker is safe on this device.',
  failed: 'Not synchronised. Every winemaker is safe on this device and will be sent again.',
}

function MakerBook() {
  const sync = useSync()
  const { member } = useProfile()
  const byline = bylineOf(member)
  const { restored } = useNotices()
  const [makers, setMakers] = useState<Maker[]>()
  const [failed, setFailed] = useState(false)
  const [filters, setFilters] = useState(NO_MAKER_FILTERS)
  const [sort, setSort] = useState<MakerSort>(DEFAULT_MAKER_SORT)
  // Advanced by Reset, at which the map fits the whole record again.
  const [generation, setGeneration] = useState(0)
  // Advanced after a delete through the panel.
  const [reads, setReads] = useState(0)

  // The tab is named for the book being read.
  useEffect(() => {
    const before = document.title
    document.title = 'Codex Vinitorum'
    return () => {
      document.title = before
    }
  }, [])

  useEffect(() => {
    let live = true
    readMakers().then(
      (read) => live && setMakers(read),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [sync.revision, reads])

  const [search] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const makerId = search.get('maker')
  const maker = makerId === null ? undefined : makers?.find((m) => m.id === makerId)

  function closeMaker() {
    if ((location.state as typeof FROM_BOOK | null)?.fromBook) navigate(-1)
    else navigate(HOME, { replace: true })
  }

  const atlasFocus = search.get('atlas')

  const options = useMemo(() => makerOptionsOf(makers ?? [], filters.country), [makers, filters.country])

  // A region not recorded under the chosen country is cleared with it.
  function updateFilters(next: MakerFilters) {
    const regions = makerOptionsOf(makers ?? [], next.country).region
    setFilters(next.region === '' || regions.includes(next.region) ? next : { ...next, region: '' })
  }
  function clear() {
    setFilters(NO_MAKER_FILTERS)
    setGeneration((g) => g + 1)
  }
  const shown = useMemo(() => sortMakers(filterMakers(makers ?? [], filters), sort), [makers, filters, sort])
  const filtered = isMakerFiltered(filters)

  return (
    <main className="screen screen-book">
      <header className="book-masthead">
        <a className="back" href="https://thevinotheca.com/chronicle/">‹ The Library</a>
        <Switch current="vinitorum" />
        <div className="book-title-row">
          <div className="book-brand">
            <h1 className="book-masthead-title">Codex <em>Vinitorum</em></h1>
            <div className="book-masthead-subtitle">A Codex of Vinotheca</div>
            <div className="book-masthead-motto">❧ <em>in vino, cognitio</em> ❧</div>
          </div>
          {byline && (
            <div className="meta">
              <div className="author">{byline}</div>
            </div>
          )}
        </div>
        <nav className="book-masthead-links">
          <Link to={`${HOME}/new`}>Add winemaker</Link>
          <Link to="/account" state={{ from: HOME }}>Account</Link>
        </nav>
        <div className="docs-row">
          <span className="docs-label">Documents</span>
          {MAKER_DOCUMENTS.map((d) => (
            <a key={d.label} className="docs-pill" href={d.href} target="_blank" rel="noopener">{d.label}</a>
          ))}
        </div>
        <div className="eco-row">
          <span className="eco-label">Ecosystem</span>
          {MAKER_ECOSYSTEM.map((e) => <a key={e.label} href={e.href}>{e.label}</a>)}
        </div>
      </header>

      {restored && <p className="sync-line" role="status">{DELETION_MESSAGES.restored}</p>}
      {sync.phase !== 'idle' && <p className="sync-line" role="status">{SYNC_LINES[sync.phase]}</p>}

      {makers && makers.length > 0 && <StatsRow makers={makers} />}

      {(failed || makers) && (
        <section className="section">
          <div className="section-head">
            <h2>The <em>book</em></h2>
            <div className="section-sub">— every winemaker met</div>
          </div>
          {failed && <p className="book-line">The book could not be opened.</p>}
          {makers?.length === 0 && (
            <p className="book-line">
              The Book keeps every winemaker you meet, with three quiet signals in place of a rating.
            </p>
          )}
          {makers && makers.length > 0 && (
            <>
              <Panel filters={filters} setFilters={updateFilters} clear={clear} options={options} />
              <div className="results">
                <p className="results-count" role="status">
                  <strong>{shown.length}</strong> of {makers.length} {makers.length === 1 ? 'winemaker' : 'winemakers'}
                </p>
                {filtered && (
                  <button className="results-reset" type="button" onClick={clear}>
                    Reset filters
                  </button>
                )}
              </div>
              <div className="book-list maker-list">
                <SortRow sort={sort} setSort={setSort} />
                {shown.length > 0 ? (
                  <ol className="book">
                    {shown.map((m) => <Row key={m.id} maker={m} unsynced={sync.pending?.has(m.id) ?? false} />)}
                  </ol>
                ) : (
                  <p className="book-empty">
                    <em>No winemakers match the current filters.</em>
                    <br />
                    Try broadening your search
                    <span className="hint-pointer">, or press <kbd>Esc</kbd> to reset</span>.
                  </p>
                )}
              </div>
              <p className="signal-legend">
                {SIGNALS.map((s, i) => (
                  <span key={s}>
                    {i > 0 && <span className="signal-legend-sep"> · </span>}
                    <span className="signal signal-on" aria-hidden="true">❧</span> {SIGNAL_LABELS[s]}
                  </span>
                ))}
                <span className="signal-legend-note"> — in that order on every row</span>
              </p>
            </>
          )}
        </section>
      )}

      {makers && makers.length > 0 && (
        <MakerAtlasSection
          makers={makers}
          shown={shown}
          filters={filters}
          setFilters={updateFilters}
          clear={clear}
          focus={atlasFocus}
          call={atlasFocus === null ? null : location.key}
          fit={generation}
        />
      )}

      {makers && <MakerCollectionSection makers={makers} />}

      <footer className="page-footer">
        <div className="footer-motto">
          <span className="footer-fleuron">❧</span>
          <span><em>in vino, cognitio</em></span>
          <span className="footer-fleuron">❧</span>
        </div>
        <nav className="footer-links" aria-label="Vinotheca">
          {SITE_LINKS.map((link) => (
            <a key={link.label} href={link.href}>{link.label}</a>
          ))}
        </nav>
        <div className="footer-copyright">{copyrightOf(member)}</div>
      </footer>

      {maker && (
        <MakerModal
          key={maker.id}
          maker={maker}
          unsynced={sync.pending?.has(maker.id) ?? false}
          onClose={closeMaker}
          onDeleted={() => {
            setReads((n) => n + 1)
            closeMaker()
          }}
        />
      )}
    </main>
  )
}

export default MakerBook
