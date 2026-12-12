import assert from 'node:assert/strict'
import fs from 'node:fs'
import {load} from '../../tests/_ts-loader.mjs'
const {POST,CLAIM,RESERVE,COUNT,CAP}=load('tools/p0a/od-sol-generation.ts')
const raw=fs.readFileSync(process.argv[2],'utf8'),revision='a'.repeat(40),pin='offline-pin-not-a-secret',token='offline-job-token-not-a-secret'
const scope={revision,notBefore:new Date(Date.now()-1000).toISOString(),expires:new Date(Date.now()+1790000).toISOString()}
const req=(payload=raw,secret=pin)=>new Request('https://preview.example/api/call/od-sol-real',{method:'POST',headers:{'content-type':'application/json','x-lingora-pin':secret,'x-od-claim-token':token},body:payload})
let claimed=false,gens=0,locks=0,failLock=false,failFirst=false,over=false,ambiguous=false
const reset=()=>{Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'ae/7-7-sol-6-1-evaluation-gemini-native-lab',VERCEL_GIT_COMMIT_SHA:revision,LINGORA_OD_GEN_SCOPE:JSON.stringify(scope),LINGORA_LIVE_TRIAL_PIN:pin,OPENAI_API_KEY:'offline-only'});claimed=false;gens=0;locks=0;failLock=false;failFirst=false;over=false;ambiguous=false}
globalThis.fetch=async(url,o)=>{
 assert.equal(o.redirect,'error')
 if(url==='https://api.github.com/repos/lingora-labs/lingora/git/refs'){locks++;assert.deepEqual(JSON.parse(o.body),{ref:CLAIM,sha:revision});if(failLock||claimed)return Response.json({}, {status:422});claimed=true;if(ambiguous)throw Error('ambiguous');return Response.json({ref:CLAIM,object:{sha:revision}},{status:201})}
 assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(o.body,raw);assert.equal(claimed,true);gens++
 if(failFirst)return Response.json({}, {status:429})
 const response={model:'gpt-6.1-sol',status:'completed',service_tier:'default',usage:{input_tokens:over?COUNT+1:COUNT,output_tokens:100,input_tokens_details:{cached_tokens:gens===1?0:4096},output_tokens_details:{reasoning_tokens:20}},output:[]}
 const events=[{type:'response.output_text.delta',delta:'Hola. '},{type:'response.output_text.delta',delta:'¿Cómo estás?'},{type:'response.completed',response}]
 return new Response(events.map(x=>'data: '+JSON.stringify(x)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
}
let n=0
const check=async(name,fn)=>{reset();await fn();n++;console.log('OD_GEN_PASS '+name)}
await check('default disabled',async()=>{delete process.env.LINGORA_OD_GEN_SCOPE;assert.equal((await POST(req())).status,404);assert.equal(locks,0)})
await check('production and wrong SHA rejected',async()=>{process.env.VERCEL_ENV='production';assert.equal((await POST(req())).status,404);reset();process.env.VERCEL_GIT_COMMIT_SHA='b'.repeat(40);assert.equal((await POST(req())).status,404);assert.equal(locks,0)})
await check('PIN and fixed payload required',async()=>{assert.equal((await POST(req(raw,'bad'))).status,401);assert.equal((await POST(req(raw+' '))).status,403);assert.equal(locks,0)})
await check('durable conflict stops before spend',async()=>{failLock=true;assert.equal((await POST(req())).status,409);assert.equal(gens,0)})
await check('ambiguous claim never authorizes generation',async()=>{ambiguous=true;assert.equal((await POST(req())).status,409);assert.equal(gens,0);assert.equal(claimed,true)})
await check('two sequential generations with exact body and timestamps',async()=>{const j=await (await POST(req())).json();assert.equal(j.status,'MEASURED');assert.equal(j.generations,2);assert.equal(j.reservedMicro,91530);assert.equal(RESERVE,45765);assert.equal(CAP,2048);for(const r of j.rows){assert.ok(r.firstVisibleTextMs!==null&&r.firstSentenceMs!==null&&r.completeMs>=r.firstVisibleTextMs);assert.equal(r.inputTokens,5057)}assert.equal(gens,2);assert.equal((await POST(req())).status,409);assert.equal(gens,2)})
await check('concurrent server requests cannot spend twice',async()=>{const rs=await Promise.all([POST(req()),POST(req())]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);assert.equal(gens,2);assert.equal(locks,2)})
await check('provider rejection no retry or second generation',async()=>{failFirst=true;const j=await (await POST(req())).json();assert.equal(j.status,'INCONCLUSIVE');assert.equal(j.generations,1);assert.equal(gens,1)})
await check('usage discrepancy blocks second generation',async()=>{over=true;const j=await (await POST(req())).json();assert.equal(j.rows[0].status,'USAGE_OUTSIDE_RESERVATION');assert.equal(gens,1)})
console.log('OD_GEN_OFFLINE '+JSON.stringify({passed:n,actualProviderCalls:0,reserveMicro:2*RESERVE,oneGenerationMaxInput:15904,twoGenerationMaxInput:5904}))
