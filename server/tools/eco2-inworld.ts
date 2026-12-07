// ECO2: a dedicated TTS instrument. No GPT-Live session and no fallback voice.
export const ECO2_TTS_MODEL='inworld-tts-2-flash'
export const ECO2_TTS_VOICE='Fernanda'
export async function synthesizeEco2Voice(text:string,signal?:AbortSignal,fetcher:typeof fetch=fetch,key=process.env.INWORLD_API_KEY){
  if(!key?.trim())throw Error('inworld_not_configured')
  if(!text.trim()||text.length>1500)throw Error('inworld_invalid_text')
  const res=await fetcher('https://api.inworld.ai/tts/v1/voice',{
    method:'POST',headers:{Authorization:'Basic '+key.trim(),'Content-Type':'application/json'},
    body:JSON.stringify({text,voiceId:ECO2_TTS_VOICE,modelId:ECO2_TTS_MODEL,audioConfig:{audioEncoding:'MP3'}}),
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)
  })
  if(!res.ok)throw Error('inworld_http_'+res.status)
  const data=await res.json() as {audioContent?:string;usage?:{processedCharactersCount?:number;modelId?:string}}
  if(typeof data.audioContent!=='string'||!data.audioContent)throw Error('inworld_empty_audio')
  if(data.usage?.modelId&&data.usage.modelId!==ECO2_TTS_MODEL)throw Error('inworld_model_mismatch')
  const audio=Buffer.from(data.audioContent,'base64')
  if(audio.length<4||audio.length>5000000)throw Error('inworld_invalid_audio')
  const chars=data.usage?.processedCharactersCount
  const billedChars=typeof chars==='number'&&Number.isSafeInteger(chars)&&chars>=0?chars:null
  return {audio,billedChars,costUSD:billedChars===null?null:billedChars*15/1000000}
}
