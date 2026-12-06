// Behavioral audio bridge tests with a fake provider; real browser QA is separate.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {test} from 'node:test'
const html=fs.readFileSync(new URL('../public/sarah-anam.html',import.meta.url),'utf8')
const code=html.split('<script>')[1].split('</script>')[0].replace("await import('https://esm.sh/@anam-ai/js-sdk@4.7.0')",'await fakeSdk')
function bridge(){
  let processor,settings,interrupts=0,ends=0,closed=0,disconnected=0
  const chunks=[],events=new Map(),errors=[]
  const video={muted:true,volume:0,srcObject:{getAudioTracks:()=>[{readyState:'live'}]},play:async()=>{}}
  const node=()=>({connect(){},disconnect(){disconnected++}})
  class AudioContext{
    sampleRate=24000;state='running';destination={}
    resume=async()=>{};close=async()=>{closed++}
    createMediaStreamSource=()=>node()
    createScriptProcessor=()=>processor={...node(),onaudioprocess:null}
    createGain=()=>({...node(),gain:{value:0}})
  }
  const client={addListener:(event,cb)=>events.set(event,cb),streamToVideoElement:async()=>events.get('SESSION_READY')(),
    createAgentAudioInputStream:()=>({sendAudioChunk:b=>chunks.push(b),endSequence:()=>ends++}),interruptPersona:()=>interrupts++,
    stopStreaming:async()=>{events.get('CONNECTION_CLOSED')()}}
  const context=vm.createContext({AudioContext,fakeSdk:{createClient:(_,opts)=>{settings=opts;return client}},document:{getElementById:()=>video},
    parent:{postMessage:m=>errors.push(m)},location:{origin:'https://beta.test'},setTimeout,clearTimeout,Uint8Array,DataView,Math,
    addEventListener(){},window:{}})
  vm.runInContext(code,context)
  const tick=(value,n=1)=>{for(let i=0;i<n;i++)processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(1024).fill(value)}})}
  return {api:context.window,tick,video,chunks,errors,close:()=>events.get('CONNECTION_CLOSED')(),stats:()=>({settings,interrupts,ends,closed,disconnected})}
}
async function start(b){
  const pending=b.api.startSarah('ephemeral-test',{getAudioTracks:()=>[{}]})
  await new Promise(resolve=>setImmediate(resolve))
  b.tick(0,24);await pending
}
test('idle handover, PCM preservation, cancellation, and cleanup',async()=>{
  const b=bridge();await start(b)
  assert.equal(b.stats().settings.disableInputAudio,true)
  assert.equal(b.video.muted,true)
  assert.equal(b.chunks.length,0)
  b.api.activateSarah();assert.equal(b.video.muted,false)
  b.tick(0.001,3);b.tick(0.1)
  assert.equal(b.chunks.length,4,'retain quiet leading phonemes before voiced audio')
  assert.equal(new DataView(b.chunks[0].buffer).getInt16(0,true),33)
  b.tick(0,30);assert.equal(b.stats().ends,1,'one end marker after sustained silence')
  b.tick(0,30);assert.equal(b.stats().ends,1,'idle does not repeatedly flush')
  b.tick(0.2);assert.equal(b.api.interruptSarah(),true)
  const count=b.chunks.length
  b.tick(0.2,10);assert.equal(b.chunks.length,count,'cancelled source tail is discarded')
  b.tick(0,10);b.tick(0.3);assert.ok(b.chunks.length>count)
  assert.equal(b.stats().interrupts,1)
  b.api.stopSarah();assert.equal(b.video.muted,true);assert.equal(b.video.srcObject,null)
  assert.equal(b.stats().closed,1);assert.equal(b.stats().disconnected,3)
  assert.equal(b.errors.length,0,'intentional teardown must not emit a failure')
})
test('provider closure reports failure without touching the Tutor track',async()=>{
  const b=bridge();await start(b);b.close();assert.equal(b.errors.length,1);b.api.stopSarah()
  assert.equal(b.api.interruptSarah(),false)
  assert.equal(b.stats().settings.disableInputAudio,true)
})
