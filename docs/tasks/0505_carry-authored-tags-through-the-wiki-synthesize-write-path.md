---
schema_version: 1
name: Carry authored tags through the wiki synthesize write path
status: done
template: feature-impl
created_at: 2026-12-04T22:09:48.524Z
updated_at: "2026-12-06T19:49:00.926Z"
feature_id: I7
priority: P2
tags:
  - wiki
  - cli

estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0505. Carry authored tags through the wiki synthesize write path

### Background

I7 / ADR-068 adds authored tags to synthesize; 0506 consumes its shared normalizer for backfill. Current schema already accepts tags (packages/kk-wiki/src/page.ts:85), synthesize creates an empty list (packages/kk-wiki/src/synthesize.ts:98), compile annotates MAP entries by tag (packages/kk-wiki/src/compile.ts:59), and query scores tags (packages/kk-wiki/src/query.ts:42). Implementation is still absent.

**Refine corrections (2026-12-04)**

- Duplicate premises and drifting line anchors → consolidated against the current tree; resolveSlug is at packages/kk-wiki/src/page.ts:270.
- Unconditional union of existing tags → only normalize/union when nonempty authored tags are supplied; omitted tags and --skip-tags preserve existing tags verbatim, including noncanonical legacy values.
- “Both write verbs” JSON change → only synthesize gains tags/tagsSkipped; summarize has no tag input and is outside I7.
- Frontmatter-only tags claimed to leave synthesize body bytes unaffected → synthesize still appends/links authored material through its existing user_edited guard; only backfill promises byte-identical body preservation.
- Bare AC titles and implementation-first test plan → requirement-bound executable scenarios and test-first scratch-vault E2E evidence. Compile annotates pages grouped by type, not by tag; preserve the feature scenario title for traceability.
- Environment assumed current → Bun 1.4.3 matches .prototools, but installed package-local Zod resolves to 4.4.3 versus manifest/bun.lock 4.6.6; implementation must reconcile the install first.
- Estimate unset → 5 hours, P2 retained. No issue dropped.

Concurrency: one main worktree at kickoff; only wip task 0463 concerns D91/Colab, not these wiki files. Existing uncommitted ADR-068, architecture and I7 planning files are operator work to preserve.

### Requirements

- [x] R1. Export normalizeTag(raw: string): string, normalizeTags(raw: string[]): string[], unionTags(existing: string[], added: string[]): string[], and TagTokenError from packages/kk-wiki/src/tag.ts via index.ts. Trim/strip leading #, delegate to resolveSlug (NFKC lowercase Unicode slug), reject an empty result naming the raw token, dedupe first-seen-wins.
- [x] R2. SynthesizeInput.tags?: string[] and SynthesizeResult.tags: string[] carry actual persisted tags. Create normalizes authored tags; extend unions normalized existing and authored tags only when authored tags are nonempty. Omitted/empty tags leave existing tag values/order untouched. Invalid tokens fail before managed writes.
- [x] R3. Register repeatable --tag <t> and boolean --skip-tags on synthesize. Their combination exits 2 naming both flags, before config/index/source/stdin access or any write. Invalid authored tokens exit 2 without changing page bytes.
- [x] R4. --skip-tags creates tags: [] or preserves an existing page's tags; no flags retain current behavior. Successful synthesize JSON reports actual tags and tagsSkipped (true only for explicit --skip-tags). Summarize behavior and payload stay unchanged.
- [x] R5. In the implementation commit, document synthesize flags/JSON in docs/04_DESIGN.md §1 and the authored-tag expectation, explicit opt-out, and examples in plugins/kk/skills/wiki-authoring/SKILL.md and affected references. Compile MAP annotations and tag-aware query continue working, and lint adds no missing-tag finding. Non-goals: extraction/model calls, schema/migration/lint changes, registries, caps, UI, backfill implementation (0506).

### Acceptance Criteria

- [x] AC1 — A synthesized page carries the authored tags in its frontmatter (req: R2, R4)
  Given an empty scratch vault, when synthesize creates Agentic Evals with agent-ambition then agent-skills, then persisted and JSON tags equal that ordered list.
- [x] AC2 — Extending a page unions new tags after the ones already there (req: R1, R2)
  Given tags [retrieval, ann], when extending with ANN and hnsw, then tags equal [retrieval, ann, hnsw]; repeat invocation does not duplicate tags.
- [x] AC3 — `--skip-tags` suppresses tag writing and says so (req: R2, R4)
  Given create and guarded/unguarded extend cases, when skip is explicit, then JSON tagsSkipped is true and tags match disk; create is empty and extend retains even noncanonical tags. With no flags tagsSkipped is false and existing tags remain unchanged.
- [x] AC4 — `--skip-tags` with `--tag` is a usage error and writes nothing (req: R3)
  Given a scratch vault, when both flags are passed, then exit is 2 naming both flags and the vault snapshot is unchanged, without reading stdin.
- [x] AC5 — Tag tokens normalise deterministically and duplicates collapse (req: R1, R2)
  Given #Agent Skills, agent_skills, spaced Agent Skills and 评测, when creating then extending with the same tags, then tags stay [agent-skills, 评测].
- [x] AC6 — An unusable tag token fails the write before any file changes (req: R1, R3)
  Given existing page bytes, when supplying # or punctuation-only tokens, then exit is 2 naming the token, with page and operation artifacts unchanged.
- [x] AC7 — Compile groups a page under its tags in MAP.md (req: R5)
  Given the authored tagged page, when compile runs, then its existing type-group MAP entry contains (tags: agent-skills, evals); no new tag grouping is required.
- [x] AC8 — Lint keeps exiting 0 on a vault with untagged pages (req: R5)
  Given an otherwise lint-clean vault containing an untagged page, when lint runs, then exit is 0 with no tag finding.
- [x] AC9 — The authoring contract and the command surface document the tag flags (req: R5)
  Given shipped skill/reference text and docs/04_DESIGN.md, when reviewed, then synthesize flags, payload, authoring expectation and opt-out are documented. This task covers the synthesize/skill portion; 0506 completes the same feature scenario's wiki tag portion.

Observability: real main() and filesystem in apps/cli/tests/wiki-tags-dogfood.test.ts, following apps/cli/tests/wiki/write-verbs.test.ts; do not mock synthesizePage, normalization, indexing or managed writes. Save replay commands and assertions in .spur/run/0492-tags-e2e.json.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-04T22:11:18.228Z

- **Tag normaliser:** reuse `resolveSlug` (`packages/kk-wiki/src/page.ts:270`) rather than a second rule — tags and page paths must agree on what a lowercase unicode slug is.
- **Contradictory flags:** `--skip-tags` with `--tag` exits 2 instead of silently preferring one side; a caller that suppresses and supplies tags has a bug the CLI should surface.
- **No tag cap:** "3–6 tags" stays a skill convention. kk cannot judge whether a seventh tag is wrong, and a cap would silently drop authored input.
- **No content-derived tags:** ruled out in ADR-068 (no deterministic segmenter for mixed Chinese/English prose; heuristic tags become permanent tag pages).
- **`--json` payload:** both write verbs gain `tags` and `tagsSkipped` so a pipeline can assert what landed.

#### Q&A entry — 2026-12-04T23:45:45.571Z

- Closed (ready audit 2026-12-04): omission and skip preserve existing tags; a nonempty authored list opts into normalization/union. Only synthesize emits tagsSkipped; summarize is outside scope.
- Closed: tag normalization is deterministic slug reuse; authored tag choice belongs to the agent. No model, extraction, cap, registry or lint requirement.
- Closed: E2E checks precede production edits; 0506 consumes the exported helpers. Existing priority P2 is retained; estimate is 5 hours.

### Design

WHAT/WHY: agent-supplied tags use the existing resolveSlug rule and managed synthesize write seam; no inference or new dependency. WHERE: packages/kk-wiki/src/tag.ts, synthesize.ts, index.ts; apps/cli/src/commands/wiki.ts (options/action/registration), wiki/write-verbs.ts (options/validation/payload); authoring skill/references and docs/04_DESIGN.md.

Frozen API: normalizeTag, normalizeTags, unionTags, TagTokenError; SynthesizeInput.tags?: string[]; SynthesizeResult.tags: string[]; WikiWriteOptions.tags?: string[], skipTags?: boolean. CLI action maps repeatable option tag to tags and skipTags to skipTags. No skip flag is needed in the pure API: the runner rejects contradictory flags then supplies no tags for a skip. Validate tag syntax before context or material reads; catch TagTokenError as code 2.

Algorithm: normalizeTag trims, removes leading #, calls resolveSlug, throws on empty; normalizeTags uses first-seen normalized order; unionTags normalizes the concatenation. synthesizePage normalizes provided tags before rendering, validates all inputs before writes, and returns the list actually rendered. On extend, call unionTags only if input.tags has entries; otherwise copy existing tags unchanged. Existing invalid tags therefore fail only on an explicit tagged union, never on an untagged or skipped call. New pages default to []. The synthesize runner adds tags and tagsSkipped to successful JSON; tagsSkipped defaults false. No change to summarize JSON.

Preservation: retain source union, section placement, link rendering, user_edited guard, preimage and recovery behavior. Synthesizing still changes the body by design; do not use this verb for metadata-only backfill. Repeated calls guarantee tag-list idempotence, not whole-page idempotence. No edits to query, compile, lint or PageFrontmatterSchema are needed.

Handoff: no upstream dependency; 0506 depends on these four exported helpers/error and uses setter semantics rather than union. 0505 owns synthesize registration plus skill updates; 0506 owns tag registration; both sequentially extend docs/04_DESIGN.md without overwriting each other. Design authority: I7, ADR-068, docs/design/kk-wiki-tags.md. No open decisions.

Environment/concurrency: reconcile package-local dependencies with bun.lock first; installed Zod 4.4.3 differs from pinned 4.6.6. Preserve pre-existing planning edits; wip 0463 has no wiki overlap. No new toolchain, workflow or config changes.

### Plan

0. Confirm Git state, task dependency order and package-local installed versions; run bun install --frozen-lockfile to reconcile existing dependencies before implementation, without changing manifests/lockfile. Recheck runtime/build artifacts if tests execute a built binary.
1. Before implementation, write failing E2E cases in apps/cli/tests/wiki-tags-dogfood.test.ts using main(), stdin/file input and real scratch-vault writes for R1–R4: normalization, CJK/NFKC, empty-token atomic refusal, create/extend, omission/skip with legacy tags, contradictory flags, guarded-page behavior and actual JSON. Capture repeatable evidence at .spur/run/0492-tags-e2e.json.
2. Implement/export the normalizer and error in tag.ts/index.ts; thread tags through synthesizePage only on the explicit tagged branch, returning actual tags (R1/R2).
3. Wire command option types/action/registration and runSynthesize early validation, code-2 mapping and successful JSON. Preserve summarize and all existing source/body guards (R3/R4).
4. Extend the E2E flow to compile, query by a tag-only term, and lint an otherwise clean untagged vault; inspect real persisted files and MAP output (R5).
5. Update the authoring skill, affected reference examples and docs/04_DESIGN.md synthesize surface in the same implementation commit. Keep the proposed I7 satellite aligned; leave wiki tag ownership to 0506 (R5).
6. Run the E2E replay, bun run lint, bun run test, bun run build and required Spur rule gates; inspect exit codes/coverage and final diff. Do not claim implementation verified during this spec-only refine.

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `packages/kk-wiki/src/tag.ts` | 1-44 (new) | `TagTokenError`, `normalizeTag`, `normalizeTags`, `unionTags`; reuses `resolveSlug` so a tag and the page it names agree on one slug rule, first-seen-wins dedupe, empty normalized token names the raw input. |
| `packages/kk-wiki/src/index.ts` | 233 | Re-exports the four tag symbols for 0506 and any external consumer. |
| `packages/kk-wiki/src/synthesize.ts` | 24-25, 88-115, 116-142 | `SynthesizeInput.tags?` / `SynthesizeResult.tags`; authored tags normalize before any write decision, create writes them as given, extend unions them into existing order only on an explicit nonempty list, an untagged/skip call persists the page's tags verbatim. |
| `apps/cli/src/wiki/write-verbs.ts` | 51-54, 128-145, 216-219 | `WikiWriteOptions.tags`/`skipTags`; contradictory flags and unusable tokens return code 2 before config/vault/source/stdin access; success payload reports persisted `tags` and `tagsSkipped`. |
| `apps/cli/src/commands/wiki.ts` | 71-95, 274-284 | Registers repeatable `--tag <tag>` and boolean `--skip-tags` and maps them into the runner. |
| `apps/cli/tests/wiki-tags-dogfood.test.ts` | 1-263 (new) | AC1–AC9 E2E over real `main()` and scratch vaults; no mocking of synthesize, normalization, indexing or managed writes. |
| `docs/04_DESIGN.md` | 114, 1874-1897 | §1 command line gains the flags; new §1.16 documents normalization, union, opt-out, exit-2 rules and the JSON payload. |
| `plugins/kk/skills/wiki-authoring/SKILL.md` | 36-41, 55-60, 63-66 | Authoring contract: author 3-6 tags, opt-out with `--skip-tags`, tag is a routing signal (MAP, query), never combined with `--tag`. |
| `plugins/kk/skills/wiki-authoring/references/page-shapes.md` | 40-45 | Tags are not linted; legacy spellings stay until deliberately re-tagged. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/tag.ts:12`; `packages/kk-wiki/src/index.ts:233`; `packages/kk-wiki/tests/tag.test.ts:7` — Shared normalizer, ordered dedupe/union and typed token rejection exported. Fresh I7 focused replay: 34 pass / 0 fail. Final configured verification: .spur/run/run_2d144b40-188b-4bcf-a1b2-1e0878acd307-feature-verification.log lines 1–472; 6682 fast + 516 heavy PASS, no failures. Fix-pass artifacts: .spur/run/0492-verify-answer.txt lines 1–62; .spur/run/0492-verdict.json lines 1–130; .spur/run/I7-verify-golden.json lines 1–101; .spur/run/I7-verify-report.md lines 1–82; .spur/run/I7-verify-report.json lines 1–169; .spur/run/I7-verify-artifacts.json lines 1–498; .spur/run/I7-final-build.log lines 1–25 (diagnostic paths and exact ranges are inventoried in the artifact index). |
| R2 | MET | `packages/kk-wiki/src/synthesize.ts:91`; `apps/cli/tests/wiki-tags-dogfood.test.ts:57`; `apps/cli/tests/wiki-tags-dogfood.test.ts:83` — Create/extend persist the actual normalized tags; omission preserves existing values. Fresh I7 focused replay: 34 pass / 0 fail. |
| R3 | MET | `apps/cli/src/wiki/write-verbs.ts:130`; `apps/cli/tests/wiki-tags-dogfood.test.ts:144`; `apps/cli/tests/wiki-tags-dogfood.test.ts:224` — Flag conflicts and invalid authored tokens refuse with exit 2 before context/material reads. Fresh I7 focused replay: 34 pass / 0 fail. |
| R4 | MET | `apps/cli/src/wiki/write-verbs.ts:218`; `apps/cli/tests/wiki-tags-dogfood.test.ts:102`; `apps/cli/tests/wiki-tags-dogfood.test.ts:135` — Explicit skip and no-flags semantics/JSON verified; summarize payload unchanged. Fresh I7 focused replay: 34 pass / 0 fail. |
| R5 | MET | `docs/04_DESIGN.md:1873`; `plugins/kk/skills/wiki-authoring/SKILL.md:36`; `apps/cli/tests/wiki-tags-dogfood.test.ts:240`; `apps/cli/tests/wiki-tags-dogfood.test.ts:277` — Documentation, compile annotations, query scoring and lint compatibility observed. Fresh I7 focused replay: 34 pass / 0 fail. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — A synthesized page carries the authored tags in its frontmatter | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:57`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R2 — Extending a page unions new tags after the ones already there | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:83`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R3 — `--skip-tags` suppresses tag writing and says so | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:102`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R4 — `--skip-tags` with `--tag` is a usage error and writes nothing | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:144`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R5 — Tag tokens normalise deterministically and duplicates collapse | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:175`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R6 — An unusable tag token fails the write before any file changes | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:224`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R10 — Compile groups a page under its tags in MAP.md | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:240`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R11 — Lint keeps exiting 0 on a vault with untagged pages | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:263`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R12 — The authoring contract and the command surface document the tag flags | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:277`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0505

**Scope:** task diff — `packages/kk-wiki/src/{tag,synthesize,index}.ts`, `apps/cli/src/{commands/wiki,wiki/write-verbs}.ts`, `apps/cli/tests/wiki-tags-dogfood.test.ts`, `packages/kk-wiki/tests/tag.test.ts`, `docs/04_DESIGN.md`, `plugins/kk/skills/wiki-authoring/{SKILL.md,references/page-shapes.md}`
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition |
|---|----------|-----------|---------|----------|-------------|
| 1 | P3 (minor) | correctness | An empty `--tag ''` was silently dropped by a pre-filter, so a caller bug could pass as success instead of the R1 "reject an empty result naming the raw token" contract. Fixed in-task: the filter is gone and `normalizeTag` rejects it; a `--tag ''` case joined the AC6 loop. | `apps/cli/src/wiki/write-verbs.ts:132` | RESOLVED (fixed in this task) |
| 2 | P3 (minor) | usability | `--skip-tags` help text read "keep an existing page tags as they are". Rewritten to "keep an existing page's tags as they are". | `apps/cli/src/commands/wiki.ts:283` | RESOLVED (fixed in this task) |
| 3 | P4 (advisory) | correctness | `synthesizePage` normalizes authored tags before the target lookup, so a bad token against a path-shaped missing target reports the tag error rather than `SynthesizeTargetError`. Both exit 2 and nothing is written; validating input before resolving the target is the intended order. | `packages/kk-wiki/src/synthesize.ts:96` | ACCEPTED |
| 4 | P4 (advisory) | usability | The non-JSON one-line `printWriteOutcome` summary does not echo tags; the machine surface (`--json`) does, and the human line stays a created/updated marker. | `apps/cli/src/wiki/write-verbs.ts:229` | ACCEPTED |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `packages/kk-wiki/src/tag.ts:12-44` (`TagTokenError`, `normalizeTag`, `normalizeTags`, `unionTags` over `resolveSlug`), exported at `packages/kk-wiki/src/index.ts:233`; `packages/kk-wiki/tests/tag.test.ts:1-41` covers trim/hash-strip, NFKC/CJK, first-seen dedupe, empty-token rejection, idempotent union |
| R2 | MET | `packages/kk-wiki/src/synthesize.ts:25,58,96-142` — tags normalized before any write, create writes `authoredTags`, extend unions only on a nonempty list, omitted keeps `existing.frontmatter.tags` verbatim; `apps/cli/tests/wiki-tags-dogfood.test.ts:63-140` (AC1–AC3) |
| R3 | MET | `apps/cli/src/commands/wiki.ts:279-283` registers repeatable `--tag` + boolean `--skip-tags`; `apps/cli/src/wiki/write-verbs.ts:130-146` rejects contradictory flags and unusable tokens with code 2 before `resolveContext`/`readMaterial`, so config, vault, `--source` and stdin are untouched; `apps/cli/tests/wiki-tags-dogfood.test.ts:171-196` (AC4) proves no stdin read via a `readStdin` spy |
| R4 | MET | `apps/cli/src/wiki/write-verbs.ts:216-219` — success payload reports persisted `tags` and `tagsSkipped` (true only for explicit `--skip-tags`); `runSummarize` untouched; `apps/cli/tests/wiki-tags-dogfood.test.ts:100-168` (AC3) |
| R5 | MET | `docs/04_DESIGN.md:114` (command line) + `docs/04_DESIGN.md:1872-1897` (§1.16 flags, payload, exit-2 rules); `plugins/kk/skills/wiki-authoring/SKILL.md:33-41,55-60,68-70`; `plugins/kk/skills/wiki-authoring/references/page-shapes.md:40-45`; compile/query/lint unchanged and evidenced by AC7/AC8 |

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| AC1 — A synthesized page carries the authored tags in its frontmatter | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:63` |
| AC2 — Extending a page unions new tags after the ones already there | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:99` |
| AC3 — `--skip-tags` suppresses tag writing and says so | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:119` |
| AC4 — `--skip-tags` with `--tag` is a usage error and writes nothing | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:171` |
| AC5 — Tag tokens normalise deterministically and duplicates collapse | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:198` |
| AC6 — An unusable tag token fails the write before any file changes | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:233` |
| AC7 — Compile groups a page under its tags in MAP.md | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:250` |
| AC8 — Lint keeps exiting 0 on a vault with untagged pages | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:277` |
| AC9 — The authoring contract and the command surface document the tag flags | MET | test | `apps/cli/tests/wiki-tags-dogfood.test.ts:285` asserts `docs/04_DESIGN.md:114`, `docs/04_DESIGN.md:1872` and `plugins/kk/skills/wiki-authoring/SKILL.md:33` |

##### Gate evidence

- Light tier (the pipeline's own gate for this 11-file change): format-lint, `rules:pre`, typecheck
  `apps/cli` + `packages/kk-wiki`, `packages/kk-wiki` tests — all PASS; `apps/cli` related tests PASS
  except the two pre-existing `wiki-normalize-audio` cases that need a provisioned video-gen venv the
  suite itself removes (reproduced on the unmodified base tree at cwd `apps/cli`).
- A manual full-tier run (`bun run lint && test-pre-check && test && test-post-check`, 6668 tests) went
  red on three tests unrelated to this task: `apps/cli/tests/board/wiki-computations.test.ts:1` fails
  identically on the unmodified base tree (2 pass / 1 fail), while
  `apps/cli/tests/commands/stage.test.ts:350` and `apps/cli/tests/content-publish.e2e.test.ts` pass in
  isolation (`1 pass`, `9 pass`) and only time out at 60 s under full-suite load.

**Next:** task 0506 (backfill) consumes `normalizeTag`/`normalizeTags`/`unionTags`/`TagTokenError`.

### References

- Feature I7; ADR-068 in docs/00_ADR.md; docs/design/kk-wiki-tags.md.
- Dependent 0506 consumes tag.ts exports; no upstream dependencies.
- packages/kk-wiki/src/synthesize.ts:83, packages/kk-wiki/src/page.ts:270, apps/cli/src/wiki/write-verbs.ts:124, apps/cli/src/commands/wiki.ts:251.
- Existing E2E style: apps/cli/tests/wiki/write-verbs.test.ts; package-local dependency drift observed 2026-12-04.
- Ready audit/report: .spur/run/I7-refine-ready-report.json.

### History

- 2026-12-05T00:07:43.371Z todo → wip (system)
- 2026-12-05T00:45:47.767Z wip → testing (system)
- 2026-12-05T00:45:49.302Z testing → done (system)

- Run-scoped evidence LOST with the worktree evidence plane (ADR-131): `.spur/run/0492-verify-answer.txt` — gone, not owed; the durable record is `## Testing` plus `apps/cli/tests/wiki-tags-dogfood.test.ts`.
- 2026-12-06 renumbered `0492` → `0505`: the D9 Colab batch already held `0492` (`0492_fit-colab-wan2-1-…`, created 19:04, two hours before this task), so the two collided and `spur task path 0492` resolved to the D9 task.
