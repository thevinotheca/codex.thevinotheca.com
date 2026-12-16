import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SITE_LINKS } from '../src/book/siteLinks.ts'

// The foot of a member's book carries the public site's row of links.

test('the row is the public site\'s row, in its order', () => {
  assert.deepEqual(
    SITE_LINKS.map((link) => link.label),
    ['Home', 'About', 'Share', 'Correspondence', 'GitHub'],
  )
})

test('every link names its address in full, none relative to the member address', () => {
  for (const { href } of SITE_LINKS) {
    assert.match(href, /^(https:\/\/(thevinotheca\.com|github\.com)\/|mailto:hello@thevinotheca\.com$)/)
  }
  assert.equal(SITE_LINKS[0].href, 'https://thevinotheca.com/')
})
