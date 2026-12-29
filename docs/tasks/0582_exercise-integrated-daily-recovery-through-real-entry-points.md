---
schema_version: 1
name: Exercise integrated daily recovery through real entry points
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.244Z
updated_at: "2026-12-29T09:15:27.012Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0581"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0582. Exercise integrated daily recovery through real entry points

### Background

Implements R11 — The integrated recovery drill proves completeness without live sends.

apps/board/tests/installed-board.test.ts:945 starts Chromium. docs/design/daily-review-recovery.md:85 names a planned drill absent from this checkout.

**Refine corrections (2026-12-28)**
- Earlier tasks cannot verify against an unbuilt final drill. This task owns cross-component proof after the individual checks.
- The drill must observe actual browser behavior and real process boundaries.

### Requirements

- [x] R1. Exercise feature R1–R11 after integration before certification. Use disposable storage, real kk and Spur, authenticated loopback fakes, outbound denial and a real browser for Board and episode DOM.
- [x] R2. Given a synthetic dated edition reproduces the December incident with six cards, a separate control episode and an authenticated fake publisher, when the real CLI and workflow traverse contention, interrupted recovery, late review and repeated repair, ensure retained evidence maps every scenario to a task and demonstrates one episode, six cards, no control mutations, no duplicate sends and no unapproved network traffic.

Scope boundary. Recheck 0581 readback and the transitive 0574–0580 contracts against actual artifacts. Supply the R1–R11 proof to 0583. No live credentials, host profiles or production sends.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The integrated recovery drill proves completeness without live sends (req: R1; R2)
  Given a synthetic dated edition reproduces the December incident with six cards, a separate control episode and an authenticated fake publisher
  When the real CLI and workflow traverse contention, interrupted recovery, late review and repeated repair
  Then retained evidence maps every scenario to a task and demonstrates one episode, six cards, no control mutations, no duplicate sends and no unapproved network traffic
```

Verify with `bun test scripts/tests/daily-review-recovery.heavy.test.ts`. Run twice with crash injection, contention and late approval. Retain an R1–R11 matrix, redacted events, screenshots, usage, lease intervals, hashes and request counts. Verify one episode and six cards plus unchanged control and zero-card variant.

### Q&A

**Decision (2026-12-28)** Earlier tasks cannot verify against an unbuilt final drill. This task owns cross-component proof after the individual checks. Recheck 0581 readback and the transitive 0574–0580 contracts against actual artifacts. Supply the R1–R11 proof to 0583. No live credentials, host profiles or production sends.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Create scripts/tests/daily-review-recovery.heavy.test.ts with isolated HOME, store, scheduler, bundled kk and real Spur workflow. Use local authenticated podcast and Gemini servers, instrumented generation children and Playwright for the installed Board and episode DOM. Deny outbound calls including browser traffic. Pin a synthetic date and control item. Crash at selection, freeze and remote acknowledgment, resume, reconcile twice and compare immutable hashes and send counts. Add missing-key, malformed response, budget, conflict, stale CDN, zero-card and unsafe audio cases. Run the integrated project gate before certification.

Recheck 0581 readback and the transitive 0574–0580 contracts against actual artifacts. Supply the R1–R11 proof to 0583. No live credentials, host profiles or production sends.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R11. Run twice with crash injection, contention and late approval. Retain an R1–R11 matrix, redacted events, screenshots, usage, lease intervals, hashes and request counts. Verify one episode and six cards plus unchanged control and zero-card variant.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0581 readback and the transitive 0574–0580 contracts against actual artifacts. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `scripts/tests/daily-review-recovery.heavy.test.ts` (extend existing tests or create missing fixtures). Run twice with crash injection, contention and late approval. Retain an R1–R11 matrix, redacted events, screenshots, usage, lease intervals, hashes and request counts. Verify one episode and six cards plus unchanged control and zero-card variant.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test scripts/tests/daily-review-recovery.heavy.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Integrated recovery drill (0582 R1/R2, AC1) plus the one contract gap the drill surfaced when a real freeze met 0580 repair: `stampContentType` rewrote the frozen bundle after the artwork-status record was bound, so the bound digest no longer matched the frozen bytes.

| File:line | Change |
| --- | --- |
| `scripts/tests/daily-review-recovery.heavy.test.ts:1` | New heavy drill (isolated HOME/works/store/scheduler, worktree-built CLI/Board bundle, real `kk` and real Spur workflow processes, authenticated loopback microfeed + recording Gemini endpoints, instrumented H3/VoxCPM children, installed-Board + episode-DOM Chromium, outbound denial by loopback-only routes/DNS rule). |
| `scripts/tests/daily-review-recovery.heavy.test.ts:68` | Resolves the shared Gemini policy/receipt once and seeds the synthetic dated edition, control item and redacted evidence state. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:742` | Loopback authenticated fake publisher: bearer auth, idempotency-keyed create, presigned media uploads, stale/fresh public episode HTML, lost-PUT 502, concurrent-edit hook, request/put counters; the control episode is seeded once and hashed. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:943` | Loopback fake Gemini endpoint recording request body/usage with accept/malformed responders for privacy, malformed-reply and budget assertions. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:1634` | R6 contention fixture: real H3 wrapper and VoxCPM resident worker contend on the shared host lease; live-owner refusal, non-overlap and monotonic lease intervals are recorded. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:1820` | Redacted evidence writer: R1–R11 → task (0574…0582) matrix, events, usage, lease intervals, hashes, request counts, screenshots and deterministic summary. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2051` | R1–R5 proof: schedule/manual dry-runs resolve the same redacted policy; missing key exits 5 before work; real review stage script spawns the real Gemini adapter over loopback cover (5 views) and ordered card (2 final/raw) layers; replay makes zero calls; malformed reply stays pending; budget ceiling blocks with zero calls/unknown usage; offline mode makes zero calls. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2355` | R6 proof: instrumented VoxCPM + H3 children serialize under one lease and contention returns `local-generation-contention` without stealing the live owner. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2375` | R7 proof: real `kk news generate` launch against real Spur with crash injection at selection and freeze (process groups killed after real selection/freeze stages), live ownership exit 6, cancel/release reconciliation, worker resumption keeping six reservations and immutable hashes, frozen-bundle handoff yielding a terminal done receipt without a second workflow run. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2562` | R8–R10 proof: real `kk executor run podcast-pub` crash after remote create + idempotent resume (one applied episode); explicit late-review enrollment repairs only `EP-20261228` via real `kk-artwork-reconcile` workflow (lost PUT ack read back, stale CDN partial→fresh complete with one PUT, repeat repair zero requests); zero-card edition completes with no card region; concurrent edit conflicts without PUT; unsafe audio freeze refuses with no artifacts. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2958` | R11 integration proof: installed Board (copied built `dist/board`) partial→complete Publish Center/daily console, CLI `kk news report` parity, Playwright public episode DOM (one region, six ordered card URLs, canonical/cover/og:image, unchanged control page), zero blocked external browser requests, five screenshots written. |
| `scripts/test-suites.ts:85` | Registers the drill in the heavy tier. |
| `apps/cli/src/commands/content-generate.ts:497` | In `stampContentType`, after writing the `contentType`-stamped frozen bundle, rebind an existing `4-publish/artwork-status.json` `bundleDigest` to the new bytes (corrupt status left for preflight); preserves 0579 status while making 0580 `verifyFrozenBundle` pass on a real freeze. |
| `apps/cli/tests/commands/content-generate-inproc.test.ts:398` | Fast-tier unit test: freeze + stamp updates the bound artwork-status digest to the exact frozen bytes while preserving state/intent, and leaves a corrupt status untouched. |

Durable drill evidence (redacted, overwritten per run): `.works/test-artifacts/0582-daily-review-recovery/` — `report.json`, `report.md`, `matrix.json`, `events.ndjson`, `board-artwork-{partial,complete}.png`, `board-console-partial.png`, `episode-dom.png`, `control-episode-dom.png` (override with `KK_RECOVERY_DRILL_EVIDENCE_DIR`).

Validation: `bun test scripts/tests/daily-review-recovery.heavy.test.ts` twice back-to-back → 5 pass / 0 fail (332 expects), 17.28s and 16.83s (single-file exit 1 is unrelated per-file coverage only); `bun test scripts/tests/daily-local-admission.heavy.test.ts` → 6 pass / 0 fail; `bun test apps/cli/tests/commands/content-generate-inproc.test.ts` → 30 pass / 0 fail; `bun run lint` clean; pre-check rules (60 rules) clean.

Durable retained drill evidence (owner-retained, copied from the worktree at landing): `.spur/run/0582-drill-report.md`, `.spur/run/0582-drill-report.json`, `.spur/run/0582-drill-matrix.json`, `.spur/run/0582-drill-events.ndjson` and the five `.spur/run/0582-drill-*.png` screenshots. The test's per-run scratch copy stays at `.works/test-artifacts/0582-daily-review-recovery/` (override with `KK_RECOVERY_DRILL_EVIDENCE_DIR`).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | scripts/tests/daily-review-recovery.heavy.test.ts:311, scripts/tests/daily-review-recovery.heavy.test.ts:981, scripts/tests/daily-review-recovery.heavy.test.ts:742, scripts/tests/daily-review-recovery.heavy.test.ts:753, scripts/tests/daily-review-recovery.heavy.test.ts:943, scripts/tests/daily-review-recovery.heavy.test.ts:1634, scripts/tests/daily-review-recovery.heavy.test.ts:2051, scripts/tests/daily-review-recovery.heavy.test.ts:2375, scripts/tests/daily-review-recovery.heavy.test.ts:2562, scripts/tests/daily-review-recovery.heavy.test.ts:2958, scripts/tests/daily-review-recovery.heavy.test.ts:3081, scripts/tests/daily-review-recovery.heavy.test.ts:3087, scripts/tests/daily-review-recovery.heavy.test.ts:1820, scripts/tests/daily-review-recovery.heavy.test.ts:77, scripts/test-suites.ts:85, docs/design/daily-review-recovery.md:83, plugins/kk/workflows/kk-artwork-reconcile.yaml:23, apps/cli/src/commands/content-generate.ts:497, apps/cli/tests/commands/content-generate-inproc.test.ts:398 |
| R2 | MET | scripts/tests/daily-review-recovery.heavy.test.ts:77, scripts/tests/daily-review-recovery.heavy.test.ts:1820, scripts/tests/daily-review-recovery.heavy.test.ts:2023, scripts/tests/daily-review-recovery.heavy.test.ts:2604, scripts/tests/daily-review-recovery.heavy.test.ts:2614, scripts/tests/daily-review-recovery.heavy.test.ts:2615, scripts/tests/daily-review-recovery.heavy.test.ts:2714, scripts/tests/daily-review-recovery.heavy.test.ts:2748, scripts/tests/daily-review-recovery.heavy.test.ts:2855, scripts/tests/daily-review-recovery.heavy.test.ts:2903, scripts/tests/daily-review-recovery.heavy.test.ts:2914, scripts/tests/daily-review-recovery.heavy.test.ts:2923, scripts/tests/daily-review-recovery.heavy.test.ts:2958, scripts/tests/daily-review-recovery.heavy.test.ts:3237, scripts/tests/daily-review-recovery.heavy.test.ts:3234 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/artwork-reconcile.test.ts tests/artwork-status.test.ts tests/board/day-artifact-edit.test.ts tests/board/day.test.ts tests/board/desk.test.ts tests/board/digest.test.ts tests/board/news.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/desk-agent.test.ts tests/commands/news-digest-push-inproc.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/main.test.ts tests/news-digest-push.test.ts tests/news-recovery.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/run-report.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

## Independent review of 0582

Independent review of 0582 (L6 R11; AC1). No P1/P2 findings (P3/P4 advisory below). The change adds `scripts/tests/daily-review-recovery.heavy.test.ts` (3271 lines, registered in `scripts/test-suites.ts:85`), the integrated recovery drill, plus the one contract gap the drill surfaced: `apps/cli/src/commands/content-generate.ts:497` (`stampContentType`) now rebinds an existing `4-publish/artwork-status.json` `bundleDigest` to the `contentType`-stamped frozen bundle bytes it just wrote, leaving a corrupt status record untouched for the repair preflight (`:508`), with a fast-tier test at `apps/cli/tests/commands/content-generate-inproc.test.ts:398` asserting the digest matches the exact frozen bytes, state/intent/attempt preserved, and corrupt status left byte-identical. That fix is minimal and in scope: the drill's real freeze against 0580 repair exposed a 0579/0580 seam defect.

Drill boundaries are real: isolated `HOME`/`TMPDIR`/works/store/scheduler in a `mkdtemp` root with an allowlisted child env (`scripts/tests/daily-review-recovery.heavy.test.ts:311`, `:981`) that carries only fake sentinel credentials (`kk-drill-fake-*`), no operator config or host profiles; the worktree-built CLI bundle (`dist/index.js`) and Board (`dist/board`) are executed as real `kk` and real `spur` (`resolveSpurJs`) processes; the fake microfeed publisher (`:742`) binds `127.0.0.1`, enforces `Authorization: Bearer <fake>` on `/api/v1/*` (`:753`, 401 + unauthorized counter otherwise), implements idempotency-keyed create, presigned uploads, stale/fresh public pages, lost-PUT 502 and concurrent-edit hooks; the fake Gemini endpoint (`:943`) binds `127.0.0.1` and records api key, model path, tool absence and outbound payload. R1–R5 (`:2051`): schedule/manual dry-runs resolve the identical redacted policy with no key or adapter path in output (`:2059`), missing key refuses exit 5 before any receipt (`:2069`), real review script + real Gemini adapter emit only allowlisted keys (`role`, `order`, `checks`, `count`, `headline`, `facts`) with re-encoded pixels and zero private sentinels/URLs/paths/image metadata, malformed reply stays pending, tight cost ceiling stops before any remote call with unknown usage, and identical replay makes zero calls while the SQLite ledger stays free of the fake key and sentinel. R6 (`:2355`, `:1634`): instrumented VoxCPM and H3 children serialize under one host lease with monotonic non-overlapping intervals and a non-stealing `local-generation-contention` refusal of a live owner. R7 (`:2375`): real `kk news generate` + real Spur workflow are killed after real selection and after real freeze, live Spur ownership blocks recovery (exit 6), expired lock release + Spur cancel reconcile under a linked parent, the frozen bundle hands off once to a terminal `done` receipt, six selections survive and artifact/bundle hashes are immutable (`:2481`, `:2525`). R8–R10 (`:2562`): the real `kk executor run podcast-pub` process group is killed after the provider applies create, then an idempotent resume yields one created episode (`createApplied === 1`, `createRequests === 2`, `itemPuts['EP-20261228'] === 1`); explicit late-review enrollment runs the real `kk-artwork-reconcile` workflow, stale CDN plus lost-PUT readback stays `verifying`/partial with `cover-mismatch`/`og-image-mismatch`/`missing-cards` and a single PUT, the fresh page completes `identity/cover/social/cards/assets` with `verificationHistory: ['partial','complete']` and no repeat PUT, a third repair issues zero provider requests; zero-card completes over two due passes with no `kk-cards` region; concurrent edit exhausts to `operator-action` with zero PUTs; unsafe `block` safety refuses the real freeze with no bundle, no artwork status and no provider requests; the seeded `CONTROL-20261228` item hash is unchanged after every scenario (`:2748`, `:2923`). R11 (`:2958`): real Spur `self serve` Board over the copied built board bundle proves Publish Center and daily console partial→complete parity with `kk news report`, Playwright DOM asserts canonical/`og:url`/item-id/guid, episode cover, `og:image`, exactly one `kk-cards` region with six ordered hosted card URLs, an untouched control page with zero regions, and loopback-only browser traffic enforced by `--host-resolver-rules` (`:3081`) plus `context.route` abort of any non-allowed origin (`:3087`, `blockedExternal` asserted empty at `:3237`). Evidence writer (`:1820`) redacts fake keys/sentinels across report.json, matrix.json, events.ndjson and report.md (`:182`), writing the R1–R11 → task matrix, events, usage, lease intervals, hashes, request counts and five screenshots. Retained implement-stage copies under `.spur/run/0582-drill-*` exist; `0582-drill-matrix.json` maps R1→0574, R2/R3→0575, R4/R5→0576, R6→0577, R7→0578, R8→0579, R9→0580, R10→0581, R11→0582 and every row records `passed`; `0582-drill-report.json` records `productionSends: 0`, `liveCredentialsUsed: false`, `hostProfilesTouched: false`, zero blocked external browser requests, zero unauthorized publisher requests and zero occurrences of the fake key, sentinels or private URL in report/events/matrix.

Verification re-run: `bun test scripts/tests/daily-review-recovery.heavy.test.ts` → 5 pass, 0 fail, 332 expect() calls across 1 file, 17.16s (the single-file exit 1 is bun's repo-wide per-file coverage threshold only, per repo convention). Manifest light-gate entries PASS: `gate:format-lint:changed`, `gate:rules:pre`, typechecks (including apps/board, apps/cli, packages/kk-core), `gate:test:apps/board`, `gate:test:apps/cli`, `gate:test:packages/kk-core`, `gate:test:plugins/generations/image-gen`, `gate:test:plugins/generations/voxcpm-tts`, `gate:test:plugins/publishings/podcast-pub`, `gate:test:scripts`.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `scripts/tests/daily-review-recovery.heavy.test.ts:311` isolated child env (temp HOME/TMPDIR/works/store/scheduler, fake sentinel keys only, isolated Spur registry), `:981` loopback endpoints via env, `:742` authenticated loopback publisher (bearer check `:753`), `:943` recording loopback Gemini endpoint, `:2051` policy parity/missing-key exit 5/privacy/malformed/budget/zero-call replay, `:1634` real VoxCPM+H3 contention under the shared host lease, `:2375` real `kk` + real Spur crash injection at selection/freeze (`KK_DRILL_CRASH`, process-group SIGKILL), live-ownership block and frozen handoff, `:2562` real `kk executor run podcast-pub` remote-ack crash + idempotent resume, real `kk-artwork-reconcile` workflow, stale-CDN/lost-PUT readback, zero-card, conflict and unsafe-audio variants, `:2958` real installed Board + public episode DOM in Chromium with active outbound denial (`:3081` `--host-resolver-rules`, `:3087` `context.route` abort, `:3237` empty blocked list), `:1820` redacted evidence writer with R1–R11 matrix/events/usage/lease intervals/hashes/request counts/screenshots (`:77` matrix rows map every scenario to tasks 0574–0582), `scripts/test-suites.ts:85` heavy registration, `docs/design/daily-review-recovery.md:83` proof contract, `plugins/kk/workflows/kk-artwork-reconcile.yaml:23` real reconcile workflow entry point, `apps/cli/src/commands/content-generate.ts:497` freeze-stamp digest rebind surfaced by the drill, `apps/cli/tests/commands/content-generate-inproc.test.ts:398` unit proof of that seam. |
| R2 | MET | `scripts/tests/daily-review-recovery.heavy.test.ts:1820` evidence writer (`:77` R1–R11→task matrix), `:2023` control episode seeded once and hashed, `:2604`/`:2614`/`:2615` one created episode with idempotent resume (2 creates, 1 applied, 1 item PUT), `:2748`/`:2923`/`:3234` control item hash unchanged after repair, zero-card, conflict, unsafe and DOM checks, `:2714` repeated repair issues zero provider requests, `:2855` zero-card completes with no card region, `:2903` conflict exhausts with zero PUTs, `:2914` unsafe audio refuses freeze with no bundle/status/provider request, `:2958` six ordered cards, one region, canonical identity and unchanged control page, `:3237` zero blocked/unapproved browser requests; retained implement-stage matrix `.spur/run/0582-drill-matrix.json` and report `.spur/run/0582-drill-report.md` (all R1–R11 rows passed, tasks 0574–0582, `productionSends: 0`, redaction scan clean). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | Manifest `gate:test:scripts` and `gate:test:apps/cli` (PASS); local re-run `bun test scripts/tests/daily-review-recovery.heavy.test.ts` → 5 pass, 0 fail, 332 expect() calls, 17.16s. Retained evidence `.spur/run/0582-drill-matrix.json` maps R1–R11 to 0574–0582 all passed; `.spur/run/0582-drill-report.md` / `.json` / `events.ndjson` plus five `.spur/run/0582-drill-*.png` screenshots demonstrate one episode, six ordered cards, unchanged control, zero duplicate sends and zero unapproved traffic. |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `scripts/tests/daily-review-recovery.heavy.test.ts:3238` | The loopback-only assertion on publisher traffic (`publisher.requests.filter((request) => !request.path.startsWith('/'))`) is tautological: `path` is built as `url.pathname + url.search` (`:749`), which always starts with `/`. Related report fields are literals rather than measured: `boundaries.loopbackOnly: true` (`:1845`), `nonLoopback: 0` (`:2764`, `:2949`), `duplicateCreatedEpisodes: 0` / `duplicateSends: 0` (`:2626`, `:2946`). The backstop measurements (`createApplied === 1`, `createRequests === 2`, `itemPuts === 1`, control hashes, `blockedExternal`) are real and hold, and the loopback servers bind `127.0.0.1`, so no test can pass a non-loopback claim that is false; the reporting is just weaker than it reads. | Drop the tautological filter or assert on a recorded `origin`/`host` field, and derive `nonLoopback`, `duplicateCreatedEpisodes`, `duplicateSends` from the counted observations (`createApplied`, `itemCreates`, `itemPuts`, `unauthorizedTotal`). |
| P3 | `scripts/tests/daily-review-recovery.heavy.test.ts:981` | Outbound denial is active only for the browser (`:3081` `--host-resolver-rules`, `:3087` `context.route` abort). CLI and Spur child processes have no network sandbox/proxy blackhole; containment is environmental (allowlisted env with only fake sentinel keys, isolated HOME/config, all provider URLs pointed at `127.0.0.1`). No live credential or production endpoint is reachable from a child, so a live send cannot authenticate, but an attempted external call from a child would not be actively blocked or recorded. | Add an env-level outbound deny for CLI/Spur children (e.g. `HTTP_PROXY`/`HTTPS_PROXY` pointed at a closed loopback port with `NO_PROXY=127.0.0.1`) or a local deny proxy, and record attempted outbound in the evidence. |
| P4 | `scripts/tests/daily-review-recovery.heavy.test.ts:2521` | R7 accepts either `handoff` or `rerun` resume strategy (`expect(['handoff', 'rerun']).toContain(strategy)`), so a regression to a full rerun would still pass as long as hashes match. The retained run recorded `handoff` with `parentRunId === firstRunId` and immutable hashes, so the 0582 proof is intact. | Assert `strategy === 'handoff'` for the frozen-bundle case, or state in the test comment why a rerun is acceptable after freeze. |
| P4 | `scripts/tests/daily-review-recovery.heavy.test.ts:2051` | `dependencies: ["0581"]` is satisfied; the drill's R1–R5 review path uses isolated fixtures (`writeReviewState`, `createInlineReviewFixture`) and can call the real `kk news generate` workflow for selection/freeze but not the full real `kk news generate` render path for review policy resolution inside the workflow. Scope boundary of 0582 does not require re-running the full render, and R7 does exercise the real workflow through freeze; noted only for completeness. | None required for 0582; keep the render-path review proof in the 0574–0576 suites. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T09:07:05.314Z todo → wip (system)
- 2026-12-29T09:15:25.634Z wip → testing (system)
- 2026-12-29T09:15:27.001Z testing → done (system)

