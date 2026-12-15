import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Entry } from '../src/entries/entry.ts'
import {
  chosen,
  choose,
  countsOf,
  DEFAULT_SORT,
  filterEntries,
  isFiltered,
  nextSort,
  NO_FILTERS,
  optionsOf,
  ratingBuckets,
  single,
  sortEntries,
  statsOf,
  toggle,
  toggleRating,
  UNDER,
  type Filters,
  type Sort,
} from '../src/book/filter.ts'

const RATING_DOWN: Sort = { field: 'rating', direction: 'desc' }
const RATING_UP: Sort = { field: 'rating', direction: 'asc' }

// The Book's filter panel, over entries built in memory. Nothing here is
// written through the seam or placed in any store.

function entry(fields: Partial<Entry>, n = 0): Entry {
  return {
    id: `synthetic-${n}`,
    codex: 'synthetic',
    schemaVersion: 1,
    updatedAt: '2026-11-07T00:00:00.000Z',
    producer: 'Producer',
    wine: 'Wine',
    vintage: '2019',
    rating: 8,
    ...fields,
  }
}

const PLACES: [string, string][] = [
  ['France', 'Burgundy'], ['France', 'Bordeaux'], ['France', 'Loire'],
  ['Italy', 'Piedmont'], ['Italy', 'Tuscany'], ['Spain', 'Rioja'],
  ['Germany', 'Mosel'], ['Austria', 'Wachau'], ['Portugal', 'Douro'],
]
const GRAPES: [string, string][] = [
  ['Pinot Noir', 'red'], ['Chardonnay', 'white'], ['Nebbiolo', 'red'],
  ['Riesling', 'white'], ['Tempranillo', 'red'], ['Grüner Veltliner', 'white'],
  ['Champagne Blend', 'sparkling'], ['Grenache', 'rosé'],
]

// A few hundred entries, varied in every field the panel reads.
function synthetic(count: number): Entry[] {
  return Array.from({ length: count }, (_, n) => {
    const [country, region] = PLACES[n % PLACES.length]
    const [grape, colour] = GRAPES[n % GRAPES.length]
    return entry({
      producer: `Producer ${n % 97}`,
      wine: `Cuvée ${n}`,
      vintage: String(1990 + (n % 35)),
      rating: (n * 37 % 101) / 10,
      grape,
      colour,
      country,
      region,
      dateTasted: `20${10 + (n % 16)}-0${1 + (n % 9)}-1${n % 10}`,
    }, n)
  })
}

test('search reaches producer, wine, region, country and grape, ignoring case', () => {
  const entries = [
    entry({ producer: 'Domaine Leflaive' }, 1),
    entry({ wine: 'Clos de Bèze' }, 2),
    entry({ region: 'Mosel' }, 3),
    entry({ country: 'Austria' }, 4),
    entry({ grape: 'Grüner Veltliner' }, 5),
    entry({ vintage: '2015' }, 6),
  ]
  const ids = (search: string) => filterEntries(entries, { ...NO_FILTERS, search }).map((e) => e.id)
  assert.deepEqual(ids('leflaive'), ['synthetic-1'])
  assert.deepEqual(ids(' BÈZE '), ['synthetic-2'])
  assert.deepEqual(ids('mos'), ['synthetic-3'])
  assert.deepEqual(ids('austria'), ['synthetic-4'])
  assert.deepEqual(ids('grüner'), ['synthetic-5'])
  assert.deepEqual(ids('2015'), [])
  assert.equal(ids('').length, entries.length)
})

test('options come from the member\'s own values, and a country narrows regions', () => {
  const entries = [
    entry({ country: 'France', region: 'Burgundy', grape: 'Pinot Noir', colour: 'red', rating: 9.2 }, 1),
    entry({ country: 'France', region: 'Loire', rating: 7.9 }, 2),
    entry({ country: 'Italy', region: 'Piedmont', rating: 9.0 }, 3),
    entry({ rating: 6.5 }, 4),
  ]
  const all = optionsOf(entries, '')
  assert.deepEqual(all.country, ['France', 'Italy'])
  assert.deepEqual(all.region, ['Burgundy', 'Loire', 'Piedmont'])
  assert.deepEqual(all.grape, ['Pinot Noir'])
  assert.deepEqual(all.colour, ['red'])
  assert.equal('rating' in all, false)
  assert.deepEqual(optionsOf(entries, 'France').region, ['Burgundy', 'Loire'])
  assert.deepEqual(optionsOf(entries, 'Italy').region, ['Piedmont'])
  assert.deepEqual(optionsOf([], '').country, [])
})

test('every control narrows, and the sort orders what remains', () => {
  const entries = synthetic(400)
  const f = { ...NO_FILTERS, country: 'France', colour: 'red', ratingMin: '5' }
  const shown = filterEntries(entries, f)
  assert.ok(shown.length > 0 && shown.length < entries.length)
  assert.ok(shown.every((e) => e.country === 'France' && e.colour === 'red' && e.rating >= 5))
  assert.equal(filterEntries(entries, { ...f, region: 'Rioja' }).length, 0)

  const down = sortEntries(shown, RATING_DOWN)
  const up = sortEntries(shown, RATING_UP)
  for (let i = 1; i < down.length; i++) {
    assert.ok(down[i - 1].rating >= down[i].rating)
    assert.ok(up[i - 1].rating <= up[i].rating)
  }
  assert.equal(filterEntries(entries, NO_FILTERS).length, entries.length)
})

test('equal ratings break by date tasted, newest first, undated last, in both rating directions', () => {
  const entries = [
    entry({ rating: 8, dateTasted: '2024-01-01' }, 1),
    entry({ rating: 8 }, 2),
    entry({ rating: 8, dateTasted: '2026-01-01' }, 3),
    entry({ rating: 9 }, 4),
  ]
  assert.deepEqual(sortEntries(entries, RATING_DOWN).map((e) => e.id),
    ['synthetic-4', 'synthetic-3', 'synthetic-1', 'synthetic-2'])
  assert.deepEqual(sortEntries(entries, RATING_UP).map((e) => e.id),
    ['synthetic-3', 'synthetic-1', 'synthetic-2', 'synthetic-4'])
})

test('the rating range bounds both ends, inclusively, and an empty end is no bound', () => {
  const entries = [6.9, 7.0, 8.5, 9.2, 9.3].map((rating, n) => entry({ rating }, n))
  const ratings = (ratingMin: string, ratingMax: string) =>
    filterEntries(entries, { ...NO_FILTERS, ratingMin, ratingMax }).map((e) => e.rating)
  assert.deepEqual(ratings('7', '9.2'), [7.0, 8.5, 9.2])
  assert.deepEqual(ratings('9.2', ''), [9.2, 9.3])
  assert.deepEqual(ratings('', '7'), [6.9, 7.0])
  assert.deepEqual(ratings('', ''), [6.9, 7.0, 8.5, 9.2, 9.3])
  assert.deepEqual(ratings('9.5', '9'), [])
})

test('the vintage range bounds both ends, and NV is excluded while either bound is set', () => {
  const entries = ['2010', '2015', 'NV', '2019', '2021'].map((vintage, n) => entry({ vintage }, n))
  const vintages = (vintageMin: string, vintageMax: string) =>
    filterEntries(entries, { ...NO_FILTERS, vintageMin, vintageMax }).map((e) => e.vintage)
  assert.deepEqual(vintages('2015', '2019'), ['2015', '2019'])
  assert.deepEqual(vintages('2015', ''), ['2015', '2019', '2021'])
  assert.deepEqual(vintages('', '2015'), ['2010', '2015'])
  assert.deepEqual(vintages('1900', '2100'), ['2010', '2015', '2019', '2021'])
  assert.deepEqual(vintages('', ''), ['2010', '2015', 'NV', '2019', '2021'])
})

test('a bound counts as filtering, and the sort is not a filter', () => {
  assert.equal(isFiltered(NO_FILTERS), false)
  assert.equal(isFiltered({ ...NO_FILTERS, vintageMax: '2015' }), true)
  assert.equal(isFiltered({ ...NO_FILTERS, ratingMin: '9' }), true)
  assert.equal('sort' in NO_FILTERS, false)
})

test('the Book opens at date tasted, newest first, and a field opens in the leaf\'s direction', () => {
  assert.deepEqual(DEFAULT_SORT, { field: 'tasted', direction: 'desc' })
  // A numeric field opens descending, a text field ascending.
  assert.deepEqual(nextSort(DEFAULT_SORT, 'vintage'), { field: 'vintage', direction: 'desc' })
  assert.deepEqual(nextSort(DEFAULT_SORT, 'producer'), { field: 'producer', direction: 'asc' })
  assert.deepEqual(nextSort(DEFAULT_SORT, 'rating'), RATING_DOWN)
  // The active field reverses, and reverses back.
  const once = nextSort({ field: 'producer', direction: 'asc' }, 'producer')
  assert.deepEqual(once, { field: 'producer', direction: 'desc' })
  assert.deepEqual(nextSort(once, 'producer'), { field: 'producer', direction: 'asc' })
  assert.deepEqual(nextSort(DEFAULT_SORT, 'tasted'), { field: 'tasted', direction: 'asc' })
  assert.deepEqual(nextSort(RATING_DOWN, 'rating'), RATING_UP)
})

test('a field other than rating orders with rating descending beneath it', () => {
  const entries = [
    entry({ region: 'Mosel', rating: 8.1 }, 1),
    entry({ region: 'Burgundy', rating: 8.4 }, 2),
    entry({ region: 'Mosel', rating: 9.6 }, 3),
    entry({ region: 'Burgundy', rating: 9.1 }, 4),
    entry({ region: 'Douro', rating: 7.0 }, 5),
  ]
  const ids = (direction: 'asc' | 'desc') =>
    sortEntries(entries, { field: 'region', direction }).map((e) => e.id)
  assert.deepEqual(ids('asc'), ['synthetic-4', 'synthetic-2', 'synthetic-5', 'synthetic-3', 'synthetic-1'])
  assert.deepEqual(ids('desc'), ['synthetic-3', 'synthetic-1', 'synthetic-5', 'synthetic-4', 'synthetic-2'])
})

test('an entry missing the chosen field sorts last in either direction, rating descending among them', () => {
  const entries = [
    entry({ country: 'Italy', rating: 8 }, 1),
    entry({ rating: 7 }, 2),
    entry({ country: 'Austria', rating: 9 }, 3),
    entry({ rating: 9.5 }, 4),
    entry({ country: '', rating: 8.5 }, 5),
  ]
  const ids = (direction: 'asc' | 'desc') =>
    sortEntries(entries, { field: 'country', direction }).map((e) => e.id)
  assert.deepEqual(ids('asc'), ['synthetic-3', 'synthetic-1', 'synthetic-4', 'synthetic-5', 'synthetic-2'])
  assert.deepEqual(ids('desc'), ['synthetic-1', 'synthetic-3', 'synthetic-4', 'synthetic-5', 'synthetic-2'])
})

test('under Vintage a wine whose vintage is NV sorts with the missing, last in either direction', () => {
  const entries = [
    entry({ vintage: 'NV', rating: 9 }, 1),
    entry({ vintage: '2015', rating: 8 }, 2),
    entry({ vintage: 'NV', rating: 9.5 }, 3),
    entry({ vintage: '2019', rating: 7 }, 4),
  ]
  const ids = (direction: 'asc' | 'desc') =>
    sortEntries(entries, { field: 'vintage', direction }).map((e) => e.id)
  assert.deepEqual(ids('desc'), ['synthetic-4', 'synthetic-2', 'synthetic-3', 'synthetic-1'])
  assert.deepEqual(ids('asc'), ['synthetic-2', 'synthetic-4', 'synthetic-3', 'synthetic-1'])
})

test('under Tasted an undated entry sorts last in either direction', () => {
  const entries = [
    entry({ dateTasted: '2025-03-01', rating: 8 }, 1),
    entry({ rating: 9.9 }, 2),
    entry({ dateTasted: '2026-06-01', rating: 7 }, 3),
  ]
  const ids = (direction: 'asc' | 'desc') =>
    sortEntries(entries, { field: 'tasted', direction }).map((e) => e.id)
  assert.deepEqual(ids('desc'), ['synthetic-3', 'synthetic-1', 'synthetic-2'])
  assert.deepEqual(ids('asc'), ['synthetic-1', 'synthetic-3', 'synthetic-2'])
})

test('the stats row counts the whole record, present values only, grapes as written', () => {
  const entries = [
    entry({ country: 'France', region: 'Burgundy', grape: 'Pinot Noir', rating: 9.2 }, 1),
    entry({ country: 'France', region: 'Loire', grape: 'Chenin Blanc', rating: 8.8 }, 2),
    entry({ country: 'Italy', region: 'Piedmont', grape: 'Nebbiolo', rating: 9.5 }, 3),
    entry({ country: 'Italy', region: 'Piedmont', grape: 'Pinot Noir', rating: 7.0 }, 4),
    // No country, region or grape: counted as a wine and in the average,
    // and adding nothing to the three distinct counts.
    entry({ rating: 8.0 }, 5),
  ]
  assert.deepEqual(statsOf(entries), {
    wines: 5,
    countries: 2,
    regions: 3,
    grapes: 3,
    average: (9.2 + 8.8 + 9.5 + 7.0 + 8.0) / 5,
  })
  assert.equal(statsOf(entries).average!.toFixed(2), '8.50')
  // A filter leaves the figures as they are: they are taken over the record.
  assert.ok(filterEntries(entries, { ...NO_FILTERS, country: 'Italy' }).length < entries.length)
  assert.deepEqual(statsOf([]), { wines: 0, countries: 0, regions: 0, grapes: 0, average: undefined })
})

test('a few hundred entries filter and sort within a frame', () => {
  const entries = synthetic(400)
  const passes = [
    NO_FILTERS,
    { ...NO_FILTERS, search: 'cuvée 1' },
    { ...NO_FILTERS, country: 'Italy', region: 'Tuscany' },
    { ...NO_FILTERS, grape: 'Riesling', ratingMin: '7', vintageMax: '2015' },
  ]
  const sorts: Sort[] = [DEFAULT_SORT, RATING_UP, { field: 'producer', direction: 'asc' }, { field: 'tasted', direction: 'desc' }]
  const times: number[] = []
  for (let round = 0; round < 25; round++) {
    for (const [i, f] of passes.entries()) {
      const start = performance.now()
      optionsOf(entries, f.country)
      sortEntries(filterEntries(entries, f), sorts[i])
      times.push(performance.now() - start)
    }
  }
  times.sort((a, b) => a - b)
  const median = times[Math.floor(times.length / 2)]
  const worst = times[times.length - 1]
  assert.ok(median < 16, `median ${median.toFixed(2)} ms`)
  assert.ok(worst < 50, `worst ${worst.toFixed(2)} ms`)
})

// The chips: several values of a field at once, kept as one choice with the
// select that names one.

test('a chip adds its value to those chosen and takes it away again', () => {
  const france = toggle(NO_FILTERS, 'country', 'France')
  assert.deepEqual(chosen(france, 'country'), ['France'])
  const both = toggle(france, 'country', 'Italy')
  assert.deepEqual(chosen(both, 'country'), ['France', 'Italy'])
  assert.deepEqual(chosen(toggle(both, 'country', 'France'), 'country'), ['Italy'])
  assert.equal(isFiltered(france), true)
  assert.equal(isFiltered(toggle(france, 'country', 'France')), false)
})

test('the select shows the one value chosen, and nothing where none or several are', () => {
  const france = toggle(NO_FILTERS, 'country', 'France')
  assert.equal(single(NO_FILTERS, 'country'), '')
  assert.equal(single(france, 'country'), 'France')
  assert.equal(single(toggle(france, 'country', 'Italy'), 'country'), '')
})

test('the select replaces whatever the chips chose, and a chip keeps what the select chose', () => {
  const two = toggle(toggle(NO_FILTERS, 'grape', 'Riesling'), 'grape', 'Syrah')
  assert.deepEqual(chosen(choose(two, 'grape', 'Nebbiolo'), 'grape'), ['Nebbiolo'])
  assert.deepEqual(chosen(choose(two, 'grape', ''), 'grape'), [])
  const picked = choose(NO_FILTERS, 'colour', 'red')
  assert.deepEqual(chosen(toggle(picked, 'colour', 'white'), 'colour'), ['red', 'white'])
  assert.deepEqual(chosen(toggle(picked, 'colour', 'red'), 'colour'), [])
})

test('several values of a field keep a wine under any of them; fields still narrow each other', () => {
  const entries = [
    entry({ country: 'France', grape: 'Pinot Noir', colour: 'red' }, 1),
    entry({ country: 'Italy', grape: 'Nebbiolo', colour: 'red' }, 2),
    entry({ country: 'Austria', grape: 'Riesling', colour: 'white' }, 3),
    entry({}, 4),
  ]
  const ids = (f: Filters) => filterEntries(entries, f).map((e) => e.id)
  const two = toggle(toggle(NO_FILTERS, 'country', 'France'), 'country', 'Austria')
  assert.deepEqual(ids(two), [entries[0].id, entries[2].id])
  assert.deepEqual(ids(toggle(two, 'colour', 'white')), [entries[2].id])
  // A value from the select and one from a chip are one choice.
  assert.deepEqual(ids({ ...NO_FILTERS, country: 'Italy', countries: ['France'] }), [entries[0].id, entries[1].id])
})

test('the rating chips: one for each rating, and past ten the nine highest with the rest gathered', () => {
  const few = [9.5, 9.5, 8.0, 7.26].map((rating, n) => entry({ rating }, n))
  assert.deepEqual(ratingBuckets(few), [
    { key: '9.5', label: '9.5', count: 2 },
    { key: '8.0', label: '8.0', count: 1 },
    { key: '7.3', label: '7.3', count: 1 },
  ])
  const many = [10, 9.9, 9.8, 9.7, 9.6, 9.5, 9.4, 9.3, 9.2, 9.1, 9.0, 8.9, 9.2].map((rating, n) => entry({ rating }, n))
  const buckets = ratingBuckets(many)
  assert.deepEqual(buckets.map((b) => b.label), ['10.0', '9.9', '9.8', '9.7', '9.6', '9.5', '9.4', '9.3', '9.2', '≤ 9.1'])
  assert.equal(buckets[8].count, 2)
  assert.equal(buckets[9].count, 3)
  assert.equal(buckets.reduce((sum, b) => sum + b.count, 0), many.length)
  const ratings = (f: Filters) => filterEntries(many, f).map((e) => e.rating)
  assert.deepEqual(ratings(toggleRating(NO_FILTERS, UNDER)), [9.1, 9.0, 8.9])
  assert.deepEqual(ratings(toggleRating(toggleRating(NO_FILTERS, '9.2'), '10.0')), [10, 9.2, 9.2])
  assert.deepEqual(toggleRating(toggleRating(NO_FILTERS, '9.2'), '9.2').ratings, [])
  assert.equal(ratingBuckets([]).length, 0)
})

test('a chip row counts the wines under each value, the most recorded first', () => {
  assert.deepEqual(countsOf(['Italy', 'France', undefined, 'France', '', 'Austria']), [
    ['France', 2],
    ['Austria', 1],
    ['Italy', 1],
  ])
})
