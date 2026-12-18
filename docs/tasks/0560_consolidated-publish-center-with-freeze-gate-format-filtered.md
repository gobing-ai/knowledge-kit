---
schema_version: 1
name: Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-18T04:54:54.099Z"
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
done_forced: "false"
done_reason: unforced close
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

- [x] R1. Extend `apps/cli/src/desk/channels.ts`, `apps/cli/src/desk/publish.ts`, `apps/cli/src/desk/schemas.ts`, and `apps/cli/src/board/desk.ts` to: (a) project shipped publish presets (`itc-main`, `desk-article`, `desk-image`, `desk-podcast`, `desk-music`, `desk-video`) via `resolvePresetFromRoots` (`publish-core.ts:215-238`) with target tiers/modes/transports on `GET /api/desk/channels`; (b) project frozen bundle status (`resolveBundlePath` + `BundleSchema`: `exists`, `sha256`, `safety.status`, `variants`) and per-channel `ReceiptSchema` summaries (`status`, `effect`, validated `http(s)` non-local `url`) on `GET /api/desk/items/:id`; and (c) support `mode: 'dummy' | 'draft' | 'live'` plus all multi-format default presets (`desk-article|desk-image|desk-music|desk-podcast|desk-video`) in `DeskPublishSchema` and `publishDeskArticle` (preserving `live?: boolean` compatibility and `kk-publish.yaml` `live_confirm: 'true'` on live).
- [x] R2. Replace Studio's duplicate top-bar `Publish (draft)` button and bottom `PublishDrawer` with `apps/board/src/desk/publish-center.tsx` (wired into `index.tsx` `publish` tab) backed by kit-free `apps/board/src/desk/publish-drawer-view.ts`, rendering the Freeze Gate card (`4-publish/bundle.json` SHA-256, safety verdict, locale variants, Re-freeze & Export), format-filtered Tier 0 / Tier 1-2 channel matrix with live `kk bot` readiness + `Refresh bot`, Rehearsal (`dummy`) | Draft (`draft`) | Live (`live`) safety guard blocking Live whenever any selected channel is unready, 9-node `kk-publish` DAG progress strip, and Per-Channel Delivery Receipts with published URLs, safe `Retry Failed (effect: none)` (`POST /api/desk/runs/:runId/retry`), and `#tab=inspector&run=<id>` links.
- [x] R3. Preserve 403 action-plane locking across all publish/freeze/refresh/retry controls, update `apps/board/tests/installed-board.test.ts:1263-1267` for the consolidated Studio action bar, document the API changes in `docs/04_DESIGN.md` in the same commit, and maintain `>= 90%` per-file line and function coverage.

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

#### Chunk 1 — # 0560 chunk 1 — CLI publish backend (Plan steps 1-3)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/cli/src/desk/channels.ts | 1-5 | Import `FileSystem`, `resolvePresetFromRoots` and `targetId` for the preset projection. |
| apps/cli/src/desk/channels.ts | 239-302 | New `PUBLISH_PRESET_SLUGS`, `PublishPresetTargetRow`, `PublishPresetRow` and `collectPublishPresets(fs, projectRoot, packageRoot)` loading the six shipped presets through `resolvePresetFromRoots`, defaulting tier/mode/required/transport to the matrix defaults and skipping missing/malformed presets. |
| apps/cli/src/desk/schemas.ts | 290-300 | `DeskPublishSchema` gains optional `mode: 'dummy' \| 'draft' \| 'live'`; legacy `live` kept. |
| apps/cli/src/desk/publish.ts | 20-65 | New `DeskPublishMode`; `PublishLauncher` input gains `liveChannels`/`liveConfirm`; `PublishOptions` gains `mode`; `PublishResult` gains `mode`. |
| apps/cli/src/desk/publish.ts | 67-78 | `DEFAULT_PUBLISH_TARGET` + `PUBLISH_TARGET_BY_OUTPUT_TYPE` mapping all six output types to shipped desk preset + kk-publish noun. |
| apps/cli/src/desk/publish.ts | 98-118 | Effective mode `mode ?? (live === true ? 'live' : 'dummy')`; distinct dummy/draft/live dispatch fields; production JSON records `mode`; result carries `mode` + compatibility `dummy`. |
| apps/cli/src/desk/publish.ts | 143-151 | `createWorkflowPublishLauncher` forwards `live_channels` and `live_confirm` (`'true'`/`'false'`) vars into `kk-publish.yaml`. |
| apps/cli/src/board/desk.ts | 1-10, 12-16, 35-38 | Imports `createHash`, `relative`, `collectPublishPresets`/`PublishPresetRow`, `ReceiptSchema`, `BundleSchema`/`resolveBundlePath`. |
| apps/cli/src/board/desk.ts | 249-340 | `safeReceiptUrl` (http(s) non-loopback only), exported `DeskReceiptSummary`/`DeskPublishSummary`, `collectPublishSummary` (bundle SHA-256 + `BundleSchema` safety/variants) and `readPublishReceipts` (`ReceiptSchema`-validated `4-publish/receipts/*.json`). |
| apps/cli/src/board/desk.ts | 474-492 | `channelCatalog()` also resolves `packageRoot` and returns additive `presets` via `collectPublishPresets(fs, projectPath, packageRoot)`. |
| apps/cli/src/board/desk.ts | 584-595 | `GET /api/desk/items/:id` attaches additive `publishSummary` over the item's `safeArticleDir` work dir; all existing keys kept. |
| apps/cli/src/board/desk.ts | 1377-1393 | `POST /api/desk/publish` forwards validated `mode` into `publishDeskArticle`. |
| apps/cli/tests/desk/publish.test.ts | 3-5, 71-214 | Tests for dummy/draft/live var forwarding, legacy `live` + mode precedence, all six outputType preset/noun mappings, and `createWorkflowPublishLauncher` var forwarding. |
| apps/cli/tests/desk/channels.test.ts | 1-27, 223-291 | Tests that `collectPublishPresets` loads shipped presets through `resolvePresetFromRoots`, honors project overrides, and skips missing presets; added default-seam coverage for probe/clock defaults. |
| apps/cli/tests/board/desk.test.ts | 1-5, 1526-1773 | Tests for `/api/desk/channels` presets, `/api/desk/publish` mode acceptance, and items/:id `publishSummary` (unfrozen, frozen bundle + receipts incl. unsafe URL rejection and malformed rows). |
| docs/04_DESIGN.md | 2131-2151 | Documents `mode` on `POST /api/desk/publish`, the three dispatch shapes, preset mapping, `GET /api/desk/channels` `presets`, and `GET /api/desk/items/:id` `publishSummary`. |

#### Chunk 2 — # 0560 chunk 2 — kit-free publish view model and client types (Plan step 4)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/client.ts | 66-77 | `item()` response type gains optional `publishSummary?: DeskPublishSummary` (additive; absent on pre-0560 server). |
| apps/board/src/desk/client.ts | 85-94 | `channels()` response type gains optional `presets?: DeskPublishPresetRow[]`; `DeskClient` gains `publish(payload: DeskPublishPayload): Promise<DeskMutation<DeskPublishResult>>`. |
| apps/board/src/desk/client.ts | 133-201 | New DTO types: `DeskPresetTargetRow`, `DeskPublishPresetRow`, `DeskPublishReceiptSummary`, `DeskPublishSummary`, `DeskPublishPayload` (mode + preset/channels + legacy live), `DeskPublishResult`. |
| apps/board/src/desk/client.ts | 550-570 | `channels()` returns the backend `presets` list; new `publish()` posts `POST /api/desk/publish` with `X-KK-Action: 1` through `readJson` (403 becomes a code). |
| apps/board/src/desk/client.ts | 592-600 | `item()` returns the backend `publishSummary` as received. |
| apps/board/src/desk/publish-drawer-view.ts | 1 | Type-only import of `DeskPublishPresetRow`, `DeskRunDetail`, `DeskRunStep` from `./client` (module stays kit-free, zero runtime `@gobing-ai/*`). |
| apps/board/src/desk/publish-drawer-view.ts | 65-77 | `launchPayload` now carries `mode: PublishMode` beside `live` (explicit mode wins server-side; existing callers keep working). |
| apps/board/src/desk/publish-drawer-view.ts | 136-154 | `DeskPresetName` + `defaultPresetForFormat(outputType)` mapping article/storyboard/image/song/podcast/video to the five desk presets (unknown/null → `desk-article`). |
| apps/board/src/desk/publish-drawer-view.ts | 157-190 | `PresetChannelRow` + `filterChannelsByPreset(channels, preset)` matching preset targets by plugin or platform id, hiding unmatched and `mode: 'off'` targets, annotating `tier`/`presetMode`/`required`/`transport`. |
| apps/board/src/desk/publish-drawer-view.ts | 193-201 | `groupChannelsByTier` splits preset channels into `{ tier0, tier12 }`. |
| apps/board/src/desk/publish-drawer-view.ts | 204-231 | `PublishLaunchGate` + `canLaunchPublish(mode, selectedChannels, bundleExists)` refusing missing bundle, empty selection, and live when any selected channel is not `ready` (names unready platforms). |
| apps/board/src/desk/publish-drawer-view.ts | 234-243 | `isSafePublicUrl(raw)` accepts only public `http(s)` URLs, rejecting localhost/127.0.0.1/[::1], `file:`, `javascript:` and malformed strings. |
| apps/board/src/desk/publish-drawer-view.ts | 245-296 | `PUBLISH_DAG_NODE_IDS` (9 kk-publish nodes), `PublishDagNodeId`, `PublishDagNodeState`, `PublishDagNode`, `buildPublishDagNodes(runDetail?)` with exact/`publish-<node>` alias matching and `publish:<key>` receipt fallback for the `send` node. |
| apps/board/tests/desk/publish-drawer-view.test.ts | 18-32, 161-345 | Updated `launchPayload` expectations; new tests for every new helper and branch (defaults, filtering/annotation incl. id match + `off`, tier grouping, launch gate matrix, safe-URL accept/reject list, DAG empty/full/alias/receipt-fallback states). |
| apps/board/tests/desk/client.test.ts | 106-140, 205-230, 481-511 | Item-detail fixture/assertions for `publishSummary`; channels fixture/assertions for `presets`; new `publish()` test covering URL, action header, body and 403 refusal. |

#### Chunk 3 — # 0560 chunk 3 — Publish Center UI, Studio consolidation, CSS, E2E contract, docs (Plan steps 5-7)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/publish-center.tsx (new) | 1-728 | New `PublishCenter` console (`PublishCenterProps`, `ChannelTier` helper): Freeze Gate card (bundle state/short SHA-256/safety/variant chips/Freeze+Export), preset dropdown + format-filtered Tier 0 / Tier 1-2 channel matrix with readiness badges and per-bot `Refresh bot`, Rehearsal/Draft/Live selector gated by `canLaunchPublish`, 9-node DAG strip (`buildPublishDagNodes`), receipts table with `isSafePublicUrl` links, safe `Retry Failed (effect: none)` via `client.retryRun`, and `Inspect Run` links to `#tab=inspector&run=<id>`. All mutations go through `props.run`; every control disables under the action-plane lock. |
| apps/board/src/desk/index.tsx | 1-11 | Import `EmptyState` and `PublishCenter`; drop `PublishTab`. |
| apps/board/src/desk/index.tsx | 447-488 | New `publishPanel()`: keeps the item `<select aria-label="Publish item">` + `publish-empty` empty state when no item, mounts `<PublishCenter key={selected.id} …>` for the selected item. |
| apps/board/src/desk/index.tsx | 495-497 | `case 'publish'` returns `publishPanel()`. |
| apps/board/src/desk/delegated-tabs.tsx | 1-72 | Deleted `PublishTab`/`PublishTabProps` and now-unused imports (PublishDrawer, DeskClient, DeskProductionRow, MutationResult, react hooks); header comment updated. |
| apps/board/src/desk/studio-panel.tsx | 1-6, 15-26, 34-40 | Drop `PublishDrawer` import, add `formatDeskHash`, update header comment (six actions, Publish Center link). |
| apps/board/src/desk/studio-panel.tsx | 486-494 | Studio header gains `<a className="kk-desk-publish-link" href="#tab=publish&item=<id>">Publish Center →</a>`. |
| apps/board/src/desk/studio-panel.tsx | ~531-555 | Removed the duplicate `Publish (draft)` action button (header actions now Save, Plan & Produce, Undo, Quality gates, Freeze, Export). |
| apps/board/src/desk/studio-panel.tsx | ~560-576 | Removed the bottom `<PublishDrawer>` mount from `.kk-desk-studio-main`. |
| apps/board/src/shared/board.css | 3279-3542 | Scoped `.kk-board-desk .kk-desk-publish*` rules for the freeze gate, preset bar, tiered matrix (`.kk-desk-pubchan-*`), mode selector, DAG strip, receipts table, run links and the Studio publish link; daisyUI tokens / `--color-spur-*` only, zero hex, 960px collapse. |
| apps/board/tests/installed-board.test.ts | 1396-1398 | Comment updated (Publish Center behind its selector). |
| apps/board/tests/installed-board.test.ts | 1426-1434 | Studio action-bar assertion drops `Publish (draft)`; asserts the `Publish Center` link href `#tab=publish&item=<id>` and no `publish-drawer` mount. |
| apps/board/tests/desk/publish-drawer-view.test.ts | 363-378 | Wiring test now asserts Studio has no `<PublishDrawer` and links to `#tab=publish`, and `publish-center.tsx` calls `buildPublishDagNodes`/`canLaunchPublish`/`isSafePublicUrl`/`client.retryRun`/`client.refreshBot`. |
| docs/04_DESIGN.md | 2172-2174 | Format-adaptive Studio summary drops the publish drawer from `studio-panel.tsx`'s shared chrome. |
| docs/04_DESIGN.md | 2317-2352 | Replaced the G867 R4 drawer bullet with the consolidated Publish Center UI contract (controls, test ids, gating, Studio consolidation, helper exports, legacy drawer unmounted); backend `mode`/`presets`/`publishSummary` remain documented at 2132-2151. |

#### Review remediation — review #1 returned PARTIAL; DAG node ids + CLI publish label fixed (2026-12-18)

Review #1 (child `14e5fee8`) scored R1, R3 MET and R2 PARTIAL (AC1 PARTIAL) with one P2 and two P3 findings:

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P2 | `PUBLISH_DAG_NODE_IDS` listed `verify`/`classify`, which are not `kk-publish.yaml` nodes (its nine are `plan, check, send-confirm, send, send-retry, diagnose, repair, settle, report`), so `send-retry`/`settle` never rendered | constant corrected to the real nine node ids; the DAG test now drives `send-retry`/`settle` states |
| 2 | P3 | `kk desk publish` printed `(live)` for a new `draft` launch (it used the legacy `dummy` boolean) | the command now prints `result.mode` (`dummy` / `draft` / `live`), accepts `--mode dummy\\|draft\\|live` (validated), drops the stale `--preset` default `'desk'` so the per-format default preset applies on the CLI path, and names Rehearsal/Draft/Live in the option help |
| 3 | P3 (DEFER) | the Run Inspector timeline carries no publish-node `step-timing.json` records, so non-`send` DAG nodes stay pending on desk runs | DEFERRED as the reviewer scoped it: the 0557 Run Inspector timeline seam owns the step source; 0560's node mapping is ready once the node ids arrive |

Also taken (P4): removed the now-unmounted `apps/board/src/desk/publish-drawer.tsx` and its wiring assertion (superseded by `publish-center.tsx`); `docs/04_DESIGN.md` row for `kk desk publish` updated to the six-format presets and Rehearsal/Draft/Live modes.

Verification: `tsc` cli + board 0; biome clean (3 files); CLI publish 8 pass / 0 fail, channels 13 pass / 0 fail, desk routes 43 pass / 0 fail; board desk 191 pass / 0 fail (`publish-drawer-view.ts` 100%/100%); `bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26 pass / 0 fail (108 s); `spur task gate 0560 light` PASS (20 changed files, 6 checks).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/channels.test.ts tests/desk/publish.test.ts tests/desk/schemas.test.ts tests/publish-channels-link.test.ts tests/publish-core.test.ts tests/publish-dispatch.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), cd apps/cli && bun run typecheck (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/publish-drawer-view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/publish-drawer-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/channels.test.ts tests/desk/publish.test.ts tests/desk/schemas.test.ts tests/publish-channels-link.test.ts tests/publish-core.test.ts tests/publish-dispatch.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/index.tsx apps/board/src/desk/publish-center.tsx apps/board/src/desk/publish-drawer-view.ts apps/board/src/desk/studio-panel.tsx apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/publish-drawer-view.test.ts apps/board/tests/installed-board.test.ts apps/cli/src/board/desk.ts apps/cli/src/commands/desk.ts apps/cli/src/desk/channels.ts apps/cli/src/desk/publish.ts apps/cli/src/desk/schemas.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/desk/channels.test.ts apps/cli/tests/desk/publish.test.ts (PASS), bun run test-pre-check (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/publish-drawer-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/channels.test.ts tests/desk/publish.test.ts tests/desk/schemas.test.ts tests/publish-channels-link.test.ts tests/publish-core.test.ts tests/publish-dispatch.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), cd apps/board && bun run typecheck (PASS), cd apps/cli && bun run typecheck (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`, `docs/tasks/0557_run-trace-intermediate-artifact-inspector-api-and-debugging-.md`
- ADR: `docs/00_ADR.md` (ADR-022 live consent, ADR-053 publish core, ADR-069 Amendment 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.5)
- Approved static prototype: `docs/design/prototypes/kk-desk/publish-center.html`
- Live publish seams: `apps/cli/src/desk/publish.ts:19-120`, `apps/cli/src/publish-core.ts:37-68,215-238`, `apps/cli/src/publish-matrix.ts:74-90,163-172`, `plugins/kk/workflows/kk-publish.yaml:30-90`

### History

- 2026-12-18T04:38:56.138Z todo → wip (system)
- 2026-12-18T04:54:52.228Z wip → testing (system)
- 2026-12-18T04:54:54.085Z testing → done (system)

