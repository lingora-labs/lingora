# AE — EAR audit, Q1 49166489538
2026-12-13. Read-only analysis; no new provider calls, GPU, battery, app/** changes or lab branch update.

## Provenance
Run 49166489538: completed/failure; exact SHA 10d7ccea166d7ecdbeb3a7a7fa6312594f79277b (not "3f0", which is not the run head); plan and candidate-regression success, battery failure, consolidated-certification skipped (Q1). Artifact 16699010357 p0a-results, SHA256 10a71a8fb28debce9193c8c15bde503d3c54afd7670ae845f787eee5ab53f5dc, locally verified. All 12 scenario logs and 3 summaries inspected. Simulated Sol, real ear and Gemini transport, synthetic input, virtual renderer. No real Willy billing, actual heard audio or GPU timing.

## 1. Latency and adoption
For every controller turn outcome=played, match first_authorized_audio event to firstAudioMs (unique within 3 ms for all 15), compute firstAudioMs-activityEndMs; independently verify summary officialLatency. Ordinary median and nearest-rank P95. n includes played turns from failed/inconclusive scenarios; do not drop them to improve performance.

| Pass | n played | P50 ms | P95 ms | Adopted played | Non-adopted played |
|---|---:|---:|---:|---:|---:|
| 1 | 5 | 1265 | 1376 | 5 | 0 |
| 2 | 5 | 1195 | 1809 | 5 | 0 |
| 3 | 5 | 1424 | 2160 | 4 | 1 |
| Pooled | 15 | 1265 | 2160 | 14 | 1 |

| Scenario | n played | P50 ms | P95 ms | Verdicts |
|---|---:|---:|---:|---|
| delegacion | 6 | 1290.5 | 1536 | PASS/PASS/PASS |
| pausa_media_frase | 3 | 1809 | 2160 | PASS/PASS/FAIL |
| interrupcion_habla | 3 | 1163 | 1326 | INCONCLUSO/INCONCLUSO/PASS |
| cancelacion_antes_de_despacho | 3 | 1265 | 1424 | PASS/PASS/PASS |

- All 22 ledger turns: 21 speculative starts, 19 adopted, one discarded (text), one aborted (orphan); 23 simulated delegates: 21 speculative + 2 ordinary, 19 resolved + 4 aborted_settled. Adopted 19/21 (90.48%) includes five interrupted turns; not the same as 14/15 completed. All 14 non-replay played turns adopted. The only non-adopted played turn is orphan replay (pass 3 pause).
- Pass 3 cancellation: speculative first call discarded on changed text, ordinary call for same turn then cancelled, second turn adopted. Two generations for original turn; not a successful replay. One speculative per turn does not guarantee one billable generation per turn.
- Pass 3 pause: initial spec at 4859ms, resolved 5660ms, no Gemini tool_call, close 9767ms, abort signal 11157ms, automatic replay, tool_call 15743ms, ordinary dispatch 15745ms, first audio 17239ms. Availability NO_AVAILABILITY_EVENT, no provider errors, only normal close codes. Missing provider delegation observed; counterfactual "would fail equally without ear" not proven. Original speculative text "Quiero practicar. Español contigo.", recovered canonical phrase "Quiero practicar español contigo." No safety check failed; scenario criterion failed. Do not reclassify FAIL.
- First two interruption logs: renderer_drained occurs 5/4ms after first authorized audio before student_start, but renderer_interrupt had=true during later student activity. Existing exercised predicate rejects any such early drain; investigate renderer timing before concluding that barge-in failed or passed. Only 1/3 certified.

## 2. Comparable latency, signed timing and instrumentation
| Filter | Baseline run 49121699619 n/P50/P95 ms | New n/P50/P95 ms |
|---|---|---|
| Previously reported normal cohort incl fidelity (baseline only) vs Q1 official (new) | 47/2136/3490 | 15/1265/2160 |
| Same four Q1 scenarios, played, no replay | 14/2110/6199 | 14/1264/1809 |
| Same three normal scenarios (delegacion, pausa_media_frase, interrupcion_habla), played, no replay | 11/2098/2424 | 11/1263/1809 |
| Same three normal scenarios, most recent pre-ear run 49138043709 vs new | 6/2117.5/2578 | 11/1263/1809 |

Baseline archives 16680583951 and 16687920749 locally available. Matched scenario filter, not paired human/turn evidence; unequal coverage and provider variability remain. Historical 871ms reduction is arithmetic over different cohorts; comparable three-scenario reduction 835ms vs 49121699619 or 854.5ms vs 49138043709. Improvement supported, not causal isolation or integrated production proof.

Physical end estimate -> first audio: n14 P50 2180.5ms P95 2727ms; replay lacks physicalEndMs. Same three normal nonreplay: n11 P50 2180ms P95 2727ms. Not real heard audio, actual avatar or real Sol. Product P50/P95 gate not certified.

At exact SHA controller maybeEarPrefetch requires !activityOpen, activityEndMs defined and ear.commitAt; watcher polls every 50ms. No negative solStartMs-activityEndMs in any observed turn with both fields (n21, range 50..741ms); n15 played P50 51 P95 665; n14 adopted played P50 51 P95 250. Thus anticipation is relative to Gemini tool request, not local end in this candidate. Current official activityEnd->firstAudio is unaffected by future negative Sol start offsets. But run.mjs deltaMs (line 599) requires end>=start and row.playedLatency line 624 uses it for activityEndToSolStartMs: a truly pre-close dispatch would be silently omitted from that metric. Prior interval audit based on tool_call -> sol_dispatch ordered positive would also no longer apply. Additionally timings line 564 joins by toolId; speculative-* IDs differ from eventual Gemini tool IDs, so toolCallToSolDispatchMs and solDispatchToResultSentMs are null for adopted calls (e.g. pass1 delegacion). firstToolNeverDispatched/firstSolNotDelivered checks using tool IDs are also not reliable for adopted calls; current cancellation pass explicitly uses firstToolNoResult, playedAfterStudent and noOverlap.

Proposed AE follow-up (not implemented in this read-only task): signed finite delta for dispatch offset only, count early starts, keep nonnegative physical intervals, correlate by canonical turnId plus explicit speculative generationId/adoptionToolId, separate total speculative execution from post-adoption residual, count generation outcomes before billing, negative controls for negative/zero/missing times and discarded/adopted IDs. Do not change the latency denominator or relax interruption tests.

## 3. Audio sent and theoretical cost
D = last ui_phase ended minus first setup_complete, same session denominator as prior AUDIO-ALUMNO-FRACCION. E = controllerMetrics.earSentMs. openai-ear.js increments sentMs only after successful local WebSocket append (not provider billing acknowledgment). Rate $0.017/min of audio per TARIFAS.md; cost/min session = .017 * sum(E)/sum(D). Include failed/inconclusive, no imputation.

| Pass | Scenario | D ms | E ms | Started | Adopted | Actual simulated delegates |
|---|---|---:|---:|---:|---:|---:|
| 1 | cancelacion_antes_de_despacho | 24510 | 11563 | 2 | 2 | 2 |
| 1 | delegacion | 28803 | 12416 | 2 | 2 | 2 |
| 1 | interrupcion_habla | 23436 | 12885 | 2 | 2 | 2 |
| 1 | pausa_media_frase | 14031 | 3968 | 1 | 1 | 1 |
| 2 | cancelacion_antes_de_despacho | 23423 | 11563 | 2 | 2 | 2 |
| 2 | delegacion | 24601 | 12416 | 2 | 2 | 2 |
| 2 | interrupcion_habla | 23699 | 12885 | 2 | 2 | 2 |
| 2 | pausa_media_frase | 14869 | 3968 | 1 | 1 | 1 |
| 3 | cancelacion_antes_de_despacho | 27481 | 11563 | 2 | 1 | 3 |
| 3 | delegacion | 29122 | 12416 | 2 | 2 | 2 |
| 3 | interrupcion_habla | 22990 | 12885 | 2 | 2 | 2 |
| 3 | pausa_media_frase | 25181 | 3968 | 1 | 0 | 2 |

| Scope | D ms | E ms | fraction | USD/min session | USD/1000 min |
|---|---:|---:|---:|---:|---:|
| pass1 | 90780 | 40832 | 44.98% | .007646 | 7.65 |
| pass2 | 86592 | 40832 | 47.15% | .008016 | 8.02 |
| pass3 | 104774 | 40832 | 38.97% | .006625 | 6.63 |
| All 12 | 282146 | 122496 | 43.42% | .007381 | 7.38 |
| Three normal scenarios | 206732 | 87807 | 42.47% | .007221 | 7.22 |
| PASS scenarios only | 209830 | 92758 | 44.21% | .007515 | 7.52 |

Total theoretical STT charge for this run 122496/60000*.017=$0.0347072. Full conversation budget $20/1000 min leaves $12.62 using pooled Q1 fraction, versus $14.11 under previous 34.64% historical VAD estimate. Shorter sessions and different workload alter denominator; not proof of worse gate. No invoice reconciliation. Actual Sol, cancellations, GPU, Gemini and human voice not measured. Q2 and billing experiment require DAE coordination, not launched by AE.

## Verdict
Latency gain in simulated-Sol Q1 supported; certification Q1 failure, not release. Keep candidate for testing, verify actual cancellation/persistence, interrupted audio and lexical/acoustic fidelity with real Willy before release. Fix timing instrumentation before claiming pre-close gains; no actual product change in this commit.
