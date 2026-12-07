import {NextRequest,NextResponse} from 'next/server'
import {createHmac,randomBytes} from 'node:crypto'
export const runtime='nodejs'
const headers={'Cache-Control':'private, no-store'}
const recent=new Map<string,number>()
export async function POST(req:NextRequest){
  const host=req.headers.get('x-forwarded-host')||req.headers.get('host')
  try{if(!host||new URL(req.headers.get('origin')||'').host!==host||req.headers.get('sec-fetch-site')==='cross-site')throw Error()}catch{return NextResponse.json({error:'forbidden'},{status:403,headers})}
  if(process.env.LINGORA_ECO2_ENABLED!=='1'||!process.env.ECO2_SESSION_SECRET||!process.env.ECO2_BACKEND_URL)return NextResponse.json({error:'unavailable'},{status:503,headers})
  if(!process.env.INWORLD_API_KEY?.trim())return NextResponse.json({error:'eco2_voice_not_configured'},{status:503,headers})
  let body:{consent?:boolean}
  try{body=await req.json()}catch{return NextResponse.json({error:'invalid_request'},{status:400,headers})}
  if(body.consent!==true)return NextResponse.json({error:'consent_required'},{status:400,headers})
  const now=Date.now(),ip=(req.headers.get('x-forwarded-for')||'local').split(',')[0].trim()
  for(const [key,at] of recent)if(now-at>10000)recent.delete(key)
  if(recent.has(ip))return NextResponse.json({error:'rate_limited'},{status:429,headers})
  recent.set(ip,now)
  try{
    const backend=new URL(process.env.ECO2_BACKEND_URL)
    if(backend.protocol!=='https:')throw Error('secure_backend_required')
    const status=await fetch(new URL('/health',backend),{cache:'no-store',signal:AbortSignal.timeout(8000)})
    if(!status.ok)throw Error('backend_unavailable')
    const health=await status.json() as {ready?:boolean;busy?:boolean}
    if(!health.ready||health.busy)return NextResponse.json({error:'busy'},{status:503,headers})
    const payload=Buffer.from(JSON.stringify({aud:'lingora-eco2',sid:randomBytes(16).toString('hex'),exp:Math.floor(Date.now()/1000)+120})).toString('base64url')
    const signature=createHmac('sha256',process.env.ECO2_SESSION_SECRET).update(payload).digest('base64url')
    backend.protocol='wss:';backend.pathname='/stream';backend.search='';backend.hash=''
    return NextResponse.json({url:backend.toString(),token:payload+'.'+signature,maxSeconds:600},{headers})
  }catch{return NextResponse.json({error:'unavailable'},{status:503,headers})}
}
