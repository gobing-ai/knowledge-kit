---
schema_version: 1
name: Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:06.321Z
updated_at: "2026-11-28T08:45:16.004Z"
feature_id: G211

---

## 0460. Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key

### Background

Captured from the creation title: "Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key".

### Requirements

- [ ] R1. Update `buildItcPublishPlan` (`apps/cli/src/itc-plan.ts:317-338`) to allow multiple targets sharing the same `plugin` when their `profile` values differ, while still collapsing exact `(plugin, profile)` duplicates.
- [ ] R2. Assign deterministic unique target keys: keep the bare plugin name (`<plugin>`) when a plugin appears once in the plan (preserving G15 R7 / single-profile backward compatibility), and use `<plugin>.<profile>` when a plugin appears with multiple profiles.
- [ ] R3. Update `prepareTargetPayloads`, `itcSendTargets`, `itcReconcileReceipts`, and report/board readers (`apps/cli/src/itc-publish.ts`, `apps/cli/src/board/itc.ts`) to key isolated payload files (`4-publish/content.<key>.json`), `SendRow.key`, receipts (`4-publish/receipts/<key>.json`), and fan-out aggregates (`4-publish/fanout-result.<key>.json`) by `target.target` (the unique target key) instead of bare `target.plugin`.

### Acceptance Criteria

- [ ] AC1 — R1 — Plan accepts multiple distinct profiles for the same plugin (req: R1, R2)
- [ ] AC2 — R2 — Single-profile plans preserve backward-compatible plugin keys (req: R2)
- [ ] AC3 — R3 — Isolated payloads, receipts, and aggregates never collide across profiles (req: R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

In `apps/cli/src/itc-plan.ts`:
- Replace `pluginProfiles: Map<string, string>` (lines 317–338) with `seenPairs: Set<string>` keyed by `${t.plugin}\0${profileName}`. Exact `(plugin, profile)` duplicates collapse; distinct profiles for the same plugin are preserved.
- Count occurrences per `plugin` across `uniqueTargets`. For each entry, set `targetKey = pluginCount > 1 ? `${plugin}.${profileName}` : plugin`.
- Populate `ItcPlanTargetDetail.target = targetKey`, keeping `ItcPlanTargetDetail.plugin = targetReq.plugin` and `profile = profileName`.

In `apps/cli/src/itc-publish.ts`:
- In `prepareTargetPayloads` (line 297), write `content.${target.target}.json` instead of `content.${target.plugin}.json`.
- In `itcSendTargets` (lines 435–442), pass `key: target.target` and `payloadPath: join(workDir, target.payloadPath ?? `4-publish/content.${target.target}.json`)` into `SendRow[]` for `sendRows()` (`apps/cli/src/publish-core.ts` already keys receipts and fanout aggregates by `row.key`).
- In `itcReconcileReceipts` and `apps/cli/src/board/itc.ts`, look up receipts/aggregates by `target.target` (with fallback to `target.plugin` for legacy plans).

### Plan

- [ ] Write failing unit tests in `apps/cli/tests/itc-plan.test.ts` and `apps/cli/tests/itc-publish.test.ts` covering multi-profile planning, exact-duplicate collapsing, single-profile key preservation, and isolated per-key payloads/receipts.
- [ ] Update `apps/cli/src/itc-plan.ts` to allow distinct `(plugin, profile)` pairs and emit deterministic `target` keys (`<plugin>` vs `<plugin>.<profile>`).
- [ ] Update `apps/cli/src/itc-publish.ts` and `apps/cli/src/board/itc.ts` to key payloads, `SendRow.key`, receipts, and reconciliation by `target.target`.
- [ ] Run `bun run lint` and targeted `bun test` suites to verify green.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T08:45:16.004Z backlog → todo (system)

