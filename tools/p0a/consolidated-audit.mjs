#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
const [priorDir,newDir,out,candidate,buildResult]=process.argv.slice(2)
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const old=read(path.join(priorDir,'summary.json'))
const current=fs.existsSync(path.join(newDir,'summary.json'))?read(path.join(newDir,'summary.json')):null
const expected='4d2eead9fb748cba6e1001255ed2af6edcbb0232'
const changes=execFileSync('git',['diff','--name-only',expected,candidate],{encoding:'utf8'}).trim().split(/\n/).filter(Boolean)
const allowed=new Set(['tests/gemini-native-flow.test.mjs','tests/p1-02-structural-recovery.test.mjs'])
const priorRows=old.scenarios.filter(x=>x.scenario!=='pronunciation_focus')
const p0a=old.ref===expected&&old.certification?.p0a==='PASS'&&priorRows.length===10&&priorRows.every(x=>x.verdict==='PASS'&&x.playedUnauthorizedChunks===0)&&changes.length===2&&changes.every(x=>allowed.has(x))
const p0b=current?.ref===candidate&&current.scenarios?.length===1&&current.scenarios[0].scenario==='pronunciation_focus'&&current.scenarios[0].verdict==='PASS'
const normal=read(path.join(priorDir,'delegacion','log.json'))
const quantile=(a,q)=>{const x=a.filter(Number.isFinite).sort((a,b)=>a-b);if(!x.length)return null;const i=(x.length-1)*q,j=Math.floor(i);return Math.round(x[j]+(x[Math.ceil(i)]-x[j])*(i-j))}
const latency=key=>({n:normal.timings.filter(x=>Number.isFinite(x[key])).length,p50Ms:quantile(normal.timings.map(x=>x[key]),.5),p95Ms:quantile(normal.timings.map(x=>x[key]),.95)})
const p0bLog=fs.existsSync(path.join(newDir,'pronunciation_focus','log.json'))?read(path.join(newDir,'pronunciation_focus','log.json')):null
const report={candidate,productEquivalentTo:expected,changedFiles:changes,sourceRuns:{stability:48183831273},gates:{p0a:p0a?'PASS_LAB':'FAIL',p0b:p0b?'PASS_SYNTHETIC_SENSOR':current?.scenarios?.[0]?.verdict??'NOT_RUN',build:buildResult==='success'?'PASS':'FAIL',p0c:'REQUIRES_REAL_SOL_GPU',p1a:'REQUIRES_REAL_BILLING',p1b:'REQUIRES_REAL_AV_RECORDING',seek:'NOT_CERTIFIED'},readyForControlledGpuTest:Boolean(p0a&&p0b&&buildResult==='success'),latency:{scope:'normal delegation; 800 ms simulated Sol; no GPU; historical same product code; sample size 2',physicalStudentEndToFirstPCM:latency('studentEndToFirstAudioMs'),physicalStudentEndToTool:latency('studentEndToToolCallMs'),toolToSol:latency('toolCallToSolDispatchMs'),resultToPCM:latency('resultSentToFirstAudioMs'),spontaneousRecovery:old.certification?.naturalEvidence??null},usage:{scope:'Gemini last provider-reported snapshots, not invoice totals. Do not sum historical snapshots across reconnects. Sol and GPU were simulated.',normalSession:normal.usage,pronunciationLastByConnection:p0bLog?.usageByConnection??{}},realTest:{authorizationRequired:true,minimumSession:'One instrumented session, 20 ordinary completed turns plus paired human pronunciation, interruptions, recovery, language change, artifact and continuity checks; independent Zakia, Anam and denied-PDF regression evidence required before release.',capture:['candidate SHA and immutable deployment','served model per turn','monotonic physical speech end / VAD end / Sol dispatch / Sol result / native PCM / scheduled and actually heard audio','turn and cancellation outcomes','GPU motion frames, playback duration, freeze and underrun counters, lip-sync measurement and audio/video recording','token ledger including cached/write usage and cancelled/unreported calls, GPU billing allocation, independent Gemini billing confirmation','blind human review of pronunciation, voice fidelity and emotional coherence'],targets:{normalLatencyP50Ms:2000,normalLatencyP95Ms:3000,motionFps:25,unauthorizedPlayed:0,lostUnexplainedTurns:0},noClaims:'No real GPU, no live Sol, no human pronunciation, no billing or SEEK 90/90 certification from laboratory alone.'}}
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))
if(!report.readyForControlledGpuTest)process.exitCode=1
