---
schema_version: 1
name: "Worktree batch harness hygiene: run the cheap post-check rules in the light gate and give worktrees the video-gen venv"
status: done
template: feature-impl
created_at: 2026-12-18T18:15:13.174Z
updated_at: "2026-12-19T04:20:23.788Z"
feature_id: G7

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0562. Worktree batch harness hygiene: run the cheap post-check rules in the light gate and give worktrees the video-gen venv

### Background

The 2026-12-17 G87 worktree batch (0556–0561) exposed three local harness gaps. The incident history is reported by the original filing; the retained evidence and current behavior are as follows.

1. TSDoc coverage gap. Commit `372d4c278` documents the eight exports missed by the per-task checks in 0557 and 0559. The current pre-check preset extends typescript, structure, boundary, surface and strict; the installed Spur 0.4.70 preset listing shows neither TSDoc nor coverage rules in pre-check. Post-check resolves `every-export-has-tsdoc`, `coverage-gate`, `coverage-cert` and disabled `no-hedged-claims`. The TSDoc file scans production TS under apps/packages with its existing exclusions. Spur's light gate runs rules:pre, while coverage is post-test. This gap remains valid.
2. Missing video-gen test environment. The original G87 report describes four failures (wiki normalization, wiki audio E2E and two captions cases) when an incomplete venv appeared in the linked worktree; the full original failing log is unavailable. The present checkout has both pyvenv.cfg and bin/python in its provisioned video-gen venv. Git tracks no venv files and scripts/bundle-plugins.ts excludes them. Current captions tests launch the real locked offline uv project; wiki-normalize-audio.ts checks bin/python before the runner; wiki audio E2E has a hard-coded sibling checkout fallback and one case overwrites a caller override. The full test scripts use with-spur-env.ts, but the light gate uses scripts/test-changed.ts directly. The missing-environment issue remains valid. A suite-wide UV_PROJECT_ENVIRONMENT would also reach other uv projects (VibeVoice and VoxCPM explicitly forward that key).
3. Durable evidence gap. Task 0557 records the light-gate receipt as LOST with its worktree; the scratch-citation checker deliberately scans only done/testing tasks, and the feature rerun is reported in the original filing. Spur ADR-131 and its consumer amendment distinguish scratch from owner-retained evidence; even a run record needs to survive in the target tree before it is a durable citation. The local AGENTS.md still lacks the relevant Solution citation convention. This issue remains valid.

Already-landed repairs: `be7f3f20d` ignores static prototypes in Biome and Board works scratch in Git, `372d4c278` adds the missing doc comments, and 0557 has its LOST declaration. Desk readback cache belongs to G867; reported pipeline retry/receipt/review/feature-verify issues belong to Spur, outside this task. The G7 feature link is retained and ACs remain task-local.

**Refine corrections (2026-12-18)**
- Broad quality category plus one disable → installed post-check also resolves coverage-cert; use the explicit quality/tsdoc-exports file selector (confirmed by installed Spur listing the explicit post-check entries in spur-new), preserving coverage rules exclusively in post-check.
- Global with-spur-env injection → test-changed bypasses it and other uv workers can inherit it; resolve the video environment in a shared test-only helper and pass it to the specific video/wiki test callers. Preserve caller overrides even in the existing wiki E2E case.
- Main checkout inferred from common-dir → locate the normal primary checkout from the common .git directory, reject missing/bare/unusual layouts and incompatible project manifests/locks instead of allowing a different worktree lock to sync the shared venv.
- Raw bun test and worktree removed before recheck → exercise the same prepared worktree with the implementation under test; targeted tests plus the normal full gate; write failure-first tests before implementing.
- ADR-131 does not declare every run record disposable; use surviving owner-retained evidence or tracked Testing and mark genuinely lost/owed scratch pointers accordingly.
- Historical gate timing and exact four failures are reported incident observations; current code, commit evidence and live rule resolution confirm the underlying gaps. No active wip tasks or linked worktrees were listed at refinement. Bun 1.4.3, uv, ffmpeg and the pinned wiki ASR model are available locally; refresh dependencies and generated bundle before executing a fresh-worktree gate.

### Requirements

- [x] R1. The pre-check preset runs every-export-has-tsdoc for production exports in its existing scope and excludes coverage-gate and coverage-cert. Both coverage rules retain their post-check position. The light gate's rules:pre fails on an eligible undocumented export.
- [x] R2. Video-gen and wiki audio tests resolve a valid local video-gen venv, otherwise a compatible primary-checkout venv in a linked worktree, and pass the absolute path as UV_PROJECT_ENVIRONMENT only to the video test/worker context. Caller-set values are preserved; without a valid candidate the variable stays unset and existing capability failures remain visible. Both full and changed-scope tests work without manual exports; unrelated uv projects keep their environments.
- [x] R3. AGENTS.md Build & verification documents the automatic test venv resolution and requires portable evidence citations in Solution/Testing (owner-retained evidence confirmed present or tracked Testing; OWED/LOST for genuinely missing pointers).
- [x] R4. The task's durable record introduces no new concrete run-scoped receipt or UUID citation.

Scope excludes production plugin discovery, Python dependency changes, changes to the scratch checker, upstream Spur implementation, desk cache and feature relinking.

### Acceptance Criteria

```gherkin
Scenario: AC1 — pre-check finds an undocumented export and excludes coverage checks (req: R1)
  Given a disposable checkout with an eligible undocumented export under apps/cli/src
  When bun run test-pre-check runs
  Then it exits nonzero naming every-export-has-tsdoc and the planted file
  And the clean checkout passes pre-check
  And spur rule list for pre-check contains TSDoc but neither coverage rule
  And the post-check listing still contains both coverage rules

Scenario: AC2 — a linked worktree uses a compatible provisioned video test environment (req: R2)
  Given a prepared linked checkout with no valid local video-gen venv and identical video-gen pyproject.toml and uv.lock to its provisioned primary checkout
  When captions.test.ts, wiki/normalization.test.ts and wiki-normalize-audio.e2e.test.ts run with UV_PROJECT_ENVIRONMENT removed from the parent environment
  Then all three test files pass their assertions against the existing worker and capabilities
  And the video test environment resolver reports the absolute primary venv
  And the full gate passes in that worktree without a manual export

Scenario: AC3 — video environment selection preserves caller and project isolation (req: R2)
  Given test fixtures with caller override, valid local venv, incomplete local venv, matching primary venv, mismatched lock and missing git metadata
  When the shared test environment helper is called
  Then the caller value wins unchanged, then the valid local candidate, then a valid compatible primary candidate
  And no candidate leaves the variable absent
  And the parent environment and unrelated child environment are unchanged

Scenario: AC4 — worktree convention and durable evidence are recorded (req: R3; R4)
  Given the changed AGENTS.md and task record
  When the implementation diff and scratch citation check are reviewed
  Then AGENTS.md states the portable evidence and scoped test environment conventions
  And the task introduces no concrete run-scoped receipt or UUID pointer
```

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-19T00:42:16.040Z

Closed decisions (2026-12-18): use the specific TSDoc rule file selector; scope venv resolution to video/wiki tests and require matching primary lock and manifest; preserve task-local ACs and existing feature link. Estimate covers selector, helper/caller edits, tests and sequential worktree gate verification.

### Design

**R1.** Extend `.spur/rules/recommended-pre-check.yaml` with exactly `quality/tsdoc-exports` (single rule file selector). Retain existing env-var-hygiene disable and post-check preset. Update stale header comments in pre/post presets and tsdoc-exports.yaml to describe both tiers. The installed Spur supports single-file selectors (spur-new recommended-post-check uses them; the current rule engine loader resolves subpaths). The local post-check listing shows layered quality includes coverage-cert as well as coverage-gate, so category-wide inclusion is unsafe. No rule evaluator changes.

**R2.** Add a test-only helper in `scripts/tests/video-gen-env.ts`, exported `videoGenTestEnv(repoRoot: string, env = process.env): Record<string, string | undefined>`. Return a copy of the input env, preserving any defined UV_PROJECT_ENVIRONMENT including an empty string. Resolve root from the caller's import.meta.dir, not process cwd. When unset, test the absolute root/plugins/generations/video-gen/.venv for pyvenv.cfg and a resolvable bin/python. If incomplete/absent, run git -C <root> rev-parse --path-format=absolute --git-common-dir; on success with a normal .git directory use its parent as primary root. Only reuse a different primary checkout when both pyproject.toml and uv.lock are byte-identical and the candidate passes the same checks; handle missing/unreadable files and Git failure as no candidate. No provisioning or mutation of the venv by the helper; no global environment injection. Reuse only a provisioned environment and keep worktree regression runs sequential to avoid concurrent uv sync. Explicit caller overrides remain the caller's responsibility.

Apply the helper to the finite real video test callers:
- `plugins/generations/video-gen/tests/captions.test.ts`, `comfyui-cache.test.ts`: pass helper env via runtimeRunProcess's existing options.env on the actual video uv calls. The latter is heavy tier.
- `apps/cli/tests/wiki/normalization.test.ts`: pass helper env to normalizeAudio's existing env options.
- `apps/cli/tests/wiki-normalize-audio.e2e.test.ts`: replace hard-coded provisionedVenv/capabilityEnv selection with the helper in the existing capability and real-recognition cases. For runWikiNormalizeStage, retain the existing narrowly scoped process-env save/restore in finally, set only the selected value (including caller override), and restore exactly. The production probe checks bin/python before the runner and bundle-plugin discovery may resolve a staged copy without a venv; the helper deliberately uses the source checkout.
- Add failure-first fixture and child-env assertions in `scripts/tests/video-gen-env.test.ts`. Use disposable directories and real git metadata or an isolated git fixture; cover both primary/linked roots, missing git, incompatible lock, broken python symlink, incomplete local, caller override, no candidate and absence of global mutation. Use test paths directly for focused gate evidence. Add a `builder.scopeTestMap` entry in .spur/config.yaml for the two root test helper files pointing to the new focused test (existing guard mapping is the precedent).
- Existing scripts/with-spur-env.ts and scripts/test-changed.ts remain unchanged: both paths now reach the same test callers. No product API, package script or production worker behavior changes. No generic uv wrapper, global environment export, custom symlink or venv sync command.

**R3/R4.** Add one concise paragraph under AGENTS.md Build & verification near the worktree batch rule. Cite durable owner evidence only when it resolves in the retained tree, or the tracked Testing section; explicitly label genuinely owed/lost scratch. Do not change the done/testing checker scope. Source: spur-new docs/00_ADR.md ADR-131 consumer amendment, local .spur/rules/structure/scratch-citation-existence.sh and task 0557's retained LOST declaration.

Dependencies: no prerequisite WBS. No concurrent worktrees or wip tasks were listed at refinement. G7 remains the existing feature link; no new feature lifecycle change.

### Plan

1. Preflight: check Git status, current Spur selector listing, Bun pinned version, frozen dependency install and generated bundle in the intended disposable linked worktree (bun install --frozen-lockfile, project prepare/bundle as needed, proto trust if required). Verify uv, ffmpeg, the provisioned primary venv and pinned wiki model; report missing prerequisites rather than skipping assertions. Preserve existing work and never sync a divergent lock into the primary venv.
2. R1: reproduce with a temporary undocumented export in disposable worktree and capture the baseline rule listings. Add the specific selector and comment updates; repeat the negative probe, remove only the planted file, then run clean pre-check. Verify pre/post membership from machine-readable rule lists and post-check after fresh test coverage.
3. R2: before implementing, add the resolver fixture tests and caller preservation assertions, establish expected failure, then implement the helper and wire the four named files plus scopeTestMap. Run focused helper tests, existing captions and wiki tests with the caller variable deliberately unset, then explicit caller-override tests. Use actual candidate path and child outcome as evidence, including the heavy comfyui-cache test. Check assertions and focused coverage separately (Bun can exit nonzero for partial-suite coverage).
4. R3/R4: update AGENTS.md and inspect changed task text for new concrete run-scoped pointers. Run the existing scratch-citation checker on the corpus and, when the task reaches testing, on the task itself.
5. Verify the exact implementation in the same prepared linked worktree, not unchanged HEAD: run lint, focused tests and bun run gate with UV_PROJECT_ENVIRONMENT unset. Run the light gate through the normal task workflow and an integrated full gate on the merged tree as required by the project worktree policy. Capture rule IDs, test counts, exit codes and retained evidence/Testing; remove the disposable worktree only through the authorized lifecycle after checks. No new production source changes outside the listed scope.

### Solution

Goal: run the cheap TSDoc-on-exports rule in the light pre-check gate and give linked worktrees a compatible provisioned video-gen venv for the video/wiki audio tests, with the convention documented. Non-goals: production plugin discovery, Python dependency or lock changes, scratch-checker scope, upstream Spur, desk cache, feature relinking. ACs addressed: AC1 (R1), AC2/AC3 (R2), AC4 (R3/R4).

| File | Change |
| --- | --- |
| `.spur/rules/recommended-pre-check.yaml:30` | Add `quality/tsdoc-exports` (single rule-file selector) to `extends` so `test-pre-check` runs `every-export-has-tsdoc`; header comment names the split. |
| `.spur/rules/recommended-post-check.yaml:3` | Header comment describes the pre/post split; the `quality` category (including both coverage rules) stays post-check. |
| `.spur/rules/quality/tsdoc-exports.yaml:2` | Header comment notes both tiers. |
| `scripts/tests/video-gen-env.ts:53` | `videoGenTestEnv(repoRoot, env)` copies env: defined caller `UV_PROJECT_ENVIRONMENT` wins unchanged (including `""`), else the root's provisioned `.venv` (pyvenv.cfg + resolvable `bin/python`), else a byte-identical `pyproject.toml`/`uv.lock` primary checkout's provisioned `.venv` via `git rev-parse --path-format=absolute --git-common-dir`, else the key stays absent; never mutates env/process.env. |
| `scripts/tests/video-gen-env.test.ts:72` | Failure-first contract test: local, primary fallback, caller override/empty, incomplete local, broken python symlink, mismatched/unreadable lock or manifest, missing git, unusual common-dir layout, no parent/child leak. |
| `plugins/generations/video-gen/tests/captions.test.ts:154` | Pass helper env via `runtimeRunProcess` options to the real caption uv call. |
| `plugins/generations/video-gen/tests/comfyui-cache.test.ts:38` | Pass helper env to the heavy uv fixture call. |
| `apps/cli/tests/wiki/normalization.test.ts:156` | Pass helper env to `normalizeAudio`'s existing `env` option. |
| `apps/cli/tests/wiki-normalize-audio.e2e.test.ts:168` | Replace the hard-coded sibling-checkout venv fallback with the helper in the capability case. |
| `apps/cli/tests/wiki-normalize-audio.e2e.test.ts:324` | Real recognition case selects `UV_PROJECT_ENVIRONMENT` from the helper (caller override preserved) with the existing save/restore in `finally`. |
| `.spur/config.yaml:368` | `builder.scopeTestMap` entry maps helper/test changes to `scripts/tests/video-gen-env.test.ts`. |
| `AGENTS.md:220` | Document automatic worktree video-gen venv resolution and portable evidence citations (owner-retained or tracked Testing; `OWED`/`LOST` for missing scratch pointers). |

Forced re-verification (`--fix all`, 2026-12-18): `scripts/tests/video-gen-env.ts:21` now checks real files (including valid symlink targets) for the config and interpreter; `:34` rejects bare common directories even when named `.git`; `:67` removes the unset key from the returned copy. Failure-first cases in `scripts/tests/video-gen-env.test.ts:99`, `:124` and `:168` reproduced all three defects before the fix. The helper suite then passed 12/12, with 96.43% line and 100% function coverage. These changes preserve the original caller-first contract.

Session-review follow-up: `.lefthook.yml:34` explicitly restores the Spur module link before the post-checkout build, using the existing `scripts/link-spur.ts`. In a fresh linked checkout the former hook left the link absent and the CLI typecheck reproduced TS2307 at `apps/cli/src/board/reader.ts:12`. Running the corrected `lefthook run post-checkout` restored the link, rebuilt the Board, and `bun run --filter @gobing-ai/knowledge-kit typecheck` exited 0. `AGENTS.md` records the automatic recovery. The earlier Review's deferred full-gate obligation was fulfilled by the forced verification recorded in Testing.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `.spur/rules/recommended-pre-check.yaml:30`; linked-worktree planted export failed with every-export-has-tsdoc at the probe file, clean pre-check 61/61, preset listings confirmed coverage-gate and coverage-cert only post-check. |
| R2 | MET | `scripts/tests/video-gen-env.ts:21`, `scripts/tests/video-gen-env.ts:61`, `scripts/tests/video-gen-env.test.ts:99`; linked-worktree resolver selected primary venv; env-unset full gate 7625 pass/0 fail; changed-scope wiki 9/0, video including heavy cache 9/0, helper 12/0; helper coverage 96.43% lines, 100% functions. Session-review hook repair: fresh linked checkout reproduced TS2307 without the Spur link; corrected post-checkout and CLI typecheck passed; repeat full worktree gate 7625 pass/0 fail. |
| R3 | MET | `AGENTS.md:220`: portable evidence and scoped video/wiki env convention confirmed. |
| R4 | MET | `sh .spur/rules/structure/scratch-citation-existence.sh` exit 0 and task diff contains no concrete scratch receipt or UUID pointer. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | Linked worktree: bun run test-pre-check failed on planted undocumented export naming rule and file; removed probe, clean gate 61/61; pre/post preset list confirmed TSDoc and both coverage rules in correct tiers. |
| AC2 | MET | command | Linked worktree with no local venv: env -u UV_PROJECT_ENVIRONMENT bun run gate exited 0 (7625 tests/487 files, 0 fail; build/lint/typecheck and pre/post rules passed). Resolver selected primary checkout venv. env -u UV_PROJECT_ENVIRONMENT bun scripts/test-changed.ts apps/cli tests/wiki-normalize-audio.e2e.test.ts tests/wiki/normalization.test.ts (9 pass); analogous video changed-scope captions and comfyui-cache (9 pass). Fresh-worktree hook repair verified by lefthook run post-checkout and CLI typecheck, then repeat full gate exit 0. |
| AC3 | MET | test | `scripts/tests/video-gen-env.test.ts:99`, `scripts/tests/video-gen-env.test.ts:124`, `scripts/tests/video-gen-env.test.ts:168`; changed-scope helper 12 pass/0 fail, includes caller override, bare checkout, invalid directory, undefined key, mismatched lock and unrelated child isolation. |
| AC4 | MET | command | `AGENTS.md:220`; scratch citation checker exit 0 and git diff review confirms no new concrete run-scoped pointer. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS**

| Severity | File | Finding | Recommendation |
|----------|------|---------|----------------|
| P4 | `scripts/tests/video-gen-env.ts:35` | The non-directory `.git` common-dir rejection branch has no dedicated fixture (fail-closed; helper at 95.83% lines) | Add a fake `.git`-file fixture if the branch becomes reachable in practice |
| P4 | `scripts/tests/video-gen-env.ts:63` | The helper hard-codes the `plugins/generations/video-gen` relative layout for both roots | Revisit if the plugin moves |

Requirements R1–R4 and AC1–AC4 are MET (typed review cert derived verdict: PASS). The full integrated gate remains owed at landing because the per-task gate is `DEFERRED` under the default incremental policy.

### References

- Feature: G7

### History

- 2026-12-18T18:18:00.894Z backlog → todo (system)
- 2026-12-19T01:00:01.895Z todo → wip (system)
- 2026-12-19T01:04:23.609Z wip → testing (system)
- 2026-12-19T01:04:25.694Z testing → done (system)

