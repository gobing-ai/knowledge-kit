---
schema_version: 1
name: Emit ContentSchema JSON bundles in freeze, isolate export directory, and ship desk presets
status: done
template: feature-impl
created_at: 2026-12-07T20:53:55.012Z
updated_at: "2026-12-08T01:03:44.899Z"
feature_id: G865
priority: P1
tags:
  - desk
  - publish
  - presets
estimate_hours: 4

dependencies: ["0511"]
done_forced: "false"
done_reason: unforced close
---

## 0512. Emit ContentSchema JSON bundles in freeze, isolate export directory, and ship desk presets

### Background

Implements R2 (Freeze emits ContentSchema-valid JSON bundles, export stays isolated, and desk-article/desk-image presets ship). Currently `apps/cli/src/desk/freeze.ts:109-125` writes raw Markdown (`article.md`) into `workDir` while `resolveBundlePath` writes `bundle.json` at `workDir/4-publish/bundle.json`, causing both a relative-path mismatch (`publish-matrix.ts:696` resolves relative to `4-publish/`) and a `ContentSchema.safeParse(JSON.parse(raw))` crash (`publish-matrix.ts:703-706`). Meanwhile `export.ts` writes into the same `articles/<slug>/` directory, and `desk/publish.ts:74` defaults to `'desk'` which does not exist in `plugins/kk/publish-presets/`.

**Refine corrections (2026-12-07)**
- `apps/cli/src/desk/freeze.ts:109-125` writes into `workDir` whereas `apps/cli/src/publish-matrix.ts:696` resolves `entry.path` relative to `dirname(bundlePath)` (`4-publish/`) → write variant JSON files to `<workDir>/4-publish/variants/<key>.json` with bundle `path: 'variants/<key>.json'`.
- Updating `freeze.ts` and the default preset `'desk' -> 'desk-article'` requires updating existing unit/E2E assertions in `apps/cli/tests/desk/freeze.test.ts:36-52`, `apps/cli/tests/desk/publish.test.ts:35`, and `apps/board/tests/desk-e2e.test.ts:260` (`article:desk:--dummy` -> `article:desk-article:--dummy`).

Rubric: E2 D1 L2 C1 R2 = 8 -> decompose (force: R=high, publish-bundle integrity).

### Requirements

- [x] R1. Update `apps/cli/src/desk/freeze.ts` so every variant written under `4-publish/variants/<key>.json` is valid `ContentSchema` JSON (`packages/kk-core/src/schemas.ts:14-29`) passing `apps/cli/src/publish-matrix.ts:696-706` (including `article` and `image` payloads with SHA-256 verification and `safety` digest coverage).
- [x] R2. Isolate `apps/cli/src/desk/export.ts` default output into `<works_dir>/kk-desk/exports/<slug>/` (with `--out <dir>` override on CLI) so local exports never overwrite or invalidate `4-publish/bundle.json` digests.
- [x] R3. Ship `plugins/kk/publish-presets/desk-article.json` and `plugins/kk/publish-presets/desk-image.json` (passing `PublishPresetSchema`) and align `apps/cli/src/desk/publish.ts` and `apps/cli/src/commands/desk.ts` default preset/noun resolution (`desk-article` default, `desk-image` for `image` items).

**Out of scope / non-goals:**
- `kk-solo-podcast.yaml`, `kk-video-generate.yaml`, and `kk-music.yaml` freeze stages + presets (owned by `G866`).
- `kk bot` profile readiness checks and channel-aware Publish drawer UI (owned by `G867`).

### Acceptance Criteria

- [x] AC1 — Freeze emits ContentSchema-valid JSON bundles, export stays isolated, and desk-article/desk-image presets ship

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T22:53:05.827Z

- **Where do frozen variant files live relative to `4-publish/bundle.json`?** Under `<workDir>/4-publish/variants/<key>.json` with `bundle.variants[key].path = 'variants/<key>.json'`, matching `dirname(bundlePath)` resolution in `apps/cli/src/publish-matrix.ts:696`.
- **Where does `kk desk export` write by default now?** `<works_dir>/kk-desk/exports/<slug>/` (`DeskRoots.exportsDir`), with `--out <dir>` override on `kk desk export`, completely isolated from `<works_dir>/kk-desk/articles/<slug>/4-publish/`.
- **What presets ship for `desk-article` and `desk-image`?** `plugins/kk/publish-presets/desk-article.json` (tier-0 `surfdash-pub`, `variant: "article"`, `mode: "draft"`) and `plugins/kk/publish-presets/desk-image.json` (tier-0 `xhs-pub`, `operation: "上传图文"`, `variant: "cards"`, `mode: "draft"`), both draft-safe by default per ADR-022.

### Design

**Approach:**
1. **`ContentSchema` JSON serialization (`apps/cli/src/desk/freeze.ts`):**
   - Resolve `bundlePath` (`<workDir>/4-publish/bundle.json`). Write each variant to `<dirname(bundlePath)>/variants/<key>.json` using `ContentSchema.parse({ title, body, format: 'markdown', metadata: { slug: item.slug, itemId: item.id, locale } })` (or `format: 'image'` / `metadata.images` for image items), hashing the serialized JSON bytes with SHA-256 and recording `{ path: 'variants/<key>.json', sha256 }` in `bundle.variants[key]`.
   - `safety: bundleSafetyFor(effectiveQuality, digestByKey)` hashes over the exact frozen JSON variant digests so `publish-matrix.ts:707-720` passes non-dummy rows too.
2. **Export isolation (`apps/cli/src/desk/roots.ts`, `export.ts`, `commands/desk.ts`, `board/desk.ts`):**
   - Add `exportsDir: join(root, 'exports')` to `DeskRoots`; update `commands/desk.ts` (`--out <dir>` optional flag defaulting to `safeArticleDir(ctx.exportsDir, slug)`) and `board/desk.ts` (`safeArticleDir(paths.exports, slug)`).
3. **Presets & defaults (`plugins/kk/publish-presets/desk-{article,image}.json`, `apps/cli/src/desk/publish.ts`, `commands/desk.ts`):**
   - Ship `desk-article.json` (`surfdash-pub`, `variant: "article"`, `mode: "draft"`) and `desk-image.json` (`xhs-pub`, `operation: "上传图文"`, `variant: "cards"`, `mode: "draft"`), plus add `run_date` and `window: 'after-generate'` vars in `createWorkflowPublishLauncher`.
   - Default `publishDeskArticle` preset to `'desk-article'` (or `'desk-image'` when item `outputType === 'image'`), removing default `'desk'`.

**Upstream assumptions (`0511`) & handoff (`0513`):**
- Assumes `0511` wired `createWorkflowPublishLauncher` in `reader.ts` and `commands/desk.ts`.
- Leaves `freezeDeskArticle` ready for `0513`'s `image` `outputType` items to freeze into `desk-image` bundles.

**Rejected alternatives & anti-patterns:**
- Loosening `publish-matrix.ts:703` to accept raw Markdown (breaks `kk-publish.yaml` and all 23 publish plugins).
- Never mutate files inside `4-publish/` during `exportProduction`.

### Plan

1. Update `apps/cli/src/desk/freeze.ts` to write `ContentSchema`-valid JSON payloads under `4-publish/variants/<key>.json` and reference `variants/<key>.json` in `4-publish/bundle.json`.
2. Add `exportsDir` to `apps/cli/src/desk/roots.ts`, isolate `apps/cli/src/desk/export.ts` default destination in `commands/desk.ts` (`--out <dir>`) and `board/desk.ts`.
3. Add `plugins/kk/publish-presets/desk-article.json` and `desk-image.json`, align `apps/cli/src/desk/publish.ts` and `commands/desk.ts` defaults (`desk-article`), and pass `window` / `run_date` cleanly.
4. Update `apps/cli/tests/desk/{freeze,export,publish}.test.ts` and `apps/board/tests/desk-e2e.test.ts`, and add a real `planPublish` integration test (`apps/cli/src/publish-matrix.ts`) confirming a frozen Media Desk bundle plans cleanly against `desk-article.json`.

### Solution

Freeze now emits the contract the publish matrix actually reads, exports moved out of the frozen
workspace, and the desk ships its own presets.

**`ContentSchema` variants (`apps/cli/src/desk/freeze.ts`)**
- `bundlePath` resolves first, then variant files are written to `<dirname(bundlePath)>/variants/
  <key>.json` with `bundle.variants[key] = { path: 'variants/<key>.json', sha256 }`. The matrix
  resolves each path against the bundle's own directory (`publish-matrix.ts:711`), so the old
  `workDir`-relative Markdown files were both at the wrong level and not valid `Content`.
- Each variant is a `ContentSchema` payload (`format: 'markdown'`) with `metadata.{slug,itemId,locale}`;
  an `outputType: 'image'` item freezes as the `cards` variant (`format: 'image'`, `metadata.images`
  from `coverJson`) so `desk-image.json` has something to resolve.
- Digests are taken over the exact written bytes, so `bundle.safety.variants` covers every real row
  (`bundleSafetyFor`), and `planPublishMatrix` plans a frozen desk bundle with exit 0.

**Isolated exports (`apps/cli/src/desk/roots.ts`, `export.ts`, `commands/desk.ts`, `board/desk.ts`)**
- `DeskRoots.exportsDir` (`<works_dir>/kk-desk/exports`); `kk desk export` gained `--out <dir>` and
  defaults to `exports/<slug>`; the Board's export route uses `deskPaths().exports`. Exports can no
  longer overwrite or invalidate a frozen `4-publish/bundle.json` digest.

**Presets (`plugins/kk/publish-presets/desk-{article,image}.json`, `apps/cli/src/desk/publish.ts`)**
- `desk-article.json` (`surfdash-pub`, `variant: "article"`, tier 0, `mode: "draft"`) and
  `desk-image.json` (`xhs-pub`, `operation: "上传图文"`, `variant: "cards"`, tier 0, `mode: "draft"`),
  both `PublishPresetSchema`-valid.
- `publishDeskArticle` defaults to `desk-article` (`desk-image` + noun `image` for an image item),
  replacing the non-existent `desk` preset.

**Surface docs:** `docs/04_DESIGN.md:2008` records the `--out` flag and the isolated default.
**Tests:** `apps/cli/tests/desk/freeze.test.ts` (JSON variants, digests, safety, plus a real
`planPublishMatrix` run), `export.test.ts`, `publish.test.ts` (default + image preset routing),
`apps/board/tests/desk-e2e.test.ts` (preset name in the launched window).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — every variant is `ContentSchema` JSON under `4-publish/variants/<key>.json`, digest-verified, `safety` covered | MET | `apps/cli/src/desk/freeze.ts:113,118,139,189` (variant dir, `ContentSchema.safeParse`, image branch, safety over the written digests); tests `apps/cli/tests/desk/freeze.test.ts:25,97` — the second runs the REAL `planPublishMatrix` against `desk-article.json` and exits 0 |
| R2 — export default isolated to `<works_dir>/kk-desk/exports/<slug>/`, `--out` override, never touching `4-publish/` | MET | `apps/cli/src/desk/roots.ts:23,135` (`exportsDir`), `apps/cli/src/commands/desk.ts:437` (`--out` else `exports/<slug>`), `apps/cli/src/board/desk.ts` `deskPaths().exports`; tests `apps/cli/tests/desk/export.test.ts`, `apps/board/tests/desk-e2e.test.ts` (export dir differs from the frozen workDir) |
| R3 — `desk-article.json` / `desk-image.json` ship `PublishPresetSchema`-valid, and default resolution is `desk-article` (`desk-image` for `image` items) | MET | `plugins/kk/publish-presets/desk-article.json`, `desk-image.json`; `apps/cli/src/desk/publish.ts:77,78`; tests `apps/cli/tests/desk/publish.test.ts` (both defaults), `apps/cli/tests/publish-presets.test.ts` (every shipped preset validates) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — freeze emits ContentSchema JSON bundles, export stays isolated, desk presets ship | MET | test | `apps/cli/tests/desk/freeze.test.ts:97` (real matrix plan, exit 0), `apps/cli/tests/desk/publish.test.ts` (preset routing), `apps/board/tests/desk-e2e.test.ts:278` (`article:desk-article:--dummy`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- Upstream dependency: `0511` (`publishLauncher` + `coverJson` contract)
- Downstream dependent: `0513` (`image` `output_type` freeze via `desk-image.json`)
- Related future feature: `G866` (`podcast`/`video`/`song` workflow bundles)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History

- 2026-12-08T01:00:28.757Z todo → wip (system)
- 2026-12-08T01:03:43.555Z wip → testing (system)
- 2026-12-08T01:03:44.895Z testing → done (system)

