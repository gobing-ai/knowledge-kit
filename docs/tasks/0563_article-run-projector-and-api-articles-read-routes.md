---
schema_version: 1
name: Article run projector and /api/articles read routes
status: done
template: feature-impl
created_at: 2026-12-21T22:31:49.804Z
updated_at: "2026-12-22T03:27:26.812Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk

done_forced: "false"
done_reason: unforced close
---

## 0563. Article run projector and /api/articles read routes

### Background

Implements: R3 — IT Content picks one run by its content folder and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R12 — Missing or malformed run data degrades without blanking the tab; R13 — Path traversal and foreign values are refused (server half: the IT Content data the tab renders).

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §4.
- The retired projector `apps/cli/src/board/itc.ts` (`git show 7c4b91c67^:apps/cli/src/board/itc.ts`) is the reference for receipt/outcome projection.
- Runs in parallel with the action-kind task; the IT Content tab task depends on it.

### Requirements

- [x] R1. Factor the summary `kk article status` / `kk news status` print into one exported builder shared by the CLI verb and the reader, with byte-identical CLI output.
- [x] R2. `apps/cli/src/board/article.ts` exports `listArticleRuns` (slug, title from request.json, updated time, state; newest first) and `projectArticleRun` (summary, step-timing timeline, stage-grouped artifacts, gate/judge verdict, per-window check/outcome/receipts with semantic channel outcomes, 5-report Markdown, recorded Spur run id).
- [x] R3. Reader serves `GET /api/articles`, `GET /api/articles/:slug`, `GET /api/articles/:slug/artifacts/:id` (read-only, same origin/method rules as `/api/days*`).
- [x] R4. Slug must match `^[a-z0-9][a-z0-9-]{0,95}$`; artifact ids come from an allowlist; every path resolves through `safeRealPath` under `<works_dir>/kk-article-generate`; refusals are 4xx naming the parameter without echoing it.
- [x] R5. Missing or malformed files project as `unavailable` with a diagnostic naming the file; previews cap at `MAX_PREVIEW_BYTES`; public links render only when validated http(s).

### Acceptance Criteria

- [x] AC1 — IT Content picks one run by its content folder and shows its status header
- [x] AC2 — Run detail exposes a stage timeline and artifact browser for debugging
- [x] AC3 — Verification pane shows gate verdicts and per-channel publish outcomes
- [x] AC4 — Missing or malformed run data degrades without blanking the tab
- [x] AC5 — Path traversal and foreign values are refused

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

| File | Change |
| --- | --- |
| `apps/cli/src/status-progress.ts` | R1: `statusSummary(fs, workDir, type, window?)` — the former `content.ts` `statusPayload` body moved verbatim (with `variantCount`); one builder for the CLI verb and the reader. |
| `apps/cli/src/commands/content.ts` | `statusAction` calls `statusSummary`; local `readJson`/`optionalString`/`variantCount`/`statusPayload`/`parseJson` removed. CLI output unchanged (content-status tests green). |
| `apps/board/src/contracts.ts` | `ArticleRunSummary`, `ArticleStage`, `ArticleArtifact`, `ArticleJudge`, `ArticleWindow`, `ArticleRunDigest`, `ArticleArtifactDocument`. |
| `apps/cli/src/board/article.ts` | R2/R4/R5: `listArticleRuns`, `projectArticleRun`, `articleArtifact`. Reads only through `observeRelative` (realpath-contained, `MAX_PREVIEW_BYTES` cap); fixed artifact allowlist plus `report.<name>`; publish windows reuse `publishingEvidence`/`bundleEvidence` from `news.ts`, then filter receipt URLs through `isPublicHttpUrl`; malformed request/verdict/check/bundle → `board.article.file-invalid` diagnostic naming the file. |
| `apps/cli/src/board/day.ts` | `parseDurations` exported for reuse (no behavior change). |
| `apps/cli/src/board/reader.ts` | R3: `GET /api/articles`, `/api/articles/:slug`, `/api/articles/:slug/artifacts/:id`; query params refused through `parseQuery`; non-GET handled by the existing 405 path; refusals never echo the value. |
| `docs/04_DESIGN.md` | Route table rows for the three endpoints (T3). |
| `apps/cli/tests/board/article.test.ts` | Failure list (9 cases) written before the code. |

Deviation: slug validation reuses `SLUG_PATTERN` from `actions.ts`, which is a stricter subset of R4's regex, so the reader and the action plane accept the same slugs.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/status-progress.ts statusSummary; content.ts statusAction uses it; tests/content-status-progress.test.ts + content-status-bundle-0435.test.ts + commands/content.test.ts green; apps/cli/tests/board/article.test.ts asserts digest.status equals statusSummary |
| R2 | MET | apps/cli/src/board/article.ts listArticleRuns/projectArticleRun; apps/cli/tests/board/article.test.ts list + digest cases |
| R3 | MET | apps/cli/src/board/reader.ts /api/articles routes; apps/cli/tests/board/article.test.ts route cases 200/400/404/405 |
| R4 | MET | SLUG_PATTERN + artifactSpec allowlist + observeRelative containment; apps/cli/tests/board/article.test.ts refusal cases (no echo, foreign id, symlink absent) |
| R5 | MET | file-invalid diagnostics naming files, too-large state, isPublicHttpUrl filter; apps/cli/tests/board/article.test.ts malformed/oversize/javascript: URL cases |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | apps/cli/tests/board/article.test.ts listArticleRuns + digest status header |
| AC2 | MET | test | apps/cli/tests/board/article.test.ts timeline + artifacts by stage + articleArtifact |
| AC3 | MET | test | apps/cli/tests/board/article.test.ts judge + windows targets/checks provenance.digestMatch |
| AC4 | MET | test | apps/cli/tests/board/article.test.ts malformed files -> diagnostics, empty timeline, null title |
| AC5 | MET | test | apps/cli/tests/board/article.test.ts bad slug 400 no echo, unknown artifact 400, symlink absent, query 400, DELETE 405 |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | lint | — | bun run lint: biome 1262 files clean; all workspace typechecks exit 0 |
| P4 | focused-tests | — | article + status + content + reader tests: 64 pass 0 fail; article.ts 96.97% fn / 98.43% line; status-progress.ts 100/91.67 |
| P4 | build | — | bun run build exit 0 |
| P4 | full-gate | — | integrated bun run gate owed at end of G88 (0566) |

### References

- Feature: G88

### History

- 2026-12-22T03:27:16.536Z todo → wip (system)
- 2026-12-22T03:27:26.428Z wip → testing (system)
- 2026-12-22T03:27:26.721Z testing → done (system)

