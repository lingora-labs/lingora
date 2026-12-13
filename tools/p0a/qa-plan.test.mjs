
import assert from 'node:assert/strict'
import {parsePlan,REQUIRED} from './qa-plan.mjs'
assert.equal(REQUIRED.length,28)
assert.equal(new Set(REQUIRED).size,28)
assert.deepEqual(parsePlan('[q0]'),{level:'q0',passes:0,scenarios:[]})
assert.equal(parsePlan('[q2]').passes,1)
assert.equal(parsePlan('[qa-triple]').passes,3)
assert.deepEqual(parsePlan('note [q1:pausa_media_frase,delegacion]'),{level:'q1',passes:3,scenarios:['pausa_media_frase','delegacion']})
for(const bad of ['', '[q1]', '[q1:]', '[q1:inventado]', '[q1:delegacion,delegacion]', '[q1:delegacion;echo]', '[q0] [qa-triple]', '[q2] [q2]'])assert.throws(()=>parsePlan(bad))
assert.equal(parsePlan('[qa-triple]',true).passes,0)
console.log('QA_PLAN_NEGATIVE_CONTROLS_PASS')
