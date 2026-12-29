---
schema_version: 1
name: Bound cloud attempts and reuse verified decisions
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.240Z
updated_at: "2026-12-29T04:19:35.822Z"
feature_id: L6
priority: P2
estimate_hours: 6

dependencies: ["0575"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0576. Bound cloud attempts and reuse verified decisions

### Background

Implements R4 — Provider outages and spend are bounded.
Implements R5 — Verified decisions survive a replay without stale reuse.

plugins/kk/scripts/daily-visual-review.ts:117 accepts prior evidence before spawning and :240 validates again at inspection. plugins/kk/scripts/daily-artwork-cache.ts:71 includes review version in artwork identity.

**Refine corrections (2026-12-28)**
- Adapter-only caching misses earlier receipt reuse. Separate review invalidation from render reuse.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Reserve attempts and cost atomically before dispatch. Coalesce concurrent calls, honor Retry-After and deadlines, key cache by bytes, bindings, order, checks and versioned model policy.
- [x] R2. Given timeouts, rate limits, authentication failures and a configured cost ceiling, when review attempts fail or the ceiling is reached, ensure there are at most two transient retries per request across restarts, no local model fallback, and actionable pending evidence with usage and cost or an explicit unknown.
- [x] R3. Given a previously accepted image with unchanged source bindings and model policy, when the same request is resumed and then the image, deck order, source or reviewer policy changes, ensure the identical replay makes zero calls and each material change invalidates the affected evidence.

Scope boundary. Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Provider outages and spend are bounded (req: R1; R2)
  Given timeouts, rate limits, authentication failures and a configured cost ceiling
  When review attempts fail or the ceiling is reached
  Then there are at most two transient retries per request across restarts, no local model fallback, and actionable pending evidence with usage and cost or an explicit unknown

Scenario: AC2 — Verified decisions survive a replay without stale reuse (req: R1; R3)
  Given a previously accepted image with unchanged source bindings and model policy
  When the same request is resumed and then the image, deck order, source or reviewer policy changes
  Then the identical replay makes zero calls and each material change invalidates the affected evidence
```

Verify with `bun test plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts`. Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.

### Q&A

**Decision (2026-12-28)** Adapter-only caching misses earlier receipt reuse. Separate review invalidation from render reuse. Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Implement ReviewLedger with Bun SQLite in the shared works root under the edition directory, independent of attempt ID. Use a short immediate transaction per claim or settlement. Key decisions by role, image and crop, ordered deck, source bindings, checks, prompt, model, policy and adapter revisions. Include that identity in evaluate and inspectArtwork, preserve offline evidence and never re-render for policy changes alone. Coalesce active claims. Reserve worst-case billed cost and attempt before I/O, keep ambiguous charges reserved and unknown usage explicit. Abort when the bound is unavailable. Retry only timeout, 429 or 5xx with jitter and Retry-After inside the caller deadline, maximum three total attempts across restarts. No credentials or payloads in the ledger.

Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R4, AC2 covers L6 R5. Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0575 transport failure classes and usage. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts` (extend existing tests or create missing fixtures). Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.
3. Implement R1 at the named boundaries and exercise R2 via AC1 and R3 via AC2. Preserve the scope limits above.
4. Run `bun test plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Implemented the durable review ledger, bounded transient retries with reserved worst-case spend, and decision-identity reuse separated from render identity.

**Change map**

| File:line | Change |
| --- | --- |
| `plugins/kk/scripts/daily-review-ledger.ts:27` | Edition-scoped `review-ledger.sqlite` path shared across attempt IDs. |
| `plugins/kk/scripts/daily-review-ledger.ts:35` | `reviewDecisionKey` binds role, image sha/crop, ordered deck for final cards only, sorted bindings, checks, prompt/editorial context, model, policy revision and adapter revision. |
| `plugins/kk/scripts/daily-review-ledger.ts:77` | `reviewCostBound` bounds worst-case billed USD from text chars, bound image tiles (258 tokens/768px tile) and output cap. |
| `plugins/kk/scripts/daily-review-ledger.ts:95` | `knownUsageCostUsd` converts known token counts to an estimated charge; incomplete/unknown usage returns null so the reservation stays committed. |
| `plugins/kk/scripts/daily-review-ledger.ts:242` | `ReviewLedger` opens the SQLite ledger and runs each claim/settlement in one short `BEGIN IMMEDIATE` transaction. |
| `plugins/kk/scripts/daily-review-ledger.ts:272` | `claimInTransaction` coalesces unexpired active claims (`busy`), expires stale active leases as ambiguous reserved charges, reuses settled decisions, blocks stopped/exhausted keys, enforces the global cost ceiling, and atomically inserts the next active attempt reservation. |
| `plugins/kk/scripts/daily-review-ledger.ts:363` | `settleInTransaction` records outcome/reason/usage/charge and either settles the decision, leaves retryable pending state, or stops the key; unknown usage/charge stay explicit and reserved. |
| `plugins/kk/scripts/daily-review-ledger.ts:411` | `entries` returns the redacted cost/attempt ledger rows without credentials, paths or request payloads. |
| `plugins/kk/scripts/daily-review-ledger.ts:449` | `inspectReviewLedger` reads the ledger without creating it for tests/tools. |
| `plugins/kk/scripts/daily-gemini-review.ts:37` | Adds `MAX_OUTPUT_TOKENS` 2048 to bound billed output cost. |
| `plugins/kk/scripts/daily-gemini-review.ts:514` | `parseRetryAfter` and `retryDelayMs` honour Retry-After delays and bounded exponential jitter. |
| `plugins/kk/scripts/daily-gemini-review.ts:529` | In-process `activeReviews` map coalesces concurrent identical calls before any ledger/network work. |
| `plugins/kk/scripts/daily-gemini-review.ts:622` | Pre-dispatch worst-case cost bound is computed from outbound text, bound image dimensions and output cap. |
| `plugins/kk/scripts/daily-gemini-review.ts:650` | Dispatch loop claims before I/O, polls on `busy`, maps `cached`/`blocked` decisions, retries only timeout/429/5xx up to 3 persisted attempts, honours Retry-After/deadline, and stops on auth/invalid-output/lost-response with explicit unknown usage. |
| `plugins/kk/scripts/daily-gemini-review.ts:607` | Request generation config adds `maxOutputTokens` matching the cost bound. |
| `plugins/kk/scripts/daily-visual-review.ts:272` | `evaluate` computes and signs `decisionKey` into the request digest and receipt, requires it on replay (`:288`), and preserves pending usage or explicit unknown cost (`:334`). |
| `plugins/kk/scripts/daily-visual-review.ts:424` | `inspectArtwork` recomputes the decision identity, validates the signed request/receipt and requires matching `decisionKey` so stale or altered evidence is rejected. |
| `plugins/kk/scripts/daily-artwork-cache.ts:61` | Removes `daily-visual-review.ts`, `KK_DAILY_VISUAL_REVIEW_VERSION` and `KK_DAILY_VISUAL_REVIEWER` from render `derived` identity so reviewer policy changes never re-render or re-compose artwork. |
| `plugins/kk/tests/daily-visual-review.test.ts:1763` | Direct ledger tests cover claim/settle/cached/busy/stale-lease/stopped/exhausted/budget/entries, identity separation and cost helpers. |
| `plugins/kk/tests/daily-visual-review.test.ts:1913` | AC1 simulations: 429 + Retry-After + deadline, 5xx across real process restart, auth/invalid stop, timeout cap, lost response, cost ceiling/unavailable bound, concurrent coalescing, and raw ledger redaction checks. |
| `plugins/kk/tests/daily-visual-review.test.ts:2272` | AC2 simulations: identical replay/restored receipt zero calls; image, binding, reviewer policy and deck-order changes invalidate only affected evidence. |
| `plugins/kk/tests/daily-artwork-cache.test.ts:124` | Tests render identity ignores reviewer policy env/review version and cached composite reuse survives env change; adds lease/card-copy render coverage. |
| `plugins/kk/tests/daily-artwork-resume.test.ts:117` | Updates expected render count so a review-version bump no longer triggers copy re-render. |
| `apps/cli/tests/kk-workflow-stages.test.ts:302` | Copies the new ledger sidecar into both isolated runner fixtures. |
| `docs/04_DESIGN.md:3773` | Documents the ledger, identity, retry/cost bounds, zero-call replay and render separation surface. |

**Non-obvious binding**

```ts
// decision identity removes deck for raw layers; final cards keep ordered deck separately
delete context.deck;
// ledger resumes pending retries against persisted attempt rows and keeps unknown/ambiguous charges reserved
state: retryable ? 'ambiguous' : 'stopped'
```

Pending reasons (`provider-http-*`, `provider-timeout`, `provider-unavailable`, `malformed-response`, `cost-ceiling-reached`) and receipt identity fields (`decisionKey`, `inputDigest`, `sha256`, `reviewPolicy.revision`) are stable for 0579 consumption.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/daily-review-ledger.ts:35, plugins/kk/scripts/daily-review-ledger.ts:242, plugins/kk/scripts/daily-review-ledger.ts:272, plugins/kk/scripts/daily-review-ledger.ts:332, plugins/kk/scripts/daily-gemini-review.ts:514, plugins/kk/scripts/daily-gemini-review.ts:622, plugins/kk/scripts/daily-gemini-review.ts:646, plugins/kk/scripts/daily-gemini-review.ts:659, plugins/kk/scripts/daily-gemini-review.ts:679, plugins/kk/tests/daily-visual-review.test.ts:1763, plugins/kk/tests/daily-visual-review.test.ts:1913, plugins/kk/tests/daily-visual-review.test.ts:2243 |
| R2 | MET | plugins/kk/scripts/daily-review-ledger.ts:15, plugins/kk/scripts/daily-review-ledger.ts:95, plugins/kk/scripts/daily-review-ledger.ts:411, plugins/kk/scripts/daily-gemini-review.ts:724, plugins/kk/scripts/daily-gemini-review.ts:728, plugins/kk/scripts/daily-gemini-review.ts:713, plugins/kk/scripts/daily-gemini-review.ts:745, plugins/kk/scripts/daily-visual-review.ts:288, plugins/kk/scripts/daily-visual-review.ts:334, plugins/kk/tests/daily-visual-review.test.ts:1985, plugins/kk/tests/daily-visual-review.test.ts:2109, plugins/kk/tests/daily-visual-review.test.ts:2149, plugins/kk/tests/daily-visual-review.test.ts:2199 |
| R3 | MET | plugins/kk/scripts/daily-visual-review.ts:272, plugins/kk/scripts/daily-visual-review.ts:288, plugins/kk/scripts/daily-visual-review.ts:424, plugins/kk/scripts/daily-visual-review.ts:432, plugins/kk/scripts/daily-review-ledger.ts:285, plugins/kk/scripts/daily-artwork-cache.ts:61, plugins/kk/tests/daily-visual-review.test.ts:1763, plugins/kk/tests/daily-visual-review.test.ts:2272, plugins/kk/tests/daily-visual-review.test.ts:2311, plugins/kk/tests/daily-artwork-cache.test.ts:128, plugins/kk/tests/daily-artwork-cache.test.ts:148 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/review-policy.test.ts (PASS), bun scripts/lint-changed.ts .spur/rules/strict/runtime-boundaries.yaml apps/cli/src/commands/content-generate.ts apps/cli/src/commands/content-launch.ts apps/cli/src/launch.ts apps/cli/tests/content-launch.e2e.test.ts apps/cli/tests/kk-workflow-stages.test.ts packages/kk-core/src/index.ts packages/kk-core/src/review-policy.ts packages/kk-core/tests/review-policy.test.ts plugins/kk/config.example.yaml plugins/kk/scripts/daily-artwork-cache.ts plugins/kk/scripts/daily-gemini-review.ts plugins/kk/scripts/daily-review-ledger.ts plugins/kk/scripts/daily-visual-review.ts plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-artwork-resume.test.ts plugins/kk/tests/daily-visual-review.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/review-policy.test.ts (PASS), bun scripts/lint-changed.ts .spur/rules/strict/runtime-boundaries.yaml apps/cli/src/commands/content-generate.ts apps/cli/src/commands/content-launch.ts apps/cli/src/launch.ts apps/cli/tests/content-launch.e2e.test.ts apps/cli/tests/kk-workflow-stages.test.ts packages/kk-core/src/index.ts packages/kk-core/src/review-policy.ts packages/kk-core/tests/review-policy.test.ts plugins/kk/config.example.yaml plugins/kk/scripts/daily-artwork-cache.ts plugins/kk/scripts/daily-gemini-review.ts plugins/kk/scripts/daily-review-ledger.ts plugins/kk/scripts/daily-visual-review.ts plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-artwork-resume.test.ts plugins/kk/tests/daily-visual-review.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Independent review of 0576 (L6 R4/R5; AC1/AC2). No P0–P3 findings. `plugins/kk/scripts/daily-review-ledger.ts` is an edition-scoped Bun SQLite ledger (`review-ledger.sqlite` in the run directory, independent of attempt ID) in which each claim/settlement is one short `BEGIN IMMEDIATE` transaction: a claim bounds worst-case billed USD from outbound text, tile-bounded image dimensions and the 2048-token output cap, enforces the global edition ceiling, coalesces unexpired active leases (`busy`), expires stale leases as ambiguous reserved charges, reuses settled decisions and blocks stopped/attempt-exhausted keys before inserting the next reserved attempt, so cost and attempt reservation commit before any network I/O. `plugins/kk/scripts/daily-gemini-review.ts` claims before `fetch`, coalesces concurrent identical calls (in-process promise map plus ledger lease polling), honours `Retry-After`/jitter inside the caller deadline, retries only timeout/429/5xx up to three persisted attempts per request across restarts, and stops without retry on 401/403, malformed/lost response, non-timeout transport failure and budget exhaustion with sanitized usage and `costUsd: 'unknown'`; there is no local model fallback. The ledger holds hashes, roles, revisions, reason/status codes, redacted usage/charge and settled verdicts — no credentials or request payloads (raw SQLite scan test). `reviewDecisionKey` binds role, image sha/crop, ordered deck for final cards only, sorted bindings, checks, prompt/context, model, policy revision and adapter revision; `evaluate` signs it into request digest and receipt and short-circuits identical replays, `inspectArtwork` recomputes and requires it, a missing receipt is restored from the verified ledger decision with zero calls, and render identity in `daily-artwork-cache.ts` drops review version/reviewer env so policy changes never re-render artwork. Pending reasons and `reviewPolicy.revision` are carried on receipts/ledger entries for 0579; no extra render allowance was added. Verification re-run: `bun test plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts` → 36 pass, 0 fail (609 expect calls); per-file coverage `daily-gemini-review.ts` 94.92% funcs / 94.24% lines, `daily-review-ledger.ts` 95.65% / 100%, `daily-visual-review.ts` 94.44% / 97.57%, `daily-artwork-cache.ts` 100% / 99.39%. Manifest gate entries PASS (`gate:format-lint:changed`, `gate:rules:pre`, `gate:test:apps/cli`, `gate:test:packages/kk-core`). The light gate's `test-changed` does not map `plugins/kk` (not a workspace), so the plugin test run is owed to the integrated full gate. Residual P4 risks below.

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | — | none | — |
| P4 | `plugins/kk/scripts/daily-review-ledger.ts:18` | The cost ceiling and estimated charge rest on hardcoded pricing (0.25/1.5 USD per million input/output tokens) and a 258-token-per-768px-tile approximation without a cited Gemini 3.1 Flash-Lite rate card; a provider price change would skew the bound. | Document the price assumption in `docs/04_DESIGN.md` or move prices into the versioned review policy when 0583 pilots real spend. |
| P4 | `plugins/kk/scripts/daily-review-ledger.ts:300` | Stopped non-ambiguous failures (401/403 auth, non-timeout transport unavailable) settle with `charged_known=0`, so their whole worst-case reservation stays counted against the global edition ceiling; repeated auth failures can trigger `cost-ceiling-reached` for later layers of a tightly budgeted edition. | Conservative and fail-closed (never overspends); if tight ceilings are expected, settle proven-unbilled HTTP failures with charge 0 while keeping ambiguous/timeout reservations. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:646` | In-process coalescing keys on ledger path + decisionKey without credential or base URL; concurrent identical calls with different `GOOGLE_BASE_URL`/keys would share the first transport. Latent only (one policy state per edition in `evaluate`). | Include the endpoint/credential fingerprint in the coalesce key if direct multi-profile calls ever appear. |
| P4 | `plugins/kk/tests/daily-visual-review.test.ts` | The light gate ran `gate:test:apps/cli` and `gate:test:packages/kk-core`; `scripts/test-changed.ts` does not map `plugins/kk` (not a workspace), so the new plugin tests ran only in this review, not in the gate. | Owed to the integrated full gate (`bun run test` discovers `plugins/kk/**/*.test.ts`). |
| P4 | `docs/tasks/0576_bound-cloud-attempts-and-reuse-verified-decisions.md:150` | Trailing blank line at EOF makes `git diff --check` exit 2 (same on 0574/0575 task docs and the L6 feature doc). | Trim the extra trailing newline in the docs/commit pass. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T04:09:49.796Z todo → wip (system)
- 2026-12-29T04:19:34.464Z wip → testing (system)
- 2026-12-29T04:19:35.813Z testing → done (system)

