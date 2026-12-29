---
schema_version: 1
name: Expose generation jobs over MCP and prove the feature end to end
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.837Z
updated_at: "2026-12-29T06:53:13.008Z"
feature_id: B81
priority: P1
tags:
  - mcp
  - job
  - security
estimate_hours: 8

dependencies: ["0579"]
---

## 0580. Expose generation jobs over MCP and prove the feature end to end

### Background

Agents can only read kk data over MCP. ADR-074 allows them to start and cancel generation jobs if kk enforces the limits itself.

Implements: R7 — An agent can submit, follow and cancel a job over MCP; R8 — MCP callers cannot choose file locations; R9 — A cloned voice needs explicit permission; R10 — The decision is recorded and publishing stays unavailable.

Current code:
- Read-only tool list: `plugins/kk/mcp-tools.yaml:8`
- Test that fixes the exact tool list: `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:102`
- Job commands that accept paths today: `apps/cli/src/commands/job.ts:116`
- Decision: `docs/00_ADR.md:2485`

Runs last, because the write tools must not ship before the slot and the cap. It also owns the integrated proof for B81. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. `kk job … --agent` builds the request itself, writes only under `<works root>/external-jobs/`, and refuses `--in`, `--out`, `--works-dir` and `--plugins-dir`. It needs an absolute `works_dir` in kk config.
- [ ] R2. `mcp-tools.yaml` adds `job_submit`, `job_status` and `job_cancel` with the parameters in the design §3.4. The first and last are marked as write tools.
- [ ] R3. Every parameter is validated: known kind, engine, route and format; `text` within the length limit; job ids must exist. A path in any parameter is refused or treated as plain text, and no file outside the job folder is read or written.
- [ ] R4. A voice profile made from a real recording, or of unknown origin, is refused unless `jobs.cloned_voices` lists it. The message names the setting.
- [ ] R5. `job_cancel` accepts only jobs that were started in agent mode.
- [ ] R6. No publishing verb is exposed, and the manifest test names the exact tool list.
- [ ] R7. Run the integrated B81 proof on the merged tree and keep its evidence.

### Acceptance Criteria

- [ ] AC1 — An agent can submit, follow and cancel a job over MCP (req: R2; R5; R7)
- [ ] AC2 — MCP callers cannot choose file locations (req: R1; R3)
- [ ] AC3 — A cloned voice needs explicit permission (req: R4)
- [ ] AC4 — The decision is recorded and publishing stays unavailable (req: R6)

Evidence: `.spur/memory/evidence/B81-feature-verification.json`, covering the MCP client run and the exact tool list.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.4 and §4, and ADR-074.

- **Chosen:** three thin tools over `kk job`, so every limit lives in kk and also applies outside MCP.
- **Rejected:** tools that accept a request file; a blocking generate tool, because renders outlast client timeouts; a separate MCP server.
- **Security:** Spur's operator token passes every scope check, so kk must not rely on scopes. Missing settings mean refusal.
- **Invariants:** the four read-only tools and exposed workflows do not change. kk itself keeps using the CLI, not MCP.
- **Integrated proof (feature R1–R11):** `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` on the merged tree. Fixture: an isolated Spur server, a real MCP client, stub plugins and a temporary works root, with no provider keys. Expected: submit, status and cancel work over MCP, and every refusal happens before a provider call. Evidence: `.spur/memory/evidence/B81-feature-verification.json`.
- **Same commit:** `docs/04_DESIGN.md` §1.16, and the header comment in `mcp-tools.yaml`, which says that all tools are read-only.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with an isolated Spur server and a real MCP client. Add failing checks for submit, status, cancel, a path in every parameter, an unlisted cloned voice, an operator's job and a client without write scope.
2. Add agent mode to `kk job` with its validation and the spending check.
3. Add the cloned-voice check.
4. Add the three tools and update the exact tool list in the manifest test.
5. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and `bun run gate` on the merged tree, then write the evidence file. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
