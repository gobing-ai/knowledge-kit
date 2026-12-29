---
schema_version: 1
name: Run heavy local models one at a time and protect the daily run
status: done
template: feature-impl
created_at: 2026-12-29T06:52:30.835Z
updated_at: "2026-12-29T18:51:21.471Z"
feature_id: B81
priority: P1
tags:
  - job
  - queue
  - news
estimate_hours: 8

dependencies: ["0577"]
done_forced: "false"
done_reason: unforced close
---

## 0578. Run heavy local models one at a time and protect the daily run

### Background

Nothing stops two agents from loading heavy local models at the same time, or from holding the machine when the daily run starts at 04:30.

Implements: R3 — Heavy local models run one at a time on the machine; R4 — An agent job cannot delay the daily run; R11 — A job that dies releases its slot.

Current code:
- Atomic lock claim that its owner can renew: `packages/kk-store/src/dao/locks.ts:15`
- Supervisor heartbeat and deadline: `apps/cli/src/job-supervisor.ts:85`, `apps/cli/src/job-supervisor.ts:138`
- Deadline fixed at submit: `apps/cli/src/job.ts:174`
- Cleanup and lost-supervisor check: `apps/cli/src/job.ts:345`, `apps/cli/src/job.ts:433`
- Daily launch and the call that runs its workflow: `apps/cli/src/commands/content-launch.ts:354`, `apps/cli/src/commands/content-launch.ts:454`

Runs after the job kinds task, because only voice and image jobs need the slot. It changes the daily launch, so it can be reverted alone. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

**Refine corrections (2026-12-28)**
- "After that day's run has released the slot" cannot be checked: releasing deletes the lock row, so nothing records it → replaced by a 10-minute quiet window after the protected start; after that the lock itself keeps jobs waiting.
- "The next waiter cleans up the dead job" → `acquire` takes an expired claim without saying whose it was → the lock owner is the job id, and the waiter reads `current()` first.
- "Starts its deadline when it gets the slot" → `deadline_at` is written at submit and nothing updates it → needs one new DAO method.
- The heartbeat and the SIGTERM handler start after `markRunning` today → they must start before the wait, or a waiting job looks lost and cannot be cancelled cleanly. `heartbeat` already accepts `pending` rows.

### Requirements

- [x] R1. One `local-model` lock admits one heavy local job at a time. Hosted and Colab jobs do not take it. It lives in the `kk.db` of the configured absolute `works_dir`, or of the job's own works root when none is configured.
- [x] R2. A waiting job reports `pending` with a message, keeps sending heartbeats, can be cancelled, and starts its deadline only when it gets the slot.
- [x] R3. A local job starts only if its full deadline ends before the next `jobs.protected_start` (local time, default `04:30`), and never within the 10 minutes after it. While the daily run holds the slot, it waits.
- [x] R4. `kk news generate` takes the slot at launch and releases it when generation ends, including on failure. It cancels a job that still holds the slot and never waits for that job's render. If the cancel or the lock fails, it logs the failure and starts anyway. `--dry-run` does not touch the slot.
- [x] R5. When a holder dies, the next waiter first cleans up the dead job, then takes the slot. If cleanup is incomplete, it keeps waiting.
- [x] R6. An invalid `jobs.protected_start` is refused with exit 2, naming the setting.

Out of scope: renders started with `kk executor run`, workflows resumed outside `kk news generate`, a queue order between waiters, and other content types' launches.

### Acceptance Criteria

- [x] AC1 — Heavy local models run one at a time on the machine (req: R1; R2)
- [x] AC2 — An agent job cannot delay the daily run (req: R3; R4; R6)
- [x] AC3 — A job that dies releases its slot (req: R5)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` shows from process start and end times that local renders never overlap, and that the daily launch starts with a job still running.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:11:55.633Z

- **Closed: what counts as local?** Every voice engine except `gemini`, and any image job whose resolved provider or explicit fallback list contains `h3-local`. `fallback: true` never reaches `h3-local` (`plugins/generations/image-gen/src/providers/types.ts:117`). An image job with no provider counts as local only when `IMAGE_GEN_PROVIDER=h3-local`.
- **Closed: does the daily run cancel an operator's own job too?** Yes. The slot has one rule, and Robin accepted losing the job's work in ADR-074.
- **Closed: what if the daily launcher dies while its workflow continues?** Its claim expires after 60 seconds and a job may start beside it. Accepted; the 10-minute window covers the usual early failures.
- **Closed: queue order.** None. Waiters poll and the first to claim wins. Add ordering if starvation is ever seen.

#### Q&A entry — 2026-12-29T07:14:55.806Z

- **Closed: what counts as local?** Every voice engine except `gemini`, and any image job whose resolved provider or explicit fallback list contains `h3-local`. `fallback: true` never reaches `h3-local` (`plugins/generations/image-gen/src/providers/types.ts:117`). An image job with no provider counts as local only when `IMAGE_GEN_PROVIDER=h3-local`.
- **Closed: does the daily run cancel an operator's own job too?** Yes, because the slot has one rule. ADR-074 was accepted for agent jobs; extending it to operator jobs is a refine decision, reported to Robin on 2026-12-28. To exempt them, the daily launch would skip the cancel and start without the slot.
- **Closed: what if the daily launcher dies while its workflow continues?** Its claim expires after 60 seconds and a job may start beside it. Accepted; the 10-minute window covers the usual early failures.
- **Closed: queue order.** None. Waiters poll and the first to claim wins. Add ordering if starvation is ever seen.

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.2.

**Where.** New `apps/cli/src/local-slot.ts`; both the supervisor and the daily launch use it.

- Constants: `LOCAL_SLOT = 'local-model'`, `LOCAL_SLOT_TTL_MS = 60_000`, `PROTECTED_QUIET_MS = 600_000`, `SLOT_POLL_MS = 5_000`.
- `needsLocalSlot(kind, target, imageGen, env): boolean` applies the rule in Q&A. Add `"local": false` to `gemini` in `voice-engines.json`; the registry reader treats a missing value as `true`, so a new engine is safe by default.
- `protectedStart(config): { hour, minute }` accepts `HH:MM`, otherwise a `JobUsageError` that names `jobs.protected_start`. `submit` calls it, so a bad value fails before a job exists.
- `mayStart(now, deadlineMs, start): boolean` is true when `now` is not in `[start, start + PROTECTED_QUIET_MS)` and `now + deadlineMs` is at or before the next start. Use local `Date` fields, so a DST change moves with the clock.

**Supervisor order.** `claimSupervisor` → heartbeat interval and SIGTERM handler → slot wait → set deadline → `markRunning` → spawn → deadline timer from the new value.

**Slot wait**, every `SLOT_POLL_MS`:
1. Stop if `cancel_requested` is set; finish as cancelled.
2. Continue waiting if `mayStart` is false.
3. Read `locks.current(LOCAL_SLOT)`. If the claim is expired and its owner is a job, run the existing `reconcile` on that job. If that throws or the job is still active, keep waiting.
4. `acquire(LOCAL_SLOT, jobId, LOCAL_SLOT_TTL_MS)`.

After acquiring, call the new `ExternalJobsDao.startDeadline(jobId, deadlineAt)`, which updates `deadline_at` on a `pending` row. Each heartbeat re-acquires the lock. If a renewal returns false, the job lost the slot: it stops its own render through the normal cancel path and fails with that reason. Release the slot in the supervisor's `finally`, after the child tree is gone.

**Status.** `toStatus` adds the message `waiting for the local model slot or the daily-run window` to a `pending` row that has a heartbeat. No column.

**Daily launch** (`content-launch.ts`, news only, not `--dry-run`), around the generation call and not the publish leg:
1. Try `acquire(LOCAL_SLOT, 'daily:<run id>')`.
2. If held by a job, call `cancelJob`, which already waits at most 20 seconds, then `release` that owner's claim and retry. At most 3 tries.
3. On failure, log one warning and continue without the slot.
4. Renew every 15 seconds while the workflow runs; release in `finally`.

- **Chosen:** the existing lock table with a 60-second claim, renewed with the supervisor heartbeat.
- **Rejected:** a queue service or a lock file per model; making the daily run wait, which Robin declined when he accepted ADR-074; a "last released" record, which the quiet window makes unnecessary.
- **Do not:** hold the slot while waiting for the window, release another owner's live claim outside the daily launch, or let a slot error stop the daily run.
- **Invariants:** hosted, Colab and `video-gen` jobs behave as before. The daily workflow submits its own Colab `video-gen` job, which needs no slot, so it cannot block itself.
- **Known limit:** a render started directly with `kk executor run` does not take the slot.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.protected_start`; the `local` field in the registry design.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: two local jobs, a hosted job beside a local one, cancelling a waiting job, a killed holder whose child is still alive, a job that cannot finish before the protected time, a start inside the quiet window, a bad `jobs.protected_start`, and a daily launch while a job holds the slot, including a failing store. Use a controlled clock and a stub daily workflow (R1–R6).
2. Add `local-slot.ts` and the registry's `local` field (R1, R3, R6).
3. Reorder the supervisor, add the slot wait and `startDeadline`, and renew and release the slot (R1, R2).
4. Clean up a dead holder before taking its slot (R5).
5. Take, renew and release the slot in the daily launch (R4).
6. Update the docs listed in Design. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and `apps/cli/tests/job*.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

| Changed file | Lines | What / why |
| --- | --- | --- |
| `apps/cli/src/local-slot.ts` | 1-260 | New slot module: constants (`LOCAL_SLOT`, `LOCAL_SLOT_TTL_MS`, `PROTECTED_QUIET_MS`, `SLOT_POLL_MS`), `needsLocalSlot` (voice engines except `gemini`; image provider or explicit fallback naming `h3-local`, `IMAGE_GEN_PROVIDER=h3-local` when no provider; `fallback: true` never), `protectedStart` (default 04:30, bad `jobs.protected_start` → `JobUsageError` naming it), `mayStart` (quiet window + deadline before next start, local Date fields), `localSlotDir`/`localSlotStorePath` (configured absolute `works_dir`, else job works root), `localSlotJobKind`, `takeDailySlot` (acquires, cancels a live job holder via `cancelJob`, releases its claim and retries ×3, renews 15 s, releases; warns and returns null on failure) (R1, R3, R4, R6) |
| `plugins/kk/scripts/voice-engines.json`, `voice-engines.ts` | gemini entry / reader | Optional `local` field (missing = true); `gemini` is `local: false` (R1) |
| `packages/kk-store/src/dao/external-jobs.ts` | 118-137 | New `startDeadline(jobId, deadlineAt)` updates `deadline_at` on a pending, not-cancelled row (R2) |
| `apps/cli/src/job.ts` | submit, `toStatus` | `submitJob` validates `jobs.protected_start` (exit 2 before a job exists); a pending row with a heartbeat reports `waiting for the local model slot or the daily-run window` (R2, R6) |
| `apps/cli/src/job-supervisor.ts` | 90-290 | Reordered supervisor: claim → heartbeat + SIGTERM handlers → immediate liveness heartbeat → slot wait (checks cancel, `mayStart`, cleans up an expired dead-job holder via reconcile, acquires) → `startDeadline` → `markRunning` → spawn; heartbeat renews the slot, a lost renewal cancels/fails; slot released in `finally` after the tree is gone (R1, R2, R3, R5) |
| `apps/cli/src/commands/content-launch.ts` | 455-495 | News generation takes the daily slot at launch (not `--dry-run`), releases in `finally`; slot failure only warns (R4) |
| `apps/cli/tests/local-slot.test.ts` | 1-120 | Pure-helper tests: constants, `needsLocalSlot` rules, `protectedStart` default/refusals, `mayStart` quiet-window/next-start boundaries, slot path derivation (R1, R3, R6) |
| `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` | 0578 cases | e2e: two local jobs never overlap while a hosted job runs beside them; waiting job reports pending message and cancels cleanly; protected window keeps a job waiting; bad setting exits 2; dead slot holder is reconciled before the new job starts; daily slot cancels a live holder, releases, and warns on a failing store (R1–R6) |
| `docs/04_DESIGN.md`, `docs/design/media-provider-registries.md` | same commit | `jobs.protected_start` config row, §1.16 slot paragraph, registry `local` field |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| R4 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| R5 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| R6 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/job.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/desk/schemas.test.ts tests/desk/video-handoff.test.ts tests/generation-jobs-mcp.e2e.test.ts tests/image-routes.test.ts tests/job-detached.test.ts tests/job-supervise-loop.test.ts tests/job-supervisor.test.ts tests/job.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/local-slot.test.ts tests/media-provider-registries.e2e.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts tests/schemas.test.ts tests/video-providers.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/dao/external-jobs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/gemini-tts tests/gemini-tts.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/vibe-voice-tts tests/vibevoice-client.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/video-gen tests/brief.test.ts tests/colab-runner.test.ts tests/provider-table.test.ts tests/request-inputs.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voice-gen tests/qc-parity.test.ts tests/qc.test.ts tests/voice-gen.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | gate:test:apps/cli — local-model lock admits one heavy local job; hosted (gemini) and video-gen take none; registry local flag |
| R2 | MET | gate:test:apps/cli — waiting job pending with message, heartbeats before wait, cancellable, deadline set via startDeadline at acquisition |
| R3 | MET | gate:test:apps/cli — mayStart quiet window and next protected start; protected window keeps job waiting |
| R4 | MET | gate:test:apps/cli — takeDailySlot takes/cancels live holder/renews/releases; failing store warns and continues |
| R5 | MET | gate:test:apps/cli — expired dead holder reconciled before the slot is taken; incomplete cleanup waits |
| R6 | MET | gate:test:apps/cli — invalid jobs.protected_start refused exit 2 naming the setting |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | gate:test:apps/cli |
| AC2 | MET | command | gate:test:apps/cli |
| AC3 | MET | command | gate:test:apps/cli |

Checks: none.

Verdict: PASS

### References

- Feature: B81

### History

- 2026-12-29T18:48:58.769Z todo → wip (system)
- 2026-12-29T18:51:20.595Z wip → testing (system)
- 2026-12-29T18:51:21.465Z testing → done (system)

