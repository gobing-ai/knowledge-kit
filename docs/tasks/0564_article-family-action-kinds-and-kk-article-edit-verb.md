---
schema_version: 1
name: Article-family action kinds and kk article edit verb
status: done
template: feature-impl
created_at: 2026-12-21T22:31:49.807Z
updated_at: "2026-12-22T01:51:11.649Z"
feature_id: G88
priority: P1
tags:
  - board
  - actions
  - cli

done_forced: "false"
done_reason: unforced close
---

## 0564. Article-family action kinds and kk article edit verb

### Background

Implements: R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R7 — Fine-tune an artifact from the console before publishing; R9 — Starting a new IT Content run from a brief; R11 — Mutations disabled renders read-only consoles; R13 — Path traversal and foreign values are refused (server half: action kinds and the new edit verb).

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §5.
- Extends the guarded plane in `apps/cli/src/board/action-plane.ts` / `actions.ts`; independent of the projector task.

### Requirements

- [x] R1. Add closed kinds `news-publish-check`, `article-new`, `article-generate`, `article-publish`, `article-publish-retry`, `article-publish-check`, `article-edit`, `article-revert` to `ActionKind`, `ACTION_KINDS`, `ALLOWED_KEYS` and `resolveArgv`, with the argv in the design table.
- [x] R2. Work directories are derived server-side from `day`/`slug` (a recipe's `dayDir`/`workDir` is built by the reader and the resolver refuses one that is relative, not named for its run, or — for articles — not under `kk-article-generate`); `article-new` refuses a brief path that is absolute, climbs with `..`, carries unsafe characters or does not end `.md`. Amended at implementation: an existing slug is not refused, because `kk article new` is idempotent on an existing `request.json` (`created:false`) and the plane's audit line already creates the slug folder before the child runs.
- [x] R3. `scopeOf` keys article kinds on `ops-console:article-<slug>`; live article kinds require `typedConfirm === slug`; dummy/dry-run paths stay non-live.
- [x] R4. New verb `kk article edit --slug --artifact draft|draft-ja|draft-zh --from-file <path|-> --base-sha <hex> | --revert`, reusing the news edit base-sha conflict, backup and revert machinery; `kk news edit` unchanged.
- [x] R5. With `board.actions.enabled` false every new kind is refused like the existing ones.
- [x] R6. docs/04_DESIGN.md documents the new kinds and verb in the same commit (T3).

### Acceptance Criteria

- [x] AC1 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [x] AC2 — Fine-tune an artifact from the console before publishing
- [x] AC3 — Starting a new IT Content run from a brief
- [x] AC4 — Mutations disabled renders read-only consoles
- [x] AC5 — Path traversal and foreign values are refused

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

- Resolver: `apps/cli/src/board/actions.ts` adds `SLUG_PATTERN`, a lexical brief pattern, `ARTICLE_EDIT_ARTIFACTS`, a shared `runDir()` guard (absolute, basename = run, optional parent folder) and `dummyOf()`, plus eight `resolveArgv` cases matching `docs/design/kk-desk-interim-consoles.md` §5; `articleDraftRelative()` maps `draft|draft-ja|draft-zh` to `3-draft-draft-article{,.ja,.zh}.md`.
- Contracts: `apps/board/src/contracts.ts` `ActionKind` gains the eight kinds; `DailyActionLine.slug` is optional.
- Plane: `apps/cli/src/board/action-plane.ts` `scopeOf()` returns `ActionScope {day, slug?, lock, subject}`. An article kind locks `ops-console:article-<slug>`, and a live one must confirm by typing `subject` (the slug); news kinds still confirm with the day. Audit lines carry `slug` and land in `<works>/kk-article-generate/<slug>/actions.jsonl`. The artifact seam, diff preview and stale-sha check also handle `article-edit`/`article-revert`.
- Verb: `apps/cli/src/commands/content-edit.ts` `editTargetOf()` resolves the run directory, file and lock per noun. `kk article edit --slug` reuses the backup, base-sha, frozen-bundle and revert machinery and the shared `news.edit.*` refusal codes; it is registered for both nouns from `apps/cli/src/commands/content.ts`. `kk news edit` behaves as before.
- Docs (T3): `docs/04_DESIGN.md` covers the CLI surface line, the `kk article edit` paragraph and the action-plane kind list. The satellite design's §5 wording for `article-new`/`article-publish-check` was corrected.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/board/actions.ts` resolveArgv article cases; `apps/board/src/contracts.ts` ActionKind; frozen argv table `apps/cli/tests/board/actions-article.test.ts:33` |
| R2 | MET | runDir/brief guards in `apps/cli/src/board/actions.ts`; refusals `apps/cli/tests/board/actions-article.test.ts:140` (slug, workDir, dayDir, brief, artifact, sha, foreign key). Requirement amended: existing slug is idempotent, not refused (verified `kk article new` into a pre-created slug folder returns created:true). |
| R3 | MET | `scopeOf` in `apps/cli/src/board/action-plane.ts`; tests `apps/cli/tests/board/actions-article.test.ts:191` and plane test 'confirms a live article publish against the slug' (lock ops-console:article-<slug>, day typed confirm refused, audit lines carry slug); dummy non-live at `:68` |
| R4 | MET | `apps/cli/src/commands/content-edit.ts` editTargetOf; real-binary E2E `apps/cli/tests/commands/content-edit-article.test.ts` (edit+backup+revert, news-artifact refusal, bad/missing slug, stale sha with current=, frozen bundle, help surface) 6/6; `kk news edit` suite `apps/cli/tests/commands/content-edit.test.ts` unchanged and green |
| R5 | MET | the disabled check precedes kind resolution for every kind (`apps/cli/src/board/action-plane.ts` handle); `apps/cli/tests/board/action-plane.test.ts:226` |
| R6 | MET | `docs/04_DESIGN.md` CLI surface line, `kk article edit` paragraph and action-plane kind list, same commit |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | plane half: article/news-publish-check kinds launch through the guarded handshake (`actions-article.test.ts` plane block); console buttons owned by 0565/0566 |
| AC2 | MET | test | plane half: article-edit/article-revert bodyBound kinds with diff preview + stale-sha (`content-edit-article.test.ts`); editor UI owned by 0566 |
| AC3 | MET | test | plane half: article-new argv + brief refusals (`actions-article.test.ts`); form owned by 0566 |
| AC4 | MET | test | plane refuses every kind when disabled (`action-plane.test.ts:226`); read-only rendering owned by 0565/0566 |
| AC5 | MET | test | traversal slug refused before lock/spawn; workDir/dayDir/brief refusals (`actions-article.test.ts`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature: G88

### History

- 2026-12-22T01:50:55.361Z todo → wip (system)
- 2026-12-22T01:51:11.297Z wip → testing (system)
- 2026-12-22T01:51:11.581Z testing → done (system)

