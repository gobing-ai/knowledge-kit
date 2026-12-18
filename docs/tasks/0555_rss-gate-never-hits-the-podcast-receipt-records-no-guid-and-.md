---
schema_version: 1
name: "RSS gate never hits: the podcast receipt records no guid and the title fallback matches no shipped title form"
status: done
template: issue
created_at: 2026-12-17T18:35:03.298Z
updated_at: "2026-12-18T04:21:58.103Z"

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

1. [ ] R1–R3, R5. With Bun 1.4.3, first extend plugins/publishings/podcast-pub/tests/podcast-pub.test.ts and apps/cli/tests/publish-matrix{,-0332}.test.ts. Reuse fixtures and fake only remote I/O. Capture failing hosted/upload GUID and title cases. Keep the existing 0332 veto checks.
2. [ ] R1. Add guid to both result metadata objects. Exercise actual plugin output through the normal aggregation and receipt path. Assert guid hit with an unrelated title.
3. [ ] R2–R3. Implement bounded matching and rerun the three suites including existing date and outage cases.
4. [ ] R5. Use a synthetic root bundle.json and 4-publish/{plan.after-generate.json,receipts/podcast-pub.episode.json} in scratch. Feed the recorded title and GUID through XML parsing and assert the verdict and event against the saved one-item fixture apps/cli/tests/fixtures/podcast-rss-20261217.xml. A read-only live comparison is supplementary while the item remains available.
5. [ ] R4. Correct both docs including stale previous-day guidance. Run bun run gate and verify the rebuilt CLI and bundled plugin locally. Leave installed packages and production runs untouched.

### Root Cause

The hosted and two-phase success results in plugins/publishings/podcast-pub/src/index.ts:997–1011,1075–1089 expose an id but omit metadata.guid. apps/cli/src/publish-core.ts:603–657 persists only the explicit guid for RSS identity. Without it, apps/cli/src/publish-matrix.ts:2216–2219 checks a literal date substring, which misses the observed Chinese episode marker and compact dates when given ISO input.

### Solution

Change-map (auto-generated — implement step did not record a Solution).
Each entry cites the first changed line per file (`file:line`).

| Change (`file:line`) |
|----------------------|
| `AGENTS.md:251` |
| `apps/cli/src/publish-matrix.ts:2212` |
| `apps/cli/src/publish-matrix.ts:2220` |
| `apps/cli/tests/publish-matrix-0332.test.ts:1` |
| `apps/cli/tests/publish-matrix-0332.test.ts:40` |
| `apps/cli/tests/publish-matrix-0332.test.ts:59` |
| `apps/cli/tests/publish-matrix-0332.test.ts:6` |
| `apps/cli/tests/publish-matrix-0332.test.ts:66` |
| `apps/cli/tests/publish-matrix-0332.test.ts:696` |
| `apps/cli/tests/publish-matrix-0332.test.ts:83` |
| `apps/cli/tests/publish-matrix-0332.test.ts:86` |
| `apps/cli/tests/publish-matrix.test.ts:678` |
| `apps/cli/tests/publish-matrix.test.ts:697` |
| `apps/cli/tests/publish-matrix.test.ts:785` |
| `bunfig.toml:43` |
| `docs/00_ADR.md:2404` |
| `docs/03_ARCHITECTURE.md:910` |
| `docs/04_DESIGN.md:3815` |
| `docs/design/kk-daily-ai-voice3.md:163` |
| `docs/design/kk-daily-ai-voice3.md:173` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:108` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:129` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:13` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:142` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:32` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:4` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:7` |
| `docs/tasks/0554_guard-the-kk-news-schedule-against-a-silently-dead-project-s.md:86` |
| `plugins/publishings/podcast-pub/src/index.ts:1003` |
| `plugins/publishings/podcast-pub/src/index.ts:1085` |
| `plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:1175` |
| `plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:416` |
| `plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:625` |
| `plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:652` |
| `scripts/test-suites.ts:78` |
| `apps/cli/tests/fixtures/podcast-rss-20261217.xml:1` |
| `scripts/guard-news-scheduler.ts:1` |
| `scripts/launchd/ai.gobing.kk.news-guard.plist.in:1` |
| `scripts/tests/guard-fixture.ts:1` |
| `scripts/tests/guard-news-scheduler.drill.ts:1` |
| `scripts/tests/guard-news-scheduler.heavy.test.ts:1` |
| `scripts/tests/guard-news-scheduler.test.ts:1` |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/publishings/podcast-pub/src/index.ts:1007, plugins/publishings/podcast-pub/src/index.ts:1086, apps/cli/src/publish-core.ts:613, plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:403, plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:606, plugins/publishings/podcast-pub/tests/podcast-pub.test.ts:652 |
| R2 | MET | apps/cli/src/publish-matrix.ts:2218, apps/cli/tests/publish-matrix.test.ts:685, apps/cli/tests/publish-matrix.test.ts:706 |
| R3 | MET | apps/cli/tests/publish-matrix.test.ts:706, apps/cli/tests/publish-matrix.test.ts:785, apps/cli/tests/publish-matrix-0332.test.ts:772, apps/cli/tests/publish-matrix-0332.test.ts:799, apps/cli/tests/publish-matrix-0332.test.ts:831 |
| R4 | MET | docs/04_DESIGN.md:3815, docs/design/kk-daily-ai-voice3.md:162 |
| R5 | MET | apps/cli/tests/publish-matrix-0332.test.ts:831, apps/cli/tests/fixtures/podcast-rss-20261217.xml:1 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC2 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC3 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC4 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC5 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC6 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml apps/cli/src/publish-matrix.ts apps/cli/tests/fixtures/podcast-rss-20261217.xml apps/cli/tests/publish-matrix-0332.test.ts apps/cli/tests/publish-matrix.test.ts bunfig.toml plugins/publishings/podcast-pub/src/index.ts plugins/publishings/podcast-pub/tests/podcast-pub.test.ts scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), cd apps/cli && bun run typecheck (PASS), cd plugins/publishings/podcast-pub && bun run typecheck (PASS), bun scripts/test-changed.ts apps/cli tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/podcast-pub.test.ts (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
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

