---
schema_version: 1
name: Integrate snapshot extraction and ref targeting into kk bot plan and replay
status: todo
template: feature-impl
created_at: 2026-11-30T08:44:58.954Z
updated_at: "2026-11-30T08:46:02.736Z"
feature_id: A25
priority: P2
tags:
  - kk-bot
  - publish-harness
  - bot-collection
  - bot-replay
estimate_hours: 5

dependencies: ["0467"]
---

## 0468. Integrate snapshot extraction and ref targeting into kk bot plan and replay

### Background

Feature A25 scenario R4.1. Connects `@gobing-ai/publish-harness/bot-snapshot` to `kk bot plan` (`packages/publish-harness/src/bot-collection.ts`, `apps/cli/src/bot-plan.ts`) and `kk bot replay` (`packages/publish-harness/src/bot-replay.ts`), updating `docs/04_DESIGN.md` in the same commit.

### Requirements

- [ ] R4.1. Extend `BotCollectionStep` (`packages/publish-harness/src/bot-collection.ts`) and `decodeBotPlan` (`apps/cli/src/bot-plan.ts`) to support `extract.format: 'snapshot'` (`BotCollectionArtifact.kind: 'snapshot'`) and mutually exclusive `selector` vs `ref` targeting on `click` and `wait` steps using a per-run `PageRefRegistry`.
- [ ] R4.2. Extend `replayBot()` (`packages/publish-harness/src/bot-replay.ts`) to support optional `ref` and iframe-aware resolution via `bot-snapshot.ts`.
- [ ] R4.3. Update `docs/04_DESIGN.md` §1.12/§1.13 in the same commit as the plan/replay schema widening (T3).

### Acceptance Criteria

- [ ] AC1 — R4.1: Extract snapshots and act on element refs in kk bot plan and replay

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: `bot-collection.ts` instantiates one `PageRefRegistry` per `runBotCollection()` call, populates it on `extract` (`format: 'snapshot'`), and resolves `click`/`wait` `ref` targets via `resolveSnapshotRef()`; providing both `selector` and `ref` (or neither) fails plan validation with `BotError('usage')`. Rejected alternative: adding a separate top-level `kk bot snapshot` verb (keeps `kk bot plan` as the single composable execution surface). Invariants: existing CSS-selector plans and transcripts remain 100% backward compatible.

### Plan

1. Widen `BotCollectionStep`, `BotCollectionArtifact`, and validation in `packages/publish-harness/src/bot-collection.ts` and `apps/cli/src/bot-plan.ts`.
2. Wire `PageRefRegistry` and `resolveSnapshotRef()` into `runBotCollection()` and `replayBot()` (`packages/publish-harness/src/bot-replay.ts`).
3. Update `docs/04_DESIGN.md` §1.12/§1.13 and extend `bot-collection.test.ts`, `bot-replay.test.ts`, and `apps/cli/tests/bot-plan.test.ts`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
