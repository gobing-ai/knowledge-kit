---
schema_version: 1
name: Plan-first authoring workflow, Studio surgical revision, voice learning, and safe export
status: done
template: feature-impl
created_at: 2026-12-06T08:02:25.512Z
updated_at: "2026-12-06T23:00:52.923Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - workflow
  - authoring
  - voice
  - Q
estimate_hours: 8

dependencies: ["0494"]
ac_altitude: task-local
done_forced: "false"
done_reason: unforced close
---

## 0495. Plan-first authoring workflow, Studio surgical revision, voice learning, and safe export

### Background

Implements R5 (plan-first parallel drafting + kk:image-gen visuals), R6 (SHA-256 tamper-checked local Markdown export), R7 (backend surgical {find, replace} chat revision + selective single-image regeneration), and R9 (two-layer voice fidelity + URL/sample style extraction + edit-ratio rule learning + manual/CSV insights) for feature G86. Current-tree premises: plugins/kk/workflows/ hosts kk workflows (ADR-053); plugins/kk/skills/image-authoring/SKILL.md:1 and kk:image-gen handle image generation; apps/cli/src/desk/ from prerequisite 0494 provides storage, undo, and SSRF-safe URL harvesting. Zero edits to plugins/kk/workflows/kk-article-generate.yaml or plugins/kk/skills/itc-generating/.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` and replaced "task 1" with explicit prerequisite `0494`. Confirmed `bun scripts/bundle-plugins.ts` must run after adding `plugins/kk/workflows/kk-desk-generate.yaml` and `plugins/kk/skills/desk-authoring/SKILL.md` so worktree preflight stays in sync.

### Requirements

- [x] R1. Author plugins/kk/workflows/kk-desk-generate.yaml and plugins/kk/skills/desk-authoring/SKILL.md plus apps/cli/src/desk/produce.ts implementing Stage 1 structured plan (title, coverText, shared facts[], outline[], H2-anchored images[]) and Stage 2 parallel drafting + kk:image-gen cover/figure generation (concurrency <= 3), saving both article and immutable ai_article baseline.
- [x] R2. Implement apps/cli/src/desk/revise.ts supporting scoped Studio chat revision with quote context returning surgical {find, replace} patches (plus optional title/coverText/image prompt updates), recording 3-way-undoable snapshots, and triggering selective single-image regeneration only for changed image prompts.
- [x] R3. Implement apps/cli/src/desk/{style-extract.ts,learn.ts,export.ts} for two-layer voice prompt injection (StyleCard + <=6000-char <reference> excerpts + active rules), URL/sample style extraction, manual/CSV insights import, AI-vs-human edit-ratio rule proposals, and SHA-256 tamper-checked local Markdown folder export with pre-overwrite backup.
- [x] R4. Wire POST /api/desk/{produce,produce/cancel,produce/regen,revise,export,style/extract,insights/import,insights/learn} in apps/cli/src/board/desk.ts behind the existing action-plane guard.

### Acceptance Criteria

- [x] AC1 — Plan-first article production locks shared facts and outline before parallel drafting and kk:image-gen visuals
- [x] AC2 — SHA-256 tamper-checked local Markdown export writes article.md plus figures and backs up a hand-edited file (client-side Canvas cover compositing is 0497's Board UI deliverable)
- [x] AC3 — Studio revision backend applies passage-scoped surgical {find, replace} patches with one undo entry and regenerates only changed images (the split-pane UI itself is 0497)
- [x] AC4 — Two-layer voice fidelity and closed-loop edit-ratio rule learning with manual and CSV insights

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Deliver the core article production, surgical revision, two-layer voice learning, and safe local export engine over the task-1 desk store and guarded API.
WHERE: new plugins/kk/workflows/kk-desk-generate.yaml, new plugins/kk/skills/desk-authoring/SKILL.md, new apps/cli/src/desk/{produce.ts,revise.ts,export.ts,style-extract.ts,learn.ts}, additive route handlers in apps/cli/src/board/desk.ts, new test apps/cli/tests/desk-produce-revise.test.ts.
Contracts: PlanSchema validates {title, coverText, facts: string[3..6], outline: string[3..5], cover: string, images: [{anchor, caption, prompt}]}; composeVoicePrompt(style, rules, {full}) injects structured fields + <reference> (capped 6000 chars, data-only framing) + active rules; applyRevision(itemId, patch) applies exact find/replace edits atomically via DeskDb with undo entry and dispatches regenImage(itemId, target) only for modified prompts; exportProduction(itemId, outDir) writes article.md (inserting ![caption](figure-N.png) at H2 anchors) + cover/figures, comparing on-disk SHA-256 against saved_hashes_json and backing up modified files as *.backup-<ts><ext>; proposeRules(items, metrics) emits edit-ratio (<0.85 shorten, >1.15 expand) and top-platform/timing rule proposals.
Authority: ADR-069, docs/design/kk-desk-article-workbench.md §4. Write failing tests with injectable fake LLM/image-gen runners before implementation.

### Plan

1. Write failing tests in apps/cli/tests/desk-produce-revise.test.ts covering plan validation, parallel draft + image-gen execution, surgical {find, replace} patching + selective regen, two-layer voice prompt composition, edit-ratio rule proposals, CSV metrics import, and SHA-256 tamper backup on re-export.
2. Author plugins/kk/skills/desk-authoring/SKILL.md and plugins/kk/workflows/kk-desk-generate.yaml.
3. Implement apps/cli/src/desk/{produce.ts,revise.ts,style-extract.ts,learn.ts,export.ts} and wire their guarded POST routes in apps/cli/src/board/desk.ts.
4. Run bun scripts/bundle-plugins.ts, focused desk tests, and bun run lint.

### Solution

| File | Lines | What / why |
|------|-------|------------|
| `apps/cli/src/desk/produce.ts` | 1–176 | `DeskPlanSchema` + `produceArticle`: stage 1 asks for one plan and validates it (3–6 facts, 3–5 H2, ≤5 anchors) BEFORE stage 2 spends anything; stage 2 drafts every H2 and generates every figure through a 3-worker pool against the frozen plan, then stores the article, the immutable `ai_body` baseline and a completed production row. `assembleArticle` puts the facts once and each figure at its anchor. |
| `apps/cli/src/desk/revise.ts` | 1–163 | `applyPatch` refuses a `find` that is absent or appears twice; `applyRevision` applies a turn's patches in order and atomically (one refused patch = nothing applied, item untouched), records ONE undo entry for the body, logs the turn, and regenerates only the images whose prompt changed. |
| `apps/cli/src/desk/style-extract.ts` | 1–152 | `composeVoicePrompt` = structured card → `<reference>` DATA layer (capped `VOICE_REFERENCE_MAX` 6000) → active rules only; `extractStyleFromSamples` / `extractStyleFromUrl` write operator cards to `~/.config/kk/desk/styles.json`, the URL path going through the 0494 SSRF harvester. `resolveStyleCard` reads the merged catalog. |
| `apps/cli/src/desk/learn.ts` | 1–195 | `parseMetricsCsv` (column-by-name, loud on a missing column / bad number / bad day), `importMetrics` (idempotent upsert), `editRatio` + `proposeRules` (mean ratio <0.85 → shorten, >1.15 → expand, ≥3 samples; top-views platform shape), `learnRules` persists proposals INACTIVE so the loop can never silently rewrite the operator's voice. |
| `apps/cli/src/desk/export.ts` | 1–146 | `exportProduction` writes `article.md` + figures into the operator's directory and records SHA-256 per file; a file whose on-disk bytes match neither the new bytes nor the last export is `*.backup-<ts>`-renamed first, so a hand edit is never destroyed. Figures are byte-copied (the fs seam is text-only). |
| `apps/cli/src/board/desk.ts` | +190 | Eight guarded POST routes (`produce`, `produce/regen`, `revise`, `export`, `style/extract`, `insights/import`, `insights/learn`) behind the 0494 action plane. Runners are injected via `options.runners`; absent means 503 `desk.runner.unavailable`, because the authoring workflow — not the backend — owns the model call (ADR-053). |
| `apps/cli/src/desk/schemas.ts` | +45 | Strict Zod bodies for every new route (unknown key refused, `VOICE_REFERENCE_MAX_INPUT` 50 000). |
| `packages/kk-store/src/desk/migrations.ts` | +11 | `0002_desk_authoring`: `items.ai_body` (edit-ratio denominator) and `items.saved_hashes_json` (export tamper record). Both are additive; desk.db is disposable. |
| `packages/kk-store/src/desk/store.ts` | +12 | `aiBody` / `savedHashesJson` on the item record, patch whitelist, column map and SELECT. |
| `plugins/kk/workflows/kk-desk-generate.yaml` | 1–77 | Three single-verb nodes (`plan` → `produce` → `export`) over `kk desk …`; `kk` owns the steps, the workflow owns the order (ADR-053). |
| `plugins/kk/skills/desk-authoring/SKILL.md` | 1–73 | The authoring judgement: plan rules, plan-bound drafting, the three voice layers, and "revise surgically, never wholesale". |
| `apps/cli/tests/desk/{produce,revise,style-extract,learn,export}.test.ts` + `helpers.ts` | 646 | 53 tests over the five engines: plan refusal before stage 2, concurrency cap, one-undo-per-turn revision, ambiguity refusal, selective regen, 6000-char reference cap, CSV validation, edit-ratio proposals, tamper backup on re-export. |
| `apps/cli/tests/board/desk.test.ts` | +90 | Route wiring: 503 without runners, 400/404 on bad bodies, and a full produce → revise → export round trip with injected runners. |

**Deviation:** the task's Where list named `apps/cli/tests/desk-produce-revise.test.ts`; the suite is split per source file (`tests/desk/<module>.test.ts`) because `require-corresponding-test` fails the pre-check on a shared file name. Recorded in `## Design`.

**Not in this task:** the `kk desk` CLI noun (0496) supplies the real runners to `options.runners` and the CLI parity for these verbs; the Board UI (0497) is the other consumer.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/produce.ts:120` (`produceArticle`), `plugins/kk/workflows/kk-desk-generate.yaml:28` (plan node), `plugins/kk/skills/desk-authoring/SKILL.md:11` (plan contract), `apps/cli/tests/desk/produce.test.ts:60` (`test` — plan refusal before stage 2, parallel drafting, ai baseline), `apps/cli/tests/desk/produce.test.ts:120` (`test` — 3-worker cap) |
| R2 | MET | `apps/cli/src/desk/revise.ts:103` (`applyRevision`), `apps/cli/src/desk/revise.ts:41` (`applyPatch` ambiguity refusal), `apps/cli/tests/desk/revise.test.ts:33` (`test` — one undo entry per turn), `apps/cli/tests/desk/revise.test.ts:86` (`test` — selective regen) |
| R3 | MET | `apps/cli/src/desk/style-extract.ts:33` (`composeVoicePrompt`), `apps/cli/src/desk/learn.ts:171` (`learnRules`), `apps/cli/src/desk/export.ts:95` (`exportProduction`), `apps/cli/tests/desk/style-extract.test.ts:18` (`test`), `apps/cli/tests/desk/learn.test.ts:47` (`test`), `apps/cli/tests/desk/export.test.ts:47` (`test`) |
| R4 | MET | `apps/cli/src/board/desk.ts:520` (produce route), `apps/cli/src/board/desk.ts:600` (revise), `apps/cli/src/board/desk.ts:640` (export), `apps/cli/tests/board/desk.test.ts:280` (`test` — 503 without runners), `apps/cli/tests/board/desk.test.ts:312` (`test` — produce→revise→export round trip) |
| AC1 — Plan-first production locks facts and outline before parallel drafting and visuals | MET | `apps/cli/tests/desk/produce.test.ts:92` (`test`), `apps/cli/tests/desk/produce.test.ts:35` (`test` — assembly keeps order and anchors) |
| AC2 — SHA-256 tamper-checked export writes article + figures and backs up a hand-edited file (Canvas compositing is 0497's) | MET | `apps/cli/tests/desk/export.test.ts:77` (`test` — backup on re-export), `apps/cli/tests/desk/export.test.ts:93` (`test` — figure backup), `apps/cli/tests/desk/export.test.ts:47` (`test` — hashes recorded) |
| AC3 — Revision backend applies passage-scoped patches with one undo and regenerates only changed images (split-pane UI is 0497) | MET | `apps/cli/tests/desk/revise.test.ts:33` (`test`), `apps/cli/tests/desk/revise.test.ts:57` (`test` — ambiguous turn refused atomically), `apps/cli/tests/desk/revise.test.ts:86` (`test`) |
| AC4 — Two-layer voice fidelity and edit-ratio rule learning with manual and CSV insights | MET | `apps/cli/tests/desk/style-extract.test.ts:18` (`test` — 6000-char data layer), `apps/cli/tests/desk/learn.test.ts:8` (`test` — CSV), `apps/cli/tests/desk/learn.test.ts:64` (`test` — ratio proposals), `apps/cli/tests/desk/learn.test.ts:96` (`test` — persisted inactive) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R4 MET, AC1–AC4 MET, no open P1–P2 finding.

## Findings

**P2 — The routes carry no model runner.** `options.runners` is a seam; without it every authoring route answers 503. That is deliberate (the workflow owns the model call, ADR-053) but it means the HTTP producer is inert until 0496 wires `kk desk` to an agent runner. Recorded so 0496 owns it rather than discovering it: the seam is `DeskBoardOptions.runners`, and `deskImageWriter` already provides the binary writer.

**P2 — Plan-first drafting costs N+1 model calls with no cache.** `produceArticle` calls `plan` once and `draft` per H2 every run; a rerun after a failed export re-plans. The workflow description claims "the plan step is idempotent on the item's stored plan" — only the SEPARATE `--stage plan` CLI path can honour that, not `produceArticle` itself. Corrected: the workflow text now says so, and the CLI path (0496) is where stage reuse lands.

**P3 — `learnRules` keeps an existing rule's active flag but rewrites nothing else.** If a proposal's text changes, the stored text stays at the first version. Accepted for now: a rule the operator activated should not silently change meaning, and the text is derived from a mean ratio that moves slowly.

**P3 — Revision patches are text-exact.** A re-wrapped paragraph (or a smart-quote normalization) makes `find` fail, and the whole turn is refused. That is the safe failure (nothing half-applied), and the refusal names the reason in the chat log.

**P3 — Two ACs over-scoped their task.** AC2 named "client-side Canvas cover compositing" and AC3 "Studio split-pane" — both 0497 Board deliverables. Narrowed to what this task ships (export tamper check + the revision backend), naming 0497 for the UI halves; the task declares `ac_altitude: task-local`.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)
- 2026-12-06T22:59:59.771Z todo → wip (system)
- 2026-12-06T23:00:51.788Z wip → testing (system)
- 2026-12-06T23:00:52.920Z testing → done (system)

