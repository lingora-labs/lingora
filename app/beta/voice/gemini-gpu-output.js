// One WebAudio clock; native PCM and GPU video have independent bounded queues.
// The GPU NEVER owns the audio clock. No TTS, ASR, or per-reply video clip.
export class GeminiGpuOutput {
  constructor(ctx,canvas,info,onStatus,onFailure){
    this.ctx=ctx;this.canvas=canvas;this.info=info;this.status=onStatus;this.fail=onFailure
    this.epoch=0;this.seq=0;this.blocks=new Map();this.sources=new Set();this.frames=[];this.segments=[];this.segment=null
    this.audioQueue=[];this.audioPendingSeconds=0;this.videoFailed=false;this.next=ctx.currentTime;this.idleAt=ctx.currentTime;this.speechAt=Infinity;this.metrics={frames:0,blocks:0,idleBlocks:0,underruns:0,maxFrameGapMs:0,maxGpuBlockMs:0,interruptions:0,lateFrames:0,audioChunksPlayed:0,maxGpuDelayMs:0,videoResets:0}
    this.gpuRoundTripMs=500;this.frozenMs=0;this.closed=false;this.started=false;this.samples=0;this.fps=25;this.lastDraw=0;this.visible=false;this.decoding=0;this.decodeQueue=[]
    this.ready=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject})
    this.ws=new WebSocket(info.url);this.ws.binaryType='arraybuffer'
    this.timer=setTimeout(()=>this.error('La GPU no entregó vídeo real.'),18000)
    this.interval=setInterval(()=>this.pump(),25);this.draw()
    this.ws.onopen=()=>this.ws.send(JSON.stringify({type:'auth',token:info.token}))
    this.ws.onmessage=e=>{try{
      if(this.closed)return
      if(typeof e.data==='string'){
        const m=JSON.parse(e.data)
        if(m.type==='error')throw Error('GPU: '+(m.message||'error'))
        if(m.type==='ready'){
          if(this.samples||!Number.isSafeInteger(m.samples)||m.samples<=0||m.samples>16000||m.fps!==25||m.samples!==this.info.samples)throw Error('gpu_geometry')
          this.samples=m.samples
        }
      }else this.receive(e.data)
    }catch{this.error('Se interrumpió la transmisión neuronal de Sarah.')}}
    this.ws.onerror=()=>this.error('No se pudo conectar con la GPU de Sarah.')
    this.ws.onclose=()=>{if(!this.closed)this.error('Terminó la sesión de la GPU de Sarah.')}
  }
  error(message){if(this.closed||this.videoFailed)return;this.videoFailed=true;this.metrics.videoFailures=(this.metrics.videoFailures||0)+1;clearTimeout(this.timer);this.reject(Error(message));this.blocks.clear();this.segments=[];this.segment=null;this.decodeQueue=[];this.clearFrames();try{this.ws.close()}catch{};this.status({gpuVideo:this.started,gpuLabel:message+' · vídeo no disponible'});this.fail(message)}
  get hasAudio(){return this.sources.size>0||this.audioQueue.length>0}
  // A fixed, bounded AV lead allows the persistent renderer to deliver its first block.
  // No acknowledgement, JPEG decode, or GPU error can gate the next native audio chunk.
  push(data,mime){
    if(this.closed)return
    const raw=atob(data),rate=Number(/rate=(\d+)/.exec(mime||'')?.[1]||24000)
    if(![16000,24000,48000].includes(rate)||!raw.length||raw.length%2||raw.length>384000)throw Error('invalid_native_audio')
    const pcm=new Int16Array(raw.length/2),audio=this.ctx.createBuffer(1,pcm.length,rate),out=audio.getChannelData(0)
    for(let i=0;i<pcm.length;i++){let v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(v>=32768)v-=65536;pcm[i]=v;out[i]=v/32768}
    const now=this.ctx.currentTime
    const fresh=!this.hasAudio||this.next<now+.015
    if(fresh){
      const lead=this.videoFailed ? .045 : Math.min(2.35,Math.max(.35,(this.samples||this.info.samples)/16000+.25,(this.gpuRoundTripMs||500)/1000+.45))
      this.next=Math.max(this.next,now+lead);this.speechAt=this.next
    }
    const at=this.next
    if(this.audioPendingSeconds+audio.duration>180){this.metrics.audioOverflows=(this.metrics.audioOverflows||0)+1;throw Error('native_audio_queue_limit')}
    this.audioQueue.push({audio,at});this.audioPendingSeconds+=audio.duration;this.next=at+audio.duration
    this.metrics.maxPlaybackLeadMs=Math.max(this.metrics.maxPlaybackLeadMs||0,Math.round((this.next-now)*1000))
    if(!this.videoFailed){
      if(!this.segment||this.segment.rate!==rate||fresh){
        if(this.segment)this.segment.ended=true
        this.segment={rate,pcm:[],ended:false,at};this.segments.push(this.segment)
      }
      for(const v of pcm)this.segment.pcm.push(v)
    }
    this.pump()
  }
  pumpAudio(){
    if(this.closed)return
    const now=this.ctx.currentTime
    while(this.audioQueue.length&&this.audioQueue[0].at<=now+1.5){
      const item=this.audioQueue.shift();this.audioPendingSeconds-=item.audio.duration
      let at=item.at
      if(at<now+.015){
        const delta=now+.015-at;at+=delta;this.next+=delta
        for(const queued of this.audioQueue)queued.at+=delta
        this.metrics.underruns++;if(!this.videoFailed)this.resetVideo()
      }
      const source=this.ctx.createBufferSource();source.buffer=item.audio;source.connect(this.ctx.destination);this.sources.add(source)
      source.onended=()=>{this.sources.delete(source);source.disconnect();if(!this.closed&&!this.hasAudio){this.speechAt=Infinity;this.idleAt=this.ctx.currentTime;this.status({phase:'listening',message:'Te escucho…'})}}
      source.start(at);this.metrics.audioChunksPlayed++;this.status({phase:'speaking',message:'Sarah está hablando · puedes interrumpir'})
    }
    this.audioPendingSeconds=Math.max(0,this.audioPendingSeconds)
  }
  endTurn(){if(this.segment){this.segment.ended=true;this.segment=null}this.pump()}
  pump(){
    if(this.closed)return
    this.pumpAudio()
    if(this.videoFailed||!this.samples||this.ws.readyState!==WebSocket.OPEN)return
    const now=this.ctx.currentTime
    // Retire only the overdue block. Epoch invalidation is reserved for real
    // interruption or an audio-clock discontinuity, never ordinary GPU/network delay.
    // A late packet cannot erase subsequent speech or the persistent renderer state.
    for(const [id,b] of this.blocks){
      if(b.at+b.duration<now-2||performance.now()-b.sent>4000){
        this.blocks.delete(id);this.metrics.expiredVideoBlocks=(this.metrics.expiredVideoBlocks||0)+1
      }
    }
    while(this.segments.length){const s=this.segments[0],skip=Math.min(s.pcm.length,Math.max(0,Math.floor((now-.15-s.at)*s.rate)));if(skip){s.pcm.splice(0,skip);s.at+=skip/s.rate}if(!s.pcm.length&&s.ended){this.segments.shift();continue}break}
    try{
      // The validated GPU contract accepts one complete id/index=0 block at a time.
      while(this.blocks.size<1){
        const s=this.segments[0];if(!s)return
        if(s.at>now+2.5)return
        const need=Math.round(this.samples*s.rate/16000)
        if(!s.pcm.length){if(s.ended){this.segments.shift();continue}return}
        if(s.pcm.length<need&&!s.ended)return
        const original=Int16Array.from(s.pcm.splice(0,need)),valid=Math.min(this.samples,Math.ceil(original.length*16000/s.rate)),at=s.at
        s.at+=original.length/s.rate
        const pcm=new Uint8Array(this.samples*2),view=new DataView(pcm.buffer),step=s.rate/16000
        for(let i=0;i<valid;i++){
          const lo=i*step,hi=Math.min((i+1)*step,original.length);let sum=0,weight=0
          for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<original.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=original[j]*w;weight+=w}
          view.setInt16(i*2,Math.round(sum/(weight||1)),true)
        }
        const id=++this.seq;this.blocks.set(id,{at,duration:original.length/s.rate,valid,sent:performance.now()})
        this.ws.send(JSON.stringify({type:'audio',epoch:this.epoch,id,index:0,validSamples:valid,last:true,pcm:btoa(String.fromCharCode(...pcm))}))
      }
    }catch{this.error('La GPU no pudo recibir el audio nativo.')}
  }
  clearFrames(){for(const f of this.frames)f.image.close();this.frames=[];this.idleAt=this.ctx.currentTime}
  resetVideo(){
    this.metrics.videoResets++;this.epoch++;this.blocks.clear();this.segments=[];this.segment=null;this.decodeQueue=[];this.clearFrames()
    if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'interrupt',epoch:this.epoch}))
  }
  receive(buffer){
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<4||buffer.byteLength>8_000_000)throw Error('invalid_packet')
    const v=new DataView(buffer),n=v.getUint32(0,true)
    if(n>4096||4+n>buffer.byteLength)throw Error('invalid_header')
    const m=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,n)))
    if(m.type!=='block'||m.epoch!==this.epoch)return
    if(m.fps!==this.fps||!Array.isArray(m.frameSizes)||m.frameSizes.length<1||m.frameSizes.length>64||m.audioBytes!==this.samples*2)throw Error('invalid_geometry')
    const block=m.id===0?null:this.blocks.get(m.id)
    if(m.id!==0&&!block){
      // A retired block may still arrive. It is stale, not a fatal protocol error.
      if(Number.isSafeInteger(m.id)&&m.id>0&&m.id<=this.seq){this.metrics.staleVideoBlocks=(this.metrics.staleVideoBlocks||0)+1;return}
      throw Error('unexpected_block')
    }
    if(block&&m.validSamples!==block.valid)throw Error('unexpected_block')
    const now=this.ctx.currentTime
    if(block){
      const delay=Math.round(performance.now()-block.sent)
      this.blocks.delete(m.id);this.metrics.blocks++;this.metrics.maxGpuDelayMs=Math.max(this.metrics.maxGpuDelayMs,delay)
      this.gpuRoundTripMs=Math.max(delay,(this.gpuRoundTripMs||500)*.85)
      if(Number.isFinite(m.modelMs))this.metrics.maxGpuBlockMs=Math.max(this.metrics.maxGpuBlockMs,Math.round(m.modelMs))
    }else{
      this.metrics.idleBlocks++
      if((this.hasAudio&&now>=this.speechAt)||this.idleAt>now+1.1){this.metrics.idleDropped=(this.metrics.idleDropped||0)+1;return}
    }
    const at=block?block.at:Math.max(now+.025,this.idleAt)
    const limit=block?Math.min(m.frameSizes.length,Math.ceil(block.duration*this.fps)):m.frameSizes.length
    if(!block)this.idleAt=at+limit/this.fps
    let cursor=4+n+m.audioBytes
    const tasks=[]
    for(let i=0;i<m.frameSizes.length;i++){
      const size=m.frameSizes[i];if(!Number.isSafeInteger(size)||size<=0||cursor+size>buffer.byteLength)throw Error('invalid_jpeg')
      const time=at+i/this.fps
      if(i<limit&&time>=now-.12&&(block||time<this.speechAt))tasks.push({blob:new Blob([buffer.slice(cursor,cursor+size)],{type:'image/jpeg'}),at:time,epoch:m.epoch,speech:!!block})
      else this.metrics.lateFrames++
      cursor+=size
    }
    if(cursor!==buffer.byteLength)throw Error('packet_trailing_bytes')
    this.decodeQueue.push(...tasks);this.decodeQueue.sort((a,b)=>a.at-b.at)
    while(this.decodeQueue.length>this.fps*2){this.decodeQueue.pop();this.metrics.lateFrames++}
    this.decode();this.pump()
  }
  decode(){
    while(!this.closed&&this.decoding<4&&this.decodeQueue.length){
      const task=this.decodeQueue.shift()
      if(task.epoch!==this.epoch||task.at<this.ctx.currentTime-.12){this.metrics.lateFrames++;continue}
      this.decoding++
      Promise.resolve(createImageBitmap(task.blob)).then(image=>{
        if(this.closed||task.epoch!==this.epoch||task.at<this.ctx.currentTime-.12||(!task.speech&&task.at>=this.speechAt)){image.close();this.metrics.lateFrames++;return}
        this.frames.push({image,at:task.at,speech:task.speech});this.frames.sort((a,b)=>a.at-b.at)
        while(this.frames.length>this.fps*2){this.frames.pop().image.close();this.metrics.lateFrames++}
      }).catch(()=>{this.metrics.lateFrames++}).finally(()=>{this.decoding--;this.decode()})
    }
  }
  draw=()=>{
    if(this.closed)return
    let frame;const now=this.ctx.currentTime
    while(this.frames.length&&this.frames[0].at<=now){
      const candidate=this.frames.shift()
      if((this.hasAudio&&now>=this.speechAt&&!candidate.speech)||now-candidate.at>.15){candidate.image.close();this.metrics.lateFrames++;continue}
      frame?.image.close();frame=candidate
    }
    const wall=performance.now()
    if(frame){
      const im=frame.image
      if(this.canvas.width!==im.width||this.canvas.height!==im.height){this.canvas.width=im.width;this.canvas.height=im.height}
      const c=this.canvas.getContext('2d');if(!c){im.close();this.error('Canvas no disponible');return}
      c.drawImage(im,0,0);im.close();this.metrics.frames++
      const lane=frame.speech?'speechFrames':'idleFrames';this.metrics[lane]=(this.metrics[lane]||0)+1
      if(this.lastDraw){const gap=Math.round(wall-this.lastDraw);this.metrics.maxFrameGapMs=Math.max(this.metrics.maxFrameGapMs,gap);this.frozenMs=(this.frozenMs||0)+Math.max(0,gap-650)}
      this.lastDraw=wall
      if(!this.visible){this.visible=true;this.status({gpuVideo:true,gpuLabel:this.canvas.width+' × '+this.canvas.height+' · GPU FlashHead persistente'})}
      if(!this.started){this.started=true;clearTimeout(this.timer);this.resolve()}
    }else if(this.visible&&wall-this.lastDraw>650){this.visible=false;this.status({gpuVideo:this.started,gpuLabel:'Último fotograma · vídeo retrasado'})}
    this.raf=requestAnimationFrame(this.draw)
  }
  interrupt(){
    const n=this.sources.size;this.metrics.interruptions++
    for(const source of this.sources){try{source.stop()}catch{};source.disconnect()}
    this.sources.clear();this.audioQueue=[];this.audioPendingSeconds=0;this.next=this.ctx.currentTime;this.speechAt=Infinity;this.resetVideo();return n
  }
  snapshotMetrics(){const tail=this.lastDraw?Math.max(0,Math.round(performance.now()-this.lastDraw)):0;return {...this.metrics,maxFrameGapMs:Math.max(this.metrics.maxFrameGapMs||0,tail),videoFrozenMs:Math.round((this.frozenMs||0)+Math.max(0,tail-650))}}
  close(){if(this.closed)return;this.closed=true;clearTimeout(this.timer);clearInterval(this.interval);cancelAnimationFrame(this.raf);for(const s of this.sources){try{s.stop()}catch{};s.disconnect()}this.sources.clear();this.audioQueue=[];this.audioPendingSeconds=0;this.blocks.clear();this.segments=[];this.decodeQueue=[];this.clearFrames();try{if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'close'}));this.ws.close()}catch{};this.reject(Error('closed'))}
}
