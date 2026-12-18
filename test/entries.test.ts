import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDB } from 'idb'
import { localToday, newEntryId, SCHEMA_VERSION, validateFields, type EntryDraft } from '../src/entries/entry.ts'
import { LocalEntryStore } from '../src/entries/local.ts'
import { exportFile, importEntries, parseExport } from '../src/account/transfer.ts'

// The harness for the seam's local implementation, run against an in-memory
// IndexedDB. "Reload" closes the connection and opens a new store on the same
// database.

const CODEX = 'test-codex'

function draft(fields: Partial<EntryDraft> = {}): EntryDraft {
  return {
    id: newEntryId(),
    producer: 'Domaine Leflaive',
    wine: 'Puligny-Montrachet',
    vintage: '2019',
    rating: 8.5,
    ...fields,
  }
}

async function raw(name: string) {
  const db = await openDB(name)
  const records = await db.getAll('entries')
  const geocode = await db.count('geocode')
  db.close()
  return { records, geocode }
}

test('newEntryId without crypto.randomUUID, as outside a secure context', () => {
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
  try {
    assert.equal(crypto.randomUUID, undefined)
    const ids = Array.from({ length: 1000 }, newEntryId)
    for (const id of ids) {
      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    }
    assert.equal(new Set(ids).size, ids.length)
  } finally {
    delete (crypto as { randomUUID?: unknown }).randomUUID
  }
  assert.equal(typeof crypto.randomUUID, 'function')
})

test('createEntry and getEntry', async () => {
  const store = new LocalEntryStore({ name: 'create' })
  const d = draft({ grape: 'Chardonnay', colour: 'White', dateTasted: '2026-10-31' })
  const created = await store.createEntry(CODEX, d)
  assert.equal(created.id, d.id)
  assert.equal(created.codex, CODEX)
  assert.equal(created.schemaVersion, SCHEMA_VERSION)
  assert.ok(!Number.isNaN(Date.parse(created.updatedAt)))
  assert.equal(created.deletedAt, undefined)
  assert.deepEqual(await store.getEntry(d.id), created)
  assert.equal(await store.getEntry('missing'), undefined)
  await assert.rejects(store.createEntry(CODEX, d))
  await store.close()
})

// The validation messages, each as the member would read it: the form's label
// and never the key, a whole sentence with its full stop. Written out here
// rather than taken from the source, so a change to the wording fails.
const PRODUCER_REQUIRED = 'Producer is required.'
const VINTAGE_FORM = 'Vintage must be a four-digit year, or NV.'
const RATING_RANGE = 'Rating must be between 0.0 and 10.0, with one decimal.'
const DATE_FORM = 'Date tasted must be a real date, written YYYY-MM-DD.'
const DATE_FUTURE = 'Date tasted cannot be in the future.'

test('an empty producer reads Producer is required.', () => {
  assert.throws(() => validateFields(draft({ producer: '' })), { message: PRODUCER_REQUIRED })
})

test('an empty wine name reads Wine name is required.', () => {
  assert.throws(() => validateFields(draft({ wine: '' })), { message: 'Wine name is required.' })
})

test('an empty vintage reads Vintage is required.', () => {
  assert.throws(() => validateFields(draft({ vintage: '' })), { message: 'Vintage is required.' })
})

test('an absent rating reads Rating is required.', () => {
  const fields = draft({ rating: undefined as unknown as number })
  assert.throws(() => validateFields(fields), { message: 'Rating is required.' })
})

test('a malformed vintage reads as specified', () => {
  assert.throws(() => validateFields(draft({ vintage: '19' })), { message: VINTAGE_FORM })
})

test('a rating out of range reads as specified', () => {
  assert.throws(() => validateFields(draft({ rating: 10.1 })), { message: RATING_RANGE })
})

test('a date tasted not a real date reads as specified', () => {
  assert.throws(() => validateFields(draft({ dateTasted: '2026-02-30' })), { message: DATE_FORM })
})

test('createEntry validates', async () => {
  const store = new LocalEntryStore({ name: 'validate' })
  await assert.rejects(store.createEntry(CODEX, draft({ producer: '' })), { message: PRODUCER_REQUIRED })
  await assert.rejects(store.createEntry(CODEX, draft({ vintage: '19' })), { message: VINTAGE_FORM })
  await assert.rejects(store.createEntry(CODEX, draft({ vintage: 'nv' })), { message: VINTAGE_FORM })
  await assert.rejects(store.createEntry(CODEX, draft({ rating: 10.1 })), { message: RATING_RANGE })
  await assert.rejects(store.createEntry(CODEX, draft({ rating: -0.1 })), { message: RATING_RANGE })
  await assert.rejects(store.createEntry(CODEX, draft({ rating: 8.55 })), { message: RATING_RANGE })
  await store.createEntry(CODEX, draft({ vintage: 'NV', rating: 0 }))
  await store.createEntry(CODEX, draft({ rating: 10 }))
  assert.equal((await store.exportEntries()).length, 2)
  await store.close()
})

test('a date tasted after today is refused, and today itself is taken', () => {
  assert.throws(() => validateFields(draft({ dateTasted: '2026-12-14' }), '2026-12-13'), { message: DATE_FUTURE })
  validateFields(draft({ dateTasted: '2026-12-13' }), '2026-12-13')
  validateFields(draft({ dateTasted: '2026-12-12' }), '2026-12-13')
})

test('today is read in the member\'s own time zone', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
  assert.equal(localToday(new Date(2026, 11, 31, 0, 0)), '2026-12-31')
})

test('createEntry and updateEntry refuse a date tasted in the future', async () => {
  const store = new LocalEntryStore({ name: 'validate-future' })
  await assert.rejects(store.createEntry(CODEX, draft({ dateTasted: '2999-01-01' })), { message: DATE_FUTURE })
  const created = await store.createEntry(CODEX, draft({ dateTasted: '2024-02-29' }))
  await assert.rejects(store.updateEntry(created.id, { dateTasted: '2999-01-01' }), { message: DATE_FUTURE })
  assert.equal((await store.getEntry(created.id))?.dateTasted, '2024-02-29')
  await store.close()
})

test('createEntry and updateEntry validate dateTasted', async () => {
  const store = new LocalEntryStore({ name: 'validate-date' })
  for (const dateTasted of ['', '2026-1-5', '31/10/2026', '2026-10-31T20:00', '2026-02-30', '2026-13-01']) {
    await assert.rejects(store.createEntry(CODEX, draft({ dateTasted })), { message: DATE_FORM })
  }
  const created = await store.createEntry(CODEX, draft({ dateTasted: '2024-02-29' }))
  await store.createEntry(CODEX, draft())
  await assert.rejects(store.updateEntry(created.id, { dateTasted: '29.02.2024' }), { message: DATE_FORM })
  assert.equal((await store.getEntry(created.id))?.dateTasted, '2024-02-29')
  const updated = await store.updateEntry(created.id, { dateTasted: '2026-10-31' })
  assert.equal(updated.dateTasted, '2026-10-31')
  assert.equal((await store.exportEntries()).length, 2)
  await store.close()
})

test('listEntries pages within one codex', async () => {
  const store = new LocalEntryStore({ name: 'list' })
  const ids: string[] = []
  for (let i = 0; i < 5; i++) ids.push((await store.createEntry(CODEX, draft())).id)
  await store.createEntry('other-codex', draft())
  await store.deleteEntry(ids[2])

  const seen: string[] = []
  let cursor: string | undefined
  let pages = 0
  do {
    const page = await store.listEntries(CODEX, { limit: 2, cursor })
    assert.ok(page.entries.length <= 2)
    seen.push(...page.entries.map((e) => e.id))
    cursor = page.nextCursor
    pages++
  } while (cursor)
  assert.equal(pages, 2)
  assert.deepEqual(seen.sort(), ids.filter((id) => id !== ids[2]).sort())

  const all = await store.listEntries(CODEX, { limit: 100 })
  assert.equal(all.entries.length, 4)
  assert.equal(all.nextCursor, undefined)
  await assert.rejects(store.listEntries(CODEX, { limit: 0 }), /limit/)
  await store.close()
})

test('updateEntry patches and sets updatedAt', async () => {
  const store = new LocalEntryStore({ name: 'update' })
  const created = await store.createEntry(CODEX, draft())
  // Let the clock move on, so the two timestamps cannot share a millisecond.
  const start = Date.now()
  while (Date.now() === start) await new Promise((r) => setTimeout(r, 1))
  const updated = await store.updateEntry(created.id, { rating: 9, region: 'Burgundy' })
  assert.equal(updated.rating, 9)
  assert.equal(updated.region, 'Burgundy')
  assert.equal(updated.producer, created.producer)
  assert.ok(updated.updatedAt > created.updatedAt)
  assert.deepEqual(await store.getEntry(created.id), updated)
  await assert.rejects(store.updateEntry(created.id, { vintage: 'old' }), { message: VINTAGE_FORM })
  await assert.rejects(store.updateEntry('missing', { rating: 1 }))
  await store.close()
})

test('exportEntries and listDistinct', async () => {
  const store = new LocalEntryStore({ name: 'distinct' })
  await store.createEntry(CODEX, draft({ grape: 'Pinot Noir', country: 'France' }))
  await store.createEntry(CODEX, draft({ grape: 'Chardonnay', country: 'France' }))
  await store.createEntry('other-codex', draft({ producer: 'Bodegas Muga', country: 'Spain' }))
  const gone = await store.createEntry(CODEX, draft({ grape: 'Nebbiolo', region: 'Barolo' }))
  await store.deleteEntry(gone.id)

  assert.equal((await store.exportEntries()).length, 3)
  assert.deepEqual(await store.listDistinct(CODEX, 'grape'), ['Chardonnay', 'Pinot Noir'])
  assert.deepEqual(await store.listDistinct(CODEX, 'country'), ['France'])
  assert.deepEqual(await store.listDistinct(CODEX, 'producer'), ['Domaine Leflaive'])
  // A value recorded in another codex is offered in that codex alone.
  assert.deepEqual(await store.listDistinct('other-codex', 'producer'), ['Bodegas Muga'])
  assert.deepEqual(await store.listDistinct(CODEX, 'region'), [])
  await store.close()
})

// A wine already gone, and one never held. Deleted is told apart from never
// held first, and only then does each method decide.

test('deleting a wine already deleted succeeds', async () => {
  const store = new LocalEntryStore({ name: 'gone-delete-resolves' })
  const gone = await store.createEntry(CODEX, draft())
  await store.deleteEntry(gone.id)
  await store.deleteEntry(gone.id)
  await store.close()
})

test('deleting a wine already deleted writes nothing to the device', async () => {
  const name = 'gone-delete-writes-nothing'
  const before = new LocalEntryStore({ name })
  const gone = await before.createEntry(CODEX, draft())
  await before.deleteEntry(gone.id)
  await before.close()
  const tombstone = (await raw(name)).records.find((r) => r.id === gone.id)

  const after = new LocalEntryStore({ name })
  await after.deleteEntry(gone.id).catch(() => {})
  await after.close()
  assert.deepEqual((await raw(name)).records.find((r) => r.id === gone.id), tombstone)
})

test('deleting a wine the device never held raises the internal message', async () => {
  const store = new LocalEntryStore({ name: 'never-delete' })
  const id = newEntryId()
  await assert.rejects(store.deleteEntry(id), { message: `No entry ${id}` })
  await store.close()
})

test('saving an edit to a wine already deleted raises the member\'s sentence', async () => {
  const store = new LocalEntryStore({ name: 'gone-update' })
  const gone = await store.createEntry(CODEX, draft())
  await store.deleteEntry(gone.id)
  await assert.rejects(store.updateEntry(gone.id, { rating: 1 }), {
    message: 'This wine is no longer in your book.',
  })
  await store.close()
})

test('saving an edit to a wine the device never held raises the internal message', async () => {
  const store = new LocalEntryStore({ name: 'never-update' })
  const id = newEntryId()
  await assert.rejects(store.updateEntry(id, { rating: 1 }), { message: `No entry ${id}` })
  await store.close()
})

test('tombstone round trip: delete, reload, it does not return', async () => {
  const name = 'tombstone'
  const before = new LocalEntryStore({ name })
  const kept = await before.createEntry(CODEX, draft({ grape: 'Chardonnay' }))
  const gone = await before.createEntry(CODEX, draft({ grape: 'Syrah' }))
  await before.deleteEntry(gone.id)
  await before.close()

  const after = new LocalEntryStore({ name })
  assert.equal(await after.getEntry(gone.id), undefined)
  assert.deepEqual(
    (await after.listEntries(CODEX, { limit: 10 })).entries.map((e) => e.id),
    [kept.id],
  )
  assert.deepEqual((await after.exportEntries()).map((e) => e.id), [kept.id])
  assert.deepEqual(await after.listDistinct(CODEX, 'grape'), ['Chardonnay'])
  await assert.rejects(after.updateEntry(gone.id, { rating: 1 }), {
    message: 'This wine is no longer in your book.',
  })
  await after.deleteEntry(gone.id)
  await after.close()

  // The tombstone is kept, not purged.
  const { records } = await raw(name)
  const tombstone = records.find((r) => r.id === gone.id)
  assert.ok(tombstone)
  assert.ok(!Number.isNaN(Date.parse(tombstone.deletedAt)))
})

test('deleteEntry advances updatedAt past the prior update', async () => {
  const name = 'delete-updated-at'
  const store = new LocalEntryStore({ name })
  const created = await store.createEntry(CODEX, draft())
  const updated = await store.updateEntry(created.id, { rating: 9 })
  // Let the clock move on, so the two timestamps cannot share a millisecond.
  const start = Date.now()
  while (Date.now() === start) await new Promise((r) => setTimeout(r, 1))
  await store.deleteEntry(created.id)
  await store.close()

  const { records } = await raw(name)
  const tombstone = records.find((r) => r.id === created.id)
  assert.ok(tombstone)
  assert.ok(tombstone.updatedAt > updated.updatedAt)
  assert.equal(tombstone.deletedAt, tombstone.updatedAt)
})

// The clock held still, as two writes landing in one millisecond would find
// it. Only Date is replaced; the timers IndexedDB runs on are not.
const HELD = Date.parse('2026-11-26T10:00:00.000Z')

test('two updates to one entry with the clock held still carry strictly increasing updatedAt, a millisecond apart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: HELD })
  const store = new LocalEntryStore({ name: 'held-updates' })
  const created = await store.createEntry(CODEX, draft())
  const first = await store.updateEntry(created.id, { rating: 6 })
  const second = await store.updateEntry(created.id, { rating: 7 })
  await store.close()
  assert.equal(Date.parse(created.updatedAt), HELD)
  assert.ok(Date.parse(first.updatedAt) > Date.parse(created.updatedAt))
  assert.ok(Date.parse(second.updatedAt) > Date.parse(first.updatedAt))
  assert.equal(Date.parse(second.updatedAt) - Date.parse(first.updatedAt), 1)
})

test('a deletion straight after a creation with the clock held still leaves a tombstone later than the entry, deletedAt equal to updatedAt', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: HELD })
  const name = 'held-delete'
  const store = new LocalEntryStore({ name })
  const created = await store.createEntry(CODEX, draft())
  await store.deleteEntry(created.id)
  await store.close()
  const tombstone = (await raw(name)).records.find((r) => r.id === created.id)
  assert.ok(tombstone)
  assert.ok(Date.parse(tombstone.updatedAt) > Date.parse(created.updatedAt))
  assert.equal(tombstone.deletedAt, tombstone.updatedAt)
})

test('where the clock is past the existing updatedAt, the clock is used and not the existing plus one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: HELD })
  const name = 'clock-floor'
  const store = new LocalEntryStore({ name })
  const created = await store.createEntry(CODEX, draft())
  t.mock.timers.setTime(HELD + 5_000)
  const updated = await store.updateEntry(created.id, { rating: 6 })
  assert.equal(Date.parse(updated.updatedAt), HELD + 5_000)
  t.mock.timers.setTime(HELD + 9_000)
  await store.deleteEntry(created.id)
  await store.close()
  const tombstone = (await raw(name)).records.find((r) => r.id === created.id)
  assert.equal(Date.parse(tombstone.updatedAt), HELD + 9_000)
  assert.equal(tombstone.deletedAt, tombstone.updatedAt)
})

test('schema-version migration is performed in place', async () => {
  const name = 'migration'
  const v1 = new LocalEntryStore({ name })
  const live = await v1.createEntry(CODEX, draft({ country: 'france' }))
  const gone = await v1.createEntry(CODEX, draft({ country: 'italy' }))
  await v1.deleteEntry(gone.id)
  await v1.close()

  // A synthetic version 2, standing in for the first real migration.
  const migrations = {
    1: (r: Record<string, unknown>) => ({
      ...r,
      country: typeof r.country === 'string' ? r.country.toUpperCase() : r.country,
    }),
  }
  assert.throws(() => new LocalEntryStore({ name, schemaVersion: 3, migrations }), /2/)

  const v2 = new LocalEntryStore({ name, schemaVersion: 2, migrations })
  const migrated = await v2.getEntry(live.id)
  assert.equal(migrated?.schemaVersion, 2)
  assert.equal(migrated?.country, 'FRANCE')
  assert.equal(migrated?.updatedAt, live.updatedAt)
  const created = await v2.createEntry(CODEX, draft())
  assert.equal(created.schemaVersion, 2)
  await v2.close()

  // Every stored record was rewritten, the tombstone included.
  const { records } = await raw(name)
  assert.equal(records.length, 3)
  assert.ok(records.every((r) => r.schemaVersion === 2))
  const tombstone = records.find((r) => r.id === gone.id)
  assert.equal(tombstone?.country, 'ITALY')
  assert.ok(tombstone?.deletedAt)
})

test('import writes what is new and skips what is held, deleted included', async () => {
  const phone = new LocalEntryStore({ name: 'import-phone' })
  const shared = await phone.createEntry(CODEX, draft({ grape: 'Gamay' }))
  const deleted = await phone.createEntry(CODEX, draft({ grape: 'Syrah' }))
  const fresh = await phone.createEntry(CODEX, draft({ grape: 'Riesling', latitude: 49.9, longitude: 7.1 }))
  const items = parseExport(await (await exportFile(phone)).text())
  await phone.close()

  const mac = new LocalEntryStore({ name: 'import-mac' })
  const own = await mac.createEntry(CODEX, draft())
  await mac.createEntry(CODEX, { ...shared })
  await mac.createEntry(CODEX, { ...deleted })
  await mac.deleteEntry(deleted.id)
  // A file can carry a tombstone or a bad entry; neither is written.
  items.push({ ...draft(), codex: CODEX, deletedAt: new Date().toISOString() }, { ...draft({ rating: 11 }), codex: CODEX }, 'x')

  assert.deepEqual(await importEntries(mac, items), { written: 1, skipped: 2, refused: 3 })
  assert.deepEqual(await importEntries(mac, items), { written: 0, skipped: 3, refused: 3 })
  assert.equal(await mac.getEntry(deleted.id), undefined)
  const ids = (await mac.exportEntries()).map((e) => e.id)
  assert.equal(ids.length, 3)
  assert.ok([own.id, shared.id, fresh.id].every((id) => ids.includes(id)))
  assert.equal((await mac.getEntry(fresh.id))?.latitude, 49.9)
  assert.ok((await mac.exportEntries()).every((e) => e.deletedAt === undefined))
  await assert.rejects(async () => parseExport('{}'), /book/)
  await mac.close()
})

test('geocoding cache is created empty', async () => {
  const name = 'geocode'
  const store = new LocalEntryStore({ name })
  await store.exportEntries()
  await store.close()
  assert.equal((await raw(name)).geocode, 0)
})

test('useDatabase points the store at another database at once: the next read is of that one, and the same name changes nothing', async () => {
  const left = 'use-database-left'
  const store = new LocalEntryStore({ name: left })
  const held = await store.createEntry(CODEX, draft())
  // A read under way when the store is pointed elsewhere, as a screen's
  // would be at a sign-in.
  const before = store.exportEntries()

  assert.equal(store.useDatabase('use-database-right'), true)
  const after = store.exportEntries()
  assert.deepEqual((await before).map((e) => e.id), [held.id])
  assert.deepEqual(await after, [])
  assert.equal(store.useDatabase('use-database-right'), false)

  // Back again, the record is where it was.
  assert.equal(store.useDatabase(left), true)
  assert.deepEqual((await store.exportEntries()).map((e) => e.id), [held.id])
  await store.close()
})
