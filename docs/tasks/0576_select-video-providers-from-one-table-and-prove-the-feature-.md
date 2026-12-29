---
schema_version: 1
name: Select video providers from one table and prove the feature end to end
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.186Z
updated_at: "2026-12-29T07:06:04.897Z"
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
- Contract list: `packages/kk-core/src/schemas.ts:97`
- Copies: `apps/board/src/desk/client.ts:293`, `apps/board/src/desk/studio-storyboard.tsx:62`, `apps/cli/src/desk/schemas.ts:331`, `apps/cli/src/desk/video-handoff.ts:117`, `plugins/generations/video-gen/src/brief.ts:128`, `plugins/generations/video-gen/src/request.ts:19`
- Partial lists: `plugins/generations/video-gen/src/brief.ts:51`, `plugins/generations/video-gen/src/request.ts:28`, `plugins/generations/video-gen/src/request.ts:31`, `plugins/generations/video-gen/src/colab-runner.ts:28`
- Provider code: factories `plugins/generations/video-gen/src/visual-provider.ts:89` and `plugins/generations/video-gen/src/visual-provider.ts:158`, layer preparation `plugins/generations/video-gen/src/visual-provider.ts:242`, avatar selection `plugins/generations/video-gen/src/visual-provider.ts:436`

**Refine corrections (2026-12-28)**
- "Avatar limits: as today" → the exact values were missing. MuseTalk: T4, 600 s. EchoMimic: A100, refuses T4, 900 s. Neither uses a Drive token → now in Design and in the design doc.
- "One table replaces the provider branches" → `colab-runner.ts` also branches on job type for output names, input checks and commands. That is the job protocol, not provider policy → it stays; only the type name derives from the shared list.
- "Behavior and messages stay the same" → Wan and H3 refuse T4 and report missing Drive settings with different text → the table holds those messages, and the baseline records them.
- "None of the steps depends on another" → true for behavior, but they share a test file and run in order → single-revert proof covers product code and keeps the test file; see Design.

Runs last, so it also owns the integrated proof for B9. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. One table in video-gen holds each provider's modes, GPU default and refusals, timeout, worker script, Drive needs and failure rule. One editorial path replaces the Wan and H3 branches. Behavior and messages stay the same.
- [ ] R2. kk-core defines the provider names once without importing Zod. The schema, CLI, Media Desk, Board and video-gen use that list, and the six copies are removed.
- [ ] R3. The voice, image and video product changes can each be reverted alone and the daily launch still works.
- [ ] R4. Run the integrated B9 proof on the merged tree and keep its evidence.

Out of scope: new providers; the Colab job protocol; the MuseTalk budget model; GPU, timeout or fallback changes; the stage's `editorial-wan` mapping (`plugins/kk/scripts/daily-stages.ts:3723`), because stages cannot import kk-core.

### Acceptance Criteria

- [ ] AC1 — Each video provider keeps its limits and fallback behavior (req: R1)
- [ ] AC2 — Every video surface offers the same provider list (req: R2)
- [ ] AC3 — Each provider step can ship and be reverted alone (req: R3; R4)

Evidence: `.spur/memory/evidence/B9-feature-verification.json`, covering the test run, the browser check and the three single reverts.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:06:03.576Z

- **Closed: do the job-type branches in `colab-runner.ts` move into the table?** No. They describe how a worker is called and what it returns. Moving them would mix two concerns and raise the risk for no caller.
- **Closed: may the Board depend on kk-core?** Yes, as a workspace dev dependency through a subpath without Zod. No third-party dependency is added.
- **Closed: is a real Colab run needed?** No. A fake executable covers this refactor, and a paid run needs separate approval.

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.4 and §4.

**What and why**
- **Chosen:** a names-only file in kk-core with its own export, so the Board bundle does not pull in Zod.
- **Rejected:** a generic media provider; a second list for the Board with a test that compares them.

**Frozen names**
- `packages/kk-core/src/video-providers.ts`: `VIDEO_RENDER_PROVIDERS` (`as const`, in today's schema order) and `VideoRenderProviderName`. It has no imports. `package.json` adds the export `"./video-providers"`. `VideoRenderProviderSchema` becomes `z.enum(VIDEO_RENDER_PROVIDERS)`.
- `plugins/generations/video-gen/src/provider-table.ts`: `VIDEO_PROVIDERS`, typed as a record over `VideoRenderProviderName`, so a missing row fails typecheck. `GPU_PROVIDERS`, `EDITORIAL_PROVIDERS` and `AVATAR_PROVIDERS` derive from it.

**Table values (today's, unchanged)**

| Provider | Modes | GPU | Timeout | Worker script | Drive | On failure |
| --- | --- | --- | --- | --- | --- | --- |
| `local-ken-burns` | editorial | none | — | — | — | error |
| `wan21-i2v` | editorial | A100, refuses T4 | 600,000 ms | `colab_wan21_i2v.py` | token optional | Ken-Burns if allowed |
| `comfyui-minimax-h3` | editorial | A100, refuses T4 | 1,800,000 ms | `colab_comfyui_h3.py` | token and `KK_DRIVE_CACHE_FOLDER_ID` required | Ken-Burns if allowed |
| `musetalk` | avatar, hybrid-pip | T4 | 600,000 ms | `colab_musetalk.py` | none | error (ADR-060) |
| `echomimic-v2` | avatar | A100, refuses T4 | 900,000 ms | `colab_echomimic_v2.py` | none | error (ADR-060) |

The table also holds each provider's own refusal and missing-setting messages.

**What moves:** the two editorial factories (`visual-provider.ts:89`, `:158`), the branches in `prepareVisualLayer` and `resolveAvatarProvider`, the script and support-file choices in `index.ts`, and the mode checks in `request.ts`.

**What stays:** `colab-runner.ts` output names, input checks and commands; `assertMusetalkBudget`; the H3 `provenance` result, returned through an optional table hook or field rather than a name check in the shared path.

**Anti-patterns:** changing a limit while moving it; merging the Wan and H3 messages; importing the kk-core index from the Board; replacing exhaustive typing with string lookups; giving avatar providers a fallback.

**Single-revert proof (R3):** in a scratch worktree, revert one change's product files at a time and keep the test file. Then typecheck, build, and run the launch check with only the cases that belong to the other two changes. Conflicts from later edits to the same lines may be resolved by hand, and the evidence lists them.

**Integrated proof (feature R1–R13):** `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` on the merged tree, plus a real browser check that opens Media Desk in the Board and compares the provider options with the shared list. Fixture: temporary HOME, stub plugins, a fake Colab executable and no provider keys. Expected: baseline requests are equal, bad config exits 2 with no request, and the lists match. Evidence: `.spur/memory/evidence/B9-feature-verification.json`.

**Handoff:** nothing in B81 depends on the table. `kk job` keeps its current video-gen behavior.

**Same commit:** the video rows of `docs/04_DESIGN.md`.

### Plan

1. Extend `apps/cli/tests/media-provider-registries.e2e.test.ts` (R1). With a fake Colab executable, record accelerator, timeout, script, Drive rule, refusal messages and fallback for all five providers as the baseline.
2. Add a failing check that every surface accepts exactly the shared list (R2).
3. Add the names file and its export, build the schema from it, and replace the six copies (R2). Add kk-core to the Board's workspace dev dependencies and refresh the lockfile.
4. Add the table and merge the two editorial paths, then move the avatar and script choices (R1).
5. Build the Board, confirm the bundle has no Zod from kk-core, and check the provider options in a real browser (R2).
6. Run the single-revert proof in a scratch worktree (R3).
7. Run `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` and `bun run gate` on the merged tree, then write the evidence file (R4). After landing, sync the installed scripts, plugins and CLI bundle before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B9

### History
