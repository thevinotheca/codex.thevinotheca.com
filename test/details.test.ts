import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Member } from '../src/backend/profile.ts'
import { details, NOT_SAVED, NOT_SET, SHOWING, shown, type Details } from '../src/account/details.ts'

// The member's details on Account: what the block shows and what each action
// does to it. The Save itself and the drawing are not here; they are accepted
// on the device.

const SET: Member = { name: 'A Member', place: 'A Place' }

function open(member?: Member): Details {
  return details(SHOWING, { type: 'edit', member })
}

function typed(): Details {
  let state = open(SET)
  state = details(state, { type: 'change', field: 'name', value: 'Typed name' })
  return details(state, { type: 'change', field: 'place', value: 'Typed place' })
}

// The ones that carry the work: Edit's seeding where nothing is set, Cancel's
// discarding, the failed Save, and the Not set rule. Each is split where it
// held two claims. That a fresh Edit carries no old error is not tested: the
// shown state holds no fields and no error, so it is true by construction.

test('Edit opens empty fields where a value is unset', () => {
  assert.deepEqual(open({ name: null, place: null }), { editing: true, name: '', place: '' })
})

test('Edit opens empty fields for a member not yet answered', () => {
  assert.deepEqual(open(undefined), { editing: true, name: '', place: '' })
})

test('Cancel discards what was typed', () => {
  assert.deepEqual(details(typed(), { type: 'cancel' }), { editing: false })
})

test('a failed Save keeps the fields as typed', () => {
  const state = details(typed(), { type: 'failed' })
  assert.ok(state.editing)
  assert.equal(state.name, 'Typed name')
  assert.equal(state.place, 'Typed place')
})

test('a failed Save says it was not saved', () => {
  const state = details(typed(), { type: 'failed' })
  assert.ok(state.editing)
  assert.equal(state.error, NOT_SAVED)
})

test('an unset value reads Not set, null and absent alike', () => {
  assert.equal(shown(null), NOT_SET)
  assert.equal(shown(undefined), NOT_SET)
})

test('an empty value reads Not set, as null does', () => {
  assert.equal(shown(''), NOT_SET)
})

// Thin: each tests a line or two of the reducer, and is kept for that.

test('a set value is shown as it is', () => {
  assert.equal(shown('A Member'), 'A Member')
})

test('Edit opens the fields on the member\'s values', () => {
  assert.deepEqual(open(SET), { editing: true, name: 'A Member', place: 'A Place' })
})

test('a change writes the one field it names', () => {
  const state = details(open(SET), { type: 'change', field: 'place', value: 'Elsewhere' })
  assert.deepEqual(state, { editing: true, name: 'A Member', place: 'Elsewhere' })
})

test('sending a Save clears the message from the last one', () => {
  const failed = details(typed(), { type: 'failed' })
  const state = details(failed, { type: 'saving' })
  assert.ok(state.editing)
  assert.equal(state.error, undefined)
})

test('Cancel returns the block to text', () => {
  assert.equal(details(typed(), { type: 'cancel' }).editing, false)
})

test('a successful Save returns the block to text', () => {
  assert.deepEqual(details(typed(), { type: 'saved' }), { editing: false })
})

test('a change while showing leaves the block as text', () => {
  assert.deepEqual(details(SHOWING, { type: 'change', field: 'name', value: 'x' }), { editing: false })
})

test('a failure while showing leaves the block as text', () => {
  assert.deepEqual(details(SHOWING, { type: 'failed' }), { editing: false })
})
