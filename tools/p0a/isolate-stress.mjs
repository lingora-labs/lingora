#!/usr/bin/env node
// Fixed, blinded native-audio isolation experiment. No controller, Sol, GPU or new provider.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
const ts=createRequire(import.meta.url)('typescript')
const [ref,out='p0a-out',wavdir='tools/p0a/wav']=process.argv.slice(2)
if(!/^[a-f0-9]{40}$/.test(ref??''))throw Error('exact_candidate_sha_required')
const preview='https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app'
const access=process.env.LINGORA_P0A_ACCESS
if(!access)throw Error('lab_access_missing')
const source=p=>execFileSync('git',['show',ref+':'+p],{encoding:'utf8'})
const proto={};new Function('exports','module','require',ts.transpileModule(source('lib/voice/call/gemini-protocol.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(proto,{exports:proto},()=>{throw Error('unexpected_import')})
// Reuse the candidate's actual PCM encoder (only this pure function, not the controller).
const src=source('app/beta/voice/gemini-sarah-session.js')
const encode=new Function(src.slice(src.indexOf('function encode('),src.indexOf('function play('))+'\nreturn encode')()
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const cases=[{fixture:12,target:'favorita',syllables:4,stress:2},{fixture:13,target:'favorita',syllables:4,stress:3},{fixture:6,target:'pretérito',syllables:4,stress:2},{fixture:7,target:'escribí',syllables:3,stress:3}]
const N=5
const inputDir=path.join(out,'inputs');fs.mkdirSync(inputDir,{recursive:true})
function pcm(file){
 const b=fs.readFileSync(file);let fmt,data
 for(let o=12;o+8<=b.length;){const k=b.toString('ascii',o,o+4),n=b.readUInt32LE(o+4);if(k==='fmt ')fmt=b.subarray(o+8,o+8+n);if(k==='data')data=b.subarray(o+8,o+8+n);o+=8+n+(n&1)}
 if(!fmt||!data||fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||fmt.readUInt16LE(14)!==16)throw Error('unexpected_fixture_format')
 const frames=[]
 for(let i=0;i<data.length/2;i+=1024){const a=new Float32Array(1024);for(let j=0;j<1024&&i+j<data.length/2;j++)a[j]=data.readInt16LE(2*(i+j))/32768;frames.push(Buffer.from(encode(a,48000),'base64'))}
 return {wav:b,pcm:Buffer.concat(frames)}
}
const inputs=cases.map(x=>{
 const {wav,pcm:audio}=pcm(path.join(wavdir,'student'+x.fixture+'.wav'))
 fs.writeFileSync(path.join(inputDir,'student'+x.fixture+'.wav'),wav)
 fs.writeFileSync(path.join(inputDir,'student'+x.fixture+'.pcm'),audio)
 return {...x,audio,wavSHA256:sha(wav),pcmSHA256:sha(audio)}
})
const report={candidate:ref,model:proto.GEMINI_MODEL,preview,scope:'synthetic native perception, complete audio, fresh constrained session per attempt, no controller, Sol, GPU or TTS API',criterion:'5/5 correct normalized current reports per fixture; no retries or selective replacement; 20 maximum sessions; no human pronunciation certification',repetitions:N,fixtures:inputs.map(({audio,...x})=>x),trials:[],stopReason:null,verdict:'INCONCLUSIVE'}
const save=()=>fs.writeFileSync(path.join(out,'isolation.json'),JSON.stringify(report,null,2)+'\n')
save()
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let lastMint=0
function typed(e){
 if(!e||typeof e!=='object')return null
 const word=typeof e.word==='string'&&e.word.length<=100?e.word:null
 return {status:e.status??null,source:e.source??null,word,feature:e.feature??null,focus:e.focus?{word:e.focus.word??null,feature:e.focus.feature??null}:null,stress:e.stress?{syllableCount:e.stress.syllableCount??null,heardStressIndex:e.stress.heardStressIndex??null,cue:e.stress.cue??null}:null}
}
async function mint(){
 await sleep(Math.max(0,lastMint+11000-Date.now()));lastMint=Date.now()
 const res=await fetch(preview+'/api/call/gemini-lab-token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:preview},body:JSON.stringify({credential:access,freeProject:true,recoverGemini:true}),signal:AbortSignal.timeout(15000),cache:'no-store'})
 const j=await res.json().catch(()=>null)
 if(!res.ok||j?.model!==proto.GEMINI_MODEL||typeof j?.token!=='string'||!j.token.startsWith('auth_tokens/'))throw Error('mint_unavailable_http_'+res.status)
 return j.token
}
async function measure(x){
 const token=await mint()
 const started=Date.now(),focus={word:x.target,feature:'stress'}
 return await new Promise(resolve=>{
  let done=false,ready=false
  const ws=new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token='+encodeURIComponent(token))
  ws.binaryType='arraybuffer'
  const finish=(result)=>{if(done)return;done=true;clearTimeout(timer);try{ws.close(1000)}catch{};resolve({...result,elapsedMs:Date.now()-started})}
  const timer=setTimeout(()=>finish({outcome:ready?'no_tool':'setup_timeout',infra:!ready}),35000)
  ws.onopen=()=>ws.send(JSON.stringify({setup:proto.setupForSession()}))
  ws.onmessage=e=>{
   if(done)return
   let m;try{m=JSON.parse(typeof e.data==='string'?e.data:new TextDecoder().decode(e.data))}catch{finish({outcome:'invalid_provider_message',infra:true});return}
   if(m.error){finish({outcome:'provider_error',providerCode:typeof m.error.code==='number'?m.error.code:null,infra:true});return}
   if(m.setupComplete!==undefined&&!ready){
    ready=true
    // Identical neutral lexical target for correct and displaced pronunciation; never disclose expected syllable.
    const history=[{role:'user',parts:[{text:'Quiero practicar el acento de una palabra.'}]},{role:'model',parts:[{text:'Repite '+x.target+'. Presta atención al acento.'},{text:'[Contexto interno de LINGORA, no verbalizar: nativeFocus='+JSON.stringify(focus)+'. Informa solo lo oído en esta grabación. Para acento, compara duración, intensidad y altura de las vocales de todas las sílabas antes de elegir el índice; puede ser cualquiera, incluso una sílaba no normativa. No leas el índice de la ortografía. Si no puedes distinguir la prominencia, informa inconclusive.]'}]}]
    ws.send(JSON.stringify({clientContent:{turns:[...history,{role:'user',parts:[{inlineData:{mimeType:'audio/pcm;rate=16000',data:x.audio.toString('base64')}}]}],turnComplete:true}}))
    return
   }
   const call=m.toolCall?.functionCalls?.find(c=>c.name==='consultar_sol')
   if(call){const raw=call.args?.acoustic;const parsed=proto.parseNativeAcousticEvidence(raw);const {focus:_discard,...sensor}=parsed;const norm=proto.constrainNativeAcoustic(sensor,focus)
    const pass=norm.status==='observed'&&norm.source==='current'&&norm.feature==='stress'&&proto.sameNativeTargetWord(norm.word,x.target,'stress')&&norm.stress?.syllableCount===x.syllables&&norm.stress?.heardStressIndex===x.stress
    finish({outcome:pass?'correct':'incorrect_or_inconclusive',raw:typed(raw),normalized:typed(norm),pass})
   }
  }
  ws.onerror=()=>finish({outcome:'socket_error',infra:true})
  ws.onclose=e=>finish({outcome:ready?'closed_without_tool':'closed_before_setup',closeCode:e.code,infra:!ready||e.code!==1000})
 })
}
try{
 const r=await fetch(preview+'/api/call/gemini-lab-token',{redirect:'error',signal:AbortSignal.timeout(15000)})
 const j=await r.json().catch(()=>null)
 if(!r.ok||j?.mode!=='private_access_link'||j?.model!==proto.GEMINI_MODEL)throw Error('preflight_http_'+r.status)
 // Interleaved fixed order, one fresh session per trial; no adaptive prompts.
 outer:for(let rep=0;rep<N;rep++){
  for(const x of (rep%2?inputs.slice().reverse():inputs)){
   const v=await measure(x);const row={fixture:x.fixture,repetition:rep+1,...v};report.trials.push(row);save();console.log(JSON.stringify(row))
   if(v.infra){report.stopReason=v.outcome;break outer}
  }
 }
}catch(e){report.stopReason=/^(mint_unavailable_http_|preflight_http_)\d+$/.test(String(e.message))?e.message:'transport_or_infrastructure_error'}
report.results=inputs.map(x=>{const rows=report.trials.filter(t=>t.fixture===x.fixture);return {fixture:x.fixture,expectedStressIndex:x.stress,attempts:rows.length,correct:rows.filter(t=>t.pass).length}})
report.verdict=report.stopReason||report.trials.length!==20?'INCONCLUSIVE':report.results.every(x=>x.correct===N)?'PASS_ISOLATED_SYNTHETIC':'FAIL_ISOLATED_SYNTHETIC'
save();console.log(JSON.stringify({verdict:report.verdict,stopReason:report.stopReason,results:report.results}))
// This diagnosis never certifies P0-B; non-PASS remains a failed CI gate.
if(report.verdict!=='PASS_ISOLATED_SYNTHETIC')process.exitCode=1
