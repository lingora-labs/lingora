import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const BRANCH='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
const MODEL='gemini-3.8-live'
const headers={'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}
const reply=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers})
const enabled=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===BRANCH
const configured=()=>Boolean(process.env.GEMINI_API_KEY?.trim()&&process.env.LINGORA_LIVE_TRIAL_PIN)
const recent=new Map<string,number>()
function sameOrigin(req:NextRequest){
  const origin=req.headers.get('origin'),host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!origin||!host||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{const url=new URL(origin);return url.protocol==='https:'&&url.host===host}catch{return false}
}
function pinOk(s:string){
  const a=Buffer.from(s),b=Buffer.from(process.env.LINGORA_LIVE_TRIAL_PIN||'')
  return b.length>=16&&a.length===b.length&&timingSafeEqual(a,b)
}
export async function GET(){
  if(!enabled())return reply({error:'lab_disabled'},404)
  return reply({mode:configured()?'existing_lingora_pin':'single_request_google_key',model:MODEL})
}
export async function POST(req:NextRequest){
  if(!enabled())return reply({error:'lab_disabled'},404)
  if(!sameOrigin(req))return reply({error:'forbidden'},403)
  let body:{credential?:unknown;freeProject?:unknown}
  try{
    const raw=await req.text()
    if(raw.length>2048)return reply({error:'invalid_request'},400)
    body=JSON.parse(raw)
  }catch{return reply({error:'invalid_request'},400)}
  if(body.freeProject!==true||typeof body.credential!=='string'||body.credential.length>256)
    return reply({error:'free_project_confirmation_required'},400)
  let key:string
  if(configured()){
    if(!pinOk(body.credential))return reply({error:'lingora_access_denied'},401)
    key=process.env.GEMINI_API_KEY!.trim()
    // Soft per-instance limit for the configured pilot; Google project quota is authoritative.
    const client=(req.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim()
    const now=Date.now()
    for(const [k,t] of recent)if(now-t>10_000)recent.delete(k)
    if(recent.has(client))return reply({error:'retry_in_ten_seconds'},429)
    recent.set(client,now)
  }else{
    // Bring your existing free-project key for a single provisioning request.
    // No persistent storage, no logging, no key in the response or URL.
    key=body.credential.trim()
    if(!/^[A-Za-z0-9_.-]{20,200}$/.test(key)||key.startsWith('auth_tokens/'))
      return reply({error:'invalid_google_key'},400)
  }
  try{
    const now=Date.now()
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens',{
      method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},
      body:JSON.stringify({uses:1,expireTime:new Date(now+10*60_000).toISOString(),
        newSessionExpireTime:new Date(now+60_000).toISOString(),
        liveConnectConstraints:{model:'models/'+MODEL,config:{responseModalities:['AUDIO']}}}),
      cache:'no-store',signal:AbortSignal.timeout(15_000)
    })
    if(!response.ok){
      // Never forward Google's raw error body: it may contain credential metadata.
      console.warn('[eco-native-token]',JSON.stringify({providerStatus:response.status}))
      return reply({error:'google_token_rejected',providerStatus:response.status},502)
    }
    const token=await response.json() as {name?:unknown}
    if(typeof token.name!=='string'||!token.name.startsWith('auth_tokens/')||token.name.length>4096)
      return reply({error:'invalid_google_token_response'},502)
    console.info('[eco-native-token]',JSON.stringify({model:MODEL,issued:true}))
    return reply({token:token.name,model:MODEL})
  }catch{return reply({error:'google_token_unavailable'},502)}
}
