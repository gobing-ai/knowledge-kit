---
schema_version: 1
name: Write the digital-human pilot runbook, brief templates and render QA checklist
status: done
template: feature-impl
created_at: 2026-12-11T20:03:22.868Z
updated_at: "2026-12-12T03:51:47.293Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533"]
estimate_hours: 2
done_forced: "false"
done_reason: unforced close
---

## 0535. Write the digital-human pilot runbook, brief templates and render QA checklist

### Background

The pilot is manual, so correctness depends on a runbook the operator can follow without reading the code: how to prepare inputs, which brief to use for each of the three formats (waveform editorial, PiP, full-screen), how to render, what to check before publishing. The repo has a plugin README but no pilot-specific runbook or brief templates, and the QA list currently lives only in the operator's analysis notes.

**Refine corrections (2026-12-11)**

- Verified: neither `plugins/generations/video-gen/docs/` nor `examples/` exists today; both are created here. `scripts/bundle-plugins.ts` `EXCLUDE` does not prune them, so they ship with the package.
- Template test made exact: brief templates name audio / portrait / still files the repo does not hold, so the test resolves each template through `resolveVideoBrief` with the test-fixture fs and runtime (`plugins/generations/video-gen/tests/fixtures.ts`), substituting fixture asset paths; it asserts format, style `salty-pilot`, `clipId`, windows and sources.

### Requirements

- [x] R1. `plugins/generations/video-gen/docs/pilot-runbook.md` (Chinese, with English keys/commands): input preparation (portrait crop; VoxCPM2 audio length bounds — 45 s for PiP, 15–18 s for full-screen, windows 8–15 s on the video clock), the render commands, how to read `presenter-timing.jsonl`, the 600 s budget rule (ledger `durationSec` < 600) and when to stop and escalate.
- [x] R2. Three brief templates under `plugins/generations/video-gen/examples/pilot/` (editorial waveform, segmented PiP, full-screen avatar), all using `style: salty-pilot` and a sample `clipId`, the PiP one with at least one still; each resolves with `resolveVideoBrief` and is covered by a test so it cannot drift.
- [x] R3. A render QA checklist in the runbook: lip sync, exactly one `AI生成` label on first and last frame, safe zones, the 咸话咸说 CTA, length equals the hook window, timing within budget, and the manual items (per-platform post caption wording, platform AI-label setting, real-name state) marked as operator steps outside the repo.
- [x] R4. Every command, flag and brief key named in the runbook exists in shipped code (verified by a test or a documented grep in Testing).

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

**Change map (0535, video-gen plugin).** Operator-facing docs beside the behaviour they describe; no production code change.

- `plugins/generations/video-gen/docs/pilot-runbook.md` — Chinese runbook with the English keys and commands: the three formats, input preparation (VoxCPM2 audio bounds 45 s / 15–18 s, portrait crop, stills, per-platform copy kept out of the brief), a brief example with the rules that fail preflight (ordered non-overlapping windows on the video clock, `clipId` shape, `clip` for the full-screen clip, GPU in the runtime), the two render paths (`kk stage run video-prepare` → `kk executor run video-gen` → `kk stage run video-verify`, or one `spur workflow run kk-video-generate.yaml --vars …`), how to read `presenter-timing.jsonl` field by field, the 600 s budget rule (540 s refusal line) with four explicit escalation triggers, the pre-publish QA checklist split into machine-checkable and operator-only, and a refusal→action table.
- `plugins/generations/video-gen/examples/pilot/{editorial,hybrid-pip,avatar}.brief.yaml` — three templates, all `style: salty-pilot` with a sample `clipId`; PiP carries one still and windows 0–12/33–45; avatar carries `clip: {0, 18}` so its single MuseTalk job stays inside the budget; editorial inherits the always-on chip from the style.
- `plugins/generations/video-gen/README.md` — points at the runbook and templates from the brief section.

**Tests (R2/AC1).** `plugins/generations/video-gen/tests/brief.test.ts` — `pilot brief templates (0535 R2)` resolves each shipped template through the real `resolveVideoBrief` against the fixture media (so a renamed key, a dropped `style`, or a window past the reel fails the suite): asserts `style: salty-pilot`, a `C\d{4}-\d{2}` clip id, the show CTA + brand chip, the PiP window list and its still, and that the avatar `clip` is ≤ 18 s.

**R4 evidence (no test can grep prose, so the check is recorded here).** Every brief key named in the runbook (`presenterWindows`, `clipId`, `style`, `format`, `portrait`, `images`, `clip`, `audio`, `aiLabel`, `durationTargetSec`, `captionStyle`, `brandLabel`, `cta`) resolves in `src/brief.ts` / `src/request.ts`; every command (`kk stage run video-prepare`, `kk stage run video-verify`, `kk executor run video-gen`, `spur workflow run kk-video-generate.yaml`) exists in `docs/04_DESIGN.md:852,867` and `plugins/kk/workflows/kk-video-generate.yaml`; the workflow vars it names (`brief_file`, `run_dir`, `runtime_file`, `works_root`) are declared in that workflow. Recorded from a grep run during this task.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/docs/pilot-runbook.md` §1 input bounds (45 s PiP, 15–18 s full screen, windows 8–15 s on the video clock, portrait crop, stills, per-platform copy kept out of the brief), §2 brief rules, §3 both render paths (`kk stage run video-prepare` / `kk executor run video-gen` / `kk stage run video-verify`, and `spur workflow run kk-video-generate.yaml` with `brief_file`/`run_dir`/`runtime_file`/`works_root`), §4 field-by-field `presenter-timing.jsonl` guide with the 600 s rule (540 s refusal) and four escalation triggers. |
| R2 | MET | `plugins/generations/video-gen/examples/pilot/{editorial,hybrid-pip,avatar}.brief.yaml` — all `style: salty-pilot` + a `clipId`; PiP has a still and windows 0–12/33–45; avatar carries `clip: {0,18}`. Observed: `plugins/generations/video-gen/tests/brief.test.ts` — `pilot brief templates (0535 R2)` resolves each template through the real resolver against fixture media and asserts format, style, clip id, CTA/brand chip, the window list, the still requirement and the ≤18 s avatar clip. |
| R3 | MET | `plugins/generations/video-gen/docs/pilot-runbook.md` §5 — machine-checkable list (duration vs hook window, 1080×1920 H.264/AAC, exactly one `AI生成` on first and last frame, bubble only inside the windows, safe zones, 咸话咸说 CTA, lip sync, per-job `totalSec` < 600) and a separately marked operator-only list (per-platform copy, platform AI-label switch, portrait consent/real-name state, ledger upkeep). |
| R4 | MET | Recorded grep in the task's Solution: all 13 brief keys named in the runbook resolve in `src/brief.ts` / `src/request.ts`; all four commands exist in `docs/04_DESIGN.md:852,867` and `plugins/kk/workflows/kk-video-generate.yaml`; the four workflow vars are declared in that workflow. No prose-only claim entered the runbook without that check. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/brief.test.ts` (three templates resolve through the shipped resolver, so every key they use is a real key) + the recorded key/command grep in the task's Solution (R4) + `plugins/generations/video-gen/docs/pilot-runbook.md` §5 checklist covering lip sync, label, safe zones, CTA, timing and the 600 s budget |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Depends on 0529–0533 (best written after them); consumed by 0534.
- Code: `plugins/generations/video-gen/README.md`, `plugins/generations/video-gen/presets/`.

### History

- 2026-12-11T22:36:32.160Z backlog → todo (system)
- 2026-12-12T03:50:56.783Z todo → wip (system)
- 2026-12-12T03:51:45.229Z wip → testing (system)
- 2026-12-12T03:51:47.285Z testing → done (system)

