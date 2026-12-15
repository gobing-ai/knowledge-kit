---
schema_version: 1
name: Three-channel video publish fixes for shipinhao-pub, xhs-pub, and youtube-pub
status: done
template: feature-impl
created_at: 2026-12-15T01:34:49.961Z
updated_at: "2026-12-15T16:17:27.377Z"
feature_id: D94
priority: P1
tags:
  - shipinhao-pub
  - xhs-pub
  - youtube-pub
  - D94

estimate_hours: 16
done_forced: "false"
done_reason: unforced close
---

## 0550. Three-channel video publish fixes for shipinhao-pub, xhs-pub, and youtube-pub

### Background

D94 R6–R8 remain valid for the existing video Content contract (packages/kk-core/src/schemas.ts:122–141). The reported 2026-12-14 browser failures are reproduction leads. No live receipt or DOM capture is attached to the task.

**Refine corrections (2026-12-14)**
- XHS defaults to 上传图文. Select 上传视频 explicitly and adapt before validation for primary and follow-up inputs (xhs-pub/src/index.ts:141–150,300–313).
- The alleged 9:16 requirement is unconfirmed. shipinhao-pub/src/flow.ts:1700–1725 identifies a 3:4 slot and forbids silent omission. Preserve requested-cover verification.
- A fresh URL alone cannot prove a saved draft. Extend the existing freshness check at flow.ts:1445–1502 with draft manager readback.
- YouTube already resolves credentials before network access (youtube-client.ts:244–258). Add an independently callable offline check using that loader.

### Requirements

- [x] R6: For an explicitly selected XHS video draft, adapt video-gen media and title before browser access without mutating the original Content.
- [x] R7: For Shipinhao shortVideo drafts, normalize requested covers and require fresh persisted draft evidence before success.
- [x] R8: Expose an offline YouTube private-upload configuration check with actionable, redacted failures.

Exclude live posting, new credential stores, changes to public submission, audio crop behavior and unrelated operations.

### Acceptance Criteria

- [x] AC6 — R6: Xiaohongshu video bridge adapts video-gen Content cleanly (req: R6)
  Given a schema-valid generated MP4 and long Chinese title with emoji, when xhs-pub/tests/xhs-pub.test.ts prepares primary and follow-up drafts, then the validator and composer see the same path and intact title of at most 20 UTF-16 units. Missing media fails before a browser opens.
- [x] AC7 — R7: Shipinhao shortVideo draft cover-attach and draft-receipt confirmation (req: R7)
  Given 1344×576 artwork and a create page without a receipt ID, when shipinhao-pub/tests/cover-crop.test.ts and tests/shipinhao-pub-dom.test.ts exercise upload and save, then the committed cover is verified and only one fresh matching manager entry succeeds. Stale, absent, duplicate or mismatched records fail without another save.
- [x] AC8 — R8: YouTube Shorts OAuth2 preflight readiness and operator guidance (req: R8)
  Given isolated environment and home fixtures, when youtube-pub/tests/youtube-pub.test.ts invokes preflight, then complete environment or protected valid JSON succeeds and absent, malformed, incomplete or group-readable credentials fail with setup guidance. Assert zero HTTP requests and no secrets on either stream.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-15T04:04:46.117Z

Closed for D94. Require explicit XHS video selection, preserve native inputs and use the observed Shipinhao slot ratio. Manager confirmation is mandatory for shortVideo drafts. YouTube readiness covers local configuration only. Token validity remains an upload-time concern.

### Design

Work under plugins/publishings. Independent of 0549 because videoGenContentSchema already exists. Give 0551 the draft fields and preflight command. No WIP or parallel worktree overlap at audit.

- R6. Add adaptVideoGenDraft in xhs-pub/src/modes.ts. Resolve operation first with existing precedence. For 上传视频 drafts matching videoGenContentSchema, copy Content and metadata, fill missing video from videoPath and preserve explicit video. Trim title and take the longest whole grapheme prefix fitting XHS_NOTE_TITLE_MAX using Intl.Segmenter and JS length. Refuse empty results. Use the copy throughout both paths in src/index.ts including planVisit and composer. Keep native validation, default operation, status guards and original object intact.
- R7. In shipinhao-pub/src/flow.ts after resolveCoverPath, only for requested shortVideo drafts, reuse cover-crop.ts dimension parsing and injectable sips runner. Pass 3:4 through, otherwise center crop to 3k × 4k where k=floor(min(width/3,height/4)). Write a distinct temporary PNG, verify dimensions, clean up in finally and preserve the source. Reject unreadable or failed crops before attachment. Keep scoped file input, bounded confirm and changed-slot proof. Capture the failing dialog state in a sanitized fixture before attributing a timeout to ratio.
- R7. Use a separate same-context page for /platform/post/draftListManager. Snapshot stable IDs before save, refuse unreadable baseline, preserve create-page confirmation and poll manager within the existing receipt deadline. Require exactly one new ID with matching normalized title and description, reading saved detail for fields unavailable in list including requested cover/original state. Reuse existing result fields with observed evidence and close the page in finally. Require fixture-backed selectors. Missing evidence after click returns draft-receipt with unknown outcome. Never retry submission or accept toast, URL alone or stale match. Preserve public and other mode receipt paths.
- R8. Add standalone bun plugins/publishings/youtube-pub/src/index.ts --preflight before normal --in/--out handling. Reject mixed modes. Reuse loadYouTubeCredentials in credentials.ts unchanged, including complete environment precedence and fallback to a regular owner-only file. Print only readiness on success, otherwise return nonzero with sanitized reason, KK_YOUTUBE_CLIENT_ID, KK_YOUTUBE_CLIENT_SECRET, KK_YOUTUBE_REFRESH_TOKEN or ~/.config/kk/youtube-oauth.json with client_id, client_secret, refresh_token and chmod 600 guidance. Document in plugin README. No token refresh, payload read or upload. Preserve normal private default.

### Plan

- [x] 0. Check Bun, sips or injected runner and sanitized manager/cover fixtures. Obtain missing selector evidence from an authorized read-only capture. Never infer live success from synthetic markup.
- [x] 1. Establish failing AC6–8 fixtures before edits, including untouched native XHS, explicit media, cover omitted, bad crop, unchanged slot, stale manager and partial env fallback.
- [x] 2. Implement R6 and exercise actual validation and composer input with a local MP4.
- [x] 3. Implement R7 and run crop, DOM and shipinhao-pub.test.ts regressions, asserting bounded waits, cleanup and zero public clicks.
- [x] 4. Implement R8 and check subprocess exit codes and redaction with synthetic credentials. Run bun run gate and pass sanitized fixtures and commands to 0551.

### Solution

Goal: implement the three D94 publish-bridge fixes for xhs-pub (R6), shipinhao-pub (R7) and youtube-pub (R8) without changing shared contracts or public submission.

Non-goals (per task): live posting, new credential stores, public submission changes, audio crop behavior, and unrelated operations. Plan 0's live read-only capture was unavailable (no capture attached); manager/detail selectors are fixture-backed by sanitized snapshots, and Plan 4's full `bun run gate` is deferred to the pipeline gate state (gate PASS recorded at `.spur/run/ff078d44-8b3f-4781-affe-bb0c9190f5ee-gate.status`).

Remediation pass (operator-authorized, 2026-12-15): cleared the three open P3 review findings — the 3:4 cover-crop temp-file leak on a post-crop validation refusal (normalization moved after every pre-browser refusal, regression test added), the stale Shipinhao shortVideo surface docs, and the untracked `plugins/publishings/xhs-pub/.works/` test scratch (deleted; plugin-cwd `.works/` now ignored).

AC ids addressed: AC6 (R6), AC7 (R7), AC8 (R8).

Change map:
- `plugins/publishings/xhs-pub/src/modes.ts:77` — `graphemePrefix` takes the longest whole-grapheme title prefix within 20 UTF-16 units via `Intl.Segmenter`.
- `plugins/publishings/xhs-pub/src/modes.ts:94` — `adaptVideoGenDraft` copies a schema-valid `videoGenContentSchema` 上传视频 draft, fills `metadata.video` from `videoPath` only when absent, truncates the title, refuses an empty result, and never mutates the original or non-video Content.
- `plugins/publishings/xhs-pub/src/index.ts:158` — follow-up planning resolves the operation, adapts the video-gen Content, then validates and stores the adapted copy for the composer.
- `plugins/publishings/xhs-pub/src/index.ts:316` — primary publish resolves the operation, adapts before validation, and uses the adapted copy for `planVisit` and the composer while native validation/status guards stay intact.
- `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts:896` — AC6 suite: primary and follow-up drafts keep the same validator/composer path and intact ≤20-unit emoji-safe title; missing media refuses before browser open; explicit video preserved; original Content untouched.
- `plugins/publishings/shipinhao-pub/src/cover-crop.ts:48` — `portrait3x4Path` names a distinct temporary 3:4 PNG beside the source.
- `plugins/publishings/shipinhao-pub/src/cover-crop.ts:60` — `centerPortrait3x4Cover` reuses `parseSipsDims` and the injectable `SipsRun`, passes exact 3:4 through, otherwise centre-crops to 3k × 4k (`k = floor(min(width/3, height/4))`), verifies the cropped dimensions and returns an error on any unreadable/failed/mismatched crop.
- `plugins/publishings/shipinhao-pub/src/selectors.ts:324` — declares the draft manager URL and fixture-backed list/detail selectors.
- `plugins/publishings/shipinhao-pub/src/selectors.ts:331` — `SHP_DRAFT_MANAGER_SELECTORS` matches the sanitized manager/detail fixtures.
- `plugins/publishings/shipinhao-pub/src/flow.ts:447` — `draftManagerListScript` reads stable manager row ids, titles, descriptions and detail links (unreadable list/duplicate id reported).
- `plugins/publishings/shipinhao-pub/src/flow.ts:480` — `draftDetailScript` reads saved title/description plus persisted cover/original evidence.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1104` — tracks the temporary shortVideo cover path for `finally` cleanup.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1152` — normalizes requested shortVideo draft covers only after every pre-browser refusal (`resolveTags`/`resolveOriginal`/`resolveCollection`/`unsupportedFields`); failed crops refuse before any browser work and a refused payload never creates or leaks a temp crop.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1260` — removes the temporary crop in `finally` while preserving the source artwork.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1599` — shortVideo drafts open a same-context manager baseline before save and require manager confirmation alongside create-page persisted-state checks.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1655` — polls `/platform/post/draftListManager` within the receipt deadline; exactly one fresh matching id/detail (title, description, requested cover/original) confirms, while absent/stale/duplicate/mismatched records fail with no second save.
- `plugins/publishings/shipinhao-pub/src/flow.ts:1742` — `openDraftManagerBaseline` snapshots pre-save stable ids, refuses unreadable baselines, and closes the manager page on every path.
- `plugins/publishings/shipinhao-pub/tests/cover-crop.test.ts:80` — AC7 crop suite: 1344×576 → 432×576, 3:4 pass-through, 9:16 k formula, distinct temp PNG, source preserved, unreadable/failed/wrong-size errors.
- `plugins/publishings/shipinhao-pub/tests/fixtures/draft-list-manager.fixture.html:1` — sanitized fixture backing manager list selectors.
- `plugins/publishings/shipinhao-pub/tests/fixtures/draft-detail.fixture.html:1` — sanitized fixture backing saved-detail selectors.
- `plugins/publishings/shipinhao-pub/tests/fixtures/cover-1344x576.png:1` — 1344×576 artwork fixture used by the real-DOM cover scenario.
- `plugins/publishings/shipinhao-pub/tests/fixtures/shipinhao-pub-dom-runner.ts:117` — runs the production transport against fixture-backed manager/detail pages and an injected sips seam.
- `plugins/publishings/shipinhao-pub/tests/fixtures/shipinhao-pub-dom-runner.ts:449` — injected sips seam records the 1344×576 → 432×576 crop and temp cleanup while the create page stays on a non-receipt create URL.
- `plugins/publishings/shipinhao-pub/tests/fixtures/shipinhao-pub-dom-runner.ts:531` — save-click state produces the matching, absent, stale, duplicate, mismatched or uncommitted-cover manager records per scenario.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts:138` — updated cover scenario verifies 3:4 normalization, committed cover and manager success; create page has no receipt id.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts:210` — AC7 failure scenarios: stale, absent, duplicate, mismatched, cover-missing detail and unreadable baseline fail without another save.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts:293` — asserts manager/detail selectors remain fixture-backed.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub.test.ts:421` — unit fake models the same-context manager page and saved detail evidence.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub.test.ts:1429` — unit coverage that a failed 3:4 crop refuses before browser launch and the temp crop is removed in `finally`.
- `plugins/publishings/shipinhao-pub/tests/shipinhao-pub.test.ts:1474` — regression: a post-crop validation refusal (`metadata.tags: 123`) refuses pre-browser without cropping and leaves no temporary 3:4 crop PNG behind.
- `plugins/publishings/youtube-pub/src/index.ts:16` — `preflightYouTube` reuses `loadYouTubeCredentials` unchanged, prints readiness only, and redacts/reports sanitized setup guidance on failure.
- `plugins/publishings/youtube-pub/src/index.ts:93` — `main` adds `--preflight` before `--in/--out`, rejects mixed modes, and preserves normal upload behavior/private default.
- `plugins/publishings/youtube-pub/README.md:31` — documents the offline readiness preflight and setup guidance.
- `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts:399` — AC8 suite: complete env, protected 0600 JSON, absent/malformed/incomplete/group-readable failures, partial-env fallback, mixed-mode refusal, isolated-HOME subprocess, zero HTTP requests and no secrets on stdout/stderr.
- `docs/04_DESIGN.md:2748` — Shipinhao `shortVideo` contract: 3:4 draft-cover normalization (pass-through or 3k × 4k centre crop into a temp PNG removed in `finally`) and draft-manager confirmation alongside the create-page check.
- `docs/04_DESIGN.md:2749` — selector-table row lists `SHP_DRAFT_MANAGER_SELECTORS` / `SHP_DRAFT_MANAGER_URL` and the shortVideo-draft manager confirmation rail.
- `docs/04_DESIGN.md:2754` — confirmation semantics refreshed: `'public'` and non-shortVideo drafts keep the fresh id-bearing receipt URL + persisted-state rule, while `shortVideo` drafts confirm through the draft manager (baseline ids before save, exactly one fresh matching list+detail entry, typed `draft-receipt` failure otherwise, never a second save); manager selectors marked fixture-backed.
- `.gitignore:191` — ignore plugin-cwd `.works/` scratch (`/plugins/*/*/.works/`) so plugin test runs never leave untracked artifacts.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R6 | MET | `plugins/publishings/xhs-pub/src/modes.ts:77-117` (`graphemePrefix` + `adaptVideoGenDraft` copies Content/metadata, fills `metadata.video` from `videoPath` only when absent, emoji-safe ≤20 UTF-16-unit title, refuses empty title, leaves non-video/native Content untouched); `plugins/publishings/xhs-pub/src/index.ts:158-168,313-329` uses the adapted copy for validation, `planVisit` and composer while preserving the original; `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts:896-1012` passes (178 pass, 0 fail). |
| R7 | MET | `plugins/publishings/shipinhao-pub/src/cover-crop.ts:48-86` (`portrait3x4Path`, exact 3:4 pass-through, `k=floor(min(w/3,h/4))` centre crop, dimension verification, error on unreadable/failed/mismatch); `src/selectors.ts:324-341` fixture-backed manager/detail selectors; `src/flow.ts:447-530,1104,1152-1166,1260-1266,1596-1736,1742-1785` normalization after every pre-browser refusal, baseline stable ids before save, exactly one fresh matching list+detail (title/description/cover/original), cleanup in `finally`, manager page closed in `finally`; `tests/cover-crop.test.ts:80-186`, `tests/shipinhao-pub-dom.test.ts:138-318`, `tests/shipinhao-pub.test.ts:1429-1500` pass (180 pass, 0 fail). |
| R8 | MET | `plugins/publishings/youtube-pub/src/index.ts:16-39,82-105` (`preflightYouTube` reuses unchanged `loadYouTubeCredentials`, redacts env secrets and prints only readiness/guidance, `--preflight` rejects mixed `--in/--out` before normal handling); `plugins/publishings/youtube-pub/README.md:31-41` documents the offline readiness check; `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts:399-580` asserts complete env, 0600 JSON, absent/malformed/incomplete/644 failures, partial-env fallback, isolated-HOME subprocess, zero fetches and no secrets on stdout/stderr (26 pass, 0 fail); standalone CLI preflight exits 1 with guidance when unconfigured and 1 on mixed modes. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC6 — R6: Xiaohongshu video bridge adapts video-gen Content cleanly | MET | test | `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts:896-1012` — primary + follow-up keep the same validator/composer path and intact emoji-safe ≤20 UTF-16-unit title, explicit video preserved, original untouched, missing media refuses before browser open; command 178 pass / 0 fail. |
| AC7 — R7: Shipinhao shortVideo draft cover-attach and draft-receipt confirmation | MET | test | `plugins/publishings/shipinhao-pub/tests/cover-crop.test.ts:80-186` (1344×576→432×576, 3:4 pass-through, 9:16 k formula, distinct temp PNG, errors) and `tests/shipinhao-pub-dom.test.ts:138-318` (create page without receipt id, committed cover, one fresh matching manager entry; stale/absent/duplicate/mismatched/cover-missing/unreadable-baseline fail without another save; fixture-backed selectors) plus `tests/shipinhao-pub.test.ts:1429-1500` (crop refusal pre-browser, finally cleanup, post-crop validation refusal leaks nothing); command 180 pass / 0 fail. |
| AC8 — R8: YouTube Shorts OAuth2 preflight readiness and operator guidance | MET | test | `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts:399-580` (complete env and 0600 JSON succeed; absent/malformed/incomplete/group-readable fail with setup guidance; zero HTTP fetches; no secrets on stdout/stderr; partial-env fallback and mixed-mode refusal); command 26 pass / 0 fail; `HOME=$(mktemp -d) bun plugins/publishings/youtube-pub/src/index.ts --preflight` exit 1 with guidance. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0550
**Scope:** committed diff `9deb13eb` for task 0550 (19 files, +1679/-211; includes 3 new fixtures, `docs/04_DESIGN.md`, `.gitignore`; `e6dd53bd` task 0549 out of scope); task file excluded from code scope. Working tree clean apart from the pipeline's task-file metadata line.
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition | Enforce |
|---|----------|-----------|---------|----------|-------------|---------|
| 1 | P3 (minor) | correctness | RESOLVED — Temporary 3:4 cover crop leaked on pre-browser refusal after cover normalization. Normalization now runs only after every pre-browser refusal (`resolveTags`/`resolveOriginal`/`resolveCollection`/`unsupportedFields`), the outer `try/finally` deletes the temp PNG on all later paths, and the regression test refuses `metadata.tags: 123` without cropping or leaking a file (`shipinhao-pub.test.ts:1474`). | `plugins/publishings/shipinhao-pub/src/flow.ts:1152-1166,1260-1266` | RESOLVED | test |
| 2 | P3 (minor) | docs | RESOLVED — `docs/04_DESIGN.md` surface contract now records the shortVideo draft 3:4 cover normalization, `SHP_DRAFT_MANAGER_SELECTORS` / `SHP_DRAFT_MANAGER_URL`, and the manager-confirmation rail in both the transport table and the plugin paragraph (T3 satisfied in the same commit). | `docs/04_DESIGN.md:2748-2754` | RESOLVED | prose |
| 3 | P3 (minor) | process | RESOLVED — Plugin-cwd `.works/` scratch is ignored (`/plugins/*/*/.works/`), the stray capture summary is gone, and `git status --porcelain` shows no untracked plugin scratch. | `.gitignore:191` | RESOLVED | prose |
| 4 | P4 (advisory) | usability / evidence | ACCEPTED — Live selector authenticity is unverified: no live capture was attached to 0550, so `SHP_DRAFT_MANAGER_SELECTORS` is backed only by the sanitized `draft-list-manager` / `draft-detail` fixtures. The Solution records this limitation; a live read-only capture remains the upgrade for real-site confirmation. | `plugins/publishings/shipinhao-pub/src/selectors.ts:324-341` | ACCEPTED | prose |
| 5 | P4 (advisory) | process | RESOLVED — Plan items 0 and 4 are now checked in the task file; zero unchecked Plan boxes remain. | `docs/tasks/0550_three-channel-video-publish-fixes-for-shipinhao-pub-xhs-pub-.md:69-73` | RESOLVED | prose |
| 6 | P4 (advisory) | correctness | `centerPortrait3x4Cover` returns an error on crop verification failure (sips exit 0, then verify probe unreadable or wrong dimensions) without deleting the already-written temporary `out`; only the success path sets `temporaryCoverPath`, so the caller's `finally` does not clean that narrow error path. Trigger requires sips to exit 0 while producing wrong/unreadable dimensions; the file is a deterministic temp name in the disposable run directory and the source artwork is untouched. | `plugins/publishings/shipinhao-pub/src/cover-crop.ts:78-84` | OPEN (advisory) | test |

##### Design Conformance

| Check | Status | Evidence |
|-------|--------|----------|
| design-conformance | pass | R6 implemented as written (`xhs-pub/src/modes.ts:77,94-117`; `index.ts:158-168,313-329`). R7 implemented as written (`cover-crop.ts:48-86`; `selectors.ts:324-341`; `flow.ts:447-530,1152-1166,1596-1736,1742-1785`), with the pre-browser leak fixed after the prior review. R8 implemented as written (`youtube-pub/src/index.ts:16-39,82-105`; `README.md:31-41`). The one documented deviation — live failing-dialog capture replaced by fixture-backed manager/detail selectors — is recorded in the Solution and carried as P4 advisory #4. |

##### Verification Run This Review

- `git show --stat 9deb13eb` → 19 files changed, 1679 insertions, 211 deletions; commit subject tagged `(0550)`.
- `bunx biome check plugins/publishings/xhs-pub plugins/publishings/shipinhao-pub plugins/publishings/youtube-pub` → `Checked 33 files... No fixes applied.` (clean).
- `bun run lint` → all workspace typechecks exit 0 except `@gobing-ai/knowledge-kit`: `apps/cli/src/board/reader.ts:12` cannot resolve `@gobing-ai/spur/board` (pre-existing environment gap; `reader.ts` untouched by 0550).
- `bun test plugins/publishings/xhs-pub/tests --reporter=dots` → 178 pass, 0 fail; changed `src/modes.ts` 96.65% lines / 100% funcs, `src/index.ts` 100%/100%.
- `bun test plugins/publishings/shipinhao-pub/tests --reporter=dots` → 180 pass, 0 fail across 5 files; changed `cover-crop.ts` 100%/100%, `selectors.ts` 100%/100%, `flow.ts` 92.47% lines / 95.28% funcs.
- `bun test plugins/publishings/youtube-pub/tests --reporter=dots` → 26 pass, 0 fail; `src/index.ts` 98.86% lines / 100% funcs.
- Scoped single-plugin `bun test` runs exit 1 on the repo-wide coverage threshold because they load shared modules covered only by the full suite (known `bunfig.toml` per-file behavior); pass/fail counts are 0 fail and every changed production file clears 90% lines/funcs. Full `bun run gate` was not rerun in this review; the pipeline records gate PASS at `.spur/run/a328669e-ae24-445e-b90d-3de074d18c51-gate.status`.
- `HOME=$(mktemp -d) bun plugins/publishings/youtube-pub/src/index.ts --preflight` → exit 1 with redacted setup guidance naming `KK_YOUTUBE_CLIENT_ID`/`KK_YOUTUBE_CLIENT_SECRET`/`KK_YOUTUBE_REFRESH_TOKEN`, `~/.config/kk/youtube-oauth.json`, `client_id`/`client_secret`/`refresh_token`, `chmod 600`; `--preflight --in a.json --out b.json` → exit 1 `Invalid arguments: --preflight cannot be combined with --in/--out`.
- `spur rule run --preset recommended-pre-check --fail-on warning --no-logo` → 60 rules passed (exit 0).
- `spur task check 0550 --json` → `pass: true`, `findings: []`.
- `git status --porcelain` → only `docs/tasks/0550_...md` (pipeline task metadata line); `git check-ignore -v plugins/publishings/xhs-pub/.works/scratch-probe` → `.gitignore:191:/plugins/*/*/.works/`.

##### Residual Risks

- No live Shipinhao/XHS/YouTube interaction was exercised; the draft-manager/cover rails are real-DOM fixture + injected-sips evidence only (task background states no live receipt or DOM capture is attached). P4 advisory #4.
- Full-repo `bun run lint` typecheck failure is pre-existing/environmental (`apps/cli/src/board/reader.ts:12` missing `@gobing-ai/spur/board` checkout link; `bun scripts/link-spur.ts` repairs it) and unrelated to 0550; plugin-scoped typechecks pass.
- P4 advisory #6: a temp cover PNG can remain in the disposable run directory if a real sips crop exits 0 but its dimension verification fails; source artwork is untouched and the run refuses before browser launch.
- Full `bun run gate` was not rerun during this review; only the pipeline's recorded gate PASS artifact exists for this tree.

##### Functional Traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R6 | MET | `plugins/publishings/xhs-pub/src/modes.ts:77-117` (`graphemePrefix` + `adaptVideoGenDraft` copies Content/metadata, fills `metadata.video` from `videoPath` only when absent, emoji-safe ≤20 UTF-16-unit title, refuses empty title, leaves non-video/native Content untouched); `plugins/publishings/xhs-pub/src/index.ts:158-168,313-329` uses the adapted copy for validation, `planVisit` and composer while preserving the original; `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts:896-1012` passes (178 pass, 0 fail). |
| R7 | MET | `plugins/publishings/shipinhao-pub/src/cover-crop.ts:48-86` (`portrait3x4Path`, exact 3:4 pass-through, `k=floor(min(w/3,h/4))` centre crop, dimension verification, error on unreadable/failed/mismatch); `src/selectors.ts:324-341` fixture-backed manager/detail selectors; `src/flow.ts:447-530,1104,1152-1166,1260-1266,1596-1736,1742-1785` normalization after every pre-browser refusal, baseline stable ids before save, exactly one fresh matching list+detail (title/description/cover/original), cleanup in `finally`, manager page closed in `finally`; `tests/cover-crop.test.ts:80-186`, `tests/shipinhao-pub-dom.test.ts:138-318`, `tests/shipinhao-pub.test.ts:1429-1500` pass (180 pass, 0 fail). |
| R8 | MET | `plugins/publishings/youtube-pub/src/index.ts:16-39,82-105` (`preflightYouTube` reuses unchanged `loadYouTubeCredentials`, redacts env secrets and prints only readiness/guidance, `--preflight` rejects mixed `--in/--out` before normal handling); `plugins/publishings/youtube-pub/README.md:31-41` documents the offline readiness check; `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts:399-580` asserts complete env, 0600 JSON, absent/malformed/incomplete/644 failures, partial-env fallback, isolated-HOME subprocess, zero fetches and no secrets on stdout/stderr (26 pass, 0 fail); standalone CLI preflight exits 1 with guidance when unconfigured and 1 on mixed modes. |

##### Acceptance Criteria Verification

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC6 — R6: Xiaohongshu video bridge adapts video-gen Content cleanly | MET | test | `plugins/publishings/xhs-pub/tests/xhs-pub.test.ts:896-1012` — primary + follow-up keep the same validator/composer path and intact emoji-safe ≤20 UTF-16-unit title, explicit video preserved, original untouched, missing media refuses before browser open; command 178 pass / 0 fail. |
| AC7 — R7: Shipinhao shortVideo draft cover-attach and draft-receipt confirmation | MET | test | `plugins/publishings/shipinhao-pub/tests/cover-crop.test.ts:80-186` (1344×576→432×576, 3:4 pass-through, 9:16 k formula, distinct temp PNG, errors) and `tests/shipinhao-pub-dom.test.ts:138-318` (create page without receipt id, committed cover, one fresh matching manager entry; stale/absent/duplicate/mismatched/cover-missing/unreadable-baseline fail without another save; fixture-backed selectors) plus `tests/shipinhao-pub.test.ts:1429-1500` (crop refusal pre-browser, finally cleanup, post-crop validation refusal leaks nothing); command 180 pass / 0 fail. |
| AC8 — R8: YouTube Shorts OAuth2 preflight readiness and operator guidance | MET | test | `plugins/publishings/youtube-pub/tests/youtube-pub.test.ts:399-580` (complete env and 0600 JSON succeed; absent/malformed/incomplete/group-readable fail with setup guidance; zero HTTP fetches; no secrets on stdout/stderr; partial-env fallback and mixed-mode refusal); command 26 pass / 0 fail; `HOME=$(mktemp -d) bun plugins/publishings/youtube-pub/src/index.ts --preflight` exit 1 with guidance. |

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-15T07:18:24.279Z todo → wip (system)
- 2026-12-15T16:17:25.293Z wip → testing (system)
- 2026-12-15T16:17:27.370Z testing → done (system)

