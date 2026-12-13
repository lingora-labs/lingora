// R9a/R11a: Sarah stays rendered while listening and keeps 512 px under congestion. Static, no GPU.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const client = fs.readFileSync(new URL('../app/beta/voice/gemini-gpu-output.js', import.meta.url), 'utf8')
const server = fs.readFileSync(new URL('../gpu/sarah-imtalker/imtalker_8092/stream_server_v2.py', import.meta.url), 'utf8')
test('client does not request the static listening hold', () => {
  assert.match(client, /const LIVE_LISTENING=true/)
  assert.match(client, /capabilities:LIVE_LISTENING\?\['lookahead-v1'\]:\['neutral-hold-v1','lookahead-v1'\]/)
})
test('acoustic lookahead is negotiated independently of the hold (client and server)', () => {
  assert.match(client, /this\.lookaheadSamples=m\.lookaheadSamples===this\.samples&&this\.samples<=8000\?this\.samples:0/)
  assert.match(server, /lookahead_samples=self\.engine\.lookahead_samples if 'lookahead-v1' in caps and self\.engine\.lookahead_samples>0 else 0/)
  assert.match(server, /neutral_mode='neutral-hold-v1' in caps/)
})
test('server renders idle blocks from silence when no hold is negotiated', () => {
  assert.match(server, /item=\{'id':0,'epoch':epoch,'validSamples':self\.engine\.samples,'last':False,'pcm':bytes\(self\.engine\.samples\*2\)\}/)
})
test('quality ladder never drops below 512 px', () => {
  const ladder = server.match(/^LADDER=\[(.*)\]$/m)[1]
  const px = [...ladder.matchAll(/\((\d+),(\d+)\)/g)].map(m => Number(m[1]))
  assert.ok(px.length >= 2 && px.every(p => p === 512), String(px))
})

test('R13: listening renders with audio guidance 1.0 (closed mouth, no teeth); speech keeps the configured guidance', () => {
  assert.match(server, /LISTEN_CFG=1\.0/)
  assert.match(server, /self\.base\.cfg\.a_cfg_scale=LISTEN_CFG if idle else self\.speech_cfg/)
  assert.match(server, /self\.engine\.generate,session,pcm,reset,item\.get\('lookahead'\),item\['id'\]==0\)/)
})
