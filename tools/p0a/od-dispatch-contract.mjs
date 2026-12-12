// Isolated OD candidate contract. Not imported by product. No network or prompt.
export function routeOD({enabled,activeFocus,ordinaryIntent}){
 return enabled===true&&activeFocus===null&&ordinaryIntent===true?'direct':'legacy'
}
// Uses the existing turn object and connection identity; never allocates a second turn ID.
// Transport must independently bind response PCM to the same receipt. No blind grant.
export function createOD({delegate,emit,guardMs=350}){
 if(guardMs!==350)throw Error('guard_must_remain_350')
 let active=null,tail=null,nowMs=0
 const counters={dispatched:0,cancelledAfterDispatch:0,cancelledBeforeDispatch:0}
 const seenIds=new Set()
 const valid=s=>active===s&&!s.cancelled&&s.turn.outcome==null
 const cancel=(s,why)=>{if(!s||s.cancelled)return;s.cancelled=true;s.approved=false;if(s.dispatched)counters.cancelledAfterDispatch++;else counters.cancelledBeforeDispatch++;s.abort.abort();emit('cancel',{id:s.turn.id,why,dispatched:s.dispatched})}
 function begin(turn,connection,route){
  if(!turn||typeof turn.id!=='string'||!turn.id||!connection||seenIds.has(turn.id))return false
  if(route!=='direct'){cancel(active,'legacy');active=null;return false}
  cancel(active,'new_activity');seenIds.add(turn.id)
  active={turn,connection,parts:[],last:null,finished:false,closed:null,ready:null,cleanupWaitAt:null,dispatched:false,approved:false,cancelled:false,abort:new AbortController(),receipt:null,result:null};return true
 }
 function match(turn,connection){return active&&active.turn===turn&&active.connection===connection&&valid(active)?active:null}
 function transcript(turn,connection,text,finished,now){
  const s=match(turn,connection);if(!s||typeof text!=='string'||!Number.isFinite(now))return false
  if(s.ready!==null&&text.length){cancel(s,'late_transcript');return false}
  if(s.parts.length>=200||s.parts.join('').length+text.length>4000){cancel(s,'invalid_transcript');return false}
  s.parts.push(text);s.last=now;s.finished=finished===true;return true
 }
 function close(turn,connection,now){const s=match(turn,connection);if(!s||s.closed!==null||!Number.isFinite(now))return false;s.closed=now;return true}
 function grant(s){if(!valid(s)||s.approved||!s.result||nowMs-s.ready<guardMs)return false;s.receipt=s.result.receipt;s.approved=true;emit('canonical_ready',{id:s.turn.id,text:s.result.text,receipt:s.receipt});return true}
 function tick(now){
  nowMs=Math.max(nowMs,now);const s=active;if(!s||!valid(s)||s.closed===null)return false
  if(s.dispatched){grant(s);return false}
  if(s.ready===null){
   const text=s.parts.join('')
   if(now>=s.closed+4000){cancel(s,'transcript_missing');return false}
   if(!text.trim()||!(s.finished||now-s.last>=250))return false
   s.ready=now;s.raw=text;emit('transcript_ready',{id:s.turn.id,now})
  }
  if(s.cleanupWaitAt!==null&&now-s.cleanupWaitAt>=5000){cancel(s,'cleanup_timeout');return false}
  if(tail){s.cleanupWaitAt??=now;return false}
  s.dispatched=true;counters.dispatched++
  emit('dispatch',{id:s.turn.id,now})
  // Preserve serialization; do not race a cancelled tutor whose persistence is still closing.
  const work=Promise.resolve().then(()=>valid(s)?delegate(s.raw,s.abort.signal,{id:s.turn.id,acoustic:{status:'not_requested',source:'current'}}):null)
  const settled=work.then(result=>{
   if(!valid(s))return
   if(!result||typeof result.text!=='string'||!result.text.trim()||result.turn!==s.turn||result.connection!==s.connection||!result.receipt){cancel(s,'unverified_completion');return}
   s.result=result;grant(s)
  },()=>cancel(s,'delegate_failed'))
  tail=settled;void settled.then(()=>{if(tail===settled)tail=null});return true
 }
 function audio(turn,connection,receipt){const s=match(turn,connection);return Boolean(s&&s.approved&&receipt!=null&&receipt===s.receipt)}
 return {begin,transcript,close,tick,audio,counters:()=>({...counters}),cancel:(why)=>cancel(active,why),state:()=>active&&{id:active.turn.id,dispatched:active.dispatched,approved:active.approved,cancelled:active.cancelled}}
}
