---
schema_version: 1
name: Normalize video inputs and preserve Daily AI compatibility
status: todo
template: feature-impl
created_at: 2026-11-28T06:50:25.364Z
updated_at: "2026-11-28T06:56:30.767Z"
feature_id: D91
priority: P2
estimate_hours: 4

---

## 0454. Normalize video inputs and preserve Daily AI compatibility

### Background

The generator resolves Daily AI artifacts before probing or rendering, derives the default teaser window, and constructs date-based output paths in one entry point. The Daily AI stage wraps its metadata in `Doc[]` and the news workflow consumes its current artifact names. See `plugins/generations/video-gen/src/index.ts:124`, `plugins/generations/video-gen/src/layout.ts:116`, `plugins/kk/scripts/daily-stages.ts:3267`, and `plugins/kk/workflows/kk-news-generate.yaml:525`. Covers D91 R1.

**Refine corrections (2026-11-27)**

- The original spec left the explicit metadata and file layout implicit. The new request discriminator and explicit output paths below separate a standalone render from the legacy date-based contract.
- The existing hook validator enforces daily teaser bounds. Standalone clip resolution uses the probed source duration with its own rules, while daily calls continue through `resolveHookWindow`.

### Requirements

- [ ] R1. Accept strict explicit request metadata and normalize it and the legacy daily request into one internal render input.
- [ ] R2. Preserve legacy metadata, artifact paths, daily clip semantics, CTA, defaults and fallbacks across all existing mode/provider combinations.

### Acceptance Criteria

- [ ] AC1 — A standalone brief and the Daily AI adapter use one renderer (req: R1; R2)

- [ ] AC1 — evidence. request-inputs.test.ts and video-gen.test.ts check both request types; render-e2e.test.ts checks MP4 outputs and the legacy artifact names.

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
