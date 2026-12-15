---
schema_version: 1
id: "D94"
name: "Centralized daily-news-video skill and 5-stage short-video pipeline"
status: done
priority: P2
tags: []
created_at: "2026-12-15T01:28:11.233Z"
updated_at: "2026-12-15T18:34:05.297Z"
---

# D94: Centralized daily-news-video skill and 5-stage short-video pipeline

## Goal

Establish a centralized `daily-news-video` agent skill and harden the Daily AI News promotional short-video pipeline so every promotional short is authored from the day's headline news and source facts, budgeted to the target format's optimal duration and measured `voxcpm-tts` speech rate, synthesized with dedicated voiceover and format-specific presenter/visual assets (including multi-segment MuseTalk lip-sync stitching for full-screen `avatar` shorts), and reliably verified and prepared for publishing across Xiaohongshu, Shipinhao, and YouTube Shorts.

## Scope

### In Scope
- New centralized skill `plugins/kk/skills/daily-news-video/SKILL.md` (installed/synced via `superskill install kk`).
- 5-stage Daily AI News short-video generation flow: headline extraction from `21-plan`/`24-script`, format-calibrated duration and character-count budgeting (~5.6 chars/s), dedicated `VoiceScript` authoring, `voxcpm-tts` (`robin-news`) voiceover synthesis, and `video-prepare` -> `video-gen` -> `video-verify` composition.
- Multi-segment MuseTalk lip-sync stitching in `plugins/generations/video-gen` for full-screen `avatar` mode (<=12–15s chunks on a single reused Colab T4 session, stitched with cross-fade or cutaway).
- Simplified Chinese caption normalization and `完整节目播客 · 请搜索「咸话咸说」` outro CTA (already landed during dogfood; covered by regression checks).
- Three-channel publishing readiness and fixes: `xhs-pub` (`上传视频`) `metadata.video` + <=20-char title bridge; `shipinhao-pub` (`shortVideo`, `draft`) `cover-attach` handling for non-9:16 covers and `draft-receipt` confirmation; `youtube-pub` (`private`) OAuth2 preflight check and operator setup guidance.

### Out of Scope
- Changing the main 15-minute `kk-news-generate` podcast episode structure or TTS engine.
- Automatic live/public publishing without operator review (all three channels remain draft/private-first).
- Replacing MuseTalk or EchoMimicV2 with a new GPU model.

## Acceptance Criteria

```gherkin
Feature: Centralized daily-news-video skill and 5-stage short-video pipeline

  Scenario: R1: Centralized daily-news-video skill owns the end-to-end short-video workflow
    # covers: I1
    Given the repository has plugins/kk/skills/daily-news-video/SKILL.md
    When superskill skill validate and superskill install kk are run
    Then the daily-news-video skill passes validation without errors
    And it documents all 5 generation stages, duration/word budgets, and three-channel publish rules

  Scenario: R2: Headline extraction and format-calibrated short-video script budgeting
    # covers: I2, I3
    Given a daily news run with 21-plan and 24-script headline items and a target visual format
    When the short-video script planner computes the duration budget at 5.6 Chinese chars/s
    Then it selects 35-45s (190-240 chars) for editorial/hybrid-pip/stitched-avatar or 15-18s (85-100 chars) for single-pass avatar
    And it authors a VoiceScript YAML grounded in the day's headline facts within that character range

  Scenario: R3: Dedicated short-video voiceover synthesis via voxcpm-tts
    # covers: I4
    Given a budgeted short-video VoiceScript YAML for the robin-news profile
    When kk executor run voxcpm-tts executes on the VoiceScript Doc[] input
    Then it produces a readable WAV file whose duration matches the target format window
    And the voice-gen QC audit reports passed true

  Scenario: R4: Multi-segment MuseTalk lip-sync stitching for full-screen avatar shorts
    # covers: I5
    Given an avatar-mode video-gen request whose audio exceeds 18s up to 45s
    When video-gen resolves the musetalk visual provider
    Then it splits the audio at sentence or TTS boundaries into <=15s chunks
    And it reuses a single Colab T4 session across chunks and stitches the presenter clips with cross-fade or cutaway

  Scenario: R5: Simplified Chinese captions and Salty Pilot outro CTA verification
    # covers: I6
    Given a rendered short video from video-prepare, video-gen, and video-verify
    When align_captions.py transcribes Mandarin audio and Remotion renders the outro card
    Then words.json contains Simplified Chinese characters only
    And the outro CTA renders "完整节目播客 · 请搜索「咸话咸说」" and video-verify passes

  Scenario: R6: Xiaohongshu video bridge adapts video-gen Content cleanly
    # covers: I7
    Given a videoGenContentSchema Content payload with metadata.videoPath and a title over 20 chars
    When the xhs-pub video adapter prepares the publish payload for 上传视频
    Then it maps metadata.video to the MP4 path and constrains Content.title to <=20 characters
    And xhs-pub draft preflight validation passes

  Scenario: R7: Shipinhao shortVideo draft cover-attach and draft-receipt confirmation
    # covers: I8
    Given a video-gen Content payload for shipinhao-pub shortVideo in draft mode
    When shipinhao-pub attaches a non-9:16 daily cover or saves a draft on /platform/post/create
    Then cover-attach normalizes or handles the aspect ratio without timing out
    And draft-receipt confirms persisted draft state on /platform/post/draftListManager before returning ok: true

  Scenario: R8: YouTube Shorts OAuth2 preflight readiness and operator guidance
    # covers: I9
    Given youtube-pub is targeted for private Shorts upload
    When the preflight readiness check runs
    Then it verifies ~/.config/kk/youtube-oauth.json (mode 0600) or KK_YOUTUBE_* env vars
    And if absent it fails closed with actionable OAuth2 setup instructions
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0551 | Create and validate daily-news-video skill in plugins/kk | done |
| 0549 | Multi-segment MuseTalk stitching and 5-stage script/TTS budgeting in video-gen | done |
| 0550 | Three-channel video publish fixes for shipinhao-pub, xhs-pub, and youtube-pub | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-15T06:37:56.815Z backlog → active (system)
- 2026-12-15T17:03:47.872Z active → verifying (system)
- 2026-12-15T18:34:05.297Z verifying → done (system)

