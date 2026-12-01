// CALL acoustic correction: deterministic code-level checks only (not a physical microphone PASS).
import assert from 'node:assert/strict'
import Module from 'node:module'
process.env.OPENAI_API_KEY = 'sk-test-only'
process.env.OPENAI_MAIN_MODEL = 'gpt-5.6-sol'
const requests = []
const original = Module._load
class FakeOpenAI {
  chat = { completions: { create: async (req) => {
    requests.push(req)
    if (req.model === 'gpt-audio-1.5') return { choices: [{ message: { content: JSON.stringify({ audible: true, observed: 'Stress audibly falls on the last syllable instead of the penultimate syllable.', uncertainty: 'Short clip; no phonetic score.' }) } }] }
    const n = requests.filter(r => r.model === 'gpt-5.6-sol').length
    return (async function* () {
      if (n === 1) {
        yield { model: 'gpt-5.6-sol', choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_listen', function: { name: 'inspect_speech_audio', arguments: '{"source":"previous"}' } }] } }] }
      } else {
        yield { model: 'gpt-5.6-sol', choices: [{ delta: { content: 'Escuché una acentuación diferente; practiquemos con calma.' } }] }
      }
    })()
  } } }
}
Module._load = function(name, ...args) { if (name === 'openai') return FakeOpenAI; return original.call(this,name,...args) }
const { load } = await import('./_ts-loader.mjs')
const P = load('lib/voice/call/protocol.ts')
const A = load('server/tools/speech-perception.ts')
const M = load('server/mentors/mentor-engine.ts')

const chunk = new Int16Array(24000).fill(1200)
const wavBase64 = P.pcm16ChunksToWavBase64([chunk])
const wav = Buffer.from(wavBase64,'base64')
assert.equal(wav.toString('ascii',0,4),'RIFF')
assert.equal(wav.toString('ascii',8,12),'WAVE')
assert.equal(wav.readUInt32LE(24),24000)
assert.equal(wav.readUInt16LE(34),16)
assert.equal(wav.readUInt32LE(40),48000)
assert.equal(P.pcm16ChunksToWavBase64([]),'')
assert.equal(P.pcm16ChunksToWavBase64([new Int16Array(P.CALL_SAMPLE_RATE * (P.CALL_ACOUSTIC_MAX_SECONDS + 1))]),'')
const correct = { wavBase64, transcript:'Me gustaría viajar a Toronto.' }
assert.deepEqual(A.validateSpeechSample(correct),correct)
assert.equal(A.validateSpeechSample({ ...correct, wavBase64: wavBase64.slice(4) }),null)
assert.equal(A.validateSpeechSample({ ...correct, wavBase64:'a'.repeat(1000000) }),null)
const wrongRate=Buffer.from(wav);wrongRate.writeUInt32LE(48000,24)
assert.equal(A.validateSpeechSample({ ...correct, wavBase64:wrongRate.toString('base64') }),null)
assert.ok(A.sanitizeSpeechSamples({ previous:correct, current:{bad:true} }).previous)
assert.equal(A.sanitizeSpeechSamples({ previous:{bad:true} }),undefined)
const observation=await A.observeSpeechAcoustics({ previous: correct },'previous')
assert.equal(observation.status,'ok');assert.equal(observation.source,'previous')
assert.equal(requests[0].model,'gpt-audio-1.5')
assert.equal(requests[0].store,false)
assert.equal(requests[0].messages[1].content[1].type,'input_audio')
assert.equal(requests[0].messages[1].content[1].input_audio.data,wavBase64)
assert.equal((await A.observeSpeechAcoustics(undefined,'current')).status,'unavailable')

// Actual Tutor stream: the Tutor elects to use the sensor, sees its result, and authors its own reply.
requests.length=0
const s = await M.getMentorResponseStream({
  request: { message:'Corrige la pronunciación de lo que dije antes.', voice: {
    transcript:'Corrige la pronunciación de lo que dije antes.',
    uncertain:[],asrModel:'live-transcribe',asrMs:100,
    speechSamples:{previous:correct}
  } },
  state: { tokens:4,interfaceLanguage:'es',activeMode:'free',mentorProfile:'Sarah',level:'A2' }
})
let answer=''
for await (const delta of s) answer+=delta
assert.match(answer,/Escuché una acentuación/)
assert.equal(s.servedModel,'gpt-5.6-sol')
const tutorReqs = requests.filter(r=>r.model==='gpt-5.6-sol')
assert.equal(tutorReqs.length,2,'same Tutor does the follow-up after one sensor call')
assert.ok(tutorReqs[0].tools.some(t=>t.function?.name==='inspect_speech_audio'))
assert.ok(tutorReqs[1].messages.some(m=>m.role==='tool' && String(m.content).includes('Stress audibly')))
assert.equal(requests.filter(r=>r.model==='gpt-audio-1.5').length,1,'one acoustic query, no continual listening cost')
assert.ok(!JSON.stringify(tutorReqs).includes(wavBase64),'raw sound not inserted in Tutor text messages')
console.log('PASS CALL acoustic: WAV validated, ephemeral samples bounded, single Tutor author and on-demand evidence observed')
