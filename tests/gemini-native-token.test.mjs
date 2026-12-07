import assert from 'node:assert/strict'
import WebSocket from 'ws'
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
  console.log('PASS Gemini 3.8 Live: Google accepted credential and locked audio token')
  // Verify the real constrained socket and exact browser setup. No student data, no inference.
  const elapsed=Date.now()
  await new Promise((resolve,reject)=>{
    const url='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token='+encodeURIComponent(result.token)
    const ws=new WebSocket(url,{handshakeTimeout:12000})
    let done=false
    const timer=setTimeout(()=>end(Error('Gemini WebSocket setup timeout')),20000)
    function end(error){
      if(done)return
      done=true;clearTimeout(timer)
      if(ws.readyState===WebSocket.OPEN)ws.close()
      else if(ws.readyState===WebSocket.CONNECTING)ws.terminate()
      if(error)reject(error);else resolve()
    }
    ws.on('open',()=>ws.send(JSON.stringify({setup:p.GEMINI_SETUP})))
    ws.on('message',raw=>{
      try{
        const msg=JSON.parse(String(raw))
        if(msg.setupComplete!==undefined)end()
        else if(msg.error)end(Error('Gemini setup provider error '+(msg.error.code||'unknown')))
      }catch{end(Error('Gemini setup protocol error'))}
    })
    ws.on('error',()=>end(Error('Gemini WebSocket handshake failed')))
    ws.on('close',code=>{if(!done)end(Error('Gemini WebSocket closed before setup: '+code))})
  })
  console.log('PASS Gemini 3.8 Live: real constrained WebSocket setupComplete in '+(Date.now()-elapsed)+'ms; session closed without inference')
}
