---
schema_version: 1
name: Quality/safety gates, immutable bundle freeze, kk-publish handoff, and kk desk CLI
status: todo
template: feature-impl
created_at: 2026-12-06T08:02:25.513Z
updated_at: "2026-12-06T19:32:47.950Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - publish
  - cli
  - Q
estimate_hours: 6

dependencies: ["0494", "0495"]
---

## 0496. Quality/safety gates, immutable bundle freeze, kk-publish handoff, and kk desk CLI

### Background

Implements R10 (quality/safety gates + kk:article-adapt + immutable 4-publish/bundle.json freeze + shared kk-publish.yaml handoff) and R11 (kk desk CLI parity) for feature G86. Current-tree premises: plugins/kk/workflows/kk-publish.yaml:1 consumes frozen 4-publish/bundle.json (ADR-053); apps/cli/src/commands/content-generate-article.ts:580-585 shows the bundle freeze contract; apps/cli/src/cli.ts:25-49 registers top-level CLI nouns via `register<Noun>Command(program)` in alphabetical order; plugins/kk/skills/{taste-unslop,content-judge,content-safety,article-adapt}/SKILL.md are reused as-is without modification. Surface doc docs/04_DESIGN.md updated in the same commit (T3).

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86`. Verified exact CLI registration pattern in `apps/cli/src/cli.ts:25-49` (`registerDeskCommand(program)` from `./commands/desk` between `registerContentVerbs` and `registerExecutorCommand`).

### Requirements

- [ ] R1. Implement apps/cli/src/desk/quality.ts to invoke existing kk:taste-unslop, kk:content-judge, and kk:content-safety skills on a desk article and record structured verdicts on the production record.
- [ ] R2. Implement apps/cli/src/desk/{freeze.ts,publish.ts} to run kk:article-adapt, write a schema-valid immutable 4-publish/bundle.json under <works_dir>/kk-desk/articles/<slug>/, and launch the shared kk-publish.yaml workflow (draft-default per ADR-022) without duplicating channel transport code.
- [ ] R3. Register the kk desk CLI noun in apps/cli/src/commands/desk.ts and apps/cli/src/cli.ts with capture, list, produce, revise, freeze, publish, export, style, and insights subcommands (--json supported), wire POST /api/desk/{quality,freeze,publish} in apps/cli/src/board/desk.ts, and document the new CLI/Board surface in docs/04_DESIGN.md.

### Acceptance Criteria

- [ ] AC1 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
- [ ] AC2 — kk desk CLI parity and guarded /api/desk/* action plane enforce security boundaries

```gherkin
Scenario: R10 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
  Given a ready article in kk-desk configured with target publish channels
  When the operator runs quality and safety checks (taste-unslop, content-judge, content-safety) and freezes the article for publishing
  Then kk-desk executes kk:article-adapt and writes a schema-valid immutable 4-publish/bundle.json under <works_dir>/kk-desk/articles/<slug>/
  And invoking publish launches the shared kk-publish.yaml workflow over that bundle without duplicating channel transport code

Scenario: R11 — kk desk CLI parity and guarded /api/desk/* action plane enforce security boundaries
  Given board.actions.enabled is true and the operator uses either the kk desk CLI or the Board UI
  When the operator runs kk desk capture, list, produce, revise, freeze, publish, export, style, and insights or triggers the equivalent /api/desk/* POST routes
  Then CLI and Board produce consistent state transitions and exit codes
  And /api/desk/* enforces Origin/Host/CSRF validation on mutations and realpath-jailed serving on media files
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Connect kk-desk directly to knowledge-kit's existing quality/safety skills and shared kk-publish.yaml publishing engine, and expose full CLI parity so headless and agent workflows match the Board UI.
WHERE: new apps/cli/src/desk/{quality.ts,freeze.ts,publish.ts}, new apps/cli/src/commands/desk.ts, additive registration in apps/cli/src/cli.ts and apps/cli/src/board/desk.ts, surface docs in docs/04_DESIGN.md, new test apps/cli/tests/desk-publish-cli.test.ts.
Contracts: freezeDeskArticle(slug, {preset}) materializes ContentSchema JSON, runs kk:article-adapt for adapt:true variants, computes SHA-256 digests, writes 4-publish/bundle.json, and updates productions.bundle_path; publishDeskArticle(slug, {preset, channels, dummy}) delegates to launchWorkflow / kk-publish.yaml over <works_dir>/kk-desk/articles/<slug>/ with draft-default enforcement; CLI commands return nonzero exit codes on validation/guard errors and emit machine-readable JSON under --json.
Authority: ADR-022, ADR-053, ADR-069, docs/design/kk-desk-article-workbench.md §4, §6. Write failing tests before implementation.

### Plan

1. Write failing tests in apps/cli/tests/desk-publish-cli.test.ts verifying quality verdict storage, immutable 4-publish/bundle.json schema & SHA-256 hashes, kk-publish.yaml dummy handoff, and kk desk CLI subcommands (--json & error exit codes).
2. Implement apps/cli/src/desk/{quality.ts,freeze.ts,publish.ts} and wire POST /api/desk/{quality,freeze,publish} in apps/cli/src/board/desk.ts.
3. Implement apps/cli/src/commands/desk.ts and register it in apps/cli/src/cli.ts.
4. Update docs/04_DESIGN.md with kk desk CLI and /api/desk/* surface; run focused tests, bun run build, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)

