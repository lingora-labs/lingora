# AE — VERBATIM / tool receipt / dispatch interval audit
2026-12-13. Existing artifacts only; no provider call, new battery, GPU, product code change or lab branch update.

## Evidence and method
Run/artifact SHA256 pairs, independently rechecked:
- 49115775555 / 16678926317: f97af6bebea9dbf94f6d82c6ae014659263b65cc12b55e09f86fa0849a6e8f86
- 49121699619 / 16680583951: cded5c56cf314a9f5fe3ae4afc53bdb18727527e0fe33f0829ab44ce9a069206
- 49128752930 / 16683044957: ab3919c14a8de92362287cb6038fcd11d35df5ccd5ab8cd3d49134fc83d99add
- 49138043709 / 16687920749: ba5bc270541496e4dac1f565dae16bc9a6157c34dfc98f9cf138141a7e0aa5ca

Read all available pass-*/delegacion/log.json and pass-*/fidelity_*/log.json. Select played turns without replayOf/replayAttempted, with activityStartMs/activityEndMs/physicalEndMs/finishedMs. Match one sol_dispatch by turnId, one consultar_sol tool_call by toolId, first nonempty verbatim_input in same connection during turn. All selected turns have exactly one such transcript and nonnegative ordered intervals. Exclude 11 non-played and 8 replay turns (per run respectively 9/6, 0/0, 1/1, 1/1); no ambiguous or unmatched selected turns. n=127, not independent human speakers. Synthetic audio, manual native mode, simulated Sol. These clocks are harness/controller millisecond timestamps, not physical playback. P50 ordinary median, P95 nearest rank.

## Results (ms)
Each cell is P50 / P95. Each row has same n for all intervals.

| Run | n | activityEnd → verbatim_input | verbatim_input → tool_call | tool_call → sol_dispatch | activityEnd → sol_dispatch |
|---|---:|---:|---:|---:|---:|
| 49115775555 | 31 | 188 / 215 | 686 / 846 | 0 / 1 | 873 / 1078 |
| 49121699619 | 42 | 209 / 283 | 634.5 / 2035 | 0 / 1 | 845.5 / 2225 |
| 49128752930 | 27 | 182 / 206 | 660 / 2215 | 0 / 1 | 855 / 2380 |
| 49138043709 | 27 | 186 / 249 | 605 / 2032 | 0 / 1 | 803 / 2200 |
| Pooled | 127 | 193 / 273 | 644 / 2035 | 0 / 1 | 848 / 2225 |

Pooled ranges: activityEnd→text 145–366; text→tool 373–4614; tool→dispatch 0–3 ms. 127/127 text→tool >=250ms. 0/127 finished:true, 0/127 finished:false, 127/127 null/missing; cannot infer transcript finality from absent flag. No evidence of incremental transcripts in cohort. Quantiles computed independently, not additive. Latest text→dispatch P50=605, P95=2032.

## Architectural implication
At corrected design revision 628e04a, app/beta/voice/gemini-sarah-session.js lines 117–137 implement manualTranscript and verifiedWords: text must be nonempty and either finished===true or >=250ms since last fragment. Line 448 invokes verifiedWords from the tool handling path (after receipt of consultar_sol), not as an unconditional 250ms sleep after receipt. In all 127 historical observations the sole transcript was already >=373ms old when tool_call arrived. Actual dispatch follows tool receipt within 0–3ms. Thus removing the 250ms guard cannot recover 250ms on these observed normal turns. The earlier assumption of 250ms saving is not supported; this does not establish timing in other modes or pathological fragmented inputs. The wait remains a correctness guard if fragments arrive late. Do not remove without independent evidence; keep acoustic/semantic checks.

The measurable normal-path delay is provider transcript→tool receipt (P50 644ms, P95 2035ms pooled). Distinguish provider/tool generation from client processing; no claim of internal provider cause. Recommend DAE focus on authorized separate listening experiment and evaluate the earliest stable complete text, not merely first token, while preserving acoustic evidence for pronunciation and single-author Willy. Any independent text-first dispatch must be assessed against the existing native acoustic contract, persistence and cancellation before implementation. AE has not launched tests or spent any of the CEO's authorization.
