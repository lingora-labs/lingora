import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual, createHash } from 'node:crypto'
import { sttSessionConfig } from '../../../../lib/voice/call/protocol'
import { openSarahGpu } from '../../../../lib/voice/call/sarah-gpu'
import { GEMINI_BRANCH, GEMINI_MODEL, mintGeminiToken } from '../../../../lib/voice/call/gemini-protocol'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const BRANCH=GEMINI_BRANCH
const MODEL=GEMINI_MODEL
const headers={'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer'}
const reply=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers})
const enabled=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===BRANCH
const configured=()=>Boolean(process.env.GEMINI_API_KEY?.trim())
const recent=new Map<string,number>()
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
  return reply({mode:configured()?'private_access_link':'unconfigured',model:MODEL,verbatimProbe:true,manualProbe:true,revision:process.env.VERCEL_GIT_COMMIT_SHA??null})
}
// Short-lived OpenAI client secret for the transcription socket. The browser never sees the API key.
async function mintEarSecret():Promise<string|null>{
  const key=process.env.OPENAI_API_KEY?.trim()
  if(!key)return null
  try{
    const r=await fetch('https://api.openai.com/v1/realtime/client_secrets',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
      body:JSON.stringify({expires_after:{anchor:'created_at',seconds:60},session:sttSessionConfig('es')}),signal:AbortSignal.timeout(4000)})
    if(!r.ok)return null
    const j=await r.json() as {value?:unknown}
    return typeof j.value==='string'&&j.value.startsWith('ek_')?j.value:null
  }catch{return null}
}
export async function POST(req:NextRequest){
  if(!enabled())return reply({error:'lab_disabled'},404)
  if(!sameOrigin(req))return reply({error:'forbidden'},403)
  let body:{credential?:unknown;freeProject?:unknown;recoverGpu?:unknown;recoverGemini?:unknown;verbatimProbe?:unknown;manualProbe?:unknown;resumeHandle?:unknown;ear?:unknown;metrics?:unknown;turns?:unknown}
  try{
    const raw=await req.text()
    if(raw.length>32768)return reply({error:'invalid_request'},400)
    body=JSON.parse(raw)
    if(raw.length>2048&&!body.metrics)return reply({error:'invalid_request'},400)
  }catch{return reply({error:'invalid_request'},400)}
  // Private, bounded client telemetry: no transcript, audio, token or arbitrary string in logs.
  if(body.metrics&&typeof body.metrics==='object'&&!Array.isArray(body.metrics)){
    if(typeof body.credential!=='string'||body.credential.length>256||!pinOk(body.credential))return reply({error:'lingora_access_denied'},401)
    const metrics:Record<string,number>={}
    for(const k of ['earSentMs','earPrefetchStarted','earPrefetchAdopted','earPrefetchAborted','earPrefetchDiscarded','micChunks','micSamples','solCalls','solResults','audioChunks','discardedAudio','nativeInterruptions','frames','blocks','idleBlocks','underruns','maxFrameGapMs','maxGpuBlockMs','interruptions','sessionMs','lateFrames','audioChunksPlayed','maxGpuDelayMs','videoResets','voicedChunks','maxCaptureGapMs','activityStarts','activityEnds','activityCutoffs','maxEndToSolMs','maxSolMs','maxGeminiAfterSolMs','maxEndToNativeAudioMs','timedAudioTurns','timedInputTurns','geminiPromptTokens','geminiResponseTokens','geminiTotalTokens','maxPlaybackLeadMs','videoFailures','audioQueueLimits','audioOverflows','protocolErrorCode','acousticObserved','acousticInconclusive','acousticNotRequested','acousticUnavailable','expiredVideoBlocks','staleVideoBlocks','idleDropped','speechFrames','idleFrames','videoFrozenMs','pairedAudioBlocks','audioOnlyBlocks','audioSamplesScheduled','maxDecodeMs','maxPacketBytes','maxPairWaitMs','maxEndToPlaybackMs','acousticProviderObserved','acousticProviderInconclusive','acousticProviderOther','acousticMalformed','gpuReconnects','gpuReconnectFailures','gpuSentBlocks','maxGpuBufferedBytes','maxIdleArrivalGapMs','firstSpeechBlockMs','maxPendingAudioMs','maxScheduledAheadMs','traceDropped','geminiReconnects','geminiReconnectFailures','geminiResumptions','geminiFreshConnections','geminiCloseCode','geminiDroppedCaptureChunks','geminiGoAway','maxSpeechPresentationLagMs','speechFramesOver80ms','speechFramesScheduled','speechFramesDropped','maxAudioClockOffsetMs','maxBlockDurationMismatchMs','transportBytes','minJpegQuality','minVideoPx','acks','lookaheadBlocks','neutralDraws','neutralHoldMs','providerToolCalls','solPrevented','solReused','syntheticToolTurns','solTurnFailures','acousticReceiptFailures','solRetriesSuppressed','toolAnswered','toolCancelled','toolUndelivered','toolDuplicates','invalidToolCalls','invalidToolEnvelope','noDelegationTurns','maxTutorCleanupWaitMs','tutorCleanupTimeouts','toolVadCancelled','toolVadCancellationAcks','nativeReplayAttempts','nativeReplayDispatches','nativeReplayResults','nativeReplayFailures','nativeReplaySuperseded','firstSpeechTimeouts','toolOnlyCompletions','nativeFocusAccepted','nativeFocusCleared','physicalMissingActivities','physicalEarlyEnds','physicalRecoveryBlocked','nativeCompleteAudioReplays','nativeAcousticRetries']){
      const v=(body.metrics as Record<string,unknown>)[k]
      if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1000000000)metrics[k]=v
    }
    console.info('[sarah-av-session]',JSON.stringify(metrics))
    if(Array.isArray(body.turns)){
      const outcomes=new Set(['played','activity_start','superseded_before_tool','superseded_by_tool','provider_cancelled','provider_interrupted','sol_failed','delivery_failed','call_ended','cancelled','gemini_disconnected','resumed_before_dispatch','no_delegation','cleanup_blocked','speech_missing','no_provider_activity','premature_provider_end','acoustic_retry'])
      const statuses=new Set(['observed','inconclusive','not_requested','unavailable'])
      for(const t of body.turns.slice(0,64)){
        if(!t||typeof t!=='object'||typeof t.id!=='string'||!/^[a-z0-9-]{1,80}$/.test(t.id))continue
        const row:Record<string,unknown>={id:t.id,outcome:outcomes.has(t.outcome)?t.outcome:'unknown'}
        if(statuses.has(t.acoustic))row.acoustic=t.acoustic
        if(t.evidenceAcknowledged===true)row.evidenceAcknowledged=true
        if(t.replayAttempted===true)row.replayAttempted=true
        if(typeof t.replayOf==='string'&&/^[a-z0-9-]{1,80}$/.test(t.replayOf))row.replayOf=t.replayOf
        if(t.replayTransport==='complete_audio')row.replayTransport='complete_audio'
        if(['acoustic_receipt','stream_incomplete','tutor_unverified','request_failed','cleanup_timeout','first_speech_timeout','provider_activity_missing','provider_ended_during_voice','replay_unverified'].includes(t.failure))row.failure=t.failure
        for(const k of ['activityStartMs','activityEndMs','physicalEndMs','solStartMs','solResultMs','delegatedMs','firstAudioMs','playbackMs','providerDoneMs','finishedMs'])if(Number.isSafeInteger(t[k])&&t[k]>=0&&t[k]<=1000000000)row[k]=t[k]
        console.info('[sarah-av-turn]',JSON.stringify(row))
      }
    }
    return reply({recorded:true})
  }
  if(body.recoverGpu===true){
    if(typeof body.credential!=='string'||body.credential.length>256||!pinOk(body.credential))return reply({error:'lingora_access_denied'},401)
    try{return reply({gpu:await openSarahGpu()})}catch(e){return reply({error:'gpu_recovery_unavailable'},e instanceof Error&&e.message==='gpu_busy'?409:503)}
  }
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
  }else{return reply({error:'gemini_not_configured'},503)}
  try{
    // Recover only the voice connection. The existing GPU socket already owns its slot.
    if(body.recoverGemini===true){
      const handle=body.resumeHandle
      if(handle!==undefined&&(typeof handle!=='string'||!handle||handle.length>1800||/[\u0000-\u001f]/.test(handle)))return reply({error:'invalid_resume_handle'},400)
      const result=await mintGeminiToken(key,fetch,handle as string|undefined,body.verbatimProbe===true,body.manualProbe===true&&body.verbatimProbe===true)
      if(!result.ok)return reply({error:result.reason,providerStatus:result.status},502)
      // GPU-free lab path (QA harness): the ear is minted only when explicitly requested.
      const ear=body.ear===true?await mintEarSecret():null
      return reply({token:result.token,model:MODEL,ear})
    }
    const [gpu,result]=await Promise.all([openSarahGpu().catch((e:unknown)=>{console.warn('[sarah-gpu]',JSON.stringify({reason:e instanceof Error&&/^gpu_[a-z0-9_]+$/.test(e.message)?e.message:'gpu_unreachable'}));return null}),mintGeminiToken(key,fetch,undefined,body.verbatimProbe===true,body.manualProbe===true&&body.verbatimProbe===true)])
    if(!gpu)return reply({error:'gpu_unavailable'},503)
    if(!result.ok){
      console.warn('[eco-native-token]',JSON.stringify({providerStatus:result.status,reason:result.reason}))
      return reply({error:result.reason,providerStatus:result.status},502)
    }
    console.info('[eco-native-token]',JSON.stringify({model:MODEL,issued:true}))
    // Fast text ear (DAE 13 Dec). Optional: any failure returns ear:null and the call runs exactly as before.
    const ear=body.ear===false?null:await mintEarSecret()
    return reply({token:result.token,model:MODEL,gpu,ear})
  }catch{return reply({error:'google_token_unavailable'},502)}
}
