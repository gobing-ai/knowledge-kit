---
kind: design
title: Cutover and Retirement of Legacy IT Content (kk-itc) Module
feature: G861
status: accepted
date: 2026-12-06
adr: ADR-069
---

# Cutover and Retirement of Legacy IT Content (`kk-itc`) Module

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `7c4b91c67`: `apps/cli/src/board/itc.ts`.
> - planned here but never added at that path: `apps/cli/tests/desk-migrate-itc.test.ts`.

Post-readiness cutover plan for replacing legacy `IT Content` (`kk-itc`) with `kk-desk` ("Media Desk", `G86`). Grounded in `docs/00_ADR.md` **ADR-069** and `docs/design/kk-desk-article-workbench.md`.

---

## 1. Readiness Gate

Cutover execution is gated on `G86` completion:
1. All five `G86` tasks (`0494`, `0495`, `0496`, `0497`, `0498`) must be in status `done`.
2. `.spur/run/e2e/G86-desk-e2e.json` must exist and report `status: "PASS"` (all assertions green).
3. Any missing or non-PASS readiness signal aborts cutover with exit code 1 and an actionable message naming the missing gate.

---

## 2. Non-Destructive Legacy Importer (`kk desk migrate-itc`)

- **CLI surface (`apps/cli/src/commands/desk.ts` + `apps/cli/src/desk/migrate-itc.ts`):**
  `kk desk migrate-itc [--apply] [--works-dir <path>] [--json]`
  - **Dry-run by default:** prints `{ dryRun: true, discovered, importable, skipped, errors }` without opening write transactions on `desk.db` or copying files.
  - **Discovery:** scans `<works_dir>/kk-article-generate/<slug>/` (and optionally `<works_dir>/kk-itc/<slug>/` if present).
  - **Mapping per slug:**
    - `request.json` → `title`, `tags`, `locale`, `source: 'migrate-itc'`
    - `3-draft-draft-article.md` → `productions.article` + `ai_article` (status `'draft'`, or `'ready'` if `4-publish/bundle.json` exists, or `'published'` if `4-publish/receipts/*.json` has a successful receipt)
    - `4-illustrations/*` → copied read-only into `<works_dir>/kk-desk/articles/<slug>/`
    - `4-publish/bundle.json` & `4-publish/receipts/*.json` → referenced/copied into `<works_dir>/kk-desk/articles/<slug>/4-publish/`
  - **Idempotency & Non-Destruction:** keyed by `items.slug` (`ON CONFLICT(slug) DO NOTHING` / skip reporting). Re-running `--apply` skips already-imported slugs with `skipped > 0, imported: 0`. Source directories under `<works_dir>/kk-article-generate/` are never modified or deleted.

---

## 3. Retirement Surface

Once migrated and verified:
- **Remove Board UI:** delete `apps/board/src/itc/` and `.kk-board-itc` dead CSS rules (if any).
- **Remove Backend Projection:** delete `apps/cli/src/board/itc.ts`, remove `ITC_ARTIFACTS` and `kk-itc` / `kk-article-generate` board manifest branch from `apps/cli/src/board/manifest.ts`, remove `itc` projection wiring from `apps/cli/src/board/reader.ts` and `apps/board/src/contracts.ts`.
- **Update Registration & Build:** remove `itc` from `BOARD_ENTRIES` in `scripts/build-board.ts` and remove `kk-itc` from `bootstrap.modules[]` in `.spur/config.yaml`.
- **Retain Shared Infrastructure:** keep `plugins/kk/workflows/kk-publish.yaml`, `plugins/kk/skills/{article-adapt,content-judge,content-safety,taste-unslop,image-authoring,xhs-images,publish}/`, and all `kind: publish` plugins completely intact.

---

## 4. Verification & Docs Sync

- `apps/cli/tests/desk-migrate-itc.test.ts`: dry-run preview, `--apply` import, second-run idempotency, source-directory SHA-256 byte-identity proof, readiness gate refusal on missing/failed `G86-desk-e2e.json`.
- Update `scripts/tests/board-package.test.ts` and `apps/board/tests/installed-board.test.ts` for the 4 post-cutover Board modules (`collect`, `daily-voice`, `desk`, `wiki`).
- Same-commit doc sync (T3/T4): amend `docs/00_ADR.md` (ADR-069 status/cutover note), `docs/04_DESIGN.md` (Board module table + `kk desk migrate-itc`), and `docs/05_FEATURES.md`.
- Run `bun scripts/build-board.ts` and full `bun run gate`.
