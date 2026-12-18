import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { DELETION_MESSAGES } from '../account/deletion.ts'
import { bylineOf, copyrightOf } from '../backend/profile.ts'
import { offer, useOffer, useProfile, useSync } from '../backend/runtime.ts'
import type { Entry } from '../entries/index.ts'
import { useNotices } from '../session/notices.ts'
import { COLOUR_LABELS, colourOf, type Colour } from '../reference/grapes.ts'
import {
  DEFAULT_SORT,
  filterEntries,
  isFiltered,
  nextSort,
  NO_FILTERS,
  optionsOf,
  choose,
  single,
  SORT_FIELDS,
  sortEntries,
  statsOf,
  type Filters,
  type Options,
  type Sort,
  type SortField,
} from './filter.ts'
import { readBook } from './read.ts'
import { DOCUMENTS, ECOSYSTEM } from './documents.ts'
import { SITE_LINKS } from './siteLinks.ts'
import AtlasSection from '../atlas/AtlasSection.tsx'
import CollectionSection from '../collection/Collection.tsx'
import Switch from './Switch.tsx'
import WineModal from './WineModal.tsx'

// A row opens its wine at /?wine=<id>, marking the history entry it pushes
// as opened from the Book. The mark is held on the entry itself, so it
// survives a reload of the tab and is absent from a link arrived at.
const FROM_BOOK = { fromBook: true }

// The Book: every entry in the codex, read whole before it is filtered and
// ordered; the panel works over the whole of it. Laid out as the published
// leaf lays out its page: the masthead, the stats row, then the book under
// its section head — the filters standing open, the results line, and the
// list under its sort row — then the atlas and the collection, each under
// its own, and the footer last.

// A row as a record: producer, then the wine, then vintage, region and
// country on one line, then the grape with its colour. The rating stands at
// the top right and the date tasted at the bottom right, beside the last
// line, which keeps room for it. A field the entry does not have is left out
// with its separator; a missing date is drawn as the leaf draws it.
function Row({ entry, unsynced }: { entry: Entry; unsynced: boolean }) {
  const colour = entry.grape ? colourOf(entry.grape) : undefined
  const last = unsynced ? 'sync' : entry.grape ? 'grape' : 'place'
  return (
    <li>
      <Link className="row" to={`/?wine=${entry.id}`} state={FROM_BOOK}>
        <span className="row-producer">{entry.producer}</span>
        <span className="row-wine">{entry.wine}</span>
        <span className={last === 'place' ? 'row-place row-last' : 'row-place'}>
          <span className="row-vintage">{entry.vintage}</span>
          {entry.region && <><span className="row-sep"> · </span><span className="row-region">{entry.region}</span></>}
          {entry.country && <><span className="row-sep"> · </span><span className="row-country">{entry.country}</span></>}
        </span>
        {entry.grape && (
          <span className={last === 'grape' ? 'row-grape row-last' : 'row-grape'}>
            <span className={`row-dot row-dot-${colour ?? 'none'}`} aria-hidden="true" />
            {entry.grape}
          </span>
        )}
        {unsynced && <span className="row-unsynced row-last">Not yet synced</span>}
        <span className="row-rating">{entry.rating.toFixed(1)}</span>
        <span className="row-date">{entry.dateTasted || '—'}</span>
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

const any = (values: string[], label: (value: string) => string = (v) => v) => (
  <>
    <option value="">All</option>
    {values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
  </>
)

// One end of a range. As in the leaf, a bound takes effect when it is
// committed, on leaving the field or on Enter, and not at each keystroke, so
// that a year half typed does not empty the list. The field is drawn afresh
// whenever its committed value changes or the filters are reset, so a bound
// typed and not yet committed is cleared with the rest.
function Bound({ label, value, commit, generation, placeholder, min, max, step, inputMode }: {
  label: string
  value: string
  commit: (value: string) => void
  generation: number
  placeholder: string
  min: number
  max: number
  step: number
  inputMode: 'decimal' | 'numeric'
}) {
  // Escape clears every filter; the field it was pressed in commits nothing
  // as it goes.
  const escaped = useRef(false)
  const done = (text: string) => !escaped.current && text.trim() !== value && commit(text.trim())
  return (
    <input
      key={`${generation}:${value}`}
      type="number"
      defaultValue={value}
      aria-label={label}
      placeholder={placeholder}
      min={min}
      max={max}
      step={step}
      inputMode={inputMode}
      enterKeyHint="done"
      onBlur={(e) => done(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') escaped.current = true
        if (e.key === 'Enter') done(e.currentTarget.value)
      }}
    />
  )
}

function Range({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="range">{children}</div>
    </div>
  )
}

// The extent of the record's ratings and vintages, shown in the empty
// bounds as the leaf shows them.
function extentOf(entries: Entry[]) {
  const ratings = entries.map((e) => e.rating)
  const years = entries.filter((e) => e.vintage !== 'NV').map((e) => Number(e.vintage))
  return {
    rating: ratings.length ? [Math.min(...ratings).toFixed(1), Math.max(...ratings).toFixed(1)] : ['0.0', '10.0'],
    vintage: years.length ? [String(Math.min(...years)), String(Math.max(...years))] : ['—', '—'],
  }
}

// The panel stands open: seven controls, reflowing by width as the leaf's
// do. Escape clears every filter wherever a keyboard is.
function Panel({ filters, setFilters, clear, options, extent, generation }: {
  filters: Filters
  setFilters: (f: Filters) => void
  clear: () => void
  options: Options
  extent: ReturnType<typeof extentOf>
  generation: number
}) {
  type Typed = 'search' | 'region' | 'ratingMin' | 'ratingMax' | 'vintageMin' | 'vintageMax'
  const set = (k: Typed) => (value: string) => setFilters({ ...filters, [k]: value })
  // A select names one value and replaces whatever the chips had chosen;
  // it shows a value only where exactly one is chosen.
  const pick = (k: 'country' | 'grape' | 'colour') => (value: string) => setFilters(choose(filters, k, value))
  const escape = (e: KeyboardEvent) => e.key === 'Escape' && clear()

  return (
    <div className="filter-panel" onKeyDown={escape}>
      <label className="field">
        <span className="field-label">Search</span>
        <input
          type="search"
          value={filters.search}
          onChange={(e) => set('search')(e.target.value)}
          placeholder="Producer, wine, region…"
          autoComplete="off"
          autoCapitalize="off"
          enterKeyHint="search"
        />
      </label>
      <Choice label="Country" value={single(filters, 'country')} onChange={pick('country')}>
        {any(options.country)}
      </Choice>
      <Choice label="Grape / Category" value={single(filters, 'grape')} onChange={pick('grape')}>
        {any(options.grape)}
      </Choice>
      <Choice label="Region" value={filters.region} onChange={set('region')}>
        {any(options.region)}
      </Choice>
      <Choice label="Colour" value={single(filters, 'colour')} onChange={pick('colour')}>
        {any(options.colour, (c) => COLOUR_LABELS[c as Colour] ?? c)}
      </Choice>
      <Range label="Rating">
        <Bound
          label="Lowest rating"
          value={filters.ratingMin}
          commit={set('ratingMin')}
          generation={generation}
          placeholder={extent.rating[0]}
          min={0}
          max={10}
          step={0.1}
          inputMode="decimal"
        />
        <span className="range-sep">to</span>
        <Bound
          label="Highest rating"
          value={filters.ratingMax}
          commit={set('ratingMax')}
          generation={generation}
          placeholder={extent.rating[1]}
          min={0}
          max={10}
          step={0.1}
          inputMode="decimal"
        />
      </Range>
      <Range label="Vintage">
        <Bound
          label="Earliest vintage"
          value={filters.vintageMin}
          commit={set('vintageMin')}
          generation={generation}
          placeholder={extent.vintage[0]}
          min={1900}
          max={2100}
          step={1}
          inputMode="numeric"
        />
        <span className="range-sep">to</span>
        <Bound
          label="Latest vintage"
          value={filters.vintageMax}
          commit={set('vintageMax')}
          generation={generation}
          placeholder={extent.vintage[1]}
          min={1900}
          max={2100}
          step={1}
          inputMode="numeric"
        />
      </Range>
    </div>
  )
}

// Above the list: what is showing against the whole, and Reset beside it
// only when something is filtered.
function Results({ showing, total, filtered, clear }: {
  showing: number
  total: number
  filtered: boolean
  clear: () => void
}) {
  return (
    <div className="results">
      <p className="results-count" role="status">
        <strong>{showing}</strong> of {total} {total === 1 ? 'wine' : 'wines'}
      </p>
      {filtered && (
        <button className="results-reset" type="button" onClick={clear}>
          Reset filters
        </button>
      )}
    </div>
  )
}

const SORT_LABELS: Record<SortField, string> = {
  producer: 'Producer',
  wine: 'Wine',
  vintage: 'Vintage',
  region: 'Region',
  country: 'Country',
  grape: 'Grape / Category',
  rating: 'Rating',
  tasted: 'Tasted',
}

// The sort row: the eight fields as wrapped controls, as the leaf draws its
// column heads at phone width; the active one tinted and carrying its arrow.
function SortRow({ sort, setSort }: { sort: Sort; setSort: (s: Sort) => void }) {
  return (
    <div className="sort-row" role="group" aria-label="Sort">
      {SORT_FIELDS.map((field) => {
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
            onClick={() => setSort(nextSort(sort, field))}
          >
            {SORT_LABELS[field]}
            {active && <span className="sort-arrow" aria-hidden="true">{sort.direction === 'asc' ? '↑' : '↓'}</span>}
          </button>
        )
      })}
    </div>
  )
}

// The stats row: five figures over the whole record.
function StatsRow({ entries }: { entries: Entry[] }) {
  const stats = statsOf(entries)
  const figures: [string, string][] = [
    [String(stats.wines), 'wines tasted'],
    [String(stats.countries), 'countries'],
    [String(stats.regions), 'regions'],
    [String(stats.grapes), 'grape categories'],
    [stats.average === undefined ? '—' : stats.average.toFixed(2), 'average rating'],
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

// The member's answer to whether the wines this browser held before the
// update are to be added to their account. Asked of that one account alone.
function Attach({ count }: { count: number }) {
  const one = count === 1
  return (
    <div className="sync-attach">
      <p className="entry-confirm">
        This browser holds {count} {one ? 'wine' : 'wines'} that are not in your account.
        Add {one ? 'it' : 'them'}?
      </p>
      <div className="action-pair">
        <button className="action action-quiet" type="button" onClick={() => offer.decline()}>
          Not now
        </button>
        <button className="action" type="button" onClick={() => void offer.accept()}>
          Add
        </button>
      </div>
    </div>
  )
}

// One line for the whole Book while a synchronisation runs or after one has
// failed; nothing when it is done.
const SYNC_LINES = {
  syncing: 'Synchronising. Every wine is safe on this device.',
  failed: 'Not synchronised. Every wine is safe on this device and will be sent again.',
}

function Book() {
  const sync = useSync()
  const { question } = useOffer()
  // The member's own name and place, as read at sign-in; the Book makes no
  // request for them.
  const { member } = useProfile()
  const byline = bylineOf(member)
  const { restored } = useNotices()
  const [entries, setEntries] = useState<Entry[]>()
  const [failed, setFailed] = useState(false)
  const [filters, setFilters] = useState(NO_FILTERS)
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT)
  const [generation, setGeneration] = useState(0)
  // Advanced after a delete through the panel: the Book stays mounted
  // beneath it, so nothing else would read the record again.
  const [reads, setReads] = useState(0)

  useEffect(() => {
    let live = true
    readBook().then(
      (read) => live && setEntries(read),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [sync.revision, reads])

  // The wine the address names, if the record holds it; otherwise nothing
  // is drawn, as though the address named none.
  const [search] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const wineId = search.get('wine')
  const wine = wineId === null ? undefined : entries?.find((e) => e.id === wineId)

  // Closing returns the address to /. Opened from a row, that is the entry
  // behind, and closing steps back to it; arrived at directly, there is
  // nothing of the Book behind, and the address is replaced.
  function closeWine() {
    if ((location.state as typeof FROM_BOOK | null)?.fromBook) navigate(-1)
    else navigate('/', { replace: true })
  }

  // The atlas, where the address names it: ?atlas=<id> for a wine's pin,
  // ?atlas= for the section alone.
  const atlasFocus = search.get('atlas')

  // The regions offered are those of the one country chosen; with none or
  // several chosen, every region is.
  const country = single(filters, 'country')
  const options = useMemo(() => optionsOf(entries ?? [], country), [entries, country])

  // A region not recorded under the chosen country is cleared with it.
  function updateFilters(next: Filters) {
    const regions = optionsOf(entries ?? [], single(next, 'country')).region
    setFilters(regions.includes(next.region) ? next : { ...next, region: '' })
  }
  // Reset and Escape clear every filter and leave the sort as it is.
  function clear() {
    setFilters(NO_FILTERS)
    setGeneration((g) => g + 1)
  }
  const extent = useMemo(() => extentOf(entries ?? []), [entries])
  const shown = useMemo(
    () => sortEntries(filterEntries(entries ?? [], filters), sort),
    [entries, filters, sort],
  )

  return (
    <main className="screen screen-book">
      <header className="book-masthead">
        <a className="back" href="https://thevinotheca.com/chronicle/">‹ The Library</a>
        <Switch current="vini" />
        <div className="book-title-row">
          <div className="book-brand">
            <h1 className="book-masthead-title">Codex <em>Vini</em></h1>
            <div className="book-masthead-subtitle">A Codex of Vinotheca</div>
            <div className="book-masthead-motto">❧ <em>in vino, cognitio</em> ❧</div>
          </div>
          {/* No byline until the member has set a name. */}
          {byline && (
            <div className="meta">
              <div className="author">{byline}</div>
            </div>
          )}
        </div>
        {/* Add wine and Account. Add is here alone; nothing floats over the
            Book. The atlas is a section of this page and needs no link. */}
        <nav className="book-masthead-links">
          <Link to="/entries/new">Add wine</Link>
          <Link to="/account">Account</Link>
        </nav>
        {/* The published leaf's two rows: its documents, and its neighbours. */}
        <div className="docs-row">
          <span className="docs-label">Documents</span>
          {DOCUMENTS.map((d) => (
            <a key={d.label} className="docs-pill" href={d.href} target="_blank" rel="noopener">{d.label}</a>
          ))}
        </div>
        <div className="eco-row">
          <span className="eco-label">Ecosystem</span>
          {ECOSYSTEM.map((e) => <a key={e.label} href={e.href}>{e.label}</a>)}
        </div>
      </header>

      {/* Once, after a sign-in has restored an account set to be deleted;
          the shell lets it go when the member leaves the Book. */}
      {restored && <p className="sync-line" role="status">{DELETION_MESSAGES.restored}</p>}
      {sync.phase !== 'idle' && <p className="sync-line" role="status">{SYNC_LINES[sync.phase]}</p>}
      {question && <Attach count={question.count} />}

      {entries && entries.length > 0 && <StatsRow entries={entries} />}

      {/* The section stands once the record has been read or has failed to
          open, empty or not; while it is being read, nothing stands here. */}
      {(failed || entries) && (
        <section className="section">
          <div className="section-head">
            <h2>The <em>book</em></h2>
            <div className="section-sub">— every wine, every tasting</div>
          </div>
          {failed && <p className="book-line">The book could not be opened.</p>}
          {entries?.length === 0 && (
            <p className="book-line">The Book keeps every wine you taste, with your rating of it.</p>
          )}
          {entries && entries.length > 0 && (
            <>
              <Panel
                filters={filters}
                setFilters={updateFilters}
                clear={clear}
                options={options}
                extent={extent}
                generation={generation}
              />
              {/* The region is named whichever way it was chosen. */}
              {filters.region && (
                <p className="filter-region">
                  <span>{filters.region}</span>
                  <button
                    className="filter-region-clear"
                    type="button"
                    aria-label={`Clear ${filters.region}`}
                    onClick={() => updateFilters({ ...filters, region: '' })}
                  >
                    Clear
                  </button>
                </p>
              )}
              <Results showing={shown.length} total={entries.length} filtered={isFiltered(filters)} clear={clear} />
              <div className="book-list">
                <SortRow sort={sort} setSort={setSort} />
                {shown.length > 0 ? (
                  <ol className="book">
                    {shown.map((entry) => <Row key={entry.id} entry={entry} unsynced={sync.pending?.has(entry.id) ?? false} />)}
                  </ol>
                ) : (
                  <p className="book-empty">
                    <em>No wines match the current filters.</em>
                    <br />
                    Try broadening your search
                    <span className="hint-pointer">, or press <kbd>Esc</kbd> to reset</span>.
                  </p>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* The atlas draws the wines the list shows, and stands only on a
          record with a wine in it. */}
      {entries && entries.length > 0 && (
        <AtlasSection
          entries={entries}
          shown={shown}
          filters={filters}
          setFilters={updateFilters}
          clear={clear}
          focus={atlasFocus}
          call={atlasFocus === null ? null : location.key}
          fit={generation}
        />
      )}

      {/* The Collection draws over every entry, never the filtered list
          (Position 163), and only on a record that has been read. */}
      {entries && <CollectionSection entries={entries} />}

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

      {wine && (
        <WineModal
          key={wine.id}
          entry={wine}
          unsynced={sync.pending?.has(wine.id) ?? false}
          onClose={closeWine}
          onDeleted={() => {
            setReads((n) => n + 1)
            closeWine()
          }}
        />
      )}
    </main>
  )
}

export default Book
