---
schema_version: 1
name: Bootstrap MuseTalk on a fresh Colab VM and prove the avatar run live
status: wip
template: feature-impl
created_at: 2026-12-04T19:04:02.250Z
updated_at: "2026-12-05T08:17:58.706Z"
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

Change map of the implement pass (2026-12-05, worktree `runall-0492-0493-52e4`, base `2d4bc38d`). Tests were written first: `test_colab_musetalk.py` was red on the missing `WeightFile` before the worker existed.

**Status.** Plan items 1, 2, 3, 4 and 6 are delivered and checked offline. **Plan 5 — the live T4 run — is not run**: it is operator-gated (AC4), and this round stops at `.spur/run/0493-question.md`. Nothing here proves a MuseTalk run on a VM; it proves the worker does the right thing on a simulated one.

**Change map**

| File | Change |
| --- | --- |
| `plugins/generations/video-gen/python/colab_musetalk.py` | Rewritten around a self-sufficient fresh VM: `WEIGHTS` (11 pins, `:58`), `fetch_weight` (`:156`), `create_venv` (`:198`), `bootstrap` (`:215`), `is_prepared` (`:249`), `resolve_repo` (`:258`), `render_presenter` (`:278`, now runs upstream with the venv's python), `main` (`:299`). |
| `plugins/generations/video-gen/python/tests/test_colab_musetalk.py` | New: 7 tests against a recording fake of a fresh VM (`subprocess.run`, `urlopen`, `shutil.which`, `torch` replaced). |
| `plugins/generations/video-gen/README.md` | §5 lines 224–235 (the `musetalk` paragraph), §8 line 496 (the workers' test command). |

No TypeScript change. `MUSETALK_DEFAULT_GPU = 'T4'` and `MUSETALK_DEFAULT_TIMEOUT_MS = 600_000` are untouched (`src/visual-provider.ts:316-317`). No new repository dependency.

**What a fresh VM does (AC1)**

`bootstrap` runs five named steps in order and times each on stderr (`musetalk: bootstrap <step>: done in Ns`):

| Step | Runs |
| --- | --- |
| `clone` | `git clone https://github.com/TMElyralab/MuseTalk.git` → `git checkout --detach c7513c27…` into `/content/kk-musetalk/repo`. |
| `venv` | `apt-get update && apt-get install -y ffmpeg` **only if** `shutil.which("ffmpeg")` is None; `pip install uv`; `uv venv --python 3.10`. |
| `pip` | `uv pip install -r <repo>/requirements.txt` + the pins below, with `--find-links https://download.pytorch.org/whl/cu118/<torch\|torchvision\|torchaudio>/`. |
| `mim` | `uv pip install mmengine mmcv==2.0.1 mmdet==3.1.0 mmpose==1.1.0 --only-binary mmcv --find-links <openmmlab cu118/torch2.0.0 index>`, run from the root where `uv.toml` says `chumpy = ["pip"]`. |
| `weights` | The 11 files below: stream to `<path>.part`, verify sha256, replace. Never upstream's `download_weights.sh`. |

Then `render_presenter` runs `<venv>/bin/python -m scripts.inference --inference_config … --result_dir … --unet_model_path models/musetalkV15/unet.pth --unet_config models/musetalkV15/musetalk.json --version v15 --use_float16` from the checkout and moves `v15/<result_name>` to the requested output.

A failure in any step prints `musetalk: bootstrap failed: <step>: <cause>` and exits 1 before any inference; a hash mismatch leaves no `.part` and no file at the destination (AC3).

**Prepared checkouts (AC2)**

`resolve_repo` tries, in order: an explicit `--repo` / `KK_MUSETALK_REPO` (run with the kernel's `sys.executable`), then `/content/kk-musetalk/repo` with its own venv python. A candidate counts only when `scripts/inference.py` exists **and every pinned weight is present with its pinned sha256**; one missing or corrupted file means a full bootstrap, not trust. Hashing 4.48 GB is the price of that check (not timed offline).

**Pins**

Repo: `TMElyralab/MuseTalk`, commit `c7513c27150a86d8c11222a5058940269fd06196` (MIT, default branch `main`). Paths are relative to the checkout. `0493-pins-check.txt` cross-checks all 11: 7 against local file hashes, 4 against the hub's LFS oid.

| Path | Source | Bytes | sha256 |
| --- | --- | --- | --- |
| `models/musetalkV15/unet.pth` | `TMElyralab/MuseTalk@c9ac4cdc…` | 3,400,074,924 | `7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007` |
| `models/musetalkV15/musetalk.json` | `TMElyralab/MuseTalk@c9ac4cdc…` | 748 | `5b6923aee04d71692e0e9846c471e0a4ea07a4f686d39545e472bd4ba17e1b47` |
| `models/sd-vae/config.json` | `stabilityai/sd-vae-ft-mse@31f26fde…` | 547 | `92d3dfb746fca211a2c9e019e285f8597412211728dce3c5bcf4eda0f2d62e7e` |
| `models/sd-vae/diffusion_pytorch_model.bin` | `stabilityai/sd-vae-ft-mse@31f26fde…` | 334,707,217 | `1b4889b6b1d4ce7ae320a02dedaeff1780ad77d415ea0d744b476155c6377ddc` |
| `models/whisper/config.json` | `openai/whisper-tiny@169d4a43…` | 1,983 | `ffdccec4f3211f4c63310f2b7098f309fe70f3952cedc5e4d11e43f5b2379b98` |
| `models/whisper/pytorch_model.bin` | `openai/whisper-tiny@169d4a43…` | 151,095,027 | `9607f98a2b22d9e229ae43c52ecea79dcede9e0c5cfae67e8da6eda86d8aac1d` |
| `models/whisper/preprocessor_config.json` | `openai/whisper-tiny@169d4a43…` | 184,990 | `9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666` |
| `models/dwpose/dw-ll_ucoco_384.pth` | `yzd-v/DWPose@1a714410…` | 406,878,486 | `0d9408b13cd863c4e95a149dd31232f88f2a12aa6cf8964ed74d7d97748c7a07` |
| `models/face-parse-bisent/79999_iter.pth` | Google Drive id `154JgKpzCPW82qINcVieuPH3fZ2e0P812` (gdown) | 53,289,463 | `468e13ca13a9b43cc0881a9f99083a430e9c0a38abd935431d1c28ee94b26567` |
| `models/face-parse-bisent/resnet18-5c106cde.pth` | `download.pytorch.org/models/` | 46,827,520 | `5c106cde386e87d4033832f2996f5493238eda96ccf559d1d62760c4de0613f8` |
| `musetalk/utils/face_detection/detection/sfd/s3fd.pth` **(deviation 1)** | `www.adrianbulat.com/downloads/python-fan/` | 89,843,225 | `619a31681264d3f7f7fc7a16a42cbbe8b23f31a256f75a366e5a1bcd59b33543` |

Total 4,482,904,130 bytes (4.48 GB), plus the torch cu118 wheel (2,267,321,259 bytes) in the `pip` step.

| Environment | Pin |
| --- | --- |
| Python | 3.10 (`uv venv --python 3.10`) |
| torch / torchvision / torchaudio | `2.0.1+cu118` / `0.15.2+cu118` / `2.0.2+cu118` |
| mmcv | `2.0.1`, wheel only, from `download.openmmlab.com/mmcv/dist/cu118/torch2.0.0/index.html` |
| mmdet / mmpose | `3.1.0` / `1.1.0` |
| everything in upstream `requirements.txt` | as upstream pins it (`diffusers==0.30.2`, `transformers==4.39.2`, `numpy==1.23.5`, …) |
| `mmengine`, `gdown` | **name only** — the dry-run resolves 0.10.7 and 6.5.2; the live worker log will show what actually installed |

**Deviations from the task Design (both approved by the supervisor, 2026-12-05)**

1. **An 11th weight.** Upstream's SFD face detector `torch.load`s a pickle it fetches itself when the file is absent (`musetalk/utils/face_detection/detection/sfd/sfd_detector.py:17-24` at the pinned commit). The Design's ten files would have left that one download unverified, so it is pinned at the exact path that code reads first: `…/sfd/s3fd.pth` (the brief's earlier spelling `sfd.pth` was wrong; checked against the source). Consequence: `relative_path` is checkout-relative for **all** entries, not "under `<repo>/models/`".
2. **ffmpeg guard inside step `venv`.** Upstream's `inference.py` shells out to `ffmpeg` three times; the frozen step names are kept, so the check lives in `venv`. Colab images are expected to ship ffmpeg, which would make it a no-op — **not verified**: the current image could not be inspected offline.

**Evidence (`.spur/run/`, gitignored)**

- `0493-weights/hf-pins.json` — hub revisions and LFS oids; `0493-pins-check.txt` — 11/11 match.
- `0493-uv-dry/` — `uv pip compile` for `x86_64-manylinux_2_17` / CPython 3.10: `all.out` (158 packages, unified solve), `pip-step.txt` (137 packages), `mim-step.txt` (54 packages). The two-step solve agrees with the unified one. `chumpy` (mmpose dependency, sdist) builds only with `uv.toml` `[extra-build-dependencies] chumpy = ["pip"]`. A resolver pass, not an install.
- `0493-crop.json` — Plan 4; `.works/IMG_8968-9x16.png`, 648×1152 (exact 9:16, native pixels), sha256 `5f72c8139d85d2f2596d7a3afd8e5449418c094d569e622b224ae36b0c0c230d`; original `cb636dc0189c65a052a5da48cf3113feb14b6877c3104e83b302d93b5ecf5f6d` before and after. Face placed by macOS Vision: centred horizontally, face box at 9.5 %–46.3 % of the frame height. Not eyeballed — no image viewer in this session.
- `0493-light-gate.log`, `0493-check-receipt.json` — light gate `PASS`, 2026-12-05T04:19:21Z.

**Verification**

| Command (from) | Result |
| --- | --- |
| `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'` (plugin dir) | 65 tests OK, of which 7 are `test_colab_musetalk.py` |
| `node_modules/.bin/biome check plugins/generations/video-gen` (worktree root) | clean, 48 files |
| `bun run typecheck` (plugin dir) | clean |
| `spur task gate 0493 light --run-id 3a7bc5eb-…` | PASS — format-lint, rules:pre (60 rules), typecheck, 44 bun tests |

**Unverified until the live run**

- That the pinned set installs on a real VM (the dry-run resolves, it does not install), and how long each step takes on a T4 VM against the 600 s deadline.
- That the Colab image has ffmpeg, that Drive serves `79999_iter.pth` through gdown without a quota page, and MuseTalk's own inference speed on a T4.
- No timings exist for bootstrap or inference; the README says so.

**Remaining**

Plan 5 and AC4: one `avatar` / `musetalk` render on a T4 with `.works/IMG_8968-9x16.png`, through the runner, recording the per-step timings, the worker log and the CCU ledger line. Escalation 1 of 2 is written; the deadline stays 600 000 ms whatever the first attempt measures.

**Live proof — Plan 5 / AC4 (2026-12-05, 05:31–05:35 UTC; escalation 1 answered A, `.spur/run/0493-escalation-answer-1.md`)**

One `avatar` / `provider: musetalk` job through `bun apps/cli/src/index.ts executor run video-gen` on a fresh T4 VM (`gpu-t4-s-usw4b1-c0r8jy045iyr`), session `kk-video-standalone-musetalk-5a1bc517-b568-42a1-b76f-272c7a1f30e6`, shipped defaults only (T4, 600 000 ms, no request overrides). Inputs: `.works/IMG_8968-9x16.png` and a 60 s hook of `20261204_11_generate_content.mp3`.

**Outcome: failed — AC4 not met.** The bootstrap completed on the fresh VM in **159 s**; upstream `scripts.inference` then exited 1 about 33–35 s later, before any frame was confirmed, so no `standalone_presenter.mp4` was composited. The run did **not** miss the budget: 204.28 s session wall, 34 % of 600 s.

| Step | Time | Result |
| --- | --- | --- |
| allocate T4 | 3.5 s | ok |
| upload portrait + hook | 1.1 s + 3.8 s | ok |
| `clone` / `venv` / `pip` / `mim` / `weights` | 2 s / 5 s / 82 s / 14 s / 55 s → `bootstrap finished in 159s` | ok — every weight passed its pinned sha256 (AC1 live) |
| `scripts.inference --version v15 --use_float16` | ≈ 33–35 s (derived: 194.55 s exec − 159 s bootstrap) | **exit 1** — `musetalk: synthesis failed: … returned non-zero exit status 1.` |
| teardown + settle | 1.4 s | ok — `colab status`: no active sessions |
| **session wall** | **204.28 s** | failed; **inference time unmeasured** |

Root cause **not captured**. `render_presenter` runs `subprocess.run(..., check=True)` without capturing output (`python/colab_musetalk.py:288`), and the Colab kernel forwards only Python-level `sys.stderr`, so the subprocess's traceback reached neither the worker log nor `colab exec`; the VM is gone. Reading the pinned commit offline places the failure in inference start-up, outside upstream's per-task `try` (`scripts/inference.py:31-83`): the import-time DWPose `init_model` + S3FD load (`musetalk/utils/preprocessing.py:17-23`), or `load_all_model` / fp16 cast / Whisper / face parsing.

Settled by the run: the pinned set installs on a real VM (`pip` 82 s, `mim` 14 s); the Colab image has ffmpeg (inferred from the 5 s `venv` step, too short for `apt-get`); Drive served `79999_iter.pth` through gdown; a cold bootstrap leaves ≈ 440 s of the 600 s for inference, so a cached env tarball is not a budget need. Not learned: which `mmengine`/`gdown` versions installed (uv's output is child-process output, not forwarded), and MuseTalk's speed on a T4 — upstream claims 30 fps+ on a V100 but "8-second video ≈ 5 minutes" in fp16 on a 4 GB RTX 3050 Ti.

Escalation 2 of 2 (`.spur/run/0493-question.md`) asks how 0493 closes. Evidence: `.spur/run/0493-evidence/` (run log, worker log, worker stderr, CLI history, timeline, ledger lines, portrait hashes); summary `.spur/run/0493-live-result.json`. `README.md` §5 carries the measured bootstrap split.

**Live proof, session 2 — Plan 5 / AC4 (2026-12-05, 06:50–06:55 UTC; escalation 2 answered B, `.spur/run/0493-escalation-answer-2.md`)**

**Change landed first, zero spend:** `render_presenter` no longer calls a bare `subprocess.run(..., check=True)`. Upstream's inference now runs through `run_inference` (`plugins/generations/video-gen/python/colab_musetalk.py:291`): `subprocess.Popen(stdout=PIPE, stderr=STDOUT, text=True, cwd=repo, bufsize=1)`, every line the child prints is forwarded to `sys.stderr` as it arrives (the Colab kernel forwards only Python-level `sys.stderr`, so a child's own fd 2 never reached `colab exec`), the last 80 lines are kept (`INFERENCE_TAIL_LINES`, `:42`), a nonzero exit raises `InferenceError` (`:133`) and prints `musetalk: inference failed: exit <N>` followed by that tail (`:365-369`); success prints `musetalk: inference: done in Ns` (`:373`). Observed by `test_a_failed_inference_exits_one_after_forwarding_its_output_and_a_bounded_tail` (a real child process: one stderr line, one stdout line, 100 frame lines, exit 3).

Then one `avatar` / `provider: musetalk` job through `bun apps/cli/src/index.ts executor run video-gen` on a fresh T4 VM (`gpu-t4-s-usw1b3-3pxeludozwwls`), session `kk-video-standalone-musetalk-4d8964a0-d05a-4e05-af52-db8dbf1e1f71`, shipped defaults only (T4, 600 000 ms), the minimum legal hook (45 s of `20261204_11_generate_content.mp3`) with `.works/IMG_8968-9x16.png`.

**Outcome: failed — AC4 not met; the cause is now captured.** The bootstrap held on a second fresh VM (**209 s**), then `scripts.inference` exited 1 at import, before any model load or frame, so no `standalone_presenter.mp4` was composited. Not a budget miss: 256.31 s session wall, 43 % of 600 s.

| Step | Time | Result |
| --- | --- | --- |
| allocate T4 | 3.5 s | ok |
| upload portrait + hook | 2.0 s + 4.0 s | ok |
| `clone` / `venv` / `pip` / `mim` / `weights` | 1 s / 5 s / 106 s / 17 s / 80 s → `bootstrap finished in 209s` | ok — every weight passed its pinned sha256 |
| `scripts.inference --version v15 --use_float16` | ≈ 24 s to the crash (≤ 36 s until `colab exec` returned) | **exit 1** at import — `musetalk: inference failed: exit 1` + tail |
| teardown + settle | 1.2 s | ok — `colab status`: no active sessions |
| **session wall** | **256.31 s** (ledger) / 268 s local | failed; **inference time unmeasured** (imports only) |

**Diagnosed cause (quoted from `colab-musetalk-worker.log`).** The forwarded traceback ends:

```
  File "/content/kk-musetalk/repo/scripts/inference.py", line 21, in <module>
    from musetalk.utils.preprocessing import get_landmark_and_bbox, read_imgs, coord_placeholder
  File "/content/kk-musetalk/repo/musetalk/utils/preprocessing.py", line 10, in <module>
    from mmpose.apis import inference_topdown, init_model
  …
  File "/content/kk-musetalk/venv/lib/python3.10/site-packages/xtcocotools/coco.py", line 52, in <module>
    import matplotlib.pyplot as plt
  File "/content/kk-musetalk/venv/lib/python3.10/site-packages/matplotlib/__init__.py", line 1299, in <module>
    rcParams['backend'] = os.environ.get('MPLBACKEND')
ValueError: Key backend: 'module://matplotlib_inline.backend_inline' is not a valid value for backend; supported values are ['gtk3agg', …, 'agg', …, 'template']
musetalk: inference failed: exit 1
```

The Colab kernel exports `MPLBACKEND=module://matplotlib_inline.backend_inline` for its own interpreter (Python 3.13, `/usr/local/lib/python3.13/dist-packages`). The worker inherits that environment, the venv's child inherits it from the worker, and the venv's matplotlib — pulled in by mmpose via `xtcocotools` — cannot import `matplotlib_inline`, so `matplotlib.pyplot` raises at import. Deterministic, independent of the portrait, the audio and the model weights, and upstream of every stage the round-1 reading suspected (`preprocessing.py:17-23` DWPose/S3FD loads, `load_all_model`, Whisper, face parsing). Session 1's blind exit 1 came at the same stage and duration class (≈ 33–35 s); that it was this same crash is an inference — session 1 left no traceback — but nothing in the venv can have differed.

**Not applied — outside the approved scope of decision B and unverifiable without another session.** The candidate fix is one entry in the child env built in `run_inference`: `"MPLBACKEND": "Agg"` (headless, in matplotlib's supported list). After it the run would reach stages no live session has ever timed: DWPose + S3FD init, `load_all_model` (3.4 GB UNet, fp16), Whisper, face parsing, the UNet loop and blending for 1125 frames (45 s × 25 fps), ffmpeg — against the ≈ 390 s a 209 s cold bootstrap leaves of 600 s.

Settled by this run: the capture works live — forwarded lines arrive in program order in the worker log and in the CLI history's `execution` event; the bootstrap split reproduced on a second fresh VM (209 s vs 159 s: `pip` 106 vs 82, `weights` 80 vs 55), so the cold-bootstrap estimate for planning is 159–209 s; the failure is at import, not in model loading. Still unmeasured: MuseTalk's speed on a T4, a single rendered frame.

Decision B: escalation budget exhausted — no `.spur/run/0493-question.md`; 0493 closes through gate → review with AC4 UNMET. Evidence: `.spur/run/0493-evidence-2/` (run log, worker log, stderr tap, CLI history, timeline, ledger lines, portrait hashes, artifact hashes); summary `.spur/run/0493-live-2-result.json`. `README.md` §5 carries both measured splits.

**Host follow-up after session 2 (2026-12-05, zero spend) — the diagnosed cause is fixed in code, unverified live.**
`run_inference` (`plugins/generations/video-gen/python/colab_musetalk.py`, child `env`) now sets `MPLBACKEND=Agg` for the
inference child: the Colab kernel exports `module://matplotlib_inline.backend_inline` for its own Python 3.13, the venv
child inherited it and matplotlib refused it at import (`colab-musetalk-worker.log` lines 53–56). Regression test
`test_the_inference_child_does_not_inherit_the_notebook_kernels_matplotlib_backend` (red before the fix: the forwarded
line showed the kernel value; green after). Suite 67 OK, Biome clean, typecheck clean. Not proven on a VM: AC4 stays
UNMET until a session runs past import.

**Session 3 (2026-12-05, operator answer 3 — one funded T4 session with the `MPLBACKEND=Agg` fix) — third failure, new cause; 0493 closes `failed`.**
One launch, shipped defaults, hook 0–45 s. The fix was never exercised: `colab exec` failed on its own `os.chdir('/content')` prelude
with `RuntimeError: Connection was lost.` before the first worker line (no `musetalk:` line in the worker log or the stderr tap, no
`execution` event in the CLI history). Cause, from the CLI's debug log: the runtime landed in `europe-west4`
(`gpu-t4-s-euw4b0-2vz6f6j5vbobi`; sessions 1–2 ran in `us-west4` / `us-west1`) and this client's path to it was slow — portrait upload
15.0 s (1.1 / 2.0 s before), 7.9 MB hook upload 20.3 s (3.8 / 4.0 s), kernel websocket open 21.4 s after `POST /api/kernels` (0.24 / 0.25 s).
`jupyter_kernel_client` waits only `REQUEST_TIMEOUT` = 10 s for that socket (`wsclient.py:596`, `constants.py:7`), so `colab exec`
raised 10 s after kernel creation (07:48:21Z, 50.6 s after reserve). The CLI process then did not exit for 610 s — its websocket thread is
non-daemon (`wsclient.py:593`); the socket opened at 07:48:32Z, pinged for nine minutes and closed at ≈07:58:30Z — so the runner saw
exit 1 only then; teardown ran normally (unassign 204, `session_terminated`). 661 s billed, zero frames; bootstrap vs inference time stays UNMEASURED. Budget
`MUSETALK_DEFAULT_TIMEOUT_MS` 600 000 untouched; no retry, relaunch or VM patch. Per operator answer 3 the third failure closes
0493 `failed` — AC4 UNMET, no further asks. Observed: timings, traceback, tap-file mtime, ping trail, ledger. Inferred: that the
europe-west4 path was slow, that the server closed the idle socket, and that the websocket thread is what held the process open.
Left untouched (CLI behaviour, not this task's scope): the 10 s handshake wait and the process outliving its failure — together they
turned a 50 s failure into 661 s of billed T4.

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

**Live proof evidence (2026-12-05, Plan 5 / AC4) — the run failed; AC4 is not met.**

- CCU ledger `/Users/robin/xprojects/knowledge-kit/.works/colab-ccu-ledger.jsonl`: **line 22** `reserve` — T4, `musetalk`, `+0.4083` CU, `ref` `kk-video-standalone-musetalk-5a1bc517-b568-42a1-b76f-272c7a1f30e6`, 05:31:44.854Z. **Line 23** `settle` — T4, `musetalk`, `durationSec` 204.28, `−0.2948` CU, `status: failed`, same `ref`, 05:35:09.381Z. Net 0.1135 CU. No other line was added.
- `bun apps/cli/src/index.ts executor run video-gen --in .spur/run/0493-live/request.json --out .spur/run/0493-live/content.json` → exit 1 after 217 s: `video-gen failed: colab worker produced no KK_COLAB_RESULT line; full worker log: …/0493-live/output/colab-musetalk-worker.log`.
- Worker stderr (`musetalk: bootstrap <step>: done in Ns`): clone 2 s, venv 5 s, pip 82 s, mim 14 s, weights 55 s, `bootstrap finished in 159s`; then `musetalk: synthesis failed: … returned non-zero exit status 1.`
- `colab status` after the run: "No active sessions." Original portrait sha256 `cb636dc0189c65a052a5da48cf3113feb14b6877c3104e83b302d93b5ecf5f6d` before and after.
- Artifacts (gitignored): `.spur/run/0493-evidence/` — `run.log`, `colab-musetalk-worker.log`, `colab-musetalk-tap.stderr`, `colab-cli-history.jsonl`, `timeline.txt`, `ledger-reserve-settle.txt`, `portrait-sha256-after.txt`, `colab-status-after.txt`, `request.json`, `upstream-c7513c27/` (offline reading of the pinned commit).
- Not observed: the inference subprocess's stderr and MuseTalk's speed on a T4; `<date>_presenter.mp4` and `content.json` were never produced.

**Live proof evidence, session 2 (2026-12-05, Plan 5 / AC4) — the run failed; AC4 is not met.**

- CCU ledger `/Users/robin/xprojects/knowledge-kit/.works/colab-ccu-ledger.jsonl`: **line 24** `reserve` — T4, `musetalk`, `+0.4083` CU, `ref` `kk-video-standalone-musetalk-4d8964a0-d05a-4e05-af52-db8dbf1e1f71`, 06:50:42.847Z. **Line 25** `settle` — T4, `musetalk`, `durationSec` 256.31, `−0.2659` CU, `status: failed`, same `ref`, 06:54:59.402Z. Net 0.1424 CU. No other line was added (ledger: 25 lines, `grep -n <ref>` in `.spur/run/0493-evidence-2/ledger-reserve-settle.txt`).
- `KK_WORKS_DIR=/Users/robin/xprojects/knowledge-kit/.works KK_COLAB_BIN=<worktree>/.spur/run/0493-live-2/colab-tee bun apps/cli/src/index.ts executor run video-gen --in <worktree>/.spur/run/0493-live-2/request.json --out <worktree>/.spur/run/0493-live-2/content.json` (hook `startSec 0` / `endSec 45`, one launch) → exit 1 after 268 s: `video-gen failed: colab worker produced no KK_COLAB_RESULT line; full worker log: …/0493-live-2/output/colab-musetalk-worker.log`.
- Worker stderr: `clone` 1 s, `venv` 5 s, `pip` 106 s, `mim` 17 s, `weights` 80 s, `bootstrap finished in 209s`; then the inference child's forwarded output (37 lines: three TensorFlow log lines and the 34-line traceback ending in `ValueError: Key backend: 'module://matplotlib_inline.backend_inline' is not a valid value for backend`), then `musetalk: inference failed: exit 1` and the tail (all 37 lines again — under the 80-line bound).
- `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'` (plugin dir) → 66 tests OK, of which 8 are `test_colab_musetalk.py` (the new one fails without the change: the child's output bypassed the worker and no `musetalk: inference failed: exit 3` line existed). `node_modules/.bin/biome check plugins/generations/video-gen` (worktree root) clean, 48 files. `bun run typecheck` (plugin dir) clean.
- `colab status` after the run: "No active sessions." Original portrait sha256 `cb636dc0189c65a052a5da48cf3113feb14b6877c3104e83b302d93b5ecf5f6d` before and after (`.spur/run/0493-evidence-2/portrait-sha256-after.txt`).
- Artifacts (gitignored): `.spur/run/0493-evidence-2/` — `run.log`, `colab-musetalk-worker.log`, `colab-tee.stderr`, `colab-cli-history.jsonl`, `timeline.txt`, `ledger-reserve-settle.txt`, `portrait-sha256-after.txt`, `colab-status-after.txt`, `artifacts-sha256.txt`, `request.json`; summary `.spur/run/0493-live-2-result.json`; request and local outputs under `.spur/run/0493-live-2/`. Token scan of all 16 text files (Google access/refresh/API-key, JWT, GitHub, PEM, bearer, named secret assignments): 0 hits.
- Launch note: the first attempt exited 127 on `timeout: command not found` (this host has no GNU `timeout`) before `bun` started — no `reserve` line, so not a session; the recorded run used a `subprocess.run(timeout=1500)` watchdog around the same command.
- Not observed: a rendered frame, MuseTalk's speed on a T4; `standalone_presenter.mp4` and `content.json` were never produced. No `.spur/run/0493-question.md` was written (decision B: escalation budget exhausted).

**Live proof evidence, session 3 (2026-12-05, Plan 5 / AC4, operator answer 3) — the run failed before the worker started; AC4 is not met; third failure.**

- CCU ledger `/Users/robin/xprojects/knowledge-kit/.works/colab-ccu-ledger.jsonl`: **line 26** `reserve` — T4, `musetalk`, `+0.4083` CU, `ref` `kk-video-standalone-musetalk-068348f9-ebb6-45df-8756-45127fe05f50`, 07:47:30.498Z. **Line 27** `settle` — T4, `musetalk`, `durationSec` 661.15, `−0.041` CU, `status: failed`, same `ref`, 07:58:31.905Z. Net 0.3673 CU, inside the 0.4083 reserved. Cumulative 0493 spend = ledger lines 22–27: 0.1135 + 0.1424 + 0.3673 = 0.6232 CU net. No other line was added (ledger: 27 lines, `grep -n <ref>` in `.spur/run/0493-evidence-3/ledger-reserve-settle.txt`).
- `KK_WORKS_DIR=/Users/robin/xprojects/knowledge-kit/.works KK_COLAB_BIN=<worktree>/.spur/run/0493-live-3/colab-tee bun apps/cli/src/index.ts executor run video-gen --in <worktree>/.spur/run/0493-live-3/request.json --out <worktree>/.spur/run/0493-live-3/content.json` (hook `startSec 0` / `endSec 45`, one launch under a 1500 s watchdog that did not fire) → exit 1 after 671.7 s: `video-gen failed: colab run failed (exit 1): … RuntimeError: Connection was lost.; full worker log: …/0493-live-3/output/colab-musetalk-worker.log`.
- Worker log: stdout = the CLI's update notice only; stderr = the CLI's traceback (`colab_cli/commands/execution.py:225` → `runtime.py:259` → `runtime.py:305` `raise RuntimeError("Connection was lost.")`). Zero `musetalk:` lines — no bootstrap step, no import with `MPLBACKEND=Agg`, no model load. The stderr tap (`colab-tee.stderr`) holds the same traceback, written 07:48:21Z per file mtime — 610 s before the process exited.
- CLI history (4 events, `colab-cli-history.jsonl`): `session_created` 07:47:34.068Z `gpu-t4-s-euw4b0-2vz6f6j5vbobi` (T4, STANDARD); uploads 07:47:49.017Z / 07:48:09.369Z; no `execution` event; `session_terminated` 07:58:31.685Z. CLI debug log (`colab-cli-debug-excerpt.txt`, normalized): `POST /api/kernels` 07:48:11.011Z → `Websocket connected` 07:48:32.451Z (21.44 s; sessions 1–2: 0.24 / 0.25 s); uploads 14.96 s / 20.35 s (1.10 / 2.04 s and 3.83 / 4.04 s); nine `Sending ping` lines, then teardown.
- Pre-flight (zero spend): `uv run --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'` (plugin dir) → 67 tests OK (9 in `test_colab_musetalk.py`, including the matplotlib-backend regression test); Biome clean, 48 files; `bun run typecheck` clean; `bun test tests/render-avatar-e2e.test.ts` → 1 pass (20.5 s); `colab status` idle before launch; `MPLBACKEND: "Agg"` at `python/colab_musetalk.py:313`.
- `colab status` after the run: "No active sessions." Original portrait sha256 `cb636dc0189c65a052a5da48cf3113feb14b6877c3104e83b302d93b5ecf5f6d` before and after (`.spur/run/0493-evidence-3/portrait-sha256-after.txt`).
- Artifacts (gitignored): `.spur/run/0493-evidence-3/` — `run.log`, `colab-musetalk-worker.log`, `colab-tee.stderr`, `colab-cli-history.jsonl`, `colab-cli-debug-excerpt.txt`, `timeline.txt`, `ledger-reserve-settle.txt`, `colab-status-after.txt`, `portrait-sha256-after.txt`, `artifacts-sha256.txt`, `ffprobe.txt`, `request.json`; summary `.spur/run/0493-live-3-result.json`; request, launcher (`launch.py`) and local outputs under `.spur/run/0493-live-3/`. Token scan of all 19 text files (Google access/refresh/API-key, JWT, GitHub, AWS, Slack, PEM, bearer, named secret assignments): 0 hits; the debug-log excerpt drops query strings, headers and bodies.
- Not observed: any worker step, a frame, MuseTalk's speed on a T4; `presenter.mp4` and `content.json` were never produced (`ffprobe.txt` covers only the 45 s hook slice). No `.spur/run/0493-question.md` was written (operator answer 3: a third failure closes 0493 `failed`, no further asks).

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D9. Origin: task 0453 (Q&A operator decision 2026-12-04; `.spur/run/0453-question.md`, `.spur/run/0453-spike.log`).
- Code: `plugins/generations/video-gen/python/`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-04T21:43:55.971Z backlog → todo (system)

- 2026-12-05 implement scope declared: `plugins/generations/video-gen/README.md` (provider section, Plan 6)
- 2026-12-05T04:27:11.961Z todo → wip (system)

