---
schema_version: 1
name: Resolve video YAML briefs and portable format and style presets
status: todo
template: feature-impl
created_at: 2026-11-28T06:50:25.383Z
updated_at: "2026-11-28T06:56:32.129Z"
feature_id: D91
priority: P2
estimate_hours: 4

dependencies: ["0454"]
---

## 0455. Resolve video YAML briefs and portable format and style presets

### Background

The plugin request parser validates mode/provider compatibility and the portrait requirement, and music-gen uses Bun YAML with a strict preset contract. See `plugins/generations/video-gen/src/request.ts:69`, `plugins/generations/music-gen/src/presets.ts:442`, and `plugins/generations/music-gen/README.md:102`. Covers D91 R2–R3.

**Refine corrections (2026-11-27)**

- The brief and runtime loader had no agreed entry or precedence for operator settings. This revision fixes the file names, YAML fields, validation boundary and the handoff to workflow preparation.

### Requirements

- [ ] R1. Resolve strict brief, format/style and runtime YAML with stable precedence and brief-relative media paths.
- [ ] R2. Reject missing or unreadable media, unknown keys or presets, and invalid provider/mode combinations before rendering or GPU allocation.

### Acceptance Criteria

- [ ] AC1 — Video presets resolve deterministically from portable YAML (req: R1)
- [ ] AC2 — Invalid briefs stop before renderer or GPU allocation (req: R2)

- [ ] AC1 — evidence. tests/brief.test.ts observes merged fields, canonical media paths and the request envelope.
- [ ] AC2 — evidence. tests/brief.test.ts verifies preflight errors; 0457's workflow rehearsal verifies a failed prepare action prevents both downstream actions.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:50:58.766Z

Brief override wins over style, format and built-in presentation defaults. Provider and runtime options are configured separately.

#### Q&A entry — 2026-11-28T06:56:32.129Z

Use editorial and neutral when format and style are omitted. Keep runtime settings in the video config or optional runtime_file. A GPU provider requires a configured GPU class.

### Design

Consume 0454's `ExplicitVideoRequestSchema` and common mode/provider validation. Add `plugins/generations/video-gen/src/brief.ts` with `resolveVideoBrief`, shipped `presets/formats/{editorial,avatar,hybrid-pip}.yaml`, and `presets/styles/{neutral,daily-ai}.yaml`. Define `brief.yaml` keys as `title`, `audio`, `images`, `format`, `style`, plus optional `description`, `portrait`, `clip` and `presentation`. Use the existing `FileSystem` seam for reads and `Bun.YAML.parse` for decoding. Use `clip: {startSec, endSec}` and the 0454 presentation fields. Default omitted format/style to `editorial`/`neutral`, and format durations to 60 seconds subject to the source length. A still is required for editorial and PiP. An avatar can use an empty still list with a readable portrait. Resolve media paths against the brief file, validate local readable nonempty files, and reuse the plugin audio probe when checking explicit clip bounds.

Resolve presentation as brief → style → format → built-ins. Resolve an optional explicit `runtime_file` over operator `video` config in `KK_CONFIG` and safe defaults. Runtime fields are `provider`, `allowEditorialFallback` and `colab: {gpu, timeoutMs, maxMonthlyCcu, cacheDir}`. Require a named GPU provider for avatar/PiP and a valid GPU class when a GPU provider is selected. Provider settings, credentials and arbitrary preset paths are outside portable preset schemas. The managed works root belongs to 0456.

Expose `resolveVideoBrief` to 0457 as the owner of the start-stage request preparation. Return a single `Doc[]` request for the executor. Document the YAML and shipped names in the video README. Workflow orchestration, renderer behavior and H3 changes belong to 0457, 0454 and 0459 respectively.

### Plan

- [ ] Add a real audio/still fixture and malformed YAML, missing asset, unknown-key, traversal-like preset name and provider mismatch cases.
- [ ] Implement strict preset lookup and the normalized coalescing rules; pass the merged request through 0454's parser.
- [ ] Use tests/brief.test.ts to verify request serialization and ensure bad input never reaches an expensive collaborator; pass the fixture to the standalone flow test in 0457.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
