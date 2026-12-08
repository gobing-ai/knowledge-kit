---
schema_version: 1
name: Multi-format 4-publish/bundle.json freeze stages and desk publish presets
status: todo
template: feature-impl
created_at: 2026-12-07T23:49:15.296Z
updated_at: "2026-12-07T23:53:46.610Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - workflows
  - presets
  - G866
estimate_hours: 6

dependencies: ["0515"]
---

## 0516. Multi-format 4-publish/bundle.json freeze stages and desk publish presets

### Background

Implements R2 (immutable 4-publish/bundle.json freeze stages and desk-podcast.json, desk-video.json, desk-music.json publish presets for kk-solo-podcast.yaml, kk-video-generate.yaml, kk-music.yaml, and image generation) for feature G866. Current-tree premises: plugins/kk/publish-presets/itc-main.json:1-85 shows the schemaVersion 1 preset contract; apps/cli/src/desk/freeze.ts:66-120 implements BundleSchema freezing for articles; plugins/kk/workflows/{kk-solo-podcast,kk-video-generate,kk-music}.yaml exist; docs/design/kk-desk-multi-format-convergence.md §3 locks the preset targets and freeze stage contract. Depends on task 0515 (Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins).

**Refine corrections (2026-12-07):**
- Pinned exact workflow insertion points from the live YAML state graphs: `plugins/kk/workflows/kk-solo-podcast.yaml:232-243` (`duration-check → freeze → done`), `plugins/kk/workflows/kk-video-generate.yaml:125-137` (`verify → freeze → done`), and `plugins/kk/workflows/kk-music.yaml:230-241` (`finalize → freeze → done`).

### Requirements

- [ ] R1. Add schema-valid publish presets plugins/kk/publish-presets/desk-podcast.json, desk-video.json, and desk-music.json referencing backfilled publishing.profiles.
- [ ] R2. Add deterministic 4-publish/bundle.json (ContentSchema JSON + BundleSchema sha256 digests) freeze stages to plugins/kk/workflows/kk-solo-podcast.yaml, kk-video-generate.yaml, and kk-music.yaml, and extend apps/cli/src/desk/freeze.ts to freeze image productions.
- [ ] R3. Run bun scripts/bundle-plugins.ts, validate all modified workflow YAMLs with spur workflow validate, and add unit/stage tests verifying bundle schema validity and digest immutability across podcast, video, music, and image formats.

### Acceptance Criteria

- [ ] AC1 — Immutable 4-publish/bundle.json freeze stages and publish presets across formats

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
