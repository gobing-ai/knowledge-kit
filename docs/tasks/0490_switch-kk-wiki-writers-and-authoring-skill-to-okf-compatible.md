---
schema_version: 1
name: Switch kk-wiki writers and authoring skill to OKF-compatible default output
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.245Z
updated_at: "2026-12-03T06:22:34.930Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - writers
  - skill
  - docs
estimate_hours: 6

dependencies: ["0489"]
---

## 0490. Switch kk-wiki writers and authoring skill to OKF-compatible default output

### Background

Implements: R2 — Wiki writers and authoring skill emit OKF-compatible format by default; R4 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics (the `[[wikilink]]` half, moved here from 0489); R6 — Authority ADR and design surfaces are updated in lockstep.

Runs after 0489 (canonical schema, structured `sources`, Board unification). Every link writer still emits wikilinks: `linkTitlesInText`/`fixLinks` (`packages/kk-wiki/src/link.ts:165-175`) → `[[slug|Title]]`, `compileIndex` (`compile.ts:44`) → `- [[slug|Title]] — …`, `mergePages` (`merge.ts:72-81,103`) rewrites inbound `[[…]]` and writes `Merged into [[slug|Title]].`; `summarizePage` counts links by `[[` (`summarize.ts:66`). The hot path extracts both forms (`graph.ts:95-116`). This task switches the writers to relative Markdown links, then drops wikilink extraction from the hot path in favour of a `legacy-format` diagnostic, and syncs the skill and docs.

**Refine corrections (2026-12-02)**
- R1 "update `renderPage`, `synthesize.ts`, `summarize.ts`, `write-verbs.ts` to emit structured `sources`" → that cannot compile apart from 0489's schema change (string-typed producers) → moved to 0489 R1/R5; `summarize.ts` writes no `sources` at all. R1 here is removed (gap left, no renumbering).
- `[[wikilink]]` hot-path extraction removal and its `legacy-format` diagnostic were in 0489 R3 → moved here, after the writers switch, so the suite stays green per task.
- `linkTitlesInText(index, text)` has no origin path, so it cannot form relative hrefs → signature gains `fromPath` (Design).
- Missed wikilink emitters: `apps/cli/src/wiki/link.ts:69` (`-> [[slug]]` report line), `apps/cli/src/commands/wiki.ts:217` (`--fix` help text), `lint.ts:28` (`[[target]] resolves to no page` message), `plugins/kk/skills/wiki-authoring/references/page-shapes.md:37` → added to R2/R3/R4.
- Design said `compile` writes "canonical path mappings in `MAP.md`" → `MAP.md` already writes plain `path → slug` lines (`compile.ts:51-56`), with no links → `MAP.md` output is unchanged.
- Feature R6 lists `docs/03_ARCHITECTURE.md`, which R4 omitted → added. 03's I6 section is headed "Planned" (`03_ARCHITECTURE.md:81`); the flip to shipped wording belongs to 0491 (last task, owns `migrate-okf`), so this task updates only the writer/link wording.
- `packages/kk-wiki/tests/fixtures/graph-retrieval-fixture.ts` has 21 wikilinks feeding the committed `tests/artifacts/wiki-graph-retrieval/wiki-graph-retrieval-comparison.json` → fixture conversion + artifact regeneration added to the Plan.
- Estimate 5h → 6h (hot-path change and ~29 test files with wikilink fixtures, minus the producers that moved to 0489).

### Requirements

- [ ] R2. Link writers emit relative Markdown links `[Label](./path.md)` / `[Label](../dir/path.md)` through one shared `formatRelativeMdLink`: `linkTitlesInText` and `fixLinks` (`link.ts`), `compileIndex` `index.md` entries (still byte-idempotent; `MAP.md` unchanged), `mergePages` inbound rewrite (Markdown links that resolve to the source page are rewritten to the target, `user_edited: true` inbound pages are reported in `guardedInbound` and left byte-identical) and the redirect stub `Merged into [Title](./target.md).`; `summarizePage.links` counts the Markdown links it added.
- [ ] R3. `extractLinks` (`graph.ts`) extracts only Markdown links; `buildVaultIndex` records one `legacy-format` finding per body line containing `[[…]]` outside code, naming `kk wiki migrate-okf`; the page stays indexed. Lint `broken-link` messages print the link as written in Markdown form, and the `kk wiki link` report line plus the `--fix` help text show `[Surface](path)`.
- [ ] R4. `plugins/kk/skills/wiki-authoring/SKILL.md` and `references/page-shapes.md`, `docs/design/kk-wiki-workspace.md`, `docs/04_DESIGN.md` (wiki surface rows / help text) and `docs/03_ARCHITECTURE.md` (I6 section, writer/link wording only) describe open `type`, structured `sources` and relative Markdown links, with no remaining flat-`sources` or wikilink-default claims (`rg -n '\[\[' plugins/kk/skills/wiki-authoring docs/design/kk-wiki-workspace.md` only shows migration/legacy mentions).

Out of scope: schema, source producers and Board (0489); `kk wiki migrate-okf` and the final "shipped" flip of 03/04 I6 status (0491); `export-okf`'s wikilink rewrite (stays as a boundary adapter, ADR-067); `import-okf`'s dangling-link check (uses `extractLinks`, inherits the change).

### Acceptance Criteria

```gherkin
Scenario: AC1 — Wiki writers and authoring skill emit OKF-compatible format by default
  Given a temp vault with pages in `concepts/` and `entities/`, one `user_edited: true` page linking the merge source, and authored material mentioning existing titles
  When synthesize, summarize, `link --fix`, compile (twice) and merge run (`packages/kk-wiki/tests/{synthesize,summarize,link,compile,merge}.test.ts`, `apps/cli/tests/wiki/*`)
  Then written bodies contain relative Markdown links that `buildVaultIndex` resolves with zero `broken-link` and zero `legacy-format` findings, and no `[[`
  And the second compile is byte-identical, merge leaves the `user_edited` inbound page byte-identical and lists it in `guardedInbound`, and the redirect stub resolves to the target

Scenario: AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics
  Given a canonical page whose body contains `[[other]]` outside code and `` `[[code]]` `` inside inline code
  When `buildVaultIndex` and `lintPages` run (`packages/kk-wiki/tests/graph.test.ts`, `lint.test.ts`)
  Then exactly one `legacy-format` finding names `kk wiki migrate-okf` at that line, no edge is created for `[[other]]`, and the file is unchanged

Scenario: AC3 — Authority ADR and design surfaces are updated in lockstep
  Given ADR-067 and `docs/design/kk-wiki-okf-default.md`
  When the skill and docs are updated in the same commit as the writer change
  Then `rg -n 'concept\|entity\|source\|index|\[\[' plugins/kk/skills/wiki-authoring docs/design/kk-wiki-workspace.md` returns only legacy/migration mentions and `bun run lint` (rules incl. T3) passes
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-03T06:22:34.615Z

- **Wikilink extraction removed here, not in 0489** — closed: it has to land in the same change that stops writers emitting wikilinks, or the graph loses edges in between.
- **Legacy wikilink page: index or exclude?** — closed: keep it indexed and record `legacy-format` per line. Unlike flat `sources`, a stray wikilink carries no provenance risk, so excluding the page would only add orphan noise.
- **`compile` and `MAP.md`** — closed: `MAP.md` is unchanged (it has no links). `index.md` entries use `./<path>` from the vault root.
- **Link label** — closed: `linkTitlesInText`/`fixLinks` keep the matched prose surface as the label. Compile, merge and the redirect stub use the target title.

### Design

**What / why.** Writers emit the canonical link form (ADR-067 §Links), then the hot path indexes only that form, so `buildVaultIndex` has one link grammar and legacy wikilinks become an explicit migration diagnostic.

**Frozen names (`packages/kk-wiki/src/link.ts`, exported via `index.ts`).**
```ts
/** `[label](href)` where href = posix.relative(dirname(fromPath), targetPath), prefixed './' when it does not start with '.'. */
export function formatRelativeMdLink(fromPath: string, targetPath: string, label: string): string;
export function linkTitlesInText(index: VaultIndex, text: string, fromPath: string): string;  // fromPath = page being written
```
Callers: `synthesize.ts` passes the created/existing page path (computed before linking), `summarize.ts` passes `target.path`, `fixLinks` passes the page path, `compile.ts` passes `'index.md'`, `merge.ts` passes each rewritten page's path (and the source path for the stub). Labels containing `]` are escaped as `\]`.

**Algorithms.**
- `linkTitlesInText`/`fixLinks`: unchanged matching and masking (`PROTECTED_SPANS` keeps masking both forms, so existing links are never double-wrapped); only the replacement string changes. `Mention` keeps `slug`, gains `targetPath`.
- `mergePages` inbound rewrite: for each non-source/target page, scan `extractLinks(page.body)`; a link whose `resolveLink` hit is the source page (by path, not slug) gets its href replaced by `formatRelativeMdLink(page.path, target.path, <same label>)`. Apply edits by exact `[label](href)` substring on the matched line, so other bytes stay untouched. `user_edited` pages → `guardedInbound`, unchanged.
- `extractLinks`: delete the `wikiPattern` loop. Export `findLegacyWikilinks(body): number[]` (body-relative lines, code-masked via `scanLines`); `buildVaultIndex` maps it to file-relative lines → `legacy-format` findings for `kind === 'page'` and reserved docs alike.
- `summarizePage.links`: count of links added = `extractLinks(linked).length - extractLinks(material).length`.

**Primary files.** `packages/kk-wiki/src/{link,compile,merge,summarize,synthesize,graph,lint,index}.ts`, `apps/cli/src/wiki/link.ts`, `apps/cli/src/commands/wiki.ts`, `plugins/kk/skills/wiki-authoring/{SKILL.md,references/page-shapes.md}`, `docs/design/kk-wiki-workspace.md`, `docs/04_DESIGN.md`, `docs/03_ARCHITECTURE.md`, test fixtures incl. `packages/kk-wiki/tests/fixtures/graph-retrieval-fixture.ts`.

**Anti-patterns.** No `wiki.format`/legacy-writer switch; no wikilink fallback in `resolveLink`; no slug-only hrefs (`[x](slug)`), which are always path-relative `.md`; don't rewrite unrelated bytes during merge; don't change `MAP.md`.

**Invariants.** `user_edited: true` bodies are never overwritten; `compile` is byte-idempotent; `export-okf` stays non-destructive and refuses targets inside `contentDir`.

**Dependencies / handoff.** Assumes from 0489: `WikiSourceRef`, `legacy-format` `FindingCode`, structured-ref producers, Board on the index. Leaves for 0491: `formatRelativeMdLink` (migration reuses it to write hrefs) and `findLegacyWikilinks` (dry-run detection); 0491 owns its own `[[…]]` parser and resolver because legacy pages are outside the index.

**Rejected.** A runtime legacy-format writer switch (dual-format, ADR-067); keeping wikilink extraction "for compatibility" (keeps the dual grammar in the hot path indefinitely).

### Plan

1. Failing tests (R2, R3): writer output assertions in `synthesize/summarize/link/compile/merge.test.ts` (relative links, idempotent compile, guarded merge, redirect stub), `graph.test.ts`/`lint.test.ts` (wikilink → `legacy-format`, no edge, inline-code exemption), and `apps/cli/tests/wiki/*` for the link report line.
2. `link.ts`: `formatRelativeMdLink`, `linkTitlesInText(…, fromPath)`, `fixLinks`; update callers in `synthesize.ts`, `summarize.ts`. (R2)
3. `compile.ts`, `merge.ts` rewrite and stub. (R2)
4. `graph.ts`: drop wikilink extraction, add `findLegacyWikilinks` + `legacy-format`; `lint.ts` message; CLI report line + help text. (R3)
5. Convert wikilink fixtures in `packages/kk-wiki/tests` and `apps/cli/tests` to Markdown links (keep `[[` only in legacy-diagnostic tests); convert `graph-retrieval-fixture.ts`, rerun its runner, and commit the regenerated comparison JSON if metrics move. Note any metric shift in Solution.
6. Docs/skill sync (R4) in the same commit; T3 for help-text change.
7. Verify: `bun run lint`, `bun run test` (exit 0), `bun run build`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
