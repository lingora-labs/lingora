# SOL prompt breakdown — T3 (measurement pending)

Pinned source: 1d11774570d8efab2945fe9f95b96cb5f73a429e, tools/p0a/od-count-capture.mjs. Source artifact 16614810760, run 48968796821; provider run 48981201487. Payload SHA256 0d97599aeb3acf75df9af8c1eae18f8abfea023f8f07cf3f5bddfb679b8cb02b.

Original measured totals: 5615 local o200k_base serialized input + tools; 5057 provider input tokens per generation; difference 558 (9.94% of local). 3930 cached in second generation. History empty by construction. No per-block measurement yet. The following script asserts empty formatted memory, exact payload hash and original total before counting; current student input and serialization residual are separate. Proportional allocations are not provider billing.

## Reproduction ($0, no provider calls)
In a disposable checkout of the pinned revision, install typescript@5 and js-tiktoken@1.0.21 as in the original workflow, unpack artifact 16614810760 into od-live, copy the script below into tools/economy/measure-sol.mjs and run node tools/economy/measure-sol.mjs. The fake SDK and blocked fetch are inherited from the original capture. Output SOL_BREAKDOWN contains only counts and hash. The current AE environment cannot clone GitHub (DNS failure); per-block numbers are not yet measured here.

## Cuts to evaluate, not approved changes
- Deduplicate identical system directives after semantic review; measure before/after with the same tokenizer.
- Preserve all five tools and schema constraints; remove redundant description prose only after tool regression tests.
- Keep stable prefix cacheable; verify actual cache pricing independently.
- Do not cut memory or history: this fixture has no history and memory emptiness is checked by the script. No evidence of savings on longer sessions.
- No change to model, reasoning, pedagogical freedom, tool availability or output budget. No savings claimed before measurement.

## Offline reproduction script

```js
#!/usr/bin/env node
// Execute in a disposable checkout of the pinned source, with original artifact unpacked into od-live.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import Module from 'node:module'
import os from 'node:os'
import path from 'node:path'
import {getEncoding} from 'js-tiktoken'
import {createSingleTurnGate,finalize,reservation,digest,PROPOSED_LIMIT_MICRO,OUTPUT_CAP} from '../p0a/od-sol-budget.mjs'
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


assert.equal(digest(final),'0d97599aeb3acf75df9af8c1eae18f8abfea023f8f07cf3f5bddfb679b8cb02b')
assert.equal(localInputTokens,5615)
assert.equal(request.conversationHistory.length,0)
const {formatMemoryBlock}=load('lib/tutor-memory.ts')
assert.equal(formatMemoryBlock(state.tutorMemory),'')
const groups={instructions:final.input.filter(x=>x.role==='system'||x.role==='developer'),currentStudent:final.input.filter(x=>x.role==='user'),tools:final.tools}
assert.equal(groups.instructions.length+groups.currentStudent.length,final.input.length)
const count=x=>enc.encode(JSON.stringify(x)).length
const local={instructions:count(groups.instructions),tools:count(groups.tools),memory:0,history:0,currentStudent:count(groups.currentStudent)}
local.serializationResidual=localInputTokens-Object.values(local).reduce((a,b)=>a+b,0)
const proportional=Object.fromEntries(Object.entries(local).map(([k,v])=>[k,v*5057/5615]))
const individualTools=Object.fromEntries(final.tools.map(t=>[t.name,count(t)]))
console.log('SOL_BREAKDOWN '+JSON.stringify({hash:digest(final),localInputTokens,providerInputTokens:5057,local,proportional,individualTools,actualProviderCalls:0}))

```
