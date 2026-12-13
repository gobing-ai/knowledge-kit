# Narration-led AI video workflow evaluation

## Recommendation

Adapt Oil's narration-first, template-driven short-video process into knowledge-kit's existing standalone video generation and publishing path. A local-first editorial brief should turn pre-recorded narration and reusable still assets into a verified vertical MP4, with scene changes tied to spoken cues. Validate that seam before adding TTS authoring, browser demos, or scheduled publishing.

## Scores

| Dimension | Score (0–5) | Rationale |
|---|---|---|
| Urgency | 2 | A standalone render workflow already exists and has no documented production outage. |
| Necessity | 4 | Before this change, operators had to time or edit cuts manually to match the narration. |

## Article evaluation

| Stage | Adopt | Evidence and limits |
|---|---|---|
| Topic and script | Use Desk/source material for original explainers and review narration for facts, pronunciation, and pacing. | The source is a creator case study. Its writing heuristics are Chinese-language house rules and its model rankings have no reproducible benchmark. |
| Voice and timing | Treat final audio as the clock. Use the existing transcription seam for the local slice. | Provider timestamps are useful when available, but token boundaries and units differ. Transcription can miss a phrase; surface this before rendering. |
| Storyboard | Constrain output to reviewed templates and anchor scene changes to unique spoken phrases; use a fixed first scene. | A voice retake can change timing without reauthoring cues. If a phrase is removed, repeats, or moves out of order, the brief needs review. Desk's existing storyboard describes shots and reference art rather than final motion timing. |
| Browser demo | Later support checked-in local demos or supplied recordings as media. | Deterministic capture needs controlled time, loaded fonts and assets, and reproducible input events. Wall-clock screen capture and arbitrary live web pages are unstable inputs. |
| Render | Reuse the pinned Remotion composition and maintain the current 1080×1920, 30 fps handover. | Oil reuses a private native renderer; its reported 60 fps and cost omit comparable baselines and leave the case for a second compositor unproven. Measured render time and editorial quality are the useful comparisons. |
| QC | Combine existing probe and freshness checks with cue validation and human review of actual output. | A probe can verify geometry, codecs, duration, and track presence; it cannot establish perceptual sync, readable text, factual accuracy, or aesthetics. Stable synthetic fixtures can verify known cut points. |
| Human review | Inspect a preview or a sampled contact sheet before publishing, especially for pronunciation, pacing, UI readability, and captions. | The author's growing check suite reflects recurring defects but provides no independent failure-rate results. |
| Publish and learn | Reuse the verified bundle and channel approval policy. Later collect comparable channel snapshots by time since posting and track retention/completion with source and sample size. | One breakout and subsequent weak posts provide no causal evidence for quality or scheduler frequency. Avoid tuning decisions from raw views across platforms or isolated posts. |

[Oil Book’s original article](https://book.oiloil.org/blog/ai-video-automation-framework).

## Premises

- The standalone path resolves portable inputs, submits a durable render job, verifies the output, and freezes a publish bundle. [Standalone workflow](../../plugins/kk/workflows/kk-video-generate.yaml).
- The generator obtains word timestamps from the sliced narration. [Caption alignment](../../plugins/generations/video-gen/src/captions.ts).
- Desk owns shot prompts and reference art. [Desk storyboard](../../apps/cli/src/desk/storyboard.ts).
- An existing solo-podcast run can supply narration WAV. A future script-to-video entry can reuse the voice generator with a video-length script and pass the resulting WAV to the same brief. [Solo podcast workflow](../help/solo-podcast-workflow.md).
- Existing geometry and publishing metadata can be preserved; media/voice/font rights and Remotion eligibility depend on the operator's use.

## Pros

- The local workflow can retime automatically on narration retakes that preserve the cue text.
- Existing audio, captions, provider routing, job persistence, publish verification, and error handling can carry the additional brief data.
- A constrained brief avoids executing model-generated code during rendering.

## Cons

- Speech recognition errors, CJK segmentation, and repeated words can prevent a match. Cue validation must identify the specific phrase and reject ambiguous plans.
- Static editorial templates will have less expressive range than the author's renderer. The first slice should demonstrate the real retake path before adding visual formats.
- A 30 fps probe cannot assess scene quality or retention. Review a representative clip, and scope any platform growth experiment separately.

## Renderer and capture options

1. Keep Remotion and add a typed optional scene order. This has the lowest integration cost and retains current provider paths. Remotion Company License eligibility needs checking for the actual operator. [Remotion licensing](https://www.remotion.dev/pricing).
2. Prototype HyperFrames for a future HTML-motion use case. Its Apache-2.0 license and seekable HTML are attractive, but browser capture, template tooling, packaging, and regression checks would add a second runtime path. Compare the same fixture on both before any adoption. [HyperFrames](https://github.com/heygen-com/hyperframes), [deterministic rendering guide](https://github.com/heygen-com/hyperframes/blob/main/docs/concepts/determinism.mdx).
3. Build a custom compositor only against a measured render constraint. Playwright's controlled clock can support a demo pilot and FFmpeg already covers media inspection; neither solves editorial direction. [Playwright Clock](https://playwright.dev/docs/clock), [ffprobe](https://ffmpeg.org/ffprobe.html).

The pinned Faster Whisper worker is the baseline for timing. If review shows persistent timing errors, compare word timestamps from the voice provider or WhisperX alignment against manually marked cuts on the same clips. The first release keeps the current dependency and timestamps. [Faster Whisper](https://github.com/SYSTRAN/faster-whisper), [WhisperX](https://github.com/m-bain/whisperX).

For a future media quality gate, use FFmpeg freeze and silence detection as review signals calibrated to the template. A deliberately held illustration or a narration pause can be valid, so keep those signals advisory until false positives are measured. Maintain human checks for text legibility, pronunciation, and whether the scene illustrates the intended point. [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html).

For distribution, start with the existing `desk-video` targets for YouTube, Bilibili, and WeChat Channels. Oil's MIT-licensed uploader is a useful reference for channels such as Douyin. It defaults to draft preparation and reports limited current multi-platform regression evidence. If a new channel is selected, test the draft flow against the existing publish contract before adding automation. [Knowledge-kit video preset](../../plugins/kk/publish-presets/desk-video.json), [Oil's publisher documentation](https://book.oiloil.org/skills/video-publisher-skill).

## Rollout and evaluation

1. Use the [local editorial brief example](../../plugins/generations/video-gen/README.md#narration-led-editorial-shorts) with one explainer, one narration retake, and two distinct stills. Check that the output changes at the expected frame and that the existing verification and bundle steps accept the MP4. Use a regular brief as a compatibility control.
2. For the first editorial batch, record script/asset revisions and render time, score pronunciation, caption readability, timing, and factual fidelity, and track which issues require a human fix. These observations can determine whether narrower templates, more flexible motion, or better speech alignment are the binding constraint.
3. If a repeatable browser demo becomes necessary, compare a supplied recording against a controlled, frame-seekable local demo. Pin the browser and inputs, capture without credentials, and test the same event sequence twice. Add clips through the existing media path when it can preserve the required timings.
4. Once editorial quality is consistent and channels are chosen, use the existing publish bundle and compare retention and completion within each channel at equal post ages. Keep title, audience, topic and distribution context in the measurement. Treat a single viral video as an observation and judge template changes across multiple comparable posts.

[Implementation design](../design/reusable-video-generation.md#narration-anchored-editorial-cuts-d911).
