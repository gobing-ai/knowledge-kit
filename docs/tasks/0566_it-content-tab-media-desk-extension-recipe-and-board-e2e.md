---
schema_version: 1
name: IT Content tab, Media Desk extension recipe and Board E2E
status: todo
template: feature-impl
created_at: 2026-12-21T22:31:49.808Z
updated_at: "2026-12-21T22:32:31.515Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk
  - ui
  - e2e

dependencies: ["0563", "0564", "0565"]
---

## 0566. IT Content tab, Media Desk extension recipe and Board E2E

### Background

Implements: R1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs; R3 — IT Content picks one run by its content folder and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R9 — Starting a new IT Content run from a brief; R10 — The Media Desk extension recipe is documented

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §3, §6, §8.
- Depends on: Article run projector and /api/articles read routes; Article-family action kinds and kk article edit verb; Shared run console and Daily AI News tab in Media Desk.

### Requirements

- [ ] R1. `itc-tab.tsx` lists run folders from `/api/articles` (slug, title, updated, state; newest first), selects via `#tab=itc&slug=`, and feeds the shared console through a `fromArticleDigest` adapter.
- [ ] R2. Article routine buttons (generate/resume, publish dry-run/live, retry, re-check, edit/revert draft) and a "New run from brief" form map to the article action kinds; the new folder becomes selected after launch.
- [ ] R3. The design satellite §6 recipe is confirmed against the shipped files (paths and test names corrected if they moved).
- [ ] R4. One browser E2E through Spur Board opens both tabs, picks a date and a folder, opens every pane, previews (does not launch) a publish action and verifies hash reload; it leaves a repeatable artifact (screenshots + JSON transcript).
- [ ] R5. `bun run gate` passes.

### Acceptance Criteria

- [ ] AC1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs
- [ ] AC2 — IT Content picks one run by its content folder and shows its status header
- [ ] AC3 — Run detail exposes a stage timeline and artifact browser for debugging
- [ ] AC4 — Verification pane shows gate verdicts and per-channel publish outcomes
- [ ] AC5 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [ ] AC6 — Starting a new IT Content run from a brief
- [ ] AC7 — The Media Desk extension recipe is documented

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

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G88

### History
