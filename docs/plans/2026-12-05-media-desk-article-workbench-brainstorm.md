---
kind: plan
title: Media Desk Article Workbench — Brainstorm & Solution Options
status: draft
tags: [brainstorm, media-desk, board, article-workbench, kk-desk]
needs_design: true
run_id: bde3be72-4d25-4a97-96ca-c040696cadc5
created_at: 2026-12-05
---

# Media Desk Article Workbench — Brainstorm

## Overview

This brainstorm reviews `vendors/dsh-media-desk` (v2.7.2, a DeepSeek Harness Cordis plugin for a 自媒体工作台) against `knowledge-kit`'s existing `IT Content` stack (`apps/board/src/itc/`, `apps/cli/src/board/itc.ts`, `plugins/kk/workflows/kk-article-generate.yaml`, `plugins/kk/workflows/kk-publish.yaml`, `packages/kk-store/`) to design a native, customized article-writing workbench module that coexists with `IT Content` until cutover.

### Comparative Audit: `vendors/dsh-media-desk` vs. Current `IT Content`

| Capability | `vendors/dsh-media-desk` (v2.7.2) | Current `IT Content` (`kk-itc` / `kk-article-generate`) | Gap / Opportunity for New Module |
| --- | --- | --- | --- |
| **UX Model** | Interactive 5-view React workbench (`client/index.jsx:205-253`): Home canvas, Content Kanban/Table, Studio split-pane, Schedule calendar, Insights/Style | Read-only 4-tab run viewer (`apps/board/src/itc/index.tsx:44-49`) hardcoded to retired `WORKFLOW = 'kk-itc'` (`itc/index.tsx:39`) | Build a full interactive Spur Board module (`kk-desk`) without touching `kk-itc` |
| **Idea Capture & Supply** | Quick-capture bar + SSRF-safe URL harvest (`src/harvest.js:10-139`) + media upload + lexical relatedness clustering (`client/related.js:43-62`) + daily stamp streak (`client/stamps.jsx:47-70`) | CLI-only `kk article new` (`commands/content.ts:310-370`) or `kk itc candidates` (`commands/itc.ts:50-67`) | Combine quick-capture/URL harvest/clustering/stamps with live pull from `kk-collect` SQLite store (`.works/kk.db`) |
| **Authoring & Production** | Plan-first JSON (`facts[]`, `outline[]`, `cover`, `images[]`, `shots[]`) → parallel article + 3× image workers (`src/produce.js:215-286`) | Sequential 13-state `kk-article-generate.yaml` FSM (`outline-write` → `draft-write` → `unslop` → `judge` → `illustrate` → `adapt` → `freeze`) | Adopt plan-first shared `facts[]` + H2-anchored illustrations while reusing KK's `taste-unslop`, `content-judge`, `content-safety`, `image-gen`, and optional `storm-research` |
| **Interactive Revision** | Split-pane Studio (`client/studio.jsx:320-367`): highlight passage → surgical `{find, replace}` chat patches + selective single-image regen + 3-way merge undo (`src/store.js:39-57`) | No in-board editing or surgical revision (unlike Daily AI Voice G84 in-board editor) | Bring split-pane Studio, passage-targeted revision, selective image regen, and 3-way merge undo into Spur Board |
| **Voice & Style System** | Two-layer fidelity (`src/ai.js:182-206`): 15 presets + URL/sample extraction (`src/style.js`) + raw `<reference>` excerpts + active rules (`skills[]`) + AI-vs-human edit-ratio learning (`src/learn.js:89-127`) | Static `itc-generating` craft references (`plugins/kk/skills/itc-generating/references/*.md`), no style extraction or edit-ratio learning | Store reusable voice/style cards & learned writing rules under `~/.config/kk/desk/` (ADR-042) and inject them into generation + revision |
| **Multi-Platform Adaptation & Publishing** | **None** — local folder export only (`src/export.js:54-123`) with SHA-256 tamper backup; no platform adaptation or publish API (`README.md:256-259`) | Shared `kk-publish.yaml` + `kk:article-adapt` + 10+ `kind: publish` plugins (Surfdash, WeChat MP, Juejin, InfoQ, Medium, Substack, Zenn, Qiita, X, XHS, Weibo) over immutable `4-publish/bundle.json` (ADR-053) | **Major KK advantage:** Keep SHA-256 safe local export AND emit standard `4-publish/bundle.json` to publish through `kk-publish.yaml` + `kk:article-adapt` + `kk:xhs-images` |
| **Runtime & Isolation** | DSH Cordis plugin (`package.json:26`), Node/esbuild, single `state.json` (`src/store.js:94`), paid `monid` CLI for account scraping, browser-only (no CLI) | Bun + TS + Biome monorepo, Spur Board `webModule: { apiVersion: 1 }` (ADR-035), `board.actions.enabled` guarded action plane (`reader.ts:714-732`), CLI + `spur workflow` | Zero `vendors/` runtime coupling; full Bun+TS+Biome native implementation + `kk desk` CLI parity |

### Key Non-Goals & Scope Boundaries
1. **Keep `IT Content` untouched:** Zero edits to `apps/board/src/itc/*`, `apps/cli/src/board/itc.ts`, `plugins/kk/workflows/kk-article-generate.yaml`, or `plugins/kk/skills/itc-generating/`. Cutover/retirement of `kk-itc` is a separate follow-up after the new module is proven.
2. **Article-first focus (defer video storyboards):** Focus on articles, covers (1920×1080 Canvas overlay + `kk:image-gen`), H2-anchored inline illustrations, and multi-platform adaptation. Defer `dsh-media-desk`'s 6-panel video storyboard shooting scripts (`shots[]`) to a follow-up feature.
3. **No paid `monid` / TikHub dependency:** Replace external social-account scraping with native `kk-collect` store inbox import + URL/manual capture + CSV/manual insights import. Defer third-party account metrics scraping to a follow-up.

---

## Approaches

### Approach A (Recommended): Native KK Article Workbench (`kk-desk`) — Parallel Spur Board Module + `kk desk` CLI + Shared `kk-publish` Core

Build a first-class, Bun + TypeScript + Biome module (`kk-desk`, displayed as **Media Desk** in Spur Board) that brings `dsh-media-desk`'s creator UX and two-layer voice/revision loop natively onto `knowledge-kit`'s architecture and publishing engine.

- **Board Frontend (`apps/board/src/desk/`):** Registered in `scripts/build-board.ts` and `.spur/config.yaml` alongside `kk-itc`. Implements 5 views: **Ideas** (quick capture, URL harvest, `kk-collect` inbox pull, related-idea clustering, daily stamps), **Pipeline** (5-column Kanban + sortable Table), **Studio** (split-pane editor + passage-targeted revision chat + 3-way merge undo + Canvas cover compositor + H2-anchored illustrations + quality/safety verdict badges + Freeze/Publish/Export controls), **Schedule** (monthly calendar + drag-and-drop rail), and **Voice & Insights** (style cards, URL/sample style extraction, edit-ratio rule proposals, manual/CSV metrics).
- **Board Backend & Storage (`apps/cli/src/board/desk.ts`, `apps/cli/src/desk/`):** Mounted at `/api/desk/*` in `apps/cli/src/board/reader.ts` (following the proven `/api/wiki/*` pattern), with `board.actions.enabled` + Origin/CSRF/token guards on all mutations. Splits mission-critical voice presets/rules into `~/.config/kk/desk/` and disposable workbench state/runs/assets into `<works_dir>/kk-desk/` (ADR-042).
- **Generation & Publishing Integration (`plugins/kk/workflows/kk-desk-generate.yaml`, `plugins/kk/skills/desk-authoring/`):** Plan-first structured brief (`title`, `coverText`, shared `facts[]`, `outline[]`, anchored `images[]`) → parallel draft + `kk:image-gen` visuals → optional `kk:taste-unslop`, `kk:content-judge`, `kk:content-safety`, `kk:article-adapt` → freezes standard `4-publish/bundle.json` so existing `kk-publish.yaml` publishes to all configured channels without duplicating transport code.
- **CLI Parity (`kk desk`):** `kk desk capture|list|produce|revise|freeze|publish|export|style|insights` mirrors the Board API for headless/agent automation.

**Trade-offs:**
- *Pros:* Full parity with `dsh-media-desk`'s best creator workflows plus `knowledge-kit`'s unique strengths (real multi-channel publishing, `kk-collect` supply, `content-safety`/`content-judge`/`taste-unslop`, CLI automation); zero `vendors/` coupling; zero blast radius on `IT Content`.
- *Cons:* Largest initial build surface (Board UI + backend API + desk store + authoring workflow/skill + CLI verbs); requires careful phased decomposition across tasks.

**Sources:** `vendors/dsh-media-desk/src/produce.js:215-286`, `vendors/dsh-media-desk/src/ai.js:182-206`, `vendors/dsh-media-desk/src/store.js:39-57`, `apps/cli/src/board/reader.ts:736-799`, `docs/00_ADR.md:1370-1414` (ADR-035), `docs/00_ADR.md:1719` (ADR-042), `docs/00_ADR.md:2025` (ADR-053).

---

### Approach B: Cordis Compatibility Shim Wrapping `vendors/dsh-media-desk`

Run `vendors/dsh-media-desk/src/host.js` and `dist/client.js` inside `knowledge-kit` via a thin adapter that emulates DSH's `ctx.webServer`, `ctx.get('llm')`, `ctx.get('connection')`, and `ctx.slots`.

- **Trade-offs:**
  - *Pros:* Fast path to rendering the exact upstream UI with minimal frontend code.
  - *Cons:* Directly violates KK's no-`vendors/`-runtime-coupling invariant (`docs/05_FEATURES.md:101,103`); introduces a second build/runtime toolchain (Node + esbuild + plain JS) outside Bun + TS + Biome; cannot natively emit `4-publish/bundle.json`, reuse `kk-publish.yaml`, pull from `kk-collect`, or expose a `kk` CLI surface; inherits `state.json` lost-update risks and video-storyboard bloat.

**Sources:** `vendors/dsh-media-desk/package.json:1-60`, `vendors/dsh-media-desk/src/host.js:455-498`, `vendors/dsh-media-desk/scripts/build.mjs:1-33`, `docs/05_FEATURES.md:101,103`.

---

### Approach C: In-Place Upgrade of Existing `kk-itc` Module

Fix the 3 existing `kk-itc` Board bugs (`WORKFLOW = 'kk-itc'`, manifest drift, `readyTargets` stat bug) and incrementally add Kanban, Studio, Style, and Schedule tabs directly inside `apps/board/src/itc/` and `kk-article-generate.yaml`.

- **Trade-offs:**
  - *Pros:* No parallel module registration or later cutover step.
  - *Cons:* Directly violates the operator's explicit requirement ("We should keep `IT Content` as it-is and will replace it after this new module ready"); couples the new creator workbench to legacy `itc-options.json` / `.itc-verdict.json` / `itc-stage.ts` plumbing (`apps/cli/src/commands/content-generate-article.ts`).

**Sources:** `apps/board/src/itc/index.tsx:39,308`, `apps/cli/src/board/manifest.ts:625-712`, `apps/cli/src/commands/content-generate-article.ts:97-98`.

---

## Recommendation

**Adopt Approach A (`kk-desk` — Native KK Article Workbench).**

It is the only option that respects the hard constraint to keep `IT Content` untouched, honors `knowledge-kit`'s architectural boundaries (ADR-035, ADR-042, ADR-053, zero `vendors/` runtime coupling), and actually delivers a **better** article workbench than `vendors/dsh-media-desk` by combining `dsh-media-desk`'s creator UX (idea capture, relatedness clustering, Kanban, split-pane Studio with passage-level chat revision and 3-way merge undo, two-layer style fidelity, edit-ratio learning, schedule calendar, safe local export) with `knowledge-kit`'s unmatched backend (`kk-collect` supply, `taste-unslop`, `content-judge`, `content-safety`, `image-gen`, `article-adapt`, and `kk-publish.yaml` multi-channel publishing).

---

## Design Summary

`kk-desk` is a parallel, self-contained Spur Board module + CLI + workflow stack for end-to-end article creation:

1. **Coexistence & Isolation:** Zero edits to `kk-itc` (`apps/board/src/itc/*`, `apps/cli/src/board/itc.ts`, `kk-article-generate.yaml`, `itc-generating`). Registered as `kk-desk` in `.spur/config.yaml`, `scripts/build-board.ts`, and `apps/cli/src/board/reader.ts` (`/api/desk/*`).
2. **ADR-042 Storage Split:**
   - Mission-critical voice/style cards (`styles.json`) and active learned writing rules (`rules.json`) live under `~/.config/kk/desk/`.
   - Workbench state (items, chat threads, schedules, insights metrics, undo log) lives under `<works_dir>/kk-desk/desk.db` (SQLite with serialized transactions + 3-way merge undo records) and per-article run/asset directories under `<works_dir>/kk-desk/articles/<slug>/`.
3. **Plan-First Authoring & Multimodal Studio:**
   - Capture ideas manually, via SSRF-safe URL harvesting, or by pulling curated candidates from `.works/kk.db` (`kk-collect`).
   - One-click generation produces a structured plan (`title`, `coverText`, shared `facts[]`, `outline[]`, H2-anchored `images[]`) injected with the active two-layer voice card (structured card + `<reference>` excerpts) and active writing rules, then runs drafting + `kk:image-gen` visuals in parallel, followed by optional `kk:taste-unslop`, `kk:content-judge`, and `kk:content-safety`.
   - Split-pane Studio supports direct editing, passage-highlighted surgical `{find, replace}` chat revision, selective single-image regeneration, 3-way merge undo, client-side Canvas 1920×1080 cover text compositing, and SHA-256 tamper-checked local Markdown export.
4. **Immutable Publish Handoff (ADR-053):**
   - Freezing a ready article runs `kk:article-adapt` (and optional `kk:xhs-images`) and writes a standard `4-publish/bundle.json` under `<works_dir>/kk-desk/articles/<slug>/`, then invokes the shared `kk-publish.yaml` workflow for multi-channel draft/live publishing with zero duplicated transport logic.
5. **Closed-Loop Voice Learning:**
   - Tracks `aiArticle` vs. final human-edited `article` edit ratio alongside manual/CSV performance metrics to propose concrete writing rules; approved rules immediately govern subsequent runs and can be exported to a reusable `plugins/kk` voice rule artifact.
6. **Security & Action Plane:**
   - All `/api/desk/*` write/trigger endpoints enforce `board.actions.enabled`, Origin/Host/CSRF checks, whitelisted mutation schemas, SSRF IP/DNS guards on URL harvesting, and `realpath`-jailed media serving.

`needs_design: true` — touches 4 subsystems (`apps/board`, `apps/cli`, `packages/kk-store`/storage, `plugins/kk`), introduces a new Board module, new API surface, new CLI noun (`kk desk`), and a new ADR.

---

## Next Steps

1. Advance `idea-pipeline` through `idea-eval` → `feature-create` (filing deferred follow-ups: `kk-itc` retirement/cutover, optional video storyboard mode, and external account-metrics scraping).
2. Author R-numbered BDD Acceptance Criteria covering all active inventory items (`ac-generate`).
3. Produce formal system design (`system-design`) with an ADR entry in `docs/00_ADR.md` and a satellite spec `docs/design/kk-desk-article-workbench.md`.
4. Decompose into an ordered, ready-by-default task batch (`decompose` → `batch-create-run` → `ready-prepare` → `handoff`).
