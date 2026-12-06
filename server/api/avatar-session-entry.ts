// Simli Free Trial — optional video-only overlay, never an LLM/TTS/STT or replacement for CALL.
import { NextRequest,NextResponse } from 'next/server'

const SESSION_SECONDS=255 // 4 minutes max/session; Simli Free gives 50 min/month shared between mentors.
const FACE_KEYS:{[mentor:string]:string}={
  sarah:'SIMLI_FACE_SARAH',
  nick:'SIMLI_FACE_NICK',
  alex:'SIMLI_FACE_ALEX',
}
const hits=new Map<string,number[]>()
function originOk(req:NextRequest):boolean{
  const origin=req.headers.get('origin'),host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!origin||!host||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{return new URL(origin).host===host}catch{return false}
}
function allow(ip:string):boolean{
  const now=Date.now(),seen=(hits.get(ip)||[]).filter(t=>now-t<60_000)
  seen.push(now);hits.set(ip,seen);return seen.length<=4
}
export async function POST(req:NextRequest):Promise<Response>{
  const headers={'Cache-Control':'private, no-store'}
  if(!originOk(req))return NextResponse.json({error:'forbidden'},{status:403,headers})
  if(!allow((req.headers.get('x-forwarded-for')||'local').split(',')[0].trim()))
    return NextResponse.json({error:'rate_limited'},{status:429,headers})
  let b:{mentor?:unknown;consent?:unknown}={}
  try{b=await req.json()}catch{return NextResponse.json({error:'invalid_request'},{status:400,headers})}
  const mentor=typeof b.mentor==='string'?b.mentor.toLowerCase():''
  if(!(mentor in FACE_KEYS)||b.consent!==true)
    return NextResponse.json({error:'invalid_request'},{status:400,headers})
  // Opt-in only. Free plan accepts template faces; never auto-upload LINGORA's characters.
  const key=process.env.SIMLI_API_KEY
  const faceId=process.env[FACE_KEYS[mentor]]
  if(!key||!faceId||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(faceId))
    return NextResponse.json({error:'avatar_not_configured'},{status:503,headers})
  try{
    const result=await fetch('https://api.simli.ai/compose/token',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-simli-api-key':key},
      body:JSON.stringify({
        faceId,handleSilence:false,maxSessionLength:SESSION_SECONDS,maxIdleTime:65,
        streaming_width:768,streaming_height:768,
      }),
      signal:AbortSignal.timeout(10_000),
    })
    if(!result.ok){
      // Never log the API key, face, provider response text, or client speech.
      console.warn('[avatar-trial] session refused',JSON.stringify({status:result.status}))
      return NextResponse.json({error:result.status===429?'avatar_limit':'avatar_unavailable'},{status:503,headers})
    }
    const token=await result.json() as {session_token?:unknown}
    if(typeof token.session_token!=='string'||!token.session_token)
      return NextResponse.json({error:'avatar_unavailable'},{status:502,headers})
    return NextResponse.json({session_token:token.session_token,maxSeconds:SESSION_SECONDS,mentor},{headers})
  }catch{
    return NextResponse.json({error:'avatar_unavailable'},{status:503,headers})
  }
}
