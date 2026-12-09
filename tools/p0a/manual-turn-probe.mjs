#!/usr/bin/env node
// Single-connection manual turn probe. Existing Vad, no replay, no Sol, no GPU.
// Synthetic historical phrases only. The provider's tool call cannot dispatch a tutor.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)('typescript')
const [ref,out='p0a-out',wavdir='tools/p0a/wav']=process.argv.slice(2)
const preview='https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app'
const access=process.env.LINGORA_P0A_ACCESS
if(!access||!/^[a-f0-9]{40}$/.test(ref??''))throw Error('missing_authorized_lab_context')
function load(src){const o={};new Function('exports','module','require',ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(o,{exports:o},()=>{throw Error('unexpected_import')});return o}
const proto=load(fs.readFileSync('lib/voice/call/gemini-protocol.ts','utf8'))
const {Vad,VAD_DEFAULTS,frameDb}=load(execFileSync('git',['show',ref+':app/beta/voice/vad.ts'],{encoding:'utf8'}))
const ctl=execFileSync('git',['show',ref+':app/beta/voice/gemini-sarah-session.js'],{encoding:'utf8'})
const encode=new Function(ctl.slice(ctl.indexOf('function encode('),ctl.indexOf('function play('))+'\nreturn encode')()
const phrases=['Soy Marruecos.','Yo querer practicar español conversación.','Hoy levantaste temprano, tomar café.','Tengo ganas de viajar España.','Puedo practicar español con tú.','Pero está curioso del vinilo.','Compré una tocadiscos.','Necesito varios horas de reposo.','Soy de Marruecos.','Quiero practicar conversación en español.','Me gusta viajar a España.','Puedo practicar español contigo.']
const norm=s=>s.normalize('NFC').toLocaleLowerCase('es').match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')??''
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const frameN=1024,period=frameN/48
const report={ref,model:proto.GEMINI_MODEL,scope:'manual VAD single connection; synthetic pilot; no tutor dispatch, no audio rendered; no certification',criterion:'report literal match, altered, absent separately; require one complete locally bounded activity; no retries; repeat truncation controls; pause tolerance offline only',vad:{...VAD_DEFAULTS,endSilenceMs:1100},trials:[],offlinePause:[],stopReason:null}
fs.mkdirSync(out,{recursive:true})
const save=()=>fs.writeFileSync(path.join(out,'manual-turn.json'),JSON.stringify(report,null,2)+'\n')
function loadWav(i){const b=fs.readFileSync(path.join(wavdir,'student'+i+'.wav'));let fmt,pcm;for(let o=12;o+8<=b.length;){const k=b.toString('ascii',o,o+4),n=b.readUInt32LE(o+4);if(k==='fmt ')fmt=b.subarray(o+8,o+8+n);if(k==='data')pcm=b.subarray(o+8,o+8+n);o+=8+n+(n&1)}if(!fmt||!pcm||fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||fmt.readUInt16LE(14)!==16)throw Error('invalid_wav');return Float32Array.from({length:pcm.length/2},(_,k)=>pcm.readInt16LE(k*2)/32768)}
function frames(x){const rows=[];for(let i=0;i<x.length;i+=frameN){const a=new Float32Array(frameN);a.set(x.subarray(i,i+frameN));rows.push(a)}return rows}
function plan(x){
 const vad=new Vad(report.vad),rows=[...Array.from({length:20},()=>new Float32Array(frameN)),...frames(x),...Array.from({length:100},()=>new Float32Array(frameN))]
 const events=[];for(let k=0;k<rows.length;k++){const e=vad.push(frameDb(rows[k]),k*period);if(e)events.push({...e,index:k})}
 return {rows,events}
}
// Explicitly test hesitations using speech/silence sequences locally; not a claim about human students.
for(const pause of [300,600,900,1200,1600]){
 const x=loadWav(14),y=loadWav(22),v=new Float32Array(x.length+pause*48+y.length);v.set(x);v.set(y,x.length+pause*48)
 const p=plan(v);report.offlinePause.push({insertedSilenceMs:pause,activities:p.events.filter(e=>e.type==='end').length,events:p.events})
}
save()
let last=0
async function mint(){await sleep(Math.max(0,last+11000-Date.now()));last=Date.now();const res=await fetch(preview+'/api/call/gemini-lab-token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:preview},body:JSON.stringify({credential:access,freeProject:true,recoverGemini:true,verbatimProbe:true,manualProbe:true}),signal:AbortSignal.timeout(15000),cache:'no-store'});const j=await res.json().catch(()=>null);if(!res.ok||j?.model!==proto.GEMINI_MODEL||typeof j?.token!=='string'||!j.token.startsWith('auth_tokens/'))throw Error('mint_http_'+res.status);return j.token}
async function trial(i,rep){
 const expected=phrases[i-14],p=plan(loadWav(i)),ends=p.events.filter(e=>e.type==='end'),onset=p.events.find(e=>e.type==='onset'),confirmed=p.events.find(e=>e.type==='speech')
 if(ends.length!==1||!onset||!confirmed||ends[0].forced)return {fixture:i,rep,expected,decision:'sin_evidencia',reason:'local_vad_not_single_activity',events:p.events}
 const end=ends[0],begin=Math.max(0,onset.index-Math.ceil(750/period)),lastVoice=end.lastLoudAt
 const token=await mint(),t0=Date.now()
 return new Promise(resolve=>{
 let done=false,ready=false,sentEnd=false,firstTool=null,firstTranscript=null,toolIntent=null,earlyTool=false,bytes=0;const transcripts=[]
 const ws=new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token='+encodeURIComponent(token));ws.binaryType='arraybuffer'
 const elapsed=()=>Date.now()-t0
 let sentEndAt=null,startedAt=null,drainTimer=null
 function finish(reason,infra=false){if(done)return;done=true;clearTimeout(timer);clearTimeout(drainTimer);try{ws.close(1000)}catch{};const text=transcripts.map(x=>x.text).join('').trim();resolve({fixture:i,rep,expected,transcript:text,decision:!text?'sin_evidencia':norm(text)===norm(expected)?'preservada':'alterada',reason,infra,events:p.events,bytes,earlyTool,toolIntent,firstTranscript,firstTool,transcripts,localEndAt:sentEndAt,firstTranscriptAfterEndMs:firstTranscript!=null&&sentEndAt!=null?firstTranscript-sentEndAt:null,firstToolAfterEndMs:firstTool!=null&&sentEndAt!=null?firstTool-sentEndAt:null,localSilenceMs:end.t-lastVoice,elapsedMs:elapsed()})}
 const timer=setTimeout(()=>finish(ready?'no_completion':'setup_timeout',!ready),40000)
 const send=m=>ws.send(JSON.stringify(m))
 ws.onopen=()=>send({setup:proto.setupForSession(undefined,true,true)})
 ws.onmessage=e=>{
 if(done)return;let m;try{m=JSON.parse(typeof e.data==='string'?e.data:new TextDecoder().decode(e.data))}catch{finish('invalid_message',true);return}
 if(m.error){finish('provider_error',true);return}
 if(m.setupComplete!==undefined&&!ready){ready=true;void(async()=>{try{
 // Replay the captured prefix only once, then stream at microphone cadence; the local detector owns the boundary.
 startedAt=elapsed();send({realtimeInput:{activityStart:{}}})
 for(let k=begin;k<=end.index&&!done;k++){const data=encode(p.rows[k],48000);bytes+=Buffer.from(data,'base64').length;send({realtimeInput:{audio:{mimeType:'audio/pcm;rate=16000',data}}});await sleep(period)}
 if(done)return;sentEnd=true;sentEndAt=elapsed();send({realtimeInput:{activityEnd:{}}})
 }catch{finish('send_failed',true)}})();return}
 const tr=m.serverContent?.inputTranscription
 if(typeof tr?.text==='string'){firstTranscript??=elapsed();transcripts.push({text:tr.text,t:elapsed(),finished:tr.finished??null});if(transcripts.length>200)finish('too_many_transcript_events',true)}
 const call=m.toolCall?.functionCalls?.find(x=>x.name==='consultar_sol')
 if(call){firstTool??=elapsed();toolIntent=typeof call.args?.intent==='string'?call.args.intent.slice(0,1000):null;if(!sentEnd){earlyTool=true;finish('tool_before_local_end');return}
 // No tutor dispatch. Collect late transcription within a bounded observation window.
 drainTimer??=setTimeout(()=>finish('tool_observed'),2500)
 }
 }
 ws.onerror=()=>finish('socket_error',true)
 ws.onclose=e=>finish('closed_'+e.code,e.code!==1000)
 })
}
try{
 let ok=false;for(let a=0;a<20;a++){const r=await fetch(preview+'/api/call/gemini-lab-token',{redirect:'error',signal:AbortSignal.timeout(15000)});const j=await r.json().catch(()=>null);if(r.ok&&j?.manualProbe===true&&j?.model===proto.GEMINI_MODEL){ok=true;break}await sleep(5000)}if(!ok)throw Error('manual_probe_not_deployed')
 for(const [i,rep] of [...Array.from({length:12},(_,j)=>[j+14,1]),[14,2],[22,2]]){const row=await trial(i,rep);report.trials.push(row);save();console.log(JSON.stringify(row));if(row.infra){report.stopReason=row.reason;break}}
}catch(e){report.stopReason=/^(mint_http_\d+|manual_probe_not_deployed)$/.test(String(e.message))?e.message:'input_or_transport_error'}
report.summary={planned:14,n:report.trials.length,preserved:report.trials.filter(x=>x.decision==='preservada').length,altered:report.trials.filter(x=>x.decision==='alterada').length,noEvidence:report.trials.filter(x=>x.decision==='sin_evidencia').length,earlyTools:report.trials.filter(x=>x.earlyTool).length}
save();console.log(JSON.stringify({summary:report.summary,stopReason:report.stopReason,offlinePause:report.offlinePause.map(x=>({pause:x.insertedSilenceMs,activities:x.activities}))}))
if(report.stopReason||report.summary.n!==14)process.exitCode=1
