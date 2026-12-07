// Isolated QA harness. No modifications to the existing Tutor, voice or avatar.
const $=id=>document.getElementById(id);
const MODEL='gemini-3.8-live';
const ENDPOINT='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
let current=null, evidence=[],origin=performance.now(),credentialMode=null;
$('start').disabled=true;
void fetch('/api/call/gemini-lab-token',{cache:'no-store'}).then(async res=>{const data=await res.json();if(!res.ok||!['existing_lingora_pin','single_request_google_key'].includes(data.mode))throw Error('config_unavailable');credentialMode=data.mode;const saved=data.mode==='existing_lingora_pin';$('credential-label').textContent=saved?'Clave habitual de LINGORA':'Clave existente del proyecto gratuito Gemini';$('credential-help').textContent=saved?'El servidor genera el token automáticamente.':'Pega la clave directamente desde Google AI Studio. Se usa en una única solicitud HTTPS a tu laboratorio para generar el token; no se guarda ni se devuelve. No la compartas en el chat.';$('start').disabled=false}).catch(()=>status('Emisor de tokens no disponible'));
function log(event,details={}){const item={ms:Math.round(performance.now()-origin),event,...details};evidence.push(item);$('log').textContent=evidence.map(x=>JSON.stringify(x)).join('\n');$('log').scrollTop=$('log').scrollHeight}
function status(s){$('state').textContent=s}
function send(r,msg){if(current===r&&r.ws?.readyState===WebSocket.OPEN){r.ws.send(JSON.stringify(msg));return true}return false}
function clearAudio(r){const n=r.sources.size;for(const s of r.sources){try{s.stop()}catch{}}r.sources.clear();r.next=r.ctx.currentTime;return n}
function cancel(r,ids=null){for(const [id,c] of r.calls){if(ids===null||ids.includes(id)){c.abort();r.calls.delete(id);log('sol_cancelled',{id})}}}
function finish(r,reason){if(current!==r)return;current=null;cancel(r);if(r.ctx)clearAudio(r);r.ready=false;try{r.ws?.close()}catch{};try{r.worklet?.disconnect()}catch{};r.stream?.getTracks().forEach(t=>t.stop());void r.ctx?.close().catch(()=>{});$('start').disabled=false;$('stop').disabled=true;$('mode').disabled=false;status(reason);log('session_end',{reason})}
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
  const raw=atob(data);if(raw.length%2||!raw.length)return;
  const rate=Number(/rate=(\d+)/.exec(mime||'')?.[1]||24000);
  if(!Number.isFinite(rate)||rate<8000||rate>48000)return;
  const b=r.ctx.createBuffer(1,raw.length/2,rate),out=b.getChannelData(0);
  for(let i=0;i<out.length;i++){let v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(v>=32768)v-=65536;out[i]=v/32768}
  const s=r.ctx.createBufferSource();s.buffer=b;s.connect(r.ctx.destination);
  const t=Math.max(r.next,r.ctx.currentTime+.025);
  if(r.sources.size===0)log('audio_playback_scheduled',{delayMs:Math.round((t-r.ctx.currentTime)*1000),solApproved:r.approved});
  s.start(t);r.next=t+b.duration;r.sources.add(s);s.onended=()=>r.sources.delete(s)
}
async function askSol(r,call){
  const id=call.id,name=call.name,q=call.args?.intent;
  if(typeof id!=='string'||name!=='consultar_sol'||typeof q!=='string'||!q.trim()||q.length>4000){log('invalid_tool_call');return}
  if(r.calls.has(id))return;
  const ctrl=new AbortController();r.calls.set(id,ctrl);r.approved=false;log('sol_start',{id,intent:q});
  try{
    const response=await fetch('/api/chat',{method:'POST',signal:ctrl.signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({message:q,state:r.state,conversationHistory:r.history,conversationId:r.sid,stream:true,clientSpeech:true})});
    if(!response.ok||!response.headers.get('content-type')?.includes('text/event-stream'))throw Error('canonical_stream_unavailable_'+response.status);
    const reader=response.body.getReader(),dec=new TextDecoder();let buf='',answer='',done=null;
    for(;;){const item=await reader.read();if(item.done)break;buf+=dec.decode(item.value,{stream:true});const lines=buf.split('\n');buf=lines.pop()||'';
      for(const line of lines){if(!line.startsWith('data: '))continue;let obj;try{obj=JSON.parse(line.slice(6))}catch{continue}if(typeof obj.delta==='string')answer+=obj.delta;if(obj.done)done=obj}
    }
    if(current!==r||ctrl.signal.aborted||r.calls.get(id)!==ctrl)return;
    if(done?.servedModel!=='gpt-6.1-sol'||!answer.trim()||done.error)throw Error('sol_identity_or_completion_unverified');
    if(done.artifact||(Array.isArray(done.artifacts)&&done.artifacts.length))log('artifact_not_rendered_in_audio_lab');
    const delivered=send(r,{toolResponse:{functionResponses:[{id,name,response:{result:answer}}]}});
    if(!delivered)return;
    r.approved=true;r.state={...r.state,...done.state};r.history.push({role:'user',content:q},{role:'assistant',content:answer});log('sol_result',{id,model:done.servedModel,answer})
  }catch(e){if(!ctrl.signal.aborted&&current===r){log('sol_failure',{id,error:e.message});send(r,{toolResponse:{functionResponses:[{id,name,response:{error:'El Tutor no entregó una respuesta verificada. No inventes una respuesta.'}}]}})}}
  finally{if(r.calls.get(id)===ctrl)r.calls.delete(id)}
}
function handle(r,m){
  if(current!==r)return;
  if(m.error){log('provider_error',{code:m.error.code,status:m.error.status});finish(r,'Error de Gemini');return}
  if(m.setupComplete!==undefined){r.ready=true;status('Escuchando · micrófono abierto');log('setup_complete',{model:MODEL,mode:r.mode});return}
  if(m.toolCallCancellation){const ids=m.toolCallCancellation.ids||[];cancel(r,ids);log('tool_cancellation',{ids})}
  const c=m.serverContent;
  if(c){
    if(c.interrupted){r.interrupted=true;const n=clearAudio(r);cancel(r);r.approved=false;log('native_interruption',{clearedAudioSources:n})}
    if(!r.interrupted)for(const p of c.modelTurn?.parts||[]){if(p.inlineData?.data&&p.inlineData.mimeType?.startsWith('audio/pcm'))play(r,p.inlineData.data,p.inlineData.mimeType)}
    if(c.turnComplete){r.interrupted=false;r.approved=false;log('turn_complete')}
    if(c.waitingForInput)log('waiting_for_input');
    if(c.generationComplete)log('generation_complete');
  }
  if(m.toolCall){for(const fc of m.toolCall.functionCalls||[])void askSol(r,fc)}
  if(m.usageMetadata)log('usage',m.usageMetadata);
  if(m.goAway)log('provider_go_away',{timeLeft:m.goAway.timeLeft})
}
$('start').onclick=async()=>{
  if(current)return;
  if(!credentialMode)return;
  let credential=$('credential').value.trim();
  if(!credential||!$('free-project').checked){status('Introduce la clave indicada y confirma el proyecto gratuito.');return}
  $('credential').value='';
  evidence=[];origin=performance.now();$('log').textContent='';
  const mode=$('mode').value,r={mode,ready:false,interrupted:false,approved:false,sources:new Set(),calls:new Map(),next:0,history:[],sid:crypto.randomUUID(),state:{activeMode:'free',tutorPhase:'conversation',tokens:0,interfaceLanguage:'es',mentorProfile:'Sarah',mentor:'Sarah',activeMentor:'Sarah',masteryByModule:{},depthMode:'standard'}};
  r.state.sessionId=r.sid;current=r;$('start').disabled=true;$('stop').disabled=false;$('mode').disabled=true;status('Conectando…');
  try{
    r.ctx=new AudioContext({sampleRate:16000});await r.ctx.resume();
    r.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if(current!==r){r.stream.getTracks().forEach(t=>t.stop());return}
    await r.ctx.audioWorklet.addModule('/eco-native-capture.js');
    if(current!==r)return;
    r.worklet=new AudioWorkletNode(r.ctx,'eco-native-capture');const src=r.ctx.createMediaStreamSource(r.stream),mute=r.ctx.createGain();mute.gain.value=0;src.connect(r.worklet);r.worklet.connect(mute);mute.connect(r.ctx.destination);
    r.worklet.port.onmessage=e=>{if(current!==r)return;const a=e.data;let sq=0;for(const x of a)sq+=x*x;$('level').value=Math.min(1,Math.sqrt(sq/a.length)*5);if(r.ready){if(r.ws.bufferedAmount>512000){finish(r,'Red saturada');return}send(r,{realtimeInput:{audio:{data:encode(a,r.ctx.sampleRate),mimeType:'audio/pcm;rate=16000'}}})}};
    status('Solicitando token seguro a Google…');
    const provisioning=await fetch('/api/call/gemini-lab-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential,freeProject:true}),cache:'no-store'});credential='';
    const issued=await provisioning.json();if(current!==r)return;
    if(!provisioning.ok||typeof issued.token!=='string'||!issued.token.startsWith('auth_tokens/')){log('token_failure',{status:provisioning.status,providerStatus:issued.providerStatus??null,error:issued.error??'invalid_token'});finish(r,'No se pudo emitir el token: '+(issued.error||'respuesta inválida')+(issued.providerStatus?' (Google '+issued.providerStatus+')':''));return}
    log('token_issued',{model:MODEL});
    r.ws=new WebSocket(ENDPOINT+'?access_token='+encodeURIComponent(issued.token));r.ws.binaryType='arraybuffer';let order=Promise.resolve();
    r.ws.onopen=()=>{
      const native='Eres una interlocutora para una prueba de audio en español. Conversa de forma cálida y espontánea, escucha pausas y cede el turno si te interrumpen. No corrijas pronunciación sin evidencia.';
      const delegated='Eres exclusivamente la superficie de escucha y voz de LINGORA. Para toda pregunta sustantiva o enseñanza llama a consultar_sol con la intención comprendida del audio; no transcribas como mecanismo de escucha. No inventes ni enseñes por tu cuenta. Comunica fielmente el resultado de Sol con voz natural; si falla, dilo. Si el alumno cambia de intención, abandona la respuesta anterior.';
      const setup={model:'models/'+MODEL,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Aoede'}}}},systemInstruction:{parts:[{text:mode==='sol'?delegated:native}]},realtimeInputConfig:{activityHandling:'START_OF_ACTIVITY_INTERRUPTS'}};
      if(mode==='sol')setup.tools=[{functionDeclarations:[{name:'consultar_sol',description:'Delegar una petición pedagógica o pregunta sustantiva al Tutor canónico. La intención proviene de la comprensión del audio nativo, no de un ASR separado.',parameters:{type:'OBJECT',properties:{intent:{type:'STRING'}},required:['intent']}}]}];
      send(r,{setup});log('setup_sent',{model:MODEL,mode,voice:'Aoede',captureRate:r.ctx.sampleRate,echoCancellation:r.stream.getAudioTracks()[0]?.getSettings().echoCancellation??null})
    };
    r.ws.onmessage=e=>{order=order.then(async()=>{if(current!==r)return;const s=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);handle(r,JSON.parse(s))}).catch(()=>finish(r,'Error de protocolo'))};
    r.ws.onerror=()=>finish(r,'Error de conexión');
    r.ws.onclose=e=>{if(current===r){log('socket_close',{code:e.code});finish(r,'Sesión cerrada por el proveedor')}};
  }catch(e){finish(r,'No se pudo iniciar: '+(e.name||'error'))}
};
$('stop').onclick=()=>{if(current)finish(current,'Colgado')};
$('save').onclick=()=>{const blob=new Blob([JSON.stringify({model:MODEL,events:evidence},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lingora-native-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
window.addEventListener('pagehide',()=>{if(current)finish(current,'Página cerrada')});
