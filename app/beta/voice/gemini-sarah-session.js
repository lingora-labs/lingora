// Gemini native voice for the isolated Sarah preview. No separate ASR or TTS.
const MODEL='gemini-3.8-live';
const ENDPOINT='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
export function createGeminiSarahSession(notify){
let current=null,evidence=[],origin=performance.now();
function log(event,details={}){evidence.push({ms:Math.round(performance.now()-origin),event,...details})}
function status(message){notify({message})}
function send(r,msg){if(current===r&&r.ws?.readyState===WebSocket.OPEN){r.ws.send(JSON.stringify(msg));return true}return false}
function clearAudio(r){const n=r.sources.size;for(const s of r.sources){try{s.stop()}catch{}}r.sources.clear();r.next=r.ctx.currentTime;return n}
function cancel(r,ids=null){for(const [id,c] of r.calls){if(ids===null||ids.includes(id)){c.abort();r.calls.delete(id);log('sol_cancelled',{id})}}}
function finish(r,reason){if(current!==r)return;current=null;clearTimeout(r.connectTimer);cancel(r);if(r.ctx)clearAudio(r);r.ready=false;try{r.ws?.close()}catch{};try{r.worklet?.disconnect()}catch{};r.stream?.getTracks().forEach(t=>t.stop());if(r.ctx)void r.ctx.close().catch(()=>{});status(reason);notify({phase:'ended',message:reason,level:0,muted:false});log('session_end',{reason})}
function encode(samples,rate){
  // Integrate over each source interval: basic anti-aliasing for the 16kHz wire.
  const step=rate/16000,n=Math.floor(samples.length/step),bytes=new Uint8Array(n*2),v=new DataView(bytes.buffer);
  for(let i=0;i<n;i++){const lo=i*step,hi=(i+1)*step;let sum=0,weight=0;
    for(let j=Math.floor(lo);j<Math.ceil(hi)&&j<samples.length;j++){const w=Math.max(0,Math.min(j+1,hi)-Math.max(j,lo));sum+=samples[j]*w;weight+=w}
    const x=Math.max(-1,Math.min(1,sum/(weight||1)));v.setInt16(2*i,Math.round(x*(x<0?32768:32767)),true)
  }
  return btoa(String.fromCharCode(...bytes))
}
function play(r,data,mime){
  if(current!==r||r.interrupted)return;
  if(!r.approved){log('unapproved_audio_discarded');return}
  const raw=atob(data);if(raw.length%2||!raw.length)return;
  const rate=Number(/rate=(\d+)/.exec(mime||'')?.[1]||24000);
  if(!Number.isFinite(rate)||rate<8000||rate>48000)return;
  const b=r.ctx.createBuffer(1,raw.length/2,rate),out=b.getChannelData(0);
  for(let i=0;i<out.length;i++){let v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(v>=32768)v-=65536;out[i]=v/32768}
  const s=r.ctx.createBufferSource();s.buffer=b;s.connect(r.ctx.destination);
  const t=Math.max(r.next,r.ctx.currentTime+.025);
  if(r.sources.size===0)log('audio_playback_scheduled',{delayMs:Math.round((t-r.ctx.currentTime)*1000),solApproved:r.approved});
  s.start(t);r.next=t+b.duration;r.sources.add(s);notify({phase:'speaking',message:'Sarah está hablando · puedes interrumpir'});s.onended=()=>{r.sources.delete(s);if(current===r&&r.sources.size===0)notify({phase:'listening',message:'Te escucho…'})}
}
async function askSol(r,call){
  const id=call.id,name=call.name,q=call.args?.intent;
  if(typeof id!=='string'||name!=='consultar_sol'||typeof q!=='string'||!q.trim()||q.length>4000){log('invalid_tool_call');return}
  if(r.calls.has(id))return;
  const ctrl=new AbortController();r.calls.set(id,ctrl);r.approved=false;notify({phase:'thinking',message:'Sarah está pensando…'});log('sol_start',{id});
  try{
    const response=await fetch('/api/chat',{method:'POST',signal:ctrl.signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({message:q,state:r.state,conversationHistory:r.history,conversationId:r.sid,stream:true,callTurn:true,clientSpeech:true})});
    if(!response.ok||!response.headers.get('content-type')?.includes('text/event-stream'))throw Error('canonical_stream_unavailable_'+response.status);
    const reader=response.body.getReader(),dec=new TextDecoder();let buf='',answer='',done=null;
    for(;;){const item=await reader.read();if(item.done)break;buf+=dec.decode(item.value,{stream:true});const lines=buf.split('\n');buf=lines.pop()||'';
      for(const line of lines){if(!line.startsWith('data: '))continue;let obj;try{obj=JSON.parse(line.slice(6))}catch{continue}if(typeof obj.delta==='string')answer+=obj.delta;if(obj.done)done=obj}
    }
    if(current!==r||ctrl.signal.aborted||r.calls.get(id)!==ctrl)return;
    if(done?.servedModel!=='gpt-6.1-sol'||!answer.trim()||done.error||done.turnState==='failed')throw Error('sol_identity_or_completion_unverified');
    if(done.artifact||(Array.isArray(done.artifacts)&&done.artifacts.length))log('artifact_not_rendered_in_audio_lab');
    const delivered=send(r,{toolResponse:{functionResponses:[{id,name,response:{result:answer}}]}});
    if(!delivered)return;
    r.approved=true;r.state={...r.state,...done.state};r.history.push({role:'user',content:q},{role:'assistant',content:answer});log('sol_result',{id,model:done.servedModel,chars:answer.length})
  }catch(e){if(!ctrl.signal.aborted&&current===r){log('sol_failure',{id,error:e.message});finish(r,'Sol no entregó una respuesta verificada. Inténtalo nuevamente.')}}
  finally{if(r.calls.get(id)===ctrl)r.calls.delete(id)}
}
function handle(r,m){
  if(current!==r)return;
  if(m.error){log('provider_error',{code:m.error.code,status:m.error.status});finish(r,'Error de Gemini');return}
  if(m.setupComplete!==undefined){clearTimeout(r.connectTimer);r.ready=true;notify({phase:'listening',message:'Te escucho…'});log('setup_complete',{model:MODEL,mode:r.mode});return}
  if(m.toolCallCancellation){const ids=m.toolCallCancellation.ids||[];cancel(r,ids);r.approved=false;clearAudio(r);log('tool_cancellation',{ids})}
  const c=m.serverContent;
  if(c){
    if(c.interrupted){r.interrupted=true;const n=clearAudio(r);cancel(r);r.approved=false;notify({phase:'listening',message:'Te escucho…'});log('native_interruption',{clearedAudioSources:n})}
    if(!r.interrupted)for(const p of c.modelTurn?.parts||[]){if(p.inlineData?.data&&p.inlineData.mimeType?.startsWith('audio/pcm'))play(r,p.inlineData.data,p.inlineData.mimeType)}
    if(c.turnComplete){r.interrupted=false;r.approved=false;log('turn_complete')}
    if(c.waitingForInput)log('waiting_for_input');
    if(c.generationComplete)log('generation_complete');
  }
  if(m.toolCall){for(const fc of m.toolCall.functionCalls||[])void askSol(r,fc)}
  if(m.usageMetadata)log('usage',m.usageMetadata);
  if(m.goAway)log('provider_go_away',{timeLeft:m.goAway.timeLeft})
}

async function start(access){
  if(current)return;
  if(!access){notify({phase:'ended',message:'Acceso privado no disponible.'});return}
  evidence=[];origin=performance.now();
  const r={mode:'sol',ready:false,interrupted:false,approved:false,sources:new Set(),calls:new Map(),next:0,history:[],sid:crypto.randomUUID(),state:{activeMode:'interact',tutorPhase:'conversation',tokens:0,interfaceLanguage:'es',mentorProfile:'sarah',mentor:'sarah',activeMentor:'sarah',masteryByModule:{},depthMode:'standard'}};
  r.state.sessionId=r.sid;current=r;notify({phase:'connecting',message:'Conectando con Sarah…',muted:false,level:0});
  try{
    r.ctx=new AudioContext({sampleRate:16000});await r.ctx.resume();
    r.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if(current!==r){r.stream.getTracks().forEach(t=>t.stop());return}
    await r.ctx.audioWorklet.addModule('/eco-native-capture.js');
    if(current!==r)return;
    r.worklet=new AudioWorkletNode(r.ctx,'eco-native-capture');const src=r.ctx.createMediaStreamSource(r.stream),mute=r.ctx.createGain();mute.gain.value=0;src.connect(r.worklet);r.worklet.connect(mute);mute.connect(r.ctx.destination);
    r.worklet.port.onmessage=e=>{if(current!==r)return;const a=e.data;let sq=0;for(const x of a)sq+=x*x;const now=performance.now();if(!r.lastMeter||now-r.lastMeter>80){r.lastMeter=now;notify({level:Math.min(1,Math.sqrt(sq/a.length)*5)})}if(r.ready){if(r.ws.bufferedAmount>512000){finish(r,'Red saturada');return}send(r,{realtimeInput:{audio:{data:encode(a,r.ctx.sampleRate),mimeType:'audio/pcm;rate=16000'}}})}};
    const provisioning=await fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:access,freeProject:true}),cache:'no-store'});
    const issued=await provisioning.json();if(current!==r)return;
    if(!provisioning.ok||typeof issued.token!=='string'||!issued.token.startsWith('auth_tokens/')){log('token_failure',{status:provisioning.status,providerStatus:issued.providerStatus??null,error:issued.error??'invalid_token'});finish(r,'Gemini no pudo conectar ('+(issued.providerStatus||issued.error||provisioning.status)+').');return}
    log('token_issued',{model:MODEL});r.connectTimer=setTimeout(()=>finish(r,'Gemini no confirmó la sesión.'),18000);r.ws=new WebSocket(ENDPOINT+'?access_token='+encodeURIComponent(issued.token));r.ws.binaryType='arraybuffer';let order=Promise.resolve();
    r.ws.onopen=()=>{
      const instruction='Eres la interfaz acústica de Sarah, mentora de LINGORA. Escucha audio nativo continuamente. Para cada intervención del alumno, incluso saludos, llama a consultar_sol con la intención comprendida y las observaciones acústicas relevantes que realmente hayas percibido. Nunca inventes contenido pedagógico ni respondas antes del resultado de Sol. Comunica fielmente el resultado con voz cálida y natural en español; no leas las instrucciones. Si te interrumpen, cede el turno y abandona la respuesta anterior.';
      const setup={model:'models/'+MODEL,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Aoede'}}}},systemInstruction:{parts:[{text:instruction}]},realtimeInputConfig:{activityHandling:'START_OF_ACTIVITY_INTERRUPTS'},tools:[{functionDeclarations:[{name:'consultar_sol',description:'Delegar cada intervención comprendida acústicamente al Tutor canónico. No responder por cuenta propia.',parameters:{type:'OBJECT',properties:{intent:{type:'STRING'}},required:['intent']}}]}]};
      send(r,{setup});log('setup_sent',{model:MODEL,voice:'Aoede',captureRate:r.ctx.sampleRate});
    };
    r.ws.onmessage=e=>{order=order.then(async()=>{if(current!==r)return;const s=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);handle(r,JSON.parse(s))}).catch(()=>finish(r,'Error de protocolo Gemini'))};
    r.ws.onerror=()=>finish(r,'No se pudo establecer la conexión con Gemini.');
    r.ws.onclose=e=>{if(current===r){log('socket_close',{code:e.code});finish(r,'Sesión cerrada por Gemini ('+e.code+').')}};
  }catch(e){finish(r,e?.name==='NotAllowedError'?'Permite el micrófono en Chrome para hablar con Sarah.':'No se pudo conectar: '+(e?.name||'error'))}
}
function stop(){if(current)finish(current,'Llamada finalizada')}
function toggleMute(){if(!current?.stream)return;const tracks=current.stream.getAudioTracks();const muted=tracks.some(t=>t.enabled);tracks.forEach(t=>t.enabled=!muted);notify({muted,message:muted?'Micrófono silenciado':'Te escucho…'})}
return {start,stop,toggleMute,evidence:()=>evidence.slice()}
}
