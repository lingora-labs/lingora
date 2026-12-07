// LAB branch only. Normal entry adapter remains the execution authority.
import {NextRequest} from 'next/server'
import {createHash,timingSafeEqual} from 'node:crypto'
import {POST as chat,OPTIONS} from '../../../server/api/chat-entry'
import {labContext,labPreview,LAB_BRANCH} from '../../../server/mentors/eco-lab-context'
export {OPTIONS}
export const runtime='nodejs'
export const maxDuration=300
const digest=Buffer.from('5792fd573ec5b0691be31e2dc61dc6ad2eba6bc8db0938fe02087fb4ee8701bd','hex')
export async function POST(req:NextRequest){
  if(!labPreview())return new Response(null,{status:404})
  const key=req.headers.get('x-eco-lab-key')??''
  if(key.length!==64||!timingSafeEqual(createHash('sha256').update(key).digest(),digest))return new Response(null,{status:404})
  const variant=req.headers.get('x-eco-lab-arm')
  if(variant!=='A'&&variant!=='B'&&variant!=='C')return new Response(null,{status:400})
  if(['AWS_REGION','S3_BUCKET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'].every(k=>!!process.env[k]))return new Response('Storage not isolated',{status:503})
  const body=await req.clone().json().catch(()=>null)
  if(!body||typeof body.message!=='string'||body.message.length>8000||!/^ecoabc-[a-z0-9-]{1,80}$/.test(body.state?.sessionId??'')||body.audioDataUrl||body.callTurn||body.callSpeech||body.clientSpeech||body.files?.length||body.uiAction&&body.uiAction!=='retry_delivery'&&body.uiAction!=='download_pdf')return new Response(null,{status:400})
  return labContext.run({variant},()=>chat(req))
}
