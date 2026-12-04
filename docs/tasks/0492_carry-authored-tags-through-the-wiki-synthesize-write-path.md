---
schema_version: 1
name: Carry authored tags through the wiki synthesize write path
status: todo
template: feature-impl
created_at: 2026-12-04T22:09:48.524Z
updated_at: "2026-12-04T23:45:46.200Z"
feature_id: I7
priority: P2
tags:
  - wiki
  - cli

estimate_hours: 5
---

## 0492. Carry authored tags through the wiki synthesize write path

### Background

I7 / ADR-068 adds authored tags to synthesize; 0493 consumes its shared normalizer for backfill. Current schema already accepts tags (packages/kk-wiki/src/page.ts:85), synthesize creates an empty list (packages/kk-wiki/src/synthesize.ts:98), compile annotates MAP entries by tag (packages/kk-wiki/src/compile.ts:59), and query scores tags (packages/kk-wiki/src/query.ts:42). Implementation is still absent.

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

- [ ] R1. Export normalizeTag(raw: string): string, normalizeTags(raw: string[]): string[], unionTags(existing: string[], added: string[]): string[], and TagTokenError from packages/kk-wiki/src/tag.ts via index.ts. Trim/strip leading #, delegate to resolveSlug (NFKC lowercase Unicode slug), reject an empty result naming the raw token, dedupe first-seen-wins.
- [ ] R2. SynthesizeInput.tags?: string[] and SynthesizeResult.tags: string[] carry actual persisted tags. Create normalizes authored tags; extend unions normalized existing and authored tags only when authored tags are nonempty. Omitted/empty tags leave existing tag values/order untouched. Invalid tokens fail before managed writes.
- [ ] R3. Register repeatable --tag <t> and boolean --skip-tags on synthesize. Their combination exits 2 naming both flags, before config/index/source/stdin access or any write. Invalid authored tokens exit 2 without changing page bytes.
- [ ] R4. --skip-tags creates tags: [] or preserves an existing page's tags; no flags retain current behavior. Successful synthesize JSON reports actual tags and tagsSkipped (true only for explicit --skip-tags). Summarize behavior and payload stay unchanged.
- [ ] R5. In the implementation commit, document synthesize flags/JSON in docs/04_DESIGN.md §1 and the authored-tag expectation, explicit opt-out, and examples in plugins/kk/skills/wiki-authoring/SKILL.md and affected references. Compile MAP annotations and tag-aware query continue working, and lint adds no missing-tag finding. Non-goals: extraction/model calls, schema/migration/lint changes, registries, caps, UI, backfill implementation (0493).

### Acceptance Criteria

- [ ] AC1 — A synthesized page carries the authored tags in its frontmatter (req: R2, R4)
  Given an empty scratch vault, when synthesize creates Agentic Evals with agent-ambition then agent-skills, then persisted and JSON tags equal that ordered list.
- [ ] AC2 — Extending a page unions new tags after the ones already there (req: R1, R2)
  Given tags [retrieval, ann], when extending with ANN and hnsw, then tags equal [retrieval, ann, hnsw]; repeat invocation does not duplicate tags.
- [ ] AC3 — `--skip-tags` suppresses tag writing and says so (req: R2, R4)
  Given create and guarded/unguarded extend cases, when skip is explicit, then JSON tagsSkipped is true and tags match disk; create is empty and extend retains even noncanonical tags. With no flags tagsSkipped is false and existing tags remain unchanged.
- [ ] AC4 — `--skip-tags` with `--tag` is a usage error and writes nothing (req: R3)
  Given a scratch vault, when both flags are passed, then exit is 2 naming both flags and the vault snapshot is unchanged, without reading stdin.
- [ ] AC5 — Tag tokens normalise deterministically and duplicates collapse (req: R1, R2)
  Given #Agent Skills, agent_skills, spaced Agent Skills and 评测, when creating then extending with the same tags, then tags stay [agent-skills, 评测].
- [ ] AC6 — An unusable tag token fails the write before any file changes (req: R1, R3)
  Given existing page bytes, when supplying # or punctuation-only tokens, then exit is 2 naming the token, with page and operation artifacts unchanged.
- [ ] AC7 — Compile groups a page under its tags in MAP.md (req: R5)
  Given the authored tagged page, when compile runs, then its existing type-group MAP entry contains (tags: agent-skills, evals); no new tag grouping is required.
- [ ] AC8 — Lint keeps exiting 0 on a vault with untagged pages (req: R5)
  Given an otherwise lint-clean vault containing an untagged page, when lint runs, then exit is 0 with no tag finding.
- [ ] AC9 — The authoring contract and the command surface document the tag flags (req: R5)
  Given shipped skill/reference text and docs/04_DESIGN.md, when reviewed, then synthesize flags, payload, authoring expectation and opt-out are documented. This task covers the synthesize/skill portion; 0493 completes the same feature scenario's wiki tag portion.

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
- Closed: E2E checks precede production edits; 0493 consumes the exported helpers. Existing priority P2 is retained; estimate is 5 hours.

### Design

WHAT/WHY: agent-supplied tags use the existing resolveSlug rule and managed synthesize write seam; no inference or new dependency. WHERE: packages/kk-wiki/src/tag.ts, synthesize.ts, index.ts; apps/cli/src/commands/wiki.ts (options/action/registration), wiki/write-verbs.ts (options/validation/payload); authoring skill/references and docs/04_DESIGN.md.

Frozen API: normalizeTag, normalizeTags, unionTags, TagTokenError; SynthesizeInput.tags?: string[]; SynthesizeResult.tags: string[]; WikiWriteOptions.tags?: string[], skipTags?: boolean. CLI action maps repeatable option tag to tags and skipTags to skipTags. No skip flag is needed in the pure API: the runner rejects contradictory flags then supplies no tags for a skip. Validate tag syntax before context or material reads; catch TagTokenError as code 2.

Algorithm: normalizeTag trims, removes leading #, calls resolveSlug, throws on empty; normalizeTags uses first-seen normalized order; unionTags normalizes the concatenation. synthesizePage normalizes provided tags before rendering, validates all inputs before writes, and returns the list actually rendered. On extend, call unionTags only if input.tags has entries; otherwise copy existing tags unchanged. Existing invalid tags therefore fail only on an explicit tagged union, never on an untagged or skipped call. New pages default to []. The synthesize runner adds tags and tagsSkipped to successful JSON; tagsSkipped defaults false. No change to summarize JSON.

Preservation: retain source union, section placement, link rendering, user_edited guard, preimage and recovery behavior. Synthesizing still changes the body by design; do not use this verb for metadata-only backfill. Repeated calls guarantee tag-list idempotence, not whole-page idempotence. No edits to query, compile, lint or PageFrontmatterSchema are needed.

Handoff: no upstream dependency; 0493 depends on these four exported helpers/error and uses setter semantics rather than union. 0492 owns synthesize registration plus skill updates; 0493 owns tag registration; both sequentially extend docs/04_DESIGN.md without overwriting each other. Design authority: I7, ADR-068, docs/design/kk-wiki-tags.md. No open decisions.

Environment/concurrency: reconcile package-local dependencies with bun.lock first; installed Zod 4.4.3 differs from pinned 4.6.6. Preserve pre-existing planning edits; wip 0463 has no wiki overlap. No new toolchain, workflow or config changes.

### Plan

0. Confirm Git state, task dependency order and package-local installed versions; run bun install --frozen-lockfile to reconcile existing dependencies before implementation, without changing manifests/lockfile. Recheck runtime/build artifacts if tests execute a built binary.
1. Before implementation, write failing E2E cases in apps/cli/tests/wiki-tags-dogfood.test.ts using main(), stdin/file input and real scratch-vault writes for R1–R4: normalization, CJK/NFKC, empty-token atomic refusal, create/extend, omission/skip with legacy tags, contradictory flags, guarded-page behavior and actual JSON. Capture repeatable evidence at .spur/run/0492-tags-e2e.json.
2. Implement/export the normalizer and error in tag.ts/index.ts; thread tags through synthesizePage only on the explicit tagged branch, returning actual tags (R1/R2).
3. Wire command option types/action/registration and runSynthesize early validation, code-2 mapping and successful JSON. Preserve summarize and all existing source/body guards (R3/R4).
4. Extend the E2E flow to compile, query by a tag-only term, and lint an otherwise clean untagged vault; inspect real persisted files and MAP output (R5).
5. Update the authoring skill, affected reference examples and docs/04_DESIGN.md synthesize surface in the same implementation commit. Keep the proposed I7 satellite aligned; leave wiki tag ownership to 0493 (R5).
6. Run the E2E replay, bun run lint, bun run test, bun run build and required Spur rule gates; inspect exit codes/coverage and final diff. Do not claim implementation verified during this spec-only refine.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Feature I7; ADR-068 in docs/00_ADR.md; docs/design/kk-wiki-tags.md.
- Dependent 0493 consumes tag.ts exports; no upstream dependencies.
- packages/kk-wiki/src/synthesize.ts:83, packages/kk-wiki/src/page.ts:270, apps/cli/src/wiki/write-verbs.ts:124, apps/cli/src/commands/wiki.ts:251.
- Existing E2E style: apps/cli/tests/wiki/write-verbs.test.ts; package-local dependency drift observed 2026-12-04.
- Ready audit/report: .spur/run/I7-refine-ready-report.json.

### History
