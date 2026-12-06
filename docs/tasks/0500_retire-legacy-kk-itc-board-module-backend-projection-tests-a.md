---
schema_version: 1
name: Retire legacy kk-itc Board module, backend projection, tests, and cutover docs
status: todo
template: feature-impl
created_at: 2026-12-06T18:19:59.915Z
updated_at: "2026-12-06T19:36:04.238Z"
feature_id: G861
priority: P1
tags:
  - kk-desk
  - kk-itc
  - cutover
  - board
  - G861
estimate_hours: 6

dependencies: ["0499"]
---

## 0500. Retire legacy kk-itc Board module, backend projection, tests, and cutover docs

### Background

Implements R3 (clean removal of legacy kk-itc Board UI, backend projection, manifest, and config/build registrations), R4 (preservation of shared kk-publish.yaml and skills), and R5 (updated Board packaging/installed tests and same-commit ADR-069/design/features docs sync) for feature G861. Current-tree premises: .spur/config.yaml:45 registers `apps/cli/dist/board/itc`; scripts/build-board.ts:49 builds `itc`; apps/board/src/itc/index.tsx:39 and apps/cli/src/board/itc.ts:347,423 own the legacy module; apps/cli/src/board/reader.ts:37,394,426-427, apps/cli/src/board/manifest.ts:21,27,32,79,110,625,711, apps/cli/src/commands/board.ts:63, and apps/board/src/contracts.ts:11 carry `kk-itc` Board wiring; Board tests referencing `kk-itc` live in scripts/tests/board-package.test.ts, apps/board/tests/installed-board.test.ts:46,327,1019,1201, apps/board/tests/itc/view.test.ts, apps/cli/tests/board/itc.test.ts, apps/cli/tests/board/manifest.test.ts, and apps/cli/tests/board/reader.test.ts:225.

**Refine corrections (2026-12-06):** Live caller audit surfaced `apps/cli/src/commands/board.ts:63` (`workflowFamily(workflow) === 'kk-itc'`) plus four Board test files (`apps/cli/tests/board/{itc,manifest,reader}.test.ts` and `apps/board/tests/itc/view.test.ts`) that must be removed/updated alongside `apps/board/src/itc/` and `apps/cli/src/board/itc.ts`. Confirmed non-Board legacy CLI/ledger callers (`apps/cli/src/itc-config.ts`, `apps/cli/src/itc-topic.ts`, `apps/cli/tests/ledger.test.ts`) stay untouched so `kk article` / `kk ledger` remain green.

### Requirements

- [ ] R1. Remove legacy kk-itc Board UI (apps/board/src/itc/), backend projection (apps/cli/src/board/itc.ts), ITC_ARTIFACTS and kk-itc workflow branch in apps/cli/src/board/manifest.ts and apps/cli/src/board/reader.ts, and kk-itc entries in scripts/build-board.ts and .spur/config.yaml.
- [ ] R2. Verify shared kk-publish.yaml and authoring/quality/publish skills (article-adapt, content-judge, content-safety, taste-unslop, image-authoring, xhs-images, publish) remain intact and pass a kk-desk freeze + dummy-publish check.
- [ ] R3. Update scripts/tests/board-package.test.ts and apps/board/tests/installed-board.test.ts for the 4 post-cutover modules (collect, daily-voice, desk, wiki), sync docs/00_ADR.md (ADR-069 cutover note), docs/04_DESIGN.md, and docs/05_FEATURES.md in the same commit, and pass bun scripts/build-board.ts + bun run gate.

### Acceptance Criteria

- [ ] AC1 — Legacy kk-itc Board UI, backend projection, manifest, and config registrations are cleanly removed
- [ ] AC2 — Shared kk-publish.yaml workflow and authoring or quality skills remain functional after kk-itc retirement
- [ ] AC3 — Board packaging tests, installed-board tests, and ADR-069 and design docs reflect the completed cutover

```gherkin
Scenario: R3 — Legacy kk-itc Board UI, backend projection, manifest, and config registrations are cleanly removed
  Given G86 readiness is verified and existing articles are migrated to kk-desk
  When kk-itc is retired from .spur/config.yaml, scripts/build-board.ts, apps/cli/src/board/reader.ts, apps/cli/src/board/manifest.ts, apps/board/src/itc/, and apps/cli/src/board/itc.ts
  Then bun scripts/build-board.ts builds collect, daily-voice, desk, and wiki with no itc bundle
  And spur self serve serves kk-desk as the sole article workbench module without broken kk-itc routes

Scenario: R4 — Shared kk-publish.yaml workflow and authoring or quality skills remain functional after kk-itc retirement
  Given the kk-itc Board module and backend projection have been removed
  When an operator freezes and dummy-publishes an article from kk-desk through kk-publish.yaml
  Then kk:article-adapt, kk:content-judge, kk:content-safety, kk:taste-unslop, kk:image-gen, and kk-publish.yaml execute without error

Scenario: R5 — Board packaging tests, installed-board tests, and ADR-069 and design docs reflect the completed cutover
  Given the kk-itc retirement changes are staged
  When scripts/tests/board-package.test.ts, apps/board/tests/installed-board.test.ts, and bun run gate execute
  Then all Board packaging and integration tests pass for the post-cutover module list
  And docs/00_ADR.md (ADR-069), docs/04_DESIGN.md, and docs/05_FEATURES.md record the completed cutover in the same commit
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Complete the operator-requested replacement of IT Content by removing the dead/drifted kk-itc Board code once G86 is proven and existing articles are migrated.
WHERE:
- Remove: `apps/board/src/itc/*`, `apps/board/tests/itc/view.test.ts`, `apps/cli/src/board/itc.ts`, `apps/cli/tests/board/itc.test.ts`.
- Edit (Board wiring): `.spur/config.yaml:45`, `scripts/build-board.ts:49`, `apps/cli/src/board/reader.ts:37,394,426-427`, `apps/cli/src/board/manifest.ts:21,27,32,79,110,625,711`, `apps/cli/src/commands/board.ts:63`, `apps/board/src/contracts.ts:11`.
- Edit (Board tests): `scripts/tests/board-package.test.ts`, `apps/board/tests/installed-board.test.ts:46,327,1019,1201`, `apps/cli/tests/board/manifest.test.ts`, `apps/cli/tests/board/reader.test.ts:225`.
- Edit (Docs, same commit T3/T4): `docs/00_ADR.md` (ADR-069 cutover note), `docs/04_DESIGN.md`, `docs/05_FEATURES.md`.
- Preserve untouched: `plugins/kk/workflows/kk-publish.yaml`, `plugins/kk/skills/*`, `apps/cli/src/itc-config.ts`, `apps/cli/src/itc-topic.ts`, `apps/cli/tests/ledger.test.ts`.
Contracts: `bun scripts/build-board.ts` emits exactly `collect`, `daily-voice`, `desk`, `wiki` plus `api.js` with zero `itc` artifacts; `kk-desk` freeze + dummy publish passes; full `bun run gate` exits 0.
Authority: ADR-035, ADR-053, ADR-069, docs/design/kk-desk-itc-cutover.md §3–§4.

### Plan

1. Confirm G86 readiness preflight passes (from task 1) and run a caller sweep for all references to apps/board/src/itc, board/itc, ITC_ARTIFACTS, and kk-itc.
2. Remove apps/board/src/itc/ and apps/cli/src/board/itc.ts and clean references in .spur/config.yaml, scripts/build-board.ts, reader.ts, manifest.ts, and contracts.ts.
3. Update scripts/tests/board-package.test.ts and apps/board/tests/installed-board.test.ts; rebuild Board via bun scripts/build-board.ts and verify kk-desk freeze + dummy publish.
4. Update docs/00_ADR.md, docs/04_DESIGN.md, and docs/05_FEATURES.md in the same commit and pass bun run gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
