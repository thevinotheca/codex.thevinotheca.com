import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DOCUMENTS, ECOSYSTEM } from '../src/book/documents.ts'

// A member's book names the published leaf's documents and neighbours.

test('the documents are the published leaf\'s four and the list of regions, each a PDF on the public site', () => {
  assert.deepEqual(DOCUMENTS.map((d) => d.label), ['About', 'Grapes', 'Regions', 'Region list', 'Shrinkage'])
  for (const { href } of DOCUMENTS) assert.match(href, /^https:\/\/thevinotheca\.com\/.+\.pdf#page=1$/)
})

test('the neighbours are named in the published leaf\'s order, each on the public site', () => {
  assert.deepEqual(ECOSYSTEM.map((e) => e.label), ['Vinotheca', 'Region Affinities', 'Vineyard Atlas'])
  for (const { href } of ECOSYSTEM) assert.ok(href.startsWith('https://thevinotheca.com/') && href.endsWith('/'))
})
