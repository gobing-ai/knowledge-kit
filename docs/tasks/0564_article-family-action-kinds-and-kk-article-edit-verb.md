---
schema_version: 1
name: Article-family action kinds and kk article edit verb
status: todo
template: feature-impl
created_at: 2026-12-21T22:31:49.807Z
updated_at: "2026-12-21T22:31:49.943Z"
feature_id: G88
priority: P1
tags:
  - board
  - actions
  - cli

---

## 0564. Article-family action kinds and kk article edit verb

### Background

Implements: R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R7 — Fine-tune an artifact from the console before publishing; R9 — Starting a new IT Content run from a brief; R11 — Mutations disabled renders read-only consoles; R13 — Path traversal and foreign values are refused (server half: action kinds and the new edit verb).

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §5.
- Extends the guarded plane in `apps/cli/src/board/action-plane.ts` / `actions.ts`; independent of the projector task.

### Requirements

- [ ] R1. Add closed kinds `news-publish-check`, `article-new`, `article-generate`, `article-publish`, `article-publish-retry`, `article-publish-check`, `article-edit`, `article-revert` to `ActionKind`, `ACTION_KINDS`, `ALLOWED_KEYS` and `resolveArgv`, with the argv in the design table.
- [ ] R2. Work directories are derived server-side from `day`/`slug`, never accepted from the client; `article-new` refuses an existing slug folder and a brief path outside the project or not ending `.md`.
- [ ] R3. `scopeOf` keys article kinds on `ops-console:article-<slug>`; live article kinds require `typedConfirm === slug`; dummy/dry-run paths stay non-live.
- [ ] R4. New verb `kk article edit --slug --artifact draft|draft-ja|draft-zh --from-file <path|-> --base-sha <hex> | --revert`, reusing the news edit base-sha conflict, backup and revert machinery; `kk news edit` unchanged.
- [ ] R5. With `board.actions.enabled` false every new kind is refused like the existing ones.
- [ ] R6. docs/04_DESIGN.md documents the new kinds and verb in the same commit (T3).

### Acceptance Criteria

- [ ] AC1 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [ ] AC2 — Fine-tune an artifact from the console before publishing
- [ ] AC3 — Starting a new IT Content run from a brief
- [ ] AC4 — Mutations disabled renders read-only consoles
- [ ] AC5 — Path traversal and foreign values are refused

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

- Approach: extend the existing resolver switch and `scopeOf`; enable `registerContentEditCommand` for `noun === 'article'` with a per-noun artifact map (`3-draft-draft-article{,.ja,.zh}.md`).
- Rejected: a separate article action plane or Desk `/api/desk/*` mutation (duplicates guards); free-form path params.
- Invariants: closed allowlist, no shell, argv-only spawn, audit-before-spawn, single-use token bound to sha256(kind+argv); edit body only on stdin.
- Signatures: `resolveArgv(kind, params, ctx?: { worksDir: string; projectRoot: string })` if derivation needs roots.

### Plan

1. Write refusal tests first (unknown key, bad slug, traversal brief, existing slug, live without confirm, mutations off).
2. Contracts + resolver + scopeOf.
3. `kk article edit` verb + tests.
4. Docs surface update.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G88

### History
