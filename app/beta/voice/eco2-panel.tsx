'use client'
import React,{useEffect,useRef,useState} from 'react'
import type {SpeechPlayer} from './speech-player'
import type {MicStatus} from './use-voice'
import {Eco2Output} from './eco2-output'
type Props={player:SpeechPlayer|null;voiceMode:boolean;voiceStatus:MicStatus;startVoice:()=>Promise<void>;stopVoice:()=>Promise<void>;onClose:()=>void;setMicrophoneEnabled:(on:boolean)=>Promise<void>;draft:string;setDraft:(v:string)=>void;sendDraft:()=>void;busy:boolean}
export function Eco2Panel(props:Props){
  const latest=useRef(props);latest.current=props
  const canvas=useRef<HTMLCanvasElement|null>(null),output=useRef<Eco2Output|null>(null)
  const [status,setStatus]=useState<'loading'|'active'|'error'>('loading')
  const [micMuted,setMicMuted]=useState(false)
  const [notice,setNotice]=useState('Conectando con Sarah…')
  useEffect(()=>{
    let disposed=false
    const controller=new AbortController()
    const cleanup=()=>{latest.current.player?.attachVisual(null);output.current?.close();output.current=null;void latest.current.stopVoice()}
    const fail=(why:string)=>{if(disposed)return;cleanup();setStatus('error');setNotice(why)}
    const timer=setTimeout(()=>fail('Sarah no pudo conectarse. Vuelve a intentarlo.'),45000)
    void(async()=>{
      try{
        const response=await fetch('/api/call/eco2',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true}),signal:controller.signal,cache:'no-store'})
        if(!response.ok){const failure=await response.json().catch(()=>null);throw Error(failure?.error==='eco2_voice_not_configured'?'La voz económica de Sarah necesita activar Inworld.':'Sarah ECO 2 no está disponible en este momento.')}
        const data=await response.json() as {url:string;token:string;maxSeconds:number}
        if(disposed||!canvas.current)return
        const visual=new Eco2Output(canvas.current,data.url,data.token,fail);output.current=visual
        await visual.ready
        if(disposed)return
        clearTimeout(timer)
        if(!latest.current.player)throw Error('No se pudo iniciar la voz de Sarah.')
        latest.current.player.attachVisual(visual);setStatus('active');setNotice('Puedes hablar con Sarah.')
        await latest.current.startVoice()
      }catch(error){if(!disposed)fail(error instanceof Error?error.message:'No se pudo iniciar a Sarah.')}
    })()
    return()=>{disposed=true;controller.abort();clearTimeout(timer);cleanup()}
  },[])
  useEffect(()=>{if(status==='active'&&(props.voiceStatus==='denied'||props.voiceStatus==='unavailable')){setMicMuted(true);setNotice('El micrófono no está disponible. Puedes escribir para hablar con Sarah.')}},[status,props.voiceStatus])
  const close=()=>{latest.current.player?.attachVisual(null);output.current?.close();output.current=null;void latest.current.stopVoice();latest.current.onClose()}
  const button:React.CSSProperties={minHeight:48,padding:'12px 20px',border:'1px solid #00c9a7',borderRadius:24,color:'#d9fff7',background:'#17394a',fontWeight:700,cursor:'pointer'}
  return <section role="dialog" aria-modal="true" aria-label="Videollamada Sarah · ECO 2" data-testid="eco2-panel" style={{position:'fixed',inset:0,zIndex:75,background:'#10263a',color:'white',display:'flex',flexDirection:'column',height:'100dvh'}}>
    <header style={{display:'flex',justifyContent:'space-between',padding:16}}><strong>Sarah · LINGORA</strong><span>ECO 2 · evaluación</span></header>
    <div style={{height:'50dvh',minHeight:220,position:'relative',background:'#10263a'}}>
      <canvas ref={canvas} width={512} height={512} aria-label="Sarah animada en directo" data-testid="eco2-canvas" style={{width:'100%',height:'100%',objectFit:'contain',display:status==='error'?'none':'block'}}/>
      {status!=='active'&&<div role="status" style={{position:'absolute',inset:0,display:'grid',placeItems:'center',padding:24,textAlign:'center'}}>{notice}</div>}
    </div>
    <p aria-live="polite" style={{padding:20,textAlign:'center'}}>{status==='active'?(props.voiceStatus==='denied'||props.voiceStatus==='unavailable'?notice:props.voiceStatus==='hearing'?'Te escucho…':micMuted?'Micrófono silenciado.':'Puedes hablar e interrumpir a Sarah.'):notice}</p>
    {status==='active'&&<form onSubmit={e=>{e.preventDefault();props.sendDraft()}} style={{display:'flex',gap:8,padding:'0 16px'}}><input aria-label="Mensaje para Sarah" placeholder="También puedes escribir…" value={props.draft} onChange={e=>props.setDraft(e.target.value)} style={{flex:1,minWidth:0,padding:12,borderRadius:12,color:'white',background:'#17394a',border:'1px solid #477185'}}/><button type="submit" disabled={props.busy||!props.draft.trim()} style={button}>Enviar</button></form>}
    <footer style={{marginTop:'auto',padding:'20px 12px max(24px,env(safe-area-inset-bottom))',display:'flex',gap:16,justifyContent:'center'}}>
      {status==='active'&&<button type="button" style={button} aria-pressed={micMuted} onClick={()=>{const next=!micMuted;setMicMuted(next);void latest.current.setMicrophoneEnabled(!next)}}>{micMuted?'Activar micrófono':'Silenciar'}</button>}
      <button type="button" style={{...button,background:'#a9293c',borderColor:'#e77487'}} onClick={close}>Colgar</button>
    </footer>
  </section>
}
