// Isolated paid diagnostic, never imported by the product. Single-use durable Git ref.
import {createHash,timingSafeEqual} from 'node:crypto'
import {projectCountBody} from './od-count-projection'
export const REQUEST_SHA='0d97599aeb3acf75df9af8c1eae18f8abfea023f8f07cf3f5bddfb679b8cb02b'
export const COUNT_SHA='47d0586b7e34ea4811d74a841f1eccd01b8d7235bc8e35d81790e994943cceca'
export const COUNT=5057, CAP=2048, MAX_TOTAL=100000, RESERVE=COUNT*5+CAP*10
export const CLAIM='refs/tags/od-sol-real-2026-12-12-once'
const BRANCH='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
const GITHUB='https://api.github.com/repos/lingora-labs/lingora/git/refs'
const PROVIDER='https://api.openai.com/v1/responses'
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const reply=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}})
function scope(){
 try{
  const s=JSON.parse(process.env.LINGORA_OD_GEN_SCOPE??'null')
  if(!s||Object.keys(s).sort().join(',')!=='expires,notBefore,revision')return null
  const now=Date.now(),start=Date.parse(s.notBefore),end=Date.parse(s.expires)
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!==BRANCH||!(/^[a-f0-9]{40}$/).test(s.revision)||process.env.VERCEL_GIT_COMMIT_SHA!==s.revision||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>1800000||now<start||now>=end)return null
  return s as {revision:string;notBefore:string;expires:string}
 }catch{return null}
}
function authenticated(req:Request){
 const expected=process.env.LINGORA_LIVE_TRIAL_PIN??'',actual=req.headers.get('x-lingora-pin')??''
 return expected.length>=16&&actual.length<=256&&timingSafeEqual(Buffer.from(hash(expected)),Buffer.from(hash(actual)))
}
function sentence(s:string){return /[.!?…]+(?:["'»”]*)\s/u.test(s)}
type Row={index:number;attempted:boolean;status:string;httpStatus:number|null;firstVisibleTextMs:number|null;firstSentenceMs:number|null;completeMs:number|null;canonicalReadyMs:number|null;servedModel:string|null;inputTokens:number|null;outputTokens:number|null;cachedTokens:number|null;reasoningTokens:number|null;reserveFromUsageMicro:number|null;incompleteReason:string|null;toolNames:string[];visibleChars:number;canonicalChars:number;requestId:string|null}
async function generate(raw:string,key:string,index:number,signal:AbortSignal):Promise<Row>{
 const r:Row={index,attempted:true,status:'FAILED',httpStatus:null,firstVisibleTextMs:null,firstSentenceMs:null,completeMs:null,canonicalReadyMs:null,servedModel:null,inputTokens:null,outputTokens:null,cachedTokens:null,reasoningTokens:null,reserveFromUsageMicro:null,incompleteReason:null,toolNames:[],visibleChars:0,canonicalChars:0,requestId:null}
 const start=performance.now(),elapsed=()=>Math.round(performance.now()-start)
 let text='',terminal:any=null,bytes=0,buffer=''
 try{
  const res=await fetch(PROVIDER,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:raw,redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(25000)])})
  r.httpStatus=res.status
  const rid=res.headers.get('x-request-id');if(rid&&/^req_[a-zA-Z0-9_-]{1,128}$/.test(rid))r.requestId=rid
  if(!res.ok||!res.body||!res.headers.get('content-type')?.includes('text/event-stream')){r.status='PROVIDER_REJECTED';return r}
  const reader=res.body.getReader(),decoder=new TextDecoder()
  const event=(block:string)=>{
   const data=block.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n')
   if(!data||data==='[DONE]')return
   const e=JSON.parse(data)
   if(e.response?.model)r.servedModel=e.response.model
   if(e.type==='response.output_text.delta'&&typeof e.delta==='string'){
    text+=e.delta
    if(r.firstVisibleTextMs===null&&text.trim())r.firstVisibleTextMs=elapsed()
    if(r.firstSentenceMs===null&&sentence(text))r.firstSentenceMs=elapsed()
   }
   if(['response.completed','response.incomplete','response.failed'].includes(e.type)){terminal=e.response;r.completeMs=elapsed()}
   if(e.type==='error')throw Error('provider_event_error')
  }
  try{
   while(!terminal){const v=await reader.read();if(v.done){buffer+=decoder.decode();if(buffer.trim())event(buffer);break}
    bytes+=v.value.length;if(bytes>2097152)throw Error('response_size')
    buffer+=decoder.decode(v.value,{stream:true})
    let sep;while((sep=buffer.match(/\r?\n\r?\n/))&&sep.index!==undefined){const block=buffer.slice(0,sep.index);buffer=buffer.slice(sep.index+sep[0].length);event(block)}
   }
  }finally{await reader.cancel().catch(()=>{})}
  r.visibleChars=text.length
  if(!terminal){r.status='MISSING_TERMINAL';return r}
  r.servedModel=terminal.model??r.servedModel
  const u=terminal.usage,integer=(x:unknown):number|null=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?x:null
  r.inputTokens=integer(u?.input_tokens);r.outputTokens=integer(u?.output_tokens);r.cachedTokens=integer(u?.input_tokens_details?.cached_tokens);r.reasoningTokens=integer(u?.output_tokens_details?.reasoning_tokens)
  if(r.inputTokens!==null&&r.outputTokens!==null)r.reserveFromUsageMicro=r.inputTokens*5+r.outputTokens*10
  if(terminal.incomplete_details?.reason==='max_output_tokens')r.incompleteReason='max_output_tokens'
  else if(terminal.status==='incomplete')r.incompleteReason='other'
  const items=Array.isArray(terminal.output)?terminal.output:[],calls=items.filter((x:any)=>x.type==='function_call')
  const allowed=['complete_tutor_turn','deliver_from_text','set_explanatory_language','update_student_memory','record_learning_fact']
  r.toolNames=calls.map((x:any)=>allowed.includes(x.name)?x.name:'unexpected')
  let canonical=text
  if(!canonical.trim()){const c=calls.find((x:any)=>x.name==='complete_tutor_turn');if(c){try{const a=JSON.parse(c.arguments);if(typeof a.reply==='string')canonical=a.reply}catch{}}}
  r.canonicalChars=canonical.length
  if(canonical.trim()){
   r.canonicalReadyMs=r.completeMs
   if(r.firstVisibleTextMs===null)r.firstVisibleTextMs=r.completeMs
   if(r.firstSentenceMs===null&&/[.!?…]+(?:["'»”]*)\s*$/u.test(canonical))r.firstSentenceMs=r.completeMs
  }
  if(r.servedModel!=='gpt-6.1-sol'&&!r.servedModel?.startsWith('gpt-6.1-sol-'))r.status='MODEL_MISMATCH'
  else if(r.inputTokens===null||r.outputTokens===null||r.inputTokens>COUNT||r.outputTokens>CAP||r.reserveFromUsageMicro===null||r.reserveFromUsageMicro>RESERVE)r.status='USAGE_OUTSIDE_RESERVATION'
  else if(terminal.service_tier&&terminal.service_tier!=='default')r.status='TIER_MISMATCH'
  else if(terminal.status!=='completed')r.status=terminal.status==='incomplete'?'INCOMPLETE':'PROVIDER_FAILED'
  else if(!canonical.trim()||r.toolNames.includes('unexpected')||r.toolNames.includes('deliver_from_text'))r.status='CANONICAL_NOT_COMPLETE'
  else r.status='COMPLETE'
  return r
 }catch{return r}
}
export async function POST(req:Request){
 const s=scope();if(!s)return reply({error:'generation_scope_disabled'},404)
 if(!authenticated(req))return reply({error:'access_denied'},401)
 if(req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'origin_denied'},403)
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'invalid_content_type'},415)
 const key=process.env.OPENAI_API_KEY?.trim(),lockToken=req.headers.get('x-od-claim-token')??''
 if(!key||lockToken.length<20||lockToken.length>512)return reply({error:'missing_credential'},503)
 let raw:string
 try{
  const reader=req.body?.getReader();if(!reader)throw Error('missing_body')
  const chunks:Uint8Array[]=[];let size=0
  for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;if(size>65536){await reader.cancel();throw Error('body_limit')}chunks.push(v.value)}
  raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
  if(hash(raw)!==REQUEST_SHA||hash(JSON.stringify(projectCountBody(JSON.parse(raw))))!==COUNT_SHA)return reply({error:'request_hash_mismatch'},403)
 }catch{return reply({error:'invalid_fixed_request'},400)}
 if(!scope()||req.signal.aborted||2*RESERVE>MAX_TOTAL)return reply({error:'scope_or_budget_denied'},403)
 // An atomic create, NOT a read-then-write lock. A conflict or ambiguous response never permits inference.
 // Token is the short-lived repo-scoped Actions token, never persisted or returned.
 try{
  const lock=await fetch(GITHUB,{method:'POST',headers:{Authorization:'Bearer '+lockToken,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:CLAIM,sha:s.revision}),redirect:'error',cache:'no-store',signal:AbortSignal.any([req.signal,AbortSignal.timeout(5000)])})
  if(lock.status!==201)return reply({error:'durable_claim_denied',claimStatus:lock.status,generations:0},409)
  const j=await lock.json();if(j.ref!==CLAIM||j.object?.sha!==s.revision)return reply({error:'durable_claim_unverified',generations:0},409)
 }catch{return reply({error:'durable_claim_unavailable',generations:0},409)}
 const rows:Row[]=[]
 for(let i=1;i<=2;i++){
  if(!scope()||req.signal.aborted)break
  if(i===2&&(rows[0]?.status!=='COMPLETE'||rows[0].reserveFromUsageMicro===null||rows[0].reserveFromUsageMicro+RESERVE>MAX_TOTAL))break
  rows.push(await generate(raw,key,i,req.signal))
 }
 return reply({revision:s.revision,requestSHA:REQUEST_SHA,countSHA:COUNT_SHA,claim:CLAIM,providerCount:COUNT,outputCap:CAP,maximumGenerations:2,reservedMicro:2*RESERVE,rows,generations:rows.length,status:rows.length===2&&rows.every(r=>r.status==='COMPLETE')?'MEASURED':'INCONCLUSIVE'})
}
