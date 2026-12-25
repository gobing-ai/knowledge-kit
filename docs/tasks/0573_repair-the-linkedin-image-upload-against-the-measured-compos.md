---
schema_version: 1
name: Repair the LinkedIn image upload against the measured composer
status: done
template: feature-impl
created_at: 2026-12-24T23:20:42.279Z
updated_at: "2026-12-25T01:15:40.115Z"
feature_id: E911
priority: P2
tags:
  - publish
  - linkedin
estimate_hours: 5

dependencies: ["0572"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0573. Repair the LinkedIn image upload against the measured composer

### Background

Implements: R3 — A post with an image is confirmed from its own upload and published; R4 — An unconfirmed image refuses before Post; R5 — Unrelated page images never count as the uploaded image; R6 — Text-only posts and articles behave as before.

Depends on the live measurement recorded in 0572's `## Testing`; do not start the source change from a guess. Suspects to confirm or reject against it:

- The counter reads the last visible dialog, which may not be the composer.
- The file-input selectors are not scoped to the composer, so the file may reach another input.
- The baseline is taken after the Media click, so a node that appears with the click is already counted.
- The wait is 5 s.
- The preview may render in a frame, a shadow root or a canvas.

Kept as one task: the four scenarios share `uploadImage` and one fixture, and cannot be reviewed apart.

**Refine corrections (2026-12-24)**

- Citations `:1251`, `:1395` and `:985` → `uploadImage` is at `:1250`, `mediaEvidenceScript` at `:1398`, `placeArticleMedia` at `:990` → updated.
- "Counting the whole page" listed only as a rejected option → the current code already does it when no dialog is visible (`mediaEvidenceScript`, `scope = document`) → removing that fallback is now required (R6).
- The media-editor step was described as missing → `uploadImage` already clicks Next/Done, but only after the preview is confirmed, by a page-wide role match, and it ignores the result of the wait for the editor to close → R3 now covers order, scope and that ignored result.
- "Correct the fake-page tests" implied they can prove the repair → the fake page raises the media count itself on `setInputFiles` → only the real-Chromium fixture counts as proof for AC1–AC3.
- `bun run gate` was named as the full proof → the DOM suite runs in the heavy tier (`scripts/test-suites.ts:34`) → `bun run test:heavy` added.
- Checked and unchanged: `mediaEvidenceScript` is used only by `uploadImage`; the article path uses `placeArticleMedia`; `jike-pub` has its own copy.
- Pending: the cause and the measured shape. No measurement exists until 0572's live run.

### Requirements

- [x] R1. The upload targets the control the measurement identified, scoped to the composing surface.
- [x] R2. The baseline is taken before the media control is used, and confirmation requires a new media node inside the composing surface.
- [x] R3. When the measured flow has a media-editor step, its confirm control is clicked once enabled and only within that editor; an editor that does not close refuses, and the image must be present in the composer afterwards.
- [x] R4. The wait covers the measured time with headroom and stays within the step budget.
- [x] R5. An upload that is never confirmed refuses at stage `image-upload` with effect none, and Post is never clicked.
- [x] R6. Images that load elsewhere on the page during the wait do not confirm the upload, including when no dialog is visible.
- [x] R7. Text-only post and article behavior is unchanged.

**Out of scope:** the official LinkedIn API; session and driver changes (E99); the article path; `jike-pub`; more than one image per post; a live image post, which stays an operator decision.

**Files:** `plugins/publishings/linkedin-pub/{src/index.ts, tests/linkedin-pub.test.ts, tests/linkedin-pub-dom.test.ts, tests/fixtures/linkedin-pub-dom-runner.ts}`, `docs/04_DESIGN.md`.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A post with an image is confirmed from its own upload and published (req: R1; R2; R3; R4)
  Given real Chromium serving the composer shape recorded by 0572, a scenario that fails on the unrepaired code
  When a post with one image is published
  Then the file reaches the measured input and the media-editor step, if there is one, is completed
  And the image is present in the composer before Post is clicked once
  And the result is confirmed

Scenario: AC2 — An unconfirmed image refuses before Post (req: R3; R5)
  Given the same composer, once where the image never appears and once where the media editor never closes
  When a post with one image is published
  Then the result is refused at stage `image-upload` with effect none
  And the Post click count is zero

Scenario: AC3 — Unrelated page images never count as the uploaded image (req: R6)
  Given the uploaded image never appears in the composer
  When feed images load during the wait, with and without a visible dialog
  Then the post is still refused at stage `image-upload`
  And the Post click count is zero

Scenario: AC4 — Text-only posts and articles behave as before (req: R7)
  Given the existing text-only post and article scenarios
  When the repaired plugin runs them
  Then they pass with their assertions unchanged
```

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-24T23:30:12.207Z

- **Closed: may the count fall back to the whole page when no composing surface is found?** No. It could confirm from a feed image and publish without the requested image.
- **Closed: is a longer wait enough?** No. It is changed only to match the measured time.
- **Deferred to 0572's live run:** the cause, the surface selector, the input, the confirm control and the preview time.
- **Deferred to Robin:** the repeat measurement and the first real image post.

### Design

**WHAT.** Make the image step use the measured control and accept only evidence from the composing surface.

**WHY.** Every retained image post was refused because the count never rose. A longer wait alone cannot help if the wrong container is read.

**Names.** No new public API, flag, variable, stage or dependency. Keep `uploadImage`, `mediaEvidenceScript`, `PREVIEW_TIMEOUT_MS`, `LINKEDIN_POST_SELECTORS.mediaButton` and `.fileInput`, and 0572's `metadata.mediaProbe`. `uploadImage` and `mediaEvidenceScript` gain the resolved `composerSelector` as a parameter.

**Algorithm** (`plugins/publishings/linkedin-pub/src/index.ts:1250`, `:1398`)
1. Resolve the composing surface: the smallest visible container that holds the editor and the media control. Its exact selector comes from 0572.
2. Take the baseline count in that surface, before the media control is clicked.
3. Click the visible media control in the surface, then give the file to the measured input. If the site opens a native file chooser, use the pattern in `placeArticleMedia` (`:990`).
4. If the measured flow has a media editor, wait for its confirm control to be enabled, click it within the editor, and require the editor to close.
5. Confirm only when the count in the composing surface reaches baseline + 1. A missing surface returns -1, never a whole-page count, and never confirms.
6. Any failure returns `ok: false`, which the existing call site turns into the `image-upload` refusal with the probe.

**Wait.** Set `PREVIEW_TIMEOUT_MS` to twice the measured time to first preview, at least 5 s and at most 30 s, capped by `stepTimeoutMs`. Cite the measurement in its comment.

**Anti-patterns.** No source change before 0572's result is copied into this section. No whole-page fallback. No page-wide Next/Done click. No text-only post when an image was requested. No weakened or deleted assertion; a fake-page case changes only where the measurement disproves its shape, with the reason recorded.

**If the measurement differs.** If it contradicts every suspect, or shows the preview in a frame, a closed shadow root or a canvas, rewrite the algorithm here before changing source. If it shows the image step already works, stop and report, because the task's premise is then gone.

**Assumed from 0572:** the probe, the measurement script, the fixture's image option and Post-click counter, and the recorded handoff facts. **Left for later:** the first real image post.

**Integrated proof (AC1–AC4).** Show the landed scenario failing on the unrepaired code first. Then run `bun test plugins/publishings/linkedin-pub/tests` (judge by pass/fail counts), `bun run test:heavy` and `bun run gate`. Then, with Robin's approval, repeat 0572's measurement on the repaired step; it must end at stage `measurement-stop`. Report the first real image post as unproven until it happens.

**Measured facts (0572 live run, 2026-12-24; recorded in `.spur/run/0572-media-measurement.json`, 0572 `## Solution` / `## Review`)**

- **Cause:** the unrepaired predicate read `dialogs[dialogs.length - 1]`; the live composer had five visible dialog layers — layer 0 contained the composer (img 1 placeholder), layer 1 was the media editor with the upload preview (img 2, blob 2), trailing dialogs held 0 media nodes — so the count never rose. The wait was not the cause: the preview appeared at 2774 ms, inside the 5 s wait.
- **Shape:** composing surface = the visible dialog layer containing the composer; media control = the visible `Media` button; file input = main-frame `input[type=file]` with `accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*"`, files 1, outside the composer and every dialog element; preview renders in a separate visible media-editor dialog; confirm control label = `Next` (visible 1, `Done` absent); Next closes the editor and the image then belongs in the composer.
- **Timing:** first preview observed at 2774 ms after measurement start (between the 2253 ms and 2774 ms samples); `PREVIEW_TIMEOUT_MS` = 6 s (2 × 2774 ms above the 5 s floor), capped by `stepTimeoutMs` at each wait.
- **Unseen limits:** 5 of 11 frames inspected at end (`framesOmitted: 6`), closed shadow roots unreadable, 83 unknown control labels counted as a number only; the probe confirms page structure, not click behavior.

### Plan

1. (R1–R4) Copy the measured cause, shape and timing from 0572's `## Testing` into this Design, and replace each unknown with the measured value
2. (R1–R3) Add the measured shape to the real-DOM fixture and confirm the landed scenario fails on the current code
3. (R5, R6) Add scenarios for an image that never lands, an editor that never closes, and feed images loading with and without a visible dialog, all with the Post-click counter
4. (R1–R6) Repair the target, baseline, evidence scope, media-editor step and wait
5. (R7) Run the text-only and article scenarios with their assertions unchanged
6. (R1) Correct the fake-page cases and `provisional` selector comments that the measurement settles
7. Update the linkedin-pub section of `docs/04_DESIGN.md`, then run the plugin tests, `bun run test:heavy` and `bun run gate`
8. (R1–R4) With Robin's approval, repeat the live measurement on the repaired step and record the result

### Solution

**Goal:** make the LinkedIn feed image step read the composing surface the 2026-12-24 measurement located, complete the media-editor `Next` step, and confirm only a new media node inside the composer before Post.

**Non-goals:** no official API, no session/driver change (E99), no article-path change, no `jike-pub` change, no more than one image per post, no live image post (stays an operator decision).

**AC ids addressed:** AC1 (R1–R4), AC2 (R3, R5), AC3 (R6), AC4 (R7).

**Measured facts applied (from 0572's approved live run, 2026-12-24; recorded in 0572 `## Solution` / `## Review` and copied into this task's `## Design`)**

- Cause: the old predicate read `dialogs[dialogs.length - 1]`; the live composer had five visible dialogs — layer 0 held the composer (img 1 placeholder), layer 1 was the media editor carrying the upload preview (img 2, blob 2), trailing dialogs had 0 media — so the count never rose. The 5 s wait was not the cause (preview at 2774 ms).
- Shape: composing surface = visible dialog containing the composer; media control = visible `Media` button; file input = main-frame `input[type=file]` with `accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*"`, files 1, outside composer/dialogs; preview renders in a separate visible media-editor dialog; confirm label `Next` (no `Done`); Next closes the editor and the image belongs in the composer.

**Change map**

| Site | What / why |
| --- | --- |
| `plugins/publishings/linkedin-pub/src/index.ts:118-127` | Measurement-pinned `mediaButton` / `fileInput` comments (Media opens the media editor; measured accept list and outside-dialog input) |
| `plugins/publishings/linkedin-pub/src/index.ts:222-223` | `PREVIEW_TIMEOUT_MS` = 6 s (2 × measured 2774 ms, above the 5 s floor, capped by `stepTimeoutMs`) |
| `plugins/publishings/linkedin-pub/src/index.ts:381-383`, `:451` | Probe script wraps its run with a transient `window.__kkMediaProbeActive` flag (finally reset) so fixture throw/timeout stays probe-scoped after the new pre-upload surface evaluations |
| `plugins/publishings/linkedin-pub/src/index.ts:1636-1718` | `uploadImage(page, composerSelector, image)`: marks the composing surface, reads the baseline before the scoped Media click (`trySelectors` over surface-prefixed mediaButton), gives the file to the measured input, when a media editor is present waits for its confirm enabled, clicks once inside it, requires it to close, then confirms composer count ≥ baseline + 1; missing surface or baseline refuses without any whole-page fallback and never clicks Post |
| `plugins/publishings/linkedin-pub/src/index.ts:1810-1826` | `composingSurfacePrelude`: nearest visible dialog containing the composer, else smallest visible ancestor containing composer + visible media control, never body/page; visibility reads guarded so page errors cannot leak |
| `plugins/publishings/linkedin-pub/src/index.ts:1829-1838` | `surfaceResolveScript`: marks the composing surface `data-kk-composing-surface="1"` (`'0'` when missing) |
| `plugins/publishings/linkedin-pub/src/index.ts:1845-1864` | `mediaEditorScript`: marks the visible editor dialog outside the surface with its visible `Next`/`Done` confirm control (`'0'` when closed/absent) |
| `plugins/publishings/linkedin-pub/src/index.ts:1868-1876` | `mediaEvidenceScript(composerSelector)`: surface-scoped media-node count, `-1` when surface missing |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:50-91` | Five 0573 repair scenarios (measured-image, image-preview-never-appears, media-editor-never-closes, feed-images-dialog, feed-images-no-dialog) |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:169` | Probe throw/timeout fixture override runs only while the probe flag is active (keeps the 0572 probe scenarios probe-scoped) |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:219-349` | `repairFeedHtml`: measured composer dialog + placeholder img, separate media-editor dialog with disabled→enabled Next, outside-dialog file input, trailing empty dialogs for measured-image, feed-image loading with/without visible dialog, Post-click beacon with `withImage` |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts:367`, `:384-437` | `postWithImage` fact recorded by the runner route handler |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:1245-1310` | Fake-page 0573 cases: baseline-before-Media ordering, scoped confirm click, missing surface, confirm never enabled, editor never closes; the old `withMediaNextButton` case's assertion now checks the scoped confirm selector (the 0572 live measurement disproved the page-wide role-click shape) |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:174-232` | Real-DOM AC1–AC3 assertions (measured-image publishes with 1 Post click and image present; never-appears and never-closes refuse at image-upload with effect none/0 Post clicks; feed images in a dialog and with no dialog never confirm) |
| `docs/04_DESIGN.md:3168`, `:3196` | Selector row pinned by the measurement + feed image repair paragraph (surface, baseline, media editor, 6 s wait) |

**Red-first proof (AC1 fails on the unrepaired code, then passes)**

- Unrepaired `src/index.ts` (base `cc11cfe58`) on `measured-image`: `{"ok":false,"stage":"image-upload","effect":"none","error":"linkedin composer preview never reached 1 media nodes (baseline 0) for the uploaded image","postClicks":0,"postWithImage":false,"openContexts":0,"launches":2}`.
- Repaired: `{"ok":true,"url":"https://www.linkedin.com/feed/update/urn:li:activity:7400000000000000001/","id":"7400000000000000001","postClicks":1,"postWithImage":true,"openContexts":0,"launches":2}`.

**Approved live repeat (2026-12-24, Robin-approved, signed-in `linkedin` profile, no Post click)**

Run: `bun plugins/publishings/linkedin-pub/scripts/measure-media.ts --profile ~/.config/kk/browser-profiles/linkedin --image .spur/run/0572-test-image.png --out .spur/run/0573-media-measurement.json` — exit 0, result file mode 0600, `stage: 'measurement-stop'` with the confirmed/not-clicked message; 4 samples — `before` at 288 ms, `during` at 1876 ms and 2388 ms, `end` at 2894 ms. Sanitized summary: before composer-layer media `img 1`; at 2388 ms composer-layer media `img 2`, `blob 1` (baseline + 1) and the media-editor `Back`/`Next` controls had disappeared (editor closed); end held the same; Post never clicked. The first real image post stays unproven until it happens.

**Checks**

- `bun test plugins/publishings/linkedin-pub/tests`: 125 pass, 0 fail across 5 files (123.5 s); coverage `src/index.ts` 92.25% funcs / 97.72% lines, `src/article-blocks.ts` 100%.
- `bun run typecheck` in `plugins/publishings/linkedin-pub`: PASS; `bun run format` (biome 2.5.15): clean.
- `spur task gate 0573 light`: PASS (11 changed files, 4 checks; receipt `.spur/run/0573-check-receipt.json`, log `.spur/run/0573-light-gate.log`).
- Changed-path static self-check: `spur rule run` — all 61 rules passed.
- Public-surface probe: no new public surface changed; the existing plugin script entry was exercised by the approved live repeat (exit 0, `measurement-stop`).
- Deferred per implement scope: `bun run test:heavy` (the file-level heavy DOM suites ran green in the plugin test run above) and the full `bun run gate` are owned by the pipeline gate / integrated batch gate.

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
| R7 | MET | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
| AC4 | MET | command | bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-pub-dom.test.ts tests/linkedin-pub.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0573
**Scope:** task 0573 diff — `plugins/publishings/linkedin-pub/src/index.ts`, `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts`, `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts`, `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-pub-dom-runner.ts`, `docs/04_DESIGN.md` (plus the already-landed 0572 plugin files in the same worktree diff)
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition | Enforce |
|---|----------|-----------|---------|----------|-------------|---------|
| 1 | P4 (advisory) | correctness | No P1–P3 findings: 11 changed files reviewed across all six dimensions; the measured composer repair is proven red-first (base code refused `measured-image` at `image-upload`, repaired publishes with 1 Post click and `postWithImage: true`) and by the approved live repeat (`.spur/run/0573-media-measurement.json`: `measurement-stop`, composer media img 1 → 2, media editor closed, Post never clicked). The first real image post remains unproven by design. The two transient DOM markers (`data-kk-composing-surface`, `data-kk-media-editor`) stay on the page after the step — harmless in a page that closes after publish, accepted as a narrow internal carve-out | `plugins/publishings/linkedin-pub/src/index.ts:1636-1718` | ACCEPTED | prose |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1636-1678` — composing surface resolved from the composer selector, media control clicked inside the marked surface, measured accept-list input used |
| R2 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1659-1707` — baseline read in the composing surface before the Media click; confirmation requires baseline + 1 inside the same surface |
| R3 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1664-1698` + `plugins/publishings/linkedin-pub/src/index.ts:1845-1864` — media-editor confirm waited enabled, clicked once inside the marked editor, editor must close; composer image required afterwards |
| R4 | MET | `plugins/publishings/linkedin-pub/src/index.ts:222-223` — `PREVIEW_TIMEOUT_MS` 6 s from the measured 2774 ms preview, capped by `stepTimeoutMs` at each wait |
| R5 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1636-1718` + `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:174-232` — every failure returns `ok:false` at `image-upload` with effect none and never clicks Post |
| R6 | MET | `plugins/publishings/linkedin-pub/src/index.ts:1810-1876` — count scoped to the composing surface, `-1` when missing, no whole-page fallback; feed-image scenarios pass with and without a visible dialog |
| R7 | MET | plugin suite 125 pass across 5 files; text-only post and article files untouched; `plugins/publishings/linkedin-pub/tests/linkedin-pub-dom.test.ts:174-232` |

##### Dimensions

- Functional: R1–R7 and AC1–AC4 map to implementation plus fake-page and real-DOM tests; the 0572 live handoff facts were copied into the task Design before the source change.
- Security: the composing surface walk is limited to visible ancestors below `body`, page visibility errors are swallowed (no page text leaks into Result errors), and the probe remains bounded/sanitized.
- Efficiency: surface counts replace repeated whole-page querySelectorAll; waits stay bounded (6 s preview/editor, 30 s measurement ceiling).
- Correctness, Usability, Architecture: one shared surface resolver, scoped editor confirm, selector comments and `docs/04_DESIGN.md:3196` updated; no new public API, flag, variable, stage or dependency.

**Checks:** `bun test plugins/publishings/linkedin-pub/tests` — 125 pass / 0 fail (coverage index.ts 92.25% funcs / 97.72% lines, article-blocks 100%); `spur task gate 0573 light` PASS (`.spur/run/0573-check-receipt.json`, `.spur/run/0573-light-gate.log`); `spur rule run` 61 rules PASS; approved live repeat `stage: measurement-stop`; red-first proof recorded in `## Solution`. `bun run test:heavy` / full `bun run gate` remain for the pipeline/integrated gate.

**Next:** proceed to the done close; `record` writes `## Testing` from the verdict artifact.

### References

- Feature: E911

### History

- 2026-12-25T01:14:28.395Z todo → wip (system)
- 2026-12-25T01:15:39.223Z wip → testing (system)
- 2026-12-25T01:15:40.110Z testing → done (system)

