import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {load} from '../../tests/_ts-loader.mjs'
const {POST}=load('tools/p0a/od-count-route.ts')
const {projectCountBody}=load('tools/p0a/od-count-projection.ts')
const raw=fs.readFileSync(process.argv[2],'utf8'),body=JSON.parse(raw)
const hash=s=>createHash('sha256').update(s).digest('hex')
const count=JSON.stringify(projectCountBody(body))
const revision='a'.repeat(40),pin='offline-synthetic-pin-only'
const scope={revision,requestSHA:hash(raw),countSHA:hash(count),notBefore:new Date(Date.now()-1000).toISOString(),expires:new Date(Date.now()+1790000).toISOString()}
const env=()=>{Object.assign(process.env,{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'ae/7-7-sol-6-1-evaluation-gemini-native-lab',VERCEL_GIT_COMMIT_SHA:revision,LINGORA_OD_COUNT_SCOPE:JSON.stringify(scope),LINGORA_LIVE_TRIAL_PIN:pin,OPENAI_API_KEY:'offline-fake-key'})}
const req=(payload=raw,secret=pin,headers={})=>new Request('https://preview.example/api/call/od-sol-count',{method:'POST',headers:{'content-type':'application/json','x-lingora-pin':secret,...headers},body:payload})
let requests=[],mock=()=>Response.json({object:'response.input_tokens',input_tokens:5700})
globalThis.fetch=async(url,opts)=>{requests.push({url,opts});assert.equal(url,'https://api.openai.com/v1/responses/input_tokens');assert.equal(opts.method,'POST');assert.equal(opts.body,count);assert.equal(opts.redirect,'error');return mock()}
let n=0
const check=async(name,fn)=>{env();requests=[];mock=()=>Response.json({object:'response.input_tokens',input_tokens:5700});await fn();n++;console.log('OD_COUNT_PASS '+name)}
await check('disabled by default',async()=>{delete process.env.LINGORA_OD_COUNT_SCOPE;assert.equal((await POST(req())).status,404);assert.equal(requests.length,0)})
await check('production and wrong branch refused',async()=>{process.env.VERCEL_ENV='production';assert.equal((await POST(req())).status,404);env();process.env.VERCEL_GIT_COMMIT_REF='main';assert.equal((await POST(req())).status,404);assert.equal(requests.length,0)})
await check('exact revision required',async()=>{process.env.VERCEL_GIT_COMMIT_SHA='b'.repeat(40);assert.equal((await POST(req())).status,404);assert.equal(requests.length,0)})
await check('expiry and maximum window enforced',async()=>{for(const s of [{...scope,notBefore:'2026-01-01T00:00:00Z',expires:'2026-01-01T00:30:00Z'},{...scope,expires:new Date(Date.now()+3600000).toISOString()}]){process.env.LINGORA_OD_COUNT_SCOPE=JSON.stringify(s);assert.equal((await POST(req())).status,404)}assert.equal(requests.length,0)})
await check('PIN and origin required as appropriate',async()=>{assert.equal((await POST(req(raw,'wrong'))).status,401);assert.equal((await POST(req(raw,pin,{origin:'https://evil.example'}))).status,403);assert.equal(requests.length,0)})
await check('changed byte, extra field, wrong projection hash refused',async()=>{assert.equal((await POST(req(raw+' '))).status,403);assert.equal((await POST(req(JSON.stringify({...body,model:'other'})))).status,403);process.env.LINGORA_OD_COUNT_SCOPE=JSON.stringify({...scope,countSHA:'0'.repeat(64)});assert.equal((await POST(req())).status,403);assert.equal(requests.length,0)})
await check('bounded body and content type',async()=>{assert.equal((await POST(req('x'.repeat(65537)))).status,400);assert.equal((await POST(req(raw,pin,{'content-type':'text/plain'}))).status,415);assert.equal(requests.length,0)})
await check('no configured key no call',async()=>{delete process.env.OPENAI_API_KEY;assert.equal((await POST(req())).status,503);assert.equal(requests.length,0)})
await check('exact projection sent to count only, conservative accumulated reserve',async()=>{const r=await POST(req()),j=await r.json();assert.equal(r.status,200);assert.equal(j.inputTokens,5700);assert.equal(j.requestSHA,scope.requestSHA);assert.equal(j.countSHA,scope.countSHA);assert.equal(j.twoGenerationReserveMicro,97960);assert.equal(j.withinProposedTwoGenerationBudget,true);assert.equal(requests.length,1);assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0')})
await check('two generation budget refuses favorable assumption',async()=>{mock=()=>Response.json({object:'response.input_tokens',input_tokens:6000});const j=await (await POST(req())).json();assert.equal(j.withinProposedTwoGenerationBudget,false);assert.equal(j.twoGenerationReserveMicro,100960)})
await check('provider rejection and invalid response are not exact counts',async()=>{mock=()=>Response.json({error:'private provider message'},{status:403});const r=await POST(req());assert.equal(r.status,502);assert.equal((await r.json()).providerStatus,403);mock=()=>Response.json({object:'wrong',input_tokens:1});assert.equal((await POST(req())).status,502)})
console.log('OD_COUNT_OFFLINE '+JSON.stringify({passed:n,requestSHA:scope.requestSHA,countSHA:scope.countSHA,actualProviderCalls:0,deployed:false}))
