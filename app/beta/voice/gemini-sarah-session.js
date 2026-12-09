// Gemini native voice for the isolated Sarah preview. No separate ASR or TTS.
import {GeminiGpuOutput} from './gemini-gpu-output';
import {Vad,VAD_DEFAULTS} from './vad';
import {GEMINI_MODEL as MODEL,setupForSession,parseNativeAcousticEvidence,constrainNativeAcoustic,nativeDispatchDelay,groundNativeFocus} from '../../../lib/voice/call/gemini-protocol';
// Isolated laboratory only. One activity deadline, never a session or spending limit.
const NO_DELEGATION_MS=5000;
// A blocked persistence cleanup must never silently hold a new student turn.
const TUTOR_CLEANUP_WAIT_MS=5000;
const ORPHAN_CAPTURE_MAX_MS=20000;
const ORPHAN_PREFIX_MS=750;
const ORPHAN_REPLAY_END_MS=8000;
const TOKEN_SPACING_MS=10100;
const FIRST_SPEECH_DEADLINE_MS=10000;
const PHYSICAL_LIVENESS_SILENCE_MS=1800;
const POST_END_VOICE_MS=120;
const PHYSICAL_QUIET_MS=1100;
const ENDPOINT='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
export function createGeminiSarahSession(notify,delegate,getCanvas){
let current=null,evidence=[],origin=performance.now();
function log(event,details={}){if(evidence.length>=256)evidence.shift();evidence.push({ms:Math.round(performance.now()-origin),event,...details})}
function status(message){notify({message})}
function send(r,msg){if(current===r&&r.ws?.readyState===WebSocket.OPEN){r.ws.send(JSON.stringify(msg));return true}return false}
function clearAudio(r){if(r.gpu)return r.gpu.interrupt();const n=r.sources.size;for(const s of r.sources){try{s.stop()}catch{}}r.sources.clear();r.next=r.ctx.currentTime;return n}
function stamp(){return Math.max(0,Math.round(performance.now()-origin))}
function newTurn(r){
  r.turns??=[];r.turnSeq=(r.turnSeq||0)+1
  r.traceId??=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)
  const turn={id:r.traceId+'-'+r.turnSeq,activityStartMs:stamp()}
  if(r.turns.length>=64){r.turns.shift();r.metrics.traceDropped=(r.metrics.traceDropped||0)+1}
  r.turns.push(turn);return turn
}
function closeTurn(turn,outcome){if(turn&&!turn.outcome){turn.outcome=outcome;turn.finishedMs=stamp()}}
function completeIfDrained(r){
  const t=r.responseTurn
  if(t?.providerDoneMs!==undefined&&t.playbackMs!==undefined&&!r.gpu?.hasAudio)closeTurn(t,'played')
}
// Single receipt ledger per provider connection; no student text retained.
function settleTool(r,id,response,terminal){
  const entry=r.toolReceipts?.get(id)
  if(!entry||entry.state!=='pending')return false
  if(terminal){entry.state=terminal;const key=terminal==='cancelled'?'toolCancelled':'toolUndelivered';r.metrics[key]=(r.metrics[key]||0)+1;return false}
  let sent=false
  try{sent=send(r,{toolResponse:{functionResponses:[{id,name:entry.name,response}]}})}catch{}
  entry.state=sent?'answered':'undelivered'
  const key=sent?'toolAnswered':'toolUndelivered';r.metrics[key]=(r.metrics[key]||0)+1
  return sent
}
function cancel(r,ids=null,reason='cancelled',providerActivity=false){
  for(const [id,c] of r.calls)if(ids===null||ids.includes(id)){
    if(c.dispatched===false){r.metrics.solPrevented=(r.metrics.solPrevented||0)+1;closeTurn(c.turn,'resumed_before_dispatch')}else closeTurn(c.turn,reason)
    c.abort();r.calls.delete(id)
    // ACTIVITY_START comes from Gemini's VAD (START_OF_ACTIVITY_INTERRUPTS).
    // Do not inject a tool error into the newly spoken turn. Track the local
    // cancellation separately from an explicit acknowledgement by the provider.
    if(providerActivity){
      const receipt=r.toolReceipts?.get(id)
      if(receipt?.state==='pending'){
        receipt.vadCancelled=true
        r.metrics.toolVadCancelled=(r.metrics.toolVadCancelled||0)+1
      }
      settleTool(r,id,null,'cancelled')
    }else settleTool(r,id,{error:'turn_cancelled'},reason==='provider_cancelled'||reason==='provider_interrupted'?'cancelled':reason==='gemini_disconnected'||current!==r?'undelivered':undefined)
    log('sol_cancelled',{id,dispatched:c.dispatched!==false})
  }
}
// Capture only the complete original VAD activity. Memory-only and bounded.
function rememberNativeCapture(r,frame){
  const ring=r.captureRing??(r.captureRing=[])
  ring.push(frame)
  while(ring.length&&frame.at-ring[0].at>ORPHAN_PREFIX_MS)ring.shift()
  if(frame.voiced)r.lastPhysicalVoiceAt=frame.at
  const cap=r.nativeCapture
  if(!cap||cap.overflow)return
  if(!r.activityOpen){
    if(!Number.isFinite(r.activityEndedAt)||frame.at<=r.activityEndedAt)return
    if(!cap.earlyEvidence&&frame.at-r.activityEndedAt>350)return
    if(frame.voiced){
      cap.postEndVoicedMs=(cap.postEndVoicedMs||0)+frame.ms
      if(cap.postEndVoicedMs>=POST_END_VOICE_MS)cap.earlyEvidence=true
    }
  }
  appendCapture(cap,frame)
}
function appendCapture(cap,frame){
  if(cap.overflow)return
  cap.ms+=frame.ms
  if(cap.ms>ORPHAN_CAPTURE_MAX_MS){cap.overflow=true;cap.frames.length=0;return}
  cap.frames.push(frame);cap.voiced||=frame.voiced
  if(frame.voiced)cap.lastVoiceAt=frame.at
}
function resetPhysicalWatch(r){r.physicalCapture=undefined;r.physicalVad=undefined}
function observePhysicalCapture(r,frame,db){
  // Liveness only; no text, pronunciation verdict or independent Tutor turn.
  if(!r.ready||r.muted||r.nativeReplay||r.activityOpen||r.calls.size||r.approved||r.gpu?.hasAudio||r.activityTurn&&!r.activityTurn.outcome){
    resetPhysicalWatch(r);return
  }
  r.physicalVad??=new Vad({...VAD_DEFAULTS,minDb:-45,endSilenceMs:PHYSICAL_LIVENESS_SILENCE_MS,maxUtteranceMs:ORPHAN_CAPTURE_MAX_MS})
  const event=r.physicalVad.push(db,frame.at)
  if(r.physicalCapture)appendCapture(r.physicalCapture,frame)
  if(!event)return
  if(event.type==='onset'){
    const frames=(r.captureRing||[]).filter(f=>f.at>=(r.previousActivityEndAt??-Infinity)).slice()
    r.physicalCapture={frames,ms:frames.reduce((sum,f)=>sum+f.ms,0),voiced:frames.some(f=>f.voiced),overflow:false,startedAt:event.t}
  }else if(event.type==='discard'){
    r.physicalCapture=undefined
  }else if(event.type==='end'){
    const cap=r.physicalCapture;resetPhysicalWatch(r)
    if(event.forced||!cap||cap.overflow||event.voicedMs<VAD_DEFAULTS.minSpeechMs||!cap.voiced)return
    const turn=newTurn(r);turn.physicalOnly=true;turn.physicalEndMs=Math.max(0,Math.round(event.lastLoudAt-origin))
    turn.activityStartMs=Math.max(0,Math.round(cap.startedAt-origin));r.activityTurn=turn
    closeTurn(turn,'no_provider_activity');turn.failure='provider_activity_missing'
    r.metrics.physicalMissingActivities=(r.metrics.physicalMissingActivities||0)+1
    log('physical_activity_missing',{turnId:turn.id})
    r.nativeCapture={...cap,turnId:turn.id,complete:true}
    r.failedActivity=true;r.interrupted=true
    if(!beginNativeReplay(r,turn)){
      r.metrics.physicalRecoveryBlocked=(r.metrics.physicalRecoveryBlocked||0)+1
      notify({phase:'listening',message:'Detecté sonido sin una intervención verificable. Repite tu frase; la llamada sigue activa.'})
    }
  }
}
function captureActivity(r,turn){
  if(r.nativeReplay){turn.replayOf=r.nativeReplay.originalId;r.nativeReplay.activityId=turn.id;r.nativeReplay.activityCount=(r.nativeReplay.activityCount||0)+1;return}
  const frames=(r.captureRing||[]).filter(f=>f.at>=(r.previousActivityEndAt??-Infinity)).slice()
  r.nativeCapture={turnId:turn.id,frames,ms:frames.reduce((sum,f)=>sum+f.ms,0),voiced:frames.some(f=>f.voiced),complete:false,overflow:false}
}
function releaseNativeReplay(r,job){
  if(!job)return
  clearTimeout(job.watch);job.frames.length=0;job.resolveFeed?.()
  if(r.nativeReplay===job)r.nativeReplay=undefined
}
function replayFailure(r,job){
  if(r.nativeReplay!==job)return
  releaseNativeReplay(r,job);r.failedActivity=true;r.approved=false;r.approvedCall=null;r.interrupted=true
  r.metrics.nativeReplayFailures=(r.metrics.nativeReplayFailures||0)+1
  notify({phase:'listening',message:'No pude recuperar la intervención. Repite tu última frase; la llamada sigue activa.'})
}
function beginNativeReplay(r,turn){
  const cap=r.nativeCapture;r.nativeCapture=undefined
  if(!r.ready||!cap||cap.turnId!==turn.id||!cap.complete||cap.overflow||!cap.voiced||!cap.frames.length||turn.replayOf||turn.replayAttempted||r.nativeReplay||r.delegationTail||r.calls.size||r.approved)return false
  turn.replayAttempted=true
  const job={originalId:turn.id,frames:cap.frames,phase:'connecting',activityId:null,cancelled:false,transport:['no_provider_activity','premature_provider_end','acoustic_retry'].includes(turn.outcome)||(turn.outcome==='no_delegation'&&r.acousticFocus)?'complete_audio':'realtime_pcm'}
  job.feedDone=new Promise(resolve=>{job.resolveFeed=resolve})
  r.nativeReplay=job;r.captureRing=[]
  r.metrics.nativeReplayAttempts=(r.metrics.nativeReplayAttempts||0)+1
  log('native_replay_start',{turnId:turn.id,transport:job.transport})
  void recoverGemini(r,r.ws,1000,'orphan')
  return true
}
// The same native Gemini model receives the entire bounded PCM clip in one
// clientContent turn, rather than repeating the provider's failed VAD segmentation.
// Never send this on a connection which already processed the original speech.
function sendCompleteNativeReplay(r,job){
  const pieces=job.frames.map(f=>atob(f.data))
  const bytes=pieces.reduce((n,x)=>n+x.length,0)
  if(!bytes||bytes%2||bytes>ORPHAN_CAPTURE_MAX_MS*32)throw Error('invalid_complete_pcm')
  const data=btoa(pieces.join(''))
  const turn=newTurn(r);turn.replayOf=job.originalId;turn.replayTransport='complete_audio'
  turn.activityEndMs=stamp();r.activityEndedAt=performance.now();r.activityOpen=false;r.activityTurn=turn
  job.activityId=turn.id
  // Only genuine prior canonical dialogue may seed a fresh connection. No
  // transcript or fabricated text substitutes for the current native audio.
  const history=r.acousticFocus&&r.focusHistory?[{role:'user',parts:[{text:r.focusHistory.intent}]},{role:'model',parts:[{text:r.focusHistory.answer},{text:'[Contexto interno de LINGORA, no verbalizar: nativeFocus='+JSON.stringify(r.acousticFocus)+'. Informa solo lo oído en esta grabación. Para acento, compara duración, intensidad y altura de las vocales de todas las sílabas antes de elegir el índice; puede ser cualquiera, incluso una sílaba no normativa. No leas el índice de la ortografía. Si no puedes distinguir la prominencia, informa inconclusive.]'}]}]:[]
  const turns=[...history,{role:'user',parts:[{inlineData:{mimeType:'audio/pcm;rate=16000',data}}]}]
  if(!send(r,{clientContent:{turns,turnComplete:true}}))throw Error('complete_audio_send_failed')
  job.completeSent=true
  r.metrics.nativeCompleteAudioReplays=(r.metrics.nativeCompleteAudioReplays||0)+1
  log('complete_audio_replay_sent',{turnId:turn.id,originalId:job.originalId,bytes,contextRestored:history.length>0})
}
async function feedNativeReplay(r,job,ws){
  if(current!==r||r.nativeReplay!==job||r.ws!==ws)return
  if(job.cancelled){releaseNativeReplay(r,job);notify({phase:'listening',message:'Te escucho. Si hablaste durante la recuperación, repite la frase.'});return}
  job.phase='feeding'
  notify({phase:'thinking',message:'Recuperando tu última intervención…'})
  try{
    if(job.transport==='complete_audio')sendCompleteNativeReplay(r,job)
    else for(const frame of job.frames){
      if(current!==r||r.nativeReplay!==job||job.cancelled||r.ws!==ws||!r.ready)return
      if(frame.voiced&&r.activityTurn?.replayOf===job.originalId&&r.activityTurn.activityEndMs!==undefined)job.postEndVoicedMs=(job.postEndVoicedMs||0)+frame.ms
      if(!send(r,{realtimeInput:{audio:{data:frame.data,mimeType:'audio/pcm;rate=16000'}}}))throw Error('replay_send_failed')
      await new Promise(resolve=>setTimeout(resolve,frame.ms))
    }
    if(current!==r||r.nativeReplay!==job||job.cancelled||r.ws!==ws)return
    job.phase='awaiting';job.frames.length=0;job.resolveFeed()
    job.watch=setTimeout(()=>{
      if(current!==r||r.nativeReplay!==job)return
      if(r.activityTurn?.replayOf===job.originalId&&r.activityTurn.solStartMs===undefined)closeTurn(r.activityTurn,'no_delegation')
      cancel(r,null,'gemini_disconnected');replayFailure(r,job)
    },ORPHAN_REPLAY_END_MS)
    log('native_replay_sent',{turnId:job.originalId})
  }catch{replayFailure(r,job)}
}
// Physical speech takes precedence. Never mix replay with a new intervention.
function replayMicGate(r,voiced){
  const job=r.nativeReplay
  if(!job)return false
  if(voiced&&!job.cancelled){
    job.cancelled=true;job.frames.length=0;job.resolveFeed?.()
    r.metrics.nativeReplaySuperseded=(r.metrics.nativeReplaySuperseded||0)+1
    log('native_replay_superseded',{turnId:job.originalId})
    if(job.phase!=='connecting'){
      if(r.activityTurn?.replayOf===job.originalId)closeTurn(r.activityTurn,'superseded_before_tool')
      releaseNativeReplay(r,job);r.failedActivity=true;r.approved=false;r.approvedCall=null;r.interrupted=true
      cancel(r,null,'gemini_disconnected')
      void recoverGemini(r,r.ws,1000,'orphan_cancel')
    }else notify({phase:'connecting',message:'Detecté una nueva intervención. Repite cuando Sarah vuelva a escuchar.'})
    return true
  }
  return job.phase==='connecting'||job.phase==='feeding'||job.transport==='complete_audio'||job.cancelled
}
// A tool-only completion is not speech. Authorization belongs to one receipt
// and one Tutor turn; a missing spoken response must have a bounded outcome.
function clearSpeechWatch(r){clearTimeout(r.speechWatch);r.speechWatch=undefined}
function watchFirstSpeech(r,turn,id){
  clearSpeechWatch(r)
  if(!r.ready||!turn||turn.firstAudioMs!==undefined)return
  r.speechWatch=setTimeout(()=>{
    if(current!==r||r.responseTurn!==turn||r.approvedCall!==id||!r.approved||turn.firstAudioMs!==undefined||turn.outcome)return
    closeTurn(turn,'speech_missing');turn.failure='first_speech_timeout'
    r.approved=false;r.approvedCall=null;r.interrupted=true;r.failedActivity=true;r.turnTiming=null
    r.metrics.firstSpeechTimeouts=(r.metrics.firstSpeechTimeouts||0)+1
    log('first_speech_timeout',{turnId:turn.id,id})
    notify({phase:'listening',message:'La respuesta está escrita, pero no se recibió su audio. La llamada sigue activa.'})
  },FIRST_SPEECH_DEADLINE_MS)
}
function clearDelegationWatch(r){clearTimeout(r.delegationWatch);r.delegationWatch=undefined}
function expireDelegation(r,turn){
  if(current!==r||r.activityTurn!==turn||r.activityOpen||turn.outcome||turn.solStartMs!==undefined||[...r.calls.values()].some(c=>c.turn===turn))return
  closeTurn(turn,'no_delegation');r.failedActivity=true;r.approved=false;r.approvedCall=null;r.interrupted=true
  r.metrics.noDelegationTurns=(r.metrics.noDelegationTurns||0)+1
  log('no_delegation',{turnId:turn.id})
  if(turn.replayOf&&r.nativeReplay)replayFailure(r,r.nativeReplay)
  else if(!beginNativeReplay(r,turn))notify({phase:'listening',message:'No recibí una intervención verificable. Repite tu última frase; la llamada sigue activa.'})
}
function watchDelegation(r){
  clearDelegationWatch(r)
  const turn=r.activityTurn
  if(!turn||turn.outcome||turn.solStartMs!==undefined||[...r.calls.values()].some(c=>c.turn===turn))return
  r.delegationWatch=setTimeout(()=>expireDelegation(r,turn),NO_DELEGATION_MS)
}
function waitForTurn(signal,delay){
  if(signal.aborted||delay<=0)return Promise.resolve(!signal.aborted)
  return new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve(!signal.aborted)}
    const timer=setTimeout(done,delay)
    signal.addEventListener('abort',done,{once:true})
  })
}
function waitForCleanup(previous,signal){
  if(signal.aborted)return Promise.resolve('aborted')
  if(!previous)return Promise.resolve('ready')
  return new Promise(resolve=>{
    let done=false
    const finish=result=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',onAbort);resolve(result)}
    const onAbort=()=>finish('aborted')
    const timer=setTimeout(()=>finish('timeout'),TUTOR_CLEANUP_WAIT_MS)
    signal.addEventListener('abort',onAbort,{once:true})
    previous.then(()=>finish('ready'),()=>finish('ready'))
  })
}
function metricMax(r,key,ms){if(Number.isFinite(ms)&&ms>=0)r.metrics[key]=Math.max(r.metrics[key]||0,Math.round(ms))}
function cutForSpeech(r,providerActivity=false){
  if(r.interrupted&&!r.calls.size)return false;
  if(!r.calls.size&&!r.approved&&!(r.gpu?.hasAudio??r.gpu?.sources.size))return false;
  const hadResponse=r.approved||Boolean(r.gpu?.hasAudio??r.gpu?.sources?.size);
  clearSpeechWatch(r);r.interrupted=true;r.approved=false;r.approvedCall=null;
  // Pending tool requests have not consumed Sol or queued speech.
  if(r.responseTurn?.solStartMs!==undefined)closeTurn(r.responseTurn,'activity_start');
  if(hadResponse)clearAudio(r);
  cancel(r,null,'activity_start',providerActivity);r.metrics.activityCutoffs=(r.metrics.activityCutoffs||0)+1;
  notify({phase:'listening',message:'Te escucho…'});return true
}
function voiceActivity(r,event){
  const now=performance.now();
  if(event.type==='ACTIVITY_START'){
    r.metrics.activityStarts=(r.metrics.activityStarts||0)+1;
    resetPhysicalWatch(r);clearDelegationWatch(r);clearSpeechWatch(r);r.failedActivity=false;r.activityOpen=true;r.activityEndedAt=null;cutForSpeech(r,true);
    if(r.activityTurn&&r.activityTurn.solStartMs===undefined&&!r.activityTurn.outcome)closeTurn(r.activityTurn,'superseded_before_tool')
    r.turnTiming=null;r.activityTurn=newTurn(r);captureActivity(r,r.activityTurn);
  }else if(event.type==='ACTIVITY_END'){
    r.metrics.activityEnds=(r.metrics.activityEnds||0)+1;r.activityOpen=false;r.activityEndedAt=now;r.previousActivityEndAt=now;if(r.activityTurn){r.activityTurn.activityEndMs=stamp();const physical=r.lastPhysicalVoiceAt;if(!r.nativeReplay&&Number.isFinite(physical)&&physical-origin>=r.activityTurn.activityStartMs)r.activityTurn.physicalEndMs=Math.round(physical-origin)}if(r.nativeCapture?.turnId===r.activityTurn?.id&&r.nativeCapture)r.nativeCapture.complete=true;watchDelegation(r);
  }
}
function finish(r,reason){if(current!==r)return;if(r.direct)abortDirect(r,'call_ended');current=null;resetPhysicalWatch(r);clearSpeechWatch(r);releaseNativeReplay(r,r.nativeReplay);r.nativeCapture=undefined;r.captureRing=[];clearTimeout(r.connectTimer);clearDelegationWatch(r);completeIfDrained(r);for(const t of r.turns||[])closeTurn(t,'call_ended');const turns=r.turns||[];const metrics={...r.metrics,...(r.gpu?.snapshotMetrics?.()??r.gpu?.metrics),sessionMs:Math.round(performance.now()-origin)};void fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:r.access,metrics,turns}),keepalive:true}).catch(()=>{});cancel(r);if(r.gpu){r.gpu.close();r.gpu=null}else if(r.ctx)clearAudio(r);r.ready=false;try{r.ws?.close()}catch{};try{r.worklet?.disconnect();r.src?.disconnect()}catch{};r.stream?.getTracks().forEach(t=>t.stop());if(r.ctx)void r.ctx.close().catch(()=>{});status(reason);notify({phase:'ended',message:reason,level:0,muted:false,gpuVideo:false,report:JSON.stringify({engine:'Gemini Live + GPU',durationMs:metrics.sessionMs,metrics,turns},null,2)});log('session_end',{reason})}
function encode(samples,rate){
  // Integrate over each source interval: basic anti-aliasing for the 16kHz wire.
  const step=rate/16000,n=Math.floor(samples.length/step),bytes=new Uint8Array(n*2),v=new DataView(bytes.buffer);
  for(let i=0;i<n;i++){const lo=i*step,hi=(i+1)*step;let sum=0,weight=0;
    for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<samples.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=samples[j]*w;weight+=w}
    const x=Math.max(-1,Math.min(1,sum/(weight||1)));v.setInt16(2*i,Math.round(x*(x<0?32768:32767)),true)
  }
  return btoa(String.fromCharCode(...bytes))
}
function play(r,data,mime){
  if(current!==r)return;
  if(r.interrupted||!r.approved){r.metrics.discardedAudio++;log('unapproved_audio_discarded');return}
  r.metrics.audioChunks++;
  if(r.responseTurn&&r.responseTurn.firstAudioMs===undefined){r.responseTurn.firstAudioMs=stamp();clearSpeechWatch(r)}
  if(!r.gpu)throw Error('gpu_missing');
  if(r.turnTiming&&!r.turnTiming.firstAudio){r.turnTiming.firstAudio=performance.now();metricMax(r,'maxGeminiAfterSolMs',r.turnTiming.firstAudio-r.turnTiming.solDone);if(r.turnTiming.activityEnd!==null)metricMax(r,'maxEndToNativeAudioMs',r.turnTiming.firstAudio-r.turnTiming.activityEnd);r.metrics.timedAudioTurns=(r.metrics.timedAudioTurns||0)+1;}
  try{r.gpu.push(data,mime)}catch(e){if(e?.message==='native_audio_queue_limit'){r.metrics.audioQueueLimits=(r.metrics.audioQueueLimits||0)+1;cutForSpeech(r);notify({phase:'listening',message:'Respuesta demasiado extensa para la llamada. Te escucho…'});return}throw e}
}
async function askSol(r,call){
  const id=call.id,name=call.name,q=call.args?.intent;
  if(typeof id!=='string'||!id||typeof name!=='string'||!name){r.metrics.invalidToolEnvelope=(r.metrics.invalidToolEnvelope||0)+1;log('invalid_tool_envelope');return}
  r.toolReceipts??=new Map()
  if(r.toolReceipts.has(id)){r.metrics.toolDuplicates=(r.metrics.toolDuplicates||0)+1;return}
  r.toolReceipts.set(id,{name,state:'pending'});r.metrics.providerToolCalls=(r.metrics.providerToolCalls||0)+1
  if(name!=='consultar_sol'||typeof q!=='string'||!q.trim()||q.length>4000){
    r.metrics.invalidToolCalls=(r.metrics.invalidToolCalls||0)+1
    settleTool(r,id,{error:'invalid_tool_call'});return
  }
  if(r.failedActivity){
    r.metrics.solRetriesSuppressed=(r.metrics.solRetriesSuppressed||0)+1
    settleTool(r,id,{error:'turn_not_verified',retry:'next_student_utterance'});return
  }
  clearDelegationWatch(r);resetPhysicalWatch(r)
  // Repeated provider requests for exactly the same words in one activity may reuse
  // the already completed Tutor result; they must not buy a second Tutor turn.
  const cached=r.activityTurn?.cachedReply
  if(cached&&cached.intent===q.trim()&&r.activityTurn.playbackMs===undefined&&r.activityTurn.firstAudioMs===undefined&&!r.activityTurn.outcome&&!r.activityOpen){
    if(settleTool(r,id,{result:cached.answer,nativeFocus:cached.focus??null})){
      r.approved=true;r.approvedCall=id;r.interrupted=false;r.responseTurn=r.activityTurn
      watchFirstSpeech(r,r.responseTurn,id)
      r.metrics.solReused=(r.metrics.solReused||0)+1
    }
    return
  }
  if(r.activityTurn?.replayOf&&r.activityTurn.solStartMs!==undefined){
    r.metrics.solRetriesSuppressed=(r.metrics.solRetriesSuppressed||0)+1
    settleTool(r,id,{error:'turn_not_verified',retry:'next_student_utterance'});return
  }
  const rawAcoustic=call.args?.acoustic;
  const parsedAcoustic=parseNativeAcousticEvidence(rawAcoustic);
  const providerMetric=rawAcoustic?.status==='observed'?'acousticProviderObserved':rawAcoustic?.status==='inconclusive'?'acousticProviderInconclusive':'acousticProviderOther';
  r.metrics[providerMetric]=(r.metrics[providerMetric]||0)+1;
  if(rawAcoustic?.status==='observed'&&parsedAcoustic.status!=='observed')r.metrics.acousticMalformed=(r.metrics.acousticMalformed||0)+1;
  const prior=r.lastAcoustic;
  // Gemini reports acoustics; only the last verified Tutor reply sets the exercise.
  const focus=r.acousticFocus??undefined
  const reported=parsedAcoustic.source==='previous'?(parsedAcoustic.status==='observed'&&prior?.evidence?.status==='observed'&&prior.evidence.word===parsedAcoustic.word&&prior.evidence.feature===parsedAcoustic.feature?{...prior.evidence,source:'previous'}:{status:'inconclusive',source:'previous'}):parsedAcoustic
  const {focus:providerFocus,...sensor}=reported
  const acoustic=constrainNativeAcoustic(sensor,focus)
  const acousticMetric=acoustic.status==='observed'?'acousticObserved':acoustic.status==='inconclusive'?'acousticInconclusive':acoustic.status==='not_requested'?'acousticNotRequested':'acousticUnavailable';
  if(r.calls.size||(r.gpu?.hasAudio??r.gpu?.sources.size)){
    if(r.responseTurn?.solStartMs!==undefined)closeTurn(r.responseTurn,'superseded_by_tool')
    cancel(r,null,'superseded_by_tool')
    if(r.gpu?.hasAudio??r.gpu?.sources.size)clearAudio(r)
  }
  const turn=r.activityTurn&&!r.activityTurn.outcome&&r.activityTurn.solStartMs===undefined?r.activityTurn:newTurn(r)
  if(turn!==r.activityTurn){r.activityTurn=turn;turn.syntheticTool=true;r.metrics.syntheticToolTurns=(r.metrics.syntheticToolTurns||0)+1}
  const replay=r.nativeReplay
  if(replay){turn.replayOf=replay.originalId;replay.activityId=turn.id}
  turn.acoustic=acoustic.status;r.responseTurn=turn
  clearSpeechWatch(r);const ctrl=new AbortController();ctrl.turn=turn;ctrl.dispatched=false;r.calls.set(id,ctrl);r.approved=false;
  r.interrupted=false
  try{
    if(replay){
      await replay.feedDone
      if(current!==r||r.nativeReplay!==replay||replay.cancelled||r.calls.get(id)!==ctrl||ctrl.signal.aborted)return
      if(turn.activityEndMs===undefined||replay.activityId!==turn.id||(replay.transport==='complete_audio'?!replay.completeSent:replay.activityCount!==1||(replay.postEndVoicedMs||0)>=POST_END_VOICE_MS)){
        closeTurn(turn,'no_delegation');turn.failure='replay_unverified';settleTool(r,id,null,'cancelled');replayFailure(r,replay);return
      }
    }
    if(!await waitForTurn(ctrl.signal,nativeDispatchDelay(r.activityEndedAt,performance.now())))return
    if(current!==r||r.calls.get(id)!==ctrl||r.activityOpen){if(r.calls.get(id)===ctrl)cancel(r,[id],'activity_start',r.activityOpen);return}
    const cap=r.nativeCapture
    if(!replay&&cap?.turnId===turn.id&&cap.earlyEvidence){
      while(current===r&&r.calls.get(id)===ctrl&&!r.activityOpen&&!cap.overflow&&performance.now()-(cap.lastVoiceAt??0)<PHYSICAL_QUIET_MS){
        if(!await waitForTurn(ctrl.signal,50))return
      }
      if(current!==r||r.calls.get(id)!==ctrl||ctrl.signal.aborted||r.activityOpen)return
      closeTurn(turn,'premature_provider_end');turn.failure='provider_ended_during_voice'
      if(Number.isFinite(cap.lastVoiceAt))turn.physicalEndMs=Math.max(0,Math.round(cap.lastVoiceAt-origin))
      r.metrics.physicalEarlyEnds=(r.metrics.physicalEarlyEnds||0)+1
      log('physical_early_end',{turnId:turn.id})
      cancel(r,[id],'resumed_before_dispatch',true)
      r.failedActivity=true;r.interrupted=true;cap.complete=true
      if(!beginNativeReplay(r,turn)){
        r.metrics.physicalRecoveryBlocked=(r.metrics.physicalRecoveryBlocked||0)+1
        notify({phase:'listening',message:'La frase terminó antes de poder verificarla. Repite tu intervención; la llamada sigue activa.'})
      }
      return
    }
    // If the canonical exercise is explicitly present in the interpreted words,
    // a missing sensor report may be retried once before paying for a Tutor turn.
    // Lexical matching only routes the retry; it NEVER supplies acoustic evidence.
    if(!replay&&focus&&acoustic.status!=='observed'&&groundNativeFocus(focus,q)&&cap?.turnId===turn.id&&cap.complete&&!cap.overflow&&cap.voiced&&cap.frames.length&&r.ready&&!turn.replayAttempted&&!turn.replayOf&&!r.delegationTail&&r.calls.size===1){
      closeTurn(turn,'acoustic_retry');r.metrics.nativeAcousticRetries=(r.metrics.nativeAcousticRetries||0)+1
      settleTool(r,id,null,'cancelled');ctrl.abort();r.calls.delete(id);r.failedActivity=true;r.interrupted=true
      log('native_acoustic_retry',{turnId:turn.id})
      if(!beginNativeReplay(r,turn)){r.metrics.physicalRecoveryBlocked=(r.metrics.physicalRecoveryBlocked||0)+1;notify({phase:'listening',message:'No pude verificar el audio. Repite tu intervención.'})}
      return
    }
    // Preserve serialization of canonical persistence. Never race a stuck
    // cancelled delegate against another writer or purchase a hidden retry.
    const queueStart=performance.now()
    const cleanup=await waitForCleanup(r.delegationTail,ctrl.signal)
    metricMax(r,'maxTutorCleanupWaitMs',performance.now()-queueStart)
    if(current!==r||r.calls.get(id)!==ctrl||ctrl.signal.aborted)return
    if(cleanup==='timeout'){
      closeTurn(turn,'cleanup_blocked');turn.failure='cleanup_timeout'
      r.metrics.tutorCleanupTimeouts=(r.metrics.tutorCleanupTimeouts||0)+1
      r.failedActivity=true;r.approved=false;r.approvedCall=null;r.interrupted=true;r.turnTiming=null
      settleTool(r,id,{error:'tutor_cleanup_pending',retry:'next_student_utterance'})
      notify({phase:'listening',message:'La respuesta anterior sigue cerrándose. No se ha enviado otra consulta. Si persiste, finaliza la llamada.'})
      if(replay&&r.nativeReplay===replay)releaseNativeReplay(r,replay)
      log('tutor_cleanup_timeout',{id})
      return
    }
    if(cleanup!=='ready'||r.activityOpen){cancel(r,[id],'activity_start',r.activityOpen);return}
    // Only actual dispatch is counted as a Sol call.
    if(replay){
      if(r.nativeReplay!==replay||replay.cancelled)return
      releaseNativeReplay(r,replay)
      r.metrics.nativeReplayDispatches=(r.metrics.nativeReplayDispatches||0)+1
    }
    r.nativeCapture=undefined
    ctrl.dispatched=true;turn.solStartMs=stamp();r.metrics.solCalls++;
    r.metrics[acousticMetric]=(r.metrics[acousticMetric]||0)+1
    r.acousticFocus=focus
    if(acoustic.source==='current')r.lastAcoustic={turnId:turn.id,evidence:acoustic}
    const started=performance.now();const timing={activityEnd:r.activityEndedAt??null,solStart:started,solDone:0,firstAudio:0};r.turnTiming=timing
    if(timing.activityEnd!==null){metricMax(r,'maxEndToSolMs',started-timing.activityEnd);r.metrics.timedInputTurns=(r.metrics.timedInputTurns||0)+1;}
    notify({phase:'thinking',message:'Sarah está pensando…'});log('sol_start',{id});
    const work=Promise.resolve(delegate(q,ctrl.signal,acoustic,{id:turn.id,prior}));
    const tail=work.then(()=>{},()=>{})
    r.delegationTail=tail
    void tail.then(()=>{if(r.delegationTail===tail)r.delegationTail=undefined})
    const completion=await work;
    const answer=typeof completion==='string'?completion:completion?.reply;
    const nextFocus=groundNativeFocus(typeof completion==='object'&&completion?completion.focus:null,typeof answer==='string'?answer:'');
    if(current!==r||ctrl.signal.aborted||r.calls.get(id)!==ctrl)return;
    if(typeof answer!=='string'||!answer.trim())throw Error('sol_identity_or_completion_unverified');
    turn.solResultMs=stamp();turn.evidenceAcknowledged=true;timing.solDone=performance.now();metricMax(r,'maxSolMs',timing.solDone-timing.solStart);
    const delivered=settleTool(r,id,{result:answer,nativeFocus:nextFocus});
    if(!delivered){closeTurn(turn,'delivery_failed');return;}
    // Cache only in memory; do not include the canonical reply in exported telemetry.
    Object.defineProperty(turn,'cachedReply',{value:{intent:q.trim(),answer,focus:nextFocus},configurable:true,enumerable:false})
    r.acousticFocus=nextFocus??undefined
    r.focusHistory=nextFocus?{intent:q.trim(),answer}:undefined
    r.metrics[nextFocus?'nativeFocusAccepted':'nativeFocusCleared']=(r.metrics[nextFocus?'nativeFocusAccepted':'nativeFocusCleared']||0)+1
    r.approved=true;r.approvedCall=id;r.interrupted=false;r.metrics.solResults++;if(turn.replayOf)r.metrics.nativeReplayResults=(r.metrics.nativeReplayResults||0)+1;turn.delegatedMs=stamp();watchFirstSpeech(r,turn,id);log('sol_result',{id,model:'gpt-6.1-sol',chars:answer.length})
  }catch(e){
    if(!ctrl.signal.aborted&&current===r&&r.calls.get(id)===ctrl){
      const failure=e?.message==='NATIVE_ACOUSTIC_RECEIPT_MISMATCH'?'acoustic_receipt':e?.message==='STREAM_ENDED_WITHOUT_COMPLETION'?'stream_incomplete':e?.message==='SOL_IDENTITY_OR_COMPLETION_UNVERIFIED'||e?.message==='sol_identity_or_completion_unverified'?'tutor_unverified':'request_failed'
      closeTurn(turn,'sol_failed');turn.failure=failure
      r.metrics.solTurnFailures=(r.metrics.solTurnFailures||0)+1
      if(failure==='acoustic_receipt')r.metrics.acousticReceiptFailures=(r.metrics.acousticReceiptFailures||0)+1
      r.failedActivity=true;r.approved=false;r.approvedCall=null;r.interrupted=true;r.turnTiming=null
      log('sol_failure',{id,failure})
      // Release the pending provider call, but do not authorize any speech for
      // an unverified turn. Keep the microphone, GPU and conversation alive.
      settleTool(r,id,{error:'turn_not_verified',retry:'next_student_utterance'})
      notify({phase:'listening',message:'No se pudo verificar esta respuesta. Repite tu última frase; la llamada sigue activa.'})
    }
  }
  finally{if(r.calls.get(id)===ctrl)r.calls.delete(id)}
}
// DIRECT candidate: one technical turn, one canonical dispatch. No provider intent and no audio replay.
// All words, reply text and PCM prefix stay in ephemeral state, never in the public turn ledger.
const DIRECT_TRANSCRIPT_QUIET_MS=160, DIRECT_TRANSCRIPT_DEADLINE_MS=4000, DIRECT_VOICE_RECEIPT_MS=6000;
function directLive(r,d){return current===r&&r.directState===d&&!d.cancelled&&!d.turn.outcome&&!r.activityOpen}
function clearDirectTimers(d){if(!d)return;clearTimeout(d.quietTimer);clearTimeout(d.transcriptTimer);clearTimeout(d.receiptTimer)}
function abortDirect(r,reason){
  const d=r.directState;if(!d)return
  clearDirectTimers(d);d.cancelled=true;d.ctrl?.abort()
  if(d.key)r.calls.delete(d.key)
  if(d.providerId)settleTool(r,d.providerId,null,'cancelled')
  if(!d.turn.outcome)closeTurn(d.turn,reason)
  d.parts.length=0;d.answer=undefined;r.directState=undefined
}
function directFailure(r,d,reason){
  if(current!==r||r.directState!==d)return
  if(r.activityOpen){send(r,{realtimeInput:{activityEnd:{}}});r.activityOpen=false;r.directVad=undefined;r.directRing=[]}
  if(d.providerId)settleTool(r,d.providerId,{error:'turn_not_verified',retry:'next_student_utterance'})
  closeTurn(d.turn,reason);d.turn.failure=reason
  r.approved=false;r.approvedCall=null;r.interrupted=true;clearSpeechWatch(r)
  if(r.gpu?.hasAudio)clearAudio(r)
  abortDirect(r,reason)
  r.metrics.directTurnFailures=(r.metrics.directTurnFailures||0)+1
  notify({phase:'listening',message:reason==='transcript_missing'?'No recibí una transcripción utilizable. La llamada sigue activa.':reason==='voice_receipt_missing'?'La respuesta está escrita, pero no se recibió su audio. La llamada sigue activa.':'No se pudo verificar este turno. La llamada sigue activa.'})
}
function deliverDirect(r,d){
  if(!directLive(r,d)||!d.answer||!d.providerId||d.delivered)return
  if(!settleTool(r,d.providerId,{result:d.answer,nativeFocus:d.focus??null})){directFailure(r,d,'delivery_failed');return}
  d.delivered=true;clearDirectTimers(d)
  if(d.key)r.calls.delete(d.key)
  d.turn.delegatedMs=stamp();r.responseTurn=d.turn
  r.approved=true;r.approvedCall=d.providerId;r.interrupted=false;r.metrics.solResults++;
  r.acousticFocus=d.focus??undefined
  watchFirstSpeech(r,d.turn,d.providerId)
  log('sol_result',{id:d.providerId,model:'gpt-6.1-sol',chars:d.answer.length})
}
async function dispatchDirect(r,d){
  if(!directLive(r,d)||d.dispatched||!d.ended)return
  const q=d.parts.join('').trim()
  if(!q||q.length>4000){directFailure(r,d,'transcript_missing');return}
  clearTimeout(d.quietTimer);clearTimeout(d.transcriptTimer)
  d.dispatched=true;d.sentText=q
  const ctrl=new AbortController();d.ctrl=ctrl;ctrl.turn=d.turn;ctrl.dispatched=false
  const key='local:'+d.turn.id;d.key=key;r.calls.set(key,ctrl)
  const cleanup=await waitForCleanup(r.delegationTail,ctrl.signal)
  if(!directLive(r,d)||ctrl.signal.aborted)return
  if(cleanup!=='ready'){directFailure(r,d,'cleanup_blocked');return}
  ctrl.dispatched=true;d.turn.solStartMs=stamp();r.metrics.solCalls++
  d.turn.acoustic='unavailable'
  r.metrics.directDispatches=(r.metrics.directDispatches||0)+1
  r.metrics.acousticUnavailable=(r.metrics.acousticUnavailable||0)+1
  const timing={activityEnd:r.activityEndedAt,solStart:performance.now(),solDone:0,firstAudio:0};r.turnTiming=timing
  metricMax(r,'maxEndToSolMs',timing.solStart-timing.activityEnd)
  notify({phase:'thinking',message:'Sarah está pensando…'});log('direct_dispatch',{turnId:d.turn.id,chars:q.length,providerReceiptAlreadyPresent:Boolean(d.providerId)})
  // No acoustic claim from text. On-demand independent audio inspection remains a separate
  // capability requiring explicit spend authorization; this probe never invokes it.
  try{
    const work=Promise.resolve(delegate(q,ctrl.signal,{status:'unavailable',source:'current'},{id:d.turn.id}))
    const tail=work.then(()=>{},()=>{});r.delegationTail=tail
    void tail.then(()=>{if(r.delegationTail===tail)r.delegationTail=undefined})
    const result=await work
    if(!directLive(r,d)||ctrl.signal.aborted)return
    const answer=typeof result==='string'?result:result?.reply
    if(typeof answer!=='string'||!answer.trim()){directFailure(r,d,'tutor_unverified');return}
    d.answer=answer;d.focus=groundNativeFocus(typeof result==='object'&&result?result.focus:null,answer)
    d.turn.solResultMs=stamp();d.turn.evidenceAcknowledged=true;timing.solDone=performance.now();metricMax(r,'maxSolMs',timing.solDone-timing.solStart)
    deliverDirect(r,d)
    if(!d.delivered&&directLive(r,d))d.receiptTimer=setTimeout(()=>directFailure(r,d,'voice_receipt_missing'),DIRECT_VOICE_RECEIPT_MS)
  }catch{if(directLive(r,d)&&!ctrl.signal.aborted)directFailure(r,d,'sol_failed')}
}
function scheduleDirect(r,d,final=false){
  if(!directLive(r,d)||!d.ended||d.dispatched||!d.parts.join('').trim())return
  clearTimeout(d.quietTimer)
  d.quietTimer=setTimeout(()=>void dispatchDirect(r,d),final?0:DIRECT_TRANSCRIPT_QUIET_MS)
}
function directTranscript(r,tr){
  const d=r.directState
  if(!d||d.cancelled||typeof tr?.text!=='string'||!tr.text.length)return
  if(d.turn.outcome){if(d.dispatched){d.turn.lateTranscript=true;r.metrics.directLateTranscripts=(r.metrics.directLateTranscripts||0)+1;log('late_transcript_after_terminal',{turnId:d.turn.id})}return}
  if(d.dispatched){
    // No second Tutor purchase or silent late text merge: a late fragment is an explicit
    // integrity failure. Suppress audio rather than read a response to a different sentence.
    d.turn.lateTranscript=true;r.metrics.directLateTranscripts=(r.metrics.directLateTranscripts||0)+1
    directFailure(r,d,'late_transcript');return
  }
  if(d.parts.join('').length+tr.text.length>4000){directFailure(r,d,'transcript_missing');return}
  d.parts.push(tr.text);d.finalTranscript=tr.finished===true
  if(d.ended)scheduleDirect(r,d,d.finalTranscript)
}
function directReceipt(r,fc){
  const id=fc?.id,name=fc?.name
  if(typeof id!=='string'||!id||typeof name!=='string')return
  r.toolReceipts??=new Map()
  if(r.toolReceipts.has(id))return
  r.toolReceipts.set(id,{name,state:'pending'});r.metrics.providerToolCalls=(r.metrics.providerToolCalls||0)+1
  const d=r.directState
  if(name!=='reproducir_willy'||!d||!d.ended||!directLive(r,d)||d.providerId){
    r.metrics.directRejectedReceipts=(r.metrics.directRejectedReceipts||0)+1
    settleTool(r,id,{error:'no_authorized_response'});return
  }
  d.providerId=id;deliverDirect(r,d)
}
function directMic(r,frame,db){
  if(!r.ready||r.muted)return
  const vad=r.directVad??=new Vad({...VAD_DEFAULTS,endSilenceMs:1100})
  const ring=r.directRing??=[]
  ring.push(frame);while(ring.length&&frame.at-ring[0].at>ORPHAN_PREFIX_MS)ring.shift()
  const event=vad.push(db,frame.at,Boolean(r.gpu?.hasAudio))
  if(event?.type==='speech'){
    abortDirect(r,'activity_start');cutForSpeech(r,true);clearSpeechWatch(r)
    r.approved=false;r.approvedCall=null;r.interrupted=false;r.activityOpen=true;r.activityEndedAt=null;r.failedActivity=false
    const turn=newTurn(r);r.activityTurn=turn;r.responseTurn=undefined
    r.directState={turn,parts:[],ended:false,dispatched:false,cancelled:false}
    r.metrics.activityStarts=(r.metrics.activityStarts||0)+1
    send(r,{realtimeInput:{activityStart:{}}})
    for(const f of ring)send(r,{realtimeInput:{audio:{data:f.data,mimeType:'audio/pcm;rate=16000'}}})
    ring.length=0;return
  }
  if(r.activityOpen)send(r,{realtimeInput:{audio:{data:frame.data,mimeType:'audio/pcm;rate=16000'}}})
  if(event?.type==='end'&&r.activityOpen){
    const d=r.directState;r.activityOpen=false;r.activityEndedAt=performance.now()
    d.turn.activityEndMs=stamp();d.turn.physicalEndMs=Math.max(0,Math.round(event.lastLoudAt-origin));d.ended=true
    r.metrics.activityEnds=(r.metrics.activityEnds||0)+1
    send(r,{realtimeInput:{activityEnd:{}}});ring.length=0
    if(event.forced){directFailure(r,d,'forced_activity_end');return}
    d.transcriptTimer=setTimeout(()=>{if(directLive(r,d)&&!d.dispatched)directFailure(r,d,'transcript_missing')},DIRECT_TRANSCRIPT_DEADLINE_MS)
    scheduleDirect(r,d,d.finalTranscript)
  }
}

function handleMessage(r,m){
  if(current!==r)return;
  if(m.error){log('provider_error',{code:m.error.code,status:m.error.status});if([429,500,503].includes(m.error.code)||['INTERNAL','UNAVAILABLE','RESOURCE_EXHAUSTED'].includes(m.error.status)){void recoverGemini(r,r.ws,1011)}else finish(r,'Error de Gemini');return}
  if(m.setupComplete!==undefined){clearTimeout(r.connectTimer);r.ready=true;r.geminiRecovering=false;if(r.nativeReplay?.phase==='connecting'){void feedNativeReplay(r,r.nativeReplay,r.ws);log('setup_complete',{model:MODEL,mode:r.mode});return}notify({phase:r.gpu?.hasAudio?'speaking':'listening',message:r.gpu?.hasAudio?'Sarah está hablando…':'Te escucho…'});log('setup_complete',{model:MODEL,mode:r.mode});return}
  if(m.sessionResumptionUpdate){const u=m.sessionResumptionUpdate;r.resumeHandle=u.resumable===true&&typeof u.newHandle==='string'&&u.newHandle.length<=1800?u.newHandle:undefined}
  if(r.direct&&m.toolCallCancellation){const ids=m.toolCallCancellation.ids||[];const d=r.directState;if(d?.providerId&&ids.includes(d.providerId)){if(!d.delivered){settleTool(r,d.providerId,null,'cancelled');d.providerId=undefined;log('direct_receipt_cancelled')}else directFailure(r,d,'provider_cancelled')}}
  if(!r.direct&&m.toolCallCancellation){const ids=m.toolCallCancellation.ids||[];for(const id of ids){const entry=r.toolReceipts?.get(id);if(entry?.vadCancelled&&!entry.providerAcknowledged){entry.providerAcknowledged=true;r.metrics.toolVadCancellationAcks=(r.metrics.toolVadCancellationAcks||0)+1}}const active=ids.some(id=>r.calls.has(id)||r.approvedCall===id);cancel(r,ids,'provider_cancelled');if(active){clearSpeechWatch(r);closeTurn(r.responseTurn,'provider_cancelled');r.approved=false;if(!r.interrupted){r.interrupted=true;clearAudio(r)}notify({phase:'listening',message:'Te escucho…'})}log('tool_cancellation',{ids})}
  if(!r.direct&&m.voiceActivity){if(r.nativeReplay?.transport==='complete_audio')log('complete_audio_provider_activity',{type:m.voiceActivity.type});else voiceActivity(r,m.voiceActivity)}
  const c=m.serverContent;
  if(c){
    if(r.direct&&c.inputTranscription)directTranscript(r,c.inputTranscription)
    if(c.interrupted&&r.direct){r.metrics.nativeInterruptions++;if(!r.activityOpen&&r.directState?.delivered)directFailure(r,r.directState,'provider_interrupted')}
    if(c.interrupted&&!r.direct){clearSpeechWatch(r);r.metrics.nativeInterruptions++;closeTurn(r.responseTurn,'provider_interrupted');const n=r.interrupted?0:clearAudio(r);r.interrupted=true;cancel(r,null,'provider_interrupted');r.approved=false;r.approvedCall=null;notify({phase:'listening',message:'Te escucho…'});log('native_interruption',{clearedAudioSources:n})}
    // Every incoming PCM chunk passes through the same approval and discard accounting gate.
    for(const p of c.modelTurn?.parts||[]){if(p.inlineData?.data&&p.inlineData.mimeType?.startsWith('audio/pcm'))play(r,p.inlineData.data,p.inlineData.mimeType)}
    if(c.turnComplete){
      // Gemini emits generationComplete/turnComplete for internal tool requests,
      // including a repeated request whose cached response has just been sent.
      // Neither event can revoke a current speech grant before actual PCM.
      if(r.approved&&r.responseTurn?.delegatedMs!==undefined){
        if(r.responseTurn.firstAudioMs!==undefined){
          clearSpeechWatch(r);r.gpu?.endTurn();if(!r.responseTurn.outcome){r.responseTurn.providerDoneMs=stamp();completeIfDrained(r)}
          r.approved=false;r.approvedCall=null;r.geminiRetryCount=0
        }else{
          r.metrics.toolOnlyCompletions=(r.metrics.toolOnlyCompletions||0)+1
          log('tool_only_completion',{turnId:r.responseTurn.id,id:r.approvedCall})
        }
      }
      r.interrupted=false;log('turn_complete')
    }
    if(c.waitingForInput)log('waiting_for_input');
    if(c.generationComplete){if(r.approved&&r.responseTurn?.firstAudioMs!==undefined)r.gpu?.endTurn();log('generation_complete')}
  }
  if(m.toolCall){for(const fc of m.toolCall.functionCalls||[]){if(r.direct)directReceipt(r,fc);else void askSol(r,fc)}}
  if(m.usageMetadata){log('usage',m.usageMetadata);for(const [from,to] of [['promptTokenCount','geminiPromptTokens'],['responseTokenCount','geminiResponseTokens'],['totalTokenCount','geminiTotalTokens']]){const value=m.usageMetadata[from];if(Number.isSafeInteger(value)&&value>=0)r.metrics[to]=Math.max(r.metrics[to]||0,value)}}
  if(m.goAway){r.metrics.geminiGoAway=(r.metrics.geminiGoAway||0)+1;log('provider_go_away',{timeLeft:m.goAway.timeLeft})}
}

function connectGemini(r,token,handle){
  if(!Number.isFinite(r.tokenRequestMs))r.tokenRequestMs=performance.now()
  const ws=new WebSocket(ENDPOINT+'?access_token='+encodeURIComponent(token));r.ws=ws;ws.binaryType='arraybuffer';let order=Promise.resolve()
  clearTimeout(r.connectTimer)
  r.connectTimer=setTimeout(()=>{if(current===r&&r.ws===ws&&!r.ready)void recoverGemini(r,ws,1006)},18000)
  ws.onopen=()=>{if(current!==r||r.ws!==ws)return;send(r,{setup:setupForSession(handle,false,false,Boolean(r.direct))});log('setup_sent',{model:MODEL,voice:'Aoede',captureRate:r.ctx.sampleRate})}
  ws.onmessage=e=>{order=order.then(()=>{if(current!==r||r.ws!==ws)return;const s=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);handleMessage(r,JSON.parse(s))}).catch(e=>{if(current!==r||r.ws!==ws)return;const code=e instanceof SyntaxError?1:e?.message==='invalid_native_audio'?2:e?.message==='gpu_missing'?3:9;r.metrics.protocolErrorCode=code;finish(r,'Error en el controlador audiovisual ('+code+').')})}
  ws.onerror=()=>{if(current===r&&r.ws===ws)void recoverGemini(r,ws,1006)}
  ws.onclose=e=>{if(current!==r||r.ws!==ws)return;log('socket_close',{code:e.code});if([1000,1001,1006,1011,1012,1013].includes(e.code))void recoverGemini(r,ws,e.code);else finish(r,'Sesión cerrada por Gemini ('+e.code+').')}
}
async function recoverGemini(r,ws,code,recoveryMode){
  if(current!==r||r.ws!==ws||r.geminiRecovering&&!r.ready&&r.provisioningGemini)return
  if(r.direct){abortDirect(r,'gemini_disconnected');r.directVad=undefined;r.directRing=[]}
  if(recoveryMode!=='orphan'&&r.nativeReplay)releaseNativeReplay(r,r.nativeReplay)
  resetPhysicalWatch(r);r.nativeCapture=undefined;r.captureRing=[];r.previousActivityEndAt=undefined;r.lastPhysicalVoiceAt=undefined
  r.ready=false;r.geminiRecovering=true;r.provisioningGemini=true;clearTimeout(r.connectTimer);clearDelegationWatch(r);clearSpeechWatch(r)
  r.metrics.geminiCloseCode=code
  const incomplete=Boolean(r.calls.size||r.approved||r.activityTurn&&!r.activityTurn.outcome&&r.activityTurn.providerDoneMs===undefined)
  const resume=!incomplete&&!recoveryMode?r.resumeHandle:undefined
  if(incomplete){closeTurn(r.activityTurn,'gemini_disconnected');closeTurn(r.responseTurn,'gemini_disconnected');cancel(r,null,'gemini_disconnected');clearAudio(r)}
  r.approved=false;r.approvedCall=null;r.interrupted=false;r.activityTurn=null;r.turnTiming=null;r.activityEndedAt=null;r.activityOpen=false;r.failedActivity=false;r.resumeHandle=undefined;r.toolReceipts=new Map()
  r.ws=null;try{ws?.close()}catch{}
  notify({phase:'connecting',message:recoveryMode==='orphan'?'Recuperando tu última intervención…':recoveryMode==='orphan_cancel'?'Reconectando Sarah. Repite cuando vuelva a escuchar.':incomplete?'Reconectando Sarah. Repite tu última frase cuando vuelva.':'Recuperando conexión de voz de Sarah…'})
  try{
    // Bounded failure recovery, not a call-duration limit. Fresh token every attempt.
    while(current===r&&(r.geminiRetryCount||0)<3){
      const attempt=(r.geminiRetryCount||0)+1;r.geminiRetryCount=attempt
      if(attempt>1)await new Promise(resolve=>setTimeout(resolve,attempt*1500))
      if(current!==r)return
      const handle=attempt===1?resume:undefined
      r.metrics.geminiReconnects=(r.metrics.geminiReconnects||0)+1
      try{
        if(recoveryMode&&Number.isFinite(r.tokenRequestMs)){const delay=Math.max(0,r.tokenRequestMs+TOKEN_SPACING_MS-performance.now());if(delay)await new Promise(resolve=>setTimeout(resolve,delay))}
        if(current!==r)return
        r.tokenRequestMs=performance.now()
        const res=await fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:r.access,freeProject:true,recoverGemini:true,...(r.direct?{directTurn:true}:{}),...(handle?{resumeHandle:handle}:{})}),cache:'no-store',signal:AbortSignal.timeout(15000)})
        const issued=await res.json()
        if(current!==r)return
        if(!res.ok||typeof issued.token!=='string'||!issued.token.startsWith('auth_tokens/'))throw Error('gemini_recovery_denied')
        r.metrics[handle?'geminiResumptions':'geminiFreshConnections']=(r.metrics[handle?'geminiResumptions':'geminiFreshConnections']||0)+1
        r.provisioningGemini=false;connectGemini(r,issued.token,handle);return
      }catch{r.metrics.geminiReconnectFailures=(r.metrics.geminiReconnectFailures||0)+1}
    }
    if(current===r)finish(r,'No se pudo recuperar la conexión de Gemini. La conversación se conserva.')
  }finally{r.provisioningGemini=false}
}
async function start(access){
  if(current)return;
  if(!access){notify({phase:'ended',message:'Acceso privado no disponible.'});return}
  evidence=[];origin=performance.now();
  const r={access,direct:true,metrics:{micChunks:0,micSamples:0,solCalls:0,solResults:0,audioChunks:0,discardedAudio:0,nativeInterruptions:0},mode:'sol-gpu',ready:false,interrupted:false,approved:false,sources:new Set(),calls:new Map(),next:0};
  current=r;notify({phase:'connecting',message:'Conectando audio y GPU de Sarah…',muted:false,level:0,gpuVideo:false,gpuLabel:''});
  try{
    r.ctx=new AudioContext();await r.ctx.resume();
    r.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if(current!==r){r.stream.getTracks().forEach(t=>t.stop());return}
    await r.ctx.audioWorklet.addModule('/eco-native-capture.js');
    if(current!==r)return;
    r.worklet=new AudioWorkletNode(r.ctx,'eco-native-capture');const src=r.ctx.createMediaStreamSource(r.stream),mute=r.ctx.createGain();r.src=src;mute.gain.value=0;src.connect(r.worklet);r.worklet.connect(mute);mute.connect(r.ctx.destination);
    r.worklet.port.onmessage=e=>{if(current!==r)return;const a=e.data;let sq=0;for(const x of a)sq+=x*x;const now=performance.now();if(!r.lastMeter||now-r.lastMeter>250){r.lastMeter=now;notify({level:Math.min(1,Math.sqrt(sq/a.length)*5)})}if(r.geminiRecovering&&!r.ready)r.metrics.geminiDroppedCaptureChunks=(r.metrics.geminiDroppedCaptureChunks||0)+1;if(replayMicGate(r,sq/a.length>0.0001))return;if(r.ready){r.metrics.micChunks++;r.metrics.micSamples+=a.length;if(sq/a.length>0.0001)r.metrics.voicedChunks=(r.metrics.voicedChunks||0)+1;r.metrics.maxCaptureGapMs=Math.max(r.metrics.maxCaptureGapMs||0,r.captureAt?Math.round(now-r.captureAt):0);r.captureAt=now;if(r.ws.bufferedAmount>512000){finish(r,'Red saturada');return}const data=encode(a,r.ctx.sampleRate);const frame={data,ms:a.length/r.ctx.sampleRate*1000,at:now,voiced:sq/a.length>0.0001};if(r.direct){directMic(r,frame,sq>0?10*Math.log10(sq/a.length):-100);return}if(!r.nativeReplay&&!r.muted)rememberNativeCapture(r,frame);send(r,{realtimeInput:{audio:{data,mimeType:'audio/pcm;rate=16000'}}});if(!r.nativeReplay&&!r.muted)observePhysicalCapture(r,frame,sq>0?10*Math.log10(sq/a.length):-100)}};
    r.tokenRequestMs=performance.now();const provisioning=await fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:access,freeProject:true,directTurn:true}),cache:'no-store'});
    const issued=await provisioning.json();if(current!==r)return;
    if(!provisioning.ok||typeof issued.token!=='string'||!issued.token.startsWith('auth_tokens/')){if(provisioning.status===401&&issued.error==='lingora_access_denied')notify({accessRejected:true});log('token_failure',{status:provisioning.status,providerStatus:issued.providerStatus??null,error:issued.error??'invalid_token'});finish(r,'Sarah no pudo conectar ('+(issued.error||provisioning.status)+(issued.providerStatus?' · Google '+issued.providerStatus:'')+').');return}
    log('token_issued',{model:MODEL});
    const canvas=getCanvas();if(!canvas||!issued.gpu)throw Error('gpu_canvas_unavailable');
    const renewGpu=async()=>{
      for(let attempt=0;attempt<4;attempt++){
        if(current!==r)throw Error('call_ended');
        const res=await fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:access,recoverGpu:true}),cache:'no-store',signal:AbortSignal.timeout(10000)});
        const data=await res.json();if(res.ok&&data.gpu)return data.gpu;
        if(res.status!==409&&res.status!==503)throw Error('gpu_recovery_denied');
        if(attempt<3)await new Promise(resolve=>setTimeout(resolve,600*(2**attempt)));
      }throw Error('gpu_recovery_unavailable');
    };
    r.gpu=new GeminiGpuOutput(r.ctx,canvas,issued.gpu,patch=>{if(current===r){if(patch.phase==='listening')completeIfDrained(r);if(patch.phase==='speaking'&&r.responseTurn&&r.responseTurn.playbackMs===undefined)r.responseTurn.playbackMs=stamp()+(patch.playbackLeadMs||0);if(patch.phase==='speaking'&&r.turnTiming&&!r.turnTiming.playbackStarted){r.turnTiming.playbackStarted=true;if(r.turnTiming.activityEnd!==null)metricMax(r,'maxEndToPlaybackMs',performance.now()-r.turnTiming.activityEnd+(patch.playbackLeadMs||0))}notify(patch)}},reason=>{if(current===r){r.metrics.videoFailures=(r.metrics.videoFailures||0)+1;log('video_lane_failure');notify({message:reason})}},renewGpu);
    r.gpu.ready.then(()=>{if(current===r)log('gpu_first_frame',{width:canvas.width,height:canvas.height})}).catch(()=>{});
    connectGemini(r,issued.token);

  }catch(e){finish(r,e?.name==='NotAllowedError'?'Permite el micrófono en Chrome para hablar con Sarah.':'No se pudo conectar: '+(e?.name||'error'))}
}
function stop(){if(current)finish(current,'Llamada finalizada')}
function toggleMute(){if(!current?.stream)return;const tracks=current.stream.getAudioTracks();const muted=tracks.some(t=>t.enabled);tracks.forEach(t=>t.enabled=!muted);current.muted=muted;if(muted){if(current.direct){if(current.activityOpen)send(current,{realtimeInput:{activityEnd:{}}});current.activityOpen=false;abortDirect(current,'muted');current.directVad=undefined;current.directRing=[];current.approved=false;current.approvedCall=null;clearAudio(current)}resetPhysicalWatch(current);current.captureRing=[];current.nativeCapture=undefined}notify({muted,message:muted?'Micrófono silenciado':'Te escucho…'})}
return {start,stop,toggleMute,evidence:()=>evidence.slice()}
}
