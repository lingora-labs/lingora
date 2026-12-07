// ECO-01: transport experiment only; no additional cognitive authority.
import { createHash } from 'node:crypto'
export type EcoVariant = 'A' | 'B' | 'C'
export const ECO_BRANCH = 'ae/7-7-sol-6-1-evaluation-eco-01'
export const ECO2_BRANCH = 'ae/7-7-sol-6-1-evaluation-eco-02'
export const GEMINI_ECO_BRANCH = 'ae/7-7-sol-6-1-evaluation-gemini-native-lab'
export function ecoVariant(env: NodeJS.ProcessEnv = process.env): EcoVariant {
  if (!ecoPreview(env)) return 'A'
  return env.LINGORA_ECO_VARIANT === 'A' || env.LINGORA_ECO_VARIANT === 'B' ? env.LINGORA_ECO_VARIANT : 'C'
}
export function ecoPreview(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL_ENV === 'preview' && (env.VERCEL_GIT_COMMIT_REF === ECO_BRANCH || env.VERCEL_GIT_COMMIT_REF === ECO2_BRANCH || env.VERCEL_GIT_COMMIT_REF === GEMINI_ECO_BRANCH)
}
export function ecoSystemMessages(variant: EcoVariant, legacy: string, stable: string, dynamic: string) {
  if (variant === 'A') return [{role:'system',content:legacy}]
  return [{role:'developer',content:stable,cacheBoundary:variant==='C'}, {role:'system',content:dynamic}]
}
export function ecoDigest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24)
}
export function ecoSession(session: unknown): string | null {
  return typeof session === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(session) ? ecoDigest(['lingora-eco-session',session]) : null
}
export function cacheWriteCounts(details: any): {write30:number;write12:number}|undefined {
  const d=details?.cache_write_tokens_details
  if (!d || !Number.isSafeInteger(d.ttl_30m_tokens) || !Number.isSafeInteger(d.ttl_12h_tokens) || d.ttl_30m_tokens<0 || d.ttl_12h_tokens<0) return undefined
  if (Number.isSafeInteger(details.cache_write_tokens) && details.cache_write_tokens!==d.ttl_30m_tokens+d.ttl_12h_tokens) return undefined
  return {write30:d.ttl_30m_tokens,write12:d.ttl_12h_tokens}
}
export function solCost(usage:{prompt:number;completion:number;cached:number;calls:number;write30?:number;write12?:number;writeUsageCalls?:number}) {
  const w30=usage.write30??0,w12=usage.write12??0
  const ordinary=usage.prompt-usage.cached-w30-w12
  if (ordinary<0 || [ordinary,usage.cached,w30,w12,usage.completion].some(x=>!Number.isSafeInteger(x)||x<0)) return {costStatus:'invalid_usage',costUSD:null}
  const subtotal=(ordinary*2+usage.cached*.1+w30*2.5+w12*5+usage.completion*10)/1e6
  return usage.writeUsageCalls===usage.calls && usage.calls>0
    ? {costStatus:'reported_tokens',costUSD:subtotal,ordinary}
    : {costStatus:'partial_write_usage',costUSD:null,lowerBoundUSD:subtotal,ordinaryUpperBound:ordinary}
}
