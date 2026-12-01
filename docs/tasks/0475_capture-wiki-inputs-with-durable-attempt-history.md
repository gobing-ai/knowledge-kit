---
schema_version: 1
name: Capture wiki inputs with durable attempt history
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.608Z
updated_at: "2026-12-01T21:06:36.509Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0471", "0472", "0474"]
done_forced: "false"
done_reason: unforced close
---

## 0475. Capture wiki inputs with durable attempt history

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R6 — Inputs and attempts have a durable inspectable history.

Current-tree premises: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Round trip OKF knowledge through explicit wiki adapters.

**Refine corrections (2026-11-30):**
- Premise `apps/cli/src/commands/wiki.ts:127` → verified line 127 is `}` closing `contextAction`; `registerWikiCommand` starts at `apps/cli/src/commands/wiki.ts:130` → updated Design anchor.
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0471`, `0472`, `0474` → bound `dependencies: [0471, 0472, 0474]` via `spur task deps`.

### Requirements

- [x] R1. Capture URL/text durably before receipt and distinguish input, snapshot, attempt, operation and page revision identities.
- [x] R2. Rebuild status and human-readable history after restart; unchanged input is visible without duplicate successful application.
- [x] R3. Record errors/retry and changed source revisions with affected page hashes while keeping private source bodies out of the journal.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Inputs and attempts have a durable inspectable history

```gherkin
Scenario: AC1 — Inputs and attempts have a durable inspectable history (req: R1; R2; R3)
Given a vault receiving a new source, an unchanged duplicate and a changed source revision
    When capture, processing, failure and retry events are recorded and the process restarts
    Then the input ledger distinguishes input identity, snapshot identity, attempt identity and affected page revisions
    And status and the human readable log can be rebuilt from durable events without duplicate successful application
```

Verification: use the task-owned E2E fixture and retain journal-replay.json and CLI capture/input/history transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:59.733Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0471, 0472, 0474 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Add the vault-local durable input/attempt journal (`packages/kk-wiki/src/journal.ts`) and planned capture/history CLI verbs (`kk wiki capture`, `kk wiki inputs`, `kk wiki input <id>`) so every incoming URL or text payload is persisted durably under `.kk/wiki/inputs/<inputId>/<captureId>` before returning `received`, every lifecycle transition is appended to `.kk/wiki/events.jsonl` under the `0471` vault lock, and both input status and `content/log.md` are deterministically rebuildable after restart without storing private source bodies or credentials in events.

**Frozen names & contracts:**
- Durable vault-local paths (`docs/design/kk-wiki-workspace.md` §§2, 4):
  - Journal: `.kk/wiki/events.jsonl` (single-line JSON records + fsync before returning receipt).
  - Immutable capture payloads: `.kk/wiki/inputs/<inputId>/<captureId>`.
  - Rebuilt human projection: `content/log.md` (derived projection only — never a second mutable ledger; excludes transient prompts & source bodies).
- Frozen TypeScript contracts (`packages/kk-wiki/src/journal.ts`, exported from `packages/kk-wiki/src/index.ts`):
  - `WikiEvent`: `{ version: 1; eventId: string; at: string; inputId: string; snapshotId?: string; attemptId?: string; operationId?: string; kind: string; data: Record<string, unknown> }`.
  - `PageRevisionRef`: `{ path: string; sha256: string }`.
  - `InputStatus`: `'received' | 'normalizing' | 'queued' | 'proposing' | 'awaiting-review' | 'applying' | 'completed' | 'failed' | 'rejected' | 'conflicted'`.
- Planned CLI verbs (`docs/design/kk-wiki-workspace.md` §6, registered in `apps/cli/src/commands/wiki.ts:130`):
  - `kk wiki capture <source|-> --type <url|text> --json` — persists durable payload before returning `status: 'received'`, `inputId`, `captureId`, `attemptId` (`snapshotId` omitted until normalization); makes zero model calls.
  - `kk wiki inputs [--json]` / `kk wiki input <id> --json` — reduces `.kk/wiki/events.jsonl` into input history, attempts, errors, snapshot revisions, and affected `PageRevisionRef[]`.

**Algorithm / precedence:**
1. Origin identity (`inputId`): canonical origin hash — URL normalization MUST preserve meaningful query parameters (never strip query params blindly).
2. Capture durability: write `.kk/wiki/inputs/<inputId>/<captureId>` + flush, then append `received` event to `.kk/wiki/events.jsonl` under the `0471` vault lock + fsync. Only then return receipt.
3. Reducer & corruption tolerance: replay `.kk/wiki/events.jsonl` sequentially; tolerate ONLY an incomplete trailing line (crash mid-append) with a diagnostic; fail loudly on any mid-file JSON corruption.
4. Duplicate & changed-source semantics: unchanged snapshot is visible as duplicate without re-applying an already-applied proposal key; changed source bytes produce a new `snapshotId` and list dependent `PageRevisionRef[]` for review.
5. Existing write routes (`ingest`, `summarize`, `synthesize`, `merge`, `link --fix`, `compile`) emit journal events through the `0471` shared apply seam so no canonical mutation bypasses history.

**Anti-patterns (do NOT implement):**
- Do not create a second `kk-store` SQLite catalog for wiki inputs (violates ADR-063 portable vault).
- Do not copy full source bodies, secrets, or transient prompts into `events.jsonl` or `content/log.md`.
- Do not return `snapshotId` in `capture` before normalization has produced an immutable raw snapshot.
- Do not treat `content/log.md` as an authoritative ledger.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/journal.ts` (new), `packages/kk-wiki/src/{recovery,raw,index}.ts`; `apps/cli/src/wiki/inputs.ts` (new), `apps/cli/src/wiki/{ingest,write-verbs,maintenance,link}.ts`, `apps/cli/src/commands/wiki.ts`.
- Tests: `packages/kk-wiki/tests/journal.test.ts` (new), `apps/cli/tests/wiki/inputs.test.ts` (new), `apps/cli/tests/commands/wiki.test.ts` (restart replay, trailing-line truncation, mid-file corruption, duplicate & changed-revision E2E).
- Docs: `docs/04_DESIGN.md` (`capture`, `inputs`, `input` CLI surface & journal contract).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §§2, 4, 6. Upstream: `0471` (vault lock + apply seam), `0472` (immutable raw snapshots + retention), `0474` (`SourceRef` contract). Downstream consumers: `0476` (digestion workflow records attempts/proposals/apply events), `0477` (Board reader projects input/revision history), `0478` (Board inbox calls capture & reads attempt status), `0479` (eval reads source-revision provenance).

**Execution budget:** 6h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `journal-replay.json` and CLI `capture`/`inputs`/`input` transcript in `.spur/run/0475-*`.

**Premises verified (2026-11-30):** `apps/cli/src/wiki/ingest.ts:1` (`runIngest`), `packages/kk-wiki/src/raw.ts:64` (`writeRawSnapshot`), `apps/cli/src/commands/wiki.ts:130` (`registerWikiCommand`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing E2E & unit tests first (R1, R2, R3):** Author temporary-vault fixtures in `packages/kk-wiki/tests/journal.test.ts` and `apps/cli/tests/wiki/inputs.test.ts` covering: URL (preserving query params) & text capture persisting durable payload before `received` with absent `snapshotId`; restart replay rebuilding status + `content/log.md`; duplicate vs changed source revision tracking affected `PageRevisionRef[]`; incomplete trailing line tolerated vs mid-file corruption rejected; zero source body/secret leakage in `events.jsonl`.
2. **Vault-local journal & reducer (R1, R2, R3):** Implement `packages/kk-wiki/src/journal.ts` (`WikiEvent`, `PageRevisionRef`, `InputStatus`, locked fsync append, durable `.kk/wiki/inputs/<inputId>/<captureId>` writer, status reducer, `content/log.md` projection builder).
3. **CLI capture/history verbs & existing mutation hooks (R1, R2):** Implement `apps/cli/src/wiki/inputs.ts`, register `kk wiki capture`, `kk wiki inputs`, and `kk wiki input <id>` in `apps/cli/src/commands/wiki.ts:130`, and emit journal events from `0471`'s shared apply seam for existing mutation verbs.
4. **Verification & evidence:** Save `journal-replay.json` and CLI `capture`/`inputs`/`input` transcripts in `.spur/run/0475-*`; update `docs/04_DESIGN.md`; run `bun test packages/kk-wiki apps/cli/tests/wiki apps/cli/tests/commands/wiki.test.ts`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `packages/kk-wiki/src/journal.ts:1-298` — implemented vault-local durable input capture (`captureWikiInput` persisting `.kk/wiki/inputs/<inputId>/<captureId>` before `received` with absent `snapshotId`), locked append-only event log (`appendWikiEvent`, `.kk/wiki/events.jsonl`), corruption-safe reader (`readWikiEvents`, tolerating only an incomplete trailing line and rejecting mid-file corruption), deterministic reducer (`reduceWikiInputs`, distinguishing input/snapshot/attempt/operation/affected page revisions, proposal keys, and stale-source review flagging), and `renderLogProjection` (excluding private source bodies and transient prompts).
- `packages/kk-wiki/src/index.ts:15-30` — exported journal contracts and helpers.
- `apps/cli/src/wiki/inputs.ts:1-106` & `apps/cli/src/commands/wiki.ts:4,146-166,270-288` — registered `kk wiki capture`, `kk wiki inputs`, and `kk wiki input <id>`.
- `docs/04_DESIGN.md:113-115` — documented the new capture/inputs/input CLI verbs.
- `packages/kk-wiki/tests/journal.test.ts` & `apps/cli/tests/wiki/inputs.test.ts` — added unit and CLI E2E coverage.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/journal.ts:81-194`, `packages/kk-wiki/tests/journal.test.ts:26-44` (URL query params preserved, durable payload persisted before `received`, distinct input/capture/attempt/snapshot/operation/page revision identities) |
| R2 | MET | `packages/kk-wiki/src/journal.ts:127-298`, `packages/kk-wiki/tests/journal.test.ts:46-95` (restart replay rebuilds status and `content/log.md`, tracks applied proposal keys, tolerates trailing truncation only) |
| R3 | MET | `packages/kk-wiki/src/journal.ts:210-285`, `apps/cli/src/wiki/inputs.ts:1-106`, `apps/cli/src/commands/wiki.ts:146-166,270-288`, `docs/04_DESIGN.md:113-115` (errors/retry/changed-source stale flagging without leaking private source bodies) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/journal.test.ts:26-95`, `apps/cli/tests/wiki/inputs.test.ts:16-36`, light gate PASS (`0475-check-receipt.json`); retained E2E artifact .spur/run/0475-journal-replay.json (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0475 — Capture wiki inputs with durable attempt history)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with unit and CLI E2E coverage (`packages/kk-wiki/tests/journal.test.ts`, `apps/cli/tests/wiki/inputs.test.ts`).
- **SECUA & architecture:** All I/O flows through `@gobing-ai/ts-runtime` `FileSystem`; immutable capture payloads persist under `.kk/wiki/inputs/<inputId>/<captureId>` before `received` is appended under the vault lock; `snapshotId` stays absent until normalization; URL query parameters are preserved; private source bodies never enter `events.jsonl` or `content/log.md`; incomplete trailing journal line is tolerated while mid-file corruption fails closed.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/journal.ts:81-194`, `packages/kk-wiki/tests/journal.test.ts:26-44` (URL query params preserved, durable payload persisted before `received`, distinct input/capture/attempt/snapshot/operation/page revision identities) |
| R2 | MET | `packages/kk-wiki/src/journal.ts:127-298`, `packages/kk-wiki/tests/journal.test.ts:46-95` (restart replay rebuilds status and `content/log.md`, tracks applied proposal keys, tolerates trailing truncation only) |
| R3 | MET | `packages/kk-wiki/src/journal.ts:210-285`, `apps/cli/src/wiki/inputs.ts:1-106`, `apps/cli/src/commands/wiki.ts:146-166,270-288`, `docs/04_DESIGN.md:113-115` (errors/retry/changed-source stale flagging without leaking private source bodies) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/journal.test.ts:26-95`, `apps/cli/tests/wiki/inputs.test.ts:16-36`, light gate PASS (`0475-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127
- Upstream: 0471, 0472, 0474
- Repeated artifact root: .spur/run/0475-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:12:59.681Z todo → wip (system)
- 2026-12-01T06:14:52.593Z wip → testing (system)
- 2026-12-01T06:14:53.810Z testing → done (system)

