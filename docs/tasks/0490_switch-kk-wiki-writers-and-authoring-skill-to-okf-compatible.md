---
schema_version: 1
name: Switch kk-wiki writers and authoring skill to OKF-compatible default output
status: done
template: feature-impl
created_at: 2026-12-03T05:37:58.245Z
updated_at: "2026-12-03T08:12:13.400Z"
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
done_forced: "false"
done_reason: unforced close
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

- [x] R2. Link writers emit relative Markdown links `[Label](./path.md)` / `[Label](../dir/path.md)` through one shared `formatRelativeMdLink`: `linkTitlesInText` and `fixLinks` (`link.ts`), `compileIndex` `index.md` entries (still byte-idempotent; `MAP.md` unchanged), `mergePages` inbound rewrite (Markdown links that resolve to the source page are rewritten to the target, `user_edited: true` inbound pages are reported in `guardedInbound` and left byte-identical) and the redirect stub `Merged into [Title](./target.md).`; `summarizePage.links` counts the Markdown links it added.
- [x] R3. `extractLinks` (`graph.ts`) extracts only Markdown links; `buildVaultIndex` records one `legacy-format` finding per body line containing `[[…]]` outside code, naming `kk wiki migrate-okf`; the page stays indexed. Lint `broken-link` messages print the link as written in Markdown form, and the `kk wiki link` report line plus the `--fix` help text show `[Surface](path)`.
- [x] R4. `plugins/kk/skills/wiki-authoring/SKILL.md` and `references/page-shapes.md`, `docs/design/kk-wiki-workspace.md`, `docs/04_DESIGN.md` (wiki surface rows / help text) and `docs/03_ARCHITECTURE.md` (I6 section, writer/link wording only) describe open `type`, structured `sources` and relative Markdown links, with no remaining flat-`sources` or wikilink-default claims (`rg -n '\[\[' plugins/kk/skills/wiki-authoring docs/design/kk-wiki-workspace.md` only shows migration/legacy mentions).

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

Writers now emit the canonical relative Markdown link, and the hot path indexes only that grammar;
legacy `[[wikilinks]]` stay indexed but surface as per-line `legacy-format` diagnostics naming
`kk wiki migrate-okf` (ADR-067 §Links).

**Shared link formatter.** `packages/kk-wiki/src/link.ts:38` adds `formatRelativeMdLink(fromPath,
targetPath, label)` (`posix.relative` from the writer's directory, `./`-prefixed unless the href
already starts with `.`, `]` escaped). `linkTitlesInText` (`link.ts:177`) gains the `fromPath`
parameter and emits through it; `Mention` (`link.ts:22`) gains `targetPath` so `fixLinks`
(`link.ts:124`) can resolve the href from the page being written. Both are exported from
`packages/kk-wiki/src/index.ts:104,131`.

**Writers.**
- `compile.ts:51` writes `- [Title](./path.md) — summary`; `oneLineSummary` (`compile.ts:17`) flattens
  both link forms so the compiled index carries no links. `MAP.md` is unchanged.
- `summarize.ts:34` passes `target.path`; `summarize.ts:66` counts links added as
  `extractLinks(linked) - extractLinks(material)` instead of counting `[[`.
- `synthesize.ts:92,107` computes the page path before linking, so a page created under
  `concepts/` gets `../` hrefs.
- `merge.ts:36` `rewriteInboundLinks` resolves each Markdown link in every non-source/target page
  (`resolveLink` → source **path**), then replaces only the matched `[label](href)` substring by
  offset, leaving other bytes untouched; guarded pages go to `guardedInbound` unchanged
  (`merge.ts:111`). The stub body is `Merged into [Title](./target.md).` (`merge.ts:137`).

**Hot path.** `graph.ts:90` `extractLinks` drops the wikilink pattern. `graph.ts:110`
`findLegacyWikilinks(body)` returns body-relative lines carrying `[[` outside code (via `scanLines`);
`legacyWikilinkFindings` (`graph.ts:117`) maps them to file-relative `legacy-format` findings for
indexed pages (`graph.ts:284`) and reserved docs (`graph.ts:239`) — the page stays indexed and its
bytes are never rewritten. `lint.ts:29` prints a broken link back in Markdown form.

**Diagnostics/help.** `apps/cli/src/wiki/link.ts:69` prints `${surface} -> [Surface](./path.md)` and
`apps/cli/src/commands/wiki.ts:217` describes `--fix` as `[Surface](path)`.

**Tests.** Writer assertions converted to relative links (`link/compile/summarize/synthesize/merge
.test.ts`), new coverage for the nested-page href and `]` label escaping (`link.test.ts`), one
`legacy-format` finding per wikilink line with no edge and byte-identical bytes
(`graph.test.ts`, `lint.test.ts`), merge skipping links that resolve elsewhere (`merge.test.ts`), and
an AC1 end-to-end pass over synthesize → summarize → merge → compile ×2 → lint
(`apps/cli/tests/wiki/maintenance.test.ts`). Fixtures in `packages/kk-wiki/tests` and
`apps/cli/tests` converted to Markdown links; `tests/fixtures/graph-retrieval-fixture.ts` converted
and `tests/artifacts/wiki-graph-retrieval/*` regenerated — verdict unchanged (`reject`), only
`meanContextBytes` moved (+10-30 B per strategy from the longer link labels) plus hashes/timings.

**Docs/skill (R4).** `plugins/kk/skills/wiki-authoring/{SKILL.md,references/page-shapes.md}` describe
open `type`, structured `sources: - id/uri` and relative Markdown links;
`docs/design/kk-wiki-workspace.md:75` states wikilinks create no edge and are legacy diagnostics;
`docs/design/kk-wiki.md` verb/frontmatter/publish rows updated to match. `docs/03_ARCHITECTURE.md`
I6 section and `docs/04_DESIGN.md` needed no wording change (they already describe relative Markdown
links, the legacy diagnostic and the `link --fix` synopsis) and the I6 "Planned" flip stays with 0491.

**Deferred.** `export-okf` keeps its own wikilink rewrite (boundary adapter, ADR-067);
`kk wiki migrate-okf` and the I6 status flip are 0491. Alias targets are still reachable only when
the href has no space (Markdown hrefs cannot carry a raw space), so an alias with spaces now needs a
path link — noted as residual risk.

Review remediation (P2 link round-trip + P3 destination encoding + P3 doc drift):

- `packages/kk-wiki/src/graph.ts` — `extractLinks` label group is now `((?:[^\]\\]|\\.)+)`, so a writer-escaped `\]` inside a label still parses; the destination is percent-decoded on extraction (`decodeHref`).
- `packages/kk-wiki/src/graph.ts` — `findLegacyWikilinks` requires the closing `]]` instead of the bare `[[` substring, so `[Draft\] Foo](./b.md)` (a Markdown link whose label starts with `[`) is no longer reported as a legacy wikilink.
- `packages/kk-wiki/src/link.ts` — `formatRelativeMdLink` percent-encodes destination characters that end a destination or open a fragment (`% ( ) < > [ ] space # ? " ' backtick`), so a spaced or bracketed vault path emits a valid CommonMark destination the hot path re-parses.
- `packages/kk-wiki/tests/link.test.ts` — round-trip test: label `Draft [beta]` on `my page.md` emits `See [Draft [beta\]](./my%20page.md) now.` and `extractLinks` returns `./my page.md`.
- `packages/kk-wiki/tests/graph.test.ts` — a body containing a `[`-leading Markdown label yields no `legacy-format` finding and still creates the inbound edge.
- `docs/design/kk-wiki.md:24,49`, `docs/03_ARCHITECTURE.md:26,504` — "wikilink graph" → "Markdown-link graph", publish row no longer claims "wikilinks intact".

Verified: `packages/kk-wiki` 204 pass / 0 fail; `bun run lint` exit 0; `apps/cli` targeted wiki + board 113 pass / 0 fail.

Review remediation round 2 (same grammar, two more surfaces):

- `packages/kk-wiki/src/graph.ts` — the Markdown-link grammar is now one exported factory, `markdownLinkPattern()` (escape-aware label, `\\.` allowed), with `decodeHref()` exported beside it, so no reader carries a private copy.
- `packages/kk-wiki/src/merge.ts` — `MD_LINK` deleted in favour of `markdownLinkPattern()`; the destination is `decodeHref()`-ed before `resolveLink`, and the label is unescaped once before re-emitting (otherwise `formatRelativeMdLink` double-escaped it). An inbound link with a `]`-bearing label or a percent-encoded spaced path is now rewritten, counted in `redirects`, and reported in `guardedInbound`.
- `packages/kk-wiki/src/link.ts` — `PROTECTED_SPANS`' Markdown-link mask is escape-aware (`[^\]\\]|\\.`), so a line already holding `[Draft [beta\] Foo](./d.md)` is masked whole and `linkTitlesInText` no longer nests a second link inside that label.
- Tests: `packages/kk-wiki/tests/merge.test.ts` (escaped-label inbound rewrite on a spaced page), and the existing link/graph round-trip cases.

Verified: `packages/kk-wiki` 205 pass / 0 fail; `bun run lint` exit 0; `apps/cli` targeted wiki + board 106 pass / 0 fail.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R2 | MET | One shared formatter `formatRelativeMdLink(fromPath,targetPath,label)` (`packages/kk-wiki/src/link.ts:39-43`) with `encodeHref` (`:46-51`), exported `packages/kk-wiki/src/index.ts:131`; `linkTitlesInText(…, fromPath)` `packages/kk-wiki/src/link.ts:181-195` with `Mention.targetPath` `:22-31`; `fixLinks`/`rewriteBody` `:115-152`; `compileIndex` writes `- [Title](./path.md) — summary` (`packages/kk-wiki/src/compile.ts:51`) with `MAP.md` untouched (`:55-62`) and byte-identical consecutive renders (`packages/kk-wiki/tests/compile.test.ts:52`, `apps/cli/tests/wiki/maintenance.test.ts:85-87`); `mergePages` rewrites inbound links through the shared grammar — escaped-label parse, `decodeHref` before `resolveLink`, label unescaped once then re-emitted (`packages/kk-wiki/src/merge.ts:36-68`) — keeps `user_edited` inbound bytes and lists them (`:113-116`), stub `Merged into [Title](./target.md).` (`:136`); `summarizePage.links` counts the Markdown links added (`packages/kk-wiki/src/summarize.ts:66`, target path passed at `:34`); `synthesizePage` computes the page path before linking (`packages/kk-wiki/src/synthesize.ts:92`, `:107`). Probes this visit: escaped label + percent-encoded spaced destination rewritten, counted (`redirects: 1`), and reported in `guardedInbound` for a `user_edited` holder; plain and escaped links on one line both rewritten with the code span and a foreign link untouched; `linkTitlesInText` idempotent over its own output; compile from a `]`-bearing title renders and re-indexes with zero findings. Only the advisory label/escape edge cases (findings 1, 2, 4) remain. |
| R3 | MET | `extractLinks` keeps only the Markdown grammar, through the one escape-aware factory and a decoded destination (`packages/kk-wiki/src/graph.ts:103`, `:108-124`); `findLegacyWikilinks` returns body-relative lines requiring the closing `]]` (`:127-133`); `legacyWikilinkFindings` maps them to file-relative `legacy-format` findings naming `kk wiki migrate-okf` (`:136-144`), applied to indexed pages (`:303`) and reserved docs (`:258`), page stays indexed; `broken-link` message prints `[surface](target)` (`packages/kk-wiki/src/lint.ts:29`); CLI report line `apps/cli/src/wiki/link.ts:68-71`, `--fix` help `apps/cli/src/commands/wiki.ts:217`. Verified independently on a real vault this visit: `[[other\|Other Title]]` + `[[third]]` on consecutive body lines with `` `[[code]]` `` → exactly 2 findings at file lines 7 and 8, `links: []`, `inbound === 0` on both targets, bytes unchanged, page indexed; a `[`-leading Markdown label → 0 findings and the edge present (`packages/kk-wiki/tests/graph.test.ts:59-67`). |
| R4 | MET | `plugins/kk/skills/wiki-authoring/SKILL.md:29-31`, `:50-53`; `references/page-shapes.md:3-4`, `:14-16`, `:19-22`, `:39-40`; `docs/design/kk-wiki-workspace.md:73-77`; `docs/design/kk-wiki.md:24`, `:45`, `:49`, `:112-116`; `docs/03_ARCHITECTURE.md:26`, `:83`, `:504`. R4's grep (`rg -n '\[\[' plugins/kk/skills/wiki-authoring docs/design/kk-wiki-workspace.md`, re-run this visit) returns only the four legacy/migration mentions (`SKILL.md:53`, `page-shapes.md:22`, `:40`, `kk-wiki-workspace.md:75`); AC3's second grep matches only `kk-wiki-workspace.md:58` (`concept\|entity\|source\|index` path vocabulary, unchanged) and those four. `docs/04_DESIGN.md` carries no wiki link-form or flat-`sources` claim; the I6 "Planned" flip stays with 0491. Finding 6 is the one leftover claim in `01_PRD.md`, outside R4's enumerated surfaces. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Wiki writers and authoring skill emit OKF-compatible format by default | MET | test | The scenario holds end-to-end over a temp vault with `concepts/`, `entities/`, a `user_edited` inbound page and authored material: relative Markdown links, zero `broken-link`, zero `legacy-format`, no `[[` in any written body, byte-identical second compile, `guardedInbound: ['concepts/gamma.md']` with exact bytes, resolving redirect stub — `apps/cli/tests/wiki/maintenance.test.ts:67-108`; unit equivalents `packages/kk-wiki/tests/{synthesize,summarize,link,compile,merge}.test.ts` incl. the new escaped-label merge case `packages/kk-wiki/tests/merge.test.ts:78-91`. Independently probed this visit: writer output for a `]`-bearing title on a spaced path round-trips through the index, is rewritten by merge (`redirects: 1`), and is left byte-identical plus reported in `guardedInbound` when guarded; `linkTitlesInText` output re-parses, resolves and is idempotent; `compileIndex` output re-indexes with zero findings. Caveat carried as finding 5: a title beginning with `[` writes a legal link containing the `[[` substring, so the "no `[[`" check must key on `]]`. |
| AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics | MET | test | Page with `[[other]]` outside code and `` `[[code]]` `` inside inline code yields exactly one `legacy-format` finding naming `kk wiki migrate-okf` at the file-relative line, no edge (`inbound === 0`), page still indexed, bytes unchanged — `packages/kk-wiki/tests/graph.test.ts:70-79`; `lint` reports `legacy-format` and no `broken-link` without touching the file — `packages/kk-wiki/tests/lint.test.ts:60-69`; re-probed this visit on a real vault with `[[other\|Other Title]]` + `[[third]]` → 2 findings at file lines 7-8, 0 links, bytes identical, `lintPages` reporting the same two only. |
| AC3 — Authority ADR and design surfaces are updated in lockstep | MET | command | Skill + docs land in the same working-tree diff as the writer change (38 files, one commit unit); both AC3 greps re-run this visit return only legacy/migration wording (`SKILL.md:53`, `page-shapes.md:22`, `:40`, `kk-wiki-workspace.md:75`, plus `:58` path vocabulary that predates this task); `bun run lint` → exit 0 this visit (biome + every workspace `typecheck`, incl. `@gobing-ai/knowledge-kit`), which carries the T3 help-text rule over the `--fix` synopsis change `apps/cli/src/commands/wiki.ts:217`. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0490 (Switch kk-wiki writers and authoring skill to OKF-compatible default output)
**Scope:** uncommitted working-tree diff on `sp/runall-i6-3a76` vs `9095e0d8` — 38 files: `packages/kk-wiki/src/{link,compile,merge,summarize,synthesize,graph,lint,index}.ts`, `apps/cli/src/wiki/link.ts`, `apps/cli/src/commands/wiki.ts`, 20 test files, `tests/fixtures/graph-retrieval-fixture.ts` + the regenerated artifact, `plugins/kk/skills/wiki-authoring/*`, `docs/design/kk-wiki{,-workspace}.md`, `docs/03_ARCHITECTURE.md`, task doc. 0489 is committed and excluded. Third (re-certification) visit; this round's remediation touched exactly four files (`packages/kk-wiki/src/{graph,link,merge}.ts`, `packages/kk-wiki/tests/merge.test.ts` — mtimes 2026-12-03 00:01–00:02). Read-only: no source or test edits.
**Dimensions:** functional, correctness, security, efficiency, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition |
|---|----------|-----------|---------|----------|-------------|
| 1 | P4 (advisory) | correctness | `oneLineSummary` keeps a private, non-escape-aware link flattener, so a first prose line whose link has an escaped label leaks a raw link fragment into the compiled index. Probed: page `sum.md` with body `see [Karakeep [beta\]](./k.md) here and [D](./d.md) too` renders `- [Sum](./sum.md) — see [Karakeep [beta\]](./k.md) here and D too` — the plain link is flattened, the escaped one is not, contradicting the "index stays link-clean" comment above it. Carried from the previous visit; cosmetic (the fragment still resolves, no finding raised). One line to fix with `markdownLinkPattern()`. | `packages/kk-wiki/src/compile.ts:23` | ACCEPTED |
| 2 | P4 (advisory) | correctness | Label escape/unescape is not a matched pair: `formatRelativeMdLink` escapes only `]`, merge unescapes any `\X` before re-emitting, so a title carrying a literal backslash loses that backslash and gains a space on a rewritten inbound link. Probed: `formatRelativeMdLink('x.md','t.md','A \ B')` → `[A \ B](./t.md)`; after `mergePages` the body reads `[A  B](./b.md)`. No resolution or lint impact (href drives resolution), no such title in the corpus. Symmetric one-liner: escape `\` alongside `]` in the emitter. | `packages/kk-wiki/src/link.ts:42`; `packages/kk-wiki/src/merge.ts:47` | ACCEPTED |
| 3 | P4 (advisory) | usability | Class sweep result: the only other private copy of the Markdown-link grammar in the app is the Board page renderer (label class `[^\]]+`, not escape-aware), so a writer-emitted escaped-label link renders with the escape leaked and the bracket lost — probed `renderSafeInertHtml('see [Karakeep [beta\]](./my%20page.md) here')` → `<a href="./my%20page.md" …>Karakeep [beta\</a>` (the plain form renders identically to before). Display only, the link still navigates, and the file is untouched by this diff. One line to reuse `markdownLinkPattern()` + unescape the label. Publisher-side copies (`plugins/publishings/*`, `plugins/kk/scripts/daily-stages.ts`) are host-format adapters fed by external Markdown, outside R2–R4. | `apps/cli/src/board/wiki.ts:95` | ACCEPTED |
| 4 | P4 (advisory) | correctness | An anchor fragment is dropped when an inbound link into the merge source is rewritten: probed `see [Alpha](./a.md#section-b) here` → `see [Alpha](./b.md) here`. R2/Design mandate replacing the href with `formatRelativeMdLink(page.path, target.path, label)`, which carries no fragment, and the link still resolves (the section lives in the target now). Pre-existing from the initial implementation, not this round. | `packages/kk-wiki/src/merge.ts:58` | ACCEPTED |
| 5 | P4 (advisory) | usability | A title beginning with `[` still writes a body containing the `[[` substring: probed `we discussed [[Draft\] Foo](./draft.md) today.` — a legal single link that `extractLinks` parses (`{target:'./draft.md', surface:'[Draft\\] Foo'}`), `findLegacyWikilinks` does not report (`]]` never closes), the inbound edge is created and the vault raises zero findings. AC1's literal "no `[[`" clause therefore holds for its Given; a future check must key on `]]`/`findLegacyWikilinks`. Carried. | `packages/kk-wiki/src/graph.ts:131`; `packages/kk-wiki/tests/graph.test.ts:59-67` | ACCEPTED |
| 6 | P4 (advisory) | usability | Carried: one instance of the old link-form claim survives in a live authority document — `docs/01_PRD.md:77` still lists "wikilink graph". It is outside R4's enumerated surfaces (skill dir, `kk-wiki-workspace.md`, `04_DESIGN.md`, `03` I6), so R4's grep passes; sweep item for 0491's shipped-wording pass. | `docs/01_PRD.md:77` | ACCEPTED |
| 7 | P4 (advisory) | efficiency | `mergePages`' inbound rewrite stays O(pages × links) index work (one `resolveLink` per Markdown link per page) rather than O(bytes); immaterial on the 46-page corpus, no large-vault measurement. Unchanged. | `packages/kk-wiki/src/merge.ts:36-68` | ACCEPTED |
| 8 | P4 (advisory) | — | Carried: the regenerated benchmark artifact still pairs `gitHead: 9095e0d8…` (the 0489 commit) with the working-tree `fixtureModuleSha256`; the fixture hash, not `gitHead`, is the verifiable pin. Metrics moved as Solution describes and the verdict is still REJECT. | `packages/kk-wiki/tests/artifacts/wiki-graph-retrieval/wiki-graph-retrieval-comparison.json:8`, `:11` | ACCEPTED |
| 9 | P4 (advisory) | — | Carried, environment-caused, untouched by this diff: `capability.unavailable: provisioned video-gen Python environment` in the audio normalize error-path case and the shared-deadline case (107 pass / 2 fail in `apps/cli` targeted run this visit). | `apps/cli/tests/wiki-normalize-audio.e2e.test.ts:183`, `apps/cli/tests/wiki/normalization.test.ts:172` | ACCEPTED |
| 10 | P4 (advisory) | — | The new merge test pins the escaped-label rewrite and the single-escape re-emit, but not the encoded-destination form nor the `redirects`/`guardedInbound` halves of that shape (its fixture href is `./a.md`, and the guarded variant uses a plain label). Both are proven this visit by probe, so this is a coverage note, not a behaviour gap: adding `%20` to that fixture's href plus `expect(result.redirects).toBe(1)` / a `user_edited` sibling would lock it. | `packages/kk-wiki/tests/merge.test.ts:78-91`, `:93-103` | ACCEPTED |
| 11 | P4 (advisory) | usability | Task bookkeeping still pending: R2–R4 checkboxes unchecked and `### Testing` holds only its placeholder comment. F1/F4 gate `done`; the code-level evidence lives in this report. Owned by the verify/test step, not by this review. | `docs/tasks/0490_switch-kk-wiki-writers-and-authoring-skill-to-okf-compatible.md:41-43`, `:194-196` | OPEN (blocks `done`, not this review) |

**Remediation verified for the previous visit's two open findings (independent read-only probes in `/tmp`, no repo writes).** (a) The P2 is closed on both halves. One exported factory now owns the grammar — `markdownLinkPattern()` with the escape-aware label `((?:[^\]\\]|\\.)+)` plus the `decodeHref()` beside it (`packages/kk-wiki/src/graph.ts:90`, `:103`) — and `merge.ts` imports both, deleting its private `MD_LINK` (`packages/kk-wiki/src/merge.ts:1`, `:45`, `:50`, `:58`). End-to-end against a real vault holding a `]`-bearing title on a spaced path (`source dir/alpha page.md`, holder `my page.md`, body = actual `linkTitlesInText` output `we use [Alpha [beta\]](./source%20dir/alpha%20page.md) daily.`): the index resolves the edge, `mergePages` returns `redirects: 1`, `rewritten: ['my page.md']`, and the body becomes `we use [Alpha [beta\]](./tgt.md) daily.` — exactly one escape on re-emit, no `\\]`. With the holder `user_edited: true`: `redirects: 0`, `rewritten: []`, `guardedInbound: ['my page.md']`, holder body byte-identical. A multi-link line confirms per-line edit ordering and non-target safety: `plain [Alpha](../b.md) and escaped [Alpha [beta\]](../b.md) together`, the `code` span and an `elsewhere [Other](../other%20page.md)` link untouched. (b) The P3 is closed: `PROTECTED_SPANS`' Markdown mask is escape-aware (`packages/kk-wiki/src/link.ts:64`), so `linkTitlesInText` over an existing escaped-label line — with another page title (`Foo Bar baz`) inside that label — returns the input unchanged (`See [Draft [beta\] Foo Bar baz qux](./d.md) now.`), no nested link, and the re-index reports the single `./d.md` link. (c) The legacy path is intact: a real page with `[[other|Other Title]]` and `[[third]]` on consecutive lines and `` `[[code]]` `` in inline code yields exactly two `legacy-format` findings at file lines 7 and 8 naming `kk wiki migrate-okf`, `links: []`, `inbound === 0` on both targets, the page still indexed, and byte-identical file; `lintPages` reports the same two findings and nothing else for that vault. (d) Class sweep: every resolver-side reader in `packages/kk-wiki` (index build, lint, merge, summarize's link count, okf import) now goes through `extractLinks`/`markdownLinkPattern`; the remaining private copies are finding 1 (a flattener) and finding 3 (the Board renderer).

##### Functional Traceability

`R1` is intentionally absent from this task (removed by the 2026-12-02 refinement with no renumbering, since structured `sources` producers compile only against 0489's schema).

| Req | Status | Evidence |
|-----|--------|----------|
| R2 | MET | One shared formatter `formatRelativeMdLink(fromPath,targetPath,label)` (`packages/kk-wiki/src/link.ts:39-43`) with `encodeHref` (`:46-51`), exported `packages/kk-wiki/src/index.ts:131`; `linkTitlesInText(…, fromPath)` `packages/kk-wiki/src/link.ts:181-195` with `Mention.targetPath` `:22-31`; `fixLinks`/`rewriteBody` `:115-152`; `compileIndex` writes `- [Title](./path.md) — summary` (`packages/kk-wiki/src/compile.ts:51`) with `MAP.md` untouched (`:55-62`) and byte-identical consecutive renders (`packages/kk-wiki/tests/compile.test.ts:52`, `apps/cli/tests/wiki/maintenance.test.ts:85-87`); `mergePages` rewrites inbound links through the shared grammar — escaped-label parse, `decodeHref` before `resolveLink`, label unescaped once then re-emitted (`packages/kk-wiki/src/merge.ts:36-68`) — keeps `user_edited` inbound bytes and lists them (`:113-116`), stub `Merged into [Title](./target.md).` (`:136`); `summarizePage.links` counts the Markdown links added (`packages/kk-wiki/src/summarize.ts:66`, target path passed at `:34`); `synthesizePage` computes the page path before linking (`packages/kk-wiki/src/synthesize.ts:92`, `:107`). Probes this visit: escaped label + percent-encoded spaced destination rewritten, counted (`redirects: 1`), and reported in `guardedInbound` for a `user_edited` holder; plain and escaped links on one line both rewritten with the code span and a foreign link untouched; `linkTitlesInText` idempotent over its own output; compile from a `]`-bearing title renders and re-indexes with zero findings. Only the advisory label/escape edge cases (findings 1, 2, 4) remain. |
| R3 | MET | `extractLinks` keeps only the Markdown grammar, through the one escape-aware factory and a decoded destination (`packages/kk-wiki/src/graph.ts:103`, `:108-124`); `findLegacyWikilinks` returns body-relative lines requiring the closing `]]` (`:127-133`); `legacyWikilinkFindings` maps them to file-relative `legacy-format` findings naming `kk wiki migrate-okf` (`:136-144`), applied to indexed pages (`:303`) and reserved docs (`:258`), page stays indexed; `broken-link` message prints `[surface](target)` (`packages/kk-wiki/src/lint.ts:29`); CLI report line `apps/cli/src/wiki/link.ts:68-71`, `--fix` help `apps/cli/src/commands/wiki.ts:217`. Verified independently on a real vault this visit: `[[other\|Other Title]]` + `[[third]]` on consecutive body lines with `` `[[code]]` `` → exactly 2 findings at file lines 7 and 8, `links: []`, `inbound === 0` on both targets, bytes unchanged, page indexed; a `[`-leading Markdown label → 0 findings and the edge present (`packages/kk-wiki/tests/graph.test.ts:59-67`). |
| R4 | MET | `plugins/kk/skills/wiki-authoring/SKILL.md:29-31`, `:50-53`; `references/page-shapes.md:3-4`, `:14-16`, `:19-22`, `:39-40`; `docs/design/kk-wiki-workspace.md:73-77`; `docs/design/kk-wiki.md:24`, `:45`, `:49`, `:112-116`; `docs/03_ARCHITECTURE.md:26`, `:83`, `:504`. R4's grep (`rg -n '\[\[' plugins/kk/skills/wiki-authoring docs/design/kk-wiki-workspace.md`, re-run this visit) returns only the four legacy/migration mentions (`SKILL.md:53`, `page-shapes.md:22`, `:40`, `kk-wiki-workspace.md:75`); AC3's second grep matches only `kk-wiki-workspace.md:58` (`concept\|entity\|source\|index` path vocabulary, unchanged) and those four. `docs/04_DESIGN.md` carries no wiki link-form or flat-`sources` claim; the I6 "Planned" flip stays with 0491. Finding 6 is the one leftover claim in `01_PRD.md`, outside R4's enumerated surfaces. |

##### Acceptance Criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — Wiki writers and authoring skill emit OKF-compatible format by default | MET | test + command + manual-review | The scenario holds end-to-end over a temp vault with `concepts/`, `entities/`, a `user_edited` inbound page and authored material: relative Markdown links, zero `broken-link`, zero `legacy-format`, no `[[` in any written body, byte-identical second compile, `guardedInbound: ['concepts/gamma.md']` with exact bytes, resolving redirect stub — `apps/cli/tests/wiki/maintenance.test.ts:67-108`; unit equivalents `packages/kk-wiki/tests/{synthesize,summarize,link,compile,merge}.test.ts` incl. the new escaped-label merge case `packages/kk-wiki/tests/merge.test.ts:78-91`. Independently probed this visit: writer output for a `]`-bearing title on a spaced path round-trips through the index, is rewritten by merge (`redirects: 1`), and is left byte-identical plus reported in `guardedInbound` when guarded; `linkTitlesInText` output re-parses, resolves and is idempotent; `compileIndex` output re-indexes with zero findings. Caveat carried as finding 5: a title beginning with `[` writes a legal link containing the `[[` substring, so the "no `[[`" check must key on `]]`. |
| AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics | MET | test + command | Page with `[[other]]` outside code and `` `[[code]]` `` inside inline code yields exactly one `legacy-format` finding naming `kk wiki migrate-okf` at the file-relative line, no edge (`inbound === 0`), page still indexed, bytes unchanged — `packages/kk-wiki/tests/graph.test.ts:70-79`; `lint` reports `legacy-format` and no `broken-link` without touching the file — `packages/kk-wiki/tests/lint.test.ts:60-69`; re-probed this visit on a real vault with `[[other\|Other Title]]` + `[[third]]` → 2 findings at file lines 7-8, 0 links, bytes identical, `lintPages` reporting the same two only. |
| AC3 — Authority ADR and design surfaces are updated in lockstep | MET | command + static-ref | Skill + docs land in the same working-tree diff as the writer change (38 files, one commit unit); both AC3 greps re-run this visit return only legacy/migration wording (`SKILL.md:53`, `page-shapes.md:22`, `:40`, `kk-wiki-workspace.md:75`, plus `:58` path vocabulary that predates this task); `bun run lint` → exit 0 this visit (biome + every workspace `typecheck`, incl. `@gobing-ai/knowledge-kit`), which carries the T3 help-text rule over the `--fix` synopsis change `apps/cli/src/commands/wiki.ts:217`. |

**Verification run in this visit (fresh, branch `sp/runall-i6-3a76`, working tree = the diff):**
- `bun run lint` → exit 0 (biome check + every workspace `typecheck`, incl. `@gobing-ai/video-gen`, `@gobing-ai/kk-board`, `@gobing-ai/knowledge-kit`).
- `cd packages/kk-wiki && bun test` → 205 pass / 0 fail / 657 `expect()` calls across 31 files (1.05 s).
- `cd apps/cli && bun test tests/wiki tests/board/wiki.test.ts tests/board/wiki-computations.test.ts` → 107 pass / 2 fail; both fail with `capability.unavailable: provisioned video-gen Python environment` in files untouched by this diff (finding 9).
- Read-only probes in `/tmp` (no repo writes, no source or test edits): merge of a writer-emitted escaped-label link on a spaced path (rewritten, `redirects: 1`, then `guardedInbound` + byte-identical bytes for the guarded variant); multi-link line with code span and foreign link; label with a literal backslash (finding 2); anchor fragment (finding 4); `oneLineSummary` flattener (finding 1); a real legacy `[[slug|Title]]` vault through `buildVaultIndex` + `lintPages` (2 findings, 0 edges, bytes identical, page indexed); `findLegacyWikilinks` on a `[`-leading label (finding 5); `renderSafeInertHtml` on an escaped-label link (finding 3).

**Next:** none blocking — 0490 is certifiable. Findings 1–3 are three one-line grammar/copy alignments (`compile.ts` flattener, `formatRelativeMdLink` backslash escaping, the Board renderer) worth folding into 0491's `migrate-okf` pass; finding 11's bookkeeping is the verify/test step's.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T07:42:06.433Z todo → wip (system)
- 2026-12-03T08:12:12.228Z wip → testing (system)
- 2026-12-03T08:12:13.394Z testing → done (system)

