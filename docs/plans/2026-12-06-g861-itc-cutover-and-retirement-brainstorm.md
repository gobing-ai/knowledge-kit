---
kind: plan
title: G861 — Cutover and Retirement of Legacy IT Content (kk-itc) Module — Brainstorm
status: draft
tags: [brainstorm, kk-desk, kk-itc, cutover, G861]
needs_design: true
run_id: 0d594e16-e9a6-4f8b-ada7-07dcda6b8837
created_at: 2026-12-06
---

# G861 — Cutover and Retirement of Legacy IT Content (`kk-itc`) — Brainstorm

## Overview

Feature `G861` is the post-readiness cutover that replaces the legacy `IT Content` (`kk-itc`) Spur Board module with `kk-desk` ("Media Desk", built in `G86` tasks `0494`–`0498`), imports existing article workspaces non-destructively into `kk-desk`, and retires the obsolete `kk-itc` Board UI and backend projection while keeping shared `kk-publish.yaml`, skills, and historical disk directories intact.

## Approaches

### Approach A (Recommended): Gated Two-Phase Cutover (Readiness Gate + Non-Destructive `kk desk migrate-itc` + Board/Projection Retirement)
1. **Readiness Gate & Non-Destructive Importer (`kk desk migrate-itc [--dry-run] [--apply] [--json]`):**
   - Verifies `G86` completion (`0494`–`0498` `done` and `.spur/run/e2e/G86-desk-e2e.json` PASS) before allowing cutover.
   - Scans `<works_dir>/kk-article-generate/<slug>/` (and optional legacy `<works_dir>/kk-itc/<slug>/`) and imports titles, briefs, `3-draft-draft-article.md`, cover/illustrations, `4-publish/bundle.json`, and `4-publish/receipts/*.json` into `<works_dir>/kk-desk/desk.db` + `articles/<slug>/` idempotently (dry-run by default; `--apply` writes; never deletes original directories on disk).
2. **Board Module & Projection Retirement:**
   - Removes `kk-itc` from `.spur/config.yaml` (`bootstrap.modules[]`), `scripts/build-board.ts` (`BOARD_ENTRIES`), `apps/cli/src/board/reader.ts`, and `apps/cli/src/board/manifest.ts` (`ITC_ARTIFACTS`), and removes `apps/board/src/itc/` and `apps/cli/src/board/itc.ts`.
   - Preserves shared `kk-publish.yaml`, `kk:article-adapt`, `kk:content-judge`, `kk:content-safety`, `kk:taste-unslop`, `kk:image-gen`, and `kk article` CLI compatibility.
   - Updates `scripts/tests/board-package.test.ts`, `apps/board/tests/installed-board.test.ts`, `docs/00_ADR.md` (ADR-069 cutover note), `docs/04_DESIGN.md`, and `docs/05_FEATURES.md`.

- *Pros:* Reversible (original disk workspaces untouched), idempotent dry-run migration, zero breakage of `kk-publish.yaml` or shared skills, clean removal of dead `kk-itc` Board code.
- *Cons:* Requires `G86` (`0494`–`0498`) to be completely shipped and verified first.

**Sources:** `docs/00_ADR.md:2335-2345` (ADR-069), `apps/board/src/itc/index.tsx:39`, `apps/cli/src/board/itc.ts:1`, `scripts/build-board.ts:39-68`, `.spur/config.yaml:21-57`.

### Approach B: Hard Delete of `kk-itc` Without Data Migration
Remove `kk-itc` from Board config and delete `apps/board/src/itc/` without importing existing `kk-article-generate` drafts into `kk-desk`.
- *Pros:* Less code.
- *Cons:* Strands in-progress articles under `<works_dir>/kk-article-generate/` outside `kk-desk`'s Kanban/Studio view, forcing manual copy-paste.

### Approach C: Keep `kk-itc` Permanently Alongside `kk-desk` as a Hidden Tab
Leave `apps/board/src/itc/` and `apps/cli/src/board/itc.ts` in the codebase and only comment out `.spur/config.yaml`.
- *Pros:* Zero code deletion.
- *Cons:* Retains known-broken dead code (`WORKFLOW = 'kk-itc'`, manifest drift, `readyTargets` mismatch) and maintenance/build overhead indefinitely.

## Recommendation
**Adopt Approach A.** Dry-run-by-default `kk desk migrate-itc` plus clean retirement of the `kk-itc` Board UI and backend projection delivers a safe, reversible cutover once `G86` is proven.

## Design Summary
`G861` delivers a two-part gated cutover after `G86` (`0494`–`0498`) is done:
1. `kk desk migrate-itc [--dry-run | --apply] [--works-dir <path>] [--json]` — idempotent, non-destructive importer mapping `<works_dir>/kk-article-generate/<slug>/` artifacts (`request.json`, `3-draft-draft-article.md`, `4-illustrations/`, `4-publish/bundle.json`, `4-publish/receipts/*.json`) into `kk-desk` (`desk.db` + `articles/<slug>/`), keyed by `slug` so reruns skip already-imported items without duplicating rows or touching source directories.
2. Clean retirement of legacy `kk-itc` Board UI (`apps/board/src/itc/`), backend projection (`apps/cli/src/board/itc.ts`, `ITC_ARTIFACTS` in `manifest.ts`, `kk-itc` entry in `scripts/build-board.ts` and `.spur/config.yaml`), updating Board package/installed tests and `docs/00_ADR.md` (ADR-069 cutover amendment) + `docs/04_DESIGN.md` + `docs/05_FEATURES.md`, while preserving `kk-publish.yaml` and all shared skills.

`needs_design: true` — touches CLI migration contract, Board module registry/build, backend manifest/router removal, and ADR-069 cutover amendment.
