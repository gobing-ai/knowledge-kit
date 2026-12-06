---
schema_version: 1
name: Make Colab Wan2.1 I2V and avatar runs viable live (perf, Drive cache, live MuseTalk proof)
status: done
template: feature-impl
created_at: 2026-11-28T02:45:19.738Z
updated_at: "2026-12-06T03:12:53.036Z"
feature_id: D9

dependencies: ["0463"]
ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 10
done_forced: "false"
done_reason: unforced close
---

## 0453. Make Colab Wan2.1 I2V and avatar runs viable live (perf, Drive cache, live MuseTalk proof)

### Background

Follow-up to 0451 (Colab runner + Wan2.1 I2V, force-done 2026-11-27) and 0452 (MuseTalk/EchoMimicV2 avatars, force-done 2026-11-27). Both shipped code that is gate-green. The live proofs are still missing:
- the A100 Wan run timed out at 45 min (0451 done_reason);
- headless `colab drivemount` needs per-VM browser consent;
- no consented portrait was available for the avatar run (0452 done_reason).

Live failures were hard to diagnose because the runner keeps only 300 chars of stderr.

**Refine corrections (2026-11-28)**
- R1 claim: "Measure CU per run and record it in the ledger." → Verified: already done. `src/ccu-ledger.ts` appends `estimatedCcu` per job (0451 R3, MET). → Resolution: removed from R1. R1 keeps only cites of the existing ledger line as evidence.
- R1 claim: "drop `enable_model_cpu_offload()` on A100" is a fix. → Verified: `colab_wan21_i2v.py:71` offloads unconditionally. The 14B bf16 transformer plus the UMT5-XXL encoder is estimated (unverified) at roughly 40 GB, which is at or above a 40 GB Colab A100. Model-level offload only swaps whole components between stages. → Resolution: offload becomes a measured knob (`KK_WAN21_OFFLOAD`), not a presumed fix. Steps (`KK_WAN21_STEPS`, default 40 at `:57`) and clip seconds are the primary levers.
- R1 claim: "the configured daily deadline". → Verified: the daily `editorial-wan` path (`plugins/kk/scripts/daily-stages.ts:3270`) passes no timeout, so `WAN21_DEFAULT_TIMEOUT_MS = 600_000` applies (`src/visual-provider.ts:72`). The 45-min run used a manual override. → Resolution: R1's budget is the 600 000 ms default. It is not silently raised.
- R2 claim: "find a consent-free Drive path". → Verified: one now exists. 0458's `drive_client.py` (REST API with a token file) plus `comfyui_model_cache.py`, a generic manifest (`repo`/`revision`/`relativePath`/`bytes`/`sha256`, `:106-158`) with quota-checked populate (`:213`). 0463 R1 delivers the token to the VM. → Resolution: R2 reuses that seam (dependency 0463 added) and retires `drivemount`.
- R3 claim: "`colab exec` exits 0 on worker SystemExit". → Source not found in any tracked task or context file; unverified. → Resolution: the design captures full output on both a nonzero exit and the zero-exit/no-marker branch. The no-marker branch currently discards stderr entirely (`colab-runner.ts:332-333`), and 300-char truncation is at `:216`.
- Concurrency: 0463 edits `colab-runner.ts` and `visual-provider.ts` first. This task builds on its tree.

### Requirements

- [x] R1. The Wan worker's defaults for steps, clip seconds and offload are chosen from a recorded single-clip A100 timing spike. If no knob combination meets `WAN21_DEFAULT_TIMEOUT_MS` (600 000 ms) for a 3-still job at acceptable quality, the implementer stops with `.spur/run/0453-question.md` instead of raising the deadline. *(Amended 2026-12-04 by operator decision after the spike escalated: the budget miss is accepted, `editorial-wan` stays opt-in with Ken Burns as the daily renderer, and fitting the 600 s budget moved to task 0492.)*
- [x] R2. Wan weights restore headless from the verified Drive cache. A pinned manifest `python/wan21-i2v-models.json` is restored through `comfyui_model_cache.restore` with the 0463 credential seam. The worker loads from the restored local directory. `colab drivemount` is no longer called for any jobType. An unavailable Drive cache falls back to the VM-local HF download and reports `cache: "local"`.
- [x] R3. Remote worker failures are diagnosable. On a nonzero `colab exec` exit, or on a zero exit with no `KK_COLAB_RESULT` line, the runner writes the full worker stdout+stderr (tail-capped at 1 MiB) to `<outputDir>/colab-<jobType>-worker.log`. The returned error names that path. The inline error stays bounded.

**Moved out (operator decision 2026-12-04):** the live MuseTalk proof (former R4) moved to task 0493 together with the missing MuseTalk VM bootstrap; fitting the Wan 600 s budget moved to task 0492.

**Out of scope:** step-distillation LoRAs or a different Wan checkpoint (new weight dependency; a follow-up only if R1 escalates); H3 credential delivery and the ComfyUI bootstrap (0463); refresh-token flows; a paid Drive or Colab tier change; billing API queries.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Wan worker honours the perf knobs (req: R1)
  Given `KK_WAN21_OFFLOAD=none` and `KK_WAN21_STEPS=20`
  When the worker builds the pipeline with a stubbed diffusers module
  Then `enable_model_cpu_offload` is not called, the pipe moves to `cuda`, and `num_inference_steps` is 20
  And with the env unset, offload is `model` and steps take the spike-chosen default
  (observed by `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py`)

Scenario: AC2 — The live spike chooses the defaults and a budget miss escalates (req: R1)
  Given one A100 session running the shipped `load_pipeline` / `render_clip` on one still
  When load and render are timed per offload mode and per steps in {20, 25, 40}
  Then the measurements and the chosen defaults are recorded in Solution
  And because no combination fits 600 000 ms for 3 stills, `.spur/run/0453-question.md` records the escalation and the deadline is unchanged
  (observed by operator run evidence cited in Testing)

Scenario: AC3 — No job type calls drivemount; Wan restores through the manifest cache (req: R2)
  Given a `wan21-i2v`, a `musetalk` and a `comfyui-minimax-h3` job against the fake `colab` stub
  When each runs
  Then no recorded argv contains `drivemount`
  And the Wan job uploads `wan21-i2v-models.json` with the support files and the Drive token to `COLAB_DRIVE_TOKEN_PATH`
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

Scenario: AC4 — Wan worker falls back to the local HF cache when Drive restore fails (req: R2)
  Given `drive_transport()` raises `DriveTransportError`
  When the worker chooses its weight source
  Then it loads `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers` from the hub and reports `cache: "local"`
  And on a successful restore it loads from the restored directory and reports `cache: "drive"`
  (observed by `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py`)

Scenario: AC5 — Failed worker output is kept in full (req: R3)
  Given the stub `colab exec` emits 5 000 chars of stderr and exits 1, and in a second case exits 0 with no result line
  When `runColabJob` finishes
  Then `<outputDir>/colab-<jobType>-worker.log` holds the complete stdout and stderr
  And the result error names the log path and stays at most 300 chars of excerpt
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-29T01:10:26.881Z

- **Fix the Wan timeout by raising the deadline?** Closed: no. The daily path uses `WAN21_DEFAULT_TIMEOUT_MS`. A miss escalates through `.spur/run/0453-question.md`, because a raise is an operator CCU decision.
- **Drop CPU offload outright on A100?** Closed: no. The memory footprint is estimated at or above 40 GB, so offload becomes `KK_WAN21_OFFLOAD=model|none` (default `model`) and the spike decides.
- **Which headless cache?** Closed: reuse 0458's manifest cache over the Drive REST API with 0463's token delivery. No new cache mechanism. The quota check at populate already refuses short Drive space.
- **Retire `drivemount` entirely?** Closed: yes. After 0463 (H3) and this task (Wan), no jobType needs the mount, and it is the source of the consent page during cron. MuseTalk and EchoMimic keep their VM-local caches.
- **Step-distillation LoRA?** Deferred, owner: operator. It is considered only if R1 escalates, since it is a new pinned weight dependency.
- **Portrait for R4.** Deferred to the operator. They supply the consented portrait per 0452 R1/R2. R4 blocks only its own AC.

#### Q&A entry — 2026-12-04T19:04:35.406Z

**Q (escalation 2, `.spur/run/0453-question.md`):** the live spike shows no knob combination fits 600 s for a 3-still Wan job on an A100-40GB (floor 748 s), and MuseTalk cannot run on a fresh VM because nothing bootstraps it. How to proceed?
**A (operator, 2026-12-04):** go with the recommendations and close 0453 — Wan stays opt-in (`video: off` default; Ken Burns is the daily editorial renderer), the budget fit moves to 0492 (step-distilled/smaller checkpoint), and the MuseTalk bootstrap plus live proof (former R4) move to 0493.

### Design

**What / why.** Make the shipped Colab Wan and avatar paths run live and unattended. Wan fits the daily budget, weights restore without browser consent, and failures leave full logs.

**Frozen names.**
- `KK_WAN21_OFFLOAD` (`model`|`none`, default `model`). This is worker env read in `load_pipeline` (`python/colab_wan21_i2v.py`). `none` gives `pipe.to("cuda")`.
- `KK_WAN21_STEPS` (exists) and `--seconds` (exists). Only their defaults change, set from the spike and recorded in Solution.
- `python/wan21-i2v-models.json`: a `comfyui_model_cache` schemaVersion 1 manifest. `repo: Wan-AI/Wan2.1-I2V-14B-480P-Diffusers`, a pinned `revision`, and one row per snapshot file.
- `WAN21_SUPPORT_FILES = ['wan21-i2v-models.json', 'comfyui_model_cache.py', 'drive_client.py']` (`src/visual-provider.ts`, mirroring `H3_SUPPORT_FILES:159`).
- The Wan provider sets `driveTokenPath` the same way 0463's H3 provider does. A missing token is **not** a refusal for Wan. It omits `driveTokenPath`, and the worker takes the local fallback.
- Runner: delete the `drivemount` stage (`colab-runner.ts:315-318`). Add `WORKER_LOG_MAX_BYTES = 1_048_576` and write `colab-${jobType}-worker.log` under `deps.outputDir` on both failure branches.

**Algorithm (Wan weight source).** In `choose_cache`, if a token file exists, run `restore(load_manifest(...), /content/kk-wan21, drive_transport())`. On success, `model_id = /content/kk-wan21` and `cache = "drive"`. On `CacheError` or `DriveTransportError`, use the hub id and `cache = "local"`. The worker never prints the token.

**Anti-patterns.**
- Do not raise `WAN21_DEFAULT_TIMEOUT_MS`.
- Do not add a new cache module or a second Drive client.
- Do not keep `drivemount` "just in case".
- Do not log the worker log's content inline beyond the bounded excerpt.
- Do not write logs into the works-root ledger directory.
- Do not touch 0463's H3 credential or bootstrap logic beyond reusing it.

**Primary files.** `plugins/generations/video-gen/python/colab_wan21_i2v.py`, `python/wan21-i2v-models.json` (new), `src/colab-runner.ts`, `src/visual-provider.ts`, `tests/colab-runner.test.ts`, `tests/colab-fallback.test.ts`, `python/tests/test_colab_wan21_i2v.py` (new), `README.md` (Wan cache and log path).

**Dependencies.** 0463: assumes `ColabJob.driveTokenPath`, `COLAB_DRIVE_TOKEN_PATH` and the H3 drivemount skip exist. This task generalizes the skip to removal and must not change 0463's H3 refusal semantics.

**Concurrency.** It edits the same runner and provider as 0463. Start after 0463 lands. No other worktrees or `wip` tasks (2026-11-28).

### Plan

- [x] **0.** Precondition: 0463 is merged (closed by `851d8a55`, before base `0d5932dd`). `bun scripts/bundle-plugins.ts` and the installed-package sync run with the live steps and at landing; this pass edited no `plugins/kk/{workflows,scripts}` file.
- [x] **1. (R3)** Write failing runner tests first (5 000-char stderr on exit 1 and on exit 0 with no marker → full log file, bounded error naming it). Implement the worker-log capture.
- [x] **2. (R2)** Write failing tests: no `drivemount` for any jobType; Wan uploads the manifest, support files and token. Pytest: restore success gives a local dir and `drive`; a transport error gives the hub id and `local`. Implement, then generate `wan21-i2v-models.json` from the pinned revision (`hf` CLI file list with sha256).
- [x] **3. (R1)** Write failing pytest for `KK_WAN21_OFFLOAD` and steps. Implement the knob. The defaults are the quality-first 40 steps and `model` offload until step 4 records the spike.
- [ ] **4. (R1, operator CCU)** Single-clip A100 timing spike over steps {40, 25, 20} × offload {model, none}. Record wall time, CU and a quality note in Solution. Set the defaults. Run the live 3-still job with no override and cite the ledger line. On a miss, write `.spur/run/0453-question.md` and stop.
- [ ] **5. (R4, operator-gated)** Live MuseTalk run with the consented portrait. Record the MP4, ffprobe output and the ledger line.
- [x] **6.** Update the README (Wan cache, worker log path, no drivemount). `bun run gate` is the pipeline's gate step.

### Solution

Change map of the implement pass (2026-12-04, worktree `run-0453-8ce8`, base `0d5932dd`). Tests were written first for every file below and were red before the implementation.

**R3 — a failed run keeps the worker's output (AC5)**

- `plugins/generations/video-gen/src/colab-runner.ts:244-282`: `workerLogPath` names `<outputDir>/colab-<jobType>-worker.log`; `tailBytes` keeps a byte-capped tail without splitting a UTF-8 character; `logSuffix` writes the log (header, `--- stdout ---`, `--- stderr ---`, each stream's last 1 MiB, `WORKER_LOG_MAX_BYTES` at `plugins/generations/video-gen/src/colab-runner.ts:125`) and returns the error suffix. The plugin has no logger, so an unwritable log is reported on the returned error (`; worker log could not be written to <path>: <reason>`) instead of a console line — the `no-console-output` rule rejects one, and a diagnostic must never mask the worker failure.
- `plugins/generations/video-gen/src/colab-runner.ts:571-576`: both failure paths (nonzero `exec` exit; exit 0 without a `KK_COLAB_RESULT` line) append the suffix. Nothing is written on success. The inline error keeps its 300-char excerpt; only the log file holds the frames.
- Tests: `plugins/generations/video-gen/tests/colab-runner.test.ts:669-756` (complete log, 1 MiB cap per stream, multi-byte cut, unwritable log, nothing on success).

**R2 — Drive cache by manifest, no `drivemount` (AC3)**

- `plugins/generations/video-gen/src/colab-runner.ts:554-557`: the `colab drivemount` stage is removed for every job type. The CLI's mount needs a per-VM browser consent that no cron run can give; `KK_COLAB_CACHE_DIR` is still forwarded so a worker can probe.
- `plugins/generations/video-gen/src/visual-provider.ts:75-111`: `WAN21_SUPPORT_FILES` (`wan21-i2v-models.json`, `comfyui_model_cache.py`, `drive_client.py`) is staged beside the worker; the Drive token is staged only when `KK_DRIVE_TOKEN_FILE` or `~/.config/kk/drive-token.json` exists; `KK_DRIVE_CACHE_FOLDER_ID` is forwarded when non-blank. Unlike H3, a missing token is not a refusal — the daily run never depends on the Drive cache.
- `plugins/generations/video-gen/python/wan21-i2v-models.json`: 34 rows, 90.10 GB, one revision `b184e23a8a16b20f108f727c902e769e873ffc73` of `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers`, listed from the HF tree. Paths are disjoint from `comfyui-h3-models.json`, so both snapshots share one Drive folder.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:73-92`: `restore_from_drive` runs `comfyui_model_cache.restore(load_manifest(...), /content/kk-wan21, drive_transport())` after `chmod 0o600` on the staged token; `choose_weights` returns `("/content/kk-wan21", "drive")`, or the hub id and `"local"` when no token was staged or any restore, transport or staging failure occurred. `choose_hf_home` (`:57-70`) never puts the hub cache on a Drive path.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:170-190`: `main` restores Drive-first and deletes the staged token in `finally`.
- Tests: `plugins/generations/video-gen/tests/colab-runner.test.ts:621-667`, `plugins/generations/video-gen/tests/colab-fallback.test.ts:243-286`, `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:48-213` (9 tests, faked `torch`/`diffusers`/`transformers`).

**R1 — perf knobs (AC1)**

- `plugins/generations/video-gen/python/colab_wan21_i2v.py:35-42` and `:95-113`: `KK_WAN21_STEPS` (default 40) and `KK_WAN21_OFFLOAD` = `model` | `none` (default `model`). An invalid offload value exits 2 through `parser.error`, because argparse does not validate a default it took from the environment; a blank env value counts as unset everywhere.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:115-125`: `offload=none` moves the pipeline to CUDA, otherwise `enable_model_cpu_offload()`.
- The 600 000 ms budget is unchanged (`plugins/generations/video-gen/src/visual-provider.ts:73`). A miss escalates; it never raises the budget.

**Docs and script**

- `plugins/generations/video-gen/README.md:214-245`: no job type mounts Drive, Wan2.1 weight source, perf knobs, failed-run worker log; the Drive-credential gap table row now says no worker reads `drivemount`.
- `plugins/generations/video-gen/setup.md:86-116`: new §5a Wan2.1 snapshot (download, revision pin, `bun run wan21:cache:populate`), runner and token-handling bullets.
- `package.json:53`: `wan21:cache:populate` mirrors `h3:cache:populate` over the Wan manifest.

**Verification run in this pass**

- `bun test plugins/generations/video-gen/tests/colab-runner.test.ts` → 30 pass, 0 fail; `tests/colab-fallback.test.ts` + `tests/h3-provider.test.ts` → 21 pass.
- `pytest tests/` in `plugins/generations/video-gen/python` → 42 passed, 4 subtests; `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'` → `OK`, 42 tests.
- `spur task gate 0453 light` → PASS (10 changed files; format-lint:changed, rules:pre, typecheck, related tests; the run-scoped receipt `.spur/run/0453-check-receipt.json` was LOST with the batch worktree, so this tree does not retain it).
- `bun run test-pre-check` → all 60 rules pass.
- Probe, worker (flat staging, faked ML modules): `KK_COLAB_SUPPORT_DIR=<staged> KK_DRIVE_TOKEN_FILE=<staged>/kk-drive-token.json KK_COLAB_CACHE_DIR=/content/drive/MyDrive/kk-video-cache python colab_wan21_i2v.py --images a.png --out-dir <tmp>` → `KK_COLAB_RESULT {"cache": "drive", …, "videos": 1}`, exit 0, restore destination `/content/kk-wan21`, token deleted.
- Probe, script: `bun run wan21:cache:populate` without `KK_DRIVE_CACHE_FOLDER_ID` → exit 127 naming the variable; without `KK_WAN21_MODELS_DIR` → exit 127 naming it; with both and no Drive token → exit 1, "mint a fresh Drive token and re-run", nothing uploaded.
- Probe, CLI surface: not-applicable (no `kk` verb or flag changed).

**Not done in this pass (operator-gated, Plan steps 4 and 5)**

- The single-clip A100 timing spike over steps {40, 25, 20} × offload {model, none}, the live 3-still run with no override, and the live MuseTalk proof spend Colab compute units, which this pass has no authorization to spend. The defaults above are the quality-first values (40 steps, model offload) until the spike records otherwise. One operator question is parked in `.spur/run/0453-question.md`.
- `bun scripts/bundle-plugins.ts` and the installed-package sync run at landing, not here: a worktree bundle would be regenerated by the rebase anyway.

**Live spike (Plan 4, Option A, 2026-12-04).** One A100-SXM4-40GB session 18:08:37Z → 18:48:12Z (~40 min, ~6.3 CU
at the measured 9.59 CU/h; balance 199.00 → 193.64 at stop, lagging). Shipped code paths, one still, 432×768×33:

- Hub download 90.1 GB: 253 s. `offload=none`: OOM at load. `offload=model`: load 304 s; render 20/25/40 steps =
  148/166/234 s, peak 32.5 GiB. 40 steps drifted into a hallucinated cut; 20/25 steady.
- 3-still floor = 748 s (warm, best knobs) > 600 s → R1 escalated per its own clause: `.spur/run/0453-question.md`
  (escalation 2). Deadline untouched. Sessions 2/3 not run.
- Defaults chosen from the spike: `DEFAULT_STEPS = 25` (`plugins/generations/video-gen/python/colab_wan21_i2v.py:35`),
  offload stays `model`; README perf-knobs paragraph updated.
- Live-found bug fixed: stock Colab lacks `ftfy`, so every Wan render raised `NameError` in `prompt_clean`.
  `ensure_ftfy()` (`colab_wan21_i2v.py:115-128`) installs it before the weights; 3 tests written first; pytest 45 OK.
- R4 blocked by a shipped gap: `colab_musetalk.py:53-57` needs a prepared checkout that nothing bootstraps on a
  fresh VM. Portrait received (`.works/IMG_8968.png`); decision requested in the question file.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Live A100-40GB spike run on the shipped `load_pipeline`/`render_clip`: `.spur/run/0453-spike.log` (8 SPIKE lines: hub 253 s, offload=none OOM, load 304 s, 148/166/234 s at 20/25/40 steps). Spike-chosen default `plugins/generations/video-gen/python/colab_wan21_i2v.py:35` (25 steps; offload stays `model`, `plugins/generations/video-gen/python/colab_wan21_i2v.py:141`). Budget unchanged `plugins/generations/video-gen/src/visual-provider.ts:73`. No combination fits (3-still floor 748 s) → escalation filed in `.spur/run/0453-question.md`, operator decision recorded in Q&A; follow-up 0492. Live-found `ftfy` defect fixed: `plugins/generations/video-gen/python/colab_wan21_i2v.py:115`, `plugins/generations/video-gen/python/colab_wan21_i2v.py:190`. |
| R2 | MET | No drivemount: `plugins/generations/video-gen/src/colab-runner.ts:556`. Restore or hub fallback: `plugins/generations/video-gen/python/colab_wan21_i2v.py:73`, `plugins/generations/video-gen/python/colab_wan21_i2v.py:83`. Manifest `plugins/generations/video-gen/python/wan21-i2v-models.json`. Tests `plugins/generations/video-gen/tests/colab-runner.test.ts:622`, `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:86`, `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:105`. |
| R3 | MET | `plugins/generations/video-gen/src/colab-runner.ts:270` (worker log, 1 MiB tail, now query-stripped via `plugins/generations/video-gen/src/colab-runner.ts:288`) wired into both failure branches `plugins/generations/video-gen/src/colab-runner.ts:573`, `plugins/generations/video-gen/src/colab-runner.ts:578`. Tests `plugins/generations/video-gen/tests/colab-runner.test.ts:673`, `plugins/generations/video-gen/tests/colab-runner.test.ts:693`, `plugins/generations/video-gen/tests/colab-runner.test.ts:704`. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:120` and `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:134` (env-unset default now the spike-chosen 25, `model`); unittest 45 OK this run. |
| AC2 | MET | command | Live spike `.spur/run/0453-spike.log` (A100-40GB, 18:23–18:47Z 2026-12-04, session stopped 18:48:12Z); measurements and chosen defaults in Solution; escalation `.spur/run/0453-question.md`; deadline unchanged `plugins/generations/video-gen/src/visual-provider.ts:73`. |
| AC3 | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts:580` and `plugins/generations/video-gen/tests/colab-runner.test.ts:622`; colab-runner 31 pass / 0 fail this run. |
| AC4 | MET | test | `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:86`, `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:105`, `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py:218`. |
| AC5 | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts:673` (exit 1) and `plugins/generations/video-gen/tests/colab-runner.test.ts:704` (exit 0, no marker); log path and bounded error asserted. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature D9; predecessors 0451, 0452 (force-done, live residuals here); dependency 0463 (D91, credential seam); cache 0458.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:57,71`, `src/visual-provider.ts:72`, `src/colab-runner.ts:216,315-318,332-333`, `python/comfyui_model_cache.py:106-158,213`, `plugins/kk/scripts/daily-stages.ts:3270`.

### History

- 2026-11-29T01:10:35.973Z backlog → todo (system)
- 2026-12-04T19:08:46.572Z todo → wip (system)
- 2026-12-04T19:08:47.856Z wip → testing (system)
- 2026-12-04T19:08:49.161Z testing → done (system)

