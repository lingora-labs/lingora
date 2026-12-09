// No live token, no paid fallbacks. Only the fixed synthetic test endpoint is invoked.
import fs from 'node:fs'
import crypto from 'node:crypto'
const SHA=process.env.P0A_REF,access=process.env.LINGORA_P0A_ACCESS
const preview='https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app'
if(!access||!/^[a-f0-9]{40}$/.test(SHA??''))throw Error('missing_authorized_context')
const phrases=['Soy de Marruecos.','Repite favorita. Mi música favorita es el rap.','La física cuántica estudia la materia y la energía.']
const out='p0a-out/tts-proof'
fs.mkdirSync(out,{recursive:true})
const rows=[],report={ref:SHA,model:'gemini-3.8-flash-lite-tts',planned:6,scope:'synthetic; same authorized free project; no GPU/Sol; independent CPU ASR follows',rows}
const save=()=>fs.writeFileSync(out+'/results.json',JSON.stringify(report,null,2)+'\n')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function wav(pcm){const b=Buffer.alloc(44);b.write('RIFF');b.writeUInt32LE(pcm.length+36,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(pcm.length,40);return Buffer.concat([b,pcm])}
try{
 let ready=false
 for(let i=0;i<72;i++){
   try{const r=await fetch(preview+'/api/call/gemini-lab-token',{redirect:'error',signal:AbortSignal.timeout(10000)}),j=await r.json();if(r.ok&&j.ttsProof===true&&j.revision===SHA&&j.mode==='private_access_link'){ready=true;break}}catch{}
   await sleep(5000)
 }
 if(!ready)throw Error('exact_preview_unavailable')
 for(let rep=1;rep<=2;rep++)for(let i=0;i<3;i++){
   const name='fixture-'+i+'-rep-'+rep,started=Date.now()
   const r=await fetch(preview+'/api/call/gemini-lab-token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:preview},body:JSON.stringify({credential:access,freeProject:true,recoverGemini:true,ttsProbe:i}),signal:AbortSignal.timeout(25000)})
   const j=await r.json().catch(()=>null)
   const row={name,expected:phrases[i],rep,fixture:i,status:r.status,ok:r.ok&&j?.ok===true,firstAudioMs:j?.firstAudioMs??null,totalMs:j?.ms??null,clientElapsedMs:Date.now()-started,audioMs:j?.audioMs??null,nonAudioDeltas:j?.nonAudioDeltas??null,usage:j?.usage??{},completed:j?.completed===true,error:typeof j?.error==='string'?j.error.slice(0,80):null,providerStatus:j?.providerStatus??null}
   if(row.ok&&j.model===report.model&&j.rate===24000&&typeof j.pcm==='string'){
     const pcm=Buffer.from(j.pcm,'base64')
     if(!pcm.length||pcm.length%2||pcm.length>720000||pcm.length!==j.bytes)throw Error('invalid_pcm')
     const audio=wav(pcm);fs.writeFileSync(out+'/'+name+'.wav',audio);row.wav=name+'.wav';row.sha256=crypto.createHash('sha256').update(audio).digest('hex')
   }else{row.ok=false}
   rows.push(row);save();console.log(JSON.stringify(row))
   if(!row.ok){report.stopReason='provider_or_protocol_failure';throw Error(report.stopReason)}
   await sleep(Math.max(0,11000-(Date.now()-started)))
 }
}catch(e){report.stopReason??='probe_incomplete';console.error('[tts-proof]',report.stopReason);process.exitCode=1}
finally{save()}
