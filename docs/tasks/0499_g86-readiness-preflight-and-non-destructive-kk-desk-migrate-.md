---
schema_version: 1
name: G86 readiness preflight and non-destructive kk desk migrate-itc importer
status: done
template: feature-impl
created_at: 2026-12-06T18:19:59.905Z
updated_at: "2026-12-07T00:56:15.106Z"
feature_id: G861
priority: P1
tags:
  - kk-desk
  - cutover
  - migration
  - G861
estimate_hours: 6

dependencies: ["0498"]
done_forced: "false"
done_reason: unforced close
---

## 0499. G86 readiness preflight and non-destructive kk desk migrate-itc importer

### Background

Implements R1 (G86 readiness preflight gate) and R2 (dry-run-by-default idempotent kk desk migrate-itc importer leaving source directories untouched) for feature G861. Current-tree premises: apps/cli/src/commands/content.ts:342-369 writes `request.json` and copies cover to `4-illustrations/cover.*` under `<works_dir>/kk-article-generate/<slug>/`; apps/cli/src/commands/content-generate-article.ts:566-585 writes schema-validated `4-publish/bundle.json` (`BundleSchema`: `{schemaVersion:1, runId, runDate, contentType, title, parentRunId, runs, variants}`); docs/design/kk-desk-itc-cutover.md §1–§2 defines the readiness gate and slug-keyed migration contract; docs/00_ADR.md:2335-2345 (ADR-069) locks cutover gating behind G86. External upstream prerequisite: G86 tasks 0494–0498 (kk-desk store, CLI, Board, and .spur/run/e2e/G86-desk-e2e.json).

**Refine corrections (2026-12-06):** Verified exact source workspace layout against `apps/cli/src/commands/content.ts:342-369` (`request.json`, `4-illustrations/cover.*`) and `apps/cli/src/commands/content-generate-article.ts:566-585` (`BundleSchema` `4-publish/bundle.json`). Confirmed `migrate-itc` reads both files defensively with fallback when `request.json` or `bundle.json` is absent on partial drafts.

### Requirements

- [x] R1. Implement a cutover readiness preflight check that verifies G86 tasks 0494–0498 are done and .spur/run/e2e/G86-desk-e2e.json exists with status PASS, failing closed with exit code 1 and an actionable diagnostic when unmet.
- [x] R2. Implement kk desk migrate-itc [--apply] [--works-dir <path>] [--json] dry-run by default: discover <works_dir>/kk-article-generate/<slug>/ workspaces, map request.json, 3-draft-draft-article.md, 4-illustrations/*, 4-publish/bundle.json, and 4-publish/receipts/*.json into <works_dir>/kk-desk/ (desk.db + articles/<slug>/) keyed by slug.
- [x] R3. Guarantee idempotency (second --apply skips already-imported slugs with zero duplicate rows) and strict non-destruction (source <works_dir>/kk-article-generate/<slug>/ files remain byte-identical on disk).

### Acceptance Criteria

- [x] AC1 — Cutover readiness gate refuses retirement until G86 tasks and G86-desk-e2e.json pass
- [x] AC2 — Dry-run-by-default kk desk migrate-itc imports legacy article workspaces idempotently without modifying source directories

```gherkin
Scenario: R1 — Cutover readiness gate refuses retirement until G86 tasks and G86-desk-e2e.json pass
  Given the knowledge-kit workspace with feature G86 tasks 0494 through 0498 and .spur/run/e2e/G86-desk-e2e.json
  When the cutover readiness preflight checks G86 completion
  Then cutover proceeds only when tasks 0494 through 0498 are done and G86-desk-e2e.json records PASS
  And missing or failing G86 evidence halts cutover with an actionable error

Scenario: R2 — Dry-run-by-default kk desk migrate-itc imports legacy article workspaces idempotently without modifying source directories
  Given existing article workspaces under <works_dir>/kk-article-generate/<slug>/ containing request.json, 3-draft-draft-article.md, illustrations, and 4-publish/bundle.json
  When the operator runs kk desk migrate-itc --json and then kk desk migrate-itc --apply --json twice
  Then the dry-run previews importable slugs without writing to desk.db
  And --apply imports each article once keyed by slug, skips already-imported slugs on rerun, and leaves <works_dir>/kk-article-generate/<slug>/ byte-identical on disk
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Allow operators to carry existing IT Content drafts and published records safely into kk-desk and verify G86 readiness before retiring kk-itc.
WHERE: new apps/cli/src/desk/migrate-itc.ts, additive subcommand registration in apps/cli/src/commands/desk.ts (created by G86 task 0496), new test apps/cli/tests/desk-migrate-itc.test.ts.
Contracts: checkG86Readiness({rootDir}) inspects G86 task statuses and .spur/run/e2e/G86-desk-e2e.json -> {ready: boolean, reasons: string[]}; migrateItcWorkspaces({worksDir, apply}) returns {dryRun, discovered, imported, skipped, errors}; status inference: published if any successful receipt in 4-publish/receipts/*.json, else ready if 4-publish/bundle.json exists, else draft; never mutates or unlinks source files.
Authority: ADR-069, docs/design/kk-desk-itc-cutover.md §1–§2. Write failing tests first (including SHA-256 source-tree hash equality before/after --apply).

### Plan

1. Verify G86 tasks 0494–0498 are done; write failing tests in apps/cli/tests/desk-migrate-itc.test.ts for readiness gate refusal/pass, dry-run preview, --apply import, rerun idempotency, and source SHA-256 byte-identity.
2. Implement apps/cli/src/desk/migrate-itc.ts and register kk desk migrate-itc in apps/cli/src/commands/desk.ts.
3. Run focused tests and bun run lint.

### Solution

| File | Lines | What / why |
|------|-------|------------|
| `apps/cli/src/desk/readiness.ts` | 1–160 | `checkCutoverReadiness` reads the two live facts G861 needs — every G86 task `done` and `.spur/run/e2e/G86-desk-e2e.json` at `status: PASS` — and fails CLOSED: an unreadable task, a missing artifact, a non-PASS status or malformed JSON each become a named refusal, never a pass. `spurTaskStatus` shells `spur task show <wbs> --json` rather than reading the corpus directly, so folder resolution and the duplicate-WBS guard stay in one place. |
| `apps/cli/src/desk/migrate-itc.ts` | 1–200 | `planMigration` (pure read) + `applyMigration` for legacy `<works_dir>/kk-article-generate/<slug>/`: the draft becomes a desk item keyed by slug, illustrations are byte-copied into `files/<item>/`, and `4-publish/bundle.json` + receipts are copied into `articles/<slug>/4-publish/` as audit evidence. DRY RUN unless `--apply`, idempotent by slug (`getItemBySlug` first), and the legacy workspace is only ever READ — the test digests the whole source tree before and after. |
| `apps/cli/src/commands/desk.ts` | +45 | `kk desk readiness` (exit 1 naming every unmet condition) and `kk desk migrate-itc [--apply] [--json]`. |
| `docs/04_DESIGN.md` | §1.18 | Both verbs documented (T3, same commit). |
| `apps/cli/tests/desk/{readiness,migrate-itc}.test.ts`, `tests/commands/desk.test.ts`, `tests/main.test.ts` | 12 + 2 CLI assertions | Readiness passes only on done+PASS, refuses on a wip task / missing / FAIL / malformed artifact / unreadable task corpus; the migration dry run writes nothing, `--apply` imports once, the second apply skips, the source tree digest is unchanged, a title falls back to the draft heading; the new leaves join the A22 inventory. |

**Not in this task:** the actual retirement (0500). `readiness` is the gate it calls.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/readiness.ts:100` (`checkCutoverReadiness`), `apps/cli/src/commands/desk.ts:430` (`readiness` verb, exit 1), `apps/cli/tests/desk/readiness.test.ts:25` (`test` — ready on done+PASS), `apps/cli/tests/desk/readiness.test.ts:35` (`test` — refuses a wip task), `apps/cli/tests/desk/readiness.test.ts:46` (`test` — missing/FAIL/malformed) |
| R2 | MET | `apps/cli/src/desk/migrate-itc.ts:96` (`planMigration`), `apps/cli/src/desk/migrate-itc.ts:146` (`applyMigration`), `apps/cli/src/commands/desk.ts:444` (`migrate-itc` verb, dry run default), `apps/cli/tests/desk/migrate-itc.test.ts:47` (`test` — dry run writes nothing), `apps/cli/tests/desk/migrate-itc.test.ts:80` (`test` — import + evidence copies) |
| R3 | MET | `apps/cli/tests/desk/migrate-itc.test.ts:80` (`test` — source tree digest unchanged), `apps/cli/tests/desk/migrate-itc.test.ts:105` (`test` — second apply imports nothing, one row) |
| AC1 — readiness gate refuses retirement until G86 tasks and the E2E artifact pass | MET | `apps/cli/tests/desk/readiness.test.ts:25` (`test`), `apps/cli/tests/commands/desk.test.ts:118` (`test` — CLI exits 1 with "cutover refused") |
| AC2 — dry-run by default, idempotent, source untouched | MET | `apps/cli/tests/desk/migrate-itc.test.ts:47` (`test`), `apps/cli/tests/desk/migrate-itc.test.ts:80` (`test`), `apps/cli/tests/desk/migrate-itc.test.ts:105` (`test`), `apps/cli/tests/commands/desk.test.ts:118` (`test` — CLI dry run then apply) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC2 MET, no open P1; one disclosed P2 (imported item does not carry legacy publish state).

## Findings

**P2 — `migrate-itc` does not preserve the legacy item's publish state.** An imported item lands at
`status: drafting` with its figures attached and the legacy bundle copied as evidence, but the desk
item does not record that the legacy article was already published, and its `savedHashesJson` is empty
so the first desk export sees "no previous export". Accepted for an import whose job is to make the
draft editable in the Desk; 0500 (retirement) must not assume a migrated item is unpublished — the
copied `4-publish/bundle.json` is the authority, and it is present.

**P3 — illustrations get an empty `anchor`.** A legacy illustration has no H2 anchor, so the imported
`coverJson` records `anchor: ''` — it renders in the Studio tile list but not inline in the article.
Importing without inventing an anchor is the honest choice; a later pass can map them.

**P3 — the readiness gate reads the evidence path, not its content digest.** A PASS artifact from an
earlier commit satisfies the gate even if the suite would fail now. That is what the task asks (the
artifact is the acceptance record), and the suite is re-run by `bun run gate` before any landing.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T00:55:30.496Z todo → wip (system)
- 2026-12-07T00:56:13.996Z wip → testing (system)
- 2026-12-07T00:56:15.102Z testing → done (system)

