---
schema_version: 1
name: Upgrade Media Desk Ideas tab with format-aware capture, URL harvest, and collapsible Reference Inbox
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.014Z
updated_at: "2026-12-07T20:54:44.627Z"
feature_id: G865
priority: P1
tags:
  - desk
  - board-ui
  - ideas
estimate_hours: 5

dependencies: ["0511", "0513"]
---

## 0514. Upgrade Media Desk Ideas tab with format-aware capture, URL harvest, and collapsible Reference Inbox

### Background

Implements R6 (Ideas tab provides format-aware capture, URL harvesting, and a collapsible Reference Inbox). Currently `apps/board/src/desk/ideas-panel.tsx` ignores URL capture (never calls `/api/desk/capture-url`), resets form inputs before checking mutation success, lacks `output_type` selection or template hints, shows `0 related · similarity 1` on singletons and duplicate streak chrome, and renders the 25-row `.works/kk.db` news feed (`Collect inbox`) prominently above empty user ideas without an **Attach as reference** action.

Rubric: E2 D1 L2 C1 R1 = 7 -> decompose (distinct frontend Ideas tab slice).

### Requirements

- [ ] R1. Add an `output_type` selector (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) and template hint to the capture bar in `apps/board/src/desk/ideas-panel.tsx`, route URL inputs to `POST /api/desk/capture-url` in `apps/board/src/desk/index.tsx`, and reset the form only when `onCreate` succeeds.
- [ ] R2. Display `output_type` badges, tag/reference counts, and clean clustering (hide similarity/0-related noise on singleton clusters) on durable user idea cards, and remove duplicate streak text below the capture bar.
- [ ] R3. Demote `Collect inbox` into a collapsible **Reference Inbox** section with search/source filter, promoted/attached indicators, **New idea from reference** (with chosen `output_type`), and **Attach as reference** (appending to an existing idea's `refs[]`).
- [ ] R4. Rebuild Board bundles (`bun scripts/build-board.ts`) and verify desktop + mobile layout, theme parity, and interactive flows in `apps/board/tests/` (unit + Chromium E2E).

### Acceptance Criteria

- [ ] AC1 — Ideas tab provides format-aware capture, URL harvesting, and a collapsible Reference Inbox

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Keep `IdeasPanel` presentational over `view.ts` projections and `DeskClient` actions, introducing minimal local UI state for selected `output_type`, inbox collapse toggle (collapsed by default when user ideas exist), and target idea picker for **Attach as reference**.
Rejected: Auto-hiding `Collect inbox` completely (operators still need quick news-pool reference attachment without switching tabs).
Invariants: All controls use `@gobing-ai/spur/board/ui` + `--color-spur-*` tokens in `board.css` with zero horizontal overflow.

### Plan

1. Update `apps/board/src/desk/ideas-panel.tsx`, `index.tsx`, `client.ts`, and `view.ts` for format-aware capture, URL harvest routing, clean cards, and collapsible Reference Inbox.
2. Update scoped styles in `apps/board/src/shared/board.css` and rebuild with `bun scripts/build-board.ts`.
3. Add unit tests and Chromium E2E layout/interaction assertions in `apps/board/tests/`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
