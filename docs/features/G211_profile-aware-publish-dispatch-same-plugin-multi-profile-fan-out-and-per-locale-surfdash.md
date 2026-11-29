---
schema_version: 1
id: "G211"
name: "Profile-aware publish dispatch: same-plugin multi-profile fan-out and per-locale surfdash"
status: done
priority: P2
tags: []
created_at: "2026-10-17T07:34:19.974Z"
updated_at: "2026-11-29T00:22:40.452Z"
---

# G211: Profile-aware publish dispatch: same-plugin multi-profile fan-out and per-locale surfdash

## Goal

Enable profile-aware multi-target publish dispatch in knowledge-kit so a single publish plan or preset can target the same publish plugin multiple times under distinct profiles (for example `surfdash-pub` across `article-zh`, `article-ja`, and `article-en`) without colliding on payload files, receipts, or fan-out aggregates, while keeping single-profile target keys and `publish-core.ts` / `0409` digest behavior backward-compatible.

## Scope

- **In:**
  - **Profile-aware ITC planning (`apps/cli/src/itc-plan.ts`):** allow multiple targets sharing the same `plugin` when their `profile` values differ (still collapsing exact `(plugin, profile)` duplicates); assign deterministic unique target keys (`<plugin>` when a plugin appears once, `<plugin>.<profile>` when a plugin appears with multiple profiles, matching `publish-matrix.ts`'s `targetId` convention).
  - **Profile-keyed payloads, receipts, and reconciliation (`apps/cli/src/itc-publish.ts`):** key isolated payload files (`4-publish/content.<key>.json`), `SendRow.key` passed to `publish-core.ts` (`sendRows`), receipts (`receipts/<key>.json`), fan-out aggregates (`fanout-result.<key>.json`), and receipt reconciliation by the unique target key rather than bare `target.plugin`.
  - **Profile-aware fan-out dispatch (`apps/cli/src/fanout.ts`, `apps/cli/src/publish-core.ts`):** pass the resolved profile (e.g. via isolated payload metadata / `--profile` or `plugin:profile` target selector) through `executor fan-out` without breaking existing single-plugin `--target <plugin>` callers.
  - **Per-locale Surfdash profiles (`plugins/publishings/surfdash-pub/plugin.json`, `plugins/publishings/surfdash-pub/src/index.ts`):** declare `article-zh`, `article-ja`, and `article-en` profiles alongside the existing default `article` profile, and resolve locale in `surfdash-pub` from `content.metadata.locale` (validated against `zh | en | ja`) with `process.env.SURFDASH_LOCALE ?? 'zh'` as fallback — preserving the `0409` multi-locale digest (`metadata.surfdash.locales`) path.
  - **Preset & docs sync:** verify `itc-main` or a multi-locale preset example can carry `surfdash-pub` `article-zh`/`article-ja`/`article-en` in one run, and update `docs/04_DESIGN.md` for any CLI/profile surface change.
- **Out:**
  - Changing the `0409` single-run digest multi-locale minting contract (`metadata.surfdash.locales.{en,ja}`) used by `kk-news-generate` / `daily-ai-voice`.
  - Changing single-profile artifact filenames (`content.<plugin>.json`, `receipts/<plugin>.json`) for existing presets where each plugin appears once (G15 R7 compatibility).
  - Adding new publish plugins or modifying unrelated browser-session channels.

## Acceptance Criteria

```gherkin
Feature: Profile-aware publish dispatch: same-plugin multi-profile fan-out and per-locale surfdash

  @core
  Scenario: R1 — Plan accepts multiple distinct profiles for the same plugin
    Given an ITC publish plan request containing surfdash-pub with profiles "article-zh", "article-ja", and "article-en"
    When buildItcPublishPlan runs
    Then it succeeds without throwing a conflicting-profile error
    And it emits three target details with distinct keys ("surfdash-pub.article-zh", "surfdash-pub.article-ja", "surfdash-pub.article-en") mapped to their respective locale variants
    And exact duplicate (plugin, profile) pairs are still collapsed to one entry

  @core
  Scenario: R2 — Single-profile plans preserve backward-compatible plugin keys
    Given an ITC publish plan where every plugin appears at most once
    When buildItcPublishPlan and prepareTargetPayloads run
    Then each target key remains the bare plugin name
    And payloads, receipts, and fan-out aggregates keep the existing content.<plugin>.json and receipts/<plugin>.json paths

  @core
  Scenario: R3 — Isolated payloads, receipts, and aggregates never collide across profiles
    Given a multi-profile plan for surfdash-pub (article-zh, article-ja, article-en)
    When prepareTargetPayloads and itcSendTargets run
    Then each profile writes its own isolated payload file (4-publish/content.<key>.json) with its own variant content and mode/locale metadata
    And sendRows writes distinct receipt files (4-publish/receipts/<key>.json) and fan-out aggregates (fanout-result.<key>.json) without one profile reusing or overwriting another's receipt

  @core
  Scenario: R4 — surfdash-pub resolves locale from content metadata with env fallback
    Given surfdash-pub invoked with content.metadata.locale set to "ja" while SURFDASH_LOCALE is unset or "zh"
    When surfdash-pub prepares or publishes the article
    Then it writes to content/posts/articles/ja/<slug>/index.md and returns the /ja/posts/<slug> URL
    And when content.metadata.locale is absent it falls back to SURFDASH_LOCALE or "zh"
    And an unsupported metadata.locale value fails with an actionable validation error before writing files

  @core
  Scenario: R5 — Multi-profile fan-out dispatches each profile independently and reconciles all receipts
    Given a multi-profile publish plan containing surfdash-pub across zh, ja, and en in one run
    When itc-send-targets and itc-reconcile-receipts run with a fake transport
    Then all three profile targets are dispatched with their distinct locale payloads and recorded independently
    And retrying a failed single profile only re-dispatches that profile without re-sending already-published sibling profiles
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0461 | Add per-locale profiles and metadata locale resolution to surfdash-pub | done |
| 0460 | Allow multi-profile same-plugin targets in ITC plan and key payloads/receipts by target key | done |
| 0462 | Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-11-28T20:27:01.303Z backlog → active (system)
- 2026-11-28T20:50:45.958Z active → verifying (system)
- 2026-11-29T00:22:40.452Z verifying → done (system)

