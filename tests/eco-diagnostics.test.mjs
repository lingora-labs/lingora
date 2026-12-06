import assert from 'node:assert/strict'
import {load} from './_ts-loader.mjs'
const {parseEcoDiagnostic}=load('app/beta/voice/eco-diagnostics.ts')
assert.deepEqual(parseEcoDiagnostic({stage:'gpu',code:'webgl_unavailable',elapsedMs:24.5,webgl2:false,raw:'private',audio:'private'}),{stage:'gpu',code:'webgl_unavailable',elapsedMs:25,webgl2:false})
assert.equal(parseEcoDiagnostic({stage:'unknown',code:'renderer',elapsedMs:20}),null)
assert.equal(parseEcoDiagnostic({stage:'sdk',code:'raw error',elapsedMs:20}),null)
assert.equal(parseEcoDiagnostic({stage:'sdk',code:'progress',elapsedMs:Infinity}),null)
console.log('ECO diagnostic: bounded stage/code, no raw text or audio')
