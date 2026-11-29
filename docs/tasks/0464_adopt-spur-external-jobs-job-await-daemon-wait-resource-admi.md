---
schema_version: 1
name: Adopt Spur external jobs (job.await, daemon wait, resource admission) for kk long-running generators
status: backlog
template: feature-impl
created_at: 2026-11-29T01:37:37.831Z
updated_at: "2026-11-29T01:38:27.490Z"

tags: ["spur-external-jobs", "generators"]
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

### Requirements

- [ ] R1. **Job contract adapter.** Add one kk command group that implements `spur.job/v1` for each long-running generator kind: `kk job submit <kind>`, `kk job status <kind> <jobId>` and `kk job cancel <kind> <jobId>`. Each prints exactly one JSON document on stdout and exits non-zero only on a contract failure. Providers implement a small `submit/status/cancel` interface; their in-process polling loops are removed (e.g. `plugins/generations/image-gen/src/providers/replicate.ts:221` `pollPrediction`).
- [ ] R2. **Idempotency.** `submit` honours `SPUR_JOB_KEY`: a repeated key returns the same `jobId` and never makes a second paid call. Where the provider has no native idempotency key, kk persists `key → jobId` in kk-store before it returns, and treats a key whose submit started but has no job id as unresolved: it reports `failed` with a clear message and does not submit again (music-gen paid-call policy).
- [ ] R3. **Migration order** (one provider per step, each with a proof before the next):
  1. Replicate and MiniMax image (native submit/poll APIs).
  2. music-gen (Lyria instance; needs R2's key ledger).
  3. video-gen Colab jobs (H3, Wan2.1, avatar).
- [ ] R4. **Workflows.** Replace the blocking `kk executor run <generator>` shell steps for migrated kinds (e.g. `plugins/kk/workflows/kk-video-generate.yaml:57-67` `render`) with `job.await` nodes, wired with the author-stable `id`, `deadlineMs`, `outputs` → run vars and `resumeRerun: true` that the Spur validator requires. Renders expected to take longer than about 5 min use `wait: daemon`; shorter ones keep worker polling. Remove the inflated `timeoutMs` on those steps.
- [ ] R5. **Resource limits.** Declare `externalJobs.resources` in `.spur/config.yaml` (initial: `colab-gpu: 1`; Replicate/MiniMax limits from their account quotas) and set `resource:` on each `job.await`. The `kk lock` GPU admission in `runColabJob` is removed. A short kk-store claim stays around the ledger budget check and append only (`colab-runner.ts:224` explains the read-then-append race), or the ledger moves to a single atomic append. Choose one and record it in Q&A.
- [ ] R6. **Cancel.** `kk job cancel` reaches the provider: Replicate prediction cancel, MiniMax task cancel where the API supports it, Colab stop/teardown of the VM. Cancelling an already-terminal job is a successful no-op.
- [ ] R7. **Board.** kk Board modules show in-flight renders by reading Spur `GET /runs/external-jobs`, not kk-private state. Moving the kk action plane (`apps/cli/src/board/action-plane.ts`) to launch through `spur workflow run --async` is evaluated and recorded as a follow-up decision; it is not required here.
- [ ] R8. **E2E proof.** A real-provider or recorded-provider E2E for each migrated kind:
  - kill the worker mid-render and resume; the provider sees exactly one submit and the outputs bind;
  - `workflow cancel` reaches the provider;
  - two concurrent video workflows never hold more than one `colab-gpu` slot.

  Each run leaves a receipt under the task's evidence folder.

Out of scope: webhook-driven completion, new Spur surface (raise a Spur task instead), and changing Colab budget policy.

### Acceptance Criteria

- [ ] AC1 — R2 — A resumed or retried render never submits a second paid job (provider-observed submit count = 1 per key)
- [ ] AC2 — R4 — A long render pauses the run without holding a worker and resumes with outputs bound
- [ ] AC3 — R5 — Concurrent video workflows never hold more than one Colab GPU slot
- [ ] AC4 — R6 — Cancelling a kk run cancels the remote job
- [ ] AC5 — R7 — In-flight kk renders are visible on the Board through Spur's external-jobs endpoint

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

**Contract placement.** One `kk job` command group in `apps/cli` dispatches by `<kind>` to a `JobProvider` interface `{submit(input, key), status(jobId), cancel(jobId)}` exported by each generator package. The workflow argv is `["kk","job","submit","video-gen","--in","<request.json>"]`, with status and cancel taking `{jobId}`, which Spur substitutes per argv element (no shell string). Outputs: `status` returns `outputs` with paths or ids only. Content files are still written under the run directory and checked by the existing verify stages.

**Colab detach (decide first).** `runColabJob` executes synchronously through `colab exec` (`colab-runner.ts:158`). Check whether the Colab CLI can run a job detached and report its status:
- If it can, map `jobId` to the Colab session and job.
- If it cannot, `submit` starts a detached kk supervisor process that runs `runColabJob` and writes state to kk-store under the job key; `status` reads that state, and `cancel` signals the supervisor and stops the VM.

Either way, `status` and `cancel` must not depend on the submitting shell (the D94 daemon environment rule): resolve config from kk config roots, never from the inherited env.

**Resources.** Lease names live in `.spur/config.yaml`, never in workflow YAML, so two workflows cannot disagree on a maximum. One name per real constraint: `colab-gpu`, `replicate`, `minimax`.

**Anti-patterns.**
- No polling loop left inside a provider for a migrated kind.
- Never submit when the key ledger shows a submit already started.
- Do not keep `kk lock` as a second GPU gate next to the Spur lease.
- Do not write to Spur run metadata or `resource_leases` from kk; go through the contract only.
- Do not stash secrets in submit argv: the record stores it redacted, and status/cancel resolve credentials themselves.

**References (Spur repo):** `docs/design/external-jobs.md` §3 (contract and `job.await`), §6 (daemon wait), §7 (resource admission); Spur tasks 1478–1485.

### Plan

- [ ] Gate: confirm the Spur release includes D93/D94/D95 done; bump the global `spur`; read the shipped satellite and note any shape drift in Q&A
- [ ] Spike: Colab detach capability, decided in Q&A (Design §Colab detach)
- [ ] Failure list first for `kk job`: repeated key, crash between POST and ledger write, unknown kind, provider 5xx on status, cancel of a terminal job, missing credentials in the daemon env
- [ ] `JobProvider` interface + `kk job` command group + kk-store key ledger
- [ ] Migrate Replicate/MiniMax → update the image workflow steps → E2E + receipt
- [ ] Migrate music-gen → E2E + receipt
- [ ] Migrate video-gen Colab → `colab-gpu` resource → remove the `kk lock` GPU gate, resolve the ledger claim → concurrent-workflow E2E + receipt
- [ ] Board reads `GET /runs/external-jobs`; record the action-plane decision
- [ ] Update kk docs (04_DESIGN `kk job`, generator READMEs, ADR for retiring provider polling); repo gates

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
