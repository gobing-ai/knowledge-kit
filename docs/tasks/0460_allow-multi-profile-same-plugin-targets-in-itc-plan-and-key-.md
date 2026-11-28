---
schema_version: 1
name: Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:06.321Z
updated_at: "2026-11-28T20:11:02.111Z"
feature_id: G211

priority: P2
estimate_hours: 6
---

## 0460. Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key

### Background

G211 needs distinct ITC target identities before an article run can adapt three Surfdash locales from one preset. The same native planner drives `kk article generate-bundle --stage variants` (`apps/cli/src/commands/content-generate-article.ts:384`). Task 0321 shipped the matrix's explicit `id` / operation-derived `targetId` and shared `sendRows` contract. ITC can use that key convention with its existing `ItcPlanTargetDetail.target` field.

**Refine corrections (2026-11-28)**

- The original design fixed only `buildItcPublishPlan`. `normalizeTargetList` rejects distinct profiles earlier across explicit and preset routes (`itc-plan.ts:135–250`). Handle both boundaries and resolve omitted profiles before final deduplication.
- The initial artifact inventory omitted `itcReportSummary` and treated the Board as a key substitution. The report compares `plugin` values, and the Board reads legacy variant/agent result paths. Project receipt-backed rows for native plans and retain the historical readers for historical plans.
- `sendRows` already keys paths by `row.key`. The ITC caller owns key selection and must record `receiptExtras.target`; 0462 covers the real dispatch and retry integration.

### Requirements

- [ ] R1. Accept multiple profiles of one plugin from explicit target strings, target arrays, and presets. Preserve first-seen order and collapse equal resolved (plugin, profile) pairs, including omitted versus explicit default.
- [ ] R2. Use the plugin key for a plugin requested with one distinct resolved profile and `<plugin>.<profile>` for each profile when multiple are requested. Preserve key stability when cover eligibility skips a sibling, and reject artifact-key collisions before producing a dispatchable plan.
- [ ] R3. Carry the key through isolated payloads, send receipts and aggregates, reconciliation, the report's exact target audit, and the Board's native result projection. Preserve historical single-profile paths and historical Board result readers.

**Scope.** Native ITC planning, persistence and readers. 0461 owns Surfdash locale behavior, and 0462 owns the integrated preset and dispatch proof. The matrix identity algorithm, legacy group dispatch, and shared retry policy retain their existing contracts.

### Acceptance Criteria

- [ ] AC1 — R1 — Plan accepts multiple distinct profiles for the same plugin (req: R1, R2)
- [ ] AC2 — R2 — Single-profile plans preserve backward-compatible plugin keys (req: R2)
- [ ] AC3 — R3 — Isolated payloads, receipts, and aggregates never collide across profiles (req: R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T20:11:00.181Z

- **Closed — identity.** A key is frozen by the requested set of resolved profiles, including rows skipped at cover validation. Historical single-profile receipts remain readable with their plugin key.
- **Closed — legacy adapters.** The native ITC stages use detailed target rows. Historical group/agent results continue to use their recorded plan shape and filenames.

### Design

**Target identity.** In `apps/cli/src/itc-plan.ts`, normalize exact raw pairs without resolving omitted profiles. In `buildItcPublishPlan`, resolve and validate against the discovered publishing manifest, deduplicate resolved pairs and count distinct profiles per plugin before cover filtering. Preserve request order. Set `ItcPlanTargetDetail.target` to the bare plugin or dotted key, and keep `plugin` for registry lookup/probes and `profile` for the binding. Emit key-specific diagnostics for row-level skips. Preserve the existing `fanout` / `browser` compatibility group shapes and plugin selectors. Native dispatch uses `targets`.

**Artifact namespace.** Check that a generated key is a single file-name component and that keys do not collide, including case-folded comparisons on macOS. Reserve `content.json`, the planned variant file names, and the normal/retry aggregate names within the plan. Use the existing key field without an additional identifier or a new artifact directory. Reject an ambiguous plan with a diagnostic naming the key and competing artifact.

**Writers and readers.** In `apps/cli/src/itc-publish.ts`, select the base variant as today, clear the current mode-key union, then apply the selected profile's own binding. Use `target.target ?? target.plugin` for the effective key of a persisted plan row. Use it for `content.<key>.json`, the implicit payload path, `SendRow.key`, `receiptExtras.target`, and reconciliation receipt lookup. Retain `SendRow.plugin` as the dispatch selector and keep per-plugin probes. Materialization can precede adaptation. At send time, refuse a dotted row with a missing `adapt:true` variant before dispatching any row so that an incomplete new multi-profile run cannot deliver source text under another locale. Keep the old fallback behavior for bare-key rows. Check only the exact effective key for a keyed row. A bare sibling receipt cannot evidence a dotted row. In `itcReportSummary`, use `receipt.target ?? receipt.plugin` for observed/stale rows, require the receipt basename to agree with that identity, and keep the plan-digest check. The SEO reader intentionally groups URLs by plugin metadata and already enumerates receipt files.

**Board.** In `apps/cli/src/board/itc.ts`, derive one receipt artifact spec per native `plan.targets` row from `4-publish/receipts/<key>.json`, using the existing containment reader and receipt identity checks. Project the effective key as the display target, `status === 'succeeded'` as success, and the existing URL sanitizer. Use the native send producer where present and preserve available evidence after reattempts. Keep the variant/agent result paths when target details are absent on historical plans. Add no workflow.

Document the persisted ITC target-key contract in `docs/04_DESIGN.md` with this change. 0462 adds the preset example.

**Handoff.** 0321 is complete and supplies the shared send seam. 0462 consumes the row key, the profile-specific payload and evidence paths. 0461 supplies the profile manifests independently.

### Plan

- [ ] R1/R2 — Update the former conflict assertions in `apps/cli/tests/itc-presets.test.ts` and `apps/cli/tests/itc-plan.test.ts` first. Cover explicit string, array and preset resolution, resolved defaults, same-plugin key stability after cover skip, compatibility keys and a colliding artifact candidate. Implement normalization and key assignment.
- [ ] R3 — Extend `apps/cli/tests/itc-publish.test.ts` and `apps/cli/tests/board/itc.test.ts` with receipt identity, missing sibling, missing adapted variant before dispatch, report audit and historical fallback cases. Implement artifact writers, reconciliation and Board projection.
- [ ] R1–R3 — Run the focused suites and `bun run lint`. 0462 verifies the stage chain with actual fan-out, isolated payloads and a bounded retry.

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

