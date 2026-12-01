---
schema_version: 1
name: Preserve wiki metadata and classify compiled navigation
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.595Z
updated_at: "2026-12-01T05:40:11.291Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 5

---

## 0470. Preserve wiki metadata and classify compiled navigation

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R1 — Existing vault metadata and navigation survive wiki operations.

Current-tree premises: packages/kk-wiki/src/page.ts:77; packages/kk-wiki/src/graph.ts:128; packages/kk-wiki/src/compile.ts:38. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: none.

### Requirements

- [ ] R1. Preserve valid legacy and unknown nested metadata semantically and refuse malformed writes.
- [ ] R2. Make compile then lint consume index/MAP/log documents without fake page metadata.
- [ ] R3. Retain command envelopes and cover all parser/renderer callers with temporary-vault E2E fixtures.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Existing vault metadata and navigation survive wiki operations

```gherkin
Scenario: AC1 — Existing vault metadata and navigation survive wiki operations (req: R1; R2; R3)
Given a legacy vault with extension metadata and compiled navigation documents
    When the operator parses and rewrites a valid page and runs compile followed by lint
    Then extension metadata is preserved semantically and reserved index, MAP and log files are classified correctly
    And malformed frontmatter causes a diagnostic without rewriting the original bytes
```

Verification: use the task-owned E2E fixture and retain metadata-roundtrip.json and compile-lint stdout/exit transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:45.920Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream I1 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Replace the flat key-value frontmatter parser in `packages/kk-wiki/src/page.ts` with Bun's built-in `Bun.YAML.parse` / `Bun.YAML.stringify` (matching `packages/kk-store/src/profile.ts:176`, zero new dependencies) so nested/extension frontmatter survives parse→render round-trips without silent data loss, and separate reserved navigation/log document classification (`index`, `map`, `log`, `reference`) from strict `page` validation in `graph.ts`, `compile.ts`, and `lint.ts`.

**Frozen names & contracts:**
- Document kind enum (additive internal/exported type): `DocumentKind = 'page' | 'index' | 'map' | 'log' | 'reference'`.
- Preserve `PageTypeSchema` (`'concept' | 'entity' | 'source' | 'index'`) and `PageFrontmatterSchema` (`title`, `type`, `tags`, `sources`, `updated_at`, `user_edited?`, `redirect_to?`) plus an explicit retained-extensions bag (e.g. `extensions?: Record<string, unknown>`) on `VaultPage` / `ParsedFrontmatter` so unknown/nested YAML keys round-trip semantically.
- Reserved navigation/log files (`content/index.md`, `content/MAP.md`, `content/log.md`) are classified as `index` / `map` / `log` rather than rejected for missing legacy page frontmatter.
- **No new CLI verb or flag.** Existing `kk wiki compile`, `kk wiki lint`, `kk wiki summarize`, `kk wiki synthesize`, `kk wiki merge`, and `kk wiki link` preserve their positional args and JSON envelopes.

**Algorithm / precedence:**
1. Split frontmatter delimiter (`---`) strictly; parse YAML via `Bun.YAML.parse`. Any YAML syntax error populates `ParsedFrontmatter.errors` with `path:line` detail and causes `parsePage` to throw `FrontmatterError` — never silently fall back to empty metadata or rewrite original bytes.
2. Classify document kind by vault-relative path (`index.md` → `index`, `MAP.md` → `map`, `log.md` → `log`, else `page`). `compileIndex` writes `index.md` / `MAP.md` in a format `buildVaultIndex` + `lintPages` consume cleanly without fabricating fake `page` frontmatter.
3. `renderPage` serializes canonical fields first, then preserved `extensions` semantically via `Bun.YAML.stringify`, preserving body bytes verbatim.

**Anti-patterns (do NOT implement):**
- Do not add `js-yaml`, `yaml`, or `gray-matter` to `package.json`; use `Bun.YAML`.
- Do not ignore parse errors merely because required fields happen to be present.
- Do not force-migrate existing flat legacy vaults or rewrite `user_edited` pages during read/lint.
- Do not add provider/store/executor imports into `packages/kk-wiki`.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/{page,graph,compile,write,lint,index}.ts`; callers in `packages/kk-wiki/src/{summarize,synthesize,merge,link}.ts` and `apps/cli/src/wiki/{write-verbs,maintenance,lint}.ts`.
- Tests: `packages/kk-wiki/tests/{page,graph,compile,lint}.test.ts`, `apps/cli/tests/wiki/{maintenance,lint,write-verbs}.test.ts` (temporary-vault CLI E2E).
- Docs: `docs/04_DESIGN.md` (if any additive field is surfaced).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §3. Upstream: none (existing I1). Downstream consumers: `0471` (guarded recovery writes via shared document model), `0472` (index integrity checks for GC), `0473` (bilingual graph index), `0474` (OKF adapter reads/writes retained extensions and reserved docs).

**Execution budget:** 5h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `metadata-roundtrip.json` and `compile`→`lint` stdout/exit transcript in `.spur/run/0470-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/page.ts:77` (`parseFrontmatter`), `packages/kk-wiki/src/graph.ts:128` (`PageFrontmatterSchema.safeParse`), `packages/kk-wiki/src/compile.ts:38` (`compileIndex`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing E2E & unit tests first (R1, R2, R3):** Add temporary-vault regression cases in `packages/kk-wiki/tests/{page,compile,lint}.test.ts` and `apps/cli/tests/wiki/maintenance.test.ts` covering nested/extension YAML round-trip, malformed frontmatter refusal (original bytes untouched), and `compile` followed by `lint` exiting 0 without fake page frontmatter.
2. **YAML parser & extension preservation (R1):** Migrate `parseFrontmatter`, `parsePage`, and `renderPage` in `packages/kk-wiki/src/page.ts` to `Bun.YAML`; retain unknown/nested keys semantically and surface `path:line` diagnostics on malformed YAML without writing.
3. **Reserved document classification (R2):** Introduce `DocumentKind` classification in `packages/kk-wiki/src/graph.ts`, `compile.ts`, and `lint.ts` so `index.md`, `MAP.md`, and `log.md` are classified as reserved navigation/log docs and pass `compile` → `lint` cleanly.
4. **Caller sweep & envelope preservation (R3):** Audit all callers (`write.ts`, `summarize.ts`, `synthesize.ts`, `merge.ts`, `link.ts`, `apps/cli/src/wiki/*`) so every rewrite path preserves extension metadata and existing CLI JSON envelopes.
5. **Verification & evidence:** Capture `metadata-roundtrip.json` and `compile`→`lint` transcript in `.spur/run/0470-*`, update `docs/04_DESIGN.md` if surface fields changed, and run `bun test packages/kk-wiki apps/cli/tests/wiki` followed by `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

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
- Verified current tree: packages/kk-wiki/src/page.ts:77; packages/kk-wiki/src/graph.ts:128; packages/kk-wiki/src/compile.ts:38
- Upstream: none
- Repeated artifact root: .spur/run/0470-… (driver evidence); product durability follows the vault-local design.

### History
