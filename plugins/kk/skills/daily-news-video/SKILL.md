---
name: daily-news-video
description: >-
  Use the daily-news-video skill for the daily AI news promotional short video: make today's short
  video, write the short-video script, budget the short voiceover, render the avatar or editorial
  short, verify the video deliverable, prepare the XHS/Shipinhao/YouTube draft handoff. Owns the
  five-stage procedure and both format budgets plus the voiceover QC gate and runtime/GPU
  boundaries; authors prose only while code selects sources and confirms saves.
requires: [cli:kk, cli:spur, local-fs]
---

# daily-news-video — daily promotional short video

## Purpose

One daily promotional short, one reproducible five-stage procedure: from the day's `21-plan` and
`24-script` artifacts to a verified, reviewable 9:16 payload for Xiaohongshu, Shipinhao and YouTube
Shorts. This skill is the single source of truth for the operator's short-video workflow: admitted
sources, both format budgets, the `robin-news` voiceover gate, brief-media vs runtime/GPU
separation, compose and verify, and three safe handoffs. Stop at verified, reviewable payloads and
require explicit operator approval before any remote action.

Owned elsewhere — read only, leave untouched: generator internals
(`plugins/generations/video-gen`), channel adapters and preflight (`plugins/publishings/*`), the
render workflow (`plugins/kk/workflows/kk-video-generate.yaml`), the 15-minute podcast episode and
its `30-audio/` stem, and the GPU model choice. The agent authors prose; the tested commands in
`plugins/generations/video-gen/src/daily-short-cli.ts` and the existing executors and stages own
selection, counting, rendering and save confirmation. Use only the tested interfaces here; stop
when an environment's example differs from them.

## Prerequisites

- Bun 1.4.3, `ffmpeg`/`ffprobe`, `uv`, and `kk` on PATH (from a checkout use
  `bun apps/cli/src/index.ts`; run `bun scripts/bundle-plugins.ts` after editing
  `plugins/kk/scripts` or `plugins/kk/workflows` so the bundled copy matches the checkout).
- `plugins/generations/video-gen` provisioned offline: `uv sync --locked --no-dev`, cached
  `faster-whisper` `small` model, Remotion Chromium (`plugins/generations/video-gen/README.md`).
- `voxcpm-tts` pointed at the operator's anchored `robin-news` profile
  (`VOXCPM_PROFILES_PATH`, e.g. `~/.config/kk/voices/voxcpm-profiles.json` with a `reference` or
  `continuation` profile). The shipped `instruct` placeholder refuses multi-segment scripts.
- A day directory holding `21-plan/<date>_03_plan_plan.json`, `24-script/<date>_08_script-write_plan.json`,
  and optionally `21-plan/<date>_05_script_identity.json`; operator-supplied media plus a separate
  `runtime.yaml` per run; XHS/Shipinhao browser sessions and YouTube OAuth2 configured for the
  handoffs you intend to take.

## The five stages

### 1. Plan the short (headline extraction)

```bash
bun plugins/generations/video-gen/src/daily-short-cli.ts plan <dayDir> <YYYYMMDD> <mode> <outDir>
```

`plan` reads the day's plan docs (array or `metadata.docs`) and curated `items`, joins trimmed unique
IDs in curated order, and writes `<outDir>/short-plan.json` (`lead`, `facts`, `ids`, `sourceUri`,
`mode`, `bounds`, `targetChars`). When the episode identity file exists it must be `status: "frozen"`
with `title` and `headline`; its `supportingSourceIds` restrict the curated-order selection, and
every listed ID must resolve to a curated item and plan doc. Refuse a withheld identity, an
unsupported or missing source ID, duplicates, or absent title/body/lead; report the gap and keep the
admitted story. The fresh fixture run, both clean outputs and both refusals are in
`references/walkthrough.md`.

### 2. Budget and author the script

- **Formula:** `targetChars ≈ (targetDurationSec − totalGapSec) × 5.6`, aiming at the window
  midpoint and clamped to the inclusive bounds:
  `clamp(round(((minSec + maxSec)/2 − sum(gap_ms)/1000) × 5.6), minChars, maxChars)` — 224 for a
  0-gap 35–45s window, 92 for 15–18s.
- **Count convention:** non-whitespace, non-punctuation Unicode code points across all spoken
  `segments[].text` joined. Every code point counts once (one CJK character or Latin letter = 1);
  whitespace and Unicode punctuation (`\p{P}`) count 0.
- **VoiceScript `<outDir>/voice.yaml`:** `language: zh`, `default_profile: robin-news`, one or more
  sentence `segments` with `text` and explicit non-negative `gap_ms`, and a `source_review` block
  whose `lead` and `ids` equal `short-plan.json` exactly (same order).

| Mode | Brief format | Duration | Spoken characters |
| --- | --- | --- | --- |
| `editorial` | `editorial` | 35–45s | 190–240 |
| `hybrid-pip` | `hybrid-pip` | 35–45s | 190–240 |
| `avatar-stitched` | `avatar` | 35–45s | 190–240 |
| `avatar-single` | `avatar` | 15–18s | 85–100 |

```yaml
title: <plan lead>
language: zh
default_profile: robin-news
source_review:
  lead: <plan lead verbatim>
  ids: [<plan ids in order>]
segments:
  - text: <one sentence of grounded spoken copy>
    gap_ms: 150
    speed: 1.15
  - text: <closing sentence>
    gap_ms: 0
    speed: 1.15
```

`speed` is VoiceScript's own per-segment control and stays optional. The anchored reference voice
measures about 4.1–4.6 spoken chars/s at natural pace, below the 5.6 budget estimate; when an
in-bounds script renders outside the seconds window, rewrite wording or `speed` inside the same
character window (the 0549/0551 examples use 1.15–1.25) and keep speech untrimmed.

### 3. Synthesize and gate the voiceover

Prepare the media and runtime files described in Stage 4 first. A retry replaces the WAV in place,
so the helper removes the previous brief before it launches the executor.

```bash
bun plugins/generations/video-gen/src/daily-short-cli.ts synth <outDir>
```

`synth` validates `voice.yaml` against `short-plan.json`, writes `<outDir>/docs.json` — one
schema-valid `Doc` in a `Doc[]` with the YAML in `body` and plan provenance (`generator`, `mode`,
`sourceIds`, `lead`, `bounds`) in `metadata` — deletes any stale `voice.json`, then runs
`kk executor run voxcpm-tts --in <outDir>/docs.json --out <outDir>/voice.json`. It accepts the result
only when the executor exits 0, `voice.json` is fresh and readable, `metadata.audioPath` names a
readable WAV, `metadata.qc.passed === true`, and `ffprobe` duration sits inside the mode's inclusive
seconds window. Only then it writes `<outDir>/brief.yaml` and the WAV-adjacent
`<outDir>/voice.wav.cuts.json` sidecar (segment end times from cumulative
`metadata.segments[].duration` plus authored gaps, keyed by WAV SHA-256).

Check the measured gates yourself: probe `<outDir>/voice.wav` with `ffprobe` and read
`metadata.qc.passed`, `metadata.qc.overallScore`, `metadata.segments`. Any failure — nonzero
executor, failed or missing QC, out-of-window duration, missing WAV — stops for a script rewrite;
keep speech untrimmed and keep `30-audio/` episode audio out of the short.

### 4. Supply brief media separately from the runtime provider/GPU

`synth` reads operator media from `<outDir>/media.json` and runtime from a separate
`<outDir>/runtime.yaml` (provider, GPU and credentials stay out of the brief). It refuses before
writing `brief.yaml` when either is missing or disagrees with the mode.

- **Brief media** (`media.json`; paths absolute or relative to `<outDir>`):
  - `editorial` — `images`: at least one readable still (the first is the Content cover); optional
    `style` (`daily-ai` adds the `AI 日报` brand chip and the default CTA, `neutral`, `salty-pilot`).
  - `hybrid-pip` — `images` stills, a presenter `portrait` (`.png`/`.jpg`/`.jpeg`/`.webp`) and
    bounded `presenterWindows` (`{ startSec, endSec }` in rendered-video seconds: ordered,
    non-overlapping, positive length, ending at or before the WAV duration; e.g. 0–12s and 30–42s on
    a 42s reel). Keep each window about 8–15s — one MuseTalk job renders per window.
  - `avatar` (`avatar-single` and `avatar-stitched` both map to `format: avatar`) — a presenter
    `portrait`; `images` optional.
- **Runtime** (`runtime.yaml`, separate from the brief):
  - Editorial stills: `provider: local-ken-burns` (local render, no GPU or network use).
  - Editorial motion: `provider: wan21-i2v` plus `colab: { gpu: L4|A100 }`. A standalone brief
    propagates GPU failures unless the runtime sets `allowEditorialFallback: true`; report a
    local Ken-Burns fallback, disclosed on the emitted Content as `metadata.fallbackUsed: true` with
    `metadata.warnings`.
  - `hybrid-pip` / `avatar`: `provider: musetalk` plus `colab: { gpu: T4 }`. Avatar modes fail
    closed: a presenter failure exits nonzero and writes no Content.
  - Full-screen MuseTalk over 18s through 45s (`avatar-stitched`) splits the audio at the sidecar
    sentence cuts, adding ffmpeg silence boundaries for gaps over 15s, and renders ≤15s segments as one Colab
    job on a single budgeted session. Each segment must fit the T4 budget model
    `estimateSec = 220 + 12.5 × audioSec`, and the sum of estimates must stay within 90% of the
    session timeout; declare `colab.timeoutMs: 2400000` for three 15s chunks, and respect smaller
    caps, CCU limits (`maxMonthlyCcu`, default 180 rolling 30 days) and the outer deadline.
  - Cost refusal: an over-budget estimate fails before any allocation naming the segment/audio
    seconds and the budget. Shorten the script or window, respect the documented `colab.timeoutMs`,
    and keep segments on one session instead of splitting an unsplittable span.

### 5. Compose, render and verify

For a standalone brief (stage 1–4 output), `root=<run_dir>/<run_id>`:

```bash
kk stage run video-prepare <outDir>/brief.yaml <run_dir> <run_id> <outDir>/runtime.yaml
kk executor run video-gen --in <root>/request.json --out <root>/content.json
kk stage run video-verify <run_dir> <run_id>
```

This direct executor sequence is the **manual** local path: `video-prepare` resolves the brief into
`<root>/request.json` and refuses a `<run_id>` that already holds content, video or a receipt — pick
a fresh id per attempt; `video-gen` writes `<root>/content.json`; `video-verify` writes
`<root>/verification.json` only after every check passes. The **managed** path is the shipped
workflow `plugins/kk/workflows/kk-video-generate.yaml`: its render node submits `kk job submit
video-gen` through `kind: job.await` (`wait: daemon`, `resource: colab-gpu`, `deadlineMs: 7200000`)
with `kk job status|cancel`, asserts the job's `content_path` equals this run's `content.json`, then
runs the same verify and freezes the bundle — settle it with `spur self serve` or
`spur workflow continue <run-id> --wait`. Start it with:

```bash
spur workflow run plugins/kk/workflows/kk-video-generate.yaml --vars \
  '{"brief_file":"<abs brief.yaml>","run_dir":"<abs run_dir>","works_root":"<abs .works>"}'
```

Verify three things separately; a PASS on one proves only its own check:

1. **`verification.json`** — `status: PASS`, H.264 1080×1920 at 30 fps, AAC audio, `videoPath` this
   run's `video.mp4`, and `durationSec` within 0.25s of `contentDurationSec`.
2. **`words.json`** — `language: zh`, non-empty word track with timing, and every word already
   Simplified Chinese (the `zhconv` `zh-cn` conversion in `align_captions.py` preserves timing and
   Latin names, so re-converting is a no-op). Cross-check against the evidence you expect.
3. **Visible outro CTA** — the final frame shows `完整节目播客 · 请搜索「咸话咸说」` (the shell's
   built-in default; check a frame yourself because `video-verify` checks media facts only).

## Failure stops

| Symptom | Stop and do |
| --- | --- |
| Withheld identity, unsupported/missing source ID, duplicate ID, absent title/body/lead | Refuse the lead, report the gap, and keep the admitted story. |
| `voice.yaml` source review / lead / IDs mismatch, wrong `language` or `default_profile`, missing `gap_ms` | Rewrite the script fields to match `short-plan.json`; leave the plan untouched. |
| Spoken copy outside the inclusive character window | Rewrite the copy inside the window; the gate refuses before synthesis. |
| Executor nonzero, missing/failed `metadata.qc.passed`, missing WAV, or WAV duration outside seconds | Rewrite the script (wording/`speed` inside the char window). Keep speech untrimmed and keep `30-audio/` episode audio out of the short. |
| Missing images/portrait, empty/unbounded/overlapping `presenterWindows`, missing/invalid `runtime.yaml`, presenter provider without `colab.gpu` | Supply the operator media/runtime and re-run `synth`. Validation follows speech synthesis and precedes brief creation and GPU allocation. |
| MuseTalk T4 estimate over 90% of the timeout or an unsplittable span | Shorten the script/window or declare the documented `colab.timeoutMs`; respect the cap and keep one session. |
| Presenter failure in `avatar`/`hybrid-pip`, or failed `video-verify` (stale/mismatched/wrong codec/geometry/duration) | Stop; no Content or receipt is written. Re-render in a fresh `<run_id>`; leave `content.json` and the receipt untouched. |
| Editorial `wan21-i2v` fallback ran (`metadata.fallbackUsed`) | Disclose `metadata.fallbackUsed` and `metadata.warnings` before handoff. |

## Channel handoffs

All three handoffs end at a verified, reviewable payload. Each runs from the video-gen Content or
its channel variant. Full payload fields, exact commands and fixture-transport outcomes live in
`references/channel-handoffs.md`.

| Channel | Safe handoff | What must hold before it is reviewable |
| --- | --- | --- |
| Xiaohongshu | `上传视频`, `draft` | `metadata.video` present (the adapter fills it from `metadata.videoPath` for video-gen Content) and `title` ≤20 UTF-16 units (longest whole-grapheme prefix; an empty result refuses). Missing media refuses before any browser opens. The adapter copies Content/metadata and keeps the original untouched. |
| Shipinhao | `shortVideo`, `draft` | `metadata.videoPath` plus a requested `metadata.coverPath` if any; a non-3:4 cover is centre-cropped to 3k × 4k in a temporary PNG removed in `finally` (exact 3:4 passes through; failures refuse before launch). Success requires fresh draft-manager proof on `/platform/post/draftListManager` — baseline stable ids before 保存草稿, then exactly one fresh matching list+detail entry (normalized title/description and saved cover/original). Absent, stale, duplicate, mismatched or unreadable-baseline evidence is a typed `draft-receipt` failure — stop and report the unknown outcome instead of saving again. |
| YouTube Shorts | `--preflight`, then `private` upload | `bun plugins/publishings/youtube-pub/src/index.ts --preflight` exits 0 only when the three `KK_YOUTUBE_*` variables or an owner-only (`chmod 600`) `~/.config/kk/youtube-oauth.json` with `client_id`, `client_secret`, `refresh_token` are present; it makes zero HTTP requests and prints no secrets, otherwise exits nonzero with redacted setup guidance. Upload defaults to `private`; a `public` upload needs explicit operator approval. Report quota/403 refusals without retry. |

**Require explicit operator approval before any remote action** (browser publish, YouTube upload).
Never retry an uncertain save. Use `references/channel-handoffs.md` to review each payload and
cross-check the channel's offline proof before requesting approval.

## References

- `references/walkthrough.md` — one reproducible fresh run: day fixtures, `plan`/`synth` for both
  budgets, media/runtime examples, the compose chain, verification checks and observed outputs.
- `references/channel-handoffs.md` — the three channel payloads, safe commands, preflight outputs,
  confirmation rules and fixture-transport replay results.
