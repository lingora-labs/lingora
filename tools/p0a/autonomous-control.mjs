#!/usr/bin/env node
// Provider-only P0-C comparison, ordinary delegation fixtures 1 and 2.
// Never runs a product controller, Sol, GPU, or billing action. Default: offline only.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {readWav,writeWav} from './fixture-wav.mjs'
import {lastVoicedFrame,latencyRow,CAPTURE_RATE,FRAME_SAMPLES} from './latency-clock.mjs'
const HERE=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(HERE,'../..')
const argv=process.argv.slice(2),opt=(k,d)=>{const i=argv.indexOf('--'+k);return i<0?d:argv[i+1]}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const sha256=b=>createHash('sha256').update(b).digest('hex')
const ts=createRequire(import.meta.url)('typescript')
const load=p=>{const o={};new Function('exports','module',ts.transpileModule(fs.readFileSync(path.join(ROOT,p),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(o,{exports:o});return o}
const protocol=load('lib/voice/call/gemini-protocol.ts'),vad=load('app/beta/voice/vad.ts')
const setup=protocol.setupForSession(undefined,true,true,true)
if(Object.hasOwn(setup,'tools')||setup.realtimeInputConfig.automaticActivityDetection.disabled!==true)throw Error('autonomous_setup_not_isolated')
// Match the validated Level A browser wire format. No Blob-to-Buffer coercion.
function decodeProviderMessage(data){
 const m=JSON.parse(typeof data==='string'?data:new TextDecoder().decode(data))
 if(!m||typeof m!=='object'||Array.isArray(m))throw Error('invalid_provider_envelope')
 return m
}
const setupProbe='{"setupComplete":{}}'
for(const input of [setupProbe,new TextEncoder().encode(setupProbe).buffer]){
 if(decodeProviderMessage(input).setupComplete===undefined)throw Error('offline_wire_decoder')
}
const WAVDIR=path.resolve(opt('wav-dir',path.join(HERE,'wav')))
const fixtures=[1,2].map(id=>{const file=path.join(WAVDIR,'student'+id+'.wav'),samples=readWav(file),last=lastVoicedFrame(samples);if(last===null)throw Error('fixture_without_voice');return {id,samples,last,sha256:sha256(fs.readFileSync(file))}})
if(!argv.includes('--live')){console.log(JSON.stringify({offline:true,model:protocol.GEMINI_MODEL,fixtures:fixtures.map(({id,last,sha256})=>({id,lastVoicedFrame:last,sha256})),noNetwork:true}));process.exit(0)}
if(process.env.LINGORA_AUTONOMOUS_FREE_PROJECT_VERIFIED!=='1')throw Error('free_project_verification_required')
const PREVIEW=new URL(process.env.LINGORA_P0A_PREVIEW??'')
if(PREVIEW.protocol!=='https:'||!/^lingora-[a-z0-9-]+-adolfobalaguer7-1860s-projects\.vercel\.app$/.test(PREVIEW.hostname)||PREVIEW.username||PREVIEW.password||PREVIEW.port||PREVIEW.pathname!=='/'||PREVIEW.search||PREVIEW.hash)throw Error('immutable_lingora_preview_required')
const SHA=execFileSync('git',['-C',ROOT,'rev-parse','HEAD'],{encoding:'utf8'}).trim()
const branch=execFileSync('git',['-C',ROOT,'rev-parse','--abbrev-ref','HEAD'],{encoding:'utf8'}).trim()
if(branch!==protocol.GEMINI_AUTONOMOUS_BRANCH&&branch!=='HEAD')throw Error('wrong_branch')
for(const p of ['tools/p0a/autonomous-control.mjs','tools/p0a/latency-clock.mjs','tools/p0a/fixture-wav.mjs','lib/voice/call/gemini-protocol.ts','app/beta/voice/vad.ts'])if(!fs.readFileSync(path.join(ROOT,p)).equals(execFileSync('git',['-C',ROOT,'show',SHA+':'+p])))throw Error('dirty_candidate')
const EXPECTED_BROKER_REVISION='46c9666c2c287c8ae62b4beabc39ddae662a0620'
const BASE_CANDIDATE='351d087236147d40586713d7676453ed83033197'
const api=PREVIEW.origin+'/api/call/gemini-lab-token'
const metaRes=await fetch(api,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
const meta=await metaRes.json()
if(!metaRes.ok||meta.revision!==EXPECTED_BROKER_REVISION||meta.verificationBasis!=='CEO_free_tier_confirmation_2026_12_10'||meta.model!==protocol.GEMINI_MODEL||meta.autonomousProbe!==true||meta.freeProjectVerified!==true||meta.mode!=='private_access_link')throw Error('autonomous_preview_not_verified')
const access=(process.env.LINGORA_P0A_ACCESS||(process.env.LINGORA_P0A_ACCESS_FILE?fs.readFileSync(process.env.LINGORA_P0A_ACCESS_FILE,'utf8'):'')).trim()
if(!access)throw Error('existing_lab_access_required')
const OUT=path.resolve(opt('out','p0c-autonomous-out'))
fs.mkdirSync(OUT,{recursive:true})
const provision=await fetch(api,{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',Origin:PREVIEW.origin},body:JSON.stringify({credential:access,freeProject:true,recoverGemini:true,manualProbe:true,verbatimProbe:true,autonomousProbe:true}),signal:AbortSignal.timeout(15000)})
const token=await provision.json()
if(!provision.ok||token.model!==protocol.GEMINI_MODEL||typeof token.token!=='string'||!token.token.startsWith('auth_tokens/'))throw Error('token_refused_http_'+provision.status)
const start=performance.now(),now=()=>Math.round(performance.now()-start)
const endpoint='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained'
const ws=new WebSocket(endpoint+'?access_token='+encodeURIComponent(token.token))
ws.binaryType='arraybuffer'
let ready=false,failed=null,current=null,closed=false,usage=null
const rows=[],events=[]
const ev=(event,extra={})=>events.push({t:now(),event,...extra})
function send(x){if(ws.readyState!==WebSocket.OPEN)throw Error('socket_not_open');ws.send(JSON.stringify(x))}
function fail(reason){if(!failed)failed=reason}
ws.addEventListener('open',()=>{try{send({setup})}catch{fail('setup_send_failed')}})
ws.addEventListener('error',()=>fail('socket_error'))
ws.addEventListener('close',e=>{closed=true;ev('socket_close',{code:e.code});if(!failed&&rows.length!==fixtures.length)fail('premature_close')})
ws.addEventListener('message',e=>{try{
  const m=decodeProviderMessage(e.data)
  if(m.error||m.goAway||m.toolCall||m.toolCallCancellation){fail(m.error?'provider_error':m.goAway?'provider_goaway':'unexpected_tool');return}
  if(m.setupComplete!==undefined){ready=true;ev('setup_complete')}
  if(m.usageMetadata)usage=m.usageMetadata
  const c=m.serverContent
  if(!c)return
  if(c.interrupted){fail('unexpected_interruption');return}
  for(const part of c.modelTurn?.parts??[]){
    const d=part.inlineData;if(!d?.mimeType?.startsWith('audio/pcm')||!d.data)continue
    if(!current||!current.activityEnded||current.done){fail('audio_outside_closed_input');return}
    const pcm=Buffer.from(d.data,'base64'),rate=Number(/rate=(\d+)/.exec(d.mimeType)?.[1]??24000)
    if(rate!==24000||!pcm.length||pcm.length%2){fail('unexpected_pcm');return}
    const t=now(),scheduled=Math.max(t,current.tailMs??t)
    current.chunks.push(pcm);current.pcmTimeline.push({sampleOffset:current.samples,scheduledMs:scheduled,samples:pcm.length/2})
    if(current.firstPcmMs===null)current.firstPcmMs=t
    current.samples+=pcm.length/2;current.tailMs=scheduled+pcm.length/2/rate*1000
  }
  if(c.turnComplete&&current){if(!current.chunks.length){fail('empty_turn');return}current.done=true;current.providerDoneMs=now()}
}catch(err){ev('provider_message_failure',{phase:ready?'turn':'setup',format:typeof e.data==='string'?'text':e.data instanceof ArrayBuffer?'arraybuffer':'other',error:err instanceof SyntaxError?'syntax':err instanceof TypeError?'type':'envelope_or_handler'});fail('invalid_provider_message')}})
async function until(pred,ms,label){const end=performance.now()+ms;while(!pred()){if(failed||closed)throw Error(failed??'socket_closed');if(performance.now()>=end)throw Error(label);await sleep(5)}}
function encode(samples,rate){
  // Integrate over each source interval: basic anti-aliasing for the 16kHz wire.
  const step=rate/16000,n=Math.floor(samples.length/step),bytes=new Uint8Array(n*2),v=new DataView(bytes.buffer);
  for(let i=0;i<n;i++){const lo=i*step,hi=(i+1)*step;let sum=0,weight=0;
    for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<samples.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=samples[j]*w;weight+=w}
    const x=Math.max(-1,Math.min(1,sum/(weight||1)));v.setInt16(2*i,Math.round(x*(x<0?32768:32767)),true)
  }
  return btoa(String.fromCharCode(...bytes))
}

async function feed(f){
 const row={fixture:f.id,fixtureSha256:f.sha256,speechEndMs:null,activityEndMs:null,activityEnded:false,firstPcmMs:null,tailMs:null,providerDoneMs:null,done:false,samples:0,chunks:[],pcmTimeline:[]}
 current=row;let active=false;const gate=new vad.Vad({...vad.VAD_DEFAULTS,endSilenceMs:1100,maxUtteranceMs:20000}),ring=[]
 const origin=performance.now(),period=FRAME_SAMPLES/CAPTURE_RATE*1000
 // Same capture cadence, 750ms pre-roll, encoder, local VAD and silence as Level A ordinary delegation.
 const maxFrames=Math.ceil(f.samples.length/FRAME_SAMPLES)+Math.ceil(3000/period)
 for(let k=0;k<maxFrames&&!row.activityEnded;k++){
   if(failed||closed)throw Error(failed??'socket_closed')
   const frame=new Float32Array(FRAME_SAMPLES),off=k*FRAME_SAMPLES
   if(off<f.samples.length)frame.set(f.samples.subarray(off,off+FRAME_SAMPLES))
   const at=performance.now(),data=encode(frame,CAPTURE_RATE)
   ring.push({at,data});while(ring.length&&at-ring[0].at>750)ring.shift()
   if(off===f.last){row.speechEndMs=now();ev('student_voiced_end',{fixture:f.id})}
   const e=gate.push(vad.frameDb(frame),at,false)
   if(e?.type==='speech'){active=true;send({realtimeInput:{activityStart:{}}});for(const x of ring)send({realtimeInput:{audio:{data:x.data,mimeType:'audio/pcm;rate=16000'}}})}
   else if(active){send({realtimeInput:{audio:{data,mimeType:'audio/pcm;rate=16000'}}});if(e?.type==='end'){if(e.forced||row.speechEndMs===null||off<f.last)throw Error('premature_or_forced_end');row.activityEnded=true;row.activityEndMs=now();send({realtimeInput:{activityEnd:{}}})}}
   const delay=origin+(k+1)*period-performance.now();if(delay>0)await sleep(delay)
 }
 if(!row.activityEnded)throw Error('no_activity_end')
 await until(()=>row.done,30000,'response_timeout')
 await until(()=>now()>=row.tailMs,30000,'virtual_drain_timeout')
 if(failed)throw Error(failed)
 writeWav(path.join(OUT,'fixture-'+f.id+'-response.wav'),row.chunks,24000)
 // These are only received/scheduled PCM, not actual audible output. L2 stays null pending annotation.
 const proxy=latencyRow({speechEndMs:row.speechEndMs,firstAudioMs:row.firstPcmMs,completeMs:row.tailMs})
 // Estimate the first audible waveform frame on the virtual playout clock, not physical playback.
 const pcm=Buffer.concat(row.chunks);let onset=null
 for(let i=0;i+240<=pcm.length/2;i+=240){let e=0;for(let j=i;j<i+240;j++){const v=pcm.readInt16LE(j*2)/32768;e+=v*v}if(e/240>0.0001){onset=i;break}}
 const seg=onset===null?null:row.pcmTimeline.find(x=>onset>=x.sampleOffset&&onset<x.sampleOffset+x.samples)
 const virtualVoiceOnsetMs=seg===null||seg===undefined?null:Math.round(seg.scheduledMs+(onset-seg.sampleOffset)/24)
 rows.push({fixture:f.id,fixtureSha256:f.sha256,speechEndMs:row.speechEndMs,activityEndMs:row.activityEndMs,firstPcmMs:row.firstPcmMs,providerDoneMs:row.providerDoneMs,virtualDrainMs:Math.round(row.tailMs),pcmTimeline:row.pcmTimeline,L1:null,L2:null,L3:null,L4:null,proxyFirstPcmMs:proxy.L1,proxyVirtualVoiceOnsetMs:virtualVoiceOnsetMs===null?null:virtualVoiceOnsetMs-row.speechEndMs,voiceOnsetSample: onset,proxyVirtualDrainMs:proxy.L3})
 current=null
}
try{await until(()=>ready,20000,'setup_timeout');for(const f of fixtures){await feed(f);await sleep(1500)}}catch(e){fail(/^[a-z0-9_]+$/.test(e?.message??'')?e.message:'control_failed')}finally{if(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING)ws.close();fs.writeFileSync(path.join(OUT,'control.json'),JSON.stringify({candidate:BASE_CANDIDATE,harness:SHA,brokerRevision:EXPECTED_BROKER_REVISION,run:process.env.GITHUB_RUN_ID??null,attempt:process.env.GITHUB_RUN_ATTEMPT??null,job:process.env.GITHUB_JOB??null,model:protocol.GEMINI_MODEL,mode:'autonomous_provider_only',source:'same ordinary fixtures; virtual scheduling, not human audio',certification:'NOT_CERTIFIED',failure:failed,rows,events,usageSnapshot:usage},null,2)+'\n')}
if(failed||rows.length!==fixtures.length)process.exitCode=1
console.log(JSON.stringify({candidate:BASE_CANDIDATE,harness:SHA,completed:rows.length,required:fixtures.length,failure:failed,L2:'NOT_MEASURED',certification:'NOT_CERTIFIED'}))
