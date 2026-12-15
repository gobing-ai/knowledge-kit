---
kind: design
title: "Centralized daily-news-video skill and 5-stage short-video pipeline"
status: implemented
created_at: 2026-12-14
updated_at: 2026-12-15
related: [D9, D94]
tags: [design, D94, skill, video-gen, musetalk, publish]
---

# Centralized daily-news-video skill and 5-stage short-video pipeline

Extends [short-form-video-promotion.md](short-form-video-promotion.md) (ADR-060, D9) for feature **D94**.

## 1. Centralized Skill (`plugins/kk/skills/daily-news-video/SKILL.md`)

All Daily AI News promotional short-video rules, prompts, duration/word budgets, format selection, and three-channel publish adaptation live in `plugins/kk/skills/daily-news-video/SKILL.md` (mirroring `daily-news-cover` and `daily-news-illustrations`), installed across coding agents via `superskill install kk`.

## 2. Five-Stage Generation Pipeline

Instead of slicing the 15-minute daily podcast audio (`30-audio/`), each daily promotional short runs five explicit stages:

1. **Headline extraction**: Read `21-plan/<date>_03_plan_plan.json` and `24-script/<date>_08_script-write_plan.json` to select the emphasized headline item(s) and grounded source facts.
2. **Format-calibrated script budgeting**: Compute target spoken character count from target duration and measured `voxcpm-tts` (`robin-news`) speech rate (`~5.6 chars/s`, `targetChars ≈ (targetDurationSec - totalGapSec) * 5.6`):
   - `editorial` / `hybrid-pip` / stitched `avatar`: **35–45s** (**190–240 chars**).
   - Single-pass `avatar`: **15–18s** (**85–100 chars**).
   Author a `VoiceScript` YAML (`language: zh`, `default_profile: robin-news`) constrained to this budget.
3. **Dedicated voiceover synthesis**: Invoke `kk executor run voxcpm-tts` to synthesize the short-video WAV and verify `qc.passed === true`.
4. **Format-specific material generation**:
   - `local-ken-burns` / `wan21-i2v`: Existing `editorial` stills/motion path.
   - `hybrid-pip`: `presenterWindows` (e.g. `0–12s` and `30–42s`) over `musetalk`.
   - `avatar` (>18s stitched): Multi-segment MuseTalk lip-sync stitching (see §3).
5. **Composite, render & verify**: `kk stage run video-prepare` -> `kk executor run video-gen` -> `kk stage run video-verify` with Simplified Chinese captions (`zhconv` + `initial_prompt` in `align_captions.py`) and `完整节目播客 · 请搜索「咸话咸说」` outro CTA.

## 3. Multi-Segment MuseTalk Stitching (`avatar` > 18s)

- `video-gen/src/index.ts` rebases the WAV's matching sentence cuts to the hook clock. It adds
  silence boundaries when needed and refuses any unsplittable span over 15 seconds before allocation.
- `colab-runner.ts` validates one output per audio segment before reserving capacity. One invocation
  of `colab_musetalk.py` processes the ordered pairs sequentially in one session. For three 15-second
  segments on T4, use `colab.timeoutMs: 2400000` in the separate runtime file.
- `musetalk-segments.ts` joins the clips with five-frame ffmpeg dissolves. Remotion plays the
  original hook audio once.

## 4. Three-Channel Publish Bridges & Fixes

- **`xhs-pub` (`上传视频`, `draft`)**: Bridge `video-gen` `Content` (`metadata.videoPath` -> `metadata.video`) and enforce `title.length <= 20` before browser launch.
- **Shipinhao** (`shortVideo`, `draft`) uses a 3:4 profile card. Requested covers pass through
  at 3:4 or receive a centered crop. A failed crop stops the draft. Confirmation requires a fresh
  ID on `/platform/post/draftListManager` and matching saved detail on the channel origin,
  including positive evidence for a requested cover. Selectors have offline fixture coverage only.
- **`youtube-pub` (`private`)**: Add a preflight readiness check for `~/.config/kk/youtube-oauth.json` (`0600`) or `KK_YOUTUBE_CLIENT_ID` / `KK_YOUTUBE_CLIENT_SECRET` / `KK_YOUTUBE_REFRESH_TOKEN` with actionable setup instructions when absent.
