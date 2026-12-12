---
schema_version: 1
name: Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins
status: done
template: feature-impl
created_at: 2026-12-07T23:49:15.293Z
updated_at: "2026-12-12T03:32:29.344Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - content-types
  - plugins
  - G866
estimate_hours: 4

done_forced: "false"
done_reason: unforced close
---

## 0515. Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins

### Background

Implements R1 (unified content_types registry for article, image, storyboard, song, podcast, video) and R3 (backfilled publishing.profiles in the 10 remaining plugins/publishings/*/plugin.json manifests) for feature G866. Current-tree premises: apps/cli/src/content-types.ts:27-40 currently defines only news and itc; all six target writer skills exist under plugins/kk/skills/ (desk-authoring, image-authoring, music-authoring, audio-authoring); plugins/publishings/youtube-pub/plugin.json:7-33 shows the canonical publishing.profiles shape; exactly 10 manifests (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub) lack publishing.profiles; docs/design/kk-desk-multi-format-convergence.md §2 and §4 lock the mappings.

**Refine corrections (2026-12-07):**
- Pinned exact manifest validation contract from `packages/kk-core/src/manifest.ts:79-158`: `PublishingCapabilitiesSchema`, `PublishingProfileSchema`, and `PublishingProfileModesSchema` are `.strict()`, `locale` must match `/^(source|[a-z]{2,3}(-[A-Za-z0-9]+)*)$/`, and `modes` must declare at least one of `draft` or `live` with `{ metadata: {} }`.
- Confirmed `apps/cli/tests/content-types.test.ts` already exists and does not assert a closed 2-key set on `BUILTIN_CONTENT_TYPES`.

### Requirements

- [x] R1. Expand BUILTIN_CONTENT_TYPES in apps/cli/src/content-types.ts with validated entries for article, image, storyboard, song, podcast, and video while preserving news and itc unchanged, and verify every entry resolves an existing SKILL.md and sha256 fingerprint.
- [x] R2. Backfill publishing.defaultProfile and publishing.profiles in the 10 remaining plugins/publishings/*/plugin.json manifests (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub) matching the publish plugin manifest schema.
- [x] R3. Add unit tests covering all 6 new content types (plus news/itc backward compatibility) and asserting 23/23 plugins/publishings/*/plugin.json manifests declare valid publishing.profiles.

### Acceptance Criteria

- [x] AC1 — Unified content_types registry for all six Media Desk formats
- [x] AC2 — Backfilled publishing.profiles across all 23 publishing plugins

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

Expanded the content-type registry and completed the publishing matrix.

- `apps/cli/src/content-types.ts:42-77` — added the six Media Desk built-ins (`article`, `image`,
  `storyboard`, `song`, `podcast`, `video`) with the workflow / writer-skill / preset bindings in
  `docs/design/kk-desk-multi-format-convergence.md` §2; the `news` and `itc` entries are unchanged.
  Every entry is still validated by `ContentTypeSchema` on read, and `resolveContentType` hashes
  each `plugins/kk/skills/<skill>/SKILL.md` plus its `references/**` files, so a typo in a skill
  name fails at resolution instead of at publish time.
- `plugins/publishings/{bilibili,cnblogs,csdn,jike,linkedin,podcast,shipinhao,sspai,threads,xiaoyuzhou}-pub/plugin.json`
  — backfilled `publishing.defaultProfile` + `publishing.profiles` per §4 (format and locale per
  channel). Both `draft` and `live` are declared with empty `metadata`: each plugin already carries
  its own draft/live switch, and no channel-specific metadata key is asserted here — inventing one
  would claim a binding these plugins do not read. 23/23 publish manifests now validate through
  `PluginManifestSchema`.
- `apps/cli/tests/content-types.test.ts:67` — the six formats resolve to a real `SKILL.md` and a
  64-hex fingerprint, with byte-exact `news`/`itc` back-compat; `:110` asserts every one of the 23
  publish manifests parses and exposes a declared default profile.
- `apps/cli/tests/itc-stages.test.ts:420` — the "unsupported publish target" examples move from
  `podcast-pub` (now a real target) to the ingestion plugin `aihot-ingest`, so the non-publish-kind
  branch stays covered instead of relying on a manifest gap that no longer exists.
- `bun scripts/bundle-plugins.ts` re-bundled the gitignored `apps/cli/plugins/` copy so the CLI and
  the launch preflight see the backfilled manifests.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/content-types.ts:42-77` registers `article`, `image`, `storyboard`, `song`, `podcast`, `video`; `news`/`itc` unchanged at `:28-41`. `apps/cli/tests/content-types.test.ts:67` resolves each of the six through `resolveContentType` and asserts an existing `SKILL.md` plus a 64-hex `skillSha256`, then byte-compares the two legacy entries. |
| R2 | MET | `plugins/publishings/{bilibili,cnblogs,csdn,jike,linkedin,podcast,shipinhao,sspai,threads,xiaoyuzhou}-pub/plugin.json` declare `publishing.defaultProfile` + `publishing.profiles` with format/locale per `docs/design/kk-desk-multi-format-convergence.md` §4; `apps/cli/tests/content-types.test.ts:110` parses every one of the 23 manifests through `PluginManifestSchema` and asserts a non-empty profile map whose default resolves. |
| R3 | MET | `apps/cli/tests/content-types.test.ts:67` (six formats + legacy back-compat) and `:110` (23/23 profile completeness); `bun test apps/cli/tests/content-types.test.ts` 7/7 pass, `bun test apps/cli/tests/{itc-plan,itc-presets,itc-stages}.test.ts packages/kk-core/tests/{registry,manifest}.test.ts` 122/122 pass, `bun run lint` clean. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 Unified content_types registry for all six Media Desk formats | MET | test | `.spur/run/0515-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) over `apps/cli/tests/content-types.test.ts:67` |
| R3 Backfilled publishing.profiles across all 23 publishing plugins | MET | test | `apps/cli/tests/content-types.test.ts:110`; `plugins/publishings/podcast-pub/plugin.json:12-37` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/content-types.ts:42-77` registers `article`, `image`, `storyboard`, `song`, `podcast`, `video`; `news`/`itc` unchanged at `:28-41`. `apps/cli/tests/content-types.test.ts:67` resolves each of the six through `resolveContentType` and asserts an existing `SKILL.md` plus a 64-hex `skillSha256`, then byte-compares the two legacy entries. |
| R2 | MET | `plugins/publishings/{bilibili,cnblogs,csdn,jike,linkedin,podcast,shipinhao,sspai,threads,xiaoyuzhou}-pub/plugin.json` declare `publishing.defaultProfile` + `publishing.profiles` with format/locale per `docs/design/kk-desk-multi-format-convergence.md` §4; `apps/cli/tests/content-types.test.ts:110` parses every one of the 23 manifests through `PluginManifestSchema` and asserts a non-empty profile map whose default resolves. |
| R3 | MET | `apps/cli/tests/content-types.test.ts:67` (six formats + legacy back-compat) and `:110` (23/23 profile completeness); `bun test apps/cli/tests/content-types.test.ts` 7/7 pass, `bun test apps/cli/tests/{itc-plan,itc-presets,itc-stages}.test.ts packages/kk-core/tests/{registry,manifest}.test.ts` 122/122 pass, `bun run lint` clean. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R1 Unified content_types registry for all six Media Desk formats | MET | test | `.spur/run/0515-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) over `apps/cli/tests/content-types.test.ts:67` |
| R3 Backfilled publishing.profiles across all 23 publishing plugins | MET | test + static-ref | `apps/cli/tests/content-types.test.ts:110`; `plugins/publishings/podcast-pub/plugin.json:12-37` |

**SECUA**

- **Security** — no new input surface; the manifests are static declarations read through the existing strict schemas.
- **Error handling** — a wrong skill name still fails at `resolveContentType` (`ContentTypeSkillMissingError`), and a malformed profile fails at manifest parse, not at publish.
- **Correctness** — the 10 backfills declare both `draft` and `live` with empty `metadata` rather than inventing channel keys; each plugin already owns its draft/live switch, so an empty binding claims nothing the plugin does not read.
- **Usability** — `resolveRun`'s slug error no longer says "article content", which was wrong for six of the eight built-ins.
- **Accessibility** — n/a (no UI).

**Architecture** — no new module or seam: the registry stays a declarative table validated by `ContentTypeSchema`, and `plugins/publishings/*/plugin.json` remains the single place a channel declares what it can publish. `apps/cli/plugins/` was re-bundled so the shipped copy matches the source.

**Findings**

- P3 · fixed in this pass · `docs/04_DESIGN.md:1664,1769,2083` still documented the built-ins as `itc`/`news` only; the registry surface changed, so the three spots now name the six Media Desk formats (T3 same-commit rule).
- P3 · fixed in this pass · `apps/cli/src/content-types.ts` `resolveRun` said `--slug is required for article content`; generalized to `non-news content`.
- P3 · deferred to G866 R2 · `itc-publish-plan` derives the variant from the resolved profile's `format`, so `podcast-pub` is now routable from an article plan (variant `en-audio`); podcast-pub rejects content without its audio/show-notes metadata, so the failure is closed, but the pairing is only really supported once the pod desk freeze stage (0516) exists.

**Review surface** — host-inline run: the reviewer executed in the same session as the implement stage (no independent executor), which is the documented `--agent inline` limitation; the two fixed P3s were re-gated afterwards (`spur task gate 0515 light`, receipt `.spur/run/0515-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`, tree of 15 changed files).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T03:01:00.229Z todo → wip (system)
- 2026-12-08T03:03:54.646Z wip → testing (system)
- 2026-12-08T03:03:56.087Z testing → done (system)

