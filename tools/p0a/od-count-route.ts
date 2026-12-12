// REVIEW DRAFT ONLY. To deploy after DAE approval, copy this file and the projection
// into app/api/call/od-sol-count/route.ts and od-count-projection.ts. No generation path.
import {createHash,timingSafeEqual} from 'node:crypto'
import {projectCountBody} from './od-count-projection'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=30
const BRANCH='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
const URL='https://api.openai.com/v1/responses/input_tokens'
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
const reply=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}})
function scope(){
 try{
  const s=JSON.parse(process.env.LINGORA_OD_COUNT_SCOPE??'null')
  if(!s||Object.keys(s).sort().join(',')!=='countSHA,expires,notBefore,requestSHA,revision')return null
  const now=Date.now(),start=Date.parse(s.notBefore),end=Date.parse(s.expires)
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!==BRANCH||!s.revision||!(/^[a-f0-9]{40}$/).test(s.revision)||process.env.VERCEL_GIT_COMMIT_SHA!==s.revision||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>1800000||now<start||now>=end||!(/^[a-f0-9]{64}$/).test(s.requestSHA)||!(/^[a-f0-9]{64}$/).test(s.countSHA))return null
  return s as {revision:string;requestSHA:string;countSHA:string;notBefore:string;expires:string}
 }catch{return null}
}
function authenticated(req:Request){
 const expected=process.env.LINGORA_LIVE_TRIAL_PIN??'',actual=req.headers.get('x-lingora-pin')??''
 return expected.length>=16&&actual.length<=256&&timingSafeEqual(Buffer.from(digest(expected)),Buffer.from(digest(actual)))
}
export async function POST(req:Request){
 const s=scope()
 if(!s)return reply({error:'count_scope_disabled'},404)
 if(!authenticated(req))return reply({error:'access_denied'},401)
 // Preview request is CI server-to-server, never browser session authentication.
 if(req.headers.get('origin')&&req.headers.get('origin')!==new globalThis.URL(req.url).origin)return reply({error:'origin_denied'},403)
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'invalid_content_type'},415)
 const key=process.env.OPENAI_API_KEY?.trim()
 if(!key)return reply({error:'count_key_unavailable'},503)
 let raw:string,body:Record<string,unknown>,count:Record<string,unknown>,countRaw:string
 try{
  const reader=req.body?.getReader();if(!reader)throw Error('missing_body')
  const chunks:Uint8Array[]=[];let size=0
  for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;if(size>65536){await reader.cancel();throw Error('body_limit')}chunks.push(v.value)}
  raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
  if(digest(raw)!==s.requestSHA)return reply({error:'request_hash_mismatch'},403)
  body=JSON.parse(raw)
  count=projectCountBody(body);countRaw=JSON.stringify(count)
  if(digest(countRaw)!==s.countSHA)return reply({error:'count_hash_mismatch'},403)
 }catch{return reply({error:'invalid_fixed_request'},400)}
 if(!scope()||req.signal.aborted)return reply({error:'scope_expired_or_aborted'},403)
 try{
  const res=await fetch(URL,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:countRaw,cache:'no-store',redirect:'error',signal:AbortSignal.any([req.signal,AbortSignal.timeout(20000)])})
  if(!res.ok)return reply({error:'provider_count_rejected',providerStatus:res.status},502)
  const result=await res.json()
  if(result?.object!=='response.input_tokens'||!Number.isSafeInteger(result.input_tokens)||result.input_tokens<1||result.input_tokens>272000)return reply({error:'invalid_provider_count'},502)
  const reserveMicro=result.input_tokens*5+2048*10
  return reply({source:'provider_count_projection',model:body.model,revision:s.revision,requestSHA:s.requestSHA,countSHA:s.countSHA,inputTokens:result.input_tokens,outputCap:2048,reserveMicro,twoGenerationReserveMicro:2*reserveMicro,withinProposedTwoGenerationBudget:2*reserveMicro<=100000,providerRequestId:res.headers.get('x-request-id')??null,expires:s.expires})
 }catch{return reply({error:'provider_count_unavailable'},502)}
}
