// LAB-ONLY (DAE): measures when gpt-live-transcribe returns text for a synthetic clip streamed in real time.
import fs from 'node:fs';import {execFileSync} from 'node:child_process'
const PREVIEW=(process.env.LINGORA_P0A_PREVIEW||'https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app').replace(/\/$/,'')
const ACCESS=(process.env.LINGORA_P0A_ACCESS||'').trim();if(!ACCESS){console.error('no access');process.exit(2)}
const SHA=process.env.STT_REF||''
const PHRASES=[
 ['short','Quiero practicar español contigo esta tarde'],
 ['long','Ayer fui al mercado con mi hermana y compramos frutas verduras y un poco de pescado para la cena']]
function clip(text){fs.writeFileSync('/tmp/p.txt',text);execFileSync('espeak',['-v','es','-s','150','-w','/tmp/p.wav','-f','/tmp/p.txt']);execFileSync('ffmpeg',['-v','error','-y','-i','/tmp/p.wav','-ar','24000','-ac','1','-f','s16le','/tmp/p.pcm']);return fs.readFileSync('/tmp/p.pcm').toString('base64')}
// wait for Preview to serve the revision
for(let i=0;i<60;i++){try{const r=await fetch(PREVIEW+'/api/call/stt-lab');if(r.ok){const j=await r.json();if(!SHA||(j.revision||'').startsWith(SHA.slice(0,7)))break}}catch{};await new Promise(r=>setTimeout(r,10000));if(i==59){console.log('PREVIEW_NOT_READY');process.exit(3)}}
if(fs.readFileSync('tools/stt/RUN','utf8').includes('ek_probe')){
  const r=await fetch(PREVIEW+'/api/call/stt-lab',{method:'POST',headers:{'Content-Type':'application/json',Origin:new URL(PREVIEW).origin},body:JSON.stringify({credential:ACCESS,mode:'ek_probe'})})
  console.log('EK_PROBE',r.status,JSON.stringify(await r.json()));process.exit(0)
}
const out=[]
const plan=[]
for(const [n] of PHRASES)for(const mode of ['late_commit'])for(let k=0;k<(n==='short'?4:3);k++)plan.push([n,mode,k])
for(const [n,mode,k] of plan){
  const pcm=clip(PHRASES.find(p=>p[0]===n)[1]);let res
  for(let a=0;a<3;a++){
    const r=await fetch(PREVIEW+'/api/call/stt-lab',{method:'POST',headers:{'Content-Type':'application/json',Origin:new URL(PREVIEW).origin},body:JSON.stringify({credential:ACCESS,pcm,mode,periodMs:800})})
    res=await r.json();if(r.status!==429)break;await new Promise(r=>setTimeout(r,4000))
  }
  const ev=res.events||[];const tx=ev.filter(e=>/transcription\.(delta|completed)$/.test(e.type))
  const firstText=tx[0];const completed=ev.filter(e=>e.type.endsWith('transcription.completed'))
  const row={phrase:n,mode,k,seconds:res.seconds,error:res.error||null,firstTextAfterAudioStartMs:firstText?firstText.t-res.audioStartMs:null,firstTextAfterAudioEndMs:firstText?firstText.t-res.audioEndMs:null,firstType:firstText?.type||null,
    deltas:ev.filter(e=>e.type.endsWith('transcription.delta')).length,lateCommitAtMs:(()=>{const c=ev.find(e=>e.type==='client_commit_late');return c?c.t-res.audioEndMs:null})(),lastDeltaAfterAudioEndMs:(()=>{const d=ev.filter(e=>e.type.endsWith('transcription.delta'));return d.length?d.at(-1).t-res.audioEndMs:null})(),deltaTimesAfterAudioStartMs:ev.filter(e=>e.type.endsWith('transcription.delta')).map(e=>e.t-res.audioStartMs),deltaText:ev.filter(e=>e.type.endsWith('transcription.delta')).map(e=>e.text).join('').slice(0,160),completedCount:completed.length,lastCompletedAfterAudioEndMs:completed.length?completed.at(-1).t-res.audioEndMs:null,text:(completed.map(e=>e.text).join(' ')||'').slice(0,160),errors:ev.filter(e=>e.type==='error'||e.type==='ws_error').map(e=>e.text||e.type)}
  out.push(row);console.log('STT_ROW',JSON.stringify(row))
  await new Promise(r=>setTimeout(r,3500))
}
fs.mkdirSync('tools/stt',{recursive:true});fs.writeFileSync('tools/stt/RESULT.json',JSON.stringify(out,null,1))
