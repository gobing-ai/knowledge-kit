---
schema_version: 1
name: Format-Adaptive A/V Production Studio with answerText HITL and Storyboard-to-Video brief.yaml Bridge
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-18T04:16:10.636Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P1
tags:
  - kk-desk
  - studio
  - audio
  - video
  - storyboard
estimate_hours: 6

dependencies: ["0556"]
done_forced: "false"
done_reason: unforced close
---

## 0559. Format-Adaptive A/V Production Studio with answerText HITL and Storyboard-to-Video brief.yaml Bridge

### Background

Implements: R4 — Format-Adaptive A/V Production Studio for Song, Podcast, Storyboard, and Video workflows (depends on Media Desk v3 6-tab shell).

Replaces the article-only left rail for `song`, `podcast`, `storyboard`, and `video` items with the format-adaptive A/V Production Studio anchored to `docs/design/prototypes/kk-desk/studio-av.html`. Fixes `kk-music` select gate (requires `answerText: '01' | '02'`), `kk-solo-podcast` outline/script gates, pre-launch workflow parameters, Storyboard hidden logline/characters + inline lightbox, duplicate `ExternalJobsPanel`, and `kk-video-generate` `brief_required` refusal via a Storyboard-to-Video `brief.yaml` promotion seam.

Rubric: E6 D1 L2 C1 R2 = 12 → decompose (owns distinct A/V studio files + video-handoff backend seam + `docs/04_DESIGN.md` update).

**Refine corrections (2026-12-17):**
- `DeskRunContinueSchema` (`apps/cli/src/desk/schemas.ts:262-272`) and `DeskClient.continueRun()` (`apps/board/src/desk/client.ts:54-57`) **already support `answerText`** (`z.string().min(1).max(4000)`); only `apps/board/src/desk/studio-media.tsx:136` hardcoded `{ answer: 'yes' | 'no' }`. No backend schema change is needed for `POST /api/desk/runs/:runId/continue`.
- `VideoBriefSchema` (`plugins/generations/video-gen/src/brief.ts:89-104`) is a **`z.strictObject`** that **requires both `title` AND `audio`** (non-empty path resolved relative to `brief.yaml`'s directory) and **forbids runtime keys** (`provider`, `colab`, GPU class, output path) — runtime settings live separately in `VideoRuntimeSchema` (`plugins/generations/video-gen/src/brief.ts:125-130`, passed via `runtime_file` to `video-prepare` in `plugins/kk/scripts/video-stages.ts:137-184`). Therefore `apps/cli/src/desk/video-handoff.ts` MUST require a real audio path (from an uploaded/linked audio asset or companion song/podcast output, failing loud with `400 desk.video.audio_required` if absent), emit strictly valid `brief.yaml` (`title`, `audio`, `images`, `format`, `style`, `description`), and write a separate `runtime.yaml` only when non-default runtime/GPU settings are chosen.
- `DeskGenerateSchema` (`apps/cli/src/desk/schemas.ts:290`) is currently `z.object({ id: z.string().min(1) }).strict()` and `launchDeskGeneration()` (`apps/cli/src/desk/runs.ts:124-153`) unconditionally throws `kk.desk.generate.brief_required` for `video`. Both MUST be extended to pass validated per-format `params` and resolve promoted `brief_file` + optional `runtime_file` for `video`.
- All new pure A/V stepper, `checks.json`/LUFS, `verification.json` H.264/AAC probe, and HITL decision card logic MUST live in kit-free `apps/board/src/desk/studio-av-view.ts` (zero `@gobing-ai/spur/board/ui` imports) for `>= 90%` Bun per-file coverage.

### Requirements

- [x] R1. Extend `DeskGenerateSchema` (`apps/cli/src/desk/schemas.ts`) and `launchDeskGeneration()` (`apps/cli/src/desk/runs.ts`, `apps/cli/src/board/desk.ts`) to accept strict optional per-format `params` (`music`: `format`, `theme`, `directions`, `deliveryProfile`, `dryRun`; `podcast`: `voiceProfile`, `language`, `targetDurationMin`; `video`: `briefFile`, `runtimeFile`), and add guarded `POST /api/desk/storyboard/promote-video` (`apps/cli/src/desk/video-handoff.ts`) emitting a `VideoBriefSchema`-valid `brief.yaml` (`title`, required `audio` inside `worksDir`, `images`, `format`, `style`, `description`) plus optional `VideoRuntimeSchema`-valid `runtime.yaml` so `kk-video-generate` launches without `brief_required`.
- [x] R2. Build kit-free `apps/board/src/desk/studio-av-view.ts` and `apps/board/src/desk/studio-av.tsx` (updating `studio-media.tsx` and wiring into `index.tsx` `av` tab) with live workflow state-machine steppers, editable brief/lyrics/script + pre-launch config form, contextual operator decision cards submitting `answerText` through existing `client.continueRun()` (Take `01`/`02` A/B audio comparison + `checks.json`/LUFS/judge for `kk-music`; outline `a`/`b`/`c` pick + revision feedback for `kk-solo-podcast`), `verification.json` H.264/AAC/fps/duration probe display for `video`, and zero duplicate `ExternalJobsPanel` mount.
- [x] R3. Upgrade `apps/board/src/desk/studio-storyboard.tsx` to keep Logline & Locked Character Sheet editable beside the uncapped shot grid, render Shot Lightbox as a proper daisyUI `<dialog class="modal">`, wire the `Promote Storyboard to Video brief.yaml` modal/action (with audio asset selector and format/style/runtime choices), and document `POST /api/desk/storyboard/promote-video` + extended `POST /api/desk/generate` in `docs/04_DESIGN.md` in the same commit.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Format-Adaptive A/V Production Studio for Song, Podcast, Storyboard, and Video workflows (req: R1; R2; R3)
  Given the operator opens a song, podcast, storyboard, or video item in A/V Production Studio
  When they configure pre-launch parameters, respond to a paused workflow state with answer or answerText, edit storyboard logline and locked characters, or promote a storyboard to a video brief.yaml
  Then non-article formats replace the article passage-revision rail with a live workflow state-machine stepper, editable brief/lyrics/script, and pre-launch format parameters
  And paused operator decision cards submit answerText through POST /api/desk/runs/:runId/continue (supporting Take 01/02 audio comparison and checks.json/LUFS display for kk-music, and outline a/b/c or script revision feedback for kk-solo-podcast)
  And Storyboard renders a modal Shot Lightbox plus a Promote Storyboard to Video brief.yaml bridge so kk-video-generate launches without brief_required refusal and displays verification.json H.264/AAC probe results without duplicating ExternalJobsPanel
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:26:03.317Z

- **Strict `brief.yaml` vs `runtime.yaml` separation (`plugins/generations/video-gen/src/brief.ts:89-130`):** `brief.yaml` carries portable creative inputs ONLY (`title`, required `audio`, `images`, `format`, `style`, `description`, optional `presentation`); operator runtime choices (`provider`, `allowEditorialFallback`, `colab`, `platform`) go into a sibling `runtime.yaml` passed as `runtime_file` to `kk-video-generate.yaml`.
- **Audio requirement for video promotion:** `POST /api/desk/storyboard/promote-video` requires an existing audio file path confined within `worksDir` (uploaded via `/api/desk/upload` with `kind: 'audio'` or referenced from a completed song/podcast production); missing audio returns `400 desk.video.audio_required` instead of producing an unrunnable `brief.yaml`.
- **Local editorial default:** Unless the operator explicitly picks a Colab GPU provider (`wan21-i2v`, `comfyui-minimax-h3`, `musetalk`, `echomimic-v2`), `video-handoff` defaults to `format: 'editorial'` with no Colab GPU dispatch.
- **No duplicate `ExternalJobsPanel`:** External Colab/GPU jobs are rendered solely in the Hub Needs Attention strip (`0556`); `studio-av.tsx` links to Run Inspector (`#tab=inspector&run=<id>`) instead of mounting a second `ExternalJobsPanel`.

### Design

**Approach:**
1. **Storyboard-to-Video Handoff (`apps/cli/src/desk/video-handoff.ts`):**
   - Strict request schema (`DeskPromoteVideoSchema` in `apps/cli/src/desk/schemas.ts`):
     ```ts
     export const DeskPromoteVideoSchema = z
         .object({
             id: z.string().min(1),
             audioPath: z.string().min(1).max(1000),
             format: z.enum(['editorial', 'avatar', 'hybrid-pip']).default('editorial'),
             style: z.enum(['neutral', 'daily-ai', 'salty-pilot']).default('neutral'),
             provider: z.enum(['local-ken-burns', 'wan21-i2v', 'comfyui-minimax-h3', 'musetalk', 'echomimic-v2']).optional(),
             allowEditorialFallback: z.boolean().optional(),
             createVideoItem: z.boolean().default(false),
         })
         .strict();
     ```
   - `promoteStoryboardToVideo(store, opts)`:
     1. Loads item (`outputType === 'storyboard'` or `'video'`), verifies `audioPath` resolves inside `worksDir` (realpath containment, refusing traversal with `403`) and exists on disk (`400 desk.video.audio_required` if missing).
     2. Collects ordered shot image paths from `latestShots()` / item assets that exist on disk.
     3. Writes `<worksDir>/kk-video-generate/<slug>/brief.yaml` containing strictly `VideoBriefSchema`-valid keys (`title`, `audio` as path relative to `brief.yaml` dir, `images` when non-empty, `format`, `style`, `description` from logline). Never writes `provider` or GPU keys into `brief.yaml`.
     4. When `provider` or `allowEditorialFallback` is specified, writes sibling `<worksDir>/kk-video-generate/<slug>/runtime.yaml` matching `VideoRuntimeSchema`.
     5. Records a `'video-brief'` production on the target item (`outputJson: { briefFile, runtimeFile, format, style, shotCount }`) and returns `{ briefFile, runtimeFile, targetItemId }`.
2. **Extended Generation Launch (`apps/cli/src/desk/schemas.ts`, `apps/cli/src/desk/runs.ts`, `apps/cli/src/board/desk.ts`):**
   - Extend `DeskGenerateSchema`:
     ```ts
     export const DeskGenerateSchema = z
         .object({
             id: z.string().min(1),
             params: z
                 .object({
                     format: z.string().min(1).max(60).optional(),
                     theme: z.string().min(1).max(200).optional(),
                     directions: z.number().int().min(1).max(6).optional(),
                     deliveryProfile: z.string().min(1).max(60).optional(),
                     dryRun: z.boolean().optional(),
                     voiceProfile: z.string().min(1).max(120).optional(),
                     language: z.enum(['zh-CN', 'en', 'ja']).optional(),
                     targetDurationMin: z.number().int().min(1).max(90).optional(),
                     briefFile: z.string().min(1).max(1000).optional(),
                     runtimeFile: z.string().min(1).max(1000).optional(),
                 })
                 .strict()
                 .optional(),
         })
         .strict();
     ```
   - Update `launchDeskGeneration()` (`apps/cli/src/desk/runs.ts:124-153`):
     - `song` (`kk-music.yaml`): passes `format`, `theme`, `directions`, `delivery_profile`, `dry_run` when supplied.
     - `podcast` (`kk-solo-podcast.yaml`): passes `voice_profile`, `language`, `target_duration_min` when supplied.
     - `video` (`kk-video-generate.yaml`): resolves `briefFile` from `params.briefFile` or latest `'video-brief'` production on the item; verifies realpath inside `worksDir` and file existence (still throwing `kk.desk.generate.brief_required` if absent); passes `brief_file`, `run_dir`, and optional `runtime_file`.
3. **Kit-Free A/V View Models (`apps/board/src/desk/studio-av-view.ts`):**
   - `workflowStepsForFormat(outputType)` returns exact state-machine steps (`kk-music`: `Brief → Directions → Lyrics → Render → QA → Select → Deliver`; `kk-solo-podcast`: `Brief → Outline → Script → TTS → Master`; `kk-video-generate`: `Brief → Prepare → Render → Verify`).
   - `parseMusicChecks(json)` extracts LUFS, peak dBFS, duration, and Take 01/02 judge verdicts from `checks.json`.
   - `parseVideoVerification(json)` extracts codec (`h264`/`aac`), geometry (`1080x1920`), fps (`30`), duration, and pass/fail flags from `verification.json`.
   - `buildHitlPrompt(outputType, pausedStep)` maps paused step IDs to contextual controls (`select` → Take `01` / Take `02` radio + `answerText`; `outline-gate` → `a` / `b` / `c` pick + feedback `answerText`; `script-gate` → Approve / Revise with feedback `answerText`).
4. **A/V Studio UI (`apps/board/src/desk/studio-av.tsx`, `studio-media.tsx`, `studio-storyboard.tsx`, `client.ts`, `index.tsx`):**
   - `DeskClient`: extend `generate(id, params?)` and add `promoteStoryboardToVideo(payload)`.
   - `studio-av.tsx`: renders format-adaptive left rail (live workflow stepper, pre-launch params form, editable brief/lyrics/script) + right stage (contextual `answerText` HITL decision card, A/B audio player + `checks.json` telemetry for `song`, outline/script review + audio player for `podcast`, `verification.json` H.264/AAC probe + MP4 preview for `video`, and `Inspect Run` deep-link to `#tab=inspector&run=<id>`). Removes duplicate `ExternalJobsPanel`.
   - `studio-storyboard.tsx`: keeps Logline & Locked Character Sheet editable beside the uncapped shot grid, converts inline Shot Lightbox into a daisyUI `<dialog class="modal">`, and wires the `Promote Storyboard to Video brief.yaml` flow.
5. **Docs (`docs/04_DESIGN.md`):**
   - Document `POST /api/desk/storyboard/promote-video` and extended `POST /api/desk/generate` `params` in the same commit.

**Rejected:**
- Hardcoding a stub `brief.yaml` with fake audio inside `launchDeskGeneration` on the fly (fails `video-prepare` `requireFile` / `ffprobe` checks and hides presentation/runtime choices).
- Writing `provider` or Colab GPU keys into `brief.yaml` (rejected by `VideoBriefSchema`'s `z.strictObject`).
- Keeping yes/no-only Continue buttons in `studio-media.tsx` (breaks `kk-music` `01`/`02` select gate and `kk-solo-podcast` outline choice).

**Invariants:**
- Local editorial remains default unless a Colab GPU provider is explicitly selected into `runtime.yaml`.
- All POST routes enforce `allowActions` + Origin/Host + `X-KK-Action: 1` + strict Zod schemas + realpath `worksDir` containment.
- `docs/04_DESIGN.md` updated in the same commit; `>= 90%` per-file line and function coverage.

### Plan

1. Create `apps/cli/src/desk/video-handoff.ts` emitting `VideoBriefSchema`-compliant `brief.yaml` (with realpath-jailed required `audio`) + optional `VideoRuntimeSchema`-compliant `runtime.yaml`.
2. Extend `DeskGenerateSchema` and add `DeskPromoteVideoSchema` in `apps/cli/src/desk/schemas.ts`; update `launchDeskGeneration()` in `apps/cli/src/desk/runs.ts` and mount `POST /api/desk/storyboard/promote-video` in `apps/cli/src/board/desk.ts`.
3. Add backend tests in `apps/cli/tests/desk/video-handoff.test.ts` and `apps/cli/tests/desk/runs.test.ts` verifying strict `VideoBriefSchema` compliance, missing-audio 400 refusal, traversal 403 refusal, per-format `vars` forwarding, and `kk-video-generate` launch with promoted `brief.yaml`.
4. Extend `DeskClient` in `apps/board/src/desk/client.ts` with `generate(id, params?)` and `promoteStoryboardToVideo(payload)`.
5. Create kit-free `apps/board/src/desk/studio-av-view.ts` and unit tests `apps/board/tests/desk/studio-av-view.test.ts` (`>= 90%` per-file coverage).
6. Refactor `apps/board/src/desk/studio-media.tsx` + `studio-storyboard.tsx` (composed via `studio-av.tsx` mounted on `av` tab in `index.tsx`) for live steppers, `answerText` HITL cards, pre-launch forms, modal Shot Lightbox, `verification.json` probe display, Storyboard→Video promotion UI, and removal of duplicate `ExternalJobsPanel`.
7. Update `docs/04_DESIGN.md` in the same commit, run `bun scripts/build-board.ts`, focused tests, and `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

#### Chunk 1 — # 0559 Solution — Chunk 1 (CLI storyboard-to-video handoff, generate params, promote route, tests)

| File | Lines | What / Why |
| ---- | ----- | ---------- |
| apps/cli/src/desk/video-handoff.ts | 1-207 (new) | NEW. Exports `promoteStoryboardToVideo`, `DeskVideoHandoffError` (code+status), `resolveWorksFile` (realpath jail inside worksDir; rejects lexical/symlink escape, accepts works-root, desk-relative `files/...` and absolute paths), `VIDEO_BRIEF_PRODUCTION_KIND = 'video-brief'`, `PromoteVideoOptions`, `PromoteVideoResult`. Writes `<worksDir>/kk-video-generate/<slug>/brief.yaml` parsed through `VideoBriefSchema` first (title, brief-relative audio, ordered shot images when they exist, format, style, description from the `## Logline` section), writes sibling `runtime.yaml` only when `provider`/`allowEditorialFallback` is given (parsed through `VideoRuntimeSchema`), records a `video-brief` production with outputJson `{briefFile, runtimeFile, format, style, shotCount}`, and returns `{briefFile, runtimeFile, targetItemId}`. Default format `editorial`, style `neutral`, no runtime file. |
| apps/cli/src/desk/schemas.ts | 300-333 | Extended `DeskGenerateSchema` with the strict optional `params` block (format, theme, directions 1..6, deliveryProfile, dryRun, voiceProfile, language zh-CN/en/ja, targetDurationMin 1..90, briefFile, runtimeFile). Added strict `DeskPromoteVideoSchema` (id, audioPath, format/style enums with defaults, optional provider enum, optional allowEditorialFallback, createVideoItem default false). |
| apps/cli/src/desk/runs.ts | 1-7, 100-121, 157-191, 193-246 | Import `resolveWorksFile`/`VIDEO_BRIEF_PRODUCTION_KIND`. Added `DeskGenerationParams` and `params?` on `DeskGenerationOptions`. `kk-music` forwards `format`/`theme`/`directions`/`delivery_profile`/`dry_run`; `kk-solo-podcast` forwards `voice_profile`/`language`/`target_duration_min`; `kk-video-generate` resolves the brief from `params.briefFile` else the latest done `video-brief` production (`resolveVideoBriefFiles`), jails brief + optional runtime file (params override recorded runtimeFile), throws `kk.desk.generate.brief_required` when absent and `kk.desk.generate.brief_refused` on escape/missing runtime, and sends vars `brief_file`, `run_dir`, `works_root`, optional `runtime_file`. Existing in_process/unknown-item/row-after-launch behaviour kept. |
| apps/cli/src/board/desk.ts | 66-68, 89, 1289-1333 | Import `DeskPromoteVideoSchema` and the handoff seam. Mounted `POST /api/desk/storyboard/promote-video` inside the guarded `writeAction` plane (allowActions + Origin/Host + X-KK-Action, strict schema, `json(..., 201)`, `refusal(code, message, status)` for 400/403/404 via `DeskVideoHandoffError`). `/api/desk/generate` now forwards parsed `request.params` to `launchDeskGeneration`. |
| apps/cli/tests/desk/video-handoff.test.ts | 1-257 (new) | NEW. 6 tests: strict brief parsing + brief-relative audio/images + logline description + `video-brief` production; runtime.yaml only when provider/fallback given (both schemas parse, no provider key in brief); missing audio 400 / traversal 403 / absolute-outside 403; unknown item 404 / non-storyboard 400 / `createVideoItem` target; empty-title fallback without shots/images/logline; `resolveWorksFile` path forms and escape/directory/missing cases. |
| apps/cli/tests/desk/runs.test.ts | 1-11, 141-292 | Added 4 tests: song/podcast params forwarding into shipped var names; explicit `briefFile` + `runtimeFile` launch with `works_root`; brief resolution from latest done `video-brief` production (skipping newer unrelated rows), brief_required on absent/missing and brief_refused on escape; runtime_file escape/missing refusals. |
| apps/cli/tests/board/desk.test.ts | 1054-1224 | Added describe block: promote route success (brief.yaml on disk, default no runtime, createVideoItem + provider → runtime.yaml + launch kk-video-generate via generate with recorded runtime_file), song generate params forwarding and strict rejection of unknown key / out-of-range directions; action-plane guards (no X-KK-Action 403, foreign origin 403, actions disabled 403), missing audio 400 `desk.video.audio_required`, traversal 403 `desk.video.audio_refused`, unknown item 404, extra key 400. |

## API/DTO shapes chunk 2 will type and call

- `POST /api/desk/storyboard/promote-video` body: `{ id, audioPath, format?: 'editorial'|'avatar'|'hybrid-pip' (default editorial), style?: 'neutral'|'daily-ai'|'salty-pilot' (default neutral), provider?: 'local-ken-burns'|'wan21-i2v'|'comfyui-minimax-h3'|'musetalk'|'echomimic-v2', allowEditorialFallback?: boolean, createVideoItem?: boolean (default false) }` (strict).
  - 201 → `{ briefFile: string; runtimeFile: string | null; targetItemId: string }`
  - 400 `desk.body.rejected` | `desk.video.item_invalid` | `desk.video.audio_required` | `desk.video.brief_invalid`; 403 `desk.action.disabled` / `desk.origin.forbidden` / `desk.csrf.refused` / `desk.video.audio_refused`; 404 `desk.item.unknown`.
- `audioPath` accepts an absolute path inside worksDir, a works-root-relative path, or the upload path `files/<item>/<name>` returned by `/api/desk/upload`.
- `POST /api/desk/generate` body: `{ id, params?: { format?, theme?, directions?(1..6), deliveryProfile?, dryRun?, voiceProfile?, language?('zh-CN'|'en'|'ja'), targetDurationMin?(1..90), briefFile?, runtimeFile? } }` (both strict); 202 → `{ productionId, workflow, runId, status }`; 400 `desk.generate.refused` (message carries `kk.desk.generate.brief_required` / `brief_refused` / `in_process`); 503 `desk.runner.unavailable`.
- Records: production kind `'video-brief'`, outputJson `{ briefFile, runtimeFile, format, style, shotCount }`.

#### Chunk 2 — # 0559 Solution — Chunk 2 (DeskClient extensions + kit-free A/V view models + tests)

| File | Lines | What / Why |
| ---- | ----- | ---------- |
| apps/board/src/desk/client.ts | 78-81, 181-220, 435-452 | `DeskClient` gains `generate(id, params?)` and `promoteStoryboardToVideo(payload)`; new exported types `DeskGenerateParams` (mirrors the strict server schema), `DeskGenerateResult`, `DeskPromoteVideoPayload`, `DeskPromoteVideoResult`. Both methods POST through `readJson` with `x-kk-action: 1`; `generate` omits `params` when undefined (strict server schema). `client.ts` stays the only fetch caller. |
| apps/board/src/desk/studio-av-view.ts | 1-526 (new) | NEW kit-free view model. Exports `AvFormat`, `AvWorkflowStep`, `AV_WORKFLOW_STEPS`, `workflowStepsForFormat`, `AvStepState`, `AvStepProgress`, `AvStepRunInfo`, `mapStepStates`, `MusicCheckRow`, `MusicTakeVerdict`, `MusicChecks`, `parseMusicChecks`, `VIDEO_VERIFY_*` constants, `VideoVerification`, `parseVideoVerification`, `verificationSummaryLine`, `AvParamFieldId`, `AvParamField`, `paramFieldsForFormat`, `HitlPromptKind`, `HitlChoice`, `HitlPrompt`, `buildHitlPrompt`. Zero `@gobing-ai/*` imports. |
| apps/board/tests/desk/studio-av-view.test.ts | 1-336 (new) | NEW. 17 tests covering all helpers and branches: exact step lists per format + empty/copies; step-state mapping (timeline rows, paused/failed/running/succeeded, finer workflow ids `outline-select`/`script-review`, label match, unknown step, null run); `parseMusicChecks` (row array, wrapped `{checks|rows, takes}`, malformed/empty, judge rows, non-matching); `parseVideoVerification` (PASS, failing codec/audio/geometry/fps/duration, status FAIL, partial, malformed/absent) + summary lines; `paramFieldsForFormat`; every `buildHitlPrompt` kind + confirm fallback. |
| apps/board/tests/desk/client.test.ts | 370-432 | Added 2 tests: `generate` posts to `/api/desk/generate` with/without params and action header, surfaces `desk.generate.refused`; `promoteStoryboardToVideo` posts payload to `/api/desk/storyboard/promote-video` and surfaces `desk.video.audio_required`. |

## Exported signatures for JSX chunk 3

From `apps/board/src/desk/client.ts`:
- `DeskClient.generate(id: string, params?: DeskGenerateParams): Promise<DeskMutation<DeskGenerateResult>>`
- `DeskClient.promoteStoryboardToVideo(payload: DeskPromoteVideoPayload): Promise<DeskMutation<DeskPromoteVideoResult>>`
- `DeskGenerateParams { format?; theme?; directions?; deliveryProfile?; dryRun?: boolean; voiceProfile?; language?: 'zh-CN'|'en'|'ja'; targetDurationMin?; briefFile?; runtimeFile? }`
- `DeskGenerateResult { productionId; workflow; runId; status }`
- `DeskPromoteVideoPayload { id; audioPath; format?; style?; provider?; allowEditorialFallback?: boolean; createVideoItem?: boolean }`
- `DeskPromoteVideoResult { briefFile: string; runtimeFile: string | null; targetItemId: string }`

From `apps/board/src/desk/studio-av-view.ts`:
- `workflowStepsForFormat(outputType: string): AvWorkflowStep[]` — song: Brief/Directions/Lyrics/Render/QA/Select/Deliver; podcast: Brief/Outline/Script/TTS/Master; video: Brief/Prepare/Render/Verify; storyboard/other: `[]`.
- `mapStepStates(steps: readonly AvWorkflowStep[], run: AvStepRunInfo | null | undefined): AvStepProgress[]` — `AvStepRunInfo { status: string; activeStep?: string; timeline?: readonly { id: string; status: string }[] }`; states `'done'|'active'|'paused'|'failed'|'pending'|'skipped'`.
- `parseMusicChecks(json: string | null | undefined): MusicChecks` — `{ lufs: number|null; peakDbfs: number|null; durationSec: number|null; verdicts: { take: string; verdict: string }[]; rows: { id; measured; result }[] }`; never throws.
- `parseVideoVerification(json: string | null | undefined): VideoVerification` — `{ available; codec; audioCodec; width; height; fps; durationSec; contentDurationSec; toleranceSec; status; checks: { videoH264; audioAac; geometry; fps; duration }; passed }`; never throws.
- `verificationSummaryLine(v: VideoVerification): string` — e.g. `H.264 · 1080×1920 · @30fps · AAC · 12.30s — PASS` or `No verification.json yet`.
- `paramFieldsForFormat(outputType: string): AvParamField[]` — fields `{ id, label, kind: 'text'|'number'|'select'|'checkbox', options?, min?, max? }`; song 5, podcast 3, video 2, others `[]`.
- `buildHitlPrompt(outputType: string, pausedStep: string): HitlPrompt` — `{ kind: 'take-select'|'outline-select'|'script-review'|'script-feedback'|'confirm'; title; description; choices: { value; label }[]; submitAs: 'answer'|'answerText'; allowFeedback: boolean }`. `song`+`select` → Take 01/02 (`answerText`); `podcast`+`outline-gate|outline-select` → a/b/c (`answerText`); `podcast`+`script-gate|script-review` → Approve(yes)/Revise(no) (`answer`, `allowFeedback: true` → revision note as `answerText`, both may be sent together); `podcast`+`script-revise` → free-text (`answerText`); anything else → yes/no confirm (`answer`).
- Constants: `AV_WORKFLOW_STEPS`, `VIDEO_VERIFY_WIDTH/HEIGHT/FPS/FPS_TOLERANCE/DURATION_TOLERANCE_SEC`.

#### Chunk 3 — # 0559 Solution — Chunk 3 (A/V Studio UI, storyboard upgrade, CSS, docs, E2E contract)

| File | Lines | What / Why |
| ---- | ----- | ---------- |
| apps/board/src/desk/studio-av.tsx | 1-863 (new) | NEW A/V Production Studio shell. Exports `StudioAv`, `AvStepper`, `AvParamsForm`, `AvDecisionCard`, plus types `AvContinuePayload`, `AvWorkflowRunRow`, `AvStoryboardExtras`, `StudioAvProps`. Left rail: live `workflowStepsForFormat` stepper via `mapStepStates`, per-format pre-launch parameter form (`paramFieldsForFormat` → strict `DeskGenerateParams` via `client.generate`), editable brief/lyrics/script textarea. Right stage: paused gate `AvDecisionCard` built from `buildHitlPrompt` posting `answerText` (Take 01/02, outline a/b/c, script feedback) or `answer` (+ optional feedback) and Cancel through `onContinueRun`; `MusicStage` (A/B take players from productions + per-take `checks.json` LUFS/peak/duration/rows/verdicts via `parseMusicChecks`); podcast outline artifact badges; `VideoStage` (`verification.json` codec/audio/geometry/fps/duration probe via `parseVideoVerification` + `verificationSummaryLine`) + promoted brief card; HTML5 audio/video player with `.vtt` caption track; launched-run list with `Inspect run` links to `#tab=inspector&run=<runId>`. Reads the latest run detail and `checks.json`/`verification.json` artifacts through `client.runArtifacts`/`client.runArtifactFile`. No `ExternalJobsPanel`. |
| apps/board/src/desk/studio-av-view.ts | 527-605 | Added pure helpers for the storyboard/paused-step UI: `STORYBOARD_LOGLINE_HEADING`, `STORYBOARD_CHARACTERS_HEADING`, `storyboardSection`, `setStoryboardSection`, `VideoBriefProduction`, `parseVideoBriefProduction`, `pausedStepOf`. |
| apps/board/src/desk/studio-media.tsx | 1-49 | Rewritten thin host: `StudioMedia` now renders `StudioAv` with the format's media props (including `workflowRuns`, `draftBody`, `onGenerate(params)`, `onContinueRun(runId, {answer|answerText})`). Removed the yes/no-only Continue buttons and the duplicate `ExternalJobsPanel` mount. |
| apps/board/src/desk/studio-storyboard.tsx | 1-471 | Upgraded storyboard body: editable **Logline** (`aria-label="Logline"`, `data-testid="storyboard-logline"`) and **Locked Character Sheet** (`data-testid="storyboard-characters"`, seeded from the latest storyboard production, edits body sections) beside the uncapped shot grid (`.kk-desk-storyboard-layout`); Shot Lightbox converted to a daisyUI `<dialog class="modal kk-desk-lightbox-modal">` with `showModal()`/`close()`/native `cancel`/focus-first-button; **Promote Storyboard → Video brief.yaml** modal (`storyboard-promote`, form `promote-audio-path`/`promote-format`/`promote-style`/`promote-provider`/`promote-fallback`/`promote-create-item`/`promote-submit`) posting `client.promoteStoryboardToVideo` through the panel's guarded run, showing refusal alerts; renders latest `video-brief` production card (`storyboard-video-brief`) and optional verification summary (`storyboard-verification`). |
| apps/board/src/desk/studio-panel.tsx | 1-10, 57, 89, 112, 306-337, 377-440 | Accepts `tab?: DeskTab`; tracks `workflowRuns` and latest storyboard `characters` from item detail; `generateMedia(params)` routes through `client.generate(id, params)`; `continueRun(runId, payload)` forwards `answer`/`answerText`; `promoteVideo(payload)` wraps `client.promoteStoryboardToVideo({id, ...payload})` in `props.run` and returns the refusal message; on the `av` tab a storyboard item renders `StudioAv` with storyboard extras, media items render `StudioMedia` (→ `StudioAv`), editorial tab routing unchanged. |
| apps/board/src/desk/index.tsx | 359 | Passes `tab={location.tab}` to `StudioPanel`. |
| apps/board/src/desk/client.ts | 130-135 | `DeskProductionRow` gains optional `characters?: string | null` (read from the item detail for the locked sheet). |
| apps/board/src/shared/board.css | 2614-2891, 3240-3243 | Scoped `.kk-board-desk` A/V rules using `--color-spur-*` tokens only (zero hex): `.kk-desk-av` rail/stage grid, `.kk-desk-av-block`/`-decision` cards, `.kk-desk-av-steps`/`-step` states, `-fields`/`-field`/`-check`/`-choices`, `-takes`/`-take`, `-player`, `-checks`/`-badges`/`-verdicts`/`-outlines`, `-table` result colors, `-runbar`/`-inspect`/`-summary`/`-runs`/`-brief-card`, storyboard layout, promote modal; collapse to one column ≤960px. |
| apps/board/tests/desk/studio-av-view.test.ts | 1-16, 343-408 | Added 3 tests for the new pure helpers (section get/set incl. append/clear/empty body; `parseVideoBriefProduction` valid/defaults/malformed; `pausedStepOf` paused/failed/fallback). Coverage stays 100% funcs / 100% lines. |
| docs/04_DESIGN.md | 2152-2178, 2347-2388 | Documented the 0559 A/V Studio (studio-av/studio-media/storyboard/promote bridge, no duplicate ExternalJobsPanel), the extended `POST /api/desk/generate` strict `params` + per-format var forwarding + video brief resolution, the new guarded `POST /api/desk/storyboard/promote-video` contract, and the Board parity POST list. |

## data-testids / labels introduced

Studio A/V (`studio-av.tsx`): `av-studio`, `av-stepper` (steps `data-step`, `data-state`), `av-param-<fieldId>` (song: format/theme/directions/deliveryProfile/dryRun; podcast: voiceProfile/language/targetDurationMin; video: briefFile/runtimeFile), `av-generate` ("Launch new run"), `av-brief-editor` (`aria-label="Brief, lyrics or script"`), `av-decision-card`, `av-hitl-choice-<value>`, `av-hitl-feedback`, `av-hitl-submit`, `av-hitl-cancel`, `av-inspect-run`, `av-music-stage`, `av-take-01`, `av-take-02`, `av-checks-01`, `av-checks-02`, `av-podcast-stage`, `av-video-stage`, `av-verification`, `av-verification-summary`, `av-video-brief`.

Storyboard (`studio-storyboard.tsx`): `storyboard-logline`, `storyboard-characters`, `storyboard-promote`, `storyboard-video-brief`, `storyboard-verification`, `promote-audio-path`, `promote-format`, `promote-style`, `promote-provider`, `promote-fallback`, `promote-create-item`, `promote-submit`.

Labels: `Logline`, `Locked Character Sheet`, `Audio path`, `Video format`, `Video style`, `Runtime provider`, `Allow editorial fallback`, `Create video item`, `Gate feedback`, `Shot count`, `Shot revision`.

#### Review remediation — review #1 returned PARTIAL; P3 audio asset selector fixed (2026-12-18)

Review #1 (child `ee0f7cbd`) scored R1, R2 MET, AC1 MET and R3 PARTIAL: one P3 — the Promote Storyboard → Video modal offered only a
free-text audio path where R3 names an "audio asset selector".

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P3 | Promote modal had only a free-text `Audio asset path` input; `props.productions` audio outputs were not offered as choices | new kit-free `audioAssetPaths(productions, itemId)` in `studio-av-view.ts` builds the desk-relative `files/<itemDir>/<name>` paths of the item's rendered audio assets (audio extensions only, in production order, deduped; `mediaFileOf` reused); `studio-storyboard.tsx` renders an `Audio asset` `<select data-testid="promote-audio-select">` above the text input (kept as fallback) when choices exist; both mounts (`studio-av.tsx`, `studio-panel.tsx`) pass `audioAssets`; unit tests added |

Verification on the remediated tree: `tsc` board 0; biome clean (5 files); board desk 180 pass / 0 fail (`studio-av-view.ts` 100% funcs /
100% lines); `bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (104 s); `spur task gate 0559 light` PASS
(19 changed files, 6 checks).

#### Review remediation #2 — review #2 returned PARTIAL; the character-sheet editability fixed (2026-12-18)

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P3 | Locked Character & Palette Sheet textarea was pinned to `props.characters` (the latest storyboard production's sheet) whenever non-empty, so body edits reverted on re-render — the sheet was not editable | new `hasStoryboardSection(body, heading)` in `studio-av-view.ts` (case-insensitive presence check, true even for an empty section); `studio-storyboard.tsx` now values the textarea from the body's `## Characters & Setting` section whenever that section exists (the editable draft) and only seeds it from `props.characters` until the operator edits; clearing keeps the heading so the value does not snap back; tests added |

Verification: `tsc` board 0; biome clean (3 files); board desk 181 pass / 0 fail (`studio-av-view.ts` 100% funcs / 100% lines);
`bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (98 s); `spur task gate 0559 light` PASS (19 files, 6 checks).

#### Review remediation #3 — post-cap fixes for the two review #3 findings (2026-12-18)

The first 0559 run ended `failed` (`retry-exhausted`, fix attempts 2 of 2) after review #3 returned PARTIAL with two open findings
(both prior remediations verified at root). Both are now fixed before a fresh run:

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | Storyboard branch rendered inside the two-column `.kk-desk-av` grid (`360px minmax(0,1fr)`), so `.kk-desk-storyboard-layout` collapsed the shot deck to 0px on desktop | `studio-av.tsx` storyboard wrapper adds `kk-desk-av-storyboard`; `board.css` overrides `.kk-desk-av.kk-desk-av-storyboard { grid-template-columns: minmax(0, 1fr); }` so the body spans full width and its own 360px + deck layout applies |
| 2 | P3 | `storyboardSection`/`setStoryboardSection` trimmed trailing whitespace each keystroke, so a trailing space/newline in the controlled Logline or Character Sheet textarea was erased | the section reader/writer now round-trip the value verbatim: reader drops only the heading's newline and the blank separator before the next heading, writer emits `## H\n<value>` (EOF) or `## H\n<value>\n\n## Next` without trim/collapse; heading match made case-insensitive in the reader too (consistency with `hasStoryboardSection`); round-trip tests added |

Verification: `tsc` board 0; biome rc 0; board desk 182 pass / 0 fail (`studio-av-view.ts` 100% funcs / 100% lines);
`bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (149 s); `spur task gate 0559 light` PASS (19 files,
6 checks; the earlier FAIL was a transient 60 s timeout in `apps/cli/tests/commands/desk-agent.test.ts`, which passes standalone in 43 s).

#### Review remediation — fresh run review #1 returned PARTIAL; heading matcher fixed (2026-12-18)

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P3 | `storyboardSection`'s `^##\s+<h>\s*$` let `\s*` swallow a leading newline (`"\n lead"` read back `" lead"`, `" "` read back `""`), and the writer's `trim()` matcher disagreed with the reader's `\s+`, so `##  Logline` edits appended a duplicate heading | new shared `storyboardHeadingSource(heading)` = `^##[ \t]+<heading>[ \t]*$`, used by the reader (`mi`), the presence check (`mi`) and the writer's per-line match (`i`) — single-line whitespace only, so a leading newline/space in the value round-trips and a double-spaced heading is replaced in place; three edge tests added |

Verification: `tsc` board 0; biome clean; board desk 183 pass / 0 fail (`studio-av-view.ts` 100% funcs / 100% lines);
`bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (184 s); `spur task gate 0559 light` PASS (19 files, 6 checks).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/desk/runs.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts (PASS), cd apps/cli && bun run typecheck (PASS), bun run test-pre-check (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-av-view.test.ts (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/index.tsx apps/board/src/desk/studio-av-view.ts apps/board/src/desk/studio-av.tsx apps/board/src/desk/studio-media.tsx apps/board/src/desk/studio-panel.tsx apps/board/src/desk/studio-storyboard.tsx apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/studio-av-view.test.ts apps/cli/src/board/desk.ts apps/cli/src/desk/runs.ts apps/cli/src/desk/schemas.ts apps/cli/src/desk/video-handoff.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/desk/runs.test.ts apps/cli/tests/desk/video-handoff.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-av-view.test.ts (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/index.tsx apps/board/src/desk/studio-av-view.ts apps/board/src/desk/studio-av.tsx apps/board/src/desk/studio-media.tsx apps/board/src/desk/studio-panel.tsx apps/board/src/desk/studio-storyboard.tsx apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/studio-av-view.test.ts apps/cli/src/board/desk.ts apps/cli/src/desk/runs.ts apps/cli/src/desk/schemas.ts apps/cli/src/desk/video-handoff.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/desk/runs.test.ts apps/cli/tests/desk/video-handoff.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/desk/runs.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts (PASS), bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-av-view.test.ts (PASS), cd apps/cli && bun run typecheck (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/index.tsx apps/board/src/desk/studio-av-view.ts apps/board/src/desk/studio-av.tsx apps/board/src/desk/studio-media.tsx apps/board/src/desk/studio-panel.tsx apps/board/src/desk/studio-storyboard.tsx apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/studio-av-view.test.ts apps/cli/src/board/desk.ts apps/cli/src/desk/runs.ts apps/cli/src/desk/schemas.ts apps/cli/src/desk/video-handoff.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/desk/runs.test.ts apps/cli/tests/desk/video-handoff.test.ts (PASS), bun run test-pre-check (PASS) |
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
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.4)
- Approved static prototype: `docs/design/prototypes/kk-desk/studio-av.html`
- Live schemas & stage contracts: `plugins/generations/video-gen/src/brief.ts:89-130`, `plugins/kk/scripts/video-stages.ts:130-185`, `apps/cli/src/desk/runs.ts:124-153`, `apps/cli/src/desk/schemas.ts:262-290`

### History

- 2026-12-18T03:37:13.925Z todo → wip (system)
- 2026-12-18T04:16:08.451Z wip → testing (system)
- 2026-12-18T04:16:10.623Z testing → done (system)

