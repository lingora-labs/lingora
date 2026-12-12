import fs from 'node:fs'
const dir='od-r4-cancel/od_r4_cancellation',path=dir+'/log.json'
if(!fs.existsSync(path)){console.log('OD_R4_CANCEL '+JSON.stringify({verdict:'NOT_EXECUTED_OR_NO_LOG'}));process.exitCode=1}else{
 const j=JSON.parse(fs.readFileSync(path)),m=j.controllerMetrics??{},tl=j.timeline??[]
 const rows={candidate:'efab6dd7781b769ff0b84adcde7f8fdd7891eda3',broker:'dabe167d46692e5a0e8c9ca5436c53ee0d64f63d',run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,verdict:j.verdict,checks:j.checks,counts:j.counts,od15:{dispatched:m.odDispatched??0,cancelledAfterDispatch:m.odCancelledAfterDispatch??0,cancelledInFlight:m.odCancelledInFlight??0},fallBacks:m.odAcousticFallbacks??0,failures:j.controllerEvidence?.filter(e=>e.event==='od_failure')??[],turns:j.turns,dispatch:j.sol.map(s=>({turnId:s.turnId,dispatchT:s.dispatchT,abortT:s.abortT,endT:s.endT,outcome:s.outcome})),events:tl.filter(e=>['student_start','voice_activity','tool_call','tool_cancellation','tool_response_result','sol_abort_signal','sol_aborted_settled','sol_resolved','first_authorized_audio','renderer_push','ws_close'].includes(e.ev)),scope:'real Gemini synthetic barge-in, reversible simulated Sol, virtual renderer; no product certification'}
 fs.writeFileSync('od-r4-cancel/report.json',JSON.stringify(rows,null,2)+'\n');console.log('OD_R4_CANCEL '+JSON.stringify({...rows,events:rows.events.filter(e=>e.ev!=='renderer_push')}))
 if(j.verdict!=='PASS')process.exitCode=1
}
