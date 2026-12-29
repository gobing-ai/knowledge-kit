---
schema_version: 1
name: Expose partial podcast artwork delivery in CLI and Board
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.242Z
updated_at: "2026-12-29T06:42:42.082Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0576", "0578"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0579. Expose partial podcast artwork delivery in CLI and Board

### Background

Implements R8 — Missing expected artwork produces a recoverable partial result.

plugins/kk/scripts/daily-stages.ts:3495 and :3579 filter assets by approval. apps/cli/src/publish-matrix.ts:75 defines a strict bundle. apps/board/src/desk/publish-center.tsx:35 delegates business rules to the view model.

**Refine corrections (2026-12-28)**
- Filtered bundle contents cannot recover original expectations. Use a separate record and leave frozen bundle bytes unchanged.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Snapshot enabled intent before filtering. Track accepted revisions, missing reasons, due times, bounded retries and exhausted states separately from delivery in publish-matrix, CLI and Board.
- [x] R2. Given a daily plan requests a cover, a social image and six cards but the first review is pending, when audio passes safety and publishes under the existing channel policy, ensure only accepted assets ship, missing groups and reasons persist with the original episode identity, and the CLI and Board report partial until verified.

Scope boundary. Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Missing expected artwork produces a recoverable partial result (req: R1; R2)
  Given a daily plan requests a cover, a social image and six cards but the first review is pending
  When audio passes safety and publishes under the existing channel policy
  Then only accepted assets ship, missing groups and reasons persist with the original episode identity, and the CLI and Board report partial until verified
```

Verify with `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts`. Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.

### Q&A

**Decision (2026-12-28)** Filtered bundle contents cannot recover original expectations. Use a separate record and leave frozen bundle bytes unchanged. Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Write versioned 4-publish/artwork-status.json atomically under edition ownership. Freeze enabled cover, social and ordered card intent from the actual plan before filtering, including zero cards. Bind parent, bundle digest, reviewer revision, asset hashes, withheld reasons and delivery identity. Track partial, verifying, complete or exhausted with age, next action, attempt and due time. Missing legacy records mean unknown and never enqueue. Expose through news report and Board API, publish-drawer-view.ts and Publish Center. Only accepted assets ship. Preserve independent audio safety and send outcomes.

Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R8. Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0576 evidence identity and 0578 terminal handoff. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` (extend existing tests or create missing fixtures). Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Change map — HOW/WHERE (task 0579, ADR-075, `docs/design/daily-review-recovery.md` § "Episode reconciliation").

| File:line | Change |
| --- | --- |
| `plugins/kk/scripts/artwork-status.ts:90` | `readCardIntent` reads ordered card intent from the actual xhs plan (or manifest fallback, zero cards valid) before filtering. |
| `plugins/kk/scripts/artwork-status.ts:113` | `snapshotArtwork` freezes enabled cover/social/ordered-card intent with per-asset acceptance, sha256, withheld reason, reviewer revision and original episode identity. |
| `plugins/kk/scripts/daily-stages.ts:3692` | `dailyBundleVariants` snapshots artwork before filtering and writes it into `30-variants/artwork.json` whenever reviews or artwork intent exist (legacy no-artwork runs keep the gate absent). |
| `apps/cli/src/artwork-status.ts:24` | Versioned record schema, atomic writer, bounded retry classifier (`partial|verifying|complete|exhausted`, attempt/maxAttempts, dueAt, nextAction, age) and markdown renderer for `4-publish/artwork-status.json`. |
| `apps/cli/src/publish-matrix.ts:2710` | `runPublishMatrixBundle` validates the snapshot, keeps frozen bundle bytes untouched, binds `parentRunId` + bundle sha256, and writes the separate status record atomically. |
| `apps/cli/src/run-report.ts:170` | `kk news report` reads the status record, returns the bounded `artwork` view on stdout and appends `## Artwork` to the report only when a record exists (legacy body byte-identical). |
| `apps/cli/src/commands/content-generate.ts:1201` | `kk news report` row summary carries the same `artwork` view via the FileSystem seam. |
| `apps/cli/src/board/news.ts:446` | `projectNewsResults` exposes `publishing.artwork` through the contained workspace read, with diagnostics for malformed/unreadable records and `unknown` for legacy absence. |
| `apps/cli/src/board/day.ts:683` | `projectDay` carries `artwork` in `DailyDigest` and records its source; `apps/cli/src/board/digest.ts:80` renders it in `kk news digest`. |
| `apps/cli/src/board/desk.ts:328` | `GET /api/desk/items/:id` `publishSummary.artwork` supplies Publish Center. |
| `apps/board/src/desk/publish-drawer-view.ts:319` | Kit-free artwork row helpers: state label/tone, next-action label, retry label, age formatting and reasons list. |
| `apps/board/src/desk/publish-center.tsx:500` | Publish Center renders artwork state, withheld reasons, next action, age, retry attempt/due and original episode title. |
| `apps/board/src/desk/console-view.ts:67` + `console-panel.tsx:338` | Daily AI News console carries and renders the same artwork status in its Verification pane. |
| `apps/board/src/contracts.ts:244` | Shared DTO `ArtworkStatusEvidence` on `NewsPublishingEvidence`/`DailyDigest`; `apps/board/src/desk/client.ts:188` mirrors it on the desk publish summary. |
| `docs/04_DESIGN.md:3799` | Surface contract for the record, states, CLI fields, Board APIs and Publish Center rendering. |

Scope boundary: 0576 evidence identity is rechecked (decision identity + reviewer policy revision read from `.review-policy.json`/inventory); 0578 handoff is preserved (parent run id and `4-publish/artwork-status.json` live under edition ownership, frozen bundle bytes and v1 bundle schema unchanged); the bound record is the durable due input (`dueAt`, `attempt`, `maxAttempts`, `deliveryIdentity`) for 0580; no historical scans or bundle v1 changes.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/artwork-status.ts:90, plugins/kk/scripts/artwork-status.ts:113, plugins/kk/scripts/daily-stages.ts:3692, plugins/kk/scripts/daily-stages.ts:3705, apps/cli/src/artwork-status.ts:64, apps/cli/src/artwork-status.ts:169, apps/cli/src/artwork-status.ts:298, apps/cli/src/artwork-status.ts:331, apps/cli/src/publish-matrix.ts:2822, apps/cli/src/run-report.ts:170, apps/cli/src/board/news.ts:446, apps/cli/src/board/day.ts:683, apps/cli/src/board/desk.ts:328, apps/board/src/desk/publish-drawer-view.ts:360, apps/board/src/desk/publish-center.tsx:500, apps/board/src/desk/console-panel.tsx:339, apps/board/src/contracts.ts:286, apps/cli/tests/artwork-status.test.ts:47, apps/cli/tests/artwork-status.test.ts:119, apps/cli/tests/artwork-status.test.ts:174, apps/cli/tests/artwork-status.test.ts:361, plugins/kk/tests/artwork-status.test.ts:43, plugins/kk/tests/artwork-status.test.ts:64 |
| R2 | MET | plugins/kk/scripts/daily-stages.ts:3692, apps/cli/src/publish-matrix.ts:2817, apps/cli/src/publish-matrix.ts:2822, apps/cli/src/artwork-status.ts:171, apps/cli/src/artwork-status.ts:224, apps/cli/src/run-report.ts:182, apps/cli/src/board/news.ts:446, apps/board/src/desk/publish-center.tsx:500, apps/board/src/desk/console-panel.tsx:339, apps/cli/tests/publish-matrix-tier0-cover.test.ts:448, apps/cli/tests/publish-matrix-tier0-cover.test.ts:650, apps/cli/tests/publish-matrix-tier0-cover.test.ts:711, apps/cli/tests/publish-matrix-tier0-cover.test.ts:742, apps/cli/tests/publish-matrix-tier0-cover.test.ts:774, apps/board/tests/installed-board.test.ts:2441, apps/board/tests/installed-board.test.ts:2514, apps/cli/tests/board/news.test.ts:283, apps/board/tests/desk/publish-drawer-view.test.ts:388 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/artwork-status.test.ts tests/board/day-artifact-edit.test.ts tests/board/day.test.ts tests/board/desk.test.ts tests/board/digest.test.ts tests/board/news.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/desk-agent.test.ts tests/commands/news-digest-push-inproc.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/news-digest-push.test.ts tests/news-recovery.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/run-report.test.ts (PASS), bun scripts/test-changed.ts apps/board tests/contracts.test.ts tests/desk/client.test.ts tests/desk/console-view.test.ts tests/desk/publish-drawer-view.test.ts tests/installed-board.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Independent review of 0579 (L6 R8; AC1). No P0–P2 findings. `plugins/kk/scripts/artwork-status.ts` snapshots the plan's enabled cover, social and ordered card intent (zero cards valid) before filtering, including per-asset acceptance, sha256, withheld reason, reviewer revision and the original episode identity; `dailyBundleVariants` writes that snapshot beside the frozen variant hashes in `30-variants/artwork.json`. `apps/cli/src/artwork-status.ts` owns the versioned `4-publish/artwork-status.json` record (`partial | verifying | complete | exhausted`, `attempt`/`maxAttempts` 3, `dueAt` 15 minutes on partial, `nextAction`, age) and writes it atomically under edition ownership. `runPublishMatrixBundle` validates the snapshot, keeps frozen bundle v1 bytes untouched, binds `parentRunId` and the bundle sha256 and writes the separate record after the bundle write; malformed snapshots refuse the freeze, and a block safety verdict refuses before either bundle or record exists. Missing legacy records and malformed/unreadable records project to `unknown` (`nextAction: none`, `dueAt: null`) and never enqueue; the bounded view exposes no asset paths or credentials, only bounded episode identity and withheld group/asset/reason. The same view is surfaced by `kk news report` (stdout `artwork` plus `## Artwork` only when a record exists), Board news results/diagnostics, `kk news digest`, `/api/days/<day>`, `GET /api/desk/items/<id>`, Publish Center and the daily console through kit-free helpers in `publish-drawer-view.ts`. Audio safety remains independent: safety-cleared audio publishes with `partial` artwork while only accepted assets ship, and unsafe audio still blocks bundle freeze and planning. The remediated `content-generate` / `review-policy` changes (argument validation before config/policy IO, policy state skipped for a non-existent run directory, policy readiness and changed-pin refusal before work) are coherent and covered by manifest tests. Verification re-run: `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` → 37 pass, 0 fail (485 expect calls), covering six-card partial versus zero-card complete, CLI/API/real-Chromium Publish Center and console agreement, cached report refresh to verified, and unsafe audio blocked; targeted new-module suites also ran 89 pass, 0 fail. Manifest gate entries PASS (`gate:format-lint:changed`, `gate:rules:pre`, `gate:test:apps/cli`, `gate:test:apps/board`, `gate:test:packages/kk-core`, `gate:test:plugins/generations/image-gen`, `gate:test:plugins/generations/voxcpm-tts`) and all typechecks PASS.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/kk/scripts/artwork-status.ts:90` reads ordered card intent from the plan before filtering (zero cards valid); `:113` freezes cover/social/card assets with acceptance, sha256, withheld reason, reviewer revision and identity; `plugins/kk/scripts/daily-stages.ts:3692` snapshots before filtering and `:3705` writes it into `30-variants/artwork.json`; `apps/cli/src/artwork-status.ts:64` defines the strict versioned record, `:169` classifies state/retry/next-action/age, `:298` builds `attempt`/`maxAttempts`/`dueAt`/exhausted state, `:331` writes atomically; `apps/cli/src/publish-matrix.ts:2822` binds `parentRunId` + bundle digest into the separate record; `apps/cli/src/run-report.ts:170` exposes the view in CLI report, `apps/cli/src/board/news.ts:446` in Board API, `apps/cli/src/board/day.ts:683` and `apps/cli/src/board/desk.ts:328` in digest/desk; `apps/board/src/desk/publish-drawer-view.ts:360`, `apps/board/src/desk/publish-center.tsx:500` and `apps/board/src/desk/console-panel.tsx:339` render state, reasons, next action, age and retry. Tests `apps/cli/tests/artwork-status.test.ts:47`, `:119`, `:174`, `:361`, `plugins/kk/tests/artwork-status.test.ts:43`, `:64`. |
| R2 | MET | `plugins/kk/scripts/daily-stages.ts:3692` keeps plan expectations when review is pending; `apps/cli/src/publish-matrix.ts:2817` preserves frozen bundle v1 bytes and `:2822` writes the bound partial record with `dueAt` and `parentRunId`; `apps/cli/src/artwork-status.ts:171` keeps withheld assets partial/exhausted, `:224` returns `unknown` for missing legacy records with `nextAction: none` and no enqueue; `apps/cli/src/run-report.ts:182` renders withheld reasons and refreshes a cached report to complete once verified; `apps/cli/src/board/news.ts:446` surfaces partial with invalid/unreadable diagnostics; `apps/board/src/desk/publish-center.tsx:500` and `apps/board/src/desk/console-panel.tsx:339` clear partial on complete. Tests `apps/cli/tests/publish-matrix-tier0-cover.test.ts:448` (six cards pending → partial, audio publishes, only accepted assets ship, CLI report), `:650` (zero cards complete), `:711` (malformed snapshot refuses), `:742` (unsafe audio stays blocked, no record written), `:774` (retry states/legacy unknown), `apps/board/tests/installed-board.test.ts:2514` (real Chromium Publish Center/console + CLI/API agreement), `apps/cli/tests/board/news.test.ts:283` (partial/invalid/unreadable), `apps/board/tests/desk/publish-drawer-view.test.ts:388`. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | gate:test:apps/cli; gate:test:apps/board; review re-run `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` → 37 pass, 0 fail (485 expect calls). Six requested cards versus zero (`apps/cli/tests/publish-matrix-tier0-cover.test.ts:457`, `:650`), real Chromium Board reasons/age/retry alongside CLI (`apps/board/tests/installed-board.test.ts:2514`), unsafe audio blocked (`apps/cli/tests/publish-matrix-tier0-cover.test.ts:742`). |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `plugins/kk/scripts/artwork-status.ts:189` | A reviewed-and-accepted group that variant filtering then withholds (e.g., cards deck length mismatch or missing closing cover) reuses `cardReport.reason`/`coverReport.reason`, which is `accepted` (or `not-local`), so the record/Board can report `withheld cards/card-01: accepted` instead of a filtered-out reason. Advisory for 0580 repair classification. | When `accepted` is true but the group was filtered out, emit an explicit `filtered-out` reason instead of the reviewer acceptance reason; cover with a stage test. |
| P4 | `apps/cli/src/run-report.ts:266` | The cached-report refresh only rewrites when a status record exists; if a record is later removed, a previously appended `## Artwork` section remains in the cached report. | Strip an existing `## Artwork` section when `source === 'missing'` as well. |
| P4 | `apps/cli/src/publish-matrix.ts:2822` | Re-freezing an edition rebuilds the status record at `attempt: 0`, discarding any existing `attempt`/`dueAt`/`verifying`/`exhausted` state from an earlier record for that edition. New bundle digest/parent makes a fresh record defensible. | If 0580 re-freezes after a repair, carry forward the attempt count or refuse a freeze over an existing non-complete record. |
| P4 | `docs/tasks/0579_expose-partial-podcast-artwork-delivery-in-cli-and-board.md:96` | The task `Testing` section still carries the placeholder comment even though the manifest and review re-run hold the evidence. | Populate `### Testing` with the gate commands/results and coverage claim during testing/wrap. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T06:17:47.460Z todo → wip (system)
- 2026-12-29T06:42:40.734Z wip → testing (system)
- 2026-12-29T06:42:42.072Z testing → done (system)

