---
kind: design
tags: [contract, I6, wiki, okf, migration, performance]
related: [I2, I5, I6]
status: shipped — tasks 0489–0491 (canonical schema, Markdown-link writers, `kk wiki migrate-okf` + benchmark artifact)
version: 1.0.0
created_at: 2026-12-02
updated_at: 2026-12-03
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# I6: OKF-compatible native default and legacy vault migration

## 1. Decision and scope

ADR-067 unifies `kk wiki` around a single **OKF-compatible native format** across readers and writers and introduces an explicit, recoverable migration command (`kk wiki migrate-okf`) for legacy KK vaults.

This resolves two active architectural defects without locking KK into draft upstream OKF v0.2 churn:
1. `import-okf` (`packages/kk-wiki/src/okf.ts`) writes valid OKF pages that `buildVaultIndex` (`packages/kk-wiki/src/graph.ts:241-258`) immediately rejects as `invalid-frontmatter`.
2. I5 `Attested Computation` pages sit outside `buildVaultIndex`, forcing `scanComputationPages()` in `apps/cli/src/board/wiki.ts:170-213` and depriving them of graph neighborhoods.

Non-goals: hard lock-in to upstream OKF v0.2 breaking changes, removing `import-okf`/`export-okf` boundary adapters, adding mutating MCP tools, or touching external publishing/treasury deployments.

## 2. Canonical OKF-compatible page contract

### Frontmatter (`packages/kk-wiki/src/page.ts`)

```ts
export interface WikiSourceRef {
    id: string;
    uri: string;
    snapshotId?: string;
    locator?: string;
}

export const PageFrontmatterSchema = z.object({
    title: z.string().min(1),
    type: z.string().min(1),                        // open string; built-in folder defaults: concept|entity|source|index
    tags: z.array(z.string()).default([]),
    sources: z.array(WikiSourceRefSchema).default([]),
    merged_from: z.array(z.string()).default([]),
    updated_at: z.string().min(1).optional(),       // never fabricated on read
    user_edited: z.boolean().optional(),
    redirect_to: z.string().min(1).optional(),
});
```

- **Open `type`:** any non-empty string is valid (`concept`, `entity`, `source`, `index`, `Attested Computation`, `governance-rule`, etc.). Folder placement in `synthesize.ts` maps `entity → entities/`, `source → sources/`, and all other types (including `concept`) to `concepts/` unless an explicit path is targeted.
- **Structured `sources`:** canonical entries are objects `{ id, uri, snapshotId?, locator? }` (accepting OKF's `resource` alias normalized to `uri` in `import-okf`). All consumers (`lint`, `gc`, `query`, `context`, `board/wiki`, `computation`) read one shared `extractSourceTokens(page)` helper over `frontmatter.sources` (extracting `snapshotId`, `uri`, and `id` tokens).
- **Timestamps:** `updated_at` is optional; writers stamp `updated_at` only when performing a meaningful content write, never inventing it on read or import. OKF `generated` / `verified` / `lifecycle` / `computation` fields survive intact in `extensions`.
- **Links:** canonical internal links are standard relative Markdown links `[Label](./target.md)` (or `../folder/target.md`), resolved by canonical vault-relative path, alias, or slug.

### Unmigrated legacy detection

When `buildVaultIndex` or `lintPages` encounters a page with legacy flat `sources: string[]` or `[[wikilinks]]`, it records a dedicated diagnostic (`legacy-format`) naming `kk wiki migrate-okf` and does not silently mutate files or run dual-format normalization on the hot path.

## 3. Default writers and skill

| Surface | Canonical OKF-compatible output |
| --- | --- |
| `renderPage` (`packages/kk-wiki/src/page.ts`) | Renders `title`, `type`, `tags`, structured `sources`, optional `merged_from`/`updated_at`/`user_edited`/`redirect_to`, plus preserved `extensions` via `Bun.YAML.stringify`. |
| `synthesize` / `summarize` (`packages/kk-wiki/src/synthesize.ts`, `summarize.ts`, `apps/cli/src/wiki/write-verbs.ts`) | Converts `--source <id>` CLI flags into structured `{ id, uri, snapshotId }` entries resolved against `raw/`; links prose mentions as relative Markdown links. |
| `link --fix` (`packages/kk-wiki/src/link.ts`) | Rewrites unlinked mentions to relative Markdown links `[Surface](./relative/path.md)` (respecting `user_edited` guard). |
| `compile` (`packages/kk-wiki/src/compile.ts`) | Emits `- [Title](./path.md) — <summary>` in `index.md` and canonical path mappings in `MAP.md`. |
| `merge` (`packages/kk-wiki/src/merge.ts`) | Unions structured `sources` deduplicated by `(snapshotId ?? uri)`, rewrites inbound Markdown links `[Label](old)` → `[Label](new)` (leaving `user_edited` pages untouched), and writes redirect stub `Merged into [Title](./target.md).`. |
| `plugins/kk/skills/wiki-authoring/SKILL.md` | Updated frontmatter and link contract describing open `type`, structured `sources`, and relative Markdown links. |

## 4. Explicit legacy migration (`kk wiki migrate-okf`)

CLI surface:
```text
kk wiki migrate-okf [--apply] [--include-user-edited] [--json]
```

Mechanics (`packages/kk-wiki/src/migrate-okf.ts` + `apps/cli/src/wiki/migrate-okf.ts`):
1. **Dry-run by default:** scans `content/` using a dedicated legacy-aware migration parser (isolated from the hot path!) so runtime hot paths never pay legacy parsing cost.
2. **Conversion rules per page:**
   - Flat `sources: string[]` → structured `sources: [{ id, uri, snapshotId? }]`, resolving snapshot IDs/paths against `raw/` where available and retaining unresolved tokens with a warning (never dropping provenance).
   - Body `[[target|surface]]` and `[[target]]` outside code fences/inline code → relative Markdown links `[Label](./path.md)` resolved against the vault index; unresolved wikilinks are kept verbatim and reported in `warnings`.
   - Preserves `user_edited`, `merged_from`, `redirect_to`, `updated_at`, and all unknown YAML extensions byte-semantically.
   - Regenerates `index.md` and `MAP.md` when compiled navigation contains legacy wikilinks.
3. **Guard & recovery:**
   - Pages with `user_edited: true` are reported in `refused` and left untouched unless `--include-user-edited` is explicitly passed.
   - `--apply` writes all planned changes through `applyManagedWrites` (I2 vault lock, preimage SHA-256 verification, durable operation manifest, conflict safety).
   - Idempotent: running `kk wiki migrate-okf` on an already-migrated vault reports `planned: 0`, `changed: []`.

## 5. Hot-path simplification and Board unification

- `extractLinks` (`packages/kk-wiki/src/graph.ts`): scans standard Markdown links on the hot path (single regex pass, skipping code fences/inline code/images/external schemes); legacy wikilink scanning moves into the explicit migration/import boundary (`migrate-okf.ts` / `okf.ts`) plus a lightweight check for `legacy-format` lint diagnostics.
- `apps/cli/src/board/wiki.ts`: removes `scanComputationPages()` (`lines 170-213`). `Attested Computation` pages are indexed natively by `buildVaultIndex`, giving them standard page listing, backlinks, and graph neighborhoods while preserving I5's computation-panel hydration.
- `packages/kk-wiki/src/gc.ts`, `lint.ts`, `query.ts`, `context.ts`: read structured `page.frontmatter.sources` directly through the shared `extractSourceTokens` helper, removing `extensions.sources` fallback hacks.

## 6. Verification and benchmark plan

- **Unit & contract tests:** schema validation (open types, structured sources, optional `updated_at`, legacy diagnostic), all writers (`renderPage`, `synthesize`, `summarize`, `link`, `compile`, `merge`), `migrate-okf` (dry-run, `--apply`, `user_edited` refusal + `--include-user-edited`, idempotency, crash/conflict recovery).
- **E2E tests:** temporary legacy vault (flat sources + wikilinks + `user_edited` + raw snapshots + I5 computation page) → `kk wiki migrate-okf --json` (dry-run) → `kk wiki migrate-okf --apply --json` → `kk wiki lint`, `query`, `context`, `gc`, `export-okf`, and Board reader verification.
- **Hot-path benchmark artifact:** deterministic Bun benchmark comparing `buildVaultIndex` + `lintPages` latency over a 200-page migrated OKF vault vs pre-refactor baseline, persisted under `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`.
- **Gate:** `bun run lint`, `bun run test` (>=90% per-file line & function coverage), `bun run build`, `spur rule run`.
