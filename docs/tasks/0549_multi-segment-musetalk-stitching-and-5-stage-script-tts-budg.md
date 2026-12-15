---
schema_version: 1
name: Multi-segment MuseTalk stitching and 5-stage script/TTS budgeting in video-gen
status: todo
template: feature-impl
created_at: 2026-12-15T01:34:49.956Z
updated_at: "2026-12-15T04:39:01.124Z"
feature_id: D94
priority: P1
tags:
  - video-gen
  - musetalk
  - voxcpm-tts
  - D94

estimate_hours: 24
---

## 0549. Multi-segment MuseTalk stitching and 5-stage script/TTS budgeting in video-gen

### Background

D94 R2–R5 remain valid. The daily renderer joins plans by ID (plugins/kk/scripts/daily-stages.ts:5958–6008). The current video brief accepts audio, not daily plans. D94 needs a dedicated short with independent source, speech and render evidence.

**Refine corrections (2026-12-14)**
- Provider-only splitting would hit the whole-clip refusal in video-gen/src/index.ts:175–186 first. Plan the split before admission and budget the entire session.
- A job currently passes one audio and one output (src/colab-runner.ts:220). Batch inside one worker invocation to preserve session and ledger ownership.
- VoiceScript YAML alone is insufficient. voice-gen/src/voicescript.ts:199 and src/index.ts:326–338 require a Doc body and expose QC in Content metadata.
- Simplification and CTA defaults are committed in 193f186b, including preset assertions. Retain R5 for output verification. video-verify checks media, not spelling or visible text.

### Requirements

- [ ] R2: Produce a source-linked short VoiceScript from the daily plans within both format budgets. Refuse missing facts and out-of-range copy.
- [ ] R3: Synthesize dedicated robin-news speech and gate the brief on measured WAV duration and successful QC.
- [ ] R4: Render MuseTalk avatar audio over 18 through 45 seconds as bounded segments on one session with continuous audio and verified joins.
- [ ] R5: Verify Mandarin normalization, default CTA and the fresh MP4 together while preserving explicit overrides.

Exclude podcast edits, replacement models, publisher logic, new workflows and automatic posting.

### Acceptance Criteria

- [ ] AC2 — R2: Headline extraction and format-calibrated short-video script budgeting (req: R2)
  Given reordered plans and a missing-ID variant, when video-gen/tests/daily-short.test.ts runs the planner, then the supported lead and source IDs survive YAML round-trip, both count ranges include their endpoints and unmatched or over-budget input fails.
- [ ] AC3 — R3: Dedicated short-video voiceover synthesis via voxcpm-tts (req: R3)
  Given an approved script, when tests/daily-short.test.ts exercises the executor boundary, then only readable in-window WAV plus metadata.qc.passed true yields a brief. Preserve a real robin-news run with the WAV probe and QC report.
- [ ] AC4 — R4: Multi-segment MuseTalk lip-sync stitching for full-screen avatar shorts (req: R4)
  Given 18, 18.1, 35 and 45 second fixtures, when tests/avatar-provider.test.ts and tests/colab-runner.test.ts dispatch, then only the latter three batch, each chunk is at most 15s and one allocation and stop cover each batch. A missing output fails safely. tests/render-avatar-e2e.test.ts proves ordered joins and A/V drift within one frame.
- [ ] AC5 — R5: Simplified Chinese captions and Salty Pilot outro CTA verification (req: R5)
  Given Mandarin with known traditional forms and a Latin name, when tests/captions.test.ts runs the real Python conversion and tests/render-e2e.test.ts renders the default outro, then words.json preserves timing and Latin text, converts the known forms, the final card shows 完整节目播客 · 请搜索「咸话咸说」 and video-verify writes verification.json.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-15T04:03:55.783Z

Closed for D94. The agent authors prose against selected source text. Code owns selection, budgets and validation. Use a five-frame visual dissolve with uninterrupted original audio. Keep the existing single-clip path outside the new interval and retain all cost guards.

### Design

Follow ADR-060 and docs/design/daily-news-video-pipeline.md §§2–3. No dependency. Hand 0551 the following checkout helper, fixtures and example artifacts. Preserve the video-gen baseline in 193f186b. No WIP task or second worktree at audit.

1. In plugins/generations/video-gen/src/daily-short-cli.ts expose Bun commands plan <dayDir> <YYYYMMDD> <mode> <outDir> and synth <outDir>. Modes editorial, hybrid-pip and avatar-stitched use 35–45s and 190–240 characters, avatar-single 15–18s and 85–100. Read 21-plan/<date>_03_plan_plan.json (array or metadata.docs) and 24-script/<date>_08_script-write_plan.json (items). Join trimmed unique IDs in curated order, prefer the admitted episode identity's supportingSourceIds when present. Refuse withheld identity, missing support, duplicate IDs or absent title/body/lead. Write short-plan.json with lead, facts, IDs, sourceUri, mode and bounds. Agent writes voice.yaml with language zh, default_profile robin-news and sentence segments using text and explicit gap_ms. Require source review against the plan. Count non-whitespace, non-punctuation Unicode code points across spoken text. Aim at round((window midpoint − sum(gap_ms)/1000) × 5.6) clamped to bounds.
2. Validate before launching kk executor run voxcpm-tts --in <docs.json> --out <voice.json> with a schema-valid single Doc carrying YAML in body. Require fresh output, success, metadata.audioPath, ffprobe duration within inclusive bounds and QC. On failure stop for rewrite, never trim speech or reuse 30-audio. Write brief.yaml from the approved title, WAV and mode (both avatar modes map to avatar). Require operator-supplied images for editorial/PiP, portrait for presenter, bounded presenterWindows for PiP and separate runtime GPU/provider settings before video-prepare. Preserve segment end times from cumulative metadata.segments[].duration plus gaps in a WAV-adjacent .cuts.json sidecar keyed by WAV digest.
3. In src/index.ts plan on the resolved hook clock before assertAvatarBudget. For full-screen MuseTalk only, use the latest valid cut within 15s, rebasing matching sidecar times to the hook, else detect silence with ffmpeg. Refuse unsplittable spans before allocation. Reuse hook-slicer without per-chunk fades. Apply assertMusetalkBudget per chunk and require the sum of estimates within 90% of the T4 session timeout. Document explicit runtime colab.timeoutMs of 2400000 for three 15s chunks. Respect smaller caps, CCU limits and outer deadline. Preserve PiP, EchoMimic, fallback and single-pass behavior.
4. Extend src/visual-provider.ts and src/colab-runner.ts to send one portrait and numbered WAVs as one ColabJob with ordered outputNames. Extend python/colab_musetalk.py with repeatable paired --audio/--out, bootstrap once, render sequentially and report all outputs. Retain one lock, timing record, ledger settlement and finally teardown. Reject partial or stale clips. Use ffmpeg to normalize video to composition fps, pad five tail frames before each five-frame xfade at cumulative cut times, trim to original length and use the original hook soundtrack once. Feed one presenter clip to existing composition.

### Plan

- [ ] 0. Recheck dirty files, Bun 1.4.3, ffmpeg/ffprobe, locked zhconv 1.4.3, robin-news availability and effective job cap. Refresh the bundle before installed-stage checks.
- [ ] 1. Establish AC2–5 failing fixtures first, including short/long WAV, failed QC, no cut, deadline refusal, worker failure, cleanup, override and unchanged PiP paths.
- [ ] 2. Implement R2–3 helper and run both budgets through real Doc parsing and a local speech smoke test.
- [ ] 3. Implement R4 admission, batching and joins. Exercise worker argument parsing and real ffmpeg locally. Record session counts with a fake transport and distinguish any authorized T4 run from fixture evidence.
- [ ] 4. Run R5 with video-prepare → video-gen → video-verify in a fresh run. Retain source IDs, QC, probe, words.json, sampled joins, outro frame and receipt. Run bun run gate and provide 0551 the verified invocation.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
