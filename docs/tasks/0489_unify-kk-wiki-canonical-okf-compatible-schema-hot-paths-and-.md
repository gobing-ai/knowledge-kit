---
schema_version: 1
name: Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.228Z
updated_at: "2026-12-03T05:37:58.332Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - schema
  - board
estimate_hours: 6

---

## 0489. Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader

### Background

Implements: R1 — OKF-compatible pages index natively without schema rejection; R4 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics.

ADR-067 and docs/design/kk-wiki-okf-default.md unify `packages/kk-wiki` around one canonical OKF-compatible native representation (open `type: string`, structured `sources: WikiSourceRef[]`, optional `updated_at`, standard relative Markdown links, plus KK operational fields `user_edited`, `merged_from`, `redirect_to` and arbitrary YAML extensions) so hot paths stop branching on legacy formats and the Board reader retires `scanComputationPages()`.

### Requirements

- [ ] R1. Relax `PageFrontmatterSchema` in `packages/kk-wiki/src/page.ts` to accept open `type: string`, structured `sources: WikiSourceRef[]` (`{ id, uri, snapshotId?, locator? }`), optional `updated_at`, and KK operational fields while preserving unknown YAML extensions.
- [ ] R2. Add a shared `extractSourceTokens` helper and update `lint.ts`, `gc.ts`, `query.ts`, and `context.ts` to consume structured `frontmatter.sources` directly without `extensions.sources` fallbacks.
- [ ] R3. Simplify `extractLinks` and `buildVaultIndex` in `packages/kk-wiki/src/graph.ts` to index standard relative Markdown links on the hot path and emit an actionable `legacy-format` finding naming `kk wiki migrate-okf` when flat string `sources` or `[[wikilinks]]` appear.
- [ ] R4. Retire `scanComputationPages()` in `apps/cli/src/board/wiki.ts` so `Attested Computation` and other open-type OKF pages are listed and opened directly from `buildVaultIndex` with graph neighborhoods intact.

### Acceptance Criteria

- [ ] AC1 — OKF-compatible pages index natively without schema rejection
- [ ] AC2 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Unify `PageFrontmatterSchema` and `WikiSourceRefSchema` in `packages/kk-wiki/src/page.ts`, route all source consumers through `extractSourceTokens(page)`, emit a `legacy-format` FindingCode in `packages/kk-wiki/src/findings.ts` + `graph.ts` for unmigrated pages, and delete `scanComputationPages()` in `apps/cli/src/board/wiki.ts`.
Rejected: Permanent dual-format hot-path parsing (retains regex/branching overhead and contradicts ADR-067); moving `user_edited`/`redirect_to` to out-of-band sidecars (breaks human readability in Obsidian/Quartz).
Invariants: Never fabricate `updated_at` or `verified` on read; `packages/kk-wiki` remains model-free and store-free; `gc` still refuses destructive deletion on unresolved or malformed source indexes.

### Plan

1. Write failing schema, hot-path legacy-diagnostic, and Board computation-indexing tests.
2. Update `page.ts` (`WikiSourceRefSchema`, `PageFrontmatterSchema`, `extractSourceTokens`, `renderPage`) and `findings.ts` (`legacy-format`).
3. Simplify `graph.ts`, `lint.ts`, `gc.ts`, `query.ts`, and `context.ts` to single canonical OKF-compatible representation.
4. Remove `scanComputationPages()` from `apps/cli/src/board/wiki.ts` and verify Board reader tests.
5. Run `bun run lint`, `bun run test`, and `bun run build`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
