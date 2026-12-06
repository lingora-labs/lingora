'use client'
// LINGORA 7.7 — optional, video-only SIMLI free-trial overlay.
// The existing OpenAI CALL audio stays the ONLY audible output. This hook is never a Tutor.
import {useCallback,useEffect,useRef,useState} from 'react'
type AvatarStatus='off'|'starting'|'live'|'error'
type AvatarClient={start():Promise<void>;stop():Promise<void>;listenToMediastreamTrack(t:MediaStreamTrack):void;ClearBuffer():void;on(event:string,cb:(value?:unknown)=>void):void}
interface Deps{getTrack:()=>MediaStreamTrack|null;getMentor:()=>string;callActive:()=>boolean}
const LIMIT_MS=240_000
export function useSimliAvatar(deps:Deps){
  const latest=useRef(deps);latest.current=deps
  const client=useRef<AvatarClient|null>(null)
  const attempt=useRef(0)
  const expiry=useRef<ReturnType<typeof setTimeout>|null>(null)
  const [status,setStatus]=useState<AvatarStatus>('off')
  const [message,setMessage]=useState<string|null>(null)
  const clearExpiry=()=>{if(expiry.current){clearTimeout(expiry.current);expiry.current=null}}
  const stop=useCallback(()=>{
    attempt.current++
    clearExpiry()
    const active=client.current;client.current=null
    if(active){try{active.ClearBuffer()}catch{}void active.stop().catch(()=>{})}
    setStatus('off');setMessage(null)
  },[])
  const start=useCallback(async(video:HTMLVideoElement|null,audio:HTMLAudioElement|null)=>{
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
      // Simli's audio output is MUTED. The existing CALL track plays as before, exactly once.
      video.muted=true;audio.muted=true;audio.volume=0
      video.playsInline=true;video.autoplay=true
      const instance=new sdk.SimliClient(data.session_token,video,audio,null,sdk.LogLevel.ERROR,'livekit') as AvatarClient
      client.current=instance
      instance.on('stop',()=>{if(client.current===instance){client.current=null;setStatus('off');setMessage('La sesión de vídeo terminó. La llamada continúa.') }})
      await instance.start()
      if(attempt.current!==id||!latest.current.callActive()){if(client.current===instance)client.current=null;void instance.stop().catch(()=>{});return}
      const currentTrack=latest.current.getTrack()
      if(currentTrack!==track||currentTrack?.readyState!=='live'){
        throw new Error('La pista de voz cambió. Reactiva el vídeo después de reconectar.')
      }
      instance.listenToMediastreamTrack(track) // the Tutor OUTPUT, never the student's microphone.
      setStatus('live');setMessage(null)
      // Cap test usage; provider also enforces maxSessionLength. All three mentors share 50 free minutes.
      expiry.current=setTimeout(()=>{
        if(client.current===instance){
          attempt.current++;client.current=null
          try{instance.ClearBuffer()}catch{}
          void instance.stop().catch(()=>{})
          setStatus('off');setMessage('Se completó el límite de cuatro minutos de esta prueba de vídeo.')
        }
      },Math.min(LIMIT_MS,(data.maxSeconds??240)*1000))
    }catch(err){
      if(attempt.current!==id)return
      const current=client.current;client.current=null
      if(current)void current.stop().catch(()=>{})
      setStatus('error')
      setMessage(err instanceof Error?err.message:'No se pudo iniciar el avatar. La llamada continúa.')
    }
  },[status])
  const clearOnInterrupt=useCallback(()=>{
    // Preserve the call; clear stale generated video/audio on student interruption.
    try{client.current?.ClearBuffer()}catch{}
  },[])
  useEffect(()=>()=>{attempt.current++;clearExpiry();const c=client.current;client.current=null;if(c)void c.stop().catch(()=>{})},[])
  return {status,message,start,stop,clearOnInterrupt}
}
