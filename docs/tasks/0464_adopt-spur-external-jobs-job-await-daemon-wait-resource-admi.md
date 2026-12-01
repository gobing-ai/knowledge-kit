---
schema_version: 1
name: Adopt Spur external jobs (job.await, daemon wait, resource admission) for kk long-running generators
status: backlog
template: feature-impl
created_at: 2026-11-29T01:37:37.831Z
updated_at: "2026-12-01T00:04:26.507Z"

tags: ["spur-external-jobs", "generators"]
priority: P2
estimate_hours: 16
---

## 0464. Adopt Spur external jobs (job.await, daemon wait, resource admission) for kk long-running generators

### Background

**Kickoff gate: do not start until a published `@gobing-ai/spur` release ships Spur features D93, D94 and D95 as `done` (verify PASS).** Before starting, confirm with `spur --version` and `spur feature show D93|D94|D95 --json` in the Spur repo. If any is missing, keep this task in `backlog`.

**Why.** kk's long generators (image, music and video renders) each run their own polling loop inside one blocking workflow step. That causes four problems:
- A crash loses the remote job id, so a retry submits again and bills again. `plugins/generations/music-gen/src/adapter/instance.ts:12-16` states this outright.
- A worker process is tied up for the whole render. The H3 default is 30 min (`plugins/generations/video-gen/src/visual-provider.ts:131`), while workflow steps are capped at 10–20 min (`timeoutMs` 600000/1200000 across `plugins/kk/workflows/*.yaml`).
- Cancelling a run never reaches the provider.
- GPU admission is a hand-rolled `kk lock` claim (`plugins/generations/video-gen/src/colab-runner.ts:83,236`).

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

### Requirements

- [ ] R1. **Job contract adapter.** Add a `kk job` command group in `apps/cli` that implements `spur.job/v1` for kind `video-gen`: `kk job submit video-gen --in <request.json> --out <content.json>`, `kk job status video-gen <jobId>` and `kk job cancel video-gen <jobId>`. Each prints exactly one JSON document on stdout and exits non-zero only on a contract failure (unknown kind, unreadable args). Provider failures are reported as `{state:"failed",error}` with exit 0. An unknown kind exits 2 with a named error.
- [ ] R2. **Idempotency and durable state.** `submit` reads `SPUR_JOB_KEY` and persists `key → {jobId, pid, state, startedAt, heartbeatAt, outputs?, error?}` in a new kk-store table `external_jobs` (an additive migration) **before** it spawns any work. A repeated key returns the same `jobId` and spawns nothing. A key whose row exists but whose supervisor is dead (pid gone, or heartbeat older than 2× the interval) with no terminal state is reported as `failed` ("supervisor lost"). It is never respawned, because Spur's next attempt carries a new key (`external-jobs.md` §3.2 step 2).
- [ ] R3. **Detached supervisor.** `submit` starts a detached process group (`setsid`/`detached: true`, `unref`) that runs the existing `kk executor run video-gen --in --out` logic unchanged, heartbeats into `external_jobs`, and writes `succeeded` + `outputs: {content_path}` or `failed` + `error` when it finishes. Killing the Spur worker must not kill the supervisor.
- [ ] R4. **Workflows.** Replace the `render` shell step in `kk-video-generate.yaml:57-67` with a `job.await` node (`wait: daemon`) and the daily teaser step in `kk-news-generate.yaml:527` with a `job.await` node (`wait: worker`). Each node has an author-stable `id`, `deadlineMs`, `outputs: {content_path: …}` → run var, `resource: colab-gpu` and `resumeRerun: true`. Remove the inflated `timeoutMs` those steps used to carry for the render. Downstream verify stages read the bound `content_path`, and `spur workflow validate` passes on both files.
- [ ] R5. **Resource limits and ledger.** Declare `externalJobs.resources: {colab-gpu: 1}` in `.spur/config.yaml`. Shrink the `kk lock` claim in `runColabJob` from the whole job down to the budget check + reservation append only (Q&A D2). The ledger moves to reserve-then-settle: under the short claim, read the rolling sum, run `assertBudget`, and append a reservation for the worst-case spend (`estimateCcu(gpu, timeoutMs/1000)`). When the job ends, append a settle entry with the signed delta (actual − reserved) without taking the claim. A crash before settle over-counts, which errs on the safe side.
- [ ] R6. **Cancel.** `kk job cancel video-gen <jobId>` sends SIGTERM to the supervisor process group. The supervisor handles SIGTERM by running the existing `colab stop --session` argv (`colab-runner.ts:177`), writing the actual spend as a settle line, marking the row `failed` ("cancelled") and exiting. If the supervisor is already dead, cancel runs `colab stop` for the recorded session itself. Cancelling a job that has already finished is a successful no-op.
- [ ] R7. **Board.** kk Board modules show in-flight video renders by reading Spur `GET /runs/external-jobs`, not kk-private state. Moving the kk action plane (`apps/cli/src/board/action-plane.ts`) to launch through `spur workflow run --async` is evaluated and recorded in Q&A as a follow-up decision; it is not built here.
- [ ] R8. **E2E proof** (recorded-provider: `KK_COLAB_BIN` points at a fake `colab` that counts `new`/`exec`/`stop` calls and sleeps):
  - kill the Spur worker mid-render, then run `spur workflow continue`: the fake sees exactly one `new`+`exec`, and `content_path` binds;
  - `spur workflow cancel` makes the fake see `stop` for the session, and the row is `failed` ("cancelled");
  - two concurrent `kk-video-generate` runs never have more than one `exec` in flight;
  - a repeated `SPUR_JOB_KEY` submit returns the same `jobId` and spawns nothing.

  Each run leaves a receipt under the task's evidence folder.

Out of scope: image-gen and music-gen migration (see the Refine corrections in Background for why, and the conditions for a follow-up), webhook-driven completion, new Spur surface (raise a Spur task instead), changing Colab budget policy, and the `kk-collect` single-flight lock.

### Acceptance Criteria

- [ ] AC1 — A resumed or retried render never submits a second Colab job (fake-colab `new`+`exec` count = 1 per key) (req: R2, R3, R8)
- [ ] AC2 — A long render pauses the run without holding a worker and resumes with outputs bound (req: R4)
- [ ] AC3 — Concurrent video workflows never hold more than one Colab GPU slot (req: R5)
- [ ] AC4 — Cancelling a kk run stops the Colab session and settles the ledger (req: R6)
- [ ] AC5 — In-flight kk renders are visible on the Board through Spur's external-jobs endpoint (req: R7)
- [ ] AC6 — `kk job` prints one JSON document per call and exits non-zero only on a contract failure (req: R1)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T00:04:25.343Z

- **D1 Colab detach (closed 2026-11-30).** `colab` CLI 0.8.0 has no detached exec or job-status verb. → Use a kk detached supervisor process that wraps the unchanged `kk executor run video-gen`, with its state in kk-store `external_jobs`. Revisit only if a later Colab CLI ships a detached exec.
- **D2 Ledger race (closed).** Keep a short `kk lock` claim around read → `assertBudget` → reservation append, and settle with a signed delta when the job ends. Rejected: keeping the whole-job claim, which would act as a second GPU gate next to the `colab-gpu` lease (Design anti-pattern), and a single atomic-append ledger, which cannot make a check-then-spend decision without a read.
- **D3 Wait mode per call site (closed).** `kk-video-generate` uses `wait: daemon`: it is operator-launched and expected to run longer than 5 min (H3 default 30 min). The daily `kk-news-generate` teaser uses `wait: worker`, so the 04:30 cron does not depend on `spur serve` being up. Revisit when `spur serve` runs under the scheduler.
- **D4 Busy-GPU behaviour change (closed, accepted).** Today a busy claim falls back to local rendering at once. With the lease, the second run waits for admission until `deadlineMs` and then fails "not admitted". This is accepted, because the old fallback silently degraded output. The budget-refusal fallback inside video-gen is unchanged (the supervisor runs the same executor).
- **D5 Action plane (deferred).** Moving `apps/cli/src/board/action-plane.ts` onto `spur workflow run --async` is evaluated during R7 and recorded here. Owner: the R7 implementer. It is not built in this task.
- **D6 Image/music (deferred).** Removed from scope; see the Refine corrections (2026-11-30) in Background for the evidence and the follow-up conditions.

### Design

**What / why.** Turn the blocking `kk executor run video-gen` render into a Spur external job. A crash or a cancel then neither loses nor orphans a billed Colab session, no worker is held for 30 min, and GPU admission is a Spur lease instead of a kk lock.

**Frozen names.**
- CLI: `kk job submit|status|cancel <kind>`. The only kind is `video-gen`. It lives in a new `apps/cli/src/commands/job.ts`, registered beside the existing command groups.
- Interface (in `plugins/generations/video-gen/src/job.ts`): `export interface JobProvider { submit(args: { in: string; out: string }, key: string): Promise<{ jobId: string }>; status(jobId: string): Promise<JobStatus>; cancel(jobId: string): Promise<void> }`, where `JobStatus` = the `spur.job/v1` status shape (`external-jobs.md` §3.1).
- kk-store: table `external_jobs(key TEXT PRIMARY KEY, job_id TEXT UNIQUE, kind TEXT, pid INTEGER, session TEXT, state TEXT, outputs TEXT, error TEXT, started_at TEXT, heartbeat_at TEXT)`, added through a new numbered migration in `packages/kk-store/src/migrations.ts` with a matching DAO. `jobId` = `vg-<ulid>`.
- Ledger entries (`ccu-ledger.ts`): add optional `kind: 'reserve' | 'settle'` and `ref` (jobId) to `CcuLedgerEntry`. `readRolling30d` keeps summing `ccu`, so a settle entry carries a signed delta and old untyped lines still read as actual spend.
- Spur config: `externalJobs.resources: { colab-gpu: 1 }` in `.spur/config.yaml`.

**Flow.**
1. `submit`: look up the row by `SPUR_JOB_KEY`. If it exists, return its `jobId`. Otherwise insert a `pending` row, spawn the supervisor `kk job __supervise video-gen <jobId>` (a hidden verb) detached in its own process group, record the pid and return.
2. Supervisor: run the existing video-gen executor in-process with the request, heartbeat every 15 s, and on exit write `succeeded` + `outputs.content_path`, or `failed` + `error`.
3. `status`: map row state to `spur.job/v1`. A non-terminal row whose pid is dead, or whose heartbeat is stale (older than 30 s), reports `failed` ("supervisor lost").
4. `cancel`: if the row is terminal, do nothing (exit 0). Otherwise send SIGTERM to the process group; the supervisor stops the session and settles. If the pid is dead, run `colab stop --session <row.session>`.

Config resolution in `status`/`cancel` uses kk config roots and `KK_WORKS_DIR`/the config-pinned `works_dir`, never the submit shell's environment (D94 daemon rule). The works root must be pinned for daemon callers (AGENTS.md: compiled default is `<cwd>/.works`).

**Anti-patterns.**
- No respawn on a lost supervisor; Spur's next attempt key does that.
- Do not keep a whole-job `kk lock` next to the `colab-gpu` lease.
- Never write Spur run metadata or `resource_leases` from kk.
- No secrets in submit argv.
- Do not change the executor's internal Colab→local fallback logic.
- Do not migrate image-gen or music-gen here.

**Dependencies / handoff.** No `dependencies[]`. 0453 and 0463 (`todo`, Colab live-viability) edit `colab-runner.ts` and the H3/Wan2.1 workers. Whichever lands second rebases onto the other; this task touches only `runColabJob`'s claim block, the signal handling and the ledger append, not the worker scripts. Stage bodies and workflows need `bun scripts/bundle-plugins.ts` and an rsync into the installed `kk` (AGENTS.md) before any live run.

**References (Spur repo):** `docs/design/external-jobs.md` §3 (contract and `job.await`), §6 (daemon wait), §7 (resource admission); Spur tasks 1478–1485.

### Plan

- [ ] Gate: Spur D93 and D95 show `done` (`spur feature show D93|D95 --json` in the Spur repo); `spur --version` ≥ 0.4.52; re-read `external-jobs.md` §3/§6/§7 and note any shape drift in Q&A
- [ ] Failure list first (R1/R2/R6): repeated key, crash between row insert and spawn, dead supervisor, stale heartbeat, unknown kind, cancel of a terminal job, cancel with a dead pid, missing credentials in the daemon env, unpinned works root
- [ ] kk-store `external_jobs` migration + DAO (R2)
- [ ] `JobProvider` for video-gen + supervisor + `kk job` group with the hidden `__supervise` verb (R1, R3)
- [ ] Ledger reserve/settle + shrink the `runColabJob` claim + SIGTERM → `colab stop` → settle (R5, R6)
- [ ] `.spur/config.yaml` `colab-gpu: 1`; rewrite the `kk-video-generate` render and `kk-news-generate` teaser steps as `job.await`; `spur workflow validate` both (R4)
- [ ] Fake-`colab` E2E: kill+resume, cancel, two concurrent runs, repeated key → receipts (R8)
- [ ] Board reads `GET /runs/external-jobs`; record D5 (R7)
- [ ] Docs: 04_DESIGN `kk job` (same commit as the surface), ADR entry for the supervisor model, video-gen README; `bun scripts/bundle-plugins.ts`; `bun run gate`

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
