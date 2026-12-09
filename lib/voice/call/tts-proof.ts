// LAB ONLY. Fixed synthetic controls, using the existing authorized free Google project.
// No learner text, no tool declarations, no conversational generation, no GPU.
export const TTS_PROOF_MODEL='gemini-3.8-flash-lite-tts'
const texts=['Soy de Marruecos.','Repite favorita. Mi música favorita es el rap.','La física cuántica estudia la materia y la energía.']
export async function probeTts(key:string,index:number){
  const text=texts[index]
  if(!text)return {ok:false,error:'invalid_fixture'}
  const started=performance.now()
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),18000)
  let firstAudioMs:number|null=null,bytes=0,nonAudioDeltas=0,events=0,completed=false,usage:Record<string,number>={}
  const chunks:Buffer[]=[]
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model:TTS_PROOF_MODEL,input:[{type:'user_input',content:[{type:'text',text,annotations:[{type:'speech_metadata',style:'warm, natural, clear conversational Spanish'}]}]}],response_format:{type:'audio',mime_type:'audio/l16',sample_rate:24000},generation_config:{speech_config:[{voice:'Aoede'}]},stream:true,store:false}),cache:'no-store',signal:ctrl.signal})
    if(!response.ok||!response.body)return {ok:false,error:'tts_provider_rejected',providerStatus:response.status}
    const reader=response.body.getReader(),decoder=new TextDecoder()
    let pending=''
    function eventLine(line:string){
      if(!line.startsWith('data:'))return
      const data=line.slice(5).trim()
      if(!data||data==='[DONE]')return
      const e=JSON.parse(data)
      events++
      if(events>1024)throw Error('event_limit')
      if(e.event_type==='error'||e.event_type==='interaction.error')throw Error('tts_stream_error')
      if(e.event_type==='step.delta'){
        const d=e.delta
        if(d?.type==='audio'&&typeof d.data==='string'){
          const b=Buffer.from(d.data,'base64')
          if(!b.length||b.length%2||b.length+bytes>48000*15)throw Error('invalid_pcm')
          firstAudioMs??=Math.round(performance.now()-started)
          chunks.push(b);bytes+=b.length
        }else if(d?.type==='text'||d?.type==='function_call'||d?.type==='thought')nonAudioDeltas++
      }
      if(e.event_type==='interaction.completed'||e.event_type==='interaction.complete'){completed=true}
      const u=e.interaction?.usage??e.usage
      if(u&&typeof u==='object')for(const k of ['total_input_tokens','total_output_tokens','total_tokens','total_thought_tokens','input_tokens','output_tokens','thought_tokens'])if(Number.isSafeInteger(u[k])&&u[k]>=0)usage[k]=u[k]
    }
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      pending+=decoder.decode(value,{stream:true})
      if(pending.length>2500000)throw Error('sse_limit')
      let end:number
      while((end=pending.indexOf('\n'))>=0){eventLine(pending.slice(0,end));pending=pending.slice(end+1)}
    }
    pending+=decoder.decode();if(pending.trim())eventLine(pending)
    const ms=Math.round(performance.now()-started)
    if(!bytes||!completed)return {ok:false,error:!bytes?'no_audio':'completion_unverified',firstAudioMs,ms,events,nonAudioDeltas,usage}
    return {ok:true,model:TTS_PROOF_MODEL,index,pcm:Buffer.concat(chunks).toString('base64'),rate:24000,bytes,audioMs:Math.round(bytes/48),firstAudioMs,ms,events,nonAudioDeltas,usage,completed}
  }catch{return {ok:false,error:ctrl.signal.aborted?'tts_timeout':'tts_stream_invalid',firstAudioMs,bytes,events,nonAudioDeltas,usage}}finally{clearTimeout(timer);ctrl.abort()}
}
