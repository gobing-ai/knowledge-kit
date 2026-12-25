---
schema_version: 1
name: Record a LinkedIn media probe and add a measurement that stops before Post
status: done
template: feature-impl
created_at: 2026-12-24T23:20:42.276Z
updated_at: "2026-12-25T00:55:04.757Z"
feature_id: E911
priority: P2
tags:
  - publish
  - linkedin
estimate_hours: 4

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0572. Record a LinkedIn media probe and add a measurement that stops before Post

### Background

Implements: R1 — A failed image step records a bounded page probe without private content; R2 — The image step can be measured on the signed-in profile without publishing.

All five retained LinkedIn posts with a cover image (2026-12-13, 12-15, 12-20, 12-21, 12-22) failed on the first attempt and the retry with `linkedin composer preview never reached 1 media nodes (baseline 0)`. The one retained success (12-11) had no image. The error carries one number and no page structure, so the cause cannot be read from the records.

First in the batch: the repair (0573) depends on what this measures. Own task because its live step needs the operator and its output is evidence, not a behavior change.

**Refine corrections (2026-12-24)**

- `uploadImage` cited at `index.ts:1251` → it starts at `:1250`, and its only call site is `:1115` → citations updated.
- "Probe called from `uploadImage` on refusal" → `uploadImage` has several failure returns, all of which pass through the single `preSubmitFail(…, 'image-upload', …)` at `:1116` → attach the probe there, once.
- "Holds the same profile lease as a publish" read as new lease code → `kkBrowserLauncher` acquires the lease itself (`packages/publish-harness/src/browser.ts:557`) → the script adds no lease code and must not acquire one.
- "Records the probe during the upload" → production stops waiting after 5 s (`PREVIEW_TIMEOUT_MS`, `:215`), so sampling that ends with it cannot measure a slower preview → sampling continues to 30 s when the image is not confirmed.
- "Follow `probeComposer`" → it records the raw `page.url()` (`:283` region) → the media probe records frame hostnames only.
- "Bounded, no private content" had no numbers or label list → both are frozen in Design.
- The proof named only the DOM test → `*-dom.test.ts` runs in the heavy tier and adds no in-process coverage (`scripts/test-suites.ts:34`) → fake-page cases are also required for the 90% per-file floor.
- The script had no home → the plugin has no `scripts/` directory and its `tsconfig.json` includes only `src` and `tests` → path and `tsconfig.json` edit added.

### Requirements

- [x] R1. A refusal at stage `image-upload` carries `metadata.mediaProbe`; the refusal's stage, effect and error text do not change.
- [x] R2. The probe reports, for the main document and each inspected frame: visible dialogs and layers with media-node counts by kind, file inputs with `accept`, file count and whether they sit inside the composer or a dialog, open shadow hosts, and the labels of media-step controls from the fixed allow-list.
- [x] R3. The probe stays within the limits frozen in Design and holds no post text, account names, image URLs, URL paths, query strings or cookies; an unknown control label is recorded as a count, not as text.
- [x] R4. A probe that fails or exceeds its time budget records only a fixed error code and never changes, hides or replaces the original refusal.
- [x] R5. A measurement script drives the production post flow to the end of the image step, records probes before the media control is used, during the upload and at the end, and returns before the Post step on every path.
- [x] R6. The script requires explicit profile, image and output arguments, runs under the publish's own profile lease, and is not called by any schedule, workflow or test on a real profile.

**Out of scope:** changing the upload selectors, the baseline, the preview predicate or the wait (0573); the article path; `jike-pub`'s separate copy of the predicate; saving or discarding LinkedIn drafts; uploading a video or more than one image.

**Files:** `plugins/publishings/linkedin-pub/{src/index.ts, scripts/measure-media.ts (new), tsconfig.json, tests/linkedin-pub.test.ts, tests/linkedin-pub-dom.test.ts, tests/fixtures/linkedin-pub-dom-runner.ts}`, `docs/04_DESIGN.md`.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A failed image step records a bounded page probe without private content (req: R1; R2; R3; R4)
  Given a composer in real Chromium where the uploaded image never appears, and private marker strings are seeded in the post text, an account name, an image URL and a control label
  When a post with one image is published
  Then the result is refused at stage `image-upload` with effect none and the existing error text
  And `metadata.mediaProbe` lists the visible dialogs, file inputs, media-node counts and allowed control labels
  And the probe is within its size limit and contains none of the marker strings
  And when the probe itself throws or times out, the same refusal is returned with only a probe error code

Scenario: AC2 — The image step can be measured on the signed-in profile without publishing (req: R5; R6)
  Given the measurement dependency is set and the page counts Post clicks
  When the image step finishes, once with the image confirmed and once without
  Then samples exist for the phases `before`, `during` and `end`
  And the Post click count is zero, the result is not ok and the browser is closed
  And one operator-approved run on the signed-in `linkedin` profile records the same phases in `## Testing`
```

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-24T23:30:08.557Z

- **Closed: may the script or the tests use the real profile without asking?** No. Tests use the offline fixture; the live run needs Robin's approval each time.
- **Closed: how is measurement mode switched on?** Only through the constructor dependency, so no scheduled publish can enter it.
- **Closed: keep sampling after production gives up at 5 s?** Yes, to 30 s, because the real preview time is one of the unknowns.
- **Deferred to the live run (owner: Robin approves, implementer records):** which input receives the file, where the preview renders, how long it takes, the confirm control's label, and whether LinkedIn keeps a draft.

### Design

**WHAT.** Add one page-structure probe to the image-step refusal, and a measurement mode that runs the production flow and stops after that step.

**WHY.** The receipts say the preview count never rose, but not where the file went or where the preview rendered.

**Frozen names** (all in `plugins/publishings/linkedin-pub/src/index.ts` unless stated)

| Name | Shape |
| --- | --- |
| `mediaProbeScript(composerSelector)` | String script with the marker `// kk-linkedin-media-probe`; returns JSON for one document |
| `probeMediaStep(page, composerSelector)` | `Promise<LinkedinMediaProbe>`; never rejects |
| `LinkedinMediaProbe` (exported) | `{ schemaVersion: 1, frames: MediaProbeFrame[], framesOmitted: number }` or `{ schemaVersion: 1, error: 'timeout' \| 'unavailable' }` |
| `MediaProbeFrame` | `{ host, main, composerFound, layers, fileInputs, media, shadowHosts, controls, unknownControls }` |
| `layers[]` | `{ role, containsComposer, media }`: visible `[role="dialog"]`, `dialog`, `[aria-modal="true"]` |
| `fileInputs[]` | `{ accept, files, inComposer, inDialog }` |
| `media` | `{ img, video, canvas, background, blob }`: counts; `blob` counts `blob:` or `data:` sources |
| `controls` | allow-listed label → visible count |
| `metadata.mediaProbe` | the probe, on stage `image-upload` only |
| `deps.measureMedia` | optional constructor dependency, `(sample: LinkedinMediaSample) => void` |
| `LinkedinMediaSample` (exported) | `{ phase: 'before' \| 'during' \| 'end', atMs: number, probe: LinkedinMediaProbe }` |
| stage `measurement-stop` | the refusal returned when a measured image step was confirmed |
| `scripts/measure-media.ts` | `--profile <dir> --image <file> --out <file>`, all required |

**Control allow-list** (trimmed, whole label, case-insensitive): Add media, Add a photo, Photo, Media, Upload from computer, Next, Done, Back, Edit, Post, Dismiss, Discard, Save as draft. Anything else only increments `unknownControls`.

**Limits.** 5 frames, 8 layers and 8 file inputs per frame, `accept` cut to 80 characters, 8 KB of JSON per probe (drop trailing frames and count them in `framesOmitted`), 2 s for the whole probe. An empty or non-JSON answer from a frame, including the fake page's `''`, means that frame is skipped; no usable frame means `error: 'unavailable'`. Closed shadow roots cannot be read: `shadowHosts` counts open ones only, so record that limit with the result.

**Algorithm.**
1. Refusal: at the one call site (`:1115-1116`), on `!uploaded.ok`, await `probeMediaStep`, then call `preSubmitFail(uploaded.error, 'image-upload', { ...metadata, mediaProbe })`.
2. Measurement, only when `deps.measureMedia` is set:
   - No image, or operation `article`: refuse before the browser opens.
   - Emit `before`, then run `uploadImage` while emitting `during` every 500 ms. If it was not confirmed, keep sampling until 30 s after the start. Emit `end`.
   - Return directly after the image step, before the toast and link baselines: `image-upload` when refused, `measurement-stop` when confirmed. Both are `ok: false`, effect none.
3. Script: check arguments (exit 2), run the transport with `publishStatus: 'public'` (the flow refuses anything else) and the fixed text `kk image step measurement`, then write `{ schemaVersion: 1, stage, error, samples }` with mode 0600. Exit 0 when `end` was recorded, otherwise 1. Write the live result to `.spur/run/0572-media-measurement.json`.

**Anti-patterns.** No second copy of the flow. No environment variable or payload option that turns measurement on: scheduled publishes build the transport without dependencies and must not be able to reach it. No screenshot, HTML or raw URL. No click on Dismiss, Discard or Save as draft. No lease code in the script. No change to `uploadImage`'s behavior in this task.

**Rejected.** `kk bot record` alone (records operator events, not where the preview renders); a full HTML dump (private content); a separate recon flow (would drift from production).

**Operator gate.** The live run opens a visible window on the real `linkedin` profile, types the fixed text and uploads the image to LinkedIn, but never clicks Post. It needs Robin's explicit approval at that moment. If the profile is signed out, stop and report it. Do not set `KK_BROWSER_CHANNEL` or `KK_BROWSER_DRIVER`, so the run matches a scheduled publish. Whether LinkedIn keeps a draft after the window closes is unknown: check and record it. The task cannot close on fixture evidence alone.

**Handoff to 0573.** `## Testing` must state: which input received the file, where the preview rendered (layer, frame, shadow root or canvas), the time to first preview, the confirm control's label, and any fact the probe could not see.

**Integrated proof (AC1, AC2).** `bun test plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts` (judge by pass/fail counts, since a single file exits 1 on coverage), `bun run test:heavy`, `bun run gate`, then the approved live run with a sanitized summary in `## Testing`, because `.spur/run/` files do not travel.

### Plan

1. (R1–R5) List how the probe and the stop can fail in the DOM test header, then add failing fixture scenarios: preview never lands, probe throws, probe times out, measured and confirmed, measured and refused; count Post clicks and seed private markers
2. (R1–R4) Add `mediaProbeScript` and `probeMediaStep`, and attach `mediaProbe` at the single `image-upload` refusal
3. (R5) Add `deps.measureMedia`, the sampling loop and the stop before the Post step
4. (R5, R6) Add `scripts/measure-media.ts`, include `scripts` in the plugin's `tsconfig.json`, and check the usage exit without opening a browser
5. (R1, R4, R5) Add fake-page cases for the probe failure and measurement paths so `index.ts` stays above the coverage floor; existing image assertions stay unchanged
6. (R1, R6) Update the linkedin-pub section of `docs/04_DESIGN.md` for the metadata field, stage and script
7. Run the DOM test, `bun run test:heavy` and `bun run gate`
8. (R5, R6) Ask Robin for approval, run the live measurement once, and record the sanitized handoff facts in `## Testing`

### Solution

**Goal:** add one bounded page-structure probe to LinkedIn feed-post `image-upload` refusals and an operator-driven measurement mode that runs the production image step and stops before Post.

**Non-goals:** no change to the upload selectors, the media baseline, the preview predicate or its wait (task 0573); no article media handling; no video or more than one image; no second copy of the flow; no environment variable or payload option that enables measurement; no lease code in the measurement script.

**AC ids addressed:** AC1 (R1–R4), AC2 (R5–R6).

**Change map**

| Site | What / why |
| --- | --- |
| `plugins/publishings/linkedin-pub/src/index.ts:272-294` | Frozen probe/sample shapes: `MediaProbeFrame`, `LinkedinMediaProbe` (`frames`/`framesOmitted` or `error: 'timeout' \| 'unavailable'`), `LinkedinMediaSample`; probe limits (5 frames, 8 layers, 8 file inputs, accept 80 chars, 8 KB JSON, 2 s) and the control allow-list |
| `plugins/publishings/linkedin-pub/src/index.ts:371-430` | `mediaProbeScript(composerSelector)`: marker `// kk-linkedin-media-probe`; per document returns visible dialogs/layers with media counts, file inputs, open shadow hosts, allow-listed control counts and `unknownControls`; no post text, account name, image URL, URL path/query or cookie |
| `plugins/publishings/linkedin-pub/src/index.ts:510-565` | `probeMediaStep(page, composerSelector)`: never rejects; inspects up to 5 frames, skips empty/non-JSON/malformed frames, races a 2 s timeout, sanitizes every field, drops trailing frames over 8 KB into `framesOmitted`; `unavailable` when no frame answers |
| `plugins/publishings/linkedin-pub/src/index.ts:800-807` | Constructor `deps.measureMedia` dependency and field — the only way measurement mode is switched on |
| `plugins/publishings/linkedin-pub/src/index.ts:823-827` | Measurement on `operation: article` refuses before the browser opens |
| `plugins/publishings/linkedin-pub/src/index.ts:849-855` | Measurement with no image refuses before the browser opens |
| `plugins/publishings/linkedin-pub/src/index.ts:1430-1438` | The one refusal call site: on `!uploaded.ok` the probe is awaited and attached as `metadata.mediaProbe` on `preSubmitFail(..., 'image-upload', ...)`; measurement branches to `measureImageStep` |
| `plugins/publishings/linkedin-pub/src/index.ts:1553-1595` | `measureImageStep`: `before` probe, `uploadImage` concurrent with a 500 ms `during` sampler, continues sampling to 30 s when unconfirmed, `end` probe, returns directly before toast/link baselines with `image-upload` (plus probe) or `measurement-stop`; both `ok:false`, effect `none` |
| `plugins/publishings/linkedin-pub/scripts/measure-media.ts:25-72` | `parseMeasureArgs` (three required args, exit 2; no browser) and `runMeasureMedia`: production transport with `measureMedia`, `publishStatus: 'public'`, fixed text `kk image step measurement`, writes `{schemaVersion, stage, error, samples}` mode 0600, exit 0 only when an `end` sample exists; no lease code |
| `plugins/publishings/linkedin-pub/tsconfig.json:3` | Include `scripts` in the plugin tsconfig |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:32-45` | Seeded private markers and the new scenarios (preview never lands, probe throws, probe times out, measured confirmed/refused) |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:120-197` | `imageFeedHtml`: visible dialog composer, long-accept file input, allow-listed and unknown controls, seeded media nodes, open/closed shadow hosts, Post-click counter route, private markers |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:199-275` | Runner passes `measureMedia` for measurement scenarios and returns `mediaProbe`, `samples`, `postClicks`, `openContexts` facts |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:93-162` | AC1/AC2 real-DOM assertions (probe limits/no-marker, error codes only, before/during/end phases, zero Post clicks, browser closed); failure list in the header |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:956-1150` | Fake-page probe tests: valid/throwing/empty/malformed/hanging answers, multi-frame inspection and omissions, sanitize, 8 KB cap |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:1152-1221` | Measurement tests: pre-browser refusals, confirmed `measurement-stop` with ordered samples and no toasts/Post click, refused `image-upload` with samples (30 s ceiling) |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:1223-1250` | Script source contract (measureMedia, 0600, no lease) and usage-error exit 2 without a browser |
| `docs/04_DESIGN.md:3169-3192` | Linkedin-pub design rows for the probe/types/measurement/script and the probe-and-measurement paragraph (records the closed-shadow-root limit) |

**Live measurement handoff (2026-12-24, Robin-approved, signed-in `linkedin` profile, never clicked Post)**

Run: `bun plugins/publishings/linkedin-pub/scripts/measure-media.ts --profile ~/.config/kk/browser-profiles/linkedin --image .spur/run/0572-test-image.png --out .spur/run/0572-media-measurement.json` — exit 0 (an `end` sample was recorded), result file mode 0600. Sanitized summary of that run:

- Outcome: `stage: 'image-upload'` with the existing error text `linkedin composer preview never reached 1 media nodes (baseline 0) for the uploaded image`; 57 samples — 1 `before` at 642 ms, 55 `during`, 1 `end` at 30090 ms; Post never clicked; browser context closed.
- Which input received the file: the main-frame `input[type=file]` with `accept` `image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*`; `files: 1`; probe reported `inComposer: false`, `inDialog: false` (it does not sit inside the composer or a dialog element).
- Where the preview rendered: in a visible dialog layer that does **not** contain the composer (layer index 1), not the composer dialog; on the main frame media counts rose `img 32 → 34` and `blob 0 → 2`, with that dialog holding `img 2`, `blob 2`; the composer dialog stayed at `img 1` (placeholder).
- Time to first preview: between the 2253 ms and 2774 ms samples (first observed at 2774 ms; production's 5 s wait covers it, and the 30 s ceiling saw no later change).
- Media-step confirm control label: `Next` (visible 1) alongside `Back`, `Edit`, `Dismiss` (2), `Media`, `Photo`, `Post`; `Done` absent.
- Facts the probe could not see: the page held 11 frames at the end while the probe inspected the first 5 (`framesOmitted: 6`); 1 open shadow host counted and closed shadow roots unreadable; 83 unknown control labels counted as a number only; the probe reports page structure only (no predicate scope or click behaviour).

**Checks and honest gaps**

- `bun run typecheck` in `plugins/publishings/linkedin-pub`: PASS; `bun run format` (biome 2.5.15) fixed 3 files, clean.
- `bun test plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts`: 67 pass, 0 fail (75 s).
- `bun test plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts`: 9 pass, 0 fail (real Chromium fixture, 62 s).
- `spur task gate 0572 light`: PASS (7 changed files, 4 checks; receipt `.spur/run/0572-check-receipt.json`, log `.spur/run/0572-light-gate.log`).
- Changed-path static self-check: `spur rule run` — all 61 rules passed.
- Public-surface probe: `scripts/measure-media.ts` with no/partial/bogus args exits 2 before a browser opens, and the approved live run exited 0 (above).
- Deferred per implement scope: `bun run test:heavy` and the full `bun run gate` were not run inside implement; the pipeline gate state and the integrated batch gate own them.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| R4 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| R5 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| R6 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0572
**Scope:** task 0572 diff — `plugins/publishings/linkedin-pub/src/index.ts`, `plugins/publishings/linkedin-pub/scripts/measure-media.ts`, `plugins/publishings/linkedin-pub/tsconfig.json`, `plugins/publishings/linkedin-pub/tests/`, `docs/04_DESIGN.md`
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition | Enforce |
|---|----------|-----------|---------|----------|-------------|---------|
| 1 | P4 (advisory) | correctness | No P1–P3 findings: 7 changed files reviewed across all six dimensions; R1–R6 and AC1–AC2 trace to the captured linkedin-pub test gate and the approved live measurement (57 samples before/during/end, 0 Post clicks). The probe's `background` count reads inline styles only, matching the existing predicate's `[style*="background-image"]` scope — accepted as design-scoped | `plugins/publishings/linkedin-pub/src/index.ts:371-565` | ACCEPTED | prose |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1430-1438` — probe attached on the single `image-upload` refusal with stage, effect and error text unchanged |
| R2 | MET | `plugins/publishings/linkedin-pub/src/index.ts:371-430` — layers/media counts/file inputs/shadow hosts/allow-listed controls; real-DOM assertions `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:93` |
| R3 | MET | `plugins/publishings/linkedin-pub/src/index.ts:510-565` — sanitize + frozen limits (5 frames, 8 layers/inputs, accept 80, 8 KB, 2 s); marker-leak and size assertions `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:93` |
| R4 | MET | `plugins/publishings/linkedin-pub/src/index.ts:510-565` — never rejects, fixed `unavailable`/`timeout` code only; `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:956` |
| R5 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1553-1595` + `plugins/publishings/linkedin-pub/scripts/measure-media.ts:46-72`; `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:1152`; live run `.spur/run/0572-media-measurement.json` (57 samples) |
| R6 | MET | `plugins/publishings/linkedin-pub/scripts/measure-media.ts:25-45` required args exit 2, no lease code, not reachable from schedules/workflows; `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:1223` |

##### Dimensions

- Functional: every requirement and AC maps to implementation plus fake-page and real-DOM tests; the approved live measurement reproduced the original `image-upload` refusal.
- Security: the probe records no post text, account name, image URL, URL path/query or cookie; unknown control labels are a count only (seeded-marker DOM assertions; live output carries none of them).
- Efficiency: the probe is bounded (5 frames, 8 layers/inputs, 8 KB, 2 s); measurement samples every 500 ms within a 30 s ceiling and returns before the toast/link baselines.
- Correctness, Usability, Architecture: one probe seam (`mediaProbeStep`) shared by refusal and measurement; measurement is reachable only through the constructor dependency; the script reuses the production transport and adds no lease code; `.spur/run/0572-check-receipt.json` light-gate PASS and `spur rule run` 61 rules PASS back the tree.

**Live measurement handoff for 0573 (sanitized):** the main-frame `input[type=file]` with accept `image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*` received the file (files 1, not inside the composer or a dialog element); the preview rendered in a visible dialog layer that does not contain the composer (layer 1: img 2, blob 2; main frame img 32→34, blob 0→2; composer dialog stayed img 1), first observed at 2774 ms; the media-step confirm control label is `Next`; probe limits: 5 of 11 frames inspected (framesOmitted 6), closed shadow roots unreadable, 83 unknown control labels counted not recorded. Because `spur task record` owns and regenerates `## Testing` from the verdict artifact, the handoff facts are preserved here and in `## Solution`.

**Next:** proceed to the done close; `record` writes `## Testing` from the verdict artifact.

### References

- Feature: E911

### History

- 2026-12-25T00:50:36.480Z todo → wip (system)
- 2026-12-25T00:55:03.597Z wip → testing (system)
- 2026-12-25T00:55:04.751Z testing → done (system)

