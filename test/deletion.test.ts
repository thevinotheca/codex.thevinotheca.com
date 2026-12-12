import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayOf, deletionDay, DELETION_MESSAGES, onMark, thirtyDaysFrom } from '../src/account/deletion.ts'

// Account deletion's decisions, called apart from the screens and the
// client: what a session does given a mark and a last sign-in, the day
// thirty days ahead, and the sentences. Days are built and read in the
// machine's own zone, so nothing here depends on which zone that is. The
// request, the sign-outs and the screens are the walk's to cover.

const MARK = '2026-12-12T09:30:00.123456+00:00'

// The session decision.

test('no mark decides nothing, whatever the sign-in', () => {
  for (const mark of [null, undefined]) {
    assert.equal(onMark(mark, '2026-12-13T08:00:00Z'), 'nothing', String(mark))
  }
})

test('a mark that cannot be read decides nothing', () => {
  for (const mark of ['', 'yesterday', '2026-12-12', 1765531800000, {}]) {
    assert.equal(onMark(mark, '2026-12-13T08:00:00Z'), 'nothing', JSON.stringify(mark))
  }
})

test('a mark with no sign-in, or one that cannot be read, decides nothing', () => {
  for (const lastSignIn of [null, undefined, '', 'now', 1765531800000]) {
    assert.equal(onMark(MARK, lastSignIn), 'nothing', JSON.stringify(lastSignIn))
  }
})

test('a sign-in later than the mark restores', () => {
  assert.equal(onMark(MARK, '2026-12-13T08:00:00.000000Z'), 'restore')
})

test('a sign-in earlier than the mark signs out', () => {
  assert.equal(onMark(MARK, '2026-12-01T08:00:00.000000Z'), 'sign-out')
})

test('a sign-in at the instant of the mark is not later than it, and signs out', () => {
  assert.equal(onMark(MARK, '2026-12-12T09:30:00.123456Z'), 'sign-out')
})

test('a sign-in one microsecond after the mark is later than it', () => {
  assert.equal(onMark(MARK, '2026-12-12T09:30:00.123457Z'), 'restore')
})

// The provider's answer to a sign-in can carry nanoseconds; the database
// keeps microseconds, and the comparison is to the microsecond.

test('a nine-digit sign-in later than the mark restores', () => {
  assert.equal(onMark(MARK, '2026-12-13T08:00:00.123456789Z'), 'restore')
})

test('a nine-digit sign-in earlier than the mark signs out', () => {
  assert.equal(onMark(MARK, '2026-12-01T08:00:00.123456789Z'), 'sign-out')
})

test('a nine-digit sign-in differing from the mark only beyond the sixth digit is not later, and signs out', () => {
  assert.equal(onMark(MARK, '2026-12-12T09:30:00.123456999Z'), 'sign-out')
})

test('a fraction of ten digits or more cannot be read, and decides nothing', () => {
  for (const lastSignIn of ['2026-12-13T08:00:00.1234567890Z', '2026-12-13T08:00:00.123456789012Z']) {
    assert.equal(onMark(MARK, lastSignIn), 'nothing', lastSignIn)
  }
})

test('instants are compared across zones', () => {
  assert.equal(onMark('2026-12-12T10:30:00+01:00', '2026-12-12T09:30:00.000001Z'), 'restore')
})

// The day thirty days ahead.

function ymd(day: Date): [number, number, number] {
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
}

test('thirty days within a month', () => {
  assert.deepEqual(ymd(thirtyDaysFrom(new Date(2027, 2, 1, 15, 0))), [2027, 3, 31])
})

test('thirty days across the end of a thirty-day month', () => {
  assert.deepEqual(ymd(thirtyDaysFrom(new Date(2027, 3, 20, 15, 0))), [2027, 5, 20])
})

test('thirty days across the end of February', () => {
  assert.deepEqual(ymd(thirtyDaysFrom(new Date(2027, 1, 10, 23, 59))), [2027, 3, 12])
})

test('thirty days across a year end', () => {
  assert.deepEqual(ymd(thirtyDaysFrom(new Date(2026, 11, 12, 0, 1))), [2027, 1, 11])
})

test('the day after a request is the one the database returned', () => {
  const returned = '2027-01-11T09:30:00.123456+00:00'
  assert.equal(deletionDay(returned, new Date(2020, 0, 1)).getTime(), Date.parse(returned))
})

test('a returned moment that cannot be read gives thirty days from sending', () => {
  for (const returned of [undefined, null, '', 'soon', 42]) {
    assert.deepEqual(ymd(deletionDay(returned, new Date(2026, 11, 12, 12, 0))), [2027, 1, 11], JSON.stringify(returned))
  }
})

test('a day is written with the month as a word, in the locale named', () => {
  assert.equal(dayOf(new Date(2027, 0, 11), 'en-GB'), '11 January 2027')
  assert.equal(dayOf(new Date(2027, 0, 11), 'en-US'), 'January 11, 2027')
  assert.equal(dayOf(new Date(2027, 0, 11), 'sl'), '11. januar 2027')
})

// The sentences.

test('the sentences are the brief\'s, five and no sixth', () => {
  const day = '11 January 2027'
  assert.deepEqual(Object.keys(DELETION_MESSAGES).sort(), ['confirm', 'not-sent', 'requested', 'restored', 'stale'])
  assert.equal(
    DELETION_MESSAGES.confirm(day),
    'Your account and every wine in it will be destroyed after 11 January 2027. Until then, signing in restores everything. You can export your record first, from this screen.',
  )
  assert.equal(
    DELETION_MESSAGES['not-sent'],
    'The request could not be sent, and nothing has changed. Try again in a few minutes.',
  )
  assert.equal(
    DELETION_MESSAGES.requested(day),
    'Your account is set to be deleted after 11 January 2027. Signing in before then restores it.',
  )
  assert.equal(DELETION_MESSAGES.stale, 'This account is set to be deleted. Signing in restores it.')
  assert.equal(
    DELETION_MESSAGES.restored,
    'Your account was set to be deleted. Signing in has restored it, and nothing was lost.',
  )
})
