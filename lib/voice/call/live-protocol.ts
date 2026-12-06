// LINGORA · SEEK transition candidate — GPT-Live is an AUDIO surface, not a second Tutor.
// All teaching, factual answers, evaluation, state and artifacts remain in /api/chat (GPT-6.1).
export const NATURAL_CALL_MODEL = 'gpt-live-1.1' as const
export const NATURAL_CALL_CLIENT_CAP_MS = 120_000
export type LiveRegion = 'es-ES'|'es-MX'
export type MentorId = 'sarah'|'nick'|'alex'
export function liveRegion(v:unknown):LiveRegion{return v==='es-MX'?'es-MX':'es-ES'}
export function liveMentor(v:unknown):MentorId|null {
  return v==='sarah'||v==='nick'||v==='alex'?v:null
}
export function liveVoice(mentor:MentorId,region:LiveRegion,env:Record<string,string|undefined>): string|{id:string}|null {
  const key='LINGORA_VOICE_'+(region==='es-ES'?'ES':'MX')+'_'+mentor.toUpperCase()+'_ID'
  const id=env[key]?.trim()
  if(id&&/^voice_[a-zA-Z0-9_-]{4,124}$/.test(id))return {id}
  // Official GPT-Live female/male native Mexican voices, selected by the actual tutor.
  // Alex is nonbinary: never assign a masculine/feminine preset based on their identity.
  if(region==='es-MX'){
    if(mentor==='sarah')return 'luciernaga'
    if(mentor==='nick')return 'destello'
  }
  // No built-in Spain Spanish voice is listed in GPT-Live; never label marin as native.
  return null
}
const voiceLanguage=(region:LiveRegion)=>region==='es-MX'
 ? 'Use fluent, natural Mexican Spanish in your speech, without exaggerated regional stereotypes.'
 : 'Use native Peninsular Spanish from Spain, with authentic phrasing and prosody.'
export function naturalCallSession(mentor:MentorId,region:LiveRegion,voice:string|{id:string}) {
  const persona=mentor==='sarah'?'Sarah':mentor==='nick'?'Nick':'Alex'
  const instructions=[
    'You are the continuous voice surface of LINGORA, a live language-learning call. You are NOT the pedagogical Tutor.',
    'The selected LINGORA Tutor is '+persona+'. Your duties are listening, natural timing, a short greeting, unobtrusive backchannels, pronunciation of approved content, and passing meaningful learner requests to the sovereign Tutor using CLIENT DELEGATION.',
    'DELEGATE every substantive learner request, factual question, correction, evaluation, change of lesson, or request for an artifact. Do not independently teach, evaluate, invent facts, create lessons, or claim to perform actions. The backend GPT-6.1 is the only author of pedagogical responses.',
    'Keep a genuinely spoken rhythm: ordinary short clauses, contractions where natural, and expressive pauses. Do not read Markdown, present numbered lists or repeat introductions. Do not end every answer with a question.',
    'Backchannel policy: when the learner hesitates, softly acknowledge at most once and leave room to think. A breath or “hmm” does not mean the learner finished. Never interrupt a thoughtful pause with a long explanation.',
    'Interruption policy: let the student cut in, stop your previous sentence, and listen. If the learner changes intent, prefer the most recent words; outdated backend results must not be spoken.',
    'Delegation policy: use client delegation for the Tutor reasoning. Speak only the backend-confirmed meaning from a delegation result; do not introduce new facts or changes. Avoid announcing every backend tool operation.',
    'If a delegation yields an artifact, briefly mention it is visible in the app and ask if the student wants to discuss it. Do not invent an artifact if one did not arrive.',
    'Never pretend to see source code, user files, or images you have not received. Never claim to have evaluated actual pronunciation without acoustic evidence from the backend.',
    voiceLanguage(region),
  ].join(' ')
  return {
    model:NATURAL_CALL_MODEL,
    store:false,
    audio:{output:{voice}},
    delegation:{type:'client' as const,acknowledgement_delay_ms:800},
    instructions,
    input:[{type:'message' as const,role:'developer' as const,content:[{
      type:'input_text' as const,
      text:'At the start of the call, greet the student naturally as '+persona+' in Spanish, in a single brief sentence. Do not restart an introductory lesson; then listen.',
    }]}],
  }
}
export interface LiveTranscriptFragment { start_ms:number;end_ms:number;delta:string }
/**
 * Instrumental transcript accumulator: timestamps determine which audio belongs to
 * the latest delegation, not a regex classifier or a second intent engine.
 */
export class LiveTranscriptWindow {
  private fragments:LiveTranscriptFragment[]=[]
  private committedThrough=-1
  append(fragment:unknown){
    if(!fragment||typeof fragment!=='object')return
    const f=fragment as Record<string,unknown>
    if(typeof f.start_ms!=='number'||typeof f.end_ms!=='number'||
       typeof f.delta!=='string'||!Number.isFinite(f.start_ms)||!Number.isFinite(f.end_ms)||
       f.end_ms<f.start_ms||f.delta.length>2500)return
    this.fragments.push({start_ms:f.start_ms,end_ms:f.end_ms,delta:f.delta})
    if(this.fragments.length>400)this.fragments=this.fragments.slice(-300)
  }
  takeUntil(offset:number):{text:string;end_ms:number}|null{
    if(!Number.isFinite(offset))return null
    const available=this.fragments.filter(f=>f.end_ms>this.committedThrough&&f.start_ms<=offset+350)
    if(!available.length)return null
    const end=Math.max(...available.map(f=>f.end_ms))
    const text=available.map(f=>f.delta).join('').trim().slice(-3500)
    if(!text)return null
    this.committedThrough=end
    this.fragments=this.fragments.filter(f=>f.end_ms>this.committedThrough)
    return {text,end_ms:end}
  }
}
export function delegatedSpokenChunks(reply:unknown):string[]{
  if(typeof reply!=='string'||!reply.trim())return []
  const s=reply.trim()
  // Limit each append to comfortably fewer than the documented 500-token bound.
  // Preserve all verified content, in order, without summarizing or inventing a sentence.
  const out:string[]=[]
  for(let i=0;i<s.length;i+=750)out.push(s.slice(i,i+750))
  return out
}
