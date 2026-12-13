
export const P0A_REQUIRED=Object.freeze(['pausa_media_frase','delegacion','interrupcion_habla','cancelacion_sol_en_curso','cancelacion_antes_de_despacho','sol_lento_7s','sol_colgado_15s','turno_huerfano','orphan_replay_injected','provider_activity_loss_injected','limpieza_bloqueada','recuperacion_1011','recuperacion_cierre_en_turno'])
export const P0B_REQUIRED=Object.freeze(['pronunciation_reference','pronunciation_focus'])
export const FIDELITY_REQUIRED=Object.freeze(Array.from({length:12},(_,i)=>'fidelity_'+(i+14)))
export const REQUIRED=Object.freeze([...P0A_REQUIRED,...P0B_REQUIRED,...FIDELITY_REQUIRED,'native_topic_switch'])
export function parsePlan(source,ciOnly=false){
 if(ciOnly)return {level:'q0',passes:0,scenarios:[]}
 const tags=[...source.matchAll(/\[(q0|q1(?::[^\]\r\n]*)?|q2|qa-triple)\]/g)].map(x=>x[1])
 if(tags.length!==1)throw Error('exactly_one_qa_level_required')
 const tag=tags[0]
 if(tag==='q0')return {level:'q0',passes:0,scenarios:[]}
 if(tag==='q2')return {level:'q2',passes:1,scenarios:[...REQUIRED]}
 if(tag==='qa-triple')return {level:'q3',passes:3,scenarios:[...REQUIRED]}
 const scenarios=tag.slice(3).split(',')
 if(!tag.startsWith('q1:')||!scenarios.length||scenarios.some(x=>!REQUIRED.includes(x))||new Set(scenarios).size!==scenarios.length)throw Error('invalid_q1_scenarios')
 return {level:'q1',passes:3,scenarios}
}
