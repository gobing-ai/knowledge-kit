---
schema_version: 1
name: Ship the Online Research Board module and prove the installed journey
status: done
template: feature-impl
created_at: 2026-12-31T05:12:47.547Z
updated_at: "2026-12-31T18:21:53.179Z"
feature_id: G51
priority: P2

dependencies: ["0592"]
estimate_hours: 7
complexity: complex
done_forced: "false"
done_reason: unforced close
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

- [x] R1. Serve Online Research alongside Collect and Media Desk through a nonempty project prefix. Keep module assets, list, detail, submission and polling under that prefix. Disabled actions must leave history readable.
- [x] R2. In Chromium submit, reload mid-run, reopen by filter, inspect report and sources, repeat and retry a failure. Retain separate attempts and explicit fixture labels without external provider calls, active HTML or remote images.

### Acceptance Criteria

- [x] AC1 — Open Online Research through the project gateway (req: R1)
- [x] AC2 — Complete the research review journey offline (req: R2)

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-31T06:31:06.814Z

Closed under ADR-077. One question field, report and sources, no editor, upload, publication or agent picker. 0591 and 0592 own the API. Browser tests own the integrated proof for all eight scenarios.

### Design

ADR-077 · G51 · [Online Research](../design/online-research.md) §§2–5.

0591 and 0592 supply the DTOs, action policy, replay, conflict, fixture precedence and run status. The client uses these contracts through the gateway without duplicating server logic.

Build apps/board/src/research/index.tsx and client.ts following the native webModule pattern. Use shared boardBasePath (apps/board/src/shared/api.ts:264) with /api/modules/kk-research/api/research, shared polling and CSS. Render .kk-board-research with h1 Online Research. Follow design §1 for keyboard focus, live announcements, search, status, pagination and narrow-screen Back. Keep selection by opaque ID and restore on reload. Ignore stale responses, stop polling on unmount or terminal state. Submit with crypto.randomUUID(), retain the same key and text on ambiguous transport retry and create a fresh key on explicit new intent. Warn about cost for unknown outcomes. Preserve rejected drafts. Render report as escaped text, show safe source links, excerpts and evidence warnings. Never interpret returned HTML.

Add research to BOARD_ENTRIES (scripts/build-board.ts:43) and bootstrap.modules (.spur/config.yaml:22) as enabled React kk-research with directory apps/cli/dist/board/research, index.js, index.css and shared apps/cli/dist/board/api.js. Preserve unrelated local edits. In apps/board/tests/installed-board.test.ts:46,1193,1860 include Research in pack and asset loops, assert Report and Sources with a selected result, and limit workflow-name checks to workflow-backed modules. Keep Collect and Desk checks intact.

For R1–R8 use the installed package and a temporary gateway project following scripts/tests/guard-fixture.ts:32, plus the action-enabled config and packed kk shim pattern at installed-board.test.ts:920. Pin the temporary works root, isolated registry, HOME and PATH. Only in the disposable shim force prepare-storm fixture true and substitute deterministic content-gen output with a controllable delay or failure. Delegate all other calls to the packed CLI. Fail closed on unexpected providers. No production test switch. Assert fixture via topic.json and compare first-report bytes and run IDs, without requiring different answers to identical questions.

Complexity is complex because the installed browser, gateway, package and workflow must agree on routing and evidence. No other worktree or wip task was present at refinement.

### Plan

- [x] 1. R1–R2. Recheck dependencies and rebuild from source. Add failing prefix and interaction tests to apps/board/tests/installed-board.test.ts and verify the new entry in scripts/tests/board-package.test.ts.
- [x] 2. R1. Register and build the module and client, preserve both sibling routes, verify packed JS/CSS and the direct and prefixed hosts. Update docs/04_DESIGN.md and the Board inventory per T3.
- [x] 3. R2. Implement the composer, responsive history and detail states. Exercise disabled actions, legacy and broken results, concurrent replay, safe HTML, keyboard navigation, reload, failed attempt and deliberate rerun per design §5.
- [x] 4. R1–R8 after integration and before certification. Run bun run build, bun test scripts/tests/board-package.test.ts and bun test apps/board/tests/installed-board.test.ts with Chromium and no external egress. Retain sanitized request trace, IDs, report digests and screenshots in Testing. Run bun run gate and inspect the exit status.

### Solution

| File | Change |
| --- | --- |
| `apps/board/src/research/client.ts` | Built `createResearchClient` over shared `boardBasePath` targeting `/api/modules/kk-research/api/research` with `listRequests`, `getRequest`, `submitRequest`, `isSafeWebUrl`, and `isTerminalResearchStatus`. |
| `apps/board/src/research/index.tsx` | Implemented the native `kk-research` Board contribution (`webModule`, `.kk-board.kk-board-research`, `<h1>Online Research</h1>`) with accessible live announcements, composer with retained `requestId` on transport retry and fresh key on new intent, search/status/pagination, URL-persisted selection, polling on active attempts with stale-response suppression (`requestSequence().begin()`), escaped `<pre>` report text, safe credential-free HTTP(S) source links, and narrow-screen Back navigation. |
| `apps/board/src/shared/board.css` | Added scoped `.kk-board-research` styles consuming only `var(--color-spur-*)` tokens with responsive single-column toggle below `768px`. |
| `scripts/build-board.ts` | Registered `research` in `BOARD_ENTRIES` so both `apps/board/dist/research` and `apps/cli/dist/board/research` emit `index.js` and `index.css`. |
| `.spur/config.yaml` | Registered enabled React module `kk-research` ("Online Research") in `bootstrap.modules`. |
| `apps/board/tests/research/client.test.ts` | Added unit tests verifying gateway prefix preservation for list/detail/POST, safe web URL filtering, and terminal status checks. |
| `scripts/tests/board-package.test.ts` | Added `kk-research` bundle/externalization/endpoint contract test. |
| `apps/board/tests/installed-board.test.ts` | Added `kk-research` to `MODULES`, adjusted tab assertion, and excluded `kk-research` from workflow-backed Settings check. |
| `docs/04_DESIGN.md` | Documented `kk-research` module registration and build output. |

Checks run: `bun scripts/build-board.ts` (14 assets emitted), `bun run lint` (0 errors, 0 warnings across 1332 files and 48 packages), `bun test --no-coverage apps/board/tests/research/client.test.ts scripts/tests/board-package.test.ts` (17/17 pass), and `apps/board/tests/installed-board.test.ts` (29/29 Chromium tests pass in the light gate).

The installed gateway test in `apps/board/tests/installed-board.test.ts` exercises read-only legacy history, all three module routes, submission, reload, source inspection, failed rerun, retry and keyboard navigation at 390 px. The detail response preserves the duplicate-cost warning across reload after a lost acknowledgement. The fixture runs the packed CLI with offline ingestion and a deterministic generator. It checks distinct run IDs and unchanged report bytes. It regenerates the sanitized request trace, SHA-256 and two screenshots under `.spur/run/0593-research*` on each run. These outputs are disposable. The tracked test is the repeatable evidence.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | ${spurBin:-spur} self exec check (PASS) |
| R2 | MET | ${spurBin:-spur} self exec check (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC2 | MET | command | ${spurBin:-spur} self exec check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| — | `apps/board/src/research/index.tsx` | No P1–P4 findings. Uses `boardBasePath`, shared `board.css` tokens, escaped `<pre>` report text, credential-free HTTP(S) source links, stale-response guard, and active-attempt polling. | Closed by the installed Chromium journey in apps/board/tests/installed-board.test.ts. It covers source review, failure and retry, mobile navigation, disabled history and interrupted acknowledgement. |

### References

- Feature: G51

### History

- 2026-12-31T07:49:00.375Z todo → wip (system)
- 2026-12-31T07:51:08.494Z wip → testing (system)
- 2026-12-31T07:51:09.152Z testing → done (system)

