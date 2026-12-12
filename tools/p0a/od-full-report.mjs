import fs from 'node:fs'
const root='od-full',file=root+'/full_real/log.json'
if(!fs.existsSync(file)){console.log('OD_FULL '+JSON.stringify({status:'NO_LOG'}));process.exit(1)}
const j=JSON.parse(fs.readFileSync(file)),rows=[]
for(const [i,fixture] of [1,2,6].entries()){
 const a=j.timeline.find(e=>e.ev==='student_start'&&e.utterance===fixture),b=a&&j.timeline.find(e=>e.ev==='student_start'&&e.t>a.t),es=j.timeline.filter(e=>a&&e.t>=a.t&&(!b||e.t<b.t)),sol=j.sol[i],end=es.find(e=>e.ev==='student_voiced_end'),close=es.find(e=>e.ev==='voice_activity'&&e.type==='ACTIVITY_END'&&e.source==='local'),pcm=es.find(e=>e.ev==='first_authorized_audio')
 if(!a&&!sol)continue
 rows.push({fixture,turn:i+1,provider:sol?.provider??null,toolNames:sol?.toolNames??[],canonicalChars:sol?.odCanonical?.length??null,delegateMs:sol?.endT!=null?sol.endT-sol.dispatchT:null,lastVoiceToPcmMs:end&&pcm?pcm.t-end.t:null,closeToPcmMs:close&&pcm?pcm.t-close.t:null,outcome:sol?.outcome??null})
}
const total=rows.reduce((s,r)=>s+(r.provider?.usageReserveMicro??0),0)
const report={verdict:j.verdict,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,rows,usageReserveMicro:total,maxReservedMicro:120000,counts:j.counts,checks:j.checks,scope:'real Gemini and canonical Sol engine, virtual renderer; synthetic fixtures only; no physical L2, no GPU or persistent product state'}
fs.writeFileSync(root+'/report.json',JSON.stringify(report,null,2)+'\n');console.log('OD_FULL '+JSON.stringify(report))
if(j.verdict!=='PASS'||rows.length!==3||rows.some(x=>x.outcome!=='resolved'||!Number.isFinite(x.lastVoiceToPcmMs))||total>120000)process.exitCode=1
