---
schema_version: 1
name: End-to-end browser and CLI acceptance verification for kk-desk coexistence
status: todo
template: feature-impl
created_at: 2026-12-06T08:02:25.515Z
updated_at: "2026-12-06T19:33:01.279Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - e2e
  - verification
  - Q
estimate_hours: 6

dependencies: ["0496", "0497"]
---

## 0498. End-to-end browser and CLI acceptance verification for kk-desk coexistence

### Background

Provides repeatable E2E browser + CLI verification proving R1, R3, R4, R6, R10, R11, and R12 end-to-end across Spur Board, /api/desk/*, kk desk CLI, and kk-publish.yaml dummy handoff while asserting zero edits to kk-itc and zero vendors/ imports for feature G86. Current-tree premises: apps/board/tests/installed-board.test.ts:1 and G83/G84 browser E2E patterns verify Board modules over deterministic fixtures and emit replayable artifacts under .spur/run/e2e/.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` and E2E artifact path `.spur/run/e2e/Q-desk-e2e.json` → `.spur/run/e2e/G86-desk-e2e.json` across Requirements, Design, and Plan to match `docs/design/kk-desk-article-workbench.md` §7 and `G861` task `0499`'s readiness gate.

### Requirements

- [ ] R1. Build a deterministic temporary-workspace fixture (apps/board/tests/fixtures/desk-fixture.ts) with seeded kk.db collect items, fake LLM/image-gen/publish adapters, and both actionsEnabled=true and actionsEnabled=false server modes.
- [ ] R2. Implement repeatable E2E suite apps/board/tests/desk-e2e.test.ts exercising the full creator loop (Ideas capture + kk-collect pull + relatedness, Pipeline Kanban move, Schedule drop, Studio produce + passage revision + 3-way undo + Canvas cover + tamper-safe export, Voice/Insights learning, Freeze + dummy kk-publish handoff, kk desk CLI parity, SSRF/403 security refusals) and emitting .spur/run/e2e/G86-desk-e2e.json.
- [ ] R3. Assert statically that zero files under apps/board/src/itc/, apps/cli/src/board/itc.ts, plugins/kk/workflows/kk-article-generate.yaml, or plugins/kk/skills/itc-generating/ were modified and zero runtime imports reference vendors/dsh-media-desk; run full bun run gate.

### Acceptance Criteria

- [ ] AC1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
- [ ] AC2 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
- [ ] AC3 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403

```gherkin
Scenario: R1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
  Given the knowledge-kit workspace with existing kk-itc Board module, backend projection, and kk-article-generate workflow
  When the kk-desk Board module is built via bun scripts/build-board.ts and registered in .spur/config.yaml
  Then spur self serve mounts kk-desk alongside kk-itc at its own module route and /api/desk/* prefix
  And all legacy kk-itc files, routes, and workflows remain unmodified with zero runtime imports from vendors/

Scenario: R10 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
  Given a ready article in kk-desk configured with target publish channels
  When the operator runs quality and safety checks (taste-unslop, content-judge, content-safety) and freezes the article for publishing
  Then kk-desk executes kk:article-adapt and writes a schema-valid immutable 4-publish/bundle.json under <works_dir>/kk-desk/articles/<slug>/
  And invoking publish launches the shared kk-publish.yaml workflow over that bundle without duplicating channel transport code

Scenario: R12 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403
  Given a URL harvest request targeting localhost or a private IP range, or a /api/desk/* POST mutation when board.actions.enabled is false
  When the request reaches the kk-desk backend
  Then private or loopback URLs are rejected before any outbound fetch and disabled action-plane mutations fail closed with HTTP 403
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Produce a single replayable, high-confidence E2E proof that kk-desk works end-to-end as a drop-in parallel article workbench before Robin considers cutover from IT Content (G861).
WHERE: new apps/board/tests/fixtures/desk-fixture.ts, new apps/board/tests/desk-e2e.test.ts, emitted verification artifact .spur/run/e2e/G86-desk-e2e.json, status sync in docs/05_FEATURES.md.
Contracts: Fixture boots the built Board API + static module assets over an isolated temp config/works dir, runs browser/API + CLI assertions with zero external network calls or paid API spending, verifies SHA-256 export backup and 4-publish/bundle.json digest integrity, and writes structured pass/fail timings with `{ status: "PASS", ... }` to .spur/run/e2e/G86-desk-e2e.json.
Authority: ADR-069, docs/design/kk-desk-article-workbench.md §7. No production code changes unless E2E exposes a real defect.

### Plan

1. Create apps/board/tests/fixtures/desk-fixture.ts with deterministic collect DB, fake LLM/image/publish runners, and temp ADR-042 config/works roots.
2. Write apps/board/tests/desk-e2e.test.ts covering the complete article lifecycle, security refusals, CLI parity, coexistence check, and emitting .spur/run/e2e/G86-desk-e2e.json.
3. Run bun scripts/build-board.ts, bun scripts/bundle-plugins.ts, the E2E suite, and full bun run gate.
4. Update docs/05_FEATURES.md feature status entry for G86 and confirm clean git status.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)

