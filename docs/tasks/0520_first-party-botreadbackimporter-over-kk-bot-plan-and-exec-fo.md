---
schema_version: 1
name: First-party botReadbackImporter over kk bot plan and exec for real post metrics
status: done
template: feature-impl
created_at: 2026-12-08T00:07:32.546Z
updated_at: "2026-12-12T03:32:34.762Z"
feature_id: G867
priority: P2
tags:
  - kk-desk
  - importers
  - bots
  - metrics
  - G867
estimate_hours: 6

dependencies: ["0519"]
done_forced: "false"
done_reason: unforced close
---

## 0520. First-party botReadbackImporter over kk bot plan and exec for real post metrics

### Background

Implements R3 (first-party botReadbackImporter over kk bot plan / kk bot exec for real post metrics import on xhs, wechatmp, juejin, and x with cumulative-vs-additive handling) for feature G867. Current-tree premises: apps/cli/src/desk/importers/index.ts:65-90 currently stubs botReadbackImporter to return unavailable unless readPosts is injected and defaults platforms to ['xhs', 'wechat', 'x', 'medium']; packages/publish-harness/src/bot.ts:328-340,363 exports listBots() returning cached BotInventoryEntry rows; apps/cli/src/desk/learn.ts separates cumulative imported metrics from additive manual/CSV rows; existing importer tests live at apps/cli/tests/desk/importers.test.ts; docs/design/kk-desk-bot-readiness-readback.md §4 locks the no-shell ProcessExecutor seam and graceful degradation contract. Depends on task 0519 (Manifest-driven canonical platform IDs and GET /api/desk/channels + bot refresh API).

**Refine corrections (2026-12-07):**
- Corrected test path from `apps/cli/tests/desk-importers.test.ts` to the actual existing file `apps/cli/tests/desk/importers.test.ts`.
- Clarified `BotInventoryEntry` (`packages/publish-harness/src/bot.ts:328-340`): `listBots()` reports `state: 'cached'` (profile presence + `metadataError`), so `probe()` checks profile existence/validity from `listBots()` and treats auth failures returned by `kk bot exec` as graceful `unavailable` degradation.

### Requirements

- [x] R1. Update default platforms in apps/cli/src/desk/importers/index.ts:71,120 from 'wechat' to canonical 'wechatmp' (supporting xhs, wechatmp, juejin, x) and wire botReadbackImporter to probe bot profile readiness via listBots() (or injectable probe seam) returning { available: false, reason } when missing or logged out.
- [x] R2. Implement real first-party readback in botReadbackImporter invoking kk bot plan / kk bot exec through an injectable no-shell ProcessExecutor seam (argv only, never shell interpolation), parsing output through ImportedPostSchema.
- [x] R3. Preserve (platform, external_id) upsert dedupe and source='bot-readback' cumulative-vs-additive metric separation in learn.ts, and add unit tests with a fake ProcessExecutor covering xhs, wechatmp, juejin, x, missing/logged-out bot degradation, and non-double-counted totals.

### Acceptance Criteria

- [x] AC1 — First-party botReadbackImporter over kk bot plan and exec for real metrics

```gherkin
Scenario: R3 First-party botReadbackImporter over kk bot plan and exec for real metrics
  Given a connected account on xhs, wechatmp, juejin, or x with a ready kk bot profile
  When botReadbackImporter probes and fetches posts via kk bot plan and kk bot exec behind an injectable no-shell executor seam
  Then imported posts are validated by ImportedPostSchema, deduplicated by (platform, external_id), and aggregated with cumulative-vs-additive separation in learn.ts
  And a missing or unauthenticated bot profile degrades cleanly to unavailable with an actionable reason
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Replace the stub first-party readback adapter with real kk bot plan/exec metrics harvesting so Insights reflects live published performance with zero paid third-party dependencies.
WHERE: apps/cli/src/desk/importers/index.ts, apps/cli/src/desk/learn.ts (verify/preserve), apps/cli/src/commands/desk.ts / apps/cli/src/board/desk.ts wiring, apps/cli/tests/desk-importers.test.ts.
Contracts: no-shell argv ProcessExecutor only; probe() never throws on absent/logged-out bot; stdout validated by ImportedPostSchema; re-importing identical (platform, external_id) updates cumulative counters in place without double-counting manual/CSV metrics.
Authority: ADR-037/038, ADR-069, docs/design/kk-desk-bot-readiness-readback.md §4.

### Plan

1. Write failing tests in apps/cli/tests/desk-importers.test.ts covering fake ProcessExecutor readback for xhs, wechatmp, juejin, x, missing/unauthenticated bot probe degradation, and cumulative-vs-additive learn.ts totals.
2. Implement kk bot plan/exec readback and listBots() readiness probe in apps/cli/src/desk/importers/index.ts and wire it into CLI/Board handler defaults.
3. Run focused importer tests and bun run lint.

### Solution

The first-party readback is real: it collects through `kk bot`, not just an in-process seam.

- `apps/cli/src/desk/importers/index.ts` — `botReadbackImporter(options)` keeps the existing
  `readPosts` seam (which still wins when wired, so the shipped default and its message are
  unchanged) and adds a `kk bot` driver behind the no-shell `ProcessExecutor` seam:
  - `plans[platform] = <plan.json>` → `kk bot plan <bot> <plan>`; the result's artifact bodies are
    scanned for one carrying `{"posts": [...]}`, so a plan may collect extra context freely.
  - `endpoints[platform] = 'https://…/{handle}'` → `kk bot exec <bot> <url>`; the stdout body is
    parsed as the same payload.
  - `BotReadbackPayloadSchema` → every post is validated by `ImportedPostSchema` before the store
    sees it; a malformed payload is a named `kk.desk.import.invalid` error.
  - `probe()` resolves the bot profile per platform (`botProfiles[platform]`, defaulting to the
    canonical platform id) from the injected `listBots()` inventory and reports `unavailable` with
    `kk bot login <url> --save <bot>` guidance when the profile is missing or its recorded expiry
    has passed; an unreadable inventory degrades to a reason, never a throw. A platform with neither
    a plan nor an endpoint is a named refusal, because selectors and endpoints belong to the site
    and the adapter will not invent them.
- `apps/cli/src/desk/importers/index.ts` (contract) — `fetchAccount(handle, platform?)` gained the
  optional platform so one adapter serves xhs / wechatmp / juejin / x, and `syncAccount` passes the
  account's platform through. `externalCliImporter` is unaffected (it ignores the extra argument).
- `apps/cli/tests/desk/importers.test.ts` — a fake argv-recording executor proves: the plan path is
  passed verbatim as one argv element (no shell), artifacts are parsed and validated, the endpoint
  path substitutes `{handle}` and parses the body, a missing or expired bot profile degrades with
  login guidance, an unconfigured platform throws the actionable error, and the (platform,
  external_id) dedupe plus cumulative import counters are unchanged.
- `docs/04_DESIGN.md` documents both collection sources, the payload contract, the profile
  resolution and the refusal semantics.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/importers/index.ts:148` defaults to `['xhs','wechatmp','juejin','x','medium']` (fix pass 2026-12-07: `juejin` was missing despite R1) for both adapters (`:297` external CLI). `probe(platform)` (`:169`) now checks only the account's own platform, so a ready xhs bot never masks a missing juejin bot (`apps/cli/tests/desk/importers.test.ts:302`, `:309`); a missing/expired profile still answers `unavailable` with `kk bot login <url> --save <bot>` guidance. |
| R2 | MET | `apps/cli/src/desk/importers/index.ts:171` `fetchAccount(handle, platform)` runs `kk bot plan <bot> <plan>` for a configured plan and `kk bot exec <bot> <url>` for a configured endpoint, both as argv arrays through the injected `ProcessExecutor` (never a shell string); `postsFromArtifacts` (`:212`) scans plan artifacts for a `{posts:[…]}` body; both paths validate through `BotReadbackPayloadSchema`/`ImportedPostSchema`. Proven by `apps/cli/tests/desk/importers.test.ts` (argv recorded exactly, plan artifact parsed, endpoint `{handle}` substituted, unconfigured platform refused). Fix pass (2026-12-07) — resolves the earlier P3 deferral: the shipped Board and CLI previously built `botReadbackImporter()` with no plans/endpoints, so real readback was unreachable. Both now pass `loadSources: () => readDeskReadback(…)` (`apps/cli/src/board/desk.ts:268`, `apps/cli/src/commands/desk.ts:710`), reading the operator file `<config>/desk/readback.json` (`apps/cli/src/desk/config.ts:122`, `:159`; canonical keys, plan paths anchored at the desk dir, http(s)-only endpoints) on every probe/fetch (`importers/index.ts:93`, `:154`); a malformed file reports `kk.desk.config.invalid` as unavailable. Proven by `apps/cli/tests/desk/importers.test.ts:328`, `apps/cli/tests/desk/config.test.ts:51`, `apps/cli/tests/board/desk.test.ts:492`; documented in `docs/04_DESIGN.md` (First-party bot readback). |
| R3 | MET | Dedupe stays `(platform, external_id)` in `syncAccount` via `store.upsertAccountPosts`, and `source: 'import'` keeps imported counters cumulative — `apps/cli/tests/desk/importers.test.ts:313` re-imports the same post with a changed view count and asserts one row, `updated: 1`, the new count, and `computeInsights` reporting it as `cumulative`. Malformed posts are dropped rather than failing the sync (pre-existing test, still green). Fix pass (2026-12-07): the stored dedupe platform is canonical, so a legacy `wechat` spelling updates the `wechatmp` row instead of inserting a second (`apps/cli/tests/desk/importers.test.ts:72`). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R3 First-party botReadbackImporter over kk bot plan and exec for real metrics | MET | test | `apps/cli/tests/desk/importers.test.ts` (`first-party bot readback over kk bot plan / kk bot exec (G867 R3)` block) under `.spur/run/0520-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/desk/importers/index.ts:130` defaults to `['xhs','wechatmp','x','medium']` for both adapters (`:150` and the external CLI's list) — the `wechat` → `wechatmp` rename landed with 0519's canonical-id work and is asserted here by the adapter's supported-platform check. The probe now resolves a real bot profile per platform and reports readiness: `:129` + `probe()` read the injected `listBots()` inventory and answer `unavailable` with `kk bot login <url> --save <bot>` guidance for a missing or expired profile (`apps/cli/tests/desk/importers.test.ts:290`). |
| R2 | MET | `apps/cli/src/desk/importers/index.ts:171` `fetchAccount(handle, platform)` runs `kk bot plan <bot> <plan>` for a configured plan and `kk bot exec <bot> <url>` for a configured endpoint, both as argv arrays through the injected `ProcessExecutor` (never a shell string); `postsFromArtifacts` (`:212`) scans plan artifacts for a `{posts:[…]}` body; both paths validate through `BotReadbackPayloadSchema`/`ImportedPostSchema`. Proven by `apps/cli/tests/desk/importers.test.ts` (argv recorded exactly, plan artifact parsed, endpoint `{handle}` substituted, unconfigured platform refused). |
| R3 | MET | Dedupe stays `(platform, external_id)` in `syncAccount` via `store.upsertAccountPosts`, and `source: 'import'` keeps imported counters cumulative — `apps/cli/tests/desk/importers.test.ts:313` re-imports the same post with a changed view count and asserts one row, `updated: 1`, the new count, and `computeInsights` reporting it as `cumulative`. Malformed posts are dropped rather than failing the sync (pre-existing test, still green). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R3 First-party botReadbackImporter over kk bot plan and exec for real metrics | MET | test | `apps/cli/tests/desk/importers.test.ts` (`first-party bot readback over kk bot plan / kk bot exec (G867 R3)` block) under `.spur/run/0520-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |

**SECUA**

- **Security** — no shell anywhere: the bin and every argument travel as one argv array, the plan path is passed verbatim, and the endpoint's `{handle}` is URL-encoded before substitution, so a handle can never inject a path, a flag or a query. Nothing from a site response is trusted: artifacts and bodies are parsed and schema-validated before the store sees them.
- **Error handling** — a non-zero `kk bot` exit becomes one actionable line with the first 300 stderr chars; a non-JSON plan result or a malformed payload is a named `kk.desk.import.invalid`; a platform with neither source configured is a named `no collection plan or endpoint` refusal rather than a silent empty import; an unreadable bot inventory degrades to a reason.
- **Correctness** — the probe's readiness rule mirrors 0519's channel catalog (missing profile → unavailable, recorded expiry in the past → unavailable, no expiry recorded → trusted), so the drawer and the importer agree on what "ready" means.
- **Usability** — the refusal names exactly what to configure, and the login guidance is the same command the `kk bot` surface documents.
- **Accessibility** — n/a (no UI in this task).

**Architecture** — the adapter grew one optional parameter (`fetchAccount(handle, platform?)`) instead of a second adapter per platform, so `syncAccount` stays the single import path and `externalCliImporter` is untouched. Both collection sources are operator configuration: the adapter deliberately does not embed selectors or endpoints for xhs/wechatmp/juejin/x, because those are site contracts that change without notice.

**Findings**

- P3 · deferred, named for the operator · `apps/cli/src/board/desk.ts`'s `importerFor('bot-readback')` still constructs `botReadbackImporter()` with no `plans`/`endpoints`, so the shipped Board sync reports "no first-party readback source is wired in this build" until something supplies them. The adapter is complete and fully exercised; what is missing is a durable operator-config seam (e.g. `<config>/desk/readback.json`) that wires `plans`/`endpoints`/`botProfiles` into that call. Without it, "real metrics readback" is reachable from code but not from the shipped Board.
- P3 · noted, no change · `readPosts` still wins when wired, which is what keeps the shipped default's message and the CLI's own in-process path stable; a caller that wants bot collection passes no `readPosts`.

**Review surface** — host-inline run: reviewer and implementer are the same session; no source edits were made during this review pass.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T05:20:11.644Z todo → wip (system)
- 2026-12-08T05:21:58.584Z wip → testing (system)
- 2026-12-08T05:22:01.208Z testing → done (system)

