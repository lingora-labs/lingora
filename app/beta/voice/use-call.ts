'use client'
// CALL 7.7 — One continuous WebRTC connection, with an enforceable tool boundary.
// The realtime transport listens and vocalizes. GPT-6.1 LINGORA Tutor still owns EVERY answer.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CallUtterance, ListenStatus } from './call-listener'
import type { PlayerState } from './speech-player'
import { useSimliAvatar } from './use-simli-avatar'
import { floatToPcm16, pcm16ChunksToWavBase64, resampleLinear, CALL_SAMPLE_RATE, CALL_ACOUSTIC_MAX_SECONDS } from '../../../lib/voice/call/protocol'
import { parseTutorToolResponse, requestTutorViaRealtime, speakSovereignReply, type SpanishAccent } from '../../../lib/voice/call/realtime-protocol'
import { LiveTranscriptWindow, delegatedSpokenChunks, NATURAL_CALL_CLIENT_CAP_MS } from '../../../lib/voice/call/live-protocol'

export type CallPhase = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error'
interface CallDeps {
  mentor: () => string
  language: () => string | undefined
  isLoading: () => boolean
  /** Canonical Tutor call: the reply comes from /api/chat, NOT from the voice transport. */
  sendTurn: (u: CallUtterance, signal: AbortSignal, onSegment?: (text: string) => void) => Promise<string | undefined>
  onBargeIn: (heard: string) => void
  onPlayerState?: (s: PlayerState) => void
}
interface CallRuntime {
  pc: RTCPeerConnection
  mode: 'classic' | 'natural'
  liveText: LiveTranscriptWindow
  liveUsedSeconds: number
  liveDelegationOffsetMs:number
  liveSilentTicks:number
  avatarClears:number
  liveTimer: ReturnType<typeof setTimeout> | null
  liveStartedAt: number
  channel: RTCDataChannel
  mic: MediaStream
  audio: HTMLAudioElement
  voiceRegion: SpanishAccent
  remoteAudioTrack: MediaStreamTrack | null
  micCtx: AudioContext | null
  micSource: MediaStreamAudioSourceNode | null
  micProcessor: ScriptProcessorNode | null
  micGain: GainNode | null
  speakerCtx: AudioContext | null
  speakerSource: MediaStreamAudioSourceNode | null
  analyser: AnalyserNode | null
  silentGain: GainNode | null
  meter: ReturnType<typeof setInterval> | null
  reconnectTimeout: ReturnType<typeof setTimeout> | null
  lock: {release():Promise<void>} | null
  turn: AbortController | null
  sequence: number
  stopped: boolean
  speaking: boolean
  audioPending: boolean
  speechQueue: string[]
  speechActive: boolean
  pre: Int16Array[]
  preSamples: number
  clip: Int16Array[]
  clipSamples: number
  overflow: boolean
  currentWav: string | null
  startedAt: number
  endedAt: number
  asrAt: number
  interruptions: number
  interruptedThisTurn: boolean
  bargeHeard: string
  turnStarts: number[]
  voiceStarts: number[]
  heard: string
  muted: boolean
}
const MAX_SAMPLES=CALL_SAMPLE_RATE*CALL_ACOUSTIC_MAX_SECONDS
const PREROLL=CALL_SAMPLE_RATE/3
const emit=(c:CallRuntime,e:unknown)=>{if(!c.stopped&&c.channel.readyState==='open')c.channel.send(JSON.stringify(e))}
const resetClip=(c:CallRuntime)=>{c.clip=[];c.clipSamples=0;c.overflow=false}
function receiveSample(c:CallRuntime,pcm:Int16Array){
  if(c.stopped||c.muted)return
  c.pre.push(pcm);c.preSamples+=pcm.length
  while(c.preSamples>PREROLL&&c.pre.length>1){const first=c.pre.shift();if(first)c.preSamples-=first.length}
  if(c.speechActive&&!c.overflow){
    if(c.clipSamples+pcm.length>MAX_SAMPLES)c.overflow=true
    else{c.clip.push(pcm);c.clipSamples+=pcm.length}
  }
}
function asCallUtterance(c:CallRuntime,transcript:string):CallUtterance {
  const now=performance.now(), end=c.endedAt||now
  return {
    text:transcript,
    audioWavBase64:c.currentWav,
    asrMs:Math.max(0,Math.round(now-end)),
    voicedMs:Math.max(0,Math.round(end-c.startedAt)),
    durationMs:Math.max(0,Math.round(end-c.startedAt)),
    endedAt:now,
    interruption:c.interruptedThisTurn?{heard:c.bargeHeard}:null,
    speechEndAt:end,commitAt:end,transcriptAt:now,
  }
}
/** Automatic speech detection and player are NOT independent authors. No local text classifier. */
export function useCall(deps:CallDeps){
  const d=useRef(deps);d.current=deps
  const r=useRef<CallRuntime|null>(null)
  // A call may be cancelled before the browser grants the microphone or returns an SDP answer.
  // Incrementing the generation invalidates every in-flight asynchronous continuation.
  const startGeneration=useRef(0)
  const opening=useRef(false)
  const startAbort=useRef<AbortController|null>(null)
  const avatarAccessCode=useRef<string|undefined>(undefined)
  const flashMode=useRef(false)
  const flashTurnLocked=useRef(false)
  const [flashWaiting,setFlashWaiting]=useState(false)
  const [visualEngine,setVisualEngine]=useState<'legacy'|'flashhead'>('legacy')
  const avatar=useSimliAvatar({
    flashhead:()=>flashMode.current,
    flashTurnLock:v=>{flashTurnLocked.current=v;setFlashWaiting(v);const c=r.current;if(c&&!c.stopped&&flashMode.current)c.mic.getAudioTracks().forEach(t=>{t.enabled=!v&&!c.muted})},
    getAccessCode:()=>avatarAccessCode.current,
    getTrack:()=>r.current?.remoteAudioTrack??null,
    getMentor:()=>d.current.mentor(),
    callActive:()=>Boolean(r.current&&!r.current.stopped),
    // Anam owns the synchronized output only after its idle-boundary handover.
    routeAudio:(useAvatarAudio:boolean)=>{const c=r.current;if(c&&!c.stopped){if(flashMode.current)c.audio.muted=true;else c.audio.muted=useAvatarAudio}},
  })
  // Video is an explicit caller choice, not a hidden third-party opt-in.
  const [engineActive,setEngineActive]=useState<'classic'|'natural'>('classic')
  const [voiceRegion,setVoiceRegion]=useState<SpanishAccent>('es-ES')
  const [naturalStatus,setNaturalStatus]=useState<{
    enabled:boolean;voices:Record<string,Record<string,boolean>>;billedPerActiveMinuteUSD:number
  }>({enabled:false,voices:{},billedPerActiveMinuteUSD:0.05})
  useEffect(()=>{
    const ctl=new AbortController()
    void fetch('/api/call/live',{signal:ctl.signal,cache:'no-store'})
      .then(r=>r.ok?r.json():null)
      .then((v:{enabled?:boolean;voices?:Record<string,Record<string,boolean>>;billedPerActiveMinuteUSD?:number}|null)=>{
        if(!ctl.signal.aborted&&v)setNaturalStatus({
          enabled:v.enabled===true,voices:v.voices??{},
          billedPerActiveMinuteUSD:v.billedPerActiveMinuteUSD??0.05,
        })
      }).catch(()=>{})
    return ()=>ctl.abort()
  },[])
  const [videoWanted,setVideoWanted]=useState(false)
  const [remoteReady,setRemoteReady]=useState(false)
  const [phase,setPhase]=useState<CallPhase>('idle')
  const [listen,setListen]=useState<ListenStatus>('off')
  const [partial,setPartial]=useState('')
  const [level,setLevel]=useState(-100)
  const [speakerLevel,setSpeakerLevel]=useState(0)
  const [speaking,setSpeaking]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const [muted,setMuted]=useState(false)
  const [report,setReport]=useState<string|null>(null)

  const hangUp=useCallback(()=>{
    startGeneration.current++
    opening.current=false
    startAbort.current?.abort()
    startAbort.current=null
    const visualReport=avatar.flashReport()
    avatar.stop()
    avatarAccessCode.current=undefined
    const c=r.current
    r.current=null
    if(c){
    if(c.mode==='natural')emit(c,{type:'session.close',event_id:'lingora_hangup'})
    c.stopped=true;c.sequence++;c.turn?.abort()
    if(c.turnStarts.length||visualReport){
      const intervals=c.turnStarts.map((at,i)=>c.voiceStarts[i]?Math.round(c.voiceStarts[i]-at):null)
      const observed=intervals.filter((n):n is number=>n!==null&&n>=0)
      const median=observed.length?[...observed].sort((a,b)=>a-b)[Math.floor(observed.length/2)]:null
      setReport('LINGORA · '+(c.mode==='natural'?'GPT-Live conversación continua':'CALL clásico por turnos')+' · '+c.turnStarts.length+' delegaciones, '+observed.length+' con inicio de salida de voz.\n'+
        'Mediana desde petición del Tutor hasta evento de voz: '+(median??'sin medición')+' ms.\n'+
        'La métrica no es latencia física de altavoz ni valida pronunciación.\n'+
        'Interrupciones detectadas: '+c.interruptions+'.\n'+
        'Vaciados efectivos del búfer del avatar: '+c.avatarClears+'.'+(c.mode==='natural'?'\nGPT-Live: '+(c.liveUsedSeconds||'sin evento de uso')+' s informados por el proveedor; '+(c.liveStartedAt?Math.round((performance.now()-c.liveStartedAt)/1000):0)+' s de reloj local. Tarifa activa $0,05/min; espera $0,02/min; no es factura.':'')+(visualReport?'\n'+visualReport:''))
    }
    if(c.liveTimer)clearTimeout(c.liveTimer)
    if(c.reconnectTimeout)clearTimeout(c.reconnectTimeout)
    void c.lock?.release().catch(()=>{})
    c.channel.onmessage=null;c.channel.onopen=null;c.channel.onclose=null
    try{c.channel.close()}catch{}
    try{c.pc.close()}catch{}
    c.mic.getTracks().forEach(t=>t.stop())
    c.audio.pause();c.audio.srcObject=null;c.audio.remove()
    if(c.meter)clearInterval(c.meter)
    c.micProcessor?.disconnect();c.micSource?.disconnect();c.micGain?.disconnect()
    c.speakerSource?.disconnect();c.analyser?.disconnect();c.silentGain?.disconnect()
    void c.micCtx?.close().catch(()=>{})
    void c.speakerCtx?.close().catch(()=>{})
    c.clip=[];c.pre=[];c.currentWav=null;c.speechQueue=[]
    }
    // Clear the error screen even if getUserMedia failed before CallRuntime existed.
    flashMode.current=false;flashTurnLocked.current=false;setFlashWaiting(false);setVisualEngine('legacy');setEngineActive('classic');setVideoWanted(false);setRemoteReady(false);setError(null);setListen('off');setPartial('');setSpeakerLevel(0);setLevel(-100);setSpeaking(false);setMuted(false);setPhase('idle')
  },[avatar.stop])

  const start=useCallback(async(video=false,region:SpanishAccent='es-ES',engine:'classic'|'natural'='classic',accessCode?:string)=>{
    if(r.current||opening.current)return
    opening.current=true
    avatarAccessCode.current=engine==='natural'?accessCode:undefined
    flashMode.current=video&&engine==='natural';setVisualEngine(flashMode.current?'flashhead':'legacy')
    setVideoWanted(video);setRemoteReady(false);setVoiceRegion(region);setEngineActive(engine)
    const generation=++startGeneration.current
    const cancelled=()=>generation!==startGeneration.current
    setError(null);setReport(null);setPhase('connecting')
    let mic:MediaStream|null=null,pc:RTCPeerConnection|null=null
    try{
      // Ask for the microphone immediately in the click handler, before awaiting a network call.
      mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false})
      if(cancelled()){mic.getTracks().forEach(t=>t.stop());return}
      const ctl=new AbortController();startAbort.current=ctl
      let realtimeToken:string|null=null
      // The paid Live API is never invoked by the established default CALL.
      if(engine==='classic'){
        const res=await fetch('/api/call/webrtc',{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json'},
          body:JSON.stringify({mentor:d.current.mentor(),language:d.current.language(),voiceRegion:region})})
        if(cancelled()){mic?.getTracks().forEach(t=>t.stop());return}
        if(!res.ok)throw new Error('El servicio de llamadas en tiempo real no está disponible ('+res.status+').')
        const j=await res.json() as {token?:string}
        if(cancelled()){mic?.getTracks().forEach(t=>t.stop());return}
        if(typeof j.token!=='string'||!j.token)throw new Error('No se pudo iniciar una sesión de llamada segura.')
        realtimeToken=j.token
      }
      pc=new RTCPeerConnection()
      pc.addTrack(mic.getAudioTracks()[0],mic)
      const channel=pc.createDataChannel('oai-events')
      const audio=document.createElement('audio');audio.autoplay=true;audio.muted=flashMode.current;audio.setAttribute('playsinline','true')
      audio.style.display='none';document.body.appendChild(audio)
      const c:CallRuntime={pc,mode:engine,liveText:new LiveTranscriptWindow(),liveUsedSeconds:0,liveDelegationOffsetMs:-1,liveSilentTicks:0,avatarClears:0,liveTimer:null,liveStartedAt:0,channel,mic,audio,voiceRegion:region,remoteAudioTrack:null,micCtx:null,micSource:null,micProcessor:null,micGain:null,
        speakerCtx:null,speakerSource:null,analyser:null,silentGain:null,meter:null,reconnectTimeout:null,lock:null,turn:null,sequence:0,stopped:false,
        speaking:false,audioPending:false,speechQueue:[],speechActive:false,pre:[],preSamples:0,clip:[],clipSamples:0,overflow:false,currentWav:null,
        startedAt:0,endedAt:0,asrAt:0,interruptions:0,interruptedThisTurn:false,bargeHeard:'',turnStarts:[],voiceStarts:[],heard:'',muted:false}
      r.current=c
      const startCapture=()=>{
        try{
          const ctx=new AudioContext({sampleRate:CALL_SAMPLE_RATE});c.micCtx=ctx
          const source=ctx.createMediaStreamSource(mic!);c.micSource=source
          const processor=ctx.createScriptProcessor(2048,1,1);c.micProcessor=processor
          const gain=ctx.createGain();gain.gain.value=0;c.micGain=gain
          processor.onaudioprocess=e=>{
            const data=e.inputBuffer.getChannelData(0)
            const samples=resampleLinear(data,ctx.sampleRate,CALL_SAMPLE_RATE)
            receiveSample(c,floatToPcm16(samples))
          }
          source.connect(processor);processor.connect(gain);gain.connect(ctx.destination)
          void ctx.resume()
        }catch{ /* No fake acoustic claims when capture is unavailable. Live dialogue still works. */ }
      }
      if(engine==='classic')startCapture() // GPT-Live is already full-duplex; no second local VAD.
      const startMeter=(stream:MediaStream)=>{
        try{
          const ctx=new AudioContext();c.speakerCtx=ctx
          const source=ctx.createMediaStreamSource(stream);c.speakerSource=source
          const analyser=ctx.createAnalyser();analyser.fftSize=512;c.analyser=analyser
          const gain=ctx.createGain();gain.gain.value=0;c.silentGain=gain
          source.connect(analyser);analyser.connect(gain);gain.connect(ctx.destination)
          const buf=new Uint8Array(analyser.fftSize)
          c.meter=setInterval(()=>{
            if(c.stopped)return
            analyser.getByteTimeDomainData(buf)
            let sq=0;for(const b of buf){const f=(b-128)/128;sq+=f*f}
            const value=Math.sqrt(sq/buf.length)
            if(c.mode==='natural'){
              // Real output-track energy, not transcript arrival, owns the voice activity UI.
              if(value>0.016){
                c.liveSilentTicks=0
                if(!c.speaking){
                  c.speaking=true;c.interruptedThisTurn=false;setSpeaking(true)
                  if(c.turnStarts.length>c.voiceStarts.length)c.voiceStarts.push(performance.now())
                }
              }
              else if(++c.liveSilentTicks>5&&c.speaking){c.speaking=false;setSpeaking(false)}
            }
            setSpeakerLevel((c.mode==='natural'||c.speaking)?Math.min(1,value*11):0)
          },65)
          void ctx.resume()
        }catch{ /* Avatar remains neutral if browser cannot measure audio. */ }
      }
      pc.ontrack=e=>{
        if(c.stopped)return
        const stream=e.streams[0]??new MediaStream([e.track]);c.remoteAudioTrack=stream.getAudioTracks()[0]??null;audio.srcObject=stream
        if(flashMode.current&&c.remoteAudioTrack)avatar.primeFlashHead(c.remoteAudioTrack)
        setRemoteReady(Boolean(c.remoteAudioTrack))
        void audio.play().catch(()=>setError('La reproducción está bloqueada. Toca la pantalla para activar el sonido.'))
        startMeter(stream)
      }
      pc.onconnectionstatechange=()=>{
        if(c.stopped)return
        if(pc!.connectionState==='connected'){
          if(c.reconnectTimeout)clearTimeout(c.reconnectTimeout)
          c.reconnectTimeout=null;setPhase('live')
        }else if(pc!.connectionState==='disconnected'){
          setPhase('reconnecting')
          if(c.reconnectTimeout)clearTimeout(c.reconnectTimeout)
          c.reconnectTimeout=setTimeout(()=>{
            if(!c.stopped&&pc!.connectionState!=='connected'){
              hangUp();setError('La conexión se perdió. Vuelve a llamar.');setPhase('error')
            }
          },3500)
        }else if(pc!.connectionState==='failed'){
          hangUp();setError('La conexión se perdió. Vuelve a llamar.');setPhase('error')
        }
      }
      // The voice is a strict reader: queued segments are words already authored by GPT-6.1.
      // Never produce a model-authored acknowledgment or a second teaching response.
      const pumpSpeech=()=>{
        if(c.stopped||c.audioPending||c.speaking||!c.speechQueue.length||c.channel.readyState!=='open')return
        const next=c.speechQueue.shift()!
        const speak=speakSovereignReply(next,c.voiceRegion)
        if(speak){c.audioPending=true;emit(c,speak)}
      }
      const queueSpeech=(text:string)=>{
        if(c.stopped||!text.trim())return
        c.speechQueue.push(text)
        pumpSpeech()
      }
      const onMessage=(event:{type?:string;delta?:string;response?:{output?:unknown[]};item?:unknown;
        start_ms?:number;end_ms?:number;offset_ms?:number;usage?:{seconds?:number};
        delegation?:{id?:string;target?:string}})=>{
        if(c.stopped)return
        if(c.mode==='natural'){
          switch(event.type){
            case 'session.started':
              setListen('listening');break
            case 'session.input_transcript.delta':
              c.liveText.append(event)
              // Clear pending facial frames ONCE on a real barge-in, never on every
              // transcript fragment (which made the avatar stutter frame-by-frame).
              if(!flashMode.current){
                if(c.speaking&&!c.interruptedThisTurn){
                  c.interruptedThisTurn=true;c.interruptions++
                  if(avatar.clearOnInterrupt())c.avatarClears++
                }
              }
              if(typeof event.delta==='string')setPartial(t=>(t+event.delta).slice(-350))
              setListen('hearing')
              // New audio after a delegation supersedes outdated backend work.
              if(!flashMode.current&&c.turn&&typeof event.start_ms==='number'&&
                event.start_ms>c.liveDelegationOffsetMs+350){
                c.sequence++;c.turn.abort();c.turn=null
              }
              break
            case 'session.output_transcript.delta':
              if(typeof event.delta==='string')c.heard+=event.delta
              setListen('listening');break
            case 'session.delegation.created':{
              if(event.delegation?.target!=='client'||typeof event.delegation.id!=='string'||
                 !/^item_[\w-]{4,128}$/.test(event.delegation.id))break
              const id=event.delegation.id,at=event.offset_ms??0
              c.liveDelegationOffsetMs=at
              // Silent, non-pedagogical status while the sovereign Tutor works.
              emit(c,{type:'session.thinking.append',event_id:'lingora_pending_'+(++c.sequence),
                delegation_id:id,content:''})
              const revision=c.sequence
              // Transcript events can trail a delegation request slightly.
              setTimeout(()=>{
                if(c.stopped||c.sequence!==revision)return
                const words=c.liveText.takeUntil(at)
                if(!words?.text){
                  emit(c,{type:'session.commentary.append',event_id:'lingora_unheard_'+revision,
                    delegation_id:id,
                    content:'No hay transcripción suficiente para dar una respuesta fiable. Pide una repetición breve.'})
                  return
                }
                const ctl=new AbortController();c.turn=ctl
                c.asrAt=performance.now();c.turnStarts.push(c.asrAt)
                c.heard='';setPartial('');setListen('transcribing')
                const now=performance.now()
                const u:CallUtterance={
                  text:words.text,audioWavBase64:null,asrMs:0,voicedMs:0,durationMs:0,endedAt:now,
                  interruption:null,speechEndAt:now,commitAt:now,transcriptAt:now,
                }
                let streamCount=0
                const appendApproved=(text:string)=>{
                  if(c.stopped||ctl.signal.aborted||c.sequence!==revision)return
                  for(const content of delegatedSpokenChunks(text)){
                    emit(c,{type:'session.commentary.append',
                      event_id:'lingora_tutor_'+revision+'_'+(++streamCount),delegation_id:id,content})
                  }
                  setListen('listening')
                }
                // Speak the first verified Tutor sentence while the rest streams.
                // Never have GPT-Live invent a long bridging explanation.
                void d.current.sendTurn(u,ctl.signal,appendApproved).then(reply=>{
                  if(c.stopped||ctl.signal.aborted||c.sequence!==revision)return
                  if(!streamCount){
                    if(typeof reply==='string'&&reply.trim())appendApproved(reply)
                    else setError('El Tutor no entregó una respuesta verificable.')
                  }
                }).catch(()=>{
                  if(!c.stopped&&!ctl.signal.aborted)setError('El Tutor no completó la delegación.')
                }).finally(()=>{if(c.turn===ctl)c.turn=null})
              },250)
              break
            }
            case 'session.usage.updated':{
              const seconds=event.usage?.seconds
              if(typeof seconds==='number'&&Number.isFinite(seconds))
                c.liveUsedSeconds=Math.max(c.liveUsedSeconds,seconds)
              if(c.liveUsedSeconds>=NATURAL_CALL_CLIENT_CAP_MS/1000){
                hangUp();setError('Terminó el límite recomendado del piloto de llamada natural.')
              }
              break
            }
            case 'session.closed':
              hangUp();break
            case 'error':setError('El motor de conversación natural devolvió un error.');break
          }
          return
        }
        switch(event.type){
          case 'input_audio_buffer.speech_started':
            c.speechActive=true;c.startedAt=performance.now();c.currentWav=null;c.interruptedThisTurn=c.speaking||c.audioPending
            c.clip=[...c.pre];c.clipSamples=c.preSamples;c.overflow=false
            c.sequence++;c.turn?.abort();c.turn=null;c.speechQueue=[];if(avatar.clearOnInterrupt())c.avatarClears++
            if(c.speaking||c.audioPending){c.interruptions++;c.bargeHeard=c.heard.slice(-600);d.current.onBargeIn(c.bargeHeard);emit(c,{type:'response.cancel'});emit(c,{type:'output_audio_buffer.clear'})}
            c.speaking=false;c.audioPending=false;c.heard='';setSpeaking(false);setSpeakerLevel(0);setListen('hearing');break
          case 'input_audio_buffer.speech_stopped':
            c.speechActive=false;c.endedAt=performance.now()
            c.currentWav=c.overflow?null:pcm16ChunksToWavBase64(c.clip)||null
            resetClip(c);setListen('transcribing');break
          case 'input_audio_buffer.committed':
            c.asrAt=performance.now();c.turnStarts.push(c.asrAt)
            emit(c,requestTutorViaRealtime());break
          case 'conversation.item.input_audio_transcription.delta':
            if(typeof event.delta==='string')setPartial(t=>t+event.delta);break
          case 'conversation.item.input_audio_transcription.completed':
            setPartial('');break
          case 'response.output_audio_transcript.delta':
          case 'response.audio_transcript.delta':
            if(typeof event.delta==='string')c.heard+=event.delta;break
          case 'output_audio_buffer.started':
            c.speaking=true;setSpeaking(true);setListen('listening')
            c.voiceStarts.push(performance.now());break
          case 'output_audio_buffer.stopped':
          case 'output_audio_buffer.cleared':
            c.audioPending=false;c.speaking=false;setSpeaking(false);setSpeakerLevel(0);pumpSpeech();break
          case 'response.done':{
            const out=event.response?.output??[]
            const candidate=Array.isArray(out)?out.map(parseTutorToolResponse).find(Boolean):null
            if(!candidate)break  // Audio playback response, or refused tool: NEVER synthesize an invented Tutor answer.
            const seq=c.sequence,controller=new AbortController();c.turn=controller
            const u=asCallUtterance(c,candidate.transcript)
            setListen('transcribing')
            let streamedSegments=0
            void d.current.sendTurn(u,controller.signal,segment=>{
              if(c.stopped||controller.signal.aborted||seq!==c.sequence)return
              streamedSegments++
              queueSpeech(segment)
            }).then(reply=>{
              if(c.stopped||controller.signal.aborted||seq!==c.sequence)return
              const text=typeof reply==='string'?reply.trim():''
              if(!text)return
              emit(c,{type:'conversation.item.create',item:{type:'function_call_output',call_id:candidate.callId,output:JSON.stringify({reply:text})}})
              if(!streamedSegments)queueSpeech(text) // JSON fallback; never speak both text and segments
              setListen('listening')
            }).catch(()=>{if(!c.stopped&&!controller.signal.aborted)setError('No se recibió la respuesta del Tutor.')}).finally(()=>{if(c.turn===controller)c.turn=null})
            break
          }
          case 'error':
            setError('El servicio de voz ha rechazado una operación.');break
        }
      }
      channel.onmessage=e=>{try{onMessage(JSON.parse(String(e.data)))}catch{}}
      channel.onopen=()=>{setPhase('live');setListen('listening')}
      channel.onclose=()=>{if(!c.stopped)setError('Se cerró el canal de llamada.')}
      const offer=await pc.createOffer()
      if(cancelled())return
      await pc.setLocalDescription(offer)
      if(cancelled())return
      const answer=engine==='natural'
        ? await fetch('/api/call/live',{
            method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json'},
            body:JSON.stringify({sdp:pc.localDescription?.sdp??offer.sdp,mentor:d.current.mentor(),
              region,acknowledgeBilling:true,accessCode}),
          })
        : await fetch('https://api.openai.com/v1/realtime/calls',{
            method:'POST',signal:ctl.signal,
            headers:{Authorization:'Bearer '+realtimeToken,'Content-Type':'application/sdp'},
            body:pc.localDescription?.sdp??offer.sdp,
          })
      if(cancelled())return
      if(!answer.ok){
        if(engine==='natural'){
          const reason=await answer.json().catch(()=>({error:'unknown'})) as {error?:string}
          throw new Error(reason.error==='native_voice_not_ready'
            ? 'Todavía no existe una voz regional nativa autorizada para este tutor.'
            : reason.error==='trial_access_denied'?'Código de prueba no válido. Abre el enlace autorizado de nuevo.' : 'La prueba GPT-Live no está habilitada o no pudo iniciarse ('+answer.status+').')
        }
        throw new Error('No se pudo negociar la llamada en tiempo real ('+answer.status+').')
      }
      const sdp=engine==='natural'?
        (await answer.json() as {sdp:string}).sdp:
        await answer.text()
      if(cancelled())return
      await pc.setRemoteDescription({type:'answer',sdp})
      if(cancelled())return
      // iOS/Android: prevent the screen from sleeping during a call when supported.
      try{
        const wl=(navigator as unknown as {wakeLock?:{request(t:'screen'):Promise<{release():Promise<void>}>}}).wakeLock
        if(wl&&r.current===c)c.lock=await wl.request('screen')
      }catch{}
      if(engine==='natural'&&!cancelled()){
        c.liveStartedAt=performance.now()
        // Client timer is an emergency stop, not a server-enforced billing cap.
        c.liveTimer=setTimeout(()=>{if(!c.stopped)hangUp()},NATURAL_CALL_CLIENT_CAP_MS)
      }
      if(!cancelled())setPhase('live')
    }catch(e){
      if(cancelled()){
        mic?.getTracks().forEach(t=>t.stop())
        // hangUp already released the current runtime and must retain the idle phase.
        return
      }
      const message=e instanceof Error?e.message:'No se pudo iniciar la llamada.'
      if(r.current)hangUp()
      else{mic?.getTracks().forEach(t=>t.stop());pc?.close()}
      if(video&&engine==='natural'){setVisualEngine('flashhead');setEngineActive('natural');setVideoWanted(true)}
      setError(message)
      setPhase('error')
    }finally{
      if(!cancelled()){
        opening.current=false
        startAbort.current=null
      }
    }
  },[hangUp])

  const toggleMute=useCallback(()=>{
    const c=r.current;if(!c)return
    const m=!c.muted;c.muted=m
    c.mic.getAudioTracks().forEach(t=>{t.enabled=!m&&!flashTurnLocked.current})
    setMuted(m);if(m)setListen('listening')
  },[])
  useEffect(()=>{
    const onVis=()=>{
      const c=r.current
      if(!c||c.stopped||document.visibilityState!=='visible')return
      const wl=(navigator as unknown as {wakeLock?:{request(t:'screen'):Promise<{release():Promise<void>}>}}).wakeLock
      if(wl)void wl.request('screen').then(lock=>{if(r.current===c)c.lock=lock;else void lock.release()}).catch(()=>{})
      void c.audio.play().catch(()=>{})
    }
    document.addEventListener('visibilitychange',onVis)
    return ()=>document.removeEventListener('visibilitychange',onVis)
  },[])
  useEffect(()=>()=>hangUp(),[hangUp])
  useEffect(()=>{if(flashMode.current&&avatar.status==='error'&&phase!=='idle'&&phase!=='error'){const why=avatar.message||'El vídeo FlashHead se interrumpió.';hangUp();setVisualEngine('flashhead');setEngineActive('natural');setVideoWanted(true);setError(why);setPhase('error')}},[avatar.status,avatar.message,phase,hangUp])
  const dismissReport=useCallback(()=>setReport(null),[])
  return {phase,active:phase!=='idle'&&phase!=='error',listen,partial,level,error,muted,report,dismissReport,
    start,hangUp,toggleMute,turnClosed:()=>{},speakerLevel,speaking,avatar,videoWanted,remoteReady,voiceRegion,naturalStatus,engineActive,visualEngine,flashWaiting}
}

