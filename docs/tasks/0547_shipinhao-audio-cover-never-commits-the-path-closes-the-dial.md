---
schema_version: 1
name: "shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty"
status: todo
template: issue
created_at: 2026-12-13T06:04:41.460Z
updated_at: "2026-12-13T08:01:58.163Z"

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 3
---

## 0547. shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty

### Background

Captured from the creation title: "shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty".

**Refine corrections (2026-12-12, `--depth ready`).** Audited every claim against the tree at `fe882285`:

- **Verified, unchanged:** the retry ladder is at its ceiling — `coverCommitBudgetMs ?? SHP_COVER_SAVE_WAIT_MS` (60 s) with the bounded re-attach at `plugins/publishings/shipinhao-pub/src/audio-flow.ts:488-497`; `CROP_IMAGE` is still the `img`-based selector (`:282`) and the flow's own path does find an `<img>`, so "not the selector" stands; the receipt on disk is `uncertain / effect unknown` with the submit-refusal error; the episode really is live on surfdash zh/en/ja, the podcast feed, the WeChat draft, Jike, Weibo, Threads and LinkedIn.
- **Correction 1 — this is a regression of a shipped invariant, not a missing feature.** Task 0407 (done) set R1 = "commit the 封面 before submitting; success is the crop dialog closing". 0547 is that identity failing: closure and commitment are now separate events. The task's requirements were rewritten to say so (R1), so the fix replaces an evidence rule instead of adding coverage.
- **Correction 2 — the two entry paths are not equivalent.** The raw `setInputFiles` probe saw `canvas.cr-image` with `imgs=0`, while the plugin's tile-click path finds an `<img>`; the mount state depends on how the file arrived. Design hypothesis 1, and the reason Plan step 1 asks for the by-hand DOM rather than another scripted attempt.
- **Correction 3 — the session lifetime is environment, not defect.** The profile refused readiness within 158 s of a verified login session (`headed shipinhao readiness refused within 158000ms` after ~3 h), so every retest starts with a login; it is a non-goal, not a requirement.
- **Correction 4 — scope narrowed and de-duplicated.** The audio intake envelope (WAV/MP3, ≥10 s, ≥64 kbps, ≤1 GB) landed separately as `src/audio-envelope.ts` + stage `audio-envelope` (`21f576ce`), so nothing in this task is about file validity; 图文/视频/music rails are untouched.
- **Triage:** one issue, still valid, owned by nobody else (0407 is done and its criterion is what broke). No requirement dropped; estimate set to 3 h, priority P2 (a daily tier-1 channel that currently fails every run).

### Requirements

- [ ] R1. The cover counts as committed only when the console accepted it: the success evidence is the cover tile carrying a committed cover (a new preview slot / changed slot descriptor), never "the 编辑音频封面 dialog closed". Measured 2026-12-12: both are true at once and the form still refuses the submit with 「请上传封面」, so closure alone is not evidence.
- [ ] R2. A cover that never commits fails at its own stage (`audio-cover`) naming the missing tile evidence — not later as the submit's 「请上传封面」 under `audio-submit-validation`, which today makes a cover defect look like a form defect.
- [ ] R3. Ground the change in one recorded manual console pass (by hand: attach, 确认, record the tile DOM and the network entry), and do not grow the retry ladder — the vendor 60 s commit budget plus one re-attach (`src/audio-flow.ts:488-497`) is already the ceiling.
- [ ] R4. Regression: the audio row publishes end to end on the existing 20261212 build (`30-audio/20261212_11_generate_content.mp3` + `23-cover/20261212_07_cover_cover-1x1.png`) with a NEW 音频管理 row carrying the title, receipt `status: succeeded / effect: confirmed`.

**Non-goals:** the 图文/视频/music rails on the same console (unchanged); the short session lifetime that forces a fresh `profile-check.ts login` before any retest (environment fact, not this defect); the audio intake envelope — WAV/MP3 ≥10 s, ≥64 kbps, ≤1 GB — which is already enforced pre-browser by `src/audio-envelope.ts` (stage `audio-envelope`).

### Acceptance Criteria

```gherkin
Scenario: AC1 — One manual console pass is recorded before any code changes (req: R3)
  Given the operator has run `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login`
  When a cover is attached by hand on /platform/post/createAudio and 确认 is pressed
  Then the pass records (a) whether the tile shows a preview, (b) the network entry for the cover upload and (c) the tile's DOM when it commits — and the result is filed on this task

Scenario: AC2 — Success is tile evidence, not dialog closure (req: R1, R2)
  Given a crop dialog that closes without the form accepting the cover
  When attachAudioCover completes
  Then it reports a typed `audio-cover` failure naming the missing tile evidence, and no submit is attempted with an absent cover

Scenario: AC3 — A tooltip-shaped dialog is not a committed cover (req: R1)
  Given the fake page whose crop dialog closes and whose tile stays empty
  When the audio flow runs
  Then the receipt is `failed / effect none` at stage `audio-cover`, not `uncertain / unknown` after a submit

Scenario: AC4 — The 20261212 build publishes end to end (req: R4)
  Given the 20261212 episode mp3 and its 1:1 cover, and a verified 视频号 session
  When `kk news publish-send --work-dir .works/kk-news-generate/20261212 --window after-generate --tier 1` runs
  Then the receipt is succeeded / confirmed and a new title-carrying row appears in 音频管理
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

#### Q&A entry — 2026-12-13T08:01:42.571Z

- **Q: Is this a new feature or a regression?** A: A regression of task 0407 R1's shipped invariant ("success is the crop dialog closing"). Closure and commitment are now separate events, so the evidence rule is replaced rather than extended.
- **Q: Does the audio intake envelope (WAV/MP3, ≥10 s, ≥64 kbps, ≤1 GB) belong here?** A: No. It shipped separately as `src/audio-envelope.ts` + stage `audio-envelope` (`21f576ce`), measured pre-browser; file validity is out of scope.
- **Q: Add more retries while we are here?** A: No. The ladder is at the vendor's own ceiling (60 s commit budget, one re-attach). Another attempt would hide a missing commit signal instead of fixing it.
- **Q: Freeze a selector now to save the recon?** A: No. The 音频 tile's committed-slot descriptor has never been measured; guessing it is how the `img`-based `CROP_IMAGE` assumption aged into this bug. Plan 1 measures it once.
- **Q: Link the task to a feature?** A: Deferred to the operator (feature linking reopens a `verifying` parent). The task stays an orphan until someone names the owning feature.

### Design

**Direction: make the tile the oracle.** 0407 R1 named "the crop dialog closed" as the commit signal because on 2026-11-18 closing and committing were one event. They are not any more, so `attachAudioCover` (`plugins/publishings/shipinhao-pub/src/audio-flow.ts:183-262`) must be re-grounded on what the form itself treats as a cover: a committed slot in the tile. This task **supersedes 0407 R1's evidence rule** (0407 is `done`; no dependency edge — the break is in the assumption, not in shipped code 0407 still owns).

**WHERE / frozen names.** All inside `plugins/publishings/shipinhao-pub`:

| Name | Kind | Fate |
| --- | --- | --- |
| `audioCoverSlotDescriptor(page)` | new function, `src/audio-flow.ts` | returns `{ found, descriptor }` for the 音频 cover slot, modelled on `coverSlotEvidenceScript` (`src/flow.ts:803-818`) |
| `attachAudioCover(page, coverPath, stepTimeoutMs)` | existing export (`:183`) | signature unchanged; its success test changes |
| `cleared` | existing local in `attachAudioCover` (`:247`) | stops being the success test (it reads 「请上传封面」, which only renders after a refusal — vacuous before submit) |
| `audio-cover` | existing failure stage | the stage a non-committing cover now reports |
| `coverCommitBudgetMs` / `SHP_COVER_SAVE_WAIT_MS` | existing (`:48`, selectors `:163`) | unchanged: 60 s vendor ceiling stays |

**WHAT.** Success becomes "a cover slot exists whose descriptor differs from the pre-attach snapshot", and the submit is skipped when that is false; the descriptor shape itself is measured on the manual pass (Plan 1), never guessed.

**Algorithm (non-obvious part).** Snapshot the descriptor before the tile click → attach → poll for a changed descriptor with the vendor 60 s budget → on change, proceed to 合集/submit; on timeout, return a typed `audio-cover` failure. Never treat the dialog's disappearance as the signal, and never submit to "find out".

**Anti-patterns — do not implement.** Growing the retry ladder (`audio-flow.ts:477-500` already holds the vendor ceiling + one re-attach); resurrecting 「请上传封面」 as a pre-submit check; blocking the row on a `confirm-none` resend when the tile is empty; touching the 图文/视频/music rails.

**Concurrency.** Task 0546 (`wip`, H3 artwork replay) edits `plugins/kk/scripts/*` and `apps/cli/src/*`; it shares no file with this task. No other task owns this defect.

### Plan

- [ ] 1. (R3) `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login` — the session expires in ~3 h — then in that browser open `内容管理 → 音频 → 发表音频`, attach `23-cover/20261212_07_cover_cover-1x1.png` by hand, press 确认, and record the tile DOM before/after, whether a preview renders, and the network entry for the cover upload. This decides Root Cause hypothesis 1 vs 2 and freezes the descriptor shape Design names.
- [ ] 2. (R1) Add `audioCoverSlotDescriptor(page)` and take the pre-attach snapshot inside `attachAudioCover`.
- [ ] 3. (R1, R2) Re-gate `attachAudioCover`: success = changed slot descriptor within the existing 60 s budget; drop `cleared` as the success test; return a typed message naming the missing evidence. Submit stays unreachable on an empty tile.
- [ ] 4. (R1, R2) Extend the fake page in `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts`: "dialog closes, tile empty" → stage `audio-cover`, no submit; "tile descriptor changes" → submit runs. AC3 is the first case.
- [ ] 5. (R3) If step 1 shows the tile never commits by hand either: stop — record the console's own error, keep the row `failed / effect none`, and open the account/profile follow-up instead of shipping a selector.
- [ ] 6. (R4) Live proof on the existing build: `kk news publish-send --work-dir .works/kk-news-generate/20261212 --window after-generate --tier 1 --confirm-none`, then `kk news publish-settle --work-dir … --window after-generate`; require a fresh 音频管理 row and `succeeded / confirmed`, then `kk news publish-report` exits 0.

**Verification intent:** unit layer = `tests/audio-flow.test.ts` (fake page, no browser); live layer = the `publish-send` receipt plus the 音频管理 row (AC4). Both are observable without reading logs.

### Root Cause

**Not established yet — this is the one thing the task exists to settle.** What the 2026-12-12 investigation eliminated, with the evidence still on disk:

- **Readiness/dispatch (`cropReady`, `cropped`, `cleared`)** — all three report success in the live flow (`audio-flow.ts:222-247`), so the dialog does mount, its cropper evidence is found and 确认 does close it.
- **The cover file** — 576×576 PNG (398 KB) and a 1344×1344 crop of the same artwork fail identically, both inside the console's own 1:1 / jpg-jpeg-png / ≤8 MB hint.
- **The audio** — reproduces with no audio attached at all, so "still transcoding" is not the trigger.
- **Click mechanics** — an independent probe called `setInputFiles` on `div.cover-wrap input[type=file]`, waited 4 s, then clicked the footer's only `button:text-is("确认")`; the dialog closed, `div.cover-wrap` returned to its empty state (`div.cover-svg-wrap`, audio-wave icon) and **no cover-upload request was issued**.

What changed since 0407 R1 shipped ("success is the crop dialog closing") is that this identity no longer holds: closure and commitment have come apart. Two live hypotheses remain, and the manual pass in Plan step 1 discriminates them:

1. **Entry-path state.** The croppie widget may need its own byte path (the tile's `transfer` handler) rather than a direct hidden-input write; the plugin's tile click and the probe's `setInputFiles` both end in the same empty tile, but the dialog DOM differed (`imgs=0` on the probe, `img` found on the flow's path), which suggests the widget's internal state depends on how the file arrived.
2. **Account/site-side rejection.** The crop upload endpoint may now refuse the request for this account/profile without rendering a visible error. This is distinguishable only from the network log in the manual pass.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

Investigated live on 2026-12-12 (five console visits, one headed probe per hypothesis). What is ruled out:

- **The readiness selector is not the fault.** `cropReady`, `cropped` and `cleared` all report success, so the crop dialog does mount, its `<img>` is found, and 确认 closes it.
- **Not the cover file.** 576×576 PNG (398 KB, inside the console's 1:1 / jpg-png / ≤8 MB hint) and the 1344×1344 crop both fail identically.
- **Not the audio.** Reproduced with no audio attached at all, so processing state is irrelevant.
- **Not the click mechanics.** An independent probe did `setInputFiles` on the hidden `div.cover-wrap input[type=file]`, waited 4 s, then clicked the dialog footer's only `button:text-is("确认")` — dialog closed, `div.cover-wrap` returned to its EMPTY state (`div.cover-svg-wrap`, audio-wave icon), and **no cover-upload request was issued at all**.

So the console's own 编辑音频封面 → 确认 path commits nothing for this profile, and the 音频 form then refuses `发表音频` with 「请上传封面」. Two more constraints observed afterwards: the profile's site session also expired within ~3 h of a verified login (`headed shipinhao readiness refused within 158000ms`), so any live retest needs a fresh `profile-check.ts login` first.

Next session, in order:
1. `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login`, then open the console by hand and attach a cover manually. Record (a) whether the tile shows a preview after 确认, (b) the network entry for the cover upload, (c) the tile's DOM when it works. That single observation separates "the widget needs a real user gesture" from "the account/site now rejects this upload".
2. Re-measure `attachAudioCover` against that recording; the retry ladder is already at its ceiling (vendor 60 s commit budget + one re-attach), so the fix is evidence-driven, not another retry.
3. Keep the row `uncertain` until a fresh 音频管理 row carries the title. The episode itself is live on surfing.salty.vip (zh/en/ja), the podcast feed, the WeChat draft, Jike, Weibo, Threads and LinkedIn.

### Testing

<!-- Filled during verification: regression command(s), outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- **Evidence (on disk, this checkout):** `.works/kk-news-generate/20261212/4-publish/receipts/shipinhao-pub.audio.json` (`uncertain / effect unknown`, submit refused with 「请上传封面」) · `fanout-result.shipinhao-pub.audio.json` + `.retry.json` (same stage, 90-162 s per attempt) · fixtures for the live proof: `30-audio/20261212_11_generate_content.mp3` (14 min, 48 kHz mono), `23-cover/20261212_07_cover_cover-1x1.png` (576×576).
- **Code this task moves:** `plugins/publishings/shipinhao-pub/src/audio-flow.ts:183-262` (`attachAudioCover`), `:477-500` (post-refusal recovery), `src/flow.ts:803-818` + `:1718`/`:1786` (`coverSlotEvidenceScript` — the video rail's precedent for slot evidence).
- **Prior task / superseded rule:** `docs/tasks/0407_shipinhao-audio-publish-cannot-read-its-works-row-so-every-s.md` (done; R1 = "success is the crop dialog closing").
- **Console intake hint (read 2026-12-12):** `上传WAV、MP3格式的音频，时长不低于10s，码率不低于64kbps，文件大小不超过1GB，音乐内容请在音乐入口上传。`
- **Session context:** `plugins/publishings/shipinhao-pub/src/profile-check.ts` — a verified login refuses readiness within ~3 h (`headed shipinhao readiness refused within 158000ms`), so each retest starts with a login.
- **Concurrent lane:** task 0546 (`wip`, H3 artwork) — `plugins/kk/scripts/*`, `apps/cli/src/*`; no shared file.

### History

- 2026-12-13T08:01:58.163Z backlog → todo (system)

