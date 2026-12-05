# video-gen

The 9:16 vertical teaser for a daily AI news episode, as a `kind: generator` plugin: it cuts a
45–60s hook out of the episode audio, word-times it through a locked `faster-whisper` worker,
composites the run's stills (or GPU-generated clips) under a Remotion shell, and emits
`videoGenContentSchema` Content that `shipinhao-pub`, `xhs-pub` and `youtube-pub` publish unchanged.

Contract authority: [`docs/design/short-form-video-promotion.md`](../../../docs/design/short-form-video-promotion.md)
(ADR-060, feature D9) owns the milestone scoping, the provider semantics and the Colab runner rules.
The Content schema lives in [`packages/kk-core/src/schemas.ts:104`](../../../packages/kk-core/src/schemas.ts).
This README owns how to drive, provision and inspect the plugin.

```text
plugins/generations/video-gen/
  plugin.json                   # kind: generator, entry ./src/index.ts
  package.json                  # @gobing-ai/video-gen (remotion, @remotion/bundler|renderer, kk-core)
  pyproject.toml / uv.lock      # private uv project: faster-whisper caption aligner only
  src/
    index.ts                    # --in/--out entry: fail-closed order, mode dispatch, Content emit
    request.ts                  # the `--in` request schema (strict) + mode/provider agreement
    inputs.ts                   # resolve audio, cover, script plan, cards from a daily run
    hook-slicer.ts              # ffprobe duration + one ffmpeg cut with fades → teaser WAV
    captions.ts                 # uv worker invocation + word-track validation
    layout.ts                   # pure math: hook window, caption bursts, waveform, safe zones, PiP box
    props.ts                    # composition props (the shell's contract, asserted in the fast tier)
    render.ts                   # asset staging + render call + artifact verification
    visual-provider.ts          # VisualProvider seam: local-kb, wan21-i2v, musetalk, echomimic-v2
    colab-runner.ts             # colab new/upload/exec/download/stop + reserve/settle accounting
    ccu-ledger.ts               # rolling 30-day CCU estimate, paired reserve/settle lines, monthly cap
    process.ts / fs.ts          # ts-runtime seams (every spawn and every file op goes through them)
    remotion/                   # Root registry + EditorialReel, AvatarReel, HybridPipReel, captions,
                                # waveform, safe-zone frame, AI生成 label; engine.ts owns Remotion itself
  python/
    align_captions.py           # faster-whisper word timestamps (+ waveform peaks), local CPU
    colab_wan21_i2v.py          # image → 3–5s motion loop worker
    colab_musetalk.py           # portrait + audio → lip-sync clip worker
    colab_echomimic_v2.py       # portrait + audio → half-body clip worker
  tests/                        # bun:test; the three render suites are heavy-tier
```

Nothing outside `src/remotion/engine.ts` (Chromium) and `src/process.ts` call sites (ffmpeg, ffprobe,
uv, colab) touches a native side; the fast tier injects both.

## 1. The request

`--in` is normally a `Doc[]` whose first entry carries the request in `metadata` — `kk executor run`
validates a generator's input against the kind contract, so the plugin's own request rides there. A
bare request object is still accepted for a direct `bun src/index.ts --in request.json` run.

```json
[
    {
        "id": "video-gen-request",
        "body": "",
        "metadata": {
            "workDir": "/abs/works/kk-news/20261127",
            "runDate": "20261127",
            "visualMode": "editorial",
            "provider": "wan21-i2v"
        }
    }
]
```

The schema is strict — an unknown key is an error, never dropped:

| Field | Rule |
| --- | --- |
| `workDir` | Absolute path of the daily run. |
| `runDate` | `YYYYMMDD`; names every artifact. |
| `visualMode` | `editorial` \| `avatar` \| `hybrid-pip`. |
| `hook` | Optional `{ startSec, endSec }`; the length must be 45–60s and inside the audio. |
| `provider` | `local-ken-burns` \| `wan21-i2v` (editorial), `musetalk` \| `echomimic-v2` (avatar modes). Absent means `local-ken-burns`, or `musetalk` for an avatar mode. |
| `colab` | Optional `{ gpu, timeoutMs, maxMonthlyCcu, cacheDir }`; only read by the Colab providers. |
| `hostPortraitPath` | Required for `avatar` and `hybrid-pip`; must be absolute and `.png`/`.jpg`/`.jpeg`/`.webp`. Never discovered — the operator supplies it. |

Mode/provider agreement is checked before anything is spawned:

| Request | Result |
| --- | --- |
| `editorial` + `local-ken-burns` (or no provider) | Local Ken-Burns reel, no GPU, no network. |
| `editorial` + `wan21-i2v` | One Colab job → motion clips; **any** failure falls back to Ken-Burns with a warning. |
| `editorial` + an avatar provider | Refused — a presenter provider is not an editorial renderer. |
| `avatar` / `hybrid-pip` without a readable portrait | Refused. |
| `hybrid-pip` + `echomimic-v2` | Refused — the PiP bubble is a MuseTalk overlay only. |
| `avatar`/`hybrid-pip` where synthesis fails | Exits nonzero, writes no Content. Avatar modes have **no** fallback: a missing presenter is a broken video, and the workflow node's `onError: continue` keeps the episode alive. |

## 1a. A standalone brief (`brief.yaml`)

A brief renders a short from its own media — no daily run required. `kk executor run video-gen --in`
still receives the request; 0457's workflow calls `resolveVideoBrief` (`src/brief.ts`) to turn the
brief into that request.

```yaml
# brief.yaml — paths resolve against this file's directory
title: 一个短视频
audio: media/episode.wav
images: [media/cover.png, media/diagram.png]   # optional for `avatar` only
format: editorial                               # editorial | avatar | hybrid-pip (default editorial)
style: daily-ai                                 # neutral | daily-ai (default neutral)
description: 一句话说明                        # optional; becomes the Content body
portrait: media/host.png                        # required by avatar and hybrid-pip
clip: { startSec: 2, endSec: 22 }               # optional; must sit inside the probed audio
presentation: { captionStyle: off }             # optional; kinetic | off, brandLabel, cta
```

The schema is strict: an unknown key fails the run. Resolution order:

1. **Presentation** — brief → style → format → built-ins (`captionStyle: kinetic`, the shell's own
   podcast CTA). `resolveVideoBrief().sources.presentation` names the winning layer per field.
2. **Format/style** — shipped portable presets only: `presets/formats/{editorial,avatar,hybrid-pip}.yaml`
   and `presets/styles/{neutral,daily-ai}.yaml`. An unknown name is refused by name, and a name that
   is not one lowercase path segment (separators, `..`, dots) is refused before any read.
3. **Runtime** — explicit `runtime_file` > the operator config's `video:` key (`KK_CONFIG`, else
   `~/.config/kk/config.yaml`) > safe defaults. Runtime fields: `provider`,
   `allowEditorialFallback`, `colab: { gpu, timeoutMs, maxMonthlyCcu, cacheDir }`. Provider, GPU and
   credentials never live in a brief or a preset.

Preflight refusals (all before a renderer or GPU exists): missing/empty audio, image or portrait;
`editorial`/`hybrid-pip` without a still; `avatar`/`hybrid-pip` without a portrait or without a named
presenter provider; any GPU provider without `colab.gpu`; a clip outside the probed source; an
unknown format/style/preset key. Standalone editorial GPU failures propagate unless the runtime sets
`allowEditorialFallback: true` — the daily path keeps its unconditional Wan→Ken-Burns fallback.

Artifacts land in the brief's `outputDir` (default `<brief dir>/output`) as `hook.wav`, `words.json`,
`video.mp4`, `public/` and the `--out` Content — never the daily `<date>_*` names.

### The standalone workflow (`kk-video-generate`)

`plugins/kk/workflows/kk-video-generate.yaml` runs a brief end to end: `prepare` resolves it into
`<run_dir>/<__runId>/request.json` (`kk stage run video-prepare`), `render` submits that request as a
durable Spur external job (`kind: job.await`, `wait: daemon`, `resource: colab-gpu`) whose
`content_path` is bound back into the run and asserted to be this run's own `content.json`, and
`verify` (`kk stage run video-verify`)
proves the MP4 is this run's file — Content `videoPath` resolves to it, the media is newer than the
request, and one bounded `ffprobe` reports H.264 1080×1920 ~30 fps + AAC with a duration within 0.25 s
of the Content metadata — then writes `verification.json`. Any miss fails the run; the receipt only
exists after every check passes.

```bash
# vars: brief_file, run_dir, works_root (absolute), optional runtime_file (provider / colab)
# The render is a daemon-wait external job: settle it with `spur self serve` or
# `spur workflow continue <run-id> --wait`.
spur workflow run plugins/kk/workflows/kk-video-generate.yaml \
  --vars '{"brief_file":"/abs/brief.yaml","run_dir":"/abs/runs","works_root":"/abs/works"}'

# from a checkout, exercise the checkout's stages (the installed kk keeps its own copy):
bun apps/cli/src/index.ts stage run video-prepare /abs/brief.yaml /abs/runs <run-id>
bun apps/cli/src/index.ts executor run video-gen --in /abs/runs/<run-id>/request.json --out /abs/runs/<run-id>/content.json
bun apps/cli/src/index.ts stage run video-verify /abs/runs <run-id>
```

`run_dir` holds one directory per workflow run, so a retry never reads a previous run's render. The
default is local editorial; a GPU provider needs `provider` plus `colab.gpu` in the runtime file or
the operator config, and the brief resolver refuses it otherwise before anything is allocated.

## 2. Inputs read from the daily run

The plugin reads what earlier stages already wrote — no second source of truth, no re-encode:

| Input | Path | Missing |
| --- | --- | --- |
| Episode audio | `31-publish/<date>_13_publish-prep_content.json` → `metadata.audioFile`, else `30-audio/<date>_11_generate_content.json` → `metadata.mp3Path` / `audioPath` | Fails closed |
| Cover artwork | `23-cover/<date>_07_cover_cover.png` | Fails closed |
| Curated script plan | `24-script/<date>_08_script-write_plan.json` (`items[].id` + `lead`) | Fails closed |
| XHS cards | `25-xhs/content.json` → `metadata.images[].path` | Optional; a missing/absent list just renders the cover alone |

The headline is `plan.cover.headline`, else `plan.cards.title`, else the first item's `lead`, else
`runDate`. The emitted Content body is the items' `lead` sentences, blank-line separated.

## 3. Pipeline order (fail-closed)

Request → portrait check → inputs → `ffprobe` duration → hook window → artifact dir → `ffmpeg` slice
→ caption worker → provider → Remotion render → Content. Nothing is spawned and Chromium is never
imported until every input that can be checked without a render has been checked; the Remotion engine
is a lazy import after those checks.

Artifacts land in `<workDir>/32-video/`:

```text
request.json                  # kk stage daily-video-request
<date>_hook.wav               # the 45–60s slice, 44.1kHz stereo PCM, 0.4s fade-in / 0.5s fade-out
<date>_words.json             # { model, language, words: [{word,startSec,endSec}], waveform }
<date>_video.mp4              # H.264 + AAC, 1080×1920, 30fps
<date>_clip-N.mp4             # wan21-i2v loops (editorial + Colab)
<date>_presenter.mp4          # avatar modes
public/                       # stills as still-N.<ext>, teaser as teaser.wav — render inputs only
<date>_video_content.json     # --out
```

The hook window defaults to the episode's cold open: start at 0, end at `min(60s, duration)`. An
episode shorter than the 45s teaser minimum is an error, not a shorter video.

## 4. Captions and the 9:16 shell

Captions come from `faster-whisper` on CPU (`small` by default) run through the plugin's own locked uv
project, so the model stack never enters the Bun dependency graph. Words are grouped into bursts: a
new burst starts at a sentence end, after a silence longer than 0.6s, or when the next word would
exceed 16 characters. The worker's waveform peaks (48 buckets) drive the audio bar.

The shell is one geometry for every channel — `1080×1920` @ `30fps`, bottom 480px and right 162px
reserved for platform UI, so nothing readable renders there:

| Composition | Visuals |
| --- | --- |
| `EditorialReel` | Ken-Burns stills (or `wan21-i2v` clips) in equal slices, headline card, kinetic word-highlighted captions, waveform strip, 3.5s podcast CTA tail. |
| `AvatarReel` | The synthesized presenter clip fills the frame, with the same captions, waveform and CTA, plus the always-on `AI生成` label. |
| `HybridPipReel` | `EditorialReel` canvas plus a 320px circular MuseTalk bubble at bottom-left, clear of the overlay margins by construction. |

## 5. Colab GPU runner

One attempt is `colab new --gpu <T4|L4|A100>` → `upload` each input → `exec --file <worker>` →
`download` each output → `stop`. The session name carries the date, the job type and a fresh UUID, so
a retry's teardown can only target that attempt. **No job type mounts Drive** (0453 R2): the CLI's
`drivemount` needs a per-VM browser consent no cron run can give, so weights arrive through the Drive
REST cache (§5a) or a VM-local hub download.

| Job | Default GPU | Default deadline | Refused |
| --- | --- | --- | --- |
| `wan21-i2v` | `A100` | 600s | `T4` (14B checkpoints do not fit 16GB) |
| `musetalk` | `T4` | 600s | — |
| `echomimic-v2` | `A100` | 900s | `T4` |

The EchoMimic worker caches weights under `KK_COLAB_CACHE_DIR` (default
`/content/drive/MyDrive/kk-video-cache`; unmounted, so it keeps a VM-local cache) and expects a prepared
upstream checkout at `KK_ECHOMIMIC_REPO`.

`musetalk` (0493) needs nothing prepared: `python/colab_musetalk.py` bootstraps a fresh VM itself, in
the step order `clone` (MuseTalk at a pinned commit, under `/content/kk-musetalk`) → `venv` (ffmpeg if
the image lacks it, uv, Python 3.10) → `pip` (upstream's requirements plus pinned torch 2.0.1+cu118) →
`mim` (mmcv 2.0.1 as a wheel, mmdet, mmpose) → `weights` (eleven files, each verified against the sha256
pinned in the worker before it can be used). Every step is timed on stderr and a failure exits 1 naming
the step. A prepared checkout — `KK_MUSETALK_REPO`, or one this VM bootstrapped earlier — skips all of
that only while every pinned weight is still present with its hash. **Measured on a fresh T4 (2026-12-05, two
runs):** the bootstrap takes 159–209s (`clone` 1–2, `venv` 5, `pip` 82–106, `mim` 14–17, `weights` 55–80), so a
cold VM leaves about 390–440s of the 600s deadline for inference. Both live runs failed before any frame was
rendered: the second — with the inference subprocess's output now streamed into the worker's stderr
(`musetalk: inference failed: exit N` plus its last 80 lines) — shows `scripts.inference` dying at import after
≈ 24s on `ValueError: Key backend: 'module://matplotlib_inline.backend_inline'` (the Colab kernel's
`MPLBACKEND`, inherited by the venv). The inference child now runs with `MPLBACKEND=Agg`, but that fix is unverified live:
a third run never reached the worker — `colab exec` lost the kernel websocket during startup on a `europe-west4`
runtime (open 21s against 0.25s on the two `us-west` runtimes, past the Colab CLI's 10s `REQUEST_TIMEOUT`) — and
0493 closes `failed` (operator decision 2026-12-05: no further sessions), so **inference time on a T4 is still
unmeasured** and the avatar path is not proven end to end.

**Wan2.1 weight source (0453 R2, 0492 R2).** `createWan21Provider` stages `python/wan21-i2v-models.json` (the
pinned `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers` snapshot, 34 files / 90.1 GB) and
`python/wan21-i2v-distill-lora.json` (lightx2v's step+CFG-distill LoRA,
`lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v@9bedb7ce`, one 739 MB file) beside the
worker, and uploads the Drive token when `KK_DRIVE_TOKEN_FILE` exists (default `~/.config/kk/drive-token.json`).
The worker restores the snapshot through §5a's `comfyui_model_cache.restore` into `/content/kk-wan21`
and the LoRA into `/content/kk-wan21-lora`, and reports `cache: "drive"` only when both came from
Drive; without a token, or on **any** cache/transport failure of either pin, that pin is downloaded
from the hub (the LoRA through `hf_hub_download` at its pinned revision) and the result reports
`cache: "local"` — a run never depends on the Drive cache, and the cold download stays visible in the
Content. Populate the snapshot cache with `bun run wan21:cache:populate` (§5a).

**Wan2.1 sampler and perf knobs (0453 R1, 0492 R4).** `KK_WAN21_STEPS` (default **4**, the lightx2v
distill recipe — 25 before 0492) and `KK_WAN21_OFFLOAD`: `model` (default) calls
`enable_model_cpu_offload()`, `none` moves the whole pipeline to `cuda` and is faster when it fits —
on a 40 GB A100 it did not fit at load (0453 spike). An invalid value exits nonzero instead of
silently offloading. `KK_WAN21_MODEL` still overrides the hub id. Every job loads and fuses the distill
LoRA before the pipeline is placed on the device, rebuilds the scheduler at `flow_shift=5.0` and renders
at `guidance_scale=1.0` (no CFG); there is no on/off switch — undistilled sampling is a code change.
The worker pip-installs `ftfy` before loading weights: stock Colab lacks it and Wan's prompt cleaner
calls it unconditionally. **Budget status (0492, measured 2026-12-05 on one A100-40GB session):** the distill
recipe loads and fuses on stock Colab and renders a 4-step clip in 64–71 s (33.1 GiB peak), but a job on a
fresh VM still does not fit 600 s: hub download 253 s + load with LoRA fuse 320 s = 573 s before the first
render, against roughly 300 s left once allocation and three renders are paid. The 4-step renders were not
retrieved for a visual check, so scene cuts are unverified. Keep `video: editorial` for the daily run —
`editorial-wan` is opt-in only and still times out, falls back to Ken Burns and spends the session's compute
units. The measured split and the closed operator decision (2026-12-05, option A) are recorded in task 0492's Solution.

**Failed-run worker log (0453 R3).** When `exec` exits nonzero or prints no `KK_COLAB_RESULT` line,
the runner writes the worker's complete stdout and stderr — each stream tail-capped at 1 MiB — to
`<outputDir>/colab-<jobType>-worker.log` and names that path in the returned error, whose inline
excerpt stays bounded at 300 characters. Both strip URL query strings, which carry the Colab session's proxy
token. A successful run writes no log.

Every job appends `{timestamp, gpu, durationSec, estimatedCcu, jobType, status}` to
`colab-ccu-ledger.jsonl` **at the works root** — `KK_WORKS_DIR` when set, else `<workDir>/..` for a
direct caller, because a per-run ledger would reset the rolling window every day. Before launching,
the runner sums the last 30 days against `maxMonthlyCcu` (default `180`) using conservative burn
factors (T4 ≈ 2, L4 ≈ 3, A100 ≈ 7 CCU/hour). A refusal launches nothing and costs nothing, and for
`wan21-i2v` it becomes the fallback warning; the estimate is intentionally approximate — Google
exposes no per-job CCU query.

**One budget across every video workflow (D91 R8).** The kk invocation boundary
(`apps/cli/src/invoke.ts`) hands every plugin child an absolute `KK_WORKS_DIR` resolved at the kk
invocation root, so the daily run and a standalone brief share one ledger and one admission claim even
though plugin children run with `cwd` = their package dir. Admission is serialized by an owner-checked
claim in the works-root `kk.db` (`colab-video-budget`, taken with `kk lock acquire --db
<works>/kk.db --name colab-video-budget --run <attempt-session> --ttl <ms>` and released with
`kk lock release` in a `finally`). The claim is held across the ledger read, the projected-cost check,
the whole Colab lifecycle, teardown and the ledger append, so the next run sees what this one spent.
A held claim is a **pre-allocation refusal** naming the holder; a claim whose release fails is
reported, and the lease expires on its own after the crash budget. The lease TTL and the projected
spend are the same bounded window — job deadline + kill grace + teardown cap + settlement allowance,
plus the two bounded lock operations for the lease — so admission and accounting cannot disagree.

## 5a. ComfyUI model cache (`python/comfyui_model_cache.py`)

The H3 provider's weights are pinned in `python/comfyui-h3-models.json` — the four MiniMax H3 FL2VA
files at `Comfy-Org/MiniMax-H3@4b53a35…`, each with its byte count and SHA-256. The Wan2.1 provider
(0453 R2) uses the same two operations over `python/wan21-i2v-models.json`, and over
`python/wan21-i2v-distill-lora.json` for its distill LoRA (0492 R2) (§5). Two operations keep a
verified Drive cache without ever fetching from the upstream source:

```bash
uv run --project . --offline --no-dev python python/comfyui_model_cache.py manifest --manifest python/comfyui-h3-models.json
uv run --project . --offline --no-dev python python/comfyui_model_cache.py populate \
  --manifest python/comfyui-h3-models.json --dest /content/ComfyUI/models --state /content/ComfyUI/models/.cache-uploads.json
uv run --project . --offline --no-dev python python/comfyui_model_cache.py restore \
  --manifest python/comfyui-h3-models.json --dest /content/ComfyUI/models --receipt /content/ComfyUI/models/restore.json
```

- **manifest** — strict: unknown fields, unsafe relative paths (absolute, `..`, a foreign separator), a
  repeated path and a non-64-hex digest are refused; the pinned digest is the only thing a receipt
  reports.
- **populate** — refuses when the *cache* lacks room for the missing bytes (Drive quota), verifies each
  local weight's size and SHA-256 against the pin before uploading, resumes an interrupted upload from
  Drive's confirmed offset (session ids persisted owner-only on the VM), and re-verifies the object's
  reported size/digest after upload. An expired session adopts an already-completed object instead of
  re-uploading.
- **restore** — adopts a local weight that already matches, otherwise streams into a sibling `.part`
  file, verifies size + SHA-256 and promotes atomically with `os.replace`. A corrupt or missing object
  fails naming the model path and the `populate` recovery step; nothing partial survives.
- Credentials come from the runtime's approved secret file (`KK_DRIVE_TOKEN_FILE`, default
  `~/.config/kk/drive-token.json`) with the `drive.file` scope; no token, upload-session URL or weight
  byte ever reaches a receipt. `python/tests/test_comfyui_model_cache.py` runs the whole contract
  against an in-memory Drive (`plugins/generations/video-gen/tests/comfyui-cache.test.ts` in the heavy
  tier).

## 5b. MiniMax H3 editorial provider (opt-in)

`provider: comfyui-minimax-h3` renders the editorial reel from first-frame → motion clips through a
**pinned ComfyUI API graph** on Colab, using the weights 0458 pins. It is opt-in and never selected
implicitly: the brief's runtime layer (or the operator `video:` config) must name it *and* a GPU class.
A100 is the default; `T4` is refused (the pruned int8 graph plus the resident text encoder do not fit
16 GB). The daily path keeps its Wan→Ken-Burns fallback; a standalone brief propagates the failure
unless `allowEditorialFallback: true` is set.

| Piece | Where |
| --- | --- |
| Provider seam | `src/visual-provider.ts` — returns a `clips` layer exactly like Wan2.1 |
| Runner contract | `src/colab-runner.ts` — `remoteArtifactName()` names `clip-N.mp4` for H3 (previously every non-Wan job fetched `presenter.mp4`), and only unique, expected basenames are transferred |
| Pinned graph | `python/comfyui-h3-i2v-api.json` — `Comfy-Org/ComfyUI@5f0d863a` (ships `comfy_extras/nodes_minimax_h3.py`), required nodes (`/object_info` preflight), fixed motion prompt, 736×416 @24 fps, 73 frames (H3's 17k+5 grid), 20 `res_multistep` steps; the upstream `Image to Video (MiniMax H3)` blueprint without the turbo LoRA or audio decode, saved as H.264 MP4 |
| Worker | `python/colab_comfyui_h3.py` — restores the verified cache into `$KK_COMFYUI_ROOT/models` (override `KK_COMFYUI_MODELS`), starts ComfyUI on loopback, checks the nodes, submits `/prompt`, polls `/history/<id>` under one deadline, copies exactly one expected clip |

Narration is never regenerated: the worker receives no audio path, and the shell keeps the episode
audio and captions. Content metadata records `renderProvider`, `captionsPath` and a typed
`renderProvenance` — `{ cache, comfyuiCommit, comfyuiRuntimeCommit, modelCache: { verified, restored } }`
— so a publisher can tell an H3 run from a local one and a rehearsal can prove which ComfyUI ran and that
the weights came from the verified cache. `python/tests/test_colab_comfyui_h3.py` covers the graph pin,
the node preflight, the submitted prompt, artifact selection, provenance and the CLI refusals.

`colab exec --file` ships only the worker source, so the runner stages its four siblings
(`drive_client.py`, `comfyui_model_cache.py`, the graph and the model manifest) into
`/content/` (`KK_COLAB_SUPPORT_DIR`; `colab upload` creates no subdirectory) first. The worker reads its argv from `KK_COLAB_ARGS`
and copies the first frame into `$KK_COMFYUI_ROOT/input/`, the only place `LoadImage` resolves names.
The live rehearsal is deferred to a deployment step; see §5c.

## 5c. Live cold/warm rehearsal (deferred from 0459 to 0463)

The fixtures prove the graph, the worker contract and the provenance. Only a live run proves that H3
renders on the intended China setup. **The rehearsal cannot run yet.** The runner allocates a fresh
VM for every attempt, so nothing can be prepared on it in advance, and two pieces never reach it:

| Gap | Why a fresh VM fails | Fix (task 0463) |
| --- | --- | --- |
| Drive credential | `drive_client.py` reads `KK_DRIVE_TOKEN_FILE` (default `~/.config/kk/drive-token.json`) and `KK_DRIVE_CACHE_FOLDER_ID` **on the VM**, while no worker reads `drivemount` (0453 R2) | Runner never runs `colab drivemount`, uploads `KK_DRIVE_TOKEN_FILE` to `/content/kk-drive-token.json` (`chmod 600` + `unlink` in `finally`), and forwards `KK_DRIVE_TOKEN_FILE` + `KK_DRIVE_CACHE_FOLDER_ID` |
| ComfyUI checkout | The worker refuses when `$KK_COMFYUI_ROOT/main.py` is missing | Worker clones `Comfy-Org/ComfyUI`, checks out the pin and runs `pip install -r requirements.txt` when the checkout is absent. That is source and Python packages only; weights still come only from the verified cache |

Once those land, the operator supplies five things:

1. **Colab CLI login.** Run `colab usage`. The first run goes through the CLI's OAuth browser flow,
   and the output shows the compute-unit balance. Use `colab pay` to top it up.
2. **CCU authorization.** The H3 job runs on an A100 (≈ 7 CCU/h, §5) or an L4 (≈ 3 CCU/h) under a
   1800 s deadline, so each run costs at most ≈ 3.5 CCU on A100 or ≈ 1.5 CCU on L4, and the cold +
   warm pair at most ≈ 7 CCU. L4 is proven: the 2026-12-04 rehearsal ran on L4 (cold 809 s, warm
   689 s) because Colab answered every A100 assign with `503 Service Unavailable`. When A100 is
   refused, set `gpu: L4` instead of waiting. The pair stays well inside the
   default `maxMonthlyCcu: 180`, and the runner refuses before allocating if the 30-day total would
   pass the cap.
3. **Drive credential (`drive.file`).**
   - Create a Desktop OAuth client in a Google Cloud project with the Drive API enabled.
   - Create an empty Drive folder for the cache. Its ID, the last segment of the folder's URL,
     becomes `KK_DRIVE_CACHE_FOLDER_ID`.
   - Mint the token once with `KK_DRIVE_CLIENT_SECRET=<client_secret.json> bun run h3:drive:login`, then
     confirm with `bun run h3:drive:check` (`setup.md` §3). The file is a refreshable
     `authorized_user` credential; `drive_client.py` refreshes the ~1 h access token itself.
   - `drive.file` only sees objects created by the **same OAuth client**, so populate and restore must
     use one client.
4. **Pinned weights, local, for the cold populate.** `populate` never downloads from upstream, so
   fetch the four manifest paths at the pinned revision, then upload them to the cache. Populate talks
   to the Drive API directly, so it can run on the operator machine:

   ```bash
   hf download Comfy-Org/MiniMax-H3 \
     diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors \
     text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors \
     vae/minimax_h3_video_vae_int8_convrot.safetensors vae/minimax_h3_audio_vae_fp32.safetensors \
     --revision 4b53a35191437de05370da548e59aeabe2a5a09a --local-dir ~/kk-h3-models
   KK_DRIVE_CACHE_FOLDER_ID=<folder-id> uv run --project . --offline --no-dev python python/comfyui_model_cache.py \
     populate --manifest python/comfyui-h3-models.json --dest ~/kk-h3-models --receipt populate.json
   ```

5. **The China runtime, named.** Task 0459 asks for evidence on "the intended China setup". Record
   which host runs `kk`, its network egress (direct or proxy) to Colab, Drive and GitHub, and the
   date. Rehearse on that host, not on a convenience machine.

**Procedure.** Write a brief whose runtime file sets
`provider: comfyui-minimax-h3, colab: { gpu: A100 }` (or `gpu: L4`), then run the standalone workflow (§1a) twice:

- **Cold** — the first run right after `populate`.
- **Warm** — a second run on a new VM. No populate; the cache is already verified.

Each run allocates its own VM, so the warm run proves that a fresh runtime renders from the cache alone.

**Evidence to keep** (per run, in task 0463's `## Testing`):
- `verification.json` from `video-verify`.
- `content.json` → `metadata.renderProvenance`:
  - `comfyuiRuntimeCommit` equals `comfyuiCommit`;
  - `modelCache.verified: true`;
  - `cache: "drive"`.
- The `colab-ccu-ledger.jsonl` lines.
- The populate receipt (cold only).
- An `ffprobe` of the MP4.

## 6. Output Content

```json
{
    "title": "今日 AI 要闻",
    "body": "…plan items' leads…",
    "format": "video",
    "metadata": {
        "generator": "kk:video-gen",
        "videoPath": "/abs/works/kk-news/20261127/32-video/20261127_video.mp4",
        "coverPath": "/abs/works/…/23-cover/20261127_07_cover_cover.png",
        "width": 1080,
        "height": 1920,
        "fps": 30,
        "durationSec": 52.4,
        "visualMode": "editorial",
        "renderProvider": "local-ken-burns",
        "captionsPath": "/abs/works/…/32-video/20261127_words.json",
        "tags": ["AI", "日报"]
    }
}
```

`renderProvenance` appears only for Colab providers that report it (H3). `fallbackUsed` and `warnings[]` appear only when a Colab run failed and the local reel took over;
`syntheticPresenter: true` marks the avatar modes. `ccuEstimated` is reserved in the schema but this
build reports spend through the ledger, not the Content.

## 7. Provisioning and running

The local runtime is provisioned once per machine (or after a model/browser cache wipe):

```sh
cd plugins/generations/video-gen
uv sync --locked --no-dev
uv run --locked --no-dev python -c "from faster_whisper.utils import download_model; download_model('small')"
bun -e 'import { ensureBrowser } from "@remotion/renderer"; await ensureBrowser();'
```

The renderer refuses to download Chromium mid-run (`onBrowserDownload` throws), so a missing cache is a
named provisioning failure rather than a silent network fetch inside a cron tick.

Direct run:

```bash
bun plugins/generations/video-gen/src/index.ts --in request.json --out content.json
```

In the daily pipeline the `video` node runs `kk stage daily-video-request <workDir> <runDate> <videoVar>`
then `kk executor run video-gen …`. The stage maps `editorial-wan` to `visualMode: editorial` +
`provider: wan21-i2v` and forwards any other value as the visual mode, so the plugin's own ladder is
the only validator. The node is gated on the `video` workflow var (`off` by default) and is
`onError: continue` — a lost video never costs the episode.

| Env | Used by | Meaning |
| --- | --- | --- |
| `KK_COLAB_BIN` | runner | `colab` binary (default `colab`). |
| `KK_COLAB_CACHE_DIR` | runner / workers | Weight cache dir; defaults to the Drive path. |
| `KK_WORKS_DIR` | ledger | Places `colab-ccu-ledger.jsonl` explicitly. |
| `KK_CAPTION_MODEL` / `KK_CAPTION_LANGUAGE` | caption worker | Model size (default `small`) and forced language (default autodetect). |
| `HF_HUB_OFFLINE=1` | caption worker | Set by the plugin; the model must already be downloaded. |

## 8. Tests

```bash
bun test plugins/generations/video-gen/tests/video-gen.test.ts   # fast, no spawn, no browser
bun run test                                                     # whole fast tier
bun run test:heavy                                               # the three render suites
```

The fast tier asserts the fail-closed ladder (zero spawn on a bad request), the hook-window bounds,
caption chunking, safe-zone/PiP geometry, prop building, the provider fallback table and the whole
Colab runner against a fake CLI — including teardown-per-attempt, timeout, budget refusal and ledger
append. `tests/render-e2e.test.ts`, `render-wan-e2e.test.ts` and `render-avatar-e2e.test.ts` are
registered in `scripts/test-suites.ts` as heavy-tier: they render real Chromium output and verify the
MP4 with `ffprobe`. The GPU workers' own contracts run without the `bun` tier, from this directory:
`uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'`
(fresh-VM bootstrap order, prepared-checkout shortcut and failure exits on a recording fake).
No test spends Colab compute or network.

## 5. Budget accounting and external jobs (0464, ADR-066)

`runColabJob` takes the shared `colab-video-budget` claim twice for SHORT critical sections, never for
the render:

1. **reserve** — read the rolling 30-day window, refuse when `rolling + full projected window`
   exceeds `maxMonthlyCcu`, append a typed `reserve` line keyed by the Colab session name, and record
   that session row (with its reservation) in `<works>/kk.db` BEFORE `colab new`, so an uncertain
   allocation is still stoppable.
2. **settle** — after confirmed teardown, mark the session settled exactly once under the same claim
   and append one `settle` line whose `estimatedCcu` is the DELTA against the reservation.

`readRolling30d` pairs the two lines by `ref` and accounts the pair at the reservation's timestamp:
legacy untyped lines are summed exactly as before, an orphan `settle` is ignored, an aged-out
reservation contributes nothing, and each pair is clamped at zero. A reservation whose remote stop
could not be confirmed is never refunded.

The plugin therefore depends on `@gobing-ai/kk-store` (public package imports only) and is driven by
`kk job submit` when it runs as a Spur external job: the managed child receives
`KK_EXTERNAL_JOB_ID` and an absolute `KK_WORKS_DIR`, while a direct `kk executor run video-gen`
caller keeps its normal works-root resolution and a null `job_id`.
