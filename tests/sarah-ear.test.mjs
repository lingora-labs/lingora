import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createEar,resample16to24,normalizeEarText} from '../app/beta/voice/openai-ear.js'
const c=fs.readFileSync(new URL('../app/beta/voice/gemini-sarah-session.js',import.meta.url),'utf8')
const route=fs.readFileSync(new URL('../app/api/call/gemini-lab-token/route.ts',import.meta.url),'utf8')
class Fake{constructor(u,p){this.u=u;this.p=p;this.sent=[];Fake.last=this}send(m){this.sent.push(JSON.parse(m))}close(){this.closed=true}}
const pcm=n=>{const b=Buffer.alloc(n*2);for(let i=0;i<n;i++)b.writeInt16LE((i%200)*50,2*i);return b.toString('base64')}
test('resample 16k to 24k keeps duration (3:2)',()=>{assert.equal(resample16to24(new Int16Array(1600)).length,2400)})
test('normalizeEarText ignores case, accents and punctuation',()=>{assert.equal(normalizeEarText('¿Qué hora es?'),normalizeEarText('que hora es'))})
test('ear sends nothing before begin; audio only while capturing; text from deltas',()=>{
  let t=1000;const ear=createEar('ek_x',{createSocket:(u,p)=>new Fake(u,p),now:()=>t});const ws=Fake.last
  assert.deepEqual(ws.p,['realtime','openai-insecure-api-key.ek_x'])
  ws.onopen();assert.equal(ws.sent.length,0) // the minted secret already carries the session; no session.update
  assert.equal(ear.push(pcm(1600),100),false);assert.equal(ws.sent.length,0)
  ear.begin();assert.equal(ear.push(pcm(1600),100),true);assert.equal(ws.sent.at(-1).type,'input_audio_buffer.append');assert.equal(ear.sentMs,100)
  ws.onmessage({data:JSON.stringify({type:'conversation.item.input_audio_transcription.delta',delta:'Hola '})});t=1200
  ws.onmessage({data:JSON.stringify({type:'conversation.item.input_audio_transcription.delta',delta:'Sarah'})})
  t=1500;const s=ear.snapshot();assert.equal(s.text,'Hola Sarah');assert.equal(s.stableMs,300)
  ear.commit();assert.equal(ws.sent.at(-1).type,'input_audio_buffer.commit')
  ear.begin();assert.equal(ear.snapshot().text,'')
})
test('deltas outside an utterance are ignored',()=>{const ear=createEar('ek_x',{createSocket:(u,p)=>new Fake(u,p)});const ws=Fake.last;ws.onopen()
  ws.onmessage({data:JSON.stringify({type:'conversation.item.input_audio_transcription.delta',delta:'x'})});assert.equal(ear.snapshot().text,'')})
test('controller: speculative Sol is bound to this turn, this text, and no acoustic request',()=>{
  assert.match(c,/const EAR_TEXT_STABLE_MS=200;/)
  assert.match(c,/r\.activityOpen\|\|turn\.activityEndMs===undefined\|\|!ear\.commitAt/) // only after the local turn close
  assert.match(c,/same=pf\.turn===turn&&!pf\.ctrl\.signal\.aborted&&acoustic\.status==='not_requested'&&r\.ear&&normalizeEarText/)
  assert.match(c,/r\.acousticFocus\|\|r\.calls\.size\|\|r\.delegationTail/) // never during a pronunciation exercise or while another call is open
  assert.match(c,/earPrefetchAbort\(r,'activity_start'\)/)
  assert.match(c,/earPrefetchAbort\(r,'student_resumed'\)/)
  assert.match(c,/EAR_PREFETCH_MAX_PER_TURN=2/)
  assert.match(c,/const cleanup=adopt\?'ready':await waitForCleanup/)
})
test('controller: ear audio is fed only inside the open local activity, with the existing pre-roll first',()=>{
  assert.match(c,/earBegin\(r\)\n\s+r\.localInput=/)
  assert.match(c,/for\(const f of r\.nativeCapture\?\.frames\?\?\[\]\)ear\.push\(f\.data,f\.ms\)/)
  assert.match(c,/earFrame\(r,frame\)\n\s+if\(event\?\.type==='end'\)\{\n\s+r\.ear\?\.commit\?\.\(\)/)
})
test('token route: ear secret is optional and never exposes the API key',()=>{
  assert.match(route,/return reply\(\{token:result\.token,model:MODEL,gpu,ear\}\)/)
  assert.match(route,/startsWith\('ek_'\)/)
  assert.doesNotMatch(route,/ear[^\n]*process\.env\.OPENAI_API_KEY[^\n]*reply/)
})
