---
schema_version: 1
name: Wire live Board desk runners, image-gen executor, cover rendering, and payload parity
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.012Z
updated_at: "2026-12-07T20:53:55.123Z"
feature_id: G865
priority: P1
tags:
  - desk
  - board
  - image-gen
estimate_hours: 5

---

## 0511. Wire live Board desk runners, image-gen executor, cover rendering, and payload parity

### Background

Implements R1 (Live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity). Today `apps/cli/src/board/reader.ts:775-783` omits `runners`, `publishLauncher`, and `accountImporter` (causing `503 desk.runner.unavailable`), `apps/cli/src/desk/agent.ts:131,158` invokes nonexistent skill `kk:image-gen`, `produce.ts:249-265` skips `plan.cover` and strips image `prompt`, `revise.ts:156-170` overwrites `cover.cover`, `learn.ts:229-237` drops `source`, `board/desk.ts:306-467` omits magic-byte checks and `articles/` serving, and `apps/board/src/desk/{client.ts,view.ts}` has payload/field drift.

Rubric: E3 D2 L2 C1 R1 = 9 -> decompose (fixes all live Board 503s and runner/UI contract mismatches).

### Requirements

- [ ] R1. Wire real `runners` (`spurAgentRunner` + `kk executor run image-gen`), `publishLauncher` (`launchWorkflow()`), and `accountImporter` into `createDeskBoardHandler` in `apps/cli/src/board/reader.ts:775-783`.
- [ ] R2. Replace `spur agent run kk:image-gen` in `apps/cli/src/desk/agent.ts:131,158` with `kk executor run image-gen`, render `plan.cover` in `apps/cli/src/desk/produce.ts:249-265` while retaining `prompt` in `coverJson`, and preserve `cover.cover` prompt in `apps/cli/src/desk/revise.ts:156-170`.
- [ ] R3. Preserve metric `source` in `apps/cli/src/desk/learn.ts:229-237`; add upload magic-byte verification, sanitized upload return `path`, and `articles/` file serving in `apps/cli/src/board/desk.ts:306-467`.
- [ ] R4. Fix UI client/view drift (`outputJson` vs `resultJson`, `updatedAt` vs `lastSyncedAt`, `'archived'` stage support, cumulative vs additive metric aggregation, and `createdAt`-based streak) in `apps/board/src/desk/{client.ts,view.ts}`.

### Acceptance Criteria

- [ ] AC1 — Live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Inject the production `spurAgentRunner` + `kk executor run image-gen` + `launchWorkflow` + `accountImporter` dependencies in `reader.ts` while keeping injectable overrides for unit/E2E tests; fix the shared runner/storage/UI contract mismatches in place.
Rejected: Adding a separate Board-only HTTP runner proxy (duplicates CLI execution seams and diverges from `kk desk` behavior).
Invariants: `GET /api/desk/files/*` stays strictly `realpath`-jailed to `files/` and `articles/`; tests continue using deterministic fake runners.

### Plan

1. Replace `kk:image-gen` in `apps/cli/src/desk/agent.ts` with `kk executor run image-gen` and fix `produce.ts` (`plan.cover` + `prompt` retention) and `revise.ts` (`cover.cover` preservation).
2. Fix `learn.ts` metric `source` forwarding and `board/desk.ts` upload magic-byte/path sanitization + `articles/` serving.
3. Wire `runners`, `publishLauncher`, and `accountImporter` in `apps/cli/src/board/reader.ts`.
4. Fix `apps/board/src/desk/{client.ts,view.ts}` types/projections and add unit + handler tests covering all repaired contracts.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
