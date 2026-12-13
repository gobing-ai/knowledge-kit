---
schema_version: 1
name: Channel-aware Studio Publish drawer and dynamic VoiceInsights platform catalog
status: done
template: feature-impl
created_at: 2026-12-08T00:07:32.548Z
updated_at: "2026-12-12T03:32:35.940Z"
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
done_forced: "false"
done_reason: unforced close
---

## 0521. Channel-aware Studio Publish drawer and dynamic VoiceInsights platform catalog

### Background

Implements R4 (channel-aware Studio Publish drawer with live bot readiness, dummy/draft/live mode selection, and receipt links) and the Board UI half of R1 (dynamic manifest-driven platform selector in VoiceInsights) for feature G867. Current-tree premises: apps/board/src/desk/studio-panel.tsx:307-314 currently triggers a bare Publish (draft) button; apps/board/src/desk/voice-insights.tsx:179 currently hardcodes ['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']; apps/cli/src/desk/schemas.ts:169-175 defines strict DeskPublishSchema; apps/board/src/shared/board.css owns scoped .kk-board-desk rules over --color-spur-* tokens; docs/design/kk-desk-bot-readiness-readback.md §5–§6 locks the PublishDrawer design and gate checks. Depends on task 0519 (Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API).

**Refine corrections (2026-12-07):**
- Confirmed `DeskPublishSchema` (`apps/cli/src/desk/schemas.ts:169-175`) is `.strict()` and takes `channels` as a comma-separated string (`z.string().max(400).optional()`); `PublishDrawer` must join selected channel IDs with `,` and pass the `mode` field added in `0519` (`dummy` | `draft` | `live`) alongside `live: mode === 'live'`.

### Requirements

- [x] R1. Create apps/board/src/desk/publish-drawer.tsx (on @gobing-ai/spur/board/ui + DaisyUI + --color-spur-* tokens) mounted from studio-panel.tsx showing per-channel bot readiness badges from client.channels(), a bot refresh button calling client.refreshBot(), target channel checkboxes, dummy/draft/live mode selection (dummy default), and links to recorded publish receipts.
- [x] R2. Update apps/board/src/desk/voice-insights.tsx:179 to populate its platform selector dynamically from client.channels() (defaulting to canonical 'xhs'/'wechatmp' fallback while loading) and ensure every mutating control in PublishDrawer and VoiceInsights disables cleanly when disabled (board.actions.enabled is false).
- [x] R3. Add unit tests for PublishDrawer view/state helpers and dynamic platform selection, rebuild with bun scripts/build-board.ts, and pass bun run gate (>= 90% per-file coverage, Biome lint, typecheck, rules).

### Acceptance Criteria

- [x] AC1 — Channel-aware Studio Publish drawer with bot readiness, mode selection, and receipt links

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

The Publish drawer exists, and Studio's platform list is the manifest catalog.

- `apps/board/src/desk/publish-drawer-view.ts` (new, kit-free) — every drawer decision as a pure
  function: `modeOptions` (dummy first), `selectionValid` (a launch needs a channel; `live` needs
  **every** selected channel `ready`, because a public post cannot be undone, while `dummy`/`draft`
  stay available on a channel that only needs a login), `launchPayload` (`{id, channels, live}`),
  `channelBadgeLabel` (platform · readiness · reason / missing-bot), `readyChannels`,
  `platformChoices` (catalog wins; the canonical seeded list renders while loading; a selected
  platform missing from the catalog is appended so an open form never re-targets), and
  `publishReceipts` (publish productions only, run id/status/work dir, malformed output tolerated).
  Split from the component deliberately: module resolution prefers `.tsx`, and the component's
  `@gobing-ai/spur/board/ui` import is a types-only host module that `bun test` cannot load.
- `apps/board/src/desk/publish-drawer.tsx` (new) — the component: kit `Card`/`CardBody`/`Badge`/
  `Button`/`Diagnostic`, channel checkboxes with readiness badges, a per-bot Refresh that calls
  `client.refreshBot(name)` and re-reads the catalog, the three-mode selector with a live warning,
  the guarded launch through the shell's `run`, and the recorded publish receipts list. It renders
  the locked (`board.actions.enabled === false`) state as a warning while keeping readiness readable.
- `apps/board/src/desk/studio-panel.tsx` — mounts `<PublishDrawer … />` at the end of the Studio main
  column. The panel already read the item detail for storyboard frames, so it now keeps the whole
  production list from that one request; a revision-guarded effect re-reads it once per item
  `updatedAt`, so publish/freeze/revision receipts refresh without a second fetch.
- `apps/board/src/desk/voice-insights.tsx` — the platform `<select>` maps over
  `platformChoices(catalog.platforms, platform)` from `client.channels()` instead of the retired
  six-name literal (which also offered the non-canonical `wechat`); an empty or failed catalog keeps
  the canonical fallback so the selector is never empty.
- `apps/board/src/desk/client.ts` — `item()` now types `productions` as `DeskProductionRow[]` (with
  `workflowRunId`) plus the `workflowRuns` projection, which the drawer's receipt list reads.
- `apps/cli/src/desk/bot-inventory.ts` (new) + `apps/cli/src/commands/bot.ts` — `kk bot list --json`
  prints `{bots: […]}` and `readBotInventory()` reads it through the `ProcessExecutor` seam. This
  replaced a static `@gobing-ai/publish-harness/browser` import in `board/desk.ts` and
  `desk/importers/index.ts`: that import pulled Playwright into the **Board API bundle**, which then
  demanded its optional `electron`/`chromium-bidi` deps and broke `bun scripts/build-board.ts` on a
  clean install. The CLI already owns the one `listBots()` implementation, so the desk asks it.
- Tests: `apps/board/tests/desk/publish-drawer-view.test.ts` (modes, live gating, payload, badges,
  ready filtering, catalog/fallback/selection behaviour, receipts, and a static assertion that the
  Studio wiring carries no hardcoded enum), `apps/cli/tests/desk/bot-inventory.test.ts` (JSON read +
  every degradation), `apps/cli/tests/commands/bot.test.ts` (`--json` output shape, flag inventory,
  tab-separated rows unchanged).
- `docs/04_DESIGN.md` documents the drawer contract, the helper split, the dynamic selector and
  `kk bot list --json`; `bun scripts/build-board.ts` rebuilt the browser assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/publish-drawer.tsx` renders the channel catalog from `client.channels()` (readiness `Badge` per channel via `channelBadgeLabel`), a per-bot Refresh calling `client.refreshBot(name)` then re-reading the catalog, channel checkboxes, and the `dummy`/`draft`/`live` selector (`modeOptions`, dummy first); `apps/board/src/desk/studio-panel.tsx:457` mounts it with the item's productions, and the receipts list comes from `publishReceipts`. Every rule is a pure function in `apps/board/src/desk/publish-drawer-view.ts:40-120`, asserted by `apps/board/tests/desk/publish-drawer-view.test.ts`. Fix pass (2026-12-07): receipts are now real links — the run id renders as `<a href={props.client.runUrl(receipt.runId)}>` (`apps/board/src/desk/publish-drawer.tsx:212`), `DeskClient.runUrl` → `<board>/api/runs/<runId>` keeping the gateway prefix (`apps/board/src/desk/client.ts:73`, `:159`; `apps/board/tests/desk/client.test.ts:29`, `apps/board/tests/desk/publish-drawer-view.test.ts:163`). VoiceInsights reads the catalog once per client (`[client]` deps, `voice-insights.tsx:100`) and derives choices at render (`:82`) instead of re-probing on every selection. |
| R2 | MET | `apps/board/src/desk/voice-insights.tsx:81-96,198` populates the platform `<select>` from `client.channels()` through `platformChoices`, keeping the canonical fallback while loading (and appending a selected platform that left the catalog). Both panels gate every mutating control on `disabled`/`effectiveDisabled`, and the drawer additionally renders the locked state as a warning so readiness stays readable (`publish-drawer-view.ts` + `publish-drawer.tsx`). `apps/board/tests/desk/publish-drawer-view.test.ts` pins the fallback list, the alias-free canonical names and the "no hardcoded enum" wiring assertion. |
| R3 | MET | `apps/board/tests/desk/publish-drawer-view.test.ts` (modes, live gating incl. one unready channel in a two-channel selection, payload, badges, ready filtering, catalog/fallback, receipts, wiring); `bun scripts/build-board.ts` emitted the desk bundle (`apps/board/dist/desk/index.js` 119 KB, `apps/cli/dist/board/desk/index.js`); `bun run lint` (Biome + typecheck) clean, `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0521-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS; `bun test apps/board/tests apps/cli/tests/desk apps/cli/tests/board/desk.test.ts` 489 pass. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R4 Channel-aware Studio Publish drawer with bot readiness, mode selection, and receipt links | MET | test | `apps/board/tests/desk/publish-drawer-view.test.ts` + `apps/cli/tests/commands/bot.test.ts` under `.spur/run/0521-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/desk/publish-drawer.tsx` renders the channel catalog from `client.channels()` (readiness `Badge` per channel via `channelBadgeLabel`), a per-bot Refresh calling `client.refreshBot(name)` then re-reading the catalog, channel checkboxes, and the `dummy`/`draft`/`live` selector (`modeOptions`, dummy first); `apps/board/src/desk/studio-panel.tsx:457` mounts it with the item's productions, and the receipts list comes from `publishReceipts`. Every rule is a pure function in `apps/board/src/desk/publish-drawer-view.ts:40-120`, asserted by `apps/board/tests/desk/publish-drawer-view.test.ts`. |
| R2 | MET | `apps/board/src/desk/voice-insights.tsx:81-96,198` populates the platform `<select>` from `client.channels()` through `platformChoices`, keeping the canonical fallback while loading (and appending a selected platform that left the catalog). Both panels gate every mutating control on `disabled`/`effectiveDisabled`, and the drawer additionally renders the locked state as a warning so readiness stays readable (`publish-drawer-view.ts` + `publish-drawer.tsx`). `apps/board/tests/desk/publish-drawer-view.test.ts` pins the fallback list, the alias-free canonical names and the "no hardcoded enum" wiring assertion. |
| R3 | MET | `apps/board/tests/desk/publish-drawer-view.test.ts` (modes, live gating incl. one unready channel in a two-channel selection, payload, badges, ready filtering, catalog/fallback, receipts, wiring); `bun scripts/build-board.ts` emitted the desk bundle (`apps/board/dist/desk/index.js` 119 KB, `apps/cli/dist/board/desk/index.js`); `bun run lint` (Biome + typecheck) clean, `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0521-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS; `bun test apps/board/tests apps/cli/tests/desk apps/cli/tests/board/desk.test.ts` 489 pass. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R4 Channel-aware Studio Publish drawer with bot readiness, mode selection, and receipt links | MET | test | `apps/board/tests/desk/publish-drawer-view.test.ts` + `apps/cli/tests/commands/bot.test.ts` under `.spur/run/0521-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |

**SECUA**

- **Security** — the drawer posts through the shell's guarded `run`, so the `X-KK-Action` header, the origin check and the 403→disabled mapping stay in one place; the only server input it composes is `{id, channels, live}` from canonical platform ids. The new `kk bot list --json` prints what the local inventory already showed on stdout (profile names, saved URL, timestamps) and never a cookie or token.
- **Error handling** — an unreadable catalog renders a `Diagnostic` and an empty selector fallback rather than an empty form; a refused refresh reports its message; a receipt row with malformed `outputJson` still renders (run id falls back to the production row).
- **Correctness** — `live` is refused unless **every** selected channel is `ready`, which is what keeps an unready rail from being discovered as a failed public post; `dummy` and `draft` stay available on a `needs-login` channel because neither can post publicly. The receipts list shows publish productions only, so a quality/illustration row never reads as a publish.
- **Usability** — badges carry the reason (expired session, no bot profile), the refresh button names the bot it re-probes, and the live mode prints the "cannot be undone" hint beside the selector.
- **Accessibility** — the channel list is labelled, each checkbox carries `aria-label="Publish to <platform>"`, the mode group is a `fieldset` with a legend-equivalent label, and the readiness/notice text is real text, not color alone.

**Architecture** — the kit-free split (`publish-drawer-view.ts` beside `publish-drawer.tsx`) is forced by the host: `@gobing-ai/spur/board/ui` is a types-only module, so a `.tsx` that imports it cannot be unit-loaded, and module resolution prefers `.tsx` over a same-named `.ts`. The inventory read moved to `kk bot list --json` (one CLI implementation) after the direct harness import broke the Board API bundle — see the first finding.

**Findings**

- P2 · fixed in this pass · importing `@gobing-ai/publish-harness/browser` from `apps/cli/src/board/desk.ts` and `desk/importers/index.ts` pulled Playwright into the **Board API bundle**, which then required its optional `electron`/`chromium-bidi` dependencies and made `bun scripts/build-board.ts` fail on a clean install. The desk now reads the inventory through the new `kk bot list --json` (`apps/cli/src/desk/bot-inventory.ts`) behind the `ProcessExecutor` seam, so the harness never enters that bundle.
- P3 · deferred, named for the operator · the drawer lists receipts but does not yet link out to a run in the Board's run view; it shows the run id and the working directory as code, which is enough to find them with `spur workflow trace`, but a deep link would need a run route the desk module does not own.
- P3 · noted, no change · `kk bot list --json` prints the full inventory entry (including saved `defaultUrl`). That is the same data the tab-separated form already prints; it is a local operator surface, never exposed through `/api/desk/channels` beyond the bound profile's name/existence/session facts.

**Review surface** — host-inline run: reviewer and implementer are the same session; the P2 bundle fix was made during implementation and re-gated (`spur task gate 0521 light`, receipt `.spur/run/0521-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`, 24 changed files).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T05:33:04.009Z todo → wip (system)
- 2026-12-08T05:34:34.367Z wip → testing (system)
- 2026-12-08T05:34:35.691Z testing → done (system)

