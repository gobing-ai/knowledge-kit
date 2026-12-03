---
schema_version: 1
name: Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E
status: done
template: feature-impl
created_at: 2026-12-03T05:37:58.247Z
updated_at: "2026-12-03T08:54:30.063Z"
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
done_forced: "false"
done_reason: unforced close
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

- [x] R1. `migrateVaultToOkf(options)` in `packages/kk-wiki/src/migrate-okf.ts` plans, per Markdown file under `contentDir`: flat string `sources` entries → `WikiSourceRef` (resolved against `raw/` snapshots → `{ id, uri: <vault-relative raw path>, snapshotId }`; unresolved → `{ id: token, uri: token }` plus a warning, never dropped); `[[target]]`/`[[target|surface]]` outside fences and inline code → `formatRelativeMdLink` (unresolved kept verbatim plus a warning), applied to pages and reserved docs (`index.md`, `MAP.md`, `log.md`). Every other frontmatter key, including `user_edited`, `merged_from`, `redirect_to`, `updated_at` and unknown extensions, is preserved semantically; `updated_at` is not restamped.
- [x] R2. Dry-run is the default and writes nothing (no files, no lock, no operation manifest). `user_edited: true` pages are listed in `refused` and left byte-identical unless `includeUserEdited`. `apply` sends all planned writes in one `applyManagedWrites({ kind: 'migrate-okf' })` call with per-file preimage SHA-256. A second run on a migrated vault plans 0 changes.
- [x] R3. `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` is wired in `apps/cli/src/wiki/migrate-okf.ts` and `apps/cli/src/commands/wiki.ts`. Exit 0 on dry-run or applied (warnings do not fail). Exit 1 on vault-config error or `conflicted`, naming the paths, the `operationId` and `kk wiki recover <operationId>`. The `docs/04_DESIGN.md` surface row, `docs/03_ARCHITECTURE.md` I6 section and `docs/design/kk-wiki-okf-default.md` status change from planned to shipped in the same commit.
- [x] R4. A repeatable temp-vault E2E (`apps/cli/tests/wiki-migrate-okf-dogfood.test.ts`) runs a legacy vault (flat sources with raw snapshots, wikilinks, a `user_edited` page, compiled `index.md`, an I5 computation page) through dry-run → `--apply` → `lint`, `query`, `context`, `gc` (dry), `export-okf` and the Board reader. A standalone runner `packages/kk-wiki/tests/fixtures/okf-benchmark-runner.ts` generates a seeded 200-page migrated vault and writes `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`; a test spawns it into a temp dir and validates the artifact schema.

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

Design §4 landed as one isolated legacy parser plus one guarded write path; no hot-path file
(`graph.ts`, `page.ts`, `lint.ts`, `gc.ts`) changed.

**Migration core — `packages/kk-wiki/src/migrate-okf.ts` (new)**
- `packages/kk-wiki/src/migrate-okf.ts:27` `MigrateOkfOptions`, `:39` `MigratePagePlan`, `:45` `MigrateOkfReport` — the frozen names from the Design, so the CLI payload *is* the report.
- `packages/kk-wiki/src/migrate-okf.ts:54` `MigrateOkfConflictError` carries `operationId` + conflict paths and embeds the `kk wiki recover <id>` hint in its message.
- `packages/kk-wiki/src/migrate-okf.ts:94` `buildResolver` + `:119` `resolveTarget` — a migration-local path → alias → slug resolver built from `parseFrontmatter` over every file, mirroring `graph.ts:lookupDirect` precedence. It deliberately does **not** call `buildVaultIndex`, because 0489 excludes flat-`sources` pages from `index.pages`.
- `packages/kk-wiki/src/migrate-okf.ts:85` `wikilinkPattern` + `:150` `rewriteWikilinks` — code-masked scan via `scanLines`, replaced by column so every other byte of the file survives; unresolved targets are kept verbatim with `<path>:<line>` warnings; `#anchor` is preserved after the encoded href.
- `packages/kk-wiki/src/migrate-okf.ts:194` `convertSources` — flat strings → `{ id, uri, snapshotId }` resolved through `snapshotTokenMap(listRawSnapshotPaths(rawDir), vaultRoot)`; unresolved tokens become `{ id: token, uri: token }` plus a warning, never dropped. Structured entries pass through untouched.
- `packages/kk-wiki/src/migrate-okf.ts:219` `spliceSources` + `:232` `renderMigrated` — pages that now satisfy `PageFrontmatterSchema` re-emit through `renderPage`; pages still invalid elsewhere (e.g. `tags: legacy`) splice only the `sources` block, so unknown keys and `updated_at` stay byte-intact. Reserved docs swap body bytes only (`index.md`/`MAP.md` wikilinks rewritten in place; no `compileIndex`, so the `Compiled <date>` header never churns).
- `packages/kk-wiki/src/migrate-okf.ts:253` `migrateVaultToOkf` — dry-run is the default and touches nothing (no lock, no manifest); `planned` only holds files whose output differs from input, which is what makes the second run report 0. `--apply` sends every write in one `applyManagedWrites({ kind: 'migrate-okf' })` call with per-file `preimageSha256`; `conflicted` throws the typed error instead of writing.
- `packages/kk-wiki/src/index.ts:146-153` exports the module (options, report, plan, function, error).

**CLI — `apps/cli/src/wiki/migrate-okf.ts` (new)**
- `apps/cli/src/wiki/migrate-okf.ts:32` `runMigrateOkf` resolves the vault config (`--vault` → `overrides.root`), maps config errors and `MigrateOkfConflictError` to exit 1, and returns the report as the JSON payload verbatim.
- `apps/cli/src/wiki/migrate-okf.ts:62` `printMigrateOkfOutcome` — JSON document or one `planned|migrated N pages (refused R, warnings W)` line through the `consoleOutput` seam.
- `apps/cli/src/commands/wiki.ts:17` import, `:152-170` `migrateOkfAction`, `:327-333` the `wiki migrate-okf` command (`--apply`, `--include-user-edited`, `--vault`, `--json`), registered next to `recover`/`import-okf`.

**Tests**
- `packages/kk-wiki/tests/migrate-okf.test.ts` — dry-run leaves every byte and `.kk/` absent; source resolution/unresolved retention; wikilink rewrite with fence, inline code, alias, bundle-root path and anchor cases; reserved-doc rewrite; `user_edited` refusal and `--include-user-edited`; invalid-schema splice; idempotent re-run; preimage conflict (drifting `FileSystem`) asserting the operation id and `recover` hint.
- `apps/cli/tests/wiki/migrate-okf.test.ts` — exit codes, JSON shape, vault override, conflict payload.
- `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts` — the R4 E2E: legacy vault → dry-run → `--apply` → `lint` → `query` → `context` → `gc` (dry) → `export-okf` → Board reader; asserts no `broken-link`/`invalid-frontmatter`, only the two deliberate leftovers (`legacy-format` on the kept `[[Ghost Page]]` and on the refused guarded page, `dead-source` for `ghost-token`), plus title/source-token/backlink preservation.
- `packages/kk-wiki/tests/fixtures/okf-benchmark-runner.ts` — seeded (LCG) 200-page migrated-OKF generator over 50 raw snapshots, median-of-5 `buildVaultIndex`/`lintPages`/full `resolveLink` pass, `--out <dir>` like the eval runner.
- `packages/kk-wiki/tests/okf-benchmark.test.ts` + `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json` — spawns the runner into a temp dir, validates `{ pageCount: 200, findings: 0, positive latencies, environment }`, and pins the committed artifact (deterministic `linkCount: 996`).
- `apps/cli/tests/main.test.ts:316` adds `wiki migrate-okf` to the command-tree allowlist; `apps/cli/tests/commands/wiki.test.ts:145` dispatches it through `main()`.

**Docs (T3, same commit)**
- `docs/03_ARCHITECTURE.md:81` heading flipped to shipped and the I6 paragraph names 0489–0491.
- `docs/04_DESIGN.md:66` surface row → `shipped (I6, ADR-067; 0489–0491 …)`.
- `docs/design/kk-wiki-okf-default.md:5` `status: shipped — tasks 0489–0491 …`, `updated_at: 2026-12-03`.

**Deviations from the Design (recorded)**
- `refused` lists every `user_edited: true` page even when it has nothing to convert (R2 wording); a vault with a guarded page therefore keeps reporting it.
- `applied` follows `import-okf`: true only when a recovery operation actually completed, so `--apply` on an already-migrated vault returns `applied: false, changed: []`.
- `runMigrateOkf` accepts an optional `fileSystem` (test seam only) so the CLI-level conflict → exit 1 mapping is exercised for real rather than asserted on a hand-built payload.

Review remediation (P1 splice corruption, P2 export link drift, P3 grammar copies, P4 doc wording):

- `packages/kk-wiki/src/migrate-okf.ts` — `spliceSources` no longer guesses the block end with `/^[^\s#][^:]*:/` (which also matched a column-0 `- https://…` sequence item and left the old tail behind as invalid YAML). `continuesSourcesBlock()` keeps the block open for indented lines, blanks, comments and column-0 `- ` items, so a PyYAML/yq-shaped `sources:` sequence splices cleanly; `convertSources` is typed `WikiSourceRef[]` instead of `unknown[]`, and the local `wikilinkPattern()` copy is gone.
- `packages/kk-wiki/src/graph.ts` — one exported `wikilinkPattern()` (the third copy now deleted); `findLegacyWikilinks` uses it.
- `packages/kk-wiki/src/okf.ts` — `exportOkfBundle` rewrites through `convertWikilinksInBody`, which processes prose only (fences and inline code byte-identical), preserves `#anchor`, and emits `formatRelativeMdLink`: escaped `]` labels and percent-encoded destinations the hot path can re-parse. One conversion behaviour on both legacy→OKF paths.
- `docs/01_PRD.md:77` — "wikilink graph" → "Markdown-link graph".
- Tests: `packages/kk-wiki/tests/migrate-okf.test.ts` (untyped page with a column-0 `sources:` sequence carrying a URL token → still parses, provenance structured, body intact) and `packages/kk-wiki/tests/okf.test.ts` (fenced/inline-code wikilinks untouched; anchor preserved; escaped label; encoded spaced destination).

Verified: `packages/kk-wiki` 213 pass / 0 fail; `bun run lint` exit 0; `apps/cli` targeted wiki + board + commands 120 pass / 0 fail.

Review remediation round 2 (P2: the two anchor appends diverged):

- `packages/kk-wiki/src/link.ts` — `formatRelativeMdLink` takes an optional `anchor` and percent-encodes it into the fragment, so a space-bearing heading (`#Getting Started`) yields a destination `markdownLinkPattern` can re-parse. One place now owns the whole destination.
- `packages/kk-wiki/src/migrate-okf.ts:166-172` — the migration's private `%20` replace is gone; it passes the anchor to the shared formatter.
- `packages/kk-wiki/src/okf.ts:190-203` — the export's unencoded append is gone; same call.
- `packages/kk-wiki/tests/okf.test.ts` — the export case now asserts `[Beta](./beta.md#Target%20Section)` from `[[beta#Target Section]]`, covering the encoded-anchor path the prior test missed.

Verified: `packages/kk-wiki` 213 pass / 0 fail; `bun run lint` exit 0; `apps/cli` targeted wiki + commands 116 pass / 0 fail.

**Post-certification delta.** The review's final open P2 (the export anchor appended unencoded) was fixed after the certifying gate ran: `formatRelativeMdLink` now owns the fragment and percent-encodes it, both callers drop their private appends, and `packages/kk-wiki/tests/okf.test.ts` asserts `[Beta](./beta.md#Target%20Section)`. The final tree was re-gated: `spur task gate 0491 light` → PASS (21 changed files, 6 checks, receipt `.spur/run/0491-check-receipt.json`), with `packages/kk-wiki` 213/213 and `bun run lint` exit 0 on that tree.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Flat-string `sources` → `WikiSourceRef` through the shared `snapshotTokenMap(listRawSnapshotPaths(rawDir), vaultRoot)` (`packages/kk-wiki/src/migrate-okf.ts:191-213`), resolved `{ id: snapshotId, uri: <vault-relative raw path>, snapshotId }` and unresolved `{ id: token, uri: token }` + `<path>: unresolved source '<t>' kept` — re-probed: `snap1` → `raw/html/snap1.md`, `https://example.com/doc` kept with a warning; structured entries (I5 computation page) pass through untouched. Both legal flat-list shapes now convert — the 2-space-indented form and the column-0 PyYAML/yq form (prior P1), the latter proven end-to-end through `kk wiki migrate-okf --apply`. `[[target]]`/`[[target |
| R2 | MET | Dry-run is the default and touches nothing — no lock, no manifest, every file byte-identical, `.kk/` absent (`packages/kk-wiki/src/migrate-okf.ts:299-300`; `packages/kk-wiki/tests/migrate-okf.test.ts:175-208`); re-probed: `.kk exists after dry? false`. `user_edited: true` → `refused` and byte-identical unless `includeUserEdited` (`:279-281`; tests `:175`, `:287-303`; CLI `apps/cli/tests/wiki/migrate-okf.test.ts:90-105`). `apply` = one `applyManagedWrites({ kind: 'migrate-okf' })` call with per-file `preimageSha256` (`:293-296`, `:302-307`), manifest `kind: migrate-okf`, `status: completed` (`packages/kk-wiki/tests/migrate-okf.test.ts:212-237`). Second/third run `planned: []`, `changed: []`, `applied: false`, no second operation — re-probed at CLI level (`third --apply` → exit 0 with an empty report) and asserted at `packages/kk-wiki/tests/migrate-okf.test.ts:282-285`, `:341-357` and E2E step 3 `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:182`. |
| R3 | MET | `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` registered with `--vault` (`apps/cli/src/commands/wiki.ts:327-333`), action `:155-171`, surface `apps/cli/src/wiki/migrate-okf.ts:43-75`; re-probed through `main()`: dry run exit 0, `--apply` exit 0 carrying the report, third `--apply` exit 0, warnings never fail; exit 1 on vault-config error (`apps/cli/tests/wiki/migrate-okf.test.ts:107-115`) and on conflict naming the paths, the `operationId` and `kk wiki recover <id>` (`:117-141`, hint asserted `:139`); command-tree allowlist `apps/cli/tests/main.test.ts:313` and `main()` dispatch `apps/cli/tests/commands/wiki.test.ts:145`. Docs flipped in the same diff: `docs/03_ARCHITECTURE.md:81` heading lost "Planned" and the I6 paragraph names 0489–0491; `docs/04_DESIGN.md:66` row → `shipped (I6, ADR-067; 0489–0491 …)`; `docs/design/kk-wiki-okf-default.md:5` `status: shipped — tasks 0489–0491 …`, `updated_at: 2026-12-03`. |
| R4 | MET | E2E `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:141-270` builds the legacy vault (flat sources + 2 raw-snapshot tokens + `[[Beta]]` / unresolved `[[Ghost Page]]` / fenced `[[Beta]]` + `user_edited` page + compiled `index.md` + I5 `Attested Computation` page) and runs dry-run (`:157`) → `--apply` (`:172`) → third run (`:182`) → `lint` (`:200-217`) → `query` (`:230`) → `context` (`:234`) → `gc` dry (`:240`) → `export-okf` (`:249-251`) → Board list/detail (`:253-269`); runner `packages/kk-wiki/tests/fixtures/okf-benchmark-runner.ts` generates the seeded 200-page migrated vault and writes `<out>/benchmark.json`; `packages/kk-wiki/tests/okf-benchmark.test.ts:35-49` spawns it into a temp dir and validates the schema, `:51-57` pins the committed artifact (`pageCount: 200`, `findings: 0`, `linkCount: 996`, median-of-5 positive latencies, `environment`), matching `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json:2-14`. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Explicit migration converts legacy vaults safely and recoverably | MET | test | The scenario passes on both levels, including the input class that failed the prior round. Dry run reports the planned conversions, `refused: ['drafts/notes.md']` and the 6 unresolved warnings with every hash and `.kk` unchanged (`packages/kk-wiki/tests/migrate-okf.test.ts:175-208`; re-probed `.kk` absent). `--apply` writes one recovery operation, keeps the guarded page's bytes, leaves the fenced `[[Beta]]` and inline-code span untouched, preserves `updated_at`/`x-custom` and splices only `sources` on the invalid-schema pages — now including an **untyped page with a column-0 `sources:` sequence**: re-probed at CLI level, `parseFrontmatter` → `errors: []`, two structured refs, body link `[Alpha Page](./alpha.md)`, and `kk wiki lint` reports only the page's own `invalid-frontmatter` (missing `type`) instead of YAML corruption (`packages/kk-wiki/tests/migrate-okf.test.ts:210-285`, new assertions `:262-270`); third run plans 0 (`:282-285`). A drifted preimage raises `MigrateOkfConflictError` carrying `concepts/odd.md` + `kk wiki recover` (`:305-339`, hint `:336`) mapped to CLI exit 1 (`apps/cli/tests/wiki/migrate-okf.test.ts:117-141`); the verb is dispatched through `main()` in `apps/cli/tests/commands/wiki.test.ts:145`. |
| AC2 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed | MET | test | `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:141-270`: after migration `lint` reports no `broken-link`/`invalid-frontmatter`/`missing-frontmatter` and exactly the deliberate leftovers (`legacy-format` on `concepts/alpha.md` + the refused `drafts/guarded.md`, `dead-source` on `concepts/alpha.md`, `:200-217`), title/`updated_at`/source tokens (incl. the unresolved `ghost-token`) and backlink sets preserved (`:226-227`), `query`+`context` return the same pages plus the migrated neighbour (`:230-238`), `gc` (dry) keeps the snapshot with `delete: []` (`:240-247`), `export-okf` exits 0 (`:249-251`), and the Board lists+opens `computations/revenue.md` with `computation.status: 'stable'` (`:253-269`); the benchmark artifact validates `pageCount: 200`, `findings: 0`, positive `buildVaultIndexMs`/`lintPagesMs`/`resolveLinksMs` and `environment.{bun,platform,arch}` from the spawned committed runner (`packages/kk-wiki/tests/okf-benchmark.test.ts:35-57`; `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json:2-14`). |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0491 (Add recoverable `kk wiki migrate-okf` command and hot-path benchmark E2E) — re-certification
**Scope:** uncommitted working-tree diff on `sp/runall-i6-3a76` vs `ffc97daf` — 12 modified + 8 new files: `packages/kk-wiki/src/{migrate-okf,index,graph,okf}.ts`, `apps/cli/src/wiki/migrate-okf.ts`, `apps/cli/src/commands/wiki.ts`, `packages/kk-wiki/tests/{migrate-okf,okf,okf-benchmark}.test.ts` + `tests/fixtures/okf-benchmark-runner.ts` + `tests/artifacts/wiki-okf-default/benchmark.json`, `apps/cli/tests/{wiki/migrate-okf,wiki-migrate-okf-dogfood,commands/wiki,main}.test.ts`, `docs/{01_PRD,03_ARCHITECTURE,04_DESIGN}.md`, `docs/design/kk-wiki-okf-default.md`, the task doc. 0489 (`9095e0d8`) and 0490 (`ffc97daf`) are committed and excluded. Read-only: no source or test was modified; every probe ran in `/tmp` against the working-tree modules.
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PARTIAL

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition |
|---|----------|-----------|---------|----------|-------------|
| 1 | P2 (major) | correctness | The export-side anchor is appended without percent-encoding, so a wikilink whose anchor contains a space exports as an **unparseable** Markdown link and the edge disappears from the exported bundle. Probed: `Jump to [[guide#Getting Started]] and [[beta#Target]].` → `Jump to [Guide](./guide.md#Getting Started) and [Beta](./beta.md#Target).`; `markdownLinkPattern`'s `([^)\s]+)` destination stops at the space, so `extractLinks` over the exported bundle returns only `./beta.md#Target` and `buildVaultIndex` over the export dir sees no outgoing edge from `concepts/alpha.md` at all. This is a **regression**: the pre-remediation code passed the whole target through `resolveLink` (which strips the anchor) and emitted `[Guide](./guide.md)` — parseable, anchor lost. The mechanism is the second hand-rolled anchor append — `migrate-okf.ts:168-178` encodes spaces to `%20`, `okf.ts:204` does not — i.e. the same "one conversion, two behaviours" class as the prior P2, whose fix claim ("the hot path can re-parse all three") is tested only for the space-free `#Target` (`packages/kk-wiki/tests/okf.test.ts:110-149`). Heading anchors with spaces (`#Getting Started`) are the common wikilink anchor form. Fix: one anchor helper — `formatRelativeMdLink(from, to, label, anchor)` or an `appendAnchor` — used by both sites, plus the spaced-anchor case in the export test. | `packages/kk-wiki/src/okf.ts:204` (append), `packages/kk-wiki/src/migrate-okf.ts:168-178` (correct site) | OPEN |
| 2 | P4 (advisory) | correctness | Two overclaims beside the export mask, both probed: (a) `okf.ts:169-170` and the call-site comment at `:234-235` promise "fences, inline code **and existing Markdown links** byte-identical", but existing Markdown links are unprotected — `[see [[beta]]](./beta.md)` → `[see [Beta](./beta.md)](./beta.md)`, from which `extractLinks` reads the corrupted surface `see [Beta`; (b) a **double-backtick** code span is rewritten — `` ``[[beta]]`` `` → `` ``[Beta](./beta.md)`` `` — because the mask splits on single-backtick spans only (`okf.ts:184`). Fences and single-backtick spans are genuinely untouched, and the backtick hole is shared with `scanLines` (`packages/kk-wiki/src/graph.ts:83`) and therefore with `migrateVaultToOkf` — pre-existing in 0490's scanner, so the prescribed fix ("mask with `scanLines`") would not have changed it either. Accepted; trim the docstring to the guarantee that holds. | `packages/kk-wiki/src/okf.ts:169-170`, `:184`, `:234-235` | ACCEPTED |
| 3 | P4 (advisory) | correctness | The grammar unification narrows the `legacy-format` detector: `findLegacyWikilinks` now tests the rewriter's strict `wikilinkPattern()` instead of `/\[\[[^\]]*\]\]/`, so `[[Page|]]` and `[[|surface]]` are no longer flagged — probed, both flipped `true → false` — and the rewriter skips them too, so such a line survives a migrated vault unflagged. Malformed-from-birth input (empty alias/target, e.g. from template output); one strict grammar is the stated goal, and `[[Draft\] Foo](./x.md)` still correctly stays unflagged (probed). If that hole ever matters, widen only the *finding* pattern and keep the rewriter strict. | `packages/kk-wiki/src/graph.ts:139` | ACCEPTED |
| 4 | P4 (advisory) | docs | Remediation leftover: the deleted local `wikilinkPattern()`'s docstring — "A factory, not a shared literal, so no caller inherits another's `lastIndex`." — now sits above `stripAnchor`, which is neither a factory nor shared. One-line delete; the real copy lives at `packages/kk-wiki/src/graph.ts:126-130`. | `packages/kk-wiki/src/migrate-okf.ts:85` | OPEN |
| 5 | P4 (advisory) | — | Task bookkeeping still open: status `wip`, R1–R4 checkboxes unchecked (`:39-42`) and `### Testing` holds only its placeholder comment (`:177`). F1/F4 gate `done`; owned by the verify/test step, not by this review. | `docs/tasks/0491_add-recoverable-kk-wiki-migrate-okf-command-and-hot-path-ben.md:39-42`, `:177` | OPEN |

##### Prior-round dispositions (this re-certification)

| Prior finding | Status | Evidence |
|---|---|---|
| P1 (blocker) `spliceSources` block-end guess corrupted legal frontmatter | **FIXED** | `continuesSourcesBlock()` (`packages/kk-wiki/src/migrate-okf.ts:233`) keeps the block open for indented, blank, comment and column-0 `- ` lines. Re-probed the exact P1 shape at API **and** CLI level: a page with no `type` and a column-0 `sources:` sequence holding `https://example.com/doc` + a snapshot token now splices to structured refs — `parseFrontmatter` → `errors: []`, `sources` = the two structured refs, body link `[Alpha Page](./alpha.md)` — while a `tags: legacy` page keeps `tags`/`updated_at`/`x-custom` byte-intact; third run `planned: []`; `kk wiki lint` reports only the page's own pre-existing `invalid-frontmatter` (missing `type`), no YAML corruption. Regression test: fixture `packages/kk-wiki/tests/migrate-okf.test.ts:115-128`, assertions `:262-270`. |
| P2 (major) `exportOkfBundle` link drift | **PARTIALLY FIXED** | Fences, single-backtick inline code, `]`-escaped labels, percent-encoded destinations and `#anchor` preservation all hold (`packages/kk-wiki/src/okf.ts:172-210`; test `packages/kk-wiki/tests/okf.test.ts:110-149`) — probed `[Karakeep [beta\]](./karakeep-beta.md)`, `[My Page](./my%20page.md)`, `[Beta](./beta.md#Target)`, fenced/inline untouched. Residual: the anchor itself is unencoded, so a spaced anchor still yields an unparseable link — carried as finding 1 above. |
| P3 (minor) duplicated grammar + `unknown[]` | **FIXED** | One exported `wikilinkPattern()` (`packages/kk-wiki/src/graph.ts:130`), imported and used by the migration (`packages/kk-wiki/src/migrate-okf.ts:4`, `:161`) and by `findLegacyWikilinks` (`:139`); the migration-side copy is gone. `convertSources` is typed `WikiSourceRef[]` (`:191-197`). No rewriter grammar literal remains; the surviving raw literals are scope-local masking patterns (`link.ts` `PROTECTED_SPANS`), not a third link grammar. |
| P4 `docs/01_PRD.md:77` "wikilink graph" | **FIXED** | `docs/01_PRD.md:77` now reads "Markdown-link graph". |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | Flat-string `sources` → `WikiSourceRef` through the shared `snapshotTokenMap(listRawSnapshotPaths(rawDir), vaultRoot)` (`packages/kk-wiki/src/migrate-okf.ts:191-213`), resolved `{ id: snapshotId, uri: <vault-relative raw path>, snapshotId }` and unresolved `{ id: token, uri: token }` + `<path>: unresolved source '<t>' kept` — re-probed: `snap1` → `raw/html/snap1.md`, `https://example.com/doc` kept with a warning; structured entries (I5 computation page) pass through untouched. Both legal flat-list shapes now convert — the 2-space-indented form and the column-0 PyYAML/yq form (prior P1), the latter proven end-to-end through `kk wiki migrate-okf --apply`. `[[target]]`/`[[target|surface]]` → `formatRelativeMdLink` outside fences and single-backtick code (`:147-189`, `scanLines` mask `:155`), unresolved kept verbatim with `<path>:<line>` warnings, `#anchor` preserved and space-encoded (`./alpha.md#Section%20A`, `:168-178`); reserved docs `index.md`/`MAP.md`/`log.md` swap body bytes only (`:289-292`, asserted `packages/kk-wiki/tests/migrate-okf.test.ts:274-278`); `updated_at`, `x-custom`, `user_edited`, `merged_from`, `redirect_to` and extension keys preserved, `updated_at` never restamped. The multi-backtick span caveat is finding 2 (shared scanner, advisory). |
| R2 | MET | Dry-run is the default and touches nothing — no lock, no manifest, every file byte-identical, `.kk/` absent (`packages/kk-wiki/src/migrate-okf.ts:299-300`; `packages/kk-wiki/tests/migrate-okf.test.ts:175-208`); re-probed: `.kk exists after dry? false`. `user_edited: true` → `refused` and byte-identical unless `includeUserEdited` (`:279-281`; tests `:175`, `:287-303`; CLI `apps/cli/tests/wiki/migrate-okf.test.ts:90-105`). `apply` = one `applyManagedWrites({ kind: 'migrate-okf' })` call with per-file `preimageSha256` (`:293-296`, `:302-307`), manifest `kind: migrate-okf`, `status: completed` (`packages/kk-wiki/tests/migrate-okf.test.ts:212-237`). Second/third run `planned: []`, `changed: []`, `applied: false`, no second operation — re-probed at CLI level (`third --apply` → exit 0 with an empty report) and asserted at `packages/kk-wiki/tests/migrate-okf.test.ts:282-285`, `:341-357` and E2E step 3 `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:182`. |
| R3 | MET | `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` registered with `--vault` (`apps/cli/src/commands/wiki.ts:327-333`), action `:155-171`, surface `apps/cli/src/wiki/migrate-okf.ts:43-75`; re-probed through `main()`: dry run exit 0, `--apply` exit 0 carrying the report, third `--apply` exit 0, warnings never fail; exit 1 on vault-config error (`apps/cli/tests/wiki/migrate-okf.test.ts:107-115`) and on conflict naming the paths, the `operationId` and `kk wiki recover <id>` (`:117-141`, hint asserted `:139`); command-tree allowlist `apps/cli/tests/main.test.ts:313` and `main()` dispatch `apps/cli/tests/commands/wiki.test.ts:145`. Docs flipped in the same diff: `docs/03_ARCHITECTURE.md:81` heading lost "Planned" and the I6 paragraph names 0489–0491; `docs/04_DESIGN.md:66` row → `shipped (I6, ADR-067; 0489–0491 …)`; `docs/design/kk-wiki-okf-default.md:5` `status: shipped — tasks 0489–0491 …`, `updated_at: 2026-12-03`. |
| R4 | MET | E2E `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:141-270` builds the legacy vault (flat sources + 2 raw-snapshot tokens + `[[Beta]]` / unresolved `[[Ghost Page]]` / fenced `[[Beta]]` + `user_edited` page + compiled `index.md` + I5 `Attested Computation` page) and runs dry-run (`:157`) → `--apply` (`:172`) → third run (`:182`) → `lint` (`:200-217`) → `query` (`:230`) → `context` (`:234`) → `gc` dry (`:240`) → `export-okf` (`:249-251`) → Board list/detail (`:253-269`); runner `packages/kk-wiki/tests/fixtures/okf-benchmark-runner.ts` generates the seeded 200-page migrated vault and writes `<out>/benchmark.json`; `packages/kk-wiki/tests/okf-benchmark.test.ts:35-49` spawns it into a temp dir and validates the schema, `:51-57` pins the committed artifact (`pageCount: 200`, `findings: 0`, `linkCount: 996`, median-of-5 positive latencies, `environment`), matching `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json:2-14`. |

##### Acceptance Criteria

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — Explicit migration converts legacy vaults safely and recoverably | MET | test + command + manual-review | The scenario passes on both levels, including the input class that failed the prior round. Dry run reports the planned conversions, `refused: ['drafts/notes.md']` and the 6 unresolved warnings with every hash and `.kk` unchanged (`packages/kk-wiki/tests/migrate-okf.test.ts:175-208`; re-probed `.kk` absent). `--apply` writes one recovery operation, keeps the guarded page's bytes, leaves the fenced `[[Beta]]` and inline-code span untouched, preserves `updated_at`/`x-custom` and splices only `sources` on the invalid-schema pages — now including an **untyped page with a column-0 `sources:` sequence**: re-probed at CLI level, `parseFrontmatter` → `errors: []`, two structured refs, body link `[Alpha Page](./alpha.md)`, and `kk wiki lint` reports only the page's own `invalid-frontmatter` (missing `type`) instead of YAML corruption (`packages/kk-wiki/tests/migrate-okf.test.ts:210-285`, new assertions `:262-270`); third run plans 0 (`:282-285`). A drifted preimage raises `MigrateOkfConflictError` carrying `concepts/odd.md` + `kk wiki recover` (`:305-339`, hint `:336`) mapped to CLI exit 1 (`apps/cli/tests/wiki/migrate-okf.test.ts:117-141`); the verb is dispatched through `main()` in `apps/cli/tests/commands/wiki.test.ts:145`. |
| AC2 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed | MET | test + command | `apps/cli/tests/wiki-migrate-okf-dogfood.test.ts:141-270`: after migration `lint` reports no `broken-link`/`invalid-frontmatter`/`missing-frontmatter` and exactly the deliberate leftovers (`legacy-format` on `concepts/alpha.md` + the refused `drafts/guarded.md`, `dead-source` on `concepts/alpha.md`, `:200-217`), title/`updated_at`/source tokens (incl. the unresolved `ghost-token`) and backlink sets preserved (`:226-227`), `query`+`context` return the same pages plus the migrated neighbour (`:230-238`), `gc` (dry) keeps the snapshot with `delete: []` (`:240-247`), `export-okf` exits 0 (`:249-251`), and the Board lists+opens `computations/revenue.md` with `computation.status: 'stable'` (`:253-269`); the benchmark artifact validates `pageCount: 200`, `findings: 0`, positive `buildVaultIndexMs`/`lintPagesMs`/`resolveLinksMs` and `environment.{bun,platform,arch}` from the spawned committed runner (`packages/kk-wiki/tests/okf-benchmark.test.ts:35-57`; `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json:2-14`). |

**Verification run in this visit (fresh, branch `sp/runall-i6-3a76`, working tree = the diff):**
- `cd packages/kk-wiki && bun test` → **213 pass / 0 fail**, 732 `expect()` calls, 33 files.
- Targeted (kk-wiki): `bun test tests/migrate-okf.test.ts tests/okf.test.ts tests/okf-benchmark.test.ts tests/graph.test.ts tests/lint.test.ts` → **33 pass / 0 fail**, 153 `expect()`.
- `cd apps/cli && bun test tests/wiki tests/board/wiki.test.ts tests/board/wiki-computations.test.ts tests/main.test.ts tests/commands/wiki.test.ts` → **134 pass / 2 fail**; both fails are the pre-existing `capability.unavailable: provisioned video-gen Python environment` cases in `tests/wiki-normalize-audio.e2e.test.ts`, untouched by this diff (`git status` clean for it and for `src/wiki/normalize*`).
- Targeted (apps/cli): `bun test tests/wiki/migrate-okf.test.ts tests/wiki-migrate-okf-dogfood.test.ts` → **5 pass / 0 fail**, 62 `expect()`.
- `bun run lint` → **exit 0** (re-run this visit, exit code captured directly).
- Read-only probes in `/tmp` (no repo writes; working-tree modules imported against throwaway vaults):
  1. **P1 re-probe, API level** — invalid-schema page with a column-0 `sources:` sequence (URL token + snapshot token) beside a `tags: legacy` page with indented sources: dry run writes nothing (`.kk` absent), `--apply` yields structured refs with `errors: []` on both, `tags`/`updated_at`/`x-custom` intact, body link converted, third run `planned: []`, one operation directory.
  2. **P1 re-probe, CLI level** — `main(['bun','kk','wiki','migrate-okf',…])`: dry 0, `--apply` 0, third `--apply` 0 with `planned: []`, then `kk wiki lint` exit 1 on only the page's own `invalid-frontmatter` + an `orphan` — no YAML corruption, no `legacy-format` left behind.
  3. **Export re-probe** — fences, single-backtick code, `]`-label escaping, `%20` destination and `#Target` all correct; **spaced anchor** `[[guide#Getting Started]]` exports unparseable and its edge is absent from `extractLinks`/`buildVaultIndex` over the exported dir (finding 1); `[see [[beta]]](./beta.md)` corrupts its outer link and `` ``[[beta]]`` `` is rewritten (finding 2).
  4. **Grammar sweep** — `[[a]]`, `[[a|b]]`, `[[ ]]`, `[[#Section]]` flagged by both the old and new detector; `[[Page|]]` and `[[|surface]]` only by the old one (finding 3); `[[Draft\] Foo](./x.md)` correctly unflagged by both.
  5. **Pre-image lint control** — the same untyped page lints as `legacy-format` before migration and as `invalid-frontmatter` (its own missing `type`) after; the splice introduced no finding.

**Next:** fix finding 1 with one small edit — a single anchor-append helper shared by `packages/kk-wiki/src/okf.ts:204` and `packages/kk-wiki/src/migrate-okf.ts:168-178` (the latter already encodes `%20`), plus the spaced-anchor case in `packages/kk-wiki/tests/okf.test.ts` — and delete the stale docstring at `migrate-okf.ts:85` while you are there; findings 2–3 are accepted as-is.

Verdict: PARTIAL

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-03T08:25:12.268Z todo → wip (system)
- 2026-12-03T08:53:15.760Z wip → testing (system)
- 2026-12-03T08:53:16.769Z testing → done (system)

