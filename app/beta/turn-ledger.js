// Turn ledger: the single owner of persistence for a voice turn.
// Willy (Sol) may generate freely; nothing becomes canonical until the student
// actually starts hearing it. Pure module: no React, no network, no timers.
//
// Contract (DAE ARCH, 13 Dec 2026):
//   CAPTURED/GENERATING -> PREPARED -> READY -> PLAYING -> COMPLETED
//                       \-> CANCELLED (any state before PLAYING, no write)
//   PLAYING -> INTERRUPTED (turn record kept with heardMs, no learning facts)
// Writes:
//   store.writeTurn(turnId, record)   exactly once, at playback start (idempotent key = turnId)
//   store.markTurn(turnId, patch)     status/heardMs update of that same record (never a new message)
//   store.writeFacts(turnId, facts)   exactly once, only when the turn COMPLETES
// Late results of cancelled turns or of a previous session version never write.

export const TURN_STATES = Object.freeze({
  GENERATING: 'generating',
  PREPARED: 'prepared',
  READY: 'ready',
  PLAYING: 'playing',
  COMPLETED: 'completed',
  INTERRUPTED: 'interrupted',
  CANCELLED: 'cancelled',
})

const S = TURN_STATES
const PRE_PLAY = new Set([S.GENERATING, S.PREPARED, S.READY])
const TERMINAL = new Set([S.COMPLETED, S.INTERRUPTED, S.CANCELLED])

function copy(value) {
  if (value === undefined) return undefined
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value))
}

// Direct dispatch (OD) is only allowed on ordinary turns. Unknown state fails closed.
export function odAllowed(state) {
  if (!state || typeof state !== 'object') return false
  const { focusActive, exerciseActive, acousticPending } = state
  if (typeof focusActive !== 'boolean' || typeof exerciseActive !== 'boolean' || typeof acousticPending !== 'boolean') return false
  return !focusActive && !exerciseActive && !acousticPending
}

/**
 * @param {{ store: { writeTurn: (id: string, record: any) => any, markTurn: (id: string, patch: any) => any, writeFacts: (id: string, facts: any) => any }, sessionVersion?: number }} options
 */
export function createTurnLedger({ store, sessionVersion = 0 }) {
  if (!store || typeof store.writeTurn !== 'function' || typeof store.markTurn !== 'function' || typeof store.writeFacts !== 'function') {
    throw new TypeError('turn_ledger_store_required')
  }
  let version = sessionVersion
  const turns = new Map()
  const metrics = {
    turnWrites: 0, factWrites: 0, writeFailures: 0,
    ignoredLate: 0, ignoredStale: 0, duplicatePlayback: 0, duplicateComplete: 0,
    providerInvocations: 0, speculativeDiscarded: 0, fallbackInvocations: 0, superseded: 0,
  }

  const turnOf = id => turns.get(id)

  function cancelTurn(turn, reason) {
    turn.state = S.CANCELLED
    turn.reason = reason
    turn.prepared = null
  }

  async function interruptTurn(turn, heardMs, reason) {
    if (Number.isFinite(heardMs)) turn.heardMs = Math.max(turn.heardMs, heardMs)
    turn.state = S.INTERRUPTED
    turn.reason = reason
    await store.markTurn(turn.id, { status: 'interrupted', heardMs: turn.heardMs, reason })
  }

  const api = {
    get version() { return version },
    get metrics() { return { ...metrics } },
    state(id) { return turnOf(id)?.state },

    // A new student turn supersedes any turn that has not started playing and
    // interrupts the one that is playing (barge-in): intention first.
    async begin(id, { speculative = false } = {}) {
      if (turns.has(id)) throw new Error('turn_exists')
      for (const other of turns.values()) {
        if (PRE_PLAY.has(other.state)) { cancelTurn(other, 'superseded'); metrics.superseded++ }
        else if (other.state === S.PLAYING) await interruptTurn(other, undefined, 'barge_in')
      }
      turns.set(id, { id, version, state: S.GENERATING, speculative, invocations: 0, prepared: null, heardMs: 0, written: false, factsWritten: false })
    },

    // Count a provider call for this turn. A call after a discarded speculative
    // dispatch is the fallback and is counted once as such.
    invoke(id) {
      const turn = turnOf(id)
      if (!turn || TERMINAL.has(turn.state)) return 0
      turn.invocations++
      metrics.providerInvocations++
      if (turn.discardedSpeculative && turn.invocations === 2) metrics.fallbackInvocations++
      return turn.invocations
    },

    discardSpeculative(id) {
      const turn = turnOf(id)
      if (!turn || !turn.speculative || !PRE_PLAY.has(turn.state) || turn.discardedSpeculative) return false
      turn.prepared = null
      turn.state = S.GENERATING
      turn.discardedSpeculative = true
      metrics.speculativeDiscarded++
      return true
    },

    // Store Sol's result as a proposal. Never writes.
    prepare(id, result, { version: resultVersion = version } = {}) {
      const turn = turnOf(id)
      if (!turn || TERMINAL.has(turn.state) || turn.state === S.PLAYING) { metrics.ignoredLate++; return false }
      if (resultVersion !== version || turn.version !== version) { metrics.ignoredStale++; return false }
      turn.prepared = copy(result) ?? {}
      turn.state = S.PREPARED
      return true
    },

    ready(id) {
      const turn = turnOf(id)
      if (!turn || turn.state !== S.PREPARED) return false
      turn.state = S.READY
      return true
    },

    cancel(id, reason = 'cancelled') {
      const turn = turnOf(id)
      if (!turn || !PRE_PLAY.has(turn.state)) return false
      cancelTurn(turn, reason)
      return true
    },

    reconnect(newVersion) {
      if (newVersion === version) return
      version = newVersion
      for (const turn of turns.values()) if (PRE_PLAY.has(turn.state)) cancelTurn(turn, 'reconnect')
    },

    // The only canonical write of the turn. Idempotent per turnId.
    async playbackStart(id) {
      const turn = turnOf(id)
      if (!turn) return false
      if (turn.written || turn.state === S.PLAYING || TERMINAL.has(turn.state)) {
        if (turn.written) metrics.duplicatePlayback++
        return false
      }
      if (turn.state !== S.PREPARED && turn.state !== S.READY) return false
      if (turn.version !== version) { cancelTurn(turn, 'stale'); metrics.ignoredStale++; return false }
      const { messages = [], state = null } = turn.prepared
      try {
        await store.writeTurn(id, { messages: copy(messages), state: copy(state), status: 'playing', heardMs: 0, version })
      } catch (error) {
        metrics.writeFailures++
        return false // stays PREPARED/READY: a retry writes once, never twice
      }
      turn.written = true
      turn.state = S.PLAYING
      metrics.turnWrites++
      return true
    },

    playbackProgress(id, heardMs) {
      const turn = turnOf(id)
      if (!turn || turn.state !== S.PLAYING || !Number.isFinite(heardMs)) return false
      turn.heardMs = Math.max(turn.heardMs, heardMs)
      return true
    },

    // Student interrupted. Before playback: nothing is written.
    // During playback: the record keeps what was actually heard, no learning facts.
    async interrupt(id, heardMs) {
      const turn = turnOf(id)
      if (!turn) return false
      if (PRE_PLAY.has(turn.state)) { cancelTurn(turn, 'interrupted_before_playback'); return true }
      if (turn.state !== S.PLAYING) return false
      await interruptTurn(turn, heardMs, 'student_interrupt')
      return true
    },

    // Learning facts and memory become canonical only for a fully delivered turn.
    async complete(id, heardMs) {
      const turn = turnOf(id)
      if (!turn) return false
      if (turn.factsWritten || turn.state === S.COMPLETED) { metrics.duplicateComplete++; return false }
      if (turn.state !== S.PLAYING) return false
      if (Number.isFinite(heardMs)) turn.heardMs = Math.max(turn.heardMs, heardMs)
      await store.writeFacts(id, copy(turn.prepared.facts ?? null))
      turn.factsWritten = true
      metrics.factWrites++
      turn.state = S.COMPLETED
      await store.markTurn(id, { status: 'completed', heardMs: turn.heardMs })
      return true
    },
  }
  return api
}
