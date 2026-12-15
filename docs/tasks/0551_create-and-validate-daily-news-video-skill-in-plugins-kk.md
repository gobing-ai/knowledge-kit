---
schema_version: 1
name: Create and validate daily-news-video skill in plugins/kk
status: done
template: feature-impl
created_at: 2026-12-15T01:34:49.963Z
updated_at: "2026-12-15T17:01:28.706Z"
feature_id: D94
priority: P1
tags:
  - skill
  - daily-news-video
  - superskill
  - D94

dependencies: ["0549", "0550"]
estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0551. Create and validate daily-news-video skill in plugins/kk

### Background

D94 R1 remains valid. plugins/kk/skills contains daily-news-cover and daily-news-illustrations but no daily-news-video. Consolidate the daily operator procedure using docs/design/daily-news-video-pipeline.md, plugins/generations/video-gen/README.md and docs/pilot-runbook.md under that plugin.

**Refine corrections (2026-12-14)**
- The proposed direct executor sequence is a manual path. plugins/kk/workflows/kk-video-generate.yaml:65–97 submits video-gen through job.await. Document both without altering the workflow.
- Bundling alone cannot establish agent discovery. Verify the installed skill against the local marketplace source (.claude-plugin/marketplace.json:10–11).
- The generation helper and offline preflight are pending 0549 and 0550. Require their tested examples before publishing instructions for those surfaces.

### Requirements

- [x] R1: Deliver one discoverable daily-news-video skill with a reproducible five-stage example, format decision table, failure stops and three draft/private channel handoffs. Prove validation and local installation against the same source.

Exclude generator or publisher changes, workflow edits, live publishing, changing the main podcast and replacing GPU models.

### Acceptance Criteria

- [x] AC1 — R1: Centralized daily-news-video skill owns the end-to-end short-video workflow (req: R1)
  Given plugins/kk/skills/daily-news-video/SKILL.md and the 0549/0550 fixtures, when the operator validates, evaluates, bundles and installs kk from the checkout, then validation reports no errors, the installed skill resolves with its references, and a walkthrough reproduces the five stages, both budgets and all three safe handoffs. Record command results and the installed path in Testing.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-15T04:05:32.604Z

Closed for D94. Use a single skill with embedded examples and optional relative references. Keep agent authoring separate from the existing render workflow. End the walkthrough at verified, reviewable payloads.

### Design

Create plugins/kk/skills/daily-news-video/SKILL.md with name daily-news-video, daily promotional short triggers and prerequisites following daily-news-cover. No new API. No overlapping WIP or parallel worktree at audit. Consume 0549 for the daily-short-cli.ts plan/synth commands, media evidence and supported runtime caps, and 0550 for actual adapters and preflight output. Stop if examples differ from tested interfaces.

1. Show one fresh run from 21-plan and 24-script, supported IDs and admitted facts. Refuse withheld or unsupported leads.
2. Give the 5.6 chars/s minus gaps formula, exact count convention and VoiceScript YAML with zh and robin-news. Tabulate editorial, hybrid-pip and stitched avatar at 35–45s / 190–240 chars, single avatar at 15–18s / 85–100. Include source review.
3. Show Doc[] to voxcpm-tts, measured WAV and metadata.qc.passed checks. Rewrite failed scripts without slicing episode audio.
4. Separate brief media from runtime provider and GPU. Cover editorial stills/motion, bounded PiP windows, avatar portrait and MuseTalk over 18 through 45s with ≤15s segments on one budgeted session. Include cost refusal and fallback disclosure.
5. Show kk stage run video-prepare <brief> <run_dir> <run_id> [runtime], kk executor run video-gen --in <root>/request.json --out <root>/content.json and kk stage run video-verify <run_dir> <run_id> with root=<run_dir>/<run_id>. Distinguish managed job submission. Check verification.json, Simplified Mandarin words.json and visible 完整节目播客 · 请搜索「咸话咸说」 separately.

End with XHS 上传视频 draft metadata.video and title ≤20, Shipinhao shortVideo draft metadata.videoPath plus requested cover and fresh manager proof, and YouTube --preflight with private default and redacted setup guidance. Require explicit operator approval before any remote action. Never retry uncertain saves.

### Plan

- [x] 0. Confirm 0549 and 0550 examples and receipts, local marketplace source, Bun, kk and superskill availability. Inventory current installed targets before sync.
- [x] 1. Define a walkthrough from upstream fixtures covering both budgets, failures and all channels. Author R1 and check all relative paths and commands.
- [x] 2. Run superskill skill validate plugins/kk/skills/daily-news-video --json and superskill skill evaluate plugins/kk/skills/daily-news-video --json. Resolve errors and record findings.
- [x] 3. Run bun scripts/bundle-plugins.ts, inspect bundled SKILL.md and run superskill install kk --marketplace .claude-plugin/marketplace.json --dry-run. Verify intended targets and source before the authorized install without --dry-run. Compare installed content and references.
- [x] 4. Replay AC1 locally with fixture transports. Record discovery, command outcomes, example artifacts and any unavailable live checks. Run bun run gate.

### Solution

**Goal:** ship the centralized `daily-news-video` skill (D94 R1 / task 0551) under `plugins/kk/skills/` with embedded examples and relative references covering the five short-video stages, both format budgets, failure stops, runtime/GPU boundaries and all three draft/private channel handoffs.

**Non-goals:** no generator, publisher, workflow, podcast, GPU-model or live-publishing change; no new API; no rework of the 0549 helper or 0550 adapters beyond consuming their tested interfaces.

**AC ids addressed:** AC1 (R1).

#### Change map

| Surface | File:line | What changed and why |
| --- | --- | --- |
| Skill | `plugins/kk/skills/daily-news-video/SKILL.md:1` | New `daily-news-video` skill frontmatter: name, trigger-rich description (8 branches, 453 chars), `requires: [cli:kk, cli:spur, local-fs]`. |
| Purpose / ownership | `plugins/kk/skills/daily-news-video/SKILL.md:14` | Single source of truth for the operator's short-video workflow; names the read-only owners (`video-gen`, `publishings/*`, `kk-video-generate.yaml`, `30-audio/`, GPU model) and the tested-interface stop rule. |
| Prerequisites | `plugins/kk/skills/daily-news-video/SKILL.md:31` | Bun/ffmpeg/uv/`kk` (checkout `bun apps/cli/src/index.ts`, `bun scripts/bundle-plugins.ts`), provisioned `video-gen` env, anchored `robin-news` profile, day artifacts/media/runtime, channel sessions and YouTube OAuth2. |
| Stage 1 — plan | `plugins/kk/skills/daily-news-video/SKILL.md:48` | `daily-short-cli.ts plan` reads `21-plan` plan docs (array or `metadata.docs`) and `24-script` items, joins trimmed unique IDs in curated order; frozen identity `supportingSourceIds` restrict selection; refuses withheld identity, missing/unsupported IDs, duplicates, absent title/body/lead. |
| Stage 2 — budget + script | `plugins/kk/skills/daily-news-video/SKILL.md:63` | `5.6 chars/s` minus gaps formula with midpoint clamp (224 / 92), non-whitespace non-punctuation code-point count convention, budget table (editorial/hybrid-pip/avatar-stitched 35–45s 190–240; avatar-single 15–18s 85–100), VoiceScript YAML with `language: zh`, `default_profile: robin-news`, explicit `gap_ms`, `source_review`, and the measured-pace/`speed` rewrite note. |
| Stage 3 — voiceover gate | `plugins/kk/skills/daily-news-video/SKILL.md:104` | `synth` writes the single-`Doc` `docs.json` and runs `kk executor run voxcpm-tts`, accepting only fresh output, readable `metadata.audioPath`, `metadata.qc.passed === true` and ffprobe duration in the inclusive window, then writes `brief.yaml` + WAV-digest-keyed `.cuts.json`; failures rewrite the script with untrimmed speech and no `30-audio/` reuse. |
| Stage 4 — media vs runtime | `plugins/kk/skills/daily-news-video/SKILL.md:125` | `media.json` (images, portrait, bounded `presenterWindows`, style) separate from `runtime.yaml` (provider/GPU); editorial stills/motion with `allowEditorialFallback` + `fallbackUsed`/`warnings` disclosure; `hybrid-pip`/`avatar` MuseTalk T4 fail-closed; full-screen >18–45s → ≤15s segments on one budgeted session (`estimateSec = 220 + 12.5 × audioSec`, 90% sum, `colab.timeoutMs: 2400000`, CCU cap) and cost refusal. |
| Stage 5 — compose/verify | `plugins/kk/skills/daily-news-video/SKILL.md:158` | Manual `video-prepare → executor run video-gen → video-verify` path with `root=<run_dir>/<run_id>` versus managed `kk job submit` via `kind: job.await` in `kk-video-generate.yaml` (`spur workflow run …`); three separate checks — `verification.json`, Simplified Mandarin `words.json`, visible `完整节目播客 · 请搜索「咸话咸说」` CTA. |
| Failure stops | `plugins/kk/skills/daily-news-video/SKILL.md:193` | Stop/action table covering refusals, script/source review, char window, TTS/QC/duration, media/runtime gates, T4 cost refusal, presenter/verify failure and fallback disclosure. |
| Channel handoffs | `plugins/kk/skills/daily-news-video/SKILL.md:206` | Handoff table: XHS `上传视频` draft `metadata.video` + title ≤20; Shipinhao `shortVideo` draft `metadata.videoPath` + 3:4 cover normalization + fresh draft-manager proof (no second save on `draft-receipt` failure); YouTube `--preflight` + `private` default + redacted guidance; explicit operator approval before any remote action and never retry an uncertain save. |
| References pointer | `plugins/kk/skills/daily-news-video/SKILL.md:222` | Links the two relative reference files shipped beside the skill. |
| Walkthrough reference | `plugins/kk/skills/daily-news-video/references/walkthrough.md:11` | Reproducible fixture day (`21-plan`/`24-script` JSON, optional identity), fresh `plan` outputs (target 224 / 92), withheld + missing-support refusals (`:60`), both budget scripts incl. the refused 19.07s first avatar-single attempt and rewritten 17.71s (`:86`), `docs.json` Doc shape + measured WAV/QC/sidecar gates (`:146`), media/runtime examples for all four modes (`:196`), fresh compose/render/verify outputs, three separate checks and the managed workflow invocation (`:271`), end-state payloads (`:349`). |
| Channel reference | `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:13` | XHS payload/adaptation/pre-browser refusal + offline fixture proof (`:70` Shipinhao payload, cover normalization, manager proof, fixture counts; `:136` YouTube `--preflight` observed outputs, unchanged payload, private default, quota/no-retry, fixture proof). |
| Runtime-requires snapshot | `plugins/kk/tests/runtime-requires.test.ts:166` | Entity count 27→28 (22 skills, 6 commands) plus the 0551 provenance comment; group counts at `:191` updated to 13/9/6 for the new `[cli:kk, cli:spur, local-fs]` skill. |
| Narrow test | `plugins/kk/tests/daily-news-video.test.ts:18` | Source assertions for AC1: skill frontmatter/requires/relative references, five stage headings and tested commands, 5.6 formula + count convention + both budget windows, three handoff channels + approval/no-retry + visible CTA, walkthrough fixtures/outputs, channel reference payload/preflight/fixture proofs (6 tests). |

#### Plan ledger notes

- Step 3 refreshed the bundle before installation and the authorized `superskill install kk --marketplace .claude-plugin/marketplace.json` ran only after the dry-run confirmed source `plugins/kk` and intended targets.
- Step 4's full `bun run gate` was deliberately not run in implement (the implement-stage contract defers the single full project gate to the pipeline `gate` state); targeted tests, `spur rule run --preset recommended-pre-check`, and `spur task gate 0551 light` ran instead.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/kk/skills/daily-news-video/SKILL.md:1-11` frontmatter/requires; five stages `plugins/kk/skills/daily-news-video/SKILL.md:48-191`; format decision table `plugins/kk/skills/daily-news-video/SKILL.md:76-81`; failure stops `plugins/kk/skills/daily-news-video/SKILL.md:193-204`; three handoffs `plugins/kk/skills/daily-news-video/SKILL.md:206-220` and `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:13-180`; reproducible example `plugins/kk/skills/daily-news-video/references/walkthrough.md:11-361`; validation/evaluation named checks `superskill skill validate plugins/kk/skills/daily-news-video --json` → `{"valid":true,"findings":[]}` and `superskill skill evaluate ... --json` → PASS; bundle copy `apps/cli/plugins/kk/skills/daily-news-video/SKILL.md:1` byte-identical to source; installed `.agents`/`.hermes`/Claude-cache copies carry both references and validate; `plugins/kk/tests/daily-news-video.test.ts:18-110` 6 pass, `plugins/kk/tests/runtime-requires.test.ts:166-200` 4 pass |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — R1: Centralized daily-news-video skill owns the end-to-end short-video workflow | MET | test | `superskill skill validate plugins/kk/skills/daily-news-video --json` → valid, no findings; `superskill skill evaluate ...` → verdict PASS; bundle `apps/cli/plugins/kk/skills/daily-news-video/SKILL.md:1` matches source and installed skill resolves `references/{walkthrough.md,channel-handoffs.md}` (`superskill skill validate /Users/robin/.agents/skills/kk-daily-news-video --json` → valid); walkthrough reproduces five stages, both budgets (196/87 spoken chars independently counted against 224/92 targets) and three safe handoffs at `plugins/kk/skills/daily-news-video/references/walkthrough.md:11-361` + `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:13-180`; `docs/tasks/0551_create-and-validate-daily-news-video-skill-in-plugins-kk.md:105-157` records command results and installed paths; fixture tests pass (`plugins/generations/video-gen/tests/daily-short.test.ts` 12, `avatar-provider.test.ts` filtered 9, `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts` R6 4, `plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts` 16, `cover-crop.test.ts` 12, `shipinhao-pub.test.ts` crop 3, `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts` 26) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0551

**Scope:** working tree for 0551 — `docs/tasks/0551_create-and-validate-daily-news-video-skill-in-plugins-kk.md`, `plugins/kk/skills/daily-news-video/SKILL.md`, `plugins/kk/skills/daily-news-video/references/walkthrough.md`, `plugins/kk/skills/daily-news-video/references/channel-handoffs.md`, `plugins/kk/tests/daily-news-video.test.ts`, `plugins/kk/tests/runtime-requires.test.ts`
**Dimensions:** functional, security, efficiency, correctness, usability, architecture

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition | Enforce |
|---|----------|-----------|---------|----------|-------------|---------|
| 1 | P4 (advisory) | usability | YouTube handoff prose says `options.privacyStatus` "may be `unlisted` or `public`, anything else refuses", omitting the accepted explicit `private` value (`YOUTUBE_PRIVACY_VALUES = ['private', 'unlisted', 'public']`); no safety impact because `private` is already the default. | `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:161` | ACCEPTED | prose |
| 2 | P4 (advisory) | correctness | Walkthrough labels the `video-prepare` stdout summary JSON as the content of `<root>/request.json`; the written file is the single-`Doc` `video-gen-request` envelope whose `metadata` carries those fields. | `plugins/kk/skills/daily-news-video/references/walkthrough.md:283` | ACCEPTED | prose |

##### Functional Traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/kk/skills/daily-news-video/SKILL.md:1-11` frontmatter/requires; five stages `plugins/kk/skills/daily-news-video/SKILL.md:48-191`; format decision table `plugins/kk/skills/daily-news-video/SKILL.md:76-81`; failure stops `plugins/kk/skills/daily-news-video/SKILL.md:193-204`; three handoffs `plugins/kk/skills/daily-news-video/SKILL.md:206-220` and `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:13-180`; reproducible example `plugins/kk/skills/daily-news-video/references/walkthrough.md:11-361`; validation/evaluation named checks `superskill skill validate plugins/kk/skills/daily-news-video --json` → `{"valid":true,"findings":[]}` and `superskill skill evaluate ... --json` → PASS; bundle copy `apps/cli/plugins/kk/skills/daily-news-video/SKILL.md:1` byte-identical to source; installed `.agents`/`.hermes`/Claude-cache copies carry both references and validate; `plugins/kk/tests/daily-news-video.test.ts:18-110` 6 pass, `plugins/kk/tests/runtime-requires.test.ts:166-200` 4 pass |

##### Acceptance Criteria Verification

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — R1: Centralized daily-news-video skill owns the end-to-end short-video workflow | MET | command + test + static-ref | `superskill skill validate plugins/kk/skills/daily-news-video --json` → valid, no findings; `superskill skill evaluate ...` → verdict PASS; bundle `apps/cli/plugins/kk/skills/daily-news-video/SKILL.md:1` matches source and installed skill resolves `references/{walkthrough.md,channel-handoffs.md}` (`superskill skill validate /Users/robin/.agents/skills/kk-daily-news-video --json` → valid); walkthrough reproduces five stages, both budgets (196/87 spoken chars independently counted against 224/92 targets) and three safe handoffs at `plugins/kk/skills/daily-news-video/references/walkthrough.md:11-361` + `plugins/kk/skills/daily-news-video/references/channel-handoffs.md:13-180`; `docs/tasks/0551_create-and-validate-daily-news-video-skill-in-plugins-kk.md:105-157` records command results and installed paths; fixture tests pass (`plugins/generations/video-gen/tests/daily-short.test.ts` 12, `avatar-provider.test.ts` filtered 9, `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts` R6 4, `plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts` 16, `cover-crop.test.ts` 12, `shipinhao-pub.test.ts` crop 3, `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts` 26) |

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-15T16:51:27.081Z todo → wip (system)
- 2026-12-15T17:01:26.617Z wip → testing (system)
- 2026-12-15T17:01:28.699Z testing → done (system)

