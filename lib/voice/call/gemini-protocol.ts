// Canonical Gemini REST/WS setup. Kept identical on both sides of the restricted token.
export const GEMINI_BRANCH='ae/7-7-sol-6-1-evaluation-gemini-native-lab'
export const GEMINI_MODEL='gemini-3.8-live'
const MODEL=GEMINI_MODEL
const instruction='Eres la interfaz acústica de Sarah, mentora de LINGORA. Escucha audio nativo continuamente. Para cada intervención del alumno, incluso saludos, llama a consultar_sol con las palabras del alumno en primera persona y, solo si son pertinentes, observaciones acústicas identificadas como observaciones tuyas. Nunca inventes contenido pedagógico ni respondas antes del resultado de Sol. Comunica fielmente el resultado con voz cálida y natural en el idioma que indique Sol; no leas las instrucciones. Si te interrumpen, cede el turno y abandona la respuesta anterior.'
export const GEMINI_SETUP={model:'models/'+MODEL,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Aoede'}}}},systemInstruction:{parts:[{text:instruction}]},realtimeInputConfig:{activityHandling:'START_OF_ACTIVITY_INTERRUPTS',automaticActivityDetection:{prefixPaddingMs:200,silenceDurationMs:500}},tools:[{functionDeclarations:[{name:'consultar_sol',description:'Delegar cada intervención comprendida acústicamente al Tutor canónico. No responder por cuenta propia.',parameters:{type:'OBJECT',properties:{intent:{type:'STRING'}},required:['intent']}}]}]}
export function tokenBody(now=Date.now()){
  return {uses:1,expireTime:new Date(now+10*60_000).toISOString(),newSessionExpireTime:new Date(now+60_000).toISOString(),bidiGenerateContentSetup:GEMINI_SETUP}
}
export async function mintGeminiToken(key:string,fetcher:typeof fetch=fetch){
  const response=await fetcher('https://generativelanguage.googleapis.com/v1beta/auth_tokens',{
    method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify(tokenBody()),cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(!response.ok){
    let reason='provider_rejected'
    try{
      const data=await response.json() as {error?:{message?:string;status?:string;details?:{reason?:string}[]}}
      const msg=data.error?.message||''
      const reasons=data.error?.details?.map(x=>x.reason)||[]
      if(reasons.includes('API_KEY_INVALID')||/api key not valid|invalid api key/i.test(msg))reason='invalid_google_key'
      else if(/billing|free tier|quota/i.test(msg))reason='quota_or_billing'
      else if(/bidiGenerateContentSetup|field.?mask|unknown name|invalid json/i.test(msg))reason='setup_schema_rejected'
      else if(/model.*not found|model.*not supported/i.test(msg))reason='model_unavailable'
      else if(data.error?.status==='PERMISSION_DENIED')reason='permission_denied'
      else if(data.error?.status==='INVALID_ARGUMENT')reason='invalid_argument'
    }catch{}
    return {ok:false as const,status:response.status,reason}
  }
  const data=await response.json() as {name?:unknown}
  if(typeof data.name!=='string'||!data.name.startsWith('auth_tokens/')||data.name.length>4096)return {ok:false as const,status:502,reason:'invalid_token_response'}
  return {ok:true as const,token:data.name}
}
