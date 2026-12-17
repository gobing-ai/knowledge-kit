---
schema_version: 1
name: Format-Adaptive A/V Production Studio with answerText HITL and Storyboard-to-Video brief.yaml Bridge
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-17T20:26:04.271Z"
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

- [ ] R1. Extend `DeskGenerateSchema` (`apps/cli/src/desk/schemas.ts`) and `launchDeskGeneration()` (`apps/cli/src/desk/runs.ts`, `apps/cli/src/board/desk.ts`) to accept strict optional per-format `params` (`music`: `format`, `theme`, `directions`, `deliveryProfile`, `dryRun`; `podcast`: `voiceProfile`, `language`, `targetDurationMin`; `video`: `briefFile`, `runtimeFile`), and add guarded `POST /api/desk/storyboard/promote-video` (`apps/cli/src/desk/video-handoff.ts`) emitting a `VideoBriefSchema`-valid `brief.yaml` (`title`, required `audio` inside `worksDir`, `images`, `format`, `style`, `description`) plus optional `VideoRuntimeSchema`-valid `runtime.yaml` so `kk-video-generate` launches without `brief_required`.
- [ ] R2. Build kit-free `apps/board/src/desk/studio-av-view.ts` and `apps/board/src/desk/studio-av.tsx` (updating `studio-media.tsx` and wiring into `index.tsx` `av` tab) with live workflow state-machine steppers, editable brief/lyrics/script + pre-launch config form, contextual operator decision cards submitting `answerText` through existing `client.continueRun()` (Take `01`/`02` A/B audio comparison + `checks.json`/LUFS/judge for `kk-music`; outline `a`/`b`/`c` pick + revision feedback for `kk-solo-podcast`), `verification.json` H.264/AAC/fps/duration probe display for `video`, and zero duplicate `ExternalJobsPanel` mount.
- [ ] R3. Upgrade `apps/board/src/desk/studio-storyboard.tsx` to keep Logline & Locked Character Sheet editable beside the uncapped shot grid, render Shot Lightbox as a proper daisyUI `<dialog class="modal">`, wire the `Promote Storyboard to Video brief.yaml` modal/action (with audio asset selector and format/style/runtime choices), and document `POST /api/desk/storyboard/promote-video` + extended `POST /api/desk/generate` in `docs/04_DESIGN.md` in the same commit.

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

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.4)
- Approved static prototype: `docs/design/prototypes/kk-desk/studio-av.html`
- Live schemas & stage contracts: `plugins/generations/video-gen/src/brief.ts:89-130`, `plugins/kk/scripts/video-stages.ts:130-185`, `apps/cli/src/desk/runs.ts:124-153`, `apps/cli/src/desk/schemas.ts:262-290`

### History
