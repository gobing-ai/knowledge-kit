---
schema_version: 1
name: Record the disposition of the Daily AI Voice Board features
status: wip
template: feature-impl
created_at: 2026-12-24T04:18:20.537Z
updated_at: "2026-12-24T04:56:07.414Z"
feature_id: G89

---

## 0567. Record the disposition of the Daily AI Voice Board features

### Background

Captured from the creation title: "Record the disposition of the Daily AI Voice Board features".

### Requirements

- [ ] R1. Record a dated disposition in the Notes of G82, G83, G84 and G85 that names what survives commit 5d8328ad4 and where.
- [ ] R2. Name every panel or tab of the old module that has no successor in the Media Desk Daily AI News tab.
- [ ] R3. Make the docs/05_FEATURES.md rows for G82, G83, G84, G85 and G89 match the feature records.

### Acceptance Criteria

- [ ] AC1 — Every affected feature has a recorded disposition (req: R1) [docs-only]
- [ ] AC2 — Surface that was not carried over is named (req: R2) [docs-only]
- [ ] AC3 — The status table matches the feature tree (req: R3) [docs-only]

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

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G89

### History

- 2026-12-24T04:31:28.907Z backlog → todo (system)
- 2026-12-24T04:31:31.156Z todo → wip (system)

