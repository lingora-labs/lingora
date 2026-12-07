import assert from 'node:assert/strict'
import {load} from './_ts-loader.mjs'
const p=load('lib/voice/call/gemini-protocol.ts')
const body=p.tokenBody(0)
assert.equal(body.uses,1)
assert.equal(body.bidiGenerateContentSetup.model,'models/gemini-3.8-live')
assert.deepEqual(body.bidiGenerateContentSetup.generationConfig.responseModalities,['AUDIO'])
assert.equal(body.bidiGenerateContentSetup.realtimeInputConfig.activityHandling,'START_OF_ACTIVITY_INTERRUPTS')
assert.ok(!('liveConnectConstraints' in body))
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===p.GEMINI_BRANCH){
  assert.ok(process.env.GEMINI_API_KEY,'Gemini credential absent in preview build')
  const result=await p.mintGeminiToken(process.env.GEMINI_API_KEY)
  if(!result.ok)throw Error('Gemini provisioning preflight: HTTP '+result.status+' '+result.reason)
  console.log('PASS Gemini 3.8 Live: Google accepted credential and locked audio token; no audio or Sol inference executed')
}
