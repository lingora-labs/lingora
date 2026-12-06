// Strictly bounded, content-free diagnostics. No user text, audio, identifiers or raw vendor errors.
export const ECO_STAGES=['asset','sdk','gpu','scene','avatar','animations','render','audio_context','lip_worker','audio_track','ready','playback'] as const
export type EcoStage=typeof ECO_STAGES[number]
export const ECO_CODES=['progress','ready','webgl_unavailable','context_lost','audio_blocked','network','timeout','invalid_asset','worker','renderer','unknown'] as const
export type EcoCode=typeof ECO_CODES[number]
export type EcoDiagnostic={stage:EcoStage;code:EcoCode;elapsedMs:number;webgl2?:boolean;offscreen?:boolean;audioContext?:boolean}
export function parseEcoDiagnostic(value:unknown):EcoDiagnostic|null{
  if(!value||typeof value!=='object')return null
  const v=value as Record<string,unknown>
  if(!ECO_STAGES.includes(v.stage as EcoStage)||!ECO_CODES.includes(v.code as EcoCode)||typeof v.elapsedMs!=='number'||!Number.isFinite(v.elapsedMs)||v.elapsedMs<0||v.elapsedMs>600000)return null
  const out:EcoDiagnostic={stage:v.stage as EcoStage,code:v.code as EcoCode,elapsedMs:Math.round(v.elapsedMs)}
  for(const key of ['webgl2','offscreen','audioContext'] as const)if(typeof v[key]==='boolean')out[key]=v[key] as boolean
  return out
}
export function reportEcoDiagnostic(value:unknown):void{
  const report=parseEcoDiagnostic(value);if(!report)return
  void fetch('/api/call/eco-diagnostic',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(report),keepalive:true}).catch(()=>{})
}
