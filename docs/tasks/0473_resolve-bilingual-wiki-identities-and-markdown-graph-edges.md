---
schema_version: 1
name: Resolve bilingual wiki identities and Markdown graph edges
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.607Z
updated_at: "2026-12-01T16:34:52.597Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0470", "0471"]
---

## 0473. Resolve bilingual wiki identities and Markdown graph edges

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R4 — Bilingual page identity and Markdown edges resolve consistently.

Current-tree premises: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470`, `0471` → bound `dependencies: [0470, 0471]` via `spur task deps`.

### Requirements

- [ ] R1. Chinese titles produce stable nonempty identities and collision diagnostics without renaming existing ASCII pages.
- [ ] R2. Markdown/wikilink relative and bundle-root paths, anchors and redirects resolve consistently in link/lint/context/merge.
- [ ] R3. Bound redirect traversal and preserve protected content while exposing backlinks from the same graph.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Bilingual page identity and Markdown edges resolve consistently

```gherkin
Scenario: AC1 — Bilingual page identity and Markdown edges resolve consistently (req: R1; R2; R3)
Given Chinese and English pages with legacy slugs, wikilinks, Markdown paths, anchors and redirects
    When link, lint, context and merge resolve references
    Then Chinese identities remain nonempty and collision safe while existing ASCII paths keep resolving
    And directed edges and backlinks identify the same targets without treating code examples as live links
```

Verification: use the task-owned E2E fixture and retain bilingual-graph.json with resolved edges and redirect-cycle diagnostics; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:54.380Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470, 0471 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Fix `resolveSlug` (`packages/kk-wiki/src/page.ts:168`), which currently strips all non-ASCII characters (turning Chinese titles into `""`), and unify link extraction/resolution in `packages/kk-wiki/src/graph.ts:69` (`extractLinks`, `buildVaultIndex`, `resolveLink`) so Chinese/Unicode identities are nonempty and collision-safe, existing ASCII slugs stay unchanged, standard Markdown links + wikilinks + anchors + redirects resolve through one graph, and code blocks/inline code/external URLs never create internal edges.

**Frozen names & contracts:**
- `resolveSlug(title: string)` (`packages/kk-wiki/src/page.ts:168`): preserves existing ASCII slug output byte-for-byte for ASCII titles; for Unicode/CJK titles, produces a nonempty deterministic normalized slug (Unicode NFKC, lowercase, preserving `\p{L}\p{N}` across scripts, hyphenating separators) with collision detection surfaced in `VaultIndex.findings` (`duplicate-slug`).
- `extractLinks(body: string)` (`packages/kk-wiki/src/graph.ts:69`): parses both `[[target|display]]` (including `#anchor`) and Markdown `[label](path#anchor)` (relative and bundle-root `/...`), while ignoring fenced code blocks, inline code spans, and external schemes (`http:`, `https:`, `mailto:`, etc.).
- `VaultIndex` (`packages/kk-wiki/src/graph.ts:37`): exposes both directed outgoing edges and reverse `backlinks` built from the single `resolveLink` resolver, plus bounded redirect resolution with cycle detection (new `FindingCode`: `'redirect-cycle'`).
- **No new CLI verb.** Existing `kk wiki link`, `kk wiki lint`, `kk wiki merge`, and `kk wiki context` consume the unified resolver while keeping their command envelopes.

**Algorithm / precedence:**
1. Link resolution precedence: (a) canonical vault-relative path (strip `#anchor`, normalize `.`/`..`), (b) declared `aliases[]` in frontmatter, (c) legacy title/slug match.
2. Redirect following: follow `redirect_to` with a visited set and bounded hop cap (e.g. max 8 hops); a cycle emits a `'redirect-cycle'` finding instead of looping.
3. Code exclusion: reuse/extend `scanLines` (`graph.ts:56`) to skip fenced code blocks (` ``` ` / `~~~`) and strip inline backtick spans before link/mention matching.
4. Inbound rewrites in `merge.ts` and `link.ts` use `resolveLink` + the `0471` guarded write seam so `user_edited` pages stay protected.

**Anti-patterns (do NOT implement):**
- Do not rename existing ASCII slugs or break legacy ASCII wikilinks.
- Do not introduce an external graph DB or separate backlink index file.
- Do not treat `http(s)://` URLs or code-fence examples as broken internal links.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/{page,graph,findings,link,lint,merge,context,index}.ts`; CLI callers in `apps/cli/src/wiki/{link,lint,maintenance,retrieval}.ts`.
- Tests: `packages/kk-wiki/tests/{page,graph,link,lint,merge,context}.test.ts`, `apps/cli/tests/wiki/{link,lint,maintenance}.test.ts` (bilingual temporary-vault E2E).
- Docs: `docs/04_DESIGN.md` (if `'redirect-cycle'` finding code or additive backlink output is surfaced).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §3. Upstream: `0470` (YAML frontmatter + `DocumentKind`), `0471` (guarded merge/link writes). Downstream consumers: `0474` (OKF Markdown links & dangling-ref tolerance), `0476` (digestion context/link validation), `0477` (Board reader navigation & backlinks), `0479` (bilingual retrieval & bounded graph expansion).

**Execution budget:** 6h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `bilingual-graph.json` with resolved edges, backlinks, and redirect-cycle diagnostics in `.spur/run/0473-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/page.ts:168` (`resolveSlug`), `packages/kk-wiki/src/graph.ts:69` (`extractLinks`), `packages/kk-wiki/src/lint.ts:15` (`lintPages`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing bilingual E2E & unit tests first (R1, R2, R3):** Add temporary-vault fixtures in `packages/kk-wiki/tests/{page,graph,link,lint,merge,context}.test.ts` covering Chinese titles, legacy ASCII slugs, duplicate-slug collisions, relative & bundle-root Markdown links, wikilinks with display text and `#anchor`, redirect chains + cycles, external URLs, and links inside fenced/inline code.
2. **Unicode-safe identity & collision detection (R1):** Update `resolveSlug` (`packages/kk-wiki/src/page.ts:168`) to preserve ASCII slugs while producing nonempty deterministic Unicode slugs, and record collisions in `buildVaultIndex`.
3. **Unified link extractor, resolver, backlinks & redirect bounds (R2, R3):** Extend `extractLinks`, `buildVaultIndex`, and `resolveLink` (`packages/kk-wiki/src/graph.ts`) to support Markdown + wikilink + anchor + alias + bounded redirect resolution, populate outgoing edges + `backlinks` from one resolver, and emit `'redirect-cycle'` in `findings.ts`/`lint.ts`.
4. **Caller integration (R2, R3):** Wire `link.ts`, `lint.ts`, `merge.ts`, and `context.ts` (and CLI callers) to consume the unified resolver while preserving `0471` `user_edited` guards.
5. **Verification & evidence:** Save `bilingual-graph.json` in `.spur/run/0473-*`; update `docs/04_DESIGN.md` if needed; run `bun test packages/kk-wiki apps/cli/tests/wiki`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15
- Upstream: 0470, 0471
- Repeated artifact root: .spur/run/0473-… (driver evidence); product durability follows the vault-local design.

### History
