import type { Entry } from '../entries/entry.ts'

// The Collection, computed in memory over the loaded book: six counts and
// two means. Entries are grouped on the stored value exactly. An entry with
// no value for a grouping is not put in a group of its own; it is counted in
// that view's unnamed line, so that the groups and the unnamed make the
// wines.
//
// The two means are shrunk, as the leaf's are, and every category is drawn,
// a category of one wine with the rest. Each bar carries its adjusted mean,
// its own arithmetic mean and its count. Neither the counts nor the means
// have a floor.

// The Collection opens at this many entries; it counts entries, not ratings.
// The section's line names it in words; a change here changes that line too.
export const ENTRIES = 10

// The leaf's Bayesian shrinkage, carried under Position 162: each category's
// mean is pulled toward the whole record's mean in proportion to how few
// wines it holds, so a category of one does not outrank a category of twenty.
const SHRINKAGE_M = 5

export interface Bar {
  label: string
  count: number
}

export interface Count {
  bars: Bar[]
  // Wines with no value for this grouping.
  unnamed: number
}

export interface MeanBar extends Bar {
  // The adjusted mean, which is drawn.
  mean: number
  // The category's own arithmetic mean.
  raw: number
}

export interface Mean {
  bars: MeanBar[]
  unnamed: number
}

export type World = 'Old World' | 'New World'

export interface Collection {
  wines: number
  ratings: Count
  colours: Count
  vintages: Count
  countries: Count
  regions: Count
  grapes: Count
  byCountry: Mean
  byGrape: Mean
}

type Field = 'country' | 'region' | 'grape' | 'colour'

function groups(entries: Entry[], value: (e: Entry) => string | undefined) {
  const map = new Map<string, Entry[]>()
  let unnamed = 0
  for (const e of entries) {
    const v = value(e)
    if (!v) {
      unnamed++
      continue
    }
    let group = map.get(v)
    if (!group) map.set(v, (group = []))
    group.push(e)
  }
  return { map, unnamed }
}

// Most first, equal counts alphabetically.
function byCount(a: Bar, b: Bar): number {
  return b.count - a.count || a.label.localeCompare(b.label)
}

export function countOf(entries: Entry[], field: Field): Count {
  const { map, unnamed } = groups(entries, (e) => e[field])
  const bars = [...map].map(([label, group]) => ({ label, count: group.length }))
  return { bars: bars.sort(byCount), unnamed }
}

const average = (entries: Entry[]) => entries.reduce((s, e) => s + e.rating, 0) / entries.length

// The global mean is taken over every entry passed in, those with no value
// for the grouping among them: they are named in no category, but they are
// part of the record whose mean the categories are pulled toward. Highest
// adjusted mean first.
export function meanOf(entries: Entry[], field: 'country' | 'grape'): Mean {
  const { map, unnamed } = groups(entries, (e) => e[field])
  const globalMean = average(entries)
  const bars: MeanBar[] = [...map].map(([label, group]) => {
    const n = group.length
    const raw = average(group)
    return { label, count: n, mean: (n * raw + SHRINKAGE_M * globalMean) / (n + SHRINKAGE_M), raw }
  })
  return { bars: bars.sort((a, b) => b.mean - a.mean || byCount(a, b)), unnamed }
}

// Every rating present, highest first.
function ratingsOf(entries: Entry[]): Count {
  const { map } = groups(entries, (e) => e.rating.toFixed(1))
  const bars = [...map].map(([label, group]) => ({ label, count: group.length }))
  return { bars: bars.sort((a, b) => Number(b.label) - Number(a.label)), unnamed: 0 }
}

// Every vintage present, earliest first, NV last.
function vintagesOf(entries: Entry[]): Count {
  const { map } = groups(entries, (e) => e.vintage)
  const year = (v: string) => (v === 'NV' ? Infinity : Number(v))
  const bars = [...map].map(([label, group]) => ({ label, count: group.length }))
  return { bars: bars.sort((a, b) => year(a.label) - year(b.label)), unnamed: 0 }
}

export function collectionOf(entries: Entry[]): Collection {
  return {
    wines: entries.length,
    ratings: ratingsOf(entries),
    colours: countOf(entries, 'colour'),
    vintages: vintagesOf(entries),
    countries: countOf(entries, 'country'),
    regions: countOf(entries, 'region'),
    grapes: countOf(entries, 'grape'),
    byCountry: meanOf(entries, 'country'),
    byGrape: meanOf(entries, 'grape'),
  }
}

// The carried classifications, less the _source key, as region to world.
// The join is exact, as the Atlas's is; a region the file does not hold
// resolves to nothing.
export function worldsOf(json: Record<string, unknown>): ReadonlyMap<string, World> {
  return new Map(
    Object.entries(json)
      .filter(([key]) => key !== '_source')
      .map(([region, c]) => [region, (c as { world: World }).world]),
  )
}
