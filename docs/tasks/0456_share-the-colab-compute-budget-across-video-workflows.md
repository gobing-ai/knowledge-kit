---
schema_version: 1
name: Share the Colab compute budget across video workflows
status: todo
template: feature-impl
created_at: 2026-11-28T06:50:25.384Z
updated_at: "2026-11-28T06:56:35.077Z"
feature_id: D91
priority: P2
estimate_hours: 3

dependencies: ["0454"]
---

## 0456. Share the Colab compute budget across video workflows

### Background

The existing ledger helper treats a run directory's parent as the fallback root, and the generator entry calls it without an env argument. The Colab runner reads the budget before allocation and appends after teardown without a cross-process claim. See `plugins/generations/video-gen/src/ccu-ledger.ts:40`, `plugins/generations/video-gen/src/index.ts:151`, and `plugins/generations/video-gen/src/colab-runner.ts:147`. Covers D91 R8.

**Refine corrections (2026-11-27)**

- A shared path alone still allows simultaneous budget admission. The existing store lock can serialize checks and settlement, and both its busy and acquired results exit zero, so the runner must parse the response.
- 0454 and 0456 both touch the generator entry point. Order 0456 after 0454 to avoid changing the pre-normalization input call site.

### Requirements

- [ ] R1. Use the same configured works-root Colab ledger for legacy daily and standalone GPU requests through the real executor.
- [ ] R2. Serialize GPU admission through teardown and settlement. Budget and lock refusal exit before allocation, and normal success, failure and timeout each record one attempt.

### Acceptance Criteria

- [ ] AC1 — All video workflows use one compute budget (req: R1; R2)

- [ ] AC1 — evidence. Invocation coverage proves the managed root. Ledger and runner tests contend on one temporary store and assert allocation, receipt counts and refused requests.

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
