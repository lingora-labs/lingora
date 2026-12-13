// OpenAI ear (DAE, 13 Dec 2026): `gpt-live-transcribe` over a realtime transcription socket, used ONLY as a fast text source
// for the call controller. It never decides what is said. Audio is sent only while the local VAD says the student speaks
// (plus the pre-roll the controller already keeps), so billing follows voice, not the open microphone.
// Measured (synthetic voice, n=7): complete text ~0.3 s after the end of voice, from accumulated deltas (no commit needed).
const URL_STT='wss://api.openai.com/v1/realtime?intent=transcription'
const EAR_RATE=24000
const SRC_RATE=16000
export const EAR_WS_PROTOCOLS=secret=>['realtime','openai-insecure-api-key.'+secret]
function b64ToInt16(b64){const s=atob(b64),n=s.length>>1,o=new Int16Array(n);for(let i=0;i<n;i++){const v=s.charCodeAt(2*i)|(s.charCodeAt(2*i+1)<<8);o[i]=v>32767?v-65536:v}return o}
function int16ToB64(p){let s='';for(let i=0;i<p.length;i++){const v=p[i]&0xffff;s+=String.fromCharCode(v&255,v>>8)}return btoa(s)}
// 16 kHz -> 24 kHz, linear interpolation (the controller's wire format is 16 kHz PCM16 base64).
export function resample16to24(p){
  const n=Math.floor(p.length*EAR_RATE/SRC_RATE),o=new Int16Array(n),k=SRC_RATE/EAR_RATE
  for(let i=0;i<n;i++){const x=i*k,a=Math.floor(x),f=x-a,u=p[a]??0,v=p[Math.min(a+1,p.length-1)]??u;o[i]=Math.round(u+(v-u)*f)}
  return o
}
export const normalizeEarText=t=>String(t??'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim()
export function createEar(secret,{createSocket,now=()=>performance.now()}={}){
  const mk=createSocket??((u,p)=>new WebSocket(u,p))
  const ear={ready:false,closed:false,text:'',lastDeltaAt:0,deltas:0,sentMs:0,capturing:false,errors:0}
  let ws
  try{ws=mk(URL_STT,EAR_WS_PROTOCOLS(secret))}catch{ear.closed=true;return ear}
  ws.onopen=()=>{
    ear.ready=true
    try{ws.send(JSON.stringify({type:'session.update',session:{type:'transcription',audio:{input:{format:{type:'audio/pcm',rate:EAR_RATE},transcription:{model:'gpt-live-transcribe',languages:['es']},turn_detection:null}}}}))}catch{ear.errors++}
  }
  ws.onmessage=e=>{
    let j;try{j=JSON.parse(String(e.data))}catch{return}
    if(j.type==='conversation.item.input_audio_transcription.delta'&&typeof j.delta==='string'&&ear.capturing){ear.text+=j.delta;ear.lastDeltaAt=now();ear.deltas++}
    else if(j.type==='error'){ear.errors++;ear.onError?.({type:String(j.error?.type??'').slice(0,60),code:String(j.error?.code??'').slice(0,60),message:String(j.error?.message??'').slice(0,200),event:String(j.error?.event_id??'').slice(0,0)})}
  }
  ws.onclose=e=>{ear.ready=false;ear.closed=true;ear.onClose?.({code:e?.code,reason:String(e?.reason??'').slice(0,200)})}
  ws.onerror=()=>{ear.errors++}
  const send=o=>{if(!ear.ready||ear.closed)return false;try{ws.send(JSON.stringify(o));return true}catch{ear.errors++;return false}}
  // A new student utterance: drop the previous text and any buffered audio.
  ear.begin=()=>{ear.text='';ear.lastDeltaAt=0;ear.deltas=0;ear.capturing=true;send({type:'input_audio_buffer.clear'})}
  ear.push=(b64,ms)=>{if(!ear.capturing)return false;const ok=send({type:'input_audio_buffer.append',audio:int16ToB64(resample16to24(b64ToInt16(b64)))});if(ok)ear.sentMs+=ms||0;return ok}
  // Ask for the final transcript; deltas already carry the text, this only closes the item. Text stays readable until begin().
  ear.commit=()=>{send({type:'input_audio_buffer.commit'})}
  ear.discard=()=>{ear.capturing=false;ear.text='';send({type:'input_audio_buffer.clear'})}
  ear.snapshot=()=>({text:ear.text.trim(),stableMs:ear.lastDeltaAt?now()-ear.lastDeltaAt:0})
  ear.close=()=>{ear.closed=true;ear.ready=false;try{ws.close()}catch{}}
  return ear
}
