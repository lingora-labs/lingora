# AE — L2 effective closure validation (900 ms)
2026-12-13. Read-only audit of existing runs; no new battery, GPU or paid model call.

Sources: baseline run 49121699619, commit 2c9c5440ecdba3b2576391335d5fea0700894b4e, artifact 16680583951, SHA256 cded5c56cf314a9f5fe3ae4afc53bdb18727527e0fe33f0829ab44ce9a069206. Candidate run 49128752930, commit f5f56f5f83c08630969c2dfad7d6d747db03e6e9, artifact 16683044957, SHA256 ab3919c14a8de92362287cb6038fcd11d35df5ccd5ab8cd3d49134fc83d99add. Both archive hashes verified locally. Candidate regression build success; live battery and consolidated certification failure.

## Same filter as prior closure comparison
Read pass-*/scenario/log.json; include played turns from delegacion, pausa_media_frase, interrupcion_habla, fidelity_* (exactly one turn in fidelity); exclude replayOf/replayAttempted, invalid/missing timestamp pairs, negative differences. Metric activityEndMs - physicalEndMs (local acoustic last-voice estimate). Median in ms. Include played turns even in failed scenarios. No imputation.

| Cohort | Baseline median | n | Candidate median | n | Delta ms |
|---|---:|---:|---:|---:|---:|
| delegacion | 1109 | 6 | 917 | 4 | -192 |
| pausa_media_frase | 1109.5 | 2 | 916 | 1 | -193.5 |
| interrupcion_habla | 1110 | 3 | 916.5 | 2 | -193.5 |
| fidelity_* | 1110 | 36 | 917 | 23 | -193 |
| Total | 1110 | 47 | 917 | 30 | -193 |

Baseline range 1107–1112 ms; candidate 915–918 ms. Baseline pass counts 16/16/15, medians 1110/1110/1109. Candidate counts 16/14/0, medians 917/917/N/A. Candidate third pass stopped after first scenario due to provider_error_or_unexpected_close. No third-pass played observation under same filter; explicitly not a complete triple battery. For matched first two passes only: baseline n32 median 1110, candidate n30 median 917. Observed change -193 ms (96.5% of target -200 ms). Effective closure reduction PASS on observed cohort, not a release certificate.

Code at exact candidate SHA: app/beta/voice/gemini-sarah-session.js lines 17–19,101,462 separate PHYSICAL_QUIET_MS=1100 recovery guard and TURN_END_SILENCE_MS=900 local VAD; lib/voice/call/gemini-protocol.ts restores automatic silenceDurationMs:1100. manualNative true in all summaries.

## T2 — 700 ms mid-sentence pause
| Pass | Recorded verdict | Closure delta | Evidence |
|---|---|---:|---|
| 1 | PASS | 916 ms | One activity start/end, one Sol call/result, full phrase, audio 2480 ms authorized, drained, played. |
| 2 | FAIL | N/A | Token HTTP 429 retry_in_ten_seconds; no setup, no speech/turn or tool call. Not exercised. |
| 3 | FAIL | 917 ms (not included in played cohort) | One activity start/end, full phrase, one call/result; 760 ms authorized played audio then socket 1011 at t=9131 (provider high demand), outcome gemini_disconnected; no completed turn. |

Pass 1 student_end 3542, activityEnd 4458, Sol dispatch 5470, first audio 6706; pass 3 student_end 3605, activityEnd 4522, Sol dispatch 5218, first audio 7357. Both exercised attempts delivered exact phrase "Quiero practicar español contigo." to Sol; no early closure or duplicate delegation observed. Official T2 is 1/3 PASS, 2 FAIL. Acoustic pause subgate observed 2/2 exercised, not equivalent to T2 3/3. Third pass disconnect reason explicitly reports high demand; no claim that every other failure is provider-caused.

## Regression limits and decision
Candidate 57 recorded scenario attempts (28+28+1): 40 PASS, 14 FAIL, 3 INCONCLUSO. Baseline 84: 61 PASS, 22 FAIL, 1 INCONCLUSO. Not comparable as aggregate rate: incomplete third pass. In pass 1 interrupcion_habla became INCONCLUSO (activity_start, played), turno_huerfano INCONCLUSO; native_topic_switch failed again. Pass 2 turno_huerfano INCONCLUSO. Absence of regressions not certified. Do not treat unavailable cases as PASS or as proof of cut speech.

Recommendation: keep 900 ms only as an experimental candidate, not a release decision; DAE to apply existing gate and decide rollback if necessary. A targeted T2 triple under unchanged SHA, with token rate-limit coordination and explicit infrastructure failure classification, is the smallest next test; then complete the required regression battery. Do not loosen safety or drop failures. No new run launched by AE.
