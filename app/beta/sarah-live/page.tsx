'use client'
import React,{useEffect,useRef,useState} from 'react'
import {createGeminiSarahSession} from '../voice/gemini-sarah-session'
type Phase='idle'|'connecting'|'listening'|'thinking'|'speaking'|'ended'
type View={phase:Phase;message:string;muted:boolean;level:number}
export default function SarahLivePage(){
  const [view,setView]=useState<View>({phase:'idle',message:'Pulsa llamar para conversar con Sarah.',muted:false,level:0})
  const [ready,setReady]=useState(false)
  const access=useRef('')
  const session=useRef<ReturnType<typeof createGeminiSarahSession>|null>(null)
  useEffect(()=>{
    const value=new URLSearchParams(location.hash.slice(1)).get('access')||''
    if(value){access.current=value;try{sessionStorage.setItem('lingora.sarah.native.access',value)}catch{};history.replaceState(null,'',location.pathname+location.search)}
    else try{access.current=sessionStorage.getItem('lingora.sarah.native.access')||''}catch{}
    setReady(Boolean(access.current))
    session.current=createGeminiSarahSession((patch:Partial<View>)=>setView(v=>({...v,...patch})))
    return()=>{session.current?.stop();session.current=null}
  },[])
  const active=['connecting','listening','thinking','speaking'].includes(view.phase)
  const button:React.CSSProperties={border:'1px solid #4d827b',borderRadius:28,padding:'15px 24px',minHeight:52,fontWeight:750,fontSize:16,color:'#f5faf8',background:'#245d55',cursor:'pointer'}
  return <main style={{position:'fixed',inset:0,overflow:'auto',background:'radial-gradient(ellipse at 50% 32%,#284f50 0%,#142f36 42%,#071820 100%)',color:'#edf6f1',fontFamily:'system-ui,sans-serif',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'space-between',padding:'max(24px,env(safe-area-inset-top)) 20px max(28px,env(safe-area-inset-bottom))',boxSizing:'border-box'}}>
    <header style={{width:'100%',maxWidth:600,display:'flex',justifyContent:'space-between',alignItems:'center'}}><strong style={{letterSpacing:'.16em',fontSize:14}}>LINGORA</strong><a href="/beta" style={{color:'#c4ded5',fontSize:13,textDecoration:'none'}}>Volver al chat</a></header>
    <section style={{width:'100%',maxWidth:470,display:'flex',flexDirection:'column',alignItems:'center',textAlign:'center',gap:12,padding:'22px 0'}}>
      <div style={{width:'min(70vw,34dvh,260px)',aspectRatio:1,borderRadius:'50%',overflow:'hidden',border:'3px solid '+(view.phase==='speaking'?'#7fe7be':'#51766d'),boxShadow:'0 20px 65px #06151b80',background:'#294c4c'}}>
        <img src="/avatars/sarah-rest.webp" alt="Retrato original de Sarah" style={{width:'100%',height:'100%',objectFit:'cover'}}/>
      </div>
      <h1 style={{fontSize:36,fontWeight:650,margin:'7px 0 0'}}>Sarah</h1><p style={{color:'#adcac1',margin:0}}>Tu mentora de LINGORA</p>
      <div style={{fontSize:12,color:'#bfd2ce'}}>Llamada de voz nativa · sin vídeo en esta versión</div>
      <p role="status" aria-live="polite" style={{minHeight:48,fontWeight:600,lineHeight:1.5,fontSize:17,margin:'12px 0 0'}}>{ready?view.message:'Abre el enlace privado de Sarah.'}</p>
      <div aria-hidden style={{height:5,width:100,background:'#34514e',borderRadius:10,overflow:'hidden'}}><div style={{height:'100%',width:Math.round(view.level*100)+'%',background:'#87d8b1',transition:'width 80ms linear'}}/></div>
    </section>
    <footer style={{display:'flex',gap:12,justifyContent:'center',flexWrap:'wrap',width:'100%',maxWidth:600}}>
      {active?<><button style={button} onClick={()=>session.current?.toggleMute()} disabled={view.phase==='connecting'}>{view.muted?'Activar micrófono':'Silenciar'}</button><button style={{...button,background:'#a82d43',borderColor:'#dc7681'}} onClick={()=>session.current?.stop()}>Colgar</button></>:<button style={{...button,minWidth:200,opacity:ready?1:.45}} disabled={!ready} onClick={()=>void session.current?.start(access.current)}>Llamar a Sarah</button>}
    </footer>
  </main>
}
