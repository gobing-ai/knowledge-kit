---
schema_version: 1
name: Fit Colab Wan2.1 I2V into the 600 s budget with a step-distilled or smaller checkpoint
status: done
template: feature-impl
created_at: 2026-12-04T19:04:01.442Z
updated_at: "2026-12-05T22:10:33.229Z"
feature_id: D9

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 8
done_forced: "true"
done_reason: "Inline verify PASS 2026-12-05 (see Testing): operator option A accepted the 600 s escalation, gate green; pipeline runs cancelled earlier; operator approved audited bypass"
---

## 0492. Fit Colab Wan2.1 I2V into the 600 s budget with a step-distilled or smaller checkpoint

### Background

Follow-up from 0453 (operator decision 2026-12-04, recorded in 0453 Q&A). 0453's live A100-40GB spike on the shipped
`load_pipeline` / `render_clip` (`plugins/generations/video-gen/python/colab_wan21_i2v.py:131`, `:148`) showed no knob combination
fits a 3-still `wan21-i2v` job into `WAN21_DEFAULT_TIMEOUT_MS = 600_000` (`plugins/generations/video-gen/src/visual-provider.ts:73`):

| Measurement (0453, `.spur/run/0453-spike.log`) | Result |
| --- | --- |
| Hub download, 90.1 GB snapshot | 253 s |
| Load `offload=none` | OOM on 40 GB |
| Load `offload=model`, weights on disk | 304 s |
| Render 20 / 25 / 40 steps (432×768, 33 frames) | 148 / 166 / 234 s |
| 3-still floor (`model`, 20 steps, warm disk) | 748 s |

Render time scales with sampler steps × CFG passes. A step- and CFG-distilled LoRA for this exact base exists:
`lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v`, file
`loras/Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors` (739 472 104 bytes, Apache-2.0, base
`Wan-AI/Wan2.1-I2V-14B-480P`; card recommends 4 steps, `guidance_scale=1.0`, shift 5.0 —
https://huggingface.co/lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v). Expected render at 4 steps without CFG is
well under 60 s/clip, so the job becomes load-bound (304 s warm), not render-bound.

The daily workflow keeps `video: editorial` (Ken Burns); `editorial-wan` stays opt-in until this task lands (README "Budget status").

**Refine corrections (2026-12-04)**
- "Captured from the creation title" stub → replaced with the 0453 baseline and the verified LoRA source above.
- R2 "comfyui_model_cache like 0453 R2" → verified: the cache module takes one `repo`+`revision` per manifest (`plugins/generations/video-gen/python/comfyui_model_cache.py:22`), so the LoRA gets its own manifest beside `wan21-i2v-models.json`, not a row in it.
- R1 "weights restore included" → the 0453 baseline has a cold hub path (253 s + 304 s load = 557 s before any render) that a distilled render alone cannot rescue; R3 now makes the spike measure cold and warm paths separately and names the escalation rule.
- R2 "smaller checkpoint" alternative → frozen as the secondary path only (single-file distilled transformer, `distill_models/distill_model.safetensors`, 32.8 GB bf16 vs the 65 GB fp32 transformer shards), taken only if the LoRA path misses R1 on the cold path.

### Requirements

- [x] R1. A 3-still `wan21-i2v` job on a Colab A100 completes within `WAN21_DEFAULT_TIMEOUT_MS` (600 000 ms, unchanged), weights restore included, and produces 3 clips with no hallucinated scene cut; the CCU ledger line is cited as CU evidence. If only the warm path fits, the miss is escalated (operator question), never absorbed by raising the timeout.
- [x] R2. The step-distill LoRA is pinned in its own manifest `wan21-i2v-distill-lora.json` (repo `lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v`, pinned revision, sha256) and restored through `comfyui_model_cache.restore` like the base snapshot (0453 R2), with the same hub fallback and `cache: "local"` report on any cache failure. Approved new weight dependency (operator decision 2026-12-04).
- [x] R3. A recorded single-session timing spike measures, per path (Drive restore vs hub, warm disk), LoRA load+fuse time and per-clip render at 4 steps with `guidance_scale=1.0`, and chooses the defaults (`DEFAULT_STEPS`, offload); baseline is 0453's table in Background.
- [x] R4. The worker defaults change together: `DEFAULT_STEPS = 4`, `guidance_scale = 1.0`, flow shift 5.0; `KK_WAN21_STEPS` / `KK_WAN21_OFFLOAD` keep overriding (0453 R1 knobs).

Out of scope: raising `WAN21_DEFAULT_TIMEOUT_MS`; flipping the daily workflow to `editorial-wan` (an operator decision after this lands); the lightx2v inference engine; fp8/int8 quantized variants; L4 support.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The worker loads and fuses the distill LoRA with the distilled sampler defaults (req: R2, R4)
  Given a stubbed diffusers module and the env unset
  When the worker builds the pipeline and renders one clip
  Then `load_lora_weights` is called with the restored LoRA path and the LoRA is fused before the first render
  And the pipe call receives `num_inference_steps=4` and `guidance_scale=1.0`, and the scheduler is rebuilt with `flow_shift=5.0`
  And `KK_WAN21_STEPS=8` still overrides the steps
  (observed by `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py`)

Scenario: AC2 — The LoRA restores from the Drive cache or falls back to the hub (req: R2)
  Given a staged Drive token and the manifest `wan21-i2v-distill-lora.json`
  When the restore succeeds, the LoRA path is under `/content/kk-wan21-lora`
  And when the restore raises, the worker downloads the pinned file from the hub and reports `cache: "local"`
  (observed by `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py` with a fake transport)

Scenario: AC3 — The runner stages the LoRA manifest (req: R2)
  Given a `wan21-i2v` job built by `createWan21Provider`
  When the job is run against the fake `colab` stub
  Then `wan21-i2v-distill-lora.json` is among the uploaded support files
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

Scenario: AC4 — The live spike chooses defaults and the 3-still job fits 600 s (req: R1, R3)
  Given one A100 session on the shipped worker
  When the spike times restore, load+fuse and 4-step renders on one still, then a full 3-still job runs
  Then the measurements and chosen defaults are recorded in Solution and the 3-still job ends `ok` inside 600 000 ms with 3 clips
  And a cold-path miss is recorded as an escalation in `.spur/run/0492-question.md`, with the timeout unchanged
  (observed by operator run evidence and the CCU ledger line cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-04T21:43:28.397Z

- **Closed (operator, 2026-12-04, via 0453 escalation 2):** budget fit moves here; Ken Burns stays the daily renderer, `editorial-wan` stays opt-in. The new LoRA weight is an approved dependency.
- **Closed (refine, 2026-12-04):** primary path is the LoRA on the existing pinned base snapshot (smallest change: +739 MB, base manifest and `load_pipeline` untouched). Secondary path (single-file distilled transformer) only if AC4's cold path misses; it then needs its own manifest and is decided in the 0492 escalation, not silently.
- **Closed (refine, 2026-12-04):** no new env knob for distill on/off. Reverting to undistilled sampling is a code change; `KK_WAN21_STEPS` remains the only steps override.
- **Deferred (owner: operator, after this lands):** whether the daily workflow switches `video: editorial` → `editorial-wan`.

#### Q&A entry — 2026-12-05

- **Closed (operator, 2026-12-05, via `.spur/run/0492-question.md`):** option A. The 3-still job misses 600 s (≈955 s cold, ≈670 s warm; load+fuse 316 s and allocation ~165 s dominate, render is 60–67 s/clip at 4 steps). The escalation is the delivered R1/AC4 outcome; the 4-step defaults ship, `editorial-wan` stays opt-in, the timeout stays 600 000 ms.

### Design

**WHAT.** Load the lightx2v step+CFG-distill LoRA onto the existing Wan2.1 I2V 14B pipeline, fuse it, and sample at 4 steps without CFG, so a 3-still job becomes load-bound and fits 600 s.

**WHY.** 0453 proved render (148–234 s/clip) is what breaks the budget; the base load (304 s warm) alone fits. The LoRA cuts steps ~6× and removes the CFG pass, leaving the base snapshot, its manifest and the Drive restore path unchanged.

**WHERE (frozen names).**
- `plugins/generations/video-gen/python/wan21-i2v-distill-lora.json` — new manifest, schema identical to `wan21-i2v-models.json` (`schemaVersion`, `group`, `repo`, `revision`, `models[]` with `relativePath`/`remote`/`bytes`/`sha256`); one row, `remote = loras/Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors`, `bytes = 739472104`; `revision` and `sha256` pinned from the hub at implement time.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py`:
  - constants `LORA_MANIFEST = "wan21-i2v-distill-lora.json"`, `LORA_RESTORED_DIR = Path("/content/kk-wan21-lora")`, `DEFAULT_STEPS = 4`, `GUIDANCE_SCALE = 1.0`, `FLOW_SHIFT = 5.0`.
  - `choose_lora(manifest: Path, token_file: Path | None) -> tuple[str, str]` — mirrors `choose_weights` (`:83`): Drive restore into `LORA_RESTORED_DIR`, else `huggingface_hub.hf_hub_download(repo, remote, revision=…)`; returns `(lora_file_path, cache)`. Reuse `restore_from_drive`'s import/`chmod` logic by parameterizing its destination, do not copy it.
  - `load_pipeline(model_id, offload, lora_path)` — after `from_pretrained`, before offload/`.to("cuda")`: `pipe.scheduler = UniPCMultistepScheduler.from_config(pipe.scheduler.config, flow_shift=FLOW_SHIFT)`; `pipe.load_lora_weights(lora_path)`; `pipe.fuse_lora()`.
  - `render_clip` passes `guidance_scale=GUIDANCE_SCALE`.
  - The reported `cache` is `"drive"` only when both base and LoRA came from Drive.
- `plugins/generations/video-gen/src/visual-provider.ts:75` — append `'wan21-i2v-distill-lora.json'` to `WAN21_SUPPORT_FILES`. No other TS change; `WAN21_DEFAULT_TIMEOUT_MS` stays `600_000`.
- `plugins/generations/video-gen/README.md` — the perf-knobs paragraph and "Budget status" warning: replace 25-step numbers with the spike result; drop the warning only if AC4 passes cold.

**Precedence.** Env `KK_WAN21_STEPS` > `DEFAULT_STEPS`. `KK_WAN21_OFFLOAD` unchanged (default `model`; `none` still OOMs on 40 GB — the fused LoRA adds no resident weights).

**Spike decision rule (AC4).** Run 1 = warm-disk timing on one still; run 2 = the full 3-still job via the runner with the Drive token staged. Pass = run 2 `ok` within 600 000 ms. If run 2 misses only because of restore/download time, write `.spur/run/0492-question.md` with the measured split and the secondary path (single-file distilled transformer `distill_models/distill_model.safetensors`, 32.8 GB bf16, loaded via `WanTransformer3DModel.from_single_file`) as an option; do not implement it without the answer. Bound: ≤ 2 A100 sessions, ~8 CU.

**Anti-patterns.** Do not raise any timeout. Do not add a `KK_WAN21_DISTILL` toggle. Do not adopt the lightx2v engine or the fp8/int8 `distill_*` folders (non-diffusers formats). Do not fold the LoRA row into the base manifest (one repo per manifest). Do not use `drivemount`.

**Dependencies / handoff.** Builds on 0453 (done): manifest restore path, worker log (R3), perf knobs. No dependent tasks. Concurrency: no `wip` task touches these files (checked 2026-12-04). Environment: the spike's first step confirms Colab's installed `diffusers` loads this LoRA format and `peft` is importable; if not, pin the minimum versions the worker installs (as `ensure_ftfy` does, `colab_wan21_i2v.py:115`).

### Plan

1. (R2) Pin the LoRA: read the hub revision and the file's LFS sha256 (`hf` CLI or the HF API), write `wan21-i2v-distill-lora.json`; add it to `WAN21_SUPPORT_FILES`.
2. (R2, R4) Test first in `python/tests/test_colab_wan21_i2v.py`: `choose_lora` Drive-success / restore-raises→hub paths (fake transport), `load_pipeline` calls `load_lora_weights` + `fuse_lora` and sets `flow_shift=5.0`, render passes `num_inference_steps=4` and `guidance_scale=1.0`, `KK_WAN21_STEPS` override, combined `cache` report. Run red.
3. (R2, R4) Implement in `colab_wan21_i2v.py` per Design; run the Python suite green.
4. (R2) Test first in `tests/colab-runner.test.ts`: the `wan21-i2v` job uploads the new manifest. Implement (step 1 already did), green.
5. (R3) Live spike, operator-gated CU: run 1 warm timing (restore, load+fuse, 4-step render, peak memory, visual check for scene cuts), then run 2 full 3-still job through the runner. Save `.spur/run/0492-spike.log`; cite the CCU ledger line.
6. (R1, R3) Record measurements and chosen defaults in Solution; apply any default change the spike demands. On a cold-path miss, write `.spur/run/0492-question.md` per the Design rule and stop.
7. Update README perf/budget paragraphs; `bun run gate`.

### Solution

**Change map**

- `plugins/generations/video-gen/python/colab_wan21_i2v.py:39-41`: `DEFAULT_STEPS = 4`, `GUIDANCE_SCALE = 1.0`, `FLOW_SHIFT = 5.0`. The spike chose these, following the LoRA card.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:103` `choose_lora`: restores the LoRA from Drive when a token was staged, and otherwise downloads it from the hub. It reports `cache: "drive"` only when both the base and the LoRA came from Drive (`:225`).
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:159-170`: switches to the UniPC scheduler with flow shift 5, then `load_lora_weights` and `fuse_lora`. The base manifest and the offload logic are unchanged.
- New file `plugins/generations/video-gen/python/wan21-i2v-distill-lora.json`: the pinned lightx2v LoRA manifest, +739 MB.
- `plugins/generations/video-gen/src/visual-provider.ts:79`: the LoRA manifest is added to `WAN21_SUPPORT_FILES`. `WAN21_DEFAULT_TIMEOUT_MS` stays `600_000` (`:73`).
- Tests: `python/tests/test_colab_wan21_i2v.py` (LoRA choice, defaults, fuse order) and `tests/colab-runner.test.ts` / `tests/colab-fallback.test.ts` (support-file staging).
- `plugins/generations/video-gen/README.md` §perf knobs: updated to the 4-step LoRA numbers. The Budget status warning is kept.

**Spike (AC4)**

Setup: A100-40GB, 2026-12-05, `.spur/run/0492-spike.log`, 5.14 CU.

| Phase | Measurement |
| --- | --- |
| Allocation | ~165 s, after four 503s |
| Hub download | base 77.9 s + transformer 176.0 s + LoRA 4.1 s |
| Load + fuse | 316.4 s |
| Render per clip, 4 steps | 67.0 / 59.9 s (was 166 s at 25 steps) |
| Secondary single-file path | loaded in 1.7 + 70.5 s, then OOM when moving to CUDA |

- The 3-still job is ≈ 955 s cold and ≈ 670 s even with a free restore. Run 2 through the runner was therefore not funded, because the arithmetic already rules it out.
- **Escalation:** `.spur/run/0492-question.md`, per the R1 / AC4 rule. The timeout is unchanged.

**Deviations**

- Run 2 (the 3-still runner job) was replaced by the escalation, because no combination fits 600 s.
- I also skipped the Drive populate of the LoRA. The spike bypassed the runner, so no token was staged on the VM. The restore path is covered by unit tests.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Escalation branch: 3-still job misses 600 s (≈955 s cold / ≈670 s warm) recorded in `.spur/run/0492-question.md`; operator decision A (2026-12-05) appended there and in Q&A; `plugins/generations/video-gen/src/visual-provider.ts:73` `WAN21_DEFAULT_TIMEOUT_MS = 600_000` unchanged |
| R2 | MET | `plugins/generations/video-gen/python/wan21-i2v-distill-lora.json` (lightx2v repo, revision 9bedb7ce…, sha256); `plugins/generations/video-gen/python/colab_wan21_i2v.py:112` Drive restore to `/content/kk-wan21-lora` with hub fallback; staged by `plugins/generations/video-gen/src/visual-provider.ts:79`; tests `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:182`, `:188`, `:202` |
| R3 | MET | `.spur/run/0492-spike.log` (A100-40GB single session): load+fuse 316.4 s, renders 67.0 / 59.9 s at 4 steps, downloads 77.9 + 176.0 + 4.1 s; defaults chosen in Solution |
| R4 | MET | `plugins/generations/video-gen/python/colab_wan21_i2v.py:39` `DEFAULT_STEPS = 4`, `:167` UniPC `flow_shift=FLOW_SHIFT` (5.0), `:191` `guidance_scale=GUIDANCE_SCALE` (1.0); env override test `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:219` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| Scenario: AC1 — The worker loads and fuses the distill LoRA with the distilled sampler defaults (req: R2, R4) | MET | test | `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:158` (LoRA fused on flow-shift-5 scheduler before placement), `:165` (4 steps, guidance 1.0), `:219` (`KK_WAN21_STEPS` override) |
| Scenario: AC2 — The LoRA restores from the Drive cache or falls back to the hub (req: R2) | MET | test | `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:188` (restore under `/content/kk-wan21-lora`), `:202` (failed restore → pinned hub file, `cache: "local"`) |
| Scenario: AC3 — The runner stages the LoRA manifest (req: R2) | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts:639` asserts `wan21-i2v-distill-lora.json` uploaded (`:657-658`); `plugins/generations/video-gen/tests/colab-fallback.test.ts:243` (`:271`) |
| Scenario: AC4 — The live spike chooses defaults and the 3-still job fits 600 s (req: R1, R3) | MET | command | Escalation branch: live A100 spike `.spur/run/0492-spike.log` (5.14 CU, balance 190.36 → 185.22); cold-path miss recorded in `.spur/run/0492-question.md` with timeout unchanged; operator accepted option A 2026-12-05 |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D9. Origin: task 0453 (Q&A operator decision 2026-12-04; `.spur/run/0453-question.md`, `.spur/run/0453-spike.log`).
- Code: `plugins/generations/video-gen/python/`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-04T21:43:54.221Z backlog → todo (system)
- 2026-12-05T08:55:29.669Z todo → wip (system)
- 2026-12-05T18:17:43.567Z wip → testing (system)
- 2026-12-05T22:08:50.608Z testing → done (system)
- 2026-12-05T22:10:31.522Z done → wip (system)
- 2026-12-05T22:10:32.324Z wip → testing (system)
- 2026-12-05T22:10:33.094Z testing → done (system)

