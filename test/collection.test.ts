import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Entry } from '../src/entries/entry.ts'
import {
  collectionOf,
  ENTRIES,
  meanOf,
  worldsOf,
  type Collection,
  type Count,
  type Mean,
} from '../src/collection/views.ts'

// The Collection's threshold and arithmetic, over entries built in memory
// and the carried classifications as they stand. Nothing here is written
// through the seam or placed in any store, and nothing here draws a chart.

const WORLDS = worldsOf(
  JSON.parse(readFileSync(new URL('../src/reference/region-classifications.json', import.meta.url), 'utf8')),
)

function entry(fields: Partial<Entry>, n = 0): Entry {
  return {
    id: `synthetic-${n}`,
    codex: 'synthetic',
    schemaVersion: 1,
    updatedAt: '2026-11-08T00:00:00.000Z',
    producer: 'Producer',
    wine: 'Wine',
    vintage: '2019',
    rating: 8,
    ...fields,
  }
}

const sum = (bars: { count: number }[]) => bars.reduce((n, b) => n + b.count, 0)

// A count closes when its groups and its unnamed make the wines.
function assertCountCloses(count: Count, wines: number, what: string) {
  assert.equal(sum(count.bars) + count.unnamed, wines, what)
}

// A mean closes when its drawn bars and its unnamed make the wines.
function assertMeanCloses(mean: Mean, wines: number, what: string) {
  assert.equal(sum(mean.bars) + mean.unnamed, wines, what)
}

// Means are compared to a hand-worked fraction, not to the last place.
function assertNear(actual: number, expected: number, what: string) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} against ${expected}`)
}

function assertCloses(c: Collection) {
  for (const k of ['ratings', 'colours', 'vintages', 'countries', 'regions', 'grapes'] as const) {
    assertCountCloses(c[k], c.wines, k)
  }
  assertMeanCloses(c.byCountry, c.wines, 'byCountry')
  assertMeanCloses(c.byGrape, c.wines, 'byGrape')
}

test('the threshold is the record\'s: ten entries', () => {
  assert.equal(ENTRIES, 10)
})

// One wine from Greece at 10.0, five from Italy at 9.5, and four with no
// country at 6.0. The global mean is taken over all ten, the four unnamed
// among them: (10 + 5 × 9.5 + 4 × 6) / 10 = 81.5 / 10 = 8.15. With m = 5:
//   Greece  (1 × 10  + 5 × 8.15) / (1 + 5) = 50.75 / 6
//   Italy   (5 × 9.5 + 5 × 8.15) / (5 + 5) = 88.25 / 10 = 8.825
// Greece's raw mean stands above Italy's, and its adjusted mean below.
const SHRUNK = [
  entry({ country: 'Greece', rating: 10 }, 0),
  ...[1, 2, 3, 4, 5].map((n) => entry({ country: 'Italy', rating: 9.5 }, n)),
  ...[6, 7, 8, 9].map((n) => entry({ rating: 6 }, n)),
]

test('each mean is shrunk toward the global mean, the unnamed counted in it', () => {
  const mean = meanOf(SHRUNK, 'country')
  const [italy, greece] = mean.bars
  assertNear(italy.mean, 8.825, 'Italy adjusted')
  assertNear(greece.mean, 50.75 / 6, 'Greece adjusted')
  assert.equal(mean.unnamed, 4)
  assertMeanCloses(mean, 10, 'country')
})

test('a category of one wine is drawn', () => {
  const mean = meanOf(SHRUNK, 'country')
  assert.equal(mean.bars.find((b) => b.label === 'Greece')?.count, 1)
})

test('the bars run by adjusted mean, highest first, not by raw mean', () => {
  const mean = meanOf(SHRUNK, 'country')
  assert.deepEqual(mean.bars.map((b) => b.label), ['Italy', 'Greece'])
  assert.ok(mean.bars[1].raw > mean.bars[0].raw)
})

test('each bar carries its raw mean and its count beside the adjusted', () => {
  const mean = meanOf(SHRUNK, 'country')
  assert.deepEqual(mean.bars.map((b) => [b.label, b.raw, b.count]), [['Italy', 9.5, 5], ['Greece', 10, 1]])
})

test('the arithmetic closes when entries carry no country and no grape', () => {
  const c = collectionOf([
    entry({ country: 'France', region: 'Burgundy', grape: 'Pinot Noir', colour: 'red', rating: 9.2 }, 0),
    entry({ country: 'France', region: 'Burgundy', grape: 'Pinot Noir', colour: 'red', rating: 8.8 }, 1),
    entry({ country: 'France', grape: 'Chardonnay', colour: 'white', vintage: 'NV' }, 2),
    entry({ country: 'Italy', region: 'Piedmont' }, 3),
    entry({ grape: 'Riesling', colour: 'white' }, 4),
    entry({}, 5),
    entry({ region: 'Mosel' }, 6),
  ])
  assert.equal(c.wines, 7)
  assert.deepEqual(c.countries, { bars: [{ label: 'France', count: 3 }, { label: 'Italy', count: 1 }], unnamed: 3 })
  assert.deepEqual(c.grapes.unnamed, 3)
  assert.deepEqual(c.byCountry.bars.map((b) => [b.label, b.count]), [['France', 3], ['Italy', 1]])
  assert.equal(c.byCountry.unnamed, 3)
  // Chardonnay and Riesling hold one wine each at 8.0, so their adjusted
  // means are equal and they fall to the count, then the name.
  assert.deepEqual(c.byGrape.bars.map((b) => [b.label, b.count, b.raw]), [
    ['Pinot Noir', 2, 9],
    ['Chardonnay', 1, 8],
    ['Riesling', 1, 8],
  ])
  assert.equal(c.byGrape.unnamed, 3)
  assertCloses(c)
})

test('the counts have no floor: a group of one is drawn', () => {
  const c = collectionOf([entry({ country: 'Greece', grape: 'Assyrtiko', region: 'Santorini', colour: 'white' })])
  for (const k of ['countries', 'regions', 'grapes', 'colours'] as const) {
    assert.deepEqual(c[k].bars.map((b) => b.count), [1], k)
  }
})

test('ratings run highest first, vintages earliest first with NV last', () => {
  const c = collectionOf(
    [['2015', 8.5], ['NV', 9], ['2009', 8.5], ['2015', 10], ['1998', 7.1]].map(([vintage, rating], n) =>
      entry({ vintage: vintage as string, rating: rating as number }, n)),
  )
  assert.deepEqual(c.ratings.bars.map((b) => [b.label, b.count]), [['10.0', 1], ['9.0', 1], ['8.5', 2], ['7.1', 1]])
  assert.deepEqual(c.vintages.bars.map((b) => b.label), ['1998', '2009', '2015', 'NV'])
  assertCloses(c)
})

test('groups are the stored value exactly: spellings are not merged', () => {
  const c = collectionOf(['France', 'france', 'France '].map((country, n) => entry({ country }, n)))
  assert.equal(c.countries.bars.length, 3)
  assertCloses(c)
})

test('the colour view reads the stored colour, not the grape', () => {
  const c = collectionOf([
    entry({ grape: 'Pinot Noir', colour: 'rosé' }, 0),
    entry({ grape: 'Pinot Noir' }, 1),
  ])
  assert.deepEqual(c.colours, { bars: [{ label: 'rosé', count: 1 }], unnamed: 1 })
})

test('the classifications are the carried file less its _source key, joined exactly', () => {
  assert.equal(WORLDS.has('_source'), false)
  assert.equal(WORLDS.get('Napa Valley'), 'New World')
  assert.equal(WORLDS.get('Burgundy'), 'Old World')
  assert.equal(WORLDS.get('napa valley'), undefined)
  assert.equal(WORLDS.get('Santorini'), undefined)
})
