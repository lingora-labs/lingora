// LINGORA 7.5 P1-A — speak one segment of text the Tutor ALREADY wrote and the student sees.
// No model decides anything here: the text is spoken as given, streamed back while it is synthesized,
// with the voice of the active mentor. The serving speech model travels in X-Lingora-Speech-Model.
// Errors carry a code only: no provider text, model id or configuration reaches the student.
import { NextRequest, NextResponse } from 'next/server'
import { synthesizeSpeech, SPEECH_TEXT_LIMIT } from '../tools/voice'
import { voiceFor } from '../core/artifact-side-effect'
import { ECO2_BRANCH, ecoPreview, ecoSession } from '../mentors/eco-cache'

export async function POST(req: NextRequest): Promise<Response> {
  let body: { text?: unknown; mentor?: unknown; sessionId?: unknown; eco2VoiceToken?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'speech_bad_request' }, { status: 400 }) }
  const text = typeof body.text === 'string' ? body.text : ''
  if (!text.trim() || text.length > SPEECH_TEXT_LIMIT) return NextResponse.json({ error: text.trim() ? 'speech_too_long' : 'speech_empty' }, { status: 400 })
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: 'speech_unavailable' }, { status: 503 })
  const t0 = Date.now()
  if(body.eco2VoiceToken!==undefined){
    if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!==ECO2_BRANCH||
      process.env.LINGORA_ECO2_ENABLED!=='1'||String(body.mentor??'').toLowerCase()!=='sarah')
      return NextResponse.json({error:'eco2_voice_unavailable'},{status:503})
    const {validEco2VoiceToken}=await import('../tools/eco2-luciernaga')
    if(!validEco2VoiceToken(body.eco2VoiceToken,process.env.ECO2_SESSION_SECRET||''))
      return NextResponse.json({error:'eco2_voice_unauthorized'},{status:401})
    const {synthesizeEco2Voice,ECO2_TTS_MODEL,ECO2_TTS_VOICE}=await import('../tools/eco2-inworld')
    try{
      const out=await synthesizeEco2Voice(text,req.signal)
      console.info('[eco2-voice]',JSON.stringify({voice:ECO2_TTS_VOICE,model:ECO2_TTS_MODEL,elapsedMs:Date.now()-t0,characters:out.billedChars,costUSD:out.costUSD}))
      return new Response(new Uint8Array(out.audio),{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store','X-Lingora-Speech-Model':ECO2_TTS_MODEL,'X-Lingora-Speech-Voice':ECO2_TTS_VOICE}})
    }catch(e){
      console.warn('[eco2-voice]',JSON.stringify({voice:ECO2_TTS_VOICE,error:e instanceof Error?e.message:'voice_failed'}))
      return NextResponse.json({error:'eco2_voice_unavailable'},{status:502})
    }
  }
  const out = await synthesizeSpeech(text, voiceFor(body.mentor))
  if (!out.ok) return NextResponse.json({ error: out.reason }, { status: out.reason === 'speech_unavailable' ? 502 : 400 })
  if(ecoPreview()) console.info('[eco-speech]',JSON.stringify({session:ecoSession(body.sessionId),model:out.model,characters:text.trim().length,providerStartMs:Date.now()-t0,costUSD:null,costStatus:'provider_audio_usage_not_reported'}))
  return new Response(out.body, {
    headers: {
      'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store',
      'X-Lingora-Speech-Model': out.model, 'X-Lingora-Speech-Start-Ms': String(Date.now() - t0),
      'Access-Control-Expose-Headers': 'X-Lingora-Speech-Model, X-Lingora-Speech-Start-Ms',
    },
  })
}
