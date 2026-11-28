---
schema_version: 1
name: Normalize video inputs and preserve Daily AI compatibility
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.364Z
updated_at: "2026-11-28T07:30:03.643Z"
feature_id: D91
priority: P2
estimate_hours: 4

done_forced: "false"
done_reason: unforced close
---

## 0454. Normalize video inputs and preserve Daily AI compatibility

### Background

The generator resolves Daily AI artifacts before probing or rendering, derives the default teaser window, and constructs date-based output paths in one entry point. The Daily AI stage wraps its metadata in `Doc[]` and the news workflow consumes its current artifact names. See `plugins/generations/video-gen/src/index.ts:124`, `plugins/generations/video-gen/src/layout.ts:116`, `plugins/kk/scripts/daily-stages.ts:3267`, and `plugins/kk/workflows/kk-news-generate.yaml:525`. Covers D91 R1.

**Refine corrections (2026-11-27)**

- The original spec left the explicit metadata and file layout implicit. The new request discriminator and explicit output paths below separate a standalone render from the legacy date-based contract.
- The existing hook validator enforces daily teaser bounds. Standalone clip resolution uses the probed source duration with its own rules, while daily calls continue through `resolveHookWindow`.

### Requirements

- [x] R1. Accept strict explicit request metadata and normalize it and the legacy daily request into one internal render input.
- [x] R2. Preserve legacy metadata, artifact paths, daily clip semantics, CTA, defaults and fallbacks across all existing mode/provider combinations.

### Acceptance Criteria

- [x] AC1 — A standalone brief and the Daily AI adapter use one renderer (req: R1; R2)

- [x] AC1 — evidence. request-inputs.test.ts and video-gen.test.ts check both request types; render-e2e.test.ts checks MP4 outputs and the legacy artifact names.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:50:56.921Z

Both callers normalize into a single render request. The legacy request retains the daily adapter as its compatibility boundary.

#### Q&A entry — 2026-11-28T06:56:30.767Z

Use inputKind: explicit to dispatch standalone requests. The explicit output directory and clip policy keep the daily naming and hook behavior at the legacy adapter.

### Design

Implement in `plugins/generations/video-gen/src/{request,inputs,index,layout,props}.ts` and the existing Remotion components. Add `ExplicitVideoRequestSchema` in `request.ts`. Its metadata uses `inputKind: "explicit"`, `title`, `description?`, `audioPath`, `imagePaths`, `hostPortraitPath?`, `outputDir`, `visualMode`, `durationTargetSec`, `hook?`, `presentation`, `provider`, `allowEditorialFallback?` and `colab?`. `presentation` supports `captionStyle: "kinetic" | "off"`, `brandLabel?` and `cta?`. Resolve paths to absolute paths before invocation. Reject unknown fields and route a missing discriminator through the existing strict daily parser. Preserve bare direct requests alongside the executor's `Doc[]` path.

Standalone media files use `hook.wav`, `words.json`, `video.mp4` and `public/` in `outputDir`. Daily output still uses `<workDir>/32-video/<runDate>_*`. Validate supplied clip ordering and source bounds before slicing. Without a standalone clip use zero to min(source duration, duration target). Resolve daily-derived title, cover, tags and CTA in the adapter. Preserve captions metadata and synthetic media labels under every layout, including when caption display is off. Keep the existing typed Content and publisher contracts. Standalone editorial GPU failures propagate by default and use fallback only when requested. Daily provider defaults and Wan fallback stay at the adapter boundary.

0455 consumes the schema above. 0456 owns shared budget wiring, 0457 owns workflow and publisher-ready verification, and 0459 adds H3. The preset loader, new models and aspect ratios are outside 0454.

### Plan

- [ ] Extend request and render fixtures for strict explicit metadata, non-news media and a short source. Exercise legacy naming, callback behavior and mode/provider defaults.
- [ ] Normalize both inputs before the existing crop, caption, provider and Remotion steps. Bind presentation props in the current compositions.
- [ ] Use request-inputs.test.ts and video-gen.test.ts for routing and preserved payload shape; render offline media through render-e2e.test.ts and ffprobe.

### Solution

**Request shape.** `src/request.ts:59-118` adds `VideoPresentationSchema` and
`ExplicitVideoRequestSchema` (`inputKind: "explicit"`, strict object) plus `parseExplicitVideoRequest`
(`:196-222`), which resolves `audioPath`/`imagePaths`/`outputDir`/`hostPortraitPath` against the
request file's directory before validating. The mode/provider ladder moved into one shared
`resolveModeProvider` (`:128-183`), so the daily and standalone parsers refuse the same invalid
combinations. `parseVideoGenRequestInput` (`:236-253`) now returns a discriminated
`VideoGenRequestInput` (`{inputKind:'daily'|'explicit', request}`), routing on the discriminator and
keeping a missing one on the strict daily parser; `unwrapRequestPayload` keeps both the `Doc[]`
envelope and the bare direct request working.

**One normalized render input.** `src/inputs.ts:96-160` defines `RenderInput` (audio, ordered images,
cover, title/body/tags, output dir, mode/provider/colab, duration target, hook, presentation, fallback
policy, artifact paths). `resolveDailyRenderInput` (`:230-268`) is the legacy adapter: it keeps the
work-dir artifact resolution, the `<workDir>/32-video/<runDate>_*` names, the derived
headline/tags and the shipped kinetic presentation. `resolveExplicitRenderInput` (`:274-320`) validates
the brief's audio, every image and the portrait through `assertReadableFile` before any spawn and maps
onto the brief's own `hook.wav`/`words.json`/`video.mp4`/`public/` layout. `OUTPUT_DIR_NAME` moved
here (re-exported from `index.ts`) so the adapter owns the layout without a circular import.

**Clip policy.** `src/layout.ts:170-205` adds `resolveStandaloneWindow`: a supplied window must be
ordered and inside the probed source, otherwise the reel takes `0 → min(source, durationTargetSec)`.
The daily 45–60s cadence in `resolveHookWindow` is untouched.

**Presentation.** `src/props.ts:14-18,63-96,138-160` threads an optional `presentation` into the
editorial/avatar/hybrid props: `cta` overrides `PODCAST_CTA`, `captionStyle` gates display in
`EditorialReel.tsx:91` / `AvatarReel.tsx:66` while the caption track still ships in the props and in
the Content `captionsPath`, and `brandLabel` renders as a chip under the headline.

**Renderer.** `src/index.ts` consumes `RenderInput` end to end: `resolveWindow` (`:90-104`) picks the
daily or standalone window policy, all artifact paths come from `input.artifacts`, and
`emitContent` (`:51-88`) writes the same `videoGenContentSchema` for both request kinds. Editorial GPU
fallback is now explicit: `prepareVisualLayer` accepts `allowFallback`
(`src/visual-provider.ts:181-235`) — the daily adapter passes `true` (the cron always gets a video), a
standalone brief passes `false` unless `allowEditorialFallback: true`.

Rationale: one adapter seam is what makes R2 provable — the daily path keeps its names, defaults and
fallbacks because nothing downstream of the adapter knows which request arrived.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — Accept strict explicit request metadata and normalize it and the legacy daily request into one internal render input | MET | `plugins/generations/video-gen/src/request.ts:91` (`ExplicitVideoRequestSchema`, strict, `inputKind: "explicit"`), `:192` (`parseExplicitVideoRequest` resolves every path against the request file's directory), `:223` (`parseVideoGenRequestInput` returns the `{inputKind, request}` union and keeps the bare-object and `Doc[]` paths); one adapter seam `plugins/generations/video-gen/src/inputs.ts:62` (`RenderInput`), `:224` (daily), `:262` (explicit), `:303` (`resolveRenderInput`); `plugins/generations/video-gen/src/index.ts:128` consumes only the normalized input. Tests: `tests/request-inputs.test.ts:112-215` (explicit parse, path resolution, unknown-key refusal, both adapters), `tests/video-gen.test.ts:155-206` (standalone brief end to end) |
| R2 — Preserve legacy metadata, artifact paths, daily clip semantics, CTA, defaults and fallbacks across all existing mode/provider combinations | MET | Legacy names stay: `test:plugins/generations/video-gen` asserts `<workDir>/32-video/<runDate>_{hook.wav,words.json,video.mp4,content.json}` (`tests/video-gen.test.ts:100-110`, `tests/avatar-provider.test.ts:153`, `tests/colab-fallback.test.ts:85`); daily window still `resolveHookWindow` 45–60s (`src/layout.ts:132`, `src/index.ts:91`); derived headline/tags/CTA at the adapter (`src/inputs.ts:233-236`, `src/props.ts:90`); Wan fallback preserved for daily (`src/visual-provider.ts:146-170` + `src/inputs.ts:247`, `tests/request-inputs.test.ts:322-336`); mode/provider ladder shared, daily strict schema unchanged (`src/request.ts:131`) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — A standalone brief and the Daily AI adapter use one renderer | MET | test | One render path: `src/index.ts:239-283` (editorial) and `:181-232` (avatar) build props via `src/props.ts` and call `renderReel`; both request kinds covered in `tests/request-inputs.test.ts:112-215` and `tests/video-gen.test.ts:39-118` (daily) / `:155-206` (standalone); the real Chromium render + `ffprobe` proof for the same shell is `tests/render-e2e.test.ts:31-107` and `tests/render-avatar-e2e.test.ts`, `tests/render-wan-e2e.test.ts` (heavy tier, all three pass on this tree) |
| AC1 evidence line — request-inputs.test.ts and video-gen.test.ts check both request types; render-e2e.test.ts checks MP4 outputs and the legacy artifact names | MET | test | `bun test` fast tier: 106 pass / 0 fail across the plugin; heavy tier per file: `render-e2e` pass, `render-avatar-e2e` pass, `render-wan-e2e` pass (Chromium headless shell provisioned in this worktree). Legacy artifact names are asserted in `tests/video-gen.test.ts:100-110`; the heavy suite verifies the MP4 codec/geometry/duration |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T07:18:15.497Z todo → wip (system)
- 2026-11-28T07:30:00.398Z wip → testing (system)
- 2026-11-28T07:30:03.635Z testing → done (system)

