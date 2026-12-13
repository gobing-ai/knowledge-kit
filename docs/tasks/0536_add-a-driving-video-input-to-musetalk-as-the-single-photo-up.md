---
schema_version: 1
name: Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:23.668Z
updated_at: "2026-12-13T08:07:37.296Z"
feature_id: D93

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0534"]
estimate_hours: 4
---

## 0536. Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)

### Background

Deferred upgrade, **not scheduled**. The single-photo MuseTalk host may read as fake. The operator decided to start with the photo and move to a short real driving video only if viewers say so. Trigger (operator decision 2026-12-11): 10% or more of the pilot's comments call the host fake or AI-flavoured, as counted in the pilot ledger; until the trigger fires this task stays in `backlog` and must not be refined into code. The operator will record the driving video himself.

**Refine corrections (2026-12-12, `--depth ready` audit).** Claims checked against the tree; nothing was promoted — the task's own operator decision holds (see the last row).

- **The deferral is intact, so `--depth ready` did not promote this task.** The trigger is comment evidence on a *published* pilot episode. Task 0534 (done) delivered T4 renders — `kk-video-generate` runs `e205a321` + `03d489b9`, CCU ledger lines 38–47, `durationSec` 347–386 s — and its Testing records clips, not a published episode. No published episode means no comments, so the trigger cannot have fired. Status stays `backlog`.
- **The blocker is the trigger, not the dependency.** `dependencies: ["0534"]` is satisfied (0534 `done`); `dependencies` needs no change, but the References line said "Parent feature: D92" — verified reality: frontmatter and `docs/features/D93_*.md` both put this upgrade under **D93** (D92 is the pilot itself, `active`). References corrected.
- **"The operator's pilot ledger" is outside the repo, and no file here will ever hold it.** No comment ledger exists in the tree (`.works/colab-ccu-ledger.jsonl` is the GPU/CCU ledger — a different artifact), and `docs/features/D93_*.md` already words it as *the operator's* ledger. Recorded as R3 so the next session does not go hunting for a missing file.
- **The request seam the upgrade must open was verified, and it is narrower than "accept a video":** `plugins/generations/video-gen/src/request.ts:186-201` (`resolveModeProvider`) refuses any `hostPortraitPath` whose extension is not in `PORTRAIT_EXTENSIONS`, pre-spawn; `VideoGenRequestSchema.imagePaths` (`:117`) is the sibling shape. Design names both.
- **Upstream hook corroborated locally, cost still unmeasured.** `plugins/generations/video-gen/python/colab_musetalk.py:197` takes `--portrait` (required image) and passes it to MuseTalk's own API as **`"video_path": str(portrait)`** (`:219`) — so MuseTalk's entry point is already video-shaped and a driving video is a real input, not a rewrite. What is *not* known, and must not be invented here, is the video-driven mode's VRAM/time on a T4 against the 600 s budget (0534's numbers are photo-driven).
- **Not already fixed, not owned elsewhere.** `grep -rn "drivingVideo|driving video"` over `plugins/generations/video-gen` returns nothing; no `wip` task touches `video-gen`; 0530/0531 are `done`, so the guard (`estimateMusetalkJobSec`) and the timing record this task must reuse already exist.
- **Scope unchanged:** one input, one provider path, the photo path stays the default. No requirement was dropped, so the estimate stands at 4 h and priority at P2.
- **Second pass (2026-12-13) — status contradiction reconciled:** Background's "stays in `backlog` and must not be refined into code" is the 2026-12-11 decision; the operator's re-invocation of this refine promoted the task to `todo` (`2000f93b`). The *status* sentence is superseded, the *gating* is not: the trigger count in Plan 1 / AC1 remains the only start condition. Premises re-checked at `edb2fb68` — 0530/0531/0534 still `done`, D93 still `backlog`, `request.ts:117` / `:186-201` and `colab_musetalk.py:197` / `:219` unchanged.

### Requirements

Draft **by design**, not by omission: the numbers that would make these ready (driving-video length/resolution limits, the video-driven T4 cost against the 600 s budget) only exist after the trigger fires and the operator supplies the clip. Shape and seams are frozen now so the executor invents nothing later.

- [ ] R1. (Draft) `kk-video-generate` accepts an optional short driving video for the MuseTalk presenter and renders the host from it; `hostPortraitPath` (the single photo) stays the default and keeps working unchanged. The request boundary is `plugins/generations/video-gen/src/request.ts` (`resolveModeProvider` + `VideoGenRequestSchema`), not a second CLI flag: one validated request shape, refusal pre-spawn.
- [ ] R2. (Draft) The 600 s T4 budget rule and the 0530 pre-flight guard (`estimateMusetalkJobSec`) apply to the video-driven job too, and a driving video whose estimate cannot fit is refused before any GPU spend, naming the estimate — never absorbed by raising the timeout.
- [ ] R3. The trigger is measured before any code is written: the operator's pilot ledger counts every pilot comment and flags those calling the host fake or AI-flavoured; the task proceeds only at ≥10% of comments flagged (operator decision 2026-12-11). The count is quoted, with its denominator, in this task — a bare percentage is not evidence.

**Non-goals:** the photo-driven path's quality; EchoMimic-v2 (`echomimic-v2`) parity — the same seam can carry it later and this task does not decide that; storing or discovering the operator's driving video (the operator records and supplies it); the multi-width foley and song tracks under the avatar.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The trigger is measured from the operator's ledger, not assumed (req: R3)
  Given the pilot episode is published and its comments are counted in the operator's pilot ledger
  When the flagged count is taken
  Then this task records the flagged comments, the total comment count and the resulting share, and proceeds only if the share is >= 10%

Scenario: AC2 — A driving video drives the MuseTalk presenter and the photo stays the default (req: R1)
  Given a request with visualMode avatar, provider musetalk and a driving-video path
  When kk-video-generate validates and renders it
  Then the host is rendered from the driving video, and the same request without that path still renders from hostPortraitPath

Scenario: AC3 — A driving video that cannot fit the budget is refused before GPU spend (req: R2)
  Given a driving video whose estimateMusetalkJobSec projection exceeds the 600 s budget
  When the request is validated
  Then it is refused pre-spawn with the projection and the ceiling in the message, and no Colab job is created

Scenario: AC4 — The refusal ladder names the input it got (req: R1, R2)
  Given a driving-video path that is not a supported video container, or is missing
  When the request is validated
  Then the error names the offending value and the accepted extensions (the pre-spawn style resolveModeProvider already uses), never a generic failure inside the Colab job

(draft: the length/resolution ceiling, the projection constant and the accepted containers are measured in Plan step 2 when the trigger fires)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T08:06:38.852Z

- **Q: Does `--depth ready` promote this task to `todo`?** A: It did, on the operator's second invocation (2026-12-12) — the CLI flipped `backlog → todo` as `2000f93b` after the first pass was refined and held. Promoting is a *queue* decision, not a start signal: the 2026-12-11 deferral still binds, so Plan step 1 (AC1) requires the pilot ledger count before any code, and an executor that reaches this task without that count stops and reports it rather than implementing.
- **Q: Is the `dependencies: ["0534"]` edge still meaningful?** A: It is satisfied, not blocking — 0534 is `done`. What remains is the comment trigger, which is not a task dependency and must not be modelled as one (no WBS to point at).
- **Q: Where does the trigger count live?** A: In the operator's own pilot ledger, outside the repository (feature D93 words it that way). No comment-ledger artifact exists here; `.works/colab-ccu-ledger.jsonl` is the GPU/CCU ledger and is not it.
- **Q: Photo and driving video both supplied — which wins?** A: Deferred to implementation (Plan 3), decided against upstream's own default rather than invented now. The frozen constraint is only that the photo path stays the default when no clip is given.
- **Q: Does the driving-video upgrade extend to `echomimic-v2`?** A: Out of scope. The same request seam could carry it later; this task does not decide that, and its ACs do not test it.

### Design

**Status: scaffolded, deliberately not frozen.** The seam and the invariants are settled (below); the two constants that would make a full design exist only after the trigger, so inventing them here would be the failure this task is meant to avoid.

**WHERE — frozen names.**

| Name | Kind | Note |
| --- | --- | --- |
| `resolveModeProvider` / `VideoGenRequestSchema` | existing, `plugins/generations/video-gen/src/request.ts:117`, `:186-201` | the single pre-spawn gate: today it refuses any `hostPortraitPath` outside `PORTRAIT_EXTENSIONS` |
| `hostDrivingVideoPath` | new optional request field (name frozen) | sibling of `hostPortraitPath`; mutually exclusive with it, or explicit precedence — decided in Plan 3 against upstream's own default |
| `DRIVING_VIDEO_EXTENSIONS` | new constant beside `PORTRAIT_EXTENSIONS` | accepted containers, measured in Plan 2 |
| `estimateMusetalkJobSec(audioSec)` | existing, 0530 | must gain the video-driven term; the refusal names its projection |
| `--portrait` / `"video_path"` | existing, `python/colab_musetalk.py:197`, `:219` | upstream's entry is already video-shaped, so the wrapper passes the clip down rather than reworking the inference call |

**WHAT.** Validation gains the driving-video branch (absolute path, extension allowlist, existence, and the budget projection check before spawn); the job spec gains the field; the python entry accepts a video for the portrait slot. Nothing else changes.

**Algorithm (the non-obvious part).** The budget projection is `bootstrap + inference(audio, video)`: MuseTalk's video-driven mode re-reads frames per chunk, so the video's length and fps enter the projection, not just the audio — the term is *measured* first (Plan 2), never extrapolated from the photo numbers 0534 recorded (`durationSec` 347–386 s), because those are photo-driven.

**Anti-patterns — do not implement.** Raising `timeoutMs` to absorb an over-budget clip; a second CLI flag beside the request shape; auto-detecting "the photo looks fake" or wiring the trigger into code (the trigger is an operator count); storing the operator's clip in the repo; touching the editorial reel providers (`local-ken-burns`, `wan21-i2v`, `comfyui-minimax-h3`).

**Handoff.** D93 owns the trigger and the feature status. When this task lands, D93's own ACs need the same numbers; do not restate them here.

### Plan

- [ ] 1. (R3) Gate: take the operator's pilot-ledger count — flagged comments, total comments, share — and record it in Testing. Below 10%: stop here and leave the task `backlog`; do not write code.
- [ ] 2. (R1, R2) Measure the video-driven mode on a T4 with a short real clip: VRAM, bootstrap, and inference seconds per audio minute, so `estimateMusetalkJobSec` gains a real term. Record the numbers; a single unmeasured job is not a baseline.
- [ ] 3. (R1) Decide the request precedence (driving video vs `hostPortraitPath`) against upstream's own default, then add `hostDrivingVideoPath` + `DRIVING_VIDEO_EXTENSIONS` to `VideoGenRequestSchema` and `resolveModeProvider`, with the refusal messages in the existing pre-spawn style.
- [ ] 4. (R2) Extend `estimateMusetalkJobSec` with the measured video term and reuse the 0530 guard so an over-budget clip is refused before spawn, naming projection and ceiling.
- [ ] 5. (R1) Thread the field through the job spec to `python/colab_musetalk.py` (pass the clip into the `"video_path"` slot; keep `--portrait` working for the photo path).
- [ ] 6. (R1, R2) Tests: request validation (accept, precedence, bad extension, missing file, over-budget refusal) and the estimator's new term; then one live T4 render of the same episode both ways and a `presenter-timing.jsonl` + CCU-ledger comparison against the 0534 numbers.

**Verification intent:** unit layer = `plugins/generations/video-gen/tests/request.test.ts` and the estimator tests (fake-heavy, no GPU); live layer = one operator-run T4 job per mode, judged by CCU ledger `durationSec` < 600, exactly as 0534 did.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: **D93** — `docs/features/D93_driving-video-input-for-the-musetalk-host-deferred-until-the-ai-flavour-trigger-fires.md` (D92 is the pilot itself, `active`; the 2026-12-11 decision moved this upgrade out of D92 into D93).
- Dependency satisfied: `docs/tasks/0534_*.md` (`done`) — T4 pilot proof, runs `e205a321` + `03d489b9`, CCU ledger lines 38–47, `durationSec` 347.38–385.92 s, `presenter-timing.jsonl` bootstrap ≈ 149–166 s / inference ≈ 181–205 s.
- Guard and timing record this task reuses: `0530` (`estimateMusetalkJobSec`) and `0531` (`presenter-timing.jsonl` + pilot clip id), both `done`.
- Request seam: `plugins/generations/video-gen/src/request.ts:117` (`imagePaths`), `:186-201` (`resolveModeProvider`, `PORTRAIT_EXTENSIONS` refusal).
- Upstream hook: `plugins/generations/video-gen/python/colab_musetalk.py:197` (`--portrait` required) and `:219` (passes it as `"video_path"` into MuseTalk's API) — the video-shaped entry this upgrade uses.
- Trigger rationale and the risk framing: feature D93 above; operator decision 2026-12-11.

### History

- 2026-12-13T08:07:37.296Z backlog → todo (system)

