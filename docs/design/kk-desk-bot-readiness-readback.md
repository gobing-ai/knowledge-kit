# Media Desk `kk bot` Readiness, Multi-Channel Publishing & Real Metrics Readback (G867)

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `1367547fe`: `apps/board/src/desk/publish-drawer.tsx`.

## 1. Context & Boundaries

- **Feature:** `G867` (ADR-037/038 named browser bots, ADR-053 shared publish matrix, ADR-069 Media Desk).
- **Status:** shipped — G867 (tasks 0519–0521); feature-level verification pending.
- **Problem:** Media Desk currently hardcodes a 6-platform enum (`['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']`, mismatching canonical `wechatmp-pub`), `botReadbackImporter` is a stub returning `unavailable`, and Studio's Publish action has no channel/bot readiness preflight, mode selector (`dummy`/`draft`/`live`), or receipt links.
- **Out of scope:** Full 5-tab UI redesign (`G868`), `desk.db` → `kk.db` merge (`G869`).

## 2. Manifest-Driven Canonical Platform IDs

- Add a single helper `canonicalPlatformId(raw: string)` + `discoverPlatformIds(plugins)` in `apps/cli/src/desk/channels.ts`:
  - Derives canonical IDs from discovered `kind: 'publish'` plugin manifests by stripping `-pub` (`wechatmp-pub` → `wechatmp`, `xhs-pub` → `xhs`, `juejin-pub` → `juejin`, `x-pub` → `x`, etc.) plus `'manual'` for offline CSV/manual entries.
  - Normalizes legacy alias `'wechat'` → `'wechatmp'` so existing `desk.db` accounts/metrics remain readable and valid.
- Replace the hardcoded `z.enum(['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual'])` in `apps/cli/src/desk/schemas.ts:74,181` with a validated non-empty canonical slug schema (normalizing `'wechat'` → `'wechatmp'`).
- Update `apps/cli/src/desk/importers/index.ts:71,120` default platforms from `'wechat'` to `'wechatmp'` and update `apps/board/src/desk/voice-insights.tsx:179` to populate its `<select>` dynamically from `GET /api/desk/channels` (falling back to `['xhs', 'wechatmp', 'juejin', 'medium', 'x', 'manual']` while offline/loading).

## 3. Channel Readiness API (`GET /api/desk/channels` & `POST /api/desk/bots/:name/refresh`)

- **`GET /api/desk/channels`** in `apps/cli/src/board/desk.ts` (read-only, same-origin):
  - Combines:
    1. Discovered publish plugin manifests (`name`, canonical `platform`, `publishing.defaultProfile`, `publishing.profiles`).
    2. Named browser bot inventory from `listBots()` (`packages/publish-harness/src/bot.ts:363`) matched to each channel.
    3. Cached/bounded plugin readiness probe (`kk plugin check <plugin> --json` behind an injectable `pluginCheck` seam with a short TTL cache so opening Studio never blocks).
  - Returns `{ schemaVersion: 1, platforms, channels }` — `platforms` is the discovered canonical id list, `channels` one row per publish plugin — where each row carries `{ platform, plugin, defaultProfile, profiles, bot: { name, exists, loggedIn, checkedAt } | null, readiness: { status: 'ready' | 'needs-login' | 'unavailable' | 'unknown', reason?: string } }`.
- **`POST /api/desk/bots/:name/refresh`** in `apps/cli/src/board/desk.ts` (guarded by `allowActions`, `sameOrigin`, `X-KK-Action: 1`, strict bot-name validation):
  - Invalidates the cached probe for that bot/channel, re-runs `listBots()` + `pluginCheck` probe, and returns the fresh readiness row.
- Add `channels()` and `refreshBot(name)` to `DeskClient` in `apps/board/src/desk/client.ts`.

## 4. First-Party `botReadbackImporter` over `kk bot plan` / `kk bot exec`

- Extend `botReadbackImporter` in `apps/cli/src/desk/importers/index.ts` with a real first-party driver for `xhs`, `wechatmp`, `juejin`, and `x`:
  - Uses an injectable no-shell `ProcessExecutor` (same pattern as `externalCliImporter`, argv only, never a shell string) to run `kk bot plan` / `kk bot exec` against the platform's named bot profile.
  - `probe()` checks bot profile existence/readiness via `listBots()` (or injected probe) and returns `{ available: false, reason }` when the profile is missing or logged out — never throwing on unconfigured hosts.
  - `fetchAccount(handle)` parses stdout through `ImportedPostSchema`, deduplicates on `(platform, external_id)` in `desk.db`, and preserves `source: 'bot-readback'` so `learn.ts` keeps cumulative imported counters separate from additive manual/CSV rows.

## 5. Channel-Aware Studio Publish Drawer

- Add a `PublishDrawer` component (in `apps/board/src/desk/publish-drawer.tsx`, mounted from `apps/board/src/desk/studio-panel.tsx`) built strictly with `@gobing-ai/spur/board/ui` (`Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`) + DaisyUI + `--color-spur-*` tokens:
  - Loads live channel readiness via `client.channels()` and displays per-channel status `Badge`s (`ready` / `needs-login` / `unavailable`) plus a per-bot `Refresh` button (`client.refreshBot(name)`).
  - Allows selecting target channels, publish mode (`dummy` default / `draft` / `live`), and launching `POST /api/desk/publish` with `{ id, channels, mode, live: mode === 'live' }`.
  - Lists recorded publish productions/receipts for the current item with clickable links/paths, and locks all mutating controls cleanly when `disabled` (`board.actions.enabled === false`).

## 6. Verification Strategy

- Unit tests: canonical platform normalization (`wechat` → `wechatmp`), `GET /api/desk/channels` & `POST /api/desk/bots/:name/refresh` (200/403 guards), `botReadbackImporter` over fake `ProcessExecutor` for `xhs`/`wechatmp`/`juejin`/`x` + unavailable degradation + cumulative-vs-additive `learn.ts` test, `DeskClient.channels()`/`refreshBot()`, and `PublishDrawer` view/state tests.
- Update `docs/04_DESIGN.md` in the same commit as the new API routes, rebuild with `bun scripts/build-board.ts`, and pass `bun run gate` (`>= 90%` per-file line & function coverage).
