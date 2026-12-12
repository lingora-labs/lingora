// Isolated diagnostic transport only; not imported by product. No network implementation.
// Amounts in micro-USD. Worst short-context standard cache-write rate: 5 microUSD/input token.
// Exact provider input count required; the local serialized-body estimate is NOT an authorization.
import {createHash} from 'node:crypto'
export const MODEL='gpt-6.1-sol'
export const PROPOSED_LIMIT_MICRO=100000
export const OUTPUT_CAP=2048
export const digest=body=>createHash('sha256').update(JSON.stringify(body)).digest('hex')
export function finalize(body){
 if(body.model!==MODEL||body.store!==false||body.stream!==true||!Array.isArray(body.input)||!Array.isArray(body.tools)||body.tools.some(t=>t.type!=='function')||!Number.isSafeInteger(body.max_output_tokens)||body.max_output_tokens<1)throw Error('unsupported_request')
 const allowed=new Set(['model','input','tools','tool_choice','max_output_tokens','reasoning','prompt_cache_options','store','stream'])
 if(Object.keys(body).some(k=>!allowed.has(k)))throw Error('unexpected_request_field')
 return {...structuredClone(body),max_output_tokens:Math.min(OUTPUT_CAP,body.max_output_tokens),service_tier:'default'}
}
export function reservation(input,output){
 if(!Number.isSafeInteger(input)||input<0||input>272000||!Number.isSafeInteger(output)||output<1||output>OUTPUT_CAP)throw Error('outside_diagnostic_scope')
 return input*5+output*10
}
export function createSingleTurnGate({approvedMicro=0,countExact,send}){
 let used=false,report=null
 return {snapshot:()=>report&&{...report},create:async(body,options)=>{
  if(used)throw Error('single_generation_only')
  if(!Number.isSafeInteger(approvedMicro)||approvedMicro<=0||approvedMicro>PROPOSED_LIMIT_MICRO)throw Error('cost_not_authorized')
  const final=finalize(body),sha=digest(final)
  // Lock BEFORE awaits, including count. Abort/failure does not reopen permission.
  used=true
  if(options?.signal?.aborted)throw Error('aborted_before_count')
  const count=await countExact(structuredClone(final))
  if(count?.source!=='provider_exact'||count.sha!==sha||!Number.isSafeInteger(count.tokens))throw Error('exact_count_required')
  const reserved=reservation(count.tokens,final.max_output_tokens)
  report={sha,inputTokens:count.tokens,outputCap:final.max_output_tokens,reservedMicro:reserved,approvedMicro,sent:false}
  if(reserved>approvedMicro)throw Error('budget_exceeded')
  if(options?.signal?.aborted)throw Error('aborted_before_send')
  report.sent=true
  return send(final,{...options,maxRetries:0})
 }}
}
