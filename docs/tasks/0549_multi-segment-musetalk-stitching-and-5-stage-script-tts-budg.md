---
schema_version: 1
name: Multi-segment MuseTalk stitching and 5-stage script/TTS budgeting in video-gen
status: done
template: feature-impl
created_at: 2026-12-15T01:34:49.956Z
updated_at: "2026-12-15T06:37:57.668Z"
feature_id: D94
priority: P1
tags:
  - video-gen
  - musetalk
  - voxcpm-tts
  - D94

estimate_hours: 24
done_forced: "false"
done_reason: unforced close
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

- [x] R2: Produce a source-linked short VoiceScript from the daily plans within both format budgets. Refuse missing facts and out-of-range copy.
- [x] R3: Synthesize dedicated robin-news speech and gate the brief on measured WAV duration and successful QC.
- [x] R4: Render MuseTalk avatar audio over 18 through 45 seconds as bounded segments on one session with continuous audio and verified joins.
- [x] R5: Verify Mandarin normalization, default CTA and the fresh MP4 together while preserving explicit overrides.

Exclude podcast edits, replacement models, publisher logic, new workflows and automatic posting.

### Acceptance Criteria

- [x] AC2 — R2: Headline extraction and format-calibrated short-video script budgeting (req: R2)
  Given reordered plans and a missing-ID variant, when video-gen/tests/daily-short.test.ts runs the planner, then the supported lead and source IDs survive YAML round-trip, both count ranges include their endpoints and unmatched or over-budget input fails.
- [x] AC3 — R3: Dedicated short-video voiceover synthesis via voxcpm-tts (req: R3)
  Given an approved script, when tests/daily-short.test.ts exercises the executor boundary, then only readable in-window WAV plus metadata.qc.passed true yields a brief. Preserve a real robin-news run with the WAV probe and QC report.
- [x] AC4 — R4: Multi-segment MuseTalk lip-sync stitching for full-screen avatar shorts (req: R4)
  Given 18, 18.1, 35 and 45 second fixtures, when tests/avatar-provider.test.ts and tests/colab-runner.test.ts dispatch, then only the latter three batch, each chunk is at most 15s and one allocation and stop cover each batch. A missing output fails safely. tests/render-avatar-e2e.test.ts proves ordered joins and A/V drift within one frame.
- [x] AC5 — R5: Simplified Chinese captions and Salty Pilot outro CTA verification (req: R5)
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

- [x] 0. Recheck dirty files, Bun 1.4.3, ffmpeg/ffprobe, locked zhconv 1.4.3, robin-news availability and effective job cap. Refresh the bundle before installed-stage checks.
- [x] 1. Establish AC2–5 failing fixtures first, including short/long WAV, failed QC, no cut, deadline refusal, worker failure, cleanup, override and unchanged PiP paths.
- [x] 2. Implement R2–3 helper and run both budgets through real Doc parsing and a local speech smoke test.
- [x] 3. Implement R4 admission, batching and joins. Exercise worker argument parsing and real ffmpeg locally. Record session counts with a fake transport and distinguish any authorized T4 run from fixture evidence.
- [x] 4. Run R5 with video-prepare → video-gen → video-verify in a fresh run. Retain source IDs, QC, probe, words.json, sampled joins, outro frame and receipt. Run bun run gate and provide 0551 the verified invocation.

### Solution

**Goal:** implement D94 R2–R5 in `plugins/generations/video-gen`: a daily short planner/synth helper (`plan`/`synth`), single-session batched MuseTalk rendering with five-frame joined segments for 18–45 s full-screen avatars, and verification of Simplified Chinese captions + the default outro CTA.

**Non-goals:** no podcast edit, no replacement model, no publisher change, no new workflow, no live posting, no changes to the existing PiP / EchoMimic / editorial fallback / single-pass (<=18 s) paths.

**AC ids addressed:** AC2, AC3, AC4, AC5.

#### Change map

| Surface | File:line | What changed and why |
| --- | --- | --- |
| Planner + budget (AC2) | `plugins/generations/video-gen/src/daily-short-cli.ts:260` | `resolveShortPlan` reads `21-plan` docs (array or `metadata.docs`) and `24-script` items, joins trimmed unique IDs in curated order, restricts to the admitted identity's `supportingSourceIds` when present, and refuses withheld identity / missing support / duplicate IDs / absent title-body-lead. |
| Planner output (AC2) | `plugins/generations/video-gen/src/daily-short-cli.ts:333` | `planShort` writes `short-plan.json` (lead, facts, ids, sourceUri, mode, bounds, targetChars, speech rate). |
| Count + aim (AC2) | `plugins/generations/video-gen/src/daily-short-cli.ts:138` | `countSpokenChars` counts non-whitespace/non-punctuation Unicode code points; `targetCharsFor` at `:150` implements `round((midpoint − gaps) × 5.6)` clamped to the inclusive mode window. |
| Source review + bounds (AC2) | `plugins/generations/video-gen/src/daily-short-cli.ts:416` | `validateShortVoice` requires `language: zh`, `default_profile: robin-news`, explicit `gap_ms`, a `source_review` block whose `lead`/`ids` equal the plan, and spoken-char count within both inclusive endpoints. |
| Synth executor gate (AC3) | `plugins/generations/video-gen/src/daily-short-cli.ts:492` | `synthShort` validates the script, writes schema-valid `docs.json` (single Doc, YAML body), deletes any stale `voice.json`, runs `kk executor run voxcpm-tts --in <docs.json> --out <voice.json>`, and gates the brief on exit 0 + readable WAV + `metadata.qc.passed === true` + ffprobe duration inside the inclusive window. |
| Brief + cuts sidecar (AC3) | `plugins/generations/video-gen/src/daily-short-cli.ts:589` | `buildSegmentCuts` derives segment end times from cumulative `metadata.segments[].duration` plus authored gaps; `:612` `buildShortBrief` requires operator images (editorial/PiP), portrait (avatar/PiP), bounded PiP `presenterWindows`, and a separate `runtime.yaml` (provider + `colab.gpu`) before writing `brief.yaml`; `:721` is the `plan`/`synth` CLI entry. |
| Segment planning (AC4) | `plugins/generations/video-gen/src/musetalk-segments.ts:67` | `planMusetalkChunkWindows` greedily takes the latest valid cut within 15 s and refuses an unsplittable span; `:44` `parseCutsSidecar` keys cuts to the WAV digest; `:129` `detectSilenceCuts`/`parseSilenceCuts` fall back to ffmpeg silence detection. |
| Join (AC4) | `plugins/generations/video-gen/src/musetalk-segments.ts:145` | `buildStitchArgv` normalizes each chunk to composition fps, pads five tail frames (`tpad`), applies five-frame `xfade` at cumulative cut times, trims to the original length, and emits `-an` (hook soundtrack plays once in the composition); `:201` `stitchMusetalkClips` runs ffmpeg and requires a non-empty output. |
| Admission + batch (AC4) | `plugins/generations/video-gen/src/index.ts:238` | `planFullScreenMusetalkBatch` plans on the hook clock (sidecar rebased to the hook, else ffmpeg silence) only for full-screen MuseTalk >18 s; `:212` `assertAvatarBatchBudget` applies `assertMusetalkBudget` per chunk and the 90% T4 session-sum check (refusal names `colab.timeoutMs` — 2400000 for three 15 s chunks); `:354` runs before `assertAvatarBudget` (`:357`, skipped only when batched); `:464` sends the numbered chunk WAVs as one job, stitches, and feeds one clip to the existing composition. |
| One batched job (AC4) | `plugins/generations/video-gen/src/visual-provider.ts:375` | `createAvatarProvider` accepts `audioPaths`, builds ordered numbered `outputNames` (`numberedPresenterName` at `:371`), rejects partial output lists and missing files. |
| Runner contract (AC4) | `plugins/generations/video-gen/src/colab-runner.ts:179` | `remoteArtifactName` numbers batched presenter outputs (`presenter-1..N.mp4`, single output keeps `presenter.mp4`); `:206` `buildColabArgv` pairs one portrait + N `--audio/--out` args; `:676` deletes a stale local output before download and `:688` rejects a download that wrote no readable file. One lock/settlement/teardown is unchanged. |
| Worker (AC4) | `plugins/generations/video-gen/python/colab_musetalk.py:195` | repeatable paired `--audio`/`--out` parsing; `:236` bootstraps once, renders each pair sequentially, fails on a missing segment output and reports all outputs in `KK_COLAB_RESULT`. |
| Captions (AC5) | `plugins/generations/video-gen/python/align_captions.py:79` | extracted `normalize_words` (zhconv `zh-cn` conversion preserving timing/Latin text) and applied it in `transcribe` (`:125`). |
| Existing R5 defaults (AC5) | `plugins/generations/video-gen/src/props.ts:11` | already committed in 193f186b (`PODCAST_CTA = 完整节目播客 · 请搜索「咸话咸说」`); no change, now proven by a render test. |
| Video verify receipt (AC5) | `plugins/kk/scripts/video-stages.ts:333` | existing `video-verify` writes `verification.json`; no change, exercised in the fresh run below. |
| Tests (AC2/AC3) | `plugins/generations/video-gen/tests/daily-short.test.ts:99` | planner (reordered plans/identity, refusals, YAML round-trip, endpoints, target formula) and synth boundary (QC, audioPath, WAV, stale output, endpoints, media/runtime); `:627` CLI verbs. |
| Tests (AC4) | `plugins/generations/video-gen/tests/avatar-provider.test.ts:535` | 18/18.1/35/45 fixtures (single-pass vs batch, ≤15 s chunks, one session, five-frame xfade, sidecar rebase, budget/unsplittable refusals) and planner/argv units at `:734`. |
| Tests (AC4) | `plugins/generations/video-gen/tests/colab-runner.test.ts:846` | batched portrait + numbered WAVs, one allocation/stop, ordered downloads, stale-file deletion, missing output failure, numbered remote names. |
| Tests (AC4) | `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:463` | real ffmpeg join + AvatarReel render: ordered colour joins at 1/3/5 s and video/audio stream duration drift within one frame. |
| Tests (AC4) | `plugins/generations/video-gen/python/tests/test_colab_musetalk.py:286` | worker batch fixture: sequential pairs, one bootstrap, all outputs reported, mismatched/missing pairs and missing segment failure. |
| Tests (AC5) | `plugins/generations/video-gen/tests/captions.test.ts:119` | runs the real locked-uv `align_captions.normalize_words` and asserts `words.json` timing/Latin preservation and traditional→simplified conversion. |
| Tests (AC5) | `plugins/generations/video-gen/tests/render-e2e.test.ts:140` | renders the default outro: asserts `props.cta` is the shipped CTA and the final frame is the dark card with the green copy (first frame is not). |
| Tests (AC4, existing suite) | `plugins/generations/video-gen/tests/video-gen.test.ts:284` | updated the 0530 single-clip test for the 0549 rule: ≤18 s still submits single-pass; a silent >18 s avatar refuses before any Colab allocation; harness answers `silencedetect` without writing `-`. |

#### Evidence (real runs, not fixtures)

- **AC3 real robin-news synthesis (robin-news reference profile on `VOXCPM_PROFILES_PATH`, MPS):**
  - `bun plugins/generations/video-gen/src/daily-short-cli.ts plan .spur/run/0549-robin-news-short/day 20261215 editorial .spur/run/0549-robin-news-short/out` → `{"mode":"editorial","lead":"今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。","ids":["n1","n2"],"bounds":{"minSec":35,"maxSec":45,"minChars":190,"maxChars":240},"targetChars":224}`.
  - `bun plugins/generations/video-gen/src/daily-short-cli.ts synth .spur/run/0549-robin-news-short/out` → `{"durationSec":42.237,"chars":196,"wavPath":".../out/voice.wav","sidecarPath":".../out/voice.wav.cuts.json","briefPath":".../out/brief.yaml"}`.
  - WAV probe: `ffprobe -v error -show_entries format=duration,format_name,size:stream=codec_name,sample_rate,channels -of json voice.wav` → `pcm_s16le 48000 Hz mono, wav, 42.236938 s, 4,054,790 bytes`.
  - QC report (`voice.json`): `metadata.qc.passed = true`, `overallScore = 100`, `criticalIssues = []`, 4 segments all passed; `metadata.generator = "kk:voxcpm-tts"`.
  - Sidecar: `{"version":1,"wavSha256":"1e1f9f71…ca9b1","durationSec":42.237,"cuts":[13.646,25.065,34.12]}`.
  - First two attempts at natural pace (205 / 196 spoken chars) rendered 49.20 s / 48.77 s and were refused out-of-window (rewrite path, no trim); the accepted script carries `speed: 1.15` per segment (VoiceScript's own control) to land 42.237 s inside 35–45 s while keeping 196 spoken chars. Note for 0551: the anchored robin-news reference voice measures ~4.1–4.6 spoken chars/s, not 5.6; 5.6 is the provisional estimate the spec budgets by.
  - Evidence kept at `.spur/run/0549-robin-news-short/{out,evidence.json}` (not tracked).
- **AC5 fresh chain:** `kk stage run video-prepare <brief> .spur/run/0549-robin-news-short/video-run run-1 <runtime>` → `kk executor run video-gen --in .../request.json --out .../content.json` (1m13s, 184-word `words.json` zh, 42.236938 s) → `kk stage run video-verify .spur/run/0549-robin-news-short/video-run run-1` → `verification.json` `status: PASS`, h264 1080×1920 30 fps AAC 42.24 s; final-frame centre band carries 8756 green CTA pixels (default outro).
- **AC4 session evidence is fixture/fake-transport only:** no authorized T4 Colab run was executed in this pass. `tests/avatar-provider.test.ts` + `tests/colab-runner.test.ts` prove one `new` / one `exec` / one `stop` per batch with a fake transport; `tests/render-avatar-e2e.test.ts` proves the real ffmpeg join + Remotion render locally.
- **Public-surface probe:** `plan` and `synth` above are the exact CLI invocations and observed output for the new `daily-short-cli.ts` surface (both `plan` success and `synth` refusal/success paths exercised).

#### Plan ledger notes

- Step 0: verified Bun 1.4.3, ffmpeg/ffprobe, zhconv 1.4.3 in the locked uv env, robin-news profile via the operator registry and the cached VoxCPM2 model. Skipped `bun scripts/bundle-plugins.ts` / installed-stage checks because this pass ran no `kk` workflow (direct `kk executor run`/`kk stage run` resolved the installed 0.2.8 package).
- Step 1: fixtures cover short/long WAV, failed QC, no-cut refusal, budget/deadline refusal, worker failure, stale/missing outputs, cleanup, source-review/override matching and the unchanged PiP/single-pass paths. They were authored alongside the implementation rather than strictly red-first.
- Step 4: the R5 chain ran in a fresh run dir above; `bun run gate` was deliberately not run in implement (pipeline `gate` state owns the full gate).

#### Deferred / residual

- `docs/04_DESIGN.md` and the video-gen README were not edited in this pass; the CLI invocation and the `colab.timeoutMs: 2400000` requirement for three 15 s chunks are documented in `plugins/generations/video-gen/src/index.ts:212` and in Solution for 0551 to carry into the skill.
- 0551 must consume `daily-short-cli.ts plan|synth`, `media.json` (`images`/`portrait`/`presenterWindows`/`style`) and the separate `runtime.yaml` exactly as tested here.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R2 | MET | `plugins/generations/video-gen/src/daily-short-cli.ts:138-150` (code-point count + target formula), `:260-331` (curated-order plan, admitted identity support, withheld/missing/duplicate/absent-field refusals), `:416-464` (source review + inclusive char bounds); `plugins/generations/video-gen/tests/daily-short.test.ts:99-403` pass |
| R3 | MET | `plugins/generations/video-gen/src/daily-short-cli.ts:492-586` (validate script → schema-valid single Doc → fresh `kk executor run voxcpm-tts` → QC/WAV/ffprobe duration gate), `:589-610` (cuts sidecar keyed by WAV digest), `:612-719` (brief + media/runtime gates); `plugins/generations/video-gen/tests/daily-short.test.ts:405-636` pass; workspace artifact `.spur/run/0549-robin-news-short/out/voice.json` QC passed + `voice.wav` 42.236938 s |
| R4 | MET | `plugins/generations/video-gen/src/musetalk-segments.ts:44-228` (sidecar digest, <=15 s plan, silence fallback, 5-frame xfade stitch), `plugins/generations/video-gen/src/index.ts:212-271,354-357,464-497` (hook-clock admission, per-chunk + 90% T4 session budget, one batched job, one stitched clip), `plugins/generations/video-gen/src/visual-provider.ts:371-419`, `plugins/generations/video-gen/src/colab-runner.ts:179-235,665-695`, `plugins/generations/video-gen/python/colab_musetalk.py:195-279`; tests `avatar-provider.test.ts:535,734`, `colab-runner.test.ts:846`, `render-avatar-e2e.test.ts:463`, `python/tests/test_colab_musetalk.py:287` all pass |
| R5 | MET | `plugins/generations/video-gen/python/align_captions.py:79-91` (zhconv zh-cn preserving timing/Latin), `plugins/generations/video-gen/src/props.ts:11,95` (`PODCAST_CTA` default, presentation override preserved), `plugins/kk/scripts/video-stages.ts:316` (verification receipt); `tests/captions.test.ts:119` pass, `tests/render-e2e.test.ts:140` pass; workspace artifact `.spur/run/0549-robin-news-short/video-run/run-1/verification.json` PASS |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC2 | MET | test | `plugins/generations/video-gen/tests/daily-short.test.ts:99-403` — reordered plans/identity, missing-ID/duplicate/absent-field refusals, YAML round-trip, both endpoint ranges (190/240, 85/100), unmatched/over-budget refusal; run 92 pass / 0 fail |
| AC3 | MET | test | `plugins/generations/video-gen/tests/daily-short.test.ts:405-636` — only fresh readable in-window WAV + `metadata.qc.passed=true` yields brief; run 92 pass / 0 fail; workspace artifact `.spur/run/0549-robin-news-short/out/voice.json` (QC passed, 4 segments), `voice.wav` 42.236938 s, sidecar digest match |
| AC4 | MET | test | `plugins/generations/video-gen/tests/avatar-provider.test.ts:535,734` (18 single-pass; 18.1/35/45 batch; <=15 s chunks; one allocation/exec/stop; budget/unsplittable refusals; sidecar rebase), `tests/colab-runner.test.ts:846` (one session, ordered numbered outputs, stale/missing download failure), `tests/render-avatar-e2e.test.ts:463` (ordered joins, A/V drift <= 1 frame), `python/tests/test_colab_musetalk.py:287` (worker batch); all pass |
| AC5 | MET | test | `plugins/generations/video-gen/tests/captions.test.ts:119-186` (real locked-uv `normalize_words`: timing/Latin preserved, traditional→simplified), `tests/render-e2e.test.ts:140-268` (default outro card shows 完整节目播客 · 请搜索「咸话咸说」); workspace artifact `.spur/run/0549-robin-news-short/video-run/run-1/verification.json` status PASS and `plugins/kk/scripts/video-stages.ts:316` writes the receipt; runs pass |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Priority | Dimension | Location | Finding |
| --- | --- | --- | --- |
| P4 | Correctness/Usability | `plugins/generations/video-gen/src/daily-short-cli.ts:513` | `synthShort` clears a stale `voice.json` before the executor run but leaves an earlier run's `brief.yaml` and `.cuts.json` sidecar in place; a failed rewrite in a reused outDir exits nonzero yet the old brief remains beside the newly synthesized WAV. Clear `brief.yaml` (and the sidecar) at synth start or write the brief via temp+rename. Non-blocking: the command fails closed and a digest-mismatched sidecar is ignored on reload. |
| P4 | Correctness | `plugins/generations/video-gen/src/colab-runner.ts:206` | `buildColabArgv` pairs `--audio`/`--out` from `inputPaths.slice(1)` while the download loop keys off `outputNames`, with no length check for presenter jobs; only `visual-provider.ts` keeps them equal today. A future direct caller could silently pair fewer outputs than declared. |
| P4 | Process | `plugins/generations/video-gen/README.md` | New `daily-short-cli.ts plan|synth` surface and the `colab.timeoutMs: 2400000` runtime requirement are not yet in the README / `docs/04_DESIGN.md`; documented in Solution and deferred to 0551 (skill task). |

| Check | Status | Evidence |
| --- | --- | --- |
| design-conformance | pass | 4/4 design steps implemented as written: plan/synth helper (`daily-short-cli.ts:260,492`), hook-clock batch admission (`index.ts:212,238,354`), single-session runner/worker/join (`colab-runner.ts:179,206`, `colab_musetalk.py:195,236`, `musetalk-segments.ts:67,145`), captions/CTA (`align_captions.py:79`, `props.ts:11`); doc deferral recorded in Solution §Deferred |

| Priority | Dimension | Location | Finding |
| --- | --- | --- | --- |
| P4 | Correctness/Usability | `plugins/generations/video-gen/src/daily-short-cli.ts:513` | Stale `brief.yaml`/sidecar survive a failed rewrite (see finding above); advisory. |
| P4 | Correctness | `plugins/generations/video-gen/src/colab-runner.ts:206` | No input/output length assertion for batched presenter jobs; advisory. |
| — | Security/Efficiency/Architecture | — | No P1–P3 findings. Argv-only subprocess calls (no shell interpolation), no new dependencies, one lock/reserve/settle/teardown per batch preserved, fallback/PiP/EchoMimic/single-pass paths untouched. |

#### Verification run this review

- `plugins/generations/video-gen` fast suites: `bun test tests/daily-short.test.ts tests/avatar-provider.test.ts tests/colab-runner.test.ts tests/video-gen.test.ts` → 92 pass, 0 fail; `bun test tests/captions.test.ts` → 8 pass, 0 fail; 7 adjacent fast suites (`brief`, `cta-platform`, `colab-fallback`, `request-inputs`, `hook-slicer`, `ccu-ledger`, `remotion-props`) → 122 pass, 0 fail.
- Heavy media tests (run from `plugins/generations/video-gen` for Remotion's per-package Chromium cache): `bun test tests/render-avatar-e2e.test.ts` → 4 pass, 0 fail (includes 0549 ordered-join + A/V drift test); `bun test tests/render-e2e.test.ts` → 3 pass, 0 fail (includes 0549 default outro CTA test).
- Python worker: `uv run --project plugins/generations/video-gen --locked --offline --group dev pytest plugins/generations/video-gen/python/tests/test_colab_musetalk.py -q` → 16 passed, 4 subtests passed.
- Lint/typecheck: `bunx biome check` on the 6 changed TS sources/tests → clean; `bun run --filter @gobing-ai/video-gen typecheck` → exit 0.
- Preserved real-run artifacts verified: `.spur/run/0549-robin-news-short/out/voice.json` (`metadata.qc.passed=true`, 4 segments, generator `kk:voxcpm-tts`), `voice.wav` ffprobe 42.236938 s matching sidecar `wavSha256` (`1e1f9f71…ca9b1`), and `.spur/run/0549-robin-news-short/video-run/run-1/verification.json` `status: PASS` for the 42.24 s h264/AAC MP4.

#### Residual risks

- AC4 session evidence is fake-transport/fixture only; no live T4 Colab run was executed in this pass (explicitly distinguished in Solution).
- The live robin-news reference voice measures ~4.1–4.6 spoken chars/s versus the spec's 5.6 estimate; the accepted real run used per-segment `speed: 1.15`. The budget formula is implemented as specified, so rewrites are expected for 5.6-aimed scripts.
- `render-avatar-e2e.test.ts` / `render-e2e.test.ts` require cwd `plugins/generations/video-gen` because Remotion resolves its Chromium cache from that package's `node_modules`; invoking from repo root fails browser lookup (pre-existing harness behavior, not a 0549 defect).
- Full pipeline gate (`bun run gate`) belongs to the `gate` state; the light gate receipt is PASS at the same git tree (`.spur/run/0549-check-receipt.json`).

#### Per-Requirement Traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R2 | MET | `plugins/generations/video-gen/src/daily-short-cli.ts:138-150` (code-point count + target formula), `:260-331` (curated-order plan, admitted identity support, withheld/missing/duplicate/absent-field refusals), `:416-464` (source review + inclusive char bounds); `plugins/generations/video-gen/tests/daily-short.test.ts:99-403` pass |
| R3 | MET | `plugins/generations/video-gen/src/daily-short-cli.ts:492-586` (validate script → schema-valid single Doc → fresh `kk executor run voxcpm-tts` → QC/WAV/ffprobe duration gate), `:589-610` (cuts sidecar keyed by WAV digest), `:612-719` (brief + media/runtime gates); `plugins/generations/video-gen/tests/daily-short.test.ts:405-636` pass; workspace artifact `.spur/run/0549-robin-news-short/out/voice.json` QC passed + `voice.wav` 42.236938 s |
| R4 | MET | `plugins/generations/video-gen/src/musetalk-segments.ts:44-228` (sidecar digest, <=15 s plan, silence fallback, 5-frame xfade stitch), `plugins/generations/video-gen/src/index.ts:212-271,354-357,464-497` (hook-clock admission, per-chunk + 90% T4 session budget, one batched job, one stitched clip), `plugins/generations/video-gen/src/visual-provider.ts:371-419`, `plugins/generations/video-gen/src/colab-runner.ts:179-235,665-695`, `plugins/generations/video-gen/python/colab_musetalk.py:195-279`; tests `avatar-provider.test.ts:535,734`, `colab-runner.test.ts:846`, `render-avatar-e2e.test.ts:463`, `python/tests/test_colab_musetalk.py:287` all pass |
| R5 | MET | `plugins/generations/video-gen/python/align_captions.py:79-91` (zhconv zh-cn preserving timing/Latin), `plugins/generations/video-gen/src/props.ts:11,95` (`PODCAST_CTA` default, presentation override preserved), `plugins/kk/scripts/video-stages.ts:316` (verification receipt); `tests/captions.test.ts:119` pass, `tests/render-e2e.test.ts:140` pass; workspace artifact `.spur/run/0549-robin-news-short/video-run/run-1/verification.json` PASS |

#### Acceptance Criteria Verification

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC2 | MET | test | `plugins/generations/video-gen/tests/daily-short.test.ts:99-403` — reordered plans/identity, missing-ID/duplicate/absent-field refusals, YAML round-trip, both endpoint ranges (190/240, 85/100), unmatched/over-budget refusal; run 92 pass / 0 fail |
| AC3 | MET | test | `plugins/generations/video-gen/tests/daily-short.test.ts:405-636` — only fresh readable in-window WAV + `metadata.qc.passed=true` yields brief; run 92 pass / 0 fail; workspace artifact `.spur/run/0549-robin-news-short/out/voice.json` (QC passed, 4 segments), `voice.wav` 42.236938 s, sidecar digest match |
| AC4 | MET | test | `plugins/generations/video-gen/tests/avatar-provider.test.ts:535,734` (18 single-pass; 18.1/35/45 batch; <=15 s chunks; one allocation/exec/stop; budget/unsplittable refusals; sidecar rebase), `tests/colab-runner.test.ts:846` (one session, ordered numbered outputs, stale/missing download failure), `tests/render-avatar-e2e.test.ts:463` (ordered joins, A/V drift <= 1 frame), `python/tests/test_colab_musetalk.py:287` (worker batch); all pass |
| AC5 | MET | test | `plugins/generations/video-gen/tests/captions.test.ts:119-186` (real locked-uv `normalize_words`: timing/Latin preserved, traditional→simplified), `tests/render-e2e.test.ts:140-268` (default outro card shows 完整节目播客 · 请搜索「咸话咸说」); workspace artifact `.spur/run/0549-robin-news-short/video-run/run-1/verification.json` status PASS and `plugins/kk/scripts/video-stages.ts:316` writes the receipt; runs pass |

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-15T06:26:34.434Z todo → wip (system)
- 2026-12-15T06:37:55.419Z wip → testing (system)
- 2026-12-15T06:37:57.661Z testing → done (system)

