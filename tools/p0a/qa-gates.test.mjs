
import assert from 'node:assert/strict'
import {REQUIRED} from './qa-plan.mjs'
import {evaluatePass,evaluateTriple,exactNames} from './qa-gates.mjs'
const sha='candidate',good={ref:sha,manualNative:true,certification:{p0a:'PASS',p0b:'PASS'},scenarios:REQUIRED.map(scenario=>({scenario,verdict:'PASS'}))}
assert.equal(evaluatePass(good,sha,'success').passEligible,true)
for(const bad of [
 {...good,ref:'other'}, {...good,manualNative:false}, {...good,stopReason:'provider_error_or_unexpected_close'},
 {...good,scenarios:good.scenarios.slice(1)}, {...good,scenarios:[...good.scenarios.slice(1),good.scenarios[1]]},
 ...['pausa_media_frase','pronunciation_reference','fidelity_14','fidelity_22','native_topic_switch'].map(n=>({...good,scenarios:good.scenarios.map(r=>r.scenario===n?{...r,verdict:'FAIL'}:r)}))
])assert.equal(evaluatePass(bad,sha,'success').passEligible,false)
const natural={...good,certification:{...good.certification,equivalent:true},scenarios:good.scenarios.map(r=>r.scenario==='turno_huerfano'?{...r,verdict:'INCONCLUSO'}:r)}
assert.equal(evaluatePass(natural,sha,'success').passEligible,false)
assert.equal(evaluatePass({...natural,scenarios:natural.scenarios.map(r=>r.scenario==='delegacion'?{...r,spontaneousProof:{originalId:'original'}}:r)},sha,'success').passEligible,true)
assert.equal(exactNames(REQUIRED),true)
const reports=[1,2,3].map(passNumber=>({passNumber,candidate:sha,sameCandidate:true,passEligibleForQ3:true}))
assert.equal(evaluateTriple(reports,sha,'success','success').readyForControlledGpuTest,true)
for(const bad of [reports.slice(0,2),[reports[0],reports[0],reports[2]],reports.map((r,i)=>i===1?{...r,passEligibleForQ3:false}:r)])assert.equal(evaluateTriple(bad,sha,'success','success').readyForControlledGpuTest,false)
assert.equal(evaluateTriple(reports,sha,'success','failure').readyForControlledGpuTest,false)
assert.equal(evaluatePass({...good,scenarios:good.scenarios.map(r=>r.scenario==='fidelity_15'?{...r,verdict:'FAIL',availability:{status:'PROVIDER_UNAVAILABLE'}}:r)},sha,'success').passEligible,false)
console.log('QA_GATE_NEGATIVE_CONTROLS_PASS')
