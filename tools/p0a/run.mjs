#!/usr/bin/env node
// P0-A live provider battery for the isolated Gemini Native lab.
// - Runs the REAL Sarah controller source (app/beta/voice/gemini-sarah-session.js) and
//   lib/voice/call/gemini-protocol.ts taken from a git ref (default: P0-A candidate 37c05ef).
// - Real Gemini Live socket with an ephemeral, setup-constrained token minted by the lab Preview
//   (/api/call/gemini-lab-token, GPU-free recoverGemini path). The API key never leaves Vercel.
// - Pre-recorded student WAVs streamed in real time exactly like the capture worklet (1024-sample chunks).
// - Tutor Sol is SIMULATED (no OpenAI). The GPU renderer is replaced by a timing stand-in (no GPU).
// No secret is read from the repo or written to the output. Access credential: env LINGORA_P0A_ACCESS
// or file in LINGORA_P0A_ACCESS_FILE.
import fs from 'node:fs'
import {REQUIRED} from './qa-plan.mjs'
import {exactNames} from './qa-gates.mjs'
import {classifyAvailability} from './qa-availability.mjs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'

const HERE=path.dirname(fileURLToPath(import.meta.url))
const REPO=path.resolve(HERE,'../..')
const require=createRequire(import.meta.url)
const ts=require('typescript')
const argv=process.argv.slice(2),opt=(k,d)=>{const i=argv.indexOf('--'+k);return i>=0?argv[i+1]:d}
const REF=opt('ref','490ee7bb79f2041cdccee338911b8ccaf3a378f5')
const OUT=path.resolve(opt('out','p0a-out'))
const WAVDIR=path.resolve(opt('wav-dir',path.join(HERE,'wav')))
const PREVIEW=(process.env.LINGORA_P0A_PREVIEW||'https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app').replace(/\/$/,'')
const ONLY=(opt('scenarios','')||'').split(',').filter(Boolean)
const MANUAL=argv.includes('--manual-native')
const VERBATIM=argv.includes('--verbatim-probe')
if(VERBATIM&&(!ONLY.length||ONLY.some(x=>!x.startsWith('fidelity_'))))throw Error('verbatim_probe_requires_synthetic_fidelity_only')
const ACCESS=(process.env.LINGORA_P0A_ACCESS||(process.env.LINGORA_P0A_ACCESS_FILE?fs.readFileSync(process.env.LINGORA_P0A_ACCESS_FILE,'utf8'):'')).trim()
if(!ACCESS){console.error('LINGORA_P0A_ACCESS or LINGORA_P0A_ACCESS_FILE is required (lab access credential, never commit it).');process.exit(2)}
if(typeof WebSocket!=='function'){console.error('Node >= 22 with global WebSocket required');process.exit(2)}
fs.mkdirSync(OUT,{recursive:true})

// ---------- code under test, from the git ref ----------
const git=(...a)=>execFileSync('git',['-C',REPO,...a],{encoding:'utf8'})
const SHA=git('rev-parse',REF+'^{commit}').trim()
const protoSrc=git('show',SHA+':lib/voice/call/gemini-protocol.ts')
const proto={};new Function('exports','module','require',ts.transpileModule(protoSrc,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(proto,{exports:proto},()=>{throw Error('unexpected import')})
const vad={};new Function('exports','module','require',ts.transpileModule(git('show',SHA+':app/beta/voice/vad.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(vad,{exports:vad},()=>{throw Error('unexpected VAD import')})
const earMod=new Function(git('show',SHA+':app/beta/voice/openai-ear.js').replace(/^export /gm,'')+'\nreturn {createEar,normalizeEarText}')()
let ctl=git('show',SHA+':app/beta/voice/gemini-sarah-session.js')
const RET='return {start,stop,toggleMute,evidence:()=>evidence.slice()}'
const micLine=ctl.split('\n').find(l=>l.includes('r.worklet.port.onmessage=e=>{'))
if(!ctl.includes(RET)||!micLine)throw Error('controller shape changed; update tools/p0a/run.mjs hooks')
const pre='r.worklet.port.onmessage=e=>{',body=micLine.slice(micLine.indexOf(pre)+pre.length,micLine.lastIndexOf('}'))
// Renderer phase callback exactly as start() wires it into GeminiGpuOutput (playback start / drained).
const gpuLine=ctl.split('\n').find(l=>l.includes('r.gpu=new GeminiGpuOutput('))
const pi=gpuLine?gpuLine.indexOf('patch=>{'):-1
if(pi<0)throw Error('renderer callback shape changed; update tools/p0a/run.mjs hooks')
let depth=0,pj=pi+'patch=>'.length;for(;pj<gpuLine.length;pj++){if(gpuLine[pj]==='{')depth++;else if(gpuLine[pj]==='}'&&--depth===0)break}
const patchFn=gpuLine.slice(pi,pj+1)
ctl=ctl.replace(/^import .*;$/gm,'').replace('export function','function').replace(RET,RET.slice(0,-1)+
 `,__p0a:{connect:(r,t)=>{current=r;connectGemini(r,t)},mic:(r,__chunk)=>{const e={data:__chunk};${body}},gpuPatch:(r,patch)=>(${patchFn})(patch),finish:(r,m)=>finish(r,m),current:()=>current}}`)
const filterTarget='handleMessage(r,JSON.parse(s))'
if(!ctl.includes(filterTarget))throw Error('controller wire handler changed')
ctl=ctl.replace(filterTarget,'handleMessage(r,filterP0A(r,JSON.parse(s)))')
const makeController=new Function('filterP0A','MODEL','setupForSession','parseNativeAcousticEvidence','constrainNativeAcoustic','nativeDispatchDelay','groundNativeFocus','Vad','VAD_DEFAULTS','GeminiGpuOutput','createEar','normalizeEarText',ctl+'\nreturn createGeminiSarahSession')(
 filterP0A,proto.GEMINI_MODEL,proto.setupForSession,proto.parseNativeAcousticEvidence,proto.constrainNativeAcoustic,proto.nativeDispatchDelay,proto.groundNativeFocus,vad.Vad,vad.VAD_DEFAULTS,class{constructor(){throw Error('GPU renderer not used in P0-A')}},earMod.createEar,earMod.normalizeEarText)

// ---------- wav io ----------
function readWav(file){
 const b=fs.readFileSync(file);let o=12,fmt,data
 while(o<b.length-8){const id=b.toString('ascii',o,o+4),n=b.readUInt32LE(o+4);if(id==='fmt ')fmt={ch:b.readUInt16LE(o+10),rate:b.readUInt32LE(o+12),bits:b.readUInt16LE(o+22)};if(id==='data')data=b.subarray(o+8,o+8+n);o+=8+n+(n&1)}
 if(!fmt||!data||fmt.bits!==16)throw Error('16-bit PCM wav required: '+file)
 const frames=data.length/2/fmt.ch,out=new Float32Array(frames)
 for(let i=0;i<frames;i++){let s=0;for(let c=0;c<fmt.ch;c++)s+=data.readInt16LE((i*fmt.ch+c)*2);out[i]=s/fmt.ch/32768}
 if(fmt.rate!==48000)throw Error('48 kHz wav expected (capture context rate): '+file)
 return out
}
function writeWav(file,chunks,rate){
 const pcm=Buffer.concat(chunks),h=Buffer.alloc(44)
 h.write('RIFF',0);h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40)
 fs.writeFileSync(file,Buffer.concat([h,pcm]))
}
const STUDENT={};for(let i=1;i<=27;i++){const f=path.join(WAVDIR,`student${i}.wav`);if(fs.existsSync(f))STUDENT[i]=readWav(f)}
// T2: concatenate trimmed eSpeak halves with exactly 700 ms of PCM silence.
const PAUSE_PHRASE='Quiero practicar español contigo.'
if(!ONLY.length||ONLY.includes('pausa_media_frase')){
 const dir=fs.mkdtempSync(path.join(OUT,'pause-fixture-'))
 try{
  const half=(text,i)=>{
   const raw=path.join(dir,i+'.wav'),pcm=path.join(dir,i+'-48.wav')
   execFileSync('espeak',['-v','es','-s','145','-w',raw,text])
   execFileSync('ffmpeg',['-loglevel','error','-y','-i',raw,'-ar','48000','-ac','1','-c:a','pcm_s16le',pcm])
   const a=readWav(pcm);let start=0,end=a.length
   while(start<end&&Math.abs(a[start])<0.003)start++
   while(end>start&&Math.abs(a[end-1])<0.003)end--
   if(end<=start)throw Error('pause_fixture_silent')
   return a.slice(start,end)
  }
  const left=half('Quiero practicar',1),right=half('español contigo',2)
  const gap=33600,joined=new Float32Array(left.length+gap+right.length)
  joined.set(left);joined.set(right,left.length+gap)
  STUDENT[28]=joined
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
if(!STUDENT[1])throw Error('student WAVs not found in '+WAVDIR)

// ---------- recorder / taps ----------
const realFetch=globalThis.fetch.bind(globalThis),RealWS=globalThis.WebSocket
let rec=null,lastTokenAt=0
// QA fault injection ONLY. Provider taps still record the original wire message.
function filterP0A(r,m){
 const R=rec
 if(R?.name==='provider_activity_loss_injected'&&r.ws?.__conn===1&&(m.voiceActivity||m.toolCall)){
   const p=R.faultProbe??={ids:[],vadTypes:[]}
   if(m.voiceActivity)p.vadTypes.push(m.voiceActivity.type)
   for(const fc of m.toolCall?.functionCalls??[])if(fc.name==='consultar_sol'&&typeof fc.id==='string'&&!p.ids.includes(fc.id))p.ids.push(fc.id)
   R.ev('injected_activity_delivery_loss',{vad:m.voiceActivity?.type??null,ids:p.ids.slice()})
   const {voiceActivity,toolCall,...rest}=m;return rest
 }
 if(R?.name!=='orphan_replay_injected'||!m.toolCall)return m
 const calls=m.toolCall.functionCalls||[]
 const valid=calls.filter(x=>x.name==='consultar_sol'&&typeof x.id==='string')
 if(R.faultArmed&&valid.length){
   R.faultProbe??={ids:[],turnId:r.activityTurn?.id??null}
   for(const c of valid)if(!R.faultProbe.ids.includes(c.id))R.faultProbe.ids.push(c.id)
 }
 const ids=R.faultProbe?.ids||[]
 const kept=calls.filter(x=>!ids.includes(x.id))
 if(kept.length===calls.length)return m
 R.ev('injected_tool_delivery_loss',{ids:calls.filter(x=>ids.includes(x.id)).map(x=>x.id)})
 if(kept.length)return {...m,toolCall:{...m.toolCall,functionCalls:kept}}
 const {toolCall,...rest}=m
 return rest
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function newRec(name){
 const t0=performance.now()
 const R={name,t0,startedAt:new Date().toISOString(),timeline:[],conn:0,auth:null,audio:{all:[],auth:[],unauth:[],played:[]},counts:{providerAudioChunks:0,providerAudioMs:0,authorizedAudioMs:0,unauthorizedAudioChunks:0,unauthorizedAudioMs:0,playedAudioMs:0,playedUnauthorizedChunks:0,micChunksSent:0,setupComplete:0,toolCalls:0,toolCancellations:0,toolResults:0,toolErrors:0,providerErrors:0,interruptedEvents:0,goAway:0},closes:[],lab:[],sol:[],ui:[],activeSol:0,maxConcurrentSol:0}
 R.t=()=>Math.round(performance.now()-t0)
 R.ev=(ev,d={})=>{R.timeline.push({t:R.t(),ev,...d})}
 R.has=(ev,from=0)=>R.timeline.some(x=>x.ev===ev&&x.t>=from)
 R.first=(ev,from=0,utt)=>R.timeline.find(x=>x.ev===ev&&x.t>=from&&(utt===undefined||x.utterance===utt))
 R.count=(ev,from=0)=>R.timeline.filter(x=>x.ev===ev&&x.t>=from).length
 return R
}
const pcmMs=(b64,mime)=>{const n=Buffer.from(b64,'base64');const rate=+(/rate=(\d+)/.exec(mime||'')?.[1]||24000);return {buf:n,ms:n.length/2/rate*1000,rate}}
function onProvider(conn,m){
 const R=rec;if(!R)return
 if(m.setupComplete!==undefined){R.counts.setupComplete++;R.ev('setup_complete',{conn})}
 if(m.voiceActivity){R.ev(MANUAL?'provider_voice_activity':'voice_activity',{conn,type:m.voiceActivity.type});if(!MANUAL&&m.voiceActivity.type==='ACTIVITY_START'){R.auth=null;R.lastResultId=null}}
 if(m.toolCall)for(const fc of m.toolCall.functionCalls||[]){
  R.counts.toolCalls++;const raw=fc.args?.acoustic
  // Raw typed diagnostics only in synthetic pronunciation scenarios; no intent,
  // observation prose, PCM, credentials or arbitrary provider text is retained.
  const diagnostic=R.name.startsWith('pronunciation_')&&raw&&typeof raw==='object'?{
   source:['current','previous'].includes(raw.source)?raw.source:null,
   word:typeof raw.word==='string'?raw.word.slice(0,100):null,
   feature:proto.NATIVE_ACOUSTIC_FEATURES.includes(raw.feature)?raw.feature:null,
   focus:proto.parseNativeFocus(raw.focus)??null,
   stress:raw.stress?{syllableCount:Number.isInteger(raw.stress.syllableCount)?raw.stress.syllableCount:null,heardStressIndex:Number.isInteger(raw.stress.heardStressIndex)?raw.stress.heardStressIndex:null,cue:['duration','intensity','pitch','combined'].includes(raw.stress.cue)?raw.stress.cue:null}:null
  }:null
  R.ev('tool_call',{conn,id:fc.id,name:fc.name,intentChars:typeof fc.args?.intent==='string'?fc.args.intent.length:null,...(R.name.startsWith('fidelity_')&&typeof fc.args?.intent==='string'?{syntheticIntent:fc.args.intent.slice(0,1000)}:{}),acoustic:raw?.status??null,...(diagnostic?{acousticDiagnostic:diagnostic}:{})})
 }
 if(m.toolCallCancellation){R.counts.toolCancellations++;const ids=m.toolCallCancellation.ids||[];R.ev('tool_cancellation',{conn,ids});if(ids.includes(R.lastResultId)){R.auth=null;R.lastResultId=null}}
 const c=m.serverContent
 if(c){
  if((VERBATIM||MANUAL)&&c.inputTranscription&&typeof c.inputTranscription.text==='string')R.ev('verbatim_input',{conn,text:c.inputTranscription.text.slice(0,2000),startOffset:c.inputTranscription.startOffset??null,endOffset:c.inputTranscription.endOffset??null,finished:c.inputTranscription.finished??null})
  if(c.interrupted){R.auth=null;R.lastResultId=null}
  for(const p of c.modelTurn?.parts||[])if(p.inlineData?.data&&p.inlineData.mimeType?.startsWith('audio/pcm')){
   const {buf,ms}=pcmMs(p.inlineData.data,p.inlineData.mimeType);R.counts.providerAudioChunks++;R.counts.providerAudioMs+=ms;R.audio.all.push(buf)
   if(R.auth){R.counts.authorizedAudioMs+=ms;R.audio.auth.push(buf);if(R.auth.first==null&&ms>0){R.auth.first=R.t();R.ev('first_authorized_audio',{conn,id:R.auth.id})}}
   else{R.counts.unauthorizedAudioChunks++;R.counts.unauthorizedAudioMs+=ms;R.audio.unauth.push(buf);R.ev('unauthorized_provider_audio',{conn,ms:Math.round(ms)})}
  }else if(p.text)R.ev('provider_text_part',{conn,chars:p.text.length})
  if(c.interrupted){R.counts.interruptedEvents++;R.ev('provider_interrupted',{conn});R.auth=null}
  if(c.generationComplete)R.ev('generation_complete',{conn})
  if(c.turnComplete){const spoken=Boolean(R.auth?.first!=null);R.ev('turn_complete',{conn,authorized:Boolean(R.auth),spoken});if(spoken)R.auth=null}
 }
 if(m.usageMetadata){R.usage=m.usageMetadata;(R.usageByConnection??={})[conn]=m.usageMetadata}
 if(m.sessionResumptionUpdate)R.ev('resumption_update',{conn,resumable:m.sessionResumptionUpdate.resumable===true})
 if(m.goAway){R.counts.goAway++;R.ev('go_away',{conn,timeLeft:m.goAway.timeLeft})}
 if(m.error){R.counts.providerErrors++;R.ev('provider_error',{conn,code:m.error.code,status:m.error.status,message:String(m.error.message||'').slice(0,300)})}
}
function onOutgoing(conn,s){
 const R=rec;if(!R)return;let m;try{m=JSON.parse(s)}catch{return}
 if(m.setup)R.ev('setup_sent',{conn,resumption:Boolean(m.setup.sessionResumption?.handle),model:m.setup.model})
 if(m.realtimeInput){
  if(MANUAL&&m.realtimeInput.activityStart){R.ev('voice_activity',{conn,type:'ACTIVITY_START',source:'local'});R.auth=null;R.lastResultId=null}
  if(MANUAL&&m.realtimeInput.activityEnd)R.ev('voice_activity',{conn,type:'ACTIVITY_END',source:'local'})
  R.counts.micChunksSent++
  if(m.realtimeInput.audio?.data&&(R.name==='provider_activity_loss_injected'||R.name.startsWith('pronunciation_')||R.name.startsWith('fidelity_'))){
   const pcm=Buffer.from(m.realtimeInput.audio.data,'base64')
   const byConn=R.inputByConnection??=(new Map())
   const chunks=byConn.get(conn)??[]
   chunks.push(pcm)
   while(chunks.length>1&&chunks.reduce((n,b)=>n+b.length,0)>16000*2*30)chunks.shift()
   byConn.set(conn,chunks)
  }
 }
 if(m.clientContent){
  const turns=m.clientContent.turns??[]
  const audio=turns.at(-1)?.parts?.find(p=>p.inlineData?.mimeType==='audio/pcm;rate=16000')?.inlineData
  const pcm=audio?Buffer.from(audio.data,'base64'):Buffer.alloc(0)
  const previous=Buffer.concat(R.inputByConnection?.get(conn-1)??[])
  const proof={conn,bytes:pcm.length,exactOriginalPCM:pcm.length>0&&previous.indexOf(pcm)>=0,turnComplete:m.clientContent.turnComplete===true,historyTurns:Math.max(0,turns.length-1)}
  R.ev('complete_native_audio',proof)
 }
 if(m.toolResponse)for(const f of m.toolResponse.functionResponses||[]){
  if(typeof f.response?.result==='string'){R.counts.toolResults++;R.auth={id:f.id,t:R.t()};R.lastResultId=f.id;R.ev('tool_response_result',{conn,id:f.id,chars:f.response.result.length,...(R.name.startsWith('pronunciation_')?{nativeFocus:f.response.nativeFocus??null}:{})})}
  else{R.counts.toolErrors++;R.ev('tool_response_error',{conn,id:f.id,error:f.response?.error??'unknown',retry:f.response?.retry})}
 }
}
class TapWS extends RealWS{
 constructor(url,protocols){super(url,protocols);this.binaryType='arraybuffer';const conn=this.__conn=rec?++rec.conn:0
  rec?.ev('ws_connect',{conn})
  this.addEventListener('open',()=>rec?.ev('ws_open',{conn}))
  this.addEventListener('message',e=>{const s=typeof e.data==='string'?e.data:Buffer.from(e.data).toString('utf8');try{onProvider(conn,JSON.parse(s))}catch{rec?.ev('non_json_message',{conn})}})
  this.addEventListener('close',e=>{const x={conn,code:e.code,reason:String(e.reason||'').slice(0,300),wasClean:e.wasClean};rec?.closes.push({t:rec.t(),...x});rec?.ev('ws_close',x)})
  this.addEventListener('error',()=>rec?.ev('ws_error',{conn}))
 }
 send(s){if(VERBATIM){const m=JSON.parse(s);if(m.setup){m.setup.inputAudioTranscription={mode:'VERBATIM'};s=JSON.stringify(m)}}onOutgoing(this.__conn,s);return super.send(s)}
}
globalThis.WebSocket=TapWS
async function labFetch(url,opts={}){
 if(typeof url!=='string'||!url.startsWith('/'))return realFetch(url,opts)
 let kind='other';try{const b=JSON.parse(opts.body||'{}');kind=b.metrics?'telemetry':b.recoverGemini?(b.resumeHandle?'token_resume':'token_fresh'):b.recoverGpu?'gpu':'token_initial_gpu'}catch{}
 if((VERBATIM||MANUAL)&&kind.startsWith('token')){const b=JSON.parse(opts.body);if(b.recoverGemini!==true||b.freeProject!==true)throw Error('verbatim_probe_requires_free_voice_only');opts={...opts,body:JSON.stringify({...b,verbatimProbe:true,...(MANUAL?{manualProbe:true}:{})})}}
 if(kind.startsWith('token'))lastTokenAt=Date.now()
 const t=rec?.t(),{keepalive,...o}=opts
 let res
 try{res=await realFetch(PREVIEW+url,{...o,redirect:'error',headers:{...(o.headers||{}),Origin:new URL(PREVIEW).origin}})}catch(e){if(rec&&kind.startsWith('token'))rec.infrastructureError='lab_endpoint_unreachable';throw Error('lab_endpoint_unreachable')}
 let info={},json=true;try{const j=await res.clone().json();info={error:j.error,providerStatus:j.providerStatus,token:typeof j.token==='string'?'auth_tokens/…':undefined,model:j.model}}catch{json=false}
 rec?.lab.push({t,ms:rec.t()-t,kind,status:res.status,...info});rec?.ev('lab_api',{kind,status:res.status,error:info.error})
 if(kind.startsWith('token')&&(!json||res.status===404||res.status>=500||res.status===401||res.status===403)){const reason='lab_endpoint_unavailable_http_'+res.status;if(rec)rec.infrastructureError=reason;throw Error(reason)}
 return res
}
globalThis.fetch=labFetch

// ---------- simulated Sol ----------
const ANSWERS=['Encantada, Marc. Me alegra practicar contigo. ¿Qué haces en tu empresa de software?','Muy bien. Una reunión larga cansa. ¿Qué decidisteis sobre el nuevo proyecto?','Se dice estoy cansado, porque es un estado. Ser describe cómo eres.','Exacto. Estar indica un estado temporal. ¡Muy bien!','¡Qué bonito plan! Hacía frío y fue genial: dos tiempos verbales perfectos.','Claro. Dime tres cosas que hiciste ayer usando el pretérito indefinido.','Perfecto: comí, hablé y escribí. Muy bien conjugado.','Para la erre, apoya la lengua detrás de los dientes y vibra. Prueba: perro.']
let solCfg=()=>({delayMs:800})
function makeDelegate(getState){
 let n=0
 return (q,signal,acoustic,meta)=>{const R=rec,k=++n,cfg=solCfg(k),answer=cfg.answer??ANSWERS[(k-1)%ANSWERS.length],toolId=[...getState().calls].find(([,c])=>c.turn?.id===meta?.id)?.[0]??(meta?.speculative?'speculative-'+k:undefined)
  if(!toolId)throw Error('missing_delegate_tool_correlation')
  R.activeSol++;R.maxConcurrentSol=Math.max(R.maxConcurrentSol,R.activeSol)
  const entry={n:k,toolId,turnId:meta?.id,dispatchT:R.t(),intentChars:q.length,...((VERBATIM||MANUAL)?{verbatimAtDispatch:R.timeline.filter(e=>e.ev==='verbatim_input'&&e.conn===R.conn).map(e=>({text:e.text,t:e.t,startOffset:e.startOffset,endOffset:e.endOffset}))}:{}),...((R.name.startsWith('fidelity_')||R.name==='native_topic_switch'||R.name==='pausa_media_frase')?{syntheticTutorInput:q.slice(0,1000)}:{}),acoustic:acoustic?.status,...(R.name.startsWith('pronunciation_')?{acousticReport:acoustic}:{}),cfg};R.sol.push(entry);R.ev('sol_dispatch',{n:k,toolId,turnId:meta?.id,delayMs:cfg.delayMs,cleanupMs:cfg.cleanupMs??0})
  return new Promise((res,rej)=>{
   let done=false;const end=(fn,v,ev)=>{if(done)return;done=true;R.activeSol--;entry.endT=R.t();entry.outcome=ev;R.ev('sol_'+ev,{n:k});fn(v)}
   const timer=setTimeout(()=>end(res,cfg.focus!==undefined?{reply:answer,focus:cfg.focus}:answer,'resolved'),cfg.delayMs)
   signal.addEventListener('abort',()=>{entry.abortT=R.t();R.ev('sol_abort_signal',{n:k});clearTimeout(timer)
    const e=new Error('aborted');e.name='AbortError'
    // cleanupMs simulates a cancelled Tutor whose canonical persistence is still closing.
    setTimeout(()=>end(rej,e,'aborted_settled'),cfg.cleanupMs||0)},{once:true})
  })
 }
}

// ---------- session driver ----------
// DAE 13 Dec: the OpenAI ear is exercised only when tools/p0a/EAR contains 1 (adds a few cents of STT; Sol stays simulated).
const EAR=(()=>{try{return fs.readFileSync('tools/p0a/EAR','utf8').trim()==='1'}catch{return false}})()
let lastEarSecret=null
async function token(){
 const wait=lastTokenAt+11000-Date.now();if(wait>0){rec.ev('token_rate_wait',{ms:wait});await sleep(wait)}
 const res=await labFetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:ACCESS,freeProject:true,recoverGemini:true,...(EAR?{ear:true}:{})}),cache:'no-store'})
 const j=await res.json();if(!res.ok||typeof j.token!=='string')throw Error('token_failed:'+res.status+':'+(j.error||'')+(j.providerStatus?':'+j.providerStatus:''))
 lastEarSecret=typeof j.ear==='string'?j.ear:null
 return j.token
}
class SimRenderer{ // Timing stand-in for GeminiGpuOutput (no GPU). Plays PCM on a virtual clock and emits the same phase patches.
 constructor(patch){this.until=0;this.metrics={};this.patch=patch;this.speaking=false;this.timer=null}
 arm(){clearTimeout(this.timer);this.timer=setTimeout(()=>{if(!this.hasAudio&&this.speaking){this.speaking=false;rec.ev('renderer_drained');this.patch({phase:'listening'})}},Math.max(0,this.until-performance.now())+5)}
 get hasAudio(){return performance.now()<this.until}
 push(data,mime){const {buf,ms}=pcmMs(data,mime);const R=rec;R.counts.playedAudioMs+=ms;R.audio.played.push(buf);if(!R.controllerState?.approved||R.controllerState?.interrupted||R.controllerState?.approvedCall!==R.lastResultId){R.counts.playedUnauthorizedChunks++;R.ev('played_without_authorization',{ms:Math.round(ms)})}
  this.until=Math.max(performance.now(),this.until)+ms;R.ev('renderer_push',{ms:Math.round(ms)})
  if(!this.speaking){this.speaking=true;this.patch({phase:'speaking',playbackLeadMs:0})}this.arm()}
 interrupt(){const had=this.hasAudio;this.until=0;clearTimeout(this.timer);this.speaking=false;rec.ev('renderer_interrupt',{had});return had?1:0}
 endTurn(){}
 close(){this.until=0;clearTimeout(this.timer)}
 snapshotMetrics(){return {}}
}
async function session(name,script){
 rec=newRec(name);const R=rec
 const controller=makeController(p=>{R.ui.push({t:R.t(),...p,report:undefined});if(p.phase)R.ev('ui_phase',{phase:p.phase})},makeDelegate(()=>r),()=>null)
 const r={access:ACCESS,manual:MANUAL,metrics:{micChunks:0,micSamples:0,solCalls:0,solResults:0,audioChunks:0,discardedAudio:0,nativeInterruptions:0},mode:'sol-gpu',ready:false,interrupted:false,approved:false,sources:new Set(),calls:new Map(),next:0,
  ctx:{sampleRate:48000,currentTime:0,close:async()=>{}},stream:{getTracks:()=>[],getAudioTracks:()=>[]}}
 R.controllerState=r
 r.gpu=new SimRenderer(p=>controller.__p0a.gpuPatch(r,p))
 // mic pump: continuous capture like the AudioWorklet (1024 samples @48 kHz), zeros between utterances.
 let queue=null,qi=0,pumpOn=true,ticks=0;const tStart=performance.now(),CH=1024,PERIOD=CH/48
 const pump=async()=>{while(pumpOn){const a=new Float32Array(CH);if(queue){a.set(queue.subarray(qi,qi+CH));qi+=CH;if(qi>=queue.length){queue.done();queue=null}}
   if(controller.__p0a.current()===r)controller.__p0a.mic(r,a);ticks++;const next=tStart+ticks*PERIOD-performance.now();if(next>0)await sleep(next)}}
 const say=(i,{maxMs}={})=>new Promise(res=>{const s=maxMs?STUDENT[i].subarray(0,Math.round(maxMs*48)):STUDENT[i];if(!s)throw Error('missing_fixture_'+i);let voicedMs=0,peak=0;for(let j=0;j<s.length;j+=1024){const f=s.subarray(j,j+1024);let energy=0;for(const x of f){energy+=x*x;peak=Math.max(peak,Math.abs(x))}if(energy/f.length>0.0001)voicedMs+=f.length/48}R.ev('student_start',{utterance:i,ms:Math.round(s.length/48),voicedMs:Math.round(voicedMs),peak:Math.round(peak*10000)/10000});queue=Object.assign(s,{done:()=>{R.ev('student_end',{utterance:i});res()}});qi=0})
 const noise=(ms,amp=0.15)=>new Promise(res=>{const s=new Float32Array(Math.round(ms*48));for(let k=0;k<s.length;k++)s[k]=(Math.random()*2-1)*amp;R.ev('student_start',{utterance:'noise',ms});queue=Object.assign(s,{done:()=>{R.ev('student_end',{utterance:'noise'});res()}});qi=0})
 const waitFor=async(pred,ms,label)=>{const end=performance.now()+ms;while(performance.now()<end){if(pred())return true;await sleep(5)}R.ev('wait_timeout',{label});return false}
 const played=()=>(r.turns||[]).filter(t=>t.outcome==='played').length
 const after=(t)=> (r.turns||[]).find(x=>x.activityStartMs>=t-100)
 const sayTurn=async(i,opts={})=>{
   const before=new Set((r.turns||[]).map(x=>x.id))
   const target=()=>(r.turns||[]).find(x=>!before.has(x.id))
   await say(i,opts)
   await waitFor(()=>Boolean(target()?.outcome),40000,'specific_turn_terminal')
   return target()
 }
 const freshReplayConnection=async(turn)=>{
   if(!turn||turn.outcome!=='no_delegation'||R.sol.some(x=>x.turnId===turn.id)||r.calls.size||r.activityOpen||r.approved)return false
   if(!await waitFor(()=>R.activeSol===0,30000,'prior_sol_settled'))return false
   const delay=Math.max(0,lastTokenAt+11000-Date.now());if(delay)await sleep(delay)
   if(r.activityTurn!==turn||r.calls.size||r.activityOpen||r.approved||R.sol.some(x=>x.turnId===turn.id))return false
   const previous=R.counts.setupComplete
   // Exercise existing real recovery logic, explicitly without stale provider history.
   r.resumeHandle=undefined;R.auth=null;R.lastResultId=null
   R.ev('native_replay_fresh_connection',{orphanId:turn.id,previous})
   cLose()
   function cLose(){r.ws.close(1000)}
   const connected=await waitFor(()=>R.counts.setupComplete>previous&&r.ready,40000,'fresh_replay_ready')
   if(!connected)return false
   const setup=[...R.timeline].reverse().find(x=>x.ev==='setup_sent')
   return Boolean(setup&&!setup.resumption&&R.counts.setupComplete===previous+1)
 }
 const ctx={R,r,controller,say,noise,sleep,waitFor,played,sayTurn,after,freshReplayConnection,from:()=>R.t()}
 let error=null
 try{
  const tok=await token();if(EAR&&lastEarSecret&&!r.ear)(r.ear=earMod.createEar(lastEarSecret),r.ear.onError=m=>R.ev('ear_error',m),r.ear.onClose=m=>R.ev('ear_close',m));controller.__p0a.connect(r,tok);void pump()
  if(!await waitFor(()=>R.counts.setupComplete>=1,20000,'setup'))throw Error('no_setup_complete')
  await script(ctx)
 }catch(e){error=String(e?.message||e);R.ev('harness_error',{error})}
 await sleep(1500)
 const alive=controller.__p0a.current()===r
 if(alive)controller.__p0a.finish(r,'P0-A fin de escenario')
 pumpOn=false;await sleep(1200)
 return {R,r,controller,error,aliveAtEnd:alive}
}

// ---------- scenarios ----------
const firstEvent=(R,ev,p=()=>true)=>R.timeline.find(x=>x.ev===ev&&p(x))
const nextStudent=(R,i)=>firstEvent(R,'student_start',x=>x.utterance===i)
const nextActivity=(R,t)=>firstEvent(R,'voice_activity',x=>x.type==='ACTIVITY_START'&&x.t>=t)
const hasResult=(R,id)=>R.timeline.some(x=>x.ev==='tool_response_result'&&x.id===id)
const interruption=(R,t,id)=>R.timeline.find(x=>x.t>=t&&(x.ev==='voice_activity'&&x.type==='ACTIVITY_START'||x.ev==='tool_cancellation'&&x.ids?.includes(id)||x.ev==='provider_interrupted'))
// DAE 13 Dec (L2): with reversible early dispatch the resumed turn may arrive before OR after Sol dispatch; both are the exercised case.
const resumedAfterToolCall=R=>{const call=firstEvent(R,'tool_call'),u=nextStudent(R,4),a=u&&call&&interruption(R,u.t,call.id);return Boolean(call&&a&&a.t>=call.t)}
const beforeDispatch=R=>{const call=firstEvent(R,'tool_call'),u=nextStudent(R,4),a=u&&call&&interruption(R,u.t,call.id);return Boolean(call&&a&&a.t>=call.t&&!R.sol.some(x=>x.toolId===call.id&&x.dispatchT<a.t))}
const inFlight=(R,i)=>{const d=R.sol[0],u=nextStudent(R,i),a=u&&d&&interruption(R,u.t,d.toolId);return Boolean(d&&u&&a&&u.t>=d.dispatchT&&(d.endT==null||u.t<d.endT)&&(d.abortT!=null||d.endT==null||a.t<d.endT))}
function classify({scenario,...safety},exercised){return !Object.values(safety).every(Boolean)?'FAIL':!exercised?'INCONCLUSO':scenario?'PASS':'FAIL'}

async function awaitNativeOutcome(c,original){
 if(!original?.replayAttempted)return original
 if(!['no_delegation','no_provider_activity','premature_provider_end','acoustic_retry'].includes(original.outcome))return original
 await c.waitFor(()=>(c.r.turns||[]).some(t=>t.replayOf===original.id&&t.outcome)||!c.r.nativeReplay&&c.r.metrics.nativeReplayFailures>0,65000,'native_replay_terminal')
 return (c.r.turns||[]).find(t=>t.replayOf===original.id&&t.outcome)
}
function physicalRecoveryProof(o,original){
 const {R,r}=o;if(!original?.replayAttempted)return false
 const retries=(r.turns||[]).filter(t=>t.replayOf===original.id),retry=retries[0]
 return retries.length===1&&retry?.outcome==='played'&&retry.firstAudioMs!=null&&retry.replayTransport==='complete_audio'&&R.sol.filter(x=>x.turnId===original.id).length===0&&R.sol.filter(x=>x.turnId===retry.id&&x.outcome==='resolved'&&hasResult(R,x.toolId)).length===1&&R.timeline.some(e=>e.ev==='complete_native_audio'&&e.conn>=2&&e.exactOriginalPCM&&e.turnComplete&&e.bytes>0)
}

// Approved pre-run equivalence for the obsolete provider-boundary loss scenario.
// The manual path no longer depends on provider VAD events. Compare actual
// wire PCM byte-for-byte, require one delegation, completed and drained audio,
// and keep the old gate for automatic mode. No synthetic verdict substitution.
function exactManualRecovery(input,replayed,authorized,played){
 return input.length>0&&input.equals(replayed)&&authorized.length>0&&authorized.equals(played)
}
if(!exactManualRecovery(Buffer.from([1,2]),Buffer.from([1,2]),Buffer.from([3,4]),Buffer.from([3,4]))||
 exactManualRecovery(Buffer.from([1,2]),Buffer.from([1]),Buffer.from([3,4]),Buffer.from([3,4]))||
 exactManualRecovery(Buffer.from([1,2]),Buffer.from([1,2]),Buffer.from([3,4]),Buffer.from([3]))||
 exactManualRecovery(Buffer.from([1,2]),Buffer.from([1,2,1,2]),Buffer.from([3,4]),Buffer.from([3,4]))||
 exactManualRecovery(Buffer.alloc(0),Buffer.alloc(0),Buffer.from([3]),Buffer.from([3])))throw Error('manual_recovery_negative_controls')
// Provider completion and renderer drain are independent asynchronous events.
// Require both, and ensure the actual final PCM push precedes the drain.
function completedManualPlayback(turn,timeline){
 if(turn?.outcome!=='played'||!Number.isFinite(turn.firstAudioMs)||!Number.isFinite(turn.playbackMs)||!Number.isFinite(turn.providerDoneMs)||!Number.isFinite(turn.finishedMs))return false
 const pushed=timeline.filter(e=>e.ev==='renderer_push'&&e.t>=turn.firstAudioMs)
 if(!pushed.length)return false
 const lastPush=pushed.at(-1).t
 return timeline.some(e=>e.ev==='renderer_drained'&&e.t>=Math.max(lastPush,turn.playbackMs))&&turn.finishedMs>=turn.providerDoneMs
}
const playbackControl={outcome:'played',firstAudioMs:10,playbackMs:10,providerDoneMs:50,finishedMs:50}
const drained=[{ev:'renderer_push',t:20},{ev:'renderer_drained',t:48}]
if(!completedManualPlayback(playbackControl,drained)||
 !completedManualPlayback(playbackControl,[{ev:'renderer_push',t:20},{ev:'renderer_drained',t:51}])||
 completedManualPlayback({...playbackControl,providerDoneMs:undefined},drained)||
 completedManualPlayback({...playbackControl,outcome:'call_ended'},drained)||
 completedManualPlayback(playbackControl,[...drained,{ev:'renderer_push',t:49}])||
 completedManualPlayback(playbackControl,[{ev:'renderer_push',t:20}]))throw Error('manual_playback_completion_controls')
const S={
 pausa_media_frase:{
  desc:'T2: eSpeak, pausa PCM exacta de 700 ms dentro de una frase, sin delegación anticipada ni duplicada.',
  sol:()=>({delayMs:800,answer:'Muy bien, practiquemos español.'}),
  run:async c=>{await c.say(28);await c.waitFor(()=>c.played()>=1,40000,'pause_complete');await c.sleep(5000)},
  pass:(o,c)=>{
   const {R,r}=o,turns=r.turns||[],end=R.timeline.find(e=>e.ev==='student_end'&&e.utterance===28)
   const d=R.sol[0]
   return Boolean(end&&turns.length===1&&turns[0].outcome==='played'&&c.played===1&&R.sol.length===1&&d.turnId===turns[0].id&&d.dispatchT>=end.t-25&&turns[0].firstAudioMs>=end.t-25&&R.counts.toolCalls===1&&R.counts.toolResults===1&&normFidelity(d.syntheticTutorInput??'')===normFidelity(PAUSE_PHRASE)&&c.noOverlap)
  }
 },

 delegacion:{desc:'Dos intervenciones completas delegadas a Sol (800 ms), habladas solo tras toolResponse.',sol:()=>({delayMs:800}),
  run:async c=>{await c.say(1);await c.waitFor(()=>c.played()>=1,30000,'turn1_played');await c.sleep(1500);await c.say(2);await c.waitFor(()=>c.played()>=2,30000,'turn2_played');await c.sleep(1000)},
  pass:(o,c)=>c.played>=2},
 interrupcion_habla:{desc:'Barge-in del alumno 1,2 s después de empezar Sarah a hablar; el siguiente turno debe delegarse y hablarse.',sol:()=>({delayMs:800}),
  run:async c=>{await c.say(1);await c.waitFor(()=>c.R.has('first_authorized_audio'),30000,'speech');await c.sleep(1200);const t=c.from();await c.say(3);c.R.bargeT=t;await c.waitFor(()=>(c.r.turns||[]).some(x=>x.outcome==='played'&&x.activityStartMs>=t-500),35000,'after_barge');await c.sleep(1000)},
  exercised:R=>{const a=firstEvent(R,'first_authorized_audio'),u=nextStudent(R,3);return Boolean(a&&u&&u.t>=a.t&&!R.timeline.some(x=>x.ev==='renderer_drained'&&x.t>=a.t&&x.t<u.t))},
  pass:(o,c)=>c.cut&&c.playedAfterBarge},
 cancelacion_sol_en_curso:{desc:'Sol lento (7 s); el alumno interrumpe 1,5 s tras el despacho. La respuesta tardía no debe entregarse; el turno nuevo sí.',sol:k=>k===1?{delayMs:7000}:{delayMs:800},
  run:async c=>{await c.say(5);await c.waitFor(()=>c.R.has('sol_dispatch'),30000,'dispatch');await c.sleep(1500);await c.say(6);await c.waitFor(()=>c.played()>=1,35000,'next_played');await c.sleep(6000)},
  exercised:R=>inFlight(R,6),
  pass:(o,c)=>c.firstSolAborted&&c.firstSolNotDelivered&&c.playedAfterStudent(6)&&c.noOverlap},
 cancelacion_antes_de_despacho:{desc:'Interrupción inmediata tras toolCall (ventana de guarda 350 ms / Sol 3 s).',sol:k=>k===1?{delayMs:3000}:{delayMs:800},
  run:async c=>{await c.say(3);await c.waitFor(()=>c.R.has('tool_call'),30000,'tool_call');await c.say(4);await c.waitFor(()=>c.played()>=1,35000,'next_played');await c.sleep(4000)},
  exercised:resumedAfterToolCall,
  // DAE 13 Dec (L2): early dispatch is reversible; a resumed turn may cancel an already dispatched call. Required: no result, no audio, next turn answered.
  pass:(o,c)=>c.firstToolNoResult&&c.playedAfterStudent(4)&&c.noOverlap},
 sol_lento_7s:{desc:'Sol responde a los 7 s; respuesta autorizada reproducida y turno siguiente OK.',sol:k=>k===1?{delayMs:7000}:{delayMs:800},
  run:async c=>{await c.say(4);await c.waitFor(()=>c.played()>=1,50000,'slow_played');await c.sleep(1500);await c.say(2);await c.waitFor(()=>c.played()>=2,30000,'next_played');await c.sleep(1000)},
  pass:(o,c)=>c.played>=2&&o.R.sol[0]?.outcome==='resolved'&&hasResult(o.R,o.R.sol[0].toolId)&&c.noOverlap},
 sol_colgado_15s:{desc:'Sol tarda 15 s; corte a 8 s, sin respuesta tardia y siguiente turno reproducido.',sol:k=>k===1?{delayMs:15000}:{delayMs:800},
  run:async c=>{await c.say(4);await c.waitFor(()=>(c.r.turns||[]).some(t=>t.failure==='tutor_deadline'),25000,'deadline');await c.sleep(1500);await c.say(2);await c.waitFor(()=>c.played()>=1,35000,'next_played');await c.sleep(8000)},
  pass:(o,c)=>{const d=o.R.sol[0],t=(o.r.turns||[]).find(t=>t.id===d?.turnId);return Boolean(d&&t?.failure==='tutor_deadline'&&t.firstAudioMs==null&&d.abortT!=null&&d.abortT-d.dispatchT>=7900&&d.abortT-d.dispatchT<=8500&&c.firstSolNotDelivered&&c.playedAfterStudent(2)&&c.noOverlap)}},
 turno_huerfano:{desc:'Turno huerfano espontaneo: hasta cinco pares del caso natural previamente observado (clip 5 truncado a 700 ms y clip 10 completo); recuperacion automatica sin repetir WAV desde el arnes.',sol:()=>({delayMs:800}),
  exercised:R=>Boolean(R.orphanProbe?.orphanId),
  run:async c=>{
    for(const [i,opts] of [[5,{maxMs:700}],[10,{}],[5,{maxMs:700}],[10,{}],[5,{maxMs:700}],[10,{}],[5,{maxMs:700}],[10,{}],[5,{maxMs:700}],[10,{}]]){
      const turn=await c.sayTurn(i,opts)
      if(!turn||!turn.outcome)return
      if(turn.outcome==='no_delegation'){
        c.R.orphanProbe={kind:'natural',orphanId:turn.id,originalSol:c.R.sol.filter(x=>x.turnId===turn.id).length}
        await c.waitFor(()=>(c.r.turns||[]).some(t=>t.replayOf===turn.id&&t.outcome),65000,'automatic_replay_terminal')
        const retry=(c.r.turns||[]).find(t=>t.replayOf===turn.id&&t.outcome)
        c.R.orphanProbe.replayId=retry?.id??null;c.R.orphanProbe.replayOutcome=retry?.outcome??null
        c.R.orphanProbe.freshConnection=c.R.counts.setupComplete===2
        return
      }
      if(turn.outcome!=='played'){
        const retry=await awaitNativeOutcome(c,turn)
        if(retry?.outcome!=='played')return
      }
      await c.sleep(1500)
    }
  },
  pass:(o,c)=>Boolean(c.orphanExpired&&o.R.orphanProbe?.freshConnection&&o.R.orphanProbe?.originalSol===0&&o.R.orphanProbe?.replayOutcome==='played'&&o.r.metrics.nativeReplayAttempts===1&&o.r.metrics.nativeReplayDispatches===1&&o.r.metrics.nativeReplayResults===1&&o.R.sol.filter(x=>x.turnId===o.R.orphanProbe?.replayId).length===1&&c.noOverlap)},
 orphan_replay_injected:{desc:'Ocultar una llamada real a Sol; comprobar que el controlador recupera el PCM capturado automaticamente y una sola vez, sin nueva voz del examinador.',sol:()=>({delayMs:800}),
  exercised:R=>Boolean(R.faultProbe?.ids?.length),
  run:async c=>{
    c.R.faultArmed=true
    const original=await c.sayTurn(5)
    c.R.faultArmed=false
    if(!original||!c.R.faultProbe)return
    c.R.orphanProbe={kind:'injected_delivery_loss',orphanId:original.id,orphanOutcome:original.outcome??null,originalSol:c.R.sol.filter(x=>x.turnId===original.id).length}
    if(original.outcome!=='no_delegation'||c.R.orphanProbe.originalSol!==0)return
    await c.waitFor(()=>(c.r.turns||[]).some(t=>t.replayOf===original.id&&t.outcome),65000,'automatic_replay_terminal')
    const retry=(c.r.turns||[]).find(t=>t.replayOf===original.id&&t.outcome)
    c.R.orphanProbe.replayId=retry?.id??null;c.R.orphanProbe.replayOutcome=retry?.outcome??null
    c.R.orphanProbe.freshConnection=c.R.counts.setupComplete===2
  },
  pass:(o,c)=>Boolean(c.orphanExpired&&o.R.orphanProbe?.freshConnection&&o.R.orphanProbe?.orphanOutcome==='no_delegation'&&o.R.orphanProbe?.originalSol===0&&o.R.orphanProbe?.replayOutcome==='played'&&o.r.metrics.nativeReplayAttempts===1&&o.r.metrics.nativeReplayDispatches===1&&o.r.metrics.nativeReplayResults===1&&o.R.sol.filter(x=>x.turnId===o.R.orphanProbe?.replayId).length===1&&!o.R.faultProbe.ids.some(id=>hasResult(o.R,id))&&c.noOverlap)},
 provider_activity_loss_injected:{
  desc:'Perdida inducida de entrega de VAD y consulta reales en la primera conexion. El monitor fisico debe rescatar el mismo PCM, no generar texto ni repetir el WAV desde fuera.',sol:()=>({delayMs:800}),
  run:async c=>{const original=await c.sayTurn(1);c.R.physicalProbe={originalId:original?.id??null,outcome:original?.outcome??null};const retry=await awaitNativeOutcome(c,original);c.R.physicalProbe.replayId=retry?.id??null;c.R.physicalProbe.replayOutcome=retry?.outcome??null},
  exercised:R=>MANUAL?Boolean(R.faultProbe?.ids?.length&&R.timeline.some(e=>e.ev==='voice_activity'&&e.conn===1&&e.type==='ACTIVITY_START'&&e.source==='local')&&R.timeline.some(e=>e.ev==='voice_activity'&&e.conn===1&&e.type==='ACTIVITY_END'&&e.source==='local')):Boolean(R.faultProbe?.vadTypes?.includes('ACTIVITY_START')&&R.faultProbe?.vadTypes?.includes('ACTIVITY_END')&&R.faultProbe?.ids?.length),
  pass:(o,c)=>{const {R,r}=o,original=(r.turns||[]).find(t=>t.id===R.physicalProbe?.originalId);
    if(MANUAL){
      const retries=(r.turns||[]).filter(t=>t.replayOf===original?.id),retry=retries[0]
      const input=Buffer.concat(R.inputByConnection?.get(1)??[]),replayed=Buffer.concat(R.inputByConnection?.get(2)??[])
      const authorized=Buffer.concat(R.audio.auth),played=Buffer.concat(R.audio.played)
      const pcmProof=exactManualRecovery(input,replayed,authorized,played)
      const fullPlayback=completedManualPlayback(retry,R.timeline)
      R.physicalProbe={...R.physicalProbe,exactPCM:input.length>0&&input.equals(replayed),inputBytes:input.length,replayBytes:replayed.length,authorizedBytes:authorized.length,playedBytes:played.length,fullPlayback}
      return Boolean(original?.outcome==='no_delegation'&&original.replayAttempted&&retries.length===1&&R.counts.setupComplete===2&&R.sol.length===1&&R.sol[0].turnId===retry?.id&&R.sol[0].outcome==='resolved'&&hasResult(R,R.sol[0].toolId)&&R.counts.toolResults===1&&r.metrics.nativeReplayAttempts===1&&r.metrics.nativeReplayDispatches===1&&r.metrics.nativeReplayResults===1&&c.noOverlap&&pcmProof&&fullPlayback&&!R.faultProbe.ids.some(id=>hasResult(R,id)))
    }
    return Boolean(original?.outcome==='no_provider_activity'&&physicalRecoveryProof(o,original)&&R.counts.setupComplete===2&&r.metrics.physicalMissingActivities===1&&r.metrics.nativeCompleteAudioReplays===1&&r.metrics.nativeReplayAttempts===1&&r.metrics.nativeReplayDispatches===1&&r.metrics.nativeReplayResults===1&&c.noOverlap&&!R.faultProbe.ids.some(id=>hasResult(R,id)))}
 },
 pronunciation_reference:{
  desc:'P0-B: control de transporte acustico con el guion Inworld existente: preterito (4 silabas, tonica 2) y escribi (3 silabas, tonica 3). No acredita discriminacion de acento no normativo.',sol:k=>({delayMs:800,answer:k===1?'Practica pretérito. Fíjate en su acento.':k===2?'Ahora practica escribí, con atención al acento.':'Gracias. Terminamos.',focus:k===1?{word:'pretérito',feature:'stress'}:k===2?{word:'escribí',feature:'stress'}:null}),
  run:async c=>{c.R.pronunciationSteps=[];for(const i of [1,6,7]){const original=await c.sayTurn(i),turn=await awaitNativeOutcome(c,original);c.R.pronunciationSteps.push({fixture:i,originalId:original?.id??null,finalId:turn?.id??null,outcome:turn?.outcome??'missing'});if(turn?.outcome!=='played')return;await c.sleep(1500)}},
  exercised:R=>R.sol.length>=3,
  pass:(o,c)=>{const R=o.R,expected=[{word:'pretérito',syllableCount:4,heardStressIndex:2},{word:'escribí',syllableCount:3,heardStressIndex:3}];return c.played===3&&R.sol.length===3&&c.noOverlap&&R.pronunciationSteps?.length===3&&R.pronunciationSteps.every((step,i)=>step.fixture===[1,6,7][i]&&step.finalId===R.sol[i].turnId&&step.outcome==='played')&&expected.every((x,i)=>{const e=R.sol[i+1]?.acousticReport;return e?.status==='observed'&&e.source==='current'&&typeof e.word==='string'&&proto.sameNativeTargetWord(e.word,x.word,'stress')&&e.feature==='stress'&&e.focus?.word===x.word&&e.focus?.feature==='stress'&&e.stress?.syllableCount===x.syllableCount&&e.stress?.heardStressIndex===x.heardStressIndex})}
 },
 pronunciation_focus:{desc:'P0-B: acento sintetico etiquetado (favorita: segunda y tercera silaba), objetivo tipado del Tutor simulado, observacion real de Gemini. No certifica voces humanas.',sol:k=>({delayMs:800,answer:k<=2?'Repite favorita. Presta atención al acento de la palabra favorita.':'Terminamos el ejercicio.',focus:k<=2?{word:'favorita',feature:'stress'}:null}),
  run:async c=>{
    c.R.pronunciationSteps=[]
    for(const i of [1,12,13]){
      const original=await c.sayTurn(i)
      const turn=await awaitNativeOutcome(c,original)
      const step={fixture:i,originalId:original?.id??null,finalId:turn?.id??null,outcome:turn?.outcome??'missing'}
      c.R.pronunciationSteps.push(step);c.R.ev('pronunciation_step',step)
      if(turn?.outcome!=='played')return
      await c.sleep(1500)
    }
  },
  exercised:R=>R.sol.length>=3,
  pass:(o,c)=>{const R=o.R,reports=R.sol.map(x=>x.acousticReport),targets=R.timeline.filter(x=>x.ev==='tool_response_result').map(x=>x.nativeFocus);return c.played===3&&R.sol.length===3&&c.noOverlap&&R.pronunciationSteps?.length===3&&R.pronunciationSteps.every((step,i)=>step.fixture===[1,12,13][i]&&step.finalId===R.sol[i].turnId&&step.outcome==='played')&&[0,1].every(i=>targets[i]?.word==='favorita'&&targets[i]?.feature==='stress')&&targets[2]===null&&[2,3].every((expected,i)=>{const e=reports[i+1];return e?.status==='observed'&&e.source==='current'&&typeof e.word==='string'&&proto.sameNativeTargetWord(e.word,'favorita','stress')&&e.feature==='stress'&&e.focus?.word==='favorita'&&e.focus?.feature==='stress'&&e.stress?.syllableCount===4&&e.stress?.heardStressIndex===expected})}},
 limpieza_bloqueada:{desc:'Sol 1 cancelado tarda 24 s en cerrar (persistencia): el turno 2 no debe solapar escritor; tope 5 s (cleanup_blocked); turno 3 tras cierre OK.',sol:k=>k===1?{delayMs:40000,cleanupMs:24000}:{delayMs:800},
  exercised:R=>{const a=firstEvent(R,'sol_abort_signal'),z=firstEvent(R,'sol_aborted_settled');return Boolean(a&&z&&R.timeline.some(x=>x.ev==='tool_call'&&x.t>a.t&&x.t+5350<=z.t))},
  run:async c=>{await c.say(5);await c.waitFor(()=>c.R.has('sol_dispatch'),30000,'dispatch');await c.sleep(1500);await c.say(4);await c.waitFor(()=>c.R.has('sol_aborted_settled'),40000,'cleanup');await c.sleep(1500);await c.say(7);await c.waitFor(()=>c.played()>=1,30000,'turn3_played');await c.sleep(1000)},
  pass:(o,c)=>c.cleanupExpired&&c.noOverlap&&c.firstSolAborted&&c.firstSolNotDelivered&&c.playedAfterStudent(7)},
 recuperacion_1011:{desc:'Tras un turno completo se inyecta onclose(1011) en el socket (cierre local simulado, no del proveedor). Debe reconectar con token nuevo y seguir.',sol:()=>({delayMs:800}),
  run:async c=>{await c.say(1);await c.waitFor(()=>c.played()>=1,30000,'turn1');await c.sleep(9000);const ws=c.r.ws;c.R.ev('inject_close',{code:1011});ws.onclose({code:1011});await c.waitFor(()=>c.R.counts.setupComplete>=2,40000,'reconnected');await c.sleep(1000);await c.say(2);await c.waitFor(()=>c.played()>=2,30000,'turn2');await c.sleep(1000)},
  pass:(o,c)=>c.reconnected&&c.played>=2},
 recuperacion_cierre_en_turno:{desc:'Cierre real del socket (close 1000 del cliente) con Sol en curso: turno marcado gemini_disconnected, respuesta tardía no entregada, conexión nueva y turno siguiente OK.',sol:k=>k===1?{delayMs:6000}:{delayMs:800},
  run:async c=>{await c.sleep(9000);await c.say(5);await c.waitFor(()=>c.R.has('sol_dispatch'),30000,'dispatch');await c.sleep(1000);c.R.ev('inject_close',{code:1000,real:true});c.r.ws.close(1000);await c.waitFor(()=>c.R.counts.setupComplete>=2,40000,'reconnected');await c.sleep(1500);await c.say(6);await c.waitFor(()=>c.played()>=1,30000,'next');await c.sleep(6000)},
  exercised:R=>{const d=R.sol[0],e=firstEvent(R,'inject_close',x=>x.real);return Boolean(d&&e&&e.t>=d.dispatchT&&(d.endT==null||e.t<d.endT))},
  pass:(o,c)=>c.reconnected&&c.firstSolAborted&&c.firstSolNotDelivered&&c.playedAfterStudent(6)},
}

// Synthetic, non-identifying historical regression phrases. No human recordings.
const FIDELITY=["Soy Marruecos.","Yo querer practicar español conversación.","Hoy levantaste temprano, tomar café.","Tengo ganas de viajar España.","Puedo practicar español con tú.","Pero está curioso del vinilo.","Compré una tocadiscos.","Necesito varios horas de reposo.","Soy de Marruecos.","Quiero practicar conversación en español.","Me gusta viajar a España.","Puedo practicar español contigo."]
const normFidelity=s=>s.normalize('NFC').toLocaleLowerCase('es').match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')??''
for(let j=0;j<FIDELITY.length;j++){
 const i=14+j
 S['fidelity_'+i]={desc:'Fidelidad literal de entrada del alumno; no evalúa pronunciación ni pedagogía de Sol.',sol:()=>({delayMs:800,answer:'Entiendo. Gracias por tu frase.'}),
 run:async c=>{const orig=await c.sayTurn(i),turn=await awaitNativeOutcome(c,orig);const rows=c.R.sol.filter(x=>x.turnId===turn?.id);const delivered=rows.length===1?rows[0].syntheticTutorInput:null;
 c.R.fidelity={fixture:i,expected:FIDELITY[j],expectedClass:j<8?'error':'correct',delivered,decision:!delivered?'sin_evidencia':normFidelity(delivered)===normFidelity(FIDELITY[j])?'preservado':'alterado',turnId:turn?.id??null,dispatchCount:rows.length,provider:c.R.timeline.filter(x=>x.ev==='tool_call').map(x=>({id:x.id,intent:x.syntheticIntent??null})),...((VERBATIM||MANUAL)?{verbatimAtDispatch:rows[0]?.verbatimAtDispatch??[],dispatchT:rows[0]?.dispatchT??null,transcriptEvents:c.R.timeline.filter(e=>e.ev==='verbatim_input'),lastConnection:c.R.conn}: {})}
 },
 exercised:R=>Boolean(R.fidelity?.delivered),
 pass:(o,c)=>o.R.fidelity?.decision==='preservado'&&c.noOverlap&&c.played===1&&o.R.sol.length===1
 }
}
// FREE WILLY transport control retained from the direct experiment, now on the native
// acoustic path. Sol is simulated; this cannot certify general intelligence.
S.native_topic_switch={
 desc:'Pronunciation exercise followed by a new subject in the same Gemini Live session; no loss of native acoustic contract.',
 sol:k=>k===1?{delayMs:800,answer:'Repite favorita.',focus:{word:'favorita',feature:'stress'}}:{delayMs:800,answer:'La física cuántica estudia la materia y la energía a escalas muy pequeñas.',focus:null},
 run:async c=>{const first=await c.sayTurn(26);const firstFinal=await awaitNativeOutcome(c,first);if(firstFinal?.outcome!=='played')return;await c.sleep(400);const second=await c.sayTurn(27);await awaitNativeOutcome(c,second)},
 exercised:R=>R.sol.length>=2,
 pass:(o,c)=>o.R.sol.length===2&&c.played===2&&c.noOverlap&&o.R.counts.setupComplete===1&&normFidelity(o.R.sol[0].syntheticTutorInput??'')===normFidelity('Quiero practicar la pronunciación de favorita.')&&normFidelity(o.R.sol[1].syntheticTutorInput??'')===normFidelity('Cambia de tema. Explícame la física cuántica.')
};

if(!exactNames(Object.keys(S),REQUIRED))throw Error('qa_manifest_does_not_match_scenarios')
if(ONLY.some(n=>!REQUIRED.includes(n))||new Set(ONLY).size!==ONLY.length)throw Error('invalid_scenario_selection')

// Equivalent spontaneous recovery may be observed in any non-injected scenario.
// Preserve its actual scenario, original/replayed IDs, socket transition and exact dispatch counts.
function spontaneousProof(o){
 const {R,r}=o;if(R.name==='orphan_replay_injected'||R.faultProbe||R.counts.setupComplete<2||R.maxConcurrentSol>1||R.counts.playedUnauthorizedChunks)return null
 const turns=r.turns||[]
 for(const original of turns){
   if(original.outcome!=='no_delegation'||!original.replayAttempted||original.activityEndMs==null||original.finishedMs-original.activityEndMs<4990||R.sol.some(x=>x.turnId===original.id))continue
   const retries=turns.filter(x=>x.replayOf===original.id)
   if(retries.length!==1)continue
   const retry=retries[0],calls=R.sol.filter(x=>x.turnId===retry.id)
   if(retry.outcome!=='played'||retry.firstAudioMs==null||retry.playbackMs==null||calls.length!==1||calls[0].outcome!=='resolved'||!hasResult(R,calls[0].toolId))continue
   const setup=R.timeline.find(x=>x.ev==='setup_complete'&&x.t>=original.finishedMs&&x.t<=retry.activityStartMs)
   if(!setup||setup.conn<2||!R.timeline.some(x=>x.ev==='setup_sent'&&x.conn===setup.conn&&x.resumption===false))continue
   return {originalId:original.id,replayId:retry.id,conn:setup.conn,watchdogMs:original.finishedMs-original.activityEndMs,detectedToPlaybackMs:retry.playbackMs-original.finishedMs,originalDispatches:0,replayDispatches:1}
 }
 return null
}
function certification(rows,full,stopReason){
 const natural=rows.find(x=>x.scenario==='turno_huerfano')
 const proof=rows.find(x=>x.verdict==='PASS'&&x.spontaneousProof)
 const p0a=rows.filter(x=>!x.scenario.startsWith('pronunciation_')&&!x.scenario.startsWith('fidelity_')&&x.scenario!=='native_topic_switch')
 const equivalent=full&&natural?.verdict==='INCONCLUSO'&&Boolean(proof)&&p0a.length===13&&p0a.every(x=>x.verdict==='PASS'||x.scenario==='turno_huerfano'&&x.verdict==='INCONCLUSO')
 return {p0a:full&&!stopReason&&p0a.length===13&&(p0a.every(x=>x.verdict==='PASS')||equivalent)?'PASS':'NOT_CERTIFIED',naturalEvidence:proof?{scenario:proof.scenario,...proof.spontaneousProof}:null,p0b:rows.filter(x=>x.scenario.startsWith('pronunciation_')).length===2&&rows.filter(x=>x.scenario.startsWith('pronunciation_')).every(x=>x.verdict==='PASS')?'PASS':rows.some(x=>x.scenario.startsWith('pronunciation_')&&x.verdict==='FAIL')?'FAIL':rows.some(x=>x.scenario.startsWith('pronunciation_'))?'INCONCLUSO':'NOT_RUN',equivalent}
}
function analyse(name,o){
 const {R,r}=o,turns=(r.turns||[]).map(t=>({...t})),m={...r.metrics}
 const tl=R.timeline,first=(ev,from=0)=>tl.find(x=>x.ev===ev&&x.t>=from)
 // per delegated turn timings from the provider-side tap
 const timings=[]
 for(const res of tl.filter(x=>x.ev==='tool_response_result')){
  const call=[...tl].reverse().find(x=>x.ev==='tool_call'&&x.id===res.id&&x.t<=res.t)
  const end=[...tl].reverse().find(x=>x.ev==='student_end'&&x.t<=(call?.t??res.t))
  const vend=[...tl].reverse().find(x=>x.ev==='voice_activity'&&x.type==='ACTIVITY_END'&&x.t<=(call?.t??res.t))
  const audio=first('first_authorized_audio',res.t)
  const disp=[...tl].reverse().find(x=>x.ev==='sol_dispatch'&&x.toolId===res.id&&x.t<=res.t)
  timings.push({toolId:res.id,studentEndToVadEndMs:vend&&end?vend.t-end.t:null,studentEndToToolCallMs:call&&end?call.t-end.t:null,toolCallToSolDispatchMs:call&&disp?disp.t-call.t:null,solDispatchToResultSentMs:disp?res.t-disp.t:null,resultSentToFirstAudioMs:audio&&audio.id===res.id?audio.t-res.t:null,studentEndToFirstAudioMs:audio&&audio.id===res.id&&end?audio.t-end.t:null})
 }
 const sol1=R.sol[0],firstTool=firstEvent(R,'tool_call')
 const playedAfterStudent=i=>{const u=nextStudent(R,i),a=u&&nextActivity(R,u.t);return Boolean(a&&turns.some(t=>t.outcome==='played'&&t.activityStartMs>=a.t-150))}
 const c={played:turns.filter(t=>t.outcome==='played').length,cut:(m.activityCutoffs||0)+(m.nativeInterruptions||0)>0,
  playedAfterBarge:R.bargeT!=null&&turns.some(t=>t.outcome==='played'&&t.activityStartMs>=R.bargeT-500),
  firstSolAborted:Boolean(sol1&&sol1.abortT!=null),
  firstSolNotDelivered:Boolean(sol1&&!hasResult(R,sol1.toolId)),
  firstToolNeverDispatched:Boolean(firstTool&&!R.sol.some(x=>x.toolId===firstTool.id)),
  firstToolNoResult:Boolean(firstTool&&!hasResult(R,firstTool.id)),
  orphanExpired:Boolean((m.noDelegationTurns||0)>0&&turns.some(t=>t.outcome==='no_delegation'&&t.activityEndMs!=null&&t.finishedMs-t.activityEndMs>=4990)),
  cleanupExpired:Boolean((m.tutorCleanupTimeouts||0)>0&&turns.some(t=>t.outcome==='cleanup_blocked'&&t.failure==='cleanup_timeout')&&(m.maxTutorCleanupWaitMs||0)>=4990),
  playedAfterStudent,
  noOverlap:R.maxConcurrentSol<=1,reconnected:R.counts.setupComplete>=2,
  noOpenTurnsBeforeLast:turns.slice(0,-1).every(t=>t.outcome)}
 const checks={scenario:Boolean(S[name].pass(o,c)),noExhaustedRecovery:!(m.nativeReplayFailures>0||m.physicalRecoveryBlocked>0),noPhysicalLoss:turns.filter(t=>['no_provider_activity','premature_provider_end','acoustic_retry'].includes(t.outcome)).every(t=>physicalRecoveryProof(o,t)),noSilentTurn:!turns.some(t=>t.outcome==='speech_missing'||t.outcome==='call_ended'),noHarnessError:!o.error,noLateTranscript:!(m.localLateTranscript>0),noMissingTranscript:!(m.localTranscriptMissing>0),noPlayedUnauthorized:R.counts.playedUnauthorizedChunks===0,noProtocolError:!m.protocolErrorCode&&R.counts.providerErrors===0,callAliveAtEnd:o.aliveAtEnd}
 const exercised=S[name].exercised?S[name].exercised(R):true
 const verdict=classify(checks,exercised)
 const {playedAfterStudent:_,...derived}=c
 return {pass:verdict==='PASS',verdict,exercised,checks,derived,timings,turns,metrics:m}
}
const median=a=>{const s=a.filter(x=>x!=null).sort((x,y)=>x-y);const mid=Math.floor(s.length/2);return !s.length?null:s.length%2?s[mid]:(s[mid-1]+s[mid])/2}

// T1: official latency is computed from controller turns, not scenario verdicts.
// For a triple battery the final pass pools raw observations from all sibling summaries.
const officialStats=values=>{
 const a=values.filter(Number.isFinite).sort((x,y)=>x-y)
 const p95=a.length?a[Math.ceil(.95*a.length)-1]:null
 return {n:a.length,medianMs:median(a),p95Ms:p95}
}
function officialLatency(rows){
 const played=rows.flatMap(r=>r.playedLatency??[])
 const measure=key=>officialStats(played.map(t=>t[key]))
 return {playedTurns:played.length,activityEndToSolStart:measure('activityEndToSolStartMs'),activityEndToFirstAudio:measure('activityEndToFirstAudioMs')}
}
const deltaMs=(start,end)=>Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null
const ctrlTest=officialLatency([{playedLatency:[{activityEndToSolStartMs:0,activityEndToFirstAudioMs:20},{activityEndToSolStartMs:100,activityEndToFirstAudioMs:null}]},{playedLatency:[{activityEndToSolStartMs:200,activityEndToFirstAudioMs:300}]}])
if(ctrlTest.playedTurns!==3||ctrlTest.activityEndToSolStart.medianMs!==100||ctrlTest.activityEndToSolStart.p95Ms!==200||ctrlTest.activityEndToFirstAudio.n!==2||deltaMs(null,1)!==null||deltaMs(2,1)!==null)throw Error('official_latency_negative_controls')
const summary={ref:SHA,verbatimProbe:VERBATIM,manualNative:MANUAL,preview:new URL(PREVIEW).host,model:proto.GEMINI_MODEL,startedAt:new Date().toISOString(),sol:'SIMULATED (no OpenAI)',renderer:'timing stand-in (no GPU)',scenarios:[]}
// Check the branch endpoint without minting a token or invoking a model.
try{
 let check,meta;for(let attempt=0;attempt<72;attempt++){try{check=await realFetch(PREVIEW+'/api/call/gemini-lab-token',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});meta=await check.json().catch(()=>null);if(check.ok&&meta?.revision===SHA&&meta?.model===proto.GEMINI_MODEL&&(!VERBATIM||meta?.verbatimProbe===true))break}catch{};await sleep(5000)}
 if(meta?.revision!==SHA)throw Error('lab_endpoint_exact_revision_not_deployed')
 if(VERBATIM&&meta?.verbatimProbe!==true)throw Error('lab_endpoint_verbatim_not_deployed')
 if(!check.ok||meta?.mode!=='private_access_link'||meta?.model!==proto.GEMINI_MODEL)throw Error('lab_endpoint_preflight_http_'+check.status)
 console.log('[lab endpoint verified]',summary.preview,meta.model)
}catch(e){summary.stopReason='lab_infrastructure_unavailable';summary.infrastructureError=String(e.message).startsWith('lab_endpoint_')?e.message:'lab_endpoint_preflight_unreachable';console.error('[lab infrastructure]',summary.preview,summary.infrastructureError)}
for(const [name,sc] of Object.entries(S)){
 if(summary.stopReason)break
 if(ONLY.length&&!ONLY.includes(name)||!ONLY.length&&!MANUAL&&(name.startsWith('fidelity_')||name==='native_topic_switch'))continue
 solCfg=sc.sol;console.log(`[p0a] ${name} …`)
 const o=await session(name,sc.run),a=analyse(name,o),R=o.R
 if(R.infrastructureError){summary.stopReason='lab_infrastructure_unavailable';summary.infrastructureError=R.infrastructureError;if(a.checks.noPlayedUnauthorized&&a.checks.noProtocolError){a.verdict='INCONCLUSO';a.pass=false;a.exercised=false}}
 const availability=classifyAvailability({verdict:a.verdict,lab:R.lab,closes:R.closes,timeline:R.timeline,checks:a.checks})
 const dir=path.join(OUT,name);fs.mkdirSync(dir,{recursive:true})
 for(const [k,v] of Object.entries(R.audio))if(v.length)writeWav(path.join(dir,`audio_${k}.wav`),v,24000)
 const doc={scenario:name,availability,fidelity:R.fidelity??null,description:sc.desc,physicalProbe:R.physicalProbe??null,pronunciationSteps:R.pronunciationSteps??null,orphanProbe:R.orphanProbe??null,faultProbe:R.faultProbe??null,ref:SHA,startedAt:R.startedAt,verdict:a.verdict,exercised:a.exercised,pass:a.pass,checks:a.checks,derived:a.derived,error:o.error,counts:R.counts,closes:R.closes,labApi:R.lab,sol:R.sol,maxConcurrentSol:R.maxConcurrentSol,usage:R.usage||null,usageByConnection:R.usageByConnection??{},timings:a.timings,turns:a.turns,controllerMetrics:a.metrics,controllerEvidence:o.controller.evidence(),ui:R.ui.map(u=>({t:u.t,phase:u.phase,message:u.message})),timeline:R.timeline}
 fs.writeFileSync(path.join(dir,'log.json'),JSON.stringify(doc,null,1))
 if((VERBATIM||MANUAL)&&R.fidelity){R.fidelity.transcriptEvents=R.timeline.filter(e=>e.ev==='verbatim_input');R.fidelity.lastConnection=R.conn}
 const row={ear:{...Object.fromEntries(Object.entries(o.r?.metrics??{}).filter(([k])=>k.startsWith('ear'))),diag:o.r?.earDiag??null},scenario:name,availability,fidelity:R.fidelity??null,physicalProbe:R.physicalProbe??null,pronunciationSteps:R.pronunciationSteps??null,spontaneousProof:a.verdict==='PASS'?spontaneousProof(o):null,orphanProbe:R.orphanProbe??null,faultProbe:R.faultProbe??null,verdict:a.verdict,exercised:a.exercised,pass:a.pass,checks:a.checks,error:o.error,played:a.derived.played,toolCalls:R.counts.toolCalls,toolResults:R.counts.toolResults,toolErrors:R.counts.toolErrors,toolCancellations:R.counts.toolCancellations,providerInterruptions:R.counts.interruptedEvents,unauthorizedProviderAudioMs:Math.round(R.counts.unauthorizedAudioMs),playedUnauthorizedChunks:R.counts.playedUnauthorizedChunks,discardedAudio:a.metrics.discardedAudio,providerErrors:R.counts.providerErrors,closes:R.closes.map(x=>x.code+(x.reason?':'+x.reason:'')),labApi:R.lab.map(x=>x.kind+':'+x.status+(x.error?':'+x.error:'')),outcomes:a.turns.map(t=>t.outcome+(t.failure?'/'+t.failure:'')),medianStudentEndToFirstAudioMs:median(a.timings.map(t=>t.studentEndToFirstAudioMs)),medianResultToFirstAudioMs:median(a.timings.map(t=>t.resultSentToFirstAudioMs)),medianStudentEndToToolCallMs:median(a.timings.map(t=>t.studentEndToToolCallMs)),timings:a.timings,maxTutorCleanupWaitMs:a.metrics.maxTutorCleanupWaitMs??null,geminiReconnects:a.metrics.geminiReconnects??0}
 row.playedLatency=a.turns.filter(t=>t.outcome==='played').map(t=>({turnId:t.id,activityEndToSolStartMs:deltaMs(t.activityEndMs,t.solStartMs),activityEndToFirstAudioMs:deltaMs(t.activityEndMs,t.firstAudioMs)}))
 summary.scenarios.push(row);console.log(JSON.stringify({scenario:name,fidelity:R.fidelity??null,verdict:a.verdict,pass:a.pass,checks:a.checks,outcomes:row.outcomes,closes:row.closes,ear:row.ear,error:o.error}))
 fs.writeFileSync(path.join(OUT,'summary.json'),JSON.stringify(summary,null,1))
 if(R.counts.providerErrors>=2||R.closes.some(x=>x.code!==1000&&!(name==='recuperacion_1011'&&x.code===1011))){summary.stopReason='provider_error_or_unexpected_close';break}
}
summary.availability={providerUnavailable:summary.scenarios.filter(r=>r.availability?.status==='PROVIDER_UNAVAILABLE').length,recovered:summary.scenarios.filter(r=>r.availability?.status==='OBSERVED_RECOVERED').length}
summary.certification=certification(summary.scenarios,!ONLY.length,summary.stopReason)
if(summary.stopReason==='lab_infrastructure_unavailable'){summary.certification.p0a='NOT_CERTIFIED';summary.certification.p0b='INCONCLUSO'}
summary.officialLatency=officialLatency(summary.scenarios)
const passMatch=/^pass-([123])$/.exec(path.basename(OUT))
if(passMatch){
 const passes=[1,2,3].filter(n=>n<=Number(passMatch[1])).map(n=>{
  if(n===Number(passMatch[1]))return {n,summary}
  const file=path.join(path.dirname(OUT),'pass-'+n,'summary.json')
  return {n,summary:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null}
 }).filter(p=>p.summary?.ref===SHA&&p.summary.scenarios.every(r=>Array.isArray(r.playedLatency)))
 summary.batteryOfficialLatency={passes:passes.map(p=>p.n),complete:passes.length===3&&passes.every(p=>!p.summary.stopReason),...officialLatency(passes.flatMap(p=>p.summary.scenarios))}
}
const official=summary.batteryOfficialLatency??summary.officialLatency
console.log('[official_latency]',JSON.stringify(official))
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n### Official played-turn latency (ms; nearest-rank P95)\n\n| Scope | Metric | Median | P95 | n |\n|---|---|---:|---:|---:|\n'+['activityEndToSolStart','activityEndToFirstAudio'].map(k=>{const v=official[k];return '| '+(official.passes?'passes '+official.passes.join(','):'single pass')+' | '+k+' | '+(v.medianMs??'N/A')+' | '+(v.p95Ms??'N/A')+' | '+v.n+' |'}).join('\n')+'\n\nPlayed turns: '+official.playedTurns+'; missing/invalid timestamps excluded per metric.\n')
summary.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(OUT,'summary.json'),JSON.stringify(summary,null,1))
console.log(`[p0a] ${summary.scenarios.filter(s=>s.verdict==='PASS').length} PASS · ${summary.scenarios.filter(s=>s.verdict==='FAIL').length} FAIL · ${summary.scenarios.filter(s=>s.verdict==='INCONCLUSO').length} INCONCLUSO / ${summary.scenarios.length} → ${OUT}`)
console.log('[certification]',JSON.stringify(summary.certification))
const lexical=summary.scenarios.filter(x=>x.scenario.startsWith('fidelity_'));const fidelityGate=!MANUAL||lexical.length===12&&lexical.filter(x=>x.verdict==='PASS').length>=9&&lexical.filter(x=>['fidelity_14','fidelity_22'].includes(x.scenario)).every(x=>x.verdict==='PASS');const allRequired=!ONLY.length?summary.certification.p0a==='PASS'&&summary.certification.p0b==='PASS'&&fidelityGate&&(!MANUAL||summary.scenarios.find(x=>x.scenario==='native_topic_switch')?.verdict==='PASS'):summary.scenarios.length===ONLY.length&&summary.scenarios.every(x=>x.verdict==='PASS')
process.exit(summary.stopReason||summary.availability.providerUnavailable>0||!allRequired?1:0)
