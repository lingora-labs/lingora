import assert from 'node:assert/strict'
import {MessageChannel} from 'node:worker_threads'
import {load} from './_ts-loader.mjs'
const {EcoVisualOutput}=load('app/beta/voice/eco-visual-output.ts')
const {SpeechPlayer}=load('app/beta/voice/speech-player.ts')
const channel=new MessageChannel();let starts=0,ends=0,failures=0,stops=0
channel.port2.on('message',m=>{
 if(m.type==='stop')stops++
 if(m.type==='play'){
  assert.equal(new Uint8Array(m.bytes)[0],7)
  starts++
  channel.port2.postMessage({type:'started',id:m.id,duration:1})
  channel.port2.postMessage({type:'progress',id:m.id,elapsed:.5})
  channel.port2.postMessage({type:'ended',id:m.id})
 }
})
const out=new EcoVisualOutput(channel.port1,()=>failures++)
await out.play(new Blob([new Uint8Array([7,8])]),1,()=>ends++)
await new Promise(r=>setTimeout(r,20))
assert.equal(starts,1);assert.equal(ends,1);assert.equal(failures,0)
out.close();channel.port2.close()
let originalPlays=0,visualPlays=0,finish
const fakeAudio={preload:'',preservesPitch:true,pause(){},removeAttribute(){},play(){originalPlays++;return Promise.resolve()},duration:1,currentTime:0}
const player=new SpeechPlayer({mentor:()=> 'sarah',onState:()=>{},createAudio:()=>fakeAudio,fetchImpl:async()=>new Response(new Blob([new Uint8Array([7,8])]))})
player.attachVisual({play:async(_blob,_rate,done)=>{visualPlays++;finish=done},stop(){},pause(){},resume(){},setRate(){},heardFraction(){return .5}})
player.begin('turn');player.enqueue('hola Sarah');player.end()
await new Promise(r=>setTimeout(r,30))
assert.equal(visualPlays,1);assert.equal(originalPlays,0);assert.equal(player.current.status,'playing');assert.equal(player.heardText(),'hola')
finish();assert.equal(player.current.status,'idle')
player.attachVisual(null)
console.log('ECO visual: single audio output, actual speech blob, interruption contract, no default fallback')
