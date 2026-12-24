---
schema_version: 1
name: Record the disposition of the Daily AI Voice Board features
status: done
template: feature-impl
created_at: 2026-12-24T04:18:20.537Z
updated_at: "2026-12-24T04:59:51.677Z"
feature_id: G89

done_forced: "false"
done_reason: unforced close
---

## 0567. Record the disposition of the Daily AI Voice Board features

### Background

Captured from the creation title: "Record the disposition of the Daily AI Voice Board features".

### Requirements

- [x] R1. Record a dated disposition in the Notes of G82, G83, G84 and G85 that names what survives commit 5d8328ad4 and where.
- [x] R2. Name every panel or tab of the old module that has no successor in the Media Desk Daily AI News tab.
- [x] R3. Make the docs/05_FEATURES.md rows for G82, G83, G84, G85 and G89 match the feature records.

### Acceptance Criteria

- [x] AC1 — Every affected feature has a recorded disposition (req: R1) [docs-only]
- [x] AC2 — Surface that was not carried over is named (req: R2) [docs-only]
- [x] AC3 — The status table matches the feature tree (req: R3) [docs-only]

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

- Approach: docs-only. Features delivered by their own tasks and later retired close as done with a Note, as G1, G2 and G15 did. Scenarios are not rewritten to match the successor.
- Rejected: cancelling them (their tasks shipped), and rebuilding the funnel panel or the retired G83 panels (out of scope for G89).

### Plan

1. Compare each G82 to G85 scenario with the Collect panels, the Media Desk Daily AI News tab, the action plane and the CLI.
2. Write a dated disposition into each feature's Notes through `spur feature update`.
3. Set the `docs/05_FEATURES.md` rows, then close the features through the verified lifecycle.

### Solution

- G82: per-source yield survives in Collect (`apps/board/src/shared/channel-yield.tsx`). The funnel panel is retired; `apps/cli/src/board/daily-voice.ts` still projects the funnel.
- G83: the day projection, `kk news digest` and the action plane survive and render in `apps/board/src/desk/daily-tab.tsx`. The action log survives under Routine actions. Retired: the History per-node duration trend, the Generation tab's attempt picker, per-attempt node states and engine chain, and the Publishing tab's per-window provenance and its tier, mode, effect, error and evidence columns.
- G84: the editor survives as `ArtifactEditor` in `apps/board/src/desk/console-panel.tsx`.
- G85: unaffected; the digest push has no Board UI.
- `docs/05_FEATURES.md`: rows for G82, G83, G84 and G89 updated; G85 already matched.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | docs/features/G82_daily-ai-voice-module-summary-real-channel-yield-and-episode-funnel.md:90, docs/features/G83_daily-ai-voice-ops-console-day-centric-digest-debug-tabs-and-guarded-redo-tools.md:174, docs/features/G84_daily-ai-voice-in-board-artifact-editor.md:107, docs/features/G85_daily-ai-voice-digest-push-notification.md:105 |
| R2 | MET | docs/features/G82_daily-ai-voice-module-summary-real-channel-yield-and-episode-funnel.md:90, docs/features/G83_daily-ai-voice-ops-console-day-centric-digest-debug-tabs-and-guarded-redo-tools.md:174, apps/board/src/desk/console-panel.tsx:320, apps/board/src/desk/console-panel.tsx:413 |
| R3 | MET | docs/05_FEATURES.md:159, docs/05_FEATURES.md:160, docs/05_FEATURES.md:161, docs/05_FEATURES.md:163, docs/05_FEATURES.md:167 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | static-ref | docs/features/G82_daily-ai-voice-module-summary-real-channel-yield-and-episode-funnel.md:90, docs/features/G83_daily-ai-voice-ops-console-day-centric-digest-debug-tabs-and-guarded-redo-tools.md:174, docs/features/G84_daily-ai-voice-in-board-artifact-editor.md:107, docs/features/G85_daily-ai-voice-digest-push-notification.md:105 |
| AC2 | MET | static-ref | docs/features/G82_daily-ai-voice-module-summary-real-channel-yield-and-episode-funnel.md:90, docs/features/G83_daily-ai-voice-ops-console-day-centric-digest-debug-tabs-and-guarded-redo-tools.md:174, apps/board/src/desk/console-panel.tsx:320, apps/board/src/desk/console-panel.tsx:413 |
| AC3 | MET | static-ref | docs/05_FEATURES.md:159, docs/05_FEATURES.md:160, docs/05_FEATURES.md:161, docs/05_FEATURES.md:163, docs/05_FEATURES.md:167 |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature: G89

### History

- 2026-12-24T04:31:28.907Z backlog → todo (system)
- 2026-12-24T04:31:31.156Z todo → wip (system)
- 2026-12-24T04:59:51.182Z wip → testing (system)
- 2026-12-24T04:59:51.590Z testing → done (system)

