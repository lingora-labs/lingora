// R2 wiring: the real page and controller route native Sarah turns through the turn ledger. Static, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const page = fs.readFileSync(new URL('../app/beta/use-beta-page.ts', import.meta.url), 'utf8')
const ctl = fs.readFileSync(new URL('../app/beta/voice/gemini-sarah-session.js', import.meta.url), 'utf8')
const view = fs.readFileSync(new URL('../app/beta/beta-page-view.tsx', import.meta.url), 'utf8')

test('native done-branch prepares and skips the immediate save and absorb', () => {
  const i = page.indexOf("if (opts?.requireSol && payload.nativeTurnId) {\n                  // Native call turn")
  assert.ok(i > 0, 'native branch present')
  const branch = page.slice(i, page.indexOf('\n                }\n', i))
  assert.match(branch, /nativeLedger\(\)\.prepare\(/)
  assert.match(branch, /continue$/m)
  assert.doesNotMatch(branch, /saveActive\(|absorbTurn\(/)
})
test('a native turn begins in the ledger before the student message is added', () => {
  const s = page.slice(page.indexOf('const sendNativeTurn'), page.indexOf('const call = useCall'))
  assert.ok(s.indexOf('nativeLedger().begin(meta.id)') > 0 && s.indexOf('nativeLedger().begin(meta.id)') < s.indexOf("addMsg({sender:'user'"))
})
test('learning facts are absorbed only through the ledger completion path', () => {
  const store = page.slice(page.indexOf('createTurnLedger({ store: {'), page.indexOf('const nativeLedger = ()'))
  assert.match(store, /async writeFacts\([^)]*\) \{[\s\S]*absorbTurnRef\.current\(/)
  assert.doesNotMatch(store.slice(store.indexOf('async writeTurn'), store.indexOf('async markTurn')), /absorbTurn/)
})
test('controller emits playback on first authorized audio, complete on played, interrupt or cancel otherwise', () => {
  assert.match(ctl, /createGeminiSarahSession\(notify,delegate,getCanvas,turnEvents\)/)
  assert.match(ctl, /firstAudioMs=stamp\(\);clearSpeechWatch\(r\);emitTurn\(r\.responseTurn,'playback'\)/)
  assert.match(ctl, /if\(outcome==='played'\)emitTurn\(turn,'complete'\);else if\(turn\.firstAudioMs!==undefined\)emitTurn\(turn,'interrupt'/)
  assert.match(ctl, /turn\.delegated=true\n(?:\s*if\(adopt\)[^\n]*\n)?\s*const work=(?:adopt\?adopt\.work:)?Promise\.resolve\(delegate\(/)
  assert.match(view, /\(\)=>nativeCanvas\.current,nativeTurnEvents\)/)
})
