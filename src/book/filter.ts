import type { Entry } from '../entries/entry.ts'

// The Book's filter panel, run in memory over the loaded book. No filter
// crosses the seam. Every option is a value present in the member's own
// entries; a country narrows the regions offered to those recorded under
// it. The panel narrows and the sort orders what remains.
//
// The Book's selects name one country, grape or colour; the atlas's chips
// name several. Both are honoured and the page keeps them as one choice:
// the wine must fall under one of the values chosen, whichever control
// chose them.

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
  // The chips: any number of each, and the rating buckets by key.
  countries: string[]
  grapes: string[]
  colours: string[]
  ratings: string[]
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
  countries: [],
  grapes: [],
  colours: [],
  ratings: [],
}

// The three fields a select and a set of chips share, each with the key of
// its set.
export const SHARED = { country: 'countries', grape: 'grapes', colour: 'colours' } as const

export type Shared = keyof typeof SHARED

// Every value chosen for a field, by the select or by the chips.
export function chosen(f: Filters, field: Shared): string[] {
  const set = f[SHARED[field]]
  return f[field] && !set.includes(f[field]) ? [f[field], ...set] : set
}

// What the select shows: the one value chosen, or nothing where none or
// several are.
export function single(f: Filters, field: Shared): string {
  const values = chosen(f, field)
  return values.length === 1 ? values[0] : ''
}

// The select names one value, or none, and replaces whatever was chosen.
export function choose(f: Filters, field: Shared, value: string): Filters {
  return { ...f, [field]: value, [SHARED[field]]: [] }
}

// A chip adds its value to those chosen, or takes it away.
export function toggle(f: Filters, field: Shared, value: string): Filters {
  const values = chosen(f, field)
  const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value]
  return { ...f, [field]: '', [SHARED[field]]: next }
}

export function toggleRating(f: Filters, key: string): Filters {
  const next = f.ratings.includes(key) ? f.ratings.filter((k) => k !== key) : [...f.ratings, key]
  return { ...f, ratings: next }
}

// The rating chips: one for each rating in the record, to the tenth, highest
// first. A record with more than ten keeps the nine highest and gathers the
// rest under the last chip, as the published leaf does with its own.
export const UNDER = 'under'
const OWN = 9

export interface Bucket {
  key: string
  label: string
  count: number
}

const tenth = (rating: number) => (Math.round(rating * 10) / 10).toFixed(1)

function gathered(entries: Entry[]): { own: string[]; rest: string | undefined } {
  const values = [...new Set(entries.map((e) => tenth(e.rating)))].sort((a, b) => Number(b) - Number(a))
  return values.length <= OWN + 1 ? { own: values, rest: undefined } : { own: values.slice(0, OWN), rest: values[OWN] }
}

function bucketKey(rating: number, own: string[]): string {
  const key = tenth(rating)
  return own.includes(key) ? key : UNDER
}

export function ratingBuckets(entries: Entry[]): Bucket[] {
  const { own, rest } = gathered(entries)
  const counts = new Map<string, number>()
  for (const e of entries) {
    const key = bucketKey(e.rating, own)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const buckets = own.map((key) => ({ key, label: key, count: counts.get(key) ?? 0 }))
  if (rest !== undefined) buckets.push({ key: UNDER, label: `≤ ${rest}`, count: counts.get(UNDER) ?? 0 })
  return buckets
}

// A chip's values with how many wines carry each, the most recorded first
// and equal counts by name.
export function countsOf(values: (string | undefined)[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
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

const among = (values: string[], value: string | undefined) =>
  values.length === 0 || (value !== undefined && values.includes(value))

// While either vintage bound is set, a wine whose vintage is NV is excluded,
// as the leaf excludes it. The rating chips are read against the record
// given, which is the whole of it.
export function filterEntries(entries: Entry[], f: Filters): Entry[] {
  const countries = chosen(f, 'country')
  const grapes = chosen(f, 'grape')
  const colours = chosen(f, 'colour')
  const own = f.ratings.length ? gathered(entries).own : []
  const search = key(f.search)
  const ratingMin = bound(f.ratingMin)
  const ratingMax = bound(f.ratingMax)
  const vintageMin = bound(f.vintageMin)
  const vintageMax = bound(f.vintageMax)
  const vintageBounded = vintageMin !== undefined || vintageMax !== undefined
  return entries.filter(
    (e) =>
      (!search || SEARCHED.some((field) => e[field] && key(e[field]).includes(search))) &&
      among(countries, e.country) &&
      among(grapes, e.grape) &&
      (!f.region || e.region === f.region) &&
      among(colours, e.colour) &&
      (f.ratings.length === 0 || f.ratings.includes(bucketKey(e.rating, own))) &&
      within(e.rating, ratingMin, ratingMax) &&
      (!vintageBounded || (e.vintage !== 'NV' && within(Number(e.vintage), vintageMin, vintageMax))),
  )
}

export function isFiltered(f: Filters): boolean {
  return (Object.keys(NO_FILTERS) as (keyof Filters)[]).some((k) => {
    const value = f[k]
    return typeof value === 'string' ? value !== '' : value.length > 0
  })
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
