---
kind: design
title: Media Desk 2.0 — Multi-Format Media Desktop Architecture
feature: G865
status: shipped — G865 (0510–0514) durable Markdown SSOT + `desk_*` store + 6 output types, G866 (0515–0518) multi-format bundle/freeze, G867 (0519–0521) channel readiness + bot readback, G868 (0522–0525) 5-tab UI + format-adaptive Studio; G869 (`0005_desk_merge`) backlog
date: 2026-12-07
adr: ADR-069
---

# Media Desk 2.0 — Multi-Format Media Desktop Architecture

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `d8d3c21a2`: `apps/board/src/desk/ideas-panel.tsx`.

Evolution of `kk-desk` from an article-only disposable workbench (`docs/design/kk-desk-article-workbench.md`) into `knowledge-kit`'s primary durable multi-format media desktop across `G865`–`G869`. Binding decisions live in `docs/00_ADR.md` **ADR-069 (Amendment 2026-12-07)**.

---

## 1. Storage SSOT & `desk.root` Resolution (ADR-042 Option A)

User-created ideas are mission-critical creative artifacts and **never** belong solely inside disposable `.works/`.

### 1.1 `desk.root` Precedence
1. `--desk-root <path>` CLI flag (where applicable)
2. `KK_DESK_ROOT` environment variable
3. `desk.root` in `~/.config/kk/config.yaml` (or `$KK_CONFIG`)
4. Default: `~/kk-desk/ideas`

`desk.root` is rejected if it resolves inside `<works_dir>` unless explicitly forced for isolated test fixtures.

### 1.2 Frontmatter Markdown Contract (`desk-idea/v1`)
Each idea lives at `<desk.root>/<slug>.md` with deterministic YAML frontmatter + the Markdown body (`apps/cli/src/desk/markdown-store.ts`):

```markdown
---
schema: desk-idea/v1
id: "01J..."
slug: "vector-search-at-small-scale"
title: "Vector search at small scale"
status: idea
stage: null
output_type: article       # article | image | storyboard | song | podcast | video
template_id: "article"
tags: [ai, engineering]
refs:
  - kind: collect
    itemId: "collect-doc-1"
    url: "https://example.com/vector-search"
    title: "Vector search at small scale"
target_channels: [surfdash-pub, wechatmp-pub]
scheduled_at: null
published_at: null
created_at: 1765000000000
updated_at: 1765000000001
---

## Thesis / Core Angle

## Outline & Key Points

## Reference Notes
```

Every key mirrors a `desk_items` column 1:1 (`output_type`, `template_id`, `tags` → `tags_json`,
`refs` → `refs_json`, `target_channels` → `target_channels_json`), so the file and the row never
need a translation table. `source_path`/`source_hash` are deliberately absent: they are the row's
index of the file, not part of the file.

### 1.3 Write-Through & Reconciliation (`kk desk sync`)
- **Write-through:** Every create/update/delete mutation writes the `.md` file atomically (`temp + rename`) and records `source_hash = sha256(fileBytes)` on the row (`withDeskIdeaPersistence`).
- **Reconciliation:** `kk desk sync` walks `desk.root`, adopts new `.md` files (each carries its own `id`), reindexes externally edited files when `source_hash` differs, and prunes `desk_items` rows whose `source_path` was removed on disk.
- **Lossless recovery:** Deleting `<works_dir>/kk-desk/desk.db` (and its leftover `-wal`/`-shm`, which `openDeskStore` also clears) and running `kk desk sync` reconstructs 100% of ideas, tags, templates, `output_type`, schedule metadata, and `refs[]`.

---

## 2. Merge-Ready `desk_*` SQLite Schema (`packages/kk-store/src/desk/`)

Previously, `desk.db` collided with `.works/kk.db` on both `items` (`packages/kk-store/src/migrations.ts:30`) and `__kk_store_migrations` (`migrations.ts:18`). `G865` eliminates both collisions up front before the final DB merge (`G869`):

1. **Prefixed Tables & Indexes (`DESK_MIGRATIONS`):**
   - `desk_items` (replaces `items`; adds `output_type TEXT NOT NULL DEFAULT 'article'`, `template_id TEXT`, `source_path TEXT`, `source_hash TEXT`, `refs_json TEXT NOT NULL DEFAULT '[]'`, `target_channels_json TEXT NOT NULL DEFAULT '[]'`, `scheduled_at TEXT`, `published_at TEXT`)
   - `desk_productions` (replaces `productions`; adds `workflow_run_id TEXT`)
   - `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts`
   - A pre-0510 `desk.db` is adopted in place before the migrations run: the legacy tables are renamed onto the `desk_*` names and the legacy index names dropped, so an upgrade neither orphans existing ideas nor stacks a duplicate unique index.
   - All index names prefixed `desk_*` (e.g., `desk_items_slug`, `desk_items_source_path`, `desk_productions_item`, `desk_metrics_identity`, `desk_undo_log_item`, `desk_accounts_identity`, `desk_account_posts_identity`, `desk_account_posts_account`).
2. **Separate Migration Journal:** `openDeskStore` passes `journalTable: '__kk_desk_migrations'` (instead of sharing `__kk_store_migrations`).
3. **Store Lifecycle Parity with `openStore`:**
   - Suppress `PRAGMA journal_mode = WAL` when `migrate === false` (read-only probes never mutate file headers).
   - Provide `deleteItem(id)` removing the item and cascading dependent `desk_productions`, `desk_chat_messages`, and `desk_undo_log` rows atomically.
   - Align `DeskStore.close()` to `Promise<void>` matching `Store.close()`.
4. **Forward Merge Path (`G869`):** Once `G865`–`G868` stabilize, `packages/kk-store/src/migrations.ts` adds `0005_desk_merge` creating `desk_*` tables directly in `.works/kk.db`, accompanied by an idempotent one-shot migrator copying existing `desk.db` rows into `kk.db` after backing up `desk.db`.

---

## 3. Six Extensible `output_type` Definitions & `image` Modality

Built-in types (`apps/cli/src/desk/templates.ts` + extensible config/template lookup):

| `output_type` | Default Template & Structure | Production Path in `G865` | Downstream Convergence (`G866`) |
| --- | --- | --- | --- |
| `article` | Thesis, Audience, H2 Outline, Facts, Refs | `desk/produce.ts` + `kk executor run image-gen` (cover + figures) | `kk-desk-generate` / `kk-article-generate` parity |
| `image` | Image Job (`cover` \| `illustration` \| `cards` \| `free`), Prompt, Format/Style Preset (`~/.config/kk/image-presets/`), Aspect/Target | `kk executor run image-gen` → rendered asset(s) + `desk-image` `ContentSchema` bundle | Unified `content_types.image` + multi-channel card/image presets |
| `storyboard` | Hook, Locked Characters, Shot Table | `desk/storyboard.ts` + `kk executor run image-gen` | Handoff into `video` |
| `song` | Mood/Theme, Format, Genre/BPM, Lyrics, Delivery Profile | Structured durable Markdown template + CLI/Board capture | `kk-music.yaml` async launch + bundle freeze |
| `podcast` | Angle, Duration, Language, Voice Profile, Segments | Structured durable Markdown template + CLI/Board capture | `kk-solo-podcast.yaml` async launch + bundle freeze |
| `video` | Hook, Mode (`editorial`\|`avatar`\|`hybrid-pip`), Brief | Structured durable Markdown template + CLI/Board capture | `kk-video-generate.yaml` `colab-gpu` async launch + bundle freeze |

---

## 4. Live Board Wiring, `ContentSchema` Freeze & Ideas Tab Fixes (`G865`)

### 4.1 Live Board Backend (`apps/cli/src/board/reader.ts` & `apps/cli/src/desk/*`)
- Wire `runners` (`spurAgentRunner` + `kk executor run image-gen`), `publishLauncher` (`launchWorkflow()`), and `accountImporter` into `createDeskBoardHandler` in `apps/cli/src/board/reader.ts:775-783`.
- Replace broken `spur agent run kk:image-gen` in `apps/cli/src/desk/agent.ts:131,158` with `kk executor run image-gen`.
- Render `plan.cover` in `apps/cli/src/desk/produce.ts` alongside inline figures, retain `prompt` on figure entries in `coverJson`, and preserve `cover.cover` prompt in `apps/cli/src/desk/revise.ts`.
- Fix `apps/cli/src/desk/freeze.ts` so every bundle variant written into `4-publish/bundle.json` is valid `ContentSchema` JSON accepted by `apps/cli/src/publish-matrix.ts:698-706`. Isolate `apps/cli/src/desk/export.ts` output into `<works_dir>/kk-desk/exports/<slug>/` (or `--out`) so human exports never invalidate frozen `4-publish/bundle.json` digests.
- Ship `plugins/kk/publish-presets/desk-article.json` and `plugins/kk/publish-presets/desk-image.json` and align `apps/cli/src/desk/publish.ts` preset/noun resolution.
- Preserve `source` in `apps/cli/src/desk/learn.ts:229-237`; validate upload magic bytes & sanitize returned upload paths and `articles/` serving in `apps/cli/src/board/desk.ts`.
- Fix UI client/view drift (`outputJson`, `updatedAt`, `'archived'` stage, cumulative metric handling, `createdAt` streak) in `apps/board/src/desk/{client.ts,view.ts}`.

### 4.2 Ideas Tab UX (`apps/board/src/desk/ideas-panel.tsx`)
- Format-aware capture bar: `output_type` selector (`article | image | storyboard | song | podcast | video`), template preview/hint, automatic routing of URL inputs to `POST /api/desk/capture-url`, and form reset **only** after `onCreate` succeeds.
- Demote `Collect inbox` into a collapsible **Reference Inbox** (collapsed when user ideas exist, expanded or clearly framed as news supply), exposing **Attach as reference** (appends to an existing idea's `refs[]`) and **New idea from reference** (creates a durable idea with `refs[]` linked to the `.works/kk.db` item).

---

## 5. Multi-Feature Roadmap (`G865` → `G869`)

| Feature | Scope | Priority | Status |
| --- | --- | --- | --- |
| **`G865`** | Live Board wiring, image/cover/freeze/publish fixes, durable `desk.root` Markdown SSOT, `desk_*` SQLite namespace, 6 `output_type` templates (incl. `image`), CLI parity, Ideas tab upgrade | P1 | shipped (0510–0514) |
| **`G866`** | Multi-format workflow & bundle convergence (`content-types.ts`, `kk-solo-podcast`/`kk-video-generate`/`kk-music` freeze + presets, `publishing.profiles` backfill, async Spur run + HITL + shared `ExternalJobsPanel`) | P1 | shipped (0515–0518) |
| **`G867`** | `kk bot` readiness, manifest canonical platforms (`wechatmp`), `GET /api/desk/channels`, `POST /api/desk/bots/:name/refresh`, `botReadbackImporter`, channel-aware Publish drawer | P2 | shipped (0519–0521) |
| **`G868`** | Full UI/UX overhaul across all 5 tabs & format-adaptive Studio (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) | P2 | shipped (0522–0525) |
| **`G869`** | Merge `desk_*` tables & data from `.works/kk-desk/desk.db` into `.works/kk.db` (`0005_desk_merge`) | P3 | planned |
