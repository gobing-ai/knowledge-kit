---
schema_version: 1
name: Fix X article body truncation and add composer readback guardrail
status: todo
template: feature-impl
created_at: 2026-12-16T06:05:11.012Z
updated_at: "2026-12-16T06:17:13.691Z"
feature_id: E92

ac_numbering: task-local
ac_altitude: task-local
priority: P1
estimate_hours: 8
---

## 0553. Fix X article body truncation and add composer readback guardrail

### Background

A reported 2026-12-15 JEPA X Article lost body text. No live composer trace or JEPA source fixture was located in the checkout. The exact article length, segment offset and original live cause are unverified. The current checkout contains uncommitted chunking and final readback in `x-pub/src/article-blocks.ts` and both insertion paths in `x-pub/src/index.ts`. Preserve that work and fix its confirmed gaps.

**Refine corrections (2026-12-15)**

- `splitPasteChunks("abc\ndef", 4)` gives `["abc", "def"]`; direct concatenation loses the newline. Arbitrary line cuts can also split a fenced code block or other Markdown construct. Preserve source bytes and use complete Markdown blocks as boundaries.
- `firstMissingComposerText` accepts an omitted duplicate paragraph, a missing short CJK paragraph, and reversed paragraphs. It strips all whitespace and checks each paragraph independently. Derive the expected text from the rendered HTML and compare cumulative ordered text with bounded whitespace normalization.
- `pasteHtml` only waits for nonempty editor text. The draft change checks completeness once after all segments and can let a lost append persist until then. Verify after each text paste and again before accepting the draft signal or clicking Publish.
- Offline reproduction establishes the failure mechanism in the guard. The existing x-pub transport test fake also lacks `keyboard.press` for the newly shared cursor movement. Use a deterministic mixed-body fixture for required regressions and keep the original JEPA replay as draft-only follow-up evidence when authorized and available.
- The focused baseline command `bun test plugins/publishings/x-pub/tests/article-blocks.test.ts plugins/publishings/x-pub/tests/x-pub.test.ts --reporter=dots` reported 33 passes and 12 failures in the starting worktree. The compose fake's missing keyboard support is visible as `page.keyboard.press` errors. Preserve the existing outcome assertions when updating the fake.

### Requirements

- [ ] R1. After each article text paste and before accepting an autosaved draft or clicking Publish, require the ordered visible prose and code text expected so far. Missing or altered text, a missing editor, or a stale readback fails the run with paste position and a bounded first-mismatch diagnostic. Rich image and native table insertion keep their existing checks.
- [ ] R2. Split long Markdown paste segments at complete top-level block boundaries with exact source reassembly. Keep an oversized indivisible block together and subject it to the same readback guard. Append at the end of the composer without changing formatting at chunk boundaries.
- [ ] R3. Regress exact chunk joins, Markdown structure, repeated and short CJK text, dropped and reordered text, and successful full readback in both article insertion modes. An already visible autosaved URL cannot turn a partial paste into success.
- [ ] R4. Record the offline reproduction and verification commands, and document the verified article behavior in `docs/04_DESIGN.md`. Record the JEPA offset only if the original fixture and authorized draft session become available. Out of scope are X post and thread operation changes, draft deletion and live publication during verification.

### Acceptance Criteria

```gherkin
Scenario: AC1 — composer rejects a partial article despite an edit URL (req: R1, R3)
Given an X article composer fixture with a visible edit URL and a dropped append containing repeated or short CJK text
When the article flow attempts draft completion or public submission
Then it fails at the first mismatch with a bounded diagnostic and never clicks Publish

Scenario: AC2 — chunk boundaries preserve source and Markdown structure (req: R2, R3)
Given long Markdown with CRLF, fenced code, lists, an oversized block and trailing newlines
When the article paste planner divides the body
Then joining the source spans reproduces the exact input
And rendering the individual chunks preserves the visible block sequence

Scenario: AC3 — complete and ordered bodies pass in both article modes (req: R1, R3)
Given a plain long article and an article containing native image and table segments
When the fixture appends every paste in order and the article draft signal is observed
Then both runs succeed with complete visible text
And a fixture that reorders or drops previously pasted prose fails before completion

Scenario: AC4 — offline reproduction is repeatable (req: R4)
Given the local X article fixture and verification commands
When the reproducer simulates a dropped tail and then an intact paste
Then it records the first mismatch for the dropped tail and a successful intact draft flow
And the X publish design documents the guard and the status of the historic JEPA replay
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-16T06:16:56.107Z

- Verify text from the HTML actually sent through the shared paste helper. Track occurrence and order rather than applying heuristics to raw Markdown.
- Retain the existing X draft and public result semantics. X may autosave a partial composer before the guard returns failure. Report the refusal and leave remote state alone.
- The deterministic browser fixture is the required reproduction. The operator owns approval and source availability for a live draft session.

### Design

**Chunking.** Keep `splitPasteChunks`, `pasteArticleMarkdown` and `assertComposerComplete` internal to the X article implementation. In `plugins/publishings/x-pub/src/article-blocks.ts`, split existing Markdown segments into byte-preserving spans around complete top-level Markdown blocks with a 2,000 UTF-16 code unit soft target. Keep fences, paragraphs, nested lists and blockquotes intact. Avoid a boundary where reference definitions or other cross-block constructs would change rendering. Keep a segment intact when no safe split is available. Invoke `moveComposerCursorToEnd` before each append and preserve a block separator through the existing paste/keyboard rail.

**Readback.** Render each paste through the same `markdownToHtml` that generates its clipboard HTML. In the page, parse that HTML in a detached document to obtain expected visible text by block, decoding entities and retaining short text and code. Compare the cumulative normalized block sequence with actual visible Draft.js body text after each append, and once more after cover handling immediately before the outcome/publish logic in `x-pub/src/index.ts`. Normalize editor whitespace runs, nonbreaking spaces and empty spacer blocks while preserving word boundaries, punctuation, order and repeated block counts. Exclude native image/table nodes from prose comparison, scope both to the resolved article editor, and retain existing image/table insertion checks. Poll for the expected sequence within the existing step deadline. An absent editor fails even when the expected prose is empty. Report chunk or segment number and first mismatching block with a short excerpt. Reuse `pasteHtml` as the insertion primitive. Its nonempty-text check cannot establish a successful append.

**Caller scope.** Share the same paste/readback implementation in the plain-body and richer segment paths of `XArticleBrowserTransport`. Keep the X `post` API and other channels unchanged. 0552 can supply additional ordinary image segments. Its PNG rendering is independent of this guard and requires no task dependency. Refresh the draft result only after the final guard. The guard rejects success and prevents a publish click; it cannot prevent X from autosaving an incomplete in-progress draft.

### Plan

- [ ] R1–R3: Re-run the chunk/readback probes in Background on the current dirty tree. Before changing implementation, add a local browser fixture in `plugins/publishings/x-pub/tests/article-composer.e2e.test.ts` that records the real clipboard payload, appends it into editor blocks and can drop or reorder an append while exposing an edit URL. Exercise both insertion modes with a CJK fixture, ordinary code fence, image and native table.
- [ ] R1–R3: Extend `tests/article-blocks.test.ts` and `tests/x-pub.test.ts` with exact source joins and the normal transport result cases. Add keyboard support and cumulative text to the existing fake instead of bypassing the new guard. Refactor the in-progress helpers and validate per-paste and final readback before the draft/public branch.
- [ ] R4: Record the offline reproduction and update the X Article transport section of `docs/04_DESIGN.md`. If an approved draft-only X session and the original JEPA body become available, replay there and record the observed segment and draft URL evidence. Record unavailable incident evidence explicitly.
- [ ] R1–R4: Run both existing X suites and the repeatable composer fixture through the normal article transport, then run the repository gate. Verify a failing public-path fixture records zero Publish clicks and a successful fixture reports the observed draft URL.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- E92 and ADR-027 in `docs/00_ADR.md`. Historical test rail: `docs/design/x-article-ui-discovery.md`.
- `plugins/publishings/x-pub/src/article-blocks.ts` (`splitPasteChunks`, `firstMissingComposerText`, `moveComposerCursorToEnd`) and `plugins/publishings/x-pub/src/index.ts` (`XArticleBrowserTransport`).
- `packages/publish-harness/src/browser.ts` (`pasteHtml`, `markdownToHtml`). Related integration: 0552.

### History

- 2026-12-16T06:16:58.481Z backlog → todo (system)

