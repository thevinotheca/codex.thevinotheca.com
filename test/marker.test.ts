import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MARKER, markerOf } from '../src/session/marker.ts'

// The marker the public site reads: a yes, scoped to the site's name so that
// both addresses read it, and carrying nothing that could sign anyone in.

test('signed in, at the member address: a yes for the whole of the site', () => {
  const cookie = markerOf(true, 'my.thevinotheca.com')
  assert.equal(
    cookie,
    'vt_member=1; Domain=.thevinotheca.com; Path=/; Max-Age=31536000; Secure; SameSite=Lax',
  )
  assert.ok(cookie.startsWith(`${MARKER}=1;`))
})

test('signed out: the same cookie, emptied and expired at once', () => {
  assert.equal(
    markerOf(false, 'my.thevinotheca.com'),
    'vt_member=; Domain=.thevinotheca.com; Path=/; Max-Age=0; Secure; SameSite=Lax',
  )
})

test('off the site, the marker stays on its own host', () => {
  for (const host of ['localhost', 'codex-thevinotheca-com.pages.dev', 'nothevinotheca.com', 'thevinotheca.com.example']) {
    assert.equal(markerOf(true, host).includes('Domain='), false, host)
  }
  assert.ok(markerOf(true, 'thevinotheca.com').includes('Domain=.thevinotheca.com'))
})

test('the marker holds a yes and nothing of the member', () => {
  const [pair] = markerOf(true, 'my.thevinotheca.com').split('; ')
  assert.equal(pair, 'vt_member=1')
})
