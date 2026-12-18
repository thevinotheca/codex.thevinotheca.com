import { SIGNALS, signalsOf, type Maker, type Signal } from '../entries/maker.ts'

// The winemakers' filter panel, run in memory over the loaded book, as the
// wines' is. Every option is a value present in the member's own entries; a
// country narrows the regions offered to those recorded under it.
//
// There is no rating to filter or order by. The signals filter asks only
// whether a signal is marked: any of them, none of them, or one by name.

export const ANY_SIGNAL = 'any'
export const NO_SIGNAL = 'none'

export interface MakerFilters {
  search: string
  country: string
  region: string
  event: string
  // Empty, ANY_SIGNAL, NO_SIGNAL, or the key of one signal.
  signal: string
}

export const NO_MAKER_FILTERS: MakerFilters = { search: '', country: '', region: '', event: '', signal: '' }

export interface MakerOptions {
  country: string[]
  region: string[]
  event: string[]
}

function key(text: string): string {
  return text.trim().normalize('NFC').toLowerCase()
}

function distinct(values: (string | undefined)[]): string[] {
  const set = new Set<string>()
  for (const value of values) if (value) set.add(value)
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function makerOptionsOf(makers: Maker[], country: string): MakerOptions {
  return {
    country: distinct(makers.map((m) => m.country)),
    region: distinct(makers.filter((m) => !country || m.country === country).map((m) => m.region)),
    event: distinct(makers.map((m) => m.event)),
  }
}

const SEARCHED = ['name', 'estate', 'region', 'country', 'event'] as const

function signalled(maker: Maker, signal: string): boolean {
  const on = signalsOf(maker)
  if (signal === '') return true
  if (signal === ANY_SIGNAL) return on.length > 0
  if (signal === NO_SIGNAL) return on.length === 0
  return on.includes(signal as Signal)
}

export function filterMakers(makers: Maker[], f: MakerFilters): Maker[] {
  const search = key(f.search)
  return makers.filter(
    (m) =>
      (!search || SEARCHED.some((field) => m[field] && key(m[field]).includes(search))) &&
      (!f.country || m.country === f.country) &&
      (!f.region || m.region === f.region) &&
      (!f.event || m.event === f.event) &&
      signalled(m, f.signal),
  )
}

export function isMakerFiltered(f: MakerFilters): boolean {
  return (Object.keys(NO_MAKER_FILTERS) as (keyof MakerFilters)[]).some((k) => f[k] !== '')
}

// The sort row: six fields, each toggling its direction. The book opens at
// the date met, newest first. No field orders by a signal: the signals are
// not a rank.

export const MAKER_SORT_FIELDS = ['name', 'estate', 'region', 'country', 'event', 'met'] as const

export type MakerSortField = (typeof MAKER_SORT_FIELDS)[number]

export type Direction = 'asc' | 'desc'

export interface MakerSort {
  field: MakerSortField
  direction: Direction
}

export const MAKER_OPENING: Record<MakerSortField, Direction> = {
  name: 'asc',
  estate: 'asc',
  region: 'asc',
  country: 'asc',
  event: 'asc',
  met: 'desc',
}

export const DEFAULT_MAKER_SORT: MakerSort = { field: 'met', direction: MAKER_OPENING.met }

export function nextMakerSort(sort: MakerSort, field: MakerSortField): MakerSort {
  return field === sort.field
    ? { field, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
    : { field, direction: MAKER_OPENING[field] }
}

function valueOf(m: Maker, field: MakerSortField): string | undefined {
  return (field === 'met' ? m.dateMet : m[field]) || undefined
}

const byName = (a: Maker, b: Maker) => a.name.localeCompare(b.name)

// The chosen field in its direction; equal values by name. A winemaker
// missing the chosen field sorts last in either direction, those entries by
// name among themselves. Dates are ISO, so they compare as strings.
export function sortMakers(makers: Maker[], sort: MakerSort): Maker[] {
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...makers].sort((a, b) => {
    const av = valueOf(a, sort.field)
    const bv = valueOf(b, sort.field)
    if (av === undefined || bv === undefined) {
      if (av !== undefined) return -1
      if (bv !== undefined) return 1
      return byName(a, b)
    }
    return sign * av.localeCompare(bv) || byName(a, b)
  })
}

// The stats row, over the whole record: the published leaf's five figures.
// Signals noted counts every signal marked, across every entry.
export interface MakerStats {
  makers: number
  countries: number
  regions: number
  events: number
  signals: number
}

export function makerStatsOf(makers: Maker[]): MakerStats {
  const count = (values: (string | undefined)[]) => new Set(values.filter((v) => v)).size
  return {
    makers: makers.length,
    countries: count(makers.map((m) => m.country)),
    regions: count(makers.map((m) => m.region)),
    events: count(makers.map((m) => m.event)),
    signals: makers.reduce((sum, m) => sum + signalsOf(m).length, 0),
  }
}

// A chip's values with how many winemakers carry each, the most recorded
// first and equal counts by name.
export function makerCountsOf(values: (string | undefined)[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

// How many winemakers carry each signal, in the signals' own order.
export function signalCountsOf(makers: Maker[]): [Signal, number][] {
  return SIGNALS.map((signal) => [signal, makers.filter((m) => m[signal] === true).length])
}
