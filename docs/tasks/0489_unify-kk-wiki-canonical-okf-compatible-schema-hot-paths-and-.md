---
schema_version: 1
name: Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.228Z
updated_at: "2026-12-03T06:21:31.053Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - schema
  - board
estimate_hours: 7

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

- [ ] R1. `PageFrontmatterSchema` (`packages/kk-wiki/src/page.ts`) accepts open `type: z.string().min(1)`, `sources: z.array(WikiSourceRefSchema).default([])`, optional `updated_at`, and keeps `tags`, `merged_from`, `user_edited`, `redirect_to`; unknown YAML keys survive in `extensions`. `merged_from` joins `CANONICAL_FRONTMATTER_KEYS` so render emits it once. `renderPage` renders structured `sources` and omits `updated_at` when unset. `PageTypeSchema` stays exported as the built-in folder-default set.
- [ ] R2. One exported helper `extractSourceTokens(ref: WikiSourceRef): string[]` (tokens: `snapshotId`, `uri`, `id`, trimmed, deduped, in that order) and `isSnapshotClaim(ref)` (true when `snapshotId` is set or `uri` has no URL scheme). `lint` dead-source and `gc` unresolved/keep checks use them; refs that are not snapshot claims are never dead/unresolved. `gc` drops its `extensions.sources` read (`gc.ts:183`). `query`/`context` keep their `sources?: string[]` output shape, emitting `snapshotId ?? uri` per ref.
- [ ] R3. `buildVaultIndex` records a `legacy-format` finding (new `FindingCode`) naming `kk wiki migrate-okf` for a page whose `sources` contains any string entry, excludes that page from `pages` (no read-time normalization, no file mutation), and `planGc` treats `legacy-format` as an index defect that blocks destructive GC.
- [ ] R4. `apps/cli/src/board/wiki.ts` deletes `scanComputationPages()` and the `page === undefined && type === COMPUTATION_TYPE` fallback; computation pages list and open from `buildVaultIndex` (with `backlinks`/`outgoingLinks`) while the computation panel payload (`definitionSha`, admission, parameters, trust advisory) is still built for `type === COMPUTATION_TYPE` pages.
- [ ] R5. Source producers emit structured refs: `synthesizePage` takes `sources?: WikiSourceRef[]` and unions by `snapshotId ?? uri`; `mergePages` unions the same way; `runSynthesize` (`apps/cli/src/wiki/write-verbs.ts`) resolves each `--source <token>` against `raw/` into `{ id: <snapshot id>, uri: <vault-relative raw path>, snapshotId: <snapshot id> }` and keeps its exit-2 refusal for unresolved tokens.
- [ ] R6. `importOkfBundle` renames each structured source's `resource` to `uri` (other keys untouched) and `exportOkfBundle` renames `uri` back to `resource` in exported frontmatter; the public `SourceRef` type stays as the OKF boundary shape.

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
