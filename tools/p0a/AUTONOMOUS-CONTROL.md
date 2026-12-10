# AE–DAE decision — 2026-12-10
Base d5510f758e9d5a49f7e9d16d720423b9fe5729b8. Isolated branch ae/7-7-gemini-autonomous-control. No production, no ECO A/ECO 2/Anam changes. 1100 ms and 350 ms controller unchanged. No filler/early acknowledgement or authority change. No live battery until the actual Google project free quota and disabled billing are independently documented. The new server switch is OFF by default; do not set it based only on the request flag freeProject. No GPU or paid Sol.

Control: same model gemini-3.8-live, Aoede, verbatim/manual boundary setup, same student1/2 WAVs, 48 kHz/1024 frame cadence, 1100 ms end silence. Separate provider-only control, no Sol, no evaluation of pedagogy, no comparison against a different fixture or clock. Existing full battery remains required in three consecutive runs, not retry-to-green. Sol-specific cases are not applicable to the control.

Measurement: T0 last voiced fixture frame (energy >0.0001, 1024 samples, timestamp in same clock; quantization ~21.3ms, not human-annotated ground truth). L1 first audible audio, L2 first meaningful audible content, L3 response completion, L4 interruption to audible stop. Virtual PCM scheduling must be labelled a proxy. L2 requires independent content-onset annotation tied to the audio clock; null when unavailable. P0-C certification exclusively L2 P50<=2000/P95<=3000 with real Sol and actual playback; no filler can meet it. Legacy 3499ms is simulated, not L2 certification.

Dashboard provenance, no cross-family aggregate percentages:
- 0725a01 / 48528634806: P0-A 9/11; P0-B 0/2; fidelity 25/36; voice availability 36/36; Morocco 6/6; thematic transport 3/3; lost-activity recovery 3/3. 57/78 is raw mixed test accounting only, not a product metric.
- 2801953 / 48436439518: cumulative stability 29/33 (historical, not inherited).
- d5510f7 / 48540398964: offline regression/build PASS; live battery skipped. Level A controller identical to 0725a01. Deterministic 10/10 is historical evidence, not a new run.
- 7da97e0 / 48536917981: 850ms discarded; 8 PASS / 3 FAIL / 15 NOT RUN; not added to certification.

External: Cekura CK-Task = replayed audio from real task calls, not live human callers. Separate simulated caller bank. Each external metric requires exact bank, date, source and definition. Gemini 4 Live provider claim not comparable, no migration. IMTalker code/weights declared licenses do not establish training-data rights or transitive commercial clearance. GPU requires CEO approval.

Runner: `node tools/p0a/autonomous-control.mjs` performs offline fixture preflight; `--live` additionally requires independently verified free-project switch on client and isolated Preview, exact candidate SHA and existing private PIN. Runs ordinary fixtures 1 and 2 once with the existing PCM encoder/VAD and shared WAV parser; no automatic retries. Run three consecutive identical comparisons only after quota clearance. Writes per-turn WAV, PCM timing and null L1–L4 where no audible measurement exists. L2 annotation/real playback remains outstanding. Do not interpret provider-only timing as a product result.
