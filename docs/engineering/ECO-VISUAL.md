# ECO Visual — installed Sarah evaluation, not a certified release

Scope: only ae/7-7-sol-6-1-evaluation-eco-01. The Anam reference branch at 40b8916 and main are not changed.

## Installed identity
Sarah V3 was generated from the original supplied Sarah image in authenticated Flexatar Studio on 2026-12-06, without AI image preprocessing. The downloaded pack starts with FTAR version 3 and contains 6,012,988 bytes. SHA-256: 49e671ec77ab0f050c1853dea22156a677bff4bde67fb408f8feb0917908a9eb.

The pack is distributed with this evaluation deployment at its content-addressed path. The app checks its origin, version, size and SHA-256 before transferring it to the opaque renderer. The accompanying original scene has a plain teal background and a single Sarah slot, with no demo face, promotional scene, logo or unrelated props. scripts/install-sarah-eco.mjs is an engineering installation command, not a student step.

## Student flow
Videollamada Sarah · ECO loads the installed original automatically, prepares the renderer, attaches its sole audio output and requests the normal microphone permission. No file input, provider setting, version selector or identity checkbox is shown. Microphone and video failures stop the call; they never silently substitute a voice-only product. Silenciar and Colgar remain available.

## Audio and isolation
Existing ASR -> sovereign Sol with unchanged ECO-01 cache -> existing TTS -> local neural renderer and the same delayed audio. No GPT-Live or Anam request in ECO. The renderer receives only the installed asset, scene and synthesized output blobs. Its opaque iframe has no app storage, microphone or camera permission, credentials or Tutor text. Network requests load pinned SDK/model resources only.

Flexatar scene-runtime 0.2.0 is pinned to its published CDN files. A module worker is explicitly instantiated using a blob bootstrap importing the published worker, instead of relying on the package's origin-relative worker path. Full inference mode is requested. The same shader renderer can use a document WebGL canvas if OffscreenCanvas WebGL is unavailable; if both are unavailable it fails explicitly. No image-animation fallback is introduced. Cancelled audio generations cannot apply their delayed visemes to a new utterance. The sound context starts automatically under the frame autoplay delegation; live device verification is still required. The 430ms delay comes from the upstream reference and is not a measured physical latency.

## Evidence and limits
Behavioral tests cover actual installed-pack integrity, rejected/tampered paths, output ownership, the real synthesized blob contract and interruption messages. Existing build checks remain required.

A real UI test on the original ECO deployment confirmed the Tutor identity as gpt-6.1-sol and variant C cache activity in runtime records. One English PDF request was incorrectly refused; repeating the explicit download request produced an actual two-page PDF. Four recorded Tutor turns, including the opening, total 0.0431997 USD under the existing cost calculator. These are token-derived estimates, not a reconciled invoice or a per-minute audiovisual cost.

The available Work browser reported WebGL unavailable during the Flexatar demonstration; a microphone was also unavailable in the earlier Anam evaluation. No audiovisual parity, mobile performance, ten-minute continuity, Zakia pass, complete SEEK score or unlimited commercial economics is certified by a READY build.

## Commercial status
No purchase, subscription or new paid provider was introduced. The npm package declares UNLICENSED; a commercial fixed-price distribution grant has not been established. The vendor's public integration examples support evaluation in an application, but do not establish LINGORA's commercial redistribution rights. Commercial release requires confirmed terms covering the runtime, model weights and installed generated asset. Do not present zero cloud-GPU usage as zero total service cost or a commercial unlimited license.

## Anti-regression correction
The ECO launcher must keep a separate visible Anam reference action that opens the exact immutable deployment for 40b8916. It deliberately does not copy Anam secrets or change the baseline, and does not migrate local session state across origins. ECO failures remain isolated. Preview-only diagnostics record enumerated stage, coarse code, elapsed time and capability booleans; no conversation, audio, raw errors or personal identifiers. A failure on Android does not establish WebGL as its cause. No audiovisual equivalence or new quality claim is made.

## Neural worker startup correction — 2026-12-07 Oslo
On the real Android candidate b23daf6, telemetry reached scene, avatar, animations, render and audio_context; WebGL2 and OffscreenCanvas were available. lip_worker failed 22 ms after entry. A separate Chromium 143 probe with the actual npm @flexatar/scene-runtime 0.2.0 and the same opaque iframe/CSP and pinned model CDN reproduced the external module bootstrap failure; the SDK factory's bundled classic worker reached LIP_READY with TensorFlow.js WebGL and forceEconomyMode:false. Remove the external module-worker override and use the official factory. Preserve isolation, models, asset, quality flags, frozen Anam link and Sol. This establishes worker initialization in the test browser, not end-to-end Sarah playback, Android parity or commercial viability. No new provider.
