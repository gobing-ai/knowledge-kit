---
schema_version: 1
name: Share the Colab compute budget across video workflows
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.384Z
updated_at: "2026-11-28T09:02:50.233Z"
feature_id: D91
priority: P2
estimate_hours: 3

dependencies: ["0454"]
done_forced: "false"
done_reason: unforced close
---

## 0456. Share the Colab compute budget across video workflows

### Background

The existing ledger helper treats a run directory's parent as the fallback root, and the generator entry calls it without an env argument. The Colab runner reads the budget before allocation and appends after teardown without a cross-process claim. See `plugins/generations/video-gen/src/ccu-ledger.ts:40`, `plugins/generations/video-gen/src/index.ts:151`, and `plugins/generations/video-gen/src/colab-runner.ts:147`. Covers D91 R8.

**Refine corrections (2026-11-27)**

- A shared path alone still allows simultaneous budget admission. The existing store lock can serialize checks and settlement, and both its busy and acquired results exit zero, so the runner must parse the response.
- 0454 and 0456 both touch the generator entry point. Order 0456 after 0454 to avoid changing the pre-normalization input call site.

### Requirements

- [x] R1. Use the same configured works-root Colab ledger for legacy daily and standalone GPU requests through the real executor.
- [x] R2. Serialize GPU admission through teardown and settlement. Budget and lock refusal exit before allocation, and normal success, failure and timeout each record one attempt.

### Acceptance Criteria

- [x] AC1 — All video workflows use one compute budget (req: R1; R2)

- [x] AC1 — evidence. Invocation coverage proves the managed root. Ledger and runner tests contend on one temporary store and assert allocation, receipt counts and refused requests.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:51:00.535Z

Use one configured works-root ledger. Bound concurrency at admission so simultaneous runs cannot exceed the same headroom.

#### Q&A entry — 2026-11-28T06:56:35.076Z

Use the existing owner-checked kk lock on the works-root database through budget settlement. A busy budget lock refuses the attempt before allocation.

### Design

Build on 0454's normalized request. Reuse the works-root precedence in `apps/cli/src/commands/daily.ts:118` through the CLI's invocation boundary. Resolve relative roots against the invoking project before the child changes cwd and pass the result as `KK_WORKS_DIR` to video-gen. In `ccu-ledger.ts` use that canonical absolute root for managed invocations. Preserve the legacy path for direct callers without managed config. Keep the ledger JSONL format.

Use a `colab-video-budget` claim in the existing works-root `kk.db` via argv-based `kk lock acquire|release --db <works>/kk.db`. Reuse `apps/cli/src/commands/lock.ts:54` and the owner-checked release in `packages/kk-store/src/dao/locks.ts:56`. Use the attempt session ID as owner. Busy is an actionable pre-allocation refusal. Hold the claim across read, projected-cost check, lifecycle, teardown and append, then release in finally. Include the runner's grace, teardown cap and bounded lock/settlement operations in the lease TTL. Count the same bounded lifecycle window in projected spend. Preserve actionable teardown/append failures and a bounded lease after crash. No cloud-billing reconciliation or changes to existing fallback rules.

0457 and 0459 consume the common budgeted runner. Tests use a throwaway database and an injected Colab subprocess seam.

### Plan

- [ ] Exercise both request shapes through the invocation environment and confirm they converge on one path.
- [ ] Add the owner-checked claim around read, allocation and append; refuse busy or over-budget requests before running colab new.
- [ ] Run ccu-ledger.test.ts and colab-runner.test.ts against concurrent attempts, failures including stop/append, timeouts and lease expiry with a temporary database.

### Solution

**One ledger, one root.** `apps/cli/src/works-dir.ts` is new: the works-root resolver moved out of
`commands/daily.ts` (which re-exports it, so every existing caller keeps its import) and gained
`resolveAbsoluteWorksDir()`, the same root canonicalized at the kk invocation root. `pluginProcessEnv`
(`apps/cli/src/invoke.ts`) now hands every plugin child `KK_WORKS_DIR` from it — necessary because a
plugin child runs with `cwd` = its package dir, so a cwd-relative `works_dir` would otherwise resolve
somewhere else inside the child. `plugins/generations/video-gen/src/index.ts:150` passes
`process.env` into `resolveLedgerPath`, so the daily run and a standalone brief converge on
`<works>/colab-ccu-ledger.jsonl`; a direct caller without the managed env keeps the legacy
`<workDir>/..` fallback and the JSONL format is unchanged.

**Admission serialized across processes.** `src/ccu-ledger.ts:170-330` adds the shared claim:
`BUDGET_LOCK_NAME = 'colab-video-budget'`, `LOCK_DB_NAME = 'kk.db'`, the argv builders
(`buildLockAcquireArgv` / `buildLockReleaseArgv` — `kk lock acquire|release --db <works>/kk.db --name
… --run <attempt-session> --ttl <ms>`), `parseLockAcquire` (both outcomes exit 0, so the payload is the
result: `{"acquired":true}` or `{"skipped":"locked","holder":"…"}`), and `createKkBudgetLock` over the
existing `RunProcess` seam — a spawn failure or unparseable response is a refusal, never an admission.
`budgetWindowMs` (job deadline + kill grace + teardown cap + settlement allowance) and
`budgetLeaseTtlMs` (+ the two bounded lock operations) keep the lease and the projection on one number.

**Claim around the whole attempt.** `src/colab-runner.ts:150-210` takes the claim before the ledger
read and releases it in a `finally`; `runClaimedJob` holds it across read → projected-cost check
(now projected on `budgetWindowMs`, not just the job deadline) → `colab new` → upload → exec →
download → teardown → ledger append. A held claim is a pre-allocation refusal naming the holder
(nothing launches, nothing is billed, no ledger line); success, failure and timeout each append
exactly one line and free the claim; a failed release is surfaced on the returned error instead of
silently stranding the lease. `VideoGenDeps.budgetLock` (`src/index.ts`) lets a test inject the claim,
so the same runner is exercised without spawning the CLI.

Tests: `tests/colab-runner.test.ts` adds the argv/parse/window contract, two concurrent runners
contending on one store (one allocation, one refusal, one ledger line), the success/failure/timeout
ledger-and-release matrix, and the failed-release path; `apps/cli/tests/invoke.test.ts` proves the
managed root (default `<cwd>/.works`, relative config root, explicit env pin) reaching the child.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — Use the same configured works-root Colab ledger for legacy daily and standalone GPU requests through the real executor | MET | `apps/cli/src/works-dir.ts:17` (resolver moved out of `commands/daily.ts`, which re-exports it) and `:40` (`resolveAbsoluteWorksDir`, canonicalized at the kk invocation root); `apps/cli/src/invoke.ts:167` hands every plugin child that absolute `KK_WORKS_DIR`; `plugins/generations/video-gen/src/index.ts:160` passes `process.env` into `resolveLedgerPath`, so both request shapes land on `<works>/colab-ccu-ledger.jsonl` while a direct caller keeps the `<workDir>/..` fallback (`src/ccu-ledger.ts:41`). Tests: `apps/cli/tests/works-dir.test.ts:11` (env > config > default, absolute form), `apps/cli/tests/invoke.test.ts:1144` (the child env: default, relative config root, explicit pin), `plugins/generations/video-gen/tests/ccu-ledger.test.ts` (ledger-path precedence) |
| R2 — Serialize GPU admission through teardown and settlement; budget and lock refusal exit before allocation, and success, failure and timeout each record one attempt | MET | `plugins/generations/video-gen/src/ccu-ledger.ts:147` (`colab-video-budget`), `:186`/`:217`/`:237` (argv-based `kk lock acquire |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — All video workflows use one compute budget | MET | test | One ledger root and one claim name: the invocation boundary proof is `apps/cli/tests/invoke.test.ts:1144`, the ledger convergence is `src/index.ts:160` + `tests/ccu-ledger.test.ts`, and the contention proof is `tests/colab-runner.test.ts:299` (two runners on one store: `harness.calls` shows one `colab new`, the ledger holds exactly one line, the loser's error names the holder). Refusals happen before allocation for both budget (`assertBudget` inside the claimed section) and lock (`!!claim.acquired` before the read) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T07:52:55.059Z todo → wip (system)
- 2026-11-28T09:02:48.850Z wip → testing (system)
- 2026-11-28T09:02:50.229Z testing → done (system)

