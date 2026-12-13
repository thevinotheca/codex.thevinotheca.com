import type { Entry } from '../entries/entry.ts'

// The Book's filter panel, run in memory over the loaded book. No filter
// crosses the seam. Every option is a value present in the member's own
// entries; a country narrows the regions offered to those recorded under
// it. The panel narrows and the sort orders what remains.

export interface Filters {
  search: string
  country: string
  grape: string
  region: string
  colour: string
  // The two ranges, each end as typed; empty for no bound.
  ratingMin: string
  ratingMax: string
  vintageMin: string
  vintageMax: string
}

export const NO_FILTERS: Filters = {
  search: '',
  country: '',
  grape: '',
  region: '',
  colour: '',
  ratingMin: '',
  ratingMax: '',
  vintageMin: '',
  vintageMax: '',
}

export interface Options {
  country: string[]
  grape: string[]
  colour: string[]
  region: string[]
}

// Matching ignores case and surrounding space, and nothing else.
function key(text: string): string {
  return text.trim().normalize('NFC').toLowerCase()
}

function distinct(values: (string | undefined)[]): string[] {
  const set = new Set<string>()
  for (const value of values) if (value) set.add(value)
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function optionsOf(entries: Entry[], country: string): Options {
  return {
    country: distinct(entries.map((e) => e.country)),
    grape: distinct(entries.map((e) => e.grape)),
    colour: distinct(entries.map((e) => e.colour)),
    region: distinct(entries.filter((e) => !country || e.country === country).map((e) => e.region)),
  }
}

const SEARCHED = ['producer', 'wine', 'region', 'country', 'grape'] as const

// A bound as typed: empty, or anything that is not a number, is no bound.
function bound(text: string): number | undefined {
  if (text.trim() === '') return undefined
  const n = Number(text)
  return Number.isFinite(n) ? n : undefined
}

function within(value: number, min: number | undefined, max: number | undefined): boolean {
  return (min === undefined || value >= min) && (max === undefined || value <= max)
}

// While either vintage bound is set, a wine whose vintage is NV is excluded,
// as the leaf excludes it.
export function filterEntries(entries: Entry[], f: Filters): Entry[] {
  const search = key(f.search)
  const ratingMin = bound(f.ratingMin)
  const ratingMax = bound(f.ratingMax)
  const vintageMin = bound(f.vintageMin)
  const vintageMax = bound(f.vintageMax)
  const vintageBounded = vintageMin !== undefined || vintageMax !== undefined
  return entries.filter(
    (e) =>
      (!search || SEARCHED.some((field) => e[field] && key(e[field]).includes(search))) &&
      (!f.country || e.country === f.country) &&
      (!f.grape || e.grape === f.grape) &&
      (!f.region || e.region === f.region) &&
      (!f.colour || e.colour === f.colour) &&
      within(e.rating, ratingMin, ratingMax) &&
      (!vintageBounded || (e.vintage !== 'NV' && within(Number(e.vintage), vintageMin, vintageMax))),
  )
}

export function isFiltered(f: Filters): boolean {
  return (Object.keys(NO_FILTERS) as (keyof Filters)[]).some((k) => f[k] !== NO_FILTERS[k])
}

// The sort row: eight fields, each toggling its direction. A field opens in
// the direction the leaf opens it in. The Book opens at date tasted, newest first.

export const SORT_FIELDS = ['producer', 'wine', 'vintage', 'region', 'country', 'grape', 'rating', 'tasted'] as const

export type SortField = (typeof SORT_FIELDS)[number]

export type Direction = 'asc' | 'desc'

export interface Sort {
  field: SortField
  direction: Direction
}

export const OPENING: Record<SortField, Direction> = {
  producer: 'asc',
  wine: 'asc',
  vintage: 'desc',
  region: 'asc',
  country: 'asc',
  grape: 'asc',
  rating: 'desc',
  tasted: 'desc',
}

export const DEFAULT_SORT: Sort = { field: 'tasted', direction: OPENING.tasted }

// The active field reverses; another field opens in its own direction.
export function nextSort(sort: Sort, field: SortField): Sort {
  return field === sort.field
    ? { field, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
    : { field, direction: OPENING[field] }
}

// An entry's value under a field, or undefined where it has none. A vintage
// of NV counts as none.
function valueOf(e: Entry, field: SortField): string | number | undefined {
  switch (field) {
    case 'rating': return e.rating
    case 'vintage': return e.vintage === 'NV' ? undefined : Number(e.vintage)
    case 'tasted': return e.dateTasted || undefined
    default: return e[field] || undefined
  }
}

function compareValues(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))
}

// B3's ordering: rating descending, and among equal ratings date tasted,
// most recent first, an entry with no date following those with one. Dates
// are ISO, YYYY-MM-DD, so they compare as strings.
function byDate(a: Entry, b: Entry): number {
  return (b.dateTasted ?? '').localeCompare(a.dateTasted ?? '')
}

function byRating(a: Entry, b: Entry): number {
  return b.rating - a.rating || byDate(a, b)
}

// The chosen field in its direction. Beneath Rating, equal ratings order by
// date tasted, newest first, in both directions; beneath any other field,
// by rating descending. An entry missing the chosen field sorts last in
// either direction, those entries ordered rating descending among
// themselves.
export function sortEntries(entries: Entry[], sort: Sort): Entry[] {
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...entries].sort((a, b) => {
    const av = valueOf(a, sort.field)
    const bv = valueOf(b, sort.field)
    if (av === undefined || bv === undefined) {
      if (av !== undefined) return -1
      if (bv !== undefined) return 1
      return byRating(a, b)
    }
    if (sort.field === 'rating') return sign * (av as number - (bv as number)) || byDate(a, b)
    return sign * compareValues(av, bv) || byRating(a, b)
  })
}

// The stats row, over the whole record and not over what the filters
// leave. Countries, regions and grape categories count the distinct values
// actually recorded, grapes as written; an absent one adds nothing. The
// average is the plain arithmetic mean, and there is none of no entries.
export interface Stats {
  wines: number
  countries: number
  regions: number
  grapes: number
  average: number | undefined
}

export function statsOf(entries: Entry[]): Stats {
  const count = (values: (string | undefined)[]) => new Set(values.filter((v) => v)).size
  return {
    wines: entries.length,
    countries: count(entries.map((e) => e.country)),
    regions: count(entries.map((e) => e.region)),
    grapes: count(entries.map((e) => e.grape)),
    average: entries.length ? entries.reduce((sum, e) => sum + e.rating, 0) / entries.length : undefined,
  }
}
