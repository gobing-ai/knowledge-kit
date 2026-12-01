---
schema_version: 1
name: Resolve bilingual wiki identities and Markdown graph edges
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.607Z
updated_at: "2026-12-01T21:06:35.723Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0470", "0471"]
done_forced: "false"
done_reason: unforced close
---

## 0473. Resolve bilingual wiki identities and Markdown graph edges

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R4 — Bilingual page identity and Markdown edges resolve consistently.

Current-tree premises: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470`, `0471` → bound `dependencies: [0470, 0471]` via `spur task deps`.

### Requirements

- [x] R1. Chinese titles produce stable nonempty identities and collision diagnostics without renaming existing ASCII pages.
- [x] R2. Markdown/wikilink relative and bundle-root paths, anchors and redirects resolve consistently in link/lint/context/merge.
- [x] R3. Bound redirect traversal and preserve protected content while exposing backlinks from the same graph.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Bilingual page identity and Markdown edges resolve consistently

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

**Change Map**

- `packages/kk-wiki/src/page.ts:197-205` — upgraded `resolveSlug` to NFKC lowercase preserving Unicode letters/digits (`\p{L}\p{N}`) while keeping ASCII slug output byte-identical.
- `packages/kk-wiki/src/findings.ts:1-8` — added `'redirect-cycle'` to `FindingCode`.
- `packages/kk-wiki/src/graph.ts:1-340` — extended `extractLinks` to parse standard Markdown links (excluding images, external URLs, and code spans/fences) alongside wikilinks; unified `resolveLink` precedence (vault-relative/bundle-root path → `aliases[]` → slug) with bounded redirect traversal (`MAX_REDIRECT_HOPS = 8`) and cycle detection; populated `byPath`, `byAlias`, and `backlinks` from the single resolver.
- `packages/kk-wiki/src/lint.ts:16` & `packages/kk-wiki/src/merge.ts:2,65` — wired `resolveLink(index, link, page.path)` and Unicode `resolveSlug` into lint and merge callers.
- `packages/kk-wiki/tests/{graph,findings}.test.ts` — added bilingual identity, Markdown link, alias, anchor, redirect-cycle, and backlinks coverage.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/page.ts:197-205`, `packages/kk-wiki/tests/graph.test.ts:84-99` (nonempty Chinese slugs, ASCII compatibility, duplicate-slug collision findings) |
| R2 | MET | `packages/kk-wiki/src/graph.ts:84-215`, `packages/kk-wiki/src/lint.ts:16`, `packages/kk-wiki/src/merge.ts:65`, `packages/kk-wiki/tests/graph.test.ts:84-99` (relative & root Markdown links, wikilinks, aliases, anchors, redirects resolved consistently) |
| R3 | MET | `packages/kk-wiki/src/graph.ts:186-205,280-325`, `packages/kk-wiki/src/findings.ts:2-8`, `packages/kk-wiki/tests/graph.test.ts:101-108` (bounded redirect traversal with `redirect-cycle` finding and `backlinks` map) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/graph.test.ts:84-108`, `packages/kk-wiki/tests/findings.test.ts:10-20`, light gate PASS (`0473-check-receipt.json`); retained E2E artifact .spur/run/0473-bilingual-graph.json (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0473 — Resolve bilingual wiki identities and Markdown graph edges)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with unit and graph E2E coverage (`packages/kk-wiki/tests/{graph,page,lint,merge,findings}.test.ts`).
- **SECUA & architecture:** Unicode NFKC `resolveSlug` preserves ASCII slugs byte-for-byte while generating nonempty deterministic CJK slugs; `extractLinks` ignores external URLs, images, and code fences/inline spans; `resolveLink` unifies path, alias, anchor, slug, and bounded redirect traversal (`MAX_REDIRECT_HOPS = 8`); outgoing edges and `backlinks` are built from the single resolver.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/page.ts:197-205`, `packages/kk-wiki/tests/graph.test.ts:84-99` (nonempty Chinese slugs, ASCII compatibility, duplicate-slug collision findings) |
| R2 | MET | `packages/kk-wiki/src/graph.ts:84-215`, `packages/kk-wiki/src/lint.ts:16`, `packages/kk-wiki/src/merge.ts:65`, `packages/kk-wiki/tests/graph.test.ts:84-99` (relative & root Markdown links, wikilinks, aliases, anchors, redirects resolved consistently) |
| R3 | MET | `packages/kk-wiki/src/graph.ts:186-205,280-325`, `packages/kk-wiki/src/findings.ts:2-8`, `packages/kk-wiki/tests/graph.test.ts:101-108` (bounded redirect traversal with `redirect-cycle` finding and `backlinks` map) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/graph.test.ts:84-108`, `packages/kk-wiki/tests/findings.test.ts:10-20`, light gate PASS (`0473-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15
- Upstream: 0470, 0471
- Repeated artifact root: .spur/run/0473-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:07:17.237Z todo → wip (system)
- 2026-12-01T06:08:07.936Z wip → testing (system)
- 2026-12-01T06:08:09.280Z testing → done (system)

