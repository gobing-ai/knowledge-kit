---
schema_version: 1
name: "RSS gate never hits: the podcast receipt records no guid and the title fallback matches no shipped title form"
status: done
template: issue
created_at: 2026-12-17T18:35:03.298Z
updated_at: "2026-12-18T05:15:45.196Z"

ac_numbering: task-local
ac_altitude: task-local
priority: P2
estimate_hours: 4
done_forced: "false"
done_reason: unforced close
---

## 0555. RSS gate never hits: the podcast receipt records no guid and the title fallback matches no shipped title form

### Background

In `.works/kk-news-generate/20261217/4-publish/`, publish-events.jsonl records overseas-rss misses at 18:30:50 and 18:32:55 UTC. The confirmed podcast-pub.episode receipt lacks guid, plan.after-generate.json uses 2026-12-17 and incident.json reports rss-lag. The fanout target id and metadata.itemId both equal x9DSq82pp0w. On Dec 17, feedItems parsed 20 items from https://podcast.salty.vip/rss/ including `第261217期 · 谷歌 10 亿美元和解，学校可关 AI 模式` with this exact guid. Running matchRssGate on those items returned missing with an empty guid and guid with the recorded target id.

**Refine corrections (2026-12-17)**

- Both defects are valid and interact. Either successful match suffices when eligible. The title overstates the scope because dashed titles already work.
- The plan and gate use a dashed calendar day. Compact input is normalized before matching.
- The plugin emits results. The receipt writer already copies metadata.guid. Both hosted and uploaded audio need coverage.
- Fourteen available Dec 1–17 gate files show false/missing. They do not establish 17 false incidents or feed availability at each tick.
- Replace a mandatory live-history assertion with an isolated deterministic replay. The rolling feed can evict the episode and the gate writes events and incidents.

### Requirements

- [x] R1. Both successful podcast episode paths supply the created item ID as metadata.guid and the normal fanout pipeline persists it as receipt.guid without losing existing fields.
- [x] R2. A known GUID requires an exact match. Only absent or empty GUIDs allow the same run day in 第YYMMDD期, YYYYMMDD or YYYY-MM-DD form.
- [x] R3. Cover both paths, mismatch and failure cases through real parsing, receipt writing and gate artifacts with offline fixtures.
- [x] R4. Align docs/design/kk-daily-ai-voice3.md and docs/04_DESIGN.md in the same implementation commit.
- [x] R5. Replay the Dec 17 guid-less case in scratch and record a title hit without modifying historical runs.

Exclude target activation, live sends, site title changes, historical receipt backfill, new dependencies, scheduling and changes to other windows.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Episode identity survives dispatch (req: R1)
  Given hosted audio without warnings and local audio with a fake Microfeed endpoint
  When podcast-pub.test.ts exercises both success paths and publish-matrix-0332.test.ts passes the real result through fanout and receipt writing
  Then each receipt.guid equals the returned item ID and existing metadata survives

Scenario: AC2 — Exact identity takes precedence (req: R2)
  Given parsed RSS items in apps/cli/tests/publish-matrix.test.ts
  When a known GUID matches with an unrelated title or differs despite a same-day title
  Then the matcher returns guid for the former and missing for the latter

Scenario: AC3 — Date tokens are restricted (req: R2)
  Given no GUID and either supported run date input in publish-matrix.test.ts
  When the feed carries 第261217期, 20261217 or 2026-12-17 for Dec 17
  Then each matches by title while bare 261217, adjacent extra digits on full dates and another day miss

Scenario: AC4 — Fail closed (req: R3)
  Given a temporary work directory in the publish-matrix suites
  When the real gate sees a conflicting date, absent bundle, incorrect GUID or failed fetch
  Then date conflict exits 1 before a verdict and the others exit 3 with hit false and the existing miss or fetch reason

Scenario: AC5 — Document the contract (req: R4)
  Given the final implementation diff
  When reviewing the RSS paragraphs in both named docs
  Then both specify run-day selection, GUID veto and all three fallback forms

Scenario: AC6 — Reproduce the incident offline (req: R5)
  Given an isolated Dec 17 bundle, matching plan, guid-less receipt and saved one-item XML fixture
  When publish-matrix-0332.test.ts runs runPublishMatrixRssGate with injected readFeed
  Then exit is 0, rss-gate.json records hit true and reason title, and publish-events.jsonl records gate-hit
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

In plugins/publishings/podcast-pub/src/index.ts return `metadata: { guid: itemId, ... }` unconditionally on both episode successes, including warning-free hosted audio. Preserve id, URL, warnings, corrections and existing upload itemId/imageUrl. Leave management and error paths alone. Reuse apps/cli/src/fanout.ts:110–118 and publish-core.ts:655–657. Never infer GUIDs from other plugins' ids or URLs.

Keep the matchRssGate signature and exact nonempty GUID branch first. Otherwise call normalizeRunDate (publish-matrix.ts:416), return missing on invalid input, derive compact by removing hyphens and match the literal `第` + compact.slice(2) + `期` anywhere in the title. Match ISO and compact tokens only at non-digit boundaries. Reject bare six digits, longer numbers and other days. No wall clock or previous-day guess.

Preserve plan/date binding, bundle checks, network failures and the gate's 0/3/1 hit/miss/input exits. The stage delegates directly (publish-matrix-stage.ts:42). The overseas content command maps nonzero to failure before planning (commands/content-publish.ts:243–253). No new API or schema. Retain 0323/0332 semantics. Independent of 0554. Single worktree and no wip tasks at audit.

### Plan

1. [x] R1–R3, R5. With Bun 1.4.3, first extend plugins/publishings/podcast-pub/tests/podcast-pub.test.ts and apps/cli/tests/publish-matrix{,-0332}.test.ts. Reuse fixtures and fake only remote I/O. Capture failing hosted/upload GUID and title cases. Keep the existing 0332 veto checks.
2. [x] R1. Add guid to both result metadata objects. Exercise actual plugin output through the normal aggregation and receipt path. Assert guid hit with an unrelated title.
3. [x] R2–R3. Implement bounded matching and rerun the three suites including existing date and outage cases.
4. [x] R5. Use a synthetic root bundle.json and 4-publish/{plan.after-generate.json,receipts/podcast-pub.episode.json} in scratch. Feed the recorded title and GUID through XML parsing and assert the verdict and event against the saved one-item fixture apps/cli/tests/fixtures/podcast-rss-20261217.xml. A read-only live comparison is supplementary while the item remains available.
5. [x] R4. Correct both docs including stale previous-day guidance. Run bun run gate and verify the rebuilt CLI and bundled plugin locally. Leave installed packages and production runs untouched.

### Root Cause

The hosted and two-phase success results in plugins/publishings/podcast-pub/src/index.ts:997–1011,1075–1089 expose an id but omit metadata.guid. apps/cli/src/publish-core.ts:603–657 persists only the explicit guid for RSS identity. Without it, apps/cli/src/publish-matrix.ts:2216–2219 checks a literal date substring, which misses the observed Chinese episode marker and compact dates when given ISO input.

### Solution

Both episode paths now return the created item ID as `metadata.guid` while preserving the existing metadata (plugins/publishings/podcast-pub/src/index.ts:1007 and plugins/publishings/podcast-pub/src/index.ts:1086). The existing receipt writer copies it into `receipt.guid` (apps/cli/src/publish-core.ts:656-657).

The RSS gate requires an exact match for a known GUID. Without one, it normalizes the run day and accepts `第YYMMDD期`, `YYYYMMDD` or `YYYY-MM-DD` with digit boundaries on the full dates (apps/cli/src/publish-matrix.ts:2218-2228). Both design documents changed in 27bb6ba3.

Four regression cases reproduced on 96e9ba9f and passed on the current tree. The offline Dec 17 replay recorded a title hit and a gate-hit event (apps/cli/tests/publish-matrix-0332.test.ts:831-867). A local smoke test of the built plugin confirmed both audio paths returned the created GUID. The rebuilt CLI returned 0 for the legacy title and exact GUID cases and 3 for the mismatched GUID. No live sends or historical edits were needed.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/publishings/podcast-pub/src/index.ts:1007, plugins/publishings/podcast-pub/src/index.ts:1086, apps/cli/src/publish-core.ts:656-657, apps/cli/tests/publish-matrix-0332.test.ts:772-829 |
| R2 | MET | apps/cli/src/publish-matrix.ts:2218-2228, apps/cli/tests/publish-matrix.test.ts:685-726 |
| R3 | MET | apps/cli/tests/publish-matrix.test.ts:729-806, apps/cli/tests/publish-matrix-0332.test.ts:631-692 |
| R4 | MET | docs/04_DESIGN.md:3815-3826, docs/design/kk-daily-ai-voice3.md:162-171 |
| R5 | MET | apps/cli/tests/publish-matrix-0332.test.ts:831-867, apps/cli/tests/fixtures/podcast-rss-20261217.xml:1 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:420, plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:681, apps/cli/tests/publish-matrix-0332.test.ts:772-829 |
| AC2 | MET | test | apps/cli/tests/publish-matrix.test.ts:685-704 (exact GUID and same-day mismatch) |
| AC3 | MET | test | apps/cli/tests/publish-matrix.test.ts:706-726 (both date inputs, all title forms and negative boundaries) |
| AC4 | MET | test | apps/cli/tests/publish-matrix-0332.test.ts:631-692, apps/cli/tests/publish-matrix.test.ts:729-806 (date refusal, identity mismatch, failed fetch and absent bundle) |
| AC5 | MET | command | git show 27bb6ba3 -- docs/04_DESIGN.md docs/design/kk-daily-ai-voice3.md (run day, GUID veto and three fallback forms in both) |
| AC6 | MET | test | apps/cli/tests/publish-matrix-0332.test.ts:831-867 (offline Dec 17 replay returned 0, title hit and gate-hit event) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-12-17T18:47:49.260Z backlog → todo (system)
- 2026-12-18T03:44:10.887Z todo → wip (system)
- 2026-12-18T04:01:02.012Z wip → testing (system)
- 2026-12-18T04:01:02.816Z testing → done (system)

