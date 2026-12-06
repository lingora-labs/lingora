// Experimental GPT-Live WebRTC adapter. Disabled by default; always billed if enabled.
// Never replaces the established CALL until DAE signs off on sideband, QA and cost controls.
import {NextRequest,NextResponse} from 'next/server'
import {liveMentor,liveRegion,liveVoice,naturalCallSession,NATURAL_CALL_CLIENT_CAP_MS} from '../../lib/voice/call/live-protocol'
const API='https://api.openai.com/v1/live/sessions'
const hits=new Map<string,number[]>()
function originOk(req:NextRequest):boolean{
  const o=req.headers.get('origin'),h=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!o||!h||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{return new URL(o).host===h}catch{return false}
}
function trialEnabled(){return process.env.VERCEL_ENV==='preview'&&process.env.LINGORA_GPT_LIVE_TRIAL_ENABLED==='true'}
function rateOk(key:string){
  const now=Date.now(),recent=(hits.get(key)||[]).filter(v=>now-v<60000)
  recent.push(now);hits.set(key,recent);return recent.length<=2
}
const headers={'Cache-Control':'no-store'}
export async function GET():Promise<Response>{
  return NextResponse.json({
    enabled:trialEnabled(),
    model:'gpt-live-1.1',
    maxRecommendedSeconds:NATURAL_CALL_CLIENT_CAP_MS/1000,
    billedPerActiveMinuteUSD:0.05,
    backendChargedSeparately:true,
    voices:{
      'es-MX':{sarah:trialEnabled(),nick:trialEnabled(),alex:trialEnabled()&&Boolean(process.env.LINGORA_VOICE_MX_ALEX_ID)},
      'es-ES':{sarah:trialEnabled()&&Boolean(process.env.LINGORA_VOICE_ES_SARAH_ID),
        nick:trialEnabled()&&Boolean(process.env.LINGORA_VOICE_ES_NICK_ID),
        alex:trialEnabled()&&Boolean(process.env.LINGORA_VOICE_ES_ALEX_ID)},
    },
  },{headers})
}
export async function POST(req:NextRequest):Promise<Response>{
  if(!trialEnabled())return NextResponse.json({error:'live_trial_disabled'},{status:503,headers})
  if(!originOk(req))return NextResponse.json({error:'forbidden'},{status:403,headers})
  const key=process.env.OPENAI_API_KEY
  if(!key)return NextResponse.json({error:'not_configured'},{status:503,headers})
  const client=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim()
  if(!rateOk(client))return NextResponse.json({error:'rate_limited'},{status:429,headers})
  let body:{sdp?:unknown;mentor?:unknown;region?:unknown;acknowledgeBilling?:unknown}
  try{body=await req.json()}catch{return NextResponse.json({error:'bad_request'},{status:400,headers})}
  if(body.acknowledgeBilling!==true||typeof body.sdp!=='string'||body.sdp.length<100||body.sdp.length>80_000)
    return NextResponse.json({error:'confirmation_or_sdp_missing'},{status:400,headers})
  const mentor=liveMentor(body.mentor),region=liveRegion(body.region)
  if(!mentor)return NextResponse.json({error:'invalid_tutor'},{status:400,headers})
  const voice=liveVoice(mentor,region,process.env)
  if(!voice)return NextResponse.json({error:'native_voice_not_ready'},{status:409,headers})
  try{
    const response=await fetch(API,{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({
        session:naturalCallSession(mentor,region,voice),
        transport:{type:'webrtc',sdp:body.sdp},
      }),
      signal:AbortSignal.timeout(16_000),
    })
    if(!response.ok){
      console.warn('[lingora-live-create]',JSON.stringify({status:response.status}))
      return NextResponse.json({error:response.status===403?'live_access_restricted':'live_provider_failed'},
        {status:502,headers})
    }
    const result=await response.json() as {session?:{id?:unknown};transport?:{type?:unknown;sdp?:unknown}}
    if(typeof result.session?.id!=='string'||result.transport?.type!=='webrtc'||
       typeof result.transport.sdp!=='string'||!result.transport.sdp)
      return NextResponse.json({error:'invalid_live_handshake'},{status:502,headers})
    return NextResponse.json({
      sessionId:result.session.id,sdp:result.transport.sdp,
      model:'gpt-live-1.1',mentor,region,voiceKind:typeof voice==='string'?'regional_builtin':'approved_custom',
      billed:true,recommendedEndAfterMs:NATURAL_CALL_CLIENT_CAP_MS,
    },{headers})
  }catch{return NextResponse.json({error:'live_provider_unavailable'},{status:502,headers})}
}
