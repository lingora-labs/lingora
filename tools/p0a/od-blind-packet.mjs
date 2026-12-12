import fs from 'node:fs'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import {compare} from './od-fidelity.mjs'
const source='od-live',out='od05-listeners';fs.mkdirSync(out,{recursive:true})
const rows=[]
for(let pass=1;pass<=3;pass++)for(let fixture=1;fixture<=2;fixture++){
 const dir=source+'/pass-'+pass+'/delegacion'
 const canonical=fs.readFileSync(dir+'/od-turn-'+fixture+'.txt','utf8'),heard=fs.readFileSync(dir+'/asr-'+fixture+'.txt','utf8')
 const id=crypto.randomBytes(6).toString('hex'),name=id+'.wav'
 fs.copyFileSync(dir+'/od-turn-'+fixture+'.wav',out+'/'+name)
 rows.push({id,pass,fixture,canonical,heard,...compare(canonical,heard)})
}
assert.equal(rows.length,6)
const shuffled=rows.slice().sort((a,b)=>a.id.localeCompare(b.id))
fs.writeFileSync(out+'/INSTRUCCIONES.txt','Escucha cada archivo sin leer ninguna respuesta esperada. Transcribe literalmente lo que oyes; marca [dudoso] si no puedes distinguir una palabra. No corrijas gramática ni ortografía de oído. Usa tu ID A, B o C. No consultes a los otros oyentes. Escribe tus respuestas en RESPUESTAS.csv y entrégalas por separado. No compartas audios ni datos fuera de esta prueba.\n')
fs.writeFileSync(out+'/RESPUESTAS.csv','id,oyente,transcripcion_literal,observaciones\n'+shuffled.map(r=>r.id+',,,').join('\n')+'\n')
const key={sourceRun:48968796821,rows,adjudication:'PENDING_HUMAN',rule:'ASR flags only. Independent blind listening of all six turns. Resolve flagged words against canonical after collection, never assume ASR error; homophonic orthography cannot be distinguished acoustically. Unresolved discrepancy remains pending.'}
fs.writeFileSync('od05-key.json',JSON.stringify(key,null,2)+'\n')
console.log('OD05_FLAGS '+JSON.stringify(rows.map(r=>({pass:r.pass,fixture:r.fixture,errors:r.errors,wer:r.wer,canonical:r.canonical,heard:r.heard}))))
console.log('OD05_PACKET '+JSON.stringify({clips:rows.length,flagged:rows.filter(r=>!r.pass).length,adjudication:'PENDING_HUMAN'}))
