---
schema_version: 1
name: Record a LinkedIn media probe and add a measurement that stops before Post
status: todo
template: feature-impl
created_at: 2026-12-24T23:20:42.276Z
updated_at: "2026-12-24T23:30:08.559Z"
feature_id: E911
priority: P2
tags:
  - publish
  - linkedin
estimate_hours: 4

ac_altitude: task-local
ac_numbering: task-local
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

- [ ] R1. A refusal at stage `image-upload` carries `metadata.mediaProbe`; the refusal's stage, effect and error text do not change.
- [ ] R2. The probe reports, for the main document and each inspected frame: visible dialogs and layers with media-node counts by kind, file inputs with `accept`, file count and whether they sit inside the composer or a dialog, open shadow hosts, and the labels of media-step controls from the fixed allow-list.
- [ ] R3. The probe stays within the limits frozen in Design and holds no post text, account names, image URLs, URL paths, query strings or cookies; an unknown control label is recorded as a count, not as text.
- [ ] R4. A probe that fails or exceeds its time budget records only a fixed error code and never changes, hides or replaces the original refusal.
- [ ] R5. A measurement script drives the production post flow to the end of the image step, records probes before the media control is used, during the upload and at the end, and returns before the Post step on every path.
- [ ] R6. The script requires explicit profile, image and output arguments, runs under the publish's own profile lease, and is not called by any schedule, workflow or test on a real profile.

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

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: E911

### History
