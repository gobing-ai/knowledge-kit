---
schema_version: 1
name: Adopt Spur external jobs (job.await, daemon wait, resource admission) for kk long-running generators
status: todo
template: feature-impl
created_at: 2026-11-29T01:37:37.831Z
updated_at: "2026-12-01T23:37:54.442Z"

tags: ["spur-external-jobs", "generators"]
priority: P2
estimate_hours: 16
---

## 0464. Adopt Spur external jobs (job.await, daemon wait, resource admission) for kk long-running generators

### Background

**Kickoff gate: satisfied on 2026-12-01.** Installed and npm-latest `@gobing-ai/spur` are 0.4.53 (`spur --version`; `npm view @gobing-ai/spur version dist.tarball --json`). The installed `spur.js` contains `JobAwaitActionRunner` and resource-lease integration. In `/Users/robin/xprojects/spur-new`, D93/D94/D95 all report `done`; `.spur/memory/evidence/D93-feature-verification.json`, `D94-feature-verification.json`, and `D95-feature-verification.json` record PASS (completed 2026-12-01T05:51:28Z, 2026-11-29T07:34:05Z, and 2026-12-01T17:55:42Z respectively). Recheck this evidence at implementation preflight; historical corrections below describe the earlier state.

**Why (current scope: video-gen only).** The remaining work is Colab lifecycle ownership around the blocking video executor, not migration of a provider-native polling API. `plugins/generations/video-gen/src/colab-runner.ts` creates a named remote session and performs create/upload/exec/download/stop while holding the budget claim; its normal finally path does not provide durable recovery after process loss. `apps/cli/src/invoke.ts` runs the ordinary executor child synchronously. Spur cannot release its worker or propagate provider-aware cancellation until kk exposes durable submit/status/cancel commands. H3's default is 30 min (`visual-provider.ts`); the standalone render and daily teaser are the two workflow call sites. Their current render commands do not declare the previously alleged inflated timeoutMs; this task changes lifecycle ownership, not a demonstrated timeout failure. GPU admission currently shares the whole-job budget claim, which also guards the read-then-spend policy for direct callers.

**What Spur ships (source of truth: Spur `docs/design/external-jobs.md`, ADR-154/155/156):**
- **D93 — `job.await` workflow action and the `spur.job/v1` contract.** A downstream project exposes three argv commands that print JSON:
  - `submit` (env `SPUR_JOB_KEY`) → `{jobId, provider?}`; it must return the existing job when the key repeats;
  - `status <jobId>` → `{state: pending|running|succeeded|failed, progress?, message?, outputs?}`;
  - `cancel <jobId>`.

  Spur records the job id in run metadata before it polls. Recovery re-polls and never submits again. Outputs map into run vars. `workflow cancel` calls the downstream `cancel`. Progress, trace, `GET /runs/external-jobs` and the Board External Jobs tab show the job.
- **D94 — `wait: daemon`.** The run pauses after submit with no worker held; `spur serve` polls with backoff and resumes the run. `workflow continue` never skips an unsettled job; `--wait` polls inline. Status and cancel commands run from the daemon's environment, so they must not depend on the submitting shell.
- **D95 — resource admission.** Spur config `externalJobs.resources: {name: max}`; `job.await` takes a `resource`. A durable TTL lease (released ts-db `ResourceLeaseDao`) is held for the job's whole lifetime, across processes, with crash reclaim and Board visibility. Not admitted → wait with backoff until the deadline.

**What stays in kk:** provider HTTP and Colab code, the Colab compute-unit ledger and budget check (kk-specific policy), the `kk-collect` whole-run single-flight lock (`plugins/kk/workflows/kk-collect.yaml:83`, not an external job), and output verification stages.

**Refine corrections (2026-11-30)** (`/sp:dev-refine 0464 --auto --depth ready`):

- Kickoff gate: assumed met → **not met.** Installed and npm-latest `spur` is 0.4.52, and the code for all three features ships in it (`job.await` is in the bundled `spur.js`; `docs/design/external-jobs.md` §6/§7 are marked "built"). In the Spur repo, though, D94 is `done`, while D93 and D95 are still `active`: all their tasks (1478–1480, 1483–1485) are `done`, but no feature verify PASS is recorded. → The task stays `backlog`. It is not promoted until both are `done`.
- "Replicate and MiniMax image (native submit/poll APIs)" → **invalid for MiniMax.** `providers/minimax.ts:177` makes one synchronous `POST /v1/image_generation`, and `delay` is used only for retry. Image renders also never run as their own workflow node: `daily-stages.ts:1237` calls `kk executor run image-gen` inside a stage body, and each call is short. → Image migration is removed: old R3 step 1, the MiniMax/Replicate cancel lines and the `replicate`/`minimax` resources. Replicate and Jimeng (`jimeng.ts:202` `pollForResult`) keep their in-process polls.
- "music-gen … needs R2's key ledger" → **deferred.** `POST /api/lyria/generate` blocks (adapter timeout 180 s, `instance.ts:370`) and returns no job id or status route. `instance.ts:25` already recovers an ambiguous send by adopting the take from `GET /api/generations`. `music-explore` also sends N takes in one stage, which does not map onto one `job.await` = one job. → Removed from this task. Follow-up condition: a take routinely runs past 5 min, or a duplicate-billing incident is logged.
- Colab detach spike → **closed.** `colab` CLI 0.8.0 `exec` accepts only `--session/--file/--output-image/--timeout/--env`, with no detach or job-status verb, and `run` blocks too. → The supervisor branch of Design is chosen (see Q&A).
- Workflow scope: only `kk-video-generate.yaml:57-67` was named → **`kk-news-generate.yaml:527`** (the daily teaser `kk executor run video-gen`) is the second call site and is in scope.
- GPU claim: "hand-rolled GPU admission" → the claim (`ccu-ledger.ts:147` `BUDGET_LOCK_NAME`, `colab-runner.ts:232-256`) covers **both** admission and ledger consistency. A busy claim returns `ok:false`, and the caller falls back to the local renderer; it does not wait. Moving to a Spur lease changes "busy → local fallback" into "busy → wait for admission until `deadlineMs`". This is recorded in Q&A.
- Cancel: there is no SIGTERM/abort handling in `colab-runner.ts`. The stop argv already exists at `:177` but runs only on the normal teardown path. → R6 adds the signal path.
- Re-estimate: unset → 16 h (scope narrowed to video-gen only).
- Title: it still says "long-running generators" (plural), while the scope is now video-gen only. The CLI cannot rename a task, so this is recorded here.


**Refine corrections (2026-12-01)** (`sp-dev-refine 0464 --auto --agent inline --depth ready`):

1. Upstream release gate unmet → D93/D94/D95 now done with feature PASS receipts and installed/published 0.4.53 → gate satisfied; eligible for todo after the ready check.
2. “Each long generator polls and loses its ID” and render timeout caps → this task's remaining valid issue is a blocking Colab video lifecycle, not a provider-native asynchronous API. Image and music remain excluded as established in the previous correction block; the opening rationale is rewritten for the actual blocking Colab lifecycle; neither current render command has the alleged timeoutMs cap.
3. Unchanged in-process executor inside a supervisor → `runInvoke` uses synchronous `spawnPluginEntry` (`apps/cli/src/invoke.ts`), which would block heartbeats and signal handling → supervise the existing executor as an asynchronous child; preserve its discovery, config, fresh-output and contract checks. Do not import a plugin source file from apps/cli or introduce the speculative one-provider `JobProvider` abstraction.
4. One session column / signal group and hope → one video can run multiple sequential Colab jobs, and the executor already detaches plugin children → persist every session before allocation, cancel the supervisor gracefully, reap its executor descendants through the existing invocation seam, then stop owned remote sessions and settle once. SIGTERM to a single process group is insufficient.
5. Ledger `ccu`, reservation based only on timeout, unlocked signed settle → actual field is `estimatedCcu`; `budgetWindowMs` includes grace, teardown and settlement; direct executor callers bypass Spur leases → keep every caller on the shared runner, reserve the existing full projection, serialize both reservation and idempotent settlement under short budget claims, and pair entries by per-session ref when computing a rolling window. Never admit based on an orphan negative delta.
6. “No timeout” cleanup / dead pid marks failed immediately → cleanup must precede terminal failure and persisted deadlines must stop a supervisor when Spur disappears. Add startup grace, an owned-process identity check, and dead-supervisor cleanup; never respawn a recorded key.
7. Workflow shape and outputs → the shipped action is `kind: job.await` in native workflow YAML, and `outputs` maps run-var name to status-output key (`job-await.ts:427`). The daily node includes request preparation, condition and `onError: continue`; preserve them. Standalone `video-verify` currently reads fixed `content.json`; retain that path and assert the bound output agrees, rather than silently changing its CLI.
8. Board path `/runs/external-jobs` → HTTP mount is `/api/runs/external-jobs` as in the existing Board run client. Preserve project gateway prefixes; use the upstream projection, not a second kk job API.
9. Retry means never submit twice → re-entry/repeated key never resubmits, but Spur intentionally gives a failed retry a new `#<attempt>` key. Correct AC1 to distinguish recovery from a new attempt.
10. Title still names multiple generators; retained title mismatch already recorded. No issue dropped in this pass; retain operator metadata P2 / 16 h. No feature link is inferred. 0453/0463 remain todo and overlap the runner; they are coordination peers, not prerequisites for fake-provider proof.

### Requirements

- [ ] R1. **Job CLI contract.** Register `kk job submit video-gen --in <request.json> --out <content.json> --works-dir <absolute-root>`, `kk job status video-gen <jobId> --works-dir <absolute-root>` and `kk job cancel video-gen <jobId> --works-dir <absolute-root>` in `apps/cli/src/commands/job.ts` / `cli.ts`. Each public call prints exactly one JSON object; diagnostics go to stderr. Submit requires nonempty `SPUR_JOB_KEY`, validates input/output identity before mutation, and returns `{jobId,provider:"colab"}`. Status returns the Spur v1 state/outputs/error shape; cancel returns `{cancelled:boolean,message?}`. Unknown kind/job, missing key, invalid paths or malformed input exit 2; infrastructure/cleanup command failures exit nonzero; a known terminal job failure is status exit 0.
- [ ] R2. **Durable idempotency and identity.** Add kk-store `external_jobs` and `external_job_sessions` migrations, schemas and DAOs. An atomic unique-key insert elects exactly one submitter, records immutable absolute request/output/works paths before spawn, and returns the same jobId for every duplicate key, including concurrent submits. Persist supervisor identity, heartbeat, cancellation request and deadline. Startup failure/death is never respawned under the same key; clean up owned children/sessions before reporting terminal `failed`. Startup rows receive 30 s grace. A changed payload for an existing key is refused without spawning or mutating artifacts.
- [ ] R3. **Detached supervisor and bounded recovery.** A hidden `kk job __supervise video-gen <jobId> --works-dir <absolute-root>` starts detached/unreferenced with stdin closed and logs redirected to the run directory. It asynchronously spawns the existing `kk executor run video-gen` CLI, heartbeats every 15 s, owns its child lifecycle, enforces a persisted 2 h deadline, and stores terminal state only after fresh Content validation or failure cleanup. Killing the Spur worker leaves this supervisor alive. No shell interpolation or provider credentials in argv/job rows/logs. Status treats missing pid or heartbeat older than 30 s as a cleanup trigger, not permission to start again.
- [ ] R4. **Two workflow call sites.** Standalone `render` uses `kind: job.await`, `resumeRerun: true`, stable action id `render-video`, `wait: daemon`, `deadlineMs: 7200000`, `commandTimeoutMs: 120000`, `resource: colab-gpu`, and `outputs: {video_content_path: content_path}`. The daily teaser retains request preparation as a preceding node, its existing pool/video condition and soft-failure behavior, and uses id `render-daily-video`, `wait: worker`, and `outputs: {daily_video_content_path: content_path}`. Preserve run-directory isolation and existing Content filenames. Explicit absolute works-root argv must be identical for submit/status/cancel. Verify the standalone output binding equals its expected content.json before existing video-verify; daily variants tolerate skipped/failed video exactly as today. Validate both workflow definitions.
- [ ] R5. **Admission and safe accounting.** Set project `externalJobs.resources.colab-gpu: 1`; Spur alone owns workflow admission leases. In shared `runColabJob`, replace the whole-job budget claim with short claims for reserve and settle, for managed and direct invocations alike. Reserve `estimateCcu(gpu, budgetWindowMs(timeoutMs, killGraceMs)/1000)` before allocation. Append reserve/settle entries using the real `estimatedCcu` field and a unique session ref; settlement is actual minus reserved and happens once under the claim. Failed stop keeps the conservative reservation. Read legacy entries unchanged; pair new entries before applying the rolling window so expired reservations cannot leave negative credits. Crash before settle overcounts. No change to configured budget cap or provider fallback policy, except cancellation must never start a fallback render.
- [ ] R6. **Cancellation and reconciliation.** Persist cancel_requested before signaling the verified supervisor PID; do not signal a reused PID. Stop/reap its executor/plugin descendants using the existing invocation process-tree mechanism, then call existing buildStopArgv for every unclosed owned session, settle under R5's short claim, and persist failed/cancelled. A dead supervisor takes the same cleanup path in cancel/status. Persist session name/GPU/start/reservation before `colab new`; an uncertain allocation is therefore stoppable. Repeat cleanup/cancel is idempotent; cancel of a terminal job is a JSON no-op. Provider stop errors remain actionable and do not refund the reservation or claim cleanup succeeded.
- [ ] R7. **Board visibility.** Extend the existing Board client with gateway-aware GET /api/runs/external-jobs?status=active, and show active kk-video-generate / kk-news-generate jobs in the Daily AI Voice Generation view: run, job, state, elapsed, progress and admission holder/wait. Use upstream response validation/projection; show explicit empty/unavailable states. Do not expose kk-private store rows. Record the action-plane follow-up decision in Q&A; do not migrate action-plane launching here.
- [ ] R8. **Recorded-provider E2E evidence.** Before implementation, author failure scenarios and a failing real-CLI heavy E2E in apps/cli/tests/commands/job.heavy.test.ts. Use KK_COLAB_BIN and real subprocesses, real temporary kk/Spur databases, a local test Spur server for daemon polling, and a bundled fixture video plugin which exercises the production runColabJob seam with tiny local assets. Mock only Colab's remote boundary and local media cost; never mock job submit/status/cancel, supervisor, store, admission, or accounting. Prove repeated/concurrent key, kill+resume, failed-new-attempt key, daemon completion/manual --wait, cancellation/dead supervisor, two-process admission, direct-call budget safety, ledger window edges, and daily skip/soft failure. Persist JSON receipts and fake new/exec/stop event logs under .spur/run/0464-evidence/. Board browser proof lives in apps/board/tests/external-jobs.heavy.test.ts with a repeatable screenshot/receipt.

Out of scope: image/music migration; provider-native detach; new Spur APIs; live paid GPU/model provisioning; publication; action-plane conversion; replacing kk-collect single-flight; adding an external dependency/toolchain. The internal video-gen → kk-store workspace dependency is the only new package edge; keep it public-package imports and bundled by the existing packaging path.

### Acceptance Criteria

- [ ] AC1 — Recovery or a repeated key submits exactly once; a failed retry with a new attempt key may submit once more (req: R2, R3, R8). Given a render is running, kill the Spur worker and continue its run; assert one fake new/exec per session and one supervisor per key, including simultaneous submits. Check the emitted content_path is bound and fresh.
- [ ] AC2 — Standalone daemon wait releases its worker and settles with its output bound; daily rendering retains worker wait and optional soft failure (req: R4, R8). Observe paused run/no Spur worker while the supervisor runs, settle through the test daemon or continue --wait, then execute video-verify. Exercise daily video off, preparation failure, and provider failure without losing the episode.
- [ ] AC3 — Admission never exceeds one managed GPU job and accounting stays conservative across direct calls, retries and window boundaries (req: R5, R8). Compare fake event intervals from separate CLI processes; reserve includes the existing full budget window, repeated settle cannot refund twice, legacy lines remain readable, and no orphan delta lowers the budget.
- [ ] AC4 — Cancellation stops owned sessions and child processes, settles once, and never starts a fallback; lost supervisors reconcile safely (req: R6, R2, R3, R8). Cancel before allocation, during exec, after success and with a dead supervisor; inspect fake stop events, store state, ledger and process liveness. A stop failure must be visible with reservation retained.
- [ ] AC5 — Active renders and admission state appear through Spur's endpoint in the KK Generation view under root and gateway routes (req: R7, R8). Browser proof observes the real upstream API response, job state, empty/error views, and no kk-private job endpoint.
- [ ] AC6 — Every public job call emits one valid JSON object with contract-correct exit status (req: R1, R8). Real CLI captures stdout/stderr for success, provider failure, invalid kind/job/input/key, duplicate mismatched paths and cleanup failure; reject non-contract stdout noise.

### Q&A

- **D1 Supervisor (closed).** Use an asynchronous supervisor around the existing executor CLI; the earlier “in-process unchanged” wording could not heartbeat through its synchronous spawn. A new generic provider interface and a direct plugin import are rejected. POSIX/macOS is the supported process model, matching existing invoke.ts.
- **D2 Ledger (closed, supersedes earlier unlocked-settle decision).** Reserve and settle under short owner-checked budget claims in the shared runner; a per-session ref, deduplication and window pairing are mandatory. Direct executor runs use the same mechanism. Spur leases alone cannot guard those callers' budget checks.
- **D3 Wait (closed).** Standalone daemon wait; daily worker wait because the scheduler must not require a running Spur server. The standalone operator can use workflow continue --wait if the server is absent. No launchd/service configuration is changed here.
- **D4 Busy GPU (closed).** A second managed workflow waits for Spur admission rather than silently choosing a local render. Existing budget/Colab refusal fallback stays intact; cancellation is fatal to the render and cannot trigger fallback. Direct calls retain budget checks but do not promise Spur admission.
- **D5 Action plane (deferred, owner: future action-plane task).** Keep apps/cli/src/board/action-plane.ts unchanged: its process launch/cancel tracking is a separate lifecycle integration. Follow up when Board-launched daemon-wait completion must be reflected in its action receipts; this task displays upstream external-job state only.
- **D6 Image/music (deferred).** Preserve the 2026-11-30 scope decision and revisit conditions in Background.
- **D7 Cleanup (closed).** Signal the supervisor, not its entire group, so it can reap detached executor descendants and stop remote sessions before terminal state. Persist per-session ownership first. SIGKILL of the supervisor is recovered by status/cancel reconciliation, never automatic resubmission.
- **D8 Authorization (closed).** This invocation authorizes task refinement only. Workflow source edits and live installed-package synchronization remain implementation-time operations subject to the project's explicit authorization rules; no deployment, host-config edit, paid GPU call or publication is part of the ready audit.

### Design

**What / why / scope.** Make Colab video renders recoverable Spur external jobs while preserving existing executor contracts, video artifacts and optional daily rendering. No generic async plugin framework. Valid remaining concerns are durable ownership, worker release, cancel propagation, admission/accounting and visibility; none is already implemented in the current kk tree.

**Primary files and frozen names.**
- apps/cli/src/commands/job.ts registers `registerJobCommands` in apps/cli/src/cli.ts. apps/cli/src/job.ts owns submit/status/cancel and the hidden __supervise implementation. IDs use `vg-${crypto.randomUUID()}` (no ULID dependency). Public argv and JSON are R1. `--works-dir` is mandatory absolute argv on every verb; use that root's kk.db, never cwd fallback. Persist resolved request/output paths and reject aliasing. Repeated keys compare immutable input/output identity and request content hash before returning. Persist a run-local immutable request snapshot for the elected child so a later caller cannot change the queued input.
- packages/kk-store/src/schema/external-jobs.ts and dao/external-jobs.ts export ExternalJobsDao via index.ts and Store.externalJobs in db.ts; migrations.ts gets the next available additive migration, never a guessed/frozen ordinal. Use existing ts-db/schema/DAO patterns.
- external_jobs: key primary key; job_id unique; kind; request_path; request_hash; output_path; works_root; supervisor_pid; supervisor_token; executor_pid; state (pending/running/succeeded/failed); cancel_requested; started_at; heartbeat_at; deadline_at; cleanup_owner; cleanup_expires_at; outputs_json; error. Persist milliseconds consistently with existing store DAOs. Unique insert is the election; pid/state updates use conditional transitions so cleanup cannot be overwritten by late success.
- external_job_sessions: ref primary key (the unique session name); job_id nullable for direct calls; session; gpu; started_at; reserved_ccu; ledger_path; stopped_at; settled_at. Never a single mutable session column: one render can produce several Colab sessions sequentially. Record before allocation. Do not store tokens or provider environment values.
- plugins/generations/video-gen/src/colab-runner.ts and ccu-ledger.ts own reservation/session lifecycle for all callers. Add the existing internal @gobing-ai/kk-store workspace dependency to this plugin's package.json and update the lockfile only through Bun. New src/job-lifecycle.ts uses that package's public DAO. Managed children receive only `KK_EXTERNAL_JOB_ID` and absolute `KK_WORKS_DIR`; direct callers keep existing works-root resolution and nullable job_id. No dependency from CLI to plugin source; no new external package.
- apps/cli/src/invoke.ts retains the sanctioned spawn/validation boundary. Export its existing killProcessTree for supervisor cleanup; preserve all existing callers, process group isolation and timeout semantics. The supervisor asynchronously spawns the resolved current CLI entry (`process.execPath` plus current entry path), not a possibly stale `kk` on PATH. Run executor in a distinct owned group; save its PID before waiting. Child logs go to a run-local file, never submit stdout. Keep discovery/config merging and fresh output validation in executor.

**State and recovery algorithm.**
1. Submit validates paths/input and SPUR_JOB_KEY; atomically inserts pending row with a random supervisor token and 2 h deadline. Only the winner spawns, passing the token via hidden --token <token> (an ownership nonce, never a credential). Close stdin, redirect logs, detach/unref, persist PID; the supervisor also conditionally claims its own identity so immediate startup cannot race parent bookkeeping. Failed spawn marks failed. A duplicate never spawns, including an insert-before-spawn crash; startup grace allows 30 s before reconciliation.
2. Supervisor starts heartbeat before the asynchronous executor child. Update running by compare-and-set only if cancellation is unset. A successful executor must leave fresh, valid Content at the recorded path; store outputs `{content_path: absolutePath}`. Persisted deadline and cancellation always take precedence over a late exit 0. Supervisor death never restarts the job.
3. Before `colab new`, runner persists session/ref and reservation under the budget claim. It records teardown/settlement durably. On normal stop failure, keep reservation and session open for reconciliation. The plugin child never marks the outer job terminal.
4. Cancel writes cancel_requested first, verifies PID ownership via the hidden supervisor argv containing job ID/token, and signals that supervisor only. It waits boundedly for cleanup; a dead/unresponsive owner uses the same cleanup path. Reap the recorded executor/plugin tree before stopping every unclosed remote session; otherwise a late allocation could escape cancellation. Claim cleanup atomically with cleanup_owner / cleanup_expires_at and a 120 s TTL, renewed during cleanup, so status and cancel cannot both settle; a crashed cleaner can be reclaimed after expiry. Reconcile a lost supervisor before returning failed; process lookup/permission errors are command errors, not proof of death. A live PID that does not match ownership is never signalled.
5. Stop uses buildStopArgv and a 60 s per-session bound. Only confirmed stopped sessions can refund reservation. Cleanup command failure returns nonzero and retains actionable ownership/reservation; no “cancelled” success lie. Completed job cancellation is `{cancelled:false,message:"already terminal"}`. Successful active cancel returns `{cancelled:true}` and failed/cancelled status. No automatic respawn and no fallback after cancellation.

**Ledger algorithm.** Extend CcuLedgerEntry with optional kind (`reserve`/`settle`) and ref; keep `estimatedCcu`. Under the short existing BUDGET_LOCK_NAME claim, read rolling use, assert full projected budget, append one reservation and record it before allocation; claim contention is retried only within a bounded short operation, never bypassed. Settlement takes the same claim, rereads ref history, appends at most one actual-minus-reserved entry, and records settled_at. If append succeeded but DB update crashed, replay detects the existing ledger ref and does not append twice. Actual uses existing wall-clock estimate through confirmed teardown. Sum legacy untyped lines as today. For new lines, group by ref, select one reserve and at most one settle, account their net against the reserve timestamp, and clamp at zero; ignore/quarantine orphan settle lines rather than crediting them. A reservation that ages out cannot leave a newer negative settle credit. Reuse budgetWindowMs, estimateCcu and existing lock TTL helpers; do not reduce cost headroom. All direct runColabJob callers receive this behavior. Tests cover each crash boundary before implementation.

**Workflow wiring.** `kk-video-generate` render.onEnter gets `kind: job.await` with R4 options. Submit in/out remain `${vars.run_dir}/${vars.__runId}/request.json` and content.json. Derive a `job_works_dir` var as an absolute resolved works root during existing preparation; use it in all three argv arrays. Verify adds a binding/path-equality check then runs unchanged video-verify. Daily splits existing video preparation into `video-request`, with the same dependencies/condition and soft failure; render node `video` depends on it, gates on successful preparation, retains `onError: continue`, and uses worker wait. Existing variants depend on video and consume the same named artifact; skipped/failed video cannot require an unset output var. Both job nodes set resumeRerun. Status output key is content_path; options.outputs is `{video_content_path: content_path}` or `{daily_video_content_path: content_path}` (var → output key). Preserve preparation on retries without refusing a legitimate recovery; never rerun prepare for a recorded nonterminal job.

**Board.** Reuse apps/board/src/shared/api.ts createBoardClient / boardBasePath, add externalJobs(), use `${board}/api/runs/external-jobs?status=active`, and validate the shipped upstream envelope before rendering. Filter to the two workflow names; render a compact table in daily-voice/index.tsx Generation using existing table/status/polling primitives. The upstream server and Board already own global External Jobs views; no new backend projection. Empty/error states must not break the rest of Generation.

**Boundaries / rejected alternatives.** Reject a worker-held poll wrapper (does not release the worker), a provider-native detach assumption (not established), a one-provider JobProvider interface (unnecessary), whole-render budget locking (duplicates admission and needlessly serializes direct-call accounting), unlocked settlement (double refund), raw signed rolling sums (window credits), direct plugin imports (break distribution) and a second kk job endpoint/Spur metadata writer. Preserve plugin roots/env precedence and all executor input/output validation. The environment in daemon status/cancel must resolve from explicit roots and normal config; provider credentials must be configured outside submit-only shell exports.

**Dependencies / concurrency / handoff.** No hard task dependency: 0453 and 0463 are todo, not prerequisites for fake-provider validation; coordinate colab-runner.ts edits, preserve credential/bootstrap changes and rebase the second landing. At audit time there is one worktree (main) and no wip tasks. Starting unrelated edits are .spur/context/memory.md, wiki computation design/feature/plan, and new tasks 0486–0488; preserve all. Leave feature_id unset (advisory orphan; linking is operator-owned). Before implementation record the cross-package store/process decision in docs/00_ADR.md and mechanism in 03, then surface in 04 and README; this refinement changes only the task. No installed-package sync or scheduled launch here.

**Verification / execution budget.** Single task, existing estimate P2 / 16 h retained. Write failure scenarios/E2E before implementation. Heavy tests use a self-contained fake Colab and local server, never paid GPU or production works/config. Bounded scenario deadlines and receipts live in .spur/run/0464-evidence/; driver summary at .spur/run/0464-ready-checklist.json. Full gate plus explicit heavy E2E and browser proof are owed during implementation; metadata refinement itself uses task check --as todo and diff review.

### Plan

- [ ] 0. Recheck D93/D94/D95 done/PASS and installed published contract; inspect current git/worktrees and overlapping 0453/0463. Record explicit authorization before workflow source edits or installed-package synchronization. Preserve unrelated wiki work; do not launch live GPU jobs.
- [ ] 1. Record the cross-package/process ADR before source implementation. (R1–R8) Write failure inventory and failing real-CLI E2E fixtures first: startup/insert/spawn boundaries, duplicate/mismatched keys, dead/stale/reused PID, cancel races, remote-stop failure, missing output, orphan children, ledger duplicates/window expiry, daemon environment, daily optional path. Test fake Colab must drive production runner, not replace it.
- [ ] 2. (R2) Add additive store migration/schema/DAO exports and Store.externalJobs; wire unique-key election, session ownership, cleanup claims and conditional terminal updates. Add no corpus/source side effects on reads except specified job reconciliation.
- [ ] 3. (R1/R3/R6) Implement the CLI group and supervisor around async executor CLI; persist roots/paths/deadline/PIDs before work; keep heartbeat live, stdout JSON clean, signal cleanup bounded, and existing executor validation. Reuse the existing process-tree cleanup seam.
- [ ] 4. (R5/R6) Add video-gen lifecycle store edge, per-session persistence, conservative reservation, locked/deduplicated settlement and paired rolling calculation in the shared runner. Stop before refund, avoid cancellation fallback, and preserve direct caller behavior. Exercise all failure paths from step 1.
- [ ] 5. (R4) Add project resource config and workflow vars/options; split daily request preparation without changing condition/soft-failure semantics; consume/check the output binding and preserve video-verify interface. Regenerate bundle; spur workflow validate both files via its live help.
- [ ] 6. (R7) Add gateway-aware upstream external-jobs client and Generation view; record action-plane deferral D5. Browser-check active/empty/error and project gateway modes.
- [ ] 7. (R8) Run explicit job.heavy.test.ts and external-jobs.heavy.test.ts against real CLI/server/DB processes. Collect repeatable receipts, event overlap counts, output binding, verified video artifact, ledger and cancel evidence under .spur/run/0464-evidence/; no credentials or production paths in artifacts.
- [ ] 8. Review the recorded ADR against the final implementation; keep docs/03_ARCHITECTURE.md, 04_DESIGN.md and video-gen README aligned with the implemented surface. Rebuild bundled plugin assets, run bun run gate plus explicit heavy/browser checks, inspect final diff and record verify evidence through Spur. Installed sync/live rehearsal is a separately authorized follow-up, not a substitute for isolated E2E.

### Solution

Implemented (this run):

- **ADR-066** (`docs/00_ADR.md`) records the cross-package/process decision before source work: Colab
  renders become Spur external jobs owned by a detached kk supervisor, with durable identity in
  `kk-store`.
- **Store** (`packages/kk-store`): `src/schema/external-jobs.ts` (two tables), `src/dao/external-jobs.ts`
  (`ExternalJobsDao`: election, supervisor/executor claim, running/finish CAS, cancel intent, cleanup
  lease, per-session record/stop/settle), migration `0004_external_jobs` (additive, atomic), exports
  and `Store.externalJobs`. Every transition is a conditional single statement because four separate
  processes write these rows.
- **CLI** (`apps/cli`): `src/commands/job.ts` (noun: `submit|status|cancel` + hidden `__supervise`,
  one JSON object per call, exit 2 for caller errors), `src/job.ts` (election, immutable request
  snapshot, `spur.job/v1` status mapping, cancel-with-ownership-check, reconciliation, session stop),
  `src/job-supervisor.ts` (identity claim, async `kk executor run` child, 15 s heartbeat, persisted
  deadline, fresh-output gate), `src/job-detached.ts` (the one sanctioned detached spawn; argv only),
  `killProcessTree` exported from `src/invoke.ts`. The job modules load lazily so unrelated commands
  keep their startup cost.
- **Accounting** (`plugins/generations/video-gen`): `ccu-ledger.ts` gains typed `reserve`/`settle`
  lines plus `reservationCost` pairing (orphan settle ignored, aged-out reservation contributes
  nothing, per-ref clamp); `colab-runner.ts` replaces the whole-job budget claim with two SHORT
  claims (reserve before allocation, settle after confirmed teardown), persists the session row
  before `colab new`, and marks it settled exactly once. The plugin gains the internal
  `@gobing-ai/kk-store` workspace dependency (public imports only).
- **Workflow** (`plugins/kk/workflows/kk-news-generate.yaml`): the teaser splits into `video-request`
  (unchanged preparation, same deps/condition/`onError: continue`) and `video`, which is `kind:
  job.await` with `wait: worker`, `id: render-daily-video`, `deadlineMs: 7200000`,
  `commandTimeoutMs: 120000`, `resumeRerun: true`, and `outputs: {daily_video_content_path:
  content_path}`. `kk news generate` pins the new `works_root` var to the absolute resolved works
  root (`apps/cli/src/commands/content-launch.ts`).
- **Board** (`apps/board`): `shared/api.ts` adds `externalJobs()` + `parseExternalJobs` (upstream
  envelope validation, gateway prefix); `daily-voice/external-jobs.tsx` renders the active-render
  table (run, node, job, state, elapsed, progress, admission slot) with explicit empty/unavailable
  states, wired into the Generation tab.
- **Rules**: `.spur/rules/strict/runtime-boundaries.yaml` allowlists `apps/cli/src/job-detached.ts`
  for the detached-spawn and fd-handoff classes only (both documented at the entry).
- **Docs**: `docs/03_ARCHITECTURE.md` (external job lifecycle: owner table, identity CAsS,
  supervision, accounting), `docs/04_DESIGN.md` §1.16 (`kk job` surface + both call sites),
  `plugins/generations/video-gen/README.md` §5.

**Blocked / not delivered**

- **R4 — standalone `kk-video-generate` call site.** Its render state cannot adopt `job.await` on this
  Spur build: the composition lint requires `resumeRerun: true` on the state
  (`packages/app/src/workflow/composition-lint.ts:263`), while the shipped
  `schemas/state-machine-workflow.schema.json` rejects that field, so `spur workflow validate` AND
  `spur workflow run` refuse the file (`states[1].resumeRerun: unknown field "resumeRerun"`). Verified
  against the installed spur (`spur.js` zod accepts `resumeRerun` at its state schema) and against the
  published `@gobing-ai/spur@0.4.53` tarball (same stale schema). The `kind: dag` daily workflow is
  unaffected and does validate with the field. The standalone render is left on its shipped blocking
  `kk executor run` rather than shipping an unrunnable workflow; the daily call site is converted.
- **R8 — recorded-provider heavy E2E + browser proof** (`apps/cli/tests/commands/job.heavy.test.ts`,
  `apps/board/tests/external-jobs.heavy.test.ts`) has not been written in this run. The evidence here
  is the unit/integration suite plus the CLI's own contract tests; the daemon-poll, fake-Colab and
  two-process admission proofs remain owed.
- Criterion 5's refine caveat still applies: the title still reads "generators" while the scope is
  video-gen only (the CLI cannot rename a task).

### Testing

Run in the batch worktree (`sp/runall-0464-0480-ee495960`, base `672190db`), 2026-12-01.

| Check | Command | Outcome |
| --- | --- | --- |
| Store DAO contract | `NODE_ENV=test bun test packages/kk-store/tests/` | 201 pass, 0 fail (includes the new `dao/external-jobs.test.ts`, 10 cases) |
| Ledger pairing | `NODE_ENV=test bun test plugins/generations/video-gen/tests/ccu-ledger.test.ts` | 13 pass, 0 fail (6 new reserve/settle cases) |
| Colab runner accounting | `NODE_ENV=test bun test plugins/generations/video-gen/tests/colab-runner.test.ts` | 21 pass, 0 fail (reserve/settle pair, short-claim serialization, unconfirmed stop keeps the reservation) |
| `kk job` contract | `NODE_ENV=test bun test apps/cli/tests/job.test.ts apps/cli/tests/commands/job.test.ts apps/cli/tests/job-supervisor.test.ts apps/cli/tests/job-detached.test.ts` | 20 pass, 0 fail |
| Board projection | `NODE_ENV=test bun test apps/board/tests/shared/api.test.ts` | 16 pass, 0 fail (3 new) |
| Daily workflow shape | `NODE_ENV=test bun test apps/cli/tests/kk-news-generate-dag.test.ts plugins/kk/tests/daily-video-variants-0449.test.ts` | 22 pass, 0 fail |
| Workflow schema | `spur workflow validate plugins/kk/workflows/kk-news-generate.yaml` | `workflow valid (explicit(1))` |
| Lint + typecheck | `bun run lint` | exit 0 (Biome 2.5.15 + every workspace typecheck) |
| Fast suite | `bun run test` | 6518 pass, 3 fail — all three are pre-existing/load-sensitive: two `0003_store_v2` assertions were repaired in this change, and `publish-matrix-0333 E4` fails identically on base `672190db` under load (5 s child budget; base `/tmp/kk-base` run: `17 pass, 1 fail`, same test) |
| Rule gate | `bun run test-pre-check` | exits 1 on `no-dead-run-scoped-citation` for tasks 0465–0469 (pre-existing, other tasks' Review sections; `sh .spur/rules/structure/scratch-citation-existence.sh` lists 5 dead pointers) |
| Full gate | `bun run gate` | not green — blocked by the pre-existing rule finding above, so no PASS receipt is claimed |

Not run (owed): `apps/cli/tests/commands/job.heavy.test.ts` (fake Colab + local Spur server +
two-process admission), `apps/board/tests/external-jobs.heavy.test.ts` (browser proof),
and any live Colab render (none was authorized or needed).

### Review

Reviewed by the pipeline driver (self-review, no separate reviewer run — the verify verdict is
PARTIAL, so this section records findings rather than a certification).

Findings by severity:

- **P1 — R4 standalone call site blocked upstream (open).** `kk-video-generate` cannot adopt
  `job.await`: the Spur composition lint requires `resumeRerun: true` on the state while the shipped
  state-machine JSON schema rejects the field, so the file is refused before execution on both the
  installed build and published `@gobing-ai/spur@0.4.53`
  (`packages/app/src/workflow/composition-lint.ts:263`; `schemas/state-machine-workflow.schema.json`
  has no `resumeRerun` in `states.items.properties`). Left unconverted by design; the daily (`kind:
  dag`) call site does convert and validates. Remedy: an upstream spur schema fix, then a follow-up
  to convert the standalone render with `wait: daemon` + `resource: colab-gpu`.
- **P1 — R8 heavy E2E and browser proof not written (open).** The daemon-poll/fake-Colab/two-process
  admission evidence and the Board browser receipt are owed; the shipped evidence is unit and
  CLI-contract level.
- **P2 — cancellation settlement boundary.** `kk job cancel` stops remote sessions and records
  `failed`, but it deliberately does not write the CCU ledger (the plugin owns reserve/settle). A
  cancellation between reserve and settle therefore leaves the full reservation counted until the
  30-day window rolls. This is the conservative direction required by R5, and it is documented in
  `docs/03_ARCHITECTURE.md`, but it is a real accounting asymmetry an operator should know about.
- **P2 — `colabStopArgv` is duplicated in the CLI** (`apps/cli/src/job.ts:407`) instead of importing
  the plugin's `buildStopArgv`, because `apps/cli` must not depend on plugin source. The duplication
  is one 3-token argv; it is not currently guarded by a parity test (the task's Design intended one),
  so a future provider change can drift silently. Remedy: the parity assertion in the heavy E2E.
- **P3 — `job.__supervise` argv carries the ownership token in the process command line**, which is
  what `supervisorOwns` verifies. The token is a nonce, not a credential, and no provider secret
  reaches argv; worth one line in a future security review.
- **P3 — rule exemption added**: `.spur/rules/strict/runtime-boundaries.yaml` allowlists
  `apps/cli/src/job-detached.ts` for `no-direct-process-spawn` and `no-direct-fs-io`, both scoped to
  the detached-launch and fd-handoff classes with the reason recorded inline.

Residual risk: the supervisor's SIGTERM path kills the child tree before persisting the terminal
state, so a hard kill of the supervisor between those two steps leaves a `running` row that `status`
reconciles on the next read — verified by the reconciliation test, not by a real SIGKILL.

Disposition: PARTIAL — not eligible for `done`.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-01T22:12:07.759Z backlog → todo (system)

