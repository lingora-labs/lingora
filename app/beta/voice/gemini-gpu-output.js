// Persistent native audiovisual output: Gemini PCM is the only voice.
// Preserve the original PCM for playback; downsample only the renderer's input.
export class GeminiGpuOutput {
  constructor(ctx,canvas,info,onStatus,onFailure){
    this.ctx=ctx;this.canvas=canvas;this.info=info;this.status=onStatus;this.fail=onFailure
    this.epoch=0;this.seq=0;this.blocks=new Map();this.sources=new Set();this.frames=[];this.segments=[];this.segment=null;this.next=ctx.currentTime;this.idleAt=ctx.currentTime
    this.metrics={frames:0,blocks:0,idleBlocks:0,underruns:0,maxFrameGapMs:0,maxGpuBlockMs:0,interruptions:0};this.lastDraw=0;this.spoken=false;this.closed=false;this.failed=false;this.started=false;this.incoming=Promise.resolve();this.samples=0;this.fps=25
    this.ready=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject})
    this.ws=new WebSocket(info.url);this.ws.binaryType='arraybuffer'
    this.timer=setTimeout(()=>this.error('La GPU no entregó vídeo real.'),18000)
    this.ws.onopen=()=>this.ws.send(JSON.stringify({type:'auth',token:info.token}))
    this.ws.onmessage=e=>{this.incoming=this.incoming.then(async()=>{
      if(this.closed)return
      if(typeof e.data==='string'){
        const m=JSON.parse(e.data)
        if(m.type==='error')throw Error('GPU: '+(m.message||'error'))
        if(m.type==='ready'){
          if(!Number.isSafeInteger(m.samples)||m.samples<=0||m.samples>16000||m.fps!==25||m.samples!==this.info.samples)throw Error('gpu_geometry')
          this.samples=m.samples;this.interval=setInterval(()=>this.pump(),25);this.draw()
        }
      }else await this.receive(e.data)
    }).catch(()=>this.error('Se interrumpió la transmisión neuronal de Sarah.'))}
    this.ws.onerror=()=>this.error('No se pudo conectar con la GPU de Sarah.')
    this.ws.onclose=()=>{if(!this.closed)this.error('Terminó la sesión de la GPU de Sarah.')}
  }
  error(message){if(this.closed||this.failed)return;this.failed=true;this.reject(Error(message));this.close();this.fail(message)}
  push(data,mime){
    if(this.closed)return
    const raw=atob(data),rate=Number(/rate=(\d+)/.exec(mime||'')?.[1]||24000)
    if(![16000,24000,48000].includes(rate)||raw.length%2)throw Error('invalid_native_audio')
    if(!this.segment){this.segment={rate,pcm:[],ended:false};this.segments.push(this.segment)}
    if(this.segment.rate!==rate)throw Error('native_audio_rate_changed')
    for(let i=0;i<raw.length;i+=2){let v=raw.charCodeAt(i)|(raw.charCodeAt(i+1)<<8);if(v>=32768)v-=65536;this.segment.pcm.push(v)}
    if(this.segments.reduce((n,s)=>n+s.pcm.length/s.rate,0)>60)throw Error('gpu_backpressure')
    this.pump()
  }
  endTurn(){if(this.segment){this.segment.ended=true;this.segment=null}this.pump()}
  pump(){
    if(this.closed||!this.samples||this.ws.readyState!==WebSocket.OPEN)return
    if(this.next-this.ctx.currentTime>Math.max(1.2,2.2*this.samples/16000))return
    try{
      while(this.blocks.size<2){
        const s=this.segments[0];if(!s)return
        const need=Math.round(this.samples*s.rate/16000)
        if(!s.pcm.length){if(s.ended){this.segments.shift();continue}return}
        if(s.pcm.length<need&&!s.ended)return
        const original=Int16Array.from(s.pcm.splice(0,need)),valid=Math.min(this.samples,Math.ceil(original.length*16000/s.rate))
        const pcm=new Uint8Array(this.samples*2),view=new DataView(pcm.buffer),step=s.rate/16000
        for(let i=0;i<valid;i++){
          const lo=i*step,hi=Math.min((i+1)*step,original.length);let sum=0,weight=0
          for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<original.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=original[j]*w;weight+=w}
          view.setInt16(i*2,Math.round(sum/(weight||1)),true)
        }
        const id=++this.seq;this.blocks.set(id,{original,rate:s.rate,valid})
        this.ws.send(JSON.stringify({type:'audio',epoch:this.epoch,id,index:0,validSamples:valid,last:s.ended&&!s.pcm.length,pcm:btoa(String.fromCharCode(...pcm))}))
      }
    }catch{this.error('La GPU no pudo recibir el audio nativo.')}
  }
  clearFrames(){for(const f of this.frames)f.image.close();this.frames=[];this.idleAt=this.ctx.currentTime}
  async receive(buffer){
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<4||buffer.byteLength>8_000_000)throw Error('invalid_packet')
    const v=new DataView(buffer),n=v.getUint32(0,true)
    if(n>4096||4+n>buffer.byteLength)throw Error('invalid_header')
    const m=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,n)))
    if(m.type!=='block'||m.epoch!==this.epoch)return
    if(m.fps!==this.fps||!Array.isArray(m.frameSizes)||m.frameSizes.length<1||m.frameSizes.length>64||m.audioBytes!==this.samples*2)throw Error('invalid_geometry')
    if(m.id===0&&(this.sources.size||this.frames.length>=this.fps))return
    const block=m.id===0?null:this.blocks.get(m.id)
    if(m.id!==0&&(!block||m.validSamples!==block.valid))throw Error('unexpected_block')
    let cursor=4+n+m.audioBytes;const images=[]
    try{
      const blobs=[]
      for(const size of m.frameSizes){
        if(!Number.isSafeInteger(size)||size<=0||cursor+size>buffer.byteLength)throw Error('invalid_jpeg')
        blobs.push(new Blob([buffer.slice(cursor,cursor+size)],{type:'image/jpeg'}));cursor+=size
      }
      for(let i=0;i<blobs.length;i+=6){
        const batch=await Promise.allSettled(blobs.slice(i,i+6).map(b=>createImageBitmap(b)))
        for(const item of batch)if(item.status==='fulfilled')images.push(item.value)
        if(batch.some(item=>item.status==='rejected'))throw Error('jpeg_decode')
        if(this.closed||m.epoch!==this.epoch){images.forEach(im=>im.close());return}
      }
      if(cursor!==buffer.byteLength)throw Error('packet_trailing_bytes')
      if(this.closed||m.epoch!==this.epoch){for(const im of images)im.close();return}
      if(!block&&this.sources.size){for(const im of images)im.close();return}
      if(!block){
        this.metrics.idleBlocks++
        if(this.frames.length>this.fps)this.clearFrames()
        const at=Math.max(this.ctx.currentTime+.02,this.idleAt)
        images.forEach((image,i)=>this.frames.push({image,at:at+i/this.fps}));this.idleAt=at+images.length/this.fps;return
      }
      this.blocks.delete(m.id)
      this.metrics.blocks++;if(Number.isFinite(m.modelMs))this.metrics.maxGpuBlockMs=Math.max(this.metrics.maxGpuBlockMs,Math.round(m.modelMs))
      if(!this.sources.size){this.clearFrames();if(this.spoken&&this.next>0&&this.ctx.currentTime-this.next>.08)this.metrics.underruns++}
      this.spoken=true
      const audio=this.ctx.createBuffer(1,block.original.length,block.rate),out=audio.getChannelData(0)
      for(let i=0;i<out.length;i++)out[i]=block.original[i]/32768
      const source=this.ctx.createBufferSource();source.buffer=audio;source.connect(this.ctx.destination)
      const at=Math.max(this.next,this.ctx.currentTime+.04);this.next=at+audio.duration;this.sources.add(source)
      const epoch=this.epoch
      source.onended=()=>{this.sources.delete(source);source.disconnect();if(!this.closed&&this.epoch===epoch&&!this.sources.size&&!this.blocks.size&&!this.segments.some(s=>s.pcm.length))this.status({phase:'listening',message:'Te escucho…'})}
      images.forEach((image,i)=>{if(i/this.fps<audio.duration)this.frames.push({image,at:at+i/this.fps});else image.close()})
      source.start(at);this.status({phase:'speaking',message:'Sarah está hablando · puedes interrumpir'});this.pump()
    }catch(e){for(const im of images)try{im.close()}catch{};throw e}
  }
  draw=()=>{
    if(this.closed)return
    let frame;const now=this.ctx.currentTime
    while(this.frames.length&&this.frames[0].at<=now){frame?.image.close();frame=this.frames.shift()}
    if(frame){
      const im=frame.image
      if(this.canvas.width!==im.width||this.canvas.height!==im.height){this.canvas.width=im.width;this.canvas.height=im.height}
      const c=this.canvas.getContext('2d');if(!c){im.close();this.error('Canvas no disponible');return}
      c.drawImage(im,0,0);im.close();this.metrics.frames++;const wall=performance.now();if(this.lastDraw)this.metrics.maxFrameGapMs=Math.max(this.metrics.maxFrameGapMs,Math.round(wall-this.lastDraw));this.lastDraw=wall
      if(!this.started){this.started=true;clearTimeout(this.timer);this.status({gpuVideo:true,gpuLabel:this.canvas.width+' × '+this.canvas.height+' · GPU FlashHead persistente'});this.resolve()}
    }
    this.raf=requestAnimationFrame(this.draw)
  }
  interrupt(){
    const n=this.sources.size
    this.metrics.interruptions++;this.spoken=false;this.epoch++
    for(const source of this.sources){try{source.stop()}catch{};source.disconnect()}
    this.sources.clear();this.blocks.clear();this.segments=[];this.segment=null;this.clearFrames();this.next=this.ctx.currentTime
    if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'interrupt',epoch:this.epoch}))
    return n
  }
  close(){if(this.closed)return;this.closed=true;clearTimeout(this.timer);clearInterval(this.interval);cancelAnimationFrame(this.raf);for(const s of this.sources){try{s.stop()}catch{};s.disconnect()}this.sources.clear();this.blocks.clear();this.segments=[];this.clearFrames();try{if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'close'}));this.ws.close()}catch{};this.reject(Error('closed'))}
}
