// Persistent neural renderer (FlashHead Lite or IMTalker) behind the same block protocol. No speech synthesis, ASR or new GPU.
import {createHmac,randomBytes} from 'node:crypto'
export const SARAH_GPU_ENGINES=['FlashHead Lite','IMTalker']
export async function openSarahGpu(env:NodeJS.ProcessEnv=process.env,fetcher:typeof fetch=fetch){
  if(!env.SARAH_GPU_URL||!env.SARAH_GPU_SESSION_SECRET||env.SARAH_GPU_SESSION_SECRET.length<32)throw Error('gpu_not_configured')
  const url=new URL(env.SARAH_GPU_URL)
  if(url.protocol!=='https:'||url.username||url.password)throw Error('gpu_transport_invalid')
  const response=await fetcher(new URL('/health',url),{cache:'no-store',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('gpu_health_'+response.status)
  const h=await response.json() as {ready?:boolean;busy?:boolean;engine?:string;fps?:number;blockSamples?:number}
  if(!h.ready||h.busy)throw Error(h.busy?'gpu_busy':'gpu_not_ready')
  if(!SARAH_GPU_ENGINES.includes(h.engine||'')||h.fps!==25||!Number.isSafeInteger(h.blockSamples)||h.blockSamples!<=0||h.blockSamples!>16000)throw Error('gpu_contract_mismatch')
  const payload=Buffer.from(JSON.stringify({aud:'lingora-eco2',sid:randomBytes(16).toString('hex'),exp:Math.floor(Date.now()/1000)+120})).toString('base64url')
  const token=payload+'.'+createHmac('sha256',env.SARAH_GPU_SESSION_SECRET).update(payload).digest('base64url')
  url.protocol='wss:';url.pathname='/stream';url.search='';url.hash=''
  return {url:url.toString(),token,engine:h.engine,fps:h.fps,samples:h.blockSamples}
}
