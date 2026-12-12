// Explicit opt-in, lab only. No network transfer. Capture the actual rendered canvas
// and actual scheduled playback, with separate microphone and playback audio files.
const DB='lingora-sarah-forensics-v1', STORE='sessions';
const MAX_BYTES=160*1024*1024, MAX_MS=600000;
function db(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function tx(mode,work){const d=await db();try{return await new Promise((resolve,reject)=>{const t=d.transaction(STORE,mode),q=work(t.objectStore(STORE));t.oncomplete=()=>resolve(q.result);t.onerror=()=>reject(t.error||q.error);t.onabort=()=>reject(t.error||Error('storage aborted'))})}finally{d.close()}}
export const listSarahRecordings=()=>tx('readonly',s=>s.getAll());
export const deleteSarahRecording=id=>tx('readwrite',s=>s.delete(id));
export const saveSarahRecording=record=>tx('readwrite',s=>s.put(record));
export function downloadSarahFile(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}
function mime(types){return types.find(t=>MediaRecorder.isTypeSupported(t))}
export function canRecordSarah(){return typeof MediaRecorder!=='undefined'&&typeof HTMLCanvasElement!=='undefined'&&typeof HTMLCanvasElement.prototype.captureStream==='function'&&!!mime(['video/webm;codecs=vp8,opus','video/webm','video/mp4'])&&!!mime(['audio/webm;codecs=opus','audio/webm','audio/mp4'])}
export function createSarahRecording(ctx,mic,canvas,notify){
  if(!canRecordSarah())throw Error('REC_NOT_SUPPORTED');
  const id='sarah-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+Math.random().toString(36).slice(2,7), startedAt=new Date().toISOString(), clock=performance.now();
  const mix=ctx.createMediaStreamDestination(),student=ctx.createMediaStreamDestination(),sarah=ctx.createMediaStreamDestination(),tap=ctx.createGain();
  mic.connect(student);mic.connect(mix);tap.connect(sarah);tap.connect(mix);
  // The canvas is the real presentation surface. Seed its dimensions before the
  // first GPU frame only on opt-in calls; never synthesize substitute video.
  if(canvas.width===300&&canvas.height===150){canvas.width=512;canvas.height=512}
  const videoStream=canvas.captureStream(25);
  const combined=new MediaStream([...videoStream.getVideoTracks(),...mix.stream.getAudioTracks()]);
  let bytes=0,limited=false,failed=false,ending=false,result=null,timer;
  const tracks=[...videoStream.getTracks(),...mix.stream.getTracks(),...student.stream.getTracks(),...sarah.stream.getTracks()];
  const lanes=[];
  function add(name,stream,kind){const type=mime(kind==='video'?['video/webm;codecs=vp8,opus','video/webm','video/mp4']:['audio/webm;codecs=opus','audio/webm','audio/mp4']);const mr=new MediaRecorder(stream,{mimeType:type,...(kind==='video'?{videoBitsPerSecond:1400000,audioBitsPerSecond:96000}:{audioBitsPerSecond:96000})});const chunks=[];let settle;const done=new Promise(r=>settle=r);mr.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>=MAX_BYTES&&!ending){limited=true;halt('límite de almacenamiento de REC')}}};mr.onerror=()=>{failed=true;halt('error de grabación')};mr.onstop=()=>settle(new Blob(chunks,{type:mr.mimeType||type}));lanes.push({name,mr,done,type,settle});}
  function halt(reason){if(ending)return;ending=true;clearTimeout(timer);for(const l of lanes){try{if(l.mr.state!=='inactive')l.mr.stop();else l.settle(new Blob([],{type:l.type}))}catch{failed=true;l.settle(new Blob([],{type:l.type}))}}if(reason)notify({recState:'warning',recMessage:reason+'; se guardará lo capturado al colgar.'})}
  function cleanup(){clearTimeout(timer);for(const t of tracks)t.stop();try{mic.disconnect(student);mic.disconnect(mix);tap.disconnect()}catch{}}
  try{add('video',combined,'video');add('student',student.stream,'audio');add('sarah',sarah.stream,'audio');for(const l of lanes)l.mr.start(1000);timer=setTimeout(()=>{limited=true;halt('límite de diez minutos de REC')},MAX_MS);notify({recState:'recording',recMessage:'REC · grabación privada activa'})}catch(e){halt();cleanup();throw e}
  return {tap,async finish(report,events){if(result)return result;const durationMs=Math.round(performance.now()-clock);halt();const files=await Promise.all(lanes.map(async l=>{let timeout;const blob=await Promise.race([l.done,new Promise(r=>{timeout=setTimeout(()=>{failed=true;r(new Blob([],{type:l.type}))},5000)})]);clearTimeout(timeout);return {name:l.name,blob,extension:blob.type.includes('mp4')?(l.name==='video'?'mp4':'m4a'):'webm'}}));cleanup();const metadata={schema:1,id,startedAt,durationMs,recordingLimited:limited,recordingError:failed,source:'actual Sarah canvas and scheduled audio; microphone before transport',files:files.map(f=>({name:f.name,mime:f.blob.type,bytes:f.blob.size})),report,events};const record={id,startedAt,durationMs,files,metadata};let saved=false;try{await saveSarahRecording(record);saved=true}catch{}result={record,saved};return result}}
}
