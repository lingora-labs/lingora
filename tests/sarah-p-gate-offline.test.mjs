// Offline checks; no model, network, GPU or browser service.
import fs from 'node:fs';
async function checks(session,output){
  const passed=[];const ok=(v,n)=>{if(!v)throw Error(n);passed.push(n)};
  const focused=new Function(session.slice(session.indexOf('function needsFocusedCapture'),session.indexOf('function awaitTutorDeadline'))+'\nreturn needsFocusedCapture')();
  const t={id:'a'},f={word:'favorita',feature:'stress'},c={turnId:'a',complete:true,overflow:false,voiced:true,frames:[{}],ms:900},a={status:'inconclusive',source:'current'};
  for(const [n,e,...args] of [['short ASR mismatch',true,f,a,c,t,false],['current observation',false,f,{status:'observed',source:'current'},c,t,true],['no focus',false,null,a,c,t,true],['stale capture',false,f,a,{...c,turnId:'b'},t,true],['unfinished capture',false,f,a,{...c,complete:false},t,true],['silence',false,f,a,{...c,voiced:false},t,true],['unrelated long utterance',false,f,a,{...c,ms:5000},t,false],['long exact target',true,f,a,{...c,ms:5000},t,true],['overflow',false,f,a,{...c,overflow:true},t,true]])ok(focused(...args)===e,n);
  for(const [q,match,expected] of [['vale',false,false],['no entiendo',false,false],['¡Sí!',false,false],['gracias',false,false],['O',false,true],['favorita',true,true],['vale',true,true]])ok(focused(f,a,c,t,match,q)===expected,'conversation routing: '+q+' / '+match);
  let scheduled,delay,clears=0,listener;
  const signal={aborted:false,addEventListener(_,f){listener=f},removeEventListener(){listener=undefined}};
  const deadline=new Function('setTimeout','clearTimeout',session.slice(session.indexOf('function awaitTutorDeadline'),session.indexOf('function waitForTurn'))+'\nreturn awaitTutorDeadline')((f,d)=>{scheduled=f;delay=d;return 1},()=>{clears++});
  ok(await deadline(Promise.resolve('canonical'),signal)==='canonical'&&delay===8000&&clears===1,'normal completion clears timer');
  let finish;const pending=new Promise(r=>finish=r),timed=deadline(pending,signal).then(()=>false,e=>e.message==='tutor_deadline');scheduled();ok(await timed,'five-second timeout');finish('late');
  let late;const cancelled=deadline(new Promise(r=>late=r),signal).then(()=>false,e=>e.message==='tutor_aborted');listener();ok(await cancelled,'abort releases watchdog');late('late');
  let now=0;class MockImage{constructor(){this.complete=true;this.naturalWidth=144;this.naturalHeight=90}}
  const lib=new Function('Image','performance','requestAnimationFrame',output.replace('export class','class')+'\nreturn {GeminiGpuOutput,sarahIdlePose,sarahPoseMatches,SARAH_POSE}')(
    MockImage,{now:()=>now},()=>1);
  const {GeminiGpuOutput:C,SARAH_POSE}=lib;
  const paints=[],ctx={drawImage(...args){paints.push(args)},getImageData(x,y,w,h){const p=SARAH_POSE.find(p=>p[0]===x+(w-1)/2&&p[1]===y+(h-1)/2);return {data:Array.from({length:w*h},()=>p?[...p.slice(2),255]:[0,0,0,255]).flat()}}};
  const out=Object.assign(Object.create(C.prototype),{canvas:{width:512,height:512,getContext:()=>ctx},neutralImage:{width:512,height:512,close(){}},started:true,status(){},metrics:{},videoFailed:false,frozenMs:0});
  ok(out.showNeutral(1000)&&paints.length===1,'initial real neutral paint');out.showNeutral(1020);ok(paints.length===1,'idle rate bounded');
  out.showNeutral(1040);ok(paints.length===2&&out.metrics.neutralLocalFrames===1,'local idle motion paint');
  out.showNeutral(4780);ok(paints.length===4&&paints.at(-1)[2]===45,'closed-eye crop presented');
  ok(out.metrics.speechFrames===undefined&&out.metrics.frames===undefined,'local frames not counted as speech or GPU frames');
  ok(out.metrics.neutralLocalMaxGapMs===3740,'true delayed presentation reported');
  let fallbackPaints=0;
  const fallback=Object.assign(Object.create(C.prototype),{canvas:{width:512,height:512,getContext:()=>({drawImage(){fallbackPaints++},getImageData(){return{data:[0,0,0,255]}}})},neutralImage:{width:512,height:512},started:true,status(){},metrics:{},videoFailed:false,frozenMs:0});
  fallback.showNeutral(1000);fallback.showNeutral(1200);
  ok(fallbackPaints===1&&fallback.metrics.neutralHoldMs===200&&fallback.lastDraw===1000,'mismatched identity: static fallback, actual draw clock preserved');
  ok(lib.sarahIdlePose(3700).blink===0&&lib.sarahIdlePose(3800).blink===1&&lib.sarahIdlePose(3900).blink===-1,'blink schedule returns to neutral');
  const drawStart=output.indexOf('  draw=()=>{'),drawEnd=output.indexOf('\n  interrupt(',drawStart);
  const drawSrc=output.slice(drawStart,drawEnd).trim().replace(/^draw=\(\)=>\{/,'function draw(){');
  const draw=new Function('performance','requestAnimationFrame',drawSrc+'\nreturn draw')({now:()=>now},()=>1);
  let closed=0;out.ctx={currentTime:10};out.frames=[{image:{width:512,height:512,close(){closed++}},at:10,speech:true}];out.sources=new Set([1]);out.neutralMode=true;out.next=11;out.speechAt=10;out.presentationTime=()=>10;out.closed=false;out.metrics.speechFrames=0;out.metrics.frames=0;now=4800;const before=paints.length;draw.call(out);
  ok(paints.length===before+1&&closed===1&&out.metrics.speechFrames===1&&!out.neutralShown,'speech preempts idle without duplicate overlay');
  return passed;
}
const result=await checks(fs.readFileSync(new URL('../app/beta/voice/gemini-sarah-session.js',import.meta.url),'utf8'),fs.readFileSync(new URL('../app/beta/voice/gemini-gpu-output.js',import.meta.url),'utf8'));
console.log(JSON.stringify({passed:result.length,checks:result}));
