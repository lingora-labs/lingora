#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {evaluatePass,evaluateTriple} from './qa-gates.mjs'
const [dir,out,candidate,buildResult,level='q2',passNumber='1',batteryResult='unknown']=process.argv.slice(2)
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
if(level==='q3-final'){
 const reports=[1,2,3].map(n=>{const p=path.join(dir,'report-'+n+'.json');return fs.existsSync(p)?read(p):null})
 const final=evaluateTriple(reports,candidate,buildResult,batteryResult)
 fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(final,null,2)+'\n')
 console.log(JSON.stringify(final));process.exit(final.readyForControlledGpuTest?0:1)
}
const current=fs.existsSync(path.join(dir,'summary.json'))?read(path.join(dir,'summary.json')):null
const rows=current?.scenarios??[]
const same=current?.ref===candidate
const gate=evaluatePass(current,candidate,buildResult)
const {p0a,p0b}=gate
const normal=fs.existsSync(path.join(dir,'delegacion','log.json'))?read(path.join(dir,'delegacion','log.json')):null
const timings=normal?.timings??[]
const quantile=(a,q)=>{const x=a.filter(Number.isFinite).sort((a,b)=>a-b);if(!x.length)return null;const i=(x.length-1)*q,j=Math.floor(i);return Math.round(x[j]+(x[Math.ceil(i)]-x[j])*(i-j))}
const stats=a=>({n:a.filter(Number.isFinite).length,p50Ms:quantile(a,.5),p95Ms:quantile(a,.95)})
const latency=key=>stats(timings.map(x=>x[key]))
const physical=stats((normal?.turns??[]).filter(t=>t.outcome==='played'&&Number.isFinite(t.physicalEndMs)&&Number.isFinite(t.playbackMs)&&t.playbackMs>=t.physicalEndMs).map(t=>t.playbackMs-t.physicalEndMs))
const usage=Object.fromEntries(rows.map(r=>{const p=path.join(dir,r.scenario,'log.json');return [r.scenario,fs.existsSync(p)?read(p).usageByConnection??{}:{}]}))
const report={candidate,level,passNumber:Number(passNumber),passEligibleForQ3:gate.passEligible,requiredCoverage:gate.complete,fidelityGate:gate.fidelity,topicGate:gate.topic,sameCandidate:same,priorBuild:{run:48191810763,result:'PASS',ref:'6576493038af5c706c4f4e87c8ebd020ee028434',scope:'historical, not inherited'},gates:{p0a:p0a?'PASS_LAB':'NOT_CERTIFIED',p0b:p0b?'PASS_SYNTHETIC_CONTROLS':current?.certification?.p0b??'NOT_RUN',build:buildResult==='success'?'PASS':'FAIL',p0c:'REQUIRES_REAL_SOL_GPU',p1a:'REQUIRES_REAL_BILLING',p1b:'REQUIRES_REAL_AV_RECORDING',seek:'NOT_CERTIFIED'},scenarios:rows.map(x=>({scenario:x.scenario,verdict:x.verdict,availability:x.availability??null,checks:x.checks,outcomes:x.outcomes,physicalProbe:x.physicalProbe,pronunciationSteps:x.pronunciationSteps,unauthorizedProviderAudioMs:x.unauthorizedProviderAudioMs,playedUnauthorizedChunks:x.playedUnauthorizedChunks})),readyForControlledGpuTest:false,latency:{scope:'normal delegation, simulated Sol 800ms and virtual renderer; physical end is local signal estimate, not proof of actual heard audio',physicalEndToSimulatedPlayback:physical,fixtureEndToFirstPCM:latency('studentEndToFirstAudioMs'),fixtureEndToTool:latency('studentEndToToolCallMs'),toolToSol:latency('toolCallToSolDispatchMs'),resultToPCM:latency('resultSentToFirstAudioMs'),spontaneousRecovery:current?.certification?.naturalEvidence??null},usage:{scope:'last provider snapshots per connection, not invoice totals; no real Sol or GPU',perScenario:usage},realTest:{authorizationRequired:true,minimumSession:'One instrumented session with at least 20 ordinary completed turns, blinded human contrast pronunciation, interruptions, recovery, language change, artifacts and continuity; independent Zakia, Anam and denied-PDF regression evidence before release.',capture:['candidate SHA and immutable deployment','served model per turn','physical speech end / VAD end / Sol dispatch / Sol result / native PCM / scheduled and actually heard audio','turn and cancellation outcomes','GPU motion frames, playback duration, freeze and underrun counters, lip-sync measurement and audio/video recording','token ledger including cached/write usage and cancelled/unreported calls, GPU billing allocation and independent Gemini billing confirmation','blind human review of pronunciation, voice fidelity and emotional coherence'],targets:{normalLatencyP50Ms:2000,normalLatencyP95Ms:3000,motionFps:25,unauthorizedPlayed:0,lostUnexplainedTurns:0}},limits:['No real Sol, GPU, human pronunciation, real cost or SEEK 90/90 certification from this laboratory.','Inworld normative controls alone cannot prove discrimination of a deliberately misplaced stress.','Local VAD watchdog is signal liveness, not speech recognition; during active playback it is disabled to exclude echo.']}
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))
if(!gate.passEligible)process.exitCode=1
