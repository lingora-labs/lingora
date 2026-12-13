import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {ROOT,load} from './_ts-loader.mjs'
const source=fs.readFileSync(ROOT+'/app/beta/voice/gemini-sarah-session.js','utf8')
const protocol=load('lib/voice/call/gemini-protocol.ts')
const make=(source,clock,delegate)=>new Function('performance','setTimeout','clearTimeout','WebSocket','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus',source.replace(/^import .*;$/gm,'').replace('export function','function').replace('return {start,stop,toggleMute,evidence:()=>evidence.slice()}','return {inject:(r,m)=>{current=r;handleMessage(r,m)},activity:(r,type)=>{current=r;voiceActivity(r,{type})}}')+'\nreturn createGeminiSarahSession')({now:()=>clock.now},(fn,ms)=>{let id=++clock.seq;clock.tasks.set(id,{fn,at:clock.now+ms});return id},id=>clock.tasks.delete(id),{OPEN:1},protocol.parseNativeAcousticEvidence,protocol.constrainNativeAcoustic,protocol.nativeDispatchDelay,protocol.groundNativeFocus)(()=>{},delegate,()=>null)

test('R4 eight sequential real controller turns, zero provider latency',async()=>{
 const clock={now:10000,seq:0,tasks:new Map()},wire=[],calls=[],results=[]
 let pushes=0,unauthorized=0,delay=0
 const ctl=make(source,clock,async()=>{calls.push(clock.now);if(delay)await new Promise(resolve=>clock.tasks.set(++clock.seq,{fn:resolve,at:clock.now+delay}));return 'respuesta canonica'})
 const r={manual:true,ready:true,metrics:{solCalls:0,solResults:0,discardedAudio:0,audioChunks:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){pushes++;if(!r.approved||r.interrupted)unauthorized++},endTurn(){}},ws:{readyState:1,send:s=>wire.push(JSON.parse(s))}}
 const flush=async()=>{for(let i=0;i<2000;i++)await Promise.resolve()}
 const advance=async ms=>{const end=clock.now+ms;for(;;){const next=[...clock.tasks].filter(x=>x[1].at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;clock.tasks.delete(next[0]);clock.now=next[1].at;next[1].fn();await flush()}clock.now=end;await flush()}
 const audio=()=>ctl.inject(r,{serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}]}}})
 const begin=()=>{if(!r.activityOpen)ctl.activity(r,'ACTIVITY_START');r.localInput={turn:r.activityTurn,parts:['Hola'],last:clock.now,finished:true};ctl.activity(r,'ACTIVITY_END');return r.activityTurn}
 for(let i=1;i<=8;i++){
  delay=i===4?15000:i===6||i===7?1000:0
  const t=begin(),end=clock.now,prior=calls.length,priorPush=pushes,id='turn-'+i
  ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent:'Hola',acoustic:{status:'not_requested',source:'current'}}}]}})
  await flush();await advance(350)
  const dispatch=calls[prior]
  if(i===4){await advance(7999-(clock.now-dispatch));assert.equal(t.outcome,undefined);await advance(1);audio();await advance(7000)}
  else if(i===6){ctl.activity(r,'ACTIVITY_START');audio();await advance(1000)}
  else if(i===7){ctl.inject(r,{toolCallCancellation:{ids:[id]}});audio();await advance(1000)}
  else {audio();/* Simulated renderer playback-start receipt. */t.playbackMs=t.firstAudioMs;ctl.inject(r,{serverContent:{turnComplete:true}})}
  const expected=i===4?'sol_timeout':i===6?'activity_start':i===7?'provider_cancelled':'played'
  results.push({turn:i,expected,actual:t.outcome,dispatchMs:dispatch-end,calls:calls.length-prior,audio:pushes-priorPush,timeoutMs:i===4?t.finishedMs-t.solStartMs:null})
 }
 console.log(JSON.stringify(results))
 for(const x of results){assert.equal(x.actual,x.expected,'turn '+x.turn);assert.equal(x.calls,1,'delegate count '+x.turn);assert.equal(x.audio,x.expected==='played'?1:0,'audio '+x.turn);if(x.turn===4)assert.equal(x.timeoutMs,8000)}
 assert.equal(unauthorized,0)
 for(const x of results)assert.ok(x.dispatchMs<=100,'controller dispatch >100 ms: '+JSON.stringify(x))
})
