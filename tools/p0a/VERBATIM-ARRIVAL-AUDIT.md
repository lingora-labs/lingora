# AE — VERBATIM arrival versus acoustic end (path A)
2026-12-13. Read-only analysis of existing ZIP artifacts, no live execution, provider call or GPU. Design reference: docs/engineering/CAMINO_B_DISENO.md at 135cc41.

## Method
Four recent triple battery artifacts, SHA256 verified locally: run 49115775555 / artifact 16678926317 (f97af6bebea9dbf94f6d82c6ae014659263b65cc12b55e09f86fa0849a6e8f86); 49121699619 / 16680583951 (cded5c56cf314a9f5fe3ae4afc53bdb18727527e0fe33f0829ab44ce9a069206); 49128752930 / 16683044957 (ab3919c14a8de92362287cb6038fcd11d35df5ccd5ab8cd3d49134fc83d99add); 49138043709 / 16687920749 (ba5bc270541496e4dac1f565dae16bc9a6157c34dfc98f9cf138141a7e0aa5ca).
All available pass summaries manualNative=true, verbatimProbe=false (CLI flag); manual mode also requests verbatimProbe:true and manualProbe:true in token POST. In run.mjs line 159 at f5f56f5, verbatim_input logs every serverContent.inputTranscription.text string when VERBATIM or MANUAL; no explicit requirement for finished=true. No offsets or finished flags present in eligible observations. This is timing of first nonempty received transcript, not verified partial or final transcript. Clock uses harness event t and controller acoustic timestamps as in prior audits, not hardware speech end.

Select delegacion and fidelity_* logs, all observed turns regardless of verdict; exclude replayOf/replayAttempted and missing physicalEndMs/activityEndMs; match first nonempty verbatim_input within activityStartMs..finishedMs (no ambiguous multi-event matches). Excluded turns respectively 14/0/2/2; missing scenarios from truncated batteries are not imputed. P50 ordinary median, P95 nearest rank. All times milliseconds; positive = after reference. n is observations, not independent humans.

| Run | Scenario group | n | First transcript minus acoustic end P50 | P95 | First transcript minus activityEnd P50 | P95 |
|---|---|---:|---:|---:|---:|---:|
| 49115775555 | delegacion | 6 | 1319 | 1341 | 210 | 231 |
| 49115775555 | fidelity_* | 26 | 1291.5 | 1321 | 182 | 211 |
| 49115775555 | Total | 32 | 1296 | 1325 | 186 | 215 |
| 49121699619 | delegacion | 6 | 1385 | 1392 | 275 | 283 |
| 49121699619 | fidelity_* | 36 | 1313.5 | 1391 | 204.5 | 282 |
| 49121699619 | Total | 42 | 1318.5 | 1392 | 209 | 283 |
| 49128752930 | delegacion | 4 | 1105.5 | 1124 | 188.5 | 206 |
| 49128752930 | fidelity_* | 23 | 1095 | 1118 | 177 | 202 |
| 49128752930 | Total | 27 | 1098 | 1124 | 182 | 206 |
| 49138043709 | delegacion | 3 | 1124 | 1156 | 206 | 239 |
| 49138043709 | fidelity_* | 24 | 1102.5 | 1167 | 185.5 | 249 |
| 49138043709 | Total | 27 | 1105 | 1167 | 186 | 249 |

All 128 eligible turns have exactly one nonempty inputTranscription event, all after activityEnd; 0/128 before acoustic end, 0/128 within 350 ms of acoustic end, 0/128 before activityEnd. All startOffset/endOffset/finished absent/null (not evidence of finalized status). 127/128 played. Minimum first-event acoustic delta 1060 ms (latest run), maximum 1476 ms (49121699619).
At effective 900 ms closure (last two runs), observed transcript arrives median 1098/1105 ms after acoustic end. First transcript to actual Sol dispatch median 660/605 ms, P95 2215/2032 ms (27 each); not an automatically recoverable saving: this interval also includes tool receipt/acoustic evidence and authority checks. Earlier 1100 ms runs: first transcript to Sol median 686 (n31) /634.5 (n42), P95 846/2035.

## AE verdict
The premise that current Gemini VERBATIM provides a partial transcript usable at +350ms is not supported by the measured transport. True first-partial P50/P95 = NOT MEASURED, n=0 identifiable incremental streams in this cohort. Do not subtract the projected 0.57s closure and 0.81s dispatch delay on the assumption that text is already ready. These data do not establish provider inability to stream partials in another configuration. They do establish no observed early transcript in this setup.

Recommend a focused, pre-authorized measurement of actual incremental arrival and stability before building speculative real-Sol dispatch. If testing with simulated Sol, measure first event, revision/extension, last acoustic end, transcript finalization and tool receipt. Include human speech when authorized and contrast 700ms pause, resumed speech/negation, correction of intention, pronunciation evidence, and interruption. Retain complete utterance and acoustic authority, no persistence or playback of provisional output, and no duplicate billed generation without explicit budget. If no early transcript exists, investigate shortening post-transcript path while retaining acoustic evidence, rather than inventing a partial. The economic comparison A/B remains projection, not a proven saving. No change to call code or candidate selection by AE.
