---
schema_version: 1
name: Render editorial image cuts at narration cues
status: done
template: feature-impl
created_at: 2026-12-13T19:24:25.518Z
updated_at: "2026-12-13T23:11:22.579Z"
feature_id: D911
estimate_hours: 1

done_forced: "false"
done_reason: unforced close
---

## 0537. Render editorial image cuts at narration cues

### Background

Implement all three D911 scenarios on the existing generator; keep the evaluation and operating instructions with the reusable video design.

### Requirements

- [x] R1. Resolve one unique phrase per later image against the current narration and use the resulting frames for cuts.
- [x] R2. Reject invalid, repeated, missing, or unordered cues and unsupported providers before Remotion; preserve existing scheduling without cues.
- [x] R3. Document the example and verify the output through the existing video artifacts.

### Acceptance Criteria

- [x] AC1 — Narration retakes reposition editorial cuts (req: R1)
- [x] AC2 — Unsafe or ambiguous cues fail before rendering (req: R2)
- [x] AC3 — Operators can reproduce and review a verified short (req: R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

**Decisions**

Use additive `imageCues` on the explicit brief and request. Keep the existing still/clip choice and pass optional cut frames into the editorial composition. See `docs/design/reusable-video-generation.md`.

**Dependencies**

Existing word timestamps, the local provider, and the pinned Remotion composition.

**Premises**

`plugins/generations/video-gen/src/index.ts:141` transcribes the selected audio window. `plugins/generations/video-gen/src/remotion/EditorialReel.tsx:24` currently computes equal durations. `plugins/kk/workflows/kk-video-generate.yaml:102` verifies output before bundle freeze.

### Plan

- [ ] Write the fixture covering correct visual cut and retime, plus failure cases.
- [ ] Carry optional cue data through brief and request; validate and resolve once before rendering.
- [ ] Document the end-to-end example and run focused and project gates.

### Solution

Added optional imageCues to the local editorial brief and validated request. The generator resolves unique spoken phrases against the selected narration and supplies ordered frame boundaries to the existing editorial composition. Legacy briefs omit these boundaries. Reused the standalone render, probe, and publish-bundle contract and documented the input and review steps.

- plugins/generations/video-gen/src/brief.ts:69
- plugins/generations/video-gen/src/layout.ts:59
- plugins/generations/video-gen/src/remotion/EditorialReel.tsx:36
- plugins/generations/video-gen/README.md:155

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/src/layout.ts:59` and `plugins/generations/video-gen/src/remotion/EditorialReel.tsx:36`. Managed Remotion render and FFmpeg cut-frame comparison passed. |
| R2 | MET | `plugins/generations/video-gen/tests/image-cues.test.ts:20` and `plugins/generations/video-gen/src/request.ts:227`. The missing-cue executor fixture produced no deliverable. |
| R3 | MET | `plugins/generations/video-gen/README.md:153` and `docs/plans/2026-12-13-narration-led-ai-video-evaluation.md:1`. Standalone workflow reached done with video verification and bundle freeze. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Narration retakes reposition editorial cuts | MET | test | `plugins/generations/video-gen/tests/image-cues.test.ts:14` and real Remotion/FFmpeg cut-frame comparison. |
| AC2 — Unsafe or ambiguous cues fail before rendering | MET | test | `plugins/generations/video-gen/tests/image-cues.test.ts:20` and missing-cue executor run. |
| AC3 — Operators can reproduce and review a verified short | MET | command | Managed Spur workflow reached done. Example in `plugins/generations/video-gen/README.md:153`. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

The explicit request validates cue count and limits this feature to the local editorial still-image provider. Matching requires one occurrence in the sliced narration and strictly increasing frames. The no-cue branch retains the existing equal-time schedule. Remotion receives only frame indexes and staged assets. The managed workflow produced a verified MP4 and froze the existing video bundle. Adjacent decoded frames show the cut move from 71 to 116 after a 1.5-second audio delay. A missing cue exited nonzero with an actionable message and produced neither MP4 nor Content. Exact timing depends on recognized word onsets.

- Project gate: `bun run gate` passed, including 7140 tests, build, typecheck, lint, and both rule presets.
- Managed workflow run: `1d8527e2-35f9-41d1-9a81-e09782c2843d` reached done.
- Findings: no open P1–P3 findings for this scoped change. A duplicate WBS blocked planning roster refresh during this run. The merged corpus identifies the G61 WeChat cover issue as 0548 and the D92 presenter-window task as 0529.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/generations/video-gen/src/layout.ts:59` and `plugins/generations/video-gen/src/remotion/EditorialReel.tsx:36`. Managed Remotion render and FFmpeg cut-frame comparison passed. |
| R2 | MET | `plugins/generations/video-gen/tests/image-cues.test.ts:20` and `plugins/generations/video-gen/src/request.ts:227`. The missing-cue executor fixture produced no deliverable. |
| R3 | MET | `plugins/generations/video-gen/README.md:153` and `docs/plans/2026-12-13-narration-led-ai-video-evaluation.md:1`. Standalone workflow reached done with video verification and bundle freeze. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — Narration retakes reposition editorial cuts | MET | test+command | `plugins/generations/video-gen/tests/image-cues.test.ts:14` and real Remotion/FFmpeg cut-frame comparison. |
| AC2 — Unsafe or ambiguous cues fail before rendering | MET | test+command | `plugins/generations/video-gen/tests/image-cues.test.ts:20` and missing-cue executor run. |
| AC3 — Operators can reproduce and review a verified short | MET | command+static-ref | Managed Spur workflow reached done. Example in `plugins/generations/video-gen/README.md:153`. |

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-13T19:24:34.988Z backlog → todo (system)
- 2026-12-13T19:27:16.162Z todo → wip (system)
- 2026-12-13T19:30:09.956Z wip → testing (system)
- 2026-12-13T19:30:11.335Z testing → done (system)

