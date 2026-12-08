---
schema_version: 1
name: Add six extensible output types including image with Markdown templates and CLI parity
status: done
template: feature-impl
created_at: 2026-12-07T20:53:55.013Z
updated_at: "2026-12-08T03:30:26.385Z"
feature_id: G865
priority: P1
tags:
  - desk
  - output-types
  - image
  - cli
estimate_hours: 6

dependencies: ["0510", "0512"]
done_forced: "false"
done_reason: unforced close
---

## 0513. Add six extensible output types including image with Markdown templates and CLI parity

### Background

Implements R5 (Six extensible output types (including image) with Markdown templates, image production, and CLI parity). Media Desk needs built-in support for `article`, `image` (cover image, illustration, social card, free-form visual), `storyboard`, `song`, `podcast`, and `video`, along with per-type Markdown templates, `image-gen` production for `image` items, and CLI parity (`--type`, `--template`, `--url`, `--ref`, `--item <id|slug>`, `sync`, `delete`, `list --status --type`).

**Refine corrections (2026-12-07)**
- `apps/cli/src/desk/schemas.ts:30-119` enforces `.strict()` on every Zod schema (`DeskItemPatchSchema`, `DeskOpSchema`, `DeskCaptureUrlSchema`, `DeskProduceSchema`) → add `outputType`, `templateId`, `refs`, `targetChannels`, `scheduledAt`, `publishedAt`, `item.delete`, and `imageJob` explicitly to the strict schemas while preserving unknown-key rejection (`apps/cli/tests/desk/schemas.test.ts:19-24`).
- `apps/cli/src/commands/desk.ts:134-146` parses common flags (`--works-dir`, `--config`, `--json`) in `common()` → add `--desk-root <dir>` to `common()` so every `kk desk` verb (`list`, `capture`, `sync`, `delete`, `produce`, etc.) honors the durable `desk.root` override consistently.

Rubric: E3 D2 L2 C1 R1 = 9 -> decompose (multi-format template registry + image production + CLI parity).

### Requirements

- [x] R1. Create `apps/cli/src/desk/templates.ts` defining the 6 extensible built-in `output_type` definitions (`article`, `image`, `storyboard`, `song`, `podcast`, `video`), optional template overrides under `~/.config/kk/desk/templates/*.md`, and structured `desk-idea/v1` Markdown templates (with `image` supporting `cover`, `illustration`, `cards`, and `free` jobs).
- [x] R2. Extend `apps/cli/src/desk/schemas.ts`, `apps/cli/src/desk/produce.ts`, and `apps/cli/src/board/desk.ts` (`ops`, `/capture-url`, `/produce`, `/templates`) to validate `outputType`, `templateId`, `refs`, `targetChannels`, `scheduledAt`, `item.delete`, and `imageJob` parameters, routing `image`-type `/produce` calls through `kk executor run image-gen` using `~/.config/kk/image-presets/{formats,styles}/*.yaml`.
- [x] R3. Upgrade `apps/cli/src/commands/desk.ts` with `--desk-root`, `capture --type --template --url --ref`, `--item <id|slug>` resolution (`resolveDeskItem`) across all item verbs (`produce`, `revise`, `quality`, `freeze`, `publish`, `export`, `delete`), `kk desk sync`, `kk desk delete`, and `list --status --type`.

**Out of scope / non-goals:**
- Freezing and async Spur workflow orchestration for `kk-solo-podcast.yaml`, `kk-video-generate.yaml`, and `kk-music.yaml` (owned by `G866`).
- Ideas tab UI capture selector and collapsible Reference Inbox (owned by `0514`).

### Acceptance Criteria

- [x] AC1 — Six extensible output types (including image) with Markdown templates, image production, and CLI parity

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T22:53:50.802Z

- **How are user-defined templates supported alongside the 6 built-in `output_type` templates?** `apps/cli/src/desk/templates.ts` merges built-in definitions (`DESK_OUTPUT_TYPES = ['article', 'image', 'storyboard', 'song', 'podcast', 'video']`) with optional Markdown template files under `<dirname(configPath)>/desk/templates/*.md` (default `~/.config/kk/desk/templates/`).
- **How does `produceImageItem()` work for `outputType === 'image'`?** It extracts prompt/job metadata (`imageJob: { kind: 'cover'|'illustration'|'cards'|'free', formatPreset?, stylePreset?, prompt?, count? }`) from the request or item template, invokes `kk executor run image-gen` (reusing `0511`'s executor seam and `~/.config/kk/image-presets/{formats,styles}/*.yaml`), saves rendered PNG(s) via `saveImage`, updates `coverJson` (`coverFilename` + `images[]`), and records a completed `desk_productions` row.
- **How does `--item <id|slug>` resolve items?** `resolveDeskItem(store, idOrSlug)` checks `store.getItem(idOrSlug)` first, falls back to `store.getItemBySlug(idOrSlug)`, and fails with exit code 1 (`kk.desk.item.unknown`) if neither matches.

### Design

**Approach:**
1. **Template & `output_type` registry (`apps/cli/src/desk/templates.ts`):**
   - Export `DESK_OUTPUT_TYPES = ['article', 'image', 'storyboard', 'song', 'podcast', 'video'] as const`, `DeskOutputType`, `DESK_IMAGE_MODES = ['cover', 'illustration', 'cards', 'free'] as const`, `listDeskTemplates(fs, configPath)`, and `renderDeskTemplate(outputType, templateId?, title?, imageJob?)`.
   - Load `~/.config/kk/image-presets/` roots (`resolvePresetRoots` pattern) to surface available image format/style presets alongside templates.
2. **Strict schema & handler extension (`apps/cli/src/desk/schemas.ts`, `produce.ts`, `board/desk.ts`):**
   - Add `DeskRefSchema = z.object({ kind: z.enum(['collect', 'url', 'item']), itemId: z.string().min(1).optional(), url: z.string().max(2048).optional(), title: z.string().max(500).optional() }).strict()`.
   - Extend `DeskOpSchema` (`item.create` accepts `outputType`, `templateId`, `refs`; `item.update` patch accepts `outputType`, `templateId`, `refs`, `targetChannels`, `scheduledAt`; add `op: 'item.delete'` calling `store.deleteItem` + removing its durable `.md` file), `DeskCaptureUrlSchema` (`outputType`, `templateId`), and `DeskProduceSchema` (`mode: 'article'|'script-storyboard'|'image'`, optional `imageJob`).
   - Add `GET /api/desk/templates` and `produceImageItem(store, options)` in `produce.ts` (dispatched automatically when `request.mode === 'image'` or `item.outputType === 'image'`).
3. **CLI parity (`apps/cli/src/commands/desk.ts`):**
   - Add `--desk-root <dir>` to `common()`.
   - Enhance `capture` (`--type`, `--template`, `--ref <collect-id|url>`), `list` (`--status`, `--type`), add `sync` (`syncDeskStore`) and `delete` (`--item <id|slug>`), and route all `--item <id|slug>` options through `resolveDeskItem`.

**Upstream assumptions (`0510`, `0512`) & handoff (`0514`):**
- Assumes `0510` provides `desk_items` (`outputType`, `templateId`, `refsJson`), `deleteItem`, `ideasRoot`, and `syncDeskStore`.
- Assumes `0512` provides `ContentSchema` JSON `freeze` + `desk-image.json` preset for `image` items.
- Exposes `/api/desk/templates`, `outputType` + `refs` on `/api/desk/ops` and `/capture-url`, and `outputType` on `GET /api/desk/state` items for `0514` Ideas tab UI.

**Rejected alternatives & anti-patterns:**
- Creating separate `/api/desk/images/*` or `/api/desk/songs/*` endpoints per format (duplicates auth, undo, and durable `.md` sync logic).
- Never accept raw filesystem paths inside `DeskTemplate` or `DeskRef` POST bodies; resolve template files strictly by validated ID inside `~/.config/kk/desk/templates/`.

### Plan

1. Create `apps/cli/src/desk/templates.ts` with `DESK_OUTPUT_TYPES`, `DESK_IMAGE_MODES`, built-in Markdown templates for all 6 types (plus `~/.config/kk/desk/templates/*.md` overrides), and template rendering.
2. Extend `apps/cli/src/desk/schemas.ts`, implement `produceImageItem()` in `apps/cli/src/desk/produce.ts` over `image-gen`, and wire `outputType`/`refs`/`item.delete`/`/templates`/`image` production in `apps/cli/src/board/desk.ts`.
3. Update `apps/cli/src/commands/desk.ts` (`--desk-root`, `capture --type --template --ref`, `list --status --type`, `sync`, `delete`, `--item <id|slug>`).
4. Add unit, handler, and CLI command tests (`apps/cli/tests/desk/{templates,schemas,produce}.test.ts`, `apps/cli/tests/board/desk.test.ts`, `apps/cli/tests/commands/desk.test.ts`).

### Solution

The six output types, their templates, the image production path, and full CLI parity are in.

**Templates (`apps/cli/src/desk/templates.ts`, new)**
- `DESK_OUTPUT_TYPES` (article, image, storyboard, song, podcast, video) + `DESK_IMAGE_MODES`
  (cover, illustration, cards, free), one built-in Markdown template per type with
  `{{title}}`/`{{image_job}}`/`{{date}}` placeholders, and `~/.config/kk/desk/templates/<type>.md`
  overrides (`listDeskTemplates`, `pickDeskTemplate`, `renderDeskTemplate`). A stray file whose stem
  is not a built-in type is ignored, so an override cannot invent a format the store, the freeze
  path and the presets do not know.

**Image production (`apps/cli/src/desk/produce.ts`)**
- `produceImageItem()` reuses the image seam (0511) with `imageJob { kind, prompt, format, style,
  count }`, renders `cover-raw.png` / `figure-N.png` / `card-N.png`, writes `coverJson`
  (`cover` prompt, `coverText`, `coverFilename`, `images[]`) and records a completed `image`
  production row. `DeskImageRequest.job` carries the `cover`/`illustration` preset branch.

**Schemas and handlers (`apps/cli/src/desk/schemas.ts`, `apps/cli/src/board/desk.ts`)**
- `DeskRefSchema` + `DeskImageJobSchema`; `item.create`/`item.update` accept `outputType`,
  `templateId`, `refs`, `targetChannels`, `scheduledAt`, `publishedAt`; `item.delete` is a new op;
  `/capture-url` accepts `outputType`/`templateId`; `/produce` accepts `mode: 'image'` + `imageJob`.
- `GET /api/desk/templates` lists the merged templates; `item.create` renders the chosen template
  when the caller sends no body; the `image` production branch dispatches before the plan-first path.

**CLI parity (`apps/cli/src/commands/desk.ts`)**
- `--desk-root <dir>` on every verb (threaded into `resolveDeskRoots`), `resolveDeskItem` so every
  `--item` takes an id **or** a slug, `list --status/--type`, `capture --type/--template/--ref`
  (URL refs validated by the harvester, non-URL refs recorded as `collect` ids), `kk desk sync`
  (`syncDeskStore`) and `kk desk delete`.
- The durable ideas root is pinned in the CLI test fixture (`--desk-root`) so `sync` cannot adopt an
  operator's real vault into a throwaway store.

**Surface docs:** `docs/04_DESIGN.md:2000-2016` records the new verbs/flags, `/api/desk/templates`,
the new `ops` fields, and the `variants/<key>.json` freeze path.
**Tests:** `apps/cli/tests/desk/templates.test.ts` (built-ins, overrides, stray-file rejection,
render), `apps/cli/tests/board/desk.test.ts` (templates route, typed create/patch, `item.delete`,
image production with a fake seam), `apps/cli/tests/commands/desk.test.ts` (typed capture, filters,
`--desk-root`, slug resolution, sync, delete).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — six `output_type` definitions, optional `~/.config/kk/desk/templates/*.md` overrides, `desk-idea/v1` templates, `image` with cover/illustration/cards/free | MET | `apps/cli/src/desk/templates.ts:15` (types), `:43` (image modes), `:152` (`listDeskTemplates` merges overrides, ignores stray stems), `:180` (render), `:199` (pick); tests `apps/cli/tests/desk/templates.test.ts` (5 cases incl. override + stray-file rejection) |
| R2 — schemas/handlers validate `outputType`, `templateId`, `refs`, `targetChannels`, `scheduledAt`, `item.delete`, `imageJob`; image produce runs through the image seam | MET | `apps/cli/src/desk/schemas.ts:30,40,43,90`; `apps/cli/src/board/desk.ts:362` (`/templates`), `:475` (`item.delete`), `:606` (`produceImageItem`); `apps/cli/src/desk/produce.ts:443` (job/format/style forwarded to the image seam), `apps/cli/src/desk/agent.ts:153` (format/style into `metadata.imageGen`); tests `apps/cli/tests/desk/agent.test.ts:155`, `apps/cli/tests/board/desk.test.ts:603` |
| R3 — CLI `--desk-root`, `capture --type/--template/--ref`, `--item <id|slug>`, `sync`, `delete`, `list --status/--type` | MET | `apps/cli/src/commands/desk.ts:110` (`resolveDeskItem`), `:156` (`--desk-root` in `common()`), `:244` (`sync`), `:255` (`delete`), list filters and capture flags in the same file; tests `apps/cli/tests/commands/desk.test.ts` (typed capture, both filters, `--desk-root`, slug `--item`, sync counts, delete + 404) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — six extensible output types with templates, image production, and CLI parity | MET | test | `apps/cli/tests/desk/templates.test.ts`, `apps/cli/tests/board/desk.test.ts` (templates route, typed create/patch/delete, `cards: 2` image artefact assertions), `apps/cli/tests/commands/desk.test.ts` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- Upstream dependencies: `0510` (`desk_*` schema + `syncDeskStore`), `0512` (`ContentSchema` freeze + `desk-image.json`)
- Downstream dependent: `0514` (Ideas tab capture selector + Reference Inbox attach/promote)
- Related future feature: `G866` (`kk-solo-podcast`/`kk-video-generate`/`kk-music` async workflow execution)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History

- 2026-12-08T01:10:38.095Z todo → wip (system)
- 2026-12-08T01:13:23.451Z wip → testing (system)
- 2026-12-08T01:13:24.655Z testing → done (system)

