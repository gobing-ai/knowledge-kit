---
schema_version: 1
name: First-party botReadbackImporter over kk bot plan and exec for real post metrics
status: todo
template: feature-impl
created_at: 2026-12-08T00:07:32.546Z
updated_at: "2026-12-08T00:15:54.537Z"
feature_id: G867
priority: P2
tags:
  - kk-desk
  - importers
  - bots
  - metrics
  - G867
estimate_hours: 6

dependencies: ["0519"]
---

## 0520. First-party botReadbackImporter over kk bot plan and exec for real post metrics

### Background

Implements R3 (first-party botReadbackImporter over kk bot plan / kk bot exec for real post metrics import on xhs, wechatmp, juejin, and x with cumulative-vs-additive handling) for feature G867. Current-tree premises: apps/cli/src/desk/importers/index.ts:65-90 currently stubs botReadbackImporter to return unavailable unless readPosts is injected and defaults platforms to ['xhs', 'wechat', 'x', 'medium']; packages/publish-harness/src/bot.ts:328-340,363 exports listBots() returning cached BotInventoryEntry rows; apps/cli/src/desk/learn.ts separates cumulative imported metrics from additive manual/CSV rows; existing importer tests live at apps/cli/tests/desk/importers.test.ts; docs/design/kk-desk-bot-readiness-readback.md §4 locks the no-shell ProcessExecutor seam and graceful degradation contract. Depends on task 0519 (Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API).

**Refine corrections (2026-12-07):**
- Corrected test path from `apps/cli/tests/desk-importers.test.ts` to the actual existing file `apps/cli/tests/desk/importers.test.ts`.
- Clarified `BotInventoryEntry` (`packages/publish-harness/src/bot.ts:328-340`): `listBots()` reports `state: 'cached'` (profile presence + `metadataError`), so `probe()` checks profile existence/validity from `listBots()` and treats auth failures returned by `kk bot exec` as graceful `unavailable` degradation.

### Requirements

- [ ] R1. Update default platforms in apps/cli/src/desk/importers/index.ts:71,120 from 'wechat' to canonical 'wechatmp' (supporting xhs, wechatmp, juejin, x) and wire botReadbackImporter to probe bot profile readiness via listBots() (or injectable probe seam) returning { available: false, reason } when missing or logged out.
- [ ] R2. Implement real first-party readback in botReadbackImporter invoking kk bot plan / kk bot exec through an injectable no-shell ProcessExecutor seam (argv only, never shell interpolation), parsing output through ImportedPostSchema.
- [ ] R3. Preserve (platform, external_id) upsert dedupe and source='bot-readback' cumulative-vs-additive metric separation in learn.ts, and add unit tests with a fake ProcessExecutor covering xhs, wechatmp, juejin, x, missing/logged-out bot degradation, and non-double-counted totals.

### Acceptance Criteria

- [ ] AC1 — First-party botReadbackImporter over kk bot plan and exec for real metrics

```gherkin
Scenario: R3 First-party botReadbackImporter over kk bot plan and exec for real metrics
  Given a connected account on xhs, wechatmp, juejin, or x with a ready kk bot profile
  When botReadbackImporter probes and fetches posts via kk bot plan and kk bot exec behind an injectable no-shell executor seam
  Then imported posts are validated by ImportedPostSchema, deduplicated by (platform, external_id), and aggregated with cumulative-vs-additive separation in learn.ts
  And a missing or unauthenticated bot profile degrades cleanly to unavailable with an actionable reason
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Replace the stub first-party readback adapter with real kk bot plan/exec metrics harvesting so Insights reflects live published performance with zero paid third-party dependencies.
WHERE: apps/cli/src/desk/importers/index.ts, apps/cli/src/desk/learn.ts (verify/preserve), apps/cli/src/commands/desk.ts / apps/cli/src/board/desk.ts wiring, apps/cli/tests/desk-importers.test.ts.
Contracts: no-shell argv ProcessExecutor only; probe() never throws on absent/logged-out bot; stdout validated by ImportedPostSchema; re-importing identical (platform, external_id) updates cumulative counters in place without double-counting manual/CSV metrics.
Authority: ADR-037/038, ADR-069, docs/design/kk-desk-bot-readiness-readback.md §4.

### Plan

1. Write failing tests in apps/cli/tests/desk-importers.test.ts covering fake ProcessExecutor readback for xhs, wechatmp, juejin, x, missing/unauthenticated bot probe degradation, and cumulative-vs-additive learn.ts totals.
2. Implement kk bot plan/exec readback and listBots() readiness probe in apps/cli/src/desk/importers/index.ts and wire it into CLI/Board handler defaults.
3. Run focused importer tests and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
