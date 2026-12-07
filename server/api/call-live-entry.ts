// One optional, billable GPT-Live demonstrator. Never part of the ordinary CALL path.
// The sideband watchdog requests termination even if the user's browser is disconnected.
// It is still a best-effort guard: the provider's project spending limit is the hard budget.
import WebSocket from 'ws'
import {waitUntil} from '@vercel/functions'
import {NextRequest,NextResponse} from 'next/server'
import {timingSafeEqual} from 'node:crypto'
import {liveMentor,liveRegion,liveVoice,naturalCallSession,NATURAL_CALL_CLIENT_CAP_MS} from '../../lib/voice/call/live-protocol'
const API='https://api.openai.com/v1/live/sessions'
const SERVER_SESSION_CAP_MS=265_000
const hits=new Map<string,number[]>()
function originOk(req:NextRequest):boolean{
  const o=req.headers.get('origin'),h=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!o||!h||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{return new URL(o).host===h}catch{return false}
}
function trialEnabled(){return process.env.VERCEL_ENV==='preview'&&
  process.env.LINGORA_GPT_LIVE_TRIAL_ENABLED==='true'&&Boolean(process.env.LINGORA_LIVE_TRIAL_PIN)}
function matchPin(provided:unknown):boolean{
  if(typeof provided!=='string'||provided.length>120)return false
  const expected=Buffer.from(process.env.LINGORA_LIVE_TRIAL_PIN||'')
  const actual=Buffer.from(provided)
  return expected.length>=16&&actual.length===expected.length&&timingSafeEqual(actual,expected)
}
function rateOk(key:string){
  const now=Date.now(),recent=(hits.get(key)||[]).filter(v=>now-v<3600_000)
  recent.push(now);hits.set(key,recent);return recent.length<=2
}
const headers={'Cache-Control':'private, no-store'}
function attachWatchdog(sessionId:string,apiKey:string):Promise<{watch:Promise<void>}>{
  return new Promise((resolve,reject)=>{
    let ready=false,finished=false
    const socket=new WebSocket('wss://api.openai.com/v1/live/sessions/'+encodeURIComponent(sessionId)+'/attach',
      {headers:{Authorization:'Bearer '+apiKey},handshakeTimeout:7000})
    const failTimer=setTimeout(()=>{
      if(ready||finished)return
      finished=true;socket.terminate();reject(new Error('watchdog_attach_timeout'))
    },8_000)
    let finish!:()=>void
    const completion=new Promise<void>(r=>{finish=r})
    const done=()=>{
      if(finished)return
      finished=true;clearTimeout(failTimer);clearTimeout(capTimer)
      try{socket.close()}catch{}
      finish()
    }
    const capTimer=setTimeout(()=>{
      if(finished)return
      if(socket.readyState===WebSocket.OPEN){
        socket.send(JSON.stringify({type:'session.close',event_id:'lingora_trial_server_cap'}))
        setTimeout(()=>done(),4_000)
      }else done()
    },SERVER_SESSION_CAP_MS)
    socket.on('open',()=>{
      if(finished)return
      ready=true;clearTimeout(failTimer);resolve({watch:completion})
    })
    socket.on('message',raw=>{
      try{
        const e=JSON.parse(String(raw)) as {type?:string}
        if(e.type==='session.closed')done()
      }catch{}
    })
    socket.on('error',()=>{if(!ready&&!finished){finished=true;clearTimeout(failTimer);clearTimeout(capTimer);reject(new Error('watchdog_attach_failed'))}else done()})
    socket.on('close',()=>{
      if(!ready&&!finished){finished=true;clearTimeout(failTimer);clearTimeout(capTimer);reject(new Error('watchdog_closed_early'))}
      else done()
    })
  })
}
export async function GET():Promise<Response>{
  const enabled=trialEnabled()
  return NextResponse.json({
    enabled,model:'gpt-live-1.1',maxRecommendedSeconds:NATURAL_CALL_CLIENT_CAP_MS/1000,
    maxServerSessionSeconds:SERVER_SESSION_CAP_MS/1000,
    billedPerActiveMinuteUSD:0.05,backendChargedSeparately:true,
    voices:{
      'es-MX':{sarah:enabled,nick:false,alex:false},
      'es-ES':{sarah:false,nick:false,alex:false},
    },
  },{headers})
}
export async function POST(req:NextRequest):Promise<Response>{
  if(!trialEnabled())return NextResponse.json({error:'live_trial_disabled'},{status:503,headers})
  if(!originOk(req))return NextResponse.json({error:'forbidden'},{status:403,headers})
  const apiKey=process.env.OPENAI_API_KEY
  if(!apiKey)return NextResponse.json({error:'not_configured'},{status:503,headers})
  const client=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim()
  let body:{sdp?:unknown;mentor?:unknown;region?:unknown;acknowledgeBilling?:unknown;accessCode?:unknown}
  try{body=await req.json()}catch{return NextResponse.json({error:'bad_request'},{status:400,headers})}
  if(!matchPin(body.accessCode))return NextResponse.json({error:'trial_access_denied'},{status:401,headers})
  if(!rateOk(client))return NextResponse.json({error:'trial_rate_limited'},{status:429,headers})
  if(body.acknowledgeBilling!==true||typeof body.sdp!=='string'||body.sdp.length<100||body.sdp.length>80_000)
    return NextResponse.json({error:'confirmation_or_sdp_missing'},{status:400,headers})
  const mentor=liveMentor(body.mentor),region=liveRegion(body.region)
  // Limit this first proof of quality to Sarah in Mexico Spanish; no false Spain-native claim.
  if(mentor!=='sarah'||region!=='es-MX')
    return NextResponse.json({error:'only_sarah_mexico_trial_ready'},{status:409,headers})
  const voice=liveVoice(mentor,region,process.env)
  if(!voice)return NextResponse.json({error:'native_voice_not_ready'},{status:409,headers})
  try{
    const response=await fetch(API,{
      method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({session:naturalCallSession(mentor,region,voice),
        transport:{type:'webrtc',sdp:body.sdp}}),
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
    const guard=await attachWatchdog(result.session.id,apiKey)
    waitUntil(guard.watch)
    return NextResponse.json({
      sessionId:result.session.id,sdp:result.transport.sdp,
      model:'gpt-live-1.1',mentor,region,voiceKind:typeof voice==='string'?'regional_builtin':'approved_custom',
      billed:true,recommendedEndAfterMs:NATURAL_CALL_CLIENT_CAP_MS,
      serverWatchdogSeconds:SERVER_SESSION_CAP_MS/1000,
    },{headers})
  }catch(err){
    console.warn('[lingora-live-watchdog]',err instanceof Error?err.message:'unknown_error')
    return NextResponse.json({error:'live_guard_unavailable'},{status:503,headers})
  }
}
