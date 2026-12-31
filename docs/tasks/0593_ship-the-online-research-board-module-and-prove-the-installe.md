---
schema_version: 1
name: Ship the Online Research Board module and prove the installed journey
status: todo
template: feature-impl
created_at: 2026-12-31T05:12:47.547Z
updated_at: "2026-12-31T06:31:08.294Z"
feature_id: G51
priority: P2

dependencies: ["0592"]
estimate_hours: 7
complexity: complex
---

## 0593. Ship the Online Research Board module and prove the installed journey

### Background

scripts/build-board.ts:43 registers native entries. apps/board/tests/installed-board.test.ts:1 exercises the installed package in Chromium.

Implements: R7 — Open Online Research through the project gateway; R8 — Complete the research review journey offline

Rubric: G51 E16 D3 L3 C1 R2 = 25 (high risk). E7 D1 L2 C1 R1 = 12 for this deliverable.

**Refine corrections (2026-12-30)**

- The installed suite assumes four tabs for every non-Desk module and a workflow named after each such module. Give Research its own assertions and retain existing sibling checks.
- The installed harness starts standalone servers. Add a disposable gateway to actually exercise prefixed URLs.
- Fixture ingestion still invokes generation. Isolate both provider boundaries and derive the fixture label from output/topic.json.
- No bootstrap mutation verb was established. Register via the project bootstrap module list, separate from workflow and task corpus writes.

### Requirements

- [ ] R1. Serve Online Research alongside Collect and Media Desk through a nonempty project prefix. Keep module assets, list, detail, submission and polling under that prefix. Disabled actions must leave history readable.
- [ ] R2. In Chromium submit, reload mid-run, reopen by filter, inspect report and sources, repeat and retry a failure. Retain separate attempts and explicit fixture labels without external provider calls, active HTML or remote images.

### Acceptance Criteria

- [ ] AC1 — Open Online Research through the project gateway (req: R1)
- [ ] AC2 — Complete the research review journey offline (req: R2)

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-31T06:31:06.814Z

Closed under ADR-077. One question field, report and sources, no editor, upload, publication or agent picker. 0591 and 0592 own the API. Browser tests own the integrated proof for all eight scenarios.

### Design

ADR-077 · G51 · [Online Research](../design/online-research.md) §§2–5.

Pending 0592 and transitively 0591. Before building, verify the actual DTOs, actionsEnabled, 200/202 replay, conflict and unknown outcomes, fixture precedence and run lookup through the gateway. Consume those contracts without duplicating launch or filesystem logic.

Build apps/board/src/research/index.tsx and client.ts following the native webModule pattern. Use shared boardBasePath (apps/board/src/shared/api.ts:264) with /api/modules/kk-research/api/research, shared polling and CSS. Render .kk-board-research with h1 Online Research. Follow design §1 for keyboard focus, live announcements, search, status, pagination and narrow-screen Back. Keep selection by opaque ID and restore on reload. Ignore stale responses, stop polling on unmount or terminal state. Submit with crypto.randomUUID(), retain the same key and text on ambiguous transport retry and create a fresh key on explicit new intent. Warn about cost for unknown outcomes. Preserve rejected drafts. Render report as escaped text, show safe source links, excerpts and evidence warnings. Never interpret returned HTML.

Add research to BOARD_ENTRIES (scripts/build-board.ts:43) and bootstrap.modules (.spur/config.yaml:22) as enabled React kk-research with directory apps/cli/dist/board/research, index.js, index.css and shared apps/cli/dist/board/api.js. Preserve unrelated local edits. In apps/board/tests/installed-board.test.ts:46,1193,1860 include Research in pack and asset loops, assert Report and Sources with a selected result, and limit workflow-name checks to workflow-backed modules. Keep Collect and Desk checks intact.

For R1–R8 use the installed package and a temporary gateway project following scripts/tests/guard-fixture.ts:32, plus the action-enabled config and packed kk shim pattern at installed-board.test.ts:920. Pin the temporary works root, isolated registry, HOME and PATH. Only in the disposable shim force prepare-storm fixture true and substitute deterministic content-gen output with a controllable delay or failure. Delegate all other calls to the packed CLI. Fail closed on unexpected providers. No production test switch. Assert fixture via topic.json and compare first-report bytes and run IDs, without requiring different answers to identical questions.

Complexity is complex because the installed browser, gateway, package and workflow must agree on routing and evidence. No other worktree or wip task was present at refinement.

### Plan

- [ ] 1. R1–R2. Recheck dependencies and rebuild from source. Add failing prefix and interaction tests to apps/board/tests/installed-board.test.ts and verify the new entry in scripts/tests/board-package.test.ts.
- [ ] 2. R1. Register and build the module and client, preserve both sibling routes, verify packed JS/CSS and the direct and prefixed hosts. Update docs/04_DESIGN.md and the Board inventory per T3.
- [ ] 3. R2. Implement the composer, responsive history and detail states. Exercise disabled actions, legacy and broken results, concurrent replay, safe HTML, keyboard navigation, reload, failed attempt and deliberate rerun per design §5.
- [ ] 4. R1–R8 after integration and before certification. Run bun run build, bun test scripts/tests/board-package.test.ts and bun test apps/board/tests/installed-board.test.ts with Chromium and no external egress. Retain sanitized request trace, IDs, report digests and screenshots in Testing. Run bun run gate and inspect the exit status.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G51

### History
