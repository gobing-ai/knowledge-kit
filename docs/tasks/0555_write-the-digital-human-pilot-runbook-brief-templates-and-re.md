---
schema_version: 1
name: Write the digital-human pilot runbook, brief templates and render QA checklist
status: todo
template: feature-impl
created_at: 2026-12-13T20:04:00.000Z
updated_at: "2026-12-13T20:04:52.517Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 3

dependencies: ["0549", "0550", "0551", "0552", "0553"]
---

## 0555. Write the digital-human pilot runbook, brief templates and render QA checklist

### Background

The pilot is manual, so correctness depends on a runbook the operator can follow without reading the code: how to prepare inputs, which brief to use for each of the three formats (waveform editorial, PiP, full-screen), how to render, what to check before publishing. The repo has a plugin README but no pilot-specific runbook or brief templates, and the QA list currently lives only in the operator's analysis notes.

**Refine corrections (2026-12-13)**

- The checklist and templates are reference inputs for 0554 and must be completed before the live proof, using offline verification during authoring.
- The existing workflow takes runtime_file and an absolute works_root. The per-platform CTA lives in runtime-file selection from 0553. Put examples in stable shipped plugin paths and exercise the actual resolver with local fixture media.

### Requirements

- [ ] R1. `plugins/generations/video-gen/docs/pilot-runbook.md` (Chinese, with English keys/commands): input preparation (operator-provided portrait crop and editorial/PiP or comparison narration lengths), the render commands, how to read `presenter-timing.jsonl`, the 600 s budget rule and when to stop and escalate.
- [ ] R2. Three brief templates under `plugins/generations/video-gen/examples/pilot/` (editorial waveform, segmented PiP, full-screen avatar) that resolve with `resolveVideoBrief` and are covered by a test so they cannot drift.
- [ ] R3. A render QA checklist in the runbook: lip sync, `AI生成` label first and last frame, safe zones, CTA text per platform, length equals audio, timing within budget, and the manual items (platform AI-label setting, real-name state) marked as operator steps outside the repo.
- [ ] R4. Every command, flag and brief key named in the runbook exists in shipped code (verified by a test or a documented grep in Testing).

Out of scope: Running live GPU jobs, publishing, voice generation, and portrait creation.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A pilot runbook and render QA checklist match the shipped behaviour (req: R1; R2; R3; R4)
  Given the three checked-in YAML examples materialized beside local fixture media
  When the existing resolver runs with the matching runtime files
  Then every documented field resolves with the specified mode, timing and disclosure choices
  And the documented workflow flags and QA commands match their installed entry points
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- The checklist and templates are reference inputs for 0554 and must be completed before the live proof, using offline verification during authoring.
- The existing workflow takes runtime_file and an absolute works_root. The per-platform CTA lives in runtime-file selection from 0553. Put examples in stable shipped plugin paths and exercise the actual resolver with local fixture media.

### Design

**What and why.** Add a Chinese walkthrough under `plugins/generations/video-gen/docs/pilot-runbook.md` and three portable YAML examples under `examples/pilot/`: `waveform.yaml`, `segmented-pip.yaml`, and `avatar.yaml`. The test copies the published samples to scratch beside synthetic WAV/still/portrait files and resolves the real YAML with `resolveVideoBrief`. Use 45 s editorial and PiP inputs, PiP windows [0,12) and [33,45), and an 18 s avatar. `salty-pilot`, `clipId`, and visible disclosure exercise 0551–0553. Example media paths refer to operator-created copies rather than checked-in personal data. Require one prepared visual input for editorial and hybrid-pip and a portrait for presenter modes.

**Where and how.** Use `kk-video-generate.yaml` with `brief_file`, `run_dir`, absolute `works_root`, and `runtime_file` selecting `local-ken-burns` for editorial or `musetalk / colab.gpu: T4` for presenters. Create the works directory before submit, use separate output roots per pilot run, and document daemon resume using the installed Spur CLI. Document how to confirm `verification.json`, `video.mp4`, `presenter-timing.jsonl`, and the frozen bundle. Explain current default fixed bound, lower operator cap and estimate-driven refusal. Document channel AI-disclosure controls and account checks as manual operator actions. No account action, device capture, voice cloning, or live Colab run in this task.

**Handoff.** 0549–0553 supply schema/renderer behavior. 0554 uses this runbook and checklist verbatim for the live proof. A failed local template check prevents the doc claim from shipping.

### Plan

- [ ] 1. Validate the final contracts from 0549–0553 and freeze three sample shapes (R1, R2).
- [ ] 2. Add an offline fixture test loading the tracked YAML through the actual resolver and validating representative style/platform values (R2, R4).
- [ ] 3. Write the Chinese runbook, local QA steps, verification artifacts and manual channel items; cross-check each command against the CLI/workflow (R1, R3, R4).
- [ ] 4. Run the template test and full gate. Hand the checked runbook to 0554.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0549–0553 (best written after them); consumed by 0554.
- Code: `plugins/generations/video-gen/README.md`, `plugins/generations/video-gen/presets/`.

### History

- 2026-12-13T19:53:22.041Z backlog → todo (system)

