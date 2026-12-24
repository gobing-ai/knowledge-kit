---
schema_version: 1
name: Repair the LinkedIn image upload against the measured composer
status: todo
template: feature-impl
created_at: 2026-12-24T23:20:42.279Z
updated_at: "2026-12-24T23:30:12.208Z"
feature_id: E911
priority: P2
tags:
  - publish
  - linkedin
estimate_hours: 5

dependencies: ["0572"]
ac_altitude: task-local
ac_numbering: task-local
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

- [ ] R1. The upload targets the control the measurement identified, scoped to the composing surface.
- [ ] R2. The baseline is taken before the media control is used, and confirmation requires a new media node inside the composing surface.
- [ ] R3. When the measured flow has a media-editor step, its confirm control is clicked once enabled and only within that editor; an editor that does not close refuses, and the image must be present in the composer afterwards.
- [ ] R4. The wait covers the measured time with headroom and stays within the step budget.
- [ ] R5. An upload that is never confirmed refuses at stage `image-upload` with effect none, and Post is never clicked.
- [ ] R6. Images that load elsewhere on the page during the wait do not confirm the upload, including when no dialog is visible.
- [ ] R7. Text-only post and article behavior is unchanged.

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

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: E911

### History
