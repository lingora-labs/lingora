// B1 · ARCH persistence: 15 offline checks of the turn ledger. No model, network, GPU or browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTurnLedger, odAllowed, TURN_STATES as S } from '../app/beta/turn-ledger.js'

function fakeStore({ failTurnWrites = 0 } = {}) {
  const log = { turns: [], marks: [], facts: [], attempts: 0 }
  let failures = failTurnWrites
  return {
    log,
    async writeTurn(id, record) { log.attempts++; if (failures > 0) { failures--; throw new Error('store_down') } log.turns.push({ id, record }) },
    async markTurn(id, patch) { log.marks.push({ id, patch }) },
    async writeFacts(id, facts) { log.facts.push({ id, facts }) },
  }
}
const result = (text = 'Hola', facts = [{ kind: 'stress', word: 'favorita', ok: true }]) => ({
  messages: [{ role: 'assistant', content: text }], state: { phase: 'practice' }, facts,
})

test('01 normal turn: one canonical turn write and one facts write', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.invoke('t1'); assert.equal(L.prepare('t1', result()), true)
  assert.equal(store.log.turns.length, 0, 'nothing written before playback')
  assert.equal(await L.playbackStart('t1'), true); L.playbackProgress('t1', 1800)
  assert.equal(await L.complete('t1', 2400), true)
  assert.equal(store.log.turns.length, 1); assert.equal(store.log.facts.length, 1)
  assert.deepEqual(store.log.marks.at(-1).patch, { status: 'completed', heardMs: 2400 })
  assert.equal(L.state('t1'), S.COMPLETED)
})

test('02 interruption before the response arrives: no write, late response ignored', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); assert.equal(await L.interrupt('t1'), true)
  assert.equal(L.prepare('t1', result()), false)
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(store.log.turns.length + store.log.facts.length + store.log.marks.length, 0)
})

test('03 interruption after the response arrives: proposal discarded, no write', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result()); assert.equal(await L.interrupt('t1'), true)
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(store.log.turns.length + store.log.facts.length, 0)
  assert.equal(L.state('t1'), S.CANCELLED)
})

test('04 interruption when ready but before playback: no write', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result()); assert.equal(L.ready('t1'), true)
  assert.equal(L.cancel('t1', 'student_spoke'), true)
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(store.log.turns.length + store.log.facts.length, 0)
})

test('05 barge-in during playback: new turn interrupts the playing one, no facts for it', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result()); await L.playbackStart('t1'); L.playbackProgress('t1', 700)
  await L.begin('t2')
  assert.equal(L.state('t1'), S.INTERRUPTED)
  assert.equal(await L.complete('t1'), false, 'interrupted turn cannot complete later')
  assert.equal(store.log.facts.length, 0)
  assert.deepEqual(store.log.marks.at(-1), { id: 't1', patch: { status: 'interrupted', heardMs: 700, reason: 'barge_in' } })
})

test('06 late response after cancellation never writes', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.cancel('t1')
  assert.equal(L.prepare('t1', result('tarde')), false)
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(L.metrics.ignoredLate, 1)
  assert.equal(store.log.turns.length, 0)
})

test('07 duplicated playback and completion events write once', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result())
  assert.equal(await L.playbackStart('t1'), true); assert.equal(await L.playbackStart('t1'), false)
  assert.equal(await L.complete('t1'), true); assert.equal(await L.complete('t1'), false)
  assert.equal(store.log.turns.length, 1); assert.equal(store.log.facts.length, 1)
  assert.equal(L.metrics.duplicatePlayback, 1); assert.equal(L.metrics.duplicateComplete, 1)
})

test('08 watchdog expiry: turn cancelled, the slow answer cannot write', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.invoke('t1')
  assert.equal(L.cancel('t1', 'tutor_deadline'), true)
  assert.equal(L.prepare('t1', result('respuesta lenta')), false)
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(store.log.turns.length + store.log.facts.length + store.log.marks.length, 0)
})

test('09 two concurrent turns: the newer supersedes the unplayed one; each key written at most once', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('a'); L.prepare('a', result('A'))
  await L.begin('b'); L.prepare('b', result('B'))
  assert.equal(L.state('a'), S.CANCELLED)
  assert.equal(await L.playbackStart('a'), false)
  assert.equal(await L.playbackStart('b'), true); await L.complete('b')
  assert.deepEqual(store.log.turns.map(t => t.id), ['b'])
  assert.equal(store.log.turns[0].record.messages[0].content, 'B')
  assert.equal(L.metrics.superseded, 1)
})

test('10 reconnection: pending turn of the old session version is discarded', async () => {
  const store = fakeStore(), L = createTurnLedger({ store, sessionVersion: 1 })
  await L.begin('t1'); L.invoke('t1')
  L.reconnect(2)
  assert.equal(L.state('t1'), S.CANCELLED)
  assert.equal(L.prepare('t1', result(), { version: 1 }), false)
  await L.begin('t2'); assert.equal(L.prepare('t2', result(), { version: 1 }), false, 'stale version rejected')
  assert.equal(L.prepare('t2', result(), { version: 2 }), true)
  assert.equal(await L.playbackStart('t2'), true)
  assert.equal(store.log.turns.length, 1); assert.equal(store.log.turns[0].record.version, 2)
})

test('11 failure during consolidation: not marked playing; retry writes exactly once', async () => {
  const store = fakeStore({ failTurnWrites: 1 }), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result())
  assert.equal(await L.playbackStart('t1'), false)
  assert.equal(L.state('t1'), S.PREPARED); assert.equal(L.metrics.writeFailures, 1)
  assert.equal(await L.playbackStart('t1'), true)
  assert.equal(store.log.attempts, 2); assert.equal(store.log.turns.length, 1)
})

test('12 pedagogical memory integrity: facts are a frozen copy of this turn only', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  const r = result('Bien', [{ kind: 'stress', word: 'favorita', ok: true }])
  await L.begin('t1'); L.prepare('t1', r)
  r.facts[0].ok = false; r.messages[0].content = 'mutated'
  await L.playbackStart('t1'); await L.complete('t1')
  assert.deepEqual(store.log.facts, [{ id: 't1', facts: [{ kind: 'stress', word: 'favorita', ok: true }] }])
  assert.equal(store.log.turns[0].record.messages[0].content, 'Bien')
})

test('13 heard versus generated: explicit interruption keeps heardMs, marks partial, no learning facts', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1'); L.prepare('t1', result('Una explicación larga'))
  await L.playbackStart('t1'); L.playbackProgress('t1', 900); L.playbackProgress('t1', 1300); L.playbackProgress('t1', 1100)
  assert.equal(await L.interrupt('t1', 1250), true)
  assert.equal(store.log.turns.length, 1, 'the heard part stays in the conversation')
  assert.equal(store.log.facts.length, 0, 'not registered as learned')
  assert.deepEqual(store.log.marks.at(-1).patch, { status: 'interrupted', heardMs: 1300, reason: 'student_interrupt' })
})

test('14 speculative dispatch discarded: the fallback invocation is counted once, one write', async () => {
  const store = fakeStore(), L = createTurnLedger({ store })
  await L.begin('t1', { speculative: true }); L.invoke('t1'); L.prepare('t1', result('especulativa'))
  assert.equal(L.discardSpeculative('t1'), true); assert.equal(L.discardSpeculative('t1'), false)
  L.invoke('t1'); L.prepare('t1', result('canónica'))
  await L.playbackStart('t1')
  const m = L.metrics
  assert.equal(m.providerInvocations, 2); assert.equal(m.speculativeDiscarded, 1); assert.equal(m.fallbackInvocations, 1)
  assert.deepEqual(store.log.turns.map(t => t.record.messages[0].content), ['canónica'])
})

test('15 OD blocked when focus, exercise or acoustic evaluation is active; unknown fails closed', () => {
  assert.equal(odAllowed({ focusActive: false, exerciseActive: false, acousticPending: false }), true)
  assert.equal(odAllowed({ focusActive: true, exerciseActive: false, acousticPending: false }), false)
  assert.equal(odAllowed({ focusActive: false, exerciseActive: true, acousticPending: false }), false)
  assert.equal(odAllowed({ focusActive: false, exerciseActive: false, acousticPending: true }), false)
  assert.equal(odAllowed({ focusActive: false }), false)
  assert.equal(odAllowed(undefined), false)
})
