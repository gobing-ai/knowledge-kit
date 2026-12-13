---
schema_version: 1
name: Multi-format 4-publish/bundle.json freeze stages and desk publish presets
status: done
template: feature-impl
created_at: 2026-12-07T23:49:15.296Z
updated_at: "2026-12-12T03:32:30.530Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - workflows
  - presets
  - G866
estimate_hours: 6

dependencies: ["0515"]
done_forced: "false"
done_reason: unforced close
---

## 0516. Multi-format 4-publish/bundle.json freeze stages and desk publish presets

### Background

Implements R2 (immutable 4-publish/bundle.json freeze stages and desk-podcast.json, desk-video.json, desk-music.json publish presets for kk-solo-podcast.yaml, kk-video-generate.yaml, kk-music.yaml, and image generation) for feature G866. Current-tree premises: plugins/kk/publish-presets/itc-main.json:1-85 shows the schemaVersion 1 preset contract; apps/cli/src/desk/freeze.ts:66-120 implements BundleSchema freezing for articles; plugins/kk/workflows/{kk-solo-podcast,kk-video-generate,kk-music}.yaml exist; docs/design/kk-desk-multi-format-convergence.md §3 locks the preset targets and freeze stage contract. Depends on task 0515 (Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins).

**Refine corrections (2026-12-07):**
- Pinned exact workflow insertion points from the live YAML state graphs: `plugins/kk/workflows/kk-solo-podcast.yaml:232-243` (`duration-check → freeze → done`), `plugins/kk/workflows/kk-video-generate.yaml:125-137` (`verify → freeze → done`), and `plugins/kk/workflows/kk-music.yaml:230-241` (`finalize → freeze → done`).

### Requirements

- [x] R1. Add schema-valid publish presets plugins/kk/publish-presets/desk-podcast.json, desk-video.json, and desk-music.json referencing backfilled publishing.profiles.
- [x] R2. Add deterministic 4-publish/bundle.json (ContentSchema JSON + BundleSchema sha256 digests) freeze stages to plugins/kk/workflows/kk-solo-podcast.yaml, kk-video-generate.yaml, and kk-music.yaml, and extend apps/cli/src/desk/freeze.ts to freeze image productions.
- [x] R3. Run bun scripts/bundle-plugins.ts, validate all modified workflow YAMLs with spur workflow validate, and add unit/stage tests verifying bundle schema validity and digest immutability across podcast, video, music, and image formats.

### Acceptance Criteria

- [x] AC1 — Immutable 4-publish/bundle.json freeze stages and publish presets across formats

```gherkin
Scenario: R2 Immutable 4-publish/bundle.json freeze stages and publish presets across formats
  Given kk-solo-podcast.yaml, kk-video-generate.yaml, kk-music.yaml, and image generation produce format-specific artifacts
  When each workflow reaches its freeze stage or Media Desk freezes an image production
  Then it writes a schema-valid 4-publish/bundle.json with per-variant paths and sha256 digests consumable by kk-publish.yaml
  And plugins/kk/publish-presets/ ships valid desk-podcast.json, desk-video.json, and desk-music.json presets passing schema and workflow validation
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Converge every non-article creation workflow onto the same immutable 4-publish/bundle.json contract that kk-publish.yaml already consumes, eliminating format-specific publish plumbing.
WHERE: plugins/kk/publish-presets/{desk-podcast,desk-video,desk-music}.json, plugins/kk/workflows/{kk-solo-podcast,kk-video-generate,kk-music}.yaml, plugins/kk/scripts/ (shared freeze helper if needed), apps/cli/src/desk/freeze.ts, tests.
Contracts: every emitted 4-publish/bundle.json parses against BundleSchema and records exact sha256 digests for every variant file; all presets pass publish-matrix preset validation; modified workflows pass spur workflow validate.
Authority: ADR-053, ADR-069, docs/design/kk-desk-multi-format-convergence.md §3.

### Plan

1. Write failing tests for desk-{podcast,video,music}.json preset validation and multi-format 4-publish/bundle.json freeze digests (including image freeze).
2. Add the three presets under plugins/kk/publish-presets/, extend apps/cli/src/desk/freeze.ts for image productions, and wire freeze stages into kk-solo-podcast.yaml, kk-video-generate.yaml, and kk-music.yaml.
3. Run bun scripts/bundle-plugins.ts, spur workflow validate on all modified workflows, focused tests, and bun run lint.

### Solution

Every non-article format now hands off through the same frozen `4-publish/bundle.json` contract
`kk-publish.yaml` consumes.

- `plugins/kk/scripts/freeze-stages.ts` (new) — `kk stage run freeze-bundle <work_dir> <content_type>
  <run_id|-> <key>=<path>...`: reads each named `Content` variant, hashes the exact bytes on disk,
  and writes `<work_dir>/4-publish/bundle.json` with bundle-relative `path` values. It refuses a
  missing variant, non-JSON, or a payload without a `body` string before the workflow can report
  success, and it keeps a prior run date on re-freeze so the bundle's bytes change only when a
  variant (or the run identity) does. Builtins-only, like its siblings — it is resolved from the
  installed package too.
- `plugins/kk/scripts/kk-workflow-stages.ts:1801` — dispatches the new stage through a lazy
  `loadFreezeStages()` so an install without the sibling still fails with the install pointer.
- `plugins/kk/publish-presets/{desk-podcast,desk-video,desk-music}.json` (new) — the design §3
  target tables: podcast → `podcast-pub`/`surfdash-pub`/`xiaoyuzhou-pub`, video →
  `youtube-pub`/`bilibili-pub`/`shipinhao-pub`, music → `surfdash-pub`/`bilibili-pub`. Every target
  names a `publishing.profiles` entry that 0515 declared.
- `plugins/kk/workflows/{kk-solo-podcast,kk-video-generate,kk-music}.yaml` — one `freeze` state
  between the last verifying state and `done` (`duration-check`/`verify`/`finalize`). The podcast
  edge splits the old "no content.json OR duration ok → done" guard into the dry-run path (`done`,
  nothing to freeze) and the real path (`freeze`), so a dry run still completes. Podcast passes `-`
  as the run id because that workflow deliberately carries no engine run id.
- `plugins/kk/scripts/music-stages.ts:582` — `music-finalize` also writes the run's `content.json`
  (title from `idea.md`, body = the report, `metadata.audioPath` = the mastered take). The freeze
  stage hashes a Content payload and never synthesizes one, and this is the publishable artifact the
  song needs anyway.
- `apps/cli/src/desk/freeze.ts:184` — the desk bundle records the item's real `contentType`
  (`article`, `image`, …) instead of always `article`, so an image production's bundle is
  self-describing for the new registry (the image/card variant itself already shipped in 0513).
- Tests: `apps/cli/tests/multi-format-bundle.test.ts` (new) validates the three presets against the
  discovered plugin profiles, proves the emitted bundle parses with the real `BundleSchema`, that a
  variant edit changes the digest, that a bad variant refuses, and that each of the three YAMLs
  declares the `freeze` hop; `apps/cli/tests/desk/freeze.test.ts` adds the image `contentType` case;
  the music state-count and solo-podcast stage-count static pins move with the new states.
- `docs/04_DESIGN.md` documents the stage and the new workflow hops; `bun scripts/bundle-plugins.ts`
  refreshed the gitignored `apps/cli/plugins/` copy.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/kk/publish-presets/desk-podcast.json`, `desk-video.json`, `desk-music.json` declare the design §3 target tables; `apps/cli/tests/multi-format-bundle.test.ts:45` loads each through `loadPublishPreset` and asserts every target's `publishing.profiles` entry exists in the discovered manifest, `:66` pins the per-format plugin order. |
| R2 | MET | `plugins/kk/scripts/freeze-stages.ts:61` (`freezeBundle`) writes `<work_dir>/4-publish/bundle.json` with bundle-relative variant paths and sha256 digests; `plugins/kk/workflows/kk-solo-podcast.yaml:243`, `plugins/kk/workflows/kk-video-generate.yaml:137` and `plugins/kk/workflows/kk-music.yaml:242` each declare one `freeze` state before `done`; `apps/cli/src/desk/freeze.ts:184` records the item's real `contentType` so an image production freezes as `image`. |
| R3 | MET | `spur workflow validate` on all three YAMLs (`workflow valid: kk-solo-podcast`, `kk-video-generate (explicit(1))`, `kk-music`); `bun scripts/bundle-plugins.ts` refreshed `apps/cli/plugins/`; `apps/cli/tests/multi-format-bundle.test.ts` covers schema validity (real `BundleSchema.parse`), digest immutability across podcast/song/video, multi-variant bundles, refusals, and the YAML hop; `apps/cli/tests/desk/freeze.test.ts:165` covers the image bundle. `bun run lint` and `bun run test-pre-check` clean. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R2 Immutable 4-publish/bundle.json freeze stages and publish presets across formats | MET | test | `.spur/run/0516-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) over `apps/cli/tests/multi-format-bundle.test.ts` + `apps/cli/tests/desk/freeze.test.ts` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/kk/publish-presets/desk-podcast.json`, `desk-video.json`, `desk-music.json` declare the design §3 target tables; `apps/cli/tests/multi-format-bundle.test.ts:36` loads each through `loadPublishPreset` and asserts every target's `publishing.profiles` entry exists in the discovered manifest, `:65` pins the per-format plugin order. |
| R2 | MET | `plugins/kk/scripts/freeze-stages.ts:61` writes `<work_dir>/4-publish/bundle.json` with bundle-relative variant paths and sha256 digests; `kk-solo-podcast.yaml:243`, `kk-video-generate.yaml:137` and `kk-music.yaml:242` each declare one `freeze` state before `done`; `apps/cli/src/desk/freeze.ts:184` records the item's real `contentType` so an image production freezes as `image`. |
| R3 | MET | `spur workflow validate` on all three YAMLs (`workflow valid: kk-solo-podcast`, `kk-video-generate (explicit(1))`, `kk-music`); `bun scripts/bundle-plugins.ts` refreshed `apps/cli/plugins/`; `apps/cli/tests/multi-format-bundle.test.ts` covers schema validity (real `BundleSchema.parse`), digest immutability across podcast/song/video, multi-variant bundles, refusals, and the YAML hop; `apps/cli/tests/desk/freeze.test.ts:171` covers the image bundle. `bun run lint` and `bun run test-pre-check` clean. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R2 Immutable 4-publish/bundle.json freeze stages and publish presets across formats | MET | test | `.spur/run/0516-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) over `apps/cli/tests/multi-format-bundle.test.ts` + `apps/cli/tests/desk/freeze.test.ts` |

**SECUA**

- **Security** — variant paths are resolved and hashed read-only; the stage writes exactly one file and refuses anything that is not a `Content` payload, so a malformed artifact cannot reach the publish matrix as a frozen handover.
- **Error handling** — missing variant, non-JSON, duplicate key, or missing `body` all exit 1 with a `freeze-bundle:` line before the state completes; a corrupt prior bundle is replaced rather than trusted.
- **Correctness** — re-freezing keeps the original run date, so the bundle bytes change only when a variant or the run identity does; the podcast dry-run path (`no content.json → done`) still completes instead of failing on a variant that does not exist yet.
- **Usability** — `-` as the run id derives the identity from the run directory, so `kk-solo-podcast` (which deliberately carries no engine run id) freezes under a human-meaningful name.
- **Accessibility** — n/a (no UI).

**Architecture** — the freeze body is a builtins-only sibling stage, matching `video-stages.ts`/`music-stages.ts`, so it runs from an installed package; `BundleSchema` stays the single definition of the handover and the test pins the stage's hand-written JSON against it. `music-finalize` writes the run's `content.json` rather than making the freeze stage synthesize a payload, so the stage stays format-agnostic (hash what exists) and the song gains the publishable artifact it never had.

**Findings**

- P3 · deferred · `desk-podcast`'s `surfdash-pub` row and `desk-music`'s `bilibili-pub` row name a text/video rail while the bundle ships one variant (the episode/song Content). No show-notes or audiovisual variant exists yet, so those rows would deliver the audio-flavored Content to a rail that does not want it. Both default to `mode: draft` (never live), so the failure is closed, not published.
- P3 · operational, recorded in the batch report · `kk stage run freeze-bundle` is a new stage name: a scheduled run executes the **installed** package's `plugins/kk/scripts/`, so the release must re-sync that directory. `bun scripts/bundle-plugins.ts` in this batch only refreshes the repo's `apps/cli/plugins/` copy.

**Review surface** — host-inline run: reviewer and implementer are the same session (the documented `--agent inline` limitation); no source edits were made during this review pass.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T03:16:33.578Z todo → wip (system)
- 2026-12-08T03:27:43.590Z wip → testing (system)
- 2026-12-08T03:27:44.855Z testing → done (system)

