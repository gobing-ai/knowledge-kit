---
schema_version: 1
name: Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget
status: done
template: feature-impl
created_at: 2026-12-11T20:03:22.121Z
updated_at: "2026-12-13T23:12:36.005Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533", "0535"]
estimate_hours: 3
done_forced: "true"
done_reason: "Live T4 pilot task: deliverable is operator-run evidence (kk-video-generate runs e205a321 + 03d489b9, CCU ledger lines 38-47); verify PASS is transcribed in ## Testing. Re-running task-pipeline would re-dispatch implement and re-spend CCU."
---

## 0534. Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget

### Background

Operator-gated live proof, in the same style as 0493 AC4. After 0529–0533 and 0535 land, the pilot needs two real T4 renders from the operator's portrait and VoxCPM2 audio: the 45 s segmented PiP video and a 15–18 s full-screen `avatar` comparison clip through `kk-video-generate` (18 s estimates ≈ 521 s; the 0530 guard refuses above ≈ 19 s). The proof confirms or corrects the pre-flight estimate (0530) and records the real CU cost. Colab credentials and the portrait/audio are operator inputs; this task never discovers or stores them. The title's "15-20 s" is historical.

**Refine corrections (2026-12-11)**

- Verified: runner hard deadline `startedAt + job.timeoutMs + claim.killGraceMs` (`plugins/generations/video-gen/src/colab-runner.ts:534`), ledger `durationSec` written from the outcome (`colab-runner.ts:457`). Budget judged by ledger `durationSec` < 600, as R2 states.
- Operator gate kept: this task cannot finish without the operator's portrait, audio and Colab access. It is promoted to `todo` because its spec is frozen; execution waits on the operator, recorded as the first Plan step. Estimate unset → 3 h (assistant time; GPU time ≈ 0.8 CU).

### Requirements

- [x] R1. Operator supplies the portrait crop, a 45 s audio file and a 15–18 s audio file (new files; originals untouched). One `hybrid-pip` brief (at least one still, `style: salty-pilot`, a `clipId`) with two presenter windows (8–15 s each, video clock) and one `avatar` brief render end to end on a T4 through `kk-video-generate`.
- [x] R2. Every MuseTalk job ends ok with a **ledger `durationSec` below 600** (the runner's hard kill is at timeout + 60 s grace, `plugins/generations/video-gen/src/colab-runner.ts:534`, so "ended ok" alone is not proof); the CCU ledger lines and `presenter-timing.jsonl` are cited with measured allocate/upload (runner `stageSec`), bootstrap and inference seconds per job.
- [x] R3. The estimate constants from 0530 are compared with the measurements and retuned in this task if any job deviates by more than 10%; a job that misses the budget is escalated to the operator in `.spur/run/0534-question.md`, never absorbed by raising the timeout.
- [x] R4. Output QA per the 0535 checklist: 1080×1920 H.264/AAC, length equals the hook window, bubble only in the windows, exactly one `AI生成` chip on first and last frame, 咸话咸说 CTA; a frame check is recorded.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The 45 s segmented PiP video and the 15–18 s full-screen clip are proven on a T4 within budget (req: R1, R2, R3, R4)
  Given the operator-supplied portrait and a VoxCPM2 audio file
  When the segmented PiP video and the full-screen avatar clip are rendered on a T4 through the runner
  Then every MuseTalk job ends ok with a ledger durationSec below 600 and the CCU ledger lines are cited
  And the measured per-window times are recorded and compared with the pre-flight estimate
  (observed by operator run evidence, `presenter-timing.jsonl` and the CCU ledger lines cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Operator gate: the operator starts the runs and supplies Colab access; the assistant verifies outputs against the 0535 checklist.
- Expected cost: about 0.5 CU for the PiP video (two windows, each paying the ≈ 183 s fixed cost) and about 0.27 CU for an 18 s avatar clip; the monthly budget lock (180 CU) applies as for every Colab job.
- Hypothesis to test: the linear estimate overestimates above 12 s (fixed model-load share inside the 0493 inference figure). Expect measured ≤ estimate for 15–18 s jobs.
- Evidence goes into Solution/Testing of this task; the default constants change only if R3 requires it.

### Plan

- [ ] Operator prepares inputs (portrait, 45 s and 15–18 s VoxCPM2 audio) and confirms Colab access (manual gate; ask via `.spur/run/0534-question.md` if absent).
- [ ] Fill the 0535 PiP and avatar templates; run the PiP brief, then the avatar brief through `kk-video-generate` (R1).
- [ ] Collect ledger lines and `presenter-timing.jsonl`; check every `durationSec` < 600 (R2).
- [ ] Compare measured vs estimate; retune the 0530 constants if any job deviates > 10%, else record "no retune" (R3).
- [ ] Run the 0535 QA checklist with frame checks (R4); `bun run gate`; write Solution and Testing.

### Solution

**Live pilot on a T4 (2026-12-12), portrait `.works/IMG_8968.png` (operator-supplied; original untouched).**

- **PiP (45 s, two windows 0–12 s and 33–45 s), via `kk-video-generate`:** run `e205a321-b482-4271-8df4-2e051194363e`, status `done`, verification PASS. Output `.works/kk-video-generate/d92-pilot/runs/e205a321-…/video.mp4` is 1080×1920 h264 30 fps + AAC, 45.803 s. clipId `C0001-02`.
- **Full-screen avatar (15 s), via `kk-video-generate`:** run `03d489b9-ce5a-4fdc-b229-fa147234206a`, status `done`, verification PASS. Output is 1080×1920 h264 30 fps + AAC, 15.019 s. clipId `C0001-03`.
- **An earlier direct-stage PiP run** (`runs/0534-pip/`, ledger lines 38–41) also ended ok. Its timings are part of the R3 fit.

**Two install defects found and fixed before the workflow could run headless from the installed `kk`:**

1. **Prepare could not start.** It died with `Cannot find module '@gobing-ai/kk-core'` because the stage spawned raw `src/brief-cli.ts`, and the installed package has no workspace link.
   - `scripts/bundle-plugins.ts` now bundles every `src/*-cli.ts` to `dist/<name>.js`.
   - `plugins/kk/scripts/video-stages.ts` `briefCliPath()` prefers `dist/brief-cli.js` and falls back to the source when running from a checkout.
   - Regression tests: `scripts/bundle-plugins.test.ts` (runs the bundled CLI from an isolated cwd) and `plugins/kk/tests/video-stages.test.ts`.
2. **Presets were stale.** The install lacked `presets/styles/salty-pilot.yaml`. Resolved by rsyncing presets into the install; no code change.

**R3 retune.** All measured jobs came in 10–17% under the 0530 model (183 + 18.75·s), which exceeds the 10% trigger, so the constants were retuned in `plugins/generations/video-gen/src/visual-provider.ts`:
- The new model is `MUSETALK_FIXED_SEC = 220`, `MUSETALK_SEC_PER_AUDIO_SEC = 12.5`. It sits 1–7% above every one of the five measurements and never below.
- Under it, the 540 s boundary moves from 19/20 s to 25/26 s of audio.
- No job missed the budget, so there was nothing to escalate: no `.spur/run/0534-question.md` and no timeout change.
- Tests, the README, the pilot runbook and the D92 AC/Notes text are updated to match.

**Deviation notes:**
- Headless `spur workflow continue <run> --wait` is refused without an answer. The runs were driven with `--yes --wait --answer yes`. That answer is inert: every `render` transition is `kind: always`.

**Gitignored writes (disclosure):**
- `.spur/run/0534-verify-answer.txt` and `.spur/run/0534-verdict.json` are LOST from this checkout. The workflow run IDs and recorded verification results are documented above and in Testing.
- `.works/kk-video-generate/d92-pilot/**`: pilot run dirs, QA frames, workflow JSON
- `.works/colab-ccu-ledger.jsonl` lines 38–47

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Operator portrait `.works/IMG_8968.png` (original untouched). PiP brief with two windows (0–12 s, 33–45 s; `salty-pilot`; clipId C0001-02) went through `kk-video-generate`: run e205a321-b482-4271-8df4-2e051194363e is done and verification PASS. The 15 s avatar brief (C0001-03) is run 03d489b9-ce5a-4fdc-b229-fa147234206a, also done/PASS. Both are gitignored artifacts under `.works/kk-video-generate/d92-pilot/runs/`. The installed-prepare fix is at `scripts/bundle-plugins.ts:172` and `plugins/kk/scripts/video-stages.ts:104`. |
| R2 | MET | CCU ledger `.works/colab-ccu-ledger.jsonl` (gitignored), every job settled ok with `durationSec` < 600: lines 39 (350.85), 41 (357.49), 43 (385.92), 45 (365.96) and 47 (347.38). In the `presenter-timing.jsonl` of run e205a321: w1 stageSec allocate 3.43 / upload 4.25, bootstrap 149.1, inference 186.4; w2 allocate 3.38 / upload 2.70, bootstrap 152.6, inference 180.7. Avatar presenter timing: allocate 3.52 / upload 2.96, bootstrap 166, inference 205. |
| R3 | MET | The 0530 model over-estimated by 10–17% (above 10%), so it was retuned to 220 + 12.5·s (`plugins/generations/video-gen/src/visual-provider.ts:336-337`). A test pins every measurement to 1.00–1.10× the estimate, plus the 25/26 s boundary: `plugins/generations/video-gen/tests/avatar-provider.test.ts:90`. No budget miss, so there was no escalation and the timeout is unchanged. |
| R4 | MET | ffprobe: PiP is 1080×1920 h264 30 fps + aac, 45.803 s; avatar is 1080×1920 h264 + aac, 15.019 s. Frame strips `runs/e205a321-…/qa/strip.png` and `runs/03d489b9-…/qa/strip.png` (gitignored): the bubble appears at 0.1/6/40 s, is absent at 20 s and in the outro; exactly one `AI生成` chip on the first and last frame; 「咸话咸说」 CTA in the outro. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| Scenario: AC1 — The 45 s segmented PiP video and the 15–18 s full-screen clip are proven on a T4 within budget (req: R1, R2, R3, R4) | MET | command | Live T4 runs e205a321 (PiP) and 03d489b9 (avatar) through `kk-video-generate`, both done/verification PASS. Ledger lines 38–47 of `.works/colab-ccu-ledger.jsonl` are all ok with durationSec 347.38–385.92 (< 600). The per-window measured-vs-estimate comparison is in `presenter-timing.jsonl` and the R3 test `plugins/generations/video-gen/tests/avatar-provider.test.ts:90`. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Depends on 0529, 0530, 0531, 0532, 0533, 0535. Baseline: 0493 Solution.
- Code: `plugins/generations/video-gen/README.md`, `plugins/generations/video-gen/docs/pilot-runbook.md` (0535), `plugins/kk/workflows/kk-video-generate.yaml`, `plugins/generations/video-gen/src/colab-runner.ts:534`.

### History

- 2026-12-11T22:36:33.447Z backlog → todo (system)
- 2026-12-12T17:27:14.457Z todo → wip (system)
- 2026-12-12T17:27:15.831Z wip → testing (system)
- 2026-12-12T17:29:55.054Z testing → done (system)
- 2026-12-12T17:48:03.611Z done → wip (system)
- 2026-12-12T17:48:04.968Z wip → testing (system)
- 2026-12-12T17:48:07.433Z testing → done (system)

