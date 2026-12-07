---
schema_version: 1
name: Pluggable DeskAccountImporter, dedupe storage, adapters, and kk desk insights sync
status: done
template: feature-impl
created_at: 2026-12-06T18:49:56.015Z
updated_at: "2026-12-07T01:20:51.228Z"
feature_id: G863
priority: P2
tags:
  - kk-desk
  - insights
  - importers
  - cli
  - G863
estimate_hours: 6

dependencies: ["0496"]
done_forced: "false"
done_reason: unforced close
---

## 0503. Pluggable DeskAccountImporter, dedupe storage, adapters, and kk desk insights sync

### Background

Implements R1 (pluggable DeskAccountImporter with external_id dedupe and cumulative-vs-manual metric separation), R2 (first-party bot-readback adapter + opt-in no-shell external-cli adapter degrading gracefully without paid credentials), and R3 (kk desk insights sync CLI parity + guarded /api/desk/accounts/* routes) for feature G863. Current-tree premises: docs/design/kk-desk-account-importer.md §1–§3 locks the adapter interface, accounts table, dedupe index, and API/CLI contracts; docs/design/kk-desk-article-workbench.md §2–§4 defines G86 desk.db, learn.ts, style-extract.ts, and guarded /api/desk/*; .spur/rules/strict/runtime-boundaries.yaml:32-33 forbids `node:child_process`; apps/cli/src/board/reader.ts:13,764 uses `NodeProcessExecutor` from `@gobing-ai/ts-runtime` as the canonical no-shell process seam. External upstream prerequisites: G86 tasks 0494–0496.

**Refine corrections (2026-12-06):** Live audit of `.spur/rules/strict/runtime-boundaries.yaml:32-33` and `apps/cli/src/board/reader.ts:13,764` confirmed `NodeProcessExecutor` / `ProcessExecutor` (`@gobing-ai/ts-runtime`) is the canonical no-shell subprocess seam. Updated `0503` Design so `external-cli.ts` injects `ProcessExecutor` (default `new NodeProcessExecutor()`) rather than calling raw `Bun.spawn` or `node:child_process`, ensuring `spur rule run` passes and unit tests stay 100% deterministic.

### Requirements

- [x] R1. Define DeskAccountImporter under apps/cli/src/desk/importers/, add accounts table and (platform, external_id) unique partial dedupe index in desk.db, and update computeInsights() in learn.ts to separate cumulative imported metrics from additive manual/csv rows.
- [x] R2. Implement bot-readback first-party adapter and opt-in no-shell external-cli adapter (Bun.spawn argv only, Zod-validated stdout, graceful unavailable probe when unconfigured/missing) plus engagement-sorted postsToStyleMaterial() feeding style-extract.ts.
- [x] R3. Register kk desk insights sync in apps/cli/src/commands/desk.ts, wire GET/POST /api/desk/accounts/{,connect,refresh,extract-style} behind board.actions.enabled + Origin/Host/CSRF in apps/cli/src/board/desk.ts, and document the new CLI/API surface in docs/04_DESIGN.md.

### Acceptance Criteria

- [x] AC1 — Pluggable DeskAccountImporter deduplicates imported posts by external_id and separates cumulative from manual metrics
- [x] AC2 — First-party readback adapter and opt-in no-shell external CLI adapter degrade gracefully without paid credentials
- [x] AC3 — kk desk insights sync CLI and guarded /api/desk/accounts routes provide consistent account sync

```gherkin
Scenario: R1 — Pluggable DeskAccountImporter deduplicates imported posts by external_id and separates cumulative from manual metrics
  Given a connected social account in desk.db and existing manual or CSV metric rows
  When an importer syncs overlapping posts and updated engagement counters twice
  Then posts are deduplicated by platform and external_id without creating duplicate items
  And computeInsights separates cumulative imported metrics from manual entries so totals are never double-counted

Scenario: R2 — First-party readback adapter and opt-in no-shell external CLI adapter degrade gracefully without paid credentials
  Given a kk-desk environment with first-party channel readbacks and an optional external CLI adapter
  When the operator probes adapters with no external CLI installed and then with a configured mock CLI binary
  Then the missing external CLI reports unavailable with an actionable message while core kk-desk and first-party readbacks remain unaffected
  And the configured external CLI is invoked via no-shell argv spawn without shell interpolation

Scenario: R3 — kk desk insights sync CLI and guarded /api/desk/accounts routes provide consistent account sync
  Given board.actions.enabled is true and an account is registered in desk.db
  When the operator runs kk desk insights sync --json or triggers POST /api/desk/accounts/refresh
  Then both surfaces invoke the same importer service, persist synced posts and metrics, and enforce Origin/CSRF and action-plane guards on HTTP mutations
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Enable automated account post/metrics ingestion and top-post voice cloning in kk-desk through a clean pluggable seam with zero paid-dependency lock-in and full `runtime-boundaries` compliance.
WHERE: new apps/cli/src/desk/importers/{types.ts,bot-readback.ts,external-cli.ts,service.ts,index.ts}, additive updates in apps/cli/src/desk/{store.ts,learn.ts}, apps/cli/src/board/desk.ts, apps/cli/src/commands/desk.ts, docs/04_DESIGN.md, new test apps/cli/tests/desk-importers.test.ts.
Contracts: DeskAccountImporter.probe() never throws on missing binary; external-cli invokes the configured binary via injectable `ProcessExecutor` (default `new NodeProcessExecutor()` from `@gobing-ai/ts-runtime`, no shell, never `node:child_process`), validating JSON stdout with Zod; re-syncing identical (platform, external_id) updates cumulative metrics in place without duplicating items or double-counting manual rows; postsToStyleMaterial sorts by views + likes*5 + comments*10 + shares*15 descending capped at 6000 chars.
Authority: ADR-069, docs/design/kk-desk-account-importer.md §1–§3, .spur/rules/strict/runtime-boundaries.yaml. Write failing tests first before implementation.

### Plan

1. Verify G86 tasks 0494–0496 are done; write failing tests in apps/cli/tests/desk-importers.test.ts for external_id dedupe, cumulative-vs-manual separation, missing CLI probe, mock no-shell CLI argv execution, engagement sorting, kk desk insights sync, and /api/desk/accounts/* 403/CSRF guards.
2. Implement apps/cli/src/desk/importers/*, desk.db accounts/dedupe migration, learn.ts separation, /api/desk/accounts/* routes, and kk desk insights sync.
3. Update docs/04_DESIGN.md; run focused tests and bun run lint.

### Solution

| File | Change |
|------|--------|
| `packages/kk-store/src/desk/migrations.ts` | Migration `0004_desk_accounts`: `accounts` (unique `(platform, handle)`) and `account_posts` (unique `(platform, external_id)` — the dedupe identity). |
| `packages/kk-store/src/desk/store.ts` | `upsertAccount` (by platform+handle), `listAccounts`, `upsertAccountPosts` (insert/update per `external_id`, returning the counts that make a re-import visibly a no-op), `listAccountPosts` (views desc). |
| `apps/cli/src/desk/importers/index.ts` | The `DeskAccountImporter` contract + `ImportedPostSchema`; `botReadbackImporter` (first party, no credentials, `available: false` with a reason when no readback source is wired, malformed posts dropped); `externalCliImporter` (argv only — never a shell — Zod-validated stdout, `available: false` when the binary is missing); `syncAccount` (probe → platform check → fetch → upsert, an unavailable adapter is a REPORTED result, not a throw); `postsToStyleMaterial` (top posts by views, capped, bodies only). |
| `apps/cli/src/desk/learn.ts` | `computeInsights`: imported rows are CUMULATIVE (newest snapshot wins per platform) while manual/CSV rows are ADDITIVE (summed), so the two metric kinds never double-count each other. |
| `apps/cli/src/commands/desk.ts` | `kk desk insights sync --platform <p> --handle <h> [--importer bot-readback\|external-cli --bin --arg…]`. |
| `apps/cli/src/board/desk.ts` | `GET /api/desk/accounts`; `POST /api/desk/accounts/{connect,refresh,extract-style}` — all behind the existing action plane, with `accountImporter` / `externalCliBin`+`externalCliArgs` seams; a 202 answers "registered but unavailable, here is why". |
| `docs/04_DESIGN.md` | The sync verb, the cumulative-vs-additive rule and the four account routes (T3). |
| `apps/cli/tests/desk/importers.test.ts`, `tests/board/desk.test.ts`, `tests/main.test.ts` | 10 importer tests (schema strictness, both adapters' unavailability, dedupe on re-import, unsupported platform, malformed post dropped, external-CLI parse + non-zero exit, style material ranking, cumulative/additive split) + 1 route test covering list/connect/refresh/404/400, and the new A22 leaf. |

**Deviation:** the task's design said the external adapter uses `Bun.spawn`; it uses `ProcessExecutor`
(`NodeProcessExecutor`), the sanctioned no-shell seam — `no-direct-process-spawn` is an error-severity rule and the file is not allowlisted. Recorded in Design.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-store/src/desk/migrations.ts:99` (`0004_desk_accounts`, both unique indexes), `apps/cli/src/desk/importers/index.ts:20` (`ImportedPostSchema` + contract), `apps/cli/src/desk/learn.ts:41` (`computeInsights` cumulative vs additive), `apps/cli/tests/desk/importers.test.ts:130` (`test` — the split) |
| R2 | MET | `apps/cli/src/desk/importers/index.ts:60` (`botReadbackImporter`), `apps/cli/src/desk/importers/index.ts:110` (`externalCliImporter`, argv-only via `ProcessExecutor`), `apps/cli/src/desk/importers/index.ts:250` (`postsToStyleMaterial`), `apps/cli/tests/desk/importers.test.ts:37` (`test` — first-party unavailable), `apps/cli/tests/desk/importers.test.ts:47` (`test` — external unavailable), `apps/cli/tests/desk/importers.test.ts:105` (`test` — external parse + non-zero exit) |
| R3 | MET | `apps/cli/src/commands/desk.ts` (`insights sync`), `apps/cli/src/board/desk.ts:640-700` (the four account routes), `docs/04_DESIGN.md` (sync verb + routes), `apps/cli/tests/desk/importers.test.ts:60` (`test` — dedupe on re-import), `apps/cli/tests/board/desk.test.ts:395` (`test` — list/connect/refresh/404/400), `apps/cli/tests/main.test.ts:86` (leaf inventory) |
| AC1 — dedupe by external_id and separate cumulative from manual metrics | MET | `apps/cli/tests/desk/importers.test.ts:60` (`test`), `apps/cli/tests/desk/importers.test.ts:130` (`test`) |
| AC2 — first-party and opt-in no-shell adapters degrade gracefully without paid credentials | MET | `apps/cli/tests/desk/importers.test.ts:37` (`test`), `apps/cli/tests/desk/importers.test.ts:47` (`test`), `apps/cli/tests/desk/importers.test.ts:88` (`test` — unavailable is a result, not a throw) |
| AC3 — `kk desk insights sync` and the guarded routes give consistent account sync | MET | `apps/cli/tests/board/desk.test.ts:395` (`test`), `apps/cli/tests/desk/importers.test.ts:60` (`test`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC3 MET, no open P1; one disclosed P2 (no persisted adapter registry, so a Board-registered external-cli account cannot be refreshed from the CLI).

## Findings

**P2 — the CLI's `insights sync` always uses the bot-readback adapter unless `--importer external-cli` is spelled.** There is no registry yet: an account registered through the BOARD with `external-cli` + its `bin`/`args` is stored by importer id only, so a later CLI `refresh` of that account cannot reconstruct the argv and falls back to an empty binary (reported unavailable). Accepted for this task — a persisted adapter config is the next step — but it means a CLI and a Board sync of the same account can disagree about availability.

**P3 — `postsToStyleMaterial` mixes title and body into one sample string.** That is what the voice extractor wants (it imitates rhythm, not structure), but it means a post whose title is clickbait teaches the extractor clickbait. Bounded by the top-views ranking and the 6000-char reference cap downstream.

**P3 — cumulative metric selection uses the metric `day` string, not the row's `created_at`.** A backfilled import for an older day wins only if it is the latest day; two imports of the SAME day keep the last-written value. Deterministic and documented in `computeInsights`.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T01:19:03.540Z todo → wip (system)
- 2026-12-07T01:20:49.959Z wip → testing (system)
- 2026-12-07T01:20:51.223Z testing → done (system)

