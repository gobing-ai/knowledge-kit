---
schema_version: 1
name: G86 readiness preflight and non-destructive kk desk migrate-itc importer
status: todo
template: feature-impl
created_at: 2026-12-06T18:19:59.905Z
updated_at: "2026-12-06T19:36:03.574Z"
feature_id: G861
priority: P1
tags:
  - kk-desk
  - cutover
  - migration
  - G861
estimate_hours: 6

dependencies: ["0498"]
---

## 0499. G86 readiness preflight and non-destructive kk desk migrate-itc importer

### Background

Implements R1 (G86 readiness preflight gate) and R2 (dry-run-by-default idempotent kk desk migrate-itc importer leaving source directories untouched) for feature G861. Current-tree premises: apps/cli/src/commands/content.ts:342-369 writes `request.json` and copies cover to `4-illustrations/cover.*` under `<works_dir>/kk-article-generate/<slug>/`; apps/cli/src/commands/content-generate-article.ts:566-585 writes schema-validated `4-publish/bundle.json` (`BundleSchema`: `{schemaVersion:1, runId, runDate, contentType, title, parentRunId, runs, variants}`); docs/design/kk-desk-itc-cutover.md §1–§2 defines the readiness gate and slug-keyed migration contract; docs/00_ADR.md:2335-2345 (ADR-069) locks cutover gating behind G86. External upstream prerequisite: G86 tasks 0494–0498 (kk-desk store, CLI, Board, and .spur/run/e2e/G86-desk-e2e.json).

**Refine corrections (2026-12-06):** Verified exact source workspace layout against `apps/cli/src/commands/content.ts:342-369` (`request.json`, `4-illustrations/cover.*`) and `apps/cli/src/commands/content-generate-article.ts:566-585` (`BundleSchema` `4-publish/bundle.json`). Confirmed `migrate-itc` reads both files defensively with fallback when `request.json` or `bundle.json` is absent on partial drafts.

### Requirements

- [ ] R1. Implement a cutover readiness preflight check that verifies G86 tasks 0494–0498 are done and .spur/run/e2e/G86-desk-e2e.json exists with status PASS, failing closed with exit code 1 and an actionable diagnostic when unmet.
- [ ] R2. Implement kk desk migrate-itc [--apply] [--works-dir <path>] [--json] dry-run by default: discover <works_dir>/kk-article-generate/<slug>/ workspaces, map request.json, 3-draft-draft-article.md, 4-illustrations/*, 4-publish/bundle.json, and 4-publish/receipts/*.json into <works_dir>/kk-desk/ (desk.db + articles/<slug>/) keyed by slug.
- [ ] R3. Guarantee idempotency (second --apply skips already-imported slugs with zero duplicate rows) and strict non-destruction (source <works_dir>/kk-article-generate/<slug>/ files remain byte-identical on disk).

### Acceptance Criteria

- [ ] AC1 — Cutover readiness gate refuses retirement until G86 tasks and G86-desk-e2e.json pass
- [ ] AC2 — Dry-run-by-default kk desk migrate-itc imports legacy article workspaces idempotently without modifying source directories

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
