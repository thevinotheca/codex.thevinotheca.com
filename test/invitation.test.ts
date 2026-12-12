import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decide, screenAt } from '../src/session/gate.ts'
import { REDEMPTION_MESSAGES, stateOfRedemption } from '../src/session/redemption.ts'

// The invitation screen's selection and the gate's decision at its address,
// called apart from the screen, the client and the routing. Nothing here
// reaches the network or a document. The call and the screens are the
// walk's to cover.

function answer(status: number, code: string) {
  return { status, body: { error: { code, message: 'text the screen does not show' } } }
}

test('200 is accepted', () => {
  assert.equal(stateOfRedemption({ status: 200, body: {} }), 'accepted')
})

test('every row of the function\'s contract selects its state', () => {
  const rows: [number, string, string][] = [
    [400, 'malformed_request', 'not-recognised'],
    [403, 'turnstile_refused', 'challenge-refused'],
    [404, 'invitation_not_recognised', 'not-recognised'],
    [409, 'invitation_spent', 'spent'],
    [410, 'invitation_expired', 'expired'],
    [409, 'account_exists', 'account-exists'],
    [405, 'method_not_allowed', 'unavailable'],
    [500, 'not_configured', 'unavailable'],
    [500, 'turnstile_misconfigured', 'unavailable'],
    [500, 'unavailable', 'unavailable'],
    [500, 'account_not_created', 'unavailable'],
    [502, 'turnstile_unavailable', 'unavailable'],
  ]
  for (const [status, code, state] of rows) {
    assert.equal(stateOfRedemption(answer(status, code)), state, `${status} ${code}`)
  }
})

test('the two 409s are told apart by their code', () => {
  assert.equal(stateOfRedemption(answer(409, 'invitation_spent')), 'spent')
  assert.equal(stateOfRedemption(answer(409, 'account_exists')), 'account-exists')
})

test('the code names the answer, whatever status carries it', () => {
  assert.equal(stateOfRedemption(answer(500, 'invitation_expired')), 'expired')
})

test('a mistyped code is shown as an unrecognised invitation (Position 244)', () => {
  assert.equal(stateOfRedemption(answer(400, 'malformed_request')), stateOfRedemption(answer(404, 'invitation_not_recognised')))
})

test('an answer that cannot be read selects unavailable', () => {
  for (const body of [undefined, null, 'Bad Gateway', {}, { error: 'x' }, { error: { code: 7 } }, { error: { code: 'toString' } }]) {
    assert.equal(stateOfRedemption({ status: 404, body }), 'unavailable', JSON.stringify(body))
  }
})

test('no answer at all selects unavailable', () => {
  assert.equal(stateOfRedemption(undefined), 'unavailable')
})

test('the messages are the brief\'s, seven and no eighth', () => {
  assert.deepEqual(REDEMPTION_MESSAGES, {
    accepted: 'Your invitation is accepted and your account is ready. Request a sign-in code below.',
    'not-recognised': 'That code and address do not match an invitation. Check both and enter them again.',
    spent: 'That invitation has already been used. If the account is yours, sign in.',
    expired: 'That invitation has expired. Ask for a new one.',
    'account-exists': 'That address already has an account. Sign in instead.',
    'challenge-refused': 'The check did not complete. Try it again.',
    unavailable: 'Invitations cannot be reached just now. Try again in a few minutes.',
  })
})

test('the gate at /invitation: held, the screen, or the Book', () => {
  assert.equal(screenAt('unknown', '/invitation'), 'hold')
  assert.equal(screenAt('absent', '/invitation'), 'invitation')
  assert.equal(screenAt('present', '/invitation'), 'to-book')
  assert.equal(screenAt('absent', '/invitation/'), 'invitation')
})

test('the gate elsewhere is as it was', () => {
  for (const path of ['/', '/account', '/atlas', '/entries/new', '/invitations', '/invitation/x']) {
    assert.equal(screenAt('unknown', path), 'hold', path)
    assert.equal(screenAt('absent', path), 'sign-in', path)
    assert.equal(screenAt('present', path), 'through', path)
  }
  assert.equal(decide('unknown'), 'hold')
  assert.equal(decide('absent'), 'sign-in')
  assert.equal(decide('present'), 'through')
})
