# AE — Normal-flow latency audit
Date 2026-12-13. Source: run 49121699619, commit 2c9c5440ecdba3b2576391335d5fea0700894b4e, artifact 16680583951, ZIP SHA256 cded5c56cf314a9f5fe3ae4afc53bdb18727527e0fe33f0829ab44ce9a069206 (locally verified). Read all three pass-*/scenario/log.json files. No new execution, provider or GPU call.

## Selection and statistics
Include played turns in delegacion, pausa_media_frase, interrupcion_habla and fidelity_*. Exclude replayOf/replayAttempted; fidelity must have exactly one turn. Retain ordinary second turns of delegacion and successful post-interruption turns of interrupcion_habla because these scenarios explicitly test them. Also show strict first-turn-only sensitivity to resolve ambiguity. Include played turns from failed scenarios (13) to avoid survivorship bias. Third pausa attempt has no turn; not imputed. P50 = ordinary median; P95 = nearest rank ceil(.95*n), consistent with T1. All units ms.

| Cohort | n | activityEnd→firstAudio P50 | P95 | student_end→activityEnd P50 | physicalEnd→activityEnd P50 | physicalEnd→firstAudio P50 | P95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| All requested | 47 | 2136 | 3490 | 663 | 1110 | 3245 | 4600 |
| delegacion | 6 | 2161.5 | 2287 | 715 | 1109 | 3270.5 | 3396 |
| pausa_media_frase | 2 | 2092 | 2098 | 1109.5 | 1109.5 | 3201.5 | 3208 |
| interrupcion_habla | 3 | 2122 | 2424 | 726 | 1110 | 3232 | 3533 |
| fidelity_* | 36 | 2151 | 5609 | 651.5 | 1110 | 3260.5 | 6717 |
| Strict first turn only | 41 | 2144 | 3490 | 661 | 1110 | 3253 | 4600 |
| delegacion + pausa | 8 | 2092 | 2287 | 725.5 | 1109 | 3201.5 | 3396 |
| PASS scenarios only (sensitivity, not primary) | 34 | 2117 | 3490 | 682 | 1110 | 3226 | 4600 |

| Pass | n | closure→audio P50 | P95 | physical→audio P50 | P95 |
|---|---:|---:|---:|---:|---:|
| 1 | 16 | 2023.5 | 2310 | 3134 | 3420 |
| 2 | 16 | 2252.5 | 8459 | 3363.5 | 9569 |
| 3 | 15 | 2158 | 3490 | 3268 | 4600 |

All 47 turns uniquely matched to the most recent student_start before activityEnd and its student_end with matching utterance id, no ambiguity. student_end is the end of the PCM fixture (may contain trailing silence), NOT physical end of voice. Actual controller physicalEndMs is local acoustic last-voice estimate, not human observation. Fixture end→first audio P50 2837/P95 4173. PhysicalEnd→first audio P50 3245/P95 4600, simulated renderer and Sol. Do not equate first PCM to heard audio. Quantiles are computed on per-turn differences, not sums of quantiles.

## Important revision discrepancy
At exact source SHA 2c9c5440ecdba3b2576391335d5fea0700894b4e, app/beta/voice/gemini-sarah-session.js line 17 is const PHYSICAL_QUIET_MS=1100. Observed physicalEnd→activityEnd P50/P95 1110/1110 ms (n=47), including both successful pause turns (1109,1110). This run is NOT evidence of 900ms effective closure. Check the actual executed source and parameter before claiming T2 at 0.9s; no change authorized in this audit.

## Architecture recommendation (no implementation)
Measured per-turn segment medians/P95 for 47: activityEnd→solStart 846/2225; simulated Sol 800/801; solResult→firstAudio 433/1583. This supports prototyping B with native listening and a single author (Willy), but does not establish a real latency floor. Measure physicalEnd→first stable transcript→Sol dispatch→first semantically complete speakable segment→first TTS PCM→first audible playback→first synchronized motion. Stream TTS from stable Willy sentence/segment boundaries, with no second author or speculative unapproved spoken content. Run TTS and avatar prewarming in parallel; avoid making avatar generation a serial audio gate unless sync requires it. Use turn IDs and cancel generation/audio/render queues atomically on barge-in. Compare paired same-fixture A/B, retain separate stress gates; report missing audio and interruption failures alongside P50/P95/n so faster failures cannot improve score. Preserve model, prompt, tool set, pedagogy and memory. Do not authorize GPU or change closure here.
