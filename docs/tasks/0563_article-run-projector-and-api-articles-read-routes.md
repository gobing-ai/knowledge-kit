---
schema_version: 1
name: Article run projector and /api/articles read routes
status: todo
template: feature-impl
created_at: 2026-12-21T22:31:49.804Z
updated_at: "2026-12-21T22:31:49.842Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk

---

## 0563. Article run projector and /api/articles read routes

### Background

Implements: R3 — IT Content picks one run by its content folder and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R12 — Missing or malformed run data degrades without blanking the tab; R13 — Path traversal and foreign values are refused (server half: the IT Content data the tab renders).

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §4.
- The retired projector `apps/cli/src/board/itc.ts` (`git show 7c4b91c67^:apps/cli/src/board/itc.ts`) is the reference for receipt/outcome projection.
- Runs in parallel with the action-kind task; the IT Content tab task depends on it.

### Requirements

- [ ] R1. Factor the summary `kk article status` / `kk news status` print into one exported builder shared by the CLI verb and the reader, with byte-identical CLI output.
- [ ] R2. `apps/cli/src/board/article.ts` exports `listArticleRuns` (slug, title from request.json, updated time, state; newest first) and `projectArticleRun` (summary, step-timing timeline, stage-grouped artifacts, gate/judge verdict, per-window check/outcome/receipts with semantic channel outcomes, 5-report Markdown, recorded Spur run id).
- [ ] R3. Reader serves `GET /api/articles`, `GET /api/articles/:slug`, `GET /api/articles/:slug/artifacts/:id` (read-only, same origin/method rules as `/api/days*`).
- [ ] R4. Slug must match `^[a-z0-9][a-z0-9-]{0,95}$`; artifact ids come from an allowlist; every path resolves through `safeRealPath` under `<works_dir>/kk-article-generate`; refusals are 4xx naming the parameter without echoing it.
- [ ] R5. Missing or malformed files project as `unavailable` with a diagnostic naming the file; previews cap at `MAX_PREVIEW_BYTES`; public links render only when validated http(s).

### Acceptance Criteria

- [ ] AC1 — IT Content picks one run by its content folder and shows its status header
- [ ] AC2 — Run detail exposes a stage timeline and artifact browser for debugging
- [ ] AC3 — Verification pane shows gate verdicts and per-channel publish outcomes
- [ ] AC4 — Missing or malformed run data degrades without blanking the tab
- [ ] AC5 — Path traversal and foreign values are refused

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

- Approach: pure projector module beside `day.ts`, composed from the shared status builder + file observations (`observeRelative`, `safeRealPath`, `MAX_PREVIEW_BYTES` from `collect.ts`); routes added in `reader.ts` next to `/api/days*`.
- Rejected: shelling out to `kk article status` per request (process cost, error shape); importing runs into `desk_*` tables (ADR-072).
- Invariants: read-only; no plugin runtime imported into the Board API bundle; unrecorded data is `unavailable`, never inferred.
- Contracts: `ArticleRunSummary`, `ArticleRunDigest` in `@gobing-ai/kk-board/contracts`.

### Plan

1. Write the failure list (traversal, malformed JSON, missing step-timing, foreign artifact id, oversized preview) as fixture-dir tests.
2. Factor the status builder; prove CLI output unchanged.
3. Implement `article.ts` projector reusing itc.ts receipt logic.
4. Wire reader routes + contracts.
5. Update docs/04_DESIGN.md surface (T3).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G88

### History
