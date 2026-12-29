---
schema_version: 1
name: Exercise integrated daily recovery through real entry points
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.244Z
updated_at: "2026-12-29T01:39:04.519Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0581"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0582. Exercise integrated daily recovery through real entry points

### Background

Implements R11 — The integrated recovery drill proves completeness without live sends.

apps/board/tests/installed-board.test.ts:945 starts Chromium. docs/design/daily-review-recovery.md:85 names a planned drill absent from this checkout.

**Refine corrections (2026-12-28)**
- Earlier tasks cannot verify against an unbuilt final drill. This task owns cross-component proof after the individual checks.
- The drill must observe actual browser behavior and real process boundaries.

### Requirements

- [ ] R1. Exercise feature R1–R11 after integration before certification. Use disposable storage, real kk and Spur, authenticated loopback fakes, outbound denial and a real browser for Board and episode DOM.
- [ ] R2. Given a synthetic dated edition reproduces the December incident with six cards, a separate control episode and an authenticated fake publisher, when the real CLI and workflow traverse contention, interrupted recovery, late review and repeated repair, ensure retained evidence maps every scenario to a task and demonstrates one episode, six cards, no control mutations, no duplicate sends and no unapproved network traffic.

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

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
