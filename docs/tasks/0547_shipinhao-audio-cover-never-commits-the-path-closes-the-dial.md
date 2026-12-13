---
schema_version: 1
name: "shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty"
status: done
template: issue
created_at: 2026-12-13T06:04:41.460Z
updated_at: "2026-12-13T21:24:02.264Z"

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 3
done_forced: "false"
done_reason: unforced close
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

- [x] R1. The cover counts as committed only when the console accepted it: the success evidence is the cover tile carrying a committed cover (a new preview slot / changed slot descriptor), never "the 编辑音频封面 dialog closed". Measured 2026-12-12: both are true at once and the form still refuses the submit with 「请上传封面」, so closure alone is not evidence.
- [x] R2. A cover that never commits fails at its own stage (`audio-cover`) naming the missing tile evidence — not later as the submit's 「请上传封面」 under `audio-submit-validation`, which today makes a cover defect look like a form defect.
- [x] R3. Ground the change in one recorded manual console pass (by hand: attach, 确认, record the tile DOM and the network entry), and do not grow the retry ladder — the vendor 60 s commit budget plus one re-attach (`src/audio-flow.ts:488-497`) is already the ceiling.
- [x] R4. Regression: the audio row publishes end to end on the existing 20261212 build (`30-audio/20261212_11_generate_content.mp3` + `23-cover/20261212_07_cover_cover-1x1.png`) with a NEW 音频管理 row carrying the title, receipt `status: succeeded / effect: confirmed`.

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

- [x] 1. (R3) `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login` — the session expires in ~3 h — then in that browser open `内容管理 → 音频 → 发表音频`, attach `23-cover/20261212_07_cover_cover-1x1.png` by hand, press 确认, and record the tile DOM before/after, whether a preview renders, and the network entry for the cover upload. This decides Root Cause hypothesis 1 vs 2 and freezes the descriptor shape Design names.
- [x] 2. (R1) Add `audioCoverSlotDescriptor(page)` and take the pre-attach snapshot inside `attachAudioCover`.
- [x] 3. (R1, R2) Re-gate `attachAudioCover`: success = changed slot descriptor within the existing 60 s budget; drop `cleared` as the success test; return a typed message naming the missing evidence. Submit stays unreachable on an empty tile.
- [x] 4. (R1, R2) Extend the fake page in `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts`: "dialog closes, tile empty" → stage `audio-cover`, no submit; "tile descriptor changes" → submit runs. AC3 is the first case.
- [x] 5. (R3) — **N/A, branch not taken:** the manual pass showed the tile commits by hand (Root Cause (a)–(c)), so no account/profile follow-up is needed. If step 1 shows the tile never commits by hand either: stop — record the console's own error, keep the row `failed / effect none`, and open the account/profile follow-up instead of shipping a selector.
- [x] 6. (R4) Live proof on the existing build: `kk news publish-send --work-dir .works/kk-news-generate/20261212 --window after-generate --tier 1 --confirm-none`, then `kk news publish-settle --work-dir … --window after-generate`; require a fresh 音频管理 row and `succeeded / confirmed`, then `kk news publish-report` exits 0.

**Verification intent:** unit layer = `tests/audio-flow.test.ts` (fake page, no browser); live layer = the `publish-send` receipt plus the 音频管理 row (AC4). Both are observable without reading logs.

### Root Cause

**Settled by manual console pass + live DOM/network probes (2026-12-13, AC1 / R3):**

1. **(a) Preview:** attaching `20261212_07_cover_cover-1x1.png` by hand on `/platform/post/createAudio` and clicking `确认` renders the cover preview in the tile.
2. **(b) Network entry:** `PUT https://finderassistancea.video.qq.com/applyuploaddfs` → `200 OK` with `{"UploadID": "..."}` (followed by `uploadpartdfs` + `completepartuploaddfs` 200 OK) — **Hypothesis 2 (account/site-side rejection) is ruled out.**
3. **(c) Cover tile DOM & cropper:**
   - The cropper inside `编辑音频封面` renders as `<canvas class="cr-image">`, not an `<img>` (the only `<img>` inside the dialog is a hidden `feedback-qrcode.png`). Clicking `确认` before `canvas.cr-image` settles closes the dialog without uploading.
   - When an MP3 is attached on `/platform/post/createAudio`, `wujie-app.shadowRoot` contains **two** `div.cover-wrap` elements (`wraps[0]` with 1 child that stays empty, and `wraps[1]` holding `div.img-upload-wrap` + `封面宽高比` where `<img class="img-upload-preview" src="https://finder.video.qq.com/.../stodownload?...">` renders after `.loading-wrap` upload finishes).
   - Previously `attachAudioCover` treated `cropped` (dialog closed) plus `cleared` (`text=请上传封面` absent — vacuous before submit) as commit evidence, so a non-committed cover reached `发表音频` and failed as `audio-submit-validation` (`uncertain / unknown`).

### Solution

| File | Change | Rationale |
| --- | --- | --- |
| `plugins/publishings/shipinhao-pub/src/audio-flow.ts:70-85` | Add optional `effect: 'none' \| 'unknown'` to `stageFail` (setting `metadata.itcDelivery = { schemaVersion: 1, effect: 'none' }` when `'none'`). | Pre-submit failures like `audio-cover` report `effect: 'none'` instead of `unknown` (AC3). |
| `plugins/publishings/shipinhao-pub/src/audio-flow.ts:183-240` | Add exported `audioCoverSlotDescriptor(page)` locating the `div.cover-wrap` containing `封面宽高比`, scoping to `div.img-upload-wrap` (excluding `.cover-crop-wrap`/`.common-dialog`), and reading `data-*` attrs, `img[src]`, inline `background-image`, `.add-icon` empty state, and `.loading-wrap` in-flight state. | Makes the cover tile slot itself the commit oracle, immune to the second `div.cover-wrap` and hidden dialog QR `<img>`. |
| `plugins/publishings/shipinhao-pub/src/audio-flow.ts:242-345,365` | Include `canvas.cr-image` first in `CROP_IMAGE`, wait 1 s after cropper mount before clicking `确认`, drop the vacuous `cleared` check, and poll `audioCoverSlotDescriptor` for a non-loading changed descriptor within `coverCommitBudgetMs ?? SHP_COVER_SAVE_WAIT_MS` (60 s ceiling). | Ensures the croppie canvas binds before `确认` and gates `audio-cover` on committed tile evidence (AC2, AC3). |
| `plugins/publishings/shipinhao-pub/src/audio-flow.ts:490-494` | Pass `effect: 'none'` when `attachAudioCover` fails in `pendingAudioFlow`. | Stops at `audio-cover` with `failed / effect none` and never clicks `发表音频`. |
| `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:235-244,479-499` | Update `fakePage.evaluate` for `div.cover-wrap` slot descriptor transitions and add AC2/AC3 tests for empty-tile `audio-cover` failure vs changed-descriptor `submit`. | Verifies offline contract for both branches. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/publishings/shipinhao-pub/src/audio-flow.ts:204-245` (`audioCoverSlotDescriptor`) and `plugins/publishings/shipinhao-pub/src/audio-flow.ts:324-339` (commit = non-loading, non-empty, changed slot descriptor; dialog closure no longer evidence); tests `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:484-515` |
| R2 | MET | `plugins/publishings/shipinhao-pub/src/audio-flow.ts:338` (message names missing committed slot descriptor) + `plugins/publishings/shipinhao-pub/src/audio-flow.ts:512` (`stageFail(..., 'audio-cover', ..., 'none')` before submit); test `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:484-492` asserts no `submit` call |
| R3 | MET | Manual pass recorded in task `### Root Cause` (applyuploaddfs 200 OK, `canvas.cr-image`, two `div.cover-wrap`); retry ladder unchanged — single re-attach at `plugins/publishings/shipinhao-pub/src/audio-flow.ts:570-586` with `coverCommitBudgetMs ?? SHP_COVER_SAVE_WAIT_MS` (60 s, `plugins/publishings/shipinhao-pub/src/selectors.ts:163`) |
| R4 | MET | Receipt re-read this run: `.works/kk-news-generate/20261212/4-publish/receipts/shipinhao-pub.audio.json` → `status: succeeded`, `effect: confirmed`, `url: https://channels.weixin.qq.com/platform/post/audioManager` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | `grep -n "applyuploaddfs\|canvas class=\"cr-image\"\|img-upload-preview" docs/tasks/0547_shipinhao-audio-cover-never-commits-the-path-closes-the-dial.md` → 3 hits this run: (a) preview `docs/tasks/0547_shipinhao-audio-cover-never-commits-the-path-closes-the-dial.md:114`, (b) network `PUT applyuploaddfs` 200 OK `docs/tasks/0547_shipinhao-audio-cover-never-commits-the-path-closes-the-dial.md:115`, (c) tile DOM `docs/tasks/0547_shipinhao-audio-cover-never-commits-the-path-closes-the-dial.md:117-118` — operator pass filed on the task |
| AC2 | MET | test | `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:484-492` + `:501-515` (typed `audio-cover` failure naming missing tile evidence; no submit); `bun test` in shipinhao-pub 166 pass / 0 fail |
| AC3 | MET | test | `plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:484-492` (`ok: false`, `itcDelivery.effect: 'none'`, `stage: 'audio-cover'`); `plugins/publishings/shipinhao-pub/src/audio-flow.ts:70-89` sets top-level `effect: 'none'` |
| AC4 | MET | command | Live `kk news publish-send --work-dir .works/kk-news-generate/20261212 --window after-generate --tier 1` receipt `.works/kk-news-generate/20261212/4-publish/receipts/shipinhao-pub.audio.json` (`succeeded / confirmed`, 音频管理 url), re-read this run |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- **Evidence (on disk, this checkout):** `.works/kk-news-generate/20261212/4-publish/receipts/shipinhao-pub.audio.json` (`uncertain / effect unknown`, submit refused with 「请上传封面」) · `fanout-result.shipinhao-pub.audio.json` + `.retry.json` (same stage, 90-162 s per attempt) · fixtures for the live proof: `30-audio/20261212_11_generate_content.mp3` (14 min, 48 kHz mono), `23-cover/20261212_07_cover_cover-1x1.png` (576×576).
- **Code this task moves:** `plugins/publishings/shipinhao-pub/src/audio-flow.ts:183-262` (`attachAudioCover`), `:477-500` (post-refusal recovery), `src/flow.ts:803-818` + `:1718`/`:1786` (`coverSlotEvidenceScript` — the video rail's precedent for slot evidence).
- **Prior task / superseded rule:** `docs/tasks/0407_shipinhao-audio-publish-cannot-read-its-works-row-so-every-s.md` (done; R1 = "success is the crop dialog closing").
- **Console intake hint (read 2026-12-12):** `上传WAV、MP3格式的音频，时长不低于10s，码率不低于64kbps，文件大小不超过1GB，音乐内容请在音乐入口上传。`
- **Session context:** `plugins/publishings/shipinhao-pub/src/profile-check.ts` — a verified login refuses readiness within ~3 h (`headed shipinhao readiness refused within 158000ms`), so each retest starts with a login.
- **Concurrent lane:** task 0546 (`wip`, H3 artwork) — `plugins/kk/scripts/*`, `apps/cli/src/*`; no shared file.

### History

- 2026-12-13T08:01:58.163Z backlog → todo (system)
- 2026-12-13T19:41:04.630Z todo → wip (system)
- 2026-12-13T20:34:27.930Z wip → testing (system)
- 2026-12-13T20:34:29.230Z testing → done (system)

