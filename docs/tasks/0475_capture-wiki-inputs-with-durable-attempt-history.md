---
schema_version: 1
name: Capture wiki inputs with durable attempt history
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.608Z
updated_at: "2026-12-01T05:42:22.551Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0471", "0472", "0474"]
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

- [ ] R1. Capture URL/text durably before receipt and distinguish input, snapshot, attempt, operation and page revision identities.
- [ ] R2. Rebuild status and human-readable history after restart; unchanged input is visible without duplicate successful application.
- [ ] R3. Record errors/retry and changed source revisions with affected page hashes while keeping private source bodies out of the journal.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Inputs and attempts have a durable inspectable history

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: apps/cli/src/wiki/ingest.ts:1; packages/kk-wiki/src/raw.ts:64; apps/cli/src/commands/wiki.ts:127
- Upstream: 0471, 0472, 0474
- Repeated artifact root: .spur/run/0475-… (driver evidence); product durability follows the vault-local design.

### History
