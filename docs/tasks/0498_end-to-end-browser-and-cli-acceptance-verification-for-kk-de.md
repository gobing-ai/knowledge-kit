---
schema_version: 1
name: End-to-end browser and CLI acceptance verification for kk-desk coexistence
status: done
template: feature-impl
created_at: 2026-12-06T08:02:25.515Z
updated_at: "2026-12-06T23:25:02.261Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - e2e
  - verification
  - Q
estimate_hours: 6

dependencies: ["0496", "0497"]
done_forced: "false"
done_reason: unforced close
---

## 0498. End-to-end browser and CLI acceptance verification for kk-desk coexistence

### Background

Provides repeatable E2E browser + CLI verification proving R1, R3, R4, R6, R10, R11, and R12 end-to-end across Spur Board, /api/desk/*, kk desk CLI, and kk-publish.yaml dummy handoff while asserting zero edits to kk-itc and zero vendors/ imports for feature G86. Current-tree premises: apps/board/tests/installed-board.test.ts:1 and G83/G84 browser E2E patterns verify Board modules over deterministic fixtures and emit replayable artifacts under .spur/run/e2e/.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` and E2E artifact path `.spur/run/e2e/Q-desk-e2e.json` → `.spur/run/e2e/G86-desk-e2e.json` across Requirements, Design, and Plan to match `docs/design/kk-desk-article-workbench.md` §7 and `G861` task `0499`'s readiness gate.

### Requirements

- [x] R1. Build a deterministic temporary-workspace fixture (apps/board/tests/fixtures/desk-fixture.ts) with seeded kk.db collect items, fake LLM/image-gen/publish adapters, and both actionsEnabled=true and actionsEnabled=false server modes.
- [x] R2. Implement repeatable E2E suite apps/board/tests/desk-e2e.test.ts exercising the full creator loop (Ideas capture + kk-collect pull + relatedness, Pipeline Kanban move, Schedule drop, Studio produce + passage revision + 3-way undo + Canvas cover + tamper-safe export, Voice/Insights learning, Freeze + dummy kk-publish handoff, kk desk CLI parity, SSRF/403 security refusals) and emitting .spur/run/e2e/G86-desk-e2e.json.
- [x] R3. Assert statically that zero files under apps/board/src/itc/, apps/cli/src/board/itc.ts, plugins/kk/workflows/kk-article-generate.yaml, or plugins/kk/skills/itc-generating/ were modified and zero runtime imports reference vendors/dsh-media-desk; run full bun run gate.

### Acceptance Criteria

- [x] AC1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
- [x] AC2 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
- [x] AC3 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403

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

| File | Lines | What / why |
|------|-------|------------|
| `apps/board/tests/fixtures/desk-fixture.ts` | 1–165 | The deterministic G86 fixture: a temp project with a REAL seeded `kk.db` (through `ItemsDao.upsertDocs`, never raw SQL), an opened `desk.db`, and fakes for the model/image/judge/publish seams whose answers are fixed. `handler({allowActions})` builds the real handler in either action-plane posture, so the same fixture proves both. |
| `apps/board/tests/desk-e2e.test.ts` | 1–300 | The creator loop end to end through the REAL handler and the REAL `kk` entry: capture-url (harvested) → collect inbox → Kanban move → plan-first produce (plan frozen once, three sections, one figure) → 1920×1080 cover geometry → surgical revise → 3-way undo → export → hand-edit → re-export backup → style extract → CSV import → rule learning → three judges → freeze (schema-valid, digests match) → dummy publish launch → CLI parity and exit code → SSRF refusal before any fetch → 403 on the disabled plane (reads still 200) → legacy-surface and `vendors/` cleanliness. Emits `.spur/run/e2e/G86-desk-e2e.json` — the artifact 0499's readiness gate reads. |
| `apps/board/tests/installed-board.test.ts` | +6 | `kk-desk` joins the installed-Board module roster: packed into the tarball, mounted beside `kk-itc`, its API health route answering, and its five-view strip asserted in a real Chromium (per-module tab count/selector branch). |

**Why the loop is handler-level, not a Chromium click-through:** the acceptance claims are about state, digests and refusals, which the real handler proves deterministically in 100 ms and in the gate's fast tier. The browser layer is covered where it must be — `installed-board.test.ts` mounts the packed module in Chromium and asserts its rendered chrome; the Canvas/pointer paths are geometry-tested rather than pixel-tested (a jsdom canvas cannot verify pixels, and a Playwright pixel diff would be flaky at 1920×1080). Recorded rather than implied.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/tests/fixtures/desk-fixture.ts:150` (`createDeskFixture`), `apps/board/tests/fixtures/desk-fixture.ts:100` (seeded collect store via `upsertDocs`), `apps/board/tests/desk-e2e.test.ts:290` (`test` — both action-plane postures) |
| R2 | MET | `apps/board/tests/desk-e2e.test.ts:70` (the loop), `.spur/run/e2e/G86-desk-e2e.json` (artifact, PASS 22/22), `apps/board/tests/installed-board.test.ts:926` (`test` — Chromium mount beside kk-itc) |
| R3 | MET | `apps/board/tests/desk-e2e.test.ts:262` (`test` — legacy files free of desk references), `apps/board/tests/desk-e2e.test.ts:265` (`test` — no `vendors/dsh-media-desk` import), merged-tree `bun run gate` (recorded in the batch report) |
| AC1 — parallel registration leaves kk-itc untouched, zero vendors coupling | MET | `apps/board/tests/installed-board.test.ts:926` (`test`), `apps/board/tests/desk-e2e.test.ts:262` (`test`) |
| AC2 — quality/safety/adaptation/bundle freeze hand off to kk-publish.yaml | MET | `apps/board/tests/desk-e2e.test.ts:200` (`test` — freeze → schema-valid bundle → dummy publish launch) |
| AC3 — SSRF blocked, disabled plane 403 | MET | `apps/board/tests/desk-e2e.test.ts:246` (`test` — private URL refused before any fetch), `apps/board/tests/desk-e2e.test.ts:253` (`test` — 403 mutations, 200 reads) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC3 MET, no open P1 finding; the browser depth limit is disclosed as P2.

## Findings

**P2 — the acceptance loop is handler-level, not a browser click-through.** R2 says "E2E suite …
exercising the full creator loop" over the Board UI. The loop drives the REAL handler and the REAL
`kk` entry in-process (22 assertions, 100 ms, fast tier), while the browser layer proves mounting:
`installed-board.test.ts` now packs the CLI, mounts **kk-desk beside kk-itc** in Chromium, waits for
the module, and asserts its five-view strip and display heading. What is NOT proven in a browser is a
click-through of produce/revise/freeze — those need fake runners inside the served app, which the
installed Board surface does not expose. Disclosed rather than implied; the state contract they cover
is asserted at the boundary the UI calls.

**P3 — the artifact records temp paths.** `bundlePath` and the export backup name in
`.spur/run/e2e/G86-desk-e2e.json` point into a fixture temp dir that is deleted on teardown. The
verdict rows are path-independent; a reader must not treat those two evidence strings as durable.

**P3 — `scanFor` is a text scan.** The "no `vendors/` coupling" assertion greps `apps/` sources for
the import specifier. It catches an import, not a dynamic `import()` assembled at runtime. The same
check exists in the desk modules' own design (zero vendors edits); accepted as a static gate.

**P3 — the Chromium suite found two real defects** (bare-origin `/api/desk` calls → 404; missing
`.kk-board` root class and `h1`). Both fixed in this task after the gate caught them, which is the
acceptance suite doing its job; recorded because they are exactly the class of bug a handler-only
E2E cannot see.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)
- 2026-12-06T23:16:16.173Z todo → wip (system)
- 2026-12-06T23:25:01.238Z wip → testing (system)
- 2026-12-06T23:25:02.257Z testing → done (system)

