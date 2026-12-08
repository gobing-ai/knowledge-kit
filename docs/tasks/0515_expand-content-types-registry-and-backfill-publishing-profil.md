---
schema_version: 1
name: Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins
status: todo
template: feature-impl
created_at: 2026-12-07T23:49:15.293Z
updated_at: "2026-12-07T23:53:46.075Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - content-types
  - plugins
  - G866
estimate_hours: 4

---

## 0515. Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins

### Background

Implements R1 (unified content_types registry for article, image, storyboard, song, podcast, video) and R3 (backfilled publishing.profiles in the 10 remaining plugins/publishings/*/plugin.json manifests) for feature G866. Current-tree premises: apps/cli/src/content-types.ts:27-40 currently defines only news and itc; all six target writer skills exist under plugins/kk/skills/ (desk-authoring, image-authoring, music-authoring, audio-authoring); plugins/publishings/youtube-pub/plugin.json:7-33 shows the canonical publishing.profiles shape; exactly 10 manifests (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub) lack publishing.profiles; docs/design/kk-desk-multi-format-convergence.md §2 and §4 lock the mappings.

**Refine corrections (2026-12-07):**
- Pinned exact manifest validation contract from `packages/kk-core/src/manifest.ts:79-158`: `PublishingCapabilitiesSchema`, `PublishingProfileSchema`, and `PublishingProfileModesSchema` are `.strict()`, `locale` must match `/^(source|[a-z]{2,3}(-[A-Za-z0-9]+)*)$/`, and `modes` must declare at least one of `draft` or `live` with `{ metadata: {} }`.
- Confirmed `apps/cli/tests/content-types.test.ts` already exists and does not assert a closed 2-key set on `BUILTIN_CONTENT_TYPES`.

### Requirements

- [ ] R1. Expand BUILTIN_CONTENT_TYPES in apps/cli/src/content-types.ts with validated entries for article, image, storyboard, song, podcast, and video while preserving news and itc unchanged, and verify every entry resolves an existing SKILL.md and sha256 fingerprint.
- [ ] R2. Backfill publishing.defaultProfile and publishing.profiles in the 10 remaining plugins/publishings/*/plugin.json manifests (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub) matching the publish plugin manifest schema.
- [ ] R3. Add unit tests covering all 6 new content types (plus news/itc backward compatibility) and asserting 23/23 plugins/publishings/*/plugin.json manifests declare valid publishing.profiles.

### Acceptance Criteria

- [ ] AC1 — Unified content_types registry for all six Media Desk formats
- [ ] AC2 — Backfilled publishing.profiles across all 23 publishing plugins

```gherkin
Scenario: R1 Unified content_types registry for all six Media Desk formats
  Given BUILTIN_CONTENT_TYPES in apps/cli/src/content-types.ts
  When resolveContentType is invoked for article, image, storyboard, song, podcast, or video
  Then each format resolves a validated workflow name, an existing writer_skill directory with SKILL.md and sha256 fingerprint, and its default publish_preset
  And existing news and itc built-in content types remain unchanged and backward-compatible

Scenario: R3 Backfilled publishing.profiles across all 23 publishing plugins
  Given the 10 publishing plugins previously missing publishing.profiles (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub)
  When plugin manifests are validated against the plugin manifest schema
  Then every plugins/publishings/*/plugin.json manifest declares accurate publishing.profiles matching its supported content formats and locales
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Establish the declarative format registry and complete channel profile metadata first so downstream presets, workflows, and desk launches can resolve every format and channel without hardcoded maps.
WHERE: apps/cli/src/content-types.ts, plugins/publishings/{bilibili,cnblogs,csdn,jike,linkedin,podcast,shipinhao,sspai,threads,xiaoyuzhou}-pub/plugin.json, apps/cli/tests/content-types.test.ts.
Contracts: every BUILTIN_CONTENT_TYPES entry passes ContentTypeSchema and hashes a real plugins/kk/skills/<skill>/SKILL.md; every publish plugin manifest passes manifest validation and exposes defaultProfile in profiles.
Authority: ADR-053, ADR-069, docs/design/kk-desk-multi-format-convergence.md §2 and §4.

### Plan

1. Write failing tests in apps/cli/tests/content-types.test.ts for the 6 new built-in content types and 23/23 publishing.profiles completeness.
2. Update BUILTIN_CONTENT_TYPES in apps/cli/src/content-types.ts and backfill publishing.profiles in the 10 plugin.json manifests.
3. Run bun scripts/bundle-plugins.ts, focused tests, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
