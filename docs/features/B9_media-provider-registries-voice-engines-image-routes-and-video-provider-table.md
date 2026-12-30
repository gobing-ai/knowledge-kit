---
schema_version: 1
id: "B9"
name: "Media provider registries: voice engines, image routes and video provider table"
status: done
priority: P2
tags: []
created_at: "2026-12-29T06:02:13.164Z"
updated_at: "2026-12-30T06:39:18.102Z"
---

# B9: Media provider registries: voice engines, image routes and video provider table

## Goal

Adding, retuning or switching a voice, image or video provider is one edit in one place, and every caller (CLI, Board, Media Desk and the daily stages) follows it, while the output of today's configuration stays the same.

## Scope

- **In:**
  - One data-only voice engine registry that the stage scripts, the CLI and the Board all read: canonical name, aliases, plugin, voice profile file, batch manifest, and speech rates by purpose (fit, ceiling, floor) with their evidence.
  - Renaming `VoiceboxClient` to `VoiceProvider`.
  - Image routes `cover`, `card`, `figure` and `desk` in kk config, each giving provider, model and fallback; `cover_*` and `xhs_*` keys still override.
  - The h3-local rule (model h3, no fallback) enforced once, inside image-gen.
  - One video provider table in video-gen, and one provider list taken from `VideoRenderProviderSchema` in kk-core.
  - Delivery in separately revertible steps: voice registry first, image routes second, video table last. The job and MCP work in the follow-up feature sits between the image and video steps.
- **Out:**
  - A separate project or repository, and a generic `MediaProvider` across modalities.
  - Merging the voice plugins, moving voice fallback out of the workflow, or porting omni-voice-gen's Python pipeline.
  - Changing the `ImageProvider` interface or any provider's API code.
  - Changing a speech rate value without evidence from finished episodes.
  - `kk job` changes, MCP tools, queueing and spending caps (follow-up feature).

## Acceptance Criteria

```gherkin
Feature: Media provider registries: voice engines, image routes and video provider table

  @core
  Scenario: R1 — Every caller accepts the same voice engines and aliases
    # covers: I1, I18
    Given the shipped voice engine registry names voxcpm, voicebox, gemini, omnivoice and vibe-voice with their aliases
    When an operator names an engine or alias through the CLI, the Board or the daily voice stage
    Then each caller resolves it to the same plugin
    And "omnivoice" and "ominivoice" both resolve to omni-voice-gen
    And an unknown name is refused before any synthesis with the list of accepted names

  @core
  Scenario: R2 — Adding a voice engine is one registry entry
    # covers: I1, I18
    Given a registry copy with one added engine entry that points at an installed voice plugin
    When the CLI, the Board and the daily voice stage read that registry
    Then all three offer the added engine without any other source edit

  @core
  Scenario: R3 — Speech rates are named by purpose and keep today's results
    # covers: I2
    Given each engine entry carries a fit rate and a ceiling rate, and the registry carries the shared floor rate, each with an evidence note
    When a script is checked for length fit, the episode ceiling and the episode floor
    Then each check uses the registry rate for its own purpose
    And every engine gets the same accept or refuse result as before for the same script

  @core
  Scenario: R4 — Voice engines share a neutral provider contract and stay separate plugins
    # covers: I3, I4
    Given the shared voice pipeline exposes its client contract as VoiceProvider
    When a daily episode is rendered with voicebox, gemini, voxcpm or vibe-voice
    Then the engine's own plugin runs the render through that contract
    And omni-voice-gen still runs its Python pipeline
    And a failed engine still hands over to the next workflow fallback node in today's order

  @edge
  Scenario: R5 — An unreadable voice registry stops the run with its path
    # covers: I1, I18
    Given the voice engine registry file is missing or malformed
    When a voice render is requested
    Then the command exits non-zero before any synthesis
    And the message names the registry path and the problem

  @core
  Scenario: R6 — Media Desk lists voice profiles for every engine that has them
    # covers: I19
    Given the registry entry of an engine names its shipped profile file
    When Media Desk lists voice presets
    Then the presets come from every profile file the registry names
    And today's gemini and voxcpm presets are still listed

  @core
  Scenario: R7 — An image route decides provider, model and fallback for its use
    # covers: I5
    Given kk config defines a provider, model and fallback for the cover, card, figure or desk route
    When that use case requests an image
    Then the request carries the route's provider, model and fallback

  @core
  Scenario: R8 — Existing image settings win over routes and the default run is unchanged
    # covers: I5
    Given an operator config that sets cover_* or xhs_* keys, or defines no route at all
    When the daily run requests its cover, cards and inline figures
    Then any cover_* or xhs_* key that is set wins over the route for its use
    And with neither set the requests match the ones sent before routes existed

  @edge
  Scenario: R9 — An unknown image route or provider is refused before spending
    # covers: I5
    Given kk config names a route or provider that does not exist
    When a run that reads image routes starts
    Then it exits with a usage error that names the bad config key
    And no image provider is called

  @core
  Scenario: R10 — The local H3 image provider always runs its own model without fallback
    # covers: I6
    Given an image request names h3-local together with another model and a fallback list
    When image-gen runs the request directly, for the daily run or for Media Desk
    Then the image is requested from h3-local with model h3
    And a failure is reported without trying another provider

  @core
  Scenario: R11 — Each video provider keeps its limits and fallback behavior
    # covers: I7
    Given the video provider table lists every provider with its GPU limits, timeout, Drive needs and visual modes
    When a video is requested with any listed provider
    Then its accelerator choice, timeout, Drive token rule and refusals match the behavior before the table
    And an editorial provider falls back to local Ken-Burns only where fallback was allowed
    And an avatar provider still fails without a fallback

  @core
  Scenario: R12 — Every video surface offers the same provider list
    # covers: I7
    Given the video provider names are defined once in the shared kk-core contract
    When the CLI, Media Desk, the Board and video-gen validate or offer a provider
    Then all of them accept exactly that list

  @core
  Scenario: R13 — Each provider step can ship and be reverted alone
    # covers: I17
    Given the voice registry, image routes and video table are separate changes delivered in that order
    When one of them is reverted
    Then the daily run still works with the remaining changes in place
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0586 | Select video providers from one table and prove the feature end to end | done |
| 0585 | Choose image providers by named route | done |
| 0584 | Read every voice engine fact from one registry | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-29T07:46:19.101Z backlog → active (system)
- 2026-12-29T20:01:43.563Z active → verifying (system)
- 2026-12-30T05:12:42.013Z verifying → done (system)
- 2026-12-30T05:59:08.043Z done → active (system)
- 2026-12-30T06:19:32.266Z active → verifying (system)
- 2026-12-30T06:39:18.102Z verifying → done (system)

