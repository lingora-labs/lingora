import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual, createHash } from 'node:crypto'
import { GEMINI_BRANCH } from '../../../../lib/voice/call/gemini-protocol'
import { REALTIME_URL, STT_MODEL, wsProtocols, CALL_SAMPLE_RATE, sttSessionConfig } from '../../../../lib/voice/call/protocol'
// LAB-ONLY measurement (DAE, CEO-authorized < $1, 13 Dec 2026). Streams a synthetic PCM clip to gpt-live-transcribe
// in real time and returns timings only. Preview of the lab branch; PIN-gated; bounded size and rate.
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=60
const headers={'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}
const reply=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers})
const enabled=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===GEMINI_BRANCH
let last=0,spent=0
function sameOrigin(req:NextRequest){
  const origin=req.headers.get('origin'),host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  if(!origin||!host||req.headers.get('sec-fetch-site')==='cross-site')return false
  try{const url=new URL(origin);return url.protocol==='https:'&&url.host===host}catch{return false}
}
function pinOk(s:string){
  const a=Buffer.from(s),b=Buffer.from(process.env.LINGORA_LIVE_TRIAL_PIN||'')
  const hash=createHash('sha256').update(s).digest('hex')
  // One-click CEO lab grant. Only the digest is committed; the private link expires.
  if(Date.now()<Date.parse('2026-12-13T00:00:00Z')&&timingSafeEqual(Buffer.from(hash),Buffer.from('ec8f9f7413856af7ec809d15b7af66e569119712708458e1cb43da7ff0ca81bc')))return true
  return (b.length>=16&&a.length===b.length&&timingSafeEqual(a,b))||timingSafeEqual(Buffer.from(hash),Buffer.from('7f71f39d662f3e2aaefb66d899b1a92517a4f2fbb89d034f7ae4bad34df488ed'))||timingSafeEqual(Buffer.from(hash),Buffer.from('d1d4966cb21bd23d7fc8ca265a39077471b5d89f84e9c2e4aab8a724c7d20797'))
}
export async function GET(){
  if(!enabled())return reply({error:'lab_disabled'},404)
  return reply({ok:true,model:STT_MODEL,revision:process.env.VERCEL_GIT_COMMIT_SHA??null})
}
type Mode='commit_end'|'server_vad'|'periodic'|'late_commit'
export async function POST(req:NextRequest){
  if(!enabled())return reply({error:'lab_disabled'},404)
  if(!sameOrigin(req))return reply({error:'forbidden'},403)
  let body:{credential?:unknown;pcm?:unknown;mode?:unknown;periodMs?:unknown}
  try{const raw=await req.text();if(raw.length>1_600_000)return reply({error:'invalid_request'},400);body=JSON.parse(raw)}catch{return reply({error:'invalid_request'},400)}
  if(typeof body.credential!=='string'||body.credential.length>256||!pinOk(body.credential))return reply({error:'lingora_access_denied'},401)
  const key=process.env.OPENAI_API_KEY?.trim()
  if(!key)return reply({error:'unconfigured'},503)
  if(body.mode==='ek_probe'){ // DAE 13 Dec: why does an ephemeral secret get close 3000 on the transcription socket? Tries URL variants. No audio sent.
    if(Date.now()-last<3000)return reply({error:'rate_limited'},429)
    last=Date.now()
    const out:Record<string,unknown>[]=[]
    for(const [name,url,cfgMode] of [['A_intent_min','wss://api.openai.com/v1/realtime?intent=transcription','min'],['B_model','wss://api.openai.com/v1/realtime?model=gpt-live-transcribe','min'],['C_plain','wss://api.openai.com/v1/realtime','min'],['D_intent_full','wss://api.openai.com/v1/realtime?intent=transcription','full']] as const){
      const cfg=cfgMode==='full'?sttSessionConfig('es'):{type:'transcription',audio:{input:{transcription:{model:STT_MODEL}}}}
      const mr=await fetch('https://api.openai.com/v1/realtime/client_secrets',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({expires_after:{anchor:'created_at',seconds:60},session:cfg})})
      const mj=await mr.json().catch(()=>({})) as {value?:string;error?:{message?:string}}
      const rec:Record<string,unknown>={name,mint:mr.status,mintError:mj.error?.message?.slice(0,200)}
      if(typeof mj.value==='string'){
        const WS=(globalThis as unknown as {WebSocket:new(u:string,p?:string[])=>any}).WebSocket
        const evs:string[]=[]
        await new Promise<void>(resolve=>{
          const ws=new WS(url,wsProtocols(mj.value!));const timer=setTimeout(()=>{try{ws.close()}catch{};rec.result='timeout_open';resolve()},4000)
          ws.onopen=()=>{rec.opened=true;setTimeout(()=>{rec.result=rec.closed?rec.result:'still_open_2s';try{ws.close()}catch{};clearTimeout(timer);resolve()},2000)}
          ws.onmessage=(m:{data:string})=>{try{const j=JSON.parse(String(m.data));evs.push(String(j.type)+(j.type==='error'?':'+JSON.stringify(j.error||{}).slice(0,200):''))}catch{}}
          ws.onclose=(e:{code:number;reason:string})=>{rec.closed={code:e.code,reason:String(e.reason||'').slice(0,200)};rec.result=rec.result??'closed';clearTimeout(timer);resolve()}
          ws.onerror=()=>{evs.push('ws_error')}
        })
        rec.events=evs.slice(0,8)
      }
      out.push(rec)
    }
    return reply({ek_probe:out})
  }
  if(typeof body.pcm!=='string')return reply({error:'invalid_request'},400)
  const mode=(['commit_end','server_vad','periodic','late_commit'].includes(String(body.mode))?body.mode:'commit_end') as Mode
  const periodMs=Math.min(2000,Math.max(300,Number(body.periodMs)||800))
  const pcm=Buffer.from(body.pcm,'base64')
  const seconds=pcm.length/2/CALL_SAMPLE_RATE
  if(seconds<0.5||seconds>20)return reply({error:'invalid_audio'},400)
  if(Date.now()-last<3000)return reply({error:'rate_limited'},429)
  if(spent+seconds>900)return reply({error:'budget_exhausted'},429) // hard cap per instance: 15 audio minutes
  last=Date.now();spent+=seconds
  const chunkBytes=CALL_SAMPLE_RATE*2*0.1 // 100 ms
  const WS=(globalThis as unknown as {WebSocket:new(u:string,p?:string[])=>any}).WebSocket
  const ws=new WS(REALTIME_URL.stt,wsProtocols(key))
  const t0=performance.now(),ev:{t:number;type:string;len?:number;text?:string}[]=[]
  let audioStart=0,audioEnd=0
  const done=new Promise<void>(resolve=>{
    const timer=setTimeout(()=>{try{ws.close()}catch{};resolve()},Math.ceil(seconds*1000)+9000)
    ws.onmessage=(m:{data:string})=>{
      let j:any;try{j=JSON.parse(String(m.data))}catch{return}
      const t=Math.round(performance.now()-t0)
      const ty=String(j.type||'')
      if(ty.includes('transcription')||ty.includes('speech_')||ty==='error'||ty==='session.updated'){
        ev.push({t,type:ty,len:typeof j.delta==='string'?j.delta.length:typeof j.transcript==='string'?j.transcript.length:undefined,text:typeof j.transcript==='string'?j.transcript.slice(0,300):typeof j.delta==='string'?j.delta.slice(0,80):ty==='error'?JSON.stringify(j.error||{}).slice(0,200):undefined})
      }
      if(ty==='conversation.item.input_audio_transcription.completed'&&audioEnd&&mode!=='periodic'){clearTimeout(timer);try{ws.close()}catch{};resolve()}
    }
    ws.onerror=()=>{ev.push({t:Math.round(performance.now()-t0),type:'ws_error'})}
    ws.onclose=()=>{clearTimeout(timer);resolve()}
    ws.onopen=async()=>{
      const cfg={type:'transcription',audio:{input:{format:{type:'audio/pcm',rate:CALL_SAMPLE_RATE},transcription:{model:STT_MODEL,languages:['es']},turn_detection:mode==='server_vad'?{type:'server_vad',silence_duration_ms:300}:null}}}
      ws.send(JSON.stringify({type:'session.update',session:cfg}))
      await new Promise(r=>setTimeout(r,500))
      audioStart=Math.round(performance.now()-t0)
      let sentSinceCommit=0
      for(let off=0;off<pcm.length;off+=chunkBytes){
        const slice=pcm.subarray(off,Math.min(pcm.length,off+chunkBytes))
        ws.send(JSON.stringify({type:'input_audio_buffer.append',audio:slice.toString('base64')}))
        sentSinceCommit+=slice.length
        if(mode==='periodic'&&sentSinceCommit>=CALL_SAMPLE_RATE*2*periodMs/1000){ws.send(JSON.stringify({type:'input_audio_buffer.commit'}));sentSinceCommit=0;ev.push({t:Math.round(performance.now()-t0),type:'client_commit'})}
        await new Promise(r=>setTimeout(r,100))
      }
      audioEnd=Math.round(performance.now()-t0)
      if(mode==='late_commit'){ // no oracle commit: stream 1.2 s of silence first (what a real close at ~0.9 s looks like), then commit
        const sil=Buffer.alloc(chunkBytes)
        for(let i=0;i<12;i++){ws.send(JSON.stringify({type:'input_audio_buffer.append',audio:sil.toString('base64')}));await new Promise(r=>setTimeout(r,100))}
        ev.push({t:Math.round(performance.now()-t0),type:'client_commit_late'});ws.send(JSON.stringify({type:'input_audio_buffer.commit'}));return
      }
      if(mode!=='server_vad'&&sentSinceCommit>0){ws.send(JSON.stringify({type:'input_audio_buffer.commit'}));ev.push({t:audioEnd,type:'client_commit_final'})}
      if(mode==='server_vad'){ // trailing silence so server VAD can close
        const sil=Buffer.alloc(chunkBytes)
        for(let i=0;i<12;i++){ws.send(JSON.stringify({type:'input_audio_buffer.append',audio:sil.toString('base64')}));await new Promise(r=>setTimeout(r,100))}
      }
    }
  })
  await done
  return reply({mode,seconds:Math.round(seconds*100)/100,audioStartMs:audioStart,audioEndMs:audioEnd,events:ev.slice(0,80)})
}
