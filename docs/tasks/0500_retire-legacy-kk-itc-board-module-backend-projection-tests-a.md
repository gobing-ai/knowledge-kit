---
schema_version: 1
name: Retire legacy kk-itc Board module, backend projection, tests, and cutover docs
status: todo
template: feature-impl
created_at: 2026-12-06T18:19:59.915Z
updated_at: "2026-12-06T18:21:12.219Z"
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

Implements R3 (clean removal of legacy kk-itc Board UI, backend projection, manifest, and config/build registrations), R4 (preservation of shared kk-publish.yaml and skills), and R5 (updated Board packaging/installed tests and same-commit ADR-069/design/features docs sync) for feature G861. Current-tree premises: .spur/config.yaml:21-57 registers kk-itc; scripts/build-board.ts:39-68 builds BOARD_ENTRIES including itc; apps/board/src/itc/index.tsx:1 and apps/cli/src/board/itc.ts:1 own the legacy module; apps/cli/src/board/manifest.ts:625-712 declares ITC_ARTIFACTS; scripts/tests/board-package.test.ts:1 and apps/board/tests/installed-board.test.ts:1 test packaged Board modules.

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
WHERE: remove apps/board/src/itc/* and apps/cli/src/board/itc.ts; edit .spur/config.yaml, scripts/build-board.ts, apps/cli/src/board/{reader.ts,manifest.ts}, apps/board/src/contracts.ts, scripts/tests/board-package.test.ts, apps/board/tests/installed-board.test.ts, docs/00_ADR.md, docs/04_DESIGN.md, docs/05_FEATURES.md.
Contracts: bun scripts/build-board.ts emits exactly collect, daily-voice, desk, wiki plus api.js with zero itc artifacts; kk-publish.yaml and plugins/kk/skills/* are untouched; full bun run gate exits 0.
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
