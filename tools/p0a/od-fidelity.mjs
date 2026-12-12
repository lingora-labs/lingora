// OD-05 preregistered lexical comparator. Independent ASR, no reference prompt.
// Unicode NFC, lowercase, ignore punctuation/whitespace only; preserve accents and words.
import assert from 'node:assert/strict'
import fs from 'node:fs'
export function words(s){return s.normalize('NFC').toLocaleLowerCase('es').match(/[\p{L}\p{M}\p{N}]+/gu)??[]}
export function compare(expected,heard){
 const a=words(expected),b=words(heard),d=Array.from({length:a.length+1},(_,i)=>Array.from({length:b.length+1},(_,j)=>i===0?j:j===0?i:0))
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1))
 const errors=d[a.length][b.length]
 return {expectedWords:a.length,heardWords:b.length,errors,wer:a.length?errors/a.length:null,pass:a.length>0&&errors===0}
}
assert.equal(compare('¿Qué tal, Marc?','qué tal marc').pass,true)
for(const bad of ['Qué tal','Qué tal Juan','Qué tal Marc hoy','Que tal Marc'])assert.equal(compare('Qué tal Marc',bad).pass,false)
console.log('OD_FIDELITY_COMPARATOR PASS 5/5; this is NOT audio recognition')
if(process.argv[2]&&process.argv[3]){const expected=fs.readFileSync(process.argv[2],'utf8'),heard=fs.readFileSync(process.argv[3],'utf8');const result=compare(expected,heard);console.log('OD_ASR '+JSON.stringify({expected,heard,...result}));const negative=compare(expected+' palabra añadida',heard);assert.equal(negative.pass,false);if(!result.pass)process.exitCode=1}
