---
schema_version: 1
name: Fit Colab Wan2.1 I2V into the 600 s budget with a step-distilled or smaller checkpoint
status: wip
template: feature-impl
created_at: 2026-12-04T19:04:01.442Z
updated_at: "2026-12-05T03:32:24.364Z"
feature_id: D9

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 8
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

- [ ] R1. A 3-still `wan21-i2v` job on a Colab A100 completes within `WAN21_DEFAULT_TIMEOUT_MS` (600 000 ms, unchanged), weights restore included, and produces 3 clips with no hallucinated scene cut; the CCU ledger line is cited as CU evidence. If only the warm path fits, the miss is escalated (operator question), never absorbed by raising the timeout.
- [ ] R2. The step-distill LoRA is pinned in its own manifest `wan21-i2v-distill-lora.json` (repo `lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v`, pinned revision, sha256) and restored through `comfyui_model_cache.restore` like the base snapshot (0453 R2), with the same hub fallback and `cache: "local"` report on any cache failure. Approved new weight dependency (operator decision 2026-12-04).
- [ ] R3. A recorded single-session timing spike measures, per path (Drive restore vs hub, warm disk), LoRA load+fuse time and per-clip render at 4 steps with `guidance_scale=1.0`, and chooses the defaults (`DEFAULT_STEPS`, offload); baseline is 0453's table in Background.
- [ ] R4. The worker defaults change together: `DEFAULT_STEPS = 4`, `guidance_scale = 1.0`, flow shift 5.0; `KK_WAN21_STEPS` / `KK_WAN21_OFFLOAD` keep overriding (0453 R1 knobs).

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

Change map of the implement pass (2026-12-04, worktree `runall-0492-0493-52e4`, base `2d4bc38d`). Tests were written first for every file below and were red before the implementation (Python: no `choose_lora`, no LoRA manifest, 25 steps; TS: 1 fail on the staged support set).

**R2 — the distill LoRA is pinned, staged and restored (AC2, AC3)**

- `plugins/generations/video-gen/python/wan21-i2v-distill-lora.json` (new): one row in the base manifest's schema — `lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v`, revision `9bedb7ceaf40d43b47d892382612ff157ca15c52`, `loras/Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors`, 739 472 104 bytes, sha256 `8833bd4fd7c8eabebf0bc8ee5cfaf47f4f310ce116928a02c1adf8941dd4b0f1`. It is its own manifest because `comfyui_model_cache` takes one repo and one revision per manifest.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:60-62`: `LORA_MANIFEST` and `LORA_RESTORED_DIR = /content/kk-wan21-lora`.
- `:94-109`: `cache_module()` imports 0458's cache from the staging directory once for both pins; `restore_from_drive(pinned, token_file, dest)` is the 0458 restore with its destination parameterized, so `choose_weights` and `choose_lora` share it instead of copying it.
- `:124-142`: `choose_lora(manifest, token_file) -> (lora_file, cache)`. Drive restore into `LORA_RESTORED_DIR` when a token was staged; without one, or on any restore failure, `hf_hub_download(repo, row.remote, revision=...)` of the pinned file.
- `plugins/generations/video-gen/src/visual-provider.ts:75-80`: `WAN21_SUPPORT_FILES` gains `wan21-i2v-distill-lora.json`, staged beside the worker under `/content`. This is the only TS production change; `WAN21_DEFAULT_TIMEOUT_MS` stays `600_000` (`:73`).
- Tests: `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:197-249` (pin bytes and revision, Drive object name distinct from the snapshot's; restore into its own directory with the token chmod 0o600; hub download without a token; `CacheError` and `DriveTransportError` fall back), `plugins/generations/video-gen/tests/colab-runner.test.ts:670-705` (a job built by `createWan21Provider`, run against the fake `colab` stub), `plugins/generations/video-gen/tests/colab-fallback.test.ts:269` (one expected line — that file pins the staged support set with exact equality, and AC3 adds the fourth file).

**R4 — distillation is unconditional (AC1)**

- `colab_wan21_i2v.py:48-52`: `DEFAULT_STEPS = 4`, `GUIDANCE_SCALE = 1.0`, `FLOW_SHIFT = 5.0`, the lightx2v card's recipe. There is no on/off switch: undistilled sampling is a code change.
- `:181-200`: `load_pipeline(model_id, offload, lora_path)` rebuilds the scheduler at `flow_shift=5.0`, then calls `load_lora_weights` and `fuse_lora`, both before `pipe.to("cuda")` or `enable_model_cpu_offload()` — no adapter weights stay resident under either offload mode.
- `:203-221`: `render_clip` passes `guidance_scale=1.0`, so a step is one forward pass, not two.
- `:249` and `:267`: `main` resolves both pins and reports `cache: "drive"` only when the snapshot and the LoRA both came from Drive.
- Tests: `test_colab_wan21_i2v.py:251-265` (scheduler, LoRA, fuse, placement — in that order, both offload modes), `:267-280` (defaults `4` / `model`), `:356-386` (the restored LoRA is what gets fused; `num_inference_steps=4`, `guidance_scale=1.0`; `KK_WAN21_STEPS=8` still overrides), `:388-429` (both pins restored; `drive` only when both came from Drive).

**R3 — the recorded spike**

- `plugins/generations/video-gen/python/colab_wan21_spike.py` (new, 273 lines; not a workflow stage — the scratch driver below runs it once): it calls the shipped worker's `choose_lora`, `choose_weights`, `restore_from_drive`, `load_pipeline` and `render_clip` and ships no copy of them. `:74` `environment_gate` records both versions (diffusers against the 0.33.0 LoRA-converter floor, the 0.34.0 head-diff mapping, `peft` import, the converter's presence) and stops before any weight on a miss; `:100` `lora_header` reads the LoRA's key layout from the safetensors header; `:118` `time_pipeline_methods` wraps `from_pretrained`, `enable_model_cpu_offload`, `load_lora_weights` and `fuse_lora` transparently; `:158` `main` orders the gates cheapest first (gpu → install → env → Drive LoRA → Drive snapshot → hub → load → two renders of one still). One `SPIKE {json}` line per phase; a failed phase prints its own line with `error` and exits 1 without `KK_COLAB_RESULT`.
- Tests: `plugins/generations/video-gen/python/tests/test_colab_wan21_spike.py:112` — 8 tests: the spike ships no copy of the worker; env gate at/above and below the floor; LoRA layout header; a timed classmethod and timed instance methods still work; a failed load reports its own line and no result; the hub path renders two 4-step clips and times every phase; the Drive path times each restore and reports `drive` only when both pins came from it.
- `plugins/generations/video-gen/README.md:248-254`: "Budget status" now carries the measured result. The warning stays because AC4 is not met.

**Live run 1 — 2026-12-05, the one authorized A100 session (operator answer: `.spur/run/0492-escalation-answer-1.md`)**

Booked through the shipped `runColabJob` (same `colab` argv, staging, `kk lock` budget claim, CCU ledger and teardown as a real job) by scratch driver `.spur/run/0492-drive.ts`, which is not shipped. Record: `.spur/run/0492-spike.log`, array `.spur/run/0492-spike.json`, stage log `.spur/run/0492-drive-stages.log`, launch preflight `.spur/run/0492-drive-launch-preflight.json`. Session `kk-video-20261204-spike-wan21-i2v-ab17dd61-35c2-44a8-909f-06eeb19927f1`, `NVIDIA A100-SXM4-40GB`, 803.6 s wall.

| Measurement (run 1, fresh VM, `offload=model`, 432×768 × 33 frames) | Result |
| --- | --- |
| Env gate (diffusers 0.43.0, peft 0.22.0) | ok, 16.4 s |
| LoRA from Drive (739 472 104 bytes, sha256 verified) | 14.2 s |
| Base snapshot from Drive | absent (0/34) → hub |
| Hub download, 90.1 GB | 252.7 s |
| Load: `from_pretrained` + LoRA load + fuse + offload | 320.4 s = 282.4 + 1.3 + 29.8 + 0.2 + 6.7 unattributed (spike record) |
| Render, 4 steps, `guidance_scale=1.0`, shift 5.0 (first / warmed) | 70.6 s / 64.0 s, peak 33.1 GiB |
| `colab new` + 7 uploads + `colab stop` | 43.9 s + 5.8 s + 1 s |

- Go/no-go (authorized rule: acquisition + load + fuse + 3 × render + ~10 s ≤ ~540 s): 266.9 + 320.4 (fuse is inside it) + 211.8 / 198.6 + 10 = **809.1 s / 795.9 s → NO-GO**. In a real job the runner's clock starts before `colab new` (`src/colab-runner.ts:533`): 665 s pass before the first render, past the 660 s kill point of a 600 000 ms job.
- CU evidence: **2.09 CU**, `colab usage` balance 192.81 → 190.72. Ledger `colab-ccu-ledger.jsonl` lines 20–21 — reserve `+2.4208`, settle `-0.8623` (`durationSec` 801.54, `status: failed`).
- **Not obtained: the clips.** The worker wrote both on the VM, but `runColabJob` writes into `deps.outputDir` without creating it and the scratch driver had not created it either, so both `colab download` calls failed with ENOENT and the teardown stopped the VM (`.spur/run/0492-spike-clips/MISSING.md`). R1's scene-cut check and any look at a 4-step render are **unverified**. A driver defect, fixed in the driver after the run and not re-exercised.

**Status of the requirements**

- AC1–AC3 (R2, R4): met by tests, and the LoRA loaded and fused on stock Colab with the env gate ok.
- AC4, measurements (R3): recorded above. The defaults stay `DEFAULT_STEPS = 4`, `guidance_scale = 1.0`, shift 5.0, `offload=model`.
- **AC4, the 3-still job (R1): not met.** A 3-still job cannot end `ok` inside 600 000 ms on a fresh VM; the timeout is unchanged. The miss is escalated as escalation 2 of 2 (recorded in `.spur/run/0492-escalation.md`, Q2/A2) with the measured split and the secondary-path decision. Run 2 was not run and is not requested: its gate (sum ≤ ~540 s) failed.

**Verification after run 1 (2026-12-05)**

- `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'` in `plugins/generations/video-gen` → `OK`, 58 tests (50 after round 1).
- `bun test plugins/generations/video-gen/tests/colab-runner.test.ts plugins/generations/video-gen/tests/colab-fallback.test.ts` → 44 pass, 0 fail.
- Biome 2.5.15 on the changed TS files → exit 0. `bun run typecheck` in the workspace → exit 0.

**What's left**

- Operator answer received — see **Close-out** below. No session was authorized beyond run 1 and none was run.
- Unrecovered: the visual scene-cut check on the 4-step renders.
- At landing, unchanged from round 1: `bun scripts/bundle-plugins.ts` and the installed-package sync.

**Close-out — operator decision (2026-12-05, escalation 2 answered)**

- Option A: 0492 closes as a **recorded cold-path miss**. No further Colab spend (run 2 declined); the secondary path and the 600 s deadline are not pursued under this task. AC4 stays as written and is not met — the task is expected to end `failed` at review by design, while the LoRA path, its tests and the spike evidence land with the batch. `video: editorial` stays the daily renderer.
- Spend for the task: one A100 session, 2.09 CU (`.works/colab-ccu-ledger.jsonl` lines 20–21); `colab usage` showed 0 active assignments after teardown.
- Trap found while measuring, not fixed here (outside this task's scope): `runColabJob` writes into `deps.outputDir` without creating it (`plugins/generations/video-gen/src/colab-runner.ts:585`); a direct caller must create the directory first or the downloads are lost at teardown.

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D9. Origin: task 0453 (Q&A operator decision 2026-12-04; `.spur/run/0453-question.md`, `.spur/run/0453-spike.log`).
- Code: `plugins/generations/video-gen/python/`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-04T21:43:54.221Z backlog → todo (system)

- 2026-12-04T22:23:23Z declared surface added (batch `runall-0492-0493-52e4`, driver): `plugins/generations/video-gen/tests/colab-fallback.test.ts` pins the staged Wan support set with exact equality (`job.supportPaths`), so it must gain the AC3 LoRA manifest row alongside `tests/colab-runner.test.ts`. Named here so the implement scope guard accepts that one-line test change; no requirement or AC changed.
- 2026-12-04T22:27:02.540Z todo → wip (system)

