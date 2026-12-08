---
schema_version: 1
name: Upgrade Media Desk Ideas tab with format-aware capture, URL harvest, and collapsible Reference Inbox
status: done
template: feature-impl
created_at: 2026-12-07T20:53:55.014Z
updated_at: "2026-12-08T01:27:29.542Z"
feature_id: G865
priority: P1
tags:
  - desk
  - board-ui
  - ideas
estimate_hours: 5

dependencies: ["0511", "0513"]
done_forced: "false"
done_reason: unforced close
---

## 0514. Upgrade Media Desk Ideas tab with format-aware capture, URL harvest, and collapsible Reference Inbox

### Background

Implements R6 (Ideas tab provides format-aware capture, URL harvesting, and a collapsible Reference Inbox). Currently `apps/board/src/desk/ideas-panel.tsx:67-160` ignores URL capture (never calls `/api/desk/capture-url` in `apps/board/src/desk/index.tsx:149-152`), resets form inputs synchronously before awaiting `onCreate` (`ideas-panel.tsx:72-73`), lacks `output_type` selection or template hints, renders `0 related · similarity 1` on singleton clusters (`ideas-panel.tsx:110-115`) plus duplicate streak text (`L88-90`), and renders the 25-row `.works/kk.db` news feed (`Collect inbox`) prominently above empty user ideas without an **Attach as reference** action.

**Refine corrections (2026-12-07)**
- `apps/board/tests/installed-board.test.ts:1109-1178` waits on `.kk-desk-inbox > li` and asserts `.kk-desk-capture .input` gap + inbox alignment immediately on opening `#tab=ideas` (after `seedDeskItem()` creates 1 desk idea!). Because Reference Inbox defaults collapsed when `ideas.length > 0`, `installed-board.test.ts` must click the Reference Inbox toggle (`[data-testid="ref-inbox-toggle"]`) before checking `.kk-desk-inbox > li` layout, and the capture-bar layout check must allow for the new `output_type` `<select>` before `.input[name="title"]`.
- `apps/board/tests/installed-board.test.ts:1058-1064` checks empty-workbench state when `ideas.length === 0`; defaulting Reference Inbox expanded when `ideas.length === 0` keeps the empty-workbench path visible while keeping user ideas dominant once captured.

Rubric: E2 D1 L2 C1 R1 = 7 -> decompose (distinct frontend Ideas tab slice).

### Requirements

- [x] R1. Add an `output_type` selector (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) and template hint to the capture bar in `apps/board/src/desk/ideas-panel.tsx`, route trimmed `https?://` title inputs to `POST /api/desk/capture-url` in `apps/board/src/desk/index.tsx`, and reset form inputs only when `onCreate` resolves `true`.
- [x] R2. Display `output_type` badges, tag/reference counts, and clean clustering (hide `0 related · similarity 1` noise on singleton clusters) on durable user idea cards, and remove the duplicate `<p className="kk-desk-streak">` below the capture bar.
- [x] R3. Demote `Collect inbox` into a collapsible **Reference Inbox** section (expanded when `ideas.length === 0`, collapsed by default when `ideas.length > 0`, toggled via accessible `<button aria-expanded>`) with search/source filter, promoted/attached indicators, **New idea from reference** (carrying chosen `output_type`), and **Attach as reference** (appending a deduped `DeskRef` onto an existing idea's `refs[]`).
- [x] R4. Rebuild Board bundles (`bun scripts/build-board.ts`) and verify desktop + mobile (`max-width: 960px`) layout, light/dark `--color-spur-*` theme parity, and interactive flows in `apps/board/tests/` (unit + Chromium E2E).

**Out of scope / non-goals:**
- Full UI/UX redesign of Content, Schedule, Insights, Styles, and format-adaptive Studio tabs (owned by `G868`).

### Acceptance Criteria

- [x] AC1 — Ideas tab provides format-aware capture, URL harvesting, and a collapsible Reference Inbox

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T22:54:59.179Z

- **How does the capture bar detect URLs vs plain ideas?** In `DeskModule.createItem` (`apps/board/src/desk/index.tsx`), if `/^https?:\/\//i.test(title.trim())` it calls `client.post('capture-url', { url: title.trim(), outputType, templateId })`; otherwise it calls `client.op({ op: 'item.create', title, body, outputType, templateId })`. It returns `Promise<boolean>` so `IdeasPanel` clears the inputs only on `true`.
- **How is the Reference Inbox toggle implemented cleanly across themes and Chromium?** An accessible `<button type="button" aria-expanded={inboxOpen} data-testid="ref-inbox-toggle">` controlling the list visibility (default `ideas.length === 0`, updating cleanly on user toggle without browser-inconsistent `<details>` styling).
- **How does Attach as reference avoid duplicate links?** A pure helper `appendDeskRef(existingRefs, inboxItem)` in `apps/board/src/desk/view.ts` deduplicates by `(kind, itemId)` or `url` before issuing `client.op({ op: 'item.update', id: ideaId, patch: { refs } })`.

### Design

**Approach:**
1. **Types & pure helpers (`apps/board/src/desk/{client.ts,view.ts}`):**
   - Expose `outputType`, `templateId`, `refsJson` on `DeskState.items` and `DeskViewItem`; add `parseRefs(refsJson)`, `appendDeskRef(existing, inboxItem)`, and `OUTPUT_TYPE_LABELS` (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) in `view.ts`.
   - Keep `clusterIdeas` unchanged for multi-item clusters, and render cluster metadata in `IdeasPanel` only when `cluster.members.length > 0`.
2. **Capture & Reference Inbox UI (`apps/board/src/desk/{ideas-panel.tsx,index.tsx}`):**
   - Update `IdeasPanelProps`: `onCreate: (input: { title: string; body: string; outputType: DeskOutputType }) => Promise<boolean>`, `onPromote: (item: InboxItem, outputType: DeskOutputType) => Promise<void>`, `onAttachRef: (ideaId: string, item: InboxItem) => Promise<void>`.
   - Capture form: `outputType` `<select aria-label="Output type">`, title/URL `<input>`, optional notes `<input>`, `Capture` `<Button>`, plus a concise template hint line for the selected `outputType`.
   - Reference Inbox: header with count badge + search/source filter + `<button type="button" aria-expanded={open} data-testid="ref-inbox-toggle">`; each inbox row renders title, truncated URL (`title` tooltip), **Attach as reference** (target idea `<select>` + button when `ideas.length > 0`), and **New idea** (`onPromote(item, selectedType)`), marking rows already referenced or promoted.
3. **CSS & build (`apps/board/src/shared/board.css`):**
   - Update `.kk-board-desk .kk-desk-capture` to `grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr) auto;` (collapsing cleanly to `minmax(0, 1fr)` under `@media (max-width: 960px)`), style `.kk-desk-ref-inbox` / `.kk-desk-idea-badges` strictly with `--color-spur-*` tokens and zero Biome `noDescendingSpecificity` warnings.

**Upstream assumptions (`0511`, `0513`):**
- Assumes `0511` fixed `client.ts`/`view.ts` base payload parity (`createdAt`, `outputJson`, `archived`).
- Assumes `0513` exposed `outputType` & `refs` on `/api/desk/ops`, `/api/desk/capture-url`, and `/api/desk/state`.

**Rejected alternatives & anti-patterns:**
- Using `<details>/<summary>` for Reference Inbox (inconsistent focus/chevron styling across themes).
- Never pass direct `fetch` or raw HTML; all mutations stay on `createDeskClient` with `X-KK-Action: 1`.

### Plan

1. Add `outputType`, `templateId`, `refsJson`, `parseRefs`, `appendDeskRef`, and `OUTPUT_TYPE_LABELS` in `apps/board/src/desk/{client.ts,view.ts}` with unit tests in `apps/board/tests/desk/view.test.ts` and `client.test.ts`.
2. Update `apps/board/src/desk/ideas-panel.tsx` and `apps/board/src/desk/index.tsx` for `output_type` capture, URL harvest routing, error-safe form reset, clean idea cards (no singleton `0 related` noise or duplicate streak line), and collapsible Reference Inbox (**New idea from reference** + **Attach as reference**).
3. Update `apps/board/src/shared/board.css` for the 4-track capture bar and Reference Inbox controls, rebuild with `bun scripts/build-board.ts`, update `apps/board/tests/installed-board.test.ts` to toggle Reference Inbox open for layout checks, and run `bun run lint`, `bun run test`, and `apps/board/tests/installed-board.test.ts`.

### Solution

The Ideas tab is now format-aware, the capture form cannot lose text on a refusal, and the Collect
inbox became a collapsible Reference Inbox.

**Pure projections (`apps/board/src/desk/view.ts`, `client.ts`)**
- `captureRoute(title)` decides harvest-vs-create from a trimmed `http(s)://` title.
- `parseRefs` / `hasRef` / `appendDeskRef` implement the deduped `desk-idea/v1` reference append
  (identity `(kind,itemId)`, or the URL when the row carries one); `DeskViewItem`/`DeskState` gained
  `outputType` and `refsJson`, and `OUTPUT_TYPE_LABELS`/`DESK_OUTPUT_TYPES` mirror the CLI registry.

**Ideas panel (`apps/board/src/desk/ideas-panel.tsx`)**
- Capture bar: `output_type` `<select aria-label="Output type">` first, then title, notes and the
  button, plus a template hint line. Title/notes are controlled, and the form clears only when the
  shell reports success (`onCreate` returns `Promise<boolean>`).
- Idea cards show output-type / tag / reference badges; the `0 related · similarity 1` block renders
  only for real clusters, and the duplicate streak line below the capture bar is gone (the hero KPI
  is the single statement).
- `Collect inbox` is now a **Reference Inbox**: an accessible
  `<button aria-expanded data-testid="ref-inbox-toggle">` with a count badge, search + source filter,
  promoted/attached markers, **New idea** (carrying the selected output type) and **Attach as
  reference** (target idea `<select>` + button). It defaults to expanded while the workbench has no
  ideas and collapsed once it does, and an operator click overrides that default for the visit.

**Shell (`apps/board/src/desk/index.tsx`)**
- `capture` routes through `captureRoute`: URLs post to `/api/desk/capture-url` (server holds the
  SSRF guards), anything else posts `item.create` with the chosen `outputType`; `run()` now returns
  `boolean` so a refusal leaves the inputs intact.
- `promoteInboxItem(item, outputType)` creates an idea carrying a `collect` ref;
  `attachReference(ideaId, item)` appends the deduped ref through `item.update`.

**Styles (`apps/board/src/shared/board.css`)**: 4-track capture bar with a full-width hint row,
badge rows, Reference Inbox toggle/filters/attach cluster — all `--color-spur-*` tokens, stacking
under `max-width: 960px`.

**Tests:** `apps/board/tests/desk/view.test.ts` (routing, ref parsing/append/dedupe),
`apps/board/tests/installed-board.test.ts` (Chromium: capture bar leads with the type select, the
inbox is opened when collapsed, both actions per row stay inside the shell, single streak statement).
`bun run build` rebuilt the Board bundles.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — `output_type` selector + template hint, trimmed `https?://` routed to `/api/desk/capture-url`, form resets only on success | MET | `apps/board/src/desk/ideas-panel.tsx:143` (select first in the bar), `:110` (`onCreate` boolean gates the reset), `apps/board/src/desk/view.ts:114` (`captureRoute`), `apps/board/src/desk/index.tsx:159` (harvest vs create); tests `apps/board/tests/desk/view.test.ts` (routing), `apps/board/tests/installed-board.test.ts` (Chromium: the select leads the bar, layout inside the shell) |
| R2 — output-type / tag / ref badges, no singleton `0 related · similarity 1`, duplicate streak line removed | MET | `apps/board/src/desk/ideas-panel.tsx:200` (badges), `:203` (cluster meta only when `members.length > 0`), streak line deleted; `apps/board/tests/installed-board.test.ts:1077` asserts the single `Capture streak 0` statement |
| R3 — collapsible Reference Inbox with search/source filter, promoted/attached markers, New idea + Attach as reference (deduped) | MET | `apps/board/src/desk/ideas-panel.tsx:72` (default follows settled data, operator override), `:242` (accessible toggle), `:338` (attach), `apps/board/src/desk/view.ts:153` (`appendDeskRef` dedupe), `apps/board/src/desk/index.tsx:198`; tests `apps/board/tests/desk/view.test.ts` (parse/append/hasRef) and `apps/board/tests/installed-board.test.ts:1121-1131` (Chromium opens the collapsed inbox; both actions visible), `:1150` (the select leads the bar), `:1253` (both themes) |
| R4 — rebuilt bundles, desktop + mobile layout, theme parity, unit + Chromium E2E | MET | `bun run build` (bundle rebuild), `apps/board/src/shared/board.css:1416,1434` (4-track capture bar + inbox controls, mobile rule at the `960px` block), `apps/board/tests/installed-board.test.ts` (both themes, narrow viewport suite, desk layout assertions) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Ideas tab provides format-aware capture, URL harvesting and a collapsible Reference Inbox | MET | test | `apps/board/tests/installed-board.test.ts` (Chromium, both themes) + `apps/board/tests/desk/view.test.ts` (routing/refs) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- Upstream dependencies: `0511` (`client.ts`/`view.ts` base parity), `0513` (`outputType`/`refs` API & templates)
- Related future feature: `G868` (full 5-tab + Studio UI/UX overhaul)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History

- 2026-12-08T01:24:21.735Z todo → wip (system)
- 2026-12-08T01:27:28.450Z wip → testing (system)
- 2026-12-08T01:27:29.538Z testing → done (system)

