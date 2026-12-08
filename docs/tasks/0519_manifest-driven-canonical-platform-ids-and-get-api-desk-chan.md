---
schema_version: 1
name: Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API
status: todo
template: feature-impl
created_at: 2026-12-08T00:07:32.541Z
updated_at: "2026-12-08T00:15:53.031Z"
feature_id: G867
priority: P2
tags:
  - kk-desk
  - channels
  - bots
  - api
  - G867
estimate_hours: 5

---

## 0519. Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API

### Background

Implements R1 (manifest-driven canonical platform IDs with wechat normalized to wechatmp) and R2 (GET /api/desk/channels combining plugin manifests, listBots(), and plugin check probes + guarded POST /api/desk/bots/:name/refresh) for feature G867. Current-tree premises: apps/cli/src/desk/schemas.ts:74,181 currently hardcode z.enum(['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']); apps/cli/src/desk/schemas.ts:169-175 defines strict DeskPublishSchema ({ id, preset?, channels?, live? }); packages/publish-harness/src/bot.ts:328-340,363 defines BotInventoryEntry ({ name, state: 'cached', defaultUrl, metadata, metadataError?, lastLoginAt }) and exports listBots(); apps/cli/src/board/desk.ts:841-867 enforces Origin/Host, allowActions, and X-KK-Action: 1; apps/board/src/desk/client.ts:36-54 owns DeskClient; docs/design/kk-desk-bot-readiness-readback.md §2–§3 locks the platform helper and API contracts.

**Refine corrections (2026-12-07):**
- Pinned `BotInventoryEntry` contract from `packages/publish-harness/src/bot.ts:328-340`: `listBots()` reports local cached profiles (`state: 'cached'`, `lastLoginAt`, `metadataError?`), never a live `loggedIn` boolean; live session/credential readiness in `GET /api/desk/channels` must come strictly from the `kk plugin check` probe.
- Pinned actual test suite directory `apps/cli/tests/desk/schemas.test.ts` (not `apps/cli/tests/desk-*.test.ts`).
- Noted `DeskPublishSchema` (`apps/cli/src/desk/schemas.ts:169-175`) is `.strict()` and currently omits `mode`; extend it with optional `mode: z.enum(['dummy', 'draft', 'live']).optional()` so task `0521`'s Studio `PublishDrawer` can distinguish `dummy`, `draft`, and `live` without 400 rejection.

### Requirements

- [ ] R1. Add apps/cli/src/desk/channels.ts deriving canonical platform IDs from discovered publish plugin manifests (stripping -pub, normalizing legacy 'wechat' to 'wechatmp', plus 'manual') and replace the hardcoded 6-platform enum in apps/cli/src/desk/schemas.ts:74,181.
- [ ] R2. Implement GET /api/desk/channels (combining plugin manifests, listBots(), and TTL-cached plugin check probes behind an injectable seam) and guarded POST /api/desk/bots/:name/refresh (allowActions, sameOrigin, X-KK-Action: 1) in apps/cli/src/board/desk.ts, and expose channels()/refreshBot() on DeskClient in apps/board/src/desk/client.ts.
- [ ] R3. Document the new routes in docs/04_DESIGN.md in the same commit and cover canonical normalization, channel readiness aggregation, cache refresh, and 403 guards with unit tests.

### Acceptance Criteria

- [ ] AC1 — Manifest-driven canonical platform IDs replacing hardcoded 6-platform enum
- [ ] AC2 — Channel readiness API GET /api/desk/channels and guarded bot refresh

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
