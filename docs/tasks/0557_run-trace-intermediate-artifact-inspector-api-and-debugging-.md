---
schema_version: 1
name: Run Trace & Intermediate Artifact Inspector API and Debugging Console
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.612Z
updated_at: "2026-12-18T06:05:33.639Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P0
tags:
  - kk-desk
  - observability
  - security
  - board-api
estimate_hours: 6

dependencies: ["0556"]
done_forced: "false"
done_reason: unforced close
---

## 0557. Run Trace & Intermediate Artifact Inspector API and Debugging Console

### Background

Implements: R8 — Run Trace and Intermediate Artifact Inspector for Generation, Publish, and Bot Fetch Runs (depends on Media Desk v3 6-tab shell).

Delivers end-to-end failure tracing and intermediate artifact inspection across Generation, Publish, and Bot Fetch runs anchored to `docs/design/prototypes/kk-desk/run-inspector.html` and `docs/design/kk-desk-v3-media-desktop.md` §2.1. Exposes bounded, path-traversal-safe Board API projections and the dedicated Run Inspector UI tab deep-linkable via `#tab=inspector&run=<runId>`.

Rubric: E6 D1 L2 C1 R2 = 12 → decompose (force: R=high due to filesystem artifact reading path-jail and safe retry invariants).

**Refine corrections (2026-12-17):**
- `apps/cli/src/board/desk.ts:500` already implements a `jailed(...)` realpath helper for `/api/desk/files/`, and `apps/cli/src/board/desk.ts:458-464` already projects `workflowRuns` from `desk_productions.workflow_run_id`. Task `0557` generalizes realpath jailing across four allowlisted root families (`<worksDir>/kk-desk/articles/`, `<worksDir>/kk-desk/readback-runs/`, `<worksDir>/<workflow>/` for `kk-music|kk-solo-podcast|kk-video-generate|kk-article-generate|kk-news-generate`, and `<projectPath>/.spur/run/`) instead of reading arbitrary filesystem paths.
- `apps/cli/src/publish-core.ts:37-65` defines the authoritative `ReceiptSchema` (`status: 'succeeded' | 'failed' | 'uncertain'`, `effect: 'none' | 'confirmed' | 'unknown'`). `POST /api/desk/runs/:runId/retry` MUST validate receipts against `ReceiptSchema` and refuse (`409 desk.retry.unsafe`) any target whose receipt is not strictly `{ status: 'failed', effect: 'none' }` for publish runs; for fetch runs (`readback-runs/`), retry re-invokes read-only collection; for generation runs, it returns `409 desk.retry.use_resume`.
- `@gobing-ai/spur/board/ui` cannot be imported in `bun test` (`apps/board/src/desk/publish-drawer-view.ts:6-13`), so all pure waterfall, filter, diff, diagnostic, and Repro CLI builder functions MUST reside in kit-free `apps/board/src/desk/run-inspector-view.ts` while `run-inspector-panel.tsx` stays a thin kit wrapper.

### Requirements

- [x] R1. Implement `apps/cli/src/desk/run-inspector.ts` and mount read-only `GET /api/desk/runs` (query params `category`, `status`, `itemId`, `limit`) and `GET /api/desk/runs/:runId/artifacts` (optional `?file=<relPath>`) in `apps/cli/src/board/desk.ts`, indexing Generation (`desk_productions` + workflow run dirs), Publish (`4-publish/` plans/checks/receipts/outcomes), and Bot Fetch (`<worksDir>/kk-desk/readback-runs/<runId>/`) runs with `step-timing.json` + Spur state waterfalls and explicit `availability: 'available' | 'missing'` per artifact.
- [x] R2. Enforce strict security bounds on artifact reading: realpath containment inside the run's resolved allowlisted `workDir` root, explicit relative-path validation (rejecting leading `/`, `\`, `..`, NUL bytes, symlink escapes with 400/403), allowlisted text extensions (`.json`, `.md`, `.yaml`, `.yml`, `.txt`, `.log`, `.vtt` only — rejecting `.env`, `.db`, binaries with 403), and a 256 KB (`262144` bytes) per-file read cap returning `truncated: true` without attempting to `JSON.parse` truncated bodies.
- [x] R3. Implement guarded `POST /api/desk/runs/:runId/retry` (strict Zod schema, `allowActions` + Origin/Host + `X-KK-Action: 1`, resending only `kk-publish` receipts verified via `ReceiptSchema` as `status: 'failed' && effect: 'none'` or re-running safe bot fetch; refusing `effect: 'unknown' | 'confirmed'` with 409), add `DeskClient` run-inspector methods (`runs`, `runArtifacts`, `runArtifactFile`, `retryRun`), build kit-free `apps/board/src/desk/run-inspector-view.ts` + `apps/board/src/desk/run-inspector-panel.tsx` wired into `index.tsx` (`#tab=inspector&run=<runId>`), and document the new `/api/desk/runs*` surface in `docs/04_DESIGN.md` in the same commit.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Run Trace and Intermediate Artifact Inspector for Generation, Publish, and Bot Fetch Runs (req: R1; R2; R3)
  Given recorded Generation, Publish, or Bot Fetch workflow runs and their run directories under works_dir or .spur/run
  When the operator navigates to Run Inspector directly or via a #run=<runId> drill-down link, selects a workflow node, inspects intermediate files, or triggers a safe recovery action
  Then GET /api/desk/runs and GET /api/desk/runs/:runId/artifacts return bounded, path-traversal-safe run summaries, node execution timelines from step-timing.json and Spur state, and intermediate artifact listings with explicit available or missing status
  And the Run Inspector UI renders category and failed-only filters, an interactive Node Execution Waterfall, a file tree beside a Structured JSON/File, Stdout/Stderr Log, and Input-to-Output Diff viewer, actionable diagnostics, and safe recovery triggers (Retry Failed effect: none, Resume from Step, Copy Repro CLI)
  And all new API surfaces are documented in docs/04_DESIGN.md in the same commit and pass bun run gate with at least 90 percent per-file line and function coverage
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:24:25.086Z

- **Allowed root families for run `workDir`:** Only `<worksDir>/kk-desk/articles/*`, `<worksDir>/kk-desk/readback-runs/*`, `<worksDir>/(kk-music|kk-solo-podcast|kk-video-generate|kk-article-generate|kk-news-generate)/*`, and `<projectPath>/.spur/run/*`. Any `workDir` recorded outside these allowlisted realpath prefixes is refused with `403 desk.artifact.outside_root`.
- **Truncated JSON handling:** When a `.json` file exceeds 256 KB (`262144` bytes), return `{ content: slicedUtf8, truncated: true, sizeBytes, parsedJson: undefined }` so the UI shows a clear truncation banner + raw text instead of throwing a `SyntaxError`.
- **Safe retry scope:** Publish retry validates target receipts with `ReceiptSchema` (`apps/cli/src/publish-core.ts:37-65`) and ONLY allows `status === 'failed' && effect === 'none'`. Fetch retry re-runs the read-only bot readback sync seam. Generation runs are never retried via `/retry` (HTTP 409 directs operators to `/api/desk/runs/:runId/continue` or Studio re-launch).
- **Zero-crash empty state for Bot Fetch before Task 0561:** If `<worksDir>/kk-desk/readback-runs/` does not yet exist on disk, `listDeskRuns` silently yields zero fetch runs without throwing `ENOENT`.

### Design

**Approach:**
1. **Run Inspector Service (`apps/cli/src/desk/run-inspector.ts`):**
   - Injectable dependencies: `{ fs: FileSystem, store: DeskStore, worksDir: string, projectPath: string, realpath?: (p: string) => Promise<string> }`.
   - Core DTOs:
     ```ts
     export type DeskRunCategory = 'generation' | 'publish' | 'fetch';
     export type DeskRunStatus = 'running' | 'paused' | 'failed' | 'succeeded';

     export interface DeskRunSummary {
         runId: string;
         category: DeskRunCategory;
         workflow: string;
         status: DeskRunStatus;
         itemId?: string;
         itemTitle?: string;
         workDir?: string;
         failedStep?: string;
         startedAt?: string;
         finishedAt?: string;
         durationMs?: number;
     }

     export interface DeskRunStep {
         id: string;
         status: 'succeeded' | 'failed' | 'paused' | 'skipped' | 'running';
         durationMs?: number;
         startedAt?: string;
         finishedAt?: string;
         error?: string;
         artifacts: readonly string[];
     }

     export interface DeskArtifactEntry {
         path: string;            // workDir-relative POSIX path
         kind: 'json' | 'markdown' | 'yaml' | 'log' | 'text';
         availability: 'available' | 'missing';
         sizeBytes?: number;
         stepId?: string;
     }

     export interface DeskArtifactContent {
         path: string;
         availability: 'available' | 'missing';
         sizeBytes: number;
         truncated: boolean;
         content?: string;
         parsedJson?: unknown;
     }
     ```
   - `listDeskRuns(opts, filter)`: merges runs from (a) `desk_productions` rows with `workflow_run_id` / JSON output `workDir`, (b) `<worksDir>/kk-desk/readback-runs/<runId>/run.json` (when directory exists), and (c) matching Spur run state files under `<projectPath>/.spur/run/`. Sorts newest first, applies `category`, `status`, `itemId`, and `limit` (default 50, max 100).
   - `inspectDeskRun(opts, runId)`: resolves `workDir`, validates realpath against allowlisted root families, reads `step-timing.json` + Spur run state / `4-publish/{bundle,plan.*,check.*,outcome.*}.json` + `4-publish/receipts/*.json` + `run.json` (fetch) to construct the ordered `timeline`, expected-vs-actual `artifacts` list (`availability: 'available' | 'missing'`), and deterministic `diagnostics` (e.g., expired bot profile, `effect: 'none'` retryable failure, missing `brief.yaml`, non-zero exit code).
   - `readRunArtifact(opts, runId, relPath)`:
     1. Rejects empty path, leading `/` or `\`, NUL byte, or `..` segment (`400 desk.artifact.invalid_path`).
     2. Checks lowercase extension against `ALLOWED_ARTIFACT_EXTENSIONS = new Set(['.json', '.md', '.yaml', '.yml', '.txt', '.log', '.vtt'])` (`403 desk.artifact.forbidden`).
     3. Resolves realpath of both `workDir` and `join(workDir, relPath)` and enforces `targetReal.startsWith(workDirReal + sep)` (`403 desk.artifact.outside_root`).
     4. If missing on disk, returns `{ path: relPath, availability: 'missing', sizeBytes: 0, truncated: false }`.
     5. Reads at most `MAX_ARTIFACT_BYTES = 262_144` bytes; sets `truncated = sizeBytes > MAX_ARTIFACT_BYTES`; parses `parsedJson` only when `!truncated && ext === '.json'`.
   - `classifyRetrySafety(opts, runId, target?)`: for `publish`, reads `4-publish/receipts/*.json` through `ReceiptSchema` and returns `{ safe: true, targets: [...] }` ONLY when matching targets have `status === 'failed' && effect === 'none'`; otherwise `{ safe: false, code: 'desk.retry.unsafe', reason }`.
2. **Board API Routes (`apps/cli/src/board/desk.ts` + `apps/cli/src/desk/schemas.ts`):**
   - `DeskRunRetrySchema = z.object({ target: z.string().min(1).max(120).optional() }).strict()`.
   - `GET /api/desk/runs` (read-only, no `X-KK-Action` required).
   - `GET /api/desk/runs/:runId/artifacts` (read-only; returns index when `?file` omitted, or `DeskArtifactContent` when `?file=<relPath>` present).
   - `POST /api/desk/runs/:runId/retry` (guarded by `requireAction` + `DeskRunRetrySchema`; delegates safe publish retry through `publishLauncher` / injectable `retryPublish` seam or fetch retry through injectable `retryFetch` seam).
3. **Board UI (`apps/board/src/desk/client.ts`, `run-inspector-view.ts`, `run-inspector-panel.tsx`, `index.tsx`):**
   - `DeskClient` gains `runs(filter?)`, `runArtifacts(runId)`, `runArtifactFile(runId, file)`, `retryRun(runId, target?)`.
   - `run-inspector-view.ts` (kit-free): pure helpers `filterRuns`, `buildStepWaterfall`, `computeLineDiff(before, after)`, `buildReproCliCommand(run)` (generates copyable `kk` / `spur workflow run` CLI command), and `canRetryRun(detail)`.
   - `run-inspector-panel.tsx`: 2-pane debugging console anchored to `docs/design/prototypes/kk-desk/run-inspector.html` — left Run History sidebar (category pills `All | Generation | Publish | Fetch`, `Failed only` toggle, status badges), right Node Execution Waterfall + Artifact Tree + 3-tab viewer (`Structured JSON/File` | `Stdout/Stderr Log` | `Input→Output Diff`) + Diagnostics banner + recovery actions (`Retry Failed (effect: none)`, `Resume from Step`, `Copy Repro CLI`).
   - Replace the placeholder `inspector` tab in `apps/board/src/desk/index.tsx` with `<RunInspectorPanel />` bound to `#tab=inspector&run=<runId>`.
4. **Docs (`docs/04_DESIGN.md`):**
   - Document `GET /api/desk/runs`, `GET /api/desk/runs/:runId/artifacts`, and `POST /api/desk/runs/:runId/retry` (query params, security bounds, status codes) in the same commit (T3).

**Rejected:**
- Exposing arbitrary file paths via query string without `runId` root resolution (directory traversal risk).
- Embedding raw JSON logs inline inside Studio/Publish cards (clutters daily workflows and misses Bot Fetch runs).
- Auto-retrying `effect: 'unknown'` receipts (risks duplicate live public posts on external platforms).

**Invariants:**
- Never retry `effect: 'unknown'` or `effect: 'confirmed'` publish targets.
- Missing artifacts always report `availability: 'missing'` (never synthesize empty JSON).
- Path traversal, symlink escape, and disallowed extensions always fail closed with `400`/`403`.
- `docs/04_DESIGN.md` updated in the same commit; `>= 90%` per-file line and function coverage.

### Plan

1. Create `apps/cli/src/desk/run-inspector.ts` with `listDeskRuns`, `inspectDeskRun`, `readRunArtifact` (realpath jail, extension allowlist, 256 KB truncation cap), and `classifyRetrySafety` (`ReceiptSchema` `effect: 'none'` verification).
2. Add `DeskRunRetrySchema` in `apps/cli/src/desk/schemas.ts` and mount `GET /api/desk/runs`, `GET /api/desk/runs/:runId/artifacts`, and guarded `POST /api/desk/runs/:runId/retry` in `apps/cli/src/board/desk.ts`.
3. Add unit & security tests in `apps/cli/tests/desk/run-inspector.test.ts` covering: Generation/Publish/Fetch indexing, `availability: 'missing'`, `..` traversal refusal (400), symlink escape refusal (403), `.env`/`.db` extension refusal (403), 256 KB truncation without JSON parse crash, `effect: 'unknown'` retry refusal (409), safe `effect: 'none'` retry, and `allowActions: false` 403 lock.
4. Extend `apps/board/src/desk/client.ts` with `runs`, `runArtifacts`, `runArtifactFile`, and `retryRun`.
5. Implement kit-free `apps/board/src/desk/run-inspector-view.ts` and `apps/board/src/desk/run-inspector-panel.tsx`, wire into `apps/board/src/desk/index.tsx` (`#tab=inspector&run=<runId>`), and add `apps/board/tests/desk/run-inspector-view.test.ts` (`>= 90%` per-file coverage).
6. Update `docs/04_DESIGN.md` with the `/api/desk/runs*` API contract in the same commit.
7. Run `bun scripts/build-board.ts`, focused tests (`bun test apps/cli/tests/desk/run-inspector.test.ts apps/board/tests/desk/run-inspector-view.test.ts`), and `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

#### Chunk 1 — (CLI service + schema + board routes + tests)

| File | Lines | What / Why |
| --- | --- | --- |
| `apps/cli/src/desk/run-inspector.ts` | 1-890 | NEW FILE. The Run Inspector backend: DTOs (`DeskRunSummary`, `DeskRunStep`, `DeskArtifactEntry`, `DeskArtifactContent`, `DeskRunDiagnostic`, `DeskRetryTarget`, `DeskRetrySafety`, `DeskRunDetail`), `RunInspectorDeps` `{ fs, store, worksDir, projectPath, realpath? }`, `DeskRunFilter`, retry seam types (`RetryPublish`, `RetryFetch`, `DeskRetryInput`, `DeskFetchRetryInput`, `DeskRetryDispatch`), `DeskRunInspectorError { code, status }`, constants `MAX_ARTIFACT_BYTES` 262144 / `ALLOWED_ARTIFACT_EXTENSIONS` / `DESK_WORKFLOW_DIRS` / `DESK_RUN_LIMIT_DEFAULT|MAX`. Exports `listDeskRuns`, `inspectDeskRun`, `readRunArtifact`, `classifyRetrySafety`. |
| `apps/cli/src/desk/run-inspector.ts` | 221-262 | `canonical()` realpath helper (injected seam → `fs.realPath` → lexical fallback) + `allowlistedRoots()` / `resolveAllowedWorkDir()` — the four allowlisted root families (`kk-desk/articles`, `kk-desk/readback-runs`, the five `kk-*` workflow dirs, `<projectPath>/.spur/run`); any workDir outside them throws 403 `desk.artifact.outside_root`. |
| `apps/cli/src/desk/run-inspector.ts` | 280-437 | `statusOf()` status-alias map, `indexRuns()` merging `desk_productions` rows (`workflow_run_id` + `outputJson.workDir` / articles-dir fallback), `<worksDir>/kk-desk/readback-runs/<runId>/run.json` (zero fetch runs, no ENOENT when the dir is absent), matching `.spur/memory/runs/*.state.json`, and `.spur/run/<runId>` workDir fallback; `summarize()`. |
| `apps/cli/src/desk/run-inspector.ts` | 439-448 | `listDeskRuns(deps, filter)`: sort newest-first by `startedAt`, filter `category`/`status`/`itemId`, clamp `limit` (default 50, max 100). |
| `apps/cli/src/desk/run-inspector.ts` | 452-565 | `readStepTiming()` (JSONL incl. optional `exitCode`, malformed lines skipped), `readReceipts()` (`4-publish/receipts/*.json` validated through `ReceiptSchema`), `collectArtifacts()` (walk `workDir`, extension allowlist, canonical containment per file, expected-missing rows for `step-timing.json` / `4-publish/bundle.json` / `run.json` with `availability: 'missing'`), `stepIdFor()`. |
| `apps/cli/src/desk/run-inspector.ts` | 567-713 | `buildTimeline()` (step-timing + per-receipt `publish:<key>` steps + synthetic `publish` step when bundle/plan artifacts exist, failed-step marking, artifact attachment) and `collectDiagnostics()` (missing artifact, non-zero exit, retryable `failed+none`, unsafe `unknown|confirmed|uncertain`, invalid receipt, expired bot profile vs generic fetch error, missing `brief.yaml` for `kk-video-generate`). |
| `apps/cli/src/desk/run-inspector.ts` | 715-789 | `classifySeed()` / exported `classifyRetrySafety(deps, runId, target?)`: generation → `desk.retry.use_resume`; fetch → safe with no targets; publish → safe ONLY for receipts whose `ReceiptSchema` says `status: 'failed' && effect: 'none'` (matches by receipt key or `receipt.target`), otherwise `desk.retry.unsafe` with a reason; unknown run → `desk.run.unknown`. |
| `apps/cli/src/desk/run-inspector.ts` | 791-890 | `inspectDeskRun()` (run detail: workDir jail check, timeline, artifacts, diagnostics, retry verdict, derived `failed` status) and `readRunArtifact()` — the five ordered steps: 400 `desk.artifact.invalid_path` (empty, `..` segment, leading `/`, `\`, NUL), 403 `desk.artifact.forbidden` (extension), 403 `desk.artifact.outside_root` (realpath jail inside workDir), explicit `missing`, then ≤262144-byte read with `truncated: true` and JSON parsed only when not truncated. |
| `apps/cli/src/desk/schemas.ts` | 274-275 | ADDED `DeskRunRetrySchema = z.object({ target: z.string().min(1).max(120).optional() }).strict()`. |
| `apps/cli/src/board/desk.ts` | 36-49 | Imports from `../desk/run-inspector`. |
| `apps/cli/src/board/desk.ts` | 73 | Import `DeskRunRetrySchema`. |
| `apps/cli/src/board/desk.ts` | 154-157 | `DeskBoardOptions.retryPublish?: RetryPublish` and `retryFetch?: RetryFetch` injectable seams. |
| `apps/cli/src/board/desk.ts` | 297-301 | `runInspector(desk)` helper building `RunInspectorDeps` from the handler's fs / store / worksDir / projectPath. |
| `apps/cli/src/board/desk.ts` | 540-560 | Read-only routes: `GET /api/desk/runs` (query filters, 400 on out-of-domain) and `GET /api/desk/runs/:runId/artifacts` (detail, or `DeskArtifactContent` with `?file=`), mapping `DeskRunInspectorError` to its HTTP status. |
| `apps/cli/src/board/desk.ts` | 1242-1302 | `POST /api/desk/runs/:runId/retry` behind the existing action-plane guards: strict schema, `classifyRetrySafety`, 404 `desk.run.unknown`, 403 `desk.artifact.outside_root`, 409 `desk.retry.unsafe` / `desk.retry.use_resume`, 503 when the seam is absent, 202 `{ runId, category, attempts[] }`, 502 `desk.run.retry_failed` on a seam error. |
| `apps/cli/src/board/desk.ts` | 1333-1391 | `parseRunFilter()` (category/status/itemId/limit validation) and `defaultRetryPublish()` — falls back to `options.publishLauncher` constrained to the one retryable target (`channels: target`, `dummy` from receipt mode). |
| `apps/cli/tests/desk/run-inspector.test.ts` | 1-930 | NEW FILE. 28 tests: indexing (3 families, filters, Spur states, absent readback-runs), inspection (publish waterfall, missing artifacts, synthetic publish step, generation exit code, fetch run.json diagnostics, video brief, 404/403 roots, no-workDir + malformed output, async realpath seam), artifact reading (available/missing, traversal 400, `.env`/`.db` 403, symlink escape 403 + hidden from listing, 256 KB truncation with no JSON parse), retry safety (failed+none safe; unknown/confirmed/invalid/no-match unsafe; use_resume; fetch), routes (filters + 400, detail/file/400/403/404/400-bad-id, action-plane guards + strict schema, publish seam 202, 409 unknown/generation/no-receipt, fetch seam 202 + 503, publishLauncher default + 502/503). |

## Exported API the board chunk 2 calls

From `apps/cli/src/desk/run-inspector.ts` (types are re-usable in `apps/board` only as mirrors — the board side is kit-free):

- `listDeskRuns(deps, filter?: DeskRunFilter): Promise<DeskRunSummary[]>`
- `inspectDeskRun(deps, runId: string): Promise<DeskRunDetail>` — `{ run, workDir?, timeline: DeskRunStep[], artifacts: DeskArtifactEntry[], diagnostics: DeskRunDiagnostic[], retry: DeskRetrySafety }`
- `readRunArtifact(deps, runId: string, relPath: string): Promise<DeskArtifactContent>`
- `classifyRetrySafety(deps, runId: string, target?: string): Promise<DeskRetrySafety>`
- `RunInspectorDeps = { fs, store, worksDir, projectPath, realpath? }`
- `DeskRunInspectorError { code, status, message }`, `MAX_ARTIFACT_BYTES`, `ALLOWED_ARTIFACT_EXTENSIONS`, `DESK_WORKFLOW_DIRS`, `DESK_RUN_LIMIT_DEFAULT`, `DESK_RUN_LIMIT_MAX`
- Types: `DeskRunCategory`, `DeskRunStatus`, `DeskStepStatus`, `DeskArtifactKind`, `DeskRunSummary`, `DeskRunStep`, `DeskArtifactEntry`, `DeskArtifactContent`, `DeskRunDiagnostic`, `DeskRetryTarget`, `DeskRetrySafety`, `DeskRunDetail`, `DeskRunFilter`, `DeskRetryInput`, `DeskFetchRetryInput`, `DeskRetryDispatch`, `RetryPublish`, `RetryFetch`

HTTP surface (board chunk 2 consumes via `DeskClient`):

- `GET /api/desk/runs?category=&status=&itemId=&limit=` → `{ runs: DeskRunSummary[] }` (400 `desk.runs.filter_invalid` on bad filter)
- `GET /api/desk/runs/:runId/artifacts` → `DeskRunDetail`; `?file=<relPath>` → `DeskArtifactContent` (400 `desk.artifact.invalid_path`, 403 `desk.artifact.forbidden` / `desk.artifact.outside_root`, 404 `desk.run.unknown`)
- `POST /api/desk/runs/:runId/retry` body `{ target?: string }` → 202 `{ runId, category, attempts: [{ target, runId, status }] }`; 409 `desk.retry.unsafe` | `desk.retry.use_resume`; 403 `desk.artifact.outside_root`; 404 `desk.run.unknown`; 503 `desk.runner.unavailable`; 502 `desk.run.retry_failed`

#### Chunk 2 — (board client, kit-free view, Run Inspector panel, shell wiring)

| File | Lines | What / Why |
| --- | --- | --- |
| `apps/board/src/desk/client.ts` | 90-98 | ADDED four `DeskClient` methods: `runs(filter?)`, `runArtifacts(runId)`, `runArtifactFile(runId, file)`, `retryRun(runId, target?)`. |
| `apps/board/src/desk/client.ts` | 151-262 | ADDED board-side DTO mirrors of chunk 1: `DeskRunCategory`, `DeskRunStatus`, `DeskStepStatus`, `DeskArtifactKind`, `DeskRunSummary`, `DeskRunStep`, `DeskArtifactEntry`, `DeskArtifactContent`, `DeskRunDiagnostic`, `DeskRetryTarget`, `DeskRetrySafety`, `DeskRunDetail`, `DeskRunFilterQuery`, `DeskRetryAttempt`, `DeskRetryResponse`. |
| `apps/board/src/desk/client.ts` | 407-446 | Implemented `runs` (query string from the four filters), `runArtifacts`, `runArtifactFile` (encoded `?file=`), `retryRun` (`POST` + `X-KK-Action: 1`, body `{}` or `{ target }`, via `readJson` so a 409 is a `DeskMutation` code). client.ts stays the only fetch caller. |
| `apps/board/src/desk/run-inspector-view.ts` | 1-320 | NEW FILE, kit-free (type-only import from `./client`; zero `@gobing-ai/*`). Exports `filterRuns`, `formatDuration`, `buildStepWaterfall`, `computeLineDiff`, `previousArtifactPath`, `artifactDisplay`, `buildReproCliCommand`, `canRetryRun`, `retryActions`, `runTitle`, `runStatusLabel`; constants `RUN_CATEGORY_FILTERS`, `RUN_CATEGORY_LABELS`, `RUN_STATUS_LABELS`, `STEP_STATUS_ICONS`; types `RunCategoryFilter`, `RunListFilter`, `StepWaterfallRow`, `StepWaterfall`, `DiffLine`, `ArtifactDisplay`, `RetryAction`. |
| `apps/board/src/desk/run-inspector-view.ts` | 68-78 | `filterRuns`: category pill (`all` + 3 families), `failedOnly`, optional case-insensitive query over runId/workflow/itemTitle/itemId/failedStep/workDir. |
| `apps/board/src/desk/run-inspector-view.ts` | 111-146 | `buildStepWaterfall`: rows with status icon, duration label (`waiting` for paused, `running` for running, `—` unknown), bar `widthPercent` scaled against the slowest recorded step (floored at 6, 0 when unrecorded), plus `totalDurationMs`/`totalLabel`/`summaryLabel`. |
| `apps/board/src/desk/run-inspector-view.ts` | 148-207 | `computeLineDiff(before, after)`: bounded (400 lines/side) LCS line diff (`same`/`added`/`removed`), CRLF-normalized, one trailing newline dropped. |
| `apps/board/src/desk/run-inspector-view.ts` | 210-265 | `previousArtifactPath` (the previous available artifact in the same step — the Diff viewer's input) and `artifactDisplay` (`loading | missing | truncated | json | text`; truncated shows a banner + raw text, never parsed JSON; missing never fabricates). |
| `apps/board/src/desk/run-inspector-view.ts` | 267-320 | `buildReproCliCommand` (publish → `spur workflow run kk-publish.yaml --vars '{…,"retry":"true"}'`; fetch → `kk desk insights sync --all`; paused generation → `spur workflow continue <runId> --yes --no-logo`; else `spur workflow run kk-<workflow>.yaml --vars '{work_dir,item_id}'`, shell-quoted), `canRetryRun`, `retryActions`, `runTitle`, `runStatusLabel`. |
| `apps/board/src/desk/run-inspector-panel.tsx` | 1-615 | NEW FILE. `RunInspectorPanel({ client, runId })` + `RunInspectorConsole`. Empty-state contract: `runId === undefined` renders `<EmptyState testId="inspector-empty">` (delegated-tabs.tsx:149 text); otherwise the 2-pane console keyed by runId. |
| `apps/board/src/desk/run-inspector-panel.tsx` | 96-171 | Derived `activeNode`/`activeArtifact`/`beforePath`/`waterfall`/`display`/`diffText` and the four load effects (runs list, run detail, selected artifact body, diff input body), all cancelled on unmount; retry bumps `reloadKey`. |
| `apps/board/src/desk/run-inspector-panel.tsx` | 173-231 | Handlers: `selectRun` (hash `#tab=inspector&run=<runId>` via `formatDeskHash`), `selectNode` (focus first artifact of the node), `copyRepro` (clipboard + notice), `retry` (`client.retryRun`, notice + reload on ok, refusal code surfaced on 409). |
| `apps/board/src/desk/run-inspector-panel.tsx` | 233-615 | JSX: notice bar; Run History sidebar (category pill fieldset, Failed-only checkbox, runs list with status badge + meta); run header (title, status/category badges, `work_dir`, Copy Repro CLI, per-target Retry buttons only when `canRetryRun`); Node Execution Waterfall (fieldset of node buttons with bar width); artifact tree + 3-tab viewer (Structured JSON/File, Stdout/Stderr Log, Input → Output Diff) with truncation/missing banners; diagnostics list. |
| `apps/board/src/desk/index.tsx` | 5 | Removed `RunInspectorTab` from the `./delegated-tabs` import (placeholder export itself left untouched — outside this chunk's edit boundary). |
| `apps/board/src/desk/index.tsx` | 8 | Imported `RunInspectorPanel`. |
| `apps/board/src/desk/index.tsx` | 454-456 | `case 'inspector'` now renders `<RunInspectorPanel client={client} runId={location.runId} />`; `#tab=inspector` and `#tab=inspector&run=<runId>` both reach it. |
| `apps/board/src/shared/board.css` | 2114-2453 | ADDED `.kk-board.kk-board-desk`-scoped Run Inspector rules (2-pane grid 310px/1fr, waterfall nodes/bars, artifact tree row, viewer pre/banner, diagnostics tones, ≤960px collapse). Only `--color-spur-*` tokens + `--font-mono`; zero hex colors. (Class `kk-desk-inspector-diag-list` — avoids the `sk-`+20 secret-scanner false positive on `inspector-diagnostics`.) |
| `apps/board/tests/desk/run-inspector-view.test.ts` | 1-420 | NEW FILE, 27 tests across `filterRuns`, `formatDuration`, `buildStepWaterfall`, `computeLineDiff`, `previousArtifactPath`, `artifactDisplay`, `buildReproCliCommand`, `canRetryRun`/`retryActions`, `runTitle`/`runStatusLabel`. |
| `apps/board/tests/desk/client.test.ts` | 235-314 | ADDED `describe('run inspector methods (0557 R1-R3)')`: query filters + throws on 500, encoded detail/file URLs + encoded `?file=` + 403 throws, retry POST with `X-KK-Action: 1`, `{}` vs `{ target }` body, 409 refusal as a code. |

## data-testids, roles and labels chunk 3 (docs + E2E) needs

Empty state (no run selected, `#tab=inspector`):
- `[data-testid="inspector-empty"]` — `<EmptyState testId="inspector-empty">`, text "No run selected. Failed Runs on Hub & Pipeline lead here." (inside `<section aria-label="Run Inspector" class="kk-desk-delegated">`).

Run Inspector console (`#tab=inspector&run=<runId>`):
- `[data-testid="inspector-notice"]` — `role="status"` line for copy/retry outcomes.
- `[data-testid="inspector-runs-error"]` — Diagnostic when `GET /api/desk/runs` fails.
- `[data-testid="inspector-runs-empty"]` — `<EmptyState testId="inspector-runs-empty">` "No runs match these filters." when filters match nothing.
- `[data-testid="inspector-run-list"]`, `[data-testid="inspector-run"]` (each with `data-run-id`; the selected run has `aria-current="true"` and `.is-active`).
- Category pills: `[data-testid="inspector-category-all|generation|publish|fetch"]`, buttons labelled `All`, `Generation`, `Publish`, `Bot Fetch`, `aria-pressed`; group is `<fieldset>` with `sr-only` legend `Run category`.
- Failed-only toggle: `[data-testid="inspector-failed-only"]` — checkbox labelled `Failed runs only`.
- `[data-testid="inspector-error"]` — Diagnostic when the run detail read fails (unknown run / outside-root 403).
- `[data-testid="inspector-repro-cli"]` — button labelled `Copy Repro CLI`.
- Retry buttons: `[data-testid="inspector-retry"]` with `data-target="<target|fetch>"`; accessible name = `Retry <target> (effect: none)` for publish targets, `Retry bot fetch` for fetch; rendered ONLY when `canRetryRun(detail)`. Disabled while a retry is in flight.
- `[data-testid="inspector-waterfall"]` — `<fieldset>` with `sr-only` legend `Node execution waterfall`; each node `[data-testid="inspector-node"]` with `data-node-id="<stepId>"`, `aria-pressed`, icon+duration label, `.kk-desk-waterfall-fill` width style.
- `[data-testid="inspector-artifacts"]`, each row `[data-testid="inspector-artifact"]` with `data-path="<relPath>"`, `aria-pressed`, availability badge text `available` / `missing`.
- Viewer tabs (`role="tablist"`, aria-label `Artifact viewer`): `[data-testid="inspector-tab-json"]` = `Structured JSON/File`, `[data-testid="inspector-tab-logs"]` = `Stdout/Stderr Log`, `[data-testid="inspector-tab-diff"]` = `Input → Output Diff`; each `role="tab"` with `aria-selected`.
- Panes: `[data-testid="inspector-viewer-json"]`, `[data-testid="inspector-viewer-logs"]`, `[data-testid="inspector-viewer-diff"]`; diff body `[data-testid="inspector-diff"]` (prefixed `+ `, `- `, `  ` lines); path caption `.kk-desk-viewer-path`.
- Banners: `[data-testid="inspector-truncated-banner"]` (text starts `Truncated: file is N KB — showing the first 256 KB as raw text (JSON not parsed).` on the JSON tab, `Truncated: showing the first 256 KB of the log.` on the Logs tab), `[data-testid="inspector-missing-banner"]` (missing artifact), `[data-testid="inspector-content-error"]` (artifact fetch failed).
- Diagnostics: `[data-testid="inspector-diag-list"]` — `<ul>` of `<li data-code="<diag code>" class="kk-desk-diag is-<error|warning|info>">` each with `<code>` + message.

## Deviations from the prototype (`docs/design/prototypes/kk-desk/run-inspector.html`)

- No auto-select of the first run when `runId` is absent: `#tab=inspector` must render `inspector-empty` (installed-board.test.ts:1410 asserts it). The sidebar list only appears once a run is selected; clicking a run writes `#tab=inspector&run=<runId>` so the shell's hashchange listener re-renders.
- No free-text run search box (`runSearch` in the prototype); the view helper supports `query` but the panel does not render a search input (not in the chunk's required sidebar items).
- No "Open Publish Center" / "Open Studio" secondary links or live toast queue; outcomes go to a single `role="status"` notice line (`inspector-notice`).
- The prototype's per-artifact narrative `logs`/`diff` strings do not exist server-side: the Logs tab renders the artifact's own capped content, and the Diff tab renders `computeLineDiff` between the previous available artifact in the same step (`previousArtifactPath`) and the selection (or an empty input when none).
- Waterfall nodes are the run's actual timeline steps (`step-timing.json` + `publish:<receipt key>` rows), not the prototype's fixed seven-node example.

#### Chunk 3 — (docs contract + E2E contract check)

| File | Lines | What / Why |
| --- | --- | --- |
| `docs/04_DESIGN.md` | 2176-2230 | ADDED bullet **Run Trace & Artifact Inspector (G87 R8, task 0557)** under §1.18 `desk` (after the "Media Desk 3.0 shell" bullet): documents the three `/api/desk/runs*` surfaces exactly as `apps/cli/src/desk/run-inspector.ts` + `apps/cli/src/board/desk.ts` implement them — `GET /api/desk/runs` (query `category`, `status`, `itemId`, `limit` 1–100 default 50; 400 `desk.runs.filter_invalid`), `GET /api/desk/runs/:runId/artifacts` (detail DTO + `?file=<relPath>` body DTO), security bounds (four allowlisted `workDir` root families, realpath jail, relative-path validation, extension allowlist, 262144-byte cap with `truncated: true` and no JSON parse, explicit `availability: 'missing'`), status codes (400/403/404/409/502/503/202) and the guarded `POST /api/desk/runs/:runId/retry` (`DeskRunRetrySchema`, `ReceiptSchema` `failed`+`none` only, fetch re-run, generation `use_resume`), plus the board client methods and the panel/view helpers. |
| `docs/04_DESIGN.md` | 2311-2315 | UPDATED the **Board parity** GET/POST lists: added `runs, runs/:runId/artifacts` to GET and `runs/:runId/retry` to POST. |
| `docs/04_DESIGN.md` | 2328-2334 | UPDATED the **Board module UI (G864)** file list: added `run-inspector-panel` and `run-inspector-view.ts` (the Run Inspector's filter, waterfall, diff, repro and retry rules). |

## E2E contract check (`apps/board/tests/installed-board.test.ts`) — no change needed

Inspected every inspector reference in the file:

- `:1289` — Needs Attention link expectation `['Open tab', '#tab=inspector']`; produced by `view.ts` `buildNeedsAttention` (untouched).
- `:1409` — `getByRole('tab', { name: 'Run Inspector' }).click()` then `waitForURL(hash === '#tab=inspector')`; tab label and hash unchanged (`DESK_TAB_LABELS.inspector`, `DESK_TABS`).
- `:1410` — `locator('[data-testid="inspector-empty"]').count() === 1`; `RunInspectorPanel` renders `<EmptyState testId="inspector-empty">` synchronously whenever `runId === undefined` (which `#tab=inspector` always is), so the count is 1.

`apps/board/tests/desk-e2e.test.ts` has no inspector reference; it passed unchanged (119 pass / 0 fail across `tests/desk/` + `desk-e2e.test.ts`).

No product code changed in this chunk.

## Validation (run from the worktree root)

- `bun scripts/build-board.ts` → exit 0 (rebuilt `apps/board/dist/*` and `apps/cli/dist/board/*`).
- `bun test apps/board/tests/desk/ apps/board/tests/desk-e2e.test.ts` → 119 pass / 0 fail (5 files; `run-inspector-view.ts` and `client.ts` 100.00% lines / 100.00% functions). Exit 1 only from per-file coverage on the CLI modules `desk-e2e.test.ts` pulls in (e.g. `apps/cli/src/desk/run-inspector.ts`), which the CLI test files cover in the full gate.
- `spur task gate 0557 light` → PASS (12 changed files; checks: 6, skipped: 0, unbound: 0; log `.spur/run/0557-light-gate.log`, receipt `.spur/run/0557-check-receipt.json`).

#### Review remediation — review #1 returned PARTIAL; all three findings fixed at root (2026-12-18)

Review #1 (child `fcca4412`) scored R1–R3 MET and AC1 PARTIAL: one P2 and two P3s. The engine's remediate
`--findings` scrape pointed at a passing gate log's `path:line` mentions — no gate defect existed; the review
findings below are the repair.

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | `Run Inspector` rendered Copy Repro CLI and Retry but no "Resume from Step" trigger (AC1, Design §2.1) | `canResumeRun` in `apps/board/src/desk/run-inspector-view.ts` (paused + generation only) and a `Resume from Step` button (`data-testid="inspector-resume"`, `aria-label="Resume from Step"`) in `run-inspector-panel.tsx` calling the existing guarded `POST /api/desk/runs/:runId/continue` through `client.continueRun(runId, { answer: 'yes' })`; regression tests in `apps/board/tests/desk/run-inspector-view.test.ts` |
| 2 | P3 | Dead `RunInspectorTab` placeholder export + stale comment in `delegated-tabs.tsx` after `index.tsx` switched to `RunInspectorPanel` | removed the export and its comment |
| 3 | P3 | `readRunArtifact` read the whole file and re-encoded it before slicing to `MAX_ARTIFACT_BYTES` | the cap now bounds the read: `stat().size` decides `truncated`, oversized artifacts are read through `readPrefix` (default `Bun.file(path).slice(0, max)` — the ts-runtime seam rule forbids `node:fs`), small ones through `fs.readFile`; tests assert the whole-file reader is never reached for an oversized artifact and that the disk path returns exactly the cap |

Verification on the remediated tree: `tsc` cli + board 0; biome clean on the 6 changed files; CLI run-inspector
suite 30 pass / 0 fail (`run-inspector.ts` 100% lines / 100% functions); board desk suites 119 pass / 0 fail
(`run-inspector-view.ts` 100%/100%); `bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail
(103 s); `spur task gate 0557 light` PASS (14 changed files, 6 checks).

#### Evidence note — run-scoped receipt pointer (2026-12-18)

`.spur/run/0557-check-receipt.json` was written by the light gate inside the task worktree; under ADR-131 that receipt is
run-scoped scratch and does not travel to `main`. The durable evidence is the committed tests, this Solution and the merged
git history — receipt LOST with the worktree, not owed.

#### Evidence note — receipt pointer declaration (2026-12-18)

`.spur/run/0557-check-receipt.json` is run-scoped light-gate scratch and was LOST with the task worktree (ADR-131); not owed.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/desk/run-inspector.ts:321, apps/cli/src/desk/run-inspector.ts:350, apps/cli/src/desk/run-inspector.ts:441, apps/cli/src/desk/run-inspector.ts:519, apps/cli/src/desk/run-inspector.ts:793, apps/cli/src/board/desk.ts:540, apps/cli/src/board/desk.ts:545, apps/cli/tests/desk/run-inspector.test.ts:108, apps/cli/tests/desk/run-inspector.test.ts:213, apps/cli/tests/desk/run-inspector.test.ts:232 |
| R2 | MET | apps/cli/src/desk/run-inspector.ts:17, apps/cli/src/desk/run-inspector.ts:20, apps/cli/src/desk/run-inspector.ts:235, apps/cli/src/desk/run-inspector.ts:246, apps/cli/src/desk/run-inspector.ts:831, apps/cli/src/desk/run-inspector.ts:834, apps/cli/src/desk/run-inspector.ts:842, apps/cli/src/desk/run-inspector.ts:860, apps/cli/src/desk/run-inspector.ts:863, apps/cli/src/desk/run-inspector.ts:873, apps/cli/src/desk/run-inspector.ts:877, apps/cli/src/desk/run-inspector.ts:883, apps/cli/src/desk/run-inspector.ts:901, apps/cli/tests/desk/run-inspector.test.ts:521, apps/cli/tests/desk/run-inspector.test.ts:540, apps/cli/tests/desk/run-inspector.test.ts:560, apps/cli/tests/desk/run-inspector.test.ts:574, apps/cli/tests/desk/run-inspector.test.ts:590, apps/cli/tests/desk/run-inspector.test.ts:618 |
| R3 | MET | apps/cli/src/desk/schemas.ts:275, apps/cli/src/board/desk.ts:598, apps/cli/src/board/desk.ts:1242, apps/cli/src/board/desk.ts:1315, apps/cli/src/board/desk.ts:1325, apps/cli/src/desk/run-inspector.ts:713, apps/cli/src/desk/run-inspector.ts:717, apps/board/src/desk/client.ts:407, apps/board/src/desk/client.ts:420, apps/board/src/desk/client.ts:427, apps/board/src/desk/client.ts:435, apps/board/src/desk/run-inspector-view.ts:295, apps/board/src/desk/run-inspector-panel.tsx:238, apps/board/src/desk/run-inspector-panel.tsx:379, apps/board/src/desk/index.tsx:456, docs/04_DESIGN.md:2176, apps/cli/tests/desk/run-inspector.test.ts:789, apps/cli/tests/desk/run-inspector.test.ts:858, apps/board/tests/desk/run-inspector-view.test.ts:403 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS), bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/run-inspector-view.test.ts (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/index.tsx apps/board/src/desk/run-inspector-panel.tsx apps/board/src/desk/run-inspector-view.ts apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/run-inspector-view.test.ts apps/cli/src/board/desk.ts apps/cli/src/desk/run-inspector.ts apps/cli/src/desk/schemas.ts apps/cli/tests/desk/run-inspector.test.ts (PASS), cd apps/cli && bun run typecheck (PASS), cd apps/board && bun run typecheck (PASS), bun run test-pre-check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.1)
- Approved static prototype: `docs/design/prototypes/kk-desk/run-inspector.html`
- Receipt & jailing seams: `apps/cli/src/publish-core.ts:37-65`, `apps/cli/src/board/desk.ts:458-520`

### History

- 2026-12-18T00:25:37.795Z todo → wip (system)
- 2026-12-18T00:44:45.314Z wip → testing (system)
- 2026-12-18T00:44:46.592Z testing → done (system)

