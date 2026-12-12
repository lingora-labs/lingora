// Count API accepts the input-relevant projection, not a generation request.
// docs: https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count
export function projectCountBody(b:Record<string,unknown>){
 const allowed=['model','input','tools','tool_choice','reasoning','prompt_cache_options','max_output_tokens','store','stream','service_tier']
 if(Object.keys(b).some(k=>!allowed.includes(k))||b.model!=='gpt-6.1-sol'||b.max_output_tokens!==2048||b.store!==false||b.stream!==true||b.service_tier!=='default'||b.tool_choice!=='auto'||JSON.stringify(b.reasoning)!=='{"effort":"low"}'||!Array.isArray(b.input)||!Array.isArray(b.tools)||b.tools.length!==5||b.tools.some(t=>t?.type!=='function'))throw Error('invalid_fixed_payload')
 const names=b.tools.map(t=>t.name)
 if(JSON.stringify(names)!==JSON.stringify(['complete_tutor_turn','deliver_from_text','set_explanatory_language','update_student_memory','record_learning_fact']))throw Error('invalid_tools')
 if(b.prompt_cache_options!==undefined&&JSON.stringify(b.prompt_cache_options)!=='{"mode":"explicit","ttl":"30m"}')throw Error('invalid_cache_policy')
 // prompt_cache_options is not a top-level field in the current count schema.
 // Preserve the explicit breakpoint INSIDE input. No truncation, no schema edits.
 // Return two digests; do not describe this projection as byte-identical generation JSON.
 return {model:b.model,input:b.input,tools:b.tools,tool_choice:b.tool_choice,reasoning:b.reasoning}
}
