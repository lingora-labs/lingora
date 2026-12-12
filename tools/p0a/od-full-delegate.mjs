import Module from 'node:module'
process.env.OPENAI_API_KEY='offline-proxy-only'
process.env.VERCEL_ENV='preview'
process.env.VERCEL_GIT_COMMIT_REF='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
process.env.OPENAI_MAIN_MODEL='gpt-6.1-sol'
delete process.env.TUTOR_REASONING_EFFORT
delete process.env.LINGORA_ECO_VARIANT
delete process.env.LINGORA_IMAGE_MODEL
let current=null
class ProxyOpenAI{
 chat={completions:{create:async()=>{throw Error('unexpected_chat_completions')}}}
 responses={create:async(body,opts)=>{
  if(!current||current.calls++)throw Error('continuation_not_authorized')
  const j=await current.call(body,opts)
  if(j.status!=='COMPLETE'||!Array.isArray(j.events))throw Error('provider_not_complete')
  return (async function*(){for(const e of j.events)yield e})()
 }}
}
const old=Module._load;Module._load=function(name,...rest){if(name==='openai')return ProxyOpenAI;return old.call(this,name,...rest)}
const {load}=await import('../../tests/_ts-loader.mjs')
const {DEFAULT_SESSION_STATE}=load('lib/contracts.ts')
const {getMentorResponseStream}=load('server/mentors/mentor-engine.ts')
const {orchestrateTutorFirst}=load('server/core/tutor-first-orchestrator.ts')
export function makeRealTutor({getState,rec,fetch,preview,pin}){
 let n=0,history=[],state={...DEFAULT_SESSION_STATE,sessionId:'od-full-synthetic',tokens:4,interfaceLanguage:'es',activeMode:'interact',tutorPhase:'guide',expectedResponseMode:'free'}
 return async(q,signal,acoustic,meta)=>{
  const R=rec(),k=++n,toolId=[...getState().calls].find(([,c])=>c.turn?.id===meta?.id)?.[0]
  if(!toolId||k>3||current)throw Error('real_turn_scope')
  const entry={n:k,toolId,turnId:meta?.id,dispatchT:R.t(),intentChars:q.length,odRaw:q,acoustic:acoustic?.status}
  R.sol.push(entry);R.activeSol++;R.maxConcurrentSol=Math.max(R.maxConcurrentSol,R.activeSol);R.ev('sol_dispatch',{n:k,toolId,turnId:meta?.id})
  try{
   const plan=orchestrateTutorFirst({message:q,state,interfaceLanguage:'es',now:Date.now()})
   const request={message:q,state,conversationHistory:history,voice:{asrModel:'gemini-native-delegation',nativeTurnId:meta?.id,nativeAcoustic:acoustic??{status:'not_requested',source:'current'},uncertain:[]},callTurn:true}
   current={calls:0,call:async body=>{
    const res=await fetch(preview+'/api/call/od-full-turn',{method:'POST',headers:{'content-type':'application/json','x-lingora-pin':pin,'x-od-claim-token':process.env.OD_CLAIM_TOKEN,'x-od-turn':String(k)},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(55000)])})
    const j=await res.json();entry.provider=j.metrics??{httpStatus:res.status,error:typeof j.error==='string'?j.error:'unknown',inputCount:j.inputTokens??null,outputCap:j.outputCap??null};entry.provider.httpStatus=res.status
    if(!res.ok||j.status!=='COMPLETE')throw Error('provider_guard_refused')
    entry.toolNames=j.events.filter(x=>x.type==='response.output_item.added'&&x.item?.type==='function_call').map(x=>x.item.name)
    return j
   }}
   const stream=await getMentorResponseStream({request,state,plan,signal})
   let answer='';for await(const delta of stream)answer+=delta
   if(current.calls!==1||entry.provider?.terminalStatus!=='completed'||stream.servedModel!=='gpt-6.1-sol'||!answer.trim()||stream.deliveryFailure||stream.deliveryFailures?.length||stream.artifactSignals?.length||stream.textDeliveries?.length)throw Error('canonical_turn_failed_or_external_effect')
   if(stream.memoryOps?.length||stream.learningFacts?.length)throw Error('state_proposal_requires_full_product')
   if(stream.explanatoryLanguage)state={...state,explanatoryLanguage:stream.explanatoryLanguage}
   history.push({role:'user',content:q},{role:'assistant',content:answer})
   entry.odCanonical=answer;entry.endT=R.t();entry.outcome='resolved';R.ev('sol_resolved',{n:k});return stream.nativeTutorFocus?{reply:answer,focus:stream.nativeTutorFocus}:answer
  }catch(e){entry.endT=R.t();entry.outcome='failed';entry.failure='canonical_or_budget_guard';R.ev('sol_failed',{n:k});throw Error('real_turn_failed')}
  finally{current=null;R.activeSol--}
 }
}
