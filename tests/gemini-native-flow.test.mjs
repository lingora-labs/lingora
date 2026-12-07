import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {ROOT} from './_ts-loader.mjs'
const source=name=>fs.readFileSync(path.join(ROOT,name),'utf8')
const C=new Function(source('app/beta/voice/gemini-gpu-output.js').replace('export class','class')+'\nreturn GeminiGpuOutput')()
const out=Object.create(C.prototype),calls=[]
const ctx={currentTime:1,createBuffer:(_,n,r)=>({duration:n/r,getChannelData:()=>new Float32Array(n)}),createBufferSource:()=>({connect(){},disconnect(){},start(t){calls.push(['audio',t])},stop(){calls.push(['stop'])}}),destination:{}}
Object.assign(out,{ctx,canvas:{},info:{samples:15360},epoch:0,seq:0,blocks:new Map(),sources:new Set(),audioQueue:[],audioPendingSeconds:0,videoFailed:false,frames:[],segments:[],segment:null,next:1,idleAt:1,speechAt:Infinity,metrics:{audioChunksPlayed:0,underruns:0,videoResets:0,interruptions:0},closed:false,samples:15360,fps:25,decodeQueue:[],status(){},ws:{readyState:0,send(){throw Error('GPU intentionally disconnected')}}})
const pcm=Buffer.alloc(2400*2).toString('base64')
out.push(pcm,'audio/pcm;rate=24000')
out.push(pcm,'audio/pcm;rate=24000')
assert.equal(calls.length,2,'native PCM must play without GPU acknowledgement or frames')
assert.ok(Math.abs(calls[1][1]-calls[0][1]-.1)<1e-8,'continuous sample clock')
assert.equal(out.metrics.audioChunksPlayed,2)
const before=out.sources.size
out.resetVideo()
assert.equal(out.sources.size,before,'video reset must not stop audio')
out.interrupt()
assert.equal(out.sources.size,0);assert.equal(calls.filter(x=>x[0]==='stop').length,2)
assert.equal(out.segments.length,0)
out.push(pcm,'audio/pcm;rate=24000')
assert.equal(out.sources.size,1,'new native turn after interruption')
const c=source('app/beta/voice/gemini-sarah-session.js')
assert.ok(c.includes('r.approved=true;r.approvedCall=id;r.interrupted=false'))
assert.ok(!c.includes('await r.gpu.ready'))
assert.ok(source('server/api/chat-entry.ts').includes("?'gemini-native-delegation':'live-transcribe'"))
console.log('PASS native AV independent clocks: GPU unavailable, continuous PCM, video reset, interrupt and next turn; native delegation contract')

 // Real controller lifecycle exercised with simulated provider activity; no billed audio.
 const controllerSource=source('app/beta/voice/gemini-sarah-session.js').replace(/^import .*;$/gm,'').replace('export function','function').replace('return {start,stop,toggleMute,evidence:()=>evidence.slice()}','return {start,stop,toggleMute,evidence:()=>evidence.slice(),inject:(r,m)=>{current=r;handle(r,m)}}')
 const makeController=new Function('MODEL','GEMINI_SETUP',controllerSource+'\nreturn createGeminiSarahSession')('test',{})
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
 const originalTail=out.next;assert.ok(originalTail-ctx.currentTime>34)
 for(let i=0;i<350;i++){ctx.currentTime+=.1;out.pump()}
 assert.equal(out.audioQueue.length,0);assert.equal(calls.filter(x=>x[0]==='audio').length,350)
 assert.ok(Math.abs(out.next-originalTail)<.0001,'continuous playback timeline')
 out.interrupt();assert.equal(out.audioQueue.length,0);assert.equal(out.sources.size,0)
 console.log('PASS Sarah 35-second burst: all PCM scheduled without 20-second abort; bounded WebAudio horizon; interruption clears queue')

assert.ok(c.includes('delegate(q,ctrl.signal,acoustic)'))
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

// Reproduce the user's 25 unsolicited epoch resets: a missing GPU acknowledgement
// must not invalidate the renderer, cancel audio, or reject a later stale packet.
const gpuOut=Object.create(C.prototype),sentBlocks=[]
const gpuClock={...ctx,currentTime:10}
Object.assign(gpuOut,{ctx:gpuClock,info:{samples:15360},epoch:3,seq:5,blocks:new Map([[5,{at:1,duration:.96,valid:15360,sent:performance.now()-5000}]]),sources:new Set(),audioQueue:[],audioPendingSeconds:0,next:10,speechAt:Infinity,segments:[],segment:null,frames:[],decodeQueue:[],idleAt:10,metrics:{videoResets:0,lateFrames:0},closed:false,videoFailed:false,samples:15360,fps:25,ws:{readyState:WebSocket.OPEN,send:s=>sentBlocks.push(JSON.parse(s))},status(){}})
gpuOut.pump()
assert.equal(gpuOut.epoch,3);assert.equal(gpuOut.metrics.videoResets,0)
assert.equal(gpuOut.metrics.expiredVideoBlocks,1);assert.equal(gpuOut.blocks.size,0)
assert.equal(sentBlocks.length,0,'no unsolicited renderer interrupt')
const staleHeader=Buffer.from(JSON.stringify({type:'block',epoch:3,id:5,fps:25,frameSizes:[1],audioBytes:30720,validSamples:15360}))
const stalePacket=Buffer.alloc(4+staleHeader.length);stalePacket.writeUInt32LE(staleHeader.length);staleHeader.copy(stalePacket,4)
gpuOut.receive(stalePacket.buffer.slice(stalePacket.byteOffset,stalePacket.byteOffset+stalePacket.length))
assert.equal(gpuOut.metrics.staleVideoBlocks,1)
gpuOut.segments=[{rate:16000,pcm:Array(15360*2).fill(1),at:11,ended:false}]
gpuOut.pump()
assert.equal(gpuOut.blocks.size,1);assert.equal(sentBlocks.length,1)
assert.equal(sentBlocks[0].last,true);assert.equal(sentBlocks[0].index,0)
gpuOut.pump();assert.equal(sentBlocks.length,1,'one in-flight block')
assert.ok(c.includes("parsedAcoustic.status==='not_requested'?{status:'inconclusive'"))
console.log('PASS observed browser regression: overdue block retired without epoch reset, stale response ignored, validated one-block backpressure and complete block framing')
