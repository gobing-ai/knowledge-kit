---
kind: design
title: Optional Video Storyboard Mode for kk-desk
feature: G862
status: shipped — G862 (tasks 0501–0502)
date: 2026-12-06
adr: ADR-069
---

# Optional Video Storyboard Mode for `kk-desk`

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - planned here but never added at that path: `apps/cli/tests/desk-storyboard.test.ts`.

Additive opt-in storyboard shooting-script extension over `kk-desk` (`G86`), governed by `docs/00_ADR.md` **ADR-069** and `docs/design/kk-desk-article-workbench.md`.

---

## 1. Data & Plan Schema Extensions

- **Additive SQLite columns on `productions` (`desk.db`):**
  - `mode TEXT NOT NULL DEFAULT 'article'` (`'article' | 'script-storyboard'`)
  - `characters TEXT` (consistent English character/setting visual sheet)
  - `shots_json TEXT` (JSON array of `ShotRecord`: `{ no, shot, visual, voice, seconds, prompt, status, src, error }`)
- **PlanSchema (`apps/cli/src/desk/schemas.ts`):**
  - `mode: z.enum(['article', 'script-storyboard']).default('article')`
  - `shotCount: z.number().int().min(0).max(12).default(0)` (defaults to `6` when `mode === 'script-storyboard'`)
  - When `mode === 'script-storyboard'` and `shotCount > 0`, plan validates `characters` (non-empty string) and `shots[]` (length `shotCount`). In default `article` mode, `shots` is omitted/empty and zero storyboard image calls run.

---

## 2. Parallel Rendering, Revision & Export

- **`image-gen` storyboard preset (`desk-storyboard`):** the desk appends the `desk-storyboard` prompt modifier (`format: illustration` + `style: sketch`) to `kk executor run image-gen` — there is no `kk:image-gen` skill; 16:9 widescreen black-and-white pencil line-art storyboard style; each shot prompt prefixes the locked `characters` description before the shot's visual prompt and writes `<works_dir>/kk-desk/articles/<slug>/shot-<NN>.png`.
- **CLI parity:** `kk desk produce <id-or-slug> --mode script-storyboard --shots <0..12> [--json]`.
- **Selective revision & 3-way undo:**
  - `POST /api/desk/revise` accepts `{ quote: { kind: 'shot', index } }` and supports `shotPrompts?: [{ index, prompt, visual?, voice? }]` in the revision payload, recording a 3-way-undoable snapshot on `shots_json` and regenerating only modified shots.
  - `POST /api/desk/produce/regen` accepts `{ target: 'shot', index }` to re-render a single shot frame without touching other shots or the article.
- **Tamper-checked export (`apps/cli/src/desk/export.ts`):**
  - When `shots.length > 0`, writes `storyboard.md` (Markdown table with columns `#`, `Shot`, `Visual`, `Voice`, `Seconds`, `Frame` linking `![Shot 0N](shot-0N.png)`) and copies `shot-0N.*`, recording SHA-256 digests in `saved_hashes_json` and backing up any externally edited `storyboard.md` before overwriting.

---

## 3. Studio UI (`apps/board/src/desk/`)

- **Mode & shot-count control:** Compact selector in Studio controls (`Article` default vs `Script + Storyboard`, shot count `0–12`).
- **Storyboard bento tile:** Visible when `production.shots?.length > 0`; renders numbered 16:9 shot cards with shot size badge, visual/voice summary, duration, and loading/error/image states.
- **Lightbox integration:** Extends Studio's Lightbox viewer to cycle through storyboard shots with `"Revise shot"` (attaches shot context to Studio chat) and `"Regenerate"` buttons.

---

## 4. Verification

- `apps/cli/tests/desk-storyboard.test.ts`: default `article` mode zero-shot regression check, `script-storyboard` plan + `characters` injection, selective shot regen, 3-way undo on shot prompt edits, `storyboard.md` export + SHA-256 backup.
- Extend `apps/board/tests/desk-e2e.test.ts` fixture with a `script-storyboard` item verifying Studio Storyboard tile, lightbox per-shot regen, and `storyboard.md` export.
