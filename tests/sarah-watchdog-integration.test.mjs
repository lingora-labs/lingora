import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Archived measurements, 2026-12-12. Distinct timing boundaries, never pooled.
// https://github.com/lingora-labs/lingora/actions/runs/48981201487/job/150654238978
const canonical=[2661,1928]
// https://github.com/lingora-labs/lingora/actions/runs/48984587100/job/150665021473
const generation=[2113,1457,2629], delegate=[4834,3020,4339]
// DAE session report: median only, not a raw sample; one lost response.
const session={medianMs:2290,lostMs:12800}
const percentile=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1]
const ceiling=8000
test('R6 archived distributions remain separate',()=>{
 for(const [boundary,xs] of Object.entries({canonical,generation,delegate})){
  console.log(JSON.stringify({boundary,n:xs.length,p50:percentile(xs,.5),p95:percentile(xs,.95),max:Math.max(...xs)}))
  assert.ok(xs.every(x=>Number.isFinite(x)&&x>0))
 }
})
test('R6 eight seconds preserves every archived completed reply',()=>{
 assert.ok([...canonical,...generation,...delegate].every(x=>x<ceiling))
 assert.ok(session.medianMs<ceiling)
 assert.ok(session.lostMs>ceiling)
 console.log('Session raw distribution unavailable; cannot certify all session replies or population percentile.')
})
test('R6 actual controller deadline matches DAE ceiling',()=>{
 const source=readFileSync(new URL('../app/beta/voice/gemini-sarah-session.js',import.meta.url),'utf8')
 const match=source.match(/(?:const|let)\s+(\w*(?:DEADLINE|TIMEOUT)\w*)\s*=\s*8_?000\b/g)
 assert.ok(match?.length,'No explicit 8000 ms controller constant found')
 assert.ok(source.includes('tutor_deadline'))
})
