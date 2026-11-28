---
schema_version: 1
name: Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:08.023Z
updated_at: "2026-11-28T08:46:17.290Z"
feature_id: G211

dependencies: ["0460", "0461"]
---

## 0462. Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs

### Background

Captured from the creation title: "Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs".

### Requirements

- [ ] R1. Verify and thread profile context through `publish-core.ts` / `fanout.ts` (`apps/cli/src/fanout.ts`, `apps/cli/src/publish-core.ts`) so same-plugin multi-profile rows dispatch independently with their isolated payloads and profile metadata without breaking existing `--target <plugin>` callers.
- [ ] R2. Add an E2E test exercising `itc-materialize-plan` → `itc-send-targets` → `itc-reconcile-receipts` and single-profile `--retry` across `surfdash-pub` (`article-zh`, `article-ja`, `article-en`) in one run using a fake transport, proving independent dispatch, distinct locale files/receipts, and non-resending of already-published sibling profiles.
- [ ] R3. Update `docs/04_DESIGN.md` (same commit, T3) to document multi-profile target keys (`<plugin>.<profile>`) and `surfdash-pub` per-locale profiles (`article-zh`/`article-ja`/`article-en`) + `metadata.locale` resolution.

### Acceptance Criteria

- [ ] AC1 — R5 — Multi-profile fan-out dispatches each profile independently and reconciles all receipts (req: R1, R2, R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Verify `apps/cli/src/publish-core.ts` (`sendRows`) and `apps/cli/src/fanout.ts` when multiple `SendRow` entries share the same `plugin` with distinct `key` and `profile` values:
- Each row invokes `fan-out` with its own isolated `payloadPath` (`content.<key>.json`) and writes `fanout-result.<key>.json` and `receipts/<key>.json`.
- If direct `kk executor fan-out` profile passing is needed, support optional profile metadata without changing the existing `--target <plugin>` contract.
- Add `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts` verifying full plan → materialize → send → reconcile → single-profile retry across `surfdash-pub` `article-zh`/`article-ja`/`article-en`.
- Update `docs/04_DESIGN.md` with the target-key rule and `surfdash-pub` locale profiles.

### Plan

- [ ] Audit `apps/cli/src/publish-core.ts` and `apps/cli/src/fanout.ts` for any remaining bare-plugin assumptions during multi-profile dispatch and `--retry`.
- [ ] Write `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts` covering full multi-profile `surfdash-pub` dispatch (`zh`/`ja`/`en`) and partial-failure single-profile retry.
- [ ] Sync `docs/04_DESIGN.md` and run `bun run lint` + `bun run test`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T08:45:34.443Z backlog → todo (system)

