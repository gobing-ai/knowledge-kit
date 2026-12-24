# Media Desk Multi-Format Workflow & Bundle Convergence (G866)

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/board/src/daily-voice/external-jobs.tsx`.
>   The external-jobs panel now lives in `apps/board/src/shared/external-jobs.tsx`.

## 1. Context & Boundaries

- **Feature:** `G866` (ADR-053 single publish matrix, ADR-066 external GPU jobs, ADR-069 Media Desk).
- **Status:** shipped — G866 (tasks 0515–0518).
- **Problem:** Media Desk currently freezes and publishes only `article` synchronously (`apps/cli/src/desk/freeze.ts`, `publish.ts`), `BUILTIN_CONTENT_TYPES` (`apps/cli/src/content-types.ts:27-40`) only lists `news` and `itc`, 10 of 23 `plugins/publishings/*/plugin.json` manifests omit `publishing.profiles`, and long-running Spur workflows (`kk-solo-podcast`, `kk-video-generate`, `kk-music`) lack `4-publish/bundle.json` freeze stages, async `workflow_run_id` tracking, HITL pause resume from the Board, and shared `ExternalJobsPanel` visibility.
- **Out of scope:** `kk bot` profile readiness/readback (`G867`), full 5-tab UI redesign (`G868`), `desk.db` → `kk.db` merge (`G869`).

## 2. Unified `content_types` Registry (`apps/cli/src/content-types.ts`)

Expand `BUILTIN_CONTENT_TYPES` while keeping `news` and `itc` unchanged:

| Type | `workflow` | `writer_skill` (verified in `plugins/kk/skills/`) | `publish_preset` |
| --- | --- | --- | --- |
| `article` | `kk-desk-generate` | `kk:desk-authoring` | `itc-main` |
| `image` | `kk-desk-generate` | `kk:image-authoring` | `itc-main` |
| `storyboard` | `kk-desk-generate` | `kk:desk-authoring` | `desk-video` |
| `song` | `kk-music` | `kk:music-authoring` | `desk-music` |
| `podcast` | `kk-solo-podcast` | `kk:audio-authoring` | `desk-podcast` |
| `video` | `kk-video-generate` | `kk:desk-authoring` | `desk-video` |

`resolveContentType()` continues to validate every entry via `ContentTypeSchema` and hash `plugins/<plugin>/skills/<skill>/SKILL.md` + `references/**`.

## 3. Immutable `4-publish/bundle.json` Freeze & Publish Presets

- **Publish presets under `plugins/kk/publish-presets/`** (`schemaVersion: 1`, validated by existing preset schema):
  - `desk-podcast.json`: targets `podcast-pub` (tier 0, `audio`), `xiaoyuzhou-pub` (tier 2, `audio`, `browser`), `surfdash-pub` (tier 1, `article` show notes).
  - `desk-video.json`: targets `youtube-pub` (tier 1, `video`), `bilibili-pub` (tier 2, `video`, `browser`), `shipinhao-pub` (tier 2, `video`, `browser`).
  - `desk-music.json`: targets `surfdash-pub` (tier 1, `audio`/post), `bilibili-pub` (tier 2, `video`, `browser`).
- **Workflow freeze stages:** Add a deterministic `freeze` stage (backed by a shared CLI/stage helper writing schema-valid `4-publish/bundle.json` with per-variant `{path, sha256}` digests conforming to `BundleSchema` in `apps/cli/src/publish-matrix.ts` and `ContentSchema` JSON variant files) to:
  - `plugins/kk/workflows/kk-solo-podcast.yaml`
  - `plugins/kk/workflows/kk-video-generate.yaml`
  - `plugins/kk/workflows/kk-music.yaml`
  - Image generation freeze path in `apps/cli/src/desk/freeze.ts` (freezing image/cover/figure variants into `4-publish/bundle.json` alongside article/storyboard).
- Remember to run `bun scripts/bundle-plugins.ts` after modifying `plugins/kk/{workflows,publish-presets,scripts}` and validate every YAML with `spur workflow validate`.

## 4. Publishing Plugin `publishing.profiles` Backfill (10 Manifests)

Backfill `publishing: { defaultProfile, profiles }` (matching `plugins/publishings/youtube-pub/plugin.json` and the `publish` plugin manifest schema) across the exact 10 remaining manifests:

| Plugin | `defaultProfile` | Primary format(s) |
| --- | --- | --- |
| `bilibili-pub` | `video` | `video` (`zh`, draft/live) |
| `cnblogs-pub` | `article` | `article` (`zh`, draft/live) |
| `csdn-pub` | `article` | `article` (`zh`, draft/live) |
| `jike-pub` | `short` | `short` / `image` (`zh`, draft/live) |
| `linkedin-pub` | `article` | `article` / `short` (`en`, draft/live) |
| `podcast-pub` | `audio` | `audio` (`source`, draft/live) |
| `shipinhao-pub` | `video` | `video` (`zh`, draft/live) |
| `sspai-pub` | `article` | `article` (`zh`, draft/live) |
| `threads-pub` | `short` | `short` (`source`, draft/live) |
| `xiaoyuzhou-pub` | `audio` | `audio` (`zh`, draft/live) |

## 5. Async Spur Workflow Execution, HITL Resume & Shared `ExternalJobsPanel`

- **Persistence (`packages/kk-store/src/desk/migrations.ts` + `store.ts`):**
  - Migration `0005_desk_workflow_runs`: `ALTER TABLE "productions" ADD COLUMN "workflow_run_id" text; CREATE INDEX IF NOT EXISTS "productions_workflow_run" ON "productions" ("workflow_run_id");`
  - Extend `DeskStore` with `setProductionRunId(productionId, workflowRunId)` and `findProductionByRunId(workflowRunId)`, exposed on `GET /api/desk/items/:id`.
- **Async launch (`apps/cli/src/desk/publish.ts` / `produce.ts` / `board/desk.ts`):**
  - Launch Spur workflows with `--async --json` (no-shell `Bun.spawn` argv), capture `runId` immediately, persist `workflow_run_id` on the production row in `desk.db`, and return `{ runId, status: 'running', productionId }` without blocking the HTTP request.
- **Guarded HITL resume (`apps/cli/src/board/desk.ts` + `apps/cli/src/desk/schemas.ts` + `apps/board/src/desk/client.ts`):**
  - `POST /api/desk/runs/:runId/continue` behind the existing action-plane guards (`allowActions`, `sameOrigin`, `X-KK-Action: 1`, body cap, strict Zod schema `DeskRunContinueSchema`: `{ answer?: 'yes' | 'no' | 'cancel', answerText?: string }`).
  - Dispatches `spur workflow continue <runId> ... --no-logo --json` through an injectable `workflowRunner` seam (defaulting to no-shell `Bun.spawn`; tests inject a fake).
  - Add `continueRun(runId, payload)` to `DeskClient` in `apps/board/src/desk/client.ts`.
- **Shared `ExternalJobsPanel` (`apps/board/src/shared/external-jobs.tsx`):**
  - Move `ExternalJobsPanel`, `formatElapsed`, `admissionLabel` from `apps/board/src/daily-voice/external-jobs.tsx` to `apps/board/src/shared/external-jobs.tsx` with an optional `workflows?: readonly string[]` prop (defaulting to `DAILY_VOICE_JOB_WORKFLOWS = ['kk-video-generate', 'kk-news-generate']`).
  - Re-export from `apps/board/src/daily-voice/external-jobs.tsx` so existing imports and tests keep working untouched.
  - Mount `<ExternalJobsPanel client={boardClient} workflows={['kk-video-generate', 'kk-music', 'kk-desk-generate']} />` in Media Desk so active `colab-gpu` jobs are visible in both modules.

## 6. Verification Strategy

- Unit tests: `content-types.test.ts` (all 6 new types + backward compat), `desk-store` migration `0005` + `workflow_run_id` round-trip, `board/desk` async launch & `/api/desk/runs/:runId/continue` (200 + 403 guards + invalid body 400), plugin manifest profile completeness test across all 23 `plugins/publishings/*/plugin.json`, and `apps/board/tests/` for shared `ExternalJobsPanel`.
- Workflow & bundle checks: `spur workflow validate` on updated YAMLs, `bun scripts/bundle-plugins.ts`, `bun scripts/build-board.ts`, and `bun run gate` (`>= 90%` per-file line & function coverage).
