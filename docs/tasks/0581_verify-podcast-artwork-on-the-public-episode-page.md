---
schema_version: 1
name: Verify podcast artwork on the public episode page
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.243Z
updated_at: "2026-12-29T18:14:43.232Z"
feature_id: L6
priority: P2
estimate_hours: 5

dependencies: ["0580"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0581. Verify podcast artwork on the public episode page

### Background

Implements R10 — Public verification distinguishes complete delivery from an API success.

plugins/publishings/podcast-pub/src/index.ts:1059 enriches the canonical URL best effort and :1136 updates the item. docs/design/daily-review-recovery.md:78 requires public confirmation.

**Refine corrections (2026-12-28)**
- An API acknowledgment does not establish public visibility. Verify initial publication as well as delayed repair.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Verify canonical identity, cover and OG metadata, one ordered region and decoded reachable asset content against the frozen plan. Bound polling and separate verification retries from writes.
- [x] R2. Given the API acknowledges an update but the public page is stale, uses a default cover or lacks a card, when the verifier checks the canonical page and image bytes against the plan, ensure bounded retries retain partial on mismatch and mark complete only for the correct cover, social image, single ordered card region and reachable expected assets.

Scope boundary. Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Public verification distinguishes complete delivery from an API success (req: R1; R2)
  Given the API acknowledges an update but the public page is stale, uses a default cover or lacks a card
  When the verifier checks the canonical page and image bytes against the plan
  Then bounded retries retain partial on mismatch and mark complete only for the correct cover, social image, single ordered card region and reachable expected assets
```

Verify with `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts`. Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.

### Q&A

**Decision (2026-12-28)** An API acknowledgment does not establish public visibility. Verify initial publication as well as delayed repair. Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Implement verifyPodcastArtwork in plugins/publishings/podcast-pub/src and call on both paths before marking complete. Use credential-free bounded GETs restricted to approved public origins including redirects. Check canonical identity, episode cover, og:image and exactly one ordered region when requested, none for zero cards. Decode and compare expected hosted content hashes, reject placeholders and HTML masquerading as images. Unknown transformations stay partial. Retry reads only on the existing due schedule. Persist mismatches and observation times, never repeat a confirmed PUT for cache lag.

Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R10. Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0580 expected hosted hashes and write confirmation. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/publishings/podcast-pub/tests/public-artwork.test.ts` (extend existing tests or create missing fixtures). Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Change map — HOW/WHERE (task 0581, ADR-075, `docs/design/daily-review-recovery.md` § "Episode reconciliation").

| File:line | Change |
| --- | --- |
| `plugins/publishings/podcast-pub/src/public-artwork.ts:19` | Bounded verification constants (3 redirects, 5 s timeout, 2 MiB page, 5 MiB image) and expected/observation contracts; `:569` `verifyPodcastArtwork` performs credential-free, cache-aware GETs via `boundedPublicGet` restricted to approved origins on every redirect hop, checks canonical/og:url/GUID identity, episode cover, og:image, exactly one ordered `kk-cards` region (none for zero cards), PNG/JPEG decode + sha256 comparison with 0580 expected hashes, rejecting default covers, placeholders, HTML/error pages, duplicate/missing/wrong-order cards and unreachable assets while unknown transformations stay `partial`. |
| `plugins/publishings/podcast-pub/src/microfeed-client.ts:287` | `boundedPublicGet` (result types at `:49`): the credential-free bounded public GET lives in microfeed-client's sanctioned transport HTTP boundary, so `public-artwork.ts` carries no direct `fetch(` (satisfies `no-direct-fetch`); enforces timeout, byte cap, manual redirects, approved-origin check per hop, `Cache-Control: no-cache`, and refuses URL credentials. |
| `plugins/publishings/podcast-pub/src/public-artwork.ts:635` | `expectedArtworkFromPublication` builds the initial-publication expectation from captured upload hashes, sorts cards and hashes the canonical region; `:674` `isExpectedHostedAssets` guards 0580 metadata before verification. |
| `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:219` | Exported read-only `extractOwnedCardRegions` so public verification reuses 0580's exact owned-region span rules. |
| `plugins/publishings/podcast-pub/src/index.ts:130` | Added `verifyPublicArtwork`/`approvedOrigins` options; `:1175` delayed repair verifies `expectedHostedAssets` after a successful reconcile and adds the `verification` observation; `:1267` helper gates both paths; `:1398`/`:1491` initial publication (hosted-audio and two-phase branches) captures local cover/social/card hashes and verifies the public page before returning complete/partial verification metadata. |
| `apps/cli/src/artwork-reconcile.ts:124` | Structured verification observation schema/history bound (max 16, `:148`) in `4-publish/artwork-repair.json`; `:588` complete observation marks 0579 `complete`/`none`, partial keeps `verifying`/`verify-artwork` with bounded `dueAt` (1/5/15 min then `exhausted`); `:647` persists mismatch reason; `:783` makes due `verifying` records eligible on the existing schedule; `:883` sends `verifyPublicArtwork: true` so retried reads never repeat a confirmed PUT. |
| `apps/cli/src/publish-matrix.ts:927` | Injects `verifyPublicArtwork: true` into a podcast target payload when the frozen `4-publish/artwork-status.json` exists, wiring initial publication public verification. |
| `plugins/publishings/podcast-pub/tests/public-artwork.test.ts:257` | Loopback-server direct verifier tests: complete fixture, stale→correct, same/cross-origin/excessive redirects, identity/og:image/cover, missing/duplicate/wrong-order/zero cards, wrong bytes/placeholder/HTML/404/timeouts/origin bounds, observation shape and helper guards. |
| `plugins/publishings/podcast-pub/tests/public-artwork.test.ts:1049` | AC1 integration tests: delayed repair partial→complete once with request-count proof of zero repeat PUTs, zero-card repair with stale-region rejection, and initial publication complete/partial paths with one write per publish. |
| `apps/cli/tests/publish-matrix-send-repair.test.ts:615` | Due-step tests for stale-page `verifying`/`verify-artwork` with persisted observation history and observation times, scheduled retry completing with no repeat PUT, and updated 0580 scenarios serving public fixtures. |
| `docs/04_DESIGN.md:3409` + `:3854` | Documented `verifyPublicArtwork`/`approvedOrigins`, the verifier contract, public-page checks, approved-origin redirects, partial/complete semantics, due-schedule retries and the structured verification history for 0582. |

Post-review hardening (inline session-review `--fix all`, 2026-12-29): `boundedPublicGet` now rejects an unparsable redirect `Location` as `redirect-invalid` instead of throwing (`plugins/publishings/podcast-pub/src/microfeed-client.ts:345`), and an accepted repair that arrives without verification metadata now schedules a bounded `verify-artwork` retry (`dueAt`) instead of entering `verifying` with `dueAt: null` (`apps/cli/src/artwork-reconcile.ts:607`).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/publishings/podcast-pub/src/public-artwork.ts:19, plugins/publishings/podcast-pub/src/public-artwork.ts:569, plugins/publishings/podcast-pub/src/public-artwork.ts:217, plugins/publishings/podcast-pub/src/public-artwork.ts:268, plugins/publishings/podcast-pub/src/public-artwork.ts:297, plugins/publishings/podcast-pub/src/public-artwork.ts:334, plugins/publishings/podcast-pub/src/public-artwork.ts:420, plugins/publishings/podcast-pub/src/public-artwork.ts:635, plugins/publishings/podcast-pub/src/public-artwork.ts:674, plugins/publishings/podcast-pub/src/microfeed-client.ts:287, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:219, plugins/publishings/podcast-pub/src/index.ts:1267, apps/cli/src/publish-matrix.ts:927, apps/cli/src/artwork-reconcile.ts:783, apps/cli/src/artwork-reconcile.ts:876, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:258, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:325, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:378, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:454, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:524, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:645, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:707, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:748 |
| R2 | MET | plugins/publishings/podcast-pub/src/public-artwork.ts:569, plugins/publishings/podcast-pub/src/public-artwork.ts:334, plugins/publishings/podcast-pub/src/public-artwork.ts:420, plugins/publishings/podcast-pub/src/index.ts:1175, plugins/publishings/podcast-pub/src/index.ts:1399, plugins/publishings/podcast-pub/src/index.ts:1492, apps/cli/src/artwork-reconcile.ts:574, apps/cli/src/artwork-reconcile.ts:588, apps/cli/src/artwork-reconcile.ts:592, apps/cli/src/artwork-reconcile.ts:637, apps/cli/src/artwork-reconcile.ts:783, apps/cli/src/artwork-reconcile.ts:876, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:287, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:1050, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:1120, plugins/publishings/podcast-pub/tests/public-artwork.test.ts:1201, apps/cli/tests/publish-matrix-send-repair.test.ts:615 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/public-artwork.test.ts tests/show-notes-vertical-cards-patch.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/artwork-reconcile.test.ts tests/artwork-status.test.ts tests/board/day-artifact-edit.test.ts tests/board/day.test.ts tests/board/desk.test.ts tests/board/digest.test.ts tests/board/news.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/desk-agent.test.ts tests/commands/news-digest-push-inproc.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/main.test.ts tests/news-digest-push.test.ts tests/news-recovery.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/run-report.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

## Independent review of 0581

Independent review of 0581 (L6 R10; AC1). No P1/P2 findings (P3/P4 advisory below). The change implements public artwork verification in `plugins/publishings/podcast-pub/src/public-artwork.ts` and wires it into both publication paths. `verifyPodcastArtwork` (`:569`) takes one bounded observation: it fetches the canonical public page and every expected hosted asset (cover, social, ordered cards) through `boundedPublicGet` (`plugins/publishings/podcast-pub/src/microfeed-client.ts:287`) and never polls or writes inside verification. `boundedPublicGet` lives on the plugin's sanctioned HTTP boundary so `public-artwork.ts` carries no direct `fetch(`; it rejects URL credentials and non-HTTP schemes, enforces a per-hop approved-origin check (`approvedOriginSet` derives origins from the expected canonical/asset URLs or an explicit `approvedOrigins` list), uses `redirect: 'manual'` + `credentials: 'omit'`, bounds redirects (3), timeout (5 s) and bytes (2 MiB page / 5 MiB image), and sends `Cache-Control: no-cache`/`Pragma: no-cache`. Page checks cover canonical link, `og:url`, explicit item-id/GUID metadata and body identity (`:217`), the episode cover image among `<img src>` (`:268`), exactly one `og:image` (`:297`) and exactly one ordered owned `kk-cards` region reused from 0580's `extractOwnedCardRegions` (`reconcile-artwork.ts:219`, `:334`) with zero-region enforcement for zero cards, duplicate/missing/extra/wrong-order detection and optional canonical region hash. Asset checks decode PNG/JPEG dimensions, reject HTML masquerading as images (`looksLikeHtml`), placeholder images (`<=2×2`), dimension mismatches, missing expected URLs, undecodable bytes and hash mismatches against 0580's `expectedHostedAssets` (`sha256: null` / unknown transformations stay `partial`), and return per-asset observed hashes plus structured discrepancies.

Wiring: `plugins/publishings/podcast-pub/src/index.ts:1175` (delayed repair) verifies `expectedHostedAssets` (guarded by `isExpectedHostedAssets` at `public-artwork.ts:674`) after a successful reconcile only when `verifyPublicArtwork === true`, attaching the `verification` observation; `:1267` gates both paths on the opt-in flag; `:1399` (hosted-audio single-call) and `:1492` (two-phase upload) build the initial-publication expectation via `expectedArtworkFromPublication` (`public-artwork.ts:635`) from captured cover/social/card uploads and verify before returning complete/partial verification metadata. `apps/cli/src/artwork-reconcile.ts` persists the structured observation and bounded history (`ARTWORK_VERIFICATION_HISTORY_MAX = 16`, `:574`) in `4-publish/artwork-repair.json`; a complete observation marks the 0579 record `complete`/`none`, a partial one keeps `verifying`/`verify-artwork` with bounded `dueAt` (1/5/15 min then `exhausted`) and persists mismatch reasons (`:588`, `:592`, `:637`); the due step makes due `verifying` records eligible on the existing schedule (`:783`) and sends `verifyPublicArtwork: true` (`:876`) so retried verification reads never repeat a confirmed PUT. `apps/cli/src/publish-matrix.ts:927` injects `verifyPublicArtwork: true` for a podcast target when the frozen `4-publish/artwork-status.json` exists. `docs/04_DESIGN.md:3854` documents the contract. Scope boundary respected: reuses 0580's expected hosted hashes and write confirmation, supplies `verification`/`verificationHistory` for 0582, adds no new scheduler (reuses 0580's `kk-artwork-reconcile` due schedule) and no browser requirement. Verification re-run: `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts` → 12 pass, 0 fail, 119 expect calls; per-file coverage `public-artwork.ts` 100% funcs / 99.80% lines (the single-file run's nonzero exit is bun's repo-wide per-file coverage threshold, per repo convention). Manifest light-gate entries PASS (`gate:test:plugins/publishings/podcast-pub`, `gate:test:apps/cli`, plus format/lint/rules/typecheck entries).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/publishings/podcast-pub/src/public-artwork.ts:19` bounds (3 redirects, 5 s timeout, 2 MiB page, 5 MiB image), `:569` `verifyPodcastArtwork` performs one bounded observation via `boundedPublicGet` (`plugins/publishings/podcast-pub/src/microfeed-client.ts:287`): credential-free (`credentials: 'omit'`), manual redirects with approved-origin check per hop, `Cache-Control: no-cache`; `:217` verifies canonical/`og:url`/explicit identity, `:268` episode cover, `:297` exactly one `og:image`, `:334` one ordered `kk-cards` region via `extractOwnedCardRegions` (`plugins/publishings/podcast-pub/src/reconcile-artwork.ts:219`), `:420` decodes PNG/JPEG bytes, rejects HTML-masquerading, placeholders, dimension mismatch, missing URLs and sha256 mismatch; `:635`/`:674` build and guard expectations. Retries are separate from writes on the existing due schedule (`apps/cli/src/artwork-reconcile.ts:783` eligible `verifying` with `dueAt`; `:876` verification-only payload; `plugins/publishings/podcast-pub/src/index.ts:1267`; `apps/cli/src/publish-matrix.ts:927`). Tests `plugins/publishings/podcast-pub/tests/public-artwork.test.ts:258`, `:325`, `:378`, `:454`, `:524`, `:645`, `:707`, `:748`. |
| R2 | MET | Stale HTML, redirects, wrong bytes, placeholders, HTML-masquerading, missing/duplicate/wrong-order cards and zero-card stale regions all leave `status: 'partial'`; complete only for matching canonical identity, episode cover, single `og:image`, one ordered card region and reachable expected bytes/hashes (`plugins/publishings/podcast-pub/src/public-artwork.ts:569`, `:334`, `:420`; `plugins/publishings/podcast-pub/src/index.ts:1175`, `:1399`, `:1492`). `apps/cli/src/artwork-reconcile.ts:588` marks complete on `verification.status === 'complete'`, `:592` keeps `verifying`/`verify-artwork` with bounded `dueAt` and `exhausted` at max attempt, `:637` persists mismatch reasons, `:574` bounds `verificationHistory` to 16 observations with `observedAt`; `:783`/`:876` re-read on the due schedule without repeating a confirmed PUT. Tests `plugins/publishings/podcast-pub/tests/public-artwork.test.ts:287`, `:1050`, `:1120`, `:1201`; `apps/cli/tests/publish-matrix-send-repair.test.ts:615`. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | Manifest `gate:test:plugins/publishings/podcast-pub` (PASS: `tests/public-artwork.test.ts`, `tests/show-notes-vertical-cards-patch.test.ts`) and `gate:test:apps/cli` (PASS: `tests/publish-matrix-send-repair.test.ts`, `tests/artwork-reconcile.test.ts`); local re-run `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts` → 12 pass, 0 fail (119 expect calls). Stale HTML/redirects/wrong bytes/placeholders/HTML-masquerading/missing cards retain partial (`plugins/publishings/podcast-pub/tests/public-artwork.test.ts:287`, `:645`, `:1050`); correct fixture completes once without repeat writes (delayed repair: `:1050`, provider item PUT count 1; zero-card stale region rejected: `:1120`; initial publication complete + stale partial one write per publish: `:1201`); CLI due schedule retains `verifying`/`verify-artwork` and completes on retry with zero repeat PUTs (`apps/cli/tests/publish-matrix-send-repair.test.ts:615`). |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `plugins/publishings/podcast-pub/src/microfeed-client.ts:345` | `current = new URL(location, target).toString()` for a 3xx `Location` header is unguarded: a malformed `Location` throws out of `boundedPublicGet` (and therefore `verifyPodcastArtwork`) instead of returning `{ ok: false, code: 'redirect-invalid' }`. During publish/reconcile that surfaces as a thrown transport error (`uncertain`/retryable) rather than a normal partial verification observation with mismatch detail. No security bypass (origin checks still precede the next fetch), and the missing-Location/excessive/cross-origin cases are covered. | Wrap the `Location` resolution in try/catch and return `redirect-invalid`; add a malformed-`Location` assertion to the bounds test (`public-artwork.test.ts:707`). |
| P3 | `apps/cli/src/artwork-reconcile.ts:608` | When an accepted reconcile result carries no parseable `metadata.verification` (e.g. `expectedHostedAssets` fails the guard at `plugins/publishings/podcast-pub/src/index.ts:1177`, or a plugin result predates 0581), the record enters `verifying`/`verify-artwork` with `dueAt: null`. `reconcileArtworkQueue` skips it (`!Number.isFinite(dueMs)`), so it never reaches a bounded retry or `exhausted`/operator action, while `artworkStatusView` still reports `verifying`. | Treat a missing verification observation as a partial mismatch: schedule the bounded retry (`scheduleRetry`, dueAt 1/5/15 min then `exhausted`) or fail explicitly, rather than emitting `dueAt: null`. |
| P4 | `plugins/publishings/podcast-pub/src/public-artwork.ts:253` | Identity fallback accepts any occurrence of `expected.guid` in the page body (`matchesBody`) as identity evidence. Impact is limited because `canonical-missing`/`canonical-mismatch` and `og:url-mismatch` are recorded independently and gate `complete`, so a wrong page cannot be marked complete; it only affects diagnostic detail when explicit identity metadata is absent. | Optionally tighten to explicit identity attributes and keep body matching only as a diagnostic note. |
| P4 | `plugins/publishings/podcast-pub/src/index.ts:1399` | The hosted-audio single-call initial publication passes `sha256: null` for a pre-hosted cover (`hostedCoverUrl`), so verification reports `partial`/`expected-hash-unavailable` even on a correct public page until 0580 reconciliation supplies expected hashes. This is the documented "unknown transformations stay partial" behavior (`docs/04_DESIGN.md:3866`) and the two-phase path with a local cover passes the real hash. | None required for 0581; keep the conservative partial semantics and verify 0582 exercises the two-phase/hash-known path. |
| P4 | `docs/tasks/0581_verify-podcast-artwork-on-the-public-episode-page.md` | Solution table line references drift by one line in a few places: `index.ts:1398`/`:1491` vs actual `:1399`/`:1492`, `artwork-reconcile.ts:147` vs actual `:148` for `ARTWORK_VERIFICATION_HISTORY_MAX` (the named primary refs `public-artwork.ts:569`/`:635`, `microfeed-client.ts:287`, `reconcile-artwork.ts:219`, `publish-matrix.ts:927` all match). | Refresh the Solution line refs at wrap. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T08:01:17.919Z todo → wip (system)
- 2026-12-29T08:19:50.725Z wip → testing (system)
- 2026-12-29T08:19:52.074Z testing → done (system)

