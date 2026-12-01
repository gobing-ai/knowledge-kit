---
schema_version: 1
name: Explore bounded wiki neighborhoods in the native reader
status: todo
template: feature-impl
created_at: 2026-12-01T16:40:20.024Z
updated_at: "2026-12-01T16:40:49.837Z"
feature_id: I3
priority: P2
tags:
  - wiki
  - graph
  - I3
estimate_hours: 8

dependencies: ["0473", "0477"]
---

## 0480. Explore bounded wiki neighborhoods in the native reader

### Background

Implements R1 — Explore a bounded wiki neighborhood without changing vault content. I3 extends the planned I2 reader rather than another web application. Current-tree premises: packages/kk-wiki/src/graph.ts:87 extracts wikilinks; packages/kk-wiki/src/index.ts:1 exports deterministic mechanics; apps/board/src/shared/api.ts:108 defines the browser API boundary; apps/board/src/daily-voice/index.tsx:1 demonstrates host UI primitives. No wiki reader exists today; task 0477 owns it. Prerequisites: 0473 canonical graph and 0477 reader/API. This is one vertical API-to-browser capability, estimate8h (E8 D1 L3 C2 R1).

### Requirements

- [ ] R1. Return canonical directed neighborhoods at depth 0–2 within 50 nodes and 200 edges, deterministically reporting truncation and unresolved references.
- [ ] R2. Provide equivalent pointer and keyboard page/recenter navigation with readable bilingual labels and explicit loading/empty/error states.
- [ ] R3. Reuse I2 containment, gateway-aware APIs and incomplete-write protection without modifying any canonical vault bytes.

### Acceptance Criteria

- [ ] AC1 — Explore a bounded wiki neighborhood without changing vault content

```gherkin
Scenario: AC1 — Explore a bounded wiki neighborhood without changing vault content (req: R1; R2; R3)
Given I2 canonical graph and reader contracts and a configured vault with cycles, Chinese titles and unresolved links
When a reader selects a root page and navigates its directed links and backlinks
Then at most 50 nodes and 200 edges within depth 0 to 2 are returned with explicit truncation
And keyboard and pointer navigation open the same canonical pages with an equivalent accessible adjacency list
And invalid or escaping paths are refused and no page, source snapshot or journal is modified
```

Evidence: replayable temporary-vault API/browser fixture, screenshots and wiki-graph-navigation.json.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:40:49.835Z

- Closed: extend I2's canonical graph/reader/evaluator; upstream task completion is a hard implementation dependency, not a claimed current capability.
- Closed: use native React/SVG and existing host components; no new runtime, dependency, provider calls, workflow/config changes or production ranking strategy.
- Closed: deterministic graph caps and frozen held-out recommendation rule are defined in docs/design/kk-wiki-graph-exploration.md.
- Closed: E2E failure cases precede code; retain replay artifacts; missing prerequisites or broken runners fail execution rather than masquerading as evaluation.
- No unresolved product choice remains; recheck upstream shipped interfaces immediately before implementing.

### Design

WHAT/WHY: Add a bounded neighborhood projection and native reader view so readers can follow evidence relationships without a global graph service.
WHERE: planned packages/kk-wiki/src/neighborhood.ts and index.ts; actual 0473 graph/resolver exports; I2 CLI Board wiki adapter (new files chosen by 0477), apps/board/src/{contracts.ts,shared/api.ts,wiki/}, existing Board E2E fixtures; docs/04_DESIGN.md.
Frozen contract: buildGraphNeighborhood(index,rootPath,{depth?:number}) -> {root,nodes,edges,truncated,diagnostics}; depth1 default, valid0..2; nodes canonical path/title plus existing revision/advisory fields; edges {from,to}. GET /api/wiki/graph?vault=<configuredId>&page=<canonicalPath>&depth=<0|1|2> relative to existing module API.
Algorithm: canonical root resolution; BFS outgoing+backlinks, lexical path order within distance, cap50nodes; include at most200 unique directed edges between selected nodes in sorted path order. Preserve root, terminate cycles/self-links/redirects, expose cap/depth truncation; unresolved references are diagnostics. Whole-index load remains separate measured work.
UI: native React/SVG with root in center and concentric BFS-distance rings, angular ordering by canonical path, plus equivalent HTML adjacency list. Use existing host buttons/status components; preserve focus and canonical reader deep links, safe text titles, vault and gateway prefixes. Root/selection have labels/shapes, not color alone; no animation.
Errors: I2 envelopes with invalid400/missing404/incomplete409/unavailable503. Server chooses configured vault; symlink/root containment reused; no raw body fetch, argv, shell or writes.
Closed decisions: graph edges are references, not extracted truth; no layout package; no new module registration. Upstream0473/0477; no dependency on I3 experiment. Evidence: browser screenshots, fixture API transcript and wiki-graph-navigation.json including before/after canonical hashes.
Authority: ADR-048/063 and docs/design/kk-wiki-graph-exploration.md. No new dependency/runtime, workflow/config policy change, provider spending, deployment, production ranking default or canonical vault write. I2 interfaces are future dependency contracts; recheck their shipped names and revise this spec if incompatible. Budget: 8h estimate, preserve partial evidence after 90 minutes; requireDiff=true. Write failing E2E behavior cases before implementation; do not fill Solution/Testing/Review during planning.

### Plan

1. Check 0473/0477 completion and real interfaces; write failing temporary-vault API/browser E2E cases for cycles, CJK titles, duplicate titles, redirects, missing targets, escaping paths, incomplete apply and dense neighborhoods.
2. Implement deterministic bounded projection in the package and wire the existing reader adapter/client with strict parameter validation.
3. Add radial neighborhood view and equivalent keyboard list; verify recenter/open-page URL parity, safe titles, focus and all empty/error/truncation states.
4. Capture screenshots/navigation JSON and prove canonical-file hashes unchanged; verify caller/export compatibility, update surface docs, run focused checks then lint/tests/build/rules.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
