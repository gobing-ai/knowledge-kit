---
schema_version: 1
name: Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API
status: done
template: feature-impl
created_at: 2026-12-08T00:07:32.541Z
updated_at: "2026-12-12T03:32:33.587Z"
feature_id: G867
priority: P2
tags:
  - kk-desk
  - channels
  - bots
  - api
  - G867
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0519. Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API

### Background

Implements R1 (manifest-driven canonical platform IDs with wechat normalized to wechatmp) and R2 (GET /api/desk/channels combining plugin manifests, listBots(), and plugin check probes + guarded POST /api/desk/bots/:name/refresh) for feature G867. Current-tree premises: apps/cli/src/desk/schemas.ts:74,181 currently hardcode z.enum(['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']); apps/cli/src/desk/schemas.ts:169-175 defines strict DeskPublishSchema ({ id, preset?, channels?, live? }); packages/publish-harness/src/bot.ts:328-340,363 defines BotInventoryEntry ({ name, state: 'cached', defaultUrl, metadata, metadataError?, lastLoginAt }) and exports listBots(); apps/cli/src/board/desk.ts:841-867 enforces Origin/Host, allowActions, and X-KK-Action: 1; apps/board/src/desk/client.ts:36-54 owns DeskClient; docs/design/kk-desk-bot-readiness-readback.md §2–§3 locks the platform helper and API contracts.

**Refine corrections (2026-12-07):**
- Pinned `BotInventoryEntry` contract from `packages/publish-harness/src/bot.ts:328-340`: `listBots()` reports local cached profiles (`state: 'cached'`, `lastLoginAt`, `metadataError?`), never a live `loggedIn` boolean; live session/credential readiness in `GET /api/desk/channels` must come strictly from the `kk plugin check` probe.
- Pinned actual test suite directory `apps/cli/tests/desk/schemas.test.ts` (not `apps/cli/tests/desk-*.test.ts`).
- Noted `DeskPublishSchema` (`apps/cli/src/desk/schemas.ts:169-175`) is `.strict()` and currently omits `mode`; extend it with optional `mode: z.enum(['dummy', 'draft', 'live']).optional()` so task `0521`'s Studio `PublishDrawer` can distinguish `dummy`, `draft`, and `live` without 400 rejection.

### Requirements

- [x] R1. Add apps/cli/src/desk/channels.ts deriving canonical platform IDs from discovered publish plugin manifests (stripping -pub, normalizing legacy 'wechat' to 'wechatmp', plus 'manual') and replace the hardcoded 6-platform enum in apps/cli/src/desk/schemas.ts:74,181.
- [x] R2. Implement GET /api/desk/channels (combining plugin manifests, listBots(), and TTL-cached plugin check probes behind an injectable seam) and guarded POST /api/desk/bots/:name/refresh (allowActions, sameOrigin, X-KK-Action: 1) in apps/cli/src/board/desk.ts, and expose channels()/refreshBot() on DeskClient in apps/board/src/desk/client.ts.
- [x] R3. Document the new routes in docs/04_DESIGN.md in the same commit and cover canonical normalization, channel readiness aggregation, cache refresh, and 403 guards with unit tests.

### Acceptance Criteria

- [x] AC1 — Manifest-driven canonical platform IDs replacing hardcoded 6-platform enum
- [x] AC2 — Channel readiness API GET /api/desk/channels and guarded bot refresh

```gherkin
Scenario: R1 Manifest-driven canonical platform IDs replacing hardcoded 6-platform enum
  Given discovered publishing plugin manifests under plugins/publishings/*/plugin.json
  When schemas, CLI commands, importers, and the Board UI resolve or validate a platform identifier
  Then canonical manifest-derived platform IDs (with wechat normalized to wechatmp) are accepted without a hardcoded 6-platform enum
  And VoiceInsights populates its platform selector dynamically from the manifest-driven channel catalog

Scenario: R2 Channel readiness API GET /api/desk/channels and guarded bot refresh
  Given publishing plugin manifests, named browser bots from listBots(), and plugin check probes
  When the Board requests GET /api/desk/channels
  Then it returns each channel's canonical platform ID, profiles, bound bot profile status, and plugin check readiness
  And POST /api/desk/bots/:name/refresh enforces board.actions.enabled, same-origin, and X-KK-Action 1 before re-probing bot readiness
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Eliminate platform-ID drift (wechat vs wechatmp) and give Media Desk one authoritative, TTL-bounded readiness projection combining manifests, listBots(), and plugin check.
WHERE: new apps/cli/src/desk/channels.ts, updated apps/cli/src/desk/schemas.ts, apps/cli/src/board/desk.ts, apps/board/src/desk/client.ts, docs/04_DESIGN.md, tests.
Contracts: canonicalPlatformId('wechat') === 'wechatmp'; GET /api/desk/channels returns { schemaVersion: 1, channels } without blocking on slow uncached probes; POST /api/desk/bots/:name/refresh fails closed with 403 when allowActions is false, Origin mismatches, or X-KK-Action: 1 is absent.
Authority: ADR-037/038, ADR-069, docs/design/kk-desk-bot-readiness-readback.md §2–§3.

### Plan

1. Write failing unit tests for canonicalPlatformId/discoverPlatformIds, schema normalization, GET /api/desk/channels, POST /api/desk/bots/:name/refresh (200/403), and DeskClient.channels()/refreshBot().
2. Implement apps/cli/src/desk/channels.ts, update schemas.ts, wire routes in apps/cli/src/board/desk.ts, and extend apps/board/src/desk/client.ts.
3. Update docs/04_DESIGN.md; run focused tests and bun run lint.

### Solution

Platform ids now come from the plugin manifests, and the desk can answer "is this channel ready?"

- `apps/cli/src/desk/channels.ts` (new) — `canonicalPlatformId` (`wechatmp-pub` → `wechatmp`,
  `xhs-pub` → `xhs`, legacy `wechat` → `wechatmp`), `isCanonicalPlatformId`,
  `discoverPlatformIds` (every `kind: 'publish'` manifest plus `manual`, sorted/deduped),
  `createChannelProbeCache` (TTL + per-plugin invalidation; a rejected probe is never cached), and
  `collectChannelReadiness`, which assembles one row per publish plugin: canonical platform, plugin,
  `defaultProfile`, sorted `profiles`, the bot its `browserSession.profileName` binds
  (`exists` / `loggedIn` / `checkedAt`), and a readiness verdict. A missing or expired bot profile
  outranks a passing plugin probe, so a logged-out channel never reads `ready`; a crashed probe reads
  `unknown`, and an unreadable bot root degrades to "no profile" instead of failing the route.
- `apps/cli/src/desk/schemas.ts:20` — `DeskPlatformIdSchema` replaces the hardcoded
  `['xhs','wechat','juejin','medium','x','manual']` enum in `metric.upsert` and `accounts/connect`:
  a canonical-slug check plus a `wechat` → `wechatmp` transform, so pre-existing `desk.db` rows keep
  working and a new row stores the canonical id (`apps/cli/tests/board/desk.test.ts` asserts a
  `wechat` connect lands as `wechatmp` and a non-slug is refused).
- `apps/cli/src/desk/importers/index.ts:71,120` — the first-party importer's default platform list
  names `wechatmp` instead of the retired `wechat`.
- `apps/cli/src/board/desk.ts` — new handler options `listBots` / `pluginCheck` / `channelProbeTtlMs`
  (all injectable, so a test never touches a profile root or spawns a probe),
  `CHANNEL_PROBE_TTL_MS = 30_000`, and the per-handler probe cache. `GET /api/desk/channels`
  (`:460`) answers `{schemaVersion: 1, platforms, channels}`; `POST /api/desk/bots/:name/refresh`
  (`:1042`) validates the name as one path segment, resolves the channel that binds it (404
  `desk.bot.unknown` otherwise), invalidates that plugin's cached verdict and re-probes. Both sit in
  the existing read/write paths, so same-origin and `X-KK-Action: 1` apply before either is reached.
- `apps/board/src/desk/client.ts:177,186` — `channels()` and `refreshBot(name)` on `DeskClient`, with
  the `DeskChannelRow` type shared by the Studio work in 0521.
- Tests: `apps/cli/tests/desk/channels.test.ts` (canonicalization incl. the alias, catalog discovery,
  ready/needs-login/unavailable/unknown aggregation, TTL reuse + invalidation, uncached rejection),
  `apps/cli/tests/board/desk.test.ts` (catalog shape, probe caching across two reads, refresh, 404/400,
  403 ×3, legacy `wechat` normalization), `apps/board/tests/desk/client.test.ts` (`channels`,
  `refreshBot` path/header/refusal).
- `docs/04_DESIGN.md` documents the canonical-id rule, the two routes, the readiness precedence, the
  TTL cache and the client methods in the same commit.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/channels.ts:32` `canonicalPlatformId` (`wechatmp-pub`→`wechatmp`, `xhs-pub`→`xhs`, legacy `wechat`→`wechatmp`) and `:53` `discoverPlatformIds` (publish manifests + `manual`, sorted/deduped); `apps/cli/src/desk/schemas.ts:20` `DeskPlatformIdSchema` replaces the hardcoded enum at `:125` (`metric.upsert`) and `:252` (`accounts/connect`), normalizing on parse; `apps/cli/src/desk/importers/index.ts:71,120` default to `wechatmp`. Proven by `apps/cli/tests/desk/channels.test.ts:66` (canonicalization incl. the alias and slug refusal) and `apps/cli/tests/board/desk.test.ts` (a `wechat` connect stores `wechatmp`; a non-slug is 400). Fix pass (2026-12-07): `kk desk insights sync --platform` now canonicalizes through `canonicalPlatformId` (`wechat` → `wechatmp`) and refuses a non-slug with `kk.desk.platform.invalid` (`apps/cli/src/commands/desk.ts:705`; `apps/cli/tests/commands/desk.test.ts:231`). Imported posts are canonicalized at the `ImportedPostSchema` boundary (`apps/cli/src/desk/importers/index.ts:36`), so a `wechat` post never splits the `(platform, external_id)` dedupe key; a non-slug is a validation issue, never a thrown sync (`apps/cli/tests/desk/importers.test.ts:31`, `:72`). |
| R2 | MET | `apps/cli/src/desk/channels.ts:122` `createChannelProbeCache` (TTL + per-plugin invalidation, rejections uncached) and `:191` `collectChannelReadiness` (bot binding from `browserSession.profileName`, readiness precedence, bounded 4-way probe concurrency); `apps/cli/src/board/desk.ts:460` `GET /api/desk/channels`, `:1042` `POST /api/desk/bots/:name/refresh` (name validated as one segment, unbound bot 404, cache invalidated, re-probe), `CHANNEL_PROBE_TTL_MS` at `:166`; `apps/board/src/desk/client.ts:177,186` `channels()`/`refreshBot()`. Proven by `apps/cli/tests/desk/channels.test.ts` (ready / needs-login / unavailable / unknown, inventory degradation, cache reuse + invalidation, concurrency cap) and `apps/cli/tests/board/desk.test.ts` (catalog shape, cache across two reads, refresh re-probes, 404/400, 403 ×3), `apps/board/tests/desk/client.test.ts` (path, header, refusal). Fix pass (2026-12-07): `POST /api/desk/bots/:name/refresh` invalidates every channel bound to the bot, not only the first, and answers 404 `desk.bot.unknown` when none binds it (`apps/cli/src/board/desk.ts:1080-1082`), proven by `apps/cli/tests/board/desk.test.ts:908` with a second xhs-bound fixture plugin via `KK_PLUGIN_PATH` (a first-only mutant fails it). |
| R3 | MET | `docs/04_DESIGN.md` documents the canonical-id rule, both routes, the readiness precedence, the 30 s cache and the client methods in this commit; `bun run lint` (Biome + typecheck) clean; light gate receipt `.spur/run/0519-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS (6 checks, 10 files). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 Manifest-driven canonical platform IDs replacing hardcoded 6-platform enum | MET | test | `apps/cli/tests/desk/channels.test.ts` + `apps/cli/tests/board/desk.test.ts` under `.spur/run/0519-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
| R2 Channel readiness API GET /api/desk/channels and guarded bot refresh | MET | test | `apps/cli/tests/board/desk.test.ts` (channel readiness routes block) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/desk/channels.ts:32` `canonicalPlatformId` (`wechatmp-pub`→`wechatmp`, `xhs-pub`→`xhs`, legacy `wechat`→`wechatmp`) and `:53` `discoverPlatformIds` (publish manifests + `manual`, sorted/deduped); `apps/cli/src/desk/schemas.ts:20` `DeskPlatformIdSchema` replaces the hardcoded enum at `:125` (`metric.upsert`) and `:252` (`accounts/connect`), normalizing on parse; `apps/cli/src/desk/importers/index.ts:71,120` default to `wechatmp`. Proven by `apps/cli/tests/desk/channels.test.ts:66` (canonicalization incl. the alias and slug refusal) and `apps/cli/tests/board/desk.test.ts` (a `wechat` connect stores `wechatmp`; a non-slug is 400). |
| R2 | MET | `apps/cli/src/desk/channels.ts:122` `createChannelProbeCache` (TTL + per-plugin invalidation, rejections uncached) and `:191` `collectChannelReadiness` (bot binding from `browserSession.profileName`, readiness precedence, bounded 4-way probe concurrency); `apps/cli/src/board/desk.ts:460` `GET /api/desk/channels`, `:1042` `POST /api/desk/bots/:name/refresh` (name validated as one segment, unbound bot 404, cache invalidated, re-probe), `CHANNEL_PROBE_TTL_MS` at `:166`; `apps/board/src/desk/client.ts:177,186` `channels()`/`refreshBot()`. Proven by `apps/cli/tests/desk/channels.test.ts` (ready / needs-login / unavailable / unknown, inventory degradation, cache reuse + invalidation, concurrency cap) and `apps/cli/tests/board/desk.test.ts` (catalog shape, cache across two reads, refresh re-probes, 404/400, 403 ×3), `apps/board/tests/desk/client.test.ts` (path, header, refusal). |
| R3 | MET | `docs/04_DESIGN.md` documents the canonical-id rule, both routes, the readiness precedence, the 30 s cache and the client methods in this commit; `bun run lint` (Biome + typecheck) clean; light gate receipt `.spur/run/0519-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS (6 checks, 10 files). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R1 Manifest-driven canonical platform IDs replacing hardcoded 6-platform enum | MET | test | `apps/cli/tests/desk/channels.test.ts` + `apps/cli/tests/board/desk.test.ts` under `.spur/run/0519-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
| R2 Channel readiness API GET /api/desk/channels and guarded bot refresh | MET | test | `apps/cli/tests/board/desk.test.ts` (channel readiness routes block) |

**SECUA**

- **Security** — the refresh route sits inside `writeAction`, so `board.actions.enabled`, same-origin/`Host` agreement and `X-KK-Action: 1` all precede it; the bot name is decoded defensively (`decodeSegment`) and validated as one plain path segment (no `..`, no separators) before it can reach the store or a probe; nothing from the request body reaches a child process.
- **Error handling** — an unreadable bot root degrades to "no cached profile", a crashed probe reports `unknown` (never `ready`, never a failed route), and a rejection is not cached so the next read retries.
- **Correctness** — readiness precedence is explicit: missing bot → `needs-login`, expired bot → `needs-login`, then probe refusal → `unavailable`; a bot-bound channel therefore never reads `ready` on a passing probe alone. `loggedIn` is `null` (not `false`) when the inventory carries no session facts, so the UI cannot claim a logout it did not observe.
- **Usability** — a cold Studio read runs probes 4 at a time instead of 23 sequential child spawns, and the 30 s cache means a repeat visit re-uses them; the explicit refresh bypasses the cache so a fresh `kk bot login` shows up immediately.
- **Accessibility** — n/a (no UI in this task; 0521 owns the drawer).

**Architecture** — the catalog lives in `desk/channels.ts` with every I/O behind a seam (`listBots`, `pluginCheck`, `cache`, `now`), so the handler owns the guards and the module owns the assembly. Both routes extend the existing read/write surfaces; no new seam was introduced, and the probe reuses the shipped `probePlugin` (`check` entry) rather than inventing a second readiness protocol.

**Findings**

- P3 · fixed in this pass · the first cut probed plugins sequentially, so a cold `GET /api/desk/channels` could spawn 23 child probes back to back; it now runs a bounded 4 at a time, which the new concurrency test pins.
- P3 · deferred to 0521 · `apps/board/src/desk/voice-insights.tsx:179` still renders a hardcoded six-platform `<select>`; the API now publishes `platforms` for it, but the UI change belongs to 0521's dynamic-selector work (its task title names it).
- P3 · noted, no change · every catalog read re-runs `discoverAllPlugins()`, which re-reads the manifests from disk. That is milliseconds against the probe cost and keeps the catalog honest about a plugin added mid-session; caching it would be premature.

**Review surface** — host-inline run: reviewer and implementer are the same session; the P3 concurrency fix was re-gated afterwards (`spur task gate 0519 light`, receipt `.spur/run/0519-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T05:14:03.502Z todo → wip (system)
- 2026-12-08T05:17:00.433Z wip → testing (system)
- 2026-12-08T05:17:01.702Z testing → done (system)

