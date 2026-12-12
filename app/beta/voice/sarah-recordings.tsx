'use client'
import React from 'react'
import {listSarahRecordings,deleteSarahRecording,downloadSarahFile} from './sarah-forensic-recorder'
type Entry={id:string;startedAt:string;durationMs:number;files:{name:string;blob:Blob;extension:string}[];metadata:unknown}
export function SarahRecordings({current,onClose}:{current?:{record:Entry;saved:boolean};onClose:()=>void}){
 const [items,setItems]=React.useState<Entry[]>([]),[error,setError]=React.useState('')
 const refresh=()=>{void listSarahRecordings().then((r:Entry[])=>setItems(r.sort((a,b)=>b.startedAt.localeCompare(a.startedAt)))).catch(()=>setError('Almacenamiento local no disponible. Descarga la sesión actual antes de cerrar.'))}
 React.useEffect(refresh,[current])
 const entries=current&&!items.some(x=>x.id===current.record.id)?[current.record,...items]:items
 const btn={padding:'10px 12px',borderRadius:12,border:'1px solid var(--border)',color:'var(--silver)',background:'var(--card)',cursor:'pointer',fontSize:13}
 return <section role="dialog" aria-modal="true" aria-label="Grabaciones privadas de Sarah" data-testid="sarah-recordings" style={{position:'fixed',inset:0,zIndex:100,background:'var(--navy)',padding:20,overflowY:'auto'}}>
 <div style={{maxWidth:620,margin:'0 auto',display:'flex',flexDirection:'column',gap:14}}>
 <button style={{...btn,alignSelf:'flex-end'}} onClick={onClose}>Cerrar</button><h2>Grabaciones de Sarah</h2><p style={{color:'var(--muted)',fontSize:13}}>Solo en este navegador. Descarga tu copia y comparte los archivos con Ingeniería cuando quieras. No se suben automáticamente.</p>
 {error&&<p role="alert">{error}</p>}{!entries.length&&!error&&<p>No hay grabaciones guardadas.</p>}
 {entries.map(e=><article key={e.id} style={{border:'1px solid var(--border)',borderRadius:14,padding:14,display:'flex',flexDirection:'column',gap:10}}>
 <strong>{new Date(e.startedAt).toLocaleString()} · {Math.round(e.durationMs/1000)} s</strong>
 {e.files.map(f=><button key={f.name} disabled={!f.blob.size} style={btn} data-testid={'rec-download-'+f.name} onClick={()=>downloadSarahFile(f.blob,e.id+'-'+f.name+'.'+f.extension)}>{f.name==='video'?'Descargar vídeo (ambas voces)':f.name==='student'?'Descargar voz del alumno':'Descargar voz de Sarah'} · {(f.blob.size/1048576).toFixed(2)} MB</button>)}
 <button style={btn} data-testid="rec-download-trace" onClick={()=>downloadSarahFile(new Blob([JSON.stringify(e.metadata,null,2)],{type:'application/json'}),e.id+'-forense.json')}>Descargar informe forense JSON</button>
 <button style={btn} onClick={()=>{if(window.confirm('¿Eliminar esta copia local?'))void deleteSarahRecording(e.id).then(refresh).catch(()=>setError('No se pudo eliminar.'))}}>Eliminar copia local</button>
 </article>)}</div></section>
}
