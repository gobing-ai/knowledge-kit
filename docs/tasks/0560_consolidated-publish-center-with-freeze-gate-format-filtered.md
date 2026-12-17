---
schema_version: 1
name: Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-17T20:26:57.488Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P1
tags:
  - kk-desk
  - publish
  - board-ui
estimate_hours: 5

dependencies: ["0556", "0557"]
---

## 0560. Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts

### Background

Implements: R5 — Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts (depends on Media Desk v3 6-tab shell and Run Trace & Intermediate Artifact Inspector).

Consolidates `StudioPanel`'s duplicate top-bar `Publish (draft)` button and bottom `PublishDrawer` into one dedicated Publish Center tab anchored to `docs/design/prototypes/kk-desk/publish-center.html`. Adds immutable `4-publish/bundle.json` Freeze Gate visibility, format-filtered publish preset selection hiding incompatible channels, Tier 0 / Tier 1-2 grouping with live `kk bot` readiness + `Refresh bot`, Rehearsal/Draft/Live ready-gating, 9-node `kk-publish` DAG progress strip, and Per-Channel Delivery Receipts with published URLs, safe `Retry Failed (effect: none)`, and Run Inspector drill-down.

Rubric: E5 D1 L2 C1 R2 = 11 → decompose (force: R=high because live public publishing safety gating and tier ordering require focused review).

**Refine corrections (2026-12-17):**
- **Two live bugs found in `apps/cli/src/desk/publish.ts:74-81` & `apps/cli/src/desk/schemas.ts:280-287`:**
  1. `DeskPublishSchema` currently only accepts `{ id, preset?, channels?, live? }` and `publishDeskArticle` maps `dummy = options.live === true ? '' : '--dummy'` — collapsing Draft and Rehearsal into the exact same `--dummy` rehearsal! Meanwhile `plugins/kk/workflows/kk-publish.yaml:38-40` supports three distinct modes (`dummy` → `dummy: '--dummy'`; `draft` → `dummy: '', live_channels: '', live_confirm: 'false'`; `live` → `dummy: '', live_channels: channels, live_confirm: 'true'`). Task `0560` MUST add optional `mode: z.enum(['dummy', 'draft', 'live']).optional()` to `DeskPublishSchema` + `PublishLauncher` (preserving backward compatibility with `live?: boolean`) and forward `live_channels` + `live_confirm` cleanly.
  2. `publishDeskArticle` (`apps/cli/src/desk/publish.ts:77-78`) only branches `item.outputType === 'image'`, ignoring `song`, `podcast`, and `video` even though `plugins/kk/publish-presets/` **already ships** `desk-article.json`, `desk-image.json`, `desk-music.json`, `desk-podcast.json`, `desk-video.json`, and `itc-main.json`. Task `0560` maps all 6 output types to their shipped default preset and loads presets via the existing `resolvePresetFromRoots()` in `apps/cli/src/publish-core.ts:215-238` rather than duplicating JSON parsing.
- Removing the duplicate top-bar `Publish (draft)` button from `studio-panel.tsx` affects `apps/board/tests/installed-board.test.ts:1263-1267`; Task `0560` MUST update that assertion in the same commit.
- `docs/04_DESIGN.md` MUST be updated in the same commit for `mode` on `POST /api/desk/publish` and preset/bundle/receipt projections on `GET /api/desk/channels` & `GET /api/desk/items/:id`.

### Requirements

- [ ] R1. Extend `apps/cli/src/desk/channels.ts`, `apps/cli/src/desk/publish.ts`, `apps/cli/src/desk/schemas.ts`, and `apps/cli/src/board/desk.ts` to: (a) project shipped publish presets (`itc-main`, `desk-article`, `desk-image`, `desk-podcast`, `desk-music`, `desk-video`) via `resolvePresetFromRoots` (`publish-core.ts:215-238`) with target tiers/modes/transports on `GET /api/desk/channels`; (b) project frozen bundle status (`resolveBundlePath` + `BundleSchema`: `exists`, `sha256`, `safety.status`, `variants`) and per-channel `ReceiptSchema` summaries (`status`, `effect`, validated `http(s)` non-local `url`) on `GET /api/desk/items/:id`; and (c) support `mode: 'dummy' | 'draft' | 'live'` plus all multi-format default presets (`desk-article|desk-image|desk-music|desk-podcast|desk-video`) in `DeskPublishSchema` and `publishDeskArticle` (preserving `live?: boolean` compatibility and `kk-publish.yaml` `live_confirm: 'true'` on live).
- [ ] R2. Replace Studio's duplicate top-bar `Publish (draft)` button and bottom `PublishDrawer` with `apps/board/src/desk/publish-center.tsx` (wired into `index.tsx` `publish` tab) backed by kit-free `apps/board/src/desk/publish-drawer-view.ts`, rendering the Freeze Gate card (`4-publish/bundle.json` SHA-256, safety verdict, locale variants, Re-freeze & Export), format-filtered Tier 0 / Tier 1-2 channel matrix with live `kk bot` readiness + `Refresh bot`, Rehearsal (`dummy`) | Draft (`draft`) | Live (`live`) safety guard blocking Live whenever any selected channel is unready, 9-node `kk-publish` DAG progress strip, and Per-Channel Delivery Receipts with published URLs, safe `Retry Failed (effect: none)` (`POST /api/desk/runs/:runId/retry`), and `#tab=inspector&run=<id>` links.
- [ ] R3. Preserve 403 action-plane locking across all publish/freeze/refresh/retry controls, update `apps/board/tests/installed-board.test.ts:1263-1267` for the consolidated Studio action bar, document the API changes in `docs/04_DESIGN.md` in the same commit, and maintain `>= 90%` per-file line and function coverage.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts (req: R1; R2; R3)
  Given the operator opens Publish Center for an item with a frozen or unfrozen bundle
  When they inspect bundle freeze status, select a publish preset, refresh a bound bot, choose Rehearsal, Draft, or Live mode, and launch or retry kk-publish
  Then duplicate publish triggers are consolidated into one Publish Center displaying the 4-publish/bundle.json SHA-256 freeze gate, safety verdict, locale variants, Re-freeze, and Export controls
  And the channel matrix filters out formats incompatible with the chosen preset, groups targets by Tier 0 canonical and Tier 1-2 syndication with live kk bot readiness and Refresh bot buttons, and blocks Live launch whenever any selected channel is not ready
  And the console displays the kk-publish DAG progress strip and per-channel delivery receipts with published URLs and safe Retry Failed (effect: none) actions
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:26:56.531Z

- **Distinct `dummy` vs `draft` vs `live` dispatch (`plugins/kk/workflows/kk-publish.yaml:38-40`):** `mode: 'dummy'` sets `dummy: '--dummy'`, `live_channels: ''`, `live_confirm: 'false'`; `mode: 'draft'` sets `dummy: ''`, `live_channels: ''`, `live_confirm: 'false'`; `mode: 'live'` sets `dummy: ''`, `live_channels: channels`, `live_confirm: 'true'` so ADR-022's `send-confirm` pause gate is never bypassed. Legacy `live: true` maps to `mode: 'live'`; omitted `mode` + `live !== true` stays `mode: 'dummy'` for backward compatibility.
- **Single preset parser SSOT:** Reuse `resolvePresetFromRoots()` (`apps/cli/src/publish-core.ts:215-238`) to load `itc-main`, `desk-article`, `desk-image`, `desk-music`, `desk-podcast`, `desk-video` — never hand-code a second channel-to-format table.
- **Default preset by `outputType`:** `article → desk-article`, `image → desk-image`, `song → desk-music`, `podcast → desk-podcast`, `video → desk-video`, `storyboard → desk-article` (or preset override).
- **Safe public URL rendering:** Only render clickable external receipt links when `url` parses as `https:` or `http:` and is non-local (not `localhost`, `127.0.0.1`, `[::1]`, `file:`, `javascript:`).

### Design

**Approach:**
1. **Preset, Bundle & Receipt Backend Projections (`apps/cli/src/desk/channels.ts`, `apps/cli/src/desk/publish.ts`, `apps/cli/src/desk/schemas.ts`, `apps/cli/src/board/desk.ts`):**
   - In `apps/cli/src/desk/channels.ts`: add `collectPublishPresets(fs, projectRoot, packageRoot)` calling `resolvePresetFromRoots()` (`publish-core.ts:215-238`) over `['itc-main', 'desk-article', 'desk-image', 'desk-music', 'desk-podcast', 'desk-video']`, returning per-preset `{ name, digest, targets: [{ id, plugin, tier, mode, required, transport, variant }] }` (skipping any missing optional preset without crashing). Include `presets` on `GET /api/desk/channels`.
   - In `apps/cli/src/desk/publish.ts` & `schemas.ts`:
     - Extend `DeskPublishSchema` with `mode: z.enum(['dummy', 'draft', 'live']).optional()` (keeping `live: z.boolean().optional()`).
     - Resolve effective mode: `const effectiveMode = options.mode ?? (options.live === true ? 'live' : 'dummy')`.
     - Map `item.outputType` to default preset & noun (`article → desk-article/article`, `image → desk-image/image`, `song → desk-music/music`, `podcast → desk-podcast/podcast`, `video → desk-video/video`, `storyboard → desk-article/article`).
     - Extend `PublishLauncher.launch` input with `liveChannels?: string` and `liveConfirm?: boolean`; in `createWorkflowPublishLauncher`, pass `dummy: mode === 'dummy' ? '--dummy' : ''`, `live_channels: mode === 'live' ? (input.channels ?? '') : ''`, `live_confirm: mode === 'live' ? 'true' : 'false'`.
   - In `apps/cli/src/board/desk.ts` (`GET /api/desk/items/:id`): read frozen bundle via `resolveBundlePath` + `BundleSchema` (computing file SHA-256) and read `4-publish/receipts/*.json` via `ReceiptSchema` to attach additive `publishSummary: { bundle: { exists, path?, sha256?, safetyStatus?, variants: string[] }, receipts: DeskReceiptSummary[] }`.
2. **Kit-Free View Model (`apps/board/src/desk/publish-drawer-view.ts`):**
   - `defaultPresetForFormat(outputType)` → `'desk-article' | 'desk-image' | 'desk-music' | 'desk-podcast' | 'desk-video'`.
   - `filterChannelsByPreset(channels, preset)` → hides channels incompatible with the chosen preset and annotates each channel with `{ tier, presetMode, required, transport }`.
   - `groupChannelsByTier(channels)` → `{ tier0: Channel[], tier12: Channel[] }`.
   - `canLaunchPublish(mode, selectedChannels, bundleExists)` → `{ ok, reason? }` blocking any publish when `!bundleExists`, and blocking `mode === 'live'` whenever any selected channel has `status !== 'ready'`.
   - `isSafePublicUrl(raw)` → validates `http:`/`https:` non-loopback URLs for clickable receipt links.
   - `buildPublishDagNodes(runDetail?)` → projects the 9-node `kk-publish` DAG strip (`plan → check → send-confirm → send → verify → classify → diagnose → repair → report`).
3. **Publish Center UI (`apps/board/src/desk/publish-center.tsx`, `studio-panel.tsx`, `client.ts`, `index.tsx`):**
   - `DeskClient.publish()` accepts `{ id, preset?, channels?, mode?: 'dummy' | 'draft' | 'live' }`.
   - `publish-center.tsx`: anchored to `docs/design/prototypes/kk-desk/publish-center.html`:
     - Freeze Gate card: shows bundle existence, truncated SHA-256, `safety.status` badge, locale variant chips, `Re-freeze Bundle` (`client.freeze`), `Export` (`client.export`).
     - Preset & Mode bar: preset dropdown (filtered/defaulted by `item.outputType`), Rehearsal (`dummy`) | Draft (`draft`) | Live (`live`) segmented selector, Launch button gated by `canLaunchPublish`.
     - Tiered Channel Matrix: Tier 0 Canonical vs Tier 1-2 Syndication groups with live `kk bot` readiness badges and per-channel `Refresh bot` button (`client.refreshChannels()`).
     - 9-node `kk-publish` DAG progress strip + Per-Channel Delivery Receipts table (status badge, `effect` badge, validated external URL link, `Retry Failed (effect: none)` calling `client.retryRun(runId, target)`, and `Inspect Run` link to `#tab=inspector&run=<runId>`).
   - Remove the duplicate top-bar `Publish (draft)` button and bottom `PublishDrawer` from `apps/board/src/desk/studio-panel.tsx` (replace with a clean navigation button to `#tab=publish&item=<id>`).
   - Update `apps/board/tests/installed-board.test.ts:1263-1267` for the updated Studio action bar.
4. **Docs (`docs/04_DESIGN.md`):**
   - Document `mode: 'dummy' | 'draft' | 'live'` on `POST /api/desk/publish`, `presets` on `GET /api/desk/channels`, and `publishSummary` on `GET /api/desk/items/:id` in the same commit.

**Rejected:**
- Showing all 23 channels flat for every format (allows selecting `xiaoyuzhou-pub` for a Markdown article).
- Keeping two separate Publish triggers in Studio (creates ambiguous draft vs dummy semantics).
- Hardcoding a duplicate preset table in TypeScript instead of reading `plugins/kk/publish-presets/*.json` via `resolvePresetFromRoots`.

**Invariants:**
- Live dispatch requires `bundle.exists === true` AND every selected channel `status === 'ready'`, and always passes `live_confirm: 'true'` into `kk-publish.yaml` (never bypasses ADR-022 `send-confirm`).
- Public URLs validated via `http(s)` non-local guard before rendering anchor tags.
- `docs/04_DESIGN.md` updated in the same commit; `>= 90%` per-file line and function coverage.

### Plan

1. Add `collectPublishPresets()` in `apps/cli/src/desk/channels.ts` using `resolvePresetFromRoots()` (`publish-core.ts`) and include `presets` in `GET /api/desk/channels`.
2. Extend `DeskPublishSchema` (`apps/cli/src/desk/schemas.ts`) and `publishDeskArticle` / `createWorkflowPublishLauncher` (`apps/cli/src/desk/publish.ts`) with `mode: 'dummy' | 'draft' | 'live'` and multi-format default presets (`desk-article|desk-image|desk-music|desk-podcast|desk-video`); add `publishSummary` (bundle SHA-256/safety/variants + `ReceiptSchema` rows) to `GET /api/desk/items/:id` in `apps/cli/src/board/desk.ts`.
3. Add backend tests in `apps/cli/tests/desk/publish.test.ts` and `apps/cli/tests/desk/channels.test.ts` covering `dummy` vs `draft` vs `live` var forwarding, all 6 outputType preset mappings, preset loading, and bundle/receipt projections.
4. Extend kit-free `apps/board/src/desk/publish-drawer-view.ts` and tests `apps/board/tests/desk/publish-drawer-view.test.ts` with preset filtering, Tier 0 / Tier 1-2 grouping, Live ready-gate blocking, `isSafePublicUrl`, and 9-node DAG projection (`>= 90%` per-file coverage).
5. Build `apps/board/src/desk/publish-center.tsx`, update `apps/board/src/desk/client.ts` (`mode` param + `publishSummary`/`presets` types), mount in `apps/board/src/desk/index.tsx`, and remove duplicate `Publish (draft)` + bottom `PublishDrawer` from `apps/board/src/desk/studio-panel.tsx`.
6. Update `apps/board/tests/installed-board.test.ts:1263-1267` and `docs/04_DESIGN.md` in the same commit.
7. Run `bun scripts/build-board.ts`, focused tests (`bun test apps/cli/tests/desk/publish.test.ts apps/board/tests/desk/publish-drawer-view.test.ts apps/board/tests/installed-board.test.ts`), and `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`, `docs/tasks/0557_run-trace-intermediate-artifact-inspector-api-and-debugging-.md`
- ADR: `docs/00_ADR.md` (ADR-022 live consent, ADR-053 publish core, ADR-069 Amendment 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.5)
- Approved static prototype: `docs/design/prototypes/kk-desk/publish-center.html`
- Live publish seams: `apps/cli/src/desk/publish.ts:19-120`, `apps/cli/src/publish-core.ts:37-68,215-238`, `apps/cli/src/publish-matrix.ts:74-90,163-172`, `plugins/kk/workflows/kk-publish.yaml:30-90`

### History
