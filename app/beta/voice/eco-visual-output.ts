import type { VisualSpeechOutput } from './speech-player'
// The opaque-origin frame receives ONLY an explicitly selected avatar asset and synthesized Tutor audio.
// It has no microphone permission, no Tutor text, no keys, and no same-origin app storage.
type Pending = {id:number;resolve:()=>void;reject:(e:Error)=>void;onEnd:()=>void;timer:ReturnType<typeof setTimeout>;duration:number;started:number;elapsed:number}
export class EcoVisualOutput implements VisualSpeechOutput {
  private sequence=0
  private pending:Pending|null=null
  private rate=1
  private closed=false
  constructor(private port:MessagePort,private onFailure:(why:string)=>void){
    port.onmessage=e=>this.receive(e.data)
    port.start()
  }
  private receive(m:any){
    if(this.closed||!m||typeof m!=='object')return
    const p=this.pending
    if(m.type==='error'){
      if(p&&m.id!==undefined&&m.id!==p.id)return
      this.stop()
      this.onFailure(typeof m.message==='string'?m.message.slice(0,240):'Motor visual no disponible')
      return
    }
    if(!p||m.id!==p.id)return
    if(m.type==='started'){
      p.duration=typeof m.duration==='number'&&Number.isFinite(m.duration)?Math.max(0,m.duration):0
      p.started=performance.now()
      clearTimeout(p.timer);p.resolve()
    }
    if(m.type==='progress'&&typeof m.elapsed==='number'&&Number.isFinite(m.elapsed)){p.elapsed=Math.max(0,m.elapsed);p.started=performance.now()}
    if(m.type==='ended'){this.pending=null;clearTimeout(p.timer);p.resolve();p.onEnd()}
  }
  async play(blob:Blob,rate:number,onEnd:()=>void):Promise<void>{
    this.stop(); if(this.closed)throw Error('closed')
    const id=++this.sequence
    const bytes=await blob.arrayBuffer()
    if(this.closed||id!==this.sequence)throw Error('stopped')
    this.rate=rate
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{if(this.pending?.id!==id)return;this.stop();this.onFailure('No se pudo iniciar el audio sincronizado.')},15000)
      this.pending={id,resolve,reject,onEnd,timer,duration:0,started:0,elapsed:0}
      this.port.postMessage({type:'play',id,rate,bytes},[bytes])
    })
  }
  stop(){this.sequence++;const p=this.pending;this.pending=null;if(p){clearTimeout(p.timer);p.reject(Error('stopped'))}if(!this.closed)this.port.postMessage({type:'stop'})}
  pause(){if(!this.closed)this.port.postMessage({type:'pause'})}
  resume(){if(!this.closed)this.port.postMessage({type:'resume'})}
  setRate(rate:number){this.rate=rate;if(!this.closed)this.port.postMessage({type:'rate',rate})}
  heardFraction(){const p=this.pending;return p&&p.duration>0?Math.min(1,p.elapsed/p.duration):0}
  close(){if(this.closed)return;this.stop();this.closed=true;this.port.postMessage({type:'close'});this.port.close()}
}
