import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  OTHER,
  choiceOf,
  countriesOf,
  placesOf,
  regionsOf,
  requestHref,
  type CommonList,
} from '../src/reference/places.ts'

// The common list of countries and regions, read from the carried file.

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../src/reference/${name}`, import.meta.url), 'utf8'))

const LIST = read('regions.common.json').countries as CommonList
const carried = { ...read('regions.additions.json'), ...read('regions.json') } as Record<
  string,
  { lat: number; lng: number }
>
delete (carried as Record<string, unknown>)._source

// The names the operator's record held that the list does not. Four are
// parts of Dalmatia; four are parts of Slovenia's three wine-growing regions,
// which the list holds in their place.
const FOLDED = [
  'Goriška Brda',
  'Hvar',
  'Komarna',
  'Konavle',
  'Pelješac',
  'Slovenian Istria',
  'Vipava Valley',
  'Štajerska',
]

test('the list holds 41 countries and 243 regions, every region with a place and its source', () => {
  assert.equal(countriesOf(LIST).length, 41)
  const regions = Object.values(LIST).flat()
  assert.equal(regions.length, 243)
  for (const r of regions) {
    assert.ok(r.name.trim() === r.name && r.name !== '', r.name)
    assert.ok(Number.isFinite(r.lat) && Math.abs(r.lat) <= 90, r.name)
    assert.ok(Number.isFinite(r.lng) && Math.abs(r.lng) <= 180, r.name)
    assert.match(r.from, /^(record|wikidata:Q\d+|hand: )/, r.name)
  }
})

test('a region name stands once in the whole list, the Atlas joining on the name alone', () => {
  const names = Object.values(LIST).flat().map((r) => r.name)
  assert.equal(new Set(names).size, names.length)
  assert.ok(!names.includes(OTHER) && !countriesOf(LIST).includes(OTHER))
})

test('every region the record carried is in the list at the place it had, but those folded into broader regions', () => {
  const places = new Map(placesOf(LIST))
  const missing = Object.keys(carried).filter((name) => !places.has(name))
  assert.deepEqual(missing.sort(), [...FOLDED].sort())
  for (const [name, place] of Object.entries(carried)) {
    if (FOLDED.includes(name)) continue
    assert.deepEqual(places.get(name), { lat: place.lat, lng: place.lng }, name)
  }
  assert.deepEqual(regionsOf(LIST, 'Croatia'), ['Croatian Uplands', 'Dalmatia', 'Istria', 'Slavonia'])
  assert.deepEqual(regionsOf(LIST, 'Slovenia'), ['Podravje', 'Posavje', 'Primorska'])
})

test('countries and regions are offered in alphabetical order, and an unknown country offers none', () => {
  const countries = countriesOf(LIST)
  assert.deepEqual(countries, [...countries].sort((a, b) => a.localeCompare(b, 'en')))
  assert.equal(regionsOf(LIST, 'France').length, 15)
  assert.equal(regionsOf(LIST, 'France')[0], 'Alsace')
  assert.deepEqual(regionsOf(LIST, 'Atlantis'), [])
})

test('a stored name is nothing chosen, a listed option, or Other', () => {
  const regions = regionsOf(LIST, 'Croatia')
  assert.equal(choiceOf('', regions), '')
  assert.equal(choiceOf('Dalmatia', regions), 'Dalmatia')
  assert.equal(choiceOf('Hvar', regions), OTHER)
  assert.equal(choiceOf('dalmatia', regions), OTHER)
})

test('the request is a letter to the site, naming the country and the region and nothing else', () => {
  const href = requestHref(' Croatia ', ' Hvar ')
  assert.ok(href.startsWith('mailto:hello@thevinotheca.com?subject='))
  const query = new URLSearchParams(href.slice(href.indexOf('?') + 1))
  assert.equal(query.get('subject'), 'Region request: Hvar')
  assert.equal(query.get('body'), 'Please add this region to the list.\n\nCountry: Croatia\nRegion: Hvar\n')
})
