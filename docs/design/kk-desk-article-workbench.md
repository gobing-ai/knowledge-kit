---
kind: design
title: Media Desk (kk-desk) — Interactive Article Workbench
feature: G86
status: shipped — G86 (tasks 0494–0498); the article-only framing is superseded by [Media Desk 2.0](kk-desk-v2-media-desktop.md)
date: 2026-12-05
adr: ADR-069
---

# Media Desk (`kk-desk`) — Interactive Article Workbench

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `7c4b91c67`: `apps/cli/src/board/itc.ts`.
> - planned here but never added at that path: `apps/board/src/desk/cover.ts`, `apps/cli/tests/desk-store.test.ts`, `apps/cli/tests/desk-security.test.ts`, `apps/cli/tests/desk-produce-revise.test.ts`, `apps/cli/tests/desk-publish-cli.test.ts`.

Native Bun + TypeScript + Biome article workbench for `knowledge-kit`, built in parallel alongside legacy `IT Content` (`kk-itc`). Decision and rationale: `docs/00_ADR.md` **ADR-069**. Brainstorm: `docs/plans/2026-12-05-media-desk-article-workbench-brainstorm.md`.

---

## 1. Coexistence & Isolation Contract

- **Zero edits to `IT Content`:** `apps/board/src/itc/*`, `apps/cli/src/board/itc.ts`, `plugins/kk/workflows/kk-article-generate.yaml`, and `plugins/kk/skills/itc-generating/` are untouched.
- **Zero `vendors/` runtime coupling:** No import, spawn, or asset read from `vendors/dsh-media-desk/`.
- **Parallel registration:**
  - `.spur/config.yaml` (`bootstrap.modules[]`): add `id: kk-desk`, `name: "Media Desk"`, `icon: "📰"`, `directory: apps/cli/dist/board/desk`, `api: apps/cli/dist/board/api.js`.
  - `scripts/build-board.ts` (`BOARD_ENTRIES`): add `desk` entry externalizing only `BOARD_EXTERNAL` (`react`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `@gobing-ai/spur/board/ui`).
  - `apps/cli/src/board/reader.ts`: mount `/api/desk/*` before workflow/store routes, mirroring `/api/wiki/*`.

---

## 2. Storage Architecture (ADR-042)

### Durable Config (`~/.config/kk/desk/`)
Mission-critical creator identity that survives works resets:
- `styles.json` — custom extracted voice/style cards (`StyleCard[]`) + `activeStyleId` + `defaultFormat`. Built-in bilingual creator presets live in code (`apps/cli/src/desk/style-presets.ts`) and merge read-only with user cards.
- `rules.json` — learned & operator-authored writing rules (`WritingRule[]`: `{ id, name, rule, source, status: 'proposed' | 'active' | 'disabled', confidence, evidence, createdAt }`).

### Disposable Workbench State (`<works_dir>/kk-desk/`)
Never modifies `.works/kk.db` (only reads `.works/kk.db` read-only for `kk-collect` inbox pull):
- `desk.db` (SQLite via `bun:sqlite`, WAL mode, serialized write transactions):
  - `items`: `id`, `slug`, `kind` (`note|web|quote|collect|image`), `title`, `body`, `tags_json`, `status` (`idea|outline|draft|ready|published`), `url`, `source`, `collect_item_id`, `scheduled_at`, `published_at`, `platforms_json`, `pinned`, `style_id`, `created_at`, `updated_at`.
  - `productions`: `item_id` (PK), `status` (`idle|running|done|failed|cancelled`), `stage` (`plan|making|quality|frozen|done`), `plan_json` (`title`, `coverText`, `facts[]`, `outline[]`, `images[]`), `article`, `ai_article`, `cover_json`, `images_json`, `verdicts_json` (`unslop`, `judge`, `safety`), `bundle_path`, `saved_path`, `saved_hashes_json`, `saved_at`, `error`, `updated_at`.
  - `chat_messages`: `id`, `item_id`, `role` (`user|assistant`), `content`, `quote_json`, `receipt_json`, `created_at` (capped at 300 per desk or 100 per item).
  - `metrics`: `id`, `item_id`, `platform`, `views`, `likes`, `comments`, `shares`, `published_at`, `source` (`manual|csv`), `recorded_at`.
  - `undo_log`: `id`, `item_id`, `label`, `before_json`, `after_json`, `created_at` (ring-capped at `MAX_UNDO = 30`).
- `files/` — uploaded/harvested media assets (served strictly via `realpath` jail inside `<works_dir>/kk-desk/files/`).
- `articles/<slug>/` — per-article production workspace holding generated `cover.png`, `figure-<n>.png`, quality verdicts, adapted variants, and immutable `4-publish/bundle.json` (plus `4-publish/receipts/*.json` written by `kk-publish.yaml`).

### Three-Way Merge Undo
When reverting undo entry `(before, after)` against `current`:
- Perform field-level recursive diff (`revertField(before, after, current)`):
  - If `deepEqual(current[k], after[k])`, restore `before[k]`.
  - If `current[k]` diverged from `after[k]` (e.g., an async image worker finished and populated `images[0].src` after a title or article edit), preserve `current[k]` untouched.
- Persist the merged snapshot atomically in SQLite and pop the undo entry.

---

## 3. Backend API (`/api/desk/*`) & Security Boundary

Mounted in `apps/cli/src/board/desk.ts` and dispatched from `apps/cli/src/board/reader.ts`:

| Method & Path | Purpose | Guard |
| --- | --- | --- |
| `GET /api/desk/state` | Full workbench projection (items, active styles/presets, rules, daily stamps, `actionsEnabled`) | Origin check |
| `GET /api/desk/items/:id` | Single item + production + chat + verdicts + publish status | Origin check |
| `GET /api/desk/collect-inbox` | Read-only query of recent labeled `kk-collect` candidates from `.works/kk.db` | Origin check |
| `GET /api/desk/insights` | Aggregated metrics, platform breakdown, edit-ratio stats, rule proposals | Origin check |
| `GET /api/desk/files/:name` | Serve media asset from `<works_dir>/kk-desk/files/` or `articles/<slug>/` | Origin check + `realpath` jail |
| `POST /api/desk/ops` | Whitelisted Zod-validated mutations (create/update/delete/move/schedule item, update article, toggle style/rule) with undo recording | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/undo` | 3-way merge undo of latest mutation | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/capture-url` | SSRF-safe public URL metadata + body text harvest | `board.actions.enabled` + Origin/Host/CSRF + `assertPublicUrl` |
| `POST /api/desk/upload` | Bounded image upload into `<works_dir>/kk-desk/files/` (magic-byte verified) | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/produce` | Launch plan-first article production (`kk-desk-generate.yaml` or native runner) | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/produce/cancel` | Cancel in-flight production | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/produce/regen` | Selective single cover or inline illustration regeneration via `kk executor run image-gen` | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/revise` | Scoped Studio chat revision returning surgical `{find, replace}` edits and/or image prompt updates | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/quality` | Run optional `taste-unslop`, `content-judge`, `content-safety` on current draft | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/freeze` | Run `kk:article-adapt` + write immutable `4-publish/bundle.json` | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/publish` | Launch shared `kk-publish.yaml` over frozen `4-publish/bundle.json` (draft-default per ADR-022) | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/export` | SHA-256 tamper-checked local Markdown folder export (backs up hand-edited files before overwrite) | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/style/extract` | Extract structured `StyleCard` from pasted samples or up to 5 SSRF-checked public URLs | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/insights/import` | Import manual or CSV performance metrics | `board.actions.enabled` + Origin/Host/CSRF |
| `POST /api/desk/insights/learn` | Propose writing rules from edit-ratio (`article` vs `aiArticle`) and metrics | `board.actions.enabled` + Origin/Host/CSRF |

### Security Invariants
1. **Fail-closed action plane:** When `board.actions.enabled` is `false` (or unset), every `POST /api/desk/*` returns `403` with `{ error: 'board_actions_disabled' }`.
2. **CSRF / Origin guard:** Every `POST /api/desk/*` requires matching `Origin` / `Host` and `X-KK-Action: 1` (reusing `reader.ts` CSRF helper).
3. **SSRF guard (`assertPublicUrl`):** Resolves hostname via DNS and blocks `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`, and IPv4-mapped IPv6 addresses before any outbound HTTP fetch, with redirect re-validation and response size/timeout caps.
4. **Prompt-injection delimiting:** Untrusted harvested URL text and `<reference>` excerpts are wrapped in explicit `<material>` / `<reference>` delimiters with instructions to treat them as data only.

---

## 4. Plan-First Authoring, Voice Fidelity & Publish Handoff

### Workflow & Skill (`plugins/kk/workflows/kk-desk-generate.yaml`, `plugins/kk/skills/desk-authoring/SKILL.md`)
1. **Stage 1 (`plan`):** Injects item material + active two-layer voice card (`StyleCard` fields + up to 6,000 chars of `<reference>` excerpts) + active `WritingRule[]` to produce a Zod-validated JSON plan:
   - `title`: working headline
   - `coverText`: short display text for cover overlay
   - `facts[]`: 3–6 shared factual anchors
   - `outline[]`: 3–5 H2 headings
   - `cover`: English visual prompt
   - `images[]`: 0–4 inline illustrations, each anchored to an exact H2 heading (`anchor`, `caption`, `prompt`)
2. **Stage 2 (`making` — parallel):** Runs article drafting (preserving exact `outline[]` H2 headings and `facts[]`, saving both `article` and immutable baseline `ai_article` for edit-ratio telemetry) concurrently with bounded `kk executor run image-gen` workers (concurrency ≤ 3) rendering cover + H2-anchored figures into `<works_dir>/kk-desk/articles/<slug>/`.
3. **Stage 3 (`quality` — optional/on-demand):** Invokes existing `kk:taste-unslop`, `kk:content-judge` (`tech-accuracy` / `brand-tone`), and `kk:content-safety` skills without modifying them, storing structured verdicts on the production record.
4. **Stage 4 (`freeze` & `publish` — ADR-053):**
   - Runs `kk:article-adapt` for configured target channels/locales and writes a schema-valid immutable `4-publish/bundle.json` (with SHA-256 content/media digests) under `<works_dir>/kk-desk/articles/<slug>/`.
   - `publish` invokes the shared `kk-publish.yaml` workflow over that bundle (draft-default per ADR-022; live requires explicit opt-in), reading keyed receipts back into Studio.

### Studio Surgical Revision & Export
- **Passage revision:** Highlighting ≥4 chars in the Studio Markdown editor shows a `"Revise selection"` pill that attaches the selected quote to the Studio chat. The revision model returns `{ reply, title?, coverText?, edits?: [{ find, replace }], article?, coverPrompt?, imagePrompts?: [{ index, prompt }] }`. `applyRevision` applies exact `{find, replace}` patches, records a 3-way-undoable entry, and selectively re-renders only images whose prompt changed.
- **Cover compositor (`apps/board/src/desk/cover.ts`):** Client-side HTML5 Canvas 1920×1080 JPEG compositor overlaying `coverText` + dark lower-third scrim onto the generated cover art (or a deterministic typographic gradient fallback when no image model is configured).
- **Tamper-safe local export (`apps/cli/src/desk/export.ts`):** Writes `<exportDir>/<slug>/article.md` (with inline `![caption](figure-N.png)` inserted at each H2 anchor), `cover.jpg`, `cover-raw.*`, and `figure-N.*`, storing SHA-256 hashes in `saved_hashes_json`. If a target file's on-disk hash differs from `saved_hashes_json`, backs it up as `<name>.backup-<timestamp><ext>` before writing.

---

## 5. Spur Board UI (`apps/board/src/desk/`)

Native `webModule: { apiVersion: 1, component }` reusing `apps/board/src/shared/` (`api.ts`, `board.css` scoped under `.kk-board-desk`):
1. **Ideas:** Quick-capture bar (text / URL harvest / quote / image drop), `kk-collect` inbox drawer (one-click promote to desk item), lexical relatedness clustering (EN tokens + ZH bigrams weighting title ×3, tags ×2, body ×1), daily idea stamps & streak counter.
2. **Pipeline:** 5-column drag-and-drop Kanban (`idea | outline | draft | ready | published`) + sortable Table + search/tag filter.
3. **Studio (Split-Pane Overlay):** Left pane = scoped revision chat + quote badge + voice/format selector + stage progress + quality/safety trigger buttons; Right pane = inline title & Markdown editor + Cover tile (Canvas compositor + regen) + H2-anchored illustration tiles + Lightbox viewer + Freeze / Publish / Export actions.
4. **Schedule:** Monthly calendar merging daily idea stamps and scheduled publish dates + unscheduled items rail with drag-and-drop scheduling.
5. **Voice & Insights:** Preset & custom style card library + URL/sample extraction modal + active/proposed writing rules (approve/dismiss) + manual/CSV metrics import + platform/edit-ratio summary chart.

---

## 6. CLI Parity (`kk desk`)

Registered in `apps/cli/src/cli.ts` via `apps/cli/src/commands/desk.ts` sharing the exact same service layer (`apps/cli/src/desk/`):
- `kk desk capture <text-or-url> [--kind ...] [--tag ...] [--from-collect <id>] [--json]`
- `kk desk list [--status ...] [--json]`
- `kk desk produce <id-or-slug> [--style ...] [--no-images] [--json]`
- `kk desk revise <id-or-slug> --instruction "..." [--quote "..."] [--json]`
- `kk desk freeze <id-or-slug> [--preset ...] [--json]`
- `kk desk publish <id-or-slug> [--preset ...] [--channels ...] [--dummy] [--json]`
- `kk desk export <id-or-slug> [--out <dir>] [--json]`
- `kk desk style list|extract|use ... [--json]`
- `kk desk insights import|learn|summary ... [--json]`

---

## 7. Verification Strategy

- **Unit & integration tests (`bun:test`, ≥90% line/function per file):**
  - `apps/cli/tests/desk-store.test.ts`: ADR-042 path split, SQLite CRUD, 3-way merge undo under concurrent async image completion.
  - `apps/cli/tests/desk-security.test.ts`: SSRF IP/DNS blocking (loopback, RFC1918, IPv6-mapped), `board.actions.enabled: false` 403 refusal, Origin/CSRF check, `realpath` media jail.
  - `apps/cli/tests/desk-produce-revise.test.ts`: plan-first schema validation, surgical `{find, replace}` patching, selective image regen, SHA-256 tamper backup on export, edit-ratio rule learning.
  - `apps/cli/tests/desk-publish-cli.test.ts`: `4-publish/bundle.json` freeze contract, `kk-publish.yaml` handoff, `kk desk` CLI parity, zero `kk-itc` regression / zero `vendors/` imports.
- **Board package & browser E2E:**
  - Extend `scripts/tests/board-package.test.ts` to verify `apps/cli/dist/board/desk/index.js` + `index.css` externalization and manifest invariants.
  - Repeatable headless browser E2E (`apps/board/tests/desk-e2e.test.ts`) over a deterministic fixture exercising Ideas capture + relatedness, Pipeline Kanban move, Studio edit/revise/Canvas cover/export, Schedule drag-drop, and Voice/Insights rendering, emitting a verifiable artifact under `.spur/run/e2e/G86-desk-e2e.json`.
