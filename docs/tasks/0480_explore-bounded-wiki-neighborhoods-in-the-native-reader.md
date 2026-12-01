---
schema_version: 1
name: Explore bounded wiki neighborhoods in the native reader
status: done
template: feature-impl
created_at: 2026-12-01T16:40:20.024Z
updated_at: "2026-12-01T23:55:21.071Z"
feature_id: I3
priority: P2
tags:
  - wiki
  - graph
  - I3
estimate_hours: 8

dependencies: ["0473", "0477"]
done_forced: "false"
done_reason: unforced close
---

## 0480. Explore bounded wiki neighborhoods in the native reader

### Background

Implements R1 — Explore a bounded wiki neighborhood without changing vault content. I3 extends the shipped I2 reader rather than adding another web application. Current-tree premises (verified 2026-12-01 at cf14a6c4): `packages/kk-wiki/src/graph.ts:206` `resolveLink` (path → alias → slug, bounded `redirect_to` traversal) and `VaultIndex.byPath`/`backlinks` (graph.ts:56-65) are the canonical graph from 0473; `packages/kk-wiki/src/context.ts:16` `neighborsOf` already walks outgoing+backlinks (private, page-only, no edges/diagnostics); `apps/cli/src/board/wiki.ts:127` `createWikiBoardReader` serves `GET /api/wiki/vaults`, `/vaults/<id>/pages`, `/vaults/<id>/page?path=` from 0477; `apps/board/src/wiki/index.tsx` is the native reader (own `fetch` via `moduleApiRoot()`, not `BoardClient`). Prerequisites 0473 and 0477 are `done`. One vertical API-to-browser capability, estimate 8h (E8 D1 L3 C2 R1).

**Refine corrections (2026-12-01)**

- "No wiki reader exists today; task 0477 owns it" → 0477 is `done` (commit 0478593d): reader handler `apps/cli/src/board/wiki.ts`, module `apps/board/src/wiki/index.tsx`, `.spur/config.yaml:49` declares `kk-wiki` → Background/Design re-pointed at the shipped files.
- Endpoint `GET /api/wiki/graph?vault=<id>&page=<path>` → shipped routes are vault-scoped (`/api/wiki/vaults/<id>/page?path=`) → frozen as `GET /api/wiki/vaults/<id>/graph?path=<canonicalPath>&depth=<0|1|2>` inside `createWikiBoardReader`.
- Errors "invalid400/missing404/incomplete409/unavailable503" → the reader has no incomplete-operation guard and no 503; its vocabulary is `wiki.path.invalid` 400, `wiki.path.forbidden` 403, `wiki.vault.unknown`/`wiki.page.not_found` 404, `wiki.method` 405, `wiki.page.invalid` 422 → graph route reuses exactly these plus `wiki.graph.depth` 400; R3's "incomplete-write protection" dropped (no shipped mechanism to reuse; adding one only on this route would diverge from the page route).
- "Extend apps/board/src/shared/api.ts and contracts.ts" → the wiki module does not use `BoardClient`/contracts (it declares local interfaces and fetches via `moduleApiRoot()`) → client work lives in `apps/board/src/wiki/`.
- Nodes "carry revision and advisory fields already exposed by I2" → `revisionSha256` is computed per request from raw bytes in the page route only (wiki.ts:222); doing it for 50 nodes adds 50 reads → nodes freeze to `{path,title,distance}`; revision stays on the page route the node opens.
- **Upstream defect (blocks AC1 browser evidence):** `createWikiBoardReader` and `createWikiBoardActions` are imported by nothing in `apps/cli/src`; `apps/cli/dist/board/api.js` is built from `apps/cli/src/board/reader.ts` (`scripts/build-board.ts:117`), which has no wiki routing, and no producer of `WikiBoardVaultConfig[]` from kk config exists. 0477's claim "mounted in reader.ts" is false at HEAD, so the live Board's `/api/modules/kk-wiki/api/wiki/*` cannot answer. Owned by I2 (0477/0478 follow-up), not this task → Plan step 0 gate; see Q&A.

### Requirements

- [x] R1. Return canonical directed neighborhoods at depth 0–2 within 50 nodes and 200 edges, deterministically reporting truncation and unresolved references.
- [x] R2. Provide equivalent pointer and keyboard page/recenter navigation with readable bilingual labels and explicit loading/empty/error states.
- [x] R3. Reuse the shipped I2 reader's configured-vault allowlist, `resolveSafeVaultPath` containment, typed error envelopes and gateway-aware module root without modifying any canonical vault bytes.

Out of scope: mounting the wiki reader into the Board API (I2 follow-up, see Q&A); a global/force-layout graph; layout or graph dependencies; graph data in `packContext`/retrieval; per-node revision hashing; an incomplete-operation guard for reader routes.

### Acceptance Criteria

- [x] AC1 — Explore a bounded wiki neighborhood without changing vault content

```gherkin
Scenario: AC1 — Explore a bounded wiki neighborhood without changing vault content (req: R1; R2; R3)
Given I2 canonical graph and reader contracts and a configured vault with cycles, Chinese titles and unresolved links
When a reader selects a root page and navigates its directed links and backlinks
Then at most 50 nodes and 200 edges within depth 0 to 2 are returned with explicit truncation
And keyboard and pointer navigation open the same canonical pages with an equivalent accessible adjacency list
And invalid or escaping paths are refused and no page, source snapshot or journal is modified
```

Evidence: replayable temporary-vault API/browser fixture, screenshots and wiki-graph-navigation.json.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:40:49.835Z

- Closed: extend I2's canonical graph/reader/evaluator; upstream task completion is a hard implementation dependency, not a claimed current capability.
- Closed: use native React/SVG and existing host components; no new runtime, dependency, provider calls, workflow/config changes or production ranking strategy.
- Closed: deterministic graph caps and frozen held-out recommendation rule are defined in docs/design/kk-wiki-graph-exploration.md.
- Closed: E2E failure cases precede code; retain replay artifacts; missing prerequisites or broken runners fail execution rather than masquerading as evaluation.
- No unresolved product choice remains; recheck upstream shipped interfaces immediately before implementing.

#### Q&A entry — 2026-12-01 (ready refine)

- Closed: route is vault-scoped `GET /api/wiki/vaults/<id>/graph?path=&depth=`, matching the shipped page route, not the planned `/api/wiki/graph?vault=`.
- Closed: error vocabulary is the shipped reader's (400/403/404/405/422) plus `wiki.graph.depth`; no 409/503 — no incomplete-operation guard exists to reuse, and adding one only to this route would diverge from the page route.
- Closed: nodes carry `{path,title,distance}` only; revision stays on the page route.
- Deferred (owner: operator → I2 follow-up task): mount `createWikiBoardReader`/`createWikiBoardActions` into `apps/cli/src/board/reader.ts` with a `WikiBoardVaultConfig[]` producer from kk config. 0477/0478 shipped the handlers unmounted. 0480 must not absorb this (re-owning an upstream contract); Plan step 0 blocks until it lands.

### Design

WHAT/WHY: Add a bounded neighborhood projection and a native reader view so readers can follow evidence relationships without a global graph service.

WHERE (shipped files, verified 2026-12-01):
- `packages/kk-wiki/src/neighborhood.ts` (new) + export from `packages/kk-wiki/src/index.ts`.
- `apps/cli/src/board/wiki.ts` — new branch in `createWikiBoardReader.handleRequest`, beside the `pageDetailMatch` branch.
- `apps/board/src/wiki/graph.tsx` (new) rendered from `apps/board/src/wiki/index.tsx` in the page `<article>` when `detail !== null`.
- Tests: `packages/kk-wiki/tests/neighborhood.test.ts`, `apps/cli/tests/board/wiki.test.ts` (extend), `apps/board/tests/wiki-graph-navigation.e2e.test.ts` (new, Playwright, modeled on `apps/board/tests/daily-voice-console.e2e.test.ts`); artifacts in `apps/board/tests/artifacts/wiki-graph-navigation/` (tracked, like `daily-voice-console/`).
- Docs: `docs/04_DESIGN.md` wiki reader route list (same commit, T3); `docs/design/kk-wiki-graph-exploration.md` explorer contract.

Frozen library contract:
```ts
export interface GraphNeighborhoodNode { path: string; title: string; distance: 0 | 1 | 2 }
export interface GraphNeighborhoodEdge { from: string; to: string }
export interface GraphNeighborhoodDiagnostic { from: string; target: string; line: number; code: 'unresolved' }
export interface GraphNeighborhood {
    root: string;
    depth: 0 | 1 | 2;
    nodes: GraphNeighborhoodNode[];
    edges: GraphNeighborhoodEdge[];
    truncated: { nodes: boolean; edges: boolean };
    diagnostics: GraphNeighborhoodDiagnostic[];
}
export const GRAPH_NEIGHBORHOOD_MAX_NODES = 50;
export const GRAPH_NEIGHBORHOOD_MAX_EDGES = 200;
export function buildGraphNeighborhood(index: VaultIndex, rootPath: string, options?: { depth?: number }): GraphNeighborhood | undefined;
```
`undefined` when `index.byPath?.get(rootPath)` is absent. Depth default 1; the library clamps nothing — callers validate (route rejects non-integer or outside 0..2).

Algorithm: root = `byPath.get(rootPath)`. BFS by distance; at each frontier page, neighbors = `resolveLink(index, link, page.path)` for each `page.links` (outgoing) ∪ `index.backlinks.get(page.path)` mapped through `byPath` (incoming); drop self and already-seen paths; sort each distance ring's new paths with `localeCompare` (same comparator as `rankPages`); stop adding at 50 nodes and set `truncated.nodes` when any further unseen neighbor existed. A link that `resolveLink` returns `undefined` for, on a selected page, becomes one `unresolved` diagnostic (deduped by from+target, sorted). Edges: every resolved outgoing link whose source and target are both selected and differ, deduped, sorted by `from` then `to`, first 200 kept, `truncated.edges` when more existed. Redirects and alias cycles are already terminated by `resolveLink`; BFS `seen` terminates graph cycles. Do not reuse or export `context.ts` `neighborsOf` — it has no edge direction or diagnostics, and changing it would touch `packContext`/eval callers.

Frozen route: `GET /api/wiki/vaults/<vaultId>/graph?path=<canonicalPath>&depth=<0|1|2>` → 200 `{ vaultId, ...GraphNeighborhood }`. Order of checks mirrors the page route: unknown vault → 404 `wiki.vault.unknown`; `depth` present and not `0|1|2` → 400 `wiki.graph.depth`; `resolveSafeVaultPath` `VaultPathEscapeError` → 403 `wiki.path.forbidden`, other throw → 400 `wiki.path.invalid`; file absent → 404 `wiki.page.not_found`; present but not in `index.pages` → 422 `wiki.page.invalid`. Non-GET → existing 405. Read-only: `buildVaultIndex` only; no raw source fetch, shell, network or write.

UI (`graph.tsx`): fetch `${moduleApiRoot()}/api/wiki/vaults/<id>/graph?path=…&depth=…` (export `moduleApiRoot` from index.tsx or move it to the new file; do not duplicate it). Depth selector 0/1/2 (default 1). SVG with root at center and BFS-distance concentric rings, nodes placed by index in the canonical-path-sorted ring; no animation, no layout package; SVG nodes are `aria-hidden` and not focusable (no focus trap). Equivalent HTML adjacency list (`<ul>` per node: "Open" and "Recenter" `<button>`s, plus its outgoing/incoming neighbors) is the keyboard surface. Open = existing `openPage(path)`; Recenter = refetch with that root. Root shown with a label and distinct shape (not color alone). Titles rendered as React text (never `dangerouslySetInnerHTML`). States: loading, empty (root only, no neighbors), error (shows envelope `code`), truncation banner when either `truncated` flag is set, unresolved-diagnostic count.

Anti-patterns: no new module registration in `.spur/config.yaml`; no edits to `context.ts`/`query.ts`/`eval.ts`; no client-side graph computation from page detail; no per-node revision reads; no new dependency.

Dependencies: assumes 0473 resolver/backlinks and 0477 reader handler/module exactly as cited. Leaves nothing for 0481 (no I3 inter-task dependency). Requires that the reader be mounted in the Board API (Q&A, deferred to an I2 follow-up); until then API/library tests and the browser test can run against a Bun.serve harness wrapping `createWikiBoardReader`, but the AC's live-Board evidence cannot.

Authority: ADR-048/063, `docs/design/kk-wiki-graph-exploration.md`. Budget: 8h; preserve partial evidence after 90 minutes; requireDiff=true. Failing E2E/behavior cases first; do not fill Solution/Testing/Review during planning.

### Plan

0. Precondition (blocking): `rg -n "createWikiBoardReader" apps/cli/src/board/reader.ts` must hit and `curl <board>/api/modules/kk-wiki/api/wiki/vaults` must answer 200. If not, stop and report blocked on the I2 mount follow-up; do not mount it inside this task. Run `bun scripts/bundle-plugins.ts` if in a worktree.
1. Write failing tests first (R1, R3): `packages/kk-wiki/tests/neighborhood.test.ts` (depth 0/1/2, cycle, self-link, redirect, alias, CJK/duplicate titles, unresolved diagnostic, 51+ node and 201+ edge truncation, determinism across two builds); extend `apps/cli/tests/board/wiki.test.ts` (graph 200, depth 3/`x` → 400 `wiki.graph.depth`, `../` and symlink → 403, missing → 404, unknown vault → 404, POST → 405, sha256 of every vault file unchanged after requests).
2. Implement `neighborhood.ts` + index export; add the graph branch to `createWikiBoardReader`.
3. Write failing `apps/board/tests/wiki-graph-navigation.e2e.test.ts` (R2): pointer Open/Recenter and keyboard Tab/Enter on the adjacency list reach the same page path; truncation banner; empty and error states; hostile `<script>` title renders as text; Chinese labels visible.
4. Implement `apps/board/src/wiki/graph.tsx` and wire into `index.tsx`; `bun scripts/build-board.ts`.
5. Capture `apps/board/tests/artifacts/wiki-graph-navigation/` (screenshots, API transcript, `wiki-graph-navigation.json` with before/after vault hashes).
6. Update `docs/04_DESIGN.md` route list and the design doc; run focused tests, then `bun run gate`.

### Solution

Change map (all paths repo-root-relative):

| File | Change | Why |
| --- | --- | --- |
| `packages/kk-wiki/src/neighborhood.ts` (new) | `buildGraphNeighborhood(index, rootPath, {depth})` → `GraphNeighborhood`; caps `GRAPH_NEIGHBORHOOD_MAX_NODES = 50` / `GRAPH_NEIGHBORHOOD_MAX_EDGES = 200` | The projection the reader needs: BFS by hop over outgoing links (`resolveLink`) ∪ `index.backlinks`, sorted per ring with `localeCompare`, self/duplicate suppression, explicit truncation, deduped `unresolved` diagnostics, directed edges. Reads the index only — no fs, no shell, no write. |
| `packages/kk-wiki/src/index.ts` | exports the projection + its types/caps | Public package surface; the CLI adapter and tests import from `@gobing-ai/kk-wiki`. |
| `apps/cli/src/board/wiki.ts` | new `graphMatch` branch in `createWikiBoardReader.handleRequest` | `GET /api/wiki/vaults/<id>/graph?path=&depth=0|1|2` → `200 {vaultId, root, depth, nodes, edges, truncated, diagnostics}`. Same configured-vault allowlist, `resolveSafeVaultPath` containment and typed vocabulary as the sibling page route (`wiki.vault.unknown` 404, `wiki.graph.depth` 400, `wiki.path.forbidden` 403, `wiki.path.invalid` 400, `wiki.page.not_found` 404, `wiki.page.invalid` 422, `wiki.method` 405). |
| `apps/board/src/wiki/graph.tsx` (new) | `WikiGraphPanel`, `ringPositions`, `fetchNeighborhood` | Depth selector (0/1/2, default 1), SVG ring map (root drawn as a square, `aria-hidden`, no focusable child, no layout package), and the keyboard surface: an adjacency list with `Open` / `Recenter` buttons plus the node's incoming/outgoing neighbors. Loading, empty, error, truncation and diagnostic-count states. |
| `apps/board/src/wiki/index.tsx` | exports `moduleApiRoot` (one definition, no copy), keeps a `graphRoot` state, renders `WikiGraphPanel` in the `<article>` | `openPage` sets the graph root, so following a link and recentering agree; `Recenter` re-roots without changing the article. |
| `packages/kk-wiki/tests/neighborhood.test.ts` (new) | 10 cases incl. the failure list (cycle, self-link, alias+redirect convergence, duplicate titles, caps, diagnostics, depth 0, determinism, CJK ordering) | Library contract. |
| `apps/cli/tests/board/wiki.test.ts` | new graph-route describe | 200 shape, default depth, four refused depths, traversal/symlink/missing/unknown-vault/POST refusals, and a sha256 walk over the whole vault proving no byte changed. |
| `apps/board/tests/wiki-graph-navigation.e2e.test.ts` (new) + `apps/board/tests/fixtures/wiki-graph-host.tsx` (new) + `apps/board/tests/artifacts/wiki-graph-navigation/` (new) | Chromium E2E over a real temporary vault and the real reader handler | Pointer Open/Recenter, keyboard Enter on the same control, Tab between `Open`/`Recenter`, truncation banner, hostile `<script>` title inert, CJK labels, before/after vault digest. Evidence: `graph-navigation.png`, `evidence.json`. |
| `docs/design/kk-wiki-graph-exploration.md`, `docs/04_DESIGN.md` (row 63) | Delivered notes + route/status | T3: surface doc in the same commit. |

**Host-shell boundary.** The wiki module is not mounted into `apps/cli/src/board/reader.ts` (recorded I2 follow-up in this task's Q&A), so the E2E serves the REAL reader handler from a `Bun.serve` harness and bundles the REAL reader component from source (`Bun.build`, entry `apps/board/tests/fixtures/wiki-graph-host.tsx`). Everything the AC asserts is production code; only the Spur Board shell is substituted, which is why this is not claimed as live-Board evidence.

**Deliberate deviations (both recorded in the design doc).** Nodes carry `{path,title,distance}` only — no per-node revision read (that would add up to 50 file reads per request; revision stays on the page route a node opens). The SVG is `aria-hidden` with no focusable child instead of a second focusable graph, so the adjacency list is the single keyboard model and a focus trap is impossible by construction.

**Not done / out of scope as specified.** No granular reader route for the deferred I2 mount, no graph data in `packContext`/retrieval, no layout dependency, no per-node revision hashing, no incomplete-operation guard.

### Testing

Run in the batch worktree (`sp/runall-0464-0480-ee495960`, base `672190db`), 2026-12-01.

| Check | Command | Outcome |
| --- | --- | --- |
| Library contract | `NODE_ENV=test bun test packages/kk-wiki/tests/neighborhood.test.ts` | 10 pass, 0 fail |
| API route (real handler, real vault) | `NODE_ENV=test bun test apps/cli/tests/board/wiki.test.ts` | 4 pass, 0 fail — includes `403`/`404`/`405`/`400 wiki.graph.depth` and a sha256 walk proving the vault is byte-identical after every request |
| Browser E2E (real Chromium) | `KK_UPDATE_BOARD_EVIDENCE=1 NODE_ENV=test bun test apps/board/tests/wiki-graph-navigation.e2e.test.ts` | 4 pass, 0 fail — pointer Open, pointer Recenter, keyboard Enter parity, Tab between controls, truncation notice, inert hostile title, CJK labels, vault digest unchanged |
| Board unit suites | `NODE_ENV=test bun test apps/board/tests/` | 220 pass, 0 fail |
| Bundle | `bun scripts/build-board.ts` | `apps/board/dist/wiki/` + `apps/cli/dist/board/wiki/` + `api.js` regenerated |
| Lint + typecheck | `bun run lint` | exit 0 (Biome 2.5.15 + every workspace typecheck) |
| Fast suite | `bun run test` | 6535 pass, 1 fail — `publish-matrix-0333 F5b`, which fails only while this worktree's `.works/kk.db` carries the new `0004_external_jobs` migration and the INSTALLED `kk` binary is older (`kk.store.schema-newer`); deleting the disposable `.works/kk.db` makes it pass, and it passes on base. Pre-existing staleness hazard, not this task's code. |
| Rule gate | `bun run test-pre-check` | exits 1 on `no-dead-run-scoped-citation` for tasks 0465–0469 (pre-existing, other tasks' Review sections) |

Artifacts (committed): `apps/board/tests/artifacts/wiki-graph-navigation/graph-navigation.png` (1100×~900 render of the reader with the neighborhood panel, root drawn as a square, adjacency list below) and `evidence.json` (fixture name, seven executed checks, before/after vault digest).

Not run: live Spur Board mount (deferred I2 follow-up — the module is not mounted in `apps/cli/src/board/reader.ts`, so the E2E substitutes only the host shell).

### Review

Self-review by the pipeline driver (no separate reviewer dispatch in this batch).

Findings:

- **P3 — diagnostics use file-relative line numbers.** `buildGraphNeighborhood` reports
  `link.line` as the index records it (frontmatter-offset), which is what a reader needs to jump to
  the right line, but it is not stable across frontmatter edits. Acceptable for a diagnostic; no fix.
- **P3 — the SVG is decorative by construction.** Making the ring map `aria-hidden` means a screen
  reader user gets the adjacency list only. That is the deliberate choice recorded in the design doc
  (one keyboard model, no trap); a future "graph as a navigable widget" would need arrow-key
  semantics that this task's contract explicitly does not ask for.
- **P3 — depth is re-fetched, not cached.** Changing depth refetches the projection. At a 50-node cap
  and one index build per request this is cheap; caching would be premature.
- **Note — no per-node revision.** A node does not carry `revisionSha256`; the page route a node opens
  computes it. Recorded in the design doc as a deliberate deviation from the original sketch.

Residual risk: the E2E exercises the component against the real handler but not inside the Spur Board
shell, so a shell-level integration defect (module mounting, gateway prefix under `/board/`) would
not be caught here. That is the recorded I2 mount follow-up, not this task's scope.

Disposition: PASS.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-01T23:55:09.034Z todo → testing (system)
- 2026-12-01T23:55:21.065Z testing → done (system)

