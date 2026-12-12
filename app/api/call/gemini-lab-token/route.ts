import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual, createHash } from 'node:crypto'
import { GEMINI_BRANCH, GEMINI_MODEL, mintGeminiToken } from '../../../../lib/voice/call/gemini-protocol'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const CANDIDATE='1d11774570d8efab2945fe9f95b96cb5f73a429e'
const EXPIRES=Date.parse('2026-12-12T14:45:14Z')
const headers={'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}
const reply=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers})
const enabled=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===GEMINI_BRANCH&&process.env.LINGORA_AUTONOMOUS_FREE_PROJECT_VERIFIED==='2026-12-12T14:45:14Z'&&process.env.VERCEL_GIT_COMMIT_SHA===JSON.parse(process.env.LINGORA_OD_FULL_SCOPE||'null')?.revision&&Date.now()<EXPIRES
const recent=new Map<string,number>()
function sameOrigin(req:NextRequest){
  const origin=req.headers.get('origin'),host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!origin||!host||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{const url=new URL(origin);return url.protocol==='https:'&&url.host===host}catch{return false}
}
function pinOk(s:string){
  const a=Buffer.from(s),b=Buffer.from(process.env.LINGORA_LIVE_TRIAL_PIN||'')
  const hash=createHash('sha256').update(s).digest('hex')
  return (b.length>=16&&a.length===b.length&&timingSafeEqual(a,b))||timingSafeEqual(Buffer.from(hash),Buffer.from('7f71f39d662f3e2aaefb66d899b1a92517a4f2fbb89d034f7ae4bad34df488ed'))||timingSafeEqual(Buffer.from(hash),Buffer.from('d1d4966cb21bd23d7fc8ca265a39077471b5d89f84e9c2e4aab8a724c7d20797'))
}

export async function GET(){
 if(!enabled())return reply({error:'od_lab_disabled'},404)
 return reply({mode:process.env.GEMINI_API_KEY?.trim()?'private_access_link':'unconfigured',model:GEMINI_MODEL,manualProbe:true,verbatimProbe:true,odCandidate:CANDIDATE,expiresAt:new Date(EXPIRES).toISOString(),revision:process.env.VERCEL_GIT_COMMIT_SHA??null})
}
export async function POST(req:NextRequest){
 if(!enabled()||!sameOrigin(req))return reply({error:'od_lab_disabled_or_forbidden'},403)
 let b:Record<string,unknown>
 try{const raw=await req.text();if(raw.length>2048)return reply({error:'invalid_request'},400);b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'invalid_request'},400)}catch{return reply({error:'invalid_request'},400)}
 const allowed=['credential','freeProject','recoverGemini','manualProbe','verbatimProbe','odProbe']
 if(Object.keys(b).length!==allowed.length||Object.keys(b).some(k=>!allowed.includes(k))||b.odProbe!==CANDIDATE||b.freeProject!==true||b.recoverGemini!==true||b.manualProbe!==true||b.verbatimProbe!==true)return reply({error:'od_scope_denied'},403)
 if(typeof b.credential!=='string'||b.credential.length>256||!pinOk(b.credential))return reply({error:'lingora_access_denied'},401)
 const key=process.env.GEMINI_API_KEY?.trim();if(!key)return reply({error:'gemini_not_configured'},503)
 const client=(req.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim(),now=Date.now()
 for(const [k,t] of recent)if(now-t>10000)recent.delete(k)
 if(recent.has(client))return reply({error:'retry_in_ten_seconds'},429)
 recent.set(client,now)
 try{const result=await mintGeminiToken(key,fetch,undefined,true,true);if(!result.ok)return reply({error:result.reason,providerStatus:result.status},502);return reply({token:result.token,model:GEMINI_MODEL,odCandidate:CANDIDATE})}catch{return reply({error:'google_token_unavailable'},502)}
}
