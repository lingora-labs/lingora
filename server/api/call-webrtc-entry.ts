// Single connection, short-lived bearer only. The backend Tutor key never reaches the browser.
import { NextRequest,NextResponse } from 'next/server'
import { realtimeCallSessionConfig,normalizeSpanishAccent } from '../../lib/voice/call/realtime-protocol'
const SECRET_URL='https://api.openai.com/v1/realtime/client_secrets'
const hits=new Map<string,number[]>()
function sameOrigin(req:NextRequest):boolean{
 const o=req.headers.get('origin'),h=req.headers.get('x-forwarded-host')||req.headers.get('host')
 if(!o||!h||req.headers.get('sec-fetch-site')==='cross-site')return false
 try{return new URL(o).host===h}catch{return false}
}
function allowed(ip:string):boolean{
 const now=Date.now(),times=(hits.get(ip)||[]).filter(t=>now-t<60000)
 times.push(now);hits.set(ip,times);return times.length<=6
}
export async function POST(req:NextRequest):Promise<Response>{
 const headers={'Cache-Control':'no-store'}
 if(!sameOrigin(req))return NextResponse.json({error:'call_forbidden'},{status:403,headers})
 const key=process.env.OPENAI_API_KEY
 if(!key)return NextResponse.json({error:'call_unavailable'},{status:503,headers})
 if(!allowed((req.headers.get('x-forwarded-for')||'local').split(',')[0].trim()))
   return NextResponse.json({error:'call_rate_limited'},{status:429,headers})
 let b:{mentor?:unknown;language?:unknown;voiceRegion?:unknown}={}
 try{b=await req.json()}catch{return NextResponse.json({error:'invalid_request'},{status:400,headers})}
 const mentor=String(b.mentor||'sarah').toLowerCase()
 if(!['sarah','alex','nick'].includes(mentor))return NextResponse.json({error:'invalid_mentor'},{status:400,headers})
 const lang=typeof b.language==='string'&&/^[a-z]{2}(-[A-Za-z]{2})?$/.test(b.language)?b.language.slice(0,2):undefined
 try{
   const r=await fetch(SECRET_URL,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
     body:JSON.stringify({expires_after:{anchor:'created_at',seconds:60},session:realtimeCallSessionConfig(mentor,lang,normalizeSpanishAccent(b.voiceRegion))}),signal:AbortSignal.timeout(12000)})
   if(!r.ok){console.warn('[call-rt-session]',JSON.stringify({status:r.status}));return NextResponse.json({error:'call_unavailable'},{status:502,headers})}
   const j=await r.json() as {value?:unknown}
   if(typeof j.value!=='string')return NextResponse.json({error:'call_unavailable'},{status:502,headers})
   return NextResponse.json({token:j.value,model:'gpt-realtime-2.1',voiceRegion:normalizeSpanishAccent(b.voiceRegion),nativeVoiceCertified:false,expiresInSeconds:60},{headers})
 }catch{return NextResponse.json({error:'call_unavailable'},{status:502,headers})}
}
