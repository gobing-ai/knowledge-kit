---
schema_version: 1
id: "I7"
name: "Wiki page tags — authored `--tag`, `--skip-tags`, and backfill"
status: done
priority: P2
tags: []
created_at: "2026-12-04T22:06:23.281Z"
updated_at: "2026-12-24T01:47:04.485Z"
---

# I7: Wiki page tags — authored `--tag`, `--skip-tags`, and backfill

## Goal

Give `kk wiki` a working tag contract: a page carries the tags that describe its subject in
`tags:` frontmatter, so the compiled map, vault search and a downstream vault's tag surfaces read
real values instead of an always-empty field. The authoring agent states the tags; kk normalises and
persists them deterministically on the page write path, and an explicit opt-out lets an operator or a
pipeline suppress tagging without forking the skill. Pages written before the feature existed can be
brought to the same contract on demand.

## Scope

- In: `kk wiki synthesize --tag <t>` (repeatable) persisting normalised, deduplicated tags into page frontmatter on create and unioning them on extend.
- In: `kk wiki synthesize --skip-tags`, an explicit suppression switch; passing it together with `--tag` is a usage error, never a silent drop.
- In: one deterministic tag-normalisation rule shared by both write paths (unicode lowercase slug, `#` prefix tolerated, duplicates collapse, an unusable token fails the write with exit 2).
- In: a dry-run-by-default `kk wiki tag` backfill verb — `--pending` lists pages whose `tags` are empty, `<page> --tag … [--apply]` stages then applies authored tags in place through the guarded write seam, leaving the body byte-identical.
- In: the `kk-wiki-authoring` skill's contract states the tag expectation for every page it authors, so the downstream nightly author stage produces tags without a downstream repo edit.
- In: `docs/04_DESIGN.md` §1 surfaces and the skill/reference text updated in the same commit (T3).
- Out: deriving tags from page content inside kk (no extraction heuristics, no model call in kk).
- Out: any lint finding, schema change or migration for missing tags — the downstream loop's lint gate runs before its nightly commit.
- Out: tag renames, tag registries, per-tag descriptions, a tag cap/policy knob, or a UI surface for browsing tags in kk itself.

## Acceptance Criteria

```gherkin
Feature: Wiki page tags — authored `--tag`, `--skip-tags`, and backfill

  @core
  Scenario: R1 — A synthesized page carries the authored tags in its frontmatter
    # covers: I1
    Given a bare vault with no pages
    When I run `kk wiki synthesize "Agentic Evals" --from - --tag agent-ambition --tag agent-skills`
    Then the page at `concepts/agentic-evals.md` declares `tags:` with `agent-ambition` then `agent-skills`
    And its `--json` payload reports `tags` as the same two entries in that order

  @core
  Scenario: R2 — Extending a page unions new tags after the ones already there
    # covers: I4
    Given a page whose frontmatter tags are `["retrieval", "ann"]`
    When I run `kk wiki synthesize concepts/vector-index.md --from - --tag ANN --tag hnsw`
    Then the page's tags are `["retrieval", "ann", "hnsw"]`
    And no tag is duplicated and the pre-existing order is unchanged

  @core
  Scenario: R3 — `--skip-tags` suppresses tag writing and says so
    # covers: I2
    Given a bare vault with no pages
    When I run `kk wiki synthesize "Agentic Evals" --from - --skip-tags`
    Then the page is created with `tags: []`
    And the `--json` payload reports `tagsSkipped` true and `tags` empty

  @edge
  Scenario: R4 — `--skip-tags` with `--tag` is a usage error and writes nothing
    # covers: I2
    Given a bare vault with no pages
    When I run `kk wiki synthesize "Agentic Evals" --from - --skip-tags --tag agent-ambition`
    Then the command exits 2 naming both flags
    And no page file is created

  @core
  Scenario: R5 — Tag tokens normalise deterministically and duplicates collapse
    # covers: I3
    Given a bare vault with no pages
    When I run `kk wiki synthesize "Agentic Evals" --from - --tag "#Agent Skills" --tag "agent_skills" --tag "  Agent Skills  " --tag "评测"
    Then the page's tags are `["agent-skills", "评测"]`
    And a second identical invocation on the same page leaves the tag list unchanged

  @edge
  Scenario: R6 — An unusable tag token fails the write before any file changes
    # covers: I3
    Given a vault whose page `concepts/agentic-evals.md` has tags `["agent-skills"]`
    When I run `kk wiki synthesize concepts/agentic-evals.md --from - --tag "#"`
    Then the command exits 2 naming the unusable token
    And the page file is byte-identical to before the run

  @core
  Scenario: R7 — `kk wiki tag --pending` lists the pages that carry no tags
    # covers: I6
    Given a vault where one page has tags and one page has `tags: []`
    When I run `kk wiki tag --pending --json`
    Then only the untagged page's content-relative path is listed
    And the command exits 0

  @core
  Scenario: R8 — `kk wiki tag` stages by default and applies on `--apply` without touching the body
    # covers: I6
    Given a page with `tags: []` and a known body
    When I run `kk wiki tag concepts/agentic-evals.md --tag agent-skills --json`
    Then the command reports the staged tag change and the page file is unchanged
    When I run `kk wiki tag concepts/agentic-evals.md --tag agent-skills --apply --json`
    Then the page's frontmatter tags are `["agent-skills"]`
    And the page body is byte-identical to the body before the apply

  @edge
  Scenario: R9 — `kk wiki tag` refuses an unknown page and a no-op invocation
    # covers: I6
    Given a vault with no page at `concepts/missing.md`
    When I run `kk wiki tag concepts/missing.md --tag x --apply`
    Then the command exits 2 naming the missing path
    When I run `kk wiki tag --apply`
    Then the command exits 2 and writes nothing

  @core
  Scenario: R10 — Compile groups a page under its tags in MAP.md
    # covers: I7
    Given a page with tags `["agent-skills", "evals"]`
    When I run `kk wiki compile`
    Then `MAP.md` lists that page with `(tags: agent-skills, evals)`

  @edge
  Scenario: R11 — Lint keeps exiting 0 on a vault with untagged pages
    # covers: I8
    Given a lint-clean vault whose one page has `tags: []`
    When I run `kk wiki lint`
    Then it exits 0 and reports no tag-related finding

  @core
  Scenario: R12 — The authoring contract and the command surface document the tag flags
    # covers: I5, I8
    Given the shipped `kk-wiki-authoring` skill and `docs/04_DESIGN.md`
    When a reader looks up how to tag a page
    Then the skill's contract states the `--tag` expectation for every page it authors
    And the design doc's `kk wiki` surface lists `--tag`, `--skip-tags` and `kk wiki tag`
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0505 | Carry authored tags through the wiki synthesize write path | done |
| 0506 | Backfill existing page tags with a kk wiki tag verb | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-05T00:45:48.726Z backlog → active (system)
- 2026-12-05T01:01:05.777Z active → verifying (system)
- 2026-12-24T01:47:04.485Z verifying → done (system)

