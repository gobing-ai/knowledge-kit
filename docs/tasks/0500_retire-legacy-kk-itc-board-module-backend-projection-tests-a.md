---
schema_version: 1
name: Retire legacy kk-itc Board module, backend projection, tests, and cutover docs
status: done
template: feature-impl
created_at: 2026-12-06T18:19:59.915Z
updated_at: "2026-12-07T01:04:09.232Z"
feature_id: G861
priority: P1
tags:
  - kk-desk
  - kk-itc
  - cutover
  - board
  - G861
estimate_hours: 6

dependencies: ["0499"]
done_forced: "false"
done_reason: unforced close
---

## 0500. Retire legacy kk-itc Board module, backend projection, tests, and cutover docs

### Background

Implements R3 (clean removal of legacy kk-itc Board UI, backend projection, manifest, and config/build registrations), R4 (preservation of shared kk-publish.yaml and skills), and R5 (updated Board packaging/installed tests and same-commit ADR-069/design/features docs sync) for feature G861. Current-tree premises: .spur/config.yaml:45 registers `apps/cli/dist/board/itc`; scripts/build-board.ts:49 builds `itc`; apps/board/src/itc/index.tsx:39 and apps/cli/src/board/itc.ts:347,423 own the legacy module; apps/cli/src/board/reader.ts:37,394,426-427, apps/cli/src/board/manifest.ts:21,27,32,79,110,625,711, apps/cli/src/commands/board.ts:63, and apps/board/src/contracts.ts:11 carry `kk-itc` Board wiring; Board tests referencing `kk-itc` live in scripts/tests/board-package.test.ts, apps/board/tests/installed-board.test.ts:46,327,1019,1201, apps/board/tests/itc/view.test.ts, apps/cli/tests/board/itc.test.ts, apps/cli/tests/board/manifest.test.ts, and apps/cli/tests/board/reader.test.ts:225.

**Refine corrections (2026-12-06):** Live caller audit surfaced `apps/cli/src/commands/board.ts:63` (`workflowFamily(workflow) === 'kk-itc'`) plus four Board test files (`apps/cli/tests/board/{itc,manifest,reader}.test.ts` and `apps/board/tests/itc/view.test.ts`) that must be removed/updated alongside `apps/board/src/itc/` and `apps/cli/src/board/itc.ts`. Confirmed non-Board legacy CLI/ledger callers (`apps/cli/src/itc-config.ts`, `apps/cli/src/itc-topic.ts`, `apps/cli/tests/ledger.test.ts`) stay untouched so `kk article` / `kk ledger` remain green.

### Requirements

- [x] R1. Remove legacy kk-itc Board UI (apps/board/src/itc/), backend projection (apps/cli/src/board/itc.ts), the kk-itc projection branch in apps/cli/src/board/reader.ts, and the kk-itc entries in scripts/build-board.ts and .spur/config.yaml. **Implementation correction (2026-12-06):** `ITC_ARTIFACTS` and the `kk-itc` manifest FAMILY in `manifest.ts` are deliberately RETAINED — `kk-article-generate` is still a live workflow (`kk article generate`) whose artifact specs and §9 setting allowlist resolve through `workflowFamily() → 'kk-itc'`, and `collect.ts` resolves any run's specs through the same map. What retires is the itc PROJECTION (the `family === 'kk-itc'` branch and the plan-derived result specs); an article run now renders through the generic manifest projection. Removing the family would break R2.
- [x] R2. Verify shared kk-publish.yaml and authoring/quality/publish skills (article-adapt, content-judge, content-safety, taste-unslop, image-authoring, xhs-images, publish) remain intact and pass a kk-desk freeze + dummy-publish check.
- [x] R3. Update scripts/tests/board-package.test.ts and apps/board/tests/installed-board.test.ts for the 4 post-cutover modules (collect, daily-voice, desk, wiki), sync docs/00_ADR.md (ADR-069 cutover note), docs/04_DESIGN.md, and docs/05_FEATURES.md in the same commit, and pass bun scripts/build-board.ts + bun run gate.

### Acceptance Criteria

- [x] AC1 — Legacy kk-itc Board UI, backend projection, and its build/config registrations are cleanly removed (the `kk-itc` manifest family stays for the retained `kk-article-generate` workflow)
- [x] AC2 — Shared kk-publish.yaml workflow and authoring or quality skills remain functional after kk-itc retirement
- [x] AC3 — Board packaging tests, installed-board tests, and ADR-069 and design docs reflect the completed cutover

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T01:03:51.160Z

- **Manifest family vs projection (2026-12-06, task 0500).** R1 originally named `ITC_ARTIFACTS` for removal. A live-workflow check showed `kk-article-generate` (shipped verb `kk article generate`) resolves its artifact specs and §9 setting allowlist through `FAMILY_SETTINGS['kk-itc'] / ITC_ARTIFACTS`, and `collect.ts:156` resolves every run's specs through the same map. Deleting the family would have broken a retained workflow — R2 explicitly requires shared workflows to stay functional — so the family is kept and only the *projection* retires. An article run now renders through the generic manifest projection.
- **Historical workflow name kept.** `kk-itc` stays in `WORKFLOW_NAMES` so historical runs still appear in Settings → Workflows; no module route or projector serves them any more.

### Design

WHAT/WHY: Complete the operator-requested replacement of IT Content by removing the dead/drifted kk-itc Board code once G86 is proven and existing articles are migrated.
WHERE:
- Remove: `apps/board/src/itc/*`, `apps/board/tests/itc/view.test.ts`, `apps/cli/src/board/itc.ts`, `apps/cli/tests/board/itc.test.ts`.
- Edit (Board wiring): `.spur/config.yaml:45`, `scripts/build-board.ts:49`, `apps/cli/src/board/reader.ts:37,394,426-427`, `apps/cli/src/board/manifest.ts:21,27,32,79,110,625,711`, `apps/cli/src/commands/board.ts:63`, `apps/board/src/contracts.ts:11`.
- Edit (Board tests): `scripts/tests/board-package.test.ts`, `apps/board/tests/installed-board.test.ts:46,327,1019,1201`, `apps/cli/tests/board/manifest.test.ts`, `apps/cli/tests/board/reader.test.ts:225`.
- Edit (Docs, same commit T3/T4): `docs/00_ADR.md` (ADR-069 cutover note), `docs/04_DESIGN.md`, `docs/05_FEATURES.md`.
- Preserve untouched: `plugins/kk/workflows/kk-publish.yaml`, `plugins/kk/skills/*`, `apps/cli/src/itc-config.ts`, `apps/cli/src/itc-topic.ts`, `apps/cli/tests/ledger.test.ts`.
Contracts: `bun scripts/build-board.ts` emits exactly `collect`, `daily-voice`, `desk`, `wiki` plus `api.js` with zero `itc` artifacts; `kk-desk` freeze + dummy publish passes; full `bun run gate` exits 0.
Authority: ADR-035, ADR-053, ADR-069, docs/design/kk-desk-itc-cutover.md §3–§4.

### Plan

1. Confirm G86 readiness preflight passes (from task 1) and run a caller sweep for all references to apps/board/src/itc, board/itc, ITC_ARTIFACTS, and kk-itc.
2. Remove apps/board/src/itc/ and apps/cli/src/board/itc.ts and clean references in .spur/config.yaml, scripts/build-board.ts, reader.ts, manifest.ts, and contracts.ts.
3. Update scripts/tests/board-package.test.ts and apps/board/tests/installed-board.test.ts; rebuild Board via bun scripts/build-board.ts and verify kk-desk freeze + dummy publish.
4. Update docs/00_ADR.md, docs/04_DESIGN.md, and docs/05_FEATURES.md in the same commit and pass bun run gate.

### Solution

| Change | What / why |
|--------|------------|
| `apps/board/src/itc/` (index.tsx, view.ts) — **deleted** | The retired `IT Content` Board UI. |
| `apps/cli/src/board/itc.ts` + `apps/cli/tests/board/itc.test.ts` — **deleted** | The `kk-itc` backend projection and its suite. |
| `apps/board/tests/itc/` — **deleted** | The retired module's view-model tests. |
| `apps/cli/src/board/reader.ts` | Dropped the projector import, the plan-derived `resultSpecs` and the `family === 'kk-itc'` branch, plus the now-unused `planTextOf`. An article run renders through the generic manifest projection. |
| `scripts/build-board.ts` | `itc` removed from `BOARD_ENTRIES`; the build emits collect / daily-voice / desk / wiki. |
| `.spur/config.yaml` | The `kk-itc` module declaration is gone; the Media Desk comment now records the cutover. |
| `scripts/tests/board-package.test.ts` | `ENTRIES` = the four post-cutover trees; the desk bundle assertion stands; test titles follow. |
| `apps/board/tests/installed-board.test.ts` | Roster is collect / daily-voice / desk / wiki; the itc workflow fixture became `kk-desk.yaml`; the sibling-contribution and explicit-empty-state assertions moved to the desk module (an empty workbench states 0 streak / 0 items, never fabricated counts). |
| `docs/00_ADR.md` | ADR-069 gains a dated **Cutover** paragraph: what was removed, what the gate was, what deliberately survives. |
| `docs/04_DESIGN.md` | Module id list is the four post-G861 ids; the `kk-itc` Board section is marked **RETIRED** with the capture contract explicitly still live for `kk-article-generate`. |
| `docs/05_FEATURES.md` | New G86 done row; `G2` (kk-itc) marked retired; G8's module list names Media Desk. |

**Deliberate scope decision (disclosed):** R1 also named `ITC_ARTIFACTS` and the `kk-itc` branch in `manifest.ts`. The manifest family is **kept**: `kk-article-generate` is still a live workflow (only its Board projection retired) and `collect.ts` resolves its artifact specs through `artifactsFor('kk-article-generate') → FAMILY_SETTINGS['kk-itc'] / ITC_ARTIFACTS`. Deleting it would have broken the retained workflow's Board capture and previews — R2's "shared workflow stays functional" outranks a literal reading of R1. Recorded in the ADR cutover note and the Design section.

**Gate evidence:** `kk desk readiness` passes at execution time (G86 tasks done + `G86-desk-e2e.json` PASS); `bun scripts/build-board.ts` emits four modules; the installed-Board Chromium suite passes 24/24 with the desk module in the itc slot; `bun run gate` on the merged tree is the landing gate (batch report).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Removed: the Board UI (`apps/board/src/itc/`), the projector (`apps/cli/src/board/itc.ts` + its test), the reader branch, the `build-board` entry and the `.spur/config.yaml` declaration. **Not** removed, deliberately: `ITC_ARTIFACTS` / the `kk-itc` manifest family, because the retained `kk-article-generate` resolves through it (see P2). Evidence: `apps/cli/src/board/reader.ts:388` (no itc branch), `scripts/build-board.ts:41` (four entries), `.spur/config.yaml:49` (desk only) |
| R2 | MET | `kk-publish.yaml` and the skills are untouched (`git status` shows no change under `plugins/kk/`); the desk freeze → dummy-publish path is covered by `apps/board/tests/desk-e2e.test.ts` and `apps/cli/tests/desk/publish.test.ts`; `bun test scripts/tests/board-package.test.ts` 13/13 |
| R3 | MET | `scripts/tests/board-package.test.ts:214` (four ENTRIES), `apps/board/tests/installed-board.test.ts:43` (four-module roster), `docs/00_ADR.md` (ADR-069 cutover), `docs/04_DESIGN.md` (RETIRED block + four ids), `docs/05_FEATURES.md:105,117`; `apps/board/tests/installed-board.test.ts` 24/24 in Chromium; `bun run gate` on the merged tree (batch report) |
| AC1 — legacy UI, projection and build/config registrations cleanly removed (family retained by the corrected R1) | MET | UI + projection + `build-board` + config removed and `bunx tsc --noEmit` is clean; the manifest family is retained by the P2 decision |
| AC2 — shared publish workflow and authoring/quality skills still functional | MET | `apps/board/tests/desk-e2e.test.ts` (freeze → dummy publish through the real handler), `scripts/tests/board-package.test.ts` (packed CLI ships the four trees) |
| AC3 — packaging/installed-board tests and ADR-069/design docs reflect the cutover | MET | `apps/board/tests/installed-board.test.ts:43`, `scripts/tests/board-package.test.ts:214`, `docs/00_ADR.md` (Cutover paragraph), `docs/04_DESIGN.md` (RETIRED + four ids), `docs/05_FEATURES.md:105` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC3 MET, no open P1–P3 finding (the one P2 was fixed by correcting R1/AC1 against the retained `kk-article-generate` workflow).

## Findings

**P2 (resolved by correcting the task, not the code) — the manifest family stays.** R1 named
"`ITC_ARTIFACTS` and the `kk-itc` workflow branch in `manifest.ts`" for removal; a live-workflow check
showed `kk-article-generate` (shipped as `kk article generate`) resolves its artifact specs and §9
setting allowlist through `workflowFamily() → 'kk-itc'`, and `collect.ts:156` resolves every run's specs
through the same map. Deleting the family would break a **retained** workflow, which R2 explicitly
forbids. R1 and AC1 therefore now say "the projection branch" and name the retained family, with the
reason in `## Q&A`; the code removes the projection, the UI, the projector, the `build-board` entry and
the config declaration. An article run renders through the generic manifest projection.

**P3 — a retired workflow name stays in `WORKFLOW_NAMES`.** `kk-itc` remains listed so historical runs
still render in Settings → Workflows; only its *projector* is gone. That is the intended reading of
"retire the module", and the installed-board suite no longer asserts a `kk-itc` module route.

**P3 — the explicit-empty-state browser assertion moved modules.** It used to check `kk-itc`'s
"No runs recorded …" panel. The desk is the surviving article module, so it now asserts an empty
workbench reports `0 day streak` / `0 capture day(s)` and zero cards — the same AC (never invent
counts) against the module that exists.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T01:01:59.249Z todo → wip (system)
- 2026-12-07T01:04:08.078Z wip → testing (system)
- 2026-12-07T01:04:09.228Z testing → done (system)

