---
schema_version: 1
name: Switch kk-wiki writers and authoring skill to OKF-compatible default output
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.245Z
updated_at: "2026-12-03T05:37:58.436Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - writers
  - skill
  - docs
estimate_hours: 5

---

## 0490. Switch kk-wiki writers and authoring skill to OKF-compatible default output

### Background

Implements: R2 — Wiki writers and authoring skill emit OKF-compatible format by default; R6 — Authority ADR and design surfaces are updated in lockstep.

Runs after the canonical schema and hot-path unification task. Updates every `kk wiki` writer (`renderPage`, `synthesize`, `summarize`, `link --fix`, `compile`, `merge`), `apps/cli/src/wiki/write-verbs.ts`, `plugins/kk/skills/wiki-authoring/SKILL.md`, and `docs/design/kk-wiki-workspace.md` / `docs/04_DESIGN.md` to emit and document the canonical OKF-compatible format by default.

### Requirements

- [ ] R1. Update `renderPage`, `synthesize.ts`, `summarize.ts`, and `apps/cli/src/wiki/write-verbs.ts` to emit structured `sources` (`{ id, uri, snapshotId? }`) and preserve open `type`, KK operational fields, and unknown YAML extensions.
- [ ] R2. Update `link.ts`, `compile.ts`, and `merge.ts` to emit standard relative Markdown links (`[Label](./path.md)`), rewrite inbound Markdown links during `merge` while respecting `user_edited: true`, and keep `compile` byte-idempotent.
- [ ] R3. Update `plugins/kk/skills/wiki-authoring/SKILL.md` (and references) to document open `type`, structured `sources`, and relative Markdown links as the canonical authoring contract.
- [ ] R4. Sync `docs/design/kk-wiki-workspace.md` and `docs/04_DESIGN.md` in lockstep with ADR-067 so no stale flat-frontmatter or wikilink-default claims remain.

### Acceptance Criteria

- [ ] AC1 — Wiki writers and authoring skill emit OKF-compatible format by default
- [ ] AC2 — Authority ADR and design surfaces are updated in lockstep

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Use one shared relative-Markdown-link formatter (`formatRelativeMdLink(fromPath, targetPage, surface)`) across `link.ts`, `compile.ts`, `merge.ts`, and `synthesize.ts`; resolve CLI `--source <id>` flags in `write-verbs.ts` into structured `WikiSourceRef` objects backed by `raw/` snapshots.
Rejected: Adding a runtime `wiki.format: legacy` switch in hot-path writers (reintroduces dual-format branching).
Invariants: `user_edited: true` pages never have their protected body bytes overwritten; `compile` remains byte-idempotent across consecutive runs; `export-okf` remains non-destructive and refuses targets inside `contentDir`.

### Plan

1. Write failing writer tests for structured `sources` and relative Markdown link output in `synthesize`, `summarize`, `link`, `compile`, and `merge`.
2. Implement shared relative Markdown link helper and update all writers + `write-verbs.ts`.
3. Update `plugins/kk/skills/wiki-authoring/SKILL.md` and sync `docs/design/kk-wiki-workspace.md` and `docs/04_DESIGN.md`.
4. Update affected wiki unit/CLI tests and run `bun run lint`, `bun run test`, and `bun run build`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
