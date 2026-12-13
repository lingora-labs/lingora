
import {P0A_REQUIRED,P0B_REQUIRED,FIDELITY_REQUIRED,REQUIRED} from './qa-plan.mjs'
export function exactNames(actual,required=REQUIRED){
 return actual.length===required.length&&new Set(actual).size===actual.length&&required.every(n=>actual.includes(n))
}
export function evaluatePass(summary,candidate,buildResult){
 const rows=summary?.scenarios??[]
 const same=summary?.ref===candidate
 const complete=Boolean(same&&summary?.manualNative===true&&!summary.stopReason&&!rows.some(r=>r.availability?.status==='PROVIDER_UNAVAILABLE')&&exactNames(rows.map(r=>r.scenario)))
 const verdict=n=>rows.find(r=>r.scenario===n)?.verdict
 const proof=rows.some(r=>r.verdict==='PASS'&&r.spontaneousProof)
 const p0a=Boolean(complete&&summary.certification?.p0a==='PASS'&&P0A_REQUIRED.every(n=>verdict(n)==='PASS'||n==='turno_huerfano'&&verdict(n)==='INCONCLUSO'&&summary.certification?.equivalent===true&&proof))
 const p0b=Boolean(complete&&summary.certification?.p0b==='PASS'&&P0B_REQUIRED.every(n=>verdict(n)==='PASS'))
 const fidelity=Boolean(complete&&FIDELITY_REQUIRED.filter(n=>verdict(n)==='PASS').length>=9&&['fidelity_14','fidelity_22'].every(n=>verdict(n)==='PASS'))
 const topic=Boolean(complete&&verdict('native_topic_switch')==='PASS')
 return {same,complete,p0a,p0b,fidelity,topic,passEligible:Boolean(p0a&&p0b&&fidelity&&topic&&buildResult==='success')}
}
export function evaluateTriple(reports,candidate,buildResult,batteryResult){
 const complete=reports.length===3&&reports.every((r,i)=>r?.passNumber===i+1&&r.candidate===candidate&&r.sameCandidate===true&&r.passEligibleForQ3===true)
 return {candidate,level:'q3',complete,readyForControlledGpuTest:Boolean(complete&&buildResult==='success'&&batteryResult==='success'),buildResult,batteryResult}
}
