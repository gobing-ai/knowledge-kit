---
schema_version: 1
name: Write the digital-human pilot runbook, brief templates and render QA checklist
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:22.868Z
updated_at: "2026-12-11T22:36:32.160Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533"]
estimate_hours: 2
---

## 0535. Write the digital-human pilot runbook, brief templates and render QA checklist

### Background

The pilot is manual, so correctness depends on a runbook the operator can follow without reading the code: how to prepare inputs, which brief to use for each of the three formats (waveform editorial, PiP, full-screen), how to render, what to check before publishing. The repo has a plugin README but no pilot-specific runbook or brief templates, and the QA list currently lives only in the operator's analysis notes.

**Refine corrections (2026-12-11)**

- Verified: neither `plugins/generations/video-gen/docs/` nor `examples/` exists today; both are created here. `scripts/bundle-plugins.ts` `EXCLUDE` does not prune them, so they ship with the package.
- Template test made exact: brief templates name audio / portrait / still files the repo does not hold, so the test resolves each template through `resolveVideoBrief` with the test-fixture fs and runtime (`plugins/generations/video-gen/tests/fixtures.ts`), substituting fixture asset paths; it asserts format, style `salty-pilot`, `clipId`, windows and sources.

### Requirements

- [ ] R1. `plugins/generations/video-gen/docs/pilot-runbook.md` (Chinese, with English keys/commands): input preparation (portrait crop; VoxCPM2 audio length bounds — 45 s for PiP, 15–18 s for full-screen, windows 8–15 s on the video clock), the render commands, how to read `presenter-timing.jsonl`, the 600 s budget rule (ledger `durationSec` < 600) and when to stop and escalate.
- [ ] R2. Three brief templates under `plugins/generations/video-gen/examples/pilot/` (editorial waveform, segmented PiP, full-screen avatar), all using `style: salty-pilot` and a sample `clipId`, the PiP one with at least one still; each resolves with `resolveVideoBrief` and is covered by a test so it cannot drift.
- [ ] R3. A render QA checklist in the runbook: lip sync, exactly one `AI生成` label on first and last frame, safe zones, the 咸话咸说 CTA, length equals the hook window, timing within budget, and the manual items (per-platform post caption wording, platform AI-label setting, real-name state) marked as operator steps outside the repo.
- [ ] R4. Every command, flag and brief key named in the runbook exists in shipped code (verified by a test or a documented grep in Testing).

### Acceptance Criteria

```gherkin
Scenario: AC1 — A pilot runbook and render QA checklist match the shipped behaviour (req: R1, R2, R3, R4)
  Given the pilot runbook and brief templates in the plugin docs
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
- Frozen paths: `plugins/generations/video-gen/docs/pilot-runbook.md`; `plugins/generations/video-gen/examples/pilot/{editorial,hybrid-pip,avatar}.brief.yaml`; test cases appended to `plugins/generations/video-gen/tests/brief.test.ts`.
- Templates: all `style: salty-pilot`, `clipId: C0000-01`-style sample ids; PiP: `format: hybrid-pip`, at least one still, `presenterWindows` 0–12 and 33–45; avatar: `format: avatar`, a `clip` of ≤ 18 s; editorial: `format: editorial` with `aiLabel` forced by the style.
- **Anti-patterns:** no command or key that is not shipped; no per-platform CTA in templates (wording belongs in post captions); manual publishing, screenshots, recording a real clip and ledger upkeep appear only as marked operator checklist lines.
- Dependencies: written after 0529–0533 land so every key exists; 0534 consumes the templates and checklist.

### Plan

- [ ] Add the three templates and failing resolution tests against the fixture fs (R2).
- [ ] Write the runbook with input bounds, render commands, timing-file guide and the budget/escalation rule (R1).
- [ ] Add the QA checklist with operator-only lines marked (R3).
- [ ] Grep every named command/flag/key against `src/` and record the result in Testing (R4); `bun run gate`.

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

- 2026-12-11T22:36:32.160Z backlog → todo (system)

