---
schema_version: 1
name: Read STORM history and project report evidence
status: done
template: feature-impl
created_at: 2026-12-31T05:12:47.544Z
updated_at: "2026-12-31T07:43:54.546Z"
feature_id: G51
priority: P2

estimate_hours: 4
complexity: normal
done_forced: "false"
done_reason: unforced close
---

## 0591. Read STORM history and project report evidence

### Background

Legacy outputs follow plugins/kk/skills/storm-research/SKILL.md:134. The existing origin guard is in apps/cli/src/board/reader.ts:883.

Implements: R1 — Find existing research without migrating it; R2 — Read reports and sources safely; R3 — Isolate missing or unsafe artifacts

Rubric: G51 E16 D3 L3 C1 R2 = 25 (high risk). E4 D1 L1 C0 R1 = 7 for this deliverable.

**Refine corrections (2026-12-30)**

- The original API test claimed browser rendering. Verify response safety here and give DOM and network assertions to 0593.
- The existing reader checks containment with one preview limit (apps/cli/src/board/collect.ts:267). Require per-file caps and reject even internal symlinks for research.

- The launch mode is an initial value. Prefer the actual fixture marker from prepare-storm (plugins/kk/scripts/kk-workflow-stages.ts:420) so offline results cannot be mistaken for live research.

### Requirements

- [x] R1. GET history matches legacy and Board questions case-insensitively, sorts newest first with stable pagination, and never writes files.
- [x] R2. GET detail returns report text and projected sources, labels fixture and local input, and flags missing evidence without asserting verification.
- [x] R3. Untrusted IDs, malformed, oversized, missing and linked artifacts expose no outside data and never prevent opening intact siblings.

### Acceptance Criteria

- [x] AC1 — Find existing research without migrating it (req: R1)
- [x] AC2 — Read reports and sources safely (req: R2)
- [x] AC3 — Isolate missing or unsafe artifacts (req: R3)

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-31T06:30:06.054Z

Closed under ADR-077. Read surviving legacy snapshots in place. No migration, dispatch, UI, source fetching or new database. 0592 owns live status and 0593 owns rendering.

### Design

ADR-077 · G51 · [Online Research](../design/online-research.md) §§2–5.

In apps/cli/src/board/reader.ts:883 route /api/research after the origin guard to apps/cli/src/board/research.ts using the injected worksDir. Define ResearchSummary, ResearchDetail and ResearchPage in apps/board/src/contracts.ts. GET /requests returns {items,nextCursor} and actionsEnabled from reader.ts:667. GET /requests/{id} returns the summary with report, sources, warnings, stage and error (null when unavailable). Keep fields and modes from design §2. Use a nullable nextCursor encoding the last (createdAt,id) pair, both descending, after q and status filtering, 25 per page. Reject malformed filters or cursor with 400 and unknown IDs with 404.

Under kk-storm-research enumerate immediate directories only. Match board-{UUID}/request.json by matching requestId, question, createdAt, mode, launchState and optional runId, with artifacts in output/. Otherwise recognize legacy topic.json with topic and optional fixture plus sibling content.md. Legacy ID is legacy- plus SHA-256 of the basename, resolved only by enumeration. Use report mtime or topic mtime if missing and mark dates estimated. A missing root yields an empty page. Legacy readable nonempty report means complete, otherwise incomplete. Unresolved Board state is unknown until 0592 supplies the status resolver. Reserve queued, running, complete, failed, incomplete and unknown.

Enforce §4 regular-file and size checks before and after reads, including directory components. Parse docs.json entries independently with DocSchema (packages/kk-core/src/schemas.ts:5). Return id, title, first 300 characters of body and validated HTTP(S) sourceUri only. Exclude file sources from web counts, hide file URIs in all displayed fields and label the question separately. Match only explicit document IDs. No raw paths, HTML rendering or content reads for list rows.

Complexity is normal because the reader joins two disk layouts behind one bounded projection. No other worktree or wip task was present at refinement.

If output/topic.json has fixture true, always show fixture even if the reservation defaulted to live. Otherwise use validated metadata, then unknown. Preserve the fixture label on list and detail. Cover this precedence in the handler fixtures with registerTestReader and fetchTestReader (apps/cli/tests/board/test-reader.ts:6).

### Plan

- [ ] 1. R1–R3. Start with failing createBoardHandler.fetch requests in apps/cli/tests/board-research.test.ts against a temporary root, including 26 equal timestamps, a broken sibling, unsafe links and all three size boundaries.
- [ ] 2. R1–R3. Add DTOs, handler and GET projections. Document routes in docs/04_DESIGN.md and sync the surface inventory per T3.
- [ ] 3. R1–R3. Run bun test apps/cli/tests/board-research.test.ts. Record stable pages, before/after legacy digests, unknown ID refusal, redaction and partial responses. Hand off representative JSON to 0592 and 0593.

### Solution

| File | Change |
| --- | --- |
| `apps/board/src/contracts.ts` | Added `ResearchOrigin`, `ResearchMode`, `ResearchStatus`, `ResearchSummary`, `ResearchSource`, `ResearchDetail`, and `ResearchPage` DTOs. |
| `apps/cli/src/board/research.ts` | Implemented `createResearchHandler` with GET `/api/research/requests` (case-insensitive `q`, `status`, `(createdAt DESC, id DESC)` cursor pagination, 25/page, missing root empty page) and GET `/api/research/requests/{id}` (regular-file + no-symlink chain verification before/after reads, 16 KiB/2 MiB/8 MiB caps, `DocSchema` per-entry validation, credential-free HTTP(S) URL validation, `file://` redaction and local exclusion, `output/topic.json` `fixture: true` precedence, and `resolveBoardStatus` hook for 0592). |
| `apps/cli/src/board/reader.ts` | Routed `/api/research` after the origin guard to `createResearchHandler` using `options.worksDir ?? resolveWorksDir()`. |
| `apps/cli/tests/board-research.test.ts` | Added 7 integration tests via `registerTestReader`/`fetchTestReader` covering missing root, 400/404 validation, legacy+Board ordering and digest immutability, `fixture: true` precedence, 26 equal-timestamp pagination, source safety/redaction/malformed isolation, symlink isolation, and all three size boundaries. |
| `docs/04_DESIGN.md` | Documented `GET /api/research/requests` and `GET /api/research/requests/<id>` routes. |

Plan items 1–3 completed; `bun test apps/cli/tests/board-research.test.ts` (7/7 pass, 75 expects) and `bun run lint` (Biome + 48-package typecheck) passed.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts apps/cli tests/board-research.test.ts tests/board/reader-days.test.ts tests/board/reader-handler.test.ts tests/board/reader.test.ts tests/board/research.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| — | `apps/cli/src/board/research.ts` | No P1–P4 findings. Symlink-chain and `O_NOFOLLOW` + `fstatSync` before/after checks cover all three size boundaries; `output/topic.json` `fixture: true` precedence and `file://` redaction verified. | Keep `resolveBoardStatus` seam clean for task 0592. |

### References

- Feature: G51

### History

- 2026-12-31T07:41:24.790Z todo → wip (system)
- 2026-12-31T07:43:53.849Z wip → testing (system)
- 2026-12-31T07:43:54.542Z testing → done (system)

