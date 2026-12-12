import {createHash,timingSafeEqual} from 'node:crypto'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=60
const BRANCH='ae/7-7-sol-6-1-evaluation-gemini-native-lab',LIMIT=40000,EXPIRES=Date.parse('2026-12-12T14:45:14Z'),MODEL='gpt-6.1-sol'
const PROVIDER='https://api.openai.com/v1/responses',GITHUB='https://api.github.com/repos/lingora-labs/lingora/git/refs'
const names=['complete_tutor_turn','deliver_from_text','set_explanatory_language','update_student_memory','record_learning_fact']
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const reply=(b:object,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
function scope(){try{const s=JSON.parse(process.env.LINGORA_OD_FULL_SCOPE||'null');return s&&process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===BRANCH&&process.env.VERCEL_GIT_COMMIT_SHA===s.revision&&Date.now()<EXPIRES&&s.expires==='2026-12-12T14:45:14Z'?s:null}catch{return null}}
export async function POST(req:Request){
 const s=scope();if(!s)return reply({error:'disabled'},404)
 const pin=req.headers.get('x-lingora-pin')||'',expected=process.env.LINGORA_LIVE_TRIAL_PIN||'',token=req.headers.get('x-od-claim-token')||'',key=process.env.OPENAI_API_KEY?.trim(),turn=Number(req.headers.get('x-od-turn'))
 if(expected.length<16||pin.length>256||!timingSafeEqual(Buffer.from(hash(pin)),Buffer.from(hash(expected)))||!key||token.length<20||token.length>512||![1,2,3].includes(turn))return reply({error:'denied'},403)
 let b:any
 try{const reader=req.body?.getReader();if(!reader)throw Error();const chunks:Uint8Array[]=[];let n=0;for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>65536){await reader.cancel();throw Error()}chunks.push(x.value)}b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));const allowed=['model','input','tools','tool_choice','max_output_tokens','reasoning','prompt_cache_options','store','stream'];if(Object.keys(b).some(k=>!allowed.includes(k))||b.model!==MODEL||b.stream!==true||b.store!==false||b.tool_choice!=='auto'||JSON.stringify(b.reasoning)!=='{"effort":"low"}'||!Array.isArray(b.input)||!Array.isArray(b.tools)||JSON.stringify(b.tools.map((t:any)=>t.name))!==JSON.stringify(names)||b.tools.some((t:any)=>t.type!=='function')||!Number.isSafeInteger(b.max_output_tokens)||b.max_output_tokens<1||b.prompt_cache_options!==undefined&&JSON.stringify(b.prompt_cache_options)!=='{"mode":"explicit","ttl":"30m"}')throw Error()}catch{return reply({error:'invalid_request'},400)}
 const auth={Authorization:'Bearer '+key,'Content-Type':'application/json'},sig=AbortSignal.any([req.signal,AbortSignal.timeout(45000)])
 const countBody={model:b.model,input:b.input,tools:b.tools,tool_choice:b.tool_choice,reasoning:b.reasoning}
 let count:number
 try{const c=await fetch(PROVIDER+'/input_tokens',{method:'POST',headers:auth,body:JSON.stringify(countBody),redirect:'error',cache:'no-store',signal:sig});const j=await c.json();if(!c.ok||j.object!=='response.input_tokens'||!Number.isSafeInteger(j.input_tokens)||j.input_tokens<1||j.input_tokens>272000)return reply({error:'count_failed',providerStatus:c.status},502);count=j.input_tokens}catch{return reply({error:'count_failed'},502)}
 const cap=Math.min(b.max_output_tokens,2048,Math.floor((LIMIT-count*5)/10))
 if(cap<1000)return reply({error:'budget_cannot_support_normal_reply',inputTokens:count,outputCap:cap},409)
 const reserve=count*5+cap*10
 if(!scope()||sig.aborted||reserve>LIMIT)return reply({error:'budget_denied'},409)
 const claim='refs/tags/od-full-2026-12-12-turn-'+turn
 try{const l=await fetch(GITHUB,{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:claim,sha:s.revision}),redirect:'error',cache:'no-store',signal:sig});if(l.status!==201)return reply({error:'claim_denied',claimStatus:l.status},409);const j=await l.json();if(j.ref!==claim||j.object?.sha!==s.revision)return reply({error:'claim_unverified'},409)}catch{return reply({error:'claim_failed'},409)}
 if(!scope()||sig.aborted)return reply({error:'expired_after_claim'},409)
 const body={...b,max_output_tokens:cap,service_tier:'default'},start=performance.now(),events:any[]=[]
 let first:number|null=null,sentence:number|null=null,complete:number|null=null,text='',terminal:any=null,buffer='',bytes=0,requestId:string|null=null
 const elapsed=()=>Math.round(performance.now()-start)
 try{
  const p=await fetch(PROVIDER,{method:'POST',headers:auth,body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:sig});requestId=p.headers.get('x-request-id')
  if(!p.ok||!p.body||!p.headers.get('content-type')?.includes('text/event-stream'))return reply({error:'provider_rejected',providerStatus:p.status,turn,reserveMicro:reserve},502)
  const rd=p.body.getReader(),decoder=new TextDecoder()
  const parse=(block:string)=>{const d=block.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');if(!d||d==='[DONE]')return;const e=JSON.parse(d);events.push(e);if(e.type==='response.output_text.delta'&&typeof e.delta==='string'){text+=e.delta;if(first===null&&text.trim())first=elapsed();if(sentence===null&&/[.!?…]+(?:["'»”]*)\s/u.test(text))sentence=elapsed()}if(['response.completed','response.incomplete','response.failed'].includes(e.type)){terminal=e.response;complete=elapsed()}if(e.type==='error')throw Error('provider_event')}
  try{while(!terminal){const v=await rd.read();if(v.done){buffer+=decoder.decode();if(buffer.trim())parse(buffer);break}bytes+=v.value.length;if(bytes>2097152)throw Error('response_size');buffer+=decoder.decode(v.value,{stream:true});let m;while((m=buffer.match(/\r?\n\r?\n/))&&m.index!==undefined){const block=buffer.slice(0,m.index);buffer=buffer.slice(m.index+m[0].length);parse(block)}}}finally{await rd.cancel().catch(()=>{})}
  const u=terminal?.usage,integer=(v:any)=>Number.isSafeInteger(v)&&v>=0
  const valid=terminal?.status==='completed'&&terminal?.model===MODEL&&(!terminal?.service_tier||terminal.service_tier==='default')&&integer(u?.input_tokens)&&integer(u?.output_tokens)&&u.input_tokens<=count&&u.output_tokens<=cap&&u.input_tokens*5+u.output_tokens*10<=LIMIT
  if(sentence===null&&/[.!?…]+(?:["'»”]*)\s*$/u.test(text))sentence=complete
  const metrics={turn,claim,requestSHA:hash(JSON.stringify(body)),countSHA:hash(JSON.stringify(countBody)),inputCount:count,outputCap:cap,reserveMicro:reserve,firstVisibleTextMs:first,firstSentenceMs:sentence,completeMs:complete,inputTokens:u?.input_tokens??null,outputTokens:u?.output_tokens??null,cachedTokens:u?.input_tokens_details?.cached_tokens??null,reasoningTokens:u?.output_tokens_details?.reasoning_tokens??null,usageReserveMicro:integer(u?.input_tokens)&&integer(u?.output_tokens)?u.input_tokens*5+u.output_tokens*10:null,model:terminal?.model??null,terminalStatus:terminal?.status??null,incompleteReason:terminal?.incomplete_details?.reason??null,requestId}
  return reply({status:valid?'COMPLETE':'INCONCLUSIVE',metrics,events:valid?events:[]})
 }catch{return reply({error:'stream_failed',turn,reserveMicro:reserve},502)}
}
