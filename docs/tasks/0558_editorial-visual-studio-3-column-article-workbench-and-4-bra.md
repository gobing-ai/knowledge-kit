---
schema_version: 1
name: Editorial & Visual Studio 3-column Article Workbench and 4-branch Image/XHS Studio
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.612Z
updated_at: "2026-12-18T03:19:45.955Z"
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
done_forced: "false"
done_reason: unforced close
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

- [x] R1. Render the 2-row Editorial Studio header + 6-step Lifecycle Stepper (`Idea → Plan → Draft → Quality → Freeze → Publish`) and full 3-column Article Workbench (eliminating `.kk-desk-studio-body` `1.6fr 1fr` dead space) with `Plan & Produce` (`POST /api/desk/produce` + `styleId` selector), Editor / Split / Preview toggle (sanitized block-based Markdown preview, zero `dangerouslySetInnerHTML`), and locale variant tabs (`Source | ZH | JA | EN`).
- [x] R2. Type and consume existing `chat` (`desk_chat_messages`) and `undo` (`desk_undo_entries`) from `GET /api/desk/items/:id` in `DeskClient.item()`, and upgrade the Article left rail to display Document Outline (extracted H2/H3 headings), attached Collect refs, Style Card selector, selection-triggered AI Passage Revision with custom instruction textarea (`POST /api/desk/revise`), persisted revision chat history, and Undo controls.
- [x] R3. Render structured Quality & Safety judge cards (`kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` verdicts + `findings[]` parsed from `quality` production `outputJson`) beside an editable 16:9 Cover Compositor with Cover Regen (extending `DeskRegenSchema.target` to `'figure' | 'shot' | 'cover'` + `docs/04_DESIGN.md` same-commit update), `/api/desk/upload` image upload, and per-figure `/api/desk/produce/regen` triggers.
- [x] R4. Fix `apps/board/src/desk/studio-image.tsx` to expose all four `DeskImageJobSchema` branches (`cover`, `illustration`, `cards`, `free`), Format/Style preset pickers from `/api/desk/presets`, editable visual brief Markdown, and a gallery / XHS card series strip with a proper modal lightbox and per-asset regeneration controls.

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

#### Chunk 1 — # 0558 Chunk 1 — CLI regen seam (`target: 'cover'` + optional `prompt`) and DeskClient types

| File | Lines | What / Why |
| --- | --- | --- |
| apps/cli/src/desk/schemas.ts | 220-231 | `DeskRegenSchema.target` enum gains `'cover'` (keeps `.default('figure')`); adds optional `prompt` (1–4000 chars). Field names `anchor` / `index` kept unchanged. |
| apps/cli/src/board/desk.ts | 30 | Import `COVER_FILENAME` (the existing cover writer's file name) from `../desk/produce`. |
| apps/cli/src/board/desk.ts | 919-930 | `/api/desk/produce/regen` `target === 'cover'` branch before the figure path: prompt = `request.prompt ?? stored coverJson.cover ?? item.title`; 400 `desk.regen.invalid` when the resolved prompt is blank; `runners.image({ prompt, filename: COVER_FILENAME, job: 'cover' })` → `deskImageWriter(paths.files, fs)` → 202 `{regenerated, target: 'cover', prompt}`. |
| apps/cli/tests/board/desk.test.ts | 394-480 | New test: cover regen with custom prompt (202 + file written), title fallback, stored-cover-prompt precedence, blank-prompt 400, unknown target 400, 4001-char prompt 400. |
| apps/board/src/desk/client.ts | 66-77 | `DeskClient.item()` return type now carries `chat: readonly DeskChatMessage[]` and `undo: readonly DeskUndoEntry[]`; new `regen(payload: DeskRegenPayload)` method. |
| apps/board/src/desk/client.ts | 133-169 | New exported types: `DeskChatMessage`, `DeskUndoEntry` (mirror `DeskChatRecord` / `DeskUndoRecord` in kk-store), `DeskRegenPayload` (`target?: 'figure' \| 'shot' \| 'cover'`, `anchor?`, `index?`, `prompt?`), `DeskRegenResult` (per-target 202 union). |
| apps/board/src/desk/client.ts | 375-383 | `regen()` impl: POST `/api/desk/produce/regen` with `x-kk-action: 1`, read through `readJson`. |
| apps/board/src/desk/client.ts | 431-444 | `item()` impl cast carries `chat` / `undo`. |
| apps/board/tests/desk/client.test.ts | 84-101 | Item-detail mock now returns `chat` / `undo` and asserts both are exposed. |
| apps/board/tests/desk/client.test.ts | 120-155 | New `regen()` test: cover payload reaches `/produce/regen` with the action header; 400 refusal surfaces as `{ok:false, code:'desk.regen.invalid'}`. |
| docs/04_DESIGN.md | 2097-2104 | Documents `target: 'cover'` + optional `prompt`, fallback order, 202 shape, 400 refusal and `DeskClient.regen`. |

## Decisions

- Cover filename is always `COVER_FILENAME` (`cover-raw.png`) — the name both cover writers in `produce.ts` use; it is not read from `coverJson.coverFilename` (a non-cover image job points `coverFilename` at `card-N.png` / `image-N.png`).
- `runners.image` is called with `job: 'cover'` (as `produceArticle` does for the cover, `produce.ts:274`): `runImageGenExecutor` defaults a missing `job` to `'illustration'`, which would run the illustration branch for a cover.
- Cover regen does **not** rewrite `coverJson` (neither the stored `cover` prompt nor `coverFilename`); the request prompt is echoed in the 202 body only.
- `DeskClient.regen()` is new (no prior `regen()` existed; storyboard regen went through `client.post('produce/regen', …)`). `post()` is untouched, so existing callers keep working.

## Deferred to later chunks

- Studio JSX/CSS consumption of `chat`, `undo`, `regen({target:'cover'})` (chunk 2/3).
- Updating `coverJson` after a cover regen (not required by R3; chunk 2 may refresh the item instead).

#### Chunk 2 — # 0558 Chunk 2 — Kit-free Editorial & Visual view models (`studio-editorial-view.ts` + tests)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/studio-editorial-view.ts | 10-17 | Module doc + `EditorialProductionRow` (`Pick<DeskProductionRow, 'kind' \| 'status' \| 'outputJson'> & { createdAt? }`), the one shared input type. Zero runtime imports (type-only from `./client`). |
| apps/board/src/desk/studio-editorial-view.ts | 19-89 | `OutlineHeading`, `extractMarkdownOutline(body)`: `##`/`###` lines with 1-based line numbers; skips ``` / ~~~ fences; `figureAnchor` = explicit `<!-- kk-figure:X -->` anchor (wins) else the heading text when an image line sits in the section. |
| apps/board/src/desk/studio-editorial-view.ts | 90-229 | `MarkdownBlock` union + `parseMarkdownBlocks(body)`: headings, paragraphs, ordered/unordered lists (nested + indented continuation), fenced code (unclosed fence runs to EOF), blockquotes, `kk-figure` comment and `![alt](src)` figure blocks. Plain text only — raw HTML stays paragraph text. |
| apps/board/src/desk/studio-editorial-view.ts | 231-322 | `QUALITY_JUDGES`, `QualityJudge`, `QualityVerdict`, `QualityJudgeCard`, `parseQualityVerdicts(productions)`: latest `kind === 'quality'` row's `{verdicts:[{skill,verdict,findings}]}` → always three cards in judge order; missing judge / malformed / null `outputJson` → `UNKNOWN`, `passed:false`; tolerates `kk:` prefix and filters non-string findings. |
| apps/board/src/desk/studio-editorial-view.ts | 324-406 | `LOCALE_CODES`, `LocaleCode`, `LocaleVariantTab`, `detectLocaleVariants(productions, files?)`: Source tab + frozen `zh`/`ja`/`en` tabs from the newest done `freeze` row's `variants` digest map and/or a file listing; malformed freeze JSON reads as no frozen variants. |
| apps/board/src/desk/studio-editorial-view.ts | 408-463 | `IMAGE_JOB_KINDS`, `ImageJobKind`, `MAX_IMAGE_COUNT`, `ImageStudioForm`, `ImageJobPayload`, `ImageJobRequest`, `buildImageJobRequest(form)`: `{mode:'image', imageJob}` for all four branches; trims and omits blank prompt/format/style; rounds + clamps `count` to 1..4, drops non-finite count. |
| apps/board/src/desk/studio-editorial-view.ts | 465-505 | `LIFECYCLE_STEPS` (`Idea → Plan → Draft → Quality → Freeze → Publish`), `LifecycleStep`, `LifecycleItem`, `computeLifecycleStep(item, productions)`: published status/stage/date or done `publish` → 5, done `freeze` → 4, done `quality` → 3, done `draft`/`image`/`storyboard` or stage drafting/review/ready → 2, done `plan` → 1, else 0. |
| apps/board/tests/desk/studio-editorial-view.test.ts | 1-367 | 30 tests covering every helper and branch named in the chunk brief (outline: empty, H2/H3 + line numbers, `###` inside ``` and ~~~ fences, image-line anchor, explicit anchor in both orders, marker before any heading; blocks: blank body, heading + joined paragraph, unordered/ordered/nested lists, continuation fold, orderedness split, list closed by plain line, blockquote with bare `>`, fenced code with lang, unclosed fence, `~~~`, figure comment + image line, HTML-looking text as paragraph; verdicts: no quality row, all three judges from latest row, missing judge / unknown skill / bogus verdict / non-array findings / non-object entries, null + malformed outputJson; locales: source only, queued freeze ignored, bundle digests, file listing + digest precedence, malformed/non-object payload, non-string digest; image job: four branches, blank omission, trim + count, clamp/round/NaN; lifecycle: each of the six steps plus `publishedAt: ''`). |

## Decisions

- `parseQualityVerdicts` reads only the **newest** `kind === 'quality'` row (item detail order is newest-first). A malformed newest row yields three `UNKNOWN` cards instead of falling back to a stale verdict; `runAt` is the row's `createdAt` when present (the item detail row already carries it, `DeskProductionRow` in `client.ts` does not type it yet).
- A missing judge / unknown verdict is `UNKNOWN` (`passed: false`), never a silent `PASS`, so the UI's 3-judge counter reads 2/3 in the prototype case.
- `score` field omitted: `apps/cli/src/desk/quality.ts` records only `{skill, verdict, findings}` — no `score` exists to project.
- `detectLocaleVariants` returns only `Source` plus locales that are present (a missing `ja` variant yields no JA tab section state; the JSX renders tabs from the returned list). `Source.frozen` is true when `source-article` is in the freeze bundle, and tab `sha256` is included only when the bundle carried one.
- `computeLifecycleStep` treats a done `publish` production as step 5 in addition to `status/stage/publishedAt`; stage `drafting|review|ready` counts as Draft (2) even without a production row (a template-created item being edited).
- `extractMarkdownOutline` anchors a figure on the heading **text** when the section has `![alt](file)` and no `kk-figure` comment — the desk's `coverJson.images[].anchor` is the heading text (`produce.ts:171`), which is what `produce/regen target:'figure'` expects.

## Deferred to chunk 3

- JSX consumption of every helper (`StudioArticle`, `StudioImage`, `StudioPanel`), CSS layout, installed-board selectors, and the `docs/04_DESIGN.md` 0558 UI bullet (only the chunk-1 regen bullet exists there now).
- No `score` on judge cards (not produced by the CLI quality gates).

#### Chunk 3 — # 0558 Chunk 3 — Editorial/Visual Studio JSX, scoped CSS, installed-board contract, docs

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/studio-editorial-view.ts | 408-476 | Added `DeskCoverImage`, `DeskCover` and `parseDeskCover(coverJson)` — the item's `{cover, coverText, coverFilename, images[]}` projection the Cover Compositor and figure strip render (malformed/absent reads as empty). |
| apps/board/tests/desk/studio-editorial-view.test.ts | 300-347 | Two `parseDeskCover` tests (full payload with filtered image rows; null/malformed/non-object/empty-field covers). Module stays at 100% funcs / 100% lines. |
| apps/board/src/desk/studio-panel.tsx | 1-433 | Rewritten: 2-row Editorial header (row 1: format badge, editable title, `Save`, `Plan & Produce`, `Undo`, `Quality gates`, `Freeze`, `Publish (draft)`, `Export`; row 2: 6-step `steps steps-horizontal kk-desk-studio-steps` from `computeLifecycleStep`). New `planAndProduce` (`POST /api/desk/produce` + rail `styleId`), `undoEdit(seq?)`, `revisePassage(quote, instruction)`, `regenCover(prompt?)` → `client.regen({target:'cover', prompt?})`, `uploadCover(name, dataBase64)` → `POST /api/desk/upload`, `regenFigure(anchor)` → `client.regen({target:'figure', anchor})`, `produceImageJob(request)` and `regenerateImageAsset(filename, request)` (`cover-raw.png` → `produce/regen cover`, other assets re-run the image job). `loadDetail` now stores `chat` and `undo` from `client.item()`. The old panel-level revision rail and `preview` state are gone (the rail lives in `StudioArticle`). Props gain `styles`. |
| apps/board/src/desk/studio-article.tsx | 1-626 | Rewritten as the 3-column Article Workbench (`kk-desk-article-workbench` + `kk-desk-studio-article`): Left rail `.kk-desk-studio-rail` = Document Outline (`extractMarkdownOutline`, click focuses/scrolls the editor), Attached refs (`parseRefs`), Style Card `<select aria-label="Style card">`, AI Passage Revision (quote chip + single `<textarea aria-label="Revision instruction">` + `Revise Selection`), persisted `chat` history and `undo` stack (newest + `Revert` per `seq`); Center canvas = `Editor | Split | Preview` fieldset toggle, locale tabs (`detectLocaleVariants`, `Source` + frozen `ZH`/`JA`/`EN` with sha hint), word/char counts, Markdown editor (`.kk-desk-editor`) and sanitized block preview from `parseMarkdownBlocks` rendered as React elements (`data-testid="desk-preview"`, local images via `fileUrl`, other schemes dropped); Right inspector = 3 judge cards (`parseQualityVerdicts`, `details` findings, `Re-run All 3 Judges` → `onRunQuality`), 16:9 Cover Compositor (existing `CoverCompositor` canvas kept, overlay headline + cover prompt `<input>`s, `Regenerate Cover`, `Upload Image` file input read as base64), H2-anchored figure strip (`parseDeskCover`, per-figure `↻ Regen`). Zero `dangerouslySetInnerHTML`. |
| apps/board/src/desk/studio-image.tsx | 1-272 | Rewritten as the 4-branch Image & XHS Cards Studio: `cover | illustration | cards | free` branch fieldset (`aria-pressed`), Format/Style pickers from `/api/desk/presets`, Count selector (`1..4`, cards only), visual brief textarea, `Generate`/`Render Series (N Cards)` built through `buildImageJobRequest` (no hardcoded cover branch); gallery / card strip with play-button assets, per-asset `↻ Regen` and a `<dialog class="modal kk-desk-lightbox-modal" open>` lightbox closed by button or `Escape`. |
| apps/board/src/desk/index.tsx | 350-358 | Passes `styles={state?.styles ?? []}` to `StudioPanel`. |
| apps/board/src/shared/board.css | 1354-1362 | `.kk-desk-fieldset` reset for the fieldset-rendered toggles. |
| apps/board/src/shared/board.css | 1959-2528 | Studio styles replaced/added: `.kk-desk-studio` single column, `.kk-desk-studio-body` now `minmax(0, 1fr)` (the old `1.6fr 1fr` dead column is gone), `.kk-desk-hero-header` stacks 2 rows, stepper, `.kk-desk-article-workbench` `260px | 1fr | 320px`, rail blocks/outline/quote chip/chat/undo, canvas toolbar/panes/split/preview, judge cards, cover actions/upload, figures, `.kk-desk-studio-image` `360px | 1fr`, branch switch, preset pickers, gallery/card strip, lightbox modal. Token-only (`--color-spur-*`), zero hex. |
| apps/board/src/shared/board.css | 2955-2972 | ≤960px media query adds `.kk-desk-article-workbench`, `.kk-desk-canvas-panes.is-split`, `.kk-desk-studio-image` to the single-column collapse. |
| apps/board/tests/installed-board.test.ts | 1424-1440 | Studio top-bar button list now `['Save', 'Plan & Produce', 'Undo', 'Quality gates', 'Freeze', 'Publish (draft)', 'Export']`; `.kk-desk-studio-body textarea` 1 → 2 with `.kk-desk-editor` count 1; pane toggle buttons 2 → 3; new assertions: 6 stepper steps, 3 judge cards, 1 locale tab (source only before freeze). `.kk-desk-studio-rail textarea` = 1 and `.kk-desk-cover canvas` = 1 unchanged. |
| docs/04_DESIGN.md | 2238-2273 | New G87 task 0558 bullet documenting the 2-row header/stepper, 3-column Article Workbench, 4-branch Image Studio, lightbox, kit-free view module, `DeskClient.item()` chat/undo and `DeskClient.regen()` (`target: 'figure' | 'shot' | 'cover'`); the chunk-1 cover-regen bullet at 2097-2104 stays. |

## Labels / ids introduced (for review/tests)

- Buttons: `← Back to {tab}`, `Save`, `Plan & Produce`, `Undo`, `Quality gates`, `Freeze`, `Publish (draft)`, `Export`, `Revise Selection`, `↶ Undo last edit (N)`, `Revert`, `Regenerate Cover`, `Upload Image`, `↻ Regen`, `Re-run All 3 Judges`, `Editor` / `Split` / `Preview`, `Source` / `ZH` / `JA` / `EN`, `Cover (16:9)` / `Illustration` / `XHS Cards (3:4)` / `Free-form`, `Generate` / `Render Series (N Cards)`, `Close`, `Preview <filename>`.
- Accessible labels: `Title`, `Revision instruction`, `Style card`, `Cover overlay headline`, `Cover image prompt`, `Upload cover image`, `Article body`, `Editor view`, `Locale variants`, `Lifecycle`, `Document outline`, `Attached references`, `Revision history`, `Undo stack`, `Quality and safety verdicts`, `Anchored figures`, `Job branch`, `Image format preset`, `Image style preset`, `Image count`, `Image prompt`, `Generated images`, `Asset preview`, `Article canvas`, `Inspector`, `Revision rail`, `Image job`, `Rendered assets`.
- Test ids/classes: `data-testid="desk-preview"`, `.kk-desk-studio-article`, `.kk-desk-article-workbench`, `.kk-desk-article-rail`, `.kk-desk-article-canvas`, `.kk-desk-article-inspector`, `.kk-desk-studio-steps .step[data-step][data-state]`, `.kk-desk-editor`, `.kk-desk-toggle`, `.kk-desk-locale-tabs`, `.kk-desk-judge[data-judge]`, `.kk-desk-figures`, `.kk-desk-branch-switch`, `.kk-desk-gallery.is-cards`, `.kk-desk-lightbox-modal`.

## Decisions

- Per-asset regen in the Image Studio: `cover-raw.png` goes through `produce/regen target: 'cover'` (with the form's prompt when set); every other asset re-runs `POST /api/desk/produce` with the current `buildImageJobRequest` body, because no per-file regen route exists for cards/illustrations.
- Uploaded cover image is previewed locally for the session (`uploaded` state) and not written into `coverJson` — the upload route only writes the file; the cover compositor uses `coverJson.coverFilename` on reload.
- Locale tabs switch a banner only (frozen variant presence/sha256); the adapted variant body is not fetched, so the canvas keeps showing the source text.
- `Plan & Produce` is present for every format (image items fall back to the producer's default cover job); the `styleId` selector lives in the Article rail and is sent only when chosen.
- Judge re-run button calls the existing `quality` action via `onRunQuality`, so the inspector has the same seam as the header's `Quality gates`.

## Deferred / not green

- Nothing failing. `bun test apps/board/tests/installed-board.test.ts` exits 1 only on the per-file coverage floor of a single-file run (26 pass / 0 fail, 281 expect calls) — documented in AGENTS.md; the full `bun run gate` is the pipeline's own step.
- `coverJson` is not rewritten after a cover regen/upload (chunk-1 residual risk unchanged).

#### Review remediation — review #1 returned PARTIAL; all seven findings fixed at root (2026-12-18)

Review #1 (child `8c63930d`) scored R1, R2 MET and R3, R4 PARTIAL (AC1, AC2 PARTIAL): two P2 and five P3 findings.
The engine's remediate `--findings` scrape points at a passing gate log — no gate defect existed; the findings below are the repair.

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | Cover regen wrote `cover-raw.png` but persisted neither `coverJson` nor a `cover` production, so the compositor never repainted | `apps/cli/src/board/desk.ts` cover branch now records a `cover` production with `{ job: { kind: 'cover', prompt }, images: ['cover-raw.png'] }` and updates `coverJson` (`cover`, `coverFilename`, keeping other fields via `parseCoverRecord`); CLI test asserts both |
| 2 | P2 | Image Studio gallery read `mediaFileOf`, which cannot read image productions (`{ job, images }`), so the strip/lightbox/regen were always empty | new `imageGalleryOf(productions)` in `apps/board/src/desk/studio-editorial-view.ts` reads each production's `images[]` and its recorded `job`; the panel's gallery uses it; unit tests added |
| 3 | P3 | Per-asset `↻ Regen` for non-cover assets re-ran the whole live-form job, ignoring the clicked asset's own job | panel `regenerateImageAsset` now uses the asset's recorded `job` (kind/format/style/prompt, count 1) and the cover routes to `produce/regen target: 'cover'`; button relabelled `↻ Re-render` with an asset-specific aria-label |
| 4 | P3 | `detectLocaleVariants` keyed Source on `source-article` while `freeze.ts` writes `article`, so Source was never frozen | key now accepts `article` (and tolerates the older `source-article`); tests use the real freeze payload |
| 5 | P3 | Cover headline/prompt edits were component-local; `save()` never posted `patch.cover` | cover drafts lifted to `StudioPanel`; `save()` sends `cover: mergeCoverEdits(coverJson, { coverText, coverPrompt })`; new pure `mergeCoverEdits` + tests |
| 6 | P3 | Upload preview used the raw browser filename while the server stores `safeFileName(name)` | `uploadCover` now reads the 201 response `{ path }` and returns the stored basename |
| 7 | P3 | Lightbox `<dialog open>` never called `showModal()`, so focus was not moved/trapped | dialog opened via `showModal()`/`close()` in an effect, native `cancel` handled, focus moves to Close |

Verification on the remediated tree: `tsc` cli + board 0; biome clean (7 files); CLI desk routes 37 pass / 0 fail; board desk
suites 156 pass / 0 fail (`studio-editorial-view.ts` 100% funcs, 99.72% lines); `bun scripts/build-board.ts` 0;
`installed-board.test.ts` E2E 26 pass / 0 fail (52 s); `spur task gate 0558 light` PASS (15 changed files, 6 checks).

#### Review remediation — review #2 returned PARTIAL; the two residual findings fixed at root (2026-12-18)

Review #2 (child `6600079f`) verified seven of the nine round-1 fixes resolved and kept two residual findings.

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | **Regenerate Cover repaint gap**: the compositor paint effect (`[layout, props.imageSrc]`) never re-ran because `coverFilename` stayed `cover-raw.png` and `coverText` stayed unchanged | `studio-article.tsx` `coverSrc` now carries the item revision (`?v=<updatedAt>`), so the rewritten bitmap gets a new URL and the paint effect re-runs and re-fetches |
| 2 | P3 | **Per-asset re-render filename gap**: `target: 'asset'` was still a `produce` re-run with `count: 1`, writing `card-1.png`/`figure-1.png` and leaving the clicked asset unchanged | new `target: 'asset'` (`filename`, optional `prompt`) on `DeskRegenSchema` + `/api/desk/produce/regen`: it finds the producing production's recorded job, re-runs `runners.image` under the SAME filename, writes in place, records an `image` production, 400 on missing/path-like filename, 404 when no production lists it; `DeskClient.regen` payload + result types updated; the panel's per-asset handler calls it; CLI test added |

`docs/04_DESIGN.md` documents the cover-regen side effects (`coverJson` + `cover` production) and the `target: 'asset'` contract
in the same change (also clears review #2's P4 doc note).

Verification on the remediated tree: `tsc` cli + board 0; biome clean (7 files); CLI desk routes 38 pass / 0 fail (new asset-regen
test: 202 + renamed file + prompt override + 404 unknown + 400 path-like/missing); board desk suites 156 pass / 0 fail
(`studio-editorial-view.ts` 100% funcs, 99.72% lines); `bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass /
0 fail (109 s); `spur task gate 0558 light` PASS (15 changed files, 6 checks).

#### Review remediation #3 — post-cap fixes for the two review #3 residuals (2026-12-18)

The first pipeline run ended `failed` (`retry-exhausted`, fix attempts 2 of 2) after review #3 returned PARTIAL with two open
findings. Both are now fixed at root before a fresh run:

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | `?v=<updatedAt>` never changed when Regenerate Cover wrote an identical `coverJson` (`store.updateItem` returns early), so the compositor was not repainted | `StudioPanel` keeps a `coverRevision` counter that bumps on a successful cover regen/upload; `StudioArticle` threads it into `coverTag = <updatedAt>-<coverRevision>` and builds `coverSrc` from it, so `imageSrc` changes on every regen and the paint effect re-runs/re-fetches |
| 2 | P3 | `target: 'asset'` regen dropped the recorded `format`/`style` and mapped `cards` to the illustration default | the asset branch now carries `kind` (including `cards`), `format` and `style` from the producing production's recorded job into `runners.image` (cards renders through the illustration job with the same presets) and into the new `image` production's `outputJson`; the CLI test asserts the forwarded `format`/`style`/job mapping and the recorded `kind: 'cards'` |

Verification: `tsc` cli + board 0; biome clean (4 files); CLI desk routes 38 pass / 0 fail; board desk 156 pass / 0 fail;
`bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (64 s); `spur task gate 0558 light` PASS (15 files, 6 checks).

#### Review remediation #4 — findings from the fresh run's review #1 (2026-12-18)

The fresh run's review #1 returned PARTIAL (both round-3 residuals verified resolved) with two new findings; both fixed:

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | In-place figure and gallery regen kept the old bitmap on screen (only the cover compositor had a revision tag) | `StudioPanel` now keeps a per-filename `assetRevisions` map (`bumpAsset`) and passes a revision-aware `fileUrl` (`?v=<n>`) to StudioArticle and StudioImage; every successful cover/asset/figure regen and upload bumps the file it rewrote, so the compositor, figure strip, gallery thumbnails and lightbox reload. The cover-only `coverRevision` state is replaced by this shared mechanism |
| 2 | P3 | `target: 'cover'` regen dropped the recorded/picked `format`/`style` | `DeskRegenSchema` accepts optional `format`/`style` (1–80) for cover/asset regen; the cover branch resolves them request → recorded cover job → stored `coverJson`, forwards them to `runners.image`, records them on the `cover` production and persists them on `coverJson`; `DeskClient.regen` carries them; the panel's per-asset cover re-render forwards the asset's recorded format/style |

Small advisories also taken: runner throws in the cover/asset branches answer 400 `desk.produce.failed`; a successful cover regen clears the
transient uploaded preview; a local file-read failure in `uploadCover` no longer rejects unhandled; a refused revise keeps the operator's
quote/instruction; `docs/04_DESIGN.md` and the client comments name `asset` and fix the `undo` ordering note.

Verification: `tsc` cli + board 0; biome clean; CLI desk routes 38 pass / 0 fail; board desk 156 pass / 0 fail; `bun scripts/build-board.ts` 0;
`installed-board.test.ts` E2E 26 pass / 0 fail (145 s); `spur task gate 0558 light` PASS (15 files, 6 checks).

#### Review remediation #5 — findings of run c16e1893's review #1 (2026-12-18)

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | `planAndProduce` and `produceImageJob` rewrite the deterministic `cover-raw.png` / `figure-N.png` / `card-N.png` in place without bumping their revision, so a second produce left the compositor, figure strip and gallery on the previous bitmap | `StudioPanel` adds an `assetEpoch` counter included in every `studioFileUrl` (`?v=<epoch>-<revision>`); `planAndProduce` and `produceImageJob` bump it on a successful produce, so all listed images reload even when a produce rewrote an existing filename |

Verification: `tsc` board 0; biome clean; board desk 156 pass / 0 fail; CLI desk routes 38 pass / 0 fail; `bun scripts/build-board.ts` 0;
`installed-board.test.ts` E2E 26 pass / 0 fail (170 s); `spur task gate 0558 light` PASS (15 changed files, 6 checks).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-editorial-view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-editorial-view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS) |
| R3 | MET | apps/board/src/desk/studio-panel.tsx:79, apps/board/src/desk/studio-panel.tsx:161, apps/board/src/desk/studio-panel.tsx:201, apps/board/src/desk/studio-article.tsx:258, apps/board/src/desk/studio-article.tsx:558, apps/board/src/desk/studio-article.tsx:621, apps/cli/src/desk/schemas.ts:223, apps/cli/src/board/desk.ts:971, apps/cli/src/board/desk.ts:989 |
| R4 | MET | apps/board/src/desk/studio-panel.tsx:254, apps/board/src/desk/studio-panel.tsx:263, apps/board/src/desk/studio-image.tsx:99, apps/board/src/desk/studio-image.tsx:134, apps/board/src/desk/studio-image.tsx:241, apps/board/src/desk/studio-image.tsx:267, apps/cli/src/board/desk.ts:921 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-editorial-view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/desk/schemas.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/studio-editorial-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/desk/schemas.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.2, §2.3)
- Approved static prototype: `docs/design/prototypes/kk-desk/studio-editorial.html`
- Live backend seams: `apps/cli/src/board/desk.ts:452-466,880`, `apps/cli/src/desk/schemas.ts:57-65,220-229`

### History

- 2026-12-18T01:01:27.383Z todo → wip (system)
- 2026-12-18T03:19:44.231Z wip → testing (system)
- 2026-12-18T03:19:45.933Z testing → done (system)

