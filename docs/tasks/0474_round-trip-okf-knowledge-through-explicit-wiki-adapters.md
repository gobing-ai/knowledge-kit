---
schema_version: 1
name: Round trip OKF knowledge through explicit wiki adapters
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.607Z
updated_at: "2026-12-01T16:34:53.633Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

dependencies: ["0470", "0471", "0472", "0473"]
---

## 0474. Round trip OKF knowledge through explicit wiki adapters

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R5 — OKF bundles round trip without discarding knowledge.

Current-tree premises: packages/kk-wiki/src/page.ts:15; packages/kk-wiki/src/publish.ts:1; apps/cli/src/commands/wiki.ts:127. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges.

**Refine corrections (2026-11-30):**
- Premise `apps/cli/src/commands/wiki.ts:127` → verified line 127 is `}` closing `contextAction`; `registerWikiCommand` starts at `apps/cli/src/commands/wiki.ts:130` → updated Design anchor.
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470`, `0471`, `0472`, `0473` → bound `dependencies: [0470, 0471, 0472, 0473]` via `spur task deps`.

### Requirements

- [ ] R1. Read valid OKF without requiring legacy updated_at and retain unknown types, nested fields, reserved documents and dangling references.
- [ ] R2. Preserve structured source IDs/claim footnotes, generation, revision-bound verification, lifecycle and inert computation metadata through semantic round-trip fixtures.
- [ ] R3. Expose compatibility diagnostics and planned import/export CLI surfaces without executing imported resources or inventing verification.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — OKF bundles round trip without discarding knowledge

```gherkin
Scenario: AC1 — OKF bundles round trip without discarding knowledge (req: R1; R2; R3)
Given a legacy KK vault and an external OKF bundle with structured sources, trust, lifecycle and unknown fields or types
    When the operator explicitly imports and exports the bundle
    Then preserved documents retain metadata and claim attribution through the documented compatibility mapping
    And unknown types and dangling links remain consumable with diagnostics rather than destructive rejection
    And no verification event is invented and no embedded computation or instruction is executed
```

Verification: use the task-owned E2E fixture and retain okf-compatibility.json and input/export semantic comparison; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:57.162Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470, 0471, 0472, 0473 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Add explicit, non-destructive OKF v0.2 interoperability adapters (`packages/kk-wiki/src/okf.ts`) and planned CLI verbs (`kk wiki import-okf <bundle> --json`, `kk wiki export-okf --target <dir> --json`) over the shared document model from `0470`–`0473`. Legacy KK vaults continue working without forced migration; external OKF bundles round-trip structured sources, keyed claim footnotes, generation/verification/lifecycle metadata, unknown external `type`s, reserved documents, and inert computation descriptors with a compatibility report.

**Frozen names & contracts:**
- Planned CLI verbs (`docs/design/kk-wiki-workspace.md` §6, registered in `apps/cli/src/commands/wiki.ts:130`):
  - `kk wiki import-okf <bundle> [--apply] [--json]` — validates and stages an external OKF bundle with a compatibility report (`preserved`, `translated`, `unsupported`, `warnings`); canonical mutation goes through the `0471` guarded apply seam (never overwrites `user_edited` silently).
  - `kk wiki export-okf --target <dir> [--json]` — non-destructive external OKF projection with standard Markdown links, structured sources, and reserved-document conventions.
- Shared adapter module: `packages/kk-wiki/src/okf.ts` exporting `importOkfBundle`, `exportOkfBundle`, `OkfCompatibilityReport`, and `SourceRef` (`{ id: string; resource: string; snapshotId?: string; locator?: string }`).
- Document rules: valid OKF docs need NOT carry KK's legacy `updated_at` (never fabricate a meaningful content date); unknown external `type` values are preserved verbatim instead of coerced into `concept|entity|source|index`; dangling links emit diagnostics without rejecting the bundle.

**Algorithm / precedence:**
1. Import: parse bundle via `0470` YAML parser; classify reserved docs (`index`, `map`, `log`); retain unknown `type`, nested extension fields, structured `sources`, keyed footnotes, `generated`/`verified` (bound to revision hash), lifecycle/freshness, and inert computation descriptors; record dangling links as warnings; stage planned writes for `0471` guarded apply.
2. Export: project vault pages + reserved docs into `--target <dir>` (never mutating source vault), emitting standard Markdown links (via `0473` resolver), structured sources, and preserved OKF metadata.
3. Trust & safety invariants: never synthesize a human verification event from parser/lint success; never execute embedded scripts, shell commands, or computation descriptors (I5 scope).

**Anti-patterns (do NOT implement):**
- Do not add a runtime dependency on the external OKF repository; treat the inspected spec as a reference only.
- Do not force-migrate existing KK vaults or coerce unknown OKF `type` values into KK's 4-value enum.
- Do not invent `updated_at` or `verified` timestamps during import/export.
- Do not execute any imported computation/instruction block.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/okf.ts` (new), `packages/kk-wiki/src/{page,publish,index}.ts`; `apps/cli/src/wiki/okf.ts` (new), `apps/cli/src/commands/wiki.ts`; `plugins/kk/skills/wiki-authoring/` (references update if needed).
- Tests: `packages/kk-wiki/tests/okf.test.ts` (new), `apps/cli/tests/wiki/okf.test.ts` (new), `apps/cli/tests/commands/wiki.test.ts` (round-trip E2E with unknown types, dangling refs, inert computation, and legacy KK vault).
- Docs: `docs/04_DESIGN.md` (`import-okf` / `export-okf` surface and compatibility report schema).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §§3, 6. Upstream: `0470` (YAML extensions + `DocumentKind`), `0471` (guarded apply), `0472` (structured source retention), `0473` (bilingual Markdown link resolution). Downstream consumers: `0475` (journal `SourceRef` contract), `0476` (proposal provenance & verification state), `0477` (Board reader displays OKF freshness/trust/source locators).

**Execution budget:** 6h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `okf-compatibility.json` and input/export semantic comparison in `.spur/run/0474-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/page.ts:15` (`PageFrontmatterSchema`), `packages/kk-wiki/src/publish.ts:1` (`publishVault`), `apps/cli/src/commands/wiki.ts:130` (`registerWikiCommand`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing round-trip E2E tests first (R1, R2, R3):** Author temporary-vault fixtures in `packages/kk-wiki/tests/okf.test.ts` and `apps/cli/tests/wiki/okf.test.ts` with a legacy KK vault + external OKF bundle containing missing `updated_at`, unknown `type`, nested fields, structured sources + keyed footnotes, revision-bound verification, dangling links, and an inert computation block; assert semantic round-trip, zero invented verification, and zero execution.
2. **OKF import/export library adapter (R1, R2):** Implement `packages/kk-wiki/src/okf.ts` (`importOkfBundle`, `exportOkfBundle`, `OkfCompatibilityReport`, `SourceRef`) over `0470`/`0473` document and link primitives, staging imports through `0471` guarded apply.
3. **CLI verbs & diagnostics (R3):** Implement `apps/cli/src/wiki/okf.ts` and register `kk wiki import-okf` and `kk wiki export-okf` in `apps/cli/src/commands/wiki.ts:130`, returning typed compatibility reports and nonzero actionable failures.
4. **Verification & evidence:** Save `okf-compatibility.json` and import/export semantic diff in `.spur/run/0474-*`; update `docs/04_DESIGN.md`; run `bun test packages/kk-wiki apps/cli/tests/wiki apps/cli/tests/commands/wiki.test.ts`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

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
- Verified current tree: packages/kk-wiki/src/page.ts:15; packages/kk-wiki/src/publish.ts:1; apps/cli/src/commands/wiki.ts:127
- Upstream: 0470, 0471, 0472, 0473
- Repeated artifact root: .spur/run/0474-… (driver evidence); product durability follows the vault-local design.

### History
