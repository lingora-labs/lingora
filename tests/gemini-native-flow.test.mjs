import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {ROOT,load} from './_ts-loader.mjs'
const source=name=>fs.readFileSync(path.join(ROOT,name),'utf8')
const C=new Function(source('app/beta/voice/gemini-gpu-output.js').replace('export class','class')+'\nreturn GeminiGpuOutput')()
const calls=[]
const ctx={currentTime:1,createBuffer:(_,n,r)=>({duration:n/r,getChannelData:()=>new Float32Array(n)}),createBufferSource:()=>({connect(){},disconnect(){},start(t){calls.push(['audio',t])},stop(){calls.push(['stop'])}}),destination:{}}
const wsMessages=[]
function makeOutput(failed=false){
 const out=Object.create(C.prototype)
 Object.assign(out,{ctx,canvas:{},info:{samples:15360},epoch:0,seq:0,connection:0,recovering:false,recoveryAttempts:0,maxRecoveries:2,blocks:new Map(),playQueue:[],sources:new Set(),audioQueue:[],audioPendingSeconds:0,videoFailed:failed,frames:[],segments:[],segment:null,next:ctx.currentTime,idleAt:ctx.currentTime,speechAt:Infinity,metrics:{audioChunksPlayed:0,audioSamplesScheduled:0,pairedAudioBlocks:0,audioOnlyBlocks:0,underruns:0,videoResets:0,interruptions:0,maxPairWaitMs:0,maxGpuDelayMs:0,maxGpuBlockMs:0,maxPacketBytes:0,maxDecodeMs:0,lateFrames:0,blocks:0,idleBlocks:0,idleDropped:0,staleVideoBlocks:0,expiredVideoBlocks:0},closed:false,gpuReady:!failed,samples:15360,fps:25,status(){},ws:{readyState:WebSocket.OPEN,send(s){wsMessages.push(JSON.parse(s))}},reject(){},fail(){}})
 return out
}
const pcm=Buffer.alloc(2400*2).toString('base64')
const out=makeOutput(true)
out.push(pcm,'audio/pcm;rate=24000');out.push(pcm,'audio/pcm;rate=24000')
assert.equal(calls.length,2,'explicit audio-only fallback schedules original PCM')
assert.ok(Math.abs(calls[1][1]-calls[0][1]-.1)<1e-8)
assert.equal(out.metrics.audioChunksPlayed,2)
out.interrupt()
assert.equal(out.sources.size,0);assert.equal(calls.filter(x=>x[0]==='stop').length,2)
out.push(pcm,'audio/pcm;rate=24000')
assert.equal(out.sources.size,1,'new native turn after interruption')
const c=source('app/beta/voice/gemini-sarah-session.js')
assert.ok(c.includes('r.approved=true;r.approvedCall=id;r.interrupted=false'))
assert.ok(!c.includes('await r.gpu.ready'))
assert.ok(source('server/api/chat-entry.ts').includes("?'gemini-native-delegation':'live-transcribe'"))
console.log('PASS explicit bounded audio-only fallback, native PCM, interruption and next turn; native delegation contract')

 // Real controller lifecycle exercised with simulated provider activity; no billed audio.
 const controllerSource=source('app/beta/voice/gemini-sarah-session.js').replace(/^import .*;$/gm,'').replace('export function','function').replace('return {start,stop,toggleMute,evidence:()=>evidence.slice()}','return {start,stop,toggleMute,evidence:()=>evidence.slice(),inject:(r,m)=>{current=r;handleMessage(r,m)},recover:(r,ws,code)=>{current=r;return recoverGemini(r,ws,code)},expire:(r,turn)=>{current=r;clearDelegationWatch(r);expireDelegation(r,turn)},capture:(r,frame)=>{current=r;rememberNativeCapture(r,frame)},physical:(r,frame,db)=>{current=r;if(!r.nativeReplay){rememberNativeCapture(r,frame);observePhysicalCapture(r,frame,db)}},gate:(r,voiced)=>replayMicGate(r,voiced)}')
 const makeController=new Function('MODEL','setupForSession','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus','Vad','VAD_DEFAULTS',controllerSource+'\nreturn createGeminiSarahSession')('test',handle=>({sessionResumption:handle?{handle}:{}}),...['parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus'].map(k=>load('lib/voice/call/gemini-protocol.ts')[k]),load('app/beta/voice/vad.ts').Vad,load('app/beta/voice/vad.ts').VAD_DEFAULTS)
 const ui=[],controller=makeController(p=>ui.push(p),async()=>'',()=>null)
 let cuts=0
 const state={metrics:{nativeInterruptions:0},approved:false,interrupted:false,calls:new Map(),gpu:{sources:new Set([1]),interrupt(){cuts++;this.sources.clear();return 1}}}
 controller.inject(state,{voiceActivity:{type:'ACTIVITY_START'}})
 assert.equal(cuts,1,'provider speech start must stop even audio buffered after provider turnComplete')
 assert.equal(state.interrupted,true);assert.equal(state.metrics.activityCutoffs,1)
 controller.inject(state,{serverContent:{interrupted:true}})
 assert.equal(cuts,1,'duplicate provider interruption must not increment GPU epoch twice')
 controller.inject(state,{voiceActivity:{type:'ACTIVITY_END'}})
 assert.ok(Number.isFinite(state.activityEndedAt))
 assert.equal(state.metrics.activityEnds,1)
 console.log('PASS Sarah activity lifecycle: native VAD cuts queued playback after turn completion; duplicate interruption idempotent; timing instrumentation')

 // Reproduce the regression: 35 seconds of PCM arriving faster than playback.
 out.interrupt();calls.length=0
 for(let i=0;i<350;i++)out.push(pcm,'audio/pcm;rate=24000')
 assert.ok(out.audioQueue.length>300,'long responses must remain queued instead of terminating')
 assert.ok(out.sources.size<25,'bounded scheduled-node horizon')
 const originalTail=ctx.currentTime+35+.045;assert.ok(out.audioPendingSeconds>30,'35s native burst remains buffered')
 for(let i=0;i<350;i++){ctx.currentTime+=.1;out.pump()}
 assert.equal(out.audioQueue.length,0);assert.equal(calls.filter(x=>x[0]==='audio').length,350)
 assert.ok(Math.abs(out.next-originalTail)<.11,'continuous playback timeline')
 out.interrupt();assert.equal(out.audioQueue.length,0);assert.equal(out.sources.size,0)
 console.log('PASS Sarah 35-second burst: all PCM scheduled without 20-second abort; bounded WebAudio horizon; interruption clears queue')

assert.ok(c.includes('delegate(q,ctrl.signal,acoustic,{id:turn.id,prior})'))
assert.ok(source('app/beta/use-beta-page.ts').includes('nativeAcoustic:acoustic'))
assert.ok(source('server/api/chat-entry.ts').includes('nativeAcoustic:nativeEvidence'))
assert.ok(source('server/mentors/mentor-engine.ts').includes('formatNativeAcousticEvidence(params.request.voice.nativeAcoustic)'))
assert.ok(source('lib/context-pack.ts').includes("v.transport==='gemini-native'"))
assert.ok(source('app/beta/beta-page-view.tsx').includes('report={native.report}'))
console.log('PASS native acoustic evidence route and end-of-call report wiring')

// Explicit tutor entry and private-access recovery must preserve existing conversations and the frozen Anam route.
const page=source('app/beta/beta-page-view.tsx'), hook=source('app/beta/use-beta-page.ts'), screen=source('app/beta/voice/call-screen.tsx')
assert.ok(hook.includes("get('entry') === 'tutors'"))
assert.ok(hook.includes('newConversation(sp, fresh())'))
assert.ok(page.includes('data-testid="sarah-access-dialog"'))
assert.ok(page.includes('type="password"'))
assert.ok(page.includes("if(!accessRef.current){setAccessPrompt(true);return}"))
assert.ok(page.includes('data-testid="call-frozen-anam"'))
assert.ok(c.includes("issued.error==='lingora_access_denied')notify({accessRejected:true})"))
assert.ok(screen.includes("phase==='error'?t('GPU no conectada')"))
console.log('PASS selector entry and protected Sarah access recovery wiring')

// Forensic reproduction: model runs quickly but renderer packet arrives 3.46s later.
// All frames must still be paired with the native audio, not discarded as late.
ctx.currentTime=100;calls.length=0;wsMessages.length=0
const pair=makeOutput(false)
const speech=Buffer.alloc(23040*2).toString('base64')
pair.push(speech,'audio/pcm;rate=24000')
assert.equal(calls.length,0,'no speech plays before its matching video arrives')
assert.equal(pair.blocks.size,1)
const b=[...pair.blocks.values()][0];b.sent=performance.now()-3461
const images=Array.from({length:24},()=>({close(){}}))
pair.blocks.delete(b.id);b.images=images;ctx.currentTime+=3.461
pair.pump()
assert.equal(pair.metrics.pairedAudioBlocks,1)
assert.equal(pair.frames.length,24)
assert.equal(pair.frames[0].at,calls[0][1],'audio and first lip frame share presentation timestamp')
assert.equal(pair.metrics.videoResets,0)
pair.interrupt();assert.equal(pair.frames.length,0);assert.equal(pair.sources.size,0)
assert.equal(pair.audioPendingSeconds,0)
assert.equal(wsMessages.at(-1).type,'interrupt')
const burst=makeOutput(false);calls.length=0;wsMessages.length=0
for(let i=0;i<80;i++)burst.push(pcm,'audio/pcm;rate=24000')
assert.equal(burst.blocks.size,1,'one outstanding block until acknowledgement')
assert.equal(wsMessages.length,1,'no flooding renderer')
assert.equal(calls.length,0)
const timed=[...burst.blocks.values()][0];timed.sent=performance.now()-6100
burst.pump()
assert.equal(burst.videoFailed,true);assert.equal(burst.metrics.expiredVideoBlocks,1)
assert.ok(calls.length>0,'bounded fail-open retains native PCM')
assert.equal(burst.metrics.pairedAudioBlocks,0,'no false lip sync claim')
assert.equal(burst.metrics.videoResets,0)
assert.ok(c.includes('constrainNativeAcoustic(sensor,focus)'))
 assert.ok(c.includes('const focus=r.acousticFocus??undefined'),'only canonical Tutor focus can constrain sensor evidence')
console.log('PASS 3.46s delayed real-block simulation: matched PCM/frame timestamps, one-block backpressure, immediate interruption and bounded truthful fallback')

// The reported 6s timeout must not permanently disable the avatar.
const recovering=makeOutput(false);calls.length=0;wsMessages.length=0
recovering.ws.close=()=>{}
recovering.renew=async()=>({url:'wss://fixture.invalid',token:'fixture',samples:15360,fps:25})
let reconnected=0;recovering.connect=info=>{reconnected++;recovering.recovering=false;recovering.gpuReady=true;assert.equal(info.samples,15360)}
recovering.push(speech,'audio/pcm;rate=24000')
const pendingSamples=recovering.audioPendingSeconds
const overdue=[...recovering.blocks.values()][0];overdue.sent=performance.now()-6100
recovering.pump();await Promise.resolve();await Promise.resolve()
assert.equal(reconnected,1);assert.equal(recovering.videoFailed,false);assert.equal(recovering.metrics.gpuReconnects,1)
assert.equal(recovering.audioPendingSeconds,pendingSamples);assert.equal(recovering.blocks.size,0);assert.equal(calls.length,0)
recovering.pump();assert.equal(recovering.blocks.size,1,'the original audio block is sent again after a new socket')
assert.equal(recovering.playQueue[0].pcm.length,23040)
recovering.interrupt();assert.equal(recovering.audioPendingSeconds,0)
console.log('PASS first-speech timeout recovery: new GPU session, original PCM preserved, no permanent audio-only downgrade')

// Turn ledger: an interruption before the tool and a real cancelled response are different outcomes.
const ledger={metrics:{nativeInterruptions:0},approved:false,interrupted:false,calls:new Map(),gpu:{sources:new Set(),hasAudio:false,endTurn(){},interrupt(){return 0}}}
controller.inject(ledger,{voiceActivity:{type:'ACTIVITY_START'}})
controller.inject(ledger,{voiceActivity:{type:'ACTIVITY_END'}})
controller.inject(ledger,{voiceActivity:{type:'ACTIVITY_START'}})
assert.equal(ledger.turns.length,2)
assert.equal(ledger.turns[0].outcome,'superseded_before_tool')
assert.ok(Number.isFinite(ledger.turns[0].activityEndMs))
assert.notEqual(ledger.turns[0].id,ledger.turns[1].id)
ledger.responseTurn=ledger.turns[1];ledger.responseTurn.playbackMs=1;ledger.responseTurn.firstAudioMs=1;ledger.responseTurn.delegatedMs=1;ledger.approved=true
controller.inject(ledger,{serverContent:{turnComplete:true}})
assert.equal(ledger.responseTurn.outcome,'played')
assert.ok(hook.includes('verifiedNativeReceipt'))
assert.ok(hook.includes('m.id!==activeStreamId||m.complete!==false||m.text.trim()'))
assert.ok(source('server/core/execution-engine-stream.ts').includes('nativeAcoustic:request.voice.nativeAcoustic'))
console.log('PASS native turn trace: separate activity, cancellation and completed playback; typed acoustic receipt, blank-bubble cleanup wiring')

// A 100 ms hardware-output offset must not lead the visible mouth by 100 ms.
const clock=makeOutput(false);clock.ctx={state:'running',currentTime:10,getOutputTimestamp:()=>({contextTime:9.9,performanceTime:performance.now()})}
assert.ok(Math.abs(clock.presentationTime()-9.9)<.005)
assert.equal(clock.metrics.maxAudioClockOffsetMs,100)
assert.ok(source('app/beta/voice/gemini-gpu-output.js').includes('const now=this.presentationTime()'))
// Long fail-open PCM is never scheduled as one 38s buffer.
const fallback=makeOutput(true);calls.length=0;fallback.queueAudio(new Int16Array(38*24000),24000);fallback.audioPendingSeconds=38;fallback.pump()
assert.ok(fallback.metrics.maxScheduledAheadMs<=2050)
assert.equal(fallback.audioQueue.length,73)
fallback.interrupt()
// The provider's tool-only completion must not mark a response completed before Sol returns.
const premature={metrics:{},calls:new Map(),approved:false,responseTurn:{id:'fixture',solStartMs:1},gpu:{endTurn(){throw Error('premature flush')}}}
controller.inject(premature,{serverContent:{turnComplete:true}})
assert.equal(premature.responseTurn.providerDoneMs,undefined)
// Simulate a 1011 while a completed checkpoint is available. No new GPU or call to Sol.
const oldFetch=globalThis.fetch,oldWS=globalThis.WebSocket
let requests=[],sockets=[]
class SocketFixture{static OPEN=1;constructor(url){this.url=url;this.readyState=1;this.sent=[];sockets.push(this)}send(x){this.sent.push(JSON.parse(x))}close(){this.closed=true}}
globalThis.WebSocket=SocketFixture
globalThis.fetch=async(url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({token:'auth_tokens/fixture'})}}
try{
 const ws={close(){}},r={access:'fixture',ws,ready:true,calls:new Map(),metrics:{},ctx:{sampleRate:48000},gpu:{hasAudio:false},resumeHandle:'checkpoint'}
 await controller.recover(r,ws,1011)
 assert.equal(requests.length,1);assert.equal(requests[0].recoverGemini,true);assert.equal(requests[0].resumeHandle,'checkpoint')
 assert.equal(sockets.length,1);assert.equal(r.metrics.geminiReconnects,1)
 sockets[0].onopen();assert.deepEqual(sockets[0].sent[0].setup.sessionResumption,{handle:'checkpoint'})
 controller.inject(r,{setupComplete:{}});assert.equal(r.ready,true)
 assert.equal(r.geminiRecovering,false)
}finally{globalThis.fetch=oldFetch;globalThis.WebSocket=oldWS}
console.log('PASS output hardware clock, bounded fallback, no premature completion, isolated 1011 reconnect with fresh restricted voice token')

// Only negotiated IMTalker sessions wait for real future audio. It is never played twice.
ctx.currentTime=200;calls.length=0;wsMessages.length=0
const look=makeOutput(false);look.samples=7680;look.lookaheadSamples=7680;look.neutralMode=true
const firstHalf=Buffer.alloc(11520*2,1),nextHalf=Buffer.alloc(11520*2,2)
look.push(firstHalf.toString('base64'),'audio/pcm;rate=24000')
assert.equal(wsMessages.length,0)
look.push(nextHalf.toString('base64'),'audio/pcm;rate=24000')
assert.equal(wsMessages.length,1);assert.equal(wsMessages[0].last,false)
assert.equal(Buffer.from(wsMessages[0].lookaheadPcm,'base64').length,15360)
assert.equal(look.playQueue[0].pcm.length,11520);assert.equal(look.segments[0].pcm.length,11520)
look.endTurn()
assert.equal(wsMessages.length,2);assert.equal(wsMessages[1].last,true)
assert.equal(wsMessages[1].lookaheadPcm,undefined);assert.equal(look.audioPendingSeconds,.96)
look.interrupt()
let neutralPaint=0
const neutral=makeOutput(false);neutral.neutralMode=true;neutral.neutralImage={width:512,height:512,close(){}}
neutral.canvas={width:512,height:512,getContext:()=>({drawImage(){neutralPaint++}})}
neutral.started=true
assert.equal(neutral.showNeutral(1000),true);assert.equal(neutral.showNeutral(1040),true)
assert.equal(neutralPaint,1);assert.equal(neutral.metrics.neutralDraws,1);assert.equal(neutral.metrics.neutralHoldMs,40)
assert.equal(neutral.metrics.frames,undefined,'no artificial motion FPS')
console.log('PASS IMTalker negotiated real acoustic lookahead, single neutral reference, no fake motion FPS')

// Real controller: resuming a phrase before dispatch prevents the actual Sol request.
let dispatched=0
const quiet=makeController(()=>{},async()=>{dispatched++;return 'respuesta'},()=>null)
const qstate={metrics:{solCalls:0,solResults:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set()},ws:{readyState:WebSocket.OPEN,send(){}}}
quiet.inject(qstate,{voiceActivity:{type:'ACTIVITY_START'}})
quiet.inject(qstate,{voiceActivity:{type:'ACTIVITY_END'}})
quiet.inject(qstate,{toolCall:{functionCalls:[{id:'a',name:'consultar_sol',args:{intent:'Esta canción',acoustic:{status:'not_requested',source:'current'}}}]}})
quiet.inject(qstate,{voiceActivity:{type:'ACTIVITY_START'}})
await Promise.resolve();await Promise.resolve()
assert.equal(dispatched,0);assert.equal(qstate.metrics.solPrevented,1)
assert.equal(qstate.turns[0].outcome,'resumed_before_dispatch')
quiet.inject(qstate,{voiceActivity:{type:'ACTIVITY_END'}})
qstate.activityEndedAt=performance.now()-500
quiet.inject(qstate,{toolCall:{functionCalls:[{id:'b',name:'consultar_sol',args:{intent:'Esta canción me gusta mucho',acoustic:{status:'not_requested',source:'current'}}}]}})
await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(dispatched,1);assert.equal(qstate.metrics.solCalls,1);assert.equal(qstate.metrics.solResults,1)
assert.ok(!JSON.stringify(qstate.turns).includes('cachedReply'))
quiet.inject(qstate,{toolCall:{functionCalls:[{id:'c',name:'consultar_sol',args:{intent:'Esta canción me gusta mucho',acoustic:{status:'not_requested',source:'current'}}}]}})
assert.equal(dispatched,1);assert.equal(qstate.metrics.solReused,1)
console.log('PASS native turn guard: resumed fragments do not dispatch; duplicate completed tool request reuses the Tutor result')

// A rejected acoustic receipt is a failed turn, not a failed call.
const notices=[],wire=[];let requestsAfterFailure=0
const recoverTurn=makeController(p=>notices.push(p),async()=>{
  requestsAfterFailure++
  if(requestsAfterFailure===1)throw Error('NATIVE_ACOUSTIC_RECEIPT_MISMATCH')
  return 'Continuamos.'
},()=>null)
let gpuCuts=0,gpuCloses=0
const liveState={metrics:{solCalls:0,solResults:0,discardedAudio:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){gpuCuts++;return 0},close(){gpuCloses++}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
const requestTurn=id=>({toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Practiquemos español',acoustic:{status:'inconclusive',source:'current'}}}]}})
recoverTurn.inject(liveState,{voiceActivity:{type:'ACTIVITY_START'}})
recoverTurn.inject(liveState,{voiceActivity:{type:'ACTIVITY_END'}})
liveState.activityEndedAt=performance.now()-500
recoverTurn.inject(liveState,requestTurn('failed'))
await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(liveState.turns[0].outcome,'sol_failed')
assert.equal(liveState.turns[0].failure,'acoustic_receipt')
assert.equal(liveState.metrics.acousticReceiptFailures,1)
assert.equal(liveState.approved,false)
assert.equal(wire.at(-1).toolResponse.functionResponses[0].response.error,'turn_not_verified')
assert.equal(gpuCloses,0);assert.equal(gpuCuts,0)
recoverTurn.inject(liveState,requestTurn('duplicate'))
assert.equal(requestsAfterFailure,1);assert.equal(liveState.metrics.solRetriesSuppressed,1)
recoverTurn.inject(liveState,{voiceActivity:{type:'ACTIVITY_START'}})
recoverTurn.inject(liveState,{voiceActivity:{type:'ACTIVITY_END'}})
liveState.activityEndedAt=performance.now()-500
recoverTurn.inject(liveState,requestTurn('next'))
await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(requestsAfterFailure,2);assert.equal(liveState.metrics.solResults,1)
assert.equal(liveState.approved,true);assert.equal(gpuCloses,0)
assert.equal(wire.at(-1).toolResponse.functionResponses[0].response.result,'Continuamos.')
assert.ok(hook.includes("throw new Error('NATIVE_ACOUSTIC_RECEIPT_MISMATCH')"))
assert.ok(hook.includes('if (!opts?.requireSol) {'))
console.log('PASS native receipt failure: no unverified Tutor text, no automatic paid retry, next student turn succeeds without GPU restart')

// P0-A: explicit orphan outcome, late/invalid/duplicate tool settlement, next utterance recovers.
const lifecycleWire=[],lifecycleUi=[];let lifecycleDispatch=0
const lifecycle=makeController(p=>lifecycleUi.push(p),async()=>{lifecycleDispatch++;return 'Seguimos.'},()=>null)
const life={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0}},ws:{readyState:WebSocket.OPEN,send(s){lifecycleWire.push(JSON.parse(s))}}}
const lifeTool=(id,intent='Hola',name='consultar_sol')=>({toolCall:{functionCalls:[{id,name,args:{intent,acoustic:{status:'not_requested',source:'current'}}}]}})
lifecycle.inject(life,{voiceActivity:{type:'ACTIVITY_START'}})
lifecycle.inject(life,{voiceActivity:{type:'ACTIVITY_END'}})
assert.ok(life.delegationWatch!==undefined)
lifecycle.expire(life,life.activityTurn)
assert.equal(life.turns[0].outcome,'no_delegation');assert.equal(life.metrics.noDelegationTurns,1)
assert.equal(life.approved,false);assert.equal(lifecycleDispatch,0)
assert.match(lifecycleUi.at(-1).message,/llamada sigue activa/)
lifecycle.inject(life,lifeTool('late'))
lifecycle.inject(life,lifeTool('late'))
assert.equal(lifecycleWire.length,1);assert.equal(life.metrics.toolDuplicates,1)
assert.equal(lifecycleWire[0].toolResponse.functionResponses[0].response.error,'turn_not_verified')
lifecycle.inject(life,{voiceActivity:{type:'ACTIVITY_START'}})
lifecycle.inject(life,{voiceActivity:{type:'ACTIVITY_END'}})
lifecycle.inject(life,lifeTool('bad',''))
assert.equal(lifecycleWire.at(-1).toolResponse.functionResponses[0].response.error,'invalid_tool_call')
assert.equal(lifecycleDispatch,0)
life.activityEndedAt=performance.now()-500
lifecycle.inject(life,lifeTool('valid'))
await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(lifecycleDispatch,1);assert.equal(life.metrics.solResults,1)
assert.equal(life.metrics.providerToolCalls,3);assert.equal(life.metrics.toolAnswered,3)
assert.equal(lifecycleWire.at(-1).toolResponse.functionResponses[0].response.result,'Seguimos.')
const previousLife=life.activityTurn
lifecycle.inject(life,{voiceActivity:{type:'ACTIVITY_START'}})
lifecycle.expire(life,previousLife)
assert.equal(life.activityTurn.outcome,undefined)
console.log('PASS P0-A: orphan activity is explicit; correlated tool receipts are unique; no automatic paid retry')


// A deterministic clock runs the actual production watchdog callback, not a direct call to expireDelegation.
function fakeLifecycleClock(){
 let now=10000,seq=0;const tasks=new Map()
 return {performance:{now:()=>now},setTimeout(fn,delay){const id=++seq;tasks.set(id,{fn,at:now+delay});return id},clearTimeout(id){tasks.delete(id)},advance(ms){const end=now+ms;for(;;){const next=[...tasks.entries()].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;tasks.delete(next[0]);now=next[1].at;next[1].fn()}now=end},pending:()=>tasks.size}
}
async function testLifecycleClock(make,deadline){
 const clock=fakeLifecycleClock(),wire=[],ui=[];let delegates=0
 const controller=make(clock,p=>ui.push(p),async()=>{delegates++;return 'Respuesta verificada.'})
 const state={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const ev=type=>controller.inject(state,{voiceActivity:{type}})
 const tool=id=>controller.inject(state,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 const cancel=id=>controller.inject(state,{toolCallCancellation:{ids:[id]}})
 const responses=id=>wire.flatMap(m=>m.toolResponse?.functionResponses??[]).filter(x=>x.id===id)
 const flush=async()=>{for(let i=0;i<16;i++)await Promise.resolve()}
 ev('ACTIVITY_START');ev('ACTIVITY_END')
 assert.equal(clock.pending(),1)
 clock.advance(deadline-1);assert.equal(state.activityTurn.outcome,undefined)
 clock.advance(1);assert.equal(state.activityTurn.outcome,'no_delegation')
 assert.equal(state.metrics.noDelegationTurns,1);assert.equal(delegates,0)
 assert.match(ui.at(-1).message,/llamada sigue activa/)
 tool('late');tool('late');assert.equal(responses('late').length,1)
 assert.equal(responses('late')[0].response.error,'turn_not_verified')
 // A new activity must cancel the old watchdog, not close the new turn.
 ev('ACTIVITY_START');ev('ACTIVITY_END');const old=state.activityTurn
 clock.advance(deadline-1);ev('ACTIVITY_START');clock.advance(1)
 assert.equal(old.outcome,'superseded_before_tool');assert.equal(state.activityTurn.outcome,undefined)
 // Local VAD interruption: no error injection; explicit provider acknowledgement is tracked.
 ev('ACTIVITY_END');tool('local-first');ev('ACTIVITY_START');cancel('local-first')
 await flush()
 assert.equal(responses('local-first').length,0)
 assert.equal(state.toolReceipts.get('local-first').state,'cancelled')
 assert.equal(state.metrics.toolVadCancelled,1)
 assert.equal(state.metrics.toolVadCancellationAcks,1)
 assert.equal(delegates,0)
 // Provider cancellation first: no response to an already cancelled tool.
 ev('ACTIVITY_END');tool('provider-first');cancel('provider-first');ev('ACTIVITY_START')
 await flush()
 assert.equal(responses('provider-first').length,0)
 assert.equal(state.toolReceipts.get('provider-first').state,'cancelled')
 assert.equal(delegates,0)
 // A legitimate new turn still works.
 ev('ACTIVITY_END');tool('valid');clock.advance(350);await flush()
 assert.equal(responses('valid').length,1)
 assert.equal(responses('valid')[0].response.result,'Respuesta verificada.')
 assert.equal(delegates,1);assert.equal(state.metrics.solResults,1)
 assert.equal(state.metrics.providerToolCalls,state.metrics.toolAnswered+state.metrics.toolCancelled)
 assert.equal(clock.pending(),0)
}
const deadline=Number(source('app/beta/voice/gemini-sarah-session.js').match(/const NO_DELEGATION_MS=(\d+)/)[1])
const makeClockController=(clock,notify,delegate)=>new Function('MODEL','setupForSession','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus','Vad','VAD_DEFAULTS','performance','setTimeout','clearTimeout',controllerSource+'\nreturn createGeminiSarahSession')('test',handle=>({sessionResumption:handle?{handle}:{}}),...['parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus'].map(k=>load('lib/voice/call/gemini-protocol.ts')[k]),load('app/beta/voice/vad.ts').Vad,load('app/beta/voice/vad.ts').VAD_DEFAULTS,clock.performance,clock.setTimeout,clock.clearTimeout)(notify,delegate,()=>null)
await testLifecycleClock(makeClockController,deadline)
console.log('PASS P0-A actual watchdog callback and both cancellation orders (simulated provider)')


async function testInFlightCancellation(make){
 for(const providerFirst of [false,true]){
  const clock=fakeLifecycleClock(),wire=[],pending=[];let calls=0
  const ctl=make(clock,()=>{},(q,signal)=>{calls++;return new Promise(resolve=>pending.push({signal,resolve}))})
  const r={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
  const ev=type=>ctl.inject(r,{voiceActivity:{type}})
  const tool=id=>ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
  const cancel=id=>ctl.inject(r,{toolCallCancellation:{ids:[id]}})
  const responses=id=>wire.flatMap(m=>m.toolResponse?.functionResponses??[]).filter(x=>x.id===id)
  const flush=async()=>{for(let i=0;i<24;i++)await Promise.resolve()}
  ev('ACTIVITY_START');ev('ACTIVITY_END');tool('in-flight');clock.advance(350);await flush()
  assert.equal(calls,1);assert.equal(pending.length,1);assert.equal(pending[0].signal.aborted,false)
  if(providerFirst){cancel('in-flight');ev('ACTIVITY_START')}else{ev('ACTIVITY_START');cancel('in-flight')}
  assert.equal(pending[0].signal.aborted,true)
  assert.equal(r.approved,false)
  assert.equal(responses('in-flight').length,0)
  assert.equal(r.toolReceipts.get('in-flight').state,'cancelled')
  assert.equal(r.metrics.toolVadCancelled||0,providerFirst?0:1)
  assert.equal(r.metrics.toolVadCancellationAcks||0,providerFirst?0:1)
  // The aborted delegate may finish late despite its AbortSignal. It must never approve audio or publish a second receipt.
  ev('ACTIVITY_END');tool('next');clock.advance(350);await flush()
  assert.equal(calls,1)
  pending[0].resolve('STALE ANSWER');await flush()
  assert.equal(calls,2);assert.equal(r.metrics.solResults,0);assert.equal(r.approved,false)
  assert.equal(responses('in-flight').length,0)
  pending[1].resolve('Respuesta nueva.');await flush()
  assert.equal(r.metrics.solResults,1);assert.equal(r.approved,true)
  assert.equal(responses('next').length,1)
  assert.equal(responses('next')[0].response.result,'Respuesta nueva.')
  assert.equal(wire.some(m=>JSON.stringify(m).includes('STALE ANSWER')),false)
  assert.equal(clock.pending(),0)
 }
}

await testInFlightCancellation(makeClockController)
console.log('PASS P0-A in-flight cancellation in both orders; stale Sol result cannot authorize audio')


async function testBlockedCleanup(make,deadline){
 const clock=fakeLifecycleClock(),wire=[],ui=[],pending=[];let calls=0
 const ctl=make(clock,p=>ui.push(p),(q,signal)=>{calls++;return new Promise(resolve=>pending.push({signal,resolve}))})
 const state={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const ev=type=>ctl.inject(state,{voiceActivity:{type}})
 const tool=id=>ctl.inject(state,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 const responses=id=>wire.flatMap(m=>m.toolResponse?.functionResponses??[]).filter(x=>x.id===id)
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()}
 ev('ACTIVITY_START');ev('ACTIVITY_END');tool('stuck');clock.advance(350);await flush()
 assert.equal(calls,1);assert.equal(state.metrics.solCalls,1)
 ev('ACTIVITY_START');assert.equal(pending[0].signal.aborted,true)
 ev('ACTIVITY_END');tool('blocked');clock.advance(350);await flush()
 assert.equal(calls,1);assert.equal(state.metrics.solCalls,1)
 clock.advance(deadline-1);await flush();assert.equal(responses('blocked').length,0)
 clock.advance(1);await flush()
 assert.equal(state.activityTurn.outcome,'cleanup_blocked')
 assert.equal(state.metrics.tutorCleanupTimeouts,1)
 assert.equal(state.metrics.maxTutorCleanupWaitMs,deadline)
 assert.equal(state.approved,false);assert.equal(calls,1);assert.equal(state.metrics.solCalls,1)
 assert.equal(responses('blocked').length,1)
 assert.equal(responses('blocked')[0].response.error,'tutor_cleanup_pending')
 assert.match(ui.at(-1).message,/No se ha enviado otra consulta/)
 assert.equal(clock.pending(),0)
 // No automatic bypass or payment, even on a subsequent utterance while cleanup is still blocked.
 ev('ACTIVITY_START');ev('ACTIVITY_END');tool('blocked-again');clock.advance(350);await flush();clock.advance(deadline);await flush()
 assert.equal(calls,1);assert.equal(state.metrics.tutorCleanupTimeouts,2)
 assert.equal(responses('blocked-again').length,1)
 // Recovery after the real writer finally exits. The stale result never authorizes audio.
 pending[0].resolve('STALE');await flush();assert.equal(state.approved,false)
 ev('ACTIVITY_START');ev('ACTIVITY_END');tool('recovered');clock.advance(350);await flush()
 assert.equal(calls,2);pending[1].resolve('Respuesta nueva.');await flush()
 assert.equal(state.metrics.solResults,1);assert.equal(state.approved,true)
 assert.equal(responses('recovered')[0].response.result,'Respuesta nueva.')
 assert.equal(clock.pending(),0)
}

const cleanupDeadline=Number(source('app/beta/voice/gemini-sarah-session.js').match(/const TUTOR_CLEANUP_WAIT_MS=(\d+)/)[1])
await testBlockedCleanup(makeClockController,cleanupDeadline)
console.log('PASS P0-A blocked cleanup has a bounded visible outcome; no concurrent writer or paid retry')


async function testCoalescedCancellationAndAudioAccounting(make){
 const clock=fakeLifecycleClock(),wire=[],pending=[];let calls=0,played=0
 const ctl=make(clock,()=>{},(q,signal)=>{calls++;return new Promise(resolve=>pending.push({signal,resolve}))})
 const r={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){played++},endTurn(){}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const ev=type=>ctl.inject(r,{voiceActivity:{type}})
 ev('ACTIVITY_START');ev('ACTIVITY_END')
 ctl.inject(r,{toolCall:{functionCalls:[{id:'same-envelope',name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 clock.advance(350);for(let i=0;i<24;i++)await Promise.resolve()
 assert.equal(calls,1)
 ctl.inject(r,{voiceActivity:{type:'ACTIVITY_START'},toolCallCancellation:{ids:['same-envelope']}})
 assert.equal(pending[0].signal.aborted,true)
 assert.equal(r.toolReceipts.get('same-envelope').state,'cancelled')
 assert.equal(wire.flatMap(m=>m.toolResponse?.functionResponses??[]).length,0)
 assert.equal(r.activityOpen,true)
 assert.equal(r.approved,false)
 // All incoming PCM is counted, even during interruption or in an interrupted envelope.
 const part={inlineData:{data:'AA==',mimeType:'audio/pcm;rate=24000'}}
 ctl.inject(r,{serverContent:{modelTurn:{parts:[part,part]}}})
 assert.equal(r.metrics.discardedAudio,2)
 ctl.inject(r,{serverContent:{interrupted:true,modelTurn:{parts:[part]}}})
 assert.equal(r.metrics.discardedAudio,3)
 assert.equal(played,0)
 pending[0].resolve('STALE');for(let i=0;i<24;i++)await Promise.resolve()
 assert.equal(r.approved,false)
 assert.equal(clock.pending(),0)
}

await testCoalescedCancellationAndAudioAccounting(makeClockController)
console.log('PASS P0-A coalesced provider cancellation precedes local activity; every discarded audio chunk is counted')


async function testVadWithoutAck(make){
 const clock=fakeLifecycleClock(),wire=[],pending=[];let calls=0
 const ctl=make(clock,()=>{},(q,signal)=>{calls++;return new Promise(resolve=>pending.push({signal,resolve}))})
 const r={metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const ev=type=>ctl.inject(r,{voiceActivity:{type}})
 const tool=id=>ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()}
 ev('ACTIVITY_START');ev('ACTIVITY_END');tool('old');clock.advance(350);await flush()
 assert.equal(calls,1);ev('ACTIVITY_START');assert.equal(pending[0].signal.aborted,true)
 assert.equal(wire.length,0);assert.equal(r.metrics.toolVadCancelled,1);assert.equal(r.metrics.toolVadCancellationAcks||0,0)
 pending[0].resolve('STALE');await flush()
 ev('ACTIVITY_END');clock.advance(5000);await flush()
 assert.equal(r.activityTurn.outcome,'no_delegation');assert.equal(r.metrics.noDelegationTurns,1)
 assert.equal(wire.length,0);assert.equal(r.approved,false)
 ev('ACTIVITY_START');ev('ACTIVITY_END');tool('new');clock.advance(350);await flush()
 assert.equal(calls,2);pending[1].resolve('Respuesta nueva.');await flush()
 assert.equal(r.approved,true);assert.equal(r.metrics.solResults,1);assert.equal(wire.length,1)
 assert.equal(wire[0].toolResponse.functionResponses[0].id,'new')
 assert.equal(clock.pending(),0)
}

await testVadWithoutAck(makeClockController)
console.log('PASS P0-A VAD cancellation without provider acknowledgement: bounded orphan outcome and safe next turn')


async function testAutomaticNativeReplay(make){
 const clock=fakeLifecycleClock(),wire=[],ui=[];let delegates=0,tokens=0
 const WS=class{static OPEN=1;constructor(){this.readyState=1}send(s){wire.push(JSON.parse(s))}close(){this.readyState=3}}
 const ctl=make(clock,p=>ui.push(p),async()=>{delegates++;return 'Respuesta nueva.'},WS,async()=>{tokens++;return {ok:true,json:async()=>({token:'auth_tokens/test'})}})
 const makeState=()=>({access:'test',ready:true,tokenRequestMs:-20000,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,ctx:{sampleRate:48000},gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){},endTurn(){}},ws:new WS()})
 const state=makeState()
 const flush=async()=>{for(let i=0;i<48;i++)await Promise.resolve()}
 const ev=type=>ctl.inject(state,{voiceActivity:{type}})
 const tool=id=>ctl.inject(state,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 const frame=()=>({data:'AAAA',ms:20,at:clock.performance.now(),voiced:true})
 ctl.capture(state,frame());ev('ACTIVITY_START');ctl.capture(state,frame());ev('ACTIVITY_END')
 const original=state.activityTurn
 clock.advance(5000);await flush()
 assert.equal(original.outcome,'no_delegation','watchdog')
 assert.equal(original.replayAttempted,true,'eligible');assert.equal(tokens,1,'token requested')
 assert.equal(delegates,0,'no original dispatch');assert.equal(state.nativeReplay.phase,'connecting','connecting')
 ctl.inject(state,{setupComplete:{}});await flush()
 ev('ACTIVITY_START');clock.advance(20);await flush();clock.advance(20);await flush()
 assert.equal(state.nativeReplay.phase,'awaiting','feeding complete')
 ev('ACTIVITY_END');tool('replayed');await flush();clock.advance(350);await flush()
 assert.equal(delegates,1,'one replay delegate');assert.equal(state.metrics.nativeReplayAttempts,1)
 assert.equal(state.metrics.nativeReplayDispatches,1);assert.equal(state.metrics.nativeReplayResults,1)
 assert.equal(state.activityTurn.replayOf,original.id)
 assert.equal(state.nativeReplay,undefined);assert.equal(state.nativeCapture,undefined)
 assert.equal(wire.filter(m=>m.realtimeInput?.audio).length,2)
 assert.equal(wire.flatMap(m=>m.toolResponse?.functionResponses??[]).filter(x=>x.response.result).length,1)
 tool('duplicate-replay');await flush();assert.equal(delegates,1)
 ctl.inject(state,{serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}]}}})
 ctl.inject(state,{serverContent:{turnComplete:true}})
 assert.equal(clock.pending(),0)
 // New physical speech during reconnection invalidates the old replay.
 const clock2=fakeLifecycleClock();let tokens2=0
 const ctl2=make(clock2,()=>{},async()=>{throw Error('must not delegate')},WS,async()=>{tokens2++;return {ok:true,json:async()=>({token:'auth_tokens/test'})}})
 const r=makeState()
 ctl2.capture(r,{data:'AAAA',ms:20,at:clock2.performance.now(),voiced:true});ctl2.inject(r,{voiceActivity:{type:'ACTIVITY_START'}});ctl2.inject(r,{voiceActivity:{type:'ACTIVITY_END'}})
 clock2.advance(5000);await flush();assert.equal(tokens2,1,'second token requested');assert.equal(r.nativeReplay.phase,'connecting')
 assert.equal(ctl2.gate(r,true),true);assert.equal(r.nativeReplay.cancelled,true)
 ctl2.inject(r,{setupComplete:{}});await flush()
 assert.equal(r.nativeReplay,undefined);assert.equal(r.metrics.solCalls,0);assert.equal(r.metrics.nativeReplaySuperseded,1)
 assert.equal(clock2.pending(),0)
}

const makeReplayController=(clock,notify,delegate,WS,fetcher)=>new Function('MODEL','setupForSession','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus','Vad','VAD_DEFAULTS','performance','setTimeout','clearTimeout','WebSocket','fetch',controllerSource+'\nreturn createGeminiSarahSession')('test',handle=>({sessionResumption:handle?{handle}:{}}),...['parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus'].map(k=>load('lib/voice/call/gemini-protocol.ts')[k]),load('app/beta/voice/vad.ts').Vad,load('app/beta/voice/vad.ts').VAD_DEFAULTS,clock.performance,clock.setTimeout,clock.clearTimeout,WS,fetcher)(notify,delegate,()=>null)
await testAutomaticNativeReplay(makeReplayController)
console.log('PASS P0-A bounded automatic native replay and physical speech precedence')


async function testToolCompletionBeforeSpeech(make){
 const clock=fakeLifecycleClock(),wire=[],ui=[];let delegates=0,pushes=0,flushes=0
 const ctl=make(clock,p=>ui.push(p),async()=>{delegates++;return 'Respuesta verificada.'})
 const r={ready:true,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){pushes++},endTurn(){flushes++}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()}
 const ev=type=>ctl.inject(r,{voiceActivity:{type}})
 const tool=id=>ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 const pcm={inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}
 const audio=()=>ctl.inject(r,{serverContent:{modelTurn:{parts:[pcm]}}})
 const complete=()=>{ctl.inject(r,{serverContent:{generationComplete:true}});ctl.inject(r,{serverContent:{turnComplete:true}})}
 const start=async id=>{ev('ACTIVITY_START');ev('ACTIVITY_END');tool(id);clock.advance(350);await flush()}
 await start('original')
 assert.equal(delegates,1);assert.equal(r.approved,true)
 tool('duplicate');await flush()
 assert.equal(delegates,1);assert.equal(r.approvedCall,'duplicate');assert.equal(r.metrics.solReused,1)
 complete();assert.equal(r.approved,true);assert.equal(r.responseTurn.providerDoneMs,undefined);assert.equal(flushes,0)
 clock.advance(600);audio();assert.equal(pushes,1);assert.equal(r.metrics.discardedAudio,0)
 r.responseTurn.playbackMs=clock.performance.now()
 complete();assert.equal(r.responseTurn.outcome,'played');assert.equal(r.approved,false)
 audio();assert.equal(pushes,1);assert.equal(r.metrics.discardedAudio,1);assert.equal(clock.pending(),0)
 // Same gate for a non-duplicate early tool completion; new speech revokes it.
 await start('interrupted');complete();assert.equal(r.approved,true)
 ev('ACTIVITY_START');assert.equal(r.approved,false);audio();assert.equal(pushes,1)
 ev('ACTIVITY_END');tool('next');clock.advance(350);await flush()
 complete();clock.advance(9999);assert.equal(r.approved,true)
 clock.advance(1);assert.equal(r.approved,false);assert.equal(r.responseTurn.outcome,'speech_missing')
 assert.equal(r.metrics.firstSpeechTimeouts,1);assert.match(ui.at(-1).message,/respuesta está escrita/)
 audio();assert.equal(pushes,1);assert.equal(clock.pending(),0)
 assert.equal(delegates,3)
}
await testToolCompletionBeforeSpeech(makeClockController)
console.log('PASS P0-A exact duplicate-tool completion before PCM, real completion, new activity revocation and bounded missing speech')

// The next exercise is authored by the canonical Tutor, not the native sensor.
async function testCanonicalNativeFocus(make){
 const clock=fakeLifecycleClock(),wire=[],received=[];let n=0
 const ctl=make(clock,()=>{},async(q,signal,acoustic)=>{received.push(acoustic);n++;return n===1?{reply:'Repite favorita, con atención al acento.',focus:{word:'favorita',feature:'stress'}}:n===2?{reply:'Repite favorita otra vez.',focus:{word:'favorita',feature:'stress'}}:{reply:'Ahora conversemos.',focus:null}})
 const r={ready:true,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){},endTurn(){}},ws:{readyState:WebSocket.OPEN,send(s){wire.push(JSON.parse(s))}}}
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve()}
 const step=async(id,acoustic)=>{
   ctl.inject(r,{voiceActivity:{type:'ACTIVITY_START'}});ctl.inject(r,{voiceActivity:{type:'ACTIVITY_END'}})
   ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic}}]}})
   clock.advance(350);await flush()
   const result=wire.flatMap(m=>m.toolResponse?.functionResponses??[]).find(x=>x.id===id)
   ctl.inject(r,{serverContent:{turnComplete:true}});assert.equal(r.approved,true)
   ctl.inject(r,{serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}]}}})
   r.responseTurn.playbackMs=clock.performance.now();ctl.inject(r,{serverContent:{turnComplete:true}})
   return result.response
 }
 const fake={word:'casa',feature:'vowel'}
 const first=await step('focus1',{status:'not_requested',source:'current',focus:fake})
 assert.deepEqual(first.nativeFocus,{word:'favorita',feature:'stress'})
 assert.equal(received[0].focus,undefined)
 const second=await step('focus2',{status:'observed',source:'current',word:'casa',feature:'vowel',observation:'vowel',focus:fake})
 assert.equal(received[1].status,'inconclusive');assert.deepEqual(received[1].focus,first.nativeFocus)
 assert.deepEqual(second.nativeFocus,first.nativeFocus)
 const third=await step('focus3',{status:'observed',source:'current',word:'favorita',feature:'stress',observation:'stress',stress:{syllableCount:4,heardStressIndex:2,cue:'duration'}})
 assert.equal(received[2].status,'observed');assert.equal(third.nativeFocus,null);assert.equal(r.acousticFocus,undefined)
 assert.equal(n,3);assert.equal(clock.pending(),0)
}
await testCanonicalNativeFocus(makeClockController)
console.log('PASS P0-B canonical Tutor focus: no sensor-selected target, mismatched feature inconclusive, explicit clear')


async function testPhysicalLiveness(make){
 const clock=fakeLifecycleClock(),wire=[];let delegates=0,tokens=0
 const WS=class{static OPEN=1;constructor(){this.readyState=1}send(s){wire.push(JSON.parse(s))}close(){this.readyState=3}}
 const ctl=make(clock,()=>{},async()=>{delegates++;return 'Respuesta.'},WS,async()=>{tokens++;return {ok:true,json:async()=>({token:'auth_tokens/test'})}})
 const state=()=>({access:'test',ready:true,tokenRequestMs:-20000,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,ctx:{sampleRate:48000},gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){},endTurn(){}},ws:new WS()})
 const r=state(),flush=async()=>{for(let i=0;i<48;i++)await Promise.resolve()}
 const frame=async(st,voiced,n)=>{for(let i=0;i<n;i++){clock.advance(20);ctl.physical(st,{data:'AAA=',ms:20,at:clock.performance.now(),voiced},voiced?-22:-90);await flush()}}
 const ev=(st,type)=>ctl.inject(st,{voiceActivity:{type}})
 const tool=(st,id)=>ctl.inject(st,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
 await frame(r,true,3);await frame(r,false,110);assert.equal(tokens,0,'short noise')
 r.gpu.hasAudio=true;await frame(r,true,25);r.gpu.hasAudio=false;await frame(r,false,110);assert.equal(tokens,0,'playback echo')
 await frame(r,true,30);await frame(r,false,95);await flush()
 assert.equal(tokens,1,'missing VAD fresh token');assert.equal(delegates,0,'no unverified dispatch');assert.equal(r.activityTurn,null)
 assert.equal(r.turns[0].outcome,'no_provider_activity');assert.equal(r.metrics.physicalMissingActivities,1)
 assert.equal(r.nativeReplay.phase,'connecting')
 ctl.inject(r,{setupComplete:{}});await flush()
 assert.equal(r.nativeReplay.phase,'awaiting')
 assert.equal(r.nativeReplay.transport,'complete_audio')
 const native=wire.filter(m=>m.clientContent)
 assert.equal(native.length,1);assert.equal(native[0].clientContent.turnComplete,true)
 const pcm=native[0].clientContent.turns.at(-1).parts[0].inlineData
 assert.equal(pcm.mimeType,'audio/pcm;rate=16000');assert.ok(atob(pcm.data).length>0)
 assert.equal(wire.filter(m=>m.realtimeInput?.audio).length,0)
 const replayId=r.activityTurn.id
 ev(r,'ACTIVITY_START');ev(r,'ACTIVITY_END');assert.equal(r.activityTurn.id,replayId)
 tool(r,'recovered');await flush();clock.advance(350);await flush()
 assert.equal(delegates,1,'replay delegated');assert.equal(r.metrics.nativeReplayResults,1);assert.equal(r.metrics.nativeCompleteAudioReplays,1)
 assert.equal(r.activityTurn.replayOf,r.turns[0].id)
 ctl.inject(r,{serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}]}}})
 r.responseTurn.playbackMs=clock.performance.now();ctl.inject(r,{serverContent:{turnComplete:true}})
 assert.equal(r.activityTurn.outcome,'played')
 const early=state();early.acousticFocus={word:'favorita',feature:'stress'};early.focusHistory={intent:'Quiero practicar el acento.',answer:'Repite favorita.'};await frame(early,true,12);ev(early,'ACTIVITY_START');await frame(early,true,20)
 ev(early,'ACTIVITY_END');tool(early,'partial');await flush();await frame(early,true,35)
 assert.equal(delegates,1,'partial text never delegated')
 await frame(early,false,60);await flush()
 assert.equal(early.turns[0].outcome,'premature_provider_end');assert.equal(early.metrics.physicalEarlyEnds,1)
 assert.equal(early.nativeReplay.phase,'connecting');assert.equal(tokens,2,'premature closure fresh token')
 assert.equal(delegates,1);assert.equal(wire.flatMap(x=>x.toolResponse?.functionResponses??[]).filter(x=>x.id==='partial').length,0)
 ctl.inject(early,{setupComplete:{}});await flush()
 const complete=wire.filter(m=>m.clientContent).at(-1).clientContent
 assert.equal(complete.turns.length,3);assert.equal(complete.turns[0].parts[0].text,'Quiero practicar el acento.')
 assert.equal(complete.turns[1].parts[0].text,'Repite favorita.')
 assert.equal(complete.turns[2].parts[0].inlineData.mimeType,'audio/pcm;rate=16000')
 assert.equal(early.nativeReplay.phase,'awaiting')
 tool(early,'complete');await flush();clock.advance(350);await flush()
 assert.equal(delegates,2);assert.equal(early.metrics.nativeCompleteAudioReplays,1)
}
await testPhysicalLiveness(makeReplayController)
console.log('PASS P0-A physical liveness: lost provider activity, noise/playback exclusion, premature provider end, bounded native replay')


async function testPartialReplayRefused(make){
 const clock=fakeLifecycleClock(),wire=[];let delegates=0
 const WS=class{static OPEN=1;constructor(){this.readyState=1}send(s){wire.push(JSON.parse(s))}close(){this.readyState=3}}
 const ctl=make(clock,()=>{},async()=>{delegates++;return 'No debe hablar.'},WS,async()=>({ok:true,json:async()=>({token:'auth_tokens/test'})}))
 const r={access:'test',ready:true,tokenRequestMs:-20000,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,ctx:{sampleRate:48000},gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){},endTurn(){}},ws:new WS()}
 const flush=async()=>{for(let i=0;i<48;i++)await Promise.resolve()}
 const frame=async(voiced,n)=>{for(let i=0;i<n;i++){clock.advance(20);ctl.physical(r,{data:'AAAA',ms:20,at:clock.performance.now(),voiced},voiced?-22:-90);await flush()}}
 const ev=type=>ctl.inject(r,{voiceActivity:{type}})
 await frame(true,12);ev('ACTIVITY_START');await frame(true,30);ev('ACTIVITY_END');clock.advance(5000);await flush();assert.equal(r.nativeReplay.phase,'connecting');assert.equal(r.nativeReplay.transport,'realtime_pcm')
 ctl.inject(r,{setupComplete:{}});await flush();ev('ACTIVITY_START')
 clock.advance(20);await flush();ev('ACTIVITY_END')
 ctl.inject(r,{toolCall:{functionCalls:[{id:'truncated',name:'consultar_sol',args:{intent:'H',acoustic:{status:'not_requested',source:'current'}}}]}})
 await flush()
 for(let i=0;i<200&&r.nativeReplay;i++){clock.advance(20);await flush()}
 assert.equal(delegates,0,'a truncated replay cannot buy a Tutor response')
 assert.equal(r.metrics.nativeReplayFailures,1)
 assert.equal(r.turns.at(-1).failure,'replay_unverified')
 assert.equal(wire.flatMap(x=>x.toolResponse?.functionResponses??[]).length,0)
}
await testPartialReplayRefused(makeReplayController)
console.log('PASS P0-A replay integrity: premature completion after only a fragment never dispatches Sol')

async function testFocusedCompleteReplay(make,withIncompleteReport){
 const clock=fakeLifecycleClock(),wire=[],reports=[]
 const WS=class{static OPEN=1;constructor(){this.readyState=1}send(s){wire.push(JSON.parse(s))}close(){this.readyState=3}}
 const focus={word:'favorita',feature:'stress'}
 const ctl=make(clock,()=>{},async(q,signal,acoustic)=>{reports.push(acoustic);return 'Respuesta.'},WS,async()=>({ok:true,json:async()=>({token:'auth_tokens/test'})}))
 const r={access:'test',ready:true,tokenRequestMs:-20000,metrics:{solCalls:0,solResults:0,discardedAudio:0,nativeInterruptions:0},calls:new Map(),approved:false,interrupted:false,ctx:{sampleRate:48000},gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){},endTurn(){}},ws:new WS(),acousticFocus:focus,focusHistory:{intent:'Quiero practicar el acento.',answer:'Repite favorita.'}}
 const flush=async()=>{for(let i=0;i<48;i++)await Promise.resolve()}
 const ev=type=>ctl.inject(r,{voiceActivity:{type}})
 const frame=()=>({data:'AAA=',ms:20,at:clock.performance.now(),voiced:true})
 const tool=(id,acoustic)=>ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Ahora repito favorita.',acoustic}}]}})
 ctl.capture(r,frame());ev('ACTIVITY_START');ctl.capture(r,frame());ev('ACTIVITY_END')
 const original=r.activityTurn
 if(withIncompleteReport){tool('incomplete',{status:'not_requested',source:'current'});await flush();clock.advance(350);await flush();assert.equal(original.outcome,'acoustic_retry')}
 else{clock.advance(5000);await flush();assert.equal(original.outcome,'no_delegation')}
 assert.equal(reports.length,0)
 assert.equal(r.nativeReplay.transport,'complete_audio')
 ctl.inject(r,{setupComplete:{}});await flush()
 const complete=wire.filter(m=>m.clientContent).at(-1).clientContent
 assert.equal(complete.turnComplete,true)
 assert.equal(atob(complete.turns.at(-1).parts[0].inlineData.data).length,4)
 assert.ok(complete.turns[1].parts[1].text.includes('nativeFocus='))
 tool('recovered',{status:'observed',source:'current',word:'favorita',focus,stress:{syllableCount:4,heardStressIndex:2,cue:'pitch'}})
 await flush();clock.advance(350);await flush()
 assert.equal(reports.length,1);assert.equal(reports[0].stress.heardStressIndex,2)
 assert.equal(r.activityTurn.replayOf,original.id)
 assert.equal(r.metrics.nativeReplayDispatches,1)
 assert.equal(wire.filter(m=>m.realtimeInput?.audio).length,0)
}
await testFocusedCompleteReplay(makeReplayController,false)
await testFocusedCompleteReplay(makeReplayController,true)
console.log('PASS P0-B focused complete PCM retry, no duplicated Tutor dispatch')
