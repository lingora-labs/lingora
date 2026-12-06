'use client'
import React,{useEffect,useRef,useState} from 'react'
import type {SpeechPlayer} from './speech-player'
import type {MicStatus} from './use-voice'
import {EcoVisualOutput} from './eco-visual-output'
type Props={player:SpeechPlayer|null;voiceMode:boolean;voiceStatus:MicStatus;startVoice:()=>Promise<void>;stopVoice:()=>Promise<void>;onClose:()=>void}
export function EcoVisualPanel(props:Props){
  const latest=useRef(props);latest.current=props
  const frame=useRef<HTMLIFrameElement|null>(null)
  const portRef=useRef<MessagePort|null>(null)
  const output=useRef<EcoVisualOutput|null>(null)
  const generation=useRef(0)
  const [asset,setAsset]=useState<File|null>(null)
  const [scene,setScene]=useState<File|null>(null)
  const [version,setVersion]=useState('3.00')
  const [mounted,setMounted]=useState(false)
  const [status,setStatus]=useState<'setup'|'loading'|'ready'|'active'|'error'>('setup')
  const [notice,setNotice]=useState('Carga el archivo neuronal .p de la Sarah original. No se utiliza un personaje de demostración.')
  const [approved,setApproved]=useState(false)
  const stop=()=>{
    generation.current++
    latest.current.player?.attachVisual(null)
    void latest.current.stopVoice()
    output.current?.close();output.current=null
    portRef.current?.close();portRef.current=null
  }
  const close=()=>{stop();latest.current.onClose()}
  useEffect(()=>()=>{stop()},[])
  useEffect(()=>{
    if(status==='active'&&(props.voiceStatus==='denied'||props.voiceStatus==='unavailable')){
      stop();setStatus('error');setNotice('No se pudo abrir el micrófono. La videollamada se ha detenido.')
    }
  },[status,props.voiceStatus])
  const load=async()=>{
    if(!asset||!frame.current?.contentWindow||status!=='loading')return
    const id=++generation.current
    const channel=new MessageChannel();portRef.current=channel.port1
    channel.port1.onmessage=e=>{
      if(generation.current!==id)return
      if(e.data?.type==='ready'){
        setStatus('ready');setNotice('Motor visual iniciado. Comprueba que el rostro corresponde a Sarah y activa la conversación.')
        output.current=new EcoVisualOutput(channel.port1,why=>{stop();setStatus('error');setNotice(why)})
      }else if(e.data?.type==='error'){
        setStatus('error');setNotice(String(e.data.message??'No se pudo cargar el avatar.').slice(0,240));stop()
      }
    }
    channel.port1.start()
    try{
      const bytes=await asset.arrayBuffer(), sceneBytes=scene?await scene.arrayBuffer():undefined
      if(generation.current!==id)return
      const transfer:Transferable[]=[channel.port2,bytes];if(sceneBytes)transfer.push(sceneBytes)
      frame.current?.contentWindow?.postMessage({type:'eco-init',version,bytes,sceneBytes},'*',transfer)
    }catch{stop();setStatus('error');setNotice('No se pudo leer el activo de Sarah.')}
  }
  const launch=async()=>{
    const o=output.current,p=latest.current.player
    if(!o||!p||!approved||status!=='ready')return
    p.attachVisual(o);setStatus('active');setNotice('Conversación audiovisual local · prueba de ingeniería')
    try{await latest.current.startVoice()}catch{stop();setStatus('error');setNotice('No se pudo iniciar la conversación.')}
  }
  const button:React.CSSProperties={border:'1px solid var(--teal)',borderRadius:12,padding:'9px 12px',color:'var(--teal)',background:'transparent',fontWeight:700,cursor:'pointer'}
  return <section data-testid="eco-visual-panel" style={{borderTop:'1px solid var(--border)',padding:10,background:'var(--card)',maxHeight:'65vh',overflowY:'auto'}}>
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <strong>Sarah · laboratorio audiovisual local</strong>
      <button style={button} onClick={close}>Finalizar</button>
    </div>
    <p role="status" style={{fontSize:12}}>{notice}</p>
    {status==='setup'&&<>
      <p style={{fontSize:12}}>Evaluación interna de Flexatar, sin licencia comercial confirmada. La creación inicial requiere el activo .p generado desde la foto de Sarah.</p>
      <a href="https://flexatar.com/?v=2" target="_blank" rel="noreferrer" style={{color:'var(--teal)'}}>Crear activo neuronal en Flexatar</a>
      <label style={{display:'block',margin:'10px 0',fontSize:12}}>Archivo neuronal original de Sarah (.p)
        <input type="file" accept=".p" onChange={e=>setAsset(e.target.files?.[0]??null)} style={{display:'block',maxWidth:'100%'}}/>
      </label>
      <label style={{display:'block',fontSize:12}}>Escena de Sarah (.bin, opcional; en su ausencia se usa una escena de evaluación)
        <input type="file" accept=".bin" onChange={e=>setScene(e.target.files?.[0]??null)} style={{display:'block',maxWidth:'100%'}}/>
      </label>
      <label style={{display:'block',margin:'8px 0',fontSize:12}}>Versión del activo
        <select value={version} onChange={e=>setVersion(e.target.value)}><option value="3.00">3.00</option><option value="2.00">2.00</option></select>
      </label>
      <button style={button} disabled={!asset||asset.size<1024||asset.size>40*1024*1024} onClick={()=>{setStatus('loading');setNotice('Cargando el motor neuronal. Activa el sonido dentro del escenario cuando esté preparado.');setMounted(true)}}>Cargar Sarah</button>
    </>}
    {mounted&&status!=='error'&&<iframe ref={frame} onLoad={()=>void load()} src="/sarah-eco-local.html" title="Renderizador local de Sarah" sandbox="allow-scripts" allow="autoplay; microphone 'none'; camera 'none'" style={{width:'100%',height:'clamp(210px,32vh,360px)',border:0,borderRadius:12,background:'#10263a'}}/>}
    {status==='ready'&&<div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>
      <label style={{fontSize:12}}><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> Confirmo que veo a Sarah, no un rostro genérico.</label>
      <button style={button} disabled={!approved||!props.player} onClick={()=>void launch()}>Iniciar videollamada de prueba</button>
    </div>}
    {status==='error'&&<button style={button} onClick={()=>{setMounted(false);setApproved(false);setStatus('setup');setNotice('Selecciona nuevamente el activo original de Sarah.')}}>Reintentar configuración</button>}
  </section>
}
