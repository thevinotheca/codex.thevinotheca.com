import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { exportFile, importEntries, parseExport } from '../src/account/transfer.ts'
import { fromRow, toInsert, toUpdate } from '../src/backend/sync.ts'
import { plan } from '../src/backend/reconcile.ts'
import { MAKER_DOCUMENTS, MAKER_ECOSYSTEM } from '../src/book/documents.ts'
import { lookupOf } from '../src/atlas/pins.ts'
import {
  CODEX,
  CODICES,
  VINITORUM,
  newEntryId,
  signalsOf,
  specOf,
  validateMaker,
  type EntryDraft,
  type Maker,
  type MakerDraft,
} from '../src/entries/index.ts'
import { LocalEntryStore } from '../src/entries/local.ts'
import {
  ANY_SIGNAL,
  DEFAULT_MAKER_SORT,
  filterMakers,
  isMakerFiltered,
  makerOptionsOf,
  makerStatsOf,
  nextMakerSort,
  NO_MAKER_FILTERS,
  NO_SIGNAL,
  signalCountsOf,
  sortMakers,
} from '../src/makers/filter.ts'
import { makerAtlasOf, makerUnplacedLine } from '../src/makers/pins.ts'
import { makerCollectionOf, NO_SIGNALS } from '../src/makers/views.ts'
import { placesOf, type CommonList } from '../src/reference/places.ts'

// The winemakers' book: the entry, its storage beside the wines, its
// synchronisation, its export, and what its page computes.

function draft(fields: Partial<MakerDraft> = {}): MakerDraft {
  return { id: newEntryId(), name: 'Anne-Claude Leflaive', ...fields }
}

function wine(fields: Partial<EntryDraft> = {}): EntryDraft {
  return { id: newEntryId(), producer: 'Domaine Leflaive', wine: 'Puligny-Montrachet', vintage: '2019', rating: 8.5, ...fields }
}

function maker(fields: Partial<Maker> = {}): Maker {
  return {
    id: newEntryId(),
    codex: VINITORUM,
    schemaVersion: 1,
    updatedAt: '2026-12-18T10:00:00.000Z',
    name: 'Anne-Claude Leflaive',
    ...fields,
  }
}

test('the two codices are vini and vinitorum, and a winemaker is checked as a winemaker', () => {
  assert.equal(CODEX, 'vini')
  assert.equal(VINITORUM, 'vinitorum')
  assert.deepEqual([...CODICES], ['vini', 'vinitorum'])
  assert.ok(!specOf(VINITORUM).fields.includes('rating'))
  assert.ok(!specOf(VINITORUM).fields.includes('bio'))
  assert.ok(!specOf(CODEX).fields.includes('name'))
})

test('a winemaker needs a name and nothing else', () => {
  validateMaker({ name: 'Paul Draper' })
  assert.throws(() => validateMaker({ name: '' }), { message: 'Name is required.' })
  assert.throws(() => validateMaker({ name: '   ' }), { message: 'Name is required.' })
  assert.throws(() => validateMaker({} as never), { message: 'Name is required.' })
})

test('the date met is a real day, and not after today', () => {
  validateMaker({ name: 'A', dateMet: '2026-12-18' }, '2026-12-18')
  assert.throws(() => validateMaker({ name: 'A', dateMet: '2026-12-19' }, '2026-12-18'), {
    message: 'Date met cannot be in the future.',
  })
  assert.throws(() => validateMaker({ name: 'A', dateMet: '2026-02-30' }), /real date/)
  assert.throws(() => validateMaker({ name: 'A', dateMet: '18 December' }), /real date/)
})

test('a signal is marked or not marked, each by itself, and only true is on', () => {
  assert.deepEqual(signalsOf({ name: 'A' }), [])
  assert.deepEqual(signalsOf({ name: 'A', feltCloseTo: false, stayedWithMe: true }), ['stayedWithMe'])
  assert.deepEqual(
    signalsOf({ name: 'A', stayedWithMe: true, feltCloseTo: true, memorableEncounter: true }),
    ['feltCloseTo', 'memorableEncounter', 'stayedWithMe'],
  )
  assert.throws(() => validateMaker({ name: 'A', feltCloseTo: 'yes' as never }), /Felt close to/)
})

test('a winemaker is stored beside the wines and each book lists its own', async () => {
  const store = new LocalEntryStore({ name: 'makers-store' })
  const w = await store.createEntry(CODEX, wine())
  const m = await store.createEntry<Maker>(VINITORUM, draft({ estate: 'Domaine Leflaive', memorableEncounter: true }))
  assert.equal(m.codex, VINITORUM)
  assert.equal(m.schemaVersion, 1)
  assert.deepEqual((await store.listEntries(CODEX, { limit: 10 })).entries.map((e) => e.id), [w.id])
  assert.deepEqual((await store.listEntries<Maker>(VINITORUM, { limit: 10 })).entries, [m])
  assert.deepEqual(await store.getEntry<Maker>(m.id), m)
  assert.equal((await store.exportEntries()).length, 2)
  await store.close()
})

test('a winemaker without a name is refused, and a wine\'s fields are not a winemaker', async () => {
  const store = new LocalEntryStore({ name: 'makers-refused' })
  await assert.rejects(store.createEntry<Maker>(VINITORUM, draft({ name: ' ' })), { message: 'Name is required.' })
  await assert.rejects(store.createEntry(VINITORUM, wine()), { message: 'Name is required.' })
  assert.deepEqual(await store.exportEntries(), [])
  await store.close()
})

test('an edit changes a winemaker\'s own fields and no others, and a signal can be taken off', async () => {
  const store = new LocalEntryStore({ name: 'makers-update' })
  const m = await store.createEntry<Maker>(VINITORUM, draft({ feltCloseTo: true }))
  const edited = await store.updateEntry<Maker>(m.id, { event: 'Vinous Icons', feltCloseTo: false })
  assert.equal(edited.event, 'Vinous Icons')
  assert.equal(edited.feltCloseTo, false)
  assert.ok(edited.updatedAt > m.updatedAt)
  // A wine's patch reaches none of a winemaker's fields and adds none of a wine's.
  const patched = await store.updateEntry(m.id, { rating: 9, producer: 'X' })
  assert.ok(!('rating' in patched) && !('producer' in patched))
  await assert.rejects(store.updateEntry<Maker>(m.id, { name: '' }), { message: 'Name is required.' })
  await store.deleteEntry(m.id)
  await assert.rejects(store.updateEntry<Maker>(m.id, { event: 'Y' }), {
    message: 'This winemaker is no longer in your book.',
  })
  await store.close()
})

test('what a form suggests comes from its own book: a winemaker\'s country is never offered for a wine', async () => {
  const store = new LocalEntryStore({ name: 'makers-distinct' })
  await store.createEntry(CODEX, wine({ country: 'France', region: 'Burgundy' }))
  await store.createEntry<Maker>(VINITORUM, draft({ country: 'Chile', region: 'Itata Valley', estate: 'Pedro Parra y Familia', event: 'Terroir' }))
  const gone = await store.createEntry<Maker>(VINITORUM, draft({ estate: 'Gone Estate', event: 'Gone Event' }))
  await store.deleteEntry(gone.id)
  assert.deepEqual(await store.listDistinct(CODEX, 'country'), ['France'])
  assert.deepEqual(await store.listDistinct(CODEX, 'region'), ['Burgundy'])
  assert.deepEqual(await store.listDistinct(CODEX, 'estate'), [])
  assert.deepEqual(await store.listDistinct(VINITORUM, 'country'), ['Chile'])
  assert.deepEqual(await store.listDistinct(VINITORUM, 'estate'), ['Pedro Parra y Familia'])
  assert.deepEqual(await store.listDistinct(VINITORUM, 'event'), ['Terroir'])
  assert.deepEqual(await store.listDistinct(VINITORUM, 'producer'), [])
  await store.close()
})

test('a winemaker travels with its own fields, and comes back as it left', () => {
  const m = maker({
    estate: 'Dominus Estate',
    country: 'USA',
    region: 'Napa Valley',
    event: 'Empire State Wines',
    dateMet: '2026-10-19',
    feltCloseTo: false,
    memorableEncounter: true,
    stayedWithMe: true,
  })
  const row = toInsert(m)
  assert.equal(row.codex, 'vinitorum')
  assert.deepEqual(Object.keys(row).sort(), ['codex', 'deleted_at', 'id', 'payload', 'updated_at'])
  assert.deepEqual(Object.keys(row.payload).sort(), [
    'country', 'dateMet', 'estate', 'event', 'feltCloseTo', 'memorableEncounter', 'name', 'region', 'schemaVersion', 'stayedWithMe',
  ])
  assert.deepEqual(fromRow(row), m)
  assert.deepEqual(Object.keys(toUpdate(m)).sort(), ['deleted_at', 'payload', 'updated_at'])
})

test('a wine\'s row carries no winemaker\'s field, and a field its codex does not carry is dropped on the way back', () => {
  const stray = { ...maker(), rating: 9.9, bio: 'A long text.' } as unknown as Maker
  assert.ok(!('rating' in toInsert(stray).payload) && !('bio' in toInsert(stray).payload))
  const back = fromRow({
    id: stray.id,
    codex: 'vinitorum',
    updated_at: '2026-12-18T10:00:00+00:00',
    deleted_at: null,
    payload: { schemaVersion: 1, name: 'A', rating: 9.9, bio: 'A long text.' },
  })
  assert.deepEqual(back, { id: stray.id, codex: 'vinitorum', schemaVersion: 1, name: 'A', updatedAt: '2026-12-18T10:00:00.000Z' })
})

test('the reconciler plans wines and winemakers alike', () => {
  const local = [maker({ updatedAt: '2026-12-18T11:00:00.000Z' })]
  const remote = [{ ...local[0], updatedAt: '2026-12-18T10:00:00.000Z' }, maker()]
  const work = plan(local, remote)
  assert.deepEqual(work.update, local)
  assert.deepEqual(work.apply, [remote[1]])
  assert.deepEqual(work.insert, [])
})

test('the export holds both books, and an import writes each entry into its own', async () => {
  const phone = new LocalEntryStore({ name: 'makers-export-phone' })
  const w = await phone.createEntry(CODEX, wine({ grape: 'Chardonnay' }))
  const m = await phone.createEntry<Maker>(VINITORUM, draft({ event: 'Flatiron Wines', stayedWithMe: true }))
  const items = parseExport(await (await exportFile(phone)).text())
  await phone.close()
  assert.equal(items.length, 2)

  const mac = new LocalEntryStore({ name: 'makers-export-mac' })
  // A winemaker with no name in a file is refused, the rest written.
  items.push({ id: newEntryId(), codex: VINITORUM, event: 'Nameless' })
  assert.deepEqual(await importEntries(mac, items), { written: 2, skipped: 0, refused: 1 })
  assert.deepEqual(await importEntries(mac, items), { written: 0, skipped: 2, refused: 1 })
  assert.equal((await mac.getEntry(w.id))?.grape, 'Chardonnay')
  const back = await mac.getEntry<Maker>(m.id)
  assert.equal(back?.codex, VINITORUM)
  assert.equal(back?.event, 'Flatiron Wines')
  assert.equal(back?.stayedWithMe, true)
  await mac.close()
})

const BOOK: Maker[] = [
  maker({ name: 'Pedro Parra', estate: 'Pedro Parra y Familia', country: 'Chile', region: 'Itata Valley', event: 'Terroir', dateMet: '2025-06-02', feltCloseTo: true, stayedWithMe: true }),
  maker({ name: 'Christian Moueix', estate: 'Dominus Estate', country: 'USA', region: 'Napa Valley', event: 'Empire State Wines', dateMet: '2026-10-19', memorableEncounter: true }),
  maker({ name: 'Tim Mondavi', estate: 'Continuum Estate', country: 'USA', region: 'Napa Valley', event: 'Tribeca Wine Merchants', dateMet: '2026-10-07' }),
  maker({ name: 'Armin Tement', country: 'Austria', region: 'A Region The List Lacks', dateMet: '2025-05-05', feltCloseTo: true }),
  maker({ name: 'No Details' }),
]

const names = (makers: Maker[]) => makers.map((m) => m.name)

test('the filters narrow by search, country, region, event and signal', () => {
  const f = NO_MAKER_FILTERS
  assert.equal(isMakerFiltered(f), false)
  assert.equal(filterMakers(BOOK, f).length, 5)
  assert.deepEqual(names(filterMakers(BOOK, { ...f, search: ' dominus ' })), ['Christian Moueix'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, search: 'napa' })), ['Christian Moueix', 'Tim Mondavi'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, country: 'Austria' })), ['Armin Tement'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, region: 'Napa Valley', event: 'Tribeca Wine Merchants' })), ['Tim Mondavi'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, signal: ANY_SIGNAL })), ['Pedro Parra', 'Christian Moueix', 'Armin Tement'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, signal: NO_SIGNAL })), ['Tim Mondavi', 'No Details'])
  assert.deepEqual(names(filterMakers(BOOK, { ...f, signal: 'feltCloseTo' })), ['Pedro Parra', 'Armin Tement'])
  assert.equal(isMakerFiltered({ ...f, signal: NO_SIGNAL }), true)
})

test('the regions offered are those of the country chosen', () => {
  assert.deepEqual(makerOptionsOf(BOOK, '').country, ['Austria', 'Chile', 'USA'])
  assert.deepEqual(makerOptionsOf(BOOK, '').region, ['A Region The List Lacks', 'Itata Valley', 'Napa Valley'])
  assert.deepEqual(makerOptionsOf(BOOK, 'Chile').region, ['Itata Valley'])
  assert.deepEqual(makerOptionsOf(BOOK, '').event, ['Empire State Wines', 'Terroir', 'Tribeca Wine Merchants'])
})

test('the book opens at the date met, newest first, and an entry without the field sorts last either way', () => {
  assert.deepEqual(DEFAULT_MAKER_SORT, { field: 'met', direction: 'desc' })
  assert.deepEqual(names(sortMakers(BOOK, DEFAULT_MAKER_SORT)), [
    'Christian Moueix', 'Tim Mondavi', 'Pedro Parra', 'Armin Tement', 'No Details',
  ])
  const oldest = nextMakerSort(DEFAULT_MAKER_SORT, 'met')
  assert.deepEqual(oldest, { field: 'met', direction: 'asc' })
  assert.equal(names(sortMakers(BOOK, oldest)).at(-1), 'No Details')
  assert.deepEqual(nextMakerSort(DEFAULT_MAKER_SORT, 'name'), { field: 'name', direction: 'asc' })
  assert.deepEqual(names(sortMakers(BOOK, { field: 'name', direction: 'asc' })), [
    'Armin Tement', 'Christian Moueix', 'No Details', 'Pedro Parra', 'Tim Mondavi',
  ])
  // Equal values order by name; no estate sorts last.
  assert.deepEqual(names(sortMakers(BOOK, { field: 'region', direction: 'asc' })), [
    'Armin Tement', 'Pedro Parra', 'Christian Moueix', 'Tim Mondavi', 'No Details',
  ])
})

test('the stats count the whole record, and signals noted counts every mark', () => {
  assert.deepEqual(makerStatsOf(BOOK), { makers: 5, countries: 3, regions: 3, events: 3, signals: 4 })
  assert.deepEqual(makerStatsOf([]), { makers: 0, countries: 0, regions: 0, events: 0, signals: 0 })
  assert.deepEqual(signalCountsOf(BOOK), [['feltCloseTo', 2], ['memorableEncounter', 1], ['stayedWithMe', 1]])
})

test('the collection counts six ways, and no view is a mean or a rank', () => {
  const c = makerCollectionOf(BOOK)
  assert.equal(c.makers, 5)
  assert.deepEqual(c.countries, {
    bars: [{ label: 'USA', count: 2 }, { label: 'Austria', count: 1 }, { label: 'Chile', count: 1 }],
    unnamed: 1,
  })
  assert.deepEqual(c.years, { bars: [{ label: '2025', count: 2 }, { label: '2026', count: 2 }], unnamed: 1 })
  assert.deepEqual(c.events.unnamed, 2)
  assert.deepEqual(c.signals.bars, [
    { label: 'Felt close to', count: 2 },
    { label: 'Memorable encounter', count: 1 },
    { label: 'Stayed with me', count: 1 },
  ])
  assert.deepEqual(c.combinations.bars, [
    { label: NO_SIGNALS, count: 2 },
    { label: 'Felt close to', count: 1 },
    { label: 'Felt close to + Stayed with me', count: 1 },
    { label: 'Memorable encounter', count: 1 },
  ])
  assert.equal(c.combinations.bars.reduce((n, b) => n + b.count, 0), 5)
  assert.deepEqual(Object.keys(c).sort(), ['combinations', 'countries', 'events', 'makers', 'regions', 'signals', 'years'])
})

test('a winemaker stands where the region does, every pin alike, and one without a listed region is unplaced', () => {
  const common = JSON.parse(readFileSync(new URL('../src/reference/regions.common.json', import.meta.url), 'utf8'))
  const lookup = new Map([...placesOf(common.countries as CommonList), ...lookupOf({})])
  const atlas = makerAtlasOf(BOOK, lookup)
  assert.equal(atlas.makers, 5)
  assert.deepEqual(atlas.pins.map((p) => p.maker.name).sort(), ['Christian Moueix', 'Pedro Parra', 'Tim Mondavi'])
  assert.equal(atlas.unplaced, 2)
  assert.equal(makerUnplacedLine(atlas), '2 winemakers not placed')
  const napa = lookup.get('Napa Valley')!
  for (const pin of atlas.pins.filter((p) => p.maker.region === 'Napa Valley')) {
    assert.ok(Math.abs(pin.lat - napa.lat) <= 0.075 && Math.abs(pin.lng - napa.lng) <= 0.075)
  }
  // A pin carries a place and the entry, and nothing that varies with the signals.
  assert.deepEqual(Object.keys(atlas.pins[0]).sort(), ['lat', 'lng', 'maker'])
  assert.equal(makerUnplacedLine(makerAtlasOf([maker()], lookup)), '1 winemaker, none placed')
  assert.equal(makerUnplacedLine(makerAtlasOf([BOOK[0]], lookup)), undefined)
})

test('the winemakers\' book names its documents and neighbours on the public site', () => {
  assert.deepEqual(MAKER_DOCUMENTS.map((d) => d.label), [
    'About', 'Estates', 'Regions — Identity', 'Regions — Terroir', 'Region list', 'Signals',
  ])
  for (const { href } of MAKER_DOCUMENTS) assert.match(href, /^https:\/\/thevinotheca\.com\/.+\.pdf#page=1$/)
  assert.deepEqual(MAKER_ECOSYSTEM.map((e) => e.label), ['Vinotheca', 'Vineyard Atlas'])
  for (const { href } of MAKER_ECOSYSTEM) assert.ok(href.startsWith('https://thevinotheca.com/') && href.endsWith('/'))
})
