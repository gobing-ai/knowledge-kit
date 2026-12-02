---
schema_version: 1
name: Integrate snapshot extraction and ref targeting into kk bot plan and replay
status: done
template: feature-impl
created_at: 2026-11-30T08:44:58.954Z
updated_at: "2026-12-02T08:52:41.883Z"
feature_id: A25
priority: P2
tags:
  - kk-bot
  - publish-harness
  - bot-collection
  - bot-replay
estimate_hours: 5

dependencies: ["0467"]
done_forced: "false"
done_reason: unforced close
---

## 0468. Integrate snapshot extraction and ref targeting into kk bot plan and replay

### Background

Feature A25 scenario R4.1. Connects `@gobing-ai/publish-harness/bot-snapshot` to `kk bot plan` (`packages/publish-harness/src/bot-collection.ts`, `apps/cli/src/bot-plan.ts`) and `kk bot replay` (`packages/publish-harness/src/bot-replay.ts`), updating `docs/04_DESIGN.md` in the same commit.

### Requirements

- [x] R4.1. Extend `BotCollectionStep` (`packages/publish-harness/src/bot-collection.ts`) and `decodeBotPlan` (`apps/cli/src/bot-plan.ts`) to support `extract.format: 'snapshot'` (`BotCollectionArtifact.kind: 'snapshot'`) and mutually exclusive `selector` vs `ref` targeting on `click` and `wait` steps using a per-run `PageRefRegistry`.
- [x] R4.2. Extend `replayBot()` (`packages/publish-harness/src/bot-replay.ts`) to support optional `ref` and iframe-aware resolution via `bot-snapshot.ts`.
- [x] R4.3. Update `docs/04_DESIGN.md` §1.12/§1.13 in the same commit as the plan/replay schema widening (T3).

### Acceptance Criteria

- [x] AC1 — R4.1: Extract snapshots and act on element refs in kk bot plan and replay

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: `bot-collection.ts` instantiates one `PageRefRegistry` per `runBotCollection()` call, populates it on `extract` (`format: 'snapshot'`), and resolves `click`/`wait` `ref` targets via `resolveSnapshotRef()`; providing both `selector` and `ref` (or neither) fails plan validation with `BotError('usage')`. Rejected alternative: adding a separate top-level `kk bot snapshot` verb (keeps `kk bot plan` as the single composable execution surface). Invariants: existing CSS-selector plans and transcripts remain 100% backward compatible.

### Plan

1. Widen `BotCollectionStep`, `BotCollectionArtifact`, and validation in `packages/publish-harness/src/bot-collection.ts` and `apps/cli/src/bot-plan.ts`.
2. Wire `PageRefRegistry` and `resolveSnapshotRef()` into `runBotCollection()` and `replayBot()` (`packages/publish-harness/src/bot-replay.ts`).
3. Update `docs/04_DESIGN.md` §1.12/§1.13 and extend `bot-collection.test.ts`, `bot-replay.test.ts`, and `apps/cli/tests/bot-plan.test.ts`.

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `packages/publish-harness/src/bot-collection.ts` | 5-13 | Imports the snapshot seam (`captureStructuredSnapshot`, `PageRefRegistry`, `parseRef`, `resolveSnapshotRef`, `SnapshotRef`) — one-way, the module never imports `./browser`. |
| `packages/publish-harness/src/bot-collection.ts` | 64-98 | `BotCollectionStep` widening: `wait`/`click` carry `selector?` **or** `ref?`, and `extract.format` gains `'snapshot'`. Existing selector-only plans stay valid because both fields are optional at the type level and validated to exactly one. |
| `packages/publish-harness/src/bot-collection.ts` | 100-110 | `BotCollectionArtifact.kind` gains `'snapshot'`, so a captured snapshot travels through the same artifact pipeline (caps, `--output` files, `result.json` kinds). |
| `packages/publish-harness/src/bot-collection.ts` | 240-262 | `normalizeWaitTarget` (exactly one of `selector`/`ref`, else `usage`) and `requireRef` (accepts `3`/`@3`/`ref=3`/`e3` through `parseRef`, refuses anything else) — a plan defect is caught before any profile, lease or browser effect. |
| `packages/publish-harness/src/bot-collection.ts` | 310-330 | `extract` validation: `'snapshot'` accepted, and a `selector` alongside it is refused (a snapshot is the whole page frame by frame; a selector would silently narrow it). |
| `packages/publish-harness/src/bot-collection.ts` | 549-600 | `wait`/`click` execution: a `ref` resolves through `bot-snapshot` (frame-aware, OOPIF included) and a click then lands on the resolved page coordinates via `page.mouse.click`; a ref with no box, or one that no longer resolves, fails the step as `browser` rather than guessing. The selector paths are byte-identical to before. |
| `packages/publish-harness/src/bot-collection.ts` | 604-650 | `extract: 'snapshot'` calls `captureStructuredSnapshot(page, { registry })`, so the artifact body is the bounded tree text and the run's registry is populated for later `ref` steps; empty text still fails as `empty`. |
| `packages/publish-harness/src/bot-collection.ts` | 786-790 | One `PageRefRegistry` per `runBotCollection()` call, threaded into `runStep` — refs survive from the `extract` to the later steps of the same run and are retired when a frame navigates. |
| `packages/publish-harness/src/bot-replay.ts` | 3-5, 44-80, 300-310 | `ReplayRefTarget` (`{ registry, refs: step index → ref }`) on `ReplayOptions` and `ReplayBotOptions`, and `ReplayRow.ref`. Honoured for `click` steps only; a transcript with nothing mapped replays exactly as before. |
| `packages/publish-harness/src/bot-replay.ts` | 185-230 | The mapped-ref click: resolve frame-aware, click the returned page coordinates, and stop the run with its own row (`no longer resolves` / `no clickable box`) rather than falling back to a selector that may now point somewhere else. |
| `docs/04_DESIGN.md` | 1389-1394, 1551-1559, 1570 | §1.12 replay bullet (ref targeting), §1.13 plan vocabulary (snapshot extract, exactly-one target, ref retirement) and the artifact `kind` list, in the same change set (T3). |
| `packages/publish-harness/tests/bot-collection.test.ts` | 444-466 | Validation: snapshot extract rejects a selector, both targets refused, unparseable ref refused; the previous "click needs a selector" case now asserts the exactly-one rule. |
| `packages/publish-harness/tests/bot-collection.test.ts` | 330-441 | Behaviour on the fake launcher/CDP: `extract: snapshot` produces a `kind: 'snapshot'` artifact and registers the ref, a later `wait`/`click` resolves it (the click is recorded at the box centre), a stale ref and a box-less ref fail the step naming it, and a selector-only plan is unchanged. |
| `packages/publish-harness/tests/bot-replay.test.ts` | 90-137 | `refTarget`: a mapped ref replaces the click selector (recorded as a coordinate click and a row carrying `ref`), an unresolved ref stops the replay with its own row, and every other step keeps its selector path. |
| `apps/cli/tests/bot-plan.test.ts` | 19-33 | `decodeBotPlan` passes a snapshot/ref plan through unchanged — the decoder answers "is this a JSON object" only, so the widened vocabulary is validated in exactly one place (the runner). |

Design decisions worth knowing: (1) the ref vocabulary lives in the plan/transcript *target*, not in a new verb, so `kk bot plan` stays the single composable execution surface; (2) `decodeBotPlan` was deliberately not widened — a second, drifting validator in the CLI is a defect, not a feature (the requirement's R4.1 mention of it resolves to "no change needed", proven by the pass-through test); (3) a click by ref uses page coordinates because no locator can cross a cross-origin frame boundary, which is exactly why 0467 returns coordinates; (4) a stale ref fails the step instead of degrading to the recorded selector, because the selector may now address a different element.

Re-verification coverage evidence (2026-11-30): `packages/publish-harness/tests/bot-replay.test.ts:490` captures a ref on real Chromium, hides its target, and proves replay records a failed row, captures a screenshot, and never clicks. Repeatable artifacts: batch evidence `.spur/run/0468-boxless-replay.json` line 1 and `.spur/run/0468-boxless-replay.png`. Focused replay run: 24 pass, 0 fail; replay coverage 90% functions and 92.59% lines. Production replay behavior is unchanged.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R4.1 | MET | `packages/publish-harness/src/bot-collection.ts:243`; `packages/publish-harness/tests/bot-collection.test.ts:330`; `apps/cli/tests/bot-plan.test.ts:1` |
| R4.2 | MET | `packages/publish-harness/src/bot-replay.ts:185`; `packages/publish-harness/tests/bot-replay.test.ts:90` |
| R4.3 | MET | `docs/04_DESIGN.md:1389`; `docs/04_DESIGN.md:1551` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — R4.1: Extract snapshots and act on element refs in kk bot plan and replay | MET | test | `packages/publish-harness/src/bot-collection.ts:243`; `packages/publish-harness/tests/bot-collection.test.ts:330`; `apps/cli/tests/bot-plan.test.ts:1`; `packages/publish-harness/src/bot-replay.ts:185`; `packages/publish-harness/tests/bot-replay.test.ts:90` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Functional + SECUA review over the 0468 change set (plan/replay schema widening, docs, tests). Requirements R4.1–R4.3 are MET; acceptance criterion AC1 is MET. Full traceability tables: `.spur/memory/evidence/0468-verdict.json` (the run-scoped cert was in the disposable `.spur/run` plane, ADR-131).

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | P4 advisory | Replay honours a mapped ref only on `click` steps; a mapping for a `type`/`key`/`file` step is unused. | Accepted and documented on the interface; extending it is a click-then-type change for a later task. |
| 2 | P4 advisory | A plan must `extract: snapshot` before it can click a ref; there is no implicit re-snapshot. | Deliberate: a silent auto-snapshot would renumber refs mid-plan. The failure names the step. |
| 3 | P4 advisory | A coordinate click bypasses Playwright's actionability checks, so a covering overlay would swallow it silently. | Accepted: the box model proves geometry, and the alternative (a locator) cannot reach a cross-origin frame at all. |

Residual risk: refs are only as fresh as the last snapshot; a re-render between snapshot and click leaves stale coordinates.

SECUA summary: no new dependency, per-call registry (no cross-plan state), fail-closed ref handling, snapshot bodies under the existing artifact caps, and no diagnostic carries a URL, query, cookie or body. `spur task gate 0468 light` PASS.

Verdict: PASS

#### Forced re-verification — 2026-11-30

Functional traceability: R4.1, R4.2, R4.3 and all 1 acceptance criteria are MET against the freshly executed tests and inspected sources. The resolver fixes apply to plan/replay callers. Real Chromium now proves a target hidden after snapshot stops replay, emits a failed row plus screenshot and performs no click; `packages/publish-harness/tests/bot-replay.test.ts:490`. Replay coverage: 90% functions, 92.59% lines.

SECUA: no unresolved blocker or major finding in this task's scope. Architecture: existing harness/CLI boundaries retained, no new dependency or abstraction. Source evidence: `packages/publish-harness/src/bot-collection.ts:243`; `packages/publish-harness/tests/bot-collection.test.ts:330`; `apps/cli/tests/bot-plan.test.ts:1`.

Validation: 6,413 tests pass across 379 files with per-file coverage thresholds enforced; lint, build and pre-check rules pass. Full-suite execution used four workers to avoid observed contention in unrelated timing fixtures. Live authenticated external profiles were not exercised.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-30T16:56:28.387Z todo → wip (system)
- 2026-11-30T16:57:01.968Z wip → testing (system)
- 2026-11-30T16:57:03.067Z testing → done (system)

