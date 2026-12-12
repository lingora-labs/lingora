// Offline reconstruction of the existing verifiedWords gate from actual recorded events.
// No provider, no credentials, no controller changes. The transcript is not independent phonetic truth.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]??'p0c-matched'
function ready(events,close,deadline=close+4000){
 let parts=[],last=null,finished=false,index=0
 const e=events.filter(x=>x.ev==='verbatim_input').sort((a,b)=>a.t-b.t)
 for(let t=close;t<=deadline;t+=50){
  while(index<e.length&&e[index].t<=t){
   const x=e[index++];if(typeof x.text!=='string')continue
   parts.push(x.text);last=x.t;finished=x.finished===true
   if(parts.length>200||parts.join('').length>4000)return null
  }
  const text=parts.join('').trim()
  if(text&&(finished||t-last>=250))return {t,text,finished,last}
 }
 return null
}
assert.equal(ready([{ev:'verbatim_input',t:100,text:'a',finished:true}],200).t,200)
assert.equal(ready([{ev:'verbatim_input',t:220,text:'a',finished:false}],200).t,500)
assert.equal(ready([{ev:'verbatim_input',t:220,text:'a',finished:false},{ev:'verbatim_input',t:400,text:' b',finished:true}],200).text,'a b')
assert.equal(ready([],200),null)
console.log('PASS offline gate reconstruction 4/4')
const rows=[]
for(let pass=1;pass<=3;pass++){
 const j=JSON.parse(fs.readFileSync(root+'/pass-'+pass+'/delegacion/log.json'))
 assert.equal(j.ref,'fe47ca15635f710c7b8e9a1087bd6e8cbdfaec5f');assert.equal(j.verdict,'PASS')
 for(const fixture of [1,2]){
  const tl=j.timeline,start=tl.find(e=>e.ev==='student_start'&&e.utterance===fixture)
  const next=tl.find(e=>e.ev==='student_start'&&e.t>start.t)
  const events=tl.filter(e=>e.t>=start.t&&(!next||e.t<next.t))
  const close=events.filter(e=>e.ev==='voice_activity'&&e.type==='ACTIVITY_END'&&e.source==='local')
  const tool=events.filter(e=>e.ev==='tool_call'&&e.name==='consultar_sol')
  const dispatch=events.filter(e=>e.ev==='sol_dispatch')
  const tx=events.filter(e=>e.ev==='verbatim_input')
  assert.equal(close.length,1);assert.equal(tool.length,1);assert.equal(dispatch.length,1)
  const c=close[0].t,d=dispatch[0].t
  // Only observations available before actual dispatch, including any already received before closure.
  const pre=tx.filter(e=>e.t<=d),full=tx.map(e=>e.text).join('').trim()
  const proposal=ready(pre,c)
  const match=Boolean(proposal&&proposal.text===full&&proposal.t<=d)
  const late=proposal?tx.filter(e=>e.t>proposal.t&&typeof e.text==='string'&&e.text.trim()).length:null
  // Preserve 350ms sequential guard after the proposed trigger; no overlap with Sol.
  const proposedDispatch=match&&late===0?proposal.t+350:null
  const row={pass,fixture,closeToToolMs:tool[0].t-c,closeToActualDispatchMs:d-c,transcriptEvents:tx.length,firstTranscriptRelativeMs:tx[0]?tx[0].t-c:null,finishedEvents:tx.filter(e=>e.finished===true).length,gateReadyRelativeMs:proposal?proposal.t-c:null,readyMatchesRecordedFull:match,lateNonemptyFragments:late,proposedDispatchRelativeMs:proposedDispatch===null?null:proposedDispatch-c,estimatedDispatchSavingMs:proposedDispatch===null?null:d-proposedDispatch,certification:'OFFLINE_COUNTERFACTUAL_ONLY'}
  rows.push(row);console.log('OD_REPLAY '+JSON.stringify(row))
 }
}
const median=a=>{const s=a.filter(Number.isFinite).sort((a,b)=>a-b);return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2:null}
const report={sourceRun:48739737086,sourceAttempt:1,sourceJob:149828750560,sourceArtifact:16498322256,rows,eligible:rows.filter(r=>r.estimatedDispatchSavingMs!==null).length,medianReadyRelativeMs:median(rows.map(r=>r.gateReadyRelativeMs)),medianEstimatedSavingMs:median(rows.map(r=>r.estimatedDispatchSavingMs)),limitations:['250ms transcript quiet gate replay with 50ms polling anchored at closure; not exact original scheduler','Provider transcript is not independent lexical or phonetic truth','No output audio fidelity or new acoustic evidence tested','No live latency or L2 measured','Counterfactual savings conditional on unchanged provider transcript timing and sequential guard']}
fs.writeFileSync('od-replay-report.json',JSON.stringify(report,null,2)+'\n')
console.log('OD_SUMMARY '+JSON.stringify({...report,rows:undefined}))
