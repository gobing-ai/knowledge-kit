---
schema_version: 1
name: Emit ContentSchema JSON bundles in freeze, isolate export directory, and ship desk presets
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.012Z
updated_at: "2026-12-07T20:54:43.057Z"
feature_id: G865
priority: P1
tags:
  - desk
  - publish
  - presets
estimate_hours: 4

dependencies: ["0511"]
---

## 0512. Emit ContentSchema JSON bundles in freeze, isolate export directory, and ship desk presets

### Background

Implements R2 (Freeze emits ContentSchema-valid JSON bundles, export stays isolated, and desk-article/desk-image presets ship). Currently `apps/cli/src/desk/freeze.ts:110-120` writes raw `.md` files as bundle variants while `apps/cli/src/publish-matrix.ts:698-706` requires `ContentSchema` JSON; `export.ts` writes into the same `articles/<slug>/` directory as `freeze.ts`; and `desk/publish.ts:74` defaults to preset `'desk'` which does not exist in `plugins/kk/publish-presets/`.

Rubric: E2 D1 L2 C1 R2 = 8 -> decompose (force: R=high, publish-bundle integrity).

### Requirements

- [ ] R1. Update `apps/cli/src/desk/freeze.ts` so every variant written to `4-publish/bundle.json` is valid `ContentSchema` JSON passing `apps/cli/src/publish-matrix.ts:698-706` (including `article` and `image` payloads with SHA-256 verification).
- [ ] R2. Isolate `apps/cli/src/desk/export.ts` default output into `<works_dir>/kk-desk/exports/<slug>/` (with `--out <dir>` override) so local exports never overwrite or invalidate `4-publish/bundle.json` digests.
- [ ] R3. Ship `plugins/kk/publish-presets/desk-article.json` and `plugins/kk/publish-presets/desk-image.json` and align `apps/cli/src/desk/publish.ts` and `apps/cli/src/commands/desk.ts` default preset/noun resolution (`desk-article` / `desk-image`).

### Acceptance Criteria

- [ ] AC1 — Freeze emits ContentSchema-valid JSON bundles, export stays isolated, and desk-article/desk-image presets ship

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Serialize adapted/frozen variants into `ContentSchema` JSON files under `<works_dir>/kk-desk/articles/<slug>/4-publish/variants/*.json`, point `4-publish/bundle.json` at those JSON files, move `export.ts` outputs to `exports/<slug>/`, and ship explicit `desk-article.json` and `desk-image.json` presets.
Rejected: Loosening `publish-matrix.ts` to accept raw Markdown (breaks `kk-publish.yaml` and all 23 publish plugins).
Invariants: Existing G86 E2E `BundleSchema` and tamper-backup assertions stay green.

### Plan

1. Update `apps/cli/src/desk/freeze.ts` to emit `ContentSchema` JSON variant files and update `4-publish/bundle.json` generation.
2. Update `apps/cli/src/desk/export.ts` + `roots.ts` + `commands/desk.ts` to isolate export paths and support `--out`.
3. Add `plugins/kk/publish-presets/desk-article.json` and `desk-image.json`, align `desk/publish.ts`, and verify end-to-end `freeze -> publish-plan -> publish --dummy`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
