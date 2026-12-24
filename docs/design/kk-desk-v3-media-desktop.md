---
kind: design
title: Media Desk v3 — Multi-Format Desktop, Run Trace Inspector & Bot Feedback Loop
feature: G87
status: proposed (design satellite for G87)
date: 2026-12-17
adr: ADR-069
---

# Media Desk v3 — Multi-Format Desktop, Run Trace Inspector & Bot Feedback Loop (`G87`)

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/board/src/daily-voice/detail-view.ts`.

Evolution of `kk-desk` (`G86` / `G864`–`G869`) from a stitched v2 workbench into a cohesive, workflow-bound daily multi-media desktop anchored to the approved Google Stitch + daisyUI v5 static HTML prototypes in `docs/design/prototypes/kk-desk/`. Binding decisions live in `docs/00_ADR.md` **ADR-069 (Amendment 2026-12-17)**.

---

## 1. Visual Prototype Baseline & Styling Contract

All six target surfaces are frozen as standalone, interactive daisyUI v5 + Tailwind v4 prototypes under `docs/design/prototypes/kk-desk/` (generated via Google Stitch MCP project `5556646833896833878`, Design System `assets/853b161e4021459cb360259032cdebbf`):

| Prototype File | Target Board Surface | Owning Module File(s) |
| --- | --- | --- |
| `index.html` | Hub & Multi-Format Pipeline + 4-card Needs Attention strip | `apps/board/src/desk/index.tsx`, `hub-panel.tsx`, `content-panel.tsx` |
| `studio-editorial.html` | Editorial & Visual Studio (`article` 3-col + `image`/XHS 4-branch) | `studio-panel.tsx`, `studio-article.tsx`, `studio-image.tsx` |
| `studio-av.html` | A/V Production Studio (`song`, `podcast`, `storyboard`, `video`) | `studio-av.tsx`, `studio-storyboard.tsx`, `studio-media.tsx` |
| `publish-center.html` | Consolidated Publish Center (Freeze Gate, Tiered Matrix, Receipts) | `publish-center.tsx`, `publish-drawer-view.ts` |
| `ops-schedule-insights-brand.html` | Full-Width Editorial Schedule + Insights + Bot Collectors + Brand/Presets | `schedule-panel.tsx`, `insights-panel.tsx`, `collectors-panel.tsx`, `styles-panel.tsx` |
| `run-inspector.html` | Run Trace & Intermediate Artifact Inspector (Generation / Publish / Bot Fetch) | `run-inspector-panel.tsx`, `run-inspector-view.ts` |

**Host invariants preserved:**
- Render inside `@gobing-ai/spur/board/ui` (`ModuleShell`, `ModuleHeader`, `ModuleTabs`, `Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`, `EmptyState`, `Loading`).
- Consume host daisyUI v5 classes and scoped `.kk-board.kk-board-desk` layout rules over `--color-spur-*` tokens only (light/dark parity, zero hardcoded hex palette leaks, zero horizontal overflow in `ModuleShell`).
- Preserve existing `apps/board/tests/installed-board.test.ts` selectors (`.kk-desk-column .kk-desk-card`, streak badge text, `0 capture day(s)`).
- `createDeskClient` remains the **sole** HTTP boundary (`boardBasePath`, `X-KK-Action: 1`, 403 `desk.action.disabled` lock banner, zero direct `fetch`).

---

## 2. Architectural Decisions & Tradeoffs

### 2.1 Run Trace & Intermediate Artifact Inspector (`GET /api/desk/runs` & `GET /api/desk/runs/:runId/artifacts`)
- **Options weighed:**
  1. *Inline raw JSON drawers inside Studio/Publish cards:* clutters daily authoring and cannot inspect cross-item Bot Fetch runs.
  2. *Direct file-path download route (`/api/desk/raw?path=...`):* unacceptable arbitrary-file-read attack surface.
  3. **Chosen — Dedicated `Run Inspector` tab + bounded, allowlisted run projection:** index runs across `desk_productions` (`workflow_run_id`), Spur run records (`.spur/memory/runs/` / `run-index`), and `<works_dir>/kk-desk/readback-runs/` under three categories (`generation`, `publish`, `fetch`). Serve per-run node waterfalls (`step-timing.json` + Spur state) and intermediate files strictly via `(runId, relativeArtifactPath)` validated against a `realpath` jail inside the run's resolved `work_dir`, an allowlist of text/JSON/log extensions (`.json`, `.md`, `.yaml`, `.yml`, `.txt`, `.log`, `.vtt`), and a 256 KB per-file truncation cap. Missing files report explicit `availability: 'missing'` (matching `apps/board/src/daily-voice/detail-view.ts`).
- **Recovery triggers:** Expose safe, explicit actions only — `POST /api/desk/runs/:runId/retry` (Publish `effect: none` only), `POST /api/desk/runs/:runId/continue` (paused HITL gates), and read-only `Copy Repro CLI`. Never auto-resend an `effect: unknown` or `applied` live target.

### 2.2 First-Party `kk bot` Platform Feedback Collectors (`~/.config/kk/desk/readback.json`)
- **Options weighed:**
  1. *Hardcoded site-specific scrapers in `apps/cli/src/desk/`:* brittle against platform DOM changes and violates ADR-069's separation of site plans from core code.
  2. *Manual CSV upload only:* high friction, breaks the daily Generate → Publish → Feedback → Next Idea loop.
  3. **Chosen — Declarative Batch Readback Workflow + Collector UI over existing `botReadbackImporter`:**
     - Extend `apps/cli/src/desk/importers/index.ts` and `apps/cli/src/desk/config.ts` (`readback.json`) with:
       - `GET /api/desk/readback` (read-only projection merging `readback.json`, `desk_accounts`, and `listBots()` readiness) and guarded `POST /api/desk/readback` (validated Zod update + `probeOnly` Test Probe mode).
       - Batch sync runner (`kk desk insights sync --all` + `POST /api/desk/insights/sync`) invoking `botReadbackImporter` argv-only (`kk bot plan` / `kk bot exec`) per ready account, writing bounded intermediate fetch artifacts under `<works_dir>/kk-desk/readback-runs/<runId>/` (`readback-config.json`, `<platform>-plan-stdout.json`, `desk-metrics-delta.json`, `step-timing.json`) so failed bot fetches appear directly in **Run Inspector**.
       - Optional qualitative `comments[]` field on `ImportedPostSchema` (`author`, `text`, `likes`, `postedAt`) persisted on `desk_account_posts` (`comments_json TEXT NOT NULL DEFAULT '[]'` via additive migration) and surfaced in **Captured Audience Feedback** with one-click `→ New Idea` (`item.create`) and `→ Learn Rule` (`rule.upsert`).

### 2.3 Format-Adaptive Studio, `answerText` HITL & Storyboard→Video Bridge
- **Editorial Studio (`article` + `image`):**
  - Replace `.kk-desk-studio-body`'s unused `1.6fr 1fr` grid with explicit format layouts: 3-column `StudioArticle` (280px Outline/Refs/Voice/Revision Chat + Undo rail | fluid Editor/Split/Preview + locale tabs | 340px Quality & Safety 3-judge inspector + 16:9 Cover Compositor + H2 Figures with `/api/desk/upload` & `/api/desk/produce/regen`) and 2-column `StudioImage` exposing all four `imageJob.kind` branches (`cover | illustration | cards | free`), format/style presets, visual brief editor, and lightbox gallery/XHS card strip.
  - Wire a real **Plan & Produce** button (`/api/desk/produce` with selected `styleId`) in Article Studio and persist/display `desk_chat_messages` + `quality` production verdict payloads (`verdicts[]` with `skill`, `verdict`, `findings[]`).
- **A/V Studio (`song`, `podcast`, `storyboard`, `video`):**
  - Remove the article-only left revision rail for non-article formats and remove the duplicate `<ExternalJobsPanel />` from `StudioMedia` (keeping one unified mount in the top Hub / shared strip).
  - Upgrade `StudioMedia` / `StudioAv` to render live state-machine steppers, pre-launch parameter forms forwarded via `POST /api/desk/generate` (`params` validated per workflow), and contextual HITL decision cards submitting `answerText` (`"01" | "02"` for `kk-music` take selection alongside A/B audio players & `checks.json`, `"a" | "b" | "c"` or revision prose for `kk-solo-podcast`).
  - Upgrade `StudioStoryboard` to keep Logline & Locked Character Sheet editable beside the uncapped shot grid, render Shot Lightbox as a proper accessible modal dialog, and add `POST /api/desk/storyboard/promote-video` generating a schema-valid `brief.yaml` in `<works_dir>/kk-video-generate/<slug>/brief.yaml` and persisting `brief_path` so `launchDeskGeneration` launches `kk-video-generate` cleanly instead of failing with `brief_required`.

### 2.4 Consolidated Publish Center & Full-Width Editorial Schedule
- **Publish Center:** Promote `PublishCenter` to top-level tab `publish` (`#tab=publish&item=<id>`), remove the conflicting top-bar `Publish (draft)` button in `StudioPanel`, display the `4-publish/bundle.json` Freeze Gate card (SHA-256 digest, safety status, locale variants, Re-freeze & Export), filter channels strictly by the selected publish preset (`itc-main`, `desk-article`, `desk-image`, `desk-podcast`, `desk-music`, `desk-video`), group targets into Tier 0 vs Tier 1–2 with live bot readiness & `Refresh bot`, enforce Live-mode ready-gating, and display `kk-publish` DAG progress + per-channel delivery receipts (`url`, `status`, `effect`, `Retry Failed (effect: none)`).
- **Full-Width Editorial Schedule:** Give the 7-column calendar 100% desktop width (`5-week` full month grid + `Month | Week Focus` toggle + format filter chips + multi-line readable event cards), moving `Up Next` and `Unscheduled Ready` into a 2-column horizontal dock directly beneath with HTML5 drag-and-drop and click-to-slot banner feedback.

---

## 3. API & Storage Additions (Additive, Backward-Compatible)

| Surface | Method & Path | Guard | Responsibility |
| --- | --- | --- | --- |
| Run List | `GET /api/desk/runs` | Same-origin (read-only) | Unified list of Generation, Publish, and Bot Fetch runs (`id`, `category`, `workflow`, `status`, `failedNode`, `durationMs`, `itemId`, `workDir`) |
| Run Artifacts | `GET /api/desk/runs/:runId/artifacts` | Same-origin + `realpath` jail + ext allowlist + 256 KB cap | Node waterfall (`step-timing.json` + Spur state), artifact availability tree (`available \| missing`), file content, logs, diff, diagnostics |
| Safe Retry | `POST /api/desk/runs/:runId/retry` | `allowActions` + `X-KK-Action: 1` | Dispatches bounded retry (`kk-publish` `effect: none` rows only, or re-run bot fetch) |
| Readback Config | `GET /api/desk/readback`, `POST /api/desk/readback` | Read-only GET; guarded POST | Reads/updates `~/.config/kk/desk/readback.json` + `probeOnly` live bot/plan validation |
| Batch Sync | `POST /api/desk/insights/sync` | `allowActions` + `X-KK-Action: 1` | Runs `botReadbackImporter` across one or all ready accounts, records fetch artifacts in `<works_dir>/kk-desk/readback-runs/<runId>/`, returns summary + `runId` |
| Video Handoff | `POST /api/desk/storyboard/promote-video` | `allowActions` + `X-KK-Action: 1` | Materializes schema-valid `brief.yaml` from storyboard shots/characters for `kk-video-generate` |
| Generate Params | `POST /api/desk/generate` (extended) | `allowActions` + `X-KK-Action: 1` | Accepts optional validated per-format `params` (`format`, `theme`, `directions`, `deliveryProfile`, `voiceProfile`, `language`, `targetDurationMin`, `briefFile`, `runtime`) |
| Store Column | `desk_account_posts.comments_json` | Additive SQLite migration | Stores captured qualitative reader comments (`[{author, text, likes, postedAt}]`, default `'[]'`) |

---

## 4. Module Decomposition & Coverage Strategy

To maintain Bun's `>= 90%` per-file line and function coverage gate without monoliths:
- Pure view-model projections live in `view.ts`, `publish-drawer-view.ts`, `run-inspector-view.ts`, and `schedule-view.ts` (100% unit-testable without DOM).
- Each top-level tab and Studio format stays in its own focused panel (`index.tsx`, `hub-panel.tsx`, `content-panel.tsx`, `studio-panel.tsx`, `studio-article.tsx`, `studio-image.tsx`, `studio-av.tsx`, `studio-storyboard.tsx`, `publish-center.tsx`, `schedule-panel.tsx`, `insights-panel.tsx`, `collectors-panel.tsx`, `styles-panel.tsx`, `run-inspector-panel.tsx`).
- Every backend seam (`apps/cli/src/desk/run-inspector.ts`, `readback-sync.ts`, `video-handoff.ts`) takes injectable `FileSystem` / `ProcessRunner` / `WorkflowLauncher` dependencies so tests run fast, offline, and hermetically.

---

## 5. Verification Strategy

1. **Backend & CLI tests:** Path-traversal refusal & 256 KB truncation tests on `GET /api/desk/runs/:runId/artifacts`; `botReadbackImporter` batch sync + comment dedupe + `readback.json` probe tests; `promote-video` `brief.yaml` generation + `launchDeskGeneration` tests; `answerText` HITL & format-param validation tests; 403 action-plane lock tests on every new POST route.
2. **Board view-model & E2E tests:** Pure view-model coverage (`>= 90%` per file), `bun scripts/build-board.ts` + `scripts/tests/board-package.test.ts` (zero `vendors/` refs, externalized `@gobing-ai/spur/board/ui`), `apps/board/tests/installed-board.test.ts` (all 6 tabs, light/dark themes, zero horizontal overflow).
3. **Documentation & final gate:** Update `docs/04_DESIGN.md` in the same commit as API/CLI surface changes (T3) and pass full `bun run gate`.
