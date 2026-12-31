---
schema_version: 1
name: Launch isolated STORM requests and recover status
status: done
template: feature-impl
created_at: 2026-12-31T05:12:47.547Z
updated_at: "2026-12-31T07:47:05.689Z"
feature_id: G51
priority: P2

dependencies: ["0591"]
estimate_hours: 5
complexity: complex
done_forced: "false"
done_reason: unforced close
---

## 0592. Launch isolated STORM requests and recover status

### Background

apps/cli/src/desk/runs.ts:78 launches shipped workflows asynchronously. plugins/kk/scripts/kk-workflow-stages.ts:429 supports Markdown input.

Implements: R4 — Submit a question once and preserve deliberate reruns; R5 — Reject invalid requests before dispatch; R6 — Recover run status after navigation

Rubric: G51 E16 D3 L3 C1 R2 = 25 (high risk). E5 D1 L1 C1 R1 = 9 for this deliverable.

**Refine corrections (2026-12-30)**

- WorkflowName excludes STORM (apps/board/src/contracts.ts:11). Share the project and run identity checks without exposing STORM to manifest routes.
- The launcher can return an empty ID (apps/cli/src/desk/runs.ts:95). Treat lost acknowledgements as unknown and prevent a second launch.
- An injected launcher cannot prove shell handling or installed execution. Give the real file-mode and retry proof to 0593.

### Requirements

- [x] R1. POST /api/research/requests reserves one attempt per key across concurrent calls and restarts. A new key preserves earlier bytes even for identical text.
- [x] R2. Reject disabled, cross-origin, malformed, oversized or path-selecting submissions before reservation or dispatch. Never pass question text through shell variables.
- [x] R3. Recover the exact project run after reopening. Distinguish failure, unavailable evidence and unknown launch outcome. Refresh never submits and deliberate retry uses a fresh key.

### Acceptance Criteria

- [x] AC1 — Submit a question once and preserve deliberate reruns (req: R1)
- [x] AC2 — Reject invalid requests before dispatch (req: R2)
- [x] AC3 — Recover run status after navigation (req: R3)

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-31T06:30:27.146Z

Closed under ADR-077. No automatic replay, workflow edits, new plugin, browser code or general launch endpoint. Refusal before dispatch and ambiguous failure after dispatch have different recovery paths.

### Design

ADR-077 · G51 · [Online Research](../design/online-research.md) §§2–5.

Pending 0591. Recheck the landed /api/research router, request.json reader, summary fields, status filter and test fixtures before coding. Extend those seams in apps/cli/src/board/research.ts and reader.ts. Leave 0593 a documented POST response, disabled state, retry and status contract.

Require an explicit matching Origin, actionsEnabled and JSON. Enforce 8192 bytes while streaming before parse, strict {requestId,question}, canonical lowercase UUID v4 and trimmed one-line 1–500 Unicode code points without controls. Use 403, 415, 413 and 400 respectively. Check configured path safety before writes. Reject symlink or unsafe interpolated paths, including shell substitutions, quotes, backslashes and line breaks. Support spaces. Exclusively mkdir board-{requestId} under the managed root. Never follow or adopt a preexisting directory. Matching valid reservation and text returns 200 with existing summary. Different text or incomplete reservation returns 409, with retryable busy only during initialization.

Atomically rename same-directory temporary request.json containing requestId, question, createdAt UTC, mode live and launchState reserving. Write question.md as one H1. Only the creator calls createSpurWorkflowLauncher with workflow kk-storm-research and string vars work_dir=<attempt>/output, input_file=<attempt>/question.md, topic empty, maxResults "8". No browser fixture controls. Persist launchState accepted with nonempty runId before 202. Confirmed pre-dispatch failure records failed. Timeout, throw after dispatch, lost persistence or empty ID yields unknown. Stale reserving reads as unknown. Return only safe codes and preserve the reservation.

Reuse reader.ts:261–315 project and run matching through a narrow helper accepting the extra literal kk-storm-research. Preserve capture consumers and WORKFLOW_NAMES. Require exact canonical project, run.id and workflowName. Never forward caller credentials off origin. Resolve statuses before filtering with bounded concurrency. Map pending/queued to queued, running to running, failed to failed and done to complete only with a readable report, otherwise incomplete. Other or mismatched replies yield unknown. Omit unavailable stage data. Never infer success from files alone.

Complexity is complex because exclusive reservations, async acknowledgement and project-scoped status must agree after crashes. No other worktree or wip task was present at refinement.

### Plan

- [ ] 1. R1–R3. Recheck 0591 and add failing real handler requests to apps/cli/tests/board-research.test.ts with temporary works roots, a counting launcher and controlled Board HTTP responses.
- [ ] 2. R1–R2. Implement guarded reservation, file-mode launch and atomic acknowledgement. Verify concurrent collisions, new-key reruns, malformed bodies, disabled actions, quote and Unicode preservation, and zero side effects for rejected input.
- [ ] 3. R3. Recreate the handler after launch. Exercise wrong project, wrong workflow, missing ID, interrupted write, failure, retry and success without report. Document POST and status mapping in docs/04_DESIGN.md and sync the T3 inventory.
- [ ] 4. R1–R3. Run bun test apps/cli/tests/board-research.test.ts and the existing reader regression tests. Retain launch counts, sanitized responses and first-report digest. Pass the installed workflow proof to 0593.

### Solution

| File | Change |
| --- | --- |
| `apps/cli/src/board/research.ts` | Added `POST /api/research/requests` with explicit matching `Origin`, `actionsEnabled`, `application/json`, streaming 8 KiB cap, strict `{requestId, question}` validation (canonical lowercase UUID v4, 1–500 code points, no control chars), unsafe path rejection (allows spaces), exclusive `mkdir board-<uuid>/`, atomic `request.json` and H1 `question.md` writes, single `kk-storm-research` file-mode launch, atomic `accepted`/`unknown` acknowledgement, `202`/`200`/`409` replay semantics, `mapSpurRunStatus`, and bounded-concurrency status resolution before filtering. |
| `apps/cli/src/board/reader.ts` | Widened internal `authorizeRun` workflow parameter to `WorkflowName \| typeof RESEARCH_WORKFLOW_NAME` (preserving `WORKFLOW_NAMES` and manifest routes), wired `researchLauncher` (default `createSpurWorkflowLauncher()`), `researchActionsEnabled` test seam, and `resolveBoardStatus` using exact project/run/workflow verification. |
| `apps/cli/tests/board-research.test.ts` | Added 3 integration tests covering pre-dispatch refusals (403/415/413/400) with zero launches, concurrent/mismatch/new-key replay semantics with Unicode/quotes and preserved first-report digest, empty-runId `unknown`, status recovery after handler recreation, wrong project/workflow rejection, and post-resolution `status` filtering. |
| `apps/cli/tests/board/research.test.ts` | Updated method-refusal assertion from `POST` to `PUT` now that `POST /api/research/requests` is supported. |
| `docs/04_DESIGN.md` | Documented `POST /api/research/requests` and the Spur status mapping. |

Plan items 1–4 verified via `bun test --no-coverage apps/cli/tests/board-research.test.ts apps/cli/tests/board/research.test.ts` and `bun run lint`.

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
| — | `apps/cli/src/board/research.ts` | No P1–P4 findings. Exclusive `mkdir`, atomic temp+rename, streaming 8 KiB cap, canonical UUID v4, Unicode code-point check, and bounded-concurrency status join all verified. | Task 0593 should exercise real file-mode launch and gateway prefix routing in Chromium. |

### References

- Feature: G51

### History

- 2026-12-31T07:46:24.470Z todo → wip (system)
- 2026-12-31T07:47:05.015Z wip → testing (system)
- 2026-12-31T07:47:05.685Z testing → done (system)

