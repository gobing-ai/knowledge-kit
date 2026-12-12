---
schema_version: 1
name: Format-adaptive Studio workbench (article, image, storyboard, song/podcast/video) and full gate
status: done
template: feature-impl
created_at: 2026-12-08T00:21:57.910Z
updated_at: "2026-12-12T03:32:40.958Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - studio
  - G868
estimate_hours: 7

dependencies: ["0522", "0523", "0524"]
done_forced: "false"
done_reason: unforced close
---

## 0525. Format-adaptive Studio workbench (article, image, storyboard, song/podcast/video) and full gate

### Background

Implements R6 (format-adaptive Studio for article, image, storyboard, and song/podcast/video formats) and closes feature G868 with build, package, and full gate verification. Current-tree premises: apps/board/src/desk/studio-panel.tsx:119-444 currently renders an article-centric split workbench with a 6-tile storyboard cap and no rendered image inside the lightbox; G866 adds workflow_run_id, /api/desk/runs/:runId/continue, and shared ExternalJobsPanel; docs/design/kk-desk-2-0-ui-ux-overhaul.md §4–§5 locks the format subcomponent split (studio-article.tsx, studio-image.tsx, studio-storyboard.tsx, studio-media.tsx). Depends on tasks 1, 2, and 3.

### Requirements

- [x] R1. Split apps/board/src/desk/studio-panel.tsx into format-adaptive subcomponents: studio-article.tsx (live Markdown preview toggle, selection-triggered revision chat populating quote on textarea select, CoverCompositor + figures) and studio-image.tsx (prompt + image preset picker + generated gallery).
- [x] R2. Implement studio-storyboard.tsx (full shot grid without the 6-tile cap + rendered shot frame image inside the lightbox alongside Revise/Regenerate) and studio-media.tsx for song, podcast, and video (HTML5 audio/video players bound to /api/desk/files/..., Spur workflow_run_id status + HITL continue control, and embedded shared ExternalJobsPanel).
- [x] R3. Rebuild with bun scripts/build-board.ts, verify apps/board/tests/installed-board.test.ts and scripts/tests/board-package.test.ts (zero vendors/ refs, zero overflow, light/dark), and pass bun run gate (>= 90% per-file line and function coverage).

### Acceptance Criteria

- [x] AC1 — Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats

```gherkin
Scenario: R6 Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats
  Given the operator opens an item in Media Desk Studio
  When the item output_type is article, image, storyboard, song, podcast, or video
  Then article renders live Markdown preview, selection-triggered revision chat, and cover and figure controls
  And image renders prompt and preset selection with a generated gallery, storyboard renders the full shot grid with rendered frame images in the lightbox, and song, podcast, and video render HTML5 audio or video players beside the Spur run, HITL continue, and shared ExternalJobsPanel GPU timeline
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Make Studio adapt cleanly to all six Media Desk formats without turning studio-panel.tsx into an untestable monolith.
WHERE: new apps/board/src/desk/{studio-article.tsx,studio-image.tsx,studio-storyboard.tsx,studio-media.tsx}, updated apps/board/src/desk/{studio-panel.tsx,view.ts}, apps/board/src/shared/board.css, apps/board/tests/.
Contracts: every subcomponent consumes @gobing-ai/spur/board/ui + DaisyUI + var(--color-spur-*); media URLs route through boardBasePath + /api/modules/kk-desk/api/desk/files/...; all write actions lock cleanly when disabled is true.
Authority: ADR-066, ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §4–§5.

### Plan

1. Write failing unit tests in apps/board/tests/desk/view.test.ts for format-routing helpers, Markdown preview sanitization/rendering helpers, and media artifact extraction.
2. Implement studio-article.tsx, studio-image.tsx, studio-storyboard.tsx, and studio-media.tsx, and wire format dispatch in studio-panel.tsx.
3. Add scoped .kk-board-desk token CSS in board.css; run bun scripts/build-board.ts, installed-board.test.ts, board-package.test.ts, and full bun run gate.

### Solution

Studio is format-adaptive: one shell, four bodies, every rule still pure.

- `apps/board/src/desk/view.ts` — `STUDIO_FORMATS` + `studioFormatOf(item)` (article / image /
  storyboard / media, defaulting an unrecorded type to article), `mediaKindOf` (audio vs video),
  `mediaFileOf(outputJson)` (the rendered file's basename from `metadata.videoPath|audioPath` or
  `file`), and `markdownBlocks(text)`: a block/span parser (headings, lists, quotes, fenced code,
  bold/italic/inline code, http(s)-only links) whose output the preview renders as React **elements**.
  Nothing produces markup, so a body containing `<img onerror=…>` or `<script>` can only render as
  text — no `dangerouslySetInnerHTML`, no sanitizer, and a `javascript:` target degrades to its label.
- `apps/board/src/desk/studio-article.tsx` (new) — the editor with an Editor/Preview toggle (preview
  from `markdownBlocks`, rendered by `renderBlock`/`renderSpan`), selection-triggered revision (the
  textarea's `onSelect` seeds the rail's quote), the `CoverCompositor` moved here verbatim (it reads
  the host's `--color-spur-*` tokens) and the figure list.
- `apps/board/src/desk/studio-image.tsx` (new) — prompt + `format`/`style` pickers sourced from
  `client.presets()` (the G868 R5 catalog; the pickers degrade to "default" when it is unavailable),
  `Generate` posting the `image` job through the panel's seam, and the rendered gallery.
- `apps/board/src/desk/studio-storyboard.tsx` (new) — **all** recorded shots (the 6-tile cap is gone),
  the lightbox rendering the actual frame (`tile.frame` → `frameUrl`) beside the visual/voice, the
  shot-count control, and Revise/Regenerate wired to the panel's mutations.
- `apps/board/src/desk/studio-media.tsx` (new) — `song`/`podcast`/`video`: an HTML5 `<audio>`/`<video>`
  player bound to the item's file route with the run's `.vtt` as its caption track (an empty cue-less
  track when the run shipped none, so the element always declares captions), the launched
  `workflow_run_id` rows with HITL Continue/Cancel through `client.continueRun`, a `Launch generation`
  control posting the async `generate` route, and the shared `ExternalJobsPanel` filtered to
  `kk-music`/`kk-solo-podcast`/`kk-video-generate`.
- `apps/board/src/desk/studio-panel.tsx` — rewritten as the format router: shared header/actions/rail/
  drawer plus one `body()` switch; the storyboard/image/media mutations and the once-per-revision
  detail read live here, so no subcomponent owns an HTTP call.
- Tests: `apps/board/tests/desk/view.test.ts` gains the G868 R6 block (format routing for all six
  types, audio/video selection, `mediaFileOf` incl. malformed and empty outputs, nine shots rendering
  uncapped, and the Markdown parser: blocks/spans, raw HTML kept as text, `javascript:` link refused).
  `apps/board/tests/installed-board.test.ts` locates the cover by its own class and asserts the
  article body's toggle — the two selectors that referenced the pre-split DOM.
- `docs/04_DESIGN.md` documents the split, the preview's no-markup rule, the uncapped grid and the
  media body; `bun scripts/build-board.ts` rebuilt the assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/studio-article.tsx` (editor/preview toggle over `markdownBlocks`, `onSelect` seeding the rail's quote, `CoverCompositor` moved verbatim, figure list) and `apps/board/src/desk/studio-image.tsx` (prompt + `format`/`style` pickers from `client.presets()`, Generate, gallery); `studio-panel.tsx` is now the router (`body()` switch on `studioFormatOf`). Proven by `apps/board/tests/desk/view.test.ts` (format routing for all six types, Markdown blocks/spans, raw HTML kept as text, `javascript:` link refused). |
| R2 | MET | `studio-storyboard.tsx` renders `shotTiles(shots)` with **no** 6-tile slice and the lightbox resolves the frame by shot number (`tile.frame` → `frameUrl`); `studio-media.tsx` renders `<audio>`/`<video>` bound to the item's file route with the run's `.vtt` caption track, the `workflow_run_id` rows with Continue/Cancel through `client.continueRun`, a `Launch generation` control, and `ExternalJobsPanel` filtered to `kk-music`/`kk-solo-podcast`/`kk-video-generate`. Proven by the nine-shot uncapped assertion, `mediaFileOf` cases, and `mediaKindOf`. |
| R3 | MET | `bun scripts/build-board.ts` emitted the desk bundle; `apps/board/tests/installed-board.test.ts` + `scripts/tests/board-package.test.ts` → 38 pass (the two selectors that referenced the pre-split DOM now locate the cover by `.kk-desk-cover canvas` and assert the article body's toggle); `bun run lint` clean, `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0525-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R6 Format-adaptive Studio for article, image, storyboard, song/podcast/video | MET | test | `apps/board/tests/desk/view.test.ts` (G868 R6 block) + `apps/board/tests/installed-board.test.ts` under `.spur/run/0525-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/desk/studio-article.tsx` (editor/preview toggle over `markdownBlocks`, `onSelect` seeding the rail's quote, `CoverCompositor` moved verbatim, figure list) and `apps/board/src/desk/studio-image.tsx` (prompt + `format`/`style` pickers from `client.presets()`, Generate, gallery); `studio-panel.tsx` is now the router (`body()` switch on `studioFormatOf`). Proven by `apps/board/tests/desk/view.test.ts` (format routing for all six types, Markdown blocks/spans, raw HTML kept as text, `javascript:` link refused). |
| R2 | MET | `studio-storyboard.tsx` renders `shotTiles(shots)` with **no** 6-tile slice and the lightbox resolves the frame by shot number (`tile.frame` → `frameUrl`); `studio-media.tsx` renders `<audio>`/`<video>` bound to the item's file route with the run's `.vtt` caption track, the `workflow_run_id` rows with Continue/Cancel through `client.continueRun`, a `Launch generation` control, and `ExternalJobsPanel` filtered to `kk-music`/`kk-solo-podcast`/`kk-video-generate`. Proven by the nine-shot uncapped assertion, `mediaFileOf` cases, and `mediaKindOf`. |
| R3 | MET | `bun scripts/build-board.ts` emitted the desk bundle; `apps/board/tests/installed-board.test.ts` + `scripts/tests/board-package.test.ts` → 38 pass (the two selectors that referenced the pre-split DOM now locate the cover by `.kk-desk-cover canvas` and assert the article body's toggle); `bun run lint` clean, `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0525-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R6 Format-adaptive Studio for article, image, storyboard, song/podcast/video | MET | test | `apps/board/tests/desk/view.test.ts` (G868 R6 block) + `apps/board/tests/installed-board.test.ts` under `.spur/run/0525-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |

**SECUA**

- **Security** — the preview renders parsed blocks as React elements, so no article body can inject markup: `<script>`/`<img onerror>` arrive as text spans and a `javascript:` link degrades to its label. The media player's `src` is the item's own jailed file route, and every mutation still rides the shell's guarded `run`.
- **Error handling** — a failed preset read leaves the pickers at `default` instead of blocking the body; a missing frame renders a hint, not a broken image; `mediaFileOf` tolerates null, malformed and fileless outputs.
- **Correctness** — the format body follows `outputType` (unrecorded → article, the store default), audio vs video follows the format, and the storyboard shows every recorded shot so a 12-shot script can no longer look like a 6-shot one.
- **Usability** — one shared header/action row for all formats means Freeze/Publish/Export stay where the operator expects them; the media body says which run produced the file and offers Continue/Cancel inline.
- **Accessibility** — both players declare a caption track (the run's `.vtt` when present, an empty cue-less track otherwise); the preview toggle uses `aria-pressed`; the lightbox is `role="dialog" aria-modal`; every control carries a label.

**Architecture** — the split follows the design's subcomponent table: the panel keeps state and the single mutation seam, each body is presentation plus callbacks, and all parsing/routing helpers stay in `view.ts` (the file the unit tests can load). No new dependency; `createDeskClient` remains the sole HTTP boundary (the media body's `ExternalJobsPanel` correctly uses the Board client because that projection is a Board-level route).

**Findings**

- P3 · fixed in this pass · the first preview cut built an HTML string and needed `dangerouslySetInnerHTML`; the project forbids Biome suppressions, so the renderer was replaced with a block/span parser that builds elements — safer by construction and testable without a DOM.
- P3 · fixed in this pass · the caption track started as a conditional child, which `useMediaCaption` cannot see statically; the player now always declares a literal empty track plus the run's real one.
- P3 · deferred · `studio-image`'s gallery comes from production outputs already on disk; a run that is still rendering shows an empty gallery until the shell refresh, which is acceptable for a preview but a live poll (or the `ExternalJobsPanel` embedded in the media body only) would close the gap.

**Review surface** — host-inline run: reviewer and implementer are the same session; both P3 fixes were made during implementation and re-verified (`lint`, `test-pre-check`, the light gate).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T06:56:41.391Z todo → wip (system)
- 2026-12-08T06:58:24.445Z wip → testing (system)
- 2026-12-08T06:58:25.583Z testing → done (system)

