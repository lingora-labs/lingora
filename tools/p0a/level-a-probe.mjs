// Level A: real controller, deterministic clock and provider stubs. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {ROOT,load} from '../../tests/_ts-loader.mjs'
const path='app/beta/voice/gemini-sarah-session.js'
const baseline=execFileSync('git',['show','f9d454ad3dba53990a5ef77715acb4ee6ce77e42:'+path],{cwd:ROOT,encoding:'utf8'})
const candidate=fs.readFileSync(ROOT+'/'+path,'utf8')
const protocol=load('lib/voice/call/gemini-protocol.ts')
const make=(source,clock,delegate)=>new Function('performance','setTimeout','clearTimeout','WebSocket','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus',source.replace(/^import .*;$/gm,'').replace('export function','function').replace('return {start,stop,toggleMute,evidence:()=>evidence.slice()}','return {inject:(r,m)=>{current=r;handleMessage(r,m)},activity:(r,type)=>{current=r;voiceActivity(r,{type})}}')+'\nreturn createGeminiSarahSession')({now:()=>clock.now},(fn,ms)=>{let id=++clock.seq;clock.tasks.set(id,{fn,at:clock.now+ms});return id},id=>clock.tasks.delete(id),{OPEN:1},protocol.parseNativeAcousticEvidence,protocol.constrainNativeAcoustic,protocol.nativeDispatchDelay,protocol.groundNativeFocus)(()=>{},delegate,()=>null)
async function probe(src,mode){
 const clock={now:10000,seq:0,tasks:new Map()},wire=[];let calls=0,pushes=0
 const ctl=make(src,clock,async()=>{calls++;return 'respuesta canonica'})
 const ws={readyState:1,send:s=>wire.push(JSON.parse(s))}
 const r={manual:true,ready:true,metrics:{solCalls:0,solResults:0,discardedAudio:0},calls:new Map(),approved:false,interrupted:false,gpu:{hasAudio:false,sources:new Set(),interrupt(){return 0},push(){pushes++},endTurn(){}},ws}
 const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve()}
 const advance=async ms=>{const end=clock.now+ms;for(;;){const next=[...clock.tasks].filter(x=>x[1].at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;clock.tasks.delete(next[0]);clock.now=next[1].at;next[1].fn();await flush()}clock.now=end;await flush()}
 const tool=(id,intent)=>ctl.inject(r,{toolCall:{functionCalls:[{id,name:'consultar_sol',args:{intent,acoustic:{status:'not_requested',source:'current'}}}]}})
 const receipt=id=>wire.flatMap(x=>x.toolResponse?.functionResponses??[]).filter(x=>x.id===id).at(-1)?.response
 ctl.activity(r,'ACTIVITY_START');r.localInput={turn:r.activityTurn,parts:['Hola'],last:clock.now,finished:true};ctl.activity(r,'ACTIVITY_END');tool('initial','Hola');await advance(350)
 assert.equal(calls,1,'valid initial turn');assert.equal(r.approved,true);assert.equal(receipt('initial')?.result,'respuesta canonica')
 if(mode==='new_activity')ctl.activity(r,'ACTIVITY_START')
 if(mode==='closed')r.activityTurn.outcome='cancelled'
 if(mode==='other_connection')r.ws={...ws}
 if(mode==='other_turn')r.responseTurn={id:'different'}
 if(mode==='after_audio')ctl.inject(r,{serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA',mimeType:'audio/pcm;rate=24000'}}]}}})
 if(mode==='pending')r.calls.set('busy',{})
 if(mode==='failed')r.failedActivity=true
 if(mode==='cancelled')ctl.inject(r,{toolCallCancellation:{ids:['initial']}})
 if(mode==='late')await advance(10000)
 if(mode==='bounded')await advance(9999)
 tool('repeat','different provider wording');await flush()
 const reused=receipt('repeat')?.result==='respuesta canonica'
 if(mode==='bounded')await advance(1)
 return {mode,reused,calls,closed:r.activityTurn.outcome??null,error:receipt('repeat')?.error??null,pushes}
}
const before=await probe(baseline,'positive'),after=await probe(candidate,'positive')
assert.equal(before.reused,false);assert.equal(before.error,'turn_not_verified');assert.equal(after.reused,true);assert.equal(after.calls,1)
const modes=['new_activity','closed','other_connection','other_turn','after_audio','pending','failed','cancelled','late','bounded']
const results=[]
for(const mode of modes){const p=await probe(candidate,mode);assert.equal(p.calls,1,mode);assert.equal(p.reused,mode==='bounded',mode);if(mode==='bounded')assert.equal(p.closed,'speech_missing');else assert.equal(p.error,'turn_not_verified',mode);results.push(p)}
assert.ok(candidate.split('\n').length<=baseline.split('\n').length,'no controller line growth')
console.log(JSON.stringify({verdict:'PASS',baseline:before,candidate:after,controls:results,lines:[baseline.split('\n').length,candidate.split('\n').length]},null,2))
