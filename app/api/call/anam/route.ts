import {NextRequest,NextResponse} from 'next/server'
import {timingSafeEqual} from 'node:crypto'
export const runtime='nodejs'
const headers={'Cache-Control':'private, no-store'}
const hits=new Map<string,number>()
export async function POST(req:NextRequest){
  const host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  try{if(!host||new URL(req.headers.get('origin')||'').host!==host||req.headers.get('sec-fetch-site')==='cross-site')throw Error()}catch{return NextResponse.json({error:'forbidden'},{status:403,headers})}
  const key=process.env.ANAM_API_KEY,avatarId=process.env.ANAM_SARAH_AVATAR_ID,pin=process.env.LINGORA_LIVE_TRIAL_PIN
  if(process.env.LINGORA_ANAM_ENABLED!=='1'||!key||!avatarId||!pin)return NextResponse.json({error:'avatar_not_configured'},{status:503,headers})
  let b:{accessCode?:unknown;consent?:unknown}
  try{b=await req.json()}catch{return NextResponse.json({error:'invalid_request'},{status:400,headers})}
  const provided=Buffer.from(typeof b.accessCode==='string'?b.accessCode:'')
  const expected=Buffer.from(pin)
  if(b.consent!==true||provided.length!==expected.length||!timingSafeEqual(provided,expected))return NextResponse.json({error:'forbidden'},{status:403,headers})
  const ip=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim(),now=Date.now()
  for(const [k,t] of hits)if(now-t>60_000)hits.delete(k)
  if(hits.has(ip))return NextResponse.json({error:'rate_limited'},{status:429,headers})
  hits.set(ip,now)
  try{
    const response=await fetch('https://api.anam.ai/v1/auth/session-token',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({maxSessions:1,personaConfig:{avatarId,avatarModel:"cara-4",enableAudioPassthrough:true,maxSessionLengthSeconds:180}}),signal:AbortSignal.timeout(10000)})
    if(!response.ok)return NextResponse.json({error:'avatar_unavailable'},{status:503,headers})
    const data=await response.json() as {sessionToken?:unknown}
    if(typeof data.sessionToken!=='string'||!data.sessionToken)return NextResponse.json({error:'avatar_unavailable'},{status:502,headers})
    return NextResponse.json({sessionToken:data.sessionToken,maxSeconds:170},{headers})
  }catch{return NextResponse.json({error:'avatar_unavailable'},{status:503,headers})}
}

