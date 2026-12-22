---
schema_version: 1
name: Fix X article body truncation and add composer readback guardrail
status: done
template: feature-impl
created_at: 2026-12-16T06:05:11.012Z
updated_at: "2026-12-22T19:22:24.747Z"
feature_id: E92

ac_numbering: task-local
ac_altitude: task-local
priority: P1
estimate_hours: 8
done_forced: "false"
done_reason: unforced close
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

- [x] R1. After each article text paste and before accepting an autosaved draft or clicking Publish, require the ordered visible prose and code text expected so far. Missing or altered text, a missing editor, or a stale readback fails the run with paste position and a bounded first-mismatch diagnostic. Rich image and native table insertion keep their existing checks.
- [x] R2. Split long Markdown paste segments at complete top-level block boundaries with exact source reassembly. Keep an oversized indivisible block together and subject it to the same readback guard. Append at the end of the composer without changing formatting at chunk boundaries.
- [x] R3. Regress exact chunk joins, Markdown structure, repeated and short CJK text, dropped and reordered text, and successful full readback in both article insertion modes. An already visible autosaved URL cannot turn a partial paste into success.
- [x] R4. Record the offline reproduction and verification commands, and document the verified article behavior in `docs/04_DESIGN.md`. Record the JEPA offset only if the original fixture and authorized draft session become available. Out of scope are X post and thread operation changes, draft deletion and live publication during verification.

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

Implemented block-preserving article chunking and a rendered-HTML cumulative composer readback guard for the X article browser transport, with an offline Chromium composer fixture and design-doc reproduction evidence.

- `plugins/publishings/x-pub/src/article-blocks.ts:251-352` — `topLevelMarkdownBlocks` and `splitPasteChunks` now split at complete top-level Markdown blocks with a 2,000 UTF-16 code unit soft target. Source spans preserve exact bytes (CRLF, trailing newlines, blank separators), keep fences/lists/blockquotes and oversized indivisible blocks whole, and leave segments carrying reference definitions unsplit.
- `plugins/publishings/x-pub/src/article-blocks.ts:354-459` — added `ArticlePasteLog`/`createArticlePasteLog`, normalized ordered block comparison (`firstComposerBlockMismatch`) covering omitted duplicate blocks, short CJK, reordering, truncation and extra text, and the in-page detached-document block extractor (`composerBlocksScript`) that decodes rendered HTML entities, retains short/code text and skips native image/table subtrees.
- `plugins/publishings/x-pub/src/article-blocks.ts:582-700` — `waitForComposerBlocks`, `pasteArticleMarkdown` and `assertComposerComplete` poll the cumulative ordered readback after every text paste and again at the final guard, fail on an absent editor (even with empty expected prose) and report the paste/segment position plus a bounded first-mismatching-block excerpt. The existing real-clipboard paste primitive (`pasteFromClipboard`, c696decc0) and once-before-loop cursor move are retained because live JEPA evidence showed synthetic `pasteHtml` events did not land after a previous paste and a second cursor move landed mid-content; the guard now owns append verification.
- `plugins/publishings/x-pub/src/index.ts:407-477` — both article insertion modes share one `pasteLog`: plain-body mode passes the whole body through `pasteArticleMarkdown`; rich mode passes each Markdown segment with its segment number while keeping Insert -> Media/Table checks. The final `assertComposerComplete` now runs after cover handling and before the draft outcome/Publish logic.
- `plugins/publishings/x-pub/tests/article-composer.e2e.test.ts:371-473` — new offline Playwright/Chromium fixture recording real clipboard payloads, appending editor blocks, supporting drop/reorder modes, a visible edit URL from the Write click, native image/table dialogs, and assertions for dropped tail (zero Publish clicks), intact CRLF/repeated/short CJK, rich image+table, reordered prior prose and dropped prior block.
- `plugins/publishings/x-pub/tests/article-blocks.test.ts:213-303` — extended chunk exactness/CRLF/fence/list/quote/oversized/reference-definition tests, rendered block-sequence test, repeated/short CJK/reorder/truncate mismatch cases and absent-editor guard test.
- `plugins/publishings/x-pub/tests/x-pub.test.ts:110-235,519-557` — fake composer now supports keyboard presses, clipboard HTML capture, cumulative editor blocks and drop/reorder/stale options; added visible-edit-URL dropped-append (draft and public, never Publish), reordered-readback and stale-readback regressions while preserving existing outcome assertions.
- `plugins/publishings/x-pub/tests/paste-chunks.test.ts:22-151` — updated the async composer fake to the new readback protocol and cumulative blocks, retaining lag, dropped-chunk and divergence assertions.
- `docs/04_DESIGN.md:3157` — documented chunking, rendered-HTML readback guard, offline reproduction commands and the unavailable historic JEPA fixture/live replay evidence explicitly.
- Deferred: live draft-only JEPA replay and its exact length/offset are unverified because no original JEPA fixture or authorized draft session was available; no live X session was attempted.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| R4 | MET | docs/04_DESIGN.md:3157 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
| AC4 | MET | command | bun scripts/test-changed.ts plugins/publishings/x-pub tests/article-blocks.test.ts tests/article-composer.e2e.test.ts tests/paste-chunks.test.ts tests/x-pub.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Requirement traceability (reviewed diff: `plugins/publishings/x-pub/src/article-blocks.ts`, `plugins/publishings/x-pub/src/index.ts`, x-pub tests, `docs/04_DESIGN.md`):

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `gate:test:plugins/publishings/x-pub` PASS. Per-paste `waitForComposerBlocks` (`plugins/publishings/x-pub/src/article-blocks.ts:582-609`) runs inside `pasteArticleMarkdown` (`:625-659`) after every append; final `assertComposerComplete` (`:690-700`) runs after cover handling and before `probeDraft`/Publish (`plugins/publishings/x-pub/src/index.ts:476`). Ordered cumulative block comparison (`firstComposerBlockMismatch`, `article-blocks.ts:396-444`), absent-editor failure (`:593-595`), stale readback (`x-pub.test.ts:549-556`) and bounded 60-char mismatch excerpts with paste/segment position (`:440-443`, `:647-658`). Rich image/table checks unchanged (`article-blocks.ts:154-215`). |
| R2 | MET | `gate:test:plugins/publishings/x-pub` PASS. `topLevelMarkdownBlocks` + `splitPasteChunks` (`plugins/publishings/x-pub/src/article-blocks.ts:251-352`) split at top-level blocks (2,000 UTF-16 soft target), keep fences/lists/blockquotes and oversized blocks whole, return `[markdown]` for reference-definition segments, and join back to exact source bytes; regressions at `plugins/publishings/x-pub/tests/article-blocks.test.ts:213-267`. |
| R3 | MET | `gate:test:plugins/publishings/x-pub` PASS. Exact joins, CRLF/fence/list/quote/oversized, rendered block sequence, repeated/short CJK/reorder/truncate/extra and absent-editor cases (`plugins/publishings/x-pub/tests/article-blocks.test.ts:213-303`); visible-edit-URL dropped append (draft and public, zero Publish clicks), reordered and stale readback (`plugins/publishings/x-pub/tests/x-pub.test.ts:519-556`); lag/drop/divergence fake (`plugins/publishings/x-pub/tests/paste-chunks.test.ts:140-151`); both insertion modes in `plugins/publishings/x-pub/tests/article-composer.e2e.test.ts:372-473`. |
| R4 | MET | `docs/04_DESIGN.md:3157` documents chunking, the rendered-HTML readback guard, offline reproduction/verification commands and the unavailable JEPA fixture/live replay; the JEPA offset is correctly not recorded; the X post/thread rail and live publish behavior are untouched (`git diff --stat`). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | `gate:test:plugins/publishings/x-pub` PASS — dropped tail with visible edit URL fails at `chunk 2/2`, `block 2`, `expected '短'` with zero Publish clicks (`plugins/publishings/x-pub/tests/article-composer.e2e.test.ts:372-402`); draft and public cases with pre-visible edit URL (`plugins/publishings/x-pub/tests/x-pub.test.ts:519-536`). |
| AC2 | MET | command | `gate:test:plugins/publishings/x-pub` PASS — exact reassembly for CRLF/fence/list/quote/oversized/trailing newlines (`plugins/publishings/x-pub/tests/article-blocks.test.ts:223-239`) and rendered block-sequence equality across chunks (`:246-267`). |
| AC3 | MET | command | `gate:test:plugins/publishings/x-pub` PASS — plain long CRLF body and rich image+table body draft with complete ordered readback; reordered and dropped prior blocks fail before completion (`plugins/publishings/x-pub/tests/article-composer.e2e.test.ts:404-473`). |
| AC4 | MET | command | `gate:test:plugins/publishings/x-pub` PASS — repeatable offline Chromium fixture runs dropped tail then intact draft (`plugins/publishings/x-pub/tests/article-composer.e2e.test.ts:372-402`); design doc records the guard, commands and JEPA replay unavailability (`docs/04_DESIGN.md:3157`). |

Design conformance: 2 of the Design claims are CHANGED with a documented `### Solution` note (`docs/tasks/0553_fix-x-article-body-truncation-and-add-composer-readback-guar.md:97`): the real-clipboard `pasteFromClipboard` primitive (`plugins/publishings/x-pub/src/article-blocks.ts:661-669`, commit c696decc0) replaces `pasteHtml` reuse, and `moveComposerCursorToEnd` runs once before the chunk loop (`:634-636`) instead of before each append. Both are goal-equivalent and documented, so no downgrade; remaining claims (block-safe chunking, rendered-HTML detached-document readback, cumulative ordered comparison, per-paste and final guard before draft/publish, shared log across both modes) are DONE.

Findings:

| Priority | Dimension | Location | Finding | Remediation |
| --- | --- | --- | --- | --- |
| P3 | Correctness | `plugins/publishings/x-pub/src/index.ts:423` and `plugins/publishings/x-pub/src/article-blocks.ts:636` | Rich-body mode moves the cursor before every segment, then `pasteArticleMarkdown` moves it again before chunk 1 of each markdown segment; the comment at `:634-635` says a second `Meta+ArrowDown` was observed landing mid-content. Pre-existing pattern, not introduced by this diff, and the new readback guard would catch a misplaced paste. | Move the per-segment `moveComposerCursorToEnd` to non-markdown segments only, or let `pasteArticleMarkdown` own the move for markdown segments. |
| P3 | Efficiency | `plugins/publishings/x-pub/src/article-blocks.ts:461-515` and `:588` | `composerBlocksScript` re-parses every previously pasted HTML group in a detached document on each 100 ms poll; cost grows with total body size and paste count. Bounded by the step deadline and tests pass well within timeout. | Precompute the expected block groups once per log entry (or once per snapshot change) and pass only the derived expected blocks to the page. |
| P4 | Correctness | `plugins/publishings/x-pub/src/article-blocks.ts:579` | `ReadbackFailure.missingEditor` is set at `:594`/`:601` and spread at `:609` but no caller reads it; the message carries the distinction instead. | Drop the field or use it to special-case the absent-editor error. |
| P4 | Architecture | `plugins/publishings/x-pub/tests/paste-chunks.test.ts:13-48` and `plugins/publishings/x-pub/tests/x-pub.test.ts:79-112` | `decodeEntities`/`visibleBlocks` are duplicated verbatim across the two unit-test fakes. Test-only duplication; acceptable for locality. | Share one helper if a third fake needs it. |
| P4 | Process | Review evidence manifest (tier: light) | The light gate ran format/lint on changed files, rules pre-check, x-pub typecheck and the x-pub suites (`gate:format-lint:changed`, `gate:rules:pre`, `gate:typecheck:plugins/publishings/x-pub`, `gate:test:plugins/publishings/x-pub` — all PASS); the full repository `bun run gate` is deferred to the integrated batch merge. Independent review rerun: 59 pass / 0 fail across `article-blocks.test.ts`, `paste-chunks.test.ts`, `x-pub.test.ts` and 5 pass / 0 fail in `article-composer.e2e.test.ts`. | Run `bun run gate` on the merged tree before the batch FF-merge. |

Residual risk: live X composer and the historic 2026-12-15 JEPA fixture were unavailable, so the guard is proven only against the offline Chromium fixture and fakes; the JEPA article length/offset and live draft replay remain unverified and are recorded as such in `docs/04_DESIGN.md:3157`. The guard cannot stop X from autosaving an incomplete in-progress draft, only refuse success and the Publish click. `plugins/publishings/x-pub/src/article-blocks.ts` is now 700 lines mixing segmentation, media/table insertion, chunking and the readback script; it remains internal to x-pub as the Design specified. The worktree's bundled `apps/cli/plugins/publishings/x-pub` copy is stale until `bun run build`/`bundle-plugins.ts` runs.

Disposition: PASS — R1–R4 and AC1–AC4 MET with executable gate evidence and static anchors; no blocker or major findings; minor/advisory items are non-blocking.

### References

- E92 and ADR-027 in `docs/00_ADR.md`. Historical test rail: `docs/design/x-article-ui-discovery.md`.
- `plugins/publishings/x-pub/src/article-blocks.ts` (`splitPasteChunks`, `firstMissingComposerText`, `moveComposerCursorToEnd`) and `plugins/publishings/x-pub/src/index.ts` (`XArticleBrowserTransport`).
- `packages/publish-harness/src/browser.ts` (`pasteHtml`, `markdownToHtml`). Related integration: 0552.

### History

- 2026-12-16T06:16:58.481Z backlog → todo (system)
- 2026-12-22T19:17:59.934Z todo → wip (system)
- 2026-12-22T19:22:24.072Z wip → testing (system)
- 2026-12-22T19:22:24.743Z testing → done (system)

