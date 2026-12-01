---
schema_version: 1
name: Capture wiki inputs with durable attempt history
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.608Z
updated_at: "2026-12-01T05:26:00.051Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

---

## 0475. Capture wiki inputs with durable attempt history

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R6 — Inputs and attempts have a durable inspectable history.

Current-tree premises: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Round trip OKF knowledge through explicit wiki adapters.

### Requirements

- [ ] R1. Capture URL/text durably before receipt and distinguish input, snapshot, attempt, operation and page revision identities.
- [ ] R2. Rebuild status and human-readable history after restart; unchanged input is visible without duplicate successful application.
- [ ] R3. Record errors/retry and changed source revisions with affected page hashes while keeping private source bodies out of the journal.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Inputs and attempts have a durable inspectable history

```gherkin
Scenario: AC1 — Inputs and attempts have a durable inspectable history (req: R1; R2; R3)
Given a vault receiving a new source, an unchanged duplicate and a changed source revision
    When capture, processing, failure and retry events are recorded and the process restarts
    Then the input ledger distinguishes input identity, snapshot identity, attempt identity and affected page revisions
    And status and the human readable log can be rebuilt from durable events without duplicate successful application
```

Verification: use the task-owned E2E fixture and retain journal-replay.json and CLI capture/input/history transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:59.733Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0471, 0472, 0474 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: A locked vault-local events.jsonl plus immutable input payloads provides source/attempt history, status reduction and content/log.md projection. Persist payload before received; snapshotId appears only after normalization. Existing mutations append events through the shared apply seam.

Owned files and callers: packages/kk-wiki/src new journal/input helpers; apps/cli/src/wiki capture/history; commands/wiki.ts; existing mutation callers; tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Round trip OKF knowledge through explicit wiki adapters; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 6h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: journal-replay.json and CLI capture/input/history transcript.

Frozen handoff: upstream WBS 0471, 0472, 0474 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save journal-replay.json and CLI capture/input/history transcript.
4. Update owning surface documentation and run focused checks, then required lint/test/build and Spur gates; record actual results without suppressions.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127
- Upstream: 0471, 0472, 0474
- Repeated artifact root: .spur/run/0475-… (driver evidence); product durability follows the vault-local design.

### History
