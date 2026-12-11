---
schema_version: 1
name: Write the digital-human pilot runbook, brief templates and render QA checklist
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:22.868Z
updated_at: "2026-12-11T20:05:36.989Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533"]
---

## 0535. Write the digital-human pilot runbook, brief templates and render QA checklist

### Background

The pilot is manual, so correctness depends on a runbook the operator can follow without reading the code: how to prepare inputs, which brief to use for each of the three formats (waveform editorial, PiP, full-screen), how to render, what to check before publishing. The repo has a plugin README but no pilot-specific runbook or brief templates, and the QA list currently lives only in the operator's analysis notes.

### Requirements

- [ ] R1. `plugins/generations/video-gen/docs/pilot-runbook.md` (Chinese, with English keys/commands): input preparation (portrait crop, VoxCPM2 audio length bounds), the render commands, how to read `presenter-timing.jsonl`, the 600 s budget rule and when to stop and escalate.
- [ ] R2. Three brief templates under `plugins/generations/video-gen/examples/pilot/` (editorial waveform, segmented PiP, full-screen avatar) that resolve with `resolveVideoBrief` and are covered by a test so they cannot drift.
- [ ] R3. A render QA checklist in the runbook: lip sync, `AI生成` label first and last frame, safe zones, CTA text per platform, length equals audio, timing within budget, and the manual items (platform AI-label setting, real-name state) marked as operator steps outside the repo.
- [ ] R4. Every command, flag and brief key named in the runbook exists in shipped code (verified by a test or a documented grep in Testing).

### Acceptance Criteria

```gherkin
Scenario: AC1 — A pilot runbook and render QA checklist match the shipped behaviour (req: R1, R2, R3, R4)
  Given the pilot runbook and brief template in the plugin docs
  When an operator follows them for a sample render
  Then the checklist covers lip sync, label, safe zones, CTA, timing and the 600 s budget
  And every command and brief key it names exists in the shipped code
  (observed by the template-resolution test in `plugins/generations/video-gen/tests/brief.test.ts` and the Testing evidence)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Docs live beside the plugin (not `docs/plans/`) because they describe shipped behaviour and must change with it (T3 same-commit rule for surface changes).
- Manual publishing, screenshots, recording a real clip and ledger upkeep stay out of the runbook scope except as clearly marked operator checklist lines.

### Plan

- [ ] Draft the runbook after 0529–0533 land so the commands are real.
- [ ] Add the three templates and the resolution test.
- [ ] Verify every named key/command; `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0529–0533 (best written after them); consumed by 0534.
- Code: `plugins/generations/video-gen/README.md`, `plugins/generations/video-gen/presets/`.

### History
