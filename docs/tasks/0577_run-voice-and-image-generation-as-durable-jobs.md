---
schema_version: 1
name: Run voice and image generation as durable jobs
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.833Z
updated_at: "2026-12-29T07:11:54.212Z"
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
- Detached launcher, which hard-codes the kind twice: `apps/cli/src/job-detached.ts`
- Command registration: `apps/cli/src/commands/job.ts:116`
- Job table, where the key is the primary key: `packages/kk-store/src/schema/external-jobs.ts:17`

Needs the voice registry (0574) for engine names and the image routes (0575) for route names. Runs first in B81. Rubric: E8 D2 L3 C1 R1 = 15 → separate task (own rollback boundary).

**Refine corrections (2026-12-28)**
- "One kind table holds the plugin" → a voice job's plugin depends on its engine → the table holds a function that returns the plugin; submit gains `--engine` and `--route`.
- The launcher was not listed → `job-detached.ts` has `video-gen` in `supervisorArgv` and again in the argv of `launchDetachedSupervisor` → both must take the kind.
- The job row has no engine, route or plugin column → these go in `job.json` beside the request snapshot, with no migration.
- Child output is read only after the child exits (`apps/cli/src/job-supervisor.ts:156`) → a plugin that logs more than the pipe holds could stall. Not reproduced; reading must start at spawn.

### Requirements

- [ ] R1. `kk job submit|status|cancel` accept `voice` and `image` through one kind table holding plugin lookup, provider label and deadline.
- [ ] R2. `submit voice` requires `--engine <name or alias>` from the voice registry, and `submit image` requires `--route <cover|card|figure|desk>`. Unknown, missing or misplaced options exit 2. Neither kind adds a fallback chain of its own.
- [ ] R3. `submit --key` sets the job key. `SPUR_JOB_KEY` still works. Two different values exit 2, and so does a missing key.
- [ ] R4. The same key and request return the same job without a second render, even if the route's config changed in between. The same key with a different request, engine, route or output exits 2.
- [ ] R5. `video-gen` arguments, output, request hash and exit codes do not change.

Out of scope: the local slot (0578), the spending cap (0579), agent mode and MCP (0580), music jobs, a database migration.

### Acceptance Criteria

- [ ] AC1 — Voice and image generation run as durable jobs (req: R1; R2; R5)
- [ ] AC2 — Repeating a submit with the same key starts nothing new (req: R3; R4)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` runs the real CLI entry and supervisor with stub plugins and no provider keys.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:11:53.500Z

- **Closed: where do engine and route live?** In `<job dir>/job.json`. A column would need a migration for a value only the supervisor reads.
- **Closed: when is an image route resolved?** At submit, into the snapshot. The hash covers the caller's request and route name, not the resolved provider, so a config edit cannot turn a retry into a conflict.
- **Closed: may an image request name its own provider?** No. `provider`, `model` or `fallback` in `metadata.imageGen` together with `--route` exits 2, so there is one source.
- **Closed: deadlines.** Voice 2 h (a full episode), image 1 h, video unchanged at 2 h.

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.1 and §4.

**What.** `apps/cli/src/job.ts` gets `JOB_KIND_SPECS: Record<JobKind, { provider: string; deadlineMs: number; plugin(target?: string): string }>`, with `JOB_KINDS = ['video-gen', 'voice', 'image']`.

| Kind | `target` | Plugin | Provider label | Deadline |
| --- | --- | --- | --- | --- |
| `video-gen` | none | `video-gen` | `colab` | 7,200,000 ms |
| `voice` | canonical engine | `findVoiceEngine(…).plugin` | engine name | 7,200,000 ms |
| `image` | route | `image-gen` | `image-gen` | 3,600,000 ms |

**Names.** `submitVideoJob`, `statusVideoJob`, `cancelVideoJob` and `superviseVideoJob` become `submitJob`, `statusJob`, `cancelJob` and `superviseJob` and take `kind`. Job ids stay `vg-…` for video and use `newJobId(kind)` for the rest.

**Submit.**
1. Resolve the key: `--key`, else `SPUR_JOB_KEY`; both set and different exits 2.
2. Validate the target. Voice uses `loadVoiceEngines` and `findVoiceEngine` (0574) and stores the canonical name. Image uses `resolveImageRoute` (0575).
3. Hash. Video: `requestHash(requestText)`, as today. Voice and image: `requestHash(JSON.stringify([target, requestText]))`.
4. Elect as today. The winner writes `request.json` and `job.json` (`{ kind, target, plugin }`) before it starts the supervisor.
5. For image, `request.json` is the caller's `Doc[]` with the resolved `provider`, `model` and `fallback` put in `docs[0].metadata.imageGen`. Route fallback `''` is omitted, `'true'` becomes `true`, and a comma list becomes an array. An unset `desk` route leaves the request as it is.

**Supervise.** Read `job.json` for the plugin; a missing file means `video-gen`, so jobs in flight during the upgrade still work. Run `kk executor run <plugin> --in <snapshot> --out <output>`. Start reading stdout and stderr right after spawn and await them after exit.

**Detached launcher.** `launchDetachedSupervisor` uses `supervisorArgv`, which takes `kind`; delete its duplicate argv.

- **Rejected:** the `JobProvider` interface that ADR-066 already rejected; a second job runner for voice and image.
- **Do not:** add a column, pick another engine when one fails, or re-resolve a route in the supervisor.
- **Invariants:** election by key, the immutable request snapshot, process-tree cleanup and Colab session handling stay as they are.
- **Handoff:** 0578 needs `job.json` and `target` to decide who takes the slot. 0579 needs the resolved image provider list from the snapshot.
- **Files:** `apps/cli/src/job.ts`, `job-supervisor.ts`, `job-detached.ts`, `commands/job.ts`, and the callers and tests of the renamed functions.
- **Same commit:** `docs/04_DESIGN.md` §1.16.

### Plan

1. Create `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with stub voice, image and video plugins and a temporary works root. Record today's `video-gen` output, hash and exit codes as the baseline (R5).
2. Add failing checks: a voice job by alias, an image job whose snapshot holds the route's provider, a repeated key after a route edit, a changed request, conflicting key sources, a wrong or missing `--engine`/`--route`, and a stub that writes 1 MB to stdout (R1–R4).
3. Add `JOB_KIND_SPECS`, rename the four functions and pass the kind through the launcher (R1, R5).
4. Add `--key`, `--engine` and `--route`, `job.json` and the image snapshot (R2–R4).
5. Start draining child output at spawn (R1).
6. Update `docs/04_DESIGN.md` §1.16. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and the existing `apps/cli/tests/job*.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
