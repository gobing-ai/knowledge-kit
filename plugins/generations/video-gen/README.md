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
style: daily-ai                                 # neutral | daily-ai | salty-pilot (default neutral)
description: 一句话说明                        # optional; becomes the Content body
portrait: media/host.png                        # required by avatar and hybrid-pip
clipId: C0012-02                                # optional; operator ledger id, copied into the Content
clip: { startSec: 2, endSec: 22 }               # optional; must sit inside the probed audio
presentation: { captionStyle: off }             # optional; kinetic | off, brandLabel, cta, aiLabel
```

The schema is strict: an unknown key fails the run. Resolution order:

1. **Presentation** — brief → style → format → built-ins (`captionStyle: kinetic`, the shell's own
   podcast CTA, `aiLabel: off`). `resolveVideoBrief().sources.presentation` names the winning layer
   per field. `aiLabel: always` forces the `AI生成` disclosure chip onto an editorial frame (the
   cloned-voice waveform video); `avatar` and `hybrid-pip` always carry exactly one chip, so an
   `aiLabel: "off"` there is refused by name rather than hiding a legal notice.
   `ctaByPlatform` (0553) carries platform-keyed outro copy: keys `shipinhao`, `xhs`, `bilibili`,
   `youtube`, `default`. The per-run `runtime_file` selects one with `platform: <key>`; each
   presentation layer resolves exact key → map `default` → its plain `cta`, and
   `sources.presentation.ctaPlatform` names the key that fired (omitted for a plain CTA). A platform
   key only selects TEXT — it authorises no publishing and infers no target channel. `salty-pilot`
   already ships the show's own CTA, so a pilot brief declares only the platform variants it wants:

   ```yaml
   style: salty-pilot
   presentation:
     ctaByPlatform:
       shipinhao: 视频号搜「咸话咸说」看全集
       default: 完整节目见播客 · 搜索「咸话咸说」
   ```
2. **Format/style** — shipped portable presets only: `presets/formats/{editorial,avatar,hybrid-pip}.yaml`
   and `presets/styles/{neutral,daily-ai,salty-pilot}.yaml` (`salty-pilot` is the 咸话咸说 pilot's
   show-branded CTA + brand chip, editorial chip on). An unknown name is refused by name, and a name that
   is not one lowercase path segment (separators, `..`, dots) is refused before any read.
3. **Runtime** — explicit `runtime_file` > the operator config's `video:` key (`KK_CONFIG`, else
   `~/.config/kk/config.yaml`) > safe defaults. Runtime fields: `provider`,
   `allowEditorialFallback`, `colab: { gpu, timeoutMs, maxMonthlyCcu, cacheDir }`. Provider, GPU and
   credentials never live in a brief or a preset.

Preflight refusals (all before a renderer or GPU exists): missing/empty audio, image or portrait;
`editorial`/`hybrid-pip` without a still; `avatar`/`hybrid-pip` without a portrait or without a named
presenter provider; any GPU provider without `colab.gpu`; a clip outside the probed source;
`presenterWindows` on anything but `hybrid-pip`, an empty window list, or windows that are
unordered, overlapping, zero-length or end after the resolved reel; an unknown format/style/preset
key.

`presenterWindows` are seconds on the **rendered video** (t = 0 is the first frame, i.e. the start of
the sliced hook audio), not on the source audio, and one presenter clip is required per window. The
bubble hard cuts in and out — there is no fade — and the windows never change the reel's length or
audio.

```yaml
# a hybrid-pip half: the host bubble shows only in the opening and closing windows
format: hybrid-pip
portrait: media/host.png
presenterWindows:
  - { startSec: 0, endSec: 8 }      # 0–8s of the rendered video
  - { startSec: 37, endSec: 45 }    # last 8s; the checked reel here is 45s long
``` Standalone editorial GPU failures propagate unless the runtime sets
`allowEditorialFallback: true` — the daily path keeps its unconditional Wan→Ken-Burns fallback.

Artifacts land in the brief's `outputDir` (default `<brief dir>/output`) as `hook.wav`, `words.json`,
`video.mp4`, `public/` and the `--out` Content — never the daily `<date>_*` names. A presenter render
also writes `presenter-timing.jsonl`: one JSON line per MuseTalk job (window, audio seconds, estimate,
measured `stageSec` for allocate/upload/exec/download/stop, the worker's own bootstrap and inference
seconds, and the ledger total), and the Content metadata carries `clipId` plus the per-window
`presenterTiming` totals so a render can be joined to the operator's tracking ledger.

**Pilot material (D92).** `docs/pilot-runbook.md` is the operator's runbook for the 咸话咸说
digital-human pilot: input bounds per format, the render commands, how to read
`presenter-timing.jsonl`, the 600 s job budget, and the pre-publish QA checklist. Copy a template from
`examples/pilot/{editorial,hybrid-pip,avatar}.brief.yaml` to start a run; each one resolves through
`resolveVideoBrief` as written (test: `tests/brief.test.ts`).

### Daily promotional shorts (D94)

From the repository root, choose a fresh output directory and run

```bash
bun plugins/generations/video-gen/src/daily-short-cli.ts plan "$DAY" "$DATE" editorial "$OUT"
# Prepare voice.yaml, media.json and runtime.yaml in "$OUT" before synthesis.
bun plugins/generations/video-gen/src/daily-short-cli.ts synth "$OUT"
```

`DAY` contains the dated `21-plan` and `24-script` files for `DATE` (YYYYMMDD).
Use `short-plan.json` to author the Mandarin `robin-news` script and its source review.
Choose `editorial`, `hybrid-pip` or `avatar-stitched` for 190–240 spoken characters and 35–45 seconds.
Use `avatar-single` for 85–100 characters and 15–18 seconds. The helper checks the measured WAV
duration and QC before handing `brief.yaml` to the standalone workflow. A retry invalidates the
previous brief and cut file before replacing the audio. See the
[walkthrough](../../kk/skills/daily-news-video/references/walkthrough.md) for complete inputs.

Full-screen MuseTalk above 18 seconds uses one session for all segments. Sentence cuts and
silence boundaries must keep every segment at most 15 seconds. For three 15-second segments
set `colab.timeoutMs: 2400000` in the runtime file. The T4 check sums segment estimates against
90% of that timeout and refuses an insufficient budget before allocation.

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

### Narration-led editorial shorts

Start with an original explainer script or a reviewed Media Desk draft. Record or synthesize a
narration take, then place it and the reviewed stills next to this brief:

```yaml
title: When to use a dialog
audio: narration.wav
images: [opening.png, dialog.png, summary.png]
imageCues: ["open the dialog", "here is the rule"]
presentation:
  cta: "Try it in your next design"
```

The first still starts immediately. Each phrase starts the next still at the onset of its first
recognized word. Both phrases must occur once in the selected audio, in the listed order. Matching
ignores punctuation and case. Chinese and Japanese writing can match across transcriber token
boundaries, with timing limited to the containing recognized word. If transcription differs from
the script, inspect the run's `words.json` and pick distinctive recognized phrases. Replace the
narration and run again with a fresh run ID to retime the cuts. Omit `imageCues` for equal-time
slides. Cue-driven briefs require the `editorial` format and `local-ken-burns` provider. If your
operator config selects a GPU provider, pass a per-run runtime file with `provider: local-ken-burns`.

Use the standalone workflow above, then check the video and its `verification.json`. In the preview,
check pronunciation, cuts, captions, readability on a phone, and the factual claims before using the
frozen bundle for publishing. See [the design](../../../docs/design/reusable-video-generation.md#narration-anchored-editorial-cuts-d911)
for the tool comparison and how browser demos and publishing fit.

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
| `HybridPipReel` | `EditorialReel` canvas plus a 320px circular MuseTalk bubble at bottom-left, clear of the overlay margins by construction; one `Sequence` per `presenterWindows` entry, so the bubble only shows inside them, and the reel owns the frame's single `AI生成` chip (the inner canvas is rendered with `aiLabel={false}`). |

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

Avatar workers cache weights under `KK_COLAB_CACHE_DIR` (default `/content/drive/MyDrive/kk-video-cache`;
unmounted, so they keep a VM-local cache). EchoMimicV2 expects a prepared upstream checkout at `KK_ECHOMIMIC_REPO`.

**MuseTalk fresh-VM bootstrap (0493).** `colab_musetalk.py` uses a prepared `--repo` / `KK_MUSETALK_REPO`
checkout only when it already holds `scripts/inference.py` and every v15 weight; otherwise it builds one under
`/content/kk-musetalk`: MuseTalk pinned to `c7513c27`, an isolated uv Python 3.10 env (torch 2.0.1 cu118,
upstream `requirements.txt`, `setuptools==69.5.1` for mmengine's `pkg_resources`, mmcv 2.0.1 from the
openmmlab cu118/torch2.0 wheel index), and ten sha256-verified weights from pinned revisions. Inference runs with
the env's interpreter, `MPLBACKEND=Agg` and no inherited `PYTHONPATH`, its output streamed into the worker log.
Any failed step exits 1 with `musetalk: bootstrap failed: <step>: …`. Live T4 run (2026-12-05): 408.9 s
end-to-end for a 12 s hook against the 600 s timeout; the env is ready about 145 s after the worker starts.

**The T4 job budget (0530, retuned 0534).** That measurement is a cost model, not an anecdote: one job
costs `estimateMusetalkJobSec(audioSec) = 220 s + 12.5 s × audioSec`, fitted 1–7 % above the 0534 live
jobs (347.38–365.96 s over four 12 s windows, 385.92 s for 15 s), so 12 s ≈ 370 s, 15 s ≈ 408 s and 25 s ≈ 533 s
— the largest clip that clears the 540 s budget (90 % of the 600 s timeout). Live runs cover only
12–15 s; past that the model's steeper-than-measured slope is the safety margin. Every
MuseTalk job on a `T4` (each `presenterWindows` entry, the full-screen `avatar` clip and the
no-window `hybrid-pip` clip) is refused before its slice or session when the estimate exceeds that
budget, naming the window, its audio length, the estimate and the limit. On `L4`/`A100` the guard
does not run. The runtime never increases a timeout automatically. See
[daily promotional shorts](#daily-promotional-shorts-d94) for the full-screen batch budget.

A brief with `presenterWindows` therefore runs **one job per window**, sequentially, each slicing
the already-cut hook audio without the teaser fades (`presenter-audio-<n>.wav`), writing
`<runDate>_presenter_<n>.mp4` and keeping its own failure log
(`colab-musetalk-worker-<n>.log`). Each window pays the fixed bootstrap again, which is why the
pilot uses two short windows rather than one long clip.

**Wan2.1 weight source (0453 R2).** `createWan21Provider` stages `python/wan21-i2v-models.json` (the
pinned `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers` snapshot, 34 files / 90.1 GB) beside the worker, and
uploads the Drive token when `KK_DRIVE_TOKEN_FILE` exists (default `~/.config/kk/drive-token.json`).
The worker restores the snapshot through §5a's `comfyui_model_cache.restore` into `/content/kk-wan21`
and reports `cache: "drive"`; without a token, or on **any** cache/transport failure, it downloads
from the hub and reports `cache: "local"` — a run never depends on the Drive cache, and the cold
download stays visible in the Content. Populate the cache with `bun run wan21:cache:populate` (§5a).

**Wan2.1 perf knobs (0453 R1, 0492).** The worker loads the lightx2v step+CFG-distill LoRA
(`python/wan21-i2v-distill-lora.json`, +739 MB, restored like the base snapshot or fetched from the hub), fuses it, and
samples with UniPC (`flow_shift` 5.0) and CFG off (`guidance_scale` 1.0). `KK_WAN21_STEPS` defaults to 4, chosen by the
0492 spike, and `KK_WAN21_OFFLOAD`: `model`
(default) calls `enable_model_cpu_offload()`, `none` moves the whole pipeline to `cuda` and is faster
when it fits — on a 40 GB A100 it does not (OOM at load, 0453 spike). An invalid value exits nonzero instead of
silently offloading. `KK_WAN21_MODEL` still
overrides the hub id. The worker pip-installs `ftfy` before loading weights: stock Colab lacks it and Wan's prompt
cleaner calls it unconditionally. **Budget status (0492 spike, A100-40GB):** a 3-still job still does not fit
600 s. Rendering is now 60–67 s per clip at 4 steps (it was 166 s at 25 steps), but the job is bound by load and
allocation: `colab new` ~165 s (with 503 retries), cold hub download ~258 s, load + fuse 316 s, so ≈ 955 s cold.
`editorial-wan` times out and falls back to Ken Burns. Keep `video: editorial` for the daily run; the budget decision
is the 0492 escalation (`.spur/run/0492-question.md`).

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
(0453 R2) uses the same two operations over `python/wan21-i2v-models.json` (§5). Two operations keep a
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
MP4 with `ffprobe`. No test spends Colab compute or network.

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
