---
schema_version: 1
name: Run voice and image generation as durable jobs
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.833Z
updated_at: "2026-12-29T06:52:48.492Z"
feature_id: B81
priority: P1
tags:
  - job
  - voice
  - image
estimate_hours: 8

dependencies: ["0574", "0575"]
---

## 0577. Run voice and image generation as durable jobs

### Background

`kk job` runs long renders as durable jobs that survive a crash and do not start twice, but it accepts only `video-gen`.

Implements: R1 — Voice and image generation run as durable jobs; R2 — Repeating a submit with the same key starts nothing new.

Current code:
- Kind list, provider label and deadline: `apps/cli/src/job.ts:29`, `apps/cli/src/job.ts:34`, `apps/cli/src/job.ts:37`
- Submit, status and cancel, each fixed to video: `apps/cli/src/job.ts:144`, `apps/cli/src/job.ts:238`, `apps/cli/src/job.ts:291`
- Supervisor and the plugin it starts: `apps/cli/src/job-supervisor.ts:52`, `apps/cli/src/job-supervisor.ts:120`
- Command registration: `apps/cli/src/commands/job.ts:116`
- Job table, where the key is the primary key: `packages/kk-store/src/schema/external-jobs.ts:17`

Needs the voice registry (0574) for engine names and the image routes (0575) for route names. Runs first in B81. Rubric: E8 D2 L3 C1 R1 = 15 → separate task (own rollback boundary).

### Requirements

- [ ] R1. `kk job submit|status|cancel` accept `voice` and `image` through one kind table holding plugin, provider label and deadline.
- [ ] R2. A voice job names one registry engine and an image job names one route. Neither adds a fallback chain of its own.
- [ ] R3. `submit --key` sets the job key. `SPUR_JOB_KEY` still works. Two different values exit 2, and so does a missing key.
- [ ] R4. The same key and request return the same job without a second render. The same key with a different request exits 2.
- [ ] R5. `video-gen` arguments, output and exit codes do not change.

### Acceptance Criteria

- [ ] AC1 — Voice and image generation run as durable jobs (req: R1; R2; R5)
- [ ] AC2 — Repeating a submit with the same key starts nothing new (req: R3; R4)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` runs the real CLI entry and supervisor with stub plugins and no provider keys.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.1 and §4.

- **Chosen:** a small table of facts per kind, read by the existing submit, status, cancel and supervise code.
- **Rejected:** the `JobProvider` interface that ADR-066 already rejected; a second job runner for voice and image.
- **Invariants:** election by key, the immutable request snapshot, process-tree cleanup and Colab session handling stay as they are.
- **Same commit:** `docs/04_DESIGN.md` §1.16.

### Plan

1. Create `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with stub voice, image and video plugins and a temporary works root. Record today's `video-gen` output and exit codes as the baseline.
2. Add failing checks for a voice job, an image job, a repeated key, a changed request and conflicting key sources.
3. Add the kind table and use it in submit, status, cancel and the supervisor.
4. Add `--key`.
5. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and the existing `apps/cli/tests/job*.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
