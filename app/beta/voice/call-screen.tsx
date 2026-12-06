'use client'
// 7.6 R2 — the call, as the student sees it: who is on the line, what is happening, and the way to hang up.
// Mentor-agnostic (the name comes from the active mentor). The chat stays visible and usable above it.
import type { CallPhase } from './use-call'
import type { ListenStatus } from './call-listener'
import type { PlayerState } from './speech-player'
import {useRef} from 'react'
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

export function CallScreen({ phase, listen, partial, level, speakerLevel=0, realSpeaking=false, muted, loading, state, mentorName, avatar, error, onHangUp, onMute, report, onDismissReport, t }: {
  phase: CallPhase; listen: ListenStatus; partial: string; level: number; speakerLevel?: number; realSpeaking?: boolean; muted: boolean; loading: boolean
  state: PlayerState | null; mentorName: string; avatar?: AvatarControls; error: string | null; onHangUp: () => void; onMute: () => void; report?: string | null; onDismissReport?: () => void; t: (s: string) => string
}) {
  const videoRef=useRef<HTMLVideoElement>(null)
  const avatarAudioRef=useRef<HTMLAudioElement>(null)
  const videoActive=avatar?.status==='starting'||avatar?.status==='live'
  if (phase === 'idle' && report) return <ReportPanel report={report} onClose={onDismissReport ?? (() => {})} t={t} />
  if (phase === 'idle') return null
  const speaking = realSpeaking || state?.status === 'playing' || state?.status === 'paused'
  const label = phase === 'connecting' ? t('Llamando…')
    : phase === 'reconnecting' ? t('Reconectando…')
    : phase === 'error' ? (error ?? t('La llamada no está disponible'))
    : muted ? t('Micrófono silenciado')
    : speaking ? `${mentorName} ${t('habla — habla tú para interrumpirla')}`
    : loading ? `${mentorName} ${t('está pensando…')}`
    : listen === 'hearing' ? t('Te escucho…')
    : listen === 'transcribing' ? t('Un momento…')
    : t('Habla cuando quieras')
  const bars = Math.max(0, Math.min(5, Math.round((level + 60) / 8)))
  return (
    <>
    <div style={{display:videoActive?'block':'none',position:'fixed',zIndex:48,
      top:'max(54px, env(safe-area-inset-top))',left:0,right:0,margin:'0 auto',width:'100%',maxWidth:760,
      height:'50dvh',overflow:'hidden',borderRadius:'0 0 18px 18px',
      border:'1px solid rgba(0,201,167,.3)',background:'#08111c',boxShadow:'0 10px 40px rgba(0,0,0,.55)'}}
      data-testid="call-video-stage" aria-label={t('Avatar audiovisual de prueba')}>
      <video ref={videoRef} muted autoPlay playsInline data-testid="call-simli-video"
        style={{display:'block',opacity:avatar?.status==='live'?1:0,width:'100%',height:'100%',objectFit:'cover',objectPosition:'center 25%'}}/>
      {avatar?.status==='starting'&&
        <div role="status" style={{display:'grid',placeItems:'center',height:'100%',padding:24,color:'#fff',fontSize:15}}>
          {t('Conectando vídeo de prueba…')}
        </div>}
      <div style={{position:'absolute',left:12,bottom:12,padding:'6px 10px',borderRadius:16,
        background:'rgba(6,13,24,.8)',color:'#fff',fontSize:12}}>
        {mentorName.toLowerCase()==='alex'?'Alex · identidad no binaria · avatar de catálogo':
         mentorName+' · avatar de catálogo (prueba gratuita)'}
      </div>
    </div>
    <audio ref={avatarAudioRef} muted autoPlay playsInline style={{display:'none'}} aria-hidden/>
    <div role="region" aria-label={t('Llamada')} data-testid="call-screen" data-phase={phase}
      style={{ position:'fixed', left:0, right:0, bottom:0, zIndex:50, padding:'10px 12px calc(10px + env(safe-area-inset-bottom))', background:'var(--bg-elevated, #0f172a)', borderTop:'1px solid var(--border)', display:'flex', alignItems:'center', gap:8,flexWrap:'wrap' }}>
      {!videoActive&&<CallAvatar mentorName={mentorName} speakerLevel={speakerLevel} speaking={speaking}/>}
      {avatar?.message&&<div role="status" data-testid="avatar-trial-status"
        style={{flexBasis:'100%',fontSize:11,color:'var(--teal)',overflowWrap:'anywhere'}}>{avatar.message}</div>}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:13, fontWeight:700, color:'var(--text)' }} aria-live="polite" data-testid="call-status">{label}</div>
        <div style={{ fontSize:12, color:'var(--muted)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }} data-testid="call-partial">{partial || ' '}</div>
      </div>
      <span aria-hidden style={{ display:'inline-flex', gap:2, alignItems:'flex-end', height:18 }}>{[0, 1, 2, 3, 4].map(i => <span key={i} style={{ width:3, height:4 + i * 3, borderRadius:2, background: i < bars ? 'var(--teal)' : 'var(--border)' }} />)}</span>
      {avatar&&<button type="button" data-testid="call-avatar-toggle"
        disabled={phase!=='live'||avatar.status==='starting'}
        onClick={()=>{
          if(avatar.status==='live')avatar.stop()
          else void avatar.start(videoRef.current,avatarAudioRef.current)
        }}
        title={avatar.status==='live'?'Detener vídeo de prueba':'Enviar solo la voz generada del Tutor a Simli para una prueba de lipsync. No se envía el micrófono del alumno.'}
        style={{height:44,padding:'0 10px',borderRadius:22,border:'1px solid var(--teal)',
          background:videoActive?'rgba(0,201,167,.25)':'transparent',color:'var(--teal)',cursor:'pointer',fontSize:11,fontWeight:700}}>
        {avatar.status==='live'?t('Cerrar vídeo'):t('Vídeo beta')}
      </button>}
      <button type="button" data-testid="call-mute" aria-pressed={muted} onClick={onMute} style={{ height:44, padding:'0 14px', borderRadius:22, border:'1px solid var(--border)', background:'transparent', color:'var(--text)', cursor:'pointer', fontSize:12, fontWeight:700 }}>{muted ? t('Activar mic') : t('Silenciar')}</button>
      <button type="button" data-testid="call-hangup" onClick={onHangUp} style={{ height:44, padding:'0 18px', borderRadius:22, border:'none', background:'#dc2626', color:'#fff', cursor:'pointer', fontSize:13, fontWeight:800 }}>{t('Colgar')}</button>
    </div>
    </>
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
