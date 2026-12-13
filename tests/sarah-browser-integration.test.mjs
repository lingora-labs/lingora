import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {chromium} from 'playwright'

test('R5 real Chromium canvas and Web Audio with simulated GPU', {timeout:120000}, async()=>{
 const dir='artifacts/r5'
 await fs.mkdir(dir,{recursive:true})
 const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']})
 const page=await browser.newPage({viewport:{width:640,height:640}})
 try{
  await page.goto('about:blank')
  await page.setContent('<canvas id="face" width="512" height="512"></canvas>')
  const source=await fs.readFile(new URL('../app/beta/voice/gemini-gpu-output.js',import.meta.url),'utf8')
  await page.addScriptTag({content:source.replace('export class GeminiGpuOutput','class GeminiGpuOutput')+'\nwindow.Player=GeminiGpuOutput;'})
  const result=await page.evaluate(async()=>{
   const sleep=ms=>new Promise(r=>setTimeout(r,ms)), samples=7680
   const canvas=document.querySelector('#face'),ctx=new AudioContext()
   await ctx.resume()
   const fixture=document.createElement('canvas');fixture.width=fixture.height=512
   const fc=fixture.getContext('2d'),jpeg=[]
   for(let i=0;i<12;i++){
    fc.fillStyle='#222';fc.fillRect(0,0,512,512)
    fc.fillStyle='#e4b28c';fc.beginPath();fc.ellipse(256,250,140,180,0,0,Math.PI*2);fc.fill()
    fc.fillStyle='#222';fc.fillRect(185,205,35,12);fc.fillRect(290,205,35,12)
    fc.fillRect(220,320,72,8+i*2)
    jpeg.push(new Uint8Array(await (await new Promise(r=>fixture.toBlob(r,'image/jpeg',.85))).arrayBuffer()))
   }
   let seq=0,auth,player,interval,epoch=0,phase='idle'
   const draws=[],audio=[],errors=[]
   const realDraw=CanvasRenderingContext2D.prototype.drawImage
   CanvasRenderingContext2D.prototype.drawImage=function(im,...args){
    const ret=realDraw.call(this,im,...args)
    if(this.canvas===canvas)draws.push({t:performance.now(),w:canvas.width,h:canvas.height,iw:im.width,ih:im.height,phase})
    return ret
   }
   const originalStart=AudioBufferSourceNode.prototype.start
   AudioBufferSourceNode.prototype.start=function(at,...args){
    audio.push({at,duration:this.buffer.duration});return originalStart.call(this,at,...args)
   }
   const packet=(id,valid,ep)=>{
    const h=new TextEncoder().encode(JSON.stringify({type:'block',id,epoch:ep,seq:++seq,fps:25,frameSizes:jpeg.map(x=>x.length),audioBytes:samples*2,validSamples:valid,px:512,q:85}))
    const out=new Uint8Array(4+h.length+samples*2+jpeg.reduce((a,b)=>a+b.length,0))
    new DataView(out.buffer).setUint32(0,h.length,true);out.set(h,4)
    let p=4+h.length+samples*2;for(const j of jpeg){out.set(j,p);p+=j.length}
    return out.buffer
   }
   class Socket{
    static OPEN=1
    readyState=1;bufferedAmount=0
    constructor(){queueMicrotask(()=>this.onopen?.())}
    send(raw){
     const m=JSON.parse(raw)
     if(m.type==='auth'){
      auth=m.capabilities
      queueMicrotask(()=>{this.onmessage?.({data:JSON.stringify({type:'ready',samples,fps:25,lookaheadSamples:samples})});this.idle();interval=setInterval(()=>{if(phase==='idle')this.idle()},480)})
     }
     if(m.type==='audio')setTimeout(()=>this.onmessage?.({data:packet(m.id,m.validSamples,m.epoch)}),10)
     if(m.type==='interrupt')epoch=m.epoch
    }
    idle(){this.onmessage?.({data:packet(0,samples,epoch)})}
    close(){clearInterval(interval);this.readyState=3}
   }
   window.WebSocket=Socket
   player=new window.Player(ctx,canvas,{url:'ws://fake.invalid',token:'test',samples,fps:25},()=>{},e=>errors.push(e))
   try{
    await Promise.race([player.ready,sleep(5000).then(()=>{throw Error('first frame timeout')})])
    const start=performance.now()
    await sleep(30000)
    const end=performance.now(),idle=draws.filter(x=>x.t>=start&&x.t<=end)
    const gaps=[idle[0]?.t-start||0,end-(idle.at(-1)?.t||start),...idle.slice(1).map((x,i)=>x.t-idle[i].t)]
    phase='speech';clearInterval(interval)
    const pcm=new Int16Array(24000*4)
    for(let i=0;i<pcm.length;i++)pcm[i]=Math.round(3500*Math.sin(i*2*Math.PI*220/24000))
    const bytes=new Uint8Array(pcm.buffer);let raw=''
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
    player.push(btoa(raw),'audio/pcm;rate=24000');player.endTurn()
    const deadline=performance.now()+15000
    while((!audio.length||player.hasAudio)&&performance.now()<deadline)await sleep(20)
    const metrics=player.snapshotMetrics()
    const duration=audio.reduce((s,x)=>s+x.duration,0)
    return {auth,idleMs:end-start,idleFrames:idle.length,maxIdleGapMs:Math.max(...gaps),dimensions:draws.every(x=>x.w===512&&x.h===512&&x.iw===512&&x.ih===512),speechFrames:metrics.speechFrames,speechDuration:duration,speechFps:metrics.speechFrames/duration,dropped:metrics.speechFramesDropped||0,late:metrics.lateFrames,errors,metrics,audioState:ctx.state}
   }finally{player.close();await ctx.close();clearInterval(interval)}
  })
  await page.screenshot({path:dir+'/canvas.png'})
  await fs.writeFile(dir+'/metrics.json',JSON.stringify(result,null,2))
  console.log(JSON.stringify(result))
  assert.deepEqual(result.auth,['lookahead-v1'])
  assert.ok(result.idleMs>=30000&&result.idleFrames>0&&result.maxIdleGapMs<=200,'idle gap '+result.maxIdleGapMs)
  assert.ok(result.dimensions,'512 fixed')
  assert.equal(result.audioState,'running')
  assert.equal(result.speechDuration,4)
  assert.ok(result.speechFps>=20,'speech FPS '+result.speechFps)
  assert.deepEqual(result.errors,[])
 }finally{await browser.close()}
})
