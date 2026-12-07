'use client'
// FlashHead consumes the remote Tutor output only. Experimental turn-buffered video,
// never a second Tutor, never the learner's microphone, never a silent voice fallback.
import Hls from 'hls.js'
import {CALL_SAMPLE_RATE,floatToPcm16,resampleLinear,pcm16ChunksToWavBase64} from '../../../lib/voice/call/protocol'
type Status='off'|'starting'|'live'|'error'
type Callbacks={status:(s:Status,m:string|null)=>void;playing:(v:boolean)=>void;turnLock:(v:boolean)=>void}
// Match the existing GPT-Live wall-clock pilot cap, not an arbitrary three-fragment quota.
// A longer endpointing window reduces tiny clips caused by expressive pauses.
const MAX_PENDING=3, RATE=CALL_SAMPLE_RATE, CHUNK=RATE*11, TAIL=RATE*1.15
export class FlashHeadSession {
 private ctx:AudioContext
 private source:MediaStreamAudioSourceNode
 private processor:ScriptProcessorNode
 private gain:GainNode
 private video:HTMLVideoElement|null=null
 private hls:Hls|null=null
 private ctl:AbortController|null=null
 private queue:string[]=[]
 private chunks:Int16Array[]=[]
 private count=0
 private silence=0
 private pre:Int16Array[]=[]
 private preCount=0
 private discard=false
 private stopped=false
 private epoch=0
 private rendered=0
 private played=0
 private failures=0
 private playedSeconds=0
 private clipProgress=0
 private firstMs:number[]=[]
 private playerFailures:string[]=[]
 private playbackMs:number[]=[]
 private sizes=new Set<string>()
 private renderedAudioMs=0
 private startedAt=performance.now()
 private hadVideo=false
 private currentPlaying=false
 constructor(track:MediaStreamTrack,private pin:string,private cb:Callbacks){
  if(track.kind!=='audio'||track.readyState!=='live')throw Error('No hay una pista de voz del Tutor.')
  this.ctx=new AudioContext({sampleRate:RATE})
  this.source=this.ctx.createMediaStreamSource(new MediaStream([track]))
  this.processor=this.ctx.createScriptProcessor(2048,1,1)
  this.gain=this.ctx.createGain();this.gain.gain.value=0
  this.processor.onaudioprocess=e=>this.capture(e.inputBuffer.getChannelData(0))
  this.source.connect(this.processor);this.processor.connect(this.gain);this.gain.connect(this.ctx.destination)
  void this.ctx.resume().catch(()=>this.fail('No se pudo capturar la voz generada del Tutor.'))
 }
 get busy(){return !!this.ctl||this.count>0||this.queue.length>0||this.currentPlaying}
 report(){return 'FlashHead Lite · duración de sesión: '+Math.round((performance.now()-this.startedAt)/1000)+' s; '+this.rendered+' peticiones, '+this.played+' clips reproducidos; '+this.failures+' fallos de vídeo; '+this.playedSeconds.toFixed(1)+' s de vídeo reproducido completo; errores del reproductor: '+(this.playerFailures.join(', ')||'ninguno')+'; audio enviado '+Math.round(this.renderedAudioMs/1000)+' s. Primera disponibilidad (ms): '+(this.firstMs.join(', ')||'sin medición')+'. Inicio real de reproducción (ms): '+(this.playbackMs.join(', ')||'sin medición')+'. Resolución recibida: '+([...this.sizes].join(', ')||'sin medición')+'.'}
 attach(video:HTMLVideoElement){
  if(this.stopped)throw Error('Sesión de vídeo cerrada.')
  this.video=video;video.muted=false;video.playsInline=true;video.controls=false
  this.cb.status(this.hadVideo?'live':'starting','FlashHead Lite · esperando voz del Tutor para generar vídeo.')
  void this.pump()
 }
 private capture(raw:Float32Array){
  if(this.stopped)return
  let sum=0;for(const n of raw)sum+=n*n
  const voiced=Math.sqrt(sum/raw.length)>.012
  const pcm=floatToPcm16(resampleLinear(raw,this.ctx.sampleRate,RATE))
  if(this.discard){this.silence=voiced?0:this.silence+pcm.length;if(this.silence>=TAIL){this.discard=false;this.silence=0}return}
  if(this.count===0&&!voiced){
   this.pre.push(pcm);this.preCount+=pcm.length
   while(this.preCount>RATE*.18&&this.pre.length>1)this.preCount-=this.pre.shift()!.length
   return
  }
  if(this.count===0){this.cb.turnLock(true);this.chunks=this.pre;this.count=this.preCount;this.pre=[];this.preCount=0}
  this.chunks.push(pcm);this.count+=pcm.length
  this.silence=voiced?0:this.silence+pcm.length
  if(this.count>=CHUNK||this.silence>=TAIL)this.flush()
 }
 private flush(){
  const chunks=this.chunks,n=this.count,voiced=n-this.silence
  this.chunks=[];this.count=0;this.silence=0;this.pre=[];this.preCount=0
  if(voiced<RATE*.16||n<RATE*.25){if(!this.ctl&&!this.queue.length)this.cb.turnLock(false);return}
  if(this.queue.length>=MAX_PENDING){this.fail('El motor de vídeo no mantiene el ritmo de la conversación. Prueba detenida sin descartar respuestas en silencio.');return}
  const wav=pcm16ChunksToWavBase64(chunks)
  if(wav){this.queue.push(wav);void this.pump()}
 }
 private setPlaying(v:boolean){this.currentPlaying=v;this.cb.playing(v)}
 private releasePlayer(clear:boolean){
  if(this.video){this.video.onplaying=null;this.video.onended=null;this.video.onerror=null;this.video.pause()}
  if(this.hls){this.hls.destroy();this.hls=null}
  if(clear&&this.video){this.video.removeAttribute('src');this.video.load()}
  this.setPlaying(false)
 }
 private play(src:string,ctl:AbortController,revision:number,requestedAt:number):Promise<void>{
  const video=this.video;if(!video)return Promise.reject(Error('No hay pantalla de vídeo.'))
  this.releasePlayer(true)
  video.muted=false;video.playsInline=true;video.controls=false
  return new Promise<void>((resolve,reject)=>{
   let settled=false
   const finish=(e?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);ctl.signal.removeEventListener('abort',cancel);this.setPlaying(false);if(e)reject(e);else resolve()}
   const cancel=()=>finish(Error('interrupted'))
   const timer=setTimeout(()=>finish(Error('El vídeo no llegó a reproducirse a tiempo.')),65000)
   ctl.signal.addEventListener('abort',cancel,{once:true})
   let started=false
   video.onplaying=()=>{if(this.stopped||revision!==this.epoch)return;this.hadVideo=true;this.setPlaying(true);if(!started){started=true;this.playbackMs.push(Math.round(performance.now()-requestedAt));if(video.videoWidth&&video.videoHeight)this.sizes.add(video.videoWidth+' × '+video.videoHeight)}this.cb.status('live','Sarah está hablando · '+(video.videoWidth&&video.videoHeight?video.videoWidth+' × '+video.videoHeight+' px':'FlashHead Lite'))}
   video.onended=()=>{this.clipProgress=video.currentTime;finish()}
   video.onerror=()=>{if(this.stopped||revision!==this.epoch||!video.error)return;const code='MEDIA_'+video.error.code;this.playerFailures.push(code);finish(Error('Error de reproducción '+code+'.'))}
   const start=()=>{if(ctl.signal.aborted||revision!==this.epoch)return;void video.play().catch(e=>{if(ctl.signal.aborted||revision!==this.epoch)return;if(e?.name==='NotAllowedError'){video.controls=true;this.cb.status('live','Toca el vídeo para activar sonido y reproducir la respuesta.')}else if(e?.name!=='AbortError'){const code='PLAY_'+String(e?.name||'ERROR');this.playerFailures.push(code);finish(Error('No se pudo iniciar la reproducción: '+code))}})}
   // Prefer tested MSE rather than an ambiguous native HLS capability response.
   if(Hls.isSupported()){
    const hls=new Hls({enableWorker:false,lowLatencyMode:false,startPosition:0,liveSyncDurationCount:3,maxBufferLength:24})
    this.hls=hls
    hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal&&revision===this.epoch&&!this.stopped){const code='HLS_'+String(data.details);this.playerFailures.push(code);finish(Error('Error de reproducción '+code+'.'))}})
    hls.on(Hls.Events.MEDIA_ATTACHED,()=>hls.loadSource(src))
    hls.on(Hls.Events.MANIFEST_PARSED,start)
    hls.attachMedia(video)
   }else if(video.canPlayType('application/vnd.apple.mpegurl')){video.src=src;start()}
   else finish(Error('Este navegador no puede reproducir el vídeo HLS.'))
  })
 }
 private async pump(){
  if(this.stopped||this.ctl||!this.video||!this.queue.length)return
  const wav=this.queue.shift()!,ctl=new AbortController(),revision=this.epoch
  this.ctl=ctl;this.clipProgress=0;this.rendered++;const requestedAt=performance.now();this.renderedAudioMs+=Math.max(0,(Math.floor(wav.length*3/4)-44)/48)
  this.cb.status(this.hadVideo?'live':'starting','Generando el vídeo de la respuesta…')
  let source:string|undefined,complete=false
  try{
   const response=await fetch('/api/call/flashhead',{method:'POST',signal:ctl.signal,headers:{'content-type':'application/json'},body:JSON.stringify({accessCode:this.pin,consent:true,wav})})
   if(!response.ok||!response.body)throw Error(response.status===429?'Límite de peticiones de la prueba gratuita alcanzado.':'Vídeo gratuito no disponible ('+response.status+').')
   const reader=response.body.getReader(),dec=new TextDecoder();let buffer=''
   while(true){
    const {done,value}=await reader.read();if(done)break
    buffer+=dec.decode(value,{stream:true})
    const lines=buffer.split('\n');buffer=lines.pop()||''
    for(const line of lines){
     if(!line)continue
     const event=JSON.parse(line)
     if(event.type==='error')throw Error(event.quota?'Cuota gratuita agotada.':event.error||'No se pudo generar el vídeo.')
     if(event.type==='video'&&!source){
      if(typeof event.src!=='string'||!event.src.startsWith('/api/call/flashhead?'))throw Error('Origen de vídeo no válido.')
      if(typeof event.firstMs==='number')this.firstMs.push(event.firstMs)
      source=event.src
     }
     if(event.type==='done')complete=true
    }
   }
   if(!complete||!source)throw Error('El vídeo no se completó.')
   // The upstream EVENT manifest changes during generation; consume finalized VOD.
   await this.play(source,ctl,revision,requestedAt)
   if(this.stopped||revision!==this.epoch)return
   this.played++;this.playedSeconds+=this.clipProgress;this.ctl=null
   if(!this.count&&!this.queue.length){this.cb.turnLock(false);this.cb.status('live','Tu turno · te escucho.')}
   void this.pump()
  }catch(e){
   if(this.stopped||revision!==this.epoch)return
   ctl.abort();this.ctl=null;this.failures++;this.releasePlayer(true)
   const message=e instanceof Error?e.message:'Error audiovisual.'
   // A quota refusal is terminal. Never rotate identities, retry or bypass provider limits.
   if(/cuota|límite de peticiones|\(403\)|\(401\)/i.test(message)||this.failures>=2){this.fail(message);return}
   // A single unsuccessful reply remains visible as a failure; do not replay it silently.
   this.queue=[];this.chunks=[];this.count=0;this.pre=[];this.preCount=0;this.silence=0;this.discard=false
   this.cb.turnLock(false);this.cb.status('starting','No se pudo reproducir esa respuesta. Puedes iniciar un nuevo turno; fallo registrado.')
  }
 }
 interrupt(){
  if(this.stopped||!this.busy)return false
  this.epoch++;this.ctl?.abort();this.ctl=null;this.queue=[];this.chunks=[];this.count=0;this.pre=[];this.preCount=0;this.silence=0;this.discard=true
  this.releasePlayer(true);this.cb.turnLock(false);this.cb.status('starting','Interrupción recibida · esperando la nueva respuesta.')
  return true
 }
 private fail(message:string){if(this.stopped)return;this.dispose();this.cb.status('error',message)}
 dispose(){
  if(this.stopped)return;this.stopped=true;this.epoch++;this.ctl?.abort();this.ctl=null;this.queue=[];this.chunks=[];this.pre=[];this.processor.onaudioprocess=null
  this.processor.disconnect();this.source.disconnect();this.gain.disconnect();void this.ctx.close().catch(()=>{});this.releasePlayer(true);this.cb.turnLock(false)
 }
}
