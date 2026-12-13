import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const s=fs.readFileSync(new URL('../app/beta/voice/gemini-sarah-session.js',import.meta.url),'utf8')
test('ordinary turn close uses its own 900 ms constant; recovery keeps 1100 ms', () => {
  assert.match(s,/const TURN_END_SILENCE_MS=900;/)
  assert.match(s,/const PHYSICAL_QUIET_MS=1100;/)
  assert.match(s,/new Vad\(\{\.\.\.VAD_DEFAULTS,endSilenceMs:TURN_END_SILENCE_MS,/)
  assert.match(s,/performance\.now\(\)-\(cap\.lastVoiceAt\?\?0\)<PHYSICAL_QUIET_MS/)
})
