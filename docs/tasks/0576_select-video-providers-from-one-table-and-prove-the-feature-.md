---
schema_version: 1
name: Select video providers from one table and prove the feature end to end
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.186Z
updated_at: "2026-12-29T06:49:57.624Z"
feature_id: B9
priority: P2
tags:
  - video
  - registry
estimate_hours: 8

dependencies: ["0575"]
---

## 0576. Select video providers from one table and prove the feature end to end

### Background

The Wan and H3 paths are near copies, and the list of five video providers is written out in seven files.

Implements: R11 — Each video provider keeps its limits and fallback behavior; R12 — Every video surface offers the same provider list; R13 — Each provider step can ship and be reverted alone.

Current code:
- Contract list: `packages/kk-core/src/schemas.ts:101`
- Copies: `apps/board/src/desk/client.ts:293`, `apps/board/src/desk/studio-storyboard.tsx:62`, `apps/cli/src/desk/schemas.ts:331`, `apps/cli/src/desk/video-handoff.ts:117`, `plugins/generations/video-gen/src/brief.ts:128`, `plugins/generations/video-gen/src/request.ts:22`
- Partial lists: `plugins/generations/video-gen/src/brief.ts:51`, `plugins/generations/video-gen/src/request.ts:28`, `plugins/generations/video-gen/src/colab-runner.ts:28`
- Provider code: `plugins/generations/video-gen/src/visual-provider.ts:158`

Runs last, so it also owns the integrated proof for B9. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. One table in video-gen holds each provider's modes, GPU limits, timeout, Drive needs and failure rule. One editorial path replaces the Wan and H3 branches. Behavior and messages stay the same.
- [ ] R2. kk-core defines the provider names once without importing Zod. The schema, CLI, Media Desk, Board and video-gen use that list.
- [ ] R3. Voice, image and video changes can each be reverted alone and the daily launch still works.
- [ ] R4. Run the integrated B9 proof on the merged tree and keep its evidence.

### Acceptance Criteria

- [ ] AC1 — Each video provider keeps its limits and fallback behavior (req: R1)
- [ ] AC2 — Every video surface offers the same provider list (req: R2)
- [ ] AC3 — Each provider step can ship and be reverted alone (req: R3; R4)

Evidence: `.spur/memory/evidence/B9-feature-verification.json`, covering the test run, the browser check and the three single reverts.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.4 and §4.

- **Chosen:** a names-only file in kk-core with its own export, so the Board bundle does not pull in Zod. The Board adds kk-core as a workspace dev dependency; no third-party dependency is added.
- **Rejected:** a generic media provider; a second list for the Board with a test that compares them.
- **Invariants:** avatar providers still fail without a fallback (ADR-060); T4 refusals, timeouts and Drive token rules are unchanged; the stage's `editorial-wan` mapping stays, because stages cannot import kk-core.
- **Integrated proof (feature R1–R13):** `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` on the merged tree, plus a real browser check that opens Media Desk in the Board and compares the provider options with the shared list. Fixture: temporary HOME, stub plugins, a fake Colab executable and no provider keys. Expected: baseline requests are equal, bad config exits 2 with no request, and the lists match. Evidence: `.spur/memory/evidence/B9-feature-verification.json`.

### Plan

1. Extend `apps/cli/tests/media-provider-registries.e2e.test.ts`: record accelerator, timeout, Drive rule, refusals and fallback for all five providers as the baseline, using a fake Colab executable.
2. Add a failing check that every surface accepts exactly the shared list.
3. Add the names file and its export, then replace the copies.
4. Add the table and merge the two editorial branches.
5. Build the Board and check its provider options in a real browser.
6. In a scratch worktree, revert each of the three changes alone and run the launch check.
7. Run `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` and `bun run gate` on the merged tree, then write the evidence file. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B9

### History
