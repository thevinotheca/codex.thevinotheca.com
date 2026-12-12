import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { bylineOf, copyrightOf, Profile } from '../src/backend/profile.ts'
import type { Backend, Database } from '../src/backend/sync.ts'

// The member's profile against a stand-in for the provider's profiles
// relation. As in sync.test.ts, the client is the pinned provider client with
// only its fetch replaced. The stand-in holds one row per member, created
// with both fields null as the sign-up trigger creates it, and answers each
// request with the requesting member's row alone, as profiles_select_own and
// profiles_update_own do. A member can read and update, and call the two
// procedures of account deletion for their own row; nothing else. An update
// naming the deletion mark is refused, as the database refuses it.

interface Sent {
  method: string
  url: URL
  body: unknown
}

interface Control {
  member: string
  refuse: Set<string>
  // Answer an update as row-level security answers one it filters out:
  // success, with no row changed.
  matchNothing: boolean
}

// The moment the stand-in's request_account_deletion returns.
const DESTROYABLE_FROM = '2027-01-11T09:30:00.123456+00:00'

function standIn(members: string[]) {
  const rows = new Map(members.map((m) => [m, {
    user_id: m,
    display_name: null as string | null,
    location: null as string | null,
    deletion_requested_at: null as string | null,
  }]))
  const requests: Sent[] = []
  const control: Control = { member: members[0], refuse: new Set(), matchNothing: false }

  function handle(method: string, url: URL, body: unknown): { status: number; body?: unknown } {
    const own = rows.get(control.member)
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/restore_account') {
      if (!own) return { status: 401 }
      const stood = own.deletion_requested_at !== null
      own.deletion_requested_at = null
      return { status: 200, body: stood }
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/request_account_deletion') {
      if (!own) return { status: 401 }
      own.deletion_requested_at ??= '2026-12-12T09:30:00.123456+00:00'
      return { status: 200, body: DESTROYABLE_FROM }
    }
    if (url.pathname !== '/rest/v1/profiles') return { status: 404 }
    const params = url.searchParams
    const allowed: Record<string, string[]> = { GET: ['select', 'user_id'], PATCH: ['select', 'user_id'] }
    if (!allowed[method]) return { status: 405 }
    for (const key of params.keys()) {
      if (!allowed[method].includes(key)) return { status: 400, body: { message: `unexpected parameter ${key}` } }
    }
    const wanted = params.get('user_id')
    if (wanted === null || !wanted.startsWith('eq.')) return { status: 400, body: { message: 'no user_id filter' } }
    if (method === 'PATCH' && Object.keys(body as object).some((c) => c !== 'display_name' && c !== 'location')) {
      return { status: 403, body: { message: 'permission denied' } }
    }
    const hit = own && own.user_id === wanted.slice(3) ? [own] : []
    const select = (params.get('select') ?? '*').split(',')
    const project = (r: Record<string, unknown>) => Object.fromEntries(select.map((c) => [c, r[c]]))
    if (method === 'GET') return { status: 200, body: hit.map(project) }
    if (control.matchNothing) return { status: 200, body: [] }
    for (const row of hit) Object.assign(row, body as object)
    return { status: 200, body: hit.map(project) }
  }

  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init.method ?? 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ method, url, body })
    const result = control.refuse.has(method)
      ? { status: 500, body: { message: 'stand-in refused' } }
      : handle(method, url, body)
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status,
      headers: { 'content-type': 'application/json' },
    })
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

// One browser profile: one storage area, and the profile module over it,
// with what it reports of a deletion mark counted.
function browser(members: string[], storage: Storage = memoryStorage()) {
  const server = standIn(members)
  const marked = { restored: 0, stale: 0 }
  const profile = new Profile(server.client, () => storage, async () => {}, {
    restored: () => void (marked.restored += 1),
    stale: () => void (marked.stale += 1),
  })
  return {
    ...server,
    storage,
    profile,
    marked,
    signIn(account: string, lastSignIn?: string) {
      server.control.member = account
      return profile.changed(account, lastSignIn)
    },
    signOut() {
      return profile.changed(undefined)
    },
  }
}

const reads = (requests: Sent[]) => requests.filter((r) => r.method === 'GET')
const byline = (p: Profile) => bylineOf(p.getState().member)

// 1
test('a profile with a name and a place composes name · place', () => {
  assert.equal(bylineOf({ name: 'Ana Novak', place: 'Ljubljana' }), 'Ana Novak · Ljubljana')
})

// 2
test('a profile with a name and no place composes the name alone, with no separator', () => {
  assert.equal(bylineOf({ name: 'Ana Novak', place: null }), 'Ana Novak')
})

test('a place stored as the empty string is treated as no place', () => {
  assert.equal(bylineOf({ name: 'Ana Novak', place: '' }), 'Ana Novak')
})

test('the copyright carries the name where there is one', () => {
  assert.equal(copyrightOf({ name: 'Ana Novak', place: 'Ljubljana' }), '© Ana Novak · MMXXVI')
})

// 3, as two claims
test('no name draws no byline, even with a place', () => {
  assert.equal(bylineOf({ name: null, place: 'Ljubljana' }), undefined)
})

test('no name gives the copyright as © MMXXVI', () => {
  assert.equal(copyrightOf({ name: null, place: 'Ljubljana' }), '© MMXXVI')
})

test('no profile at all draws no byline', () => {
  assert.equal(bylineOf(undefined), undefined)
})

test('a name stored as the empty string is treated as no name', () => {
  assert.equal(bylineOf({ name: '', place: 'Ljubljana' }), undefined)
})

// 4, as two claims
test('the session callback repeating for the same account reads the server once', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  await b.signIn('a')
  await b.profile.changed('a')
  assert.equal(reads(b.requests).length, 1)
})

test('reading the profile state makes no request', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  const before = b.requests.length
  for (let i = 0; i < 5; i++) b.profile.getState()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(b.requests.length, before)
})

// 5
test('one account\'s cached name is not visible to another', async () => {
  const b = browser(['a', 'b'])
  await b.signIn('a')
  assert.equal(await b.profile.save('Ana Novak', 'Ljubljana'), true)
  await b.signOut()
  b.control.refuse.add('GET')
  await b.signIn('b')
  assert.equal(byline(b.profile), undefined)
})

test('an offline start draws the account\'s cached profile', async () => {
  const storage = memoryStorage()
  const first = browser(['a'], storage)
  await first.signIn('a')
  await first.profile.save('Ana Novak', 'Ljubljana')
  const reload = browser(['a'], storage)
  reload.control.refuse.add('GET')
  await reload.signIn('a')
  assert.equal(byline(reload.profile), 'Ana Novak · Ljubljana')
})

test('the server\'s answer replaces the cached profile', async () => {
  const storage = memoryStorage()
  const first = browser(['a'], storage)
  await first.signIn('a')
  await first.profile.save('Ana Novak', 'Ljubljana')
  // The server holds another name and no place, as set from another device.
  const elsewhere = browser(['a'], storage)
  elsewhere.rows.get('a')!.display_name = 'Ana Kovač'
  await elsewhere.signIn('a')
  assert.equal(byline(elsewhere.profile), 'Ana Kovač')
})

// 6, as two claims
test('a failed read does not reject', async () => {
  const b = browser(['a'])
  b.control.refuse.add('GET')
  await assert.doesNotReject(b.signIn('a'))
})

test('a failed read leaves the byline undrawn', async () => {
  const b = browser(['a'])
  b.control.refuse.add('GET')
  await b.signIn('a')
  assert.equal(byline(b.profile), undefined)
})

// 7, as three claims
test('a failed write is reported', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  b.control.refuse.add('PATCH')
  assert.equal(await b.profile.save('Ana Novak', 'Ljubljana'), false)
})

test('a failed write does not update the cache', async () => {
  const storage = memoryStorage()
  const b = browser(['a'], storage)
  await b.signIn('a')
  b.control.refuse.add('PATCH')
  await b.profile.save('Ana Novak', 'Ljubljana')
  const reload = browser(['a'], storage)
  reload.control.refuse.add('GET')
  await reload.signIn('a')
  assert.equal(byline(reload.profile), undefined)
})

test('an update that changes no row is a failed write', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  b.control.matchNothing = true
  assert.equal(await b.profile.save('Ana Novak', 'Ljubljana'), false)
})

// 8, as three claims
test('saving empty fields clears what was set, storing null', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  await b.profile.save('Ana Novak', 'Ljubljana')
  assert.equal(await b.profile.save('   ', ''), true)
  const row = b.rows.get('a')!
  assert.equal(row.display_name, null)
  assert.equal(row.location, null)
})

test('saving trims surrounding whitespace', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  await b.profile.save(' Ana Novak ', ' Ljubljana\n')
  const row = b.rows.get('a')!
  assert.equal(row.display_name, 'Ana Novak')
  assert.equal(row.location, 'Ljubljana')
})

test('saving transforms nothing inside the value', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  await b.profile.save('Ana  Novak', 'Ljubljana')
  assert.equal(b.rows.get('a')!.display_name, 'Ana  Novak')
})

// Account deletion, as profile.ts carries it out. Which way a mark goes is
// deletion.ts's decision and is tested there; here, what each way sends and
// reports.

const MARK = '2026-12-12T09:30:00.123456+00:00'
const BEFORE = '2026-12-01T08:00:00.000000Z'
const AFTER = '2026-12-13T08:00:00.000000Z'
const rpcs = (requests: Sent[]) => requests.filter((r) => r.url.pathname.startsWith('/rest/v1/rpc/'))

test('a mark with a later sign-in restores the account and reports it', async () => {
  const b = browser(['a'])
  b.rows.get('a')!.deletion_requested_at = MARK
  await b.signIn('a', AFTER)
  assert.equal(b.rows.get('a')!.deletion_requested_at, null)
  assert.equal(b.marked.restored, 1)
})

test('a mark with no sign-in since hands the device to be signed out, and restores nothing', async () => {
  const b = browser(['a'])
  b.rows.get('a')!.deletion_requested_at = MARK
  await b.signIn('a', BEFORE)
  assert.equal(b.marked.stale, 1)
  assert.equal(rpcs(b.requests).length, 0)
})

test('an account with no mark sends nothing beyond its read, and reports nothing', async () => {
  const b = browser(['a'])
  await b.signIn('a', AFTER)
  assert.deepEqual(b.requests.map((r) => r.method), ['GET'])
  assert.deepEqual(b.marked, { restored: 0, stale: 0 })
})

test('a failed restoration reports nothing, and is tried when a session next appears', async () => {
  const b = browser(['a'])
  b.rows.get('a')!.deletion_requested_at = MARK
  b.control.refuse.add('POST')
  await b.signIn('a', AFTER)
  assert.equal(b.marked.restored, 0)
  await b.signOut()
  b.control.refuse.delete('POST')
  await b.signIn('a', AFTER)
  assert.equal(b.marked.restored, 1)
})

test('Save names the two fields alone, neither in the update nor in what it returns', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  assert.equal(await b.profile.save('Ana Novak', 'Ljubljana'), true)
  const patch = b.requests.find((r) => r.method === 'PATCH')!
  assert.deepEqual(Object.keys(patch.body as object).sort(), ['display_name', 'location'])
  assert.equal(patch.url.searchParams.get('select'), 'display_name,location')
})

test('a deletion request returns the moment the database gives', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  assert.deepEqual(await b.profile.requestDeletion(), { at: DESTROYABLE_FROM })
})

test('a deletion request that fails returns nothing', async () => {
  const b = browser(['a'])
  await b.signIn('a')
  b.control.refuse.add('POST')
  assert.equal(await b.profile.requestDeletion(), undefined)
})
