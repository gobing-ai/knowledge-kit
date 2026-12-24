---
kind: plan
title: LinkedIn image upload confirmation repair — Brainstorm
status: proposed
created_at: 2026-12-24
updated_at: 2026-12-24
related: [E91, E911, E99]
tags: [brainstorm, linkedin, publishing]
needs_design: false
run_id: c098f8fc-8003-494a-9696-0903b8f2785b
---

# LinkedIn image upload confirmation repair — Brainstorm

## Overview

Every retained LinkedIn feed post that carried an image failed before Post was clicked, and the only
one that succeeded carried none. The upload step reports one number and keeps no page evidence, so the
cause cannot be read from the records. The work is to measure the image step once, then repair it
against what was measured.

Evidence (`.works/kk-news-generate/<day>/4-publish/`, receipts and resolved payloads):

| Day | Image requested | Result |
| --- | --- | --- |
| 2026-12-11 | none | succeeded |
| 2026-12-13, 12-15, 12-20, 12-21, 12-22 | `metadata.coverImage` | failed, first attempt and retry, `effect: none` |

- Every failure has the same text: `linkedin composer preview never reached 1 media nodes (baseline 0)`.
- The counter looks in the last visible `[role="dialog"]`, or the whole document when there is none
  (`plugins/publishings/linkedin-pub/src/index.ts:1395`). The composer was measured outside any dialog
  role (`index.ts`, `send` selectors, 2026-11-20). A signed-in feed normally shows images, so a baseline
  of 0 suggests the counter was reading a container that does not hold the preview. This is an inference.
- The wait is 5 s (`PREVIEW_TIMEOUT_MS`), and the baseline is taken after the Media click.
- The file input may be any image input on the page: the first two `fileInput` selectors are not scoped.
- The fake-page test raises the count itself (`tests/linkedin-pub.test.ts:204`) and the real-DOM fixture
  has no image scenario, so no test could have caught this.
- The article editor's working rail uses the native file chooser and treats the modal's Next as the
  step that places the file (`placeArticleMedia`, live 2026-12-10).

Unknown until measured: whether the file reaches the right input, where the preview renders, how long
it takes, and what the editor's confirm control is called.

## Approaches

### A. Measure, then repair on the article rail's pattern (recommended)

Record a bounded page probe when the image step fails, run the step once on the signed-in profile and
stop before Post, pin that shape in the real-DOM fixture, then repair the step.

- **Pros:** the fix rests on evidence; later drift explains itself; reuses the `composerProbe` and
  `placeArticleMedia` precedents.
- **Cons:** needs one operator-approved session on the real account.
- **Source:** `index.ts` `probeComposer` and `placeArticleMedia` (read 2026-12-24).

### B. Repair now from the article editor's shape

- **Pros:** no live session first.
- **Cons:** the feed composer is a different surface, so this is a guess that only the next public post
  would test.
- **Source:** the article selectors were pinned live on 2026-12-10; the feed's media selectors were not.

### C. Lengthen the wait or widen the counter

- **Pros:** a few lines.
- **Cons:** lengthening fails if the container is wrong. Counting the whole page can mistake a lazily
  loaded feed image for the upload and publish a text-only post.

## Recommendation

Approach A, as two tasks: the probe with a stop-before-Post measurement, then the repair.

## Design Summary

- **Probe.** On an image-step failure, attach a bounded, sanitized `mediaProbe` to the result metadata:
  counts and roles only, no post text, account names, image URLs or cookies.
- **Measurement.** An operator-run script drives the production image step on the `linkedin` profile and
  ends before Post. It never runs from a schedule or a test.
- **Repair.** Scope the upload and its evidence to the measured surface, take the baseline before the
  media control is used, and require evidence tied to this upload.
- **Safety invariant.** Unconfirmed image means no Post click, as today.
- **needs_design: false.** One plugin, existing patterns, no schema, dependency or boundary change.
