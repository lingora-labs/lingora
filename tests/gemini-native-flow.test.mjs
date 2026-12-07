import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {ROOT} from './_ts-loader.mjs'
const source=name=>fs.readFileSync(path.join(ROOT,name),'utf8')
const C=new Function(source('app/beta/voice/gemini-gpu-output.js').replace('export class','class')+'\nreturn GeminiGpuOutput')()
const out=Object.create(C.prototype),calls=[]
const ctx={currentTime:1,createBuffer:(_,n,r)=>({duration:n/r,getChannelData:()=>new Float32Array(n)}),createBufferSource:()=>({connect(){},disconnect(){},start(t){calls.push(['audio',t])},stop(){calls.push(['stop'])}}),destination:{}}
Object.assign(out,{ctx,canvas:{},info:{samples:15360},epoch:0,seq:0,blocks:new Map(),sources:new Set(),frames:[],segments:[],segment:null,next:1,idleAt:1,speechAt:Infinity,metrics:{audioChunksPlayed:0,underruns:0,videoResets:0,interruptions:0},closed:false,samples:15360,fps:25,decodeQueue:[],status(){},ws:{readyState:0,send(){throw Error('GPU intentionally disconnected')}}})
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
