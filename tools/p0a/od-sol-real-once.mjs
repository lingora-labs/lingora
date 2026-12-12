// One call to the exact temporary Preview; never retry. The server creates durable claim.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const revision='9871e42094b4b9db782395cfe6a649f54b143095',requestSHA='0d97599aeb3acf75df9af8c1eae18f8abfea023f8f07cf3f5bddfb679b8cb02b',countSHA='47d0586b7e34ea4811d74a841f1eccd01b8d7235bc8e35d81790e994943cceca',claim='refs/tags/od-sol-real-2026-12-12-once'
const raw=fs.readFileSync(path.join(process.env.RUNNER_TEMP,'od-gen.json'),'utf8')
assert.equal(createHash('sha256').update(raw).digest('hex'),requestSHA)
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1')
const pin=process.env.LINGORA_P0A_ACCESS,token=process.env.OD_CLAIM_TOKEN
if(!pin||pin.length<16||!token||token.length<20)throw Error('missing_existing_credentials')
if(Date.now()>=Date.parse('2026-12-12T14:08:48Z'))throw Error('scope_expired')
const report={run:process.env.GITHUB_RUN_ID,attempt:1,job:process.env.GITHUB_JOB,revision,requestSHA,countSHA,claim,reservedMicro:91530,requestsToPreview:0,status:'UNKNOWN_NO_RETRY'}
try{
 report.requestsToPreview=1
 const res=await fetch('https://lingora-fvjdmilg5-adolfobalaguer7-1860s-projects.vercel.app/api/call/od-sol-real',{method:'POST',headers:{'content-type':'application/json','x-lingora-pin':pin,'x-od-claim-token':token},body:raw,redirect:'error',signal:AbortSignal.timeout(65000)})
 report.httpStatus=res.status
 const j=await res.json()
 if(!res.ok){report.error=['generation_scope_disabled','access_denied','origin_denied','invalid_content_type','missing_credential','request_hash_mismatch','invalid_fixed_request','scope_or_budget_denied','durable_claim_denied','durable_claim_unverified','durable_claim_unavailable'].includes(j.error)?j.error:'unexpected_response';if(Number.isSafeInteger(j.claimStatus))report.claimStatus=j.claimStatus;throw Error('server_rejected')}
 assert.equal(j.revision,revision);assert.equal(j.requestSHA,requestSHA);assert.equal(j.countSHA,countSHA);assert.equal(j.claim,claim);assert.equal(j.reservedMicro,91530);assert.equal(j.providerCount,5057);assert.equal(j.outputCap,2048);assert.equal(j.maximumGenerations,2)
 assert.ok(Array.isArray(j.rows)&&j.rows.length<=2&&j.generations===j.rows.length)
 const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null
 const states=['COMPLETE','FAILED','PROVIDER_REJECTED','MISSING_TERMINAL','MODEL_MISMATCH','USAGE_OUTSIDE_RESERVATION','TIER_MISMATCH','INCOMPLETE','PROVIDER_FAILED','CANONICAL_NOT_COMPLETE']
 report.rows=j.rows.map((r,i)=>({index:i+1,status:states.includes(r.status)?r.status:'UNKNOWN',httpStatus:number(r.httpStatus),firstVisibleTextMs:number(r.firstVisibleTextMs),firstSentenceMs:number(r.firstSentenceMs),completeMs:number(r.completeMs),canonicalReadyMs:number(r.canonicalReadyMs),servedModel:typeof r.servedModel==='string'&&/^gpt-6\.1-sol(?:-[a-zA-Z0-9-]+)?$/.test(r.servedModel)?r.servedModel:null,inputTokens:number(r.inputTokens),outputTokens:number(r.outputTokens),cachedTokens:number(r.cachedTokens),reasoningTokens:number(r.reasoningTokens),reserveFromUsageMicro:number(r.reserveFromUsageMicro),incompleteReason:['max_output_tokens','other'].includes(r.incompleteReason)?r.incompleteReason:null,toolNames:Array.isArray(r.toolNames)?r.toolNames.filter(x=>['complete_tutor_turn','deliver_from_text','set_explanatory_language','update_student_memory','record_learning_fact','unexpected'].includes(x)):[],visibleChars:number(r.visibleChars),canonicalChars:number(r.canonicalChars),requestId:typeof r.requestId==='string'&&/^req_[a-zA-Z0-9_-]{1,128}$/.test(r.requestId)?r.requestId:null}))
 report.generations=j.generations
 report.status=j.status==='MEASURED'&&report.rows.length===2&&report.rows.every(r=>r.status==='COMPLETE')?'MEASURED':'INCONCLUSIVE'
 if(report.status!=='MEASURED')process.exitCode=1
}catch{process.exitCode=1}
finally{fs.writeFileSync('od-sol-real-result.json',JSON.stringify(report,null,2)+'\n');console.log('OD_SOL_REAL '+JSON.stringify(report))}
