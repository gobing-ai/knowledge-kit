---
kind: design
title: "Centralized daily-news-video skill and 5-stage short-video pipeline"
status: proposed
created_at: 2026-12-14
updated_at: 2026-12-14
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

In `plugins/generations/video-gen/src/visual-provider.ts` (`createAvatarProvider('musetalk', ...)`):
- Split audio longer than `18s` at sentence/silence boundaries into `<=15s` chunks.
- Allocate **one** Colab T4 session via `colab-runner.ts`, upload the portrait and chunks once, run `colab_musetalk.py` sequentially per chunk, download all chunk clips, and stop the session once.
- Stitch chunks in Remotion (`AvatarReel`) / `ffmpeg` with a 4–6 frame cross-dissolve or a 1–2s headline card cutaway at segment boundaries to mask minor pose discontinuities.

## 4. Three-Channel Publish Bridges & Fixes

- **`xhs-pub` (`上传视频`, `draft`)**: Bridge `video-gen` `Content` (`metadata.videoPath` -> `metadata.video`) and enforce `title.length <= 20` before browser launch.
- **`shipinhao-pub` (`shortVideo`, `draft`)**: In `plugins/publishings/shipinhao-pub/src/flow.ts`, handle non-9:16 daily covers (e.g. `1344×576`) in `cover-attach` (crop/scale or skip when incompatible) and confirm `draft-receipt` against persisted draft state on `/platform/post/draftListManager` rather than assuming an ID-bearing URL on `/platform/post/create`.
- **`youtube-pub` (`private`)**: Add a preflight readiness check for `~/.config/kk/youtube-oauth.json` (`0600`) or `KK_YOUTUBE_CLIENT_ID` / `KK_YOUTUBE_CLIENT_SECRET` / `KK_YOUTUBE_REFRESH_TOKEN` with actionable setup instructions when absent.
