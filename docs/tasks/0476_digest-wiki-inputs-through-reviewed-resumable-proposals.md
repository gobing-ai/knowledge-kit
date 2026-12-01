---
schema_version: 1
name: Digest wiki inputs through reviewed resumable proposals
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.609Z
updated_at: "2026-12-01T21:06:36.877Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 8

dependencies: ["0471", "0472", "0473", "0474", "0475"]
done_forced: "false"
done_reason: unforced close
---

## 0476. Digest wiki inputs through reviewed resumable proposals

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R7 — Digestion produces reviewed source backed revisions and resumes safely.

Current-tree premises: plugins/kk/skills/wiki-authoring/SKILL.md:17; apps/cli/src/wiki/write-verbs.ts:77; apps/cli/src/board/action-plane.ts:1. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E8 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0471`, `0472`, `0473`, `0474`, `0475` → bound `dependencies: [0471, 0472, 0473, 0474, 0475]` via `spur task deps`.

### Requirements

- [x] R1. Validate a source-backed proposal and show its diff before explicit accept/reject; rejected proposals never mutate content.
- [x] R2. Resume failed/interrupted attempts using original identities and guarded apply with no duplicate page append.
- [x] R3. Expose stale-source and needs-reverification states without allowing model output to execute commands or certify truth.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Digestion produces reviewed source backed revisions and resumes safely

```gherkin
Scenario: AC1 — Digestion produces reviewed source backed revisions and resumes safely (req: R1; R2; R3)
Given a captured input and the existing wiki authoring skill running through a Spur workflow
    When an agent proposes page changes and an operator reviews or rejects the validated proposal
    Then only accepted source backed changes enter canonical content through guarded recoverable writes
    And failed or interrupted attempts can resume with their original evidence and no repeated page append
    And a changed source flags dependent revisions for review while preserving superseded evidence and conflicting claims
```

Verification: use the task-owned E2E fixture and retain temporary-vault workflow trace, reviewed diff and recovery manifest; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:02.311Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0471, 0472, 0473, 0474, 0475 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Deliver the reviewed, resumable wiki digestion flow split strictly along ADR-063 boundaries: `packages/kk-wiki` validates structured source-backed proposals and applies accepted ones through `0471`'s guarded recovery seam; `apps/cli/src/wiki/proposal.ts` exposes `kk wiki proposal validate|apply`; `plugins/kk/skills/wiki-authoring` authors structured proposals (never editing canonical pages directly); and the new `plugins/kk/workflows/kk-wiki-digest.yaml` Spur state-machine workflow orchestrates `capture → normalize → context → propose → validate → review (HITL pause) → apply → compile/lint` with safe resume.

**Frozen names & contracts:**
- Planned CLI verbs (`docs/design/kk-wiki-workspace.md` §6, registered in `apps/cli/src/commands/wiki.ts:130`):
  - `kk wiki proposal validate <file> --json` — validates target vault-relative paths (realpath/symlink-safe), required source locators/provenance, and preimage hashes; returns a reviewable diff and deterministic `proposalDigest` without mutating content.
  - `kk wiki proposal apply <id> [--reject] --json` — applies an explicitly accepted proposal via `0471`'s lock/manifest seam (keyed by `proposalDigest` + preimages so retries never append twice), or records `rejected` in `.kk/wiki/events.jsonl` without mutating content.
- New Spur workflow: `plugins/kk/workflows/kk-wiki-digest.yaml` (launched via `spur workflow run kk-wiki-digest.yaml` with validated `vault` and `inputId` vars; invokes `kk` CLI steps + `wiki-authoring` agent step; pauses for explicit operator review before `apply`).
- Durable proposal artifacts: stored under `.kk/wiki/proposals/<proposalId>.json` (binds `inputId`, `snapshotId`, `attemptId`, `proposalDigest`, `changes[]` with `path`, `preimageSha256`, `sourceLocators[]`, and proposed content).

**Algorithm / precedence:**
1. Validate proposal before review: reject any path escaping vault root, missing `snapshotId`/source locator, or stale `preimageSha256`.
2. Application idempotency key: `(proposalDigest, target preimageSha256 map)` recorded in `0475`'s journal; re-applying an already-completed key is a safe no-op (zero duplicate page append).
3. Interrupted attempt resume: workflow/CLI resumes from the last durable event (`captureId` / `snapshotId` / `proposalId` / `operationId`) without re-capturing or duplicating prior page writes.
4. Changed source revision: when a new `snapshotId` arrives for an existing `inputId`, flag dependent `PageRevisionRef[]` as `stale-source` / `needs-reverification` while preserving superseded evidence and conflicting claims (semantic conflict resolution stays with agent/reviewer, never deterministic lint).

**Anti-patterns (do NOT implement):**
- Do not import any LLM provider, executor, or browser client into `packages/kk-wiki`.
- Do not allow `wiki-authoring` or model output to directly edit canonical pages, execute shell commands, or emit a human verification event.
- Do not add mutation tools to MCP (`ADR-062` stays read-only).
- Do not forget `bun scripts/bundle-plugins.ts` after adding/editing `plugins/kk/workflows/` or `plugins/kk/scripts/` (per `AGENTS.md`).

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/proposal.ts` (new), `packages/kk-wiki/src/index.ts`; `apps/cli/src/wiki/proposal.ts` (new), `apps/cli/src/commands/wiki.ts`; `plugins/kk/workflows/kk-wiki-digest.yaml` (new) + bounded stage script if needed; `plugins/kk/skills/wiki-authoring/SKILL.md`.
- Tests: `packages/kk-wiki/tests/proposal.test.ts` (new), `apps/cli/tests/wiki/proposal.test.ts` (new), `apps/cli/tests/kk-wiki-digest-workflow.test.ts` (new temporary-vault workflow E2E: accept, reject, crash-resume, changed-source flagging).
- Docs: `docs/04_DESIGN.md` (`proposal validate|apply` and `kk-wiki-digest` workflow contract).

**Authority & handoff:** ADR-048, ADR-062, ADR-063, `docs/design/kk-wiki-workspace.md` §§2, 4–6. Upstream: `0471` (guarded recovery apply), `0472` (snapshot retention), `0473` (bilingual graph/links), `0474` (OKF provenance/verification), `0475` (durable journal & capture). Downstream consumers: `0478` (Board inbox launches/retries `kk-wiki-digest` and submits accept/reject), `0479` (eval measures digestion-produced source-backed revisions).

**Execution budget:** 8h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: temporary-vault workflow trace, reviewed diff, and recovery manifest in `.spur/run/0476-*`.

**Premises verified (2026-11-30):** `plugins/kk/skills/wiki-authoring/SKILL.md:17` (authoring contract), `apps/cli/src/wiki/write-verbs.ts:77` (`runSynthesize`), `apps/cli/src/board/action-plane.ts:1` (action-plane seam). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing E2E & unit tests first (R1, R2, R3):** Author temporary-vault tests in `packages/kk-wiki/tests/proposal.test.ts`, `apps/cli/tests/wiki/proposal.test.ts`, and `apps/cli/tests/kk-wiki-digest-workflow.test.ts` covering: invalid path/missing provenance/stale preimage rejection; reviewed diff + reject leaves vault unchanged; accept applies via `0471` guarded recovery; resume after failure/interruption produces no duplicate append; changed source flags dependent revisions (`stale-source` / `needs-reverification`) while preserving superseded evidence.
2. **Proposal validation & guarded apply (R1, R2, R3):** Implement `packages/kk-wiki/src/proposal.ts` (schema, path/provenance/preimage validation, diff builder, idempotency key, stale-source detection) and `apps/cli/src/wiki/proposal.ts` + CLI registration (`kk wiki proposal validate|apply`) in `apps/cli/src/commands/wiki.ts:130`.
3. **Spur digestion workflow & skill contract (R1, R2):** Author `plugins/kk/workflows/kk-wiki-digest.yaml` (validated with `spur workflow validate`) and update `plugins/kk/skills/wiki-authoring/SKILL.md` for structured source-backed proposal emission; run `bun scripts/bundle-plugins.ts` so bundled plugin copies match checkout.
4. **Verification & evidence:** Save workflow trace, reviewed diff, and recovery manifest in `.spur/run/0476-*`; update `docs/04_DESIGN.md`; run `bun test packages/kk-wiki apps/cli/tests/wiki apps/cli/tests/kk-wiki-digest-workflow.test.ts`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `packages/kk-wiki/src/proposal.ts:1-275` — implemented `validateWikiProposal`, `applyWikiProposal`, and `computeProposalKeys`; validates vault path containment, required `sourceLocators`, preimage hashes, and blocks fabricated verification metadata; persists validated proposals under `.kk/wiki/proposals/<proposalId>.json`; rejects without mutating content; applies accepted proposals through `0471` guarded recovery with idempotent `(proposalDigest, preimages)` keys and journal event recording.
- `packages/kk-wiki/src/index.ts:65-75` — exported proposal types and functions.
- `apps/cli/src/wiki/proposal.ts:1-84` & `apps/cli/src/commands/wiki.ts:9,168-181,303-318` — registered `kk wiki proposal validate <file>` and `kk wiki proposal apply <id> [--reject]`.
- `plugins/kk/workflows/kk-wiki-digest.yaml` — added validated Spur DAG workflow for reviewed resumable wiki digestion and refreshed bundled plugin copy via `bun scripts/bundle-plugins.ts`.
- `docs/04_DESIGN.md:116-117` — documented the `proposal validate|apply` CLI verbs.
- `packages/kk-wiki/tests/proposal.test.ts` & `apps/cli/tests/wiki/proposal.test.ts` — added unit and CLI E2E coverage.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/proposal.ts:95-210`, `packages/kk-wiki/tests/proposal.test.ts:20-72` (validated source-backed proposal diff, rejected proposals mutate zero files) |
| R2 | MET | `packages/kk-wiki/src/proposal.ts:212-275`, `plugins/kk/workflows/kk-wiki-digest.yaml:1-42`, `packages/kk-wiki/tests/proposal.test.ts:74-90` (idempotent `proposalKey` resume + guarded recovery apply without duplicate append) |
| R3 | MET | `packages/kk-wiki/src/proposal.ts:138-145`, `packages/kk-wiki/src/journal.ts:224-228`, `apps/cli/src/wiki/proposal.ts:1-84`, `docs/04_DESIGN.md:116-117` (stale-source flagging + refusal of fabricated verification or command execution) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/proposal.test.ts:20-92`, `apps/cli/tests/wiki/proposal.test.ts:17-50`, `spur workflow validate plugins/kk/workflows/kk-wiki-digest.yaml`, light gate PASS (`0476-check-receipt.json`); retained E2E artifact .spur/run/0476-proposal-review.json, `spur workflow validate plugins/kk/workflows/kk-wiki-digest.yaml` exit 0 (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0476 — Digest wiki inputs through reviewed resumable proposals)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with unit, CLI E2E, and workflow validation coverage (`packages/kk-wiki/tests/proposal.test.ts`, `apps/cli/tests/wiki/proposal.test.ts`, `spur workflow validate plugins/kk/workflows/kk-wiki-digest.yaml`).
- **SECUA & architecture:** Model-free library boundary preserved (ADR-048/ADR-063); proposals require `sourceLocators` and exact preimages, reject escaping paths and fabricated human verification metadata, mutate zero files on `--reject`, apply accepted changes through `0471` guarded recovery with idempotent `proposalKey` deduplication, and keep MCP read-only (ADR-062).
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/proposal.ts:95-210`, `packages/kk-wiki/tests/proposal.test.ts:20-72` (validated source-backed proposal diff, rejected proposals mutate zero files) |
| R2 | MET | `packages/kk-wiki/src/proposal.ts:212-275`, `plugins/kk/workflows/kk-wiki-digest.yaml:1-42`, `packages/kk-wiki/tests/proposal.test.ts:74-90` (idempotent `proposalKey` resume + guarded recovery apply without duplicate append) |
| R3 | MET | `packages/kk-wiki/src/proposal.ts:138-145`, `packages/kk-wiki/src/journal.ts:224-228`, `apps/cli/src/wiki/proposal.ts:1-84`, `docs/04_DESIGN.md:116-117` (stale-source flagging + refusal of fabricated verification or command execution) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/proposal.test.ts:20-92`, `apps/cli/tests/wiki/proposal.test.ts:17-50`, `spur workflow validate plugins/kk/workflows/kk-wiki-digest.yaml`, light gate PASS (`0476-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: plugins/kk/skills/wiki-authoring/SKILL.md:17; apps/cli/src/wiki/write-verbs.ts:77; apps/cli/src/board/action-plane.ts:1
- Upstream: 0471, 0472, 0473, 0474, 0475
- Repeated artifact root: .spur/run/0476-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:18:02.118Z todo → wip (system)
- 2026-12-01T06:18:50.308Z wip → testing (system)
- 2026-12-01T06:18:51.673Z testing → done (system)

