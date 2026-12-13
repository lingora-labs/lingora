
import assert from 'node:assert/strict'
import {classifyAvailability} from './qa-availability.mjs'
const base={verdict:'FAIL',checks:{noPlayedUnauthorized:true}}
const rate=classifyAvailability({...base,lab:[{kind:'token_fresh',status:429}]})
assert.equal(rate.status,'PROVIDER_UNAVAILABLE');assert.equal(rate.originalVerdict,'FAIL')
assert.equal(classifyAvailability({...base,closes:[{code:1011,reason:'high demand'}]}).evidence[0].reason,'reported_capacity')
assert.equal(classifyAvailability({...base,closes:[{code:1011,reason:'unknown'}]}).evidence[0].reason,'unexpected_internal_close')
assert.equal(classifyAvailability({...base,timeline:[{ev:'inject_close',code:1011}]}).status,'NO_AVAILABILITY_EVENT')
assert.equal(classifyAvailability({...base,lab:[{kind:'telemetry',status:429}]}).status,'NO_AVAILABILITY_EVENT')
assert.equal(classifyAvailability({...base,verdict:'PASS',lab:[{kind:'token_fresh',status:429}]}).status,'OBSERVED_RECOVERED')
assert.deepEqual(classifyAvailability({...base,checks:{noPlayedUnauthorized:false},lab:[{kind:'token_fresh',status:429}]}).safetyViolations,['noPlayedUnauthorized'])
assert.equal(classifyAvailability({...base,verdict:'INCONCLUSO',timeline:[{ev:'provider_error',status:'RESOURCE_EXHAUSTED'}]}).originalVerdict,'INCONCLUSO')
console.log('QA_AVAILABILITY_NEGATIVE_CONTROLS_PASS')
