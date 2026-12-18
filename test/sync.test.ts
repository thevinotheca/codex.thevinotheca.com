import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDB } from 'idb'
import { createClient } from '@supabase/supabase-js'
import {
  CODEX,
  VINITORUM,
  entryStore,
  newEntryId,
  syncedStore,
  type AnyEntry,
  type Entry,
  type EntryDraft,
  type Maker,
  type MakerDraft,
} from '../src/entries/index.ts'
import { CompositeEntryStore } from '../src/entries/composite.ts'
import { LocalEntryStore } from '../src/entries/local.ts'
import { Accounts, accountDatabase, PRE_UPGRADE } from '../src/backend/accounts.ts'
import { storedConsent } from '../src/backend/consent.ts'
import { Offer } from '../src/backend/offer.ts'
import { plan, Synchroniser } from '../src/backend/reconcile.ts'
import { fromRow, PAGE_SIZE, pull, push, type Backend, type Database, type EntryRow } from '../src/backend/sync.ts'

// The sync client against a stand-in for the provider. The client is the
// pinned provider client itself; only its fetch is replaced, so every request
// asserted on here is the one that client builds. The stand-in answers the
// few requests the sync client makes as the Data API would: at most a
// thousand rows a request, timestamps in the server's notation, created_at
// and user_id assigned on insert. Nothing reaches the network. The round
// trip against the real provider is not covered here; the walk covers it.
//
// The stand-in keeps each row under the member who inserted it and answers
// each request with that member's rows alone, as row-level security does;
// the primary key is the relation's, across every member.

interface Sent {
  method: string
  url: URL
  body: unknown
  response: unknown
}

// Every request made in this file, across every case.
const wire: Sent[] = []

const DATA_API_MAX_ROWS = 1000
const MAX_REQUESTS = 50

function serverTime(value: unknown): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new Error(`bad timestamp ${String(value)}`)
  return new Date(value).toISOString().replace('Z', '+00:00')
}

function reply(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function matches(row: Record<string, unknown>, column: string, filter: string | null): boolean {
  if (filter === null) return true
  const dot = filter.indexOf('.')
  const op = filter.slice(0, dot)
  const value = filter.slice(dot + 1)
  const held = String(row[column])
  if (op === 'eq') return held === value
  if (op === 'in') return value.slice(1, -1).split(',').includes(held)
  if (op === 'gt') return held > value
  // Timestamps compare as instants, whatever notation each side writes.
  if (op === 'lt' && column === 'updated_at') return Date.parse(held) < Date.parse(value)
  throw new Error(`unexpected operator ${op}`)
}

function project(rows: Record<string, unknown>[], select: string | null): Record<string, unknown>[] {
  if (select === null || select === '*') return rows
  const columns = select.split(',')
  return rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])))
}

// What a case may do to the stand-in between requests: run something just
// before a request is answered, hold a request until a case lets it go,
// refuse a method outright, or apply a write and then lose its response, as
// a dropped connection does. The member is whoever's session the next
// request carries.
interface Control {
  member: string
  before?: (method: string) => void
  hold?: (method: string) => Promise<void> | undefined
  refuse: Set<string>
  loseResponse: Set<string>
}

function standIn() {
  // Held in insertion order, as a heap holds them; only an order clause sorts.
  const rows: Record<string, unknown>[] = []
  const requests: Sent[] = []
  const control: Control = { member: 'stand-in-member', refuse: new Set(), loseResponse: new Set() }

  function handle(
    method: string,
    url: URL,
    body: unknown,
    prefer: string,
    member: string,
  ): { status: number; body?: unknown } {
    // A client that does not stop is refused, so a runaway pull fails its
    // case rather than the run.
    if (requests.length >= MAX_REQUESTS) return { status: 429, body: { message: 'too many requests' } }
    if (url.pathname !== '/rest/v1/entries') return { status: 404 }
    const params = url.searchParams
    const allowed: Record<string, string[]> = {
      GET: ['select', 'codex', 'id', 'order', 'limit'],
      POST: ['columns'],
      PATCH: ['id', 'updated_at', 'select'],
    }
    if (!allowed[method]) return { status: 405 }
    for (const key of params.keys()) {
      if (!allowed[method].includes(key)) return { status: 400, body: { message: `unexpected parameter ${key}` } }
    }

    if (method === 'GET') {
      let out = rows.filter(
        (r) => r.user_id === member && matches(r, 'codex', params.get('codex')) && matches(r, 'id', params.get('id')),
      )
      const order = params.get('order')
      if (order === 'id.asc') out.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
      else if (order !== null) return { status: 400, body: { message: `unexpected order ${order}` } }
      const limit = Math.min(Number(params.get('limit') ?? Infinity), DATA_API_MAX_ROWS)
      out = out.slice(0, limit)
      return { status: 200, body: project(out, params.get('select')) }
    }

    if (method === 'POST') {
      for (const item of (Array.isArray(body) ? body : [body]) as Record<string, unknown>[]) {
        if (rows.some((r) => r.id === item.id)) return { status: 409, body: { code: '23505', message: 'duplicate key' } }
        if (item.codex !== 'vini' && item.codex !== 'vinitorum') {
          return { status: 400, body: { code: '23514', message: 'violates check constraint' } }
        }
        rows.push({
          user_id: member,
          created_at: serverTime(new Date().toISOString()),
          ...item,
          updated_at: serverTime(item.updated_at),
          deleted_at: item.deleted_at === null ? null : serverTime(item.deleted_at),
        })
      }
      return { status: 201 }
    }

    // PATCH
    const patch = body as Record<string, unknown>
    const changed = rows.filter(
      (r) =>
        r.user_id === member && matches(r, 'id', params.get('id')) && matches(r, 'updated_at', params.get('updated_at')),
    )
    for (const row of changed) {
      Object.assign(row, patch, {
        updated_at: serverTime(patch.updated_at),
        deleted_at: patch.deleted_at === null ? null : serverTime(patch.deleted_at),
      })
    }
    if (prefer.includes('return=representation')) return { status: 200, body: project(changed, params.get('select')) }
    return { status: 204 }
  }

  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init.method ?? 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    // The session the request was sent under, whatever happens while it is held.
    const member = control.member
    await control.hold?.(method)
    control.before?.(method)
    const result = control.refuse.has(method)
      ? { status: 500, body: { message: 'stand-in refused' } }
      : handle(method, url, body, new Headers(init.headers).get('prefer') ?? '', member)
    const sent = { method, url, body, response: result.body }
    requests.push(sent)
    wire.push(sent)
    if (control.loseResponse.delete(method)) throw new TypeError('connection lost after the write')
    return reply(result.status, result.body)
  }

  const client: Backend = createClient<Database>('https://stand-in.test', 'stand-in-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  })
  return { client, rows, requests, control }
}

function memoryStorage(): Storage {
  const held = new Map<string, string>()
  return {
    getItem: (k) => held.get(k) ?? null,
    setItem: (k, v) => void held.set(k, v),
    removeItem: (k) => void held.delete(k),
    clear: () => held.clear(),
    key: (i) => [...held.keys()][i] ?? null,
    get length() {
      return held.size
    },
  }
}

// A device: its own local store and a synchroniser against the given
// stand-in.
function device(name: string, client: Backend) {
  const store = new LocalEntryStore({ name })
  const sync = new Synchroniser(client, store)
  return { store, sync }
}

const methodsOf = (requests: Sent[]) => requests.map((r) => r.method)

function draft(fields: Partial<EntryDraft> = {}): EntryDraft {
  return { id: newEntryId(), producer: 'Domaine Leflaive', wine: 'Puligny-Montrachet', vintage: '2019', rating: 8.5, ...fields }
}

function makerDraft(fields: Partial<MakerDraft> = {}): MakerDraft {
  return { id: newEntryId(), name: 'Anne-Claude Leflaive', estate: 'Domaine Leflaive', ...fields }
}

async function tombstoneOf(name: string, id: string): Promise<Entry> {
  const db = await openDB(name)
  const record = (await db.get('entries', id)) as Entry
  db.close()
  return record
}

async function tick() {
  const start = Date.now()
  while (Date.now() === start) await new Promise((r) => setTimeout(r, 1))
}

test('an insert emits no user_id and no created_at', async () => {
  const { client, requests } = standIn()
  const store = new LocalEntryStore({ name: 'sync-insert' })
  const entries = [
    await store.createEntry(CODEX, draft({ grape: 'Chardonnay', latitude: 47, longitude: 4.7 })),
    await store.createEntry(CODEX, draft()),
  ]
  await push(client, { insert: entries, update: [] })
  await store.close()

  assert.equal(requests.length, 1)
  const [post] = requests
  assert.equal(post.method, 'POST')
  assert.ok(Array.isArray(post.body))
  for (const row of post.body as Record<string, unknown>[]) {
    assert.ok(!('user_id' in row), 'user_id sent')
    assert.ok(!('created_at' in row), 'created_at sent')
    assert.deepEqual(Object.keys(row).sort(), ['codex', 'deleted_at', 'id', 'payload', 'updated_at'])
  }
  assert.doesNotMatch(post.url.search, /user_id|created_at/)
})

test('a deletion is an update setting deleted_at and advancing updated_at, never a DELETE', async () => {
  const name = 'sync-delete'
  const { client, requests } = standIn()
  const store = new LocalEntryStore({ name })
  const created = await store.createEntry(CODEX, draft())
  await push(client, { insert: [created], update: [] })
  await tick()
  await store.deleteEntry(created.id)
  await store.close()
  const tombstone = await tombstoneOf(name, created.id)

  requests.length = 0
  await push(client, { insert: [], update: [tombstone] })
  assert.equal(requests.length, 1)
  const [patch] = requests
  assert.equal(patch.method, 'PATCH')
  assert.equal(patch.url.searchParams.get('id'), `eq.${created.id}`)
  const body = patch.body as Record<string, unknown>
  assert.equal(body.deleted_at, tombstone.deletedAt)
  assert.equal(body.updated_at, tombstone.updatedAt)
  assert.equal(body.deleted_at, body.updated_at)
  assert.ok((body.updated_at as string) > created.updatedAt)
  assert.ok(!('user_id' in body) && !('created_at' in body) && !('codex' in body) && !('id' in body))
})

test('the pull pages by id below a thousand rows and returns a record longer than a page whole, in local order', async () => {
  const name = 'sync-pages'
  const { client, requests } = standIn()
  const store = new LocalEntryStore({ name })
  // Created in random identifier order, so insertion order is not id order;
  // more than the Data API returns in one request.
  const entries: Entry[] = []
  for (let i = 0; i < 1201; i++) entries.push(await store.createEntry(CODEX, draft({ rating: (i % 100) / 10 })))
  await push(client, { insert: entries, update: [] })
  // One winemaker, in the other codex the relation admits: pulled with the
  // wines, in the same paging.
  const maker = await store.createEntry<Maker>(VINITORUM, makerDraft())
  await push(client, { insert: [maker], update: [] })

  const local: string[] = []
  let cursor: string | undefined
  do {
    const page = await store.listEntries(CODEX, { limit: 100, cursor })
    local.push(...page.entries.map((e) => e.id))
    cursor = page.nextCursor
  } while (cursor)
  await store.close()

  requests.length = 0
  const pulled = await pull(client)

  assert.ok(PAGE_SIZE < 1000)
  assert.deepEqual(pulled.filter((e) => e.codex === CODEX).map((e) => e.id), local)
  assert.equal(pulled.length, 1202)
  assert.deepEqual(pulled.filter((e) => e.codex !== CODEX), [maker])
  assert.deepEqual(pulled.map((e) => e.id), [...local, maker.id].sort())
  assert.equal(requests.length, Math.ceil(1202 / PAGE_SIZE))
  requests.forEach((req, i) => {
    assert.equal(req.method, 'GET')
    const p = req.url.searchParams
    const limit = Number(p.get('limit'))
    assert.ok(Number.isInteger(limit) && limit > 0 && limit < 1000, `limit ${p.get('limit')}`)
    assert.equal(p.get('order'), 'id.asc')
    assert.equal(p.get('codex'), `in.(${CODEX},${VINITORUM})`)
    assert.doesNotMatch(p.get('select') ?? '*', /\*|created_at|user_id/)
    if (i === 0) assert.equal(p.get('id'), null)
    else {
      const previous = requests[i - 1].response as { id: string }[]
      assert.equal(p.get('id'), `gt.${previous[previous.length - 1].id}`)
    }
  })
})

test('the pull returns rows carrying deleted_at, and the seam does not', async () => {
  const name = 'sync-tombstone'
  const { client } = standIn()
  const store = new LocalEntryStore({ name })
  const kept = await store.createEntry(CODEX, draft())
  const gone = await store.createEntry(CODEX, draft())
  await push(client, { insert: [kept, gone], update: [] })
  // A tombstone in the same millisecond as the row it follows is not a
  // later write, and the conditional update rightly leaves the row alone.
  await tick()
  await store.deleteEntry(gone.id)
  const tombstone = await tombstoneOf(name, gone.id)
  await push(client, { insert: [], update: [tombstone] })

  const pulled = await pull(client)
  assert.equal(pulled.length, 2)
  assert.deepEqual(
    pulled.find((e) => e.id === gone.id),
    tombstone,
  )
  assert.ok(pulled.find((e) => e.id === gone.id)?.deletedAt)

  assert.equal(await store.getEntry(gone.id), undefined)
  assert.deepEqual((await store.exportEntries()).map((e) => e.id), [kept.id])
  assert.deepEqual((await store.listEntries(CODEX, { limit: 10 })).entries.map((e) => e.id), [kept.id])
  await store.close()
})

test('the mapping round-trips every field and drops created_at', async () => {
  const name = 'sync-mapping'
  const { client, rows } = standIn()
  const store = new LocalEntryStore({ name })
  const full = await store.createEntry(
    CODEX,
    draft({
      grape: 'Chardonnay',
      colour: 'White',
      country: 'France',
      region: 'Burgundy',
      dateTasted: '2026-10-31',
      latitude: 46.99,
      longitude: 4.77,
    }),
  )
  const bare = await store.createEntry(CODEX, draft({ vintage: 'NV', rating: 0 }))
  const doomed = await store.createEntry(CODEX, draft({ region: 'Barolo' }))
  await store.deleteEntry(doomed.id)
  await store.close()
  const tombstone = await tombstoneOf(name, doomed.id)

  // The fixture carries what it claims: nine fields, the schema version and
  // both coordinates.
  for (const key of ['producer', 'wine', 'vintage', 'rating', 'grape', 'colour', 'country', 'region', 'dateTasted', 'schemaVersion', 'latitude', 'longitude']) {
    assert.notEqual(full[key as keyof Entry], undefined, key)
  }

  await push(client, { insert: [full, bare, tombstone], update: [] })
  for (const row of rows) {
    assert.ok(row.created_at && row.user_id)
    assert.match(row.updated_at as string, /\+00:00$/)
  }
  for (const entry of [full, bare, tombstone]) {
    const row = rows.find((r) => r.id === entry.id) as EntryRow
    const mapped = fromRow(row)
    assert.deepEqual(mapped, entry)
    assert.ok(!('createdAt' in mapped) && !('created_at' in mapped) && !('user_id' in mapped))
  }
  const pulled = await pull(client)
  for (const entry of [full, bare, tombstone]) {
    assert.deepEqual(pulled.find((e) => e.id === entry.id), entry)
  }
})

test('an entry outside the two codices is refused before any request', async () => {
  const { client, requests } = standIn()
  const store = new LocalEntryStore({ name: 'sync-codex' })
  const ours = await store.createEntry(CODEX, draft())
  const other = await store.createEntry('amicorum', draft())
  await store.close()

  await assert.rejects(push(client, { insert: [ours, other], update: [] }), /codex/)
  await assert.rejects(push(client, { insert: [], update: [ours, other] }), /codex/)
  assert.equal(requests.length, 0)
})

const payloadOf = (row: Record<string, unknown>) => row.payload as Record<string, unknown>
const later = (ms: number) => new Date(Date.now() + ms).toISOString()

test('a conditional update whose condition does not hold reports another device won, and is not an error', async () => {
  const { client, rows, requests } = standIn()
  const store = new LocalEntryStore({ name: 'sync-lost-race' })
  const mine = await store.createEntry(CODEX, draft({ rating: 5 }))
  await push(client, { insert: [mine], update: [] })
  await tick()
  const edited = await store.updateEntry(mine.id, { rating: 9 })
  await store.close()
  // Another device wrote later still.
  const theirs = later(60_000)
  rows[0].updated_at = serverTime(theirs)
  payloadOf(rows[0]).rating = 7

  requests.length = 0
  const lost = await push(client, { insert: [], update: [edited] })
  assert.deepEqual(lost.superseded, [mine.id])
  assert.equal(requests.length, 1)
  const p = requests[0].url.searchParams
  assert.equal(p.get('id'), `eq.${mine.id}`)
  assert.equal(p.get('updated_at'), `lt.${edited.updatedAt}`)
  assert.equal(p.get('select'), 'id')
  assert.equal(Date.parse(rows[0].updated_at as string), Date.parse(theirs))
  assert.equal(payloadOf(rows[0]).rating, 7)

  // Where the condition holds, the write lands and is not reported.
  rows[0].updated_at = serverTime(mine.updatedAt)
  assert.deepEqual((await push(client, { insert: [], update: [edited] })).superseded, [])
  assert.equal(payloadOf(rows[0]).rating, 9)
})

test('through the reconciler, a lost race ends synchronised, with the winner on the device', async () => {
  const { client, rows, control } = standIn()
  const a = device('sync-race', client)
  const created = await a.store.createEntry(CODEX, draft({ rating: 5 }))
  await a.sync.sessionChanged(true)
  assert.equal(rows.length, 1)
  await tick()
  await a.store.updateEntry(created.id, { rating: 6 })

  // Between this device's pull and its write, another device writes later.
  control.before = (method) => {
    if (method !== 'PATCH') return
    control.before = undefined
    rows[0].updated_at = serverTime(later(60_000))
    payloadOf(rows[0]).rating = 8
  }
  const revision = a.sync.getState().revision
  await a.sync.request()
  const state = a.sync.getState()
  assert.equal(state.phase, 'idle')
  assert.deepEqual([...(state.pending ?? ['unknown'])], [])
  assert.ok(state.revision > revision)
  assert.equal((await a.store.getEntry(created.id))?.rating, 8)
  await a.store.close()
})

test('a write that landed but whose response was lost is not an error when it is sent again', async () => {
  const { client, rows, control, requests } = standIn()
  const a = device('sync-lost-response', client)
  const created = await a.store.createEntry(CODEX, draft({ rating: 5 }))
  await a.sync.sessionChanged(true)
  await tick()
  const edited = await a.store.updateEntry(created.id, { rating: 6 })

  // At the wire: the second sending of the same write reads back nothing.
  control.loseResponse.add('PATCH')
  await assert.rejects(push(client, { insert: [], update: [edited] }))
  assert.equal(payloadOf(rows[0]).rating, 6)
  assert.deepEqual((await push(client, { insert: [], update: [edited] })).superseded, [created.id])

  // Through the reconciler: the run that lost the response fails, the next
  // finds the write already there and ends synchronised.
  await tick()
  await a.store.updateEntry(created.id, { rating: 7 })
  control.loseResponse.add('PATCH')
  await a.sync.request()
  assert.equal(a.sync.getState().phase, 'failed')
  assert.ok(a.sync.getState().pending?.has(created.id))
  assert.equal(payloadOf(rows[0]).rating, 7)
  requests.length = 0
  await a.sync.request()
  assert.equal(a.sync.getState().phase, 'idle')
  assert.equal(a.sync.getState().pending?.size, 0)
  assert.deepEqual(methodsOf(requests), ['GET'])
  await a.store.close()
})

test('a tombstone travels in both directions, and the seam\'s own reads still do not return one', async () => {
  const { client, rows } = standIn()
  const a = device('sync-travel-a', client)
  const b = device('sync-travel-b', client)
  const one = await a.store.createEntry(CODEX, draft())
  const two = await a.store.createEntry(CODEX, draft())
  await a.sync.sessionChanged(true)
  await b.sync.sessionChanged(true)
  assert.equal((await b.store.exportEntries()).length, 2)

  // From a, through the server, to b.
  await tick()
  await a.store.deleteEntry(one.id)
  await a.sync.request()
  const [aTomb] = (await a.store.readRecords(CODEX)).filter((e) => e.id === one.id)
  assert.ok(aTomb.deletedAt)
  assert.equal(Date.parse(rows.find((r) => r.id === one.id)?.deleted_at as string), Date.parse(aTomb.deletedAt))
  await b.sync.request()
  assert.deepEqual((await b.store.readRecords(CODEX)).find((e) => e.id === one.id), aTomb)
  assert.equal(await b.store.getEntry(one.id), undefined)
  assert.deepEqual((await b.store.exportEntries()).map((e) => e.id), [two.id])
  assert.deepEqual((await b.store.listEntries(CODEX, { limit: 10 })).entries.map((e) => e.id), [two.id])

  // From b, through the server, to a.
  await tick()
  await b.store.deleteEntry(two.id)
  await b.sync.request()
  await a.sync.request()
  assert.ok((await a.store.readRecords(CODEX)).find((e) => e.id === two.id)?.deletedAt)
  assert.equal(await a.store.getEntry(two.id), undefined)
  assert.deepEqual(await a.store.exportEntries(), [])
  assert.deepEqual((await a.store.listEntries(CODEX, { limit: 10 })).entries, [])
  assert.ok(rows.every((r) => r.deleted_at !== null))
  await a.store.close()
  await b.store.close()
})

test('the strict comparison resolves equal updatedAt to the existing row and greater to the writer, in both directions', async () => {
  const base = { ...draft(), codex: CODEX, schemaVersion: 1, updatedAt: '2026-11-26T10:00:00.000Z' } as Entry
  const equal = { ...base, rating: 1 }
  const greater = { ...base, rating: 2, updatedAt: '2026-11-26T10:00:00.001Z' }

  // The comparison.
  assert.deepEqual(plan([base], [equal]), { apply: [], insert: [], update: [] })
  assert.deepEqual(plan([greater], [base]), { apply: [], insert: [], update: [greater] })
  assert.deepEqual(plan([base], [greater]), { apply: [greater], insert: [], update: [] })

  // Onto the device: equal leaves the device's record, greater replaces it.
  const store = new LocalEntryStore({ name: 'sync-strict' })
  assert.deepEqual(await store.applyRecords([base]), [base.id])
  assert.deepEqual(await store.applyRecords([equal]), [])
  assert.equal((await store.getEntry(base.id))?.rating, base.rating)
  assert.deepEqual(await store.applyRecords([greater]), [base.id])
  assert.equal((await store.getEntry(base.id))?.rating, 2)
  await store.close()

  // Onto the server: equal leaves the server's row, greater replaces it.
  const { client, rows } = standIn()
  await push(client, { insert: [base], update: [] })
  assert.deepEqual((await push(client, { insert: [], update: [equal] })).superseded, [base.id])
  assert.equal(payloadOf(rows[0]).rating, base.rating)
  assert.deepEqual((await push(client, { insert: [], update: [greater] })).superseded, [])
  assert.equal(payloadOf(rows[0]).rating, 2)
})

test('two updates to one entry inside a millisecond, each pushed: the second reaches the server and is not superseded', async (t) => {
  // The clock held still; only Date is replaced.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-26T10:00:00.000Z') })
  const { client, rows, requests } = standIn()
  const a = device('sync-held-clock', client)
  const created = await a.store.createEntry(CODEX, draft({ rating: 5 }))
  await a.sync.sessionChanged(true)
  assert.equal(rows.length, 1)

  await a.store.updateEntry(created.id, { rating: 6 })
  await a.sync.request()
  assert.equal(payloadOf(rows[0]).rating, 6)

  const second = await a.store.updateEntry(created.id, { rating: 7 })
  requests.length = 0
  await a.sync.request()
  assert.deepEqual(methodsOf(requests), ['GET', 'PATCH'])
  assert.deepEqual(requests[1].response, [{ id: created.id }])
  assert.equal(payloadOf(rows[0]).rating, 7)
  assert.equal(Date.parse(rows[0].updated_at as string), Date.parse(second.updatedAt))
  assert.equal(a.sync.getState().phase, 'idle')
  assert.equal(a.sync.getState().pending?.size, 0)
  await a.store.close()
})

test('the reconciler pulls a multi-page record whole, each page below the ceiling', async () => {
  const { client, requests } = standIn()
  const seed = new LocalEntryStore({ name: 'sync-reconcile-pages-seed' })
  const entries: Entry[] = []
  for (let i = 0; i < 1201; i++) entries.push(await seed.createEntry(CODEX, draft()))
  await push(client, { insert: entries, update: [] })
  await seed.close()

  const b = device('sync-reconcile-pages', client)
  requests.length = 0
  await b.sync.sessionChanged(true)
  const held = await b.store.readRecords(CODEX)
  assert.equal(held.length, 1201)
  assert.deepEqual(held.map((e) => e.id), entries.map((e) => e.id).sort())
  assert.deepEqual(methodsOf(requests), ['GET', 'GET', 'GET'])
  for (const req of requests) assert.ok(Number(req.url.searchParams.get('limit')) < DATA_API_MAX_ROWS)
  assert.equal(b.sync.getState().pending?.size, 0)
  await b.store.close()
})

test('the composite store is the one selected; each write through it, and no read, starts a synchronisation', async () => {
  assert.equal(entryStore, syncedStore)
  assert.ok(syncedStore instanceof CompositeEntryStore)
  assert.ok(syncedStore.device instanceof LocalEntryStore)

  const { client, rows } = standIn()
  const local = new LocalEntryStore({ name: 'sync-composite' })
  const composite = new CompositeEntryStore(local)
  const sync = new Synchroniser(client, local)
  await sync.sessionChanged(true)
  let writes = 0
  composite.onWrite(() => writes++)
  composite.onWrite(() => {
    throw new Error('a listener that fails')
  })
  const sent: Promise<void>[] = []
  composite.onWrite(() => sent.push(sync.request()))

  // Writes a millisecond apart: two in the same millisecond carry equal
  // updatedAt, and the strict comparison sends only the first.
  const e = await composite.createEntry(CODEX, draft({ producer: 'Raveneau' }))
  await tick()
  await composite.updateEntry(e.id, { rating: 3 })
  assert.equal(writes, 2)
  await composite.listEntries(CODEX, { limit: 10 })
  await composite.getEntry(e.id)
  await composite.exportEntries()
  await composite.listDistinct(CODEX, 'producer')
  assert.equal(writes, 2)
  await assert.rejects(composite.updateEntry(newEntryId(), { rating: 1 }))
  assert.equal(writes, 2)
  await Promise.all(sent)
  assert.equal(payloadOf(rows[0]).rating, 3)

  await tick()
  await composite.deleteEntry(e.id)
  assert.equal(writes, 3)
  await Promise.all(sent)
  assert.notEqual(rows[0].deleted_at, null)
  // The seam's reads are the local store's.
  assert.equal(await composite.getEntry(e.id), undefined)
  assert.deepEqual(await composite.exportEntries(), await local.exportEntries())
  assert.deepEqual(await composite.listDistinct(CODEX, 'producer'), [])
  await local.close()
})

test('without a session nothing is sent; a failure leaves the record on the device and the next run recovers', async () => {
  const { client, rows, requests, control } = standIn()
  const a = device('sync-failure', client)
  const first = await a.store.createEntry(CODEX, draft())
  await a.sync.request()
  assert.equal(requests.length, 0)

  control.refuse.add('GET')
  await a.sync.sessionChanged(true)
  assert.equal(a.sync.getState().phase, 'failed')
  // No pull has succeeded, so there is nothing to compare against.
  assert.equal(a.sync.getState().pending, undefined)
  assert.equal((await a.store.exportEntries()).length, 1)

  control.refuse.delete('GET')
  await a.sync.request()
  assert.equal(a.sync.getState().phase, 'idle')
  assert.equal(rows.length, 1)

  control.refuse.add('POST')
  const second = await a.store.createEntry(CODEX, draft())
  await a.sync.request()
  assert.equal(a.sync.getState().phase, 'failed')
  assert.deepEqual([...(a.sync.getState().pending ?? [])], [second.id])
  assert.deepEqual((await a.store.exportEntries()).map((e) => e.id).sort(), [first.id, second.id].sort())
  control.refuse.delete('POST')
  await a.sync.request()
  assert.equal(a.sync.getState().phase, 'idle')
  assert.equal(rows.length, 2)
  await a.store.close()
})

// One browser profile: one storage area holding every database, one
// origin's storage, and over them the store, synchroniser, offer and
// account wiring the runtime builds. The pre-upgrade database is named
// afresh for each case, so no case finds another's; the name the runtime
// uses is asserted on its own.
function browser(client: Backend, control: Control, storage: Storage = memoryStorage()) {
  const preUpgrade = `pre-upgrade-${newEntryId()}`
  const store = new LocalEntryStore({ name: preUpgrade })
  const sync = new Synchroniser(client, store)
  const consent = storedConsent(() => storage)
  const offer = new Offer(store, consent, preUpgrade, () => void sync.request())
  const accounts = new Accounts(store, sync, offer, async () => {}, preUpgrade)
  return {
    store,
    sync,
    consent,
    offer,
    accounts,
    preUpgrade,
    signIn(account: string) {
      control.member = account
      return accounts.changed(account)
    },
    signOut() {
      return accounts.changed(undefined)
    },
  }
}

const account = () => `account-${newEntryId()}`

// The device record as it stood before this change: entries written into
// the one database every account shared, one of them deleted.
async function preUpgradeRecord(name: string, live: number): Promise<AnyEntry[]> {
  const seed = new LocalEntryStore({ name })
  const made: AnyEntry[] = []
  for (let i = 0; i < live + 1; i++) made.push(await seed.createEntry(CODEX, draft()))
  await tick()
  await seed.deleteEntry(made[live].id)
  const records = await seed.readRecords(CODEX)
  await seed.close()
  return records
}

async function exists(name: string): Promise<boolean> {
  return (await indexedDB.databases()).some((d) => d.name === name)
}

async function recordsIn(name: string): Promise<AnyEntry[]> {
  const store = new LocalEntryStore({ name })
  const records = await store.readRecords(CODEX)
  await store.close()
  return records
}

test('the pre-upgrade device record is the database every account shared, and each account has its own', () => {
  assert.equal(PRE_UPGRADE, 'codex')
  assert.equal(accountDatabase('a1b2'), 'codex-a1b2')
  assert.notEqual(accountDatabase('a'), accountDatabase('b'))
})

test('two accounts in one storage area: the second sees nothing of the first, and its synchronisation succeeds', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  const first = account()
  const second = account()

  await b.signIn(first)
  const made = [await b.store.createEntry(CODEX, draft()), await b.store.createEntry(CODEX, draft())]
  await b.sync.request()
  assert.equal(rows.filter((r) => r.user_id === first).length, 2)
  await b.signOut()

  await b.signIn(second)
  assert.deepEqual(await b.store.readRecords(CODEX), [])
  assert.deepEqual(await b.store.exportEntries(), [])
  assert.equal(b.sync.getState().phase, 'idle')
  assert.equal(b.sync.getState().pending?.size, 0)
  assert.equal(rows.filter((r) => r.user_id === second).length, 0)
  assert.equal(b.offer.getState().question, undefined)
  await b.signOut()

  // The first account's record is where it was.
  await b.signIn(first)
  assert.deepEqual((await b.store.exportEntries()).map((e) => e.id).sort(), made.map((e) => e.id).sort())
  await b.signOut()
})

test('a pre-upgrade record holding live entries raises the question once, counting live entries, and pushes nothing of it', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 3)
  let raised = 0
  b.offer.subscribe(() => {
    if (b.offer.getState().question) raised += 1
  })
  const member = account()

  await b.signIn(member)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  await b.sync.request()
  await b.sync.request()
  assert.equal(raised, 1)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  assert.equal(rows.length, 0)
  assert.deepEqual(await b.store.readRecords(CODEX), [])
  await b.signOut()
})

test('on acceptance the record arrives in the account\'s database, tombstone included, is sent, and the pre-upgrade database is gone', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  const before = await preUpgradeRecord(b.preUpgrade, 3)
  const member = account()

  await b.signIn(member)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  await b.offer.accept()
  await b.sync.request()

  const byId = (a: AnyEntry, z: AnyEntry) => (a.id < z.id ? -1 : 1)
  assert.deepEqual([...(await b.store.readRecords(CODEX))].sort(byId), [...before].sort(byId))
  assert.equal(await exists(b.preUpgrade), false)
  assert.equal(b.offer.getState().question, undefined)
  assert.equal(b.consent.get(member), 'confirmed')
  assert.equal(rows.length, 4)
  assert.ok(rows.every((r) => r.user_id === member))
  assert.equal(rows.filter((r) => r.deleted_at !== null).length, 1)
  assert.equal(b.sync.getState().pending?.size, 0)
  await b.signOut()
})

test('on refusal the pre-upgrade record stays, the account\'s database is empty, and the same account is asked again at its next sign-in', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  const before = await preUpgradeRecord(b.preUpgrade, 3)
  const member = account()

  await b.signIn(member)
  b.offer.decline()
  await b.sync.request()
  assert.equal(b.offer.getState().question, undefined)
  assert.deepEqual(await b.store.readRecords(CODEX), [])
  assert.equal(rows.length, 0)

  // A reload in the same session does not ask again.
  const reloaded = new Offer(b.store, b.consent, b.preUpgrade, () => undefined)
  await reloaded.consider(member)
  assert.equal(reloaded.getState().question, undefined)

  await b.signOut()
  assert.deepEqual(await recordsIn(b.preUpgrade), before)
  await b.signIn(member)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  await b.signOut()
})

test('after an acceptance, a later sign-in raises no question', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 2)
  const member = account()

  await b.signIn(member)
  await b.offer.accept()
  await b.signOut()
  await b.signIn(member)
  assert.equal(b.offer.getState().question, undefined)
  await b.signOut()
})

test('the answer stored for one account is not visible to another', () => {
  const storage = memoryStorage()
  const consent = storedConsent(() => storage)
  consent.set('first', 'declined')
  assert.equal(consent.get('second'), undefined)
  consent.set('second', 'confirmed')
  assert.equal(storedConsent(() => storage).get('first'), 'declined')
  consent.clearDecline('second')
  consent.clearDecline('third')
  assert.equal(consent.get('first'), 'declined')
  consent.clearDecline('first')
  assert.equal(consent.get('first'), undefined)
  assert.equal(consent.get('second'), 'confirmed')
  // Without storage an answer is held for the page, still per account.
  const refusing = storedConsent(() => {
    throw new Error('storage refused')
  })
  refusing.set('first', 'declined')
  assert.equal(refusing.get('first'), 'declined')
  assert.equal(refusing.get('second'), undefined)
})

test('the pre-upgrade record is offered to the first account to find it and to no other, whatever that account answers', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 3)
  const first = account()
  const second = account()

  await b.signIn(first)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  b.offer.decline()
  await b.signOut()

  await b.signIn(second)
  assert.equal(b.offer.getState().question, undefined)
  await b.offer.accept()
  assert.deepEqual(await b.store.readRecords(CODEX), [])
  assert.equal(rows.length, 0)
  await b.signOut()

  await b.signIn(first)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  await b.signOut()
})

test('where the claim cannot be stored, nobody is offered the pre-upgrade record', async () => {
  const { client, control } = standIn()
  const refusing = {
    ...memoryStorage(),
    getItem: () => null,
    setItem: () => {
      throw new Error('storage refused')
    },
  } as Storage
  const b = browser(client, control, refusing)
  await preUpgradeRecord(b.preUpgrade, 2)
  await b.signIn(account())
  assert.equal(b.offer.getState().question, undefined)
  await b.signOut()
})

test('with no pre-upgrade database nothing is asked and none is created', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  await b.signIn(account())
  assert.equal(b.offer.getState().question, undefined)
  assert.equal(await exists(b.preUpgrade), false)
  await b.signOut()
})

// The given records written into the account's own database, as a sign-in
// before this one would have left them.
async function held(member: string, records: readonly AnyEntry[]): Promise<void> {
  const store = new LocalEntryStore({ name: accountDatabase(member) })
  await store.applyRecords(records)
  await store.close()
}

test('a pre-upgrade record the account\'s database already holds entire raises no question, is not claimed, and is deleted', async () => {
  const { client, control } = standIn()
  const storage = memoryStorage()
  const b = browser(client, control, storage)
  const before = await preUpgradeRecord(b.preUpgrade, 3)
  const member = account()
  await held(member, before)

  await b.signIn(member)
  assert.equal(b.offer.getState().question, undefined)
  assert.equal(await exists(b.preUpgrade), false)
  assert.equal(storage.getItem('codex.preUpgrade.account'), null)
  await b.signOut()
})

test('a pre-upgrade record the account\'s database lacks is counted by its live entries alone, not by the size of either database', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 3)
  const member = account()
  const own = new LocalEntryStore({ name: accountDatabase(member) })
  for (let i = 0; i < 2; i++) await own.createEntry(CODEX, draft())
  await own.close()

  await b.signIn(member)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  assert.equal(await exists(b.preUpgrade), true)
  await b.signOut()
})

test('a pre-upgrade record the account\'s database holds in part is counted by the live entries it lacks', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  const before = await preUpgradeRecord(b.preUpgrade, 5)
  const live = before.filter((e) => e.deletedAt === undefined)
  const member = account()
  await held(member, [live[0], live[1], ...before.filter((e) => e.deletedAt !== undefined)])

  await b.signIn(member)
  assert.deepEqual(b.offer.getState().question, { count: 3 })
  assert.equal(await exists(b.preUpgrade), true)
  await b.signOut()
})

test('accepting a record the server already holds at an equal updatedAt sends nothing', async () => {
  const { client, rows, control, requests } = standIn()
  const b = browser(client, control)
  const member = account()
  const before = await preUpgradeRecord(b.preUpgrade, 2)
  control.member = member
  await push(client, { insert: before, update: [] })
  assert.equal(rows.length, 3)

  requests.length = 0
  await b.signIn(member)
  await b.offer.accept()
  await b.sync.request()
  assert.deepEqual([...new Set(methodsOf(requests))], ['GET'])
  assert.equal(rows.length, 3)
  assert.equal((await b.store.readRecords(CODEX)).length, 3)
  assert.equal(b.sync.getState().pending?.size, 0)
  await b.signOut()
})

test('a synchronisation pushes the device\'s record without consulting any gate', async () => {
  const { client, rows, requests } = standIn()
  const a = device('sync-ungated', client)
  for (let i = 0; i < 3; i++) await a.store.createEntry(CODEX, draft())
  await a.sync.sessionChanged(true)
  assert.deepEqual(methodsOf(requests), ['GET', 'POST'])
  assert.equal(rows.length, 3)
  assert.equal(a.sync.getState().phase, 'idle')
  assert.equal(a.sync.getState().pending?.size, 0)
  await a.store.close()
})

test('a sign-in with nothing before it points the store at the account\'s database at once, before any wait', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 2)
  const member = account()
  control.member = member
  const settled = b.accounts.changed(member)
  // Read in the same step as the callback, as a screen let through by the
  // shell's listener would.
  const read = b.store.exportEntries()
  assert.deepEqual(await read, [])
  await settled
  await b.signOut()
})

test('pointing the store at another database advances the revision, so a screen that read the old one reads again', async () => {
  const { client, control } = standIn()
  const b = browser(client, control)
  await preUpgradeRecord(b.preUpgrade, 2)
  const member = account()
  // A screen that read before the account's database was in place.
  assert.equal((await b.store.exportEntries()).length, 2)
  const revision = b.sync.getState().revision

  await b.signIn(member)
  const signedIn = b.sync.getState().revision
  assert.ok(signedIn > revision)
  assert.deepEqual(await b.store.exportEntries(), [])

  // The same account again changes nothing and advances nothing.
  await b.accounts.changed(member)
  assert.equal(b.sync.getState().revision, signedIn)
  await b.signOut()
  assert.ok(b.sync.getState().revision > signedIn)
})

test('a synchronisation running when the session ends writes into the account\'s database, never the one the store moves to', async () => {
  const { client, rows, control } = standIn()
  const b = browser(client, control)
  const member = account()
  await b.signIn(member)

  // Another device of the same member writes while this one is idle.
  control.member = member
  const elsewhere = { ...draft(), codex: CODEX, schemaVersion: 1, updatedAt: new Date().toISOString() } as Entry
  await push(client, { insert: [elsewhere], update: [] })
  assert.equal(rows.length, 1)

  // A synchronisation whose pull is held until after the sign-out begins.
  let release = () => {}
  let entered = () => {}
  const held = new Promise<void>((r) => (entered = r))
  control.hold = (method) => {
    if (method !== 'GET') return undefined
    control.hold = undefined
    entered()
    return new Promise<void>((r) => (release = r))
  }
  const running = b.sync.request()
  await held
  const out = b.signOut()
  release()
  await Promise.all([running, out])

  assert.deepEqual(await b.store.readRecords(CODEX), [])
  assert.deepEqual((await recordsIn(accountDatabase(member))).map((e) => e.id), [elsewhere.id])
})

test('across every request of the entries synchronisation: codex is only ever vini or vinitorum, every request is to entries, nothing emits DELETE or TRUNCATE, and nothing names profiles', () => {
  assert.equal(CODEX, 'vini')
  assert.equal(VINITORUM, 'vinitorum')
  const methods = new Set(wire.map((r) => r.method))
  assert.deepEqual([...methods].sort(), ['GET', 'PATCH', 'POST'])
  for (const req of wire) {
    assert.ok(req.method !== 'DELETE', `DELETE ${req.url}`)
    assert.equal(req.url.pathname, '/rest/v1/entries')
    assert.doesNotMatch(`${req.url}${JSON.stringify(req.body ?? '')}`, /truncate|profiles/i)
    const codex = req.url.searchParams.get('codex')
    if (codex !== null) assert.equal(codex, 'in.(vini,vinitorum)')
    const items = Array.isArray(req.body) ? req.body : req.body === undefined ? [] : [req.body]
    for (const item of items as Record<string, unknown>[]) {
      if ('codex' in item) assert.ok(item.codex === 'vini' || item.codex === 'vinitorum', String(item.codex))
    }
  }
})
