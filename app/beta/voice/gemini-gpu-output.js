// Persistent Chief/FlashHead transport, native Gemini PCM, one presentation clock.
// A speech block is committed only with its matching decoded frames. A bounded,
// explicitly reported audio-only fallback preserves native audio if the renderer fails.
export class GeminiGpuOutput {
  constructor(ctx,canvas,info,onStatus,onFailure,renew,recordTap){
    this.recordTap=recordTap;this.ctx=ctx;this.canvas=canvas;this.info=info;this.status=onStatus;this.fail=onFailure;this.renew=renew;this.connection=0;this.recovering=false;this.recoveryAttempts=0;this.maxRecoveries=4
    this.epoch=0;this.seq=0;this.samples=info.samples;this.fps=25;this.gpuReady=false
    this.blocks=new Map();this.playQueue=[];this.segments=[];this.segment=null;this.sources=new Set();this.frames=[]
    this.audioQueue=[];this.audioPendingSeconds=0;this.next=ctx.currentTime;this.idleAt=ctx.currentTime;this.speechAt=Infinity
    this.closed=false;this.started=false;this.videoFailed=false;this.visible=false;this.idleDecode=false
    this.lastDraw=0;this.created=performance.now();this.frozenMs=0
    this.metrics={frames:0,blocks:0,idleBlocks:0,underruns:0,maxFrameGapMs:0,maxGpuBlockMs:0,interruptions:0,lateFrames:0,audioChunksPlayed:0,maxGpuDelayMs:0,videoResets:0,speechFrames:0,idleFrames:0,expiredVideoBlocks:0,staleVideoBlocks:0,idleDropped:0,pairedAudioBlocks:0,audioOnlyBlocks:0,audioSamplesScheduled:0,maxDecodeMs:0,maxPacketBytes:0,maxPairWaitMs:0,gpuReconnects:0,gpuReconnectFailures:0,gpuSentBlocks:0,maxGpuBufferedBytes:0,maxIdleArrivalGapMs:0,firstSpeechBlockMs:0}
    this.ready=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject})
    this.interval=setInterval(()=>this.pump(),25);this.draw()
    this.connect(info)
  }
  connect(info){
    if(this.closed)return
    this.info=info;this.gpuReady=false;this.videoFailed=false;this.recovering=false;this.epoch=0
    this.lookaheadSamples=0;this.neutralMode=false;this.neutralShown=false
    if(this.neutralImage){this.neutralImage.close();this.neutralImage=null}
    const connection=++this.connection,ws=new WebSocket(info.url)
    this.ws=ws;ws.binaryType='arraybuffer'
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{if(this.connection===connection&&!this.gpuReady)this.recover('La GPU no confirmó la conexión.')},10000)
    ws.onopen=()=>{if(this.connection===connection&&!this.closed)ws.send(JSON.stringify({type:'auth',token:info.token,capabilities:['neutral-hold-v1','lookahead-v1']}))}
    ws.onmessage=e=>{try{
      if(this.closed||this.videoFailed||this.recovering||this.connection!==connection)return
      if(typeof e.data==='string'){
        const m=JSON.parse(e.data)
        if(m.type==='error')throw Error('gpu_error')
        if(m.type==='ready'){
          if(this.gpuReady||!Number.isSafeInteger(m.samples)||m.samples!==this.samples||m.fps!==25)throw Error('gpu_geometry')
          this.neutralMode=m.idleHold===true&&m.lookaheadSamples===this.samples&&this.samples<=8000
          this.lookaheadSamples=this.neutralMode?this.samples:0
          this.gpuReady=true;clearTimeout(this.timer)
          this.status({gpuLabel:'GPU conectada · preparando vídeo',gpuVideo:this.started})
          this.pump()
        }
      }else this.receive(e.data)
    }catch{this.recover('Se interrumpió la transmisión neuronal de Sarah.')}}
    ws.onerror=()=>{if(this.connection===connection)this.recover('No se pudo conectar con la GPU de Sarah.')}
    ws.onclose=()=>{if(!this.closed&&this.connection===connection)this.recover('Terminó la sesión de la GPU de Sarah.')}
  }
  // Reconnect only after a transport failure; retain the audio that has not yet
  // been presented. Invalidate old decoder promises with a socket generation.
  async recover(message){
    if(this.closed||this.recovering||this.videoFailed)return
    if(!this.renew||this.recoveryAttempts>=this.maxRecoveries){this.error(message);return}
    this.recovering=true;this.gpuReady=false;this.recoveryAttempts++;this.connection++
    this.metrics.gpuReconnects=(this.metrics.gpuReconnects||0)+1
    clearTimeout(this.timer)
    const old=this.ws
    try{if(old.readyState===WebSocket.OPEN)old.send(JSON.stringify({type:'close'}));old.close()}catch{}
    const pending=this.playQueue.map(b=>{this.closeImages(b.images);return {rate:b.rate,pcm:Array.from(b.pcm),ended:true,index:0}})
    this.playQueue=[];this.blocks.clear()
    this.segments=[...pending,...this.segments]
    this.frames=this.frames.filter(f=>{if(f.speech)return true;f.image.close();return false})
    this.idleDecode=false;this.idleAt=this.ctx.currentTime
    this.status({gpuLabel:'Recuperando conexión de vídeo · audio conservado',gpuVideo:this.started})
    const generation=this.connection
    try{
      const info=await this.renew()
      if(this.closed||this.connection!==generation)return
      if(info.samples!==this.samples||info.fps!==25)throw Error('gpu_geometry')
      this.connect(info)
    }catch{
      if(this.closed||this.connection!==generation)return
      this.metrics.gpuReconnectFailures=(this.metrics.gpuReconnectFailures||0)+1
      this.recovering=false
      // Transient network stalls: retry with backoff while attempts remain; audio stays queued meanwhile.
      if(this.recoveryAttempts<this.maxRecoveries){setTimeout(()=>{if(!this.closed&&this.connection===generation)void this.recover(message)},1500*this.recoveryAttempts);return}
      this.error('No se pudo recuperar el vídeo de Sarah.')
    }
  }
  // Bounded fallback chunks (0.5 s): never one long pre-scheduled buffer.
  queueAudio(pcm,rate){const n=Math.max(1,Math.round(rate*.5));for(let i=0;i<pcm.length;i+=n)this.audioQueue.push({pcm:pcm.subarray(i,i+n),rate})}
  get hasAudio(){return this.sources.size>0||this.audioPendingSeconds>0}
  closeImages(images){for(const im of images||[])im.close()}
  clearFrames(){for(const f of this.frames)f.image.close();this.frames=[];this.idleAt=this.ctx.currentTime}
  error(message){
    if(this.closed||this.videoFailed)return
    this.videoFailed=true;this.recovering=false;this.connection=(this.connection||0)+1;this.metrics.videoFailures=(this.metrics.videoFailures||0)+1;clearTimeout(this.timer);this.reject(Error(message))
    this.blocks.clear();this.clearFrames()
    // Preserve every queued native sample in its original order, never an unmatched mouth animation.
    for(const b of this.playQueue){this.closeImages(b.images);this.queueAudio(Int16Array.from(b.pcm),b.rate)}
    this.playQueue=[]
    for(const s of this.segments)if(s.pcm.length)this.queueAudio(Int16Array.from(s.pcm),s.rate)
    this.segments=[];this.segment=null
    try{this.ws.close()}catch{}
    this.status({gpuVideo:false,gpuLabel:message+' · solo audio',message})
    this.fail(message);this.pump()
  }
  push(data,mime){
    if(this.closed)return
    const raw=atob(data),rate=Number(/rate=(\d+)/.exec(mime||'')?.[1]||24000)
    if(![16000,24000,48000].includes(rate)||!raw.length||raw.length%2||raw.length>384000)throw Error('invalid_native_audio')
    const pcm=new Int16Array(raw.length/2)
    for(let i=0;i<pcm.length;i++){let v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);pcm[i]=v>=32768?v-65536:v}
    if(this.audioPendingSeconds+pcm.length/rate>180){this.metrics.audioOverflows=(this.metrics.audioOverflows||0)+1;throw Error('native_audio_queue_limit')}
    this.audioPendingSeconds+=pcm.length/rate
    this.metrics.maxPlaybackLeadMs=Math.max(this.metrics.maxPlaybackLeadMs||0,Math.round((this.audioPendingSeconds+Math.max(0,this.next-this.ctx.currentTime))*1000))
    this.metrics.maxPendingAudioMs=Math.max(this.metrics.maxPendingAudioMs||0,Math.round(this.audioPendingSeconds*1000))
    if(this.videoFailed)this.queueAudio(pcm,rate)
    else{
      if(!this.segment||this.segment.rate!==rate){
        if(this.segment)this.segment.ended=true
        this.segment={rate,pcm:[],ended:false,index:0};this.segments.push(this.segment)
      }
      for(const v of pcm)this.segment.pcm.push(v)
    }
    this.pump()
  }
  endTurn(){if(this.segment){this.segment.ended=true;this.segment=null}this.pump()}
  // Original PCM stays native at playback; only the renderer gets a 16 kHz copy.
  rendererPcm(original,rate){
    const valid=Math.min(this.samples,Math.ceil(original.length*16000/rate)),pcm=new Uint8Array(this.samples*2),view=new DataView(pcm.buffer),step=rate/16000
    for(let i=0;i<valid;i++){const lo=i*step,hi=Math.min((i+1)*step,original.length);let sum=0,weight=0
      for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<original.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=original[j]*w;weight+=w}
      view.setInt16(i*2,Math.round(sum/(weight||1)),true)
    }return {pcm,valid}
  }
  schedule(pcm,rate,images=null,sent=0){
    const now=this.ctx.currentTime,first=this.sources.size===0,at=Math.max(this.next,now+.045)
    if(!first&&at>this.next+.06)this.metrics.underruns++
    const audio=this.ctx.createBuffer(1,pcm.length,rate),data=audio.getChannelData(0)
    for(let i=0;i<pcm.length;i++)data[i]=pcm[i]/32768
    const source=this.ctx.createBufferSource();source.buffer=audio;source.connect(this.ctx.destination);if(this.recordTap)source.connect(this.recordTap);this.sources.add(source)
    source.onended=()=>{this.sources.delete(source);try{source.disconnect()}catch{};if(!this.closed&&!this.hasAudio){this.speechAt=Infinity;this.idleAt=this.ctx.currentTime;this.status({phase:'listening',message:'Te escucho…'})}}
    if(first){this.speechAt=at;this.frames=this.frames.filter(f=>{if(!f.speech&&f.at>=at){f.image.close();return false}return true})}
    if(images){
      const validFrames=Math.min(images.length,Math.ceil(audio.duration*this.fps))
      this.metrics.speechFramesScheduled=(this.metrics.speechFramesScheduled||0)+validFrames
      this.metrics.maxBlockDurationMismatchMs=Math.max(this.metrics.maxBlockDurationMismatchMs||0,Math.round(Math.abs(validFrames/this.fps-audio.duration)*1000))
      images.forEach((image,i)=>{if(i<validFrames)this.frames.push({image,at:at+i/this.fps,speech:true});else image.close()})
      this.frames.sort((a,b)=>a.at-b.at);this.metrics.pairedAudioBlocks++;this.metrics.maxPairWaitMs=Math.max(this.metrics.maxPairWaitMs,Math.round(performance.now()-sent))
    }else this.metrics.audioOnlyBlocks++
    source.start(at);this.next=at+audio.duration;this.metrics.maxScheduledAheadMs=Math.max(this.metrics.maxScheduledAheadMs||0,Math.round((this.next-now)*1000));this.audioPendingSeconds=Math.max(0,this.audioPendingSeconds-audio.duration)
    if(this.audioPendingSeconds<.00001)this.audioPendingSeconds=0
    this.metrics.audioChunksPlayed++;this.metrics.audioSamplesScheduled+=pcm.length
    if(first)this.status({phase:'speaking',message:'Sarah está hablando · puedes interrumpir',playbackLeadMs:Math.round((at-now)*1000)})
  }
  pump(){
    if(this.closed)return
    const now=this.ctx.currentTime
    if(this.videoFailed){
      while(this.audioQueue.length&&this.next-now<1.5){const b=this.audioQueue.shift();this.schedule(b.pcm,b.rate)}
      return
    }
    if(this.recovering||!this.gpuReady||this.ws.readyState!==WebSocket.OPEN)return
    // Never discard 60 blocks and keep flooding a stalled transport. Bounded fail-open.
    if([...this.blocks.values()].some(b=>performance.now()-b.sent>6000)){
      this.metrics.expiredVideoBlocks++;void this.recover('La GPU no entregó a tiempo un bloque audiovisual');return
    }
    while(this.playQueue.length&&this.playQueue[0].images&&this.next-now<1.65){
      const b=this.playQueue.shift();this.schedule(b.pcm,b.rate,b.images,b.sent)
    }
    try{
      // Pace one real renderer acknowledgement at a time. The idle stream may
      // already be filling the tunnel; never add a second outstanding request.
      while(this.blocks.size<(this.samples<=8000?2:1)&&this.playQueue.length<4&&this.next-now<2.2){
        const s=this.segments[0];if(!s)return
        const need=Math.round(this.samples*s.rate/16000)
        if(!s.pcm.length){if(s.ended){this.segments.shift();continue}return}
        if(s.pcm.length<need&&!s.ended)return
        const futureNeed=Math.round((this.lookaheadSamples||0)*s.rate/16000)
        if(futureNeed&&!s.ended&&s.pcm.length<need+futureNeed)return
        const original=Int16Array.from(s.pcm.splice(0,need)),{pcm,valid}=this.rendererPcm(original,s.rate),id=++this.seq
        let lookaheadPcm
        if(futureNeed&&s.pcm.length){
          const future=this.rendererPcm(Int16Array.from(s.pcm.slice(0,futureNeed)),s.rate)
          lookaheadPcm=btoa(String.fromCharCode(...future.pcm.subarray(0,future.valid*2)))
          this.metrics.lookaheadBlocks=(this.metrics.lookaheadBlocks||0)+1
        }
        const final=this.neutralMode?s.ended&&s.pcm.length===0:true
        const b={id,pcm:original,rate:s.rate,valid,sent:performance.now(),images:null}
        this.blocks.set(id,b);this.playQueue.push(b)
        this.ws.send(JSON.stringify({type:'audio',epoch:this.epoch,id,index:0,validSamples:valid,last:final,pcm:btoa(String.fromCharCode(...pcm)),...(lookaheadPcm?{lookaheadPcm}:{})}))
        this.metrics.gpuSentBlocks=(this.metrics.gpuSentBlocks||0)+1;this.metrics.maxGpuBufferedBytes=Math.max(this.metrics.maxGpuBufferedBytes||0,this.ws.bufferedAmount||0)
      }
    }catch{void this.recover('La GPU no pudo recibir el audio nativo.')}
  }
  resetVideo(){
    this.metrics.videoResets++;this.epoch++
    this.blocks.clear();for(const b of this.playQueue)this.closeImages(b.images)
    this.playQueue=[];this.segments=[];this.segment=null;this.audioQueue=[];this.audioPendingSeconds=0;this.clearFrames();this.idleDecode=false
    if(!this.videoFailed&&!this.recovering&&this.gpuReady&&this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'interrupt',epoch:this.epoch}))
  }
  receive(buffer){
    if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<4||buffer.byteLength>8_000_000)throw Error('invalid_packet')
    const n=new DataView(buffer).getUint32(0,true)
    if(n>4096||4+n>buffer.byteLength)throw Error('invalid_header')
    const m=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,n)))
    // Flow control: acknowledge every packet on arrival so the GPU never queues video the link cannot carry.
    if(Number.isSafeInteger(m.seq)&&this.ws?.readyState===WebSocket.OPEN){this.ws.send(JSON.stringify({type:'ack',seq:m.seq}));this.metrics.acks=(this.metrics.acks||0)+1}
    this.metrics.transportBytes=(this.metrics.transportBytes||0)+buffer.byteLength
    if(Number.isSafeInteger(m.q))this.metrics.minJpegQuality=Math.min(this.metrics.minJpegQuality||100,m.q);if(Number.isSafeInteger(m.px))this.metrics.minVideoPx=Math.min(this.metrics.minVideoPx||4096,m.px)
    if(m.type!=='block'||m.epoch!==this.epoch)return
    const neutral=m.id===0&&m.idleHold===true&&this.neutralMode
    if(m.fps!==this.fps||!Array.isArray(m.frameSizes)||m.frameSizes.length<1||m.frameSizes.length>64||m.audioBytes!==this.samples*2)throw Error('invalid_geometry')
    const block=m.id===0?null:this.blocks.get(m.id)
    if(m.id!==0&&(!block||block.decoding)){this.metrics.staleVideoBlocks++;return}
    if(block&&m.validSamples!==block.valid)throw Error('unexpected_block')
    this.metrics.maxPacketBytes=Math.max(this.metrics.maxPacketBytes,buffer.byteLength)
    const now=this.ctx.currentTime,started=performance.now()
    if(block){
      block.decoding=true;this.metrics.blocks++;if(!this.metrics.firstSpeechBlockMs)this.metrics.firstSpeechBlockMs=Math.round(started-block.sent);this.metrics.maxGpuDelayMs=Math.max(this.metrics.maxGpuDelayMs,Math.round(started-block.sent))
      if(Number.isFinite(m.modelMs))this.metrics.maxGpuBlockMs=Math.max(this.metrics.maxGpuBlockMs,Math.round(m.modelMs))
    }else{
      this.metrics.idleBlocks++
      if(neutral&&m.frameSizes.length!==1)throw Error('invalid_neutral_geometry')
      if(!neutral&&this.lastIdleArrival)this.metrics.maxIdleArrivalGapMs=Math.max(this.metrics.maxIdleArrivalGapMs||0,Math.round(started-this.lastIdleArrival));this.lastIdleArrival=started
      if(!neutral&&(this.idleDecode||this.sources.size||this.playQueue.some(b=>b.decoding)||this.idleAt>now+1.2)){this.metrics.idleDropped++;return}
      this.idleDecode=true
    }
    let cursor=4+n+m.audioBytes
    const blobs=[]
    for(const size of m.frameSizes){
      if(!Number.isSafeInteger(size)||size<=0||cursor+size>buffer.byteLength)throw Error('invalid_jpeg')
      blobs.push(new Blob([buffer.slice(cursor,cursor+size)],{type:'image/jpeg'}));cursor+=size
    }
    if(cursor!==buffer.byteLength)throw Error('packet_trailing_bytes')
    const epoch=this.epoch,connection=this.connection
    // A bounded decode job owns one real block. No per-frame deadlines before pairing.
    void Promise.allSettled(blobs.map(blob=>createImageBitmap(blob))).then(results=>{
      const images=results.filter(x=>x.status==='fulfilled').map(x=>x.value)
      if(!block&&epoch===this.epoch&&connection===this.connection)this.idleDecode=false
      if(this.closed||this.videoFailed||this.recovering||epoch!==this.epoch||connection!==this.connection){this.closeImages(images);return}
      if(images.length!==blobs.length){this.closeImages(images);this.error('No se pudo decodificar el vídeo de Sarah.');return}
      this.metrics.maxDecodeMs=Math.max(this.metrics.maxDecodeMs,Math.round(performance.now()-started))
      if(block){
        if(this.blocks.get(m.id)!==block){this.closeImages(images);return}
        this.blocks.delete(m.id);block.images=images;this.recoveryAttempts=0;this.pump()
      }else{
        if(neutral){
          if(this.neutralImage)this.neutralImage.close()
          this.neutralImage=images[0];this.neutralShown=false
          return
        }
        if(this.sources.size){this.closeImages(images);this.metrics.idleDropped++;return}
        const at=Math.max(this.ctx.currentTime+.02,this.idleAt)
        images.forEach((image,i)=>this.frames.push({image,at:at+i/this.fps,speech:false}))
        this.frames.sort((a,b)=>a.at-b.at);this.idleAt=at+images.length/this.fps
      }
    }).catch(()=>{if(connection===this.connection)void this.recover('No se pudo preparar el vídeo de Sarah.')})
  }
  presentationTime(){
    const renderTime=this.ctx.currentTime
    if(this.ctx.state!=='running'||typeof this.ctx.getOutputTimestamp!=='function')return renderTime
    const ts=this.ctx.getOutputTimestamp(),age=(performance.now()-ts.performanceTime)/1000
    if(!Number.isFinite(ts.contextTime)||ts.contextTime<=0||!Number.isFinite(age)||age<-.02||age>.25)return renderTime
    const actual=Math.max(0,Math.min(renderTime,ts.contextTime+Math.max(0,age)))
    this.metrics.maxAudioClockOffsetMs=Math.max(this.metrics.maxAudioClockOffsetMs||0,Math.round((renderTime-actual)*1000))
    return actual
  }
  showNeutral(wall){
    if(!this.neutralImage||this.videoFailed)return false
    if(!this.neutralShown){
      const im=this.neutralImage
      if(this.canvas.width!==im.width||this.canvas.height!==im.height){this.canvas.width=im.width;this.canvas.height=im.height}
      const c=this.canvas.getContext('2d');if(!c)return false
      if(this.lastDraw){const gap=Math.max(0,Math.round(wall-this.lastDraw));this.metrics.maxFrameGapMs=Math.max(this.metrics.maxFrameGapMs||0,gap);this.frozenMs=(this.frozenMs||0)+Math.max(0,gap-650)}
      c.drawImage(im,0,0);this.neutralShown=true;this.visible=true
      this.metrics.neutralDraws=(this.metrics.neutralDraws||0)+1
      if(!this.started){this.started=true;clearTimeout(this.timer);this.resolve()}
      this.status({gpuVideo:true,gpuLabel:this.canvas.width+' × '+this.canvas.height+' · escucha neutra'})
    }else if(this.lastDraw){
      this.metrics.neutralHoldMs=(this.metrics.neutralHoldMs||0)+Math.max(0,Math.round(wall-this.lastDraw))
    }
    this.lastDraw=wall
    return true
  }
  draw=()=>{
    if(this.closed)return
    let frame;const now=this.presentationTime()
    while(this.frames.length&&this.frames[0].at<=now){
      const candidate=this.frames.shift()
      if(!candidate.speech&&this.sources.size&&now>=this.speechAt){candidate.image.close();this.metrics.lateFrames++;continue}
      if(frame){if(frame.speech)this.metrics.speechFramesDropped=(this.metrics.speechFramesDropped||0)+1;frame.image.close();this.metrics.lateFrames++}frame=candidate
    }
    const wall=performance.now()
    if(frame){
      if(this.neutralShown){this.neutralShown=false;this.visible=false}
      const im=frame.image
      if(this.canvas.width!==im.width||this.canvas.height!==im.height){this.canvas.width=im.width;this.canvas.height=im.height}
      const c=this.canvas.getContext('2d');if(!c){im.close();this.error('Canvas no disponible');return}
      c.drawImage(im,0,0);im.close();this.metrics.frames++
      const lane=frame.speech?'speechFrames':'idleFrames';this.metrics[lane]++
      if(frame.speech){const lag=Math.max(0,Math.round((now-frame.at)*1000));this.metrics.maxSpeechPresentationLagMs=Math.max(this.metrics.maxSpeechPresentationLagMs||0,lag);if(lag>80)this.metrics.speechFramesOver80ms=(this.metrics.speechFramesOver80ms||0)+1}
      if(this.lastDraw){const gap=Math.round(wall-this.lastDraw);this.metrics.maxFrameGapMs=Math.max(this.metrics.maxFrameGapMs,gap);this.frozenMs+=Math.max(0,gap-650)}
      this.lastDraw=wall
      if(!this.visible){this.visible=true;this.status({gpuVideo:true,gpuLabel:this.canvas.width+' × '+this.canvas.height+' · GPU '+(this.info?.engine||'FlashHead')+' persistente'})}
      if(!this.started){this.started=true;clearTimeout(this.timer);this.resolve()}
    }else if(this.neutralMode&&(now>=this.next||(Number.isFinite(this.speechAt)&&now<this.speechAt))&&this.showNeutral(wall)){
      // Deliberately stationary listening is not a rendered motion frame.
    }else if(!this.videoFailed&&this.visible&&wall-this.lastDraw>650){this.visible=false;this.status({gpuVideo:this.started,gpuLabel:'Último fotograma · vídeo retrasado'})}
    this.raf=requestAnimationFrame(this.draw)
  }
  interrupt(){
    const n=this.sources.size;this.metrics.interruptions++
    for(const source of this.sources){source.onended=null;try{source.stop()}catch{};try{source.disconnect()}catch{}}
    this.sources.clear();this.next=this.ctx.currentTime;this.speechAt=Infinity;this.resetVideo();return n
  }
  snapshotMetrics(){
    const tail=this.lastDraw?Math.max(0,Math.round(performance.now()-this.lastDraw)):Math.round(performance.now()-this.created)
    return {...this.metrics,maxFrameGapMs:Math.max(this.metrics.maxFrameGapMs,tail),videoFrozenMs:Math.round(this.frozenMs+Math.max(0,tail-650))}
  }
  close(){
    if(this.closed)return;this.closed=true;this.connection=(this.connection||0)+1;clearTimeout(this.timer);clearInterval(this.interval);cancelAnimationFrame(this.raf)
    for(const s of this.sources){s.onended=null;try{s.stop()}catch{};try{s.disconnect()}catch{}}
    this.sources.clear();this.blocks.clear();for(const b of this.playQueue)this.closeImages(b.images)
    this.playQueue=[];this.segments=[];this.audioQueue=[];this.audioPendingSeconds=0;this.clearFrames()
    if(this.neutralImage){this.neutralImage.close();this.neutralImage=null}
    try{if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'close'}));this.ws.close()}catch{}
    this.reject(Error('closed'))
  }
}
