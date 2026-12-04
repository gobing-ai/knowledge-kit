---
schema_version: 1
name: Bootstrap MuseTalk on a fresh Colab VM and prove the avatar run live
status: todo
template: feature-impl
created_at: 2026-12-04T19:04:02.250Z
updated_at: "2026-12-04T21:43:55.971Z"
feature_id: D9

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 10
---

## 0493. Bootstrap MuseTalk on a fresh Colab VM and prove the avatar run live

### Background

Follow-up from 0453 (operator decision 2026-12-04; former 0453 R4/AC6). The runner allocates a fresh Colab VM per job, but
`plugins/generations/video-gen/python/colab_musetalk.py` assumes a prepared MuseTalk checkout with weights already on it:
`render_presenter` raises `FileNotFoundError` when `<repo>/scripts/inference.py` is absent (`colab_musetalk.py:54-55`), and `main`
defaults the repo to `$HF_HOME/musetalk-repo` (`colab_musetalk.py:94`), which nothing creates. Every `avatar` / `hybrid-pip` run
with `provider: musetalk` therefore fails on a fresh VM (it exits nonzero by design — avatar modes have no fallback,
`plugins/generations/video-gen/src/index.ts:177-178`).

MuseTalk upstream (`TMElyralab/MuseTalk`, main at `c7513c27150a86d8c11222a5058940269fd06196`, 2026-11-30) needs:
- Python 3.10, `torch==2.0.1` / torchvision 0.15.2 / torchaudio 2.0.2 (cu118), its `requirements.txt` pins (`diffusers==0.30.2`,
  `transformers==4.39.2`, `numpy==1.23.5`, `tensorflow==2.12.0`, `accelerate==0.28.0`, `huggingface_hub==0.30.2`, …) and
  `mim install mmengine "mmcv==2.0.1" "mmdet==3.1.0" "mmpose==1.1.0"` (README) — incompatible with stock Colab's Python/torch, hence an
  isolated env.
- Inference weights per `download_weights.sh`: `TMElyralab/MuseTalk` `musetalkV15/{unet.pth,musetalk.json}` (3.4 GB),
  `stabilityai/sd-vae-ft-mse`, `openai/whisper-tiny`, `yzd-v/DWPose` `dw-ll_ucoco_384.pth`, face-parse-bisent `79999_iter.pth` (gdown)
  plus `resnet18-5c106cde.pth` (download.pytorch.org). Sources: https://github.com/TMElyralab/MuseTalk (README, requirements.txt,
  download_weights.sh).

The operator-consented portrait is `.works/IMG_8968.png` (3088×1736 landscape, frontal, well lit — checked in 0453).

**Refine corrections (2026-12-04)**
- "Captured from the creation title" stub → replaced with the verified gap (`colab_musetalk.py:54-55`, `:94`) and the upstream requirements above.
- R1 "weights restored from the Drive cache or the hub" → the inference weight set is ~4.5 GB from five sources (three are not HF repos), while `comfyui_model_cache` takes exactly one `repo`+`revision` per manifest (`comfyui_model_cache.py:22`). At 0453's measured hub rate (90 GB in 253 s) the HF part downloads in seconds, so the Drive weight cache is dropped: weights download from pinned sources with sha256 checks. The real cost is the env build; R1 now says so.
- `download_weights.sh` also fetches MuseTalk v1.0 and `ByteDance/LatentSync` `latentsync_syncnet.pt` (1.49 GB) → both are unused by v15 inference (the worker passes `--version v15`, `colab_musetalk.py:72`); excluded.
- R2 crop → the crop is operator-side input prep (a new file under `.works/`), not product code; `hostPortraitPath` accepts any png/jpg/webp (README §request).

### Requirements

- [ ] R1. `colab_musetalk.py` bootstraps what it needs on a fresh VM when no prepared checkout is given: a MuseTalk checkout pinned to commit `c7513c27150a86d8c11222a5058940269fd06196`, an isolated Python 3.10 env with upstream's pins (torch 2.0.1 cu118, `requirements.txt`, mmengine / mmcv 2.0.1 / mmdet 3.1.0 / mmpose 1.1.0), and the v15 inference weights from pinned sources verified by sha256; inference runs with the env's interpreter, not the kernel's. An existing `--repo` / `KK_MUSETALK_REPO` checkout with weights skips the bootstrap.
- [ ] R2. Operator-gated live proof (moved from 0453 R4): one `avatar` run with `provider: musetalk` on a T4, using a 9:16 crop of `.works/IMG_8968.png` saved as a new file (original untouched), produces a composited presenter video inside `MUSETALK_DEFAULT_TIMEOUT_MS` (600 000 ms); the CCU ledger line is cited as CU evidence. A budget miss is escalated (operator question), never absorbed by raising the timeout.
- [ ] R3. Every bootstrap failure (clone, env build, package install, weight download, checksum mismatch) exits nonzero with a `musetalk: bootstrap failed: <step>: …` stderr line, so the runner's worker log and bounded error (0453 R3, `colab-runner.ts:270`) carry it; avatar modes keep no fallback.

Out of scope: EchoMimicV2 bootstrap; a Drive weight cache or a cached env tarball (only via the R2 escalation); hybrid-pip live proof; changing portrait handling in product code; realtime inference.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A fresh VM is bootstrapped before inference (req: R1)
  Given no `--repo`, no `KK_MUSETALK_REPO` and no checkout at the default root
  When the worker runs with `subprocess.run` and the downloader stubbed
  Then it clones the pinned commit, creates the Python 3.10 env, installs the pinned packages, fetches every v15 weight to its upstream path and verifies its sha256
  And inference is invoked with the env's python and `cwd` at the checkout
  (observed by `plugins/generations/video-gen/python/tests/test_colab_musetalk.py`)

Scenario: AC2 — A prepared checkout skips the bootstrap (req: R1)
  Given `--repo` pointing at a directory with `scripts/inference.py` and all weight files present
  When the worker runs
  Then no clone, env build or download is attempted
  (observed by `plugins/generations/video-gen/python/tests/test_colab_musetalk.py`)

Scenario: AC3 — Bootstrap failures exit nonzero with the failing step named (req: R3)
  Given a stubbed clone failure, a stubbed install failure and a weight whose sha256 does not match
  When the worker runs each case
  Then it returns 1, prints `musetalk: bootstrap failed: <step>:` to stderr, and leaves no partial weight file at the final path
  (observed by `plugins/generations/video-gen/python/tests/test_colab_musetalk.py`)

Scenario: AC4 — The live avatar run produces a presenter video on a T4 (req: R2)
  Given the 9:16 crop of `.works/IMG_8968.png` and an episode hook audio
  When one `avatar` / `musetalk` job runs on a fresh T4 VM through the runner
  Then it ends `ok` within 600 000 ms, `<date>_presenter.mp4` is composited into the final video, and the original portrait is byte-identical
  And bootstrap vs inference time are recorded in Solution; a miss is escalated in `.spur/run/0493-question.md`
  (observed by operator run evidence and the CCU ledger line cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-04T21:43:34.435Z

- **Closed (operator, 2026-12-04, via 0453 escalation 2):** the MuseTalk bootstrap plus the live proof live here; 0453 closed without them.
- **Closed (refine, 2026-12-04):** no Drive weight cache for MuseTalk (~4.5 GB from five sources, hub-fast; the cache module is one-repo-per-manifest). Revisit only if AC4 shows download time matters.
- **Closed (refine, 2026-12-04):** the bootstrap lives inside `colab_musetalk.py` (the runner `exec --file`s one source; no `supportPaths` today for musetalk) rather than a new support module.
- **Closed (refine, 2026-12-04):** portrait crop is operator input prep, not code. Consent for `.works/IMG_8968.png` was given by the operator in the 0453 session.
- **Deferred (owner: operator, at AC4):** if bootstrap + inference exceeds 600 s on a T4, choose between a cached env tarball on Drive and a raised musetalk timeout — via `.spur/run/0493-question.md`.

### Design

**WHAT.** Make `colab_musetalk.py` self-sufficient on a fresh Colab VM: clone a pinned MuseTalk, build an isolated Python 3.10 env with upstream's pins, fetch and verify the v15 weights, then run upstream inference with that env's interpreter.

**WHY.** The runner never reuses a VM, so a "prepared checkout" never exists (`colab_musetalk.py:54-55`, `:94`); MuseTalk's pins (Python 3.10, torch 2.0.1, numpy 1.23.5, mmcv 2.0.1) cannot coexist with the Colab kernel's packages, so `sys.executable` cannot run it.

**WHERE (frozen names), all in `plugins/generations/video-gen/python/colab_musetalk.py`:**
- `MUSETALK_REPO_URL = "https://github.com/TMElyralab/MuseTalk.git"`, `MUSETALK_COMMIT = "c7513c27150a86d8c11222a5058940269fd06196"`.
- `BOOTSTRAP_ROOT = Path("/content/kk-musetalk")`; checkout at `BOOTSTRAP_ROOT / "repo"`, env at `BOOTSTRAP_ROOT / "venv"`.
- `PIP_PINS` (list of upstream pins, incl. `torch==2.0.1`, `torchvision==0.15.2`, `torchaudio==2.0.2` from `https://download.pytorch.org/whl/cu118`) and `MIM_PINS = ["mmengine", "mmcv==2.0.1", "mmdet==3.1.0", "mmpose==1.1.0"]`; requirements come from the pinned checkout's `requirements.txt`.
- `WEIGHTS: list[WeightFile]` — `WeightFile(relative_path, url, sha256)` (a `NamedTuple`), one per file under `<repo>/models/`: `musetalkV15/unet.pth`, `musetalkV15/musetalk.json`, `sd-vae/config.json`, `sd-vae/diffusion_pytorch_model.bin`, `whisper/{config.json,pytorch_model.bin,preprocessor_config.json}`, `dwpose/dw-ll_ucoco_384.pth`, `face-parse-bisent/79999_iter.pth`, `face-parse-bisent/resnet18-5c106cde.pth`. HF files use `https://huggingface.co/<repo>/resolve/<pinned revision>/<path>`; face-parse uses the upstream Google Drive id via `gdown` (installed into the venv); resnet18 uses its download.pytorch.org URL. sha256 values are measured once at implement time and frozen.
- `bootstrap(root: Path) -> tuple[Path, Path]` returns `(repo, python)`; steps named `clone`, `venv`, `pip`, `mim`, `weights` for R3 messages. Env build: `pip install uv` into the kernel, then `uv venv --python 3.10 <venv>` and `uv pip install --python <venv>/bin/python …` (uv fetches a standalone 3.10; Colab has no 3.10).
- `fetch_weight(weight, dest)` — stream to `dest.with_suffix(dest.suffix + ".part")`, verify sha256, `replace` into place; on mismatch delete the `.part` and raise. Use stdlib `urllib.request` + `hashlib` (same as `comfyui_model_cache.py`'s stdlib-only rule).
- `render_presenter(repo, python, portrait, audio, out_path)` — `python` replaces `sys.executable` (`colab_musetalk.py:65`); everything else unchanged.
- `main` — if `--repo`/`KK_MUSETALK_REPO` resolves to a checkout with `scripts/inference.py` and all `WEIGHTS` present, use it with `sys.executable` (prepared-VM path); else call `bootstrap(BOOTSTRAP_ROOT)`. Any bootstrap exception → `musetalk: bootstrap failed: <step>: <error>` on stderr, return 1. Remove the `$HF_HOME/musetalk-repo` default (`:94`). `choose_cache()` stays for HF_HOME.

**Algorithm (precedence).** Prepared checkout (explicit) > bootstrap. Weight already present with matching sha256 → skip (idempotent rerun on the same VM). No fallback renderer.

**Anti-patterns.** Do not install MuseTalk's pins into the kernel env. Do not `curl | bash` or run upstream `download_weights.sh` (it uses an unpinned mirror endpoint, `HF_ENDPOINT=https://hf-mirror.com`, and fetches the unused v1.0 and SyncNet weights). Do not add a Drive weight cache or an env tarball. Do not raise `MUSETALK_DEFAULT_TIMEOUT_MS` (`visual-provider.ts:312`). Do not touch EchoMimicV2 or the TS runner — a musetalk job already uploads only the worker, portrait and audio.

**Tests.** New `plugins/generations/video-gen/python/tests/test_colab_musetalk.py` (unittest, like `test_colab_wan21_i2v.py`), with `subprocess.run`, `urllib.request.urlopen` and `torch` stubbed — observes command order, interpreter, paths, checksum handling and exit codes. AC4 is the only live layer.

**Dependencies / handoff.** Builds on 0453 R3 (worker log + bounded error, `colab-runner.ts:270`). No `dependencies[]` needed (0453 is done). No dependents. Concurrency: no `wip` task touches these files (checked 2026-12-04). Environment risk for AC4: mmcv 2.0.1 needs a prebuilt wheel for torch 2.0 / cu118 (`https://download.openmmlab.com/mmcv/dist/cu118/torch2.0/index.html`); pass it as `--find-links` so it is never compiled from source on the VM.

### Plan

1. (R1) Pin the inputs: confirm `MUSETALK_COMMIT`; read the HF revision for each weight repo and measure each `WEIGHTS` sha256 (download once locally into the scratchpad, or read LFS oids from the hub); record them in the constants.
2. (R1, R3) Test first: write `python/tests/test_colab_musetalk.py` for AC1–AC3 (bootstrap order and interpreter, prepared-checkout skip, clone/install/checksum failures exit 1 with the step named, no `.part` left behind). Run red.
3. (R1, R3) Implement `bootstrap`, `fetch_weight`, the `render_presenter` interpreter swap and the `main` precedence in `colab_musetalk.py`; run the suite green (`python -m unittest` in `python/tests`).
4. (R2) Operator prep: crop `.works/IMG_8968.png` to 9:16 around the face into a new `.works/IMG_8968-9x16.png`; record both sha256 values to prove the original is untouched.
5. (R2) Live run, operator-gated CU (~1 T4 session, ~1 CU): one `avatar` / `musetalk` render through the runner with the crop. Record bootstrap vs inference timing, the worker log path if it fails, and the CCU ledger line. On a budget miss, write `.spur/run/0493-question.md` (Q&A deferred item) and stop.
6. Update the README provider section (fresh-VM bootstrap, timing); `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D9. Origin: task 0453 (Q&A operator decision 2026-12-04; `.spur/run/0453-question.md`, `.spur/run/0453-spike.log`).
- Code: `plugins/generations/video-gen/python/`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-04T21:43:55.971Z backlog → todo (system)

