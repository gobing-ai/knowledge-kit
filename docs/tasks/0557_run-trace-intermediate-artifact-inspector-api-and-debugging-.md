---
schema_version: 1
name: Run Trace & Intermediate Artifact Inspector API and Debugging Console
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.612Z
updated_at: "2026-12-17T20:24:25.993Z"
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

- [ ] R1. Implement `apps/cli/src/desk/run-inspector.ts` and mount read-only `GET /api/desk/runs` (query params `category`, `status`, `itemId`, `limit`) and `GET /api/desk/runs/:runId/artifacts` (optional `?file=<relPath>`) in `apps/cli/src/board/desk.ts`, indexing Generation (`desk_productions` + workflow run dirs), Publish (`4-publish/` plans/checks/receipts/outcomes), and Bot Fetch (`<worksDir>/kk-desk/readback-runs/<runId>/`) runs with `step-timing.json` + Spur state waterfalls and explicit `availability: 'available' | 'missing'` per artifact.
- [ ] R2. Enforce strict security bounds on artifact reading: realpath containment inside the run's resolved allowlisted `workDir` root, explicit relative-path validation (rejecting leading `/`, `\`, `..`, NUL bytes, symlink escapes with 400/403), allowlisted text extensions (`.json`, `.md`, `.yaml`, `.yml`, `.txt`, `.log`, `.vtt` only — rejecting `.env`, `.db`, binaries with 403), and a 256 KB (`262144` bytes) per-file read cap returning `truncated: true` without attempting to `JSON.parse` truncated bodies.
- [ ] R3. Implement guarded `POST /api/desk/runs/:runId/retry` (strict Zod schema, `allowActions` + Origin/Host + `X-KK-Action: 1`, resending only `kk-publish` receipts verified via `ReceiptSchema` as `status: 'failed' && effect: 'none'` or re-running safe bot fetch; refusing `effect: 'unknown' | 'confirmed'` with 409), add `DeskClient` run-inspector methods (`runs`, `runArtifacts`, `runArtifactFile`, `retryRun`), build kit-free `apps/board/src/desk/run-inspector-view.ts` + `apps/board/src/desk/run-inspector-panel.tsx` wired into `index.tsx` (`#tab=inspector&run=<runId>`), and document the new `/api/desk/runs*` surface in `docs/04_DESIGN.md` in the same commit.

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

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.1)
- Approved static prototype: `docs/design/prototypes/kk-desk/run-inspector.html`
- Receipt & jailing seams: `apps/cli/src/publish-core.ts:37-65`, `apps/cli/src/board/desk.ts:458-520`

### History
