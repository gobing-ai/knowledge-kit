---
schema_version: 1
name: Editorial & Visual Studio 3-column Article Workbench and 4-branch Image/XHS Studio
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.612Z
updated_at: "2026-12-17T20:25:13.910Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P1
tags:
  - kk-desk
  - studio
  - article
  - image
estimate_hours: 6

dependencies: ["0556"]
---

## 0558. Editorial & Visual Studio 3-column Article Workbench and 4-branch Image/XHS Studio

### Background

Implements: R2 — Editorial Studio 3-column Article Workbench with Produce, Quality Verdicts, Revision History, and Visual Controls; R3 — Visual Image and Xiaohongshu Cards Studio supporting all four image job branches (depends on Media Desk v3 6-tab shell).

Overhauls `StudioPanel`, `StudioArticle`, and `StudioImage` to match `docs/design/prototypes/kk-desk/studio-editorial.html` and close all Editorial/Visual disconnects: eliminates the 38% `.kk-desk-studio-body` dead space, adds real Plan & Produce + Style Card selector, custom-instruction AI Passage Revision + `desk_chat_messages` history, structured 3-judge quality/safety verdicts + `findings[]`, editable Cover Compositor with Cover Regen + `/api/desk/upload` + per-figure regen, and fixes hardcoded `kind: 'cover'` in `StudioImage` to support `cover | illustration | cards | free` with modal lightbox.

Rubric: E6 D2 L2 C1 R1 = 12 → merged R2+R3 into one cohesive task because both share `studio-panel.tsx`, Editorial Studio header/stepper, and visual asset upload/regen flows.

**Refine corrections (2026-12-17):**
- `GET /api/desk/items/:id` in `apps/cli/src/board/desk.ts:452-466` **already returns `chat: await desk.listChat(id)` and `undo: await desk.listUndo(id)`** (NOT a new key `chatMessages`). Only `DeskClient.item()` in `apps/board/src/desk/client.ts:249-253` omitted typing `chat` and `undo` on its return DTO. Task `0558` updates `DeskClient.item()` to expose the existing `chat` and `undo` arrays without renaming backend keys.
- `DeskImageJobSchema` (`apps/cli/src/desk/schemas.ts:57-65`) **already accepts** `kind: z.enum(['cover', 'illustration', 'cards', 'free']).default('cover')`, `prompt`, `format`, `style`, and `count` (`1..4`); only `apps/board/src/desk/studio-image.tsx` hardcoded `kind: 'cover'`.
- `DeskRegenSchema` (`apps/cli/src/desk/schemas.ts:220-229`) currently accepts only `target: 'figure' | 'shot'`. To support Cover Regen cleanly without overloading `POST /api/desk/produce`, Task `0558` extends `DeskRegenSchema.target` to `'figure' | 'shot' | 'cover'` (with optional `prompt`) and updates `apps/cli/src/board/desk.ts` + `docs/04_DESIGN.md` in the same commit.
- `apps/board/tests/installed-board.test.ts:1263-1267` checks exact Studio top-bar button text (`['Save', 'Undo', 'Quality gates', 'Freeze', 'Publish (draft)', 'Export']`). Task `0558` adds `Plan & Produce` (keeping `Publish (draft)` intact until Task `0560` consolidates it into Publish Center) and updates `installed-board.test.ts` accordingly.
- All new pure Editorial/Visual view-model helpers MUST live in kit-free `apps/board/src/desk/studio-editorial-view.ts` (zero `@gobing-ai/spur/board/ui` imports) so Bun achieves `>= 90%` per-file line and function coverage.

### Requirements

- [ ] R1. Render the 2-row Editorial Studio header + 6-step Lifecycle Stepper (`Idea → Plan → Draft → Quality → Freeze → Publish`) and full 3-column Article Workbench (eliminating `.kk-desk-studio-body` `1.6fr 1fr` dead space) with `Plan & Produce` (`POST /api/desk/produce` + `styleId` selector), Editor / Split / Preview toggle (sanitized block-based Markdown preview, zero `dangerouslySetInnerHTML`), and locale variant tabs (`Source | ZH | JA | EN`).
- [ ] R2. Type and consume existing `chat` (`desk_chat_messages`) and `undo` (`desk_undo_entries`) from `GET /api/desk/items/:id` in `DeskClient.item()`, and upgrade the Article left rail to display Document Outline (extracted H2/H3 headings), attached Collect refs, Style Card selector, selection-triggered AI Passage Revision with custom instruction textarea (`POST /api/desk/revise`), persisted revision chat history, and Undo controls.
- [ ] R3. Render structured Quality & Safety judge cards (`kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` verdicts + `findings[]` parsed from `quality` production `outputJson`) beside an editable 16:9 Cover Compositor with Cover Regen (extending `DeskRegenSchema.target` to `'figure' | 'shot' | 'cover'` + `docs/04_DESIGN.md` same-commit update), `/api/desk/upload` image upload, and per-figure `/api/desk/produce/regen` triggers.
- [ ] R4. Fix `apps/board/src/desk/studio-image.tsx` to expose all four `DeskImageJobSchema` branches (`cover`, `illustration`, `cards`, `free`), Format/Style preset pickers from `/api/desk/presets`, editable visual brief Markdown, and a gallery / XHS card series strip with a proper modal lightbox and per-asset regeneration controls.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Editorial Studio 3-column Article Workbench with Produce, Quality Verdicts, Revision History, and Visual Controls (req: R1; R2; R3)
  Given the operator opens an article item in Editorial Studio
  When they trigger Plan & Produce with a Style Card, select text to submit a custom AI revision instruction, run quality gates, upload or regenerate a cover or H2-anchored figure, or switch Editor, Split, Preview, and locale variant views
  Then Studio renders a two-row header with a six-step lifecycle stepper above a full-width three-column workbench without dead horizontal space
  And the left rail displays Document Outline, attached Collect refs, Style Card selector, custom-instruction AI Passage Revision, persisted revision chat history from desk_chat_messages, and Undo controls
  And the right inspector renders structured verdicts and findings for kk:taste-unslop, kk:content-judge, and kk:content-safety alongside an editable 16:9 Cover Compositor with regenerate and /api/desk/upload controls and per-figure /api/desk/produce/regen triggers

Scenario: AC2 — Visual Image and Xiaohongshu Cards Studio supporting all four image job branches (req: R4)
  Given the operator opens an image item or switches to Image & XHS Cards mode in Editorial Studio
  When they choose any job branch (cover, illustration, cards, or free), pick format and style presets from /api/desk/presets, edit the visual brief, and render or inspect generated assets
  Then POST /api/desk/produce receives the selected imageJob kind, format, style, and prompt instead of a hardcoded cover branch
  And the studio renders a responsive gallery or XHS card series strip with a modal lightbox and per-asset regeneration controls
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:25:12.940Z

- **Backend key preservation:** Reuse existing `chat` and `undo` fields on `GET /api/desk/items/:id` (`apps/cli/src/board/desk.ts:452-466`) rather than renaming to `chatMessages`; only extend `DeskClient.item()` types.
- **Cover Regen API seam:** Extend `DeskRegenSchema.target` (`apps/cli/src/desk/schemas.ts:220-229`) from `'figure' | 'shot'` to `'figure' | 'shot' | 'cover'` with optional `prompt?: string`, so Cover Regen shares the same action-plane guard, production ledger, and runner seam as figure/shot regen.
- **Coexistence with Task `0560`:** Keep the `Publish (draft)` action button present in Studio until Task `0560` removes it in favor of the dedicated Publish Center tab, updating `apps/board/tests/installed-board.test.ts:1263-1267` for the added `Plan & Produce` button.
- **Sanitized Markdown preview:** Render headings, paragraphs, code blocks, lists, blockquotes, and image anchors (`<!-- kk-figure:... -->`) via React/Preact elements from a pure block parser in `studio-editorial-view.ts` — never `dangerouslySetInnerHTML`.

### Design

**Approach:**
1. **Backend & Client Seams (`apps/cli/src/desk/schemas.ts`, `apps/cli/src/board/desk.ts`, `apps/board/src/desk/client.ts`):**
   - Extend `DeskRegenSchema` in `apps/cli/src/desk/schemas.ts:220-229`:
     ```ts
     export const DeskRegenSchema = z
         .object({
             id: z.string().min(1),
             target: z.enum(['figure', 'shot', 'cover']),
             anchor: z.string().min(1).max(120).optional(),
             shotIndex: z.number().int().min(0).max(200).optional(),
             prompt: z.string().min(1).max(4000).optional(),
         })
         .strict();
     ```
   - In `apps/cli/src/board/desk.ts` (`/api/desk/produce/regen` handler), handle `target === 'cover'` by invoking the existing `runners.produce.image` / `deskImageWriter` with `prompt ?? item.cover?.prompt ?? item.title`, saving under the article's assets dir, updating `item.cover.imageUrl`, and recording a `'cover'` production.
   - Update `DeskClient.item()` return type in `apps/board/src/desk/client.ts:249-253` to include `chat: readonly DeskChatMessage[]` and `undo: readonly DeskUndoEntry[]`, and extend `client.regen()` to accept `target: 'figure' | 'shot' | 'cover'` + optional `prompt`.
2. **Kit-Free Editorial & Visual View Models (`apps/board/src/desk/studio-editorial-view.ts`):**
   - `extractMarkdownOutline(body: string): OutlineHeading[]` (parses `##` / `###` lines with line numbers and figure anchor detection).
   - `parseMarkdownBlocks(body: string): MarkdownBlock[]` (safe block parser for headings, paragraphs, lists, fenced code, blockquotes, and figure anchors — zero raw HTML injection).
   - `parseQualityVerdicts(productions: readonly DeskProduction[]): QualityJudgeCard[]` (reads latest `kind === 'quality'` production `outputJson` and projects `kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` cards with `{ judge, verdict, score?, findings: string[], runAt? }`).
   - `detectLocaleVariants(productions: readonly DeskProduction[], files?: readonly string[]): LocaleVariantTab[]` (`Source` + frozen `ZH` / `JA` / `EN` variants when present).
   - `buildImageJobRequest(form: ImageStudioForm): { mode: 'image'; imageJob: { kind: 'cover' | 'illustration' | 'cards' | 'free'; prompt?: string; format?: string; style?: string; count?: number } }`.
   - `computeLifecycleStep(item: DeskItem, productions: readonly DeskProduction[]): 0 | 1 | 2 | 3 | 4 | 5` for the 6-step Lifecycle Stepper.
3. **Editorial & Visual UI (`apps/board/src/desk/studio-panel.tsx`, `studio-article.tsx`, `studio-image.tsx`):**
   - **2-row Editorial Header + Stepper:** Row 1 = Back to Hub, editable Title, format badge, primary actions (`Save`, `Plan & Produce`, `Undo`, `Quality gates`, `Freeze`, `Publish (draft)`, `Export`). Row 2 = 6-step daisyUI `steps` Lifecycle Stepper.
   - **3-Column Article Workbench (`studio-article.tsx`):**
     - Left Rail (`260px` on desktop, collapses cleanly): Document Outline (click jumps/scrolls), Attached Collect Refs, Style Card selector (`/api/desk/config`), Selection-triggered AI Passage Revision (`quote` chip + custom instruction textarea + Submit via `client.revise()`), persisted `chat` revision history from `desk_chat_messages`, and Undo history trigger.
     - Center Canvas (`1fr` full fluid width — remove `.kk-desk-studio-body`'s `1.6fr 1fr` empty right column): Toolbar (`Editor | Split | Preview`, Locale Variant tabs `Source | ZH | JA | EN`, word/char count) + Markdown textarea + sanitized block preview.
     - Right Inspector (`320px` on desktop): Quality & Safety 3-judge verdict cards (`kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` with expandable `findings[]`), editable 16:9 Cover Compositor (`canvas` preview preserved for `.kk-desk-cover canvas`, title/subtitle/style controls, `Regen Cover` button, `/api/desk/upload` file picker), and H2 Figure Strip with per-figure `Regen` (`target: 'figure', anchor`).
   - **4-Branch Visual Image & XHS Cards Studio (`studio-image.tsx`):**
     - Branch switcher (`cover | illustration | cards | free`), Format & Style preset dropdowns from `/api/desk/presets`, Count selector (`1..4`), editable visual brief Markdown, Generate button calling `POST /api/desk/produce` with the chosen `imageJob`, plus responsive asset gallery / XHS card series strip with daisyUI `<dialog class="modal">` Lightbox and per-asset `Regen` button.
4. **Docs (`docs/04_DESIGN.md`):**
   - Document `target: 'cover'` and optional `prompt` on `POST /api/desk/produce/regen` in the same commit.

**Rejected:**
- Splitting Article and Image into separate tasks (both edit `studio-panel.tsx` and share the Editorial Studio header/stepper and upload/regen helpers — merging avoids contention).
- Leaving quality verdicts as a transient toast string (hides actionable `kk:content-safety` and `kk:content-judge` `findings[]`).
- Using `dangerouslySetInnerHTML` for Markdown preview (XSS hazard on harvested URL/reference content).

**Invariants:**
- Sanitized block-based Markdown preview only (zero `dangerouslySetInnerHTML`).
- Upload validation stays server-side via `/api/desk/upload` (`DeskUploadSchema`, `allowActions` + `X-KK-Action: 1`).
- `>= 90%` per-file line and function coverage across `studio-editorial-view.ts` and backend regen handlers.

### Plan

1. Extend `DeskRegenSchema` (`apps/cli/src/desk/schemas.ts`) and `/api/desk/produce/regen` (`apps/cli/src/board/desk.ts`) to support `target: 'cover'` with optional `prompt`; add unit test in `apps/cli/tests/board/desk.test.ts`.
2. Update `DeskClient.item()` and `DeskClient.regen()` in `apps/board/src/desk/client.ts` to expose existing `chat` and `undo` arrays and `target: 'cover'`.
3. Create kit-free `apps/board/src/desk/studio-editorial-view.ts` (outline extractor, sanitized Markdown block parser, 3-judge quality verdict parser, locale variant tabs, lifecycle stepper state, 4-branch `imageJob` builder) and add `apps/board/tests/desk/studio-editorial-view.test.ts` (`>= 90%` per-file coverage).
4. Refactor `apps/board/src/desk/studio-panel.tsx` and `apps/board/src/desk/studio-article.tsx` into the 2-row Editorial header + 6-step stepper + 3-column Article Workbench (eliminating `.kk-desk-studio-body` dead space; wiring `Plan & Produce`, Outline/Refs, Style Card selector, custom-instruction AI Passage Revision + `chat` history, 3-judge Quality & Safety cards, Cover Compositor + Regen + `/api/desk/upload`, and per-figure regen).
5. Refactor `apps/board/src/desk/studio-image.tsx` to expose `cover | illustration | cards | free` branches, preset pickers, visual brief editor, gallery / XHS card strip, modal lightbox, and per-asset regen.
6. Update scoped `.kk-board.kk-board-desk` Studio grid styles in `apps/board/src/shared/board.css`, update `apps/board/tests/installed-board.test.ts:1263-1267` for the updated Studio action buttons, and document `target: 'cover'` in `docs/04_DESIGN.md` in the same commit.
7. Run `bun scripts/build-board.ts`, focused tests (`bun test apps/board/tests/desk/studio-editorial-view.test.ts apps/board/tests/installed-board.test.ts`), and `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.2, §2.3)
- Approved static prototype: `docs/design/prototypes/kk-desk/studio-editorial.html`
- Live backend seams: `apps/cli/src/board/desk.ts:452-466,880`, `apps/cli/src/desk/schemas.ts:57-65,220-229`

### History
