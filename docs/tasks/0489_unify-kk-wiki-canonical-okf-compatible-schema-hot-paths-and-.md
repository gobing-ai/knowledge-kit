---
schema_version: 1
name: Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader
status: done
template: feature-impl
created_at: 2026-12-03T05:37:58.228Z
updated_at: "2026-12-03T07:29:38.834Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - schema
  - board
estimate_hours: 7

done_forced: "false"
done_reason: unforced close
---

## 0489. Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader

### Background

Implements: R1 — OKF-compatible pages index natively without schema rejection; R4 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics (the flat-`sources` half; the `[[wikilink]]` half moves to 0490 — see corrections).

ADR-067 and `docs/design/kk-wiki-okf-default.md` unify `packages/kk-wiki` around one canonical OKF-compatible native representation (open `type: string`, structured `sources: WikiSourceRef[]`, optional `updated_at`, KK operational fields `user_edited`/`merged_from`/`redirect_to`, arbitrary YAML extensions). Today `PageFrontmatterSchema` (`packages/kk-wiki/src/page.ts:39-49`) pins `type` to a 4-value enum, `sources` to `string[]` and requires `updated_at`, so `buildVaultIndex` (`graph.ts:241-258`) drops imported OKF pages and I5 `Attested Computation` pages as `invalid-frontmatter`; the Board compensates with `scanComputationPages()` (`apps/cli/src/board/wiki.ts:170-213`) plus a computation-only fallback in the page route (`wiki.ts:312-353`). Computation pages already declare `sources: [{ id, uri }]` (`computation-contract.ts:333-339`), which fixes `uri` as the canonical key.

**Refine corrections (2026-12-02)**
- "Update `lint.ts`, `gc.ts`, `query.ts`, `context.ts` … without `extensions.sources` fallbacks" → only `gc.ts:181-184` reads `extensions.sources`/`source_refs`; `lint.ts:40`, `query.ts:75`, `context.ts:81` read `frontmatter.sources` directly → R2 now names the actual fallback (gc) and keeps `source_refs` (an unrelated extension).
- Task split could not land green: changing `sources` to `WikiSourceRef[]` breaks the string-typed producers `synthesize.ts:50,56,103,126`, `merge.ts:51` and `apps/cli/src/wiki/write-verbs.ts:126-147`, which 0490 owned; and dropping `[[wikilink]]` extraction here would orphan every page the current writers create (they still emit `[[slug|Title]]`) until 0490 → source **producers** move into this task (new R5); wikilink extraction and the wikilink `legacy-format` diagnostic move to 0490, which also switches the link writers. `extractLinks` is unchanged in this task.
- Unassigned scope: design §2 says OKF's `resource` alias is normalized to `uri` in `import-okf`, but no task owned `okf.ts`; `importOkfBundle` writes frontmatter verbatim (`okf.ts:40-43,111-114`) → added R6 (import `resource`→`uri`, export `uri`→`resource`).
- Latent bug found and reproduced: `CANONICAL_FRONTMATTER_KEYS` (`page.ts:19-27`) omits `merged_from`, so `extractExtensions` copies it into `extensions` and `renderPage` emits `merged_from:` twice (duplicate YAML key, rejected by strict parsers / Obsidian) → folded into R1.
- Fix soundness (gc): a legacy page excluded from the index would drop its snapshot references, and `planGc` blocks destructive GC only on `invalid-frontmatter|missing-frontmatter` (`gc.ts:197-199`) → R3 requires `legacy-format` to block destructive GC too.
- Fix soundness (dead-source): structured refs with an external-scheme `uri` and no `snapshotId` (computation pages, imported OKF) would read as dead/unresolved and permanently block `gc` → R2 freezes which refs are snapshot claims.
- Estimate 6h → 7h (producers, okf adapter, ~13 test files with string-`sources` fixtures).

### Requirements

- [x] R1. `PageFrontmatterSchema` (`packages/kk-wiki/src/page.ts`) accepts open `type: z.string().min(1)`, `sources: z.array(WikiSourceRefSchema).default([])`, optional `updated_at`, and keeps `tags`, `merged_from`, `user_edited`, `redirect_to`; unknown YAML keys survive in `extensions`. `merged_from` joins `CANONICAL_FRONTMATTER_KEYS` so render emits it once. `renderPage` renders structured `sources` and omits `updated_at` when unset. `PageTypeSchema` stays exported as the built-in folder-default set.
- [x] R2. One exported helper `extractSourceTokens(ref: WikiSourceRef): string[]` (tokens: `snapshotId`, `uri`, `id`, trimmed, deduped, in that order) and `isSnapshotClaim(ref)` (true when `snapshotId` is set or `uri` has no URL scheme). `lint` dead-source and `gc` unresolved/keep checks use them; refs that are not snapshot claims are never dead/unresolved. `gc` drops its `extensions.sources` read (`gc.ts:183`). `query`/`context` keep their `sources?: string[]` output shape, emitting `snapshotId ?? uri` per ref.
- [x] R3. `buildVaultIndex` records a `legacy-format` finding (new `FindingCode`) naming `kk wiki migrate-okf` for a page whose `sources` contains any string entry, excludes that page from `pages` (no read-time normalization, no file mutation), and `planGc` treats `legacy-format` as an index defect that blocks destructive GC.
- [x] R4. `apps/cli/src/board/wiki.ts` deletes `scanComputationPages()` and the `page === undefined && type === COMPUTATION_TYPE` fallback; computation pages list and open from `buildVaultIndex` (with `backlinks`/`outgoingLinks`) while the computation panel payload (`definitionSha`, admission, parameters, trust advisory) is still built for `type === COMPUTATION_TYPE` pages.
- [x] R5. Source producers emit structured refs: `synthesizePage` takes `sources?: WikiSourceRef[]` and unions by `snapshotId ?? uri`; `mergePages` unions the same way; `runSynthesize` (`apps/cli/src/wiki/write-verbs.ts`) resolves each `--source <token>` against `raw/` into `{ id: <snapshot id>, uri: <vault-relative raw path>, snapshotId: <snapshot id> }` and keeps its exit-2 refusal for unresolved tokens.
- [x] R6. `importOkfBundle` renames each structured source's `resource` to `uri` (other keys untouched) and `exportOkfBundle` renames `uri` back to `resource` in exported frontmatter; the public `SourceRef` type stays as the OKF boundary shape.

Out of scope: `[[wikilink]]` extraction/diagnostic and every link writer (`link`, `compile`, `merge` link rewrite, `linkTitlesInText`) — 0490; `kk wiki migrate-okf` — 0491; docs/skill sync — 0490; changing `query`/`context`/Board JSON output shapes.

### Acceptance Criteria

```gherkin
Scenario: AC1 — OKF-compatible pages index natively without schema rejection
  Given a temp vault with an open-type page, an `Attested Computation` page with `sources: [{id, uri}]`, a page without `updated_at` and a page with an unknown nested extension
  When `buildVaultIndex` runs (`packages/kk-wiki/tests/graph.test.ts`, `page.test.ts`) and the Board reader lists and opens the computation page (`apps/cli/tests/board/wiki-computations.test.ts`)
  Then no `invalid-frontmatter` finding is recorded, `renderPage` round-trips each page with one `merged_from` key and no invented `updated_at`
  And the Board list/detail responses come from the index with backlinks and the computation panel intact, with `scanComputationPages` absent from `apps/cli/src/board/wiki.ts`

Scenario: AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics
  Given a vault page with `sources: [snap-1]` (flat string) next to canonical pages
  When `buildVaultIndex`, `lintPages` and `planGc` run (`graph.test.ts`, `lint.test.ts`, `gc.test.ts`)
  Then a `legacy-format` finding names `kk wiki migrate-okf`, the file bytes are unchanged, and `applyGc` refuses with the blocked reason
  And an external-`uri` ref without `snapshotId` yields no `dead-source` finding and no gc `unresolved` entry, while a missing `snapshotId` does
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-03T06:21:30.739Z

- **`uri` vs OKF `resource`** — closed: `uri` is canonical (matches I5 computation pages, `computation-contract.ts:338`); `resource` is translated only at the `import-okf`/`export-okf` boundary (R6). No dual-key acceptance in the schema.
- **Legacy flat-`sources` page: index or exclude?** — closed: exclude from `pages` with a `legacy-format` finding (R3). Indexing would need read-time normalization, which ADR-067 rejects; exclusion is safe because `gc` blocks on the finding.
- **Wikilink handling in this task** — closed: unchanged (still extracted). Dropping it before writers switch (0490) would orphan writer output and fail the suite.
- **Landing window** — deferred, owner: operator. After 0489 lands, a legacy vault reports every page `legacy-format` until 0491 ships `migrate-okf`. Land 0489–0491 as one batch, without a release in between.

### Design

**What / why.** Make the vault index accept the canonical OKF-compatible page and make every source consumer and producer speak `WikiSourceRef`, so imported OKF and I5 computation pages are ordinary indexed pages and the Board side-car disappears (ADR-067, design §2/§5).

**Frozen names (`packages/kk-wiki/src/page.ts`, exported from `src/index.ts`).**
```ts
export const WikiSourceRefSchema = z.object({
    id: z.string().min(1),
    uri: z.string().min(1),
    snapshotId: z.string().min(1).optional(),
    locator: z.string().min(1).optional(),
}).passthrough();                       // unknown per-ref keys survive
export type WikiSourceRef = z.infer<typeof WikiSourceRefSchema>;
export function extractSourceTokens(ref: WikiSourceRef): string[];  // [snapshotId, uri, id] trimmed, deduped
export function isSnapshotClaim(ref: WikiSourceRef): boolean;       // snapshotId set || !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri)
```
`FindingCode` (`findings.ts`) gains `'legacy-format'`. Message: `` legacy flat 'sources' entries; run `kk wiki migrate-okf` ``.

**Algorithms.**
- `buildVaultIndex`: after `parseFrontmatter`, if `Array.isArray(data.sources) && data.sources.some((s) => typeof s === 'string')` → push `legacy-format` (line 1), `continue` (before schema validation, so it never doubles as `invalid-frontmatter`). Everything else unchanged, including `extractLinks`.
- `renderPage`: keep the hand-rolled lines for scalars; render `sources` as `sources: []` or `Bun.YAML.stringify({ sources }, null, 2)`; emit `updated_at` only when defined.
- Dead-source (`lint.ts`): for each ref with `isSnapshotClaim`, dead when no token from `extractSourceTokens` is in `rawSnapshots`; message names `ref.id`. Keep the merged-slug hint when `bySlug.has(ref.id)`.
- `gc.ts`: for each ref add every token via `addReferenceTokens`; push to `unresolved` only when `isSnapshotClaim(ref)` and no token is in `tokens`. Delete `collectStructuredRefs(page.extensions.sources …)`; keep `source_refs`. Add `'legacy-format'` to the `hasIndexDefect` codes.
- Unions (`synthesize`, `merge`): key = `ref.snapshotId ?? ref.uri`; first occurrence wins; order kept.
- Board: page list maps `index.pages` only (`type`, `updatedAt: frontmatter.updated_at ?? ''`); `q` search uses `rankPages` only. Page detail: `page === undefined` → 422 `wiki.page.invalid` for every type; when `page.frontmatter.type === COMPUTATION_TYPE`, attach the existing `computation` block (same `readComputationDefinition`/`readAdmission` code, moved, not rewritten) to the normal page payload.

**Primary files.** `packages/kk-wiki/src/{page,findings,graph,lint,gc,query,context,synthesize,merge,okf,index}.ts`, `apps/cli/src/wiki/write-verbs.ts`, `apps/cli/src/board/wiki.ts`; tests under `packages/kk-wiki/tests/` and `apps/cli/tests/{board,wiki}/`.

**Anti-patterns.** No `z.union([string, ref])` or read-time string→ref normalization (that is migration, 0491). No `updated_at` fabrication on read/import. Don't widen `query`/`context`/Board JSON shapes. Don't touch `extractLinks`/wikilinks (0490). Don't make `packages/kk-wiki` import a store or model.

**Invariants.** `kk-wiki` stays model-free/store-free; gc refuses destructive deletion on any index defect or unresolved snapshot claim; file bytes are never mutated by a read path.

**Handoff.** 0490 consumes `WikiSourceRef`, `renderPage` and the unchanged `extractLinks`; it owns the link format switch. 0491 consumes `WikiSourceRef`, `isSnapshotClaim`, `legacy-format` and `applyManagedWrites`.

**Rejected.** Permanent dual-format parsing (ADR-067); sidecar files for `user_edited`/`redirect_to` (breaks Obsidian readability); accepting both `uri` and `resource` in the schema (two spellings in the hot path).

### Plan

1. Failing tests first (R1–R6): `page.test.ts` (open type, structured sources round-trip, optional `updated_at`, single `merged_from`), `graph.test.ts` (computation/OKF pages indexed; flat-string page → `legacy-format`, bytes unchanged), `lint.test.ts`/`gc.test.ts` (snapshot-claim rule, legacy blocks gc), `synthesize.test.ts`/`merge.test.ts` (ref union), `okf.test.ts` (`resource`↔`uri`), `apps/cli/tests/board/wiki-computations.test.ts` (index-backed list/detail).
2. `page.ts` + `findings.ts`: schema, `WikiSourceRefSchema`, helpers, canonical-key fix, `renderPage`; export from `index.ts`. (R1, R2)
3. `graph.ts` legacy detection; `lint.ts`, `gc.ts`, `query.ts`, `context.ts` via helpers. (R2, R3)
4. Producers: `synthesize.ts`, `merge.ts`, `write-verbs.ts` `--source` resolution. (R5)
5. `okf.ts` boundary renames. (R6)
6. Board: delete `scanComputationPages` and the fallback branch; move the computation block onto indexed pages. (R4)
7. Convert remaining string-`sources` fixtures in `packages/kk-wiki/tests` and `apps/cli/tests/wiki*` (`rg -l "sources:" …`) to structured refs; legacy fixtures stay only where a test asserts `legacy-format`.
8. Verify: `bun run lint`, `bun run test` (per-file ≥90% exit 0), `bun run build`.

### Solution

Implemented ADR-067 / design §2/§5: `kk-wiki` now has one canonical OKF-compatible representation, and every source consumer and producer speaks `WikiSourceRef`.

**Change map**

- `packages/kk-wiki/src/page.ts:16-58` — adds `WikiSourceRefSchema` (`.passthrough()`), `WikiSourceRef`, `extractSourceTokens()` (`page.ts:30`), `isSnapshotClaim()` (`page.ts:44`), `unionSourceRefs()` (key `snapshotId ?? uri`, first wins, order kept). `PageFrontmatterSchema` (`page.ts:89-94`) takes open `type: z.string().min(1)`, `sources: z.array(WikiSourceRefSchema).default([])`, optional `updated_at`; `merged_from` joins `CANONICAL_FRONTMATTER_KEYS` (`page.ts:70`) so it renders once. `renderPage` (`page.ts:223`) emits structured `sources` via `Bun.YAML.stringify` and omits `updated_at` when unset.
- `packages/kk-wiki/src/findings.ts:8` — new `legacy-format` code. `packages/kk-wiki/src/graph.ts:245-248` — `buildVaultIndex` records `legacy-format` (message names `kk wiki migrate-okf`) and excludes the page before schema validation, so it never doubles as `invalid-frontmatter`; no read-time normalization, no file mutation.
- `packages/kk-wiki/src/lint.ts:42-45` — dead-source judges only refs where `isSnapshotClaim()` holds. `packages/kk-wiki/src/gc.ts:185-190` — every ref contributes its tokens, `unresolved` only for snapshot claims; the `extensions.sources` read is gone; `gc.ts:212` treats `legacy-format` as an index defect that blocks destructive GC.
- `packages/kk-wiki/src/synthesize.ts:99,122` and `merge.ts:51` — unions by `snapshotId ?? uri`. `apps/cli/src/wiki/write-verbs.ts:127-165` — `--source` tokens resolve through `snapshotTokenMap` into `{ id, uri, snapshotId }`; unresolved tokens keep the exit-2 refusal.
- `packages/kk-wiki/src/okf.ts:130,207-209` — `renameSourceKey` renames `resource`→`uri` on import and `uri`→`resource` on export; `SourceRef` stays the OKF boundary shape.
- `packages/kk-wiki/src/query.ts:76`, `context.ts:82` — emit `snapshotId ?? uri` per ref, keeping their `sources?: string[]` output shape.
- `apps/cli/src/board/wiki.ts` — `scanComputationPages()` and the `page === undefined && type === COMPUTATION_TYPE` side-car fallback are deleted; the list/detail come from `buildVaultIndex` with `backlinks`/`outgoingLinks`, and the computation panel block (`readComputationDefinition`/admission) is attached to the indexed page when `frontmatter.type === COMPUTATION_TYPE` (`board/wiki.ts:197,324`).
- Tests: `packages/kk-wiki/tests/{page,graph,lint,gc,merge,synthesize,okf,eval,graph-retrieval-eval}.test.ts` plus `tests/fixtures/graph-{ranking,retrieval-fixture}.ts`, and `apps/cli/tests/{board/wiki,board/wiki-computations,board/reader-handler,wiki/lint,wiki/maintenance,wiki/write-verbs}.test.ts` — fixtures converted to structured refs; legacy flat-string fixtures remain only where a case asserts `legacy-format`.

**Verification** — `bun run lint` exit 0 (biome 1099 files + every workspace typecheck); `packages/kk-wiki` suite 195 pass / 0 fail; targeted `apps/cli/tests/{wiki,board/wiki*,board/reader-handler}` 111 pass / 4 fail, all four reproduced identically on base `f9e80eef` (built-CLI dogfood 5 s timeouts and the two `wiki-normalize-audio` cases) — pre-existing, not caused by this change.

Review remediation (P2 `renderPage` type quoting, 0489 AC1 round-trip gap):

- `packages/kk-wiki/src/page.ts:216-236` — `renderValue` now quotes any scalar YAML would re-tag or misread: non-string scalars (`2024`, `true`, `null`, `~`), leading indicators (`- `, `[`, `{`, `'`, `"`, `&`, `*`, `!`, `|`, `>`, `%`, `@`, `` ` ``, `?`, `,`), `: ` / trailing `:` / ` #`, and untrimmed or empty values. `renderPage` (`page.ts:241`) renders `type: ${renderValue(fm.type)}` instead of the raw value, so an open OKF type such as `Rule: Governance` survives a write → read round-trip. Dates and ordinary titles still render unquoted, so existing page bytes are unchanged.
- `packages/kk-wiki/tests/page.test.ts:226` — new round-trip test over `Rule: Governance`, `2024`, `- dash`, `true`.
- `packages/kk-wiki/src/gc.ts:214-216` — the destructive-GC refusal now names `legacy-format` and points at `kk wiki migrate-okf` (review finding 2, advisory).

Verified: `packages/kk-wiki` 196 pass / 0 fail; `bun run lint` exit 0; `apps/cli` targeted wiki + board suites 106 pass / 2 fail, both pre-existing (`wiki-normalize-audio` needs the provisioned video-gen venv; `audio phases share one job deadline` is timing-sensitive and fails on base `f9e80eef` too).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Open `type: z.string().min(1)`, structured `sources`, optional `updated_at`: `packages/kk-wiki/src/page.ts:86-95`; `merged_from` in `CANONICAL_FRONTMATTER_KEYS` (`packages/kk-wiki/src/page.ts:70`) so render emits it once; `renderPage` renders structured `sources` via `Bun.YAML.stringify` and only conditional `updated_at`: `packages/kk-wiki/src/page.ts:243-251`; `PageTypeSchema` still exported: `packages/kk-wiki/src/page.ts:11`, public exports `packages/kk-wiki/src/index.ts:158-172`; tests `packages/kk-wiki/tests/page.test.ts:202`, `:226`, `:240`, `:248`, `packages/kk-wiki/tests/graph.test.ts:103` |
| R2 | MET | `extractSourceTokens` `packages/kk-wiki/src/page.ts:30`, `isSnapshotClaim` `packages/kk-wiki/src/page.ts:44`, `unionSourceRefs` `packages/kk-wiki/src/page.ts:49`; lint dead-source restricted to snapshot claims `packages/kk-wiki/src/lint.ts:42-45`; gc keep/unresolved via tokens + `isSnapshotClaim`, `extensions.sources` read gone (`grep` finds no occurrence under `packages`/`apps`), `source_refs` kept: `packages/kk-wiki/src/gc.ts:185-190`; `snapshotId ?? uri` output shapes `packages/kk-wiki/src/query.ts:76`, `packages/kk-wiki/src/context.ts:82`; tests `packages/kk-wiki/tests/page.test.ts:275-288`, `packages/kk-wiki/tests/lint.test.ts:79`, `packages/kk-wiki/tests/gc.test.ts:127` |
| R3 | MET | New code `packages/kk-wiki/src/findings.ts:8`; `buildVaultIndex` records `legacy-format` naming `kk wiki migrate-okf` and `continue`s before schema validation: `packages/kk-wiki/src/graph.ts:243-252`; `planGc` treats it as an index defect and names it in the refusal: `packages/kk-wiki/src/gc.ts:208-216`; tests `packages/kk-wiki/tests/graph.test.ts:129-149` (bytes unchanged), `packages/kk-wiki/tests/lint.test.ts:87-105`, `packages/kk-wiki/tests/gc.test.ts:139-149` |
| R4 | MET | `scanComputationPages` deleted — the only remaining occurrence is the assertion of its absence (`apps/cli/tests/board/wiki-computations.test.ts:764`); list projects `index.pages` with `type`/`updatedAt` `apps/cli/src/board/wiki.ts:269-291`; detail 422 for any unindexed page, panel only for `type === COMPUTATION_TYPE`, backlinks from the index `apps/cli/src/board/wiki.ts:313-345`; test `apps/cli/tests/board/wiki-computations.test.ts:111-160` |
| R5 | MET | `sources?: WikiSourceRef[]` + union by `snapshotId ?? uri`: `packages/kk-wiki/src/synthesize.ts:50`, `:99`, `:122`; `mergePages` union `packages/kk-wiki/src/merge.ts:51`; `--source` resolution through `snapshotTokenMap` `apps/cli/src/wiki/write-verbs.ts:133` with the unchanged exit-2 refusal; tests `packages/kk-wiki/tests/synthesize.test.ts:110`, `:127`, `packages/kk-wiki/tests/merge.test.ts:34`, `apps/cli/tests/wiki/write-verbs.test.ts:53` |
| R6 | MET | `renameSourceKey` `packages/kk-wiki/src/okf.ts:50-65`; import `resource`→`uri` `packages/kk-wiki/src/okf.ts:130`; export `uri`→`resource` `packages/kk-wiki/src/okf.ts:207-209`; `SourceRef` boundary shape unchanged `packages/kk-wiki/src/okf.ts:18`; tests `packages/kk-wiki/tests/okf.test.ts:71`, `:82` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — OKF-compatible pages index natively without schema rejection | MET | test | Open-type, `Attested Computation` (`sources: [{id, uri}]`), undated and unknown-nested-extension pages index with zero findings: `packages/kk-wiki/tests/graph.test.ts:103-127`; no invented `updated_at` and a single `merged_from` key: `packages/kk-wiki/tests/page.test.ts:202`, `:240`, `:248`; round-trip of a quoting-sensitive open type is now total (`Rule: Governance`, `2024`, `- dash`, `true`): `packages/kk-wiki/tests/page.test.ts:226`, re-probed this visit through `renderPage`→`buildVaultIndex` and through `synthesizePage`; Board lists/opens the computation page from the index with backlinks and the panel intact, `scanComputationPages` absent: `apps/cli/tests/board/wiki-computations.test.ts:111-160`, `:764` |
| AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics | MET | test | `legacy-format` finding names `kk wiki migrate-okf` and the file bytes stay identical: `packages/kk-wiki/tests/graph.test.ts:129-149`, `packages/kk-wiki/tests/lint.test.ts:87-105`; `planGc`/`applyGc` refuse with the blocked reason naming `legacy-format` + `kk wiki migrate-okf` and delete nothing: `packages/kk-wiki/src/gc.ts:208-216`, `packages/kk-wiki/tests/gc.test.ts:139-149`, re-probed directly this visit (refusal message printed, page bytes unchanged, orphan snapshot retained); external-`uri` ref without `snapshotId` yields no `dead-source` and no gc `unresolved` (`packages/kk-wiki/tests/lint.test.ts:79-85`, `packages/kk-wiki/tests/gc.test.ts:127-137`) while a scheme-less unresolved ref still does (`packages/kk-wiki/tests/gc.test.ts:84-97`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0489 (Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader)
**Scope:** working-tree diff vs `f9e80eef` — 31 files (`packages/kk-wiki/src/*`, `apps/cli/src/board/wiki.ts`, `apps/cli/src/wiki/write-verbs.ts` + their tests, task doc). Second (re-certification) visit: the prior P2 was remediated, so it is re-probed from scratch below.
**Dimensions:** functional, correctness, security, efficiency, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition |
|---|----------|-----------|---------|----------|-------------|
| 1 | P2 (major) | correctness | Prior visit's finding — `renderPage` emitting `type: ${fm.type}` unquoted, so an open OKF type re-rendered as invalid/mutated YAML and the page then dropped out of `buildVaultIndex` as `invalid-frontmatter`. Now `renderPage` emits `type: ${renderValue(fm.type)}`, and `renderValue` quotes non-string scalars (`2024`, `true`, `null`, `~`, `yes`/`no`/`on`/`off`), leading YAML indicators, `: `, a trailing `:`, ` #`, and untrimmed/empty values. Independently re-probed read-only in temp vaults: types `Rule: Governance`, `2024`, `- dash`, `true` render quoted, re-parse to the identical string and re-index with zero findings; the real producer path (`synthesizePage` with `type: 'Rule: Governance'`) writes `title: "Trust Policy: Governance"` / `type: "Rule: Governance"` and re-indexes clean. | `packages/kk-wiki/src/page.ts:237`; quoting rule `packages/kk-wiki/src/page.ts:217-232`; test `packages/kk-wiki/tests/page.test.ts:226` | RESOLVED (fixed this round) |
| 2 | P4 (advisory) | correctness | Byte stability re-checked against the previous renderer (old `renderValue` re-implemented in a probe and diffed): titles, types, tags and `updated_at: 2026-11-10` are byte-identical, and the fix's new quoting is inert for ordinary pages. One normalization surfaced for the record: an ISO-timestamp `updated_at` — reachable only from imported OKF pages, since every writer emits `new Date().toISOString().slice(0, 10)` — was previously quoted and now renders unquoted; the value and the re-parse are identical (`2026-12-03T07:23:22.994Z` → same string either way, Bun's YAML keeps timestamps as `string`). | `packages/kk-wiki/src/page.ts:221-232`, `apps/cli/src/wiki/write-verbs.ts:92` | ACCEPTED |
| 3 | P4 (advisory) | usability | Prior advisory 2 is remediated in behaviour: the destructive-GC refusal now reads `vault index contains malformed, unparseable or legacy-format pages; destructive GC refused (run \`kk wiki migrate-okf\` for legacy pages)` (verified at runtime through `planGc` + `applyGc` on a legacy-flat-`sources` page; bytes unchanged, orphan snapshot retained). The pinning test still asserts only `/malformed\|unparseable/i`, so the actionable hint is not locked against regression. | `packages/kk-wiki/src/gc.ts:215`, `packages/kk-wiki/tests/gc.test.ts:147` | ACCEPTED (behaviour proven by the probe above; 0491 owns `migrate-okf`) |
| 4 | P4 (advisory) | correctness | Pre-existing escaping gap, not introduced by this round: `renderValue` escapes `"` but not `\`, so a quoted value containing a backslash can re-read mutated (`C:\temp: x` → `C:<TAB>emp: x`) or, for an invalid escape after a newly-quoted leading indicator (`- a\z`), fail to re-parse. No vault content, writer, or OKF/computation producer emits such a value. | `packages/kk-wiki/src/page.ts:232` | ACCEPTED (one-line hardening — escape `\` before `"` — belongs to the next quoted-scalar change) |
| 5 | P4 (advisory) | correctness | Carried: `export-okf` re-serializes the whole frontmatter block when it renames `uri`→`resource`, so YAML comments/formatting on pages carrying sources are not preserved byte-for-byte on export. Semantic data survives; vault bytes are untouched. | `packages/kk-wiki/src/okf.ts:207-213` | ACCEPTED |
| 6 | P4 (advisory) | — | Carried, and unchanged by this diff: the two `apps/cli` reds are pre-existing on base `f9e80eef` — the `wiki-normalize-audio` provisioned Python venv case and the timing-sensitive `audio phases share one job deadline` case. | `apps/cli/tests/wiki/normalization.test.ts:144` | ACCEPTED (both reproduce on base; untouched files) |
| 7 | P4 (advisory) | usability | Carried: task doc `### Testing` still holds only its placeholder comment although `### Solution` carries the verification numbers. | `docs/tasks/0489_unify-kk-wiki-canonical-okf-compatible-schema-hot-paths-and-.md:150` | ACCEPTED (owned by the test step, not this review) |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | Open `type: z.string().min(1)`, structured `sources`, optional `updated_at`: `packages/kk-wiki/src/page.ts:86-95`; `merged_from` in `CANONICAL_FRONTMATTER_KEYS` (`packages/kk-wiki/src/page.ts:70`) so render emits it once; `renderPage` renders structured `sources` via `Bun.YAML.stringify` and only conditional `updated_at`: `packages/kk-wiki/src/page.ts:243-251`; `PageTypeSchema` still exported: `packages/kk-wiki/src/page.ts:11`, public exports `packages/kk-wiki/src/index.ts:158-172`; tests `packages/kk-wiki/tests/page.test.ts:202`, `:226`, `:240`, `:248`, `packages/kk-wiki/tests/graph.test.ts:103` |
| R2 | MET | `extractSourceTokens` `packages/kk-wiki/src/page.ts:30`, `isSnapshotClaim` `packages/kk-wiki/src/page.ts:44`, `unionSourceRefs` `packages/kk-wiki/src/page.ts:49`; lint dead-source restricted to snapshot claims `packages/kk-wiki/src/lint.ts:42-45`; gc keep/unresolved via tokens + `isSnapshotClaim`, `extensions.sources` read gone (`grep` finds no occurrence under `packages`/`apps`), `source_refs` kept: `packages/kk-wiki/src/gc.ts:185-190`; `snapshotId ?? uri` output shapes `packages/kk-wiki/src/query.ts:76`, `packages/kk-wiki/src/context.ts:82`; tests `packages/kk-wiki/tests/page.test.ts:275-288`, `packages/kk-wiki/tests/lint.test.ts:79`, `packages/kk-wiki/tests/gc.test.ts:127` |
| R3 | MET | New code `packages/kk-wiki/src/findings.ts:8`; `buildVaultIndex` records `legacy-format` naming `kk wiki migrate-okf` and `continue`s before schema validation: `packages/kk-wiki/src/graph.ts:243-252`; `planGc` treats it as an index defect and names it in the refusal: `packages/kk-wiki/src/gc.ts:208-216`; tests `packages/kk-wiki/tests/graph.test.ts:129-149` (bytes unchanged), `packages/kk-wiki/tests/lint.test.ts:87-105`, `packages/kk-wiki/tests/gc.test.ts:139-149` |
| R4 | MET | `scanComputationPages` deleted — the only remaining occurrence is the assertion of its absence (`apps/cli/tests/board/wiki-computations.test.ts:764`); list projects `index.pages` with `type`/`updatedAt` `apps/cli/src/board/wiki.ts:269-291`; detail 422 for any unindexed page, panel only for `type === COMPUTATION_TYPE`, backlinks from the index `apps/cli/src/board/wiki.ts:313-345`; test `apps/cli/tests/board/wiki-computations.test.ts:111-160` |
| R5 | MET | `sources?: WikiSourceRef[]` + union by `snapshotId ?? uri`: `packages/kk-wiki/src/synthesize.ts:50`, `:99`, `:122`; `mergePages` union `packages/kk-wiki/src/merge.ts:51`; `--source` resolution through `snapshotTokenMap` `apps/cli/src/wiki/write-verbs.ts:133` with the unchanged exit-2 refusal; tests `packages/kk-wiki/tests/synthesize.test.ts:110`, `:127`, `packages/kk-wiki/tests/merge.test.ts:34`, `apps/cli/tests/wiki/write-verbs.test.ts:53` |
| R6 | MET | `renameSourceKey` `packages/kk-wiki/src/okf.ts:50-65`; import `resource`→`uri` `packages/kk-wiki/src/okf.ts:130`; export `uri`→`resource` `packages/kk-wiki/src/okf.ts:207-209`; `SourceRef` boundary shape unchanged `packages/kk-wiki/src/okf.ts:18`; tests `packages/kk-wiki/tests/okf.test.ts:71`, `:82` |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — OKF-compatible pages index natively without schema rejection | MET | test + manual-review | Open-type, `Attested Computation` (`sources: [{id, uri}]`), undated and unknown-nested-extension pages index with zero findings: `packages/kk-wiki/tests/graph.test.ts:103-127`; no invented `updated_at` and a single `merged_from` key: `packages/kk-wiki/tests/page.test.ts:202`, `:240`, `:248`; round-trip of a quoting-sensitive open type is now total (`Rule: Governance`, `2024`, `- dash`, `true`): `packages/kk-wiki/tests/page.test.ts:226`, re-probed this visit through `renderPage`→`buildVaultIndex` and through `synthesizePage`; Board lists/opens the computation page from the index with backlinks and the panel intact, `scanComputationPages` absent: `apps/cli/tests/board/wiki-computations.test.ts:111-160`, `:764` |
| AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics | MET | test + command | `legacy-format` finding names `kk wiki migrate-okf` and the file bytes stay identical: `packages/kk-wiki/tests/graph.test.ts:129-149`, `packages/kk-wiki/tests/lint.test.ts:87-105`; `planGc`/`applyGc` refuse with the blocked reason naming `legacy-format` + `kk wiki migrate-okf` and delete nothing: `packages/kk-wiki/src/gc.ts:208-216`, `packages/kk-wiki/tests/gc.test.ts:139-149`, re-probed directly this visit (refusal message printed, page bytes unchanged, orphan snapshot retained); external-`uri` ref without `snapshotId` yields no `dead-source` and no gc `unresolved` (`packages/kk-wiki/tests/lint.test.ts:79-85`, `packages/kk-wiki/tests/gc.test.ts:127-137`) while a scheme-less unresolved ref still does (`packages/kk-wiki/tests/gc.test.ts:84-97`) |

**Verification run in this visit (fresh, branch `sp/runall-i6-3a76`, working tree = the diff):**
- `bun run lint` → exit 0 (biome + every workspace `typecheck`).
- `packages/kk-wiki && bun test` → 196 pass / 0 fail / 634 expect() calls across 31 files (842 ms).
- `apps/cli && bun test tests/wiki tests/board` → 389 pass / 2 fail: `wiki-normalize-audio` (missing provisioned video-gen Python venv) and `audio phases share one job deadline` (timing) — both in `apps/cli/tests/wiki/normalization.test.ts:144`, both pre-existing on base `f9e80eef`, neither touching the changed lines.
- Read-only probes in temp dirs (no repo writes): open-type round-trip through `renderPage`→`buildVaultIndex` for six type shapes; `synthesizePage` producer path with `type: 'Rule: Governance'`; old-vs-new renderer byte diff over realistic headers; `updated_at` date-only and ISO forms; `planGc`/`applyGc` on a legacy-flat-`sources` page.

**Next:** none blocking — 0489 is certifiable; carry advisories 2–7 into the 0490/0491 follow-ups (the `renderValue` backslash escaping and the gc-message assertion are the two one-liners to pick up when those tasks touch this code).

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T07:09:47.284Z todo → wip (system)
- 2026-12-03T07:29:37.808Z wip → testing (system)
- 2026-12-03T07:29:38.830Z testing → done (system)

