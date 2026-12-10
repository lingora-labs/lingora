// P0-C screening: real VAD, deterministic microphone levels, no network.
import assert from 'node:assert/strict'
import {load} from '../../tests/_ts-loader.mjs'
const {Vad,VAD_DEFAULTS}=load('app/beta/voice/vad.ts')
assert.equal(VAD_DEFAULTS.endSilenceMs,850)
function measure(endSilenceMs,gap){
 const v=new Vad({...VAD_DEFAULTS,endSilenceMs,maxUtteranceMs:20000}),events=[]
 for(let t=0;t<=4000;t+=10){
  const voiced=t>=100&&t<=800||t>=810+gap&&t<=1610+gap
  const e=v.push(voiced?-20:-90,t,false);if(e)events.push(e)
 }
 return events
}
const baseline=measure(1100,700),candidate=measure(850,700)
assert.equal(baseline.filter(e=>e.type==='speech').length,1)
assert.equal(candidate.filter(e=>e.type==='speech').length,1)
const end=xs=>xs.filter(e=>e.type==='end')
assert.equal(end(baseline).length,1);assert.equal(end(candidate).length,1)
assert.equal(end(baseline)[0].lastLoudAt,end(candidate)[0].lastLoudAt)
assert.equal(end(baseline)[0].t-end(candidate)[0].t,250)
const longer=measure(850,900)
assert.equal(end(longer).length,2,'known boundary trade-off: do not claim identical segmentation')
console.log(JSON.stringify({verdict:'PASS',localBoundarySavingMs:250,shortPauseMs:700,shortPauseSingleTurn:true,longPauseMs:900,longPauseSplit:true,scope:'deterministic VAD only; actual latency and speech continuity pending live battery'}))
