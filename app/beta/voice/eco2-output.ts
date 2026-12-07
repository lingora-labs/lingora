import type {VisualSpeechOutput} from './speech-player'
let gestureContext:AudioContext|null=null
/** Called synchronously by the ECO 2 button. No microphone is acquired here. */
export function unlockEco2Audio(){
  if(!gestureContext||gestureContext.state==='closed')gestureContext=new AudioContext()
  void gestureContext.resume()
}
type Chunk={start:number;end:number;samples:number;rate:number;source:AudioBufferSourceNode}
type Pending={id:number;pcm:Int16Array;offset:number;inFlight:number;started:boolean;last:boolean;chunks:Chunk[];resolve:()=>void;reject:(e:Error)=>void;onEnd:()=>void;rate:number}
type Frame={at:number;image:ImageBitmap;epoch:number}
export class Eco2Output implements VisualSpeechOutput{
  private ctx:AudioContext
  private ws:WebSocket
  private epoch=0
  private sequence=0
  private pending:Pending|null=null
  private frames:Frame[]=[]
  private nextAudio=0
  private nextIdle=0
  private closed=false
  private paused=false
  private samples=5120
  private raf=0
  private pumpTimer:ReturnType<typeof setInterval>|null=null
  private incoming=Promise.resolve()
  private readyResolve:()=>void=()=>{}
  private readyReject:(e:Error)=>void=()=>{}
  private failed=false
  private visibility=()=>{if(document.visibilityState==='visible'&&!this.paused&&!this.closed)void this.ctx.resume()}
  readonly ready:Promise<void>
  readonly eco2VoiceToken:string
  constructor(private canvas:HTMLCanvasElement,url:string,token:string,private onFailure:(s:string)=>void){
    this.eco2VoiceToken=token
    this.ctx=gestureContext??new AudioContext();gestureContext=null
    document.addEventListener('visibilitychange',this.visibility)
    this.ready=new Promise((ok,no)=>{this.readyResolve=ok;this.readyReject=no})
    this.ws=new WebSocket(url);this.ws.binaryType='arraybuffer'
    this.ws.onopen=()=>this.ws.send(JSON.stringify({type:'auth',token}))
    this.ws.onmessage=e=>{
      this.incoming=this.incoming.then(async()=>{
        if(this.closed)return
        if(typeof e.data==='string'){
          const m=JSON.parse(e.data)
          if(m.type==='ready'){this.samples=m.samples;this.readyResolve();this.pumpTimer=setInterval(()=>this.pump(),25);this.draw()}
          if(m.type==='error')this.fail(m.message??'Sarah no pudo continuar.')
        }else await this.receive(e.data)
      }).catch(()=>this.fail('La transmisión de Sarah se interrumpió.'))
    }
    this.ws.onerror=()=>this.fail('No se pudo conectar con Sarah.')
    this.ws.onclose=()=>{if(!this.closed)this.fail('La sesión de Sarah terminó.')}
  }
  private fail(message:string){if(this.failed||this.closed)return;this.failed=true;this.readyReject(Error(message));this.stop();this.onFailure(message)}
  async play(blob:Blob,rate:number,onEnd:()=>void){
    this.stop()
    const id=++this.sequence
    const decoded=await this.ctx.decodeAudioData(await blob.arrayBuffer())
    const offline=new OfflineAudioContext(1,Math.ceil(decoded.duration*16000),16000)
    const input=offline.createBufferSource();input.buffer=decoded;input.connect(offline.destination);input.start()
    const rendered=await offline.startRendering()
    if(this.closed||id!==this.sequence)throw Error('stopped')
    const floats=rendered.getChannelData(0),pcm=new Int16Array(floats.length)
    for(let i=0;i<floats.length;i++){const v=Math.max(-1,Math.min(1,floats[i]));pcm[i]=Math.round(v*(v<0?32768:32767))}
    await this.ctx.resume()
    if(this.ctx.state!=='running')throw Error('El navegador no activó el sonido.')
    return new Promise<void>((resolve,reject)=>{
      this.pending={id,pcm,offset:0,inFlight:0,started:false,last:false,chunks:[],resolve,reject,onEnd,rate:Math.max(.5,Math.min(1.5,rate))}
      this.nextAudio=this.ctx.currentTime+.06;this.clearFrames();this.pump()
    })
  }
  private pump(){
    const p=this.pending
    if(!p||this.paused||this.closed||this.ws.readyState!==WebSocket.OPEN)return
    if(this.nextAudio-this.ctx.currentTime>.65)return
    while(p.inFlight<2&&p.offset<p.pcm.length){
      const n=Math.min(this.samples,p.pcm.length-p.offset),buffer=new ArrayBuffer(this.samples*2),view=new DataView(buffer)
      for(let i=0;i<n;i++)view.setInt16(i*2,p.pcm[p.offset+i],true)
      let raw='';for(const b of new Uint8Array(buffer))raw+=String.fromCharCode(b)
      this.ws.send(JSON.stringify({type:'audio',id:p.id,epoch:this.epoch,index:p.offset/this.samples,validSamples:n,last:p.offset+n>=p.pcm.length,pcm:btoa(raw)}))
      p.offset+=n;p.inFlight++
    }
  }
  private async receive(buffer:ArrayBuffer){
    const v=new DataView(buffer),headerSize=v.getUint32(0,true)
    if(headerSize>4096||headerSize+4>buffer.byteLength)throw Error('invalid_frame')
    const m=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,headerSize)))
    if(m.epoch!==this.epoch)return
    let cursor=4+headerSize
    const pcm=new DataView(buffer,cursor,m.audioBytes);cursor+=m.audioBytes
    const images:ImageBitmap[]=[]
    for(const size of m.frameSizes){
      const image=await createImageBitmap(new Blob([buffer.slice(cursor,cursor+size)],{type:'image/jpeg'}));cursor+=size;images.push(image)
    }
    if(this.closed||m.epoch!==this.epoch){images.forEach(x=>x.close());return}
    const p=this.pending
    if(m.id===0){
      if(p){images.forEach(x=>x.close());return}
      const at=Math.max(this.ctx.currentTime+.02,this.nextIdle)
      if(this.frames.length>16)this.clearFrames()
      images.forEach((image,i)=>this.frames.push({at:at+i/25,image,epoch:this.epoch}))
      this.nextIdle=at+images.length/25;return
    }
    if(!p||m.id!==p.id){images.forEach(x=>x.close());return}
    p.inFlight=Math.max(0,p.inFlight-1)
    const n=Math.min(m.validSamples,pcm.byteLength/2),audio=this.ctx.createBuffer(1,n,16000),data=audio.getChannelData(0)
    for(let i=0;i<n;i++)data[i]=pcm.getInt16(i*2,true)/32768
    const start=Math.max(this.nextAudio,this.ctx.currentTime+.04),source=this.ctx.createBufferSource()
    source.buffer=audio;source.playbackRate.value=p.rate;source.connect(this.ctx.destination);source.onended=()=>source.disconnect();source.start(start)
    const end=start+n/16000/p.rate
    p.chunks.push({start,end,samples:n,rate:p.rate,source});this.nextAudio=end
    const validFrames=Math.min(images.length,Math.ceil(n/16000*25))
    images.forEach((image,i)=>{if(i<validFrames)this.frames.push({at:start+i/25/p.rate,image,epoch:this.epoch});else image.close()})
    if(!p.started){p.started=true;p.resolve()}
    if(m.last)p.last=true
    this.pump()
  }
  private clearFrames(){this.frames.forEach(f=>f.image.close());this.frames=[];this.nextIdle=this.ctx.currentTime}
  private draw=()=>{
    if(this.closed)return
    const now=this.ctx.currentTime
    if(!this.paused){
      let frame:Frame|undefined
      while(this.frames.length&&this.frames[0].at<=now){frame?.image.close();frame=this.frames.shift()}
      if(frame){this.canvas.getContext('2d')?.drawImage(frame.image,0,0,this.canvas.width,this.canvas.height);frame.image.close()}
      const p=this.pending
      if(p?.last&&p.inFlight===0&&p.chunks.length&&now>=p.chunks[p.chunks.length-1].end){this.pending=null;p.onEnd()}
    }
    this.raf=requestAnimationFrame(this.draw)
  }
  stop(){
    this.sequence++
    const p=this.pending;this.pending=null
    if(p){for(const c of p.chunks){try{c.source.stop()}catch{}c.source.disconnect()}p.reject(Error('stopped'));this.epoch++;if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'interrupt',epoch:this.epoch}))}
    this.clearFrames();this.nextAudio=this.ctx.currentTime
  }
  pause(){this.paused=true;void this.ctx.suspend()}
  resume(){this.paused=false;void this.ctx.resume()}
  setRate(rate:number){if(this.pending)this.pending.rate=Math.max(.5,Math.min(1.5,rate))}
  heardFraction(){const p=this.pending;if(!p)return 0;const now=this.ctx.currentTime;return Math.min(1,p.chunks.reduce((n,c)=>n+Math.max(0,Math.min(c.samples,(now-c.start)*16000*c.rate)),0)/p.pcm.length)}
  close(){if(this.closed)return;this.stop();this.closed=true;document.removeEventListener('visibilitychange',this.visibility);cancelAnimationFrame(this.raf);if(this.pumpTimer)clearInterval(this.pumpTimer);this.ws.close();void this.ctx.close()}
}
