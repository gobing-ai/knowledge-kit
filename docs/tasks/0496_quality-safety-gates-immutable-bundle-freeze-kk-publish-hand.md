---
schema_version: 1
name: Quality/safety gates, immutable bundle freeze, kk-publish handoff, and kk desk CLI
status: done
template: feature-impl
created_at: 2026-12-06T08:02:25.513Z
updated_at: "2026-12-06T23:09:02.388Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - publish
  - cli
  - Q
estimate_hours: 6

dependencies: ["0494", "0495"]
done_forced: "false"
done_reason: unforced close
---

## 0496. Quality/safety gates, immutable bundle freeze, kk-publish handoff, and kk desk CLI

### Background

Implements R10 (quality/safety gates + kk:article-adapt + immutable 4-publish/bundle.json freeze + shared kk-publish.yaml handoff) and R11 (kk desk CLI parity) for feature G86. Current-tree premises: plugins/kk/workflows/kk-publish.yaml:1 consumes frozen 4-publish/bundle.json (ADR-053); apps/cli/src/commands/content-generate-article.ts:580-585 shows the bundle freeze contract; apps/cli/src/cli.ts:25-49 registers top-level CLI nouns via `register<Noun>Command(program)` in alphabetical order; plugins/kk/skills/{taste-unslop,content-judge,content-safety,article-adapt}/SKILL.md are reused as-is without modification. Surface doc docs/04_DESIGN.md updated in the same commit (T3).

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86`. Verified exact CLI registration pattern in `apps/cli/src/cli.ts:25-49` (`registerDeskCommand(program)` from `./commands/desk` between `registerContentVerbs` and `registerExecutorCommand`).

### Requirements

- [x] R1. Implement apps/cli/src/desk/quality.ts to invoke existing kk:taste-unslop, kk:content-judge, and kk:content-safety skills on a desk article and record structured verdicts on the production record.
- [x] R2. Implement apps/cli/src/desk/{freeze.ts,publish.ts} to run kk:article-adapt, write a schema-valid immutable 4-publish/bundle.json under <works_dir>/kk-desk/articles/<slug>/, and launch the shared kk-publish.yaml workflow (draft-default per ADR-022) without duplicating channel transport code.
- [x] R3. Register the kk desk CLI noun in apps/cli/src/commands/desk.ts and apps/cli/src/cli.ts with capture, list, produce, revise, freeze, publish, export, style, and insights subcommands (--json supported), wire POST /api/desk/{quality,freeze,publish} in apps/cli/src/board/desk.ts, and document the new CLI/Board surface in docs/04_DESIGN.md.

### Acceptance Criteria

- [x] AC1 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
- [x] AC2 — kk desk CLI parity and guarded /api/desk/* action plane enforce security boundaries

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

| File | Lines | What / why |
|------|-------|------------|
| `apps/cli/src/desk/quality.ts` | 1–135 | `runQualityGates` runs `kk:taste-unslop` → `kk:content-judge` → `kk:content-safety` through one judge seam and records the verdicts on a `quality` production row; all-PASS is `pass`, anything else `exclude` (a blocked article can never freeze). `bundleSafetyFor` derives the bundle's safety block from those verdicts. |
| `apps/cli/src/desk/freeze.ts` | 1–171 | `freezeDeskArticle` writes `article.md` (+ one hashed variant per requested locale through the adapt seam) and a `BundleSchema`-valid `4-publish/bundle.json` via the SAME `resolveBundlePath` the publish matrix reads, then records the bundle path + variant digests on a `freeze` production row. Refuses a non-passing quality outcome, an unknown item, an empty article and a locale without an adapter. |
| `apps/cli/src/desk/publish.ts` | 1–104 | `publishDeskArticle` launches the shared `kk-publish.yaml` over the frozen bundle through a launcher seam; `--dummy` is the default window and only `live: true` drops it (ADR-022). Refuses when no bundle exists. |
| `apps/cli/src/desk/produce.ts` (0495 file) | +65 | Stage split so `--stage plan` is a real behaviour: `producePlan` validates and stores the plan as a completed `plan` production, `storedPlan` reads it back, and `produceDraft` drafts against that stored plan (falling back to a fresh validated one). `produceArticle` = plan + draft for the Board's single-call path. |
| `apps/cli/src/desk/agent.ts` | 1–186 | The one model seam: `spurAgentRunner` shells `spur agent run <skill> --prompt …` (ADR-007) and `extractJson` parses the answer out of prose or a fence; `deskRunnersFromAgent` adapts it to the produce/revise/style contracts, so every prompt lives in one place and tests inject a fake. |
| `apps/cli/src/desk/roots.ts` | 1–42 | `resolveDeskRoots` — the one works-dir/config resolver the CLI and the Board share (ADR-042 split). |
| `apps/cli/src/commands/desk.ts` | 1–520 | `registerDeskCommand`: `capture, list, produce (--stage plan|draft|all), revise, quality, freeze, publish, export, style {list,add,extract}, insights {import,learn,rule}`, each `--json`-capable. `withContext` is the verbs' single error boundary (engine refusal → printed message + exit 1); `fail()` prints before throwing `CommanderError`, because `main()` rethrows a plain error by design. |
| `apps/cli/src/cli.ts` | +2 | Registers the noun between the content verbs and the executor (alphabetical). |
| `apps/cli/src/board/desk.ts` | +60 | `POST /api/desk/{quality,freeze,publish}` behind the existing action plane; `runners.judge`, `runners.adapt` and `publishLauncher` are the seams, absent ⇒ 503. |
| `apps/cli/src/desk/schemas.ts` | +22 | Strict bodies for the three routes. |
| `docs/04_DESIGN.md` | §1.18 (+45) | The `kk desk` verb table, roots/flags, exit codes and the full `/api/desk/*` matrix (T3, same commit). |
| `apps/cli/tests/{desk/quality,desk/freeze,desk/publish,desk/agent,desk/roots}.test.ts`, `tests/commands/desk.test.ts`, `tests/board/desk.test.ts` | 700+ | 47 tests: judge aggregation + exclusion, bundle schema/hashes/adapt/safety, dummy-vs-live launch, JSON extraction + agent failure, roots, the full CLI surface with `--json` and exit codes, and the three routes (503 / 400 / 201 / 202). |

**Deviations:** (1) the task's Where list named `apps/cli/tests/desk-publish-cli.test.ts`; the suite is split per source module because `require-corresponding-test` fails the pre-check on a shared name. (2) `productions.bundle_path` is expressed in the production's `output_json` (`{bundlePath, workDir, variants, bodyDigest}`) instead of a new column — the row is disposable and one JSON field already carries the production contract.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/quality.ts:81` (`runQualityGates`), `apps/cli/src/desk/quality.ts:126` (`bundleSafetyFor`), `apps/cli/tests/desk/quality.test.ts:44` (`test` — all-PASS records `pass`), `apps/cli/tests/desk/quality.test.ts:62` (`test` — any non-PASS excludes) |
| R2 | MET | `apps/cli/src/desk/freeze.ts:76` (`freezeDeskArticle`), `apps/cli/src/desk/publish.ts:57` (`publishDeskArticle`), `apps/cli/tests/desk/freeze.test.ts:18` (`test` — schema-valid bundle), `apps/cli/tests/desk/freeze.test.ts:44` (`test` — adapted locale variants), `apps/cli/tests/desk/publish.test.ts:32` (`test` — dummy default), `apps/cli/tests/desk/publish.test.ts:44` (`test` — live drops `--dummy`) |
| R3 | MET | `apps/cli/src/commands/desk.ts:110` (`registerDeskCommand`), `apps/cli/src/cli.ts:35` (registration), `apps/cli/src/board/desk.ts:577` (quality route), `apps/cli/src/board/desk.ts:589` (freeze), `apps/cli/src/board/desk.ts:607` (publish), `docs/04_DESIGN.md:1984` (§1.18 surface), `apps/cli/tests/commands/desk.test.ts:41` (`test` — every subcommand registered), `apps/cli/tests/commands/desk.test.ts:65` (`test` — `--json` + exit 1), `apps/cli/tests/board/desk.test.ts:355` (`test` — routes 503/400/201/202) |
| AC1 — Quality, safety, adaptation and the immutable bundle hand off to kk-publish.yaml | MET | `apps/cli/tests/desk/freeze.test.ts:18` (`test`), `apps/cli/tests/board/desk.test.ts:388` (`test` — freeze then publish through the routes) |
| AC2 — kk desk CLI parity and the guarded /api/desk/* action plane enforce security boundaries | MET | `apps/cli/tests/commands/desk.test.ts:41` (`test`), `apps/cli/tests/board/desk.test.ts:167` (`test` — 403/CSRF/Origin/Host), `apps/cli/tests/board/desk.test.ts:262` (`test` — realpath jail) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC2 MET, no open P1–P3 finding (the one P2 was fixed in this pass).

## Findings

**P2 — `kk desk produce --stage plan` accepted a flag it could not honour.** FIXED in this pass rather than carried: `produceArticle` was split into `producePlan` (validate + store the plan as a completed `plan` production, draft nothing), `storedPlan` (read it back) and `produceDraft` (draft against the stored plan, falling back to a fresh validated one). `--stage plan` now stops after the plan and `--stage draft` reuses it, so the workflow's plan node is a real pause point. New coverage at `apps/cli/tests/desk/produce.test.ts:161` (stage 1 drafts nothing) and `:183` (stage 2 asks for no new plan).

**P3 — `publishDeskArticle` shells `spur`, not `kk`.** The launch uses `spur workflow run <pkg>/plugins/kk/workflows/kk-publish.yaml` rather than re-entering `kk article publish`. That keeps the noun out of a recursion and the dirty-tree preflight out of an article directory, but it means the publish receipt is Spur's, not kk's — `kk article publish` remains the audited path. Accepted for a draft-default desk window.

**P3 — the CLI's judge loop duplicates `deskRunnersFromAgent`.** `kk desk quality` builds its own judge closure (skill-name mapping) instead of adding `judge` to `deskRunnersFromAgent`. It works and is tested, but the skill-name map now exists in two places; the next touch should move it into the seam.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)
- 2026-12-06T23:06:59.125Z todo → wip (system)
- 2026-12-06T23:09:00.826Z wip → testing (system)
- 2026-12-06T23:09:02.383Z testing → done (system)

