---
schema_version: 1
name: Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them
status: done
template: feature-impl
created_at: 2026-12-11T20:03:09.855Z
updated_at: "2026-12-12T01:21:11.969Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 3
done_forced: "false"
done_reason: unforced close
---

## 0529. Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them

### Background

Part of D92 (pilot of the 咸话咸说 digital-human short videos). Today a `hybrid-pip` render carries exactly one presenter clip that spans the whole video (`plugins/generations/video-gen/src/props.ts` `requireSingleClip`, `HybridPipReel` draws the bubble on every frame). The measured MuseTalk cost on a Colab T4 is about 183 s + 18.75 s per audio second (0493: 408.9 s for 12 s), so a 45 s video cannot be rendered as one clip inside the unchanged 600 s timeout.

The pilot instead shows the host bubble only in a short opening window and a short closing window. This task is the **composition and schema half**: a standalone brief can name presenter windows, and the PiP composition shows one bubble clip per window. Producing the clips (one MuseTalk job per window, budget guard) is 0530.

**Refine corrections (2026-12-11)**

- Audit (`--depth ready`): every cited anchor holds in the current tree — `resolveStandaloneWindow` (`plugins/generations/video-gen/src/layout.ts:160`), the clip-only probe (`plugins/generations/video-gen/src/brief.ts:430`), `requireSingleClip` (`plugins/generations/video-gen/src/props.ts:146,193`), `resolveWindow` → `sliceHookAudio` (`plugins/generations/video-gen/src/index.ts:136,140`). No claim changed.
- Design gap closed: the bubble's `OffthreadVideo` is `muted` today (`plugins/generations/video-gen/src/remotion/HybridPipReel.tsx`); each per-window `Sequence` must keep `muted`, or the presenter clip's own audio would double the hook track. Added to Design as an anti-pattern.
- Handoffs made explicit: 0530 consumes `assertPresenterWindows` and `presenterClips`; 0532 edits the same `HybridPipReel` afterwards (dependency 0532 → 0529 already set).

### Requirements

- [x] R1. `VideoBriefSchema` (`plugins/generations/video-gen/src/brief.ts`) and `ExplicitVideoRequestSchema` (`plugins/generations/video-gen/src/request.ts`) accept an optional `presenterWindows: [{ startSec, endSec }, …]` on the **video clock** (t = 0 is the first frame of the rendered video, which is the start of the sliced hook audio, not of the source audio). The schema/resolver refuses by name: windows that are unordered, overlapping, zero or negative length, or given on an `editorial` or `avatar` brief; an unknown key still fails the strict parse.
- [x] R2. The upper bound (a window must end at or before the rendered video's `durationSec`) is checked in `plugins/generations/video-gen/src/index.ts` right after `resolveWindow()` and before any audio slice, transcription or job, because the video length is known only once the hook window resolves (`resolveStandaloneWindow`, `plugins/generations/video-gen/src/layout.ts:160`). The refusal names `presenterWindows`, the offending window and the video length.
- [x] R3. `buildHybridPipProps` / `HybridPipReelProps` carry one presenter clip per window with its start and duration, and `HybridPipReel` draws the circular bubble (same `pipBox()` position and border) only inside each window using remotion `Sequence`; between windows the editorial canvas shows alone. The bubble appears and disappears with a hard cut (no fade).
- [x] R4. A `hybrid-pip` brief with no `presenterWindows` produces the same props and the same frames as today (one full-length clip); the daily request path and `presets/formats/hybrid-pip.yaml` defaults are unchanged.
- [x] R5. The audio track is untouched: the video length and audio come from the brief and its hook window, not from the presenter windows.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A hybrid-pip brief shows the host bubble only inside its named presenter windows (req: R1, R3, R5)
  Given a standalone hybrid-pip brief with a 45 s audio file, at least one still, a portrait, and presenter windows 0–12 s and 33–45 s
  When the brief is resolved and the reel props are built with one fixture clip per window
  Then the props carry two presenter entries with their start and duration, and the video length equals the audio length
  And rendering the reel shows the circular bubble in frames inside both windows and not in a frame between them
  (observed by `plugins/generations/video-gen/tests/brief.test.ts`, `plugins/generations/video-gen/tests/remotion-props.test.ts` and a frame check in `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts`, which runs under `bun run test:heavy`)

Scenario: AC2 — Invalid presenter windows are refused by name before any render (req: R1, R2)
  Given windows that overlap, run backwards, have zero length, end after the rendered video, or are given on an editorial or avatar brief
  When the brief is resolved or the render starts
  Then it fails naming `presenterWindows` and the offending window, and no ffmpeg slice, transcription or job is spawned
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/video-gen.test.ts` with a recording `runProcess`)

Scenario: AC3 — A hybrid-pip brief without windows is unchanged (req: R4)
  Given an existing hybrid-pip brief and request fixture with no `presenterWindows`
  When props are built and the reel is rendered
  Then the props equal the pre-change snapshot and the bubble is visible on every frame
  (observed by `plugins/generations/video-gen/tests/remotion-props.test.ts`)
```

### Q&A

- **Window clock (review 2026-12-11, closed).** Windows are seconds on the rendered video (t = 0 = first frame = start of `hookPath`), not on the source audio. Reason: a brief `clip` offset would otherwise be applied twice, and the operator reasons about what the viewer sees.
- **Where the bounds check runs (closed).** Order/overlap/length in the schema; the upper bound in `index.ts` after `resolveWindow()`, because `resolveVideoBrief` only probes the audio when `clip` is set (`plugins/generations/video-gen/src/brief.ts:430`) and does not know the clamped video length.
- **Bubble transition (closed).** Hard cut, no fade. A fade is cosmetic and can be added after the pilot if QA flags it.
- **Brief needs a still (closed).** `hybrid-pip` still refuses a brief without images; fixtures carry at least one still.

### Design

- Top-level brief key (not under `presentation`): `presenterWindows: [{ startSec, endSec }]` (camelCase like `durationTargetSec`); the resolved request keeps seconds on the video clock (t = 0 = start of the sliced hook audio `artifacts.hookPath`).
- Frozen names: brief/request key `presenterWindows`; schema `PresenterWindowSchema = z.strictObject({ startSec: z.number().nonnegative(), endSec: z.number().positive() })`; pure `assertPresenterWindows(windows: readonly PresenterWindow[], videoDurationSec: number): void` in `plugins/generations/video-gen/src/layout.ts` beside `resolveStandaloneWindow`; props field `HybridPipReelProps.presenterClips: { clip: string; startSec: number; durationSec: number }[]` replacing `presenterClip: string`.
- Validation split: order / overlap / `endSec > startSec` / wrong format in the schema + `resolveVideoBrief` (format is known there); the upper bound in `index.ts` immediately after `resolveWindow()` (`index.ts:136`) and **before** `sliceHookAudio` (`index.ts:140`), using `window.durationSec`.
- `buildHybridPipProps` builds one entry per window (a legacy no-window brief → one entry `{ clip, startSec: 0, durationSec: window.durationSec }`); `requireSingleClip` stays for `avatar`.
- `HybridPipReel` maps entries to `<Sequence from={Math.round(startSec*fps)} durationInFrames={Math.round(durationSec*fps)}>` around the existing bubble markup; `pipBox()`, the border, `AiLabel` and `muted` do not change. A clip slightly shorter than its window holds its last frame (`OffthreadVideo` default); no padding logic.
- **Anti-patterns:** do not cut or edit the audio track; do not interpret windows on the source-audio clock; do not drop `muted` from the bubble video; do not add a fade (closed in Q&A); do not change `presets/formats/hybrid-pip.yaml` or the daily request path.
- Handoff: 0530 submits one job per validated window and supplies the clip names; 0532 later threads `aiLabel` through the same reel; 0531 reads the window list for timing records.
- Surface: `docs/04_DESIGN.md` brief key table and the plugin README brief section in the same commit (T3).

### Plan

- [ ] Add failing tests: valid windows, overlap, backwards, zero length, out of range (in `index.ts`, nothing spawned), wrong format, unknown key.
- [ ] Extend `VideoBriefSchema` and `ExplicitVideoRequestSchema`; thread the value through `resolveVideoBrief`.
- [ ] Add `assertPresenterWindows` and call it in `index.ts` after `resolveWindow()`.
- [ ] Change `HybridPipReelProps` and `buildHybridPipProps` to `presenterClips`; keep a one-entry default.
- [ ] Update `HybridPipReel` to draw one `Sequence` per entry; add the frame check in the heavy e2e test.
- [ ] Update `docs/04_DESIGN.md` and the plugin README; `bun run gate` and `bun run test:heavy`.

### Solution

**Change map (0529, video-gen plugin).** Scope held to the composition + schema half; clip production stays in 0530.

- `src/layout.ts:43` — `PresenterWindow { startSec, endSec }` beside `HookWindow`, documenting the video clock (t = 0 is the first rendered frame = start of the sliced hook audio).
- `src/layout.ts:200` — pure `assertPresenterWindows(windows, videoDurationSec)`: refuses an unordered list, an overlap, a zero/negative-length window and a window past the last frame. One function, one place, because order/overlap/length and the render bound are the same predicate; the bound is supplied by the caller that knows it.
- `src/request.ts:46` — `PresenterWindowSchema = z.strictObject({ startSec: nonnegative, endSec: positive })` (the frozen shape; it owns only the numeric bounds, matching the brief's documented split).
- `src/request.ts:120` — `ExplicitVideoRequestSchema.presenterWindows` optional; `src/request.ts:233` refuses the key on any mode but `hybrid-pip` by name. The daily `VideoGenRequestSchema` is untouched (R4).
- `src/brief.ts:74` + `:447` — `VideoBriefSchema.presenterWindows` (strict, so an unknown key inside a window still fails the brief parse) threaded onto the resolved request, which is where the mode is known.
- `src/inputs.ts:84` + `:290` — `RenderInput.presenterWindows` carries the list to the render path without re-deriving it.
- `src/index.ts:139` — `assertPresenterWindows(input.presenterWindows ?? [], window.durationSec)` immediately after `resolveWindow()` and **before** `sliceHookAudio`, transcription or any job: the reel length exists only here (R2). `src/index.ts:243` hands the list to the props builder.
- `src/props.ts:125` — `PresenterClip { clip, startSec, durationSec }`; `HybridPipReelProps.presenterClips` replaces `presenterClip`, and `buildPresenterClips` (`src/props.ts:215`) builds one entry per window. No windows → the single clip spans the whole reel (`startSec: 0`, `durationSec` = reel length), so a legacy brief renders exactly as before. A window list whose clip count differs fails closed — clips are matched to windows positionally, and 0530 is what supplies one clip per window.
- `src/remotion/HybridPipReel.tsx:20` — one `<Sequence from={round(startSec*fps)} durationInFrames={round(durationSec*fps)}>` per entry around the unchanged bubble markup (`pipBox()`, same border/shadow, `muted` kept: the presenter audio would otherwise double the hook track). Hard cut in and out, no fade.
- `src/remotion/Root.tsx:43` — `DEFAULT_HYBRID_PROPS` carries one full-length entry so Studio/default props stay renderable.

**Refusals by name** — `presenterWindows[i] (a s–b s) starts before presenterWindows[i-1] …` / `… overlaps …` / `… must end after it starts` / `… ends after the video ends (Ns)`, and `presenterWindows need visualMode "hybrid-pip", got "<mode>"`. All of them run before any ffmpeg slice, worker or Colab job.

**Surface (T3)** — `plugins/generations/video-gen/README.md` (brief example + a `hybrid-pip` `presenterWindows` snippet, preflight list, `HybridPipReel` row), `docs/design/reusable-video-generation.md:7` (brief field list + the window semantics) and `docs/04_DESIGN.md` §video-prepare refusal list, in this commit.

**Residual seam for 0530** — index.ts still produces exactly one presenter clip (`avatar.prepare`), so a brief with ≥2 windows is refused by the props builder until 0530 submits one MuseTalk job per window. That is deliberate fail-closed: pairing a single clip with several windows would desync the lip-sync audio.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 optional `presenterWindows` on the video clock, refused by name | MET | `plugins/generations/video-gen/src/request.ts:46` (`PresenterWindowSchema`), `:124` (`.min(1)`, strict array), `:238` (non-`hybrid-pip` refusal), `plugins/generations/video-gen/src/brief.ts:75` + `:449` (brief key threaded onto the request); `plugins/generations/video-gen/src/layout.ts:200` refuses unordered / overlapping / zero-length by window index. Observed: `plugins/generations/video-gen/tests/brief.test.ts:337`, `plugins/generations/video-gen/tests/request-inputs.test.ts:216`, `plugins/generations/video-gen/tests/remotion-props.test.ts:160`. Strictness: an unknown key inside a window fails the brief parse (`brief.test.ts:337` last case). |
| R2 window end checked against the rendered length in `index.ts` before any slice | MET | `plugins/generations/video-gen/src/index.ts:139` — `assertPresenterWindows(input.presenterWindows ?? [], window.durationSec)` sits immediately after `resolveWindow()` and before `sliceHookAudio`; message names `presenterWindows[i]`, the window and `ends after the video ends (Ns)`. Observed: `plugins/generations/video-gen/tests/video-gen.test.ts:177` (window ending at 50 s of a 20 s reel, zero expensive spawns, no render call). |
| R3 one presenter clip per window in the props; `Sequence` per window; hard cut | MET | `plugins/generations/video-gen/src/props.ts:125` (`PresenterClip`), `:137` (`presenterClips`), `:215` (`buildPresenterClips`); `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:21-27` (one `Sequence` per entry, `from=round(startSec*fps)`, `durationInFrames=round(durationSec*fps)`), bubble markup unchanged (`pipBox()`, border, shadow) and still `muted` (`:54`). Observed by a real render: `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:202` samples `pipBox()`'s centre at 0.5 s / 1.5 s / 2.5 s and asserts clip A inside window 1, clip B inside window 2, neither between them. |
| R4 no windows → one full-length clip, daily path untouched | MET | `plugins/generations/video-gen/src/props.ts:215-221` (one entry `{ clip, startSec: 0, durationSec: videoDurationSec }`); `VideoGenRequestSchema` and `presets/formats/hybrid-pip.yaml` are unchanged in the diff. Observed: `plugins/generations/video-gen/tests/remotion-props.test.ts:107` (exact single-entry snapshot), `plugins/generations/video-gen/tests/video-gen.test.ts` daily cases unchanged and green. |
| R5 audio track and reel length untouched | MET | No diff in `src/hook-slicer.ts`, `src/render.ts` audio staging or `emitContent` duration; `durationSec` reaches the props from `window.durationSec` only (`src/index.ts:210`). Observed: `plugins/generations/video-gen/tests/remotion-props.test.ts:183` asserts the props duration stays the reel length while two windows are set; the heavy render's audio stream is still AAC over `teaser.wav`. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 bubble only inside the named windows | MET | test | `plugins/generations/video-gen/tests/brief.test.ts:337` (45 s reel, windows 0–12 / 33–45 resolved onto the request), `plugins/generations/video-gen/tests/remotion-props.test.ts:160` (two entries with start + duration), `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:202` (frame check: bubble present in both windows, absent between them) |
| AC2 invalid windows refused by name before any render | MET | test | `plugins/generations/video-gen/tests/remotion-props.test.ts:160` (unordered / overlapping / zero-length / past the reel, message names the window), `plugins/generations/video-gen/tests/brief.test.ts:337` (editorial + avatar refusal, strict shape), `plugins/generations/video-gen/tests/video-gen.test.ts:177` (render-start refusal: `expensiveSpawns` empty, zero render calls) |
| AC3 no-window brief unchanged | MET | test | `plugins/generations/video-gen/tests/remotion-props.test.ts:107` (single full-length entry, images/cta/duration asserts), `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts` first case renders the legacy one-clip bubble to 1080x1920 H.264/AAC |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92 (child of D9). Related: 0452 (hybrid-pip/avatar), 0455 (brief resolution), 0530 (one job per window).
- Code: `plugins/generations/video-gen/src/brief.ts`, `plugins/generations/video-gen/src/request.ts`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx`.

### History

- 2026-12-11T22:36:25.719Z backlog → todo (system)
- 2026-12-12T00:56:35.944Z todo → wip (system)
- 2026-12-12T01:20:11.376Z wip → testing (system)
- 2026-12-12T01:21:11.960Z testing → done (system)

