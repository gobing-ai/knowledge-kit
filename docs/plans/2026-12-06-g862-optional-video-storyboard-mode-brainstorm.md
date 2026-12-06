---
kind: plan
title: G862 — Optional Video Storyboard Mode for kk-desk — Brainstorm
status: draft
tags: [brainstorm, kk-desk, storyboard, G862]
needs_design: true
run_id: add57606-e237-413f-bd0f-777228059a95
created_at: 2026-12-06
---

# G862 — Optional Video Storyboard Mode for `kk-desk` — Brainstorm

## Overview

`G862` adds an opt-in shooting-script & visual storyboard mode (`mode: 'script-storyboard'`) to `kk-desk` (`G86`), adapting the strongest visual-planning capability from `vendors/dsh-media-desk` (`shots[]` + consistent `characters` sheet + 16:9 black-and-white pencil line-art storyboard frames) natively onto `kk:image-gen`, `desk.db`, Studio, and `kk desk` CLI — while keeping default `article` mode completely unchanged and leaving video rendering to `D9` / `G42`.

## Approaches

### Approach A (Recommended): Additive Opt-In `script-storyboard` Mode on `kk-desk` Plan/Studio/Export
- Extend `PlanSchema` and `productions` (`mode: 'article' | 'script-storyboard'`, `shotCount: 0..12`, `characters?: string`, `shots_json`) with default `mode: 'article'` and `shotCount: 0` so existing article runs are untouched.
- Render each shot via `kk:image-gen` using a dedicated line-art storyboard preset (`desk-storyboard`, 16:9 widescreen black-and-white pencil line-art) injecting the locked `characters` description into every shot prompt to preserve visual continuity.
- Add Studio Storyboard bento tile, lightbox per-shot `"Revise shot"` chat action + selective single-shot regeneration (`/api/desk/produce/regen` with `{ target: 'shot', index }`), and `storyboard.md` table output (with embedded `shot-0N.png`) inside SHA-256 tamper-checked local export.
- *Pros:* Zero regression to default article workflow; reuses `kk:image-gen`, 3-way merge undo, and SHA-256 export; clean separation from Remotion video rendering (`D9`/`G42`).
- *Cons:* Adds one new `image-gen` style preset and an additive Studio tile.

**Sources:** `vendors/dsh-media-desk/src/produce.js:215-286`, `vendors/dsh-media-desk/src/images.js:381-395`, `vendors/dsh-media-desk/src/export.js:54-123`, `docs/design/kk-desk-article-workbench.md`.

### Approach B: Separate Video-Desk Board Module
Build a standalone Board module for video scripts/storyboards separate from `kk-desk`.
- *Pros:* Total isolation.
- *Cons:* Duplicates Ideas, Pipeline, Voice, Schedule, Studio chat, and export across two modules.

### Approach C: Always Generate Storyboards on Every Article
Include 6 storyboard frames in every `kk-desk` article production by default.
- *Pros:* No mode toggle.
- *Cons:* Wastes 6× paid image-gen calls on text-only articles and clutters article Studio UX.

## Recommendation
**Adopt Approach A.** An additive opt-in `mode: 'script-storyboard'` keeps `article` mode lean and fast while unlocking consistent character storyboards, per-shot revision, and `storyboard.md` export when requested.

## Design Summary
`G862` extends `kk-desk` (`G86`) additively with zero impact on default `article` mode:
1. **Backend & CLI:** Add `mode: 'article' | 'script-storyboard'` and `shotCount` (`0..12`, default `0` in `article`, `6` in `script-storyboard`) to `PlanSchema`, `productions` (`mode`, `characters`, `shots_json`), `kk desk produce --mode script-storyboard --shots <n>`, `kk:image-gen` storyboard preset (`desk-storyboard`), selective shot regeneration (`POST /api/desk/produce/regen` `{ target: 'shot', index }`), surgical chat `shotPrompts[]` revision with 3-way undo, and `storyboard.md` + `shot-0N.*` in SHA-256 tamper-checked local export.
2. **Studio UI:** Add mode/shot-count toggle in Studio controls, Storyboard bento grid (shot number, shot size, visual, voice-over, seconds, rendered frame), and Lightbox per-shot `"Revise"` / `"Regenerate"` controls, covered by repeatable E2E fixture assertions.

`needs_design: true` — extends `desk.db` schema, `PlanSchema`, `kk:image-gen` preset contract, `/api/desk/*` revision/regen payloads, and Studio UI.
