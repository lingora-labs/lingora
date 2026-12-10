import fs from 'node:fs'
import path from 'node:path'
import {createHash,timingSafeEqual} from 'node:crypto'
import {ROOT} from './_ts-loader.mjs'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import {load} from './_ts-loader.mjs'
const p=load('lib/voice/call/gemini-protocol.ts')
if(process.env.LINGORA_LIVE_PREFLIGHT!=='1')console.log('SKIP live Gemini/GPU preflight: explicit opt-in required; offline contract tests still run')
const body=p.tokenBody(0)
// Baseline preservation: diagnostic modes are opt-in and retain the native acoustic tool.
assert.deepEqual(p.setupForSession(),{...p.GEMINI_SETUP,sessionResumption:{}})
assert.equal(p.setupForSession().inputAudioTranscription,undefined)
assert.deepEqual(p.setupForSession(undefined,true,false).inputAudioTranscription,{mode:'VERBATIM'})
assert.deepEqual(p.setupForSession(undefined,true,true).realtimeInputConfig.automaticActivityDetection,{disabled:true})
assert.deepEqual(p.setupForSession(undefined,true,true).tools,p.GEMINI_SETUP.tools)
assert.deepEqual(p.setupForSession(undefined,true,true).generationConfig,p.GEMINI_SETUP.generationConfig)
assert.deepEqual(p.tokenBody(0,undefined,true,true).bidiGenerateContentSetup,p.setupForSession(undefined,true,true))
console.log('PASS baseline native mode preserved; manual and verbatim probes opt-in only')
assert.equal(body.uses,1)
assert.deepEqual(body.bidiGenerateContentSetup.sessionResumption,{})
assert.deepEqual(p.tokenBody(0,'fixture-handle').bidiGenerateContentSetup.sessionResumption,{handle:'fixture-handle'})
assert.equal(body.bidiGenerateContentSetup.model,'models/gemini-3.8-live')
assert.deepEqual(body.bidiGenerateContentSetup.generationConfig.responseModalities,['AUDIO'])
assert.equal(body.bidiGenerateContentSetup.realtimeInputConfig.activityHandling,'START_OF_ACTIVITY_INTERRUPTS')
assert.ok(!('liveConnectConstraints' in body))
assert.deepEqual(p.GEMINI_SETUP.tools[0].functionDeclarations[0].parameters.required,['intent','acoustic'])
assert.deepEqual(p.GEMINI_SETUP.tools[0].functionDeclarations[0].parameters.properties.acoustic.properties.status.enum,['observed','inconclusive','not_requested'])
assert.equal(p.parseNativeAcousticEvidence({status:'observed',source:'current',word:'casa',feature:'stress',observation:'Stress is audible on the final syllable.',limitation:'Model-reported, short utterance.'}).status,'inconclusive')
assert.equal(p.parseNativeAcousticEvidence({status:'observed',source:'current',word:'casa',feature:'grammar',observation:'Wrong spelling',limitation:'none'}).status,'unavailable')
assert.equal(p.parseNativeAcousticEvidence({status:'observed',source:'current',word:'casa',feature:'vowel',observation:'',limitation:'none'}).status,'inconclusive')
assert.equal(p.parseNativeAcousticEvidence(undefined).status,'unavailable')
assert.equal(p.parseNativeAcousticEvidence({status:'observed',source:'current',word:'casa',feature:'stress',observation:'Stress is audible on the first syllable.'}).status,'inconclusive')
const focus={word:'favorita',feature:'stress'}
const wrongStress={status:'observed',source:'current',word:'favorita',feature:'stress',observation:'Second syllable sounds longer.',stress:{syllableCount:4,heardStressIndex:2,cue:'duration'},focus}
assert.equal(p.parseNativeAcousticEvidence(wrongStress).stress.heardStressIndex,2)
assert.equal(p.constrainNativeAcoustic({...wrongStress,feature:'vowel'},focus).status,'inconclusive')
const canonical=p.constrainNativeAcoustic({...wrongStress,focus:undefined},focus)
assert.equal(JSON.stringify(canonical),JSON.stringify(p.parseNativeAcousticEvidence(canonical)),'exact receipt round trip')
assert.equal(p.parseNativeAcousticEvidence({...wrongStress,stress:{syllableCount:4,heardStressIndex:5,cue:'duration'}}).status,'inconclusive')
assert.equal(p.parseNativeAcousticEvidence({status:'not_requested',source:'current'}).status,'not_requested')
assert.equal(p.constrainNativeAcoustic({status:'not_requested',source:'current'},focus).status,'inconclusive')
assert.equal(p.GEMINI_SETUP.realtimeInputConfig.automaticActivityDetection.silenceDurationMs,1100)
assert.equal(p.nativeDispatchDelay(1000,1100),250)
assert.equal(p.nativeDispatchDelay(1000,1400),0)
assert.ok(p.formatNativeAcousticEvidence({status:'inconclusive',source:'current'}).includes('Never claim a defect'))
console.log('PASS native acoustic evidence contract: typed, separated from student text, invalid or missing evidence cannot masquerade as an observation')
if(process.env.LINGORA_LIVE_PREFLIGHT==='1'&&process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===p.GEMINI_BRANCH){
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
    ws.on('open',()=>ws.send(JSON.stringify({setup:p.setupForSession()})))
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

// Check the EXISTING renderer, not a screenshot. Open one idle session, inspect the first JPEG, close.
const G=load('lib/voice/call/sarah-gpu.ts')
function jpegSize(b){
  for(let i=2;i+8<b.length;){
    if(b[i++]!==255)throw Error('invalid JPEG')
    while(b[i]===255)i++
    const m=b[i++]
    if(m===216||m===217)continue
    const n=b.readUInt16BE(i)
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m))return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)]
    if(n<2||i+n>b.length)throw Error('invalid JPEG segment')
    i+=n
  }
  throw Error('JPEG dimensions unavailable')
}
if(process.env.LINGORA_LIVE_PREFLIGHT==='1'&&process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===p.GEMINI_BRANCH){
  const info=await G.openSarahGpu()
  await new Promise((resolve,reject)=>{
    const started=Date.now(),ws=new WebSocket(info.url,{handshakeTimeout:10000});let ended=false,ready=false,first=false,received=0,epoch=0,sent=0,firstAudio=0,maxDelay=0,idle=0
    const timer=setTimeout(()=>end(Error('GPU idle-to-speech transport timeout')),45000)
    function end(error){
      if(ended)return;ended=true;clearTimeout(timer)
      if(ws.readyState===WebSocket.OPEN){ws.send(JSON.stringify({type:'close'}));ws.close()}else if(ws.readyState===WebSocket.CONNECTING)ws.terminate()
      if(error)reject(error);else resolve()
    }
    function sendBlock(){const pcm=Buffer.alloc(info.samples*2);for(let i=0;i<info.samples;i++)pcm.writeInt16LE(Math.round(3500*Math.sin(2*Math.PI*180*i/16000)),i*2);firstAudio=Date.now();sent++;ws.send(JSON.stringify({type:'audio',epoch,id:sent,index:0,validSamples:info.samples,last:true,pcm:pcm.toString('base64')}))}
    ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token:info.token})))
    ws.on('message',(raw,binary)=>{
      try{
        if(!binary){const m=JSON.parse(String(raw));if(m.type==='error')throw Error('GPU auth rejected');if(m.type==='ready'){assert.equal(m.fps,25);assert.equal(m.samples,info.samples);ready=true}return}
        assert.ok(ready);const b=Buffer.from(raw),n=b.readUInt32LE(0),m=JSON.parse(b.subarray(4,4+n).toString())
        if(Number.isSafeInteger(m.seq))ws.send(JSON.stringify({type:'ack',seq:m.seq}))
        assert.equal(m.type,'block');assert.equal(m.fps,25);assert.ok(m.frameSizes.length>0)
        const start=4+n+m.audioBytes;const [w,h]=jpegSize(b.subarray(start,start+m.frameSizes[0]));assert.ok(w>=256&&h>=256)
        if(m.id===0){
          idle++
          if(!first){first=true;console.log('PASS Sarah GPU: first real idle frame '+w+'x'+h+', '+m.fps+' FPS protocol, '+(Date.now()-started)+'ms')}
          // Reproduce the user's idle-to-first-speech transition, not an immediate handshake.
          if(idle===15&&sent===0){console.log('GPU idle-to-speech preflight: 15 real idle blocks, '+(Date.now()-started)+'ms');sendBlock()}
          return
        }
        if(m.epoch!==epoch)return
        assert.equal(m.id,sent);assert.equal(m.validSamples,info.samples);assert.equal(m.frameSizes.length,Math.round(info.samples*25/16000));assert.ok(b.subarray(start,start+m.frameSizes[0]).length>100)
        maxDelay=Math.max(maxDelay,Date.now()-firstAudio);received++
        if(received===6){epoch++;ws.send(JSON.stringify({type:'interrupt',epoch}));sendBlock();return}
        if(received===12){console.log('PASS Sarah GPU: 12 real consecutive PCM-driven blocks, interruption and next epoch; max block round trip '+maxDelay+'ms; '+w+'x'+h);end();return}
        sendBlock()
      }catch{end(Error('GPU frame verification failed'))}
    })
    ws.on('error',()=>end(Error('GPU WebSocket handshake failed')))
    ws.on('close',code=>{if(!ended)end(Error('GPU closed before video: '+code))})
  })
}

const routeSource=fs.readFileSync(path.join(ROOT,'app/api/call/gemini-lab-token/route.ts'),'utf8')
const matcher=routeSource.slice(routeSource.indexOf('function pinOk('),routeSource.indexOf('export async function GET()')).replace('s:string','s')
const pin='fixture-existing-private-pin',fixture='fixture-random-private-link'
const fixtureHash=createHash('sha256').update(fixture).digest('hex')
const match=new Function('createHash','timingSafeEqual','Buffer','process',matcher.replace('d1d4966cb21bd23d7fc8ca265a39077471b5d89f84e9c2e4aab8a724c7d20797',fixtureHash)+'\nreturn pinOk')(createHash,timingSafeEqual,Buffer,{env:{LINGORA_LIVE_TRIAL_PIN:pin}})
assert.equal(match(pin),true);assert.equal(match(fixture),true);assert.equal(match(''),false);assert.equal(match(fixture+'x'),false)
console.log('PASS direct private link: valid link accepted, existing PIN preserved, invalid link denied')

assert.deepEqual(p.groundNativeFocus({word:'favorita',feature:'stress'},'Repite FAVORITA.'),{word:'favorita',feature:'stress'})
assert.equal(p.groundNativeFocus({word:'casa',feature:'vowel'},'repasa casamiento'),null)
assert.equal(p.groundNativeFocus({word:'favorita',feature:'grammar'},'favorita'),null)
assert.deepEqual(p.resolveNativeFocusDeclarations([{word:'favorita',feature:'stress'},{word:'favorita',feature:'stress'}],'favorita'),{word:'favorita',feature:'stress'})
assert.equal(p.resolveNativeFocusDeclarations([{word:'favorita',feature:'stress'},{word:'favorita',feature:'vowel'}],'favorita'),null)
assert.equal(p.resolveNativeFocusDeclarations([],'favorita'),null)
console.log('PASS P0-B canonical target grounding, duplicate agreement and conflict rejection')

// An erroneous written acute accent must not erase an otherwise valid heard-stress report.
const acuteTarget={word:'favorita',feature:'stress'}
const displaced={status:'observed',source:'current',word:'favórita',feature:'stress',observation:'Second syllable prominent',focus:{word:'favórita',feature:'stress'},stress:{syllableCount:4,heardStressIndex:2,cue:'duration'}}
const accepted=p.constrainNativeAcoustic(displaced,acuteTarget)
assert.equal(accepted.status,'observed');assert.equal(accepted.word,'favórita');assert.deepEqual(accepted.focus,acuteTarget);assert.equal(accepted.stress.heardStressIndex,2)
assert.equal(p.constrainNativeAcoustic({...displaced,word:'familia',focus:undefined},acuteTarget).status,'inconclusive')
assert.equal(p.sameNativeTargetWord('año','ano','stress'),false)
assert.equal(p.sameNativeTargetWord('favórita','favorita','vowel'),false)
assert.equal(p.constrainNativeAcoustic({...displaced,stress:undefined},acuteTarget).status,'inconclusive')
console.log('PASS P0-B stress identity: lexical match without substituting written stress for heard evidence')

/* Recover redundant fields only from the provider's own consistent typed report. */
const omittedFeature={...displaced,feature:undefined,observation:undefined}
const normalized=p.constrainNativeAcoustic(omittedFeature,acuteTarget)
assert.equal(normalized.status,'observed')
assert.equal(normalized.feature,'stress')
assert.equal(normalized.stress.heardStressIndex,2)
assert.equal(normalized.stress.cue,'duration')
assert.equal(p.constrainNativeAcoustic({...omittedFeature,focus:undefined},acuteTarget).status,'inconclusive')
assert.equal(p.constrainNativeAcoustic({...omittedFeature,feature:'vowel'},acuteTarget).status,'inconclusive')
assert.equal(p.constrainNativeAcoustic({...omittedFeature,stress:{...displaced.stress,cue:undefined}},acuteTarget).status,'inconclusive')
assert.equal(p.constrainNativeAcoustic({...omittedFeature,stress:{...displaced.stress,heardStressIndex:3}},acuteTarget).stress.heardStressIndex,3)
console.log('PASS P0-B normalize typed evidence without replacing actual heard stress')

{
// Offline autonomous control: preserve default and manual native setup, omit only delegation in control.
const normalManual=p.setupForSession(undefined,true,true);
const autonomous=p.setupForSession(undefined,true,true,true);
assert.ok(normalManual.tools[0].functionDeclarations.some(x=>x.name==='consultar_sol'));
assert.equal(Object.hasOwn(autonomous,'tools'),false);
assert.doesNotMatch(JSON.stringify(autonomous.systemInstruction),/Sol|delegar|consultar_sol/);
for(const k of ['model','generationConfig','realtimeInputConfig','inputAudioTranscription','sessionResumption'])assert.deepEqual(autonomous[k],normalManual[k]);
assert.deepEqual(p.tokenBody(0,undefined,true,true,true).bidiGenerateContentSetup,autonomous);
assert.deepEqual(p.setupForSession(undefined,true,true),normalManual);
const {lastVoicedFrame,latencyRow}=await import('../tools/p0a/latency-clock.mjs');
const fixture=new Float32Array(4096);fixture.fill(.2,1024,2048);
assert.equal(lastVoicedFrame(fixture),1024);assert.equal(lastVoicedFrame(new Float32Array(4096)),null);
assert.deepEqual(latencyRow({speechEndMs:100,firstAudioMs:800,contentMs:1500,completeMs:2000}),{L1:700,L2:1400,L3:1900,L4:null});
assert.equal(latencyRow({speechEndMs:100,firstAudioMs:800}).L2,null);
assert.equal(latencyRow({speechEndMs:100,firstAudioMs:800,contentMs:700}).L2,null);
console.log('PASS isolated autonomous setup and fixture clock; L2 cannot be inferred from first PCM');

// Parse provider-only runner without executing it or minting a token.
const {execFileSync:checkSyntax}=await import('node:child_process');
for(const file of ['tools/p0a/autonomous-control.mjs','tools/p0a/fixture-wav.mjs','tools/p0a/latency-clock.mjs','tools/p0a/run.mjs'])checkSyntax(process.execPath,['--check',path.join(ROOT,file)],{stdio:'pipe'});

}
