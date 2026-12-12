import assert from 'node:assert/strict'
import fs from 'node:fs'
import Module from 'node:module'
import {getEncoding} from 'js-tiktoken'
import {createSingleTurnGate,finalize,reservation,digest,PROPOSED_LIMIT_MICRO,OUTPUT_CAP} from './od-sol-budget.mjs'
process.env.OPENAI_API_KEY='offline-test-only'
process.env.VERCEL_ENV='preview'
process.env.VERCEL_GIT_COMMIT_REF='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
process.env.OPENAI_MAIN_MODEL='gpt-6.1-sol'
delete process.env.TUTOR_REASONING_EFFORT
delete process.env.LINGORA_ECO_VARIANT
const requests=[]
class FakeOpenAI{
 chat={completions:{create:async()=>{throw Error('unexpected_chat_completions')}}}
 responses={create:async(body,opts)=>{requests.push(structuredClone(body));return (async function*(){yield {type:'response.created',response:{model:'gpt-6.1-sol'}};yield {type:'response.output_text.delta',delta:'Respuesta simulada del proveedor.'};yield {type:'response.completed',response:{model:'gpt-6.1-sol',usage:{input_tokens:0,output_tokens:0}}}})()}}
}
const old=Module._load;Module._load=function(name,...rest){if(name==='openai')return FakeOpenAI;return old.call(this,name,...rest)}
// Any accidental network use must fail; no real provider credentials.
globalThis.fetch=async()=>{throw Error('NETWORK_DISABLED')}
const {load}=await import('../../tests/_ts-loader.mjs')
const {DEFAULT_SESSION_STATE}=load('lib/contracts.ts')
const {getMentorResponseStream}=load('server/mentors/mentor-engine.ts')
const {orchestrateTutorFirst}=load('server/core/tutor-first-orchestrator.ts')
const evidence=JSON.parse(fs.readFileSync('od-live/pass-1/delegacion/log.json','utf8'))
assert.equal(evidence.verdict,'PASS');assert.equal(evidence.odCandidate,'21b53c6431b67a439cbb7afbe035df608e8b396e')
const message=evidence.sol[0].odRaw
assert.ok(typeof message==='string'&&message.trim())
const state={...DEFAULT_SESSION_STATE,sessionId:'od-cost-offline',tokens:4,interfaceLanguage:'es',activeMode:'interact',tutorPhase:'guide',expectedResponseMode:'free'}
const plan=orchestrateTutorFirst({message,state,interfaceLanguage:'es',now:Date.now()})
const request={message,state,conversationHistory:[],voice:{asrModel:'gemini-native-delegation',nativeTurnId:'od-cost-offline-1',nativeAcoustic:{status:'not_requested',source:'current'},uncertain:[]},callTurn:true}
const stream=await getMentorResponseStream({request,state,plan})
let output='';for await(const delta of stream)output+=delta
assert.equal(requests.length,1);assert.equal(stream.servedModel,'gpt-6.1-sol');assert.equal(output,'Respuesta simulada del proveedor.')
const original=requests[0],final=finalize(original)
assert.equal(original.model,'gpt-6.1-sol');assert.ok(original.tools.some(t=>t.name==='complete_tutor_turn'))
assert.ok(original.input.some(m=>JSON.stringify(m).includes(message.trim())))
assert.deepEqual(final.input,original.input);assert.deepEqual(final.tools,original.tools);assert.deepEqual(final.reasoning,original.reasoning)
const enc=getEncoding('o200k_base')
const localTokens=enc.encode(JSON.stringify(final)).length
const localInputTokens=enc.encode(JSON.stringify({input:final.input,tools:final.tools})).length
const report={sourceRun:48968796821,model:original.model,reasoning:original.reasoning,toolNames:original.tools.map(t=>t.name),inputItems:original.input.length,localTokenizer:'o200k_base serialized JSON proxy, not provider count',localTokens,localInputTokens,utf8Bytes:Buffer.byteLength(JSON.stringify(final)),originalOutputCap:original.max_output_tokens,diagnosticOutputCap:final.max_output_tokens,proxyReserveUSD:reservation(localTokens,final.max_output_tokens)/1e6,proposedLimitUSD:PROPOSED_LIMIT_MICRO/1e6,maxExactInputTokens:Math.floor((PROPOSED_LIMIT_MICRO-final.max_output_tokens*10)/5),payloadSHA256:digest(final),actualProviderCalls:0,exactProviderCount:null}
let passed=0
const check=async(name,fn)=>{await fn();passed++;console.log('OD_BUDGET_PASS '+name)}
let sent=0;const send=async(b,o)=>{sent++;assert.equal(o.maxRetries,0);assert.equal(digest(b),digest(final));return 'stub'}
const exact=async b=>({source:'provider_exact',sha:digest(b),tokens:10000})
await check('no approval blocks before count and send',async()=>{const g=createSingleTurnGate({countExact:()=>{throw Error('should_not_count')},send});await assert.rejects(g.create(original),/cost_not_authorized/);assert.equal(sent,0)})
await check('local approximation cannot authorize',async()=>{const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:async b=>({source:'local',sha:digest(b),tokens:localTokens}),send});await assert.rejects(g.create(original),/exact_count_required/);assert.equal(sent,0)})
await check('exact count must bind finalized request hash',async()=>{const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:async()=>({source:'provider_exact',sha:'wrong',tokens:1000}),send});await assert.rejects(g.create(original),/exact_count_required/);assert.equal(sent,0)})
await check('worst cache write reservation rejects oversized input',async()=>{const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:async b=>({source:'provider_exact',sha:digest(b),tokens:20000}),send});await assert.rejects(g.create(original),/budget_exceeded/);assert.equal(sent,0)})
await check('long context rejected',async()=>{const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:async b=>({source:'provider_exact',sha:digest(b),tokens:272001}),send});await assert.rejects(g.create(original),/outside_diagnostic_scope/);assert.equal(sent,0)})
await check('approved exact budget, same body, one request, no retries',async()=>{const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:exact,send});assert.equal(await g.create(original),'stub');assert.equal(g.snapshot().reservedMicro,50000+final.max_output_tokens*10);await assert.rejects(g.create(original),/single_generation_only/);assert.equal(sent,1)})
await check('concurrent and cancelled attempts cannot spend twice',async()=>{const c=new AbortController();let release;const g=createSingleTurnGate({approvedMicro:PROPOSED_LIMIT_MICRO,countExact:b=>new Promise(r=>{release=()=>r({source:'provider_exact',sha:digest(b),tokens:1000})}),send});const p=g.create(original,{signal:c.signal});await assert.rejects(g.create(original),/single_generation_only/);c.abort();release();await assert.rejects(p,/aborted_before_send/);assert.equal(sent,1)})
await check('built-in fee-bearing tools blocked',()=>assert.throws(()=>finalize({...original,tools:[{type:'web_search'}]}),/unsupported_request/))
await check('unexpected body mode or output rejected',()=>{assert.throws(()=>finalize({...original,service_tier:'priority'}),/unexpected_request_field/);assert.throws(()=>finalize({...original,max_output_tokens:0}),/unsupported_request/)})
fs.writeFileSync('od-sol-budget-report.json',JSON.stringify({...report,passed},null,2)+'\n')
console.log('OD_SOL_BUDGET '+JSON.stringify({...report,passed}))
