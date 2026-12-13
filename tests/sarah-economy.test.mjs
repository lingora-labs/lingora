import test from 'node:test'
import assert from 'node:assert/strict'
// DAE directive 2026-12-13: GPU USD 0.457/h (planning rate), Sol ~0.0256/turn,
// Gemini free account. These are scenario assumptions, not invoice evidence.
// Sol historical usage reserve: run 48981201487, 2026-12-12, job 150654238978:
// 25635 and 25585 microUSD; conservative reserve, not actual billed cost.
// Vast shutdown verification: run 49030446141, 2026-12-12, job 150812915213.
const rates={gpuHour:0.457,solTurn:0.0256,geminiMinute:0}
function estimate(minutes,turns,{gpu=true}={}){
 if(!Number.isFinite(minutes)||minutes<=0||!Number.isInteger(turns)||turns<0)throw RangeError('invalid usage')
 const gpuUSD=gpu?rates.gpuHour*minutes/60:0
 const solUSD=turns*rates.solTurn
 return {gpuUSD,solUSD,totalUSD:gpuUSD+solUSD,perMinute:(gpuUSD+solUSD)/minutes}
}
test('R7 GPU per minute and 90 minute ceiling',()=>{
 assert.ok(Math.abs(estimate(60,0).perMinute-0.457/60)<1e-12)
 assert.ok(Math.abs(estimate(90,0).totalUSD-0.6855)<1e-12)
})
test('R7 Sol reserve evidence is not billed cost',()=>{
 const reserve=[25635,25585].map(x=>x/1e6)
 assert.ok(Math.abs(reserve.reduce((a,b)=>a+b,0)/reserve.length-rates.solTurn)<0.00002)
 console.log(JSON.stringify({sourceRun:48981201487,date:'2026-12-12',reserveUSD:reserve,planningUSD:rates.solTurn}))
})
test('R7 per minute sensitivity to turn frequency',()=>{
 for(const turns of [1,2,4,6]){
 const r=estimate(1,turns)
 assert.ok(Math.abs(r.perMinute-(0.457/60+turns*0.0256))<1e-12)
 console.log(JSON.stringify({turnsPerMinute:turns,...r}))
 }
})
test('R7 offline zero usage costs zero under declared rates',()=>{
 assert.equal(estimate(1,0,{gpu:false}).totalUSD,0)
 assert.equal(rates.geminiMinute,0)
})
test('R7 rejects invalid usage',()=>{
 for(const [m,t] of [[0,1],[-1,1],[1,-1],[1,0.5],[NaN,1]])assert.throws(()=>estimate(m,t),RangeError)
})
