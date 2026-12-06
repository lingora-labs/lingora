import {parseEcoDiagnostic} from '../../../beta/voice/eco-diagnostics'
export const runtime='nodejs'
export async function POST(request:Request){
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='ae/7-7-sol-6-1-evaluation-eco-01')return new Response(null,{status:404})
  const origin=request.headers.get('origin')
  if(origin&&origin!==new URL(request.url).origin)return new Response(null,{status:403})
  try{
    const raw=await request.text()
    if(raw.length>512)return new Response(null,{status:413})
    const data=parseEcoDiagnostic(JSON.parse(raw))
    if(!data)return new Response(null,{status:400})
    console.info('[eco-visual-diagnostic]',JSON.stringify(data))
    return new Response(null,{status:204})
  }catch{return new Response(null,{status:400})}
}
