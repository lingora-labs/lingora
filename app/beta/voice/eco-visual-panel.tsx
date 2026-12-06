'use client'
import React,{useEffect,useRef,useState} from 'react'
import type {SpeechPlayer} from './speech-player'
import type {MicStatus} from './use-voice'
import {EcoVisualOutput} from './eco-visual-output'
import {loadSarahAsset} from './eco-asset'
import {reportEcoDiagnostic,parseEcoDiagnostic,type EcoStage} from './eco-diagnostics'
type Props={player:SpeechPlayer|null;voiceMode:boolean;voiceStatus:MicStatus;startVoice:()=>Promise<void>;stopVoice:()=>Promise<void>;onClose:()=>void}
export function EcoVisualPanel(props:Props){
  const latest=useRef(props);latest.current=props
  const frame=useRef<HTMLIFrameElement|null>(null)
  const port=useRef<MessagePort|null>(null)
  const output=useRef<EcoVisualOutput|null>(null)
  const generation=useRef(0)
  const abort=useRef<AbortController|null>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
  const stage=useRef<EcoStage>('asset')
  const started=useRef(0)
  const [status,setStatus]=useState<'loading'|'active'|'error'>('loading')
  const [notice,setNotice]=useState('Preparando a Sarah…')
  const release=()=>{
    generation.current++;abort.current?.abort();abort.current=null
    if(timer.current)clearTimeout(timer.current)
    timer.current=null
    latest.current.player?.attachVisual(null)
    void latest.current.stopVoice()
    output.current?.close();output.current=null
    port.current?.postMessage({type:'close'});port.current?.close();port.current=null
  }
  const fail=(why:string)=>{release();setStatus('error');setNotice(why)}
  const close=()=>{release();latest.current.onClose()}
  useEffect(()=>()=>release(),[])
  useEffect(()=>{
    if(status==='active'&&(props.voiceStatus==='denied'||props.voiceStatus==='unavailable'))
      fail('No se pudo abrir el micrófono. Comprueba el permiso y el dispositivo antes de volver a llamar.')
  },[status,props.voiceStatus])
  const load=async()=>{
    const target=frame.current?.contentWindow
    if(!target)return
    release()
    const id=++generation.current,controller=new AbortController();abort.current=controller
    stage.current='asset';started.current=performance.now()
    const channel=new MessageChannel();port.current=channel.port1
    channel.port1.onmessage=e=>{
      if(id!==generation.current)return
      const diagnostic=parseEcoDiagnostic(e.data?.diagnostic)
      if(diagnostic){stage.current=diagnostic.stage;reportEcoDiagnostic(diagnostic)}
      if(e.data?.type==='stage')return
      if(e.data?.type==='ready'){
        if(timer.current)clearTimeout(timer.current);timer.current=null
        const visual=new EcoVisualOutput(channel.port1,why=>{reportEcoDiagnostic({stage:'playback',code:'renderer',elapsedMs:Math.min(600000,performance.now()-started.current)});fail(why)});output.current=visual
        const player=latest.current.player
        if(!player){fail('No se pudo iniciar la voz de Sarah.');return}
        player.attachVisual(visual);setStatus('active');setNotice('Conectando el micrófono…')
        void latest.current.startVoice().catch(()=>{if(id===generation.current)fail('No se pudo iniciar la conversación.')})
      }else if(e.data?.type==='error'){
        const detail=diagnostic?` [${diagnostic.stage}: ${diagnostic.code}]`:''
        fail('No se pudo iniciar el vídeo de Sarah. La llamada se ha detenido.'+detail)
      }
    }
    channel.port1.start()
    timer.current=setTimeout(()=>{if(id===generation.current){reportEcoDiagnostic({stage:stage.current,code:'timeout',elapsedMs:performance.now()-started.current});fail('Sarah no pudo conectarse. ['+stage.current+': timeout]')}},75000)
    try{
      const {bytes,sceneBytes,version}=await loadSarahAsset(controller.signal)
      if(id!==generation.current)return
      target.postMessage({type:'eco-init',version,bytes,sceneBytes},'*',[channel.port2,bytes,sceneBytes])
    }catch(error){
      if(id===generation.current){reportEcoDiagnostic({stage:'asset',code:'invalid_asset',elapsedMs:performance.now()-started.current});fail(error instanceof Error?error.message:'No se pudo conectar con Sarah.')}
    }
  }
  const button:React.CSSProperties={border:'1px solid var(--teal)',borderRadius:24,padding:'12px 18px',color:'var(--teal)',background:'var(--card)',fontWeight:700,cursor:'pointer',minHeight:48}
  const connected=status==='active'&&(props.voiceStatus==='listening'||props.voiceStatus==='hearing')
  return <section role="dialog" aria-modal="true" aria-label="Videollamada Sarah · ECO" data-testid="eco-visual-panel"
    style={{position:'fixed',inset:0,zIndex:75,background:'#10263a',color:'white',display:'flex',flexDirection:'column'}}>
    <header style={{padding:16,display:'flex',justifyContent:'space-between',alignItems:'center'}}><strong>Sarah · LINGORA</strong><span>ECO</span></header>
    <div style={{height:'50dvh',minHeight:220,position:'relative',background:'#10263a'}}>
      {status!=='error'&&<iframe ref={frame} onLoad={()=>void load()} src="/sarah-eco-local.html" title="Sarah"
        sandbox="allow-scripts" allow="autoplay; microphone 'none'; camera 'none'" style={{width:'100%',height:'100%',border:0}}/>}
    </div>
    <p role="status" style={{padding:'0 20px',textAlign:'center'}}>{connected?(props.voiceStatus==='hearing'?'Te escucho…':props.voiceMode?'Puedes hablar con Sarah.':'Micrófono silenciado.'):notice}</p>
    <footer style={{marginTop:'auto',display:'flex',justifyContent:'center',gap:16,padding:'24px 12px',paddingBottom:'max(24px,env(safe-area-inset-bottom))'}}>
      {status==='active'&&<button style={button} aria-pressed={!props.voiceMode} onClick={()=>{if(props.voiceMode)void latest.current.stopVoice();else void latest.current.startVoice()}}>{props.voiceMode?'Silenciar':'Activar micrófono'}</button>}
      <button style={button} onClick={close}>Colgar</button>
    </footer>
  </section>
}
