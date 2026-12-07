// Isolated, bounded FlashHead-Lite public-demo trial. No Anam credentials or learner microphone.
import {NextRequest,NextResponse} from 'next/server'
import {createHmac,timingSafeEqual} from 'node:crypto'
export const runtime='nodejs'
export const maxDuration=90
const ROOT='https://soul-ailab-soulx-flashhead.hf.space'
const API='/gradio_api/call/run_inference_streaming'
const BRANCH='ae/7-7-sol-6-1-evaluation-flashhead-01'
const headers={'Cache-Control':'private, no-store'}
const hits=new Map<string,number[]>()
function enabled(){return process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF===BRANCH&&Boolean(process.env.LINGORA_FLASHHEAD_REFERENCE)&&Boolean(process.env.LINGORA_LIVE_TRIAL_PIN)}
function equal(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&x.length>0&&timingSafeEqual(x,y)}
function originOk(req:NextRequest){try{return req.headers.get('sec-fetch-site')!=='cross-site'&&new URL(req.headers.get('origin')||'').host===(req.headers.get('x-forwarded-host')||req.headers.get('host'))}catch{return false}}
function validPath(p:string){return /^\/gradio_api\/stream\/[a-f0-9-]{32,36}\/\d{1,20}\/20\/(?:playlist\.m3u8|[a-f0-9-]{36}\.ts)$/.test(p)}
function directory(p:string){return p.slice(0,p.lastIndexOf('/')+1)}
function sign(p:string,exp:string){return createHmac('sha256',process.env.LINGORA_LIVE_TRIAL_PIN||'').update(directory(p)+'|'+exp).digest('base64url')}
function url(p:string,exp:string){return '/api/call/flashhead?p='+encodeURIComponent(p)+'&exp='+exp+'&sig='+sign(p,exp)}
function parseWav(s:unknown):Buffer|null{
 if(typeof s!=='string'||s.length>800000||!/^[A-Za-z0-9+/=]+$/.test(s))return null
 const b=Buffer.from(s,'base64')
 if(b.length<44+24000/2||b.length>44+24000*2*12||b.subarray(0,4).toString()!=='RIFF'||b.subarray(8,16).toString()!=='WAVEfmt '||b.subarray(36,40).toString()!=='data'||b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==1||b.readUInt32LE(24)!==24000||b.readUInt16LE(34)!==16||b.readUInt32LE(40)!==b.length-44)return null
 return b
}
function limited(req:NextRequest){const now=Date.now(),ip=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim();for(const [k,v] of hits)if(v.every(t=>now-t>3600000))hits.delete(k);const a=(hits.get(ip)||[]).filter(t=>now-t<3600000);if(a.length>=16)return true;a.push(now);hits.set(ip,a);return false}
export async function POST(req:NextRequest){
 if(!enabled())return NextResponse.json({error:'disabled'},{status:404,headers})
 if(!originOk(req))return NextResponse.json({error:'forbidden'},{status:403,headers})
 let b:{accessCode?:unknown;consent?:unknown;wav?:unknown}
 try{const raw=await req.text();if(raw.length>820000)throw Error();b=JSON.parse(raw)}catch{return NextResponse.json({error:'bad_request'},{status:400,headers})}
 if(b.consent!==true||typeof b.accessCode!=='string'||!equal(b.accessCode,process.env.LINGORA_LIVE_TRIAL_PIN||''))return NextResponse.json({error:'forbidden'},{status:403,headers})
 const wav=parseWav(b.wav);if(!wav)return NextResponse.json({error:'invalid_tutor_audio'},{status:400,headers})
 if(limited(req))return NextResponse.json({error:'free_trial_limit'},{status:429,headers})
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),70000),started=Date.now()
 const abort=()=>ac.abort();req.signal.addEventListener('abort',abort,{once:true})
 const enc=new TextEncoder()
 const out=new ReadableStream<Uint8Array>({
 async start(controller){
  const emit=(x:unknown)=>{try{controller.enqueue(enc.encode(JSON.stringify(x)+'\n'))}catch{ac.abort()}}
  let announced=false,done=false,reason='render_failed'
  try{
   const reference=Buffer.from(process.env.LINGORA_FLASHHEAD_REFERENCE||'','base64')
   if(reference.length<1000||reference.length>300000)throw Error('reference_invalid')
   const form=new FormData()
   form.append('files',new Blob([new Uint8Array(reference)],{type:'image/webp'}),'sarah.webp')
   form.append('files',new Blob([new Uint8Array(wav)],{type:'audio/wav'}),'tutor.wav')
   const up=await fetch(ROOT+'/gradio_api/upload',{method:'POST',body:form,signal:ac.signal,cache:'no-store'})
   if(!up.ok)throw Error('upload_'+up.status)
   const paths:unknown=await up.json()
   if(!Array.isArray(paths)||paths.length!==2||!paths.every(p=>typeof p==='string'&&p.startsWith('/tmp/gradio/')))throw Error('upload_invalid')
   const file=(path:string)=>({path,meta:{_type:'gradio.FileData'}})
   const q=await fetch(ROOT+API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({data:['models/SoulX-FlashHead-1_3B','models/wav2vec2-base-960h','lite',file(paths[0]),file(paths[1]),9999,false]}),signal:ac.signal,cache:'no-store'})
   if(!q.ok)throw Error('queue_'+q.status)
   const {event_id:id}=await q.json() as {event_id?:string}
   if(!id||!/^\w{32}$/.test(id))throw Error('queue_invalid')
   const r=await fetch(ROOT+API+'/'+id,{signal:ac.signal,cache:'no-store'})
   if(!r.ok||!r.body)throw Error('stream_'+r.status)
   const reader=r.body.getReader(),dec=new TextDecoder();let buffer=''
   while(!done){
    const n=await reader.read();if(n.done)break
    buffer+=dec.decode(n.value,{stream:true}).replace(/\r\n/g,'\n')
    if(buffer.length>100000)throw Error('stream_invalid')
    let i:number
    while((i=buffer.indexOf('\n\n'))>=0){
     const frame=buffer.slice(0,i);buffer=buffer.slice(i+2)
     const kind=frame.match(/^event:\s*(\w+)/m)?.[1]
     const data=frame.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim()).join('\n')
     if(kind==='error')throw Error(/quota|rate limit|exhausted|too many|429/i.test(data)?'provider_quota':'provider_error')
     if((kind==='generating'||kind==='complete')&&data){
      const output=JSON.parse(data)
      const v=output?.[0]?.video?.url
      if(typeof v==='string'&&!announced){
       const u=new URL(v)
       if(u.origin!==ROOT||!validPath(u.pathname)||!u.pathname.endsWith('playlist.m3u8'))throw Error('video_invalid')
       announced=true;const exp=String(Math.floor(Date.now()/1000)+240)
       emit({type:'video',src:url(u.pathname,exp),firstMs:Date.now()-started})
      }
      if(kind==='complete'){done=true;break}
     }
    }
   }
   if(!announced||!done)throw Error('incomplete_video')
   emit({type:'done',elapsedMs:Date.now()-started})
   console.info('[flashhead-trial]',JSON.stringify({success:true,elapsedMs:Date.now()-started,audioMs:Math.round((wav.length-44)/48)}))
  }catch(e){reason=e instanceof Error?e.message:'render_failed';console.warn('[flashhead-trial]',JSON.stringify({success:false,reason:reason.slice(0,70),elapsedMs:Date.now()-started}));emit({type:'error',quota:/quota|_429/.test(reason),error:'El motor gratuito no pudo completar el vídeo.'})}
  finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);try{controller.close()}catch{}}
 },
 cancel(){ac.abort();clearTimeout(timer)}
 })
 return new Response(out,{headers:{...headers,'Content-Type':'application/x-ndjson','X-Content-Type-Options':'nosniff'}})
}
export async function GET(req:NextRequest){
 if(!enabled())return new Response(null,{status:404,headers})
 const p=req.nextUrl.searchParams.get('p')||'',exp=req.nextUrl.searchParams.get('exp')||'',sig=req.nextUrl.searchParams.get('sig')||''
 const n=Number(exp),now=Math.floor(Date.now()/1000)
 if(!validPath(p)||!Number.isInteger(n)||n<now||n>now+245||!equal(sig,sign(p,exp)))return new Response(null,{status:403,headers})
 try{
  const r=await fetch(ROOT+p,{signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'error'})
  if(!r.ok){console.warn('[flashhead-media]',JSON.stringify({kind:p.endsWith('.ts')?'segment':'playlist',status:r.status}));return new Response(null,{status:502,headers})}
  if(p.endsWith('.ts'))return new Response(r.body,{headers:{...headers,'Content-Type':'video/mp2t'}})
  const list=await r.text();if(list.length>30000||!list.startsWith('#EXTM3U'))throw Error()
  const rewritten=list.split(/\r?\n/).map(line=>{
   if(!line||line.startsWith('#')){if(/URI\s*=/.test(line))throw Error();return line}
   if(!/^[a-f0-9-]{36}\.ts$/.test(line))throw Error()
   return url(directory(p)+line,exp)
  }).join('\n')
  const complete=rewritten.includes('#EXT-X-ENDLIST')
  const manifest=complete?rewritten.replace('#EXT-X-PLAYLIST-TYPE:EVENT','#EXT-X-PLAYLIST-TYPE:VOD').replace(/#EXT-X-DISCONTINUITY\r?\n(?=#EXT-X-ENDLIST)/,''):rewritten
  console.info('[flashhead-media]',JSON.stringify({kind:'playlist',complete,segments:manifest.split('\n').filter(l=>l.startsWith('/api/call/flashhead?')).length}))
  return new Response(manifest,{headers:{...headers,'Content-Type':'application/vnd.apple.mpegurl'}})
 }catch{console.warn('[flashhead-media]',JSON.stringify({kind:p.endsWith('.ts')?'segment':'playlist',error:'fetch_or_manifest'}));return new Response(null,{status:502,headers})}
}
