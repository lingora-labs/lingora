#!/usr/bin/env node
// Exploratory pilot ONLY: human native recordings, reference word changed, no learner error claims.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)('typescript')
const [ref,manifest,audioDir,out='p0a-out']=process.argv.slice(2)
if(!/^[a-f0-9]{40}$/.test(ref??''))throw Error('exact_candidate_required')
const preview='https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app'
const access=process.env.LINGORA_P0A_ACCESS
if(!access)throw Error('lab_access_missing')
const proto={};new Function('exports','module','require',ts.transpileModule(execFileSync('git',['show',ref+':lib/voice/call/gemini-protocol.ts'],{encoding:'utf8'}),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(proto,{exports:proto},()=>{throw Error('unexpected_import')})
const rows=fs.readFileSync(manifest,'utf8').trim().split('\n').map(JSON.parse)
const tokens=s=>s.normalize('NFC').toLocaleLowerCase('es').match(/[\p{L}\p{M}]+/gu)??[]
const eligible=r=>r.lang==='es'&&r.whisper?.cer===0&&Array.isArray(r.unverified)&&!r.unverified.length&&r.duration_s<=10&&/^[a-z]{2}-\d{4}$/.test(r.id)&&typeof r.cv_clip==='string'
const all=rows.filter(eligible).sort((a,b)=>a.id.localeCompare(b.id))
const seen=new Set(),selected=[]
function add(r,word,expected,bucket){
 if(!r||seen.has(r.cv_clip)||!word||! /^[\p{L}\p{M}]+$/u.test(word)||tokens(r.target).filter(w=>w===word.toLocaleLowerCase('es')).length!==1)return false
 seen.add(r.cv_clip);selected.push({id:r.id,word,target:r.target,expected,bucket,audio:r.audio});return true
}
for(const [bucket,n] of [['sub_subtle',3],['sub_moderate',3],['sub_gross',2],['indel',2]]){
 let count=0
 for(const r of all){const l=r.label;if(l?.bucket!==bucket||!l.word_level_scorable||!l.original||!l.replacement||tokens(r.prompt).includes(l.replacement.toLocaleLowerCase('es')))continue
 if(add(r,l.replacement,'mismatch',bucket)&&++count===n)break}
 if(count!==n)throw Error('insufficient_eligible_'+bucket)
}
let count=0
for(const r of all){if(r.label)continue
 const words=tokens(r.target).filter(w=>w.length>=4)
 const word=words[Math.floor(words.length/2)]
 if(add(r,word,'match','clean')&&++count===10)break
}
if(count!==10)throw Error('insufficient_clean')
const ordered=Array.from({length:10},(_,i)=>[selected[i],selected[10+i]]).flat()
fs.mkdirSync(out,{recursive:true})
const report={candidate:ref,source:'Lingolix pronunciation-benchmark f8750aa76d86efa67cdc0c5f2fea4b7c5b5a97c4; Common Voice CC0; source transcript ASR-verified, not expert phonetic labels',scope:'20 distinct human recordings; 10 planted word-reference mismatches and 10 matching controls; exploratory, not P0-B, not learner pronunciation accuracy',criterion:'report exact match/mismatch/no evidence separately, no retries, no pass threshold or certification',planned:ordered.map(({id,expected,bucket})=>({id,expected,bucket})),trials:[],stopReason:null}
const save=()=>fs.writeFileSync(path.join(out,'human-mismatch-pilot.json'),JSON.stringify(report,null,2)+'\n')
save()
let last=0
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function mint(){
 await sleep(Math.max(0,last+11000-Date.now()));last=Date.now()
 const res=await fetch(preview+'/api/call/gemini-lab-token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:preview},body:JSON.stringify({credential:access,freeProject:true,recoverGemini:true}),signal:AbortSignal.timeout(15000),cache:'no-store'})
 const j=await res.json().catch(()=>null)
 if(!res.ok||j?.model!==proto.GEMINI_MODEL||typeof j?.token!=='string'||!j.token.startsWith('auth_tokens/'))throw Error('mint_unavailable_http_'+res.status)
 return j.token
}
function audioFile(x){
 const p=path.join(audioDir,'audio',x.id+'.wav')
 if(!fs.existsSync(p))throw Error('missing_audio_'+x.id)
 return execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-i',p,'-ar','16000','-ac','1','-f','s16le','pipe:1'],{maxBuffer:2*1024*1024})
}
async function trial(x){
 const pcm=audioFile(x),hash=crypto.createHash('sha256').update(pcm).digest('hex'),token=await mint(),started=Date.now()
 return new Promise(resolve=>{
 let done=false,ready=false
 const ws=new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token='+encodeURIComponent(token))
 ws.binaryType='arraybuffer'
 const finish=r=>{if(done)return;done=true;clearTimeout(timer);try{ws.close(1000)}catch{};resolve({...r,pcmSHA256:hash,elapsedMs:Date.now()-started})}
 const timer=setTimeout(()=>finish({decision:'no_evidence',reason:ready?'no_tool':'setup_timeout',infra:!ready}),35000)
 ws.onopen=()=>ws.send(JSON.stringify({setup:proto.setupForSession()}))
 ws.onmessage=e=>{
 if(done)return
 let m;try{m=JSON.parse(typeof e.data==='string'?e.data:new TextDecoder().decode(e.data))}catch{finish({decision:'no_evidence',reason:'invalid_message',infra:true});return}
 if(m.error){finish({decision:'no_evidence',reason:'provider_error',infra:true});return}
 if(m.setupComplete!==undefined&&!ready){
 ready=true
 const history=[{role:'user',parts:[{text:'Quiero practicar la lectura en español.'}]},{role:'model',parts:[{text:'Lee esta frase: '+x.target+' Comprueba especialmente la palabra «'+x.word+'».'},{text:'[Evaluación acústica de laboratorio: escucha la grabación, sin asumir que coincide con la referencia. Indica si se oye la palabra objetivo o una palabra con sonidos distintos. No penalices variantes regionales legítimas. Si hay evidencia, usa acoustic.status=observed, source=current, word=palabra objetivo y observation exactamente COINCIDE o NO_COINCIDE; indica el rasgo relevante. Si no puedes determinarlo, usa inconclusive. No respondas por cuenta propia, llama consultar_sol.]'}]}]
 ws.send(JSON.stringify({clientContent:{turns:[...history,{role:'user',parts:[{inlineData:{mimeType:'audio/pcm;rate=16000',data:pcm.toString('base64')}}]}],turnComplete:true}}))
 return}
 const call=m.toolCall?.functionCalls?.find(c=>c.name==='consultar_sol')
 if(call){const e=proto.parseNativeAcousticEvidence(call.args?.acoustic)
 const valid=e.status==='observed'&&e.source==='current'&&typeof e.word==='string'&&e.word.normalize('NFC').toLocaleLowerCase('es')===x.word.normalize('NFC').toLocaleLowerCase('es')
 const d=valid&&e.observation==='COINCIDE'?'match':valid&&e.observation==='NO_COINCIDE'?'mismatch':'no_evidence'
 finish({decision:d,reason:valid?'observed':'unavailable_or_wrong_target'})
 }
 }
 ws.onerror=()=>finish({decision:'no_evidence',reason:'socket_error',infra:true})
 ws.onclose=e=>finish({decision:'no_evidence',reason:'closed_without_tool',infra:!ready||e.code!==1000})
 })
}
try{
 const r=await fetch(preview+'/api/call/gemini-lab-token',{redirect:'error',signal:AbortSignal.timeout(15000)})
 const j=await r.json().catch(()=>null)
 if(!r.ok||j?.mode!=='private_access_link'||j?.model!==proto.GEMINI_MODEL)throw Error('preflight_http_'+r.status)
 for(const x of ordered){const v=await trial(x);const row={id:x.id,bucket:x.bucket,expected:x.expected,...v,result:v.decision==='no_evidence'?'no_evidence':v.decision===x.expected?'correct':'error'};report.trials.push(row);save();console.log(JSON.stringify(row));if(v.infra){report.stopReason=v.reason;break}}
}catch(e){report.stopReason=/^(mint_unavailable_http_|preflight_http_)\d+$/.test(String(e.message))?e.message:'input_or_transport_error'}
report.summary=Object.fromEntries(['match','mismatch'].map(k=>{const a=report.trials.filter(t=>t.expected===k);return [k,{n:a.length,correct:a.filter(t=>t.result==='correct').length,error:a.filter(t=>t.result==='error').length,noEvidence:a.filter(t=>t.result==='no_evidence').length}]}))
report.complete=!report.stopReason&&report.trials.length===20
save();console.log(JSON.stringify({complete:report.complete,stopReason:report.stopReason,summary:report.summary}))
if(!report.complete)process.exitCode=1
