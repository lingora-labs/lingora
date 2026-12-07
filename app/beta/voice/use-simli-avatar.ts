'use client'
// Optional renderers consume only the Tutor output. Anam returns synchronized
// audio/video; the original WebRTC audio remains available as the fallback.
import {useCallback,useEffect,useRef,useState} from 'react'
import {FlashHeadSession} from './flashhead-session'
type AvatarStatus='off'|'starting'|'live'|'error'
type AvatarClient={start():Promise<void>;stop():Promise<void>;listenToMediastreamTrack(t:MediaStreamTrack):void;ClearBuffer():void;on(event:string,cb:(value?:unknown)=>void):void}
interface Deps{flashhead?:()=>boolean;flashTurnLock?:(v:boolean)=>void;getAccessCode:()=>string|undefined;getTrack:()=>MediaStreamTrack|null;getMentor:()=>string;callActive:()=>boolean;routeAudio:(useSimli:boolean)=>void}
const LIMIT_MS=245_000
export function useSimliAvatar(deps:Deps){
  const latest=useRef(deps);latest.current=deps
  const client=useRef<AvatarClient|null>(null)
  const flash=useRef<FlashHeadSession|null>(null)
  const [playing,setPlaying]=useState(false)
  const local=useRef<{dispose:()=>void;interrupt:()=>boolean}|null>(null)
  const attempt=useRef(0)
  const expiry=useRef<ReturnType<typeof setTimeout>|null>(null)
  const [status,setStatus]=useState<AvatarStatus>('off')
  const [audioRoute,setAudioRoute]=useState<'original'|'avatar'>('original')
  const [message,setMessage]=useState<string|null>(null)
  const clearExpiry=()=>{if(expiry.current){clearTimeout(expiry.current);expiry.current=null}}
  const stop=useCallback(()=>{
    attempt.current++
    flash.current?.dispose();flash.current=null;setPlaying(false)
    local.current?.dispose();local.current=null
    clearExpiry()
    // Restore LINGORA audio FIRST. Closing Simli must never silence the canonical call.
    latest.current.routeAudio(false)
    setAudioRoute('original')
    const active=client.current;client.current=null
    if(active){try{active.ClearBuffer()}catch{}void active.stop().catch(()=>{})}
    setStatus('off');setMessage(null)
  },[])
  const primeFlashHead=useCallback((track:MediaStreamTrack)=>{
    if(!latest.current.flashhead?.()||flash.current)return
    const pin=latest.current.getAccessCode();if(!pin){setStatus('error');setMessage('Falta autorización de la prueba FlashHead.');return}
    try{flash.current=new FlashHeadSession(track,pin,{status:(s,m)=>{setStatus(s);setMessage(m)},playing:setPlaying,turnLock:v=>latest.current.flashTurnLock?.(v)})}
    catch(e){setStatus('error');setMessage(e instanceof Error?e.message:'No se pudo capturar la voz del Tutor.')}
  },[])
  const start=useCallback(async(video:HTMLVideoElement|null,audio:HTMLAudioElement|null)=>{
    if(latest.current.flashhead?.()){
      if(!video||!flash.current){setStatus('error');setMessage('No hay pista de voz para FlashHead.');return}
      latest.current.routeAudio(true);setAudioRoute('avatar');try{flash.current.attach(video)}catch(e){setStatus('error');setMessage(e instanceof Error?e.message:'FlashHead no disponible.')};return
    }
    if(status==='starting'||status==='live')return
    const track=latest.current.getTrack()
    if(!video||!audio||!track||track.readyState!=='live'||!latest.current.callActive()){
      setMessage('Inicia primero una llamada y comprueba que oyes al Tutor.')
      setStatus('error');return
    }
    const mentor=latest.current.getMentor()
    const id=++attempt.current
    setStatus('starting');setMessage('Conectando vídeo de prueba de '+mentor+'…')
    // The user explicitly clicks to authorize sending ONLY the generated Tutor speech to Simli.
    try{
      if(mentor.toLowerCase()==='sarah'){
        const tokenResponse=await fetch('/api/call/anam',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accessCode:latest.current.getAccessCode(),consent:true}),cache:'no-store'})
        if(!tokenResponse.ok)throw new Error('Sarah audiovisual no disponible. La voz del Tutor continúa.')
        const {sessionToken,maxSeconds}=await tokenResponse.json() as {sessionToken?:string;maxSeconds?:number}
        const expiresAt=Date.now()+Math.min(170,maxSeconds??170)*1000
        if(!sessionToken||attempt.current!==id||!latest.current.callActive())return
        const host=video.parentElement?.querySelector<HTMLDivElement>('[data-local-avatar]')
        if(!host)throw new Error('No se encontró el escenario audiovisual.')
        const frame=document.createElement('iframe')
        frame.src='/sarah-anam.html';frame.allow="autoplay; microphone 'none'";frame.title='Sarah · vídeo generativo'
        frame.style.cssText='width:100%;height:100%;border:0;display:block'
        let disposed=false
        let rejectPending:(reason:Error)=>void=()=>{}
        let timer:ReturnType<typeof setTimeout>|undefined
        const fail=()=>{
          if(disposed||attempt.current!==id)return
          local.current?.dispose();local.current=null
          clearExpiry()
          latest.current.routeAudio(false);setAudioRoute('original');setStatus('error')
          setMessage('El vídeo de Sarah se interrumpió. La voz del Tutor continúa.')
        }
        const listener=(e:MessageEvent)=>{
          if(e.origin!==location.origin||e.source!==frame.contentWindow)return
          if(e.data?.type==='avatar-error')fail()
        }
        local.current={interrupt:()=>{try{return (frame.contentWindow as (Window & {interruptSarah?:()=>boolean})|null)?.interruptSarah?.()??false}catch{return false}},dispose:()=>{disposed=true;clearTimeout(timer);window.removeEventListener('message',listener);rejectPending(new Error('Sesión cerrada'));try{(frame.contentWindow as (Window & {stopSarah?:()=>void})|null)?.stopSarah?.()}catch{}frame.remove()}}
        window.addEventListener('message',listener)
        await new Promise<void>((resolve,reject)=>{
          rejectPending=reject
          timer=setTimeout(()=>reject(new Error('El vídeo de Sarah no respondió.')),30000)
          frame.onload=()=>{
            if(disposed)return
            const target=frame.contentWindow as (Window & {startSarah?:(token:string,stream:MediaStream)=>Promise<void>})|null
            if(!target?.startSarah){reject(new Error('Motor audiovisual no cargado.'));return}
            target.startSarah(sessionToken,new MediaStream([track])).then(resolve,reject)
          }
          host.appendChild(frame)
        })
        clearTimeout(timer)
        if(disposed||attempt.current!==id||!latest.current.callActive())return
        // startSarah resolves only at an idle source boundary, with Anam muted.
        // Switch both outputs in one task, before a new Tutor turn is forwarded.
        latest.current.routeAudio(true)
        try{(frame.contentWindow as (Window & {activateSarah?:()=>void})|null)?.activateSarah?.()}catch{throw new Error('No se pudo activar la salida audiovisual.')}
        setAudioRoute('avatar');setStatus('live');setMessage(null)
        expiry.current=setTimeout(()=>{if(attempt.current===id){local.current?.dispose();local.current=null;latest.current.routeAudio(false);setAudioRoute('original');setStatus('off');setMessage('Sesión de vídeo terminada. La voz continúa.')}},Math.max(0,expiresAt-Date.now()))
        return
      }
      const res=await fetch('/api/call/avatar',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({mentor,consent:true}),cache:'no-store'})
      if(!res.ok){
        let code='avatar_unavailable'
        try{code=(await res.json() as {error?:string}).error??code}catch{}
        throw new Error(code==='avatar_not_configured'?
          'Prueba preparada. Falta conectar la cuenta gratuita de Simli y seleccionar una plantilla para '+mentor+'.':
          code==='avatar_limit'?'La cuenta Simli alcanzó su límite de sesión o minutos.':'El avatar externo no está disponible. La llamada continúa.')
      }
      const data=await res.json() as {session_token?:string;maxSeconds?:number}
      if(!data.session_token)throw new Error('Simli no devolvió una sesión válida.')
      if(attempt.current!==id||!latest.current.callActive())return
      const sdk=await import('simli-client')
      if(attempt.current!==id||!latest.current.callActive())return
      // The previous implementation switched audible tracks mid-utterance whenever
      // Simli emitted "speaking". On mobiles this can cut initial phonemes, repeat
      // packets or cause vinyl-skip-like glitches. Keep the SAME original WebRTC
      // output audible from the first to the last frame; Simli is video-only.
      // Lipsync offset still requires measurement, never claim verified alignment.
      video.muted=true;audio.muted=true;audio.volume=0
      latest.current.routeAudio(false);setAudioRoute('original')
      video.playsInline=true;video.autoplay=true
      const instance=new sdk.SimliClient(data.session_token,video,audio,null,sdk.LogLevel.ERROR,'livekit') as AvatarClient
      client.current=instance
      const restoreAudio=()=>{
        if(client.current!==instance)return
        audio.muted=true;audio.volume=0
        latest.current.routeAudio(false)
        setAudioRoute('original')
      }
      instance.on('speaking',()=>{
        if(client.current!==instance||attempt.current!==id||!latest.current.callActive())return
        // Some SDK transports attach/change their audio element after start.
        // Enforce video-only output for the entire session and prevent duplicate sound.
        audio.muted=true;audio.volume=0
        setMessage(null)
      })
      instance.on('error',()=>{
        restoreAudio()
        if(client.current===instance){
          client.current=null;setStatus('error')
          setMessage('El vídeo se interrumpió. La voz principal sigue activa.')
          void instance.stop().catch(()=>{})
        }
      })
      instance.on('stop',()=>{
        restoreAudio()
        if(client.current===instance){
          client.current=null;setStatus('off')
          setMessage('La sesión de vídeo terminó. La llamada continúa.')
        }
      })
      await instance.start()
      audio.muted=true;audio.volume=0
      if(attempt.current!==id||!latest.current.callActive()){if(client.current===instance)client.current=null;void instance.stop().catch(()=>{});return}
      const currentTrack=latest.current.getTrack()
      if(currentTrack!==track||currentTrack?.readyState!=='live'){
        throw new Error('La pista de voz cambió. Reactiva el vídeo después de reconectar.')
      }
      instance.listenToMediastreamTrack(track) // the Tutor OUTPUT, never the student's microphone.
      setStatus('live')
      setMessage('Vídeo conectado · voz WebRTC continua. Sincronía labial pendiente de medición.')
      // Cap test usage; provider also enforces maxSessionLength. All three mentors share 50 free minutes.
      expiry.current=setTimeout(()=>{
        if(client.current===instance){
          attempt.current++;client.current=null
          try{instance.ClearBuffer()}catch{}
          latest.current.routeAudio(false)
          setAudioRoute('original')
          void instance.stop().catch(()=>{})
          setStatus('off');setMessage('Terminó la sesión gratuita de avatar; la conversación de voz continúa.')
        }
      },Math.min(LIMIT_MS,(data.maxSeconds??240)*1000))
    }catch(err){
      if(attempt.current!==id)return
      local.current?.dispose();local.current=null
      const current=client.current;client.current=null
      latest.current.routeAudio(false)
      setAudioRoute('original')
      if(current)void current.stop().catch(()=>{})
      setStatus('error')
      setMessage(err instanceof Error?err.message:'No se pudo iniciar el avatar. La llamada continúa.')
    }
  },[status])
  const clearOnInterrupt=useCallback(()=>{
    // Preserve the call; clear stale generated video/audio on student interruption.
    if(flash.current)return flash.current.interrupt()
    if(local.current)return local.current.interrupt()
    const active=client.current
    if(!active)return false
    try{active.ClearBuffer();return true}catch{return false}
  },[])
  useEffect(()=>()=>{attempt.current++;flash.current?.dispose();flash.current=null;local.current?.dispose();local.current=null;clearExpiry();latest.current.routeAudio(false);const c=client.current;client.current=null;if(c)void c.stop().catch(()=>{})},[])
  return {status,message,start,stop,clearOnInterrupt,audioRoute,primeFlashHead,playing,flashBusy:()=>flash.current?.busy??false,flashReport:()=>flash.current?.report()??''}
}

