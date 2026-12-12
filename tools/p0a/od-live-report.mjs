import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]??'od-live',only=process.argv[3]?Number(process.argv[3]):null
const rows=[],passes=[]
for(let pass=1;pass<=3;pass++){
 if(only&&pass!==only)continue
 const dir=root+'/pass-'+pass+'/delegacion',f=dir+'/log.json'
 if(!fs.existsSync(f)){passes.push({pass,status:'NOT_RUN_OR_NO_LOG'});continue}
 const j=JSON.parse(fs.readFileSync(f)),tl=j.timeline??[],m=j.controllerMetrics??{},c=j.counts??{}
 const validSession=j.verdict==='PASS'&&c.setupComplete===1&&c.toolCalls===2&&c.toolResults===2&&c.providerErrors===0&&c.toolErrors===0&&c.toolCancellations===0&&c.playedUnauthorizedChunks===0&&c.unauthorizedAudioChunks===0&&j.sol.length===2&&j.turns.length===2&&j.turns.every(t=>t.outcome==='played')&&!m.odFailures&&!m.odUnexpectedTool&&!m.odLateTranscript&&!m.nativeReplayAttempts&&!m.geminiReconnects&&m.odDispatched===2&&j.closes.every(x=>x.code===1000)
 const pr={pass,validSession,verdict:j.verdict,od15:{dispatched:m.odDispatched??0,cancelledAfterDispatch:m.odCancelledAfterDispatch??0,cancelledInFlight:m.odCancelledInFlight??0},failures:j.controllerEvidence?.filter(e=>e.event==='od_failure')??[],rows:[]}
 for(const fixture of [1,2]){
  const start=tl.find(e=>e.ev==='student_start'&&e.utterance===fixture),next=start&&tl.find(e=>e.ev==='student_start'&&e.t>start.t),ev=tl.filter(e=>start&&e.t>=start.t&&(!next||e.t<next.t))
  const close=ev.filter(e=>e.ev==='voice_activity'&&e.type==='ACTIVITY_END'&&e.source==='local'),end=ev.filter(e=>e.ev==='student_voiced_end'&&e.utterance===fixture),tool=ev.filter(e=>e.ev==='tool_call'),result=ev.filter(e=>e.ev==='tool_response_result'),disp=ev.filter(e=>e.ev==='sol_dispatch'),audio=ev.filter(e=>e.ev==='first_authorized_audio')
  const entry=disp.length===1?j.sol.find(x=>x.turnId===disp[0].turnId):null
  const tx=ev.filter(e=>e.ev==='verbatim_input').map(e=>e.text).join('')
  const exact=typeof entry?.odRaw==='string'&&entry.odRaw===tx
  const ready=entry?.endT??null
  const valid=!!(validSession&&close.length===1&&end.length===1&&tool.length===1&&result.length===1&&disp.length===1&&audio.length===1&&exact&&typeof entry.odCanonical==='string'&&Number.isFinite(ready)&&tool[0].id===result[0].id&&result[0].id===audio[0].id&&close[0].t<=disp[0].t&&disp[0].t<=ready&&ready<=result[0].t&&tool[0].t<=result[0].t&&result[0].t<=audio[0].t&&fs.existsSync(dir+'/od-turn-'+fixture+'.wav'))
  const row={pass,fixture,valid,exactVerbatim:exact,closeToPcmMs:valid?audio[0].t-close[0].t:null,voicedToPcmMs:valid?audio[0].t-end[0].t:null,closeToDispatchMs:valid?disp[0].t-close[0].t:null,closeToToolMs:valid?tool[0].t-close[0].t:null,solReadyMs:ready,toolArrivalMs:tool[0]?.t??null,toolMinusSolReadyMs:valid?tool[0].t-ready:null,waitForToolAfterSolMs:valid?Math.max(0,tool[0].t-ready):null,solReadyToDeliveryMs:valid?result[0].t-ready:null,L1:null,L2:null}
  if(valid)fs.writeFileSync(dir+'/od-turn-'+fixture+'.txt',entry.odCanonical)
  rows.push(row);pr.rows.push(row)
 }
 passes.push(pr);console.log('OD_LIVE_PASS '+JSON.stringify(pr))
}
const med=a=>{const s=a.filter(Number.isFinite).sort((a,b)=>a-b);return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2:null}
const valid=rows.filter(x=>x.valid),p50=med(valid.map(x=>x.closeToPcmMs)),total={candidate:'21b53c6431b67a439cbb7afbe035df608e8b396e',broker:'36613c2f2a90f28da30f9ce731151394d3f98ed9',run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,passes,completed:valid.length,p50CloseToPcmMs:p50,p50VoicedToPcmMs:med(valid.map(x=>x.voicedToPcmMs)),rangeCloseToPcmMs:valid.length?[Math.min(...valid.map(x=>x.closeToPcmMs)),Math.max(...valid.map(x=>x.closeToPcmMs))]:null,thresholdMs:1966,latencyGate:valid.length===6&&p50<=1966?'PASS':'NOT_PASSED',fidelity:'PENDING_INDEPENDENT_ADJUDICATION',L2:'NOT_MEASURED'}
if(!only){fs.writeFileSync(root+'/od-live-report.json',JSON.stringify(total,null,2)+'\n');console.log('OD_LIVE_SUMMARY '+JSON.stringify({...total,passes:undefined}))}
if(only?valid.length!==2:valid.length!==6||p50>1966)process.exitCode=1
