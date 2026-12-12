// DAE-approved stage 1, a single count request, no retries, no generation.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const revision='819b1eb86620c48630138a17972faf35023e000b',requestSHA='0d97599aeb3acf75df9af8c1eae18f8abfea023f8f07cf3f5bddfb679b8cb02b',countSHA='47d0586b7e34ea4811d74a841f1eccd01b8d7235bc8e35d81790e994943cceca'
const raw=fs.readFileSync(path.join(process.env.RUNNER_TEMP,'od-count.json'),'utf8')
assert.equal(createHash('sha256').update(raw).digest('hex'),requestSHA)
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1')
const pin=process.env.LINGORA_P0A_ACCESS
if(typeof pin!=='string'||pin.length<16)throw Error('existing_ci_pin_unavailable')
if(Date.now()>=Date.parse('2026-12-12T13:52:35Z'))throw Error('scope_expired_before_request')
let report={revision,requestSHA,countSHA,run:process.env.GITHUB_RUN_ID,attempt:1,job:process.env.GITHUB_JOB,providerCount:null,generations:0,attemptedCountRequests:0}
try{
 report.attemptedCountRequests=1
 const res=await fetch('https://lingora-pxcw08tb8-adolfobalaguer7-1860s-projects.vercel.app/api/call/od-sol-count',{method:'POST',headers:{'content-type':'application/json','x-lingora-pin':pin},body:raw,redirect:'error',signal:AbortSignal.timeout(25000)})
 report.httpStatus=res.status
 const j=await res.json()
 if(!res.ok){report.error=['count_scope_disabled','access_denied','origin_denied','invalid_content_type','count_key_unavailable','request_hash_mismatch','count_hash_mismatch','invalid_fixed_request','scope_expired_or_aborted','provider_count_rejected','invalid_provider_count','provider_count_unavailable'].includes(j.error)?j.error:'unexpected_response';if(Number.isSafeInteger(j.providerStatus))report.providerStatus=j.providerStatus;throw Error(report.error)}
 assert.equal(j.revision,revision);assert.equal(j.requestSHA,requestSHA);assert.equal(j.countSHA,countSHA);assert.equal(j.source,'provider_count_projection');assert.equal(j.model,'gpt-6.1-sol');assert.equal(j.outputCap,2048)
 assert.ok(Number.isSafeInteger(j.inputTokens)&&j.inputTokens>0&&j.inputTokens<=272000)
 const reserve=j.inputTokens*5+20480
 assert.equal(j.reserveMicro,reserve);assert.equal(j.twoGenerationReserveMicro,2*reserve);assert.equal(j.withinProposedTwoGenerationBudget,2*reserve<=100000)
 Object.assign(report,{providerCount:j.inputTokens,reserveMicro:reserve,twoGenerationReserveMicro:2*reserve,withinProposedTwoGenerationBudget:2*reserve<=100000,providerRequestId:typeof j.providerRequestId==='string'&&/^req_[a-zA-Z0-9_-]{1,128}$/.test(j.providerRequestId)?j.providerRequestId:null,status:'COUNT_VERIFIED'})
}catch(e){report.status='COUNT_NOT_VERIFIED';process.exitCode=1}
finally{fs.writeFileSync('od-exact-count-result.json',JSON.stringify(report,null,2)+'\n');console.log('OD_EXACT_COUNT '+JSON.stringify(report))}
