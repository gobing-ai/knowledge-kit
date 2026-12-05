---
schema_version: 1
name: Bootstrap the fresh Colab VM for H3 and run the deferred live cold/warm rehearsal
status: done
template: feature-impl
created_at: 2026-11-29T00:29:08.944Z
updated_at: "2026-12-04T06:53:15.074Z"
feature_id: D91

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 6
done_forced: "false"
done_reason: unforced close
---

## 0463. Bootstrap the fresh Colab VM for H3 and run the deferred live cold/warm rehearsal

### Background

Follow-up to 0459 (done, verdict PARTIAL: R1 MET; R2/AC1 PARTIAL). 0459 shipped the pinned MiniMax H3 ComfyUI graph, the verified Drive weight cache (`comfyui_model_cache.py` + `drive_client.py`, task 0458) and support-file staging. The live cold/warm rehearsal was deferred here because a fresh Colab VM cannot run the H3 worker yet: it has no Drive credential and no ComfyUI checkout. The operator procedure is `plugins/generations/video-gen/README.md` §5c.

**Refine corrections (2026-11-28)**
- Claim: the only bootstrap gaps are the Drive credential and the ComfyUI checkout. → Verified: there is a third. `index.ts:281` defaults every GPU job, H3 included, to `KK_COLAB_CACHE_DIR=/content/drive/MyDrive/kk-video-cache`. As a result, `colab-runner.ts:315-318` runs `colab drivemount`, which needs per-VM browser consent (0451 done_reason, 2026-11-27) and opens a page on the operator desktop. H3 never reads the mount, because it restores through the Drive REST API. → Resolution: R1 now also covers H3 jobs not calling `drivemount`.
- Claim: README §5c's fix puts the token at the VM's `~/.config/kk/drive-token.json`. → Verified: the only upload path proven in code is `COLAB_SUPPORT_DIR` (`colab-runner.ts:323`). Whether `colab upload` creates parent dirs under `~/.config` is unverified. → Resolution: freeze the remote path at `/content/kk-support/drive-token.json`, point `KK_DRIVE_TOKEN_FILE` at it (`drive_client.py:23,30` already honours the override), and update the README §5c row in the same change.
- Claim: worker env forwarding exists. → Verified: `buildColabArgv` passes env as `--env K=V` argv (`colab-runner.ts`), so anything forwarded there is visible in the process table. → Resolution: the folder ID (not a secret) is forwarded as env. The token is moved only by file upload and never appears in argv.

### Requirements

- [x] R1. For a `comfyui-minimax-h3` job the runner uploads the operator's Drive token file to `/content/kk-support/drive-token.json` and forwards `KK_DRIVE_TOKEN_FILE` and `KK_DRIVE_CACHE_FOLDER_ID` as worker env. It skips `colab drivemount`. A missing local token or folder ID refuses before `colab new`, so no CCU is spent. No token content reaches argv, a log, a receipt, the ledger or an error string.
- [x] R2. When `$KK_COMFYUI_ROOT/main.py` is absent, the H3 worker clones `Comfy-Org/ComfyUI`, checks out the commit pinned in `comfyui-h3-i2v-api.json` (`comfyui.commit`) and runs `pip install -r requirements.txt` before starting ComfyUI. An existing checkout is reused untouched, and its HEAD is still reported as `comfyuiRuntimeCommit`. A failed clone, checkout or pip step exits nonzero with the failing step named. Weights still come only from the verified cache.
- [x] R3. Operator-gated live proof: one cold run plus one warm run on a new VM, on the named China runtime, per README §5c. Record `renderProvenance`, `verification.json`, ledger lines and ffprobe output for both runs. This closes 0459 R2/AC1.

**Out of scope:** the Wan2.1 and avatar `drivemount` path, and full worker stderr capture (both 0453); refresh-token minting or rotation (the operator supplies a valid token per README §5c, about 1 h); a paid Drive or Colab tier change; bumping the ComfyUI pin.

### Acceptance Criteria

```gherkin
Scenario: AC1 — H3 job receives the Drive credential without a mount or a leaked secret (req: R1)
  Given a local token file holding a sentinel `access_token` and `KK_DRIVE_CACHE_FOLDER_ID` set
  When `runColabJob` runs a `comfyui-minimax-h3` job against the fake `colab` stub
  Then the recorded argv contains `upload <token> /content/kk-support/drive-token.json` and `--env KK_DRIVE_TOKEN_FILE=/content/kk-support/drive-token.json` and `--env KK_DRIVE_CACHE_FOLDER_ID=<id>`
  And no recorded argv calls `drivemount`
  And the sentinel string appears in no argv, ledger line, result error or receipt
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

Scenario: AC2 — Missing Drive credential refuses before allocation (req: R1)
  Given no token file at `KK_DRIVE_TOKEN_FILE` (or the default path), or an empty `KK_DRIVE_CACHE_FOLDER_ID`
  When the H3 provider prepares a job
  Then it fails with an error naming the missing input
  And the `colab` stub records zero invocations
  (observed by `plugins/generations/video-gen/tests/h3-provider.test.ts`)

Scenario: AC3 — Worker bootstraps an absent ComfyUI checkout at the pin (req: R2)
  Given `KK_COMFYUI_ROOT` points at an empty directory and `git`/`pip` are stubbed
  When the worker's bootstrap runs
  Then it invokes clone, `checkout <comfyui.commit>` and `pip install -r requirements.txt` in that order
  And an existing `main.py` skips all three
  And a failing step exits 1 with that step named on stderr
  (observed by `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py`)

Scenario: AC4 — Live cold and warm H3 rehearsal is recorded (req: R3)
  Given the operator inputs from README §5c are supplied
  When the cold run and then a warm run on a new VM complete
  Then each run directory holds `renderProvenance` with `comfyuiCommit` equal to `comfyuiRuntimeCommit`, a `verification.json`, a ledger line and ffprobe output for a 1080x1920 h264 MP4
  And the warm run's `modelCache` shows a restore from Drive with no populate
  (observed by operator evidence under the run dirs, cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-29T01:09:05.083Z

- **Where does the token land on the VM?** Closed: `/content/kk-support/drive-token.json`, through the existing support upload. `~/.config/kk/` would need `colab upload` to create parent dirs, which is unproven. The worker `chmod 600`s the file before the first read and unlinks it in `finally`. The VM is the operator's own and is destroyed at `stop`.
- **Token in env or file?** Closed: file only. Env goes into `colab exec` argv (`--env K=V`) and is visible in the process table.
- **Should H3 keep `drivemount`?** Closed: no. H3 restores through the Drive REST API, and the mount only triggers a consent page. Wan/avatar `drivemount` retirement is owned by 0453 R2.
- **Refresh tokens?** Deferred, owner: operator. README §5c mints a short-lived ADC token per rehearsal. Unattended daily H3 needs a refresh flow, which is a new task once H3 enters the daily path.
- **Pip install cost on a cold VM.** Accepted. It is counted inside `H3_DEFAULT_TIMEOUT_MS` and measured in the R3 evidence. No prebuilt image is in scope.

### Design

**What / why.** A fresh Colab VM must run the H3 worker with no manual steps. The runner delivers the Drive credential, and the worker provisions ComfyUI from source. That lets the deferred 0459 live rehearsal run.

**Frozen names.**
- `ColabJob.driveTokenPath?: string` (`src/colab-runner.ts`). This is the local file to upload. When set, the runner uploads it after the inputs and support files, and merges the env.
- `export const COLAB_DRIVE_TOKEN_PATH = '/content/kk-support/drive-token.json'` (`src/colab-runner.ts`, next to `COLAB_SUPPORT_DIR`).
- Worker env: `KK_DRIVE_TOKEN_FILE` (already read by `drive_client.py:23`) and `KK_DRIVE_CACHE_FOLDER_ID` (already read by `drive_transport()`).
- Local resolution in the H3 provider (`src/visual-provider.ts`):
  - token path = `process.env.KK_DRIVE_TOKEN_FILE ?? ~/.config/kk/drive-token.json`;
  - folder = `options.env.KK_DRIVE_CACHE_FOLDER_ID ?? process.env.KK_DRIVE_CACHE_FOLDER_ID`.
  - Plugin env from `~/.config/kk/config.yaml` arrives as process env through `pluginEnvFromConfig` (`apps/cli/src/invoke.ts:73`), so there is no new config key.
- Worker: `ensure_comfyui(comfy_root: Path, repo: str, commit: str) -> None` in `python/colab_comfyui_h3.py`. It is called before `start_comfyui`, and `repo` and `commit` come from the graph's `comfyui.repo` / `comfyui.commit`.

**Algorithm.**
1. Provider `prepare`/`render`: if the token file is unreadable or the folder ID is empty, throw `video-gen: comfyui-minimax-h3 needs <name> (README §5c)` before `runJob`. The existing editorial fallback then handles it.
2. Runner: skip the `drivemount` stage when `job.jobType === 'comfyui-minimax-h3'`. Upload `driveTokenPath` to `COLAB_DRIVE_TOKEN_PATH`. Add `KK_DRIVE_TOKEN_FILE` and `KK_DRIVE_CACHE_FOLDER_ID` to `job.env` before `buildColabArgv`.
3. Worker `main`: `os.chmod(token, 0o600)` when present, `ensure_comfyui`, then the existing restore and render path. Unlink the token in `finally`.
4. `ensure_comfyui`: if `main.py` exists, return. Otherwise run `git clone https://github.com/<repo> <root>`, `git -C <root> checkout <commit>`, then `pip install -r requirements.txt`. Use `subprocess.run(check=False)`. A nonzero return goes to `fail("comfyui bootstrap <step> failed (exit N)")`.

**Anti-patterns.**
- Do not pass the token or its contents through `--env`, `KK_COLAB_ARGS`, stdout or the `KK_COLAB_RESULT` line.
- Do not echo the token path's contents in errors.
- Do not download weights inside `ensure_comfyui`.
- Do not `git pull` or re-checkout an existing checkout.
- Do not remove `drivemount` for `wan21-i2v` or the avatar jobs (0453).
- Do not add a refresh-token flow.

**Primary files.** `plugins/generations/video-gen/src/colab-runner.ts`, `src/visual-provider.ts`, `python/colab_comfyui_h3.py`, `tests/colab-runner.test.ts`, `tests/h3-provider.test.ts`, `python/tests/test_colab_comfyui_h3.py`, `README.md` §5c (gap table row and token path).

**Handoff.** 0453 R2 reuses `driveTokenPath` / `COLAB_DRIVE_TOKEN_PATH` and the `comfyui_model_cache` restore for Wan weights, then retires `drivemount` for the remaining jobTypes. 0453 R3 widens the runner's stderr capture. Both edit `colab-runner.ts` after this task lands.

**Concurrency.** No other worktrees. No `wip` task touches these files (2026-11-28). The uncommitted 0459 support-staging diff in the same files is the baseline and must be preserved.

### Plan

- [x] 0. Precondition: the 0459 support-staging changes in `colab-runner.ts`, `visual-provider.ts` and `colab_comfyui_h3.py` are committed or present in the tree. Run `bun scripts/bundle-plugins.ts` after the edits (AGENTS.md worktree note).
- [x] 1. (R1) Write failing tests first. `colab-runner.test.ts`: argv has the upload and the two `--env` flags, has no `drivemount` for H3, Wan still mounts, and the sentinel token appears nowhere. `h3-provider.test.ts`: a missing token or folder refuses with zero stub calls.
- [x] 2. (R1) Implement `driveTokenPath`, `COLAB_DRIVE_TOKEN_PATH`, the H3 drivemount skip and the provider resolution. Make the tests green.
- [x] 3. (R2) Write failing pytest cases for `ensure_comfyui`: absent checkout gives three ordered calls; present gives none; each failing step exits 1 naming the step. Also cover the chmod and unlink of the token in `main`. Then implement.
- [x] 4. Update the README §5c gap table (token path is `/content/kk-support/drive-token.json`; H3 skips the mount). Run `bun run gate`.
- [ ] 5. (R3, operator-gated) Operator supplies the five README §5c inputs. Run `comfyui_model_cache.py populate`, then the cold run, then the warm run on a new VM. Capture `renderProvenance`, `verification.json`, ledger lines and ffprobe output. Record them in Testing via verify.

### Solution

- `plugins/generations/video-gen/src/colab-runner.ts`: Added `COLAB_DRIVE_TOKEN_PATH = '/content/kk-support/drive-token.json'` and `ColabJob.driveTokenPath`. `buildColabArgv` injects `KK_DRIVE_TOKEN_FILE=COLAB_DRIVE_TOKEN_PATH` when `driveTokenPath` is set; `runReservedJob` skips `colab drivemount` for `comfyui-minimax-h3` and uploads `driveTokenPath` to `COLAB_DRIVE_TOKEN_PATH`.
- `plugins/generations/video-gen/src/visual-provider.ts`: `createComfyuiH3Provider` resolves `KK_DRIVE_TOKEN_FILE` (default `~/.config/kk/drive-token.json`) and `KK_DRIVE_CACHE_FOLDER_ID`, throwing before `runJob` if either is missing/unreadable, and forwards them via `driveTokenPath` and `env`.
- `plugins/generations/video-gen/python/colab_comfyui_h3.py`: Added `ensure_comfyui(comfy_root, repo, commit)` to clone, checkout, and `pip install -r requirements.txt` when `main.py` is absent (reusing existing checkouts untouched and failing with `comfyui bootstrap <step> failed (exit N)` on nonzero exit). `main` `chmod 600`s `KK_DRIVE_TOKEN_FILE` when present and unlinks it in `finally`.
- `plugins/generations/video-gen/README.md`: Updated §5c gap table to record `/content/kk-support/drive-token.json` upload, `chmod 600` + `unlink`, and `drivemount` skip for H3.
- Tests: Added R1/AC1–AC2 coverage in `plugins/generations/video-gen/tests/colab-runner.test.ts` and `h3-provider.test.ts`, and R2/AC3 coverage in `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py`.
- Note on R3: Operator-gated live Colab cold/warm rehearsal (Step 5 / AC4) cannot run unattended without operator credentials/Colab login.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/src/colab-runner.ts:121` (COLAB_DRIVE_TOKEN_PATH, flat under /content since 20e37f3a), `plugins/generations/video-gen/src/colab-runner.ts:177` (KK_DRIVE_TOKEN_FILE env), `plugins/generations/video-gen/src/colab-runner.ts:516-525` (H3 drivemount skip + token upload); `bun test tests/colab-runner.test.ts tests/h3-provider.test.ts` 33 pass 0 fail (2026-12-04); proven live by the two L4 runs below |
| R2 | MET | `plugins/generations/video-gen/python/colab_comfyui_h3.py:122` (ensure_comfyui), `plugins/generations/video-gen/python/colab_comfyui_h3.py:302` (chmod 600), `plugins/generations/video-gen/python/colab_comfyui_h3.py:326` (unlink in finally); python unittest 33 OK (2026-12-04); live cold VM bootstrapped ComfyUI 5f0d863a (renderProvenance below) |
| R3 | MET | Cold + warm live runs PASS (AC4 row) on the named China runtime: operator Mac mini (mac.lan, macOS arm64), direct egress to Colab/Drive/GitHub, no proxy, 2026-12-04; operator confirmed 2026-12-04 that this host is the intended setup (README §5c item 5). GPU was L4, not the README's A100: Colab answered every A100 assign with 503 Service Unavailable; AC4 names no GPU class |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts:578` (H3 Drive credential delivery: upload argv, --env, no drivemount, secret absent), `plugins/generations/video-gen/tests/colab-runner.test.ts:242` (failed upload reported from stdout, proxy token stripped) |
| AC2 | MET | test | `plugins/generations/video-gen/tests/h3-provider.test.ts:135-177` (missing token / empty folder ID refused before runJob) |
| AC3 | MET | test | `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:196-289` (bootstrap order, step failures, chmod 600 + unlink); live cold VM bootstrap succeeded |
| AC4 | MET | command | operator run dir `.works/kk-video-generate/h3-rehearsal/runs/h3-cold-12040445-L4/verification.json` line 1 and `.works/kk-video-generate/h3-rehearsal/runs/h3-warm-12040551-L4/verification.json` line 1: status PASS, h264 1080x1920 30fps aac 12.011s; ffprobe of both `video.mp4`: codec_name=h264 width=1080 height=1920 r_frame_rate=30/1 duration=12.011; `content.json` renderProvenance both runs: cache drive, comfyuiCommit = comfyuiRuntimeCommit = 5f0d863aa0c52425ff27d48747bc45f9ab83c454, modelCache verified true restored 4; warm run on a new VM restored from Drive with no populate; `.works/colab-ccu-ledger.jsonl` settle lines L4 808.67s (cold, 04:45:58-04:59:57Z) and 688.92s (warm, 05:51:38-06:03:37Z), status ok; populate receipt `.spur/run/0463-populate-receipt.json` line 1: 3 objects uploaded, 19103462543 bytes (4th already cached) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature D91; predecessor 0459 (done, PARTIAL, deferred here); Drive cache 0458.
- `plugins/generations/video-gen/README.md` §5b–§5c (operator procedure).
- `plugins/generations/video-gen/src/colab-runner.ts:315-323` (drivemount + support upload), `python/drive_client.py:23-49`, `python/colab_comfyui_h3.py:122-126` (checkout refusal).
- Dependent: 0453 (reuses the credential seam).

### History

- 2026-11-29T01:10:35.219Z backlog → todo (system)
- 2026-12-03T02:48:00.192Z todo → wip (system)
- 2026-12-04T06:52:55.687Z wip → testing (system)
- 2026-12-04T06:53:14.937Z testing → done (system)

