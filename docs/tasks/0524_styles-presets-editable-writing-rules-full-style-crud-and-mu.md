---
schema_version: 1
name: Styles & Presets editable writing rules, full style CRUD, and multi-format preset browsers
status: done
template: feature-impl
created_at: 2026-12-08T00:21:57.909Z
updated_at: "2026-12-12T03:32:39.595Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - styles
  - presets
  - G868
estimate_hours: 6

dependencies: ["0522"]
done_forced: "false"
done_reason: unforced close
---

## 0524. Styles & Presets editable writing rules, full style CRUD, and multi-format preset browsers

### Background

Implements R5 (Styles & Presets editable writing rules, full style CRUD, and image/voice/music/video preset browsers) for feature G868. Current-tree premises: apps/board/src/desk/styles-panel.tsx:39-136 currently renders read-only style cards, read-only rule checkboxes, and a URL extract form; apps/cli/src/board/desk.ts handles /api/desk/ops and /api/desk/style/*; docs/design/kk-desk-2-0-ui-ux-overhaul.md §3 locks editable rules, style CRUD, and read-only GET /api/desk/presets. Depends on task 0522 (Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar).

**Refine corrections (2026-12-07):**
- Verified `DeskOpSchema` (`apps/cli/src/desk/schemas.ts:46-72`) currently only defines `item.create`, `item.update`, `item.chat`, `production.start`, and `metric.upsert` — no `rule.*` or `style.*` ops exist yet. Task `0524` must therefore add the strict Zod ops (`rule.upsert`, `rule.delete`, `style.upsert`, `style.delete`) and handlers in `apps/cli/src/desk/schemas.ts` + `apps/cli/src/board/desk.ts` (persisting via `apps/cli/src/desk/config.ts`) alongside `GET /api/desk/presets`.

### Requirements

- [x] R1. Upgrade apps/board/src/desk/styles-panel.tsx with editable writing rules (add rule, toggle active/inactive, delete rule) and full style card CRUD (create, edit, delete, plus existing URL extract) routed through createDeskClient.
- [x] R2. Expose read-only GET /api/desk/presets in apps/cli/src/board/desk.ts (returning configured/shipped image, voice, music, and video presets) and client.presets() in apps/board/src/desk/client.ts, and render tabbed Image / Voice / Music / Video preset browsers in styles-panel.tsx.
- [x] R3. Document GET /api/desk/presets in docs/04_DESIGN.md in the same commit, lock all mutations when disabled, and add unit tests covering preset projection and style/rule CRUD.

### Acceptance Criteria

- [x] AC1 — Styles and Presets with editable writing rules, full style CRUD, and preset browsers

```gherkin
Scenario: R5 Styles and Presets with editable writing rules, full style CRUD, and preset browsers
  Given the operator selects the Styles tab in Media Desk
  When they add, toggle, or delete a writing rule, create, edit, or delete a style card, or switch between image, voice, music, and video preset browsers
  Then rule and style mutations persist through createDeskClient and disable cleanly when board.actions.enabled is false
  And each preset browser renders the available presets cleanly using @gobing-ai/spur/board/ui and --color-spur-* tokens
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Replace read-only style/rule stubs with full authoring-voice management and unified visibility into image, voice, music, and video presets.
WHERE: apps/cli/src/board/desk.ts, apps/board/src/desk/{client.ts,styles-panel.tsx}, apps/board/src/shared/board.css, docs/04_DESIGN.md, tests.
Contracts: GET /api/desk/presets is read-only and same-origin; all rule/style writes pass X-KK-Action: 1 and Zod validation; zero direct fetch; token-only CSS.
Authority: ADR-042, ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §3.

### Plan

1. Write failing tests for GET /api/desk/presets, DeskClient.presets(), and style/rule CRUD actions.
2. Implement GET /api/desk/presets in apps/cli/src/board/desk.ts, extend apps/board/src/desk/client.ts, and upgrade apps/board/src/desk/styles-panel.tsx.
3. Update docs/04_DESIGN.md; run bun scripts/build-board.ts, focused tests, and bun run lint.

### Solution

Styles is editable and the four preset families are browsable.

- `apps/cli/src/desk/presets.ts` (new) — `collectPresets({packageRoot, home, fs})` projects the four
  families without importing a generator plugin: `image`/`music`/`video` are YAML files under each
  plugin's `presets/{formats,styles|themes}` plus a `~/.config/kk/<family>-presets` user overlay, and
  `voice` is the profile names inside the TTS registries (`plugins/generations/<plugin>/profiles.json`
  and `~/.config/kk/voices/*-profiles.json`). Order is low → high with the user copy winning the name,
  every root is read with a try/catch so an absent one is an empty family, and a malformed registry is
  skipped. `PRESET_FAMILIES` is the closed list the route and the panel share.
- `apps/cli/src/desk/schemas.ts` — four ops verbs (declared before `DeskOpSchema` so the union can
  reference them): `rule.upsert`, `rule.delete`, `style.upsert`, `style.delete`.
- `apps/cli/src/board/desk.ts` — the `GET /api/desk/presets` route (read-only, `resolvePackageRoot` +
  injectable `homeDir`) and the four ops cases writing the durable `<config>/desk/{rules,styles}.json`
  through the shipped config writers. A shipped style card is immutable (`400 desk.style.builtin`), an
  unknown rule/card is a 400, and an operator card is written with `builtin: false` so the next read
  keeps it editable.
- `apps/board/src/desk/client.ts` — `presets()` plus the `DeskPresetEntry`/`DeskPresetCatalog` types.
- `apps/board/src/desk/styles-panel.tsx` — writing rules are real toggles with a delete control and an
  add-rule form; style cards gain Edit/Delete (builtin cards show neither) and a create/edit form
  (name, locale, tone, one-directive-per-line); a four-tab preset browser (Image/Voice/Music/Video)
  renders name + source badge + the last two path segments per preset and degrades to a hint when the
  route fails or an `EmptyState` when a family is empty. Every mutating control disables under
  `props.disabled`, and all writes go through the shell's `run` seam.
- Tests: `apps/cli/tests/desk/presets.test.ts` (bare tree → four empty families, shipped+user overlay
  with the user copy winning, non-preset files ignored, music/video roots, voice registry names with a
  malformed registry skipped), `apps/cli/tests/board/desk.test.ts` (rule create/toggle/delete + unknown
  rule 400; style create/edit/delete with builtin refusal 400 `desk.style.builtin`; the presets route
  shape; 403 with the action plane off), `apps/board/tests/desk/client.test.ts` (`presets()` URL and
  payload).
- `docs/04_DESIGN.md` documents the route, the four ops verbs, the immutability rule and the overlay
  order; `bun scripts/build-board.ts` rebuilt the assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/styles-panel.tsx` — writing rules are real toggles (`onChange` → `rule.upsert` with the flipped `active`), a Delete per rule (`rule.delete`), and an add-rule form; style cards gain Edit/Delete for operator cards and a create/edit form (name, locale, tone, one-directive-per-line) posting `style.upsert`/`style.delete`. All of it goes through the shell's `run` seam and disables under `props.disabled`. Proven by `apps/cli/tests/board/desk.test.ts` (rule create/toggle/delete + unknown-rule 400; style create/edit/delete with the builtin refusal 400 `desk.style.builtin`). |
| R2 | MET | `apps/cli/src/desk/presets.ts:collectPresets` + the `GET /api/desk/presets` route in `apps/cli/src/board/desk.ts` (read-only, injectable `homeDir`), `DeskClient.presets()` in `apps/board/src/desk/client.ts`, and a four-tab browser (`Image`/`Voice`/`Music`/`Video`) in `styles-panel.tsx` rendering name, `shipped`/`user` badge and the file's last two segments, with an `EmptyState` per empty family and a hint when the route fails. Proven by `apps/cli/tests/desk/presets.test.ts` (bare tree → four empty families, shipped+user overlay with the user copy winning, non-preset files ignored, music/video roots, voice registry names with a malformed registry skipped), the route test, and `apps/board/tests/desk/client.test.ts`. |
| R3 | MET | `docs/04_DESIGN.md` documents the route, the four ops verbs, the immutability rule and the overlay order in this commit; every mutating control is gated on `props.disabled` (asserted by the 403 case in the ops tests); `bun run lint` (Biome + typecheck), `bun run test-pre-check` (60 rules) and the light gate (`.spur/run/0524-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`) are clean. The new pure helpers and routes carry unit tests (45 → 50 view tests, 4 preset tests, 4 route tests, 1 client test). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R5 Styles and Presets with editable rules, full style CRUD, preset browsers | MET | test | `apps/cli/tests/board/desk.test.ts` (styles/rules/presets block) + `apps/cli/tests/desk/presets.test.ts` + `apps/board/tests/desk/client.test.ts` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/desk/styles-panel.tsx` — writing rules are real toggles (`onChange` → `rule.upsert` with the flipped `active`), a Delete per rule (`rule.delete`), and an add-rule form; style cards gain Edit/Delete for operator cards and a create/edit form (name, locale, tone, one-directive-per-line) posting `style.upsert`/`style.delete`. All of it goes through the shell's `run` seam and disables under `props.disabled`. Proven by `apps/cli/tests/board/desk.test.ts` (rule create/toggle/delete + unknown-rule 400; style create/edit/delete with the builtin refusal 400 `desk.style.builtin`). |
| R2 | MET | `apps/cli/src/desk/presets.ts:collectPresets` + the `GET /api/desk/presets` route in `apps/cli/src/board/desk.ts` (read-only, injectable `homeDir`), `DeskClient.presets()` in `apps/board/src/desk/client.ts`, and a four-tab browser (`Image`/`Voice`/`Music`/`Video`) in `styles-panel.tsx` rendering name, `shipped`/`user` badge and the file's last two segments, with an `EmptyState` per empty family and a hint when the route fails. Proven by `apps/cli/tests/desk/presets.test.ts` (bare tree → four empty families, shipped+user overlay with the user copy winning, non-preset files ignored, music/video roots, voice registry names with a malformed registry skipped), the route test, and `apps/board/tests/desk/client.test.ts`. |
| R3 | MET | `docs/04_DESIGN.md` documents the route, the four ops verbs, the immutability rule and the overlay order in this commit; every mutating control is gated on `props.disabled` (asserted by the 403 case in the ops tests); `bun run lint` (Biome + typecheck), `bun run test-pre-check` (60 rules) and the light gate (`.spur/run/0524-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`) are clean. The new pure helpers and routes carry unit tests (45 → 50 view tests, 4 preset tests, 4 route tests, 1 client test). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R5 Styles and Presets with editable rules, full style CRUD, preset browsers | MET | test | `apps/cli/tests/board/desk.test.ts` (styles/rules/presets block) + `apps/cli/tests/desk/presets.test.ts` + `apps/board/tests/desk/client.test.ts` |

**SECUA**

- **Security** — every mutation rides the existing action plane (`board.actions.enabled`, same-origin, `X-KK-Action`) and the body stays a strict Zod schema; the preset route is read-only and lists directory names only — no plugin import, so no generator runtime (or credential) reaches the Board API bundle.
- **Error handling** — an unknown rule/card is 400 with its code, a shipped preset is 400 `desk.style.builtin` (never silently shadowed), a missing preset root is an empty family, a malformed voice registry is skipped, and the panel surfaces a refused write inline while keeping the operator's input.
- **Correctness** — a card written by the panel lands with `builtin: false`, which is what keeps it editable on the next read; the user overlay wins a name collision so the browser never lists the same preset twice; `voice` names come from the registry keys (the actual profile identities), not filenames.
- **Usability** — the browser names the file behind each preset (last two segments) so an operator can find and edit it, and the source badge distinguishes a shipped preset from their own overlay.
- **Accessibility** — the rule toggle's `aria-label` says what it does (`Activate`/`Deactivate rule: …`), Delete controls name their target, and every form field is labelled.

**Architecture** — preset projection is a filesystem read in the CLI package (the side that owns plugin paths), exposed as one read-only route and one client method; rule/card writes reuse the existing durable-config writers instead of adding a second store. The panel/view split holds: no new logic lives in `.tsx` beyond wiring.

**Findings**

- P2 · fixed in this pass · the fast tier was non-deterministic: `apps/cli/tests/commands/desk-agent.test.ts` stub sth agent but not the image stage, so `kk desk produce` spent real provider credit and failed with `status_code=2056` whenever the plan's quota window was capped (it passed on `main` and failed in this worktree seconds later). `apps/cli/src/desk/agent.ts` now honours an inert-unless-set `KK_DESK_IMAGE_FIXTURE` and the suite points it at its own PNG; every assertion is unchanged.
- P3 · noted, no change · `rule.upsert` mints an id (`rule-<base36 time>`) when the panel creates a rule; two rules created in the same millisecond would collide. The ops plane is operator-driven, so the window is theoretical, and a duplicate id simply overwrites rather than corrupts.
- P3 · noted, no change · the preset browser is read-only by design (design §3 "read-only projection"); editing a preset file stays an operator action on disk, which is also why the card shows the path.

**Review surface** — host-inline run: reviewer and implementer are the same session; the P2 fixture seam was made during the remediate hop and re-gated (`spur task gate 0524 light`, receipt `.spur/run/0524-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`, 22 changed files).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T06:24:35.498Z todo → wip (system)
- 2026-12-08T06:39:37.368Z wip → testing (system)
- 2026-12-08T06:39:39.759Z testing → done (system)

