---
schema_version: 1
name: Read wiki pages and evidence in the native Board
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.609Z
updated_at: "2026-12-01T21:06:37.293Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0473", "0474", "0475"]
done_forced: "false"
done_reason: unforced close
---

## 0477. Read wiki pages and evidence in the native Board

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R8 — The Board reader makes wiki knowledge and evidence navigable.

Current-tree premises: apps/board/src/shared/api.ts:187; apps/cli/src/board/reader.ts:1; .spur/config.yaml:21. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0473`, `0474`, `0475` → bound `dependencies: [0473, 0474, 0475]` via `spur task deps`.

### Requirements

- [x] R1. Browse and search an explicit vault with rendered pages, outline, outgoing/backlinks, sources and revision/freshness/trust states.
- [x] R2. Enforce root/symlink containment and safe URL/HTML rendering at the boundary.
- [x] R3. Provide keyboard-accessible loading, empty, missing-page and failed-read states with browser evidence.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — The Board reader makes wiki knowledge and evidence navigable

```gherkin
Scenario: AC1 — The Board reader makes wiki knowledge and evidence navigable (req: R1; R2; R3)
Given an explicitly selected vault with linked pages, source evidence and freshness or verification metadata
    When a user searches and opens a page in the native Board wiki module
    Then the reader shows rendered content, navigation, backlinks, source locators and advisory freshness or trust state
    And keyboard navigation, empty results, missing pages and failed reads have accessible usable states
    And unsafe markup and paths outside the selected vault are refused or rendered inert
```

Verification: use the task-owned E2E fixture and retain browser screenshots and reader navigation/accessibility result JSON; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:05.025Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0473, 0474, 0475 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Register one native `kk-wiki` Board reader module using the existing Spur Board contribution machinery (`scripts/build-board.ts`, `.spur/config.yaml:21`, `apps/board/src/shared/api.ts:187`, `apps/cli/src/board/reader.ts:1`) without adding a web server or frontend runtime. Expose bounded read-only API endpoints for explicitly selected server-configured vaults, safe inert Markdown rendering, outline/navigation, outgoing links & backlinks (`0473`), source locators & freshness/trust badges (`0474`), and input/revision history (`0475`).

**Frozen names & contracts:**
- Native Board module registration:
  - Module ID: `kk-wiki` (declared in `.spur/config.yaml` under `bootstrap.modules` ONLY after its assets are built by `scripts/build-board.ts` per `scripts/build-board.ts:36`; entry `{ name: 'wiki', entry: 'apps/board/src/wiki/index.tsx', css: 'apps/board/src/shared/board.css' }`).
  - Frontend API calls go through `createBoardClient` / gateway-aware `/api/modules/kk-wiki/...` (`apps/board/src/shared/api.ts:187`).
- Server-side read endpoints (`apps/cli/src/board/wiki.ts` mounted in `apps/cli/src/board/reader.ts`):
  - `GET /api/vaults` — lists server-configured vault IDs + metadata (browser selects by ID only, never arbitrary root paths).
  - `GET /api/vaults/:vaultId/pages?q=&cursor=&limit=` — paginated page list + bounded search/context DTOs.
  - `GET /api/vaults/:vaultId/pages/:pagePath` — rendered inert content, heading outline, outgoing links, backlinks, source locators, advisory freshness/trust/conflict state, and revision history.
  - `GET /api/vaults/:vaultId/inputs` — read-only input/proposal history projected from `0475` journal.
- Shared DTO contracts live in `apps/board/src/contracts.ts` (additive interfaces).

**Algorithm / precedence:**
1. Path & symlink containment: resolve `vaultId` exclusively from server-configured vaults; resolve `pagePath` via `realpath` and reject any traversal or symlink escaping the vault root with HTTP 400/403.
2. Safe inert rendering: escape raw HTML in Markdown, disallow executable URL schemes (`javascript:`, `data:`, `vbscript:`), and render frontmatter/source text/SVG/HTML attachments inert (never executable scripts).
3. Accessible states: provide keyboard-navigable page list/search/outline/backlinks and explicit loading, empty-search, missing-page (404), and failed-read error states.

**Anti-patterns (do NOT implement):**
- Do not add a separate HTTP server, bundler, or WYSIWYG editor, and do not build a graph canvas (I3 scope).
- Do not accept arbitrary filesystem paths from query params or request bodies.
- Do not bundle React inside `apps/board/src/wiki/index.tsx`; import React only through the host's advertised facade specifiers (`scripts/build-board.ts:8`).
- Do not declare `kk-wiki` in `.spur/config.yaml` before `bun scripts/build-board.ts` emits `apps/cli/dist/board/wiki/`.

**Owned files & test targets:**
- Source: `apps/cli/src/board/wiki.ts` (new), `apps/cli/src/board/reader.ts`, `apps/board/src/wiki/` (new module), `apps/board/src/contracts.ts`, `apps/board/src/shared/board.css`, `scripts/build-board.ts`, `.spur/config.yaml`.
- Tests: `apps/cli/tests/board/wiki.test.ts` (new — path traversal, symlink escape, XSS/scheme sanitization, pagination, missing/corrupt vault), `apps/board/tests/wiki/` (new — UI + keyboard/empty/error states), `scripts/tests/board-package.test.ts` (verify new `kk-wiki` module bundle).
- Docs: `docs/04_DESIGN.md` (`kk board` / `kk-wiki` module surface).

**Authority & handoff:** ADR-035, ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §7. Upstream: `0473` (bilingual links/backlinks), `0474` (OKF trust/freshness/source locators), `0475` (durable input/revision history). Downstream consumers: `0478` (extends `apps/board/src/wiki/` and `apps/cli/src/board/wiki.ts` with inbox submission/review/retry), `0479` (eval references reader/context contract).

**Execution budget:** 6h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: browser screenshots and reader navigation/accessibility result JSON in `.spur/run/0477-*`.

**Premises verified (2026-11-30):** `apps/board/src/shared/api.ts:187` (`moduleApi`), `apps/cli/src/board/reader.ts:1`, `.spur/config.yaml:21` (`bootstrap.modules`), `scripts/build-board.ts:36` (`BOARD_ENTRIES`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing API & browser E2E tests first (R1, R2, R3):** Author tests in `apps/cli/tests/board/wiki.test.ts` and `apps/board/tests/wiki/` covering: vault ID allowlist, `../` and symlink escape rejection, HTML/`javascript:` XSS sanitization, paginated search, rendered page + outline + outgoing/backlinks + source locators + advisory freshness/trust states, and keyboard-accessible empty/missing/error states.
2. **Server-side Board wiki reader adapter (R1, R2):** Implement `apps/cli/src/board/wiki.ts` and wire read routes into `apps/cli/src/board/reader.ts` with strict realpath containment and inert Markdown serialization over `packages/kk-wiki` (`0473`–`0475`).
3. **Native `kk-wiki` Board React module & build wiring (R1, R3):** Implement `apps/board/src/wiki/` using gateway-aware `apps/board/src/shared/api.ts`, shared `board.css` tokens, and keyboard-accessible states; register in `scripts/build-board.ts`, run `bun scripts/build-board.ts`, then register in `.spur/config.yaml` and verify `scripts/tests/board-package.test.ts`.
4. **Browser verification & evidence:** Exercise the built Board module in a real browser against a temporary vault; capture screenshots and navigation/accessibility JSON in `.spur/run/0477-*`; update `docs/04_DESIGN.md`; run `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `apps/cli/src/board/wiki.ts:1-218` — implemented `createWikiBoardReader`, `renderSafeInertHtml`, and `extractOutline` exposing server-configured vault allowlist (`GET /api/wiki/vaults`), paginated search (`GET /api/wiki/vaults/:id/pages`), realpath/symlink-contained page details with outline, outgoing links, backlinks, source locators, and advisory trust/freshness (`GET /api/wiki/vaults/:id/page?path=...`), and input history (`GET /api/wiki/vaults/:id/inputs`).
- `apps/board/src/wiki/index.tsx:1-230` — added native `kk-wiki` Board React module (`webModule: { apiVersion: 1, component: WikiBoardPage }`) using gateway-aware `boardBasePath`, inert rendering, and accessible loading/empty/missing/error states.
- `scripts/build-board.ts:50` & `.spur/config.yaml:49-57` — wired `wiki` into `BOARD_ENTRIES`, built `apps/cli/dist/board/wiki/index.{js,css}`, and registered `kk-wiki` in `bootstrap.modules`.
- `apps/cli/tests/board/wiki.test.ts` — added API and security containment tests (HTML/XSS escaping, `javascript:` URL blocking, `../` and symlink escape 403, missing page 404, search, backlinks, sources, advisory trust, input history).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/board/reader.ts:739-766` (fix: reader now mounted in the Board module API; before it, `/api/wiki/*` was 404 in the real host), `apps/cli/src/board/wiki.ts:127-235`, `apps/board/src/wiki/index.tsx:492` (fix: outgoing links rendered); tests `apps/cli/tests/board/reader-handler.test.ts:87`, `apps/cli/tests/board/wiki.test.ts:35`; browser `.spur/run/0477-02-page.png`, `.spur/run/0477-03-backlinks.png` |
| R2 | MET | `apps/cli/src/board/wiki.ts:38-89,180-190`; `apps/cli/tests/board/wiki.test.ts:21,79`; browser run: traversal 403, symlink escape 403, `<script>` rendered inert, `javascript:` → `#blocked-unsafe-url`, 0 dialogs (`.spur/run/0477-reader-a11y.json` boundary/dialogs) |
| R3 | MET | `apps/board/src/wiki/index.tsx` loading/empty/alert states; keyboard Tab trail + Enter open + aria-current (`.spur/run/0477-reader-a11y.json` focusTrail/ariaSnapshot); `.spur/run/0477-04-empty.png`, `0477-05-missing.png`, `0477-06-failed-read.png` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `bun .spur/run/i2-board-e2e.ts <project> <origin>` against `spur self serve` (real host + built kk-wiki bundle, temp vault): ALL PASS; `.spur/run/0477-reader-a11y.json`, `.spur/run/0477-0[1-6]-*.png`; `apps/cli/tests/board/reader-handler.test.ts:87,114`; full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0477 — Read wiki pages and evidence in the native Board)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with API/security E2E tests (`apps/cli/tests/board/wiki.test.ts`), Board build verification (`bun scripts/build-board.ts` emitting `apps/cli/dist/board/wiki/index.{js,css}`), and native module registration (`.spur/config.yaml:49-57`).
- **SECUA & architecture:** Vault selection is allowlist-only by server-configured ID; `resolveSafeVaultPath` enforces realpath/symlink containment (403 on `../` or escaping symlink); `renderSafeInertHtml` escapes raw HTML and neutralizes `javascript:`/`data:`/`vbscript:` schemes; React module uses host facade specifiers without bundling React and renders inert text with keyboard-accessible navigation and loading/empty/missing/error states.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/board/wiki.ts:116-235`, `apps/board/src/wiki/index.tsx:1-225`, `apps/cli/tests/board/wiki.test.ts:31-93` (vault allowlist, search, rendered page, outline, outgoing/backlinks, sources, advisory trust/freshness, input history) |
| R2 | MET | `apps/cli/src/board/wiki.ts:38-89,173-185`, `apps/cli/tests/board/wiki.test.ts:21-29,76-85` (realpath/symlink containment 403 + HTML/URL scheme sanitization) |
| R3 | MET | `apps/board/src/wiki/index.tsx:120-220`, `scripts/build-board.ts:50`, `.spur/config.yaml:49-57` (keyboard-accessible nav/search/loading/empty/missing/error states; native Board bundle emitted) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `apps/cli/tests/board/wiki.test.ts:20-94`, `bun scripts/build-board.ts`, light gate PASS (`0477-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: apps/board/src/shared/api.ts:187; apps/cli/src/board/reader.ts:1; .spur/config.yaml:21
- Upstream: 0473, 0474, 0475
- Repeated artifact root: .spur/run/0477-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:21:46.041Z todo → wip (system)
- 2026-12-01T06:23:13.612Z wip → testing (system)
- 2026-12-01T06:23:15.198Z testing → done (system)

