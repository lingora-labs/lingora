'use client'
// 7.6 R2 — the call, as the student sees it: who is on the line, what is happening, and the way to hang up.
// Mentor-agnostic (the name comes from the active mentor). The chat stays visible and usable above it.
import type { CallPhase } from './use-call'
import type { ListenStatus } from './call-listener'
import type { PlayerState } from './speech-player'
import {useEffect,useRef,useState} from 'react'
import type {useSimliAvatar} from './use-simli-avatar'
type AvatarControls=ReturnType<typeof useSimliAvatar>

/** Crops extracted from the original LINGORA promotional film. Alternating frames react to
 * actual remote audio amplitude; this is NOT phoneme-aligned lip sync. No avatar service in the audio path. */
function CallAvatar({mentorName,speakerLevel,speaking}:{mentorName:string;speakerLevel:number;speaking:boolean}){
  const isSarah=mentorName.toLowerCase().includes('sarah')
  const strength=speaking?Math.max(0,Math.min(1,speakerLevel)):0
  if(!isSarah)return <div aria-hidden style={{width:64,height:64,borderRadius:999,display:'grid',placeItems:'center',
    flexShrink:0,background:'#1b3344',border:'2px solid var(--teal)',fontWeight:800,fontSize:26,color:'#fff'}}>{mentorName.slice(0,1)}</div>
  return <div aria-label="Sarah, avatar reactivo al sonido de la llamada" role="img" title="Fotogramas originales de Sarah. Movimiento reactivo al audio, no sincronización fonética."
    style={{position:'relative',width:64,height:64,flexShrink:0,borderRadius:'50%',overflow:'hidden',border:'2px solid var(--teal)',
      boxShadow:speaking?'0 0 0 3px rgba(0,201,167,.15)':'none',transform:'scale('+(1+strength*.035)+')'}}>
    <img src="/avatars/sarah-rest.webp" alt="" aria-hidden width={64} height={64}
      style={{display:'block',width:'100%',height:'100%',objectFit:'cover'}}/>
    <img src="/avatars/sarah-speaking.webp" alt="" aria-hidden width={64} height={64}
      style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',opacity:speaking?Math.max(.14,Math.min(1,strength*2.7)):0,
        transition:'opacity 80ms linear'}}/>
  </div>
}

export function CallScreen({ phase, listen, partial, level, speakerLevel=0, realSpeaking=false, muted, loading, state, mentorName, avatar, videoWanted=false, remoteReady=false, voiceRegion='es-ES', engineActive='classic', error, onHangUp, onMute, report, onDismissReport, gpuCanvasRef, gpuVideo=false, gpuLabel='', recState, recMessage, t }: {
  phase: CallPhase; listen: ListenStatus; partial: string; level: number; speakerLevel?: number; realSpeaking?: boolean; muted: boolean; loading: boolean
  state: PlayerState | null; mentorName: string; avatar?: AvatarControls; videoWanted?: boolean; remoteReady?: boolean; voiceRegion?: 'es-ES'|'es-MX'; engineActive?: 'classic'|'natural'|'gemini'; gpuCanvasRef?: import('react').Ref<HTMLCanvasElement>; gpuVideo?: boolean; gpuLabel?: string; recState?:string; recMessage?:string; error: string | null; onHangUp: () => void; onMute: () => void; report?: string | null; onDismissReport?: () => void; t: (s: string) => string
}) {
  const videoRef=useRef<HTMLVideoElement>(null)
  const avatarAudioRef=useRef<HTMLAudioElement>(null)
  const autoStarted=useRef(false)
  const [showCaptions,setShowCaptions]=useState(false)
  const videoActive=avatar?.status==='starting'||avatar?.status==='live'
  const showVideo=videoWanted||videoActive||engineActive==='gemini'
  // A single click on "Videollamada" starts CALL, then automatically attaches the
  // authorized Tutor output track to Simli. It never captures the learner's mic for Simli.
  useEffect(()=>{
    if(phase==='idle'){autoStarted.current=false;setShowCaptions(false)}
  },[phase])
  useEffect(()=>{
    if(phase==='live'&&videoWanted&&remoteReady&&!autoStarted.current&&avatar?.status==='off'){
      autoStarted.current=true
      void avatar.start(videoRef.current,avatarAudioRef.current)
    }
  },[phase,videoWanted,remoteReady,avatar?.status,avatar?.start])
  if(phase==='idle'&&report)return <ReportPanel report={report} onClose={onDismissReport??(()=>{})} t={t}/>
  if(phase==='idle')return null
  const speaking=realSpeaking||state?.status==='playing'||state?.status==='paused'
  const label=phase==='connecting'?t('Conectando la llamada…')
    :phase==='reconnecting'?t('Recuperando la conexión…')
    :phase==='error'?(error??t('La llamada no está disponible'))
    :muted?t('Micrófono silenciado')
    :speaking?`${mentorName} ${t('está hablando. Puedes interrumpir cuando quieras.')}`
    :loading?`${mentorName} ${t('está preparando su respuesta…')}`
    :listen==='hearing'?t('Te escucho…')
    :listen==='transcribing'?t('Estoy escuchando tu respuesta…')
    :t('Habla naturalmente; te escucho')
  const isAlex=mentorName.toLowerCase()==='alex'
  const isVideoLive=avatar?.status==='live'||(engineActive==='gemini'&&gpuVideo)
  const bars=Math.max(0,Math.min(5,Math.round((level+60)/8)))
  return (
    <div role="dialog" aria-modal="true" aria-label={t('Llamada con ')+mentorName}
      data-testid="call-screen" data-phase={phase}
      style={{position:'fixed',inset:0,zIndex:70,display:'flex',flexDirection:'column',
        background:'#071120',color:'#f3f8fb',height:'100dvh',overflow:'hidden'}}>
      <header style={{flexShrink:0,display:'flex',alignItems:'center',justifyContent:'space-between',
        gap:10,padding:'max(12px, env(safe-area-inset-top)) 16px 12px',borderBottom:'1px solid rgba(255,255,255,.09)'}}>
        <div style={{fontSize:14,fontWeight:800,letterSpacing:'.04em'}}>LINGORA <span style={{color:'#8ca9b5',fontWeight:500}}>· {engineActive==='gemini'?'LIVE · Gemini':engineActive==='natural'?'LIVE':'CALL clásico'}</span></div>
        <span style={{fontSize:12,color:'#e6f5f4'}}>{mentorName}{isAlex?' · identidad no binaria':''}{engineActive!=='gemini'&&<span style={{fontSize:11,color:'#8de0d5',marginLeft:8}}>{voiceRegion==='es-MX'?'México':'España'} · prueba</span>}</span>
        <span style={{fontSize:11,color:phase==='live'?'#00c9a7':'#adc2ce'}}>{phase==='live'?'● En llamada':phase==='connecting'?'Conectando':'Llamada'}</span>
      </header>

      <section data-testid="call-video-stage" aria-label={showVideo?t('Avatar audiovisual de prueba'):t('Llamada de voz')}
        style={{height:'50dvh',flexShrink:0,position:'relative',width:'100%',maxWidth:780,
          margin:'0 auto',overflow:'hidden',background:'radial-gradient(circle at 50% 35%, #17354e 0%, #0c1d32 50%, #07111e 100%)',
          borderBottom:'1px solid rgba(0,201,167,.24)'}}>
        <video ref={videoRef} muted autoPlay playsInline data-testid="call-simli-video"
          style={{display:'block',width:'100%',height:'100%',objectFit:'cover',objectPosition:'center 20%',
            opacity:engineActive!=='gemini'&&isVideoLive?1:0,transition:'opacity .25s ease'}}/>
        {engineActive==='gemini'&&<canvas ref={gpuCanvasRef} data-testid="sarah-gpu-canvas" aria-label="Vídeo neuronal de Sarah" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain',opacity:gpuVideo?1:0}}/>}
        <div data-local-avatar style={{position:'absolute',inset:0,display:engineActive!=='gemini'&&mentorName.toLowerCase()==='sarah'&&isVideoLive?'block':'none'}}/>
        {!isVideoLive&&<div style={{position:'absolute',inset:0,display:'flex',flexDirection:'column',
          justifyContent:'center',alignItems:'center',gap:14,padding:18,textAlign:'center'}}>
          {showVideo?<>
            <div style={{fontSize:42,opacity:.85}} aria-hidden>{phase==='connecting'?'◌':'◯'}</div>
            <div style={{fontSize:16,fontWeight:700}}>{mentorName}</div>
            <div style={{fontSize:12,maxWidth:340,lineHeight:1.5,color:'#bdd1dc'}}>
              {engineActive==='gemini'?(phase==='error'?t('Vídeo no disponible'):gpuLabel||t('Esperando los primeros fotogramas reales de la GPU…')):avatar?.status==='starting'?t('Conectando el avatar audiovisual…'):
                avatar?.status==='error'?(avatar.message??t('No se pudo iniciar el vídeo. La llamada de voz continúa.')):
                isAlex?t('Alex todavía no tiene un avatar de catálogo aprobado. La llamada de voz sigue disponible.'):
                phase==='connecting'?t('Estableciendo la llamada. El vídeo se conectará después.'):
                remoteReady?t('Preparando la imagen del Tutor…'):t('Esperando la pista de audio del Tutor…')}
            </div>
          </>:<>
            <CallAvatar mentorName={mentorName} speakerLevel={speakerLevel} speaking={speaking}/>
            <div style={{fontSize:16,fontWeight:700}}>{mentorName}</div>
            <div style={{fontSize:12,color:'#bdd1dc'}}>{t('Llamada de voz · sin transmisión de vídeo')}</div>
          </>}
        </div>}
        {showVideo&&<div style={{position:'absolute',left:12,bottom:12,right:12,display:'flex',
          justifyContent:'space-between',gap:8,alignItems:'center',pointerEvents:'none'}}>
          <span style={{padding:'6px 10px',borderRadius:20,background:'rgba(3,11,22,.78)',
            fontSize:11,color:'#d7ebed'}}>
            {isAlex?'Alex · identidad no binaria':mentorName.toLowerCase()==='sarah'?'Sarah · LINGORA':mentorName+' · avatar de catálogo'}
          </span>
          <span style={{padding:'6px 10px',borderRadius:20,background:'rgba(3,11,22,.78)',
            fontSize:10,color:'#8be3d1'}}>{engineActive==='gemini'?(phase==='error'?t('GPU no conectada'):gpuLabel||'GPU conectando'):isVideoLive?(avatar?.audioRoute==='avatar'?'Audio y vídeo de Anam':'Vídeo Simli · voz WebRTC directa'):'Vídeo de prueba'}</span>
        </div>}
      </section>
      <audio ref={avatarAudioRef} muted autoPlay playsInline aria-hidden style={{display:'none'}}/>

      <section style={{flex:1,minHeight:0,display:'flex',flexDirection:'column',alignItems:'center',
        justifyContent:'center',gap:12,padding:'12px 20px',textAlign:'center',overflowY:'auto'}}>
        <div data-testid="call-status" aria-live="polite" style={{fontSize:16,fontWeight:700,
          maxWidth:560,lineHeight:1.45,color:phase==='error'?'#ffb8b8':'#ecf9f9'}}>{label}</div>
        {avatar?.message&&<div role="status" data-testid="avatar-trial-status"
          style={{maxWidth:560,fontSize:12,color:'#b6dbdf',lineHeight:1.5}}>{avatar.message}</div>}
        <div aria-hidden style={{height:24,display:'flex',alignItems:'flex-end',justifyContent:'center',gap:5}}>
          {[0,1,2,3,4].map(i=><span key={i} style={{width:5,borderRadius:4,height:(5+i*3+(speaking?speakerLevel*15:0))+'px',
            background:i<bars||speaking?'#00c9a7':'#345166',transition:'height 80ms linear'}}/>)}
        </div>
        {showCaptions&&<div data-testid="call-partial" aria-live="off"
          style={{fontSize:13,color:'#acc9d1',maxHeight:78,overflow:'auto'}}>
          {partial||t('La transcripción en directo aparecerá aquí. La conversación completa se conserva en el chat al colgar.')}
        </div>}
        {!showCaptions&&<div style={{fontSize:12,color:'#829fae'}}>{t('El historial se conserva en el chat al terminar la llamada.')}</div>}
      </section>
      {recState&&<div role="status" data-testid="sarah-rec-status" style={{textAlign:'center',color:'#ff8d94',padding:6,fontSize:12}}>{recMessage}</div>}
      <footer style={{flexShrink:0,padding:'10px 12px max(12px, env(safe-area-inset-bottom))',
        borderTop:'1px solid rgba(255,255,255,.1)',background:'#101d30',display:'flex',
        flexWrap:'wrap',gap:8,justifyContent:'center',alignItems:'center'}}>
        {avatar&&<button type="button" data-testid="call-avatar-toggle"
          disabled={phase!=='live'||!remoteReady||avatar.status==='starting'}
          onClick={()=>{
            if(avatar.status==='live')avatar.stop()
            else void avatar.start(videoRef.current,avatarAudioRef.current)
          }}
          title={avatar.status==='live'?t('Detener el avatar'):t('Autorizar el envío de la voz generada por el Tutor al motor audiovisual, nunca la del alumno')}
          style={{height:44,minWidth:98,padding:'0 12px',borderRadius:25,border:'1px solid #00c9a7',
            background:isVideoLive?'rgba(0,201,167,.16)':'transparent',color:'#72e0cb',
            fontSize:12,fontWeight:700,cursor:'pointer',opacity:phase!=='live'||!remoteReady?0.55:1}}>
          {isVideoLive?t('Cerrar vídeo'):avatar.status==='error'?t('Reintentar vídeo'):t('Vídeo beta')}
        </button>}
        {engineActive!=='gemini'&&<button type="button" data-testid="call-captions-toggle" aria-pressed={showCaptions}
          onClick={()=>setShowCaptions(x=>!x)}
          style={{height:44,padding:'0 12px',borderRadius:25,border:'1px solid #3c5269',
            background:showCaptions?'#24384b':'transparent',color:'#d7e5eb',
            fontSize:12,cursor:'pointer'}}>{showCaptions?t('Ocultar texto'):t('Subtítulos')}</button>}
        <button type="button" data-testid="call-mute" aria-pressed={muted} onClick={onMute}
          style={{height:44,padding:'0 14px',borderRadius:25,border:'1px solid #3c5269',
            background:'transparent',color:'#d7e5eb',fontWeight:700,fontSize:12,cursor:'pointer'}}>
          {muted?t('Activar mic'):t('Silenciar')}</button>
        <button type="button" data-testid="call-hangup" onClick={onHangUp}
          style={{height:44,padding:'0 19px',borderRadius:25,border:0,background:'#e02d3b',
            color:'#fff',fontSize:13,fontWeight:800,cursor:'pointer'}}>{t('Colgar')}</button>
      </footer>
    </div>
  )
}

/** R4-M: the numbers of the call that just ended, selectable and copyable, so they can be handed over as they are. */
function ReportPanel({ report, onClose, t }: { report: string; onClose: () => void; t: (s: string) => string }) {
  const copy = () => { try { void navigator.clipboard?.writeText(report) } catch { /* the text stays selectable below */ } }
  return (
    <div role="region" aria-label={t('Mediciones de la llamada')} data-testid="call-report"
      style={{ position:'fixed', left:0, right:0, bottom:0, zIndex:50, padding:'12px 16px calc(12px + env(safe-area-inset-bottom))', background:'var(--bg-elevated, #0f172a)', borderTop:'1px solid var(--border)', display:'flex', flexDirection:'column', gap:8, maxHeight:'60vh' }}>
      <div style={{ fontSize:13, fontWeight:700, color:'var(--text)' }}>{t('Mediciones de la llamada')}</div>
      <textarea readOnly value={report} data-testid="call-report-text" onFocus={e => e.currentTarget.select()}
        style={{ flex:1, minHeight:120, fontFamily:'ui-monospace, monospace', fontSize:11, whiteSpace:'pre', overflow:'auto', color:'var(--text)', background:'transparent', border:'1px solid var(--border)', borderRadius:8, padding:8 }} />
      <div style={{ display:'flex', gap:8 }}>
        <button type="button" data-testid="call-report-copy" onClick={copy} style={{ height:44, padding:'0 14px', borderRadius:22, border:'1px solid var(--teal)', background:'transparent', color:'var(--teal)', cursor:'pointer', fontSize:12, fontWeight:800 }}>{t('Copiar')}</button>
        <button type="button" data-testid="call-report-close" onClick={onClose} style={{ height:44, padding:'0 14px', borderRadius:22, border:'1px solid var(--border)', background:'transparent', color:'var(--text)', cursor:'pointer', fontSize:12, fontWeight:700 }}>{t('Cerrar')}</button>
      </div>
    </div>
  )
}

