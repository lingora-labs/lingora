// Synthetic fixture clock only. Same 1024-sample frames / voiced-energy rule as P0-A.
// Marks the final voiced frame, not the end of a WAV with trailing silence.
export const CAPTURE_RATE=48000,FRAME_SAMPLES=1024,VOICE_ENERGY=0.0001;
export function lastVoicedFrame(samples){
  let last=null;
  for(let i=0;i<samples.length;i+=FRAME_SAMPLES){let sum=0;const end=Math.min(i+FRAME_SAMPLES,samples.length);for(let j=i;j<end;j++)sum+=samples[j]*samples[j];if(sum/FRAME_SAMPLES>VOICE_ENERGY)last=i;}
  return last;
}
// L2 requires a content-onset annotation tied to an audible timeline; never infer it from PCM alone.
export function latencyRow({speechEndMs,firstAudioMs,contentMs,completeMs,interruptStartMs,interruptStopMs}){
  const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.round(b-a):null;
  return {L1:delta(speechEndMs,firstAudioMs),L2:Number.isFinite(firstAudioMs)&&Number.isFinite(contentMs)&&contentMs>=firstAudioMs?delta(speechEndMs,contentMs):null,L3:delta(speechEndMs,completeMs),L4:delta(interruptStartMs,interruptStopMs)};
}
