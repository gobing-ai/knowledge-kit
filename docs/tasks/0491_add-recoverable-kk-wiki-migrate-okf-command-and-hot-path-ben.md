---
schema_version: 1
name: Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.247Z
updated_at: "2026-12-03T06:23:38.784Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - migration
  - cli
  - e2e
  - benchmark
estimate_hours: 6

dependencies: ["0489", "0490"]
---

## 0491. Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E

### Background

Implements: R3 — Explicit migration converts legacy vaults safely and recoverably; R5 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed.

Runs after 0489 (structured `sources`, flat-string pages → `legacy-format`, excluded from the index) and 0490 (Markdown-only link extraction, wikilinks → `legacy-format`, `formatRelativeMdLink`). Delivers `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]`: an isolated legacy parser, guarded application through I2 `applyManagedWrites` (`packages/kk-wiki/src/recovery.ts:247`, which takes the vault lock itself and returns `status: 'conflicted'` on preimage mismatch), the E2E legacy→OKF suite, and a 200-page hot-path benchmark artifact. CLI wiring mirrors `import-okf` (`apps/cli/src/commands/wiki.ts:304-309`, `apps/cli/src/wiki/okf.ts`); interrupted runs reconcile through the existing `kk wiki recover <operationId>`.

**Refine corrections (2026-12-02)**
- "Regenerate compiled `index.md`/`MAP.md` via `compileIndex`" → regeneration restamps the `Compiled <date>` header (non-idempotent) and `MAP.md` contains no links (`compile.ts:51-56`) → migration rewrites wikilinks inside reserved docs in place with the same rewriter. `MAP.md` normally needs no change.
- The legacy parser cannot resolve link targets through `buildVaultIndex`, because after 0489 flat-`sources` pages are excluded from `pages` → migration builds its own path/slug/alias resolver from `parseFrontmatter` over every page (Design).
- "Deterministic benchmark comparing … vs pre-refactor baseline" (design §6) → wall-clock latency is not deterministic, and no baseline can be measured once 0489/0490 replace the code → the fixture generator is deterministic (seeded, fixed page graph), the artifact records measured latencies plus environment, and no baseline comparison or latency threshold is asserted (CI flakiness). Feature R5 asks only to *record* latency.
- The final flip of the I6 docs from "planned" to shipped (`docs/03_ARCHITECTURE.md:81`, `docs/04_DESIGN.md:66` "planned", `docs/design/kk-wiki-okf-default.md` status) was unowned → added to R3 (T3: same commit as the CLI surface).
- E2E location: CLI-level E2E belongs in `apps/cli/tests/` (convention `wiki-*-dogfood.test.ts`), not `packages/kk-wiki/tests` → R4 names it.

### Requirements

- [ ] R1. `migrateVaultToOkf(options)` in `packages/kk-wiki/src/migrate-okf.ts` plans, per Markdown file under `contentDir`: flat string `sources` entries → `WikiSourceRef` (resolved against `raw/` snapshots → `{ id, uri: <vault-relative raw path>, snapshotId }`; unresolved → `{ id: token, uri: token }` plus a warning, never dropped); `[[target]]`/`[[target|surface]]` outside fences and inline code → `formatRelativeMdLink` (unresolved kept verbatim plus a warning), applied to pages and reserved docs (`index.md`, `MAP.md`, `log.md`). Every other frontmatter key, including `user_edited`, `merged_from`, `redirect_to`, `updated_at` and unknown extensions, is preserved semantically; `updated_at` is not restamped.
- [ ] R2. Dry-run is the default and writes nothing (no files, no lock, no operation manifest). `user_edited: true` pages are listed in `refused` and left byte-identical unless `includeUserEdited`. `apply` sends all planned writes in one `applyManagedWrites({ kind: 'migrate-okf' })` call with per-file preimage SHA-256. A second run on a migrated vault plans 0 changes.
- [ ] R3. `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` is wired in `apps/cli/src/wiki/migrate-okf.ts` and `apps/cli/src/commands/wiki.ts`. Exit 0 on dry-run or applied (warnings do not fail). Exit 1 on vault-config error or `conflicted`, naming the paths, the `operationId` and `kk wiki recover <operationId>`. The `docs/04_DESIGN.md` surface row, `docs/03_ARCHITECTURE.md` I6 section and `docs/design/kk-wiki-okf-default.md` status change from planned to shipped in the same commit.
- [ ] R4. A repeatable temp-vault E2E (`apps/cli/tests/wiki-migrate-okf-dogfood.test.ts`) runs a legacy vault (flat sources with raw snapshots, wikilinks, a `user_edited` page, compiled `index.md`, an I5 computation page) through dry-run → `--apply` → `lint`, `query`, `context`, `gc` (dry), `export-okf` and the Board reader. A standalone runner `packages/kk-wiki/tests/fixtures/okf-benchmark-runner.ts` generates a seeded 200-page migrated vault and writes `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`; a test spawns it into a temp dir and validates the artifact schema.

Out of scope: auto-migration on read; changing `import-okf`/`export-okf`; latency thresholds or baseline comparison; migrating the operator's real vaults (an operator action after release).

### Acceptance Criteria

```gherkin
Scenario: AC1 — Explicit migration converts legacy vaults safely and recoverably
  Given a temp legacy vault with flat string sources (one unresolved), wikilinks (one unresolved, one inside a code fence), a `user_edited: true` page and a compiled `index.md`
  When `migrateVaultToOkf` / `kk wiki migrate-okf --json` runs dry, then with `--apply`, then again (`packages/kk-wiki/tests/migrate-okf.test.ts`, `apps/cli/tests/wiki/migrate-okf.test.ts`)
  Then the dry run reports planned conversions, `refused: [<user_edited page>]` and the unresolved warnings, and every file hash plus the absence of `.kk/wiki/operations` is unchanged
  And `--apply` writes through one recovery operation, the `user_edited` page keeps its bytes (unless `--include-user-edited`), the fenced `[[…]]` is untouched, and the third run plans 0 changes
  And a preimage changed between plan and apply yields exit 1 naming the `operationId` and `kk wiki recover`

Scenario: AC2 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed
  Given the E2E legacy fixture and the seeded 200-page benchmark generator
  When `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts` and the benchmark runner test run
  Then after migration `lint` reports no `legacy-format`/`broken-link`/`invalid-frontmatter` finding (only the deliberate unresolved items), each migrated page keeps title, source tokens and backlink set, `query`/`context` return the same pages as the pre-migration expectations, `export-okf` succeeds, and the Board lists the computation page
  And `benchmark.json` validates with `pageCount: 200`, `findings: 0`, positive `buildVaultIndexMs`, `lintPagesMs`, `resolveLinksMs`, and `environment` (bun version, platform)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-03T06:23:38.783Z

- **Compiled navigation** — closed: rewrite wikilinks in place, don't regenerate (keeps the vault idempotent and the date header stable).
- **Unresolved legacy source tokens** — closed: keep them as `{ id: token, uri: token }`. After migration `lint` flags them `dead-source` (snapshot claim, no scheme), so provenance stays visible and is never dropped.
- **Benchmark assertions** — closed: schema and invariants only, no latency thresholds. The latency figures are recorded evidence.
- **Operator vault migration** — deferred, owner: operator. Run `kk wiki migrate-okf` and then `--apply` on each configured vault after 0489–0491 ship together.

### Design

**What / why.** The only place legacy formats are parsed. It converts a vault once, explicitly, through the I2 recovery seam, so hot paths stay single-format (ADR-067, design §4).

**Frozen names.**
```ts
// packages/kk-wiki/src/migrate-okf.ts (exported via index.ts)
export interface MigrateOkfOptions {
    vaultRoot: string; contentDir: string; rawDir: string;
    apply?: boolean; includeUserEdited?: boolean; fileSystem?: FileSystem;
}
export interface MigratePagePlan { path: string; sourcesConverted: number; linksConverted: number }
export interface MigrateOkfReport {
    planned: MigratePagePlan[];   // files that would change
    refused: string[];            // user_edited pages skipped
    warnings: string[];           // `<path>:<line>: unresolved wikilink '<t>' kept` | `<path>: unresolved source '<t>' kept`
    applied: boolean;
    changed: string[];            // paths written (empty on dry-run)
    operationId?: string;
}
export async function migrateVaultToOkf(options: MigrateOkfOptions): Promise<MigrateOkfReport>;
// apps/cli/src/wiki/migrate-okf.ts
export async function runMigrateOkf(options: { vault?: string; apply?: boolean; includeUserEdited?: boolean; json?: boolean }): Promise<{ ok: boolean; code: 0 | 1; payload: MigrateOkfReport | { error: string; operationId?: string; conflicts?: string[] } }>;
```
JSON output prints `MigrateOkfReport` as-is (or the error payload).

**Algorithm.**
1. Walk `contentDir` `.md` files (sorted). `parseFrontmatter` each (format-agnostic and tolerant). Build a migration-local resolver: `byPath` (vault-relative), `bySlug` (`resolveSlug(title)`), `byAlias` (`aliases[]`), the same precedence as `graph.ts` `lookupDirect` (path → alias → slug). Do not use `buildVaultIndex`.
2. Snapshot tokens: `snapshotTokens(await listRawSnapshotPaths(rawDir), vaultRoot)`. A flat token resolves when it is in the set. The matching snapshot path gives `snapshotId` (basename without `.md`) and `uri` (vault-relative path).
3. Per page: if `user_edited === true && !includeUserEdited` → `refused`, skip. Convert string `sources` entries (object entries pass through). Rewrite body wikilinks with a code-masked scan (reuse `scanLines` for fence/inline-code detection), replacing by column so other bytes are unchanged. Label = surface ?? target page title. Reserved docs: links only.
4. Re-emit frontmatter only when `sources` changed: `renderPage` for pages that now satisfy `PageFrontmatterSchema`; otherwise splice only the `sources` block via `Bun.YAML.stringify({ sources })` over the original YAML so unknown keys stay intact. Body-only changes keep the original frontmatter bytes.
5. A file joins `planned` only when the output differs from the input (this makes runs idempotent). `apply` → one `applyManagedWrites({ vaultRoot, contentDir, kind: 'migrate-okf', writes })`, each write `{ path, content, preimageSha256: sha256Hex(original) }`. `conflicted` → throw a typed error carrying `operationId` and conflict paths; the CLI maps it to exit 1.

**Benchmark runner.** Deterministic generator (fixed seed, 200 pages across `concepts/`/`entities/`/`sources/`, ~5 relative links per page, structured sources over 50 raw snapshots). Measures median-of-5 `buildVaultIndex`, `lintPages` and a full `resolveLink` pass with `performance.now()`. Writes `{ schemaVersion: 1, pageCount, linkCount, findings, buildVaultIndexMs, lintPagesMs, resolveLinksMs, runs: 5, environment: { bun, platform, arch }, generatedAt }`. Same `--out <dir>` contract as `tests/fixtures/graph-retrieval-eval-runner.ts`.

**Primary files.** `packages/kk-wiki/src/{migrate-okf,index}.ts`, `apps/cli/src/wiki/migrate-okf.ts`, `apps/cli/src/commands/wiki.ts`, `packages/kk-wiki/tests/{migrate-okf.test.ts,fixtures/okf-benchmark-runner.ts,okf-benchmark.test.ts}`, `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`, `apps/cli/tests/{wiki/migrate-okf.test.ts,wiki-migrate-okf-dogfood.test.ts}`, `docs/{03_ARCHITECTURE,04_DESIGN}.md`, `docs/design/kk-wiki-okf-default.md`.

**Anti-patterns.** No legacy parsing in `graph.ts`/`page.ts`. No auto-migrate on read. Don't drop unresolved tokens or links. Don't restamp `updated_at`. No direct `fs.writeFile` on apply (everything goes through `applyManagedWrites`). No new dependency. No per-file recovery operations (one operation per run).

**Dependencies.** Assumes from 0489: `WikiSourceRef`, `renderPage`, `legacy-format`, `snapshotTokens`/`listRawSnapshotPaths`. Assumes from 0490: `formatRelativeMdLink`, Markdown-only `extractLinks`. Leaves no further dependents. It closes feature I6.

**Rejected.** Auto-migrating inside `buildVaultIndex` (mutates user files on read); regenerating `index.md` via `compileIndex` (date churn, not idempotent); asserting latency thresholds (flaky).

### Plan

0. Precondition: 0489 and 0490 are merged (`spur task show 0489/0490` = done); `formatRelativeMdLink` and the `legacy-format` code exist.
1. Failing tests (R1, R2): `packages/kk-wiki/tests/migrate-okf.test.ts` — dry-run no-write (hashes + no operations dir), source resolution/unresolved retention, wikilink rewrite incl. fence/inline-code skip and unresolved retention, reserved-doc rewrite, `user_edited` refusal and opt-in, idempotent re-run, preimage conflict.
2. Implement `migrate-okf.ts` and export it. (R1, R2)
3. CLI: `apps/cli/src/wiki/migrate-okf.ts`, register in `commands/wiki.ts`, `apps/cli/tests/wiki/migrate-okf.test.ts` (exit codes, JSON shape, recover hint). Same commit: 04/03/design-doc status flip. (R3)
4. E2E `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts`. (R4)
5. Benchmark runner + spawn test; run once and commit `benchmark.json`. (R4)
6. Verify: `bun run gate` (format, build, lint, rules, tests with per-file ≥90% exit 0).

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
