---
schema_version: 1
name: Channel-aware Studio Publish drawer and dynamic VoiceInsights platform catalog
status: todo
template: feature-impl
created_at: 2026-12-08T00:07:32.548Z
updated_at: "2026-12-08T00:15:55.093Z"
feature_id: G867
priority: P2
tags:
  - kk-desk
  - board
  - studio
  - publish
  - G867
estimate_hours: 5

dependencies: ["0519"]
---

## 0521. Channel-aware Studio Publish drawer and dynamic VoiceInsights platform catalog

### Background

Implements R4 (channel-aware Studio Publish drawer with live bot readiness, dummy/draft/live mode selection, and receipt links) and the Board UI half of R1 (dynamic manifest-driven platform selector in VoiceInsights) for feature G867. Current-tree premises: apps/board/src/desk/studio-panel.tsx:307-314 currently triggers a bare Publish (draft) button; apps/board/src/desk/voice-insights.tsx:179 currently hardcodes ['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']; apps/cli/src/desk/schemas.ts:169-175 defines strict DeskPublishSchema; apps/board/src/shared/board.css owns scoped .kk-board-desk rules over --color-spur-* tokens; docs/design/kk-desk-bot-readiness-readback.md §5–§6 locks the PublishDrawer design and gate checks. Depends on task 0519 (Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API).

**Refine corrections (2026-12-07):**
- Confirmed `DeskPublishSchema` (`apps/cli/src/desk/schemas.ts:169-175`) is `.strict()` and takes `channels` as a comma-separated string (`z.string().max(400).optional()`); `PublishDrawer` must join selected channel IDs with `,` and pass the `mode` field added in `0519` (`dummy` | `draft` | `live`) alongside `live: mode === 'live'`.

### Requirements

- [ ] R1. Create apps/board/src/desk/publish-drawer.tsx (on @gobing-ai/spur/board/ui + DaisyUI + --color-spur-* tokens) mounted from studio-panel.tsx showing per-channel bot readiness badges from client.channels(), a bot refresh button calling client.refreshBot(), target channel checkboxes, dummy/draft/live mode selection (dummy default), and links to recorded publish receipts.
- [ ] R2. Update apps/board/src/desk/voice-insights.tsx:179 to populate its platform selector dynamically from client.channels() (defaulting to canonical 'xhs'/'wechatmp' fallback while loading) and ensure every mutating control in PublishDrawer and VoiceInsights disables cleanly when disabled (board.actions.enabled is false).
- [ ] R3. Add unit tests for PublishDrawer view/state helpers and dynamic platform selection, rebuild with bun scripts/build-board.ts, and pass bun run gate (>= 90% per-file coverage, Biome lint, typecheck, rules).

### Acceptance Criteria

- [ ] AC1 — Channel-aware Studio Publish drawer with bot readiness, mode selection, and receipt links

```gherkin
Scenario: R4 Channel-aware Studio Publish drawer with bot readiness, mode selection, and receipt links
  Given an operator opens the Publish drawer for an item in Media Desk Studio
  When GET /api/desk/channels returns live channel and bot readiness
  Then the drawer displays per-channel readiness badges, a bot refresh action, dummy, draft, and live mode selection, and links to recorded publish receipts
  And mutating controls disable gracefully when board.actions.enabled is false
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Surface live kk bot readiness, safe dummy/draft/live mode selection, and publish receipt links directly in Studio so operators verify channel login state before publishing.
WHERE: new apps/board/src/desk/publish-drawer.tsx, updated apps/board/src/desk/{studio-panel.tsx,voice-insights.tsx,view.ts}, apps/board/src/shared/board.css (.kk-board-desk token-only), apps/board/tests/.
Contracts: uses only @gobing-ai/spur/board/ui + DaisyUI + var(--color-spur-*); zero direct fetch; dummy is the default mode; live mode passes live: true to POST /api/desk/publish; all write controls lock when disabled is true.
Authority: ADR-022 (live is launch-only), ADR-069, docs/design/kk-desk-bot-readiness-readback.md §5–§6.

### Plan

1. Write failing view/client tests for channel readiness formatting, publish payload mode mapping (dummy/draft/live), and receipt link extraction.
2. Implement apps/board/src/desk/publish-drawer.tsx, wire it into studio-panel.tsx, update voice-insights.tsx to read dynamic channels, and add minimal scoped .kk-board-desk rules to board.css.
3. Run bun scripts/build-board.ts and bun run gate until all tests, coverage (>= 90% per file), lint, and rules pass.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
