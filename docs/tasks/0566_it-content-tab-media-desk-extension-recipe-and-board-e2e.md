---
schema_version: 1
name: IT Content tab, Media Desk extension recipe and Board E2E
status: done
template: feature-impl
created_at: 2026-12-21T22:31:49.808Z
updated_at: "2026-12-22T05:30:30.818Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk
  - ui
  - e2e

dependencies: ["0563", "0564", "0565"]
done_forced: "false"
done_reason: unforced close
---

## 0566. IT Content tab, Media Desk extension recipe and Board E2E

### Background

Implements: R1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs; R3 — IT Content picks one run by its content folder and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R9 — Starting a new IT Content run from a brief; R10 — The Media Desk extension recipe is documented

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §3, §6, §8.
- Depends on: Article run projector and /api/articles read routes; Article-family action kinds and kk article edit verb; Shared run console and Daily AI News tab in Media Desk.

### Requirements

- [x] R1. `itc-tab.tsx` lists run folders from `/api/articles` (slug, title, updated, state; newest first), selects via `#tab=itc&slug=`, and feeds the shared console through a `fromArticleDigest` adapter.
- [x] R2. Article routine buttons (generate/resume, publish dry-run/live, retry, re-check, edit/revert draft) and a "New run from brief" form map to the article action kinds; the new folder becomes selected after launch.
- [x] R3. The design satellite §6 recipe is confirmed against the shipped files (paths and test names corrected if they moved).
- [x] R4. One browser E2E through Spur Board opens both tabs, picks a date and a folder, opens every pane, previews (does not launch) a publish action and verifies hash reload; it leaves a repeatable artifact (screenshots + JSON transcript).
- [x] R5. `bun run gate` passes.

### Acceptance Criteria

- [x] AC1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs
- [x] AC2 — IT Content picks one run by its content folder and shows its status header
- [x] AC3 — Run detail exposes a stage timeline and artifact browser for debugging
- [x] AC4 — Verification pane shows gate verdicts and per-channel publish outcomes
- [x] AC5 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [x] AC6 — Starting a new IT Content run from a brief
- [x] AC7 — The Media Desk extension recipe is documented

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

- Approach: thin family adapter over the shared console; form validates slug client-side but the server is the authority.
- Rejected: a separate IT Content shell.
- Invariants: no live publish in E2E; fixtures under the works test scratch, not real runs.

### Plan

1. Adapter view tests (missing receipts, unfrozen bundle).
2. Tab + form + client.
3. Recipe confirmation in design doc.
4. Browser E2E + artifact.
5. Gate.

### Solution

IT Content interim console tab for Media Desk (G88/0566).

- `apps/board/src/desk/itc-tab.tsx` (new): run picker `<select id="desk-itc-slug">` fed by `/api/articles` (newest first, `slug · state · title`), routed via `#tab=itc&slug=`; polls while a run is running; renders the shared `RunConsole` through `fromArticleDigest`. `NewRunForm` validates slug/brief (`briefFormError`), previews then launches `article-new` with the token, and selects the new folder once the list reports it.
- `apps/board/src/desk/console-view.ts`: `articleWindowRow`, `fromArticleDigest` (worst-of window status, judge gate, draft editable only at `stage === 'draft'`), `briefFormError`.
- `apps/board/src/desk/view.ts`: export `RUN_SLUG` for the form validator.
- `apps/board/src/desk/index.tsx`: `case 'itc'` renders `ItcTab`.
- `apps/cli/src/board/reader.ts` (fix): the day/article console contexts ignored the configured works root; `BoardRoutingOptions.worksDir` now threads through all five contexts and the served handler passes `resolveWorksDir()`.
- Docs: `docs/design/kk-desk-interim-consoles.md` §6 recipe matched to the shipped files plus the works-root rule; `docs/04_DESIGN.md` itc picker/new-run note; design index row → shipped (G88).
- Tests: `apps/board/tests/desk/itc-view.test.ts` (adapter + form failure list, written before the code); `apps/board/tests/installed-board.test.ts` G88/0566 browser E2E (plane-off picker, deep link, every pane, live-publish preview without launch, new-run form, hash reload; artifacts under `.works/test-artifacts/g88/`); `apps/cli/tests/commands/news-digest-push-inproc.test.ts` drives `kk news digest --push` refusals/dry-run in process (restores `content.ts` per-file coverage that 7e910f87b's move dropped below 90%).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/board/src/desk/itc-tab.tsx ItcTab picker + fromArticleDigest in console-view.ts; apps/board/tests/desk/itc-view.test.ts 11 pass |
| R2 | MET | itc-tab.tsx NewRunForm (article-new preview→launch, selects new slug); routine rows from shared RunConsole; E2E previews publish after-generate and creates zig-build |
| R3 | MET | docs/design/kk-desk-interim-consoles.md §6 rows name shipped files and tests |
| R4 | MET | apps/board/tests/installed-board.test.ts "Media Desk IT Content interim console (G88/0566)" 28/28 pass; artifacts .works/test-artifacts/g88/itc-console.json, itc-console-preview.png, itc-console-created.png |
| R5 | MET | bun run gate exit 0: 7628 tests, 0 fail, all files ≥90% coverage |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | e2e | daily + itc tabs routable by hash (0565 + 0566 E2E) |
| AC2 | MET | e2e | picker selects run by folder; header 'all clear' 2/2 — apps/board/tests/installed-board.test.ts "Media Desk IT Content interim console (G88/0566)" 28/28 pass; artifacts .works/test-artifacts/g88/itc-console.json, itc-console-preview.png, itc-console-created.png |
| AC3 | MET | e2e | timeline draft/publish and artifact browser judge/draft panes opened in E2E |
| AC4 | MET | e2e | Verification shows PASS (MEDIUM, 0.8), check 2/2 ok, medium-pub link |
| AC5 | MET | e2e | live publish previewed with guarded token + typed confirm; exactly one article-publish POST, no launch |
| AC6 | MET | e2e | new-run form launches article-new; request.json in works; reload selects zig-build |
| AC7 | MET | doc | docs/design/kk-desk-interim-consoles.md §6 recipe + works-root rule |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | gate | — | bun run gate exit 0, 7628 pass 0 fail |
| P4 | installed-board e2e | — | 28 pass 0 fail |

### References

- Feature: G88

### History

- 2026-12-22T05:30:20.048Z todo → wip (system)
- 2026-12-22T05:30:30.244Z wip → testing (system)
- 2026-12-22T05:30:30.715Z testing → done (system)

