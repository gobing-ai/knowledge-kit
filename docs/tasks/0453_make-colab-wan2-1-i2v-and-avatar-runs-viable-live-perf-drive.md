---
schema_version: 1
name: Make Colab Wan2.1 I2V and avatar runs viable live (perf, Drive cache, live MuseTalk proof)
status: todo
template: feature-impl
created_at: 2026-11-28T02:45:19.738Z
updated_at: "2026-12-04T08:13:51.308Z"
feature_id: D9

dependencies: ["0463"]
ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 10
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

- [ ] R1. A 3-still `wan21-i2v` job on an A100 completes within `WAN21_DEFAULT_TIMEOUT_MS` (600 000 ms) and produces 3 clips. The defaults for steps, clip seconds and offload are chosen from a recorded single-clip timing spike. The ledger line (existing) is cited as CU evidence. If no knob combination meets the budget at acceptable quality, the implementer stops with `.spur/run/0453-question.md` instead of raising the deadline.
- [ ] R2. Wan weights restore headless from the verified Drive cache. A pinned manifest `python/wan21-i2v-models.json` is restored through `comfyui_model_cache.restore` with the 0463 credential seam. The worker loads from the restored local directory. `colab drivemount` is no longer called for any jobType. An unavailable Drive cache falls back to the VM-local HF download and reports `cache: "local"`.
- [ ] R3. Remote worker failures are diagnosable. On a nonzero `colab exec` exit, or on a zero exit with no `KK_COLAB_RESULT` line, the runner writes the full worker stdout+stderr (tail-capped at 1 MiB) to `<outputDir>/colab-<jobType>-worker.log`. The returned error names that path. The inline error stays bounded.
- [ ] R4. Operator-gated live proof: one MuseTalk presenter run (EchoMimicV2 optional) with an operator-consented portrait produces a composited avatar video (0452 R1/R2 live proof).

**Out of scope:** step-distillation LoRAs or a different Wan checkpoint (new weight dependency; a follow-up only if R1 escalates); H3 credential delivery and the ComfyUI bootstrap (0463); refresh-token flows; a paid Drive or Colab tier change; billing API queries.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Wan worker honours the perf knobs (req: R1)
  Given `KK_WAN21_OFFLOAD=none` and `KK_WAN21_STEPS=20`
  When the worker builds the pipeline with a stubbed diffusers module
  Then `enable_model_cpu_offload` is not called, the pipe moves to `cuda`, and `num_inference_steps` is 20
  And with the env unset, offload is `model` and steps take the spike-chosen default
  (observed by `plugins/generations/video-gen/python/tests/test_colab_wan21_i2v.py`)

Scenario: AC2 — Live 3-still Wan job fits the default budget (req: R1)
  Given the spike-chosen defaults and an A100 session
  When the daily `editorial-wan` path renders 3 stills with no timeout override
  Then the job returns 3 clips within 600 000 ms, `fallbackUsed` is false, and a ledger line records `estimatedCcu`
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

Scenario: AC6 — Live MuseTalk presenter run is recorded (req: R4)
  Given an operator-consented portrait and episode audio
  When the avatar mode renders through Colab MuseTalk on T4
  Then a composited 1080x1920 MP4 with `renderProvider: 'musetalk'` and a ledger line exist
  (observed by operator run evidence cited in Testing)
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
- `spur task gate 0453 light` → PASS (10 changed files; format-lint:changed, rules:pre, typecheck, related tests; receipt `.spur/run/0453-check-receipt.json`).
- `bun run test-pre-check` → all 60 rules pass.
- Probe, worker (flat staging, faked ML modules): `KK_COLAB_SUPPORT_DIR=<staged> KK_DRIVE_TOKEN_FILE=<staged>/kk-drive-token.json KK_COLAB_CACHE_DIR=/content/drive/MyDrive/kk-video-cache python colab_wan21_i2v.py --images a.png --out-dir <tmp>` → `KK_COLAB_RESULT {"cache": "drive", …, "videos": 1}`, exit 0, restore destination `/content/kk-wan21`, token deleted.
- Probe, script: `bun run wan21:cache:populate` without `KK_DRIVE_CACHE_FOLDER_ID` → exit 127 naming the variable; without `KK_WAN21_MODELS_DIR` → exit 127 naming it; with both and no Drive token → exit 1, "mint a fresh Drive token and re-run", nothing uploaded.
- Probe, CLI surface: not-applicable (no `kk` verb or flag changed).

**Not done in this pass (operator-gated, Plan steps 4 and 5)**

- The single-clip A100 timing spike over steps {40, 25, 20} × offload {model, none}, the live 3-still run with no override, and the live MuseTalk proof spend Colab compute units, which this pass has no authorization to spend. The defaults above are the quality-first values (40 steps, model offload) until the spike records otherwise. One operator question is parked in `.spur/run/0453-question.md`.
- `bun scripts/bundle-plugins.ts` and the installed-package sync run at landing, not here: a worktree bundle would be regenerated by the rebase anyway.

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Feature D9; predecessors 0451, 0452 (force-done, live residuals here); dependency 0463 (D91, credential seam); cache 0458.
- `plugins/generations/video-gen/python/colab_wan21_i2v.py:57,71`, `src/visual-provider.ts:72`, `src/colab-runner.ts:216,315-318,332-333`, `python/comfyui_model_cache.py:106-158,213`, `plugins/kk/scripts/daily-stages.ts:3270`.

### History

- 2026-11-29T01:10:35.973Z backlog → todo (system)

