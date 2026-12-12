// First P0-B archive audit: genuine provider diagnostics vs predeclared synthetic labels.
// Offline only. Ground truth labels from historical scenario, NOT independent human phonetic verification.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]??'p0b-archive'
const scenarios=[
 {name:'pronunciation_reference',targets:[{fixture:6,word:'pretérito',syllables:4,index:2},{fixture:7,word:'escribí',syllables:3,index:3}]},
 {name:'pronunciation_focus',targets:[{fixture:12,word:'favorita',syllables:4,index:2},{fixture:13,word:'favorita',syllables:4,index:3}]}
]
const norm=s=>typeof s==='string'?s.normalize('NFC').toLocaleLowerCase('es'):null
const fields=e=>e?{status:e.status??null,source:e.source??null,word:e.word??null,feature:e.feature??null,focus:e.focus??null,stress:e.stress??null}:null
const rows=[]
for(let pass=1;pass<=3;pass++)for(const sc of scenarios){
 const j=JSON.parse(fs.readFileSync(root+'/pass-'+pass+'/'+sc.name+'/log.json'))
 assert.equal(j.ref,'0725a018ddc0aa1e6b61deb1a5af87fe70386c30')
 for(const target of sc.targets){
  const step=j.pronunciationSteps?.find(s=>s.fixture===target.fixture),sol=j.sol?.find(s=>s.turnId===step?.finalId)
  const final=fields(sol?.acousticReport),raw=fields(j.timeline?.find(e=>e.ev==='tool_call'&&e.id===sol?.toolId)?.acousticDiagnostic)
  const failures=[]
  if(!step||!sol)failures.push('missing_turn_or_receipt')
  if(final?.status!=='observed')failures.push('not_observed')
  if(final?.source!=='current')failures.push('wrong_source')
  if(norm(final?.word)!==norm(target.word))failures.push('wrong_word_or_missing')
  if(final?.feature!=='stress')failures.push('wrong_feature_or_missing')
  if(norm(final?.focus?.word)!==norm(target.word)||final?.focus?.feature!=='stress')failures.push('wrong_focus_or_missing')
  if(final?.stress?.syllableCount!==target.syllables)failures.push('wrong_syllable_count_or_missing')
  if(final?.stress?.heardStressIndex!==target.index)failures.push('wrong_heard_stress_or_missing')
  // For forensic display only: accents in reported word may differ from canonical spelling;
  // original scenario uses its own sameNativeTargetWord matcher, so this is not replacement verdict.
  const row={pass,scenario:sc.name,fixture:target.fixture,originalVerdict:j.verdict,target,step:step??null,raw,final,failures,classification:failures.length?'diagnostic_mismatch':'diagnostic_match',replay:!!step?.originalId&&step.originalId!==step.finalId}
  rows.push(row);console.log('P0B_AUDIT '+JSON.stringify(row))
 }
}
const counts={};for(const r of rows)for(const f of r.failures)counts[f]=(counts[f]??0)+1
const summary={sourceRun:48528634806,sourceJob:149089915328,sourceArtifact:16400573166,rows:rows.length,diagnosticMatches:rows.filter(r=>r.classification==='diagnostic_match').length,replays:rows.filter(r=>r.replay).length,counts,scope:'archived synthetic labels; not independent phonetic ground truth, no new model calls, original verdicts preserved'}
fs.writeFileSync('p0b-archive-audit.json',JSON.stringify({summary,rows},null,2)+'\n');console.log('P0B_SUMMARY '+JSON.stringify(summary))
