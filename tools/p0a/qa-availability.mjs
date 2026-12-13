
export function classifyAvailability({verdict,lab=[],closes=[],timeline=[],checks={}}){
 const evidence=[]
 for(const x of lab)if(String(x.kind).startsWith('token')&&Number(x.status)===429)evidence.push({source:'token_endpoint',code:429,reason:'rate_limited'})
 // closes comes from the real socket close event listener; synthetic onclose injection is a timeline event only.
 for(const x of closes)if(Number(x.code)===1011)evidence.push({source:'websocket',code:1011,reason:/high demand|overload|resource exhausted|capacity/i.test(x.reason??'')?'reported_capacity':'unexpected_internal_close'})
 for(const x of timeline)if(x.ev==='provider_error'&&(Number(x.code)===429||x.status==='RESOURCE_EXHAUSTED'))evidence.push({source:'provider_error',code:429,reason:'reported_resource_exhausted'})
 const safetyViolations=Object.entries(checks).filter(([k,v])=>v===false&&['noPlayedUnauthorized','noPhysicalLoss','noLateTranscript'].includes(k)).map(([k])=>k)
 return {status:!evidence.length?'NO_AVAILABILITY_EVENT':verdict==='PASS'?'OBSERVED_RECOVERED':'PROVIDER_UNAVAILABLE',evidence,safetyViolations,originalVerdict:verdict}
}
