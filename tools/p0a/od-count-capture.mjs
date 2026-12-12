import assert from 'node:assert/strict'
import fs from 'node:fs'
import Module from 'node:module'
import os from 'node:os'
import path from 'node:path'
import {getEncoding} from 'js-tiktoken'
import {createSingleTurnGate,finalize,reservation,digest,PROPOSED_LIMIT_MICRO,OUTPUT_CAP} from './od-sol-budget.mjs'
process.env.OPENAI_API_KEY='offline-test-only'
process.env.VERCEL_ENV='preview'
process.env.VERCEL_GIT_COMMIT_REF='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
process.env.OPENAI_MAIN_MODEL='gpt-6.1-sol'
delete process.env.TUTOR_REASONING_EFFORT
delete process.env.LINGORA_ECO_VARIANT
delete process.env.LINGORA_IMAGE_MODEL
// Freeze the synthetic plan timestamp, not the measured latency clock.
Date.now=()=>Date.parse('2026-12-12T12:00:00Z')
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

// Keep payload in private temporary files only. Public CI output/artifacts contain hashes and counts only.
const {projectCountBody}=load('tools/p0a/od-count-projection.ts')
const count=projectCountBody(final)
const outputPath=process.argv[2]
assert.ok(outputPath&&path.dirname(path.resolve(outputPath))===path.resolve(process.env.RUNNER_TEMP||os.tmpdir()))
fs.writeFileSync(outputPath,JSON.stringify(final),{mode:0o600,flag:'wx'})
const meta={...report,countBodySHA256:digest(count),countFields:Object.keys(count),omittedGenerationFields:Object.keys(final).filter(k=>!Object.hasOwn(count,k)),frozenPlanAt:'2026-12-12T12:00:00Z'}
console.log('OD_COUNT_FROZEN '+JSON.stringify(meta))
