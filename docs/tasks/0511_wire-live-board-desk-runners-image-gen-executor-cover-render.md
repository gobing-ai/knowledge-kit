---
schema_version: 1
name: Wire live Board desk runners, image-gen executor, cover rendering, and payload parity
status: done
template: feature-impl
created_at: 2026-12-07T20:53:55.012Z
updated_at: "2026-12-08T00:49:04.693Z"
feature_id: G865
priority: P1
tags:
  - desk
  - board
  - image-gen
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0511. Wire live Board desk runners, image-gen executor, cover rendering, and payload parity

### Background

Implements R1 (Live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity). Today `apps/cli/src/board/reader.ts:775-783` omits `runners`, `publishLauncher`, and `accountImporter` (causing `503 desk.runner.unavailable` on `/produce`, `/produce/regen`, `/revise`, `/quality`, `/style/extract`, `/accounts/extract-style`, and `/publish`), `apps/cli/src/desk/agent.ts:131,158` invokes nonexistent skill `kk:image-gen`, `produce.ts:249-265` skips `plan.cover` and strips image `prompt`, `revise.ts:156-170` overwrites `cover.cover`, `learn.ts:229-237` drops `source`, `board/desk.ts:306-467` omits magic-byte checks and `articles/` serving, and `apps/board/src/desk/{client.ts,view.ts}` has payload/field drift.

**Refine corrections (2026-12-07)**
- `apps/cli/src/desk/revise.ts:156,170` drops updated `prompt` on figure regen AND overwrites `cover.cover` (the cover visual prompt) with `proposal.coverText` → store `cover` (visual prompt), `coverText` (display overlay), and `coverFilename` (e.g. `cover-raw.png`) as separate fields in `coverJson` across `produce.ts` and `revise.ts`.
- `apps/board/src/desk/client.ts:52,56,146,160` types `resultJson` / `lastSyncedAt` while `packages/kk-store/src/desk/store.ts:64,176,581` emits `outputJson` / `updatedAt`; `apps/board/src/desk/view.ts:47-50,161-173` collapses `'archived'` into `'idea'` and keys `ideaStreak` on `updatedAt` rather than `createdAt`.
- `apps/cli/src/commands/desk.ts:403-425` already implements a child `spur workflow run kk-publish.yaml --async --json` `PublishLauncher` pattern; extract it into a shared helper in `apps/cli/src/desk/publish.ts` (instead of duplicating in `reader.ts` and `commands/desk.ts`).

Rubric: E3 D2 L2 C1 R1 = 9 -> decompose (fixes all live Board 503s and runner/UI contract mismatches).

### Requirements

- [x] R1. Wire real `runners` (`deskRunnersFromAgent(spurAgentRunner())` with `kk executor run image-gen`, plus `quality` and `adapt` runners), shared `publishLauncher` (`spur workflow run kk-publish.yaml --async --json`), and `accountImporter` into `createDeskBoardHandler` in `apps/cli/src/board/reader.ts:775-783`.
- [x] R2. Replace `spur agent run kk:image-gen` in `apps/cli/src/desk/agent.ts:131,158` with `runImageGenExecutor()` invoking `kk executor run image-gen`, render `plan.cover` (`cover-raw.png`) in `apps/cli/src/desk/produce.ts:249-265` while retaining `prompt` in `coverJson`, and preserve `cover` / `coverText` / figure `prompt` independently in `apps/cli/src/desk/revise.ts:156-170`.
- [x] R3. Preserve metric `source` in `apps/cli/src/desk/learn.ts:229-237`; add image/audio/text upload magic-byte verification and sanitized `item.id` response `path` in `apps/cli/src/board/desk.ts:451-467`, plus `articles/` file serving under `jailed()` in `apps/cli/src/board/desk.ts:301-322`.
- [x] R4. Fix UI client/view drift (`outputJson` vs `resultJson`, `updatedAt` vs `lastSyncedAt`, `createdAt`, `'archived'` exclusion from active Kanban/idea cluster, cumulative vs additive metric aggregation, and `createdAt`-based `ideaStreak`) in `apps/board/src/desk/{client.ts,view.ts}`.

**Out of scope / non-goals:**
- `ContentSchema` JSON serialization in `freeze.ts`, `export.ts` directory isolation, and `desk-article.json`/`desk-image.json` presets (owned by `0512`).
- `output_type` template registry and CLI `--type`/`--template`/`sync`/`delete` flags (owned by `0513`).
- Ideas tab capture bar / Reference Inbox UI overhaul (owned by `0514`).

### Acceptance Criteria

- [x] AC1 — Live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T22:51:53.979Z

- **How does `desk/agent.ts` invoke image generation instead of `kk:image-gen`?** Via a `runImageGenExecutor()` helper executing `kk executor run image-gen --input <tmpJson> --json` (using `NodeProcessExecutor` and cleaning up temp files in `finally`), reading the emitted `Content` image path/bytes.
- **Does `reader.ts` still allow fake-runner testing?** Yes: `createDeskBoardHandler` keeps `options.runners`, `options.publishLauncher`, and `options.accountImporter` optional overrides; `reader.ts` injects the real production implementations while `createDeskFixture` (`apps/board/tests/fixtures/desk-fixture.ts`) injects fakes.
- **How are cumulative vs additive metrics aggregated in `view.ts`?** Rows with `source !== 'manual' && source !== 'csv'` represent cumulative snapshots per `(platform, itemId)` and use the latest `day` snapshot rather than summing across days; manual/CSV rows remain additive.

### Design

**Approach:**
1. **Image executor & cover/prompt persistence (`apps/cli/src/desk/{agent.ts,produce.ts,revise.ts}`):**
   - Add `runImageGenExecutor({ executor?, bin? })` in `apps/cli/src/desk/agent.ts` calling `kk executor run image-gen`, and wire both `produce.image` and `revise.image` in `deskRunnersFromAgent` through it.
   - Update `produce.ts:249-277` to render `plan.cover` (`cover-raw.png`) alongside `plan.images` and store `coverJson = { cover: plan.cover, coverText: plan.coverText, coverFilename: 'cover-raw.png', images: [{ anchor, caption, filename, prompt }] }`.
   - Update `revise.ts:145-173` so figure prompt updates preserve `prompt` on `images[index]` and `proposal.coverText` updates `coverText` without overwriting `cover.cover`.
2. **Board handler & reader wiring (`apps/cli/src/desk/publish.ts`, `learn.ts`, `board/desk.ts`, `board/reader.ts`):**
   - Extract `createWorkflowPublishLauncher({ bin?, executor? })` into `apps/cli/src/desk/publish.ts` (shared by `commands/desk.ts` and `board/reader.ts`).
   - Wire `runners: { ...deskRunnersFromAgent(agent), quality: ..., adapt: ... }`, `publishLauncher: createWorkflowPublishLauncher()`, and `accountImporter: botReadbackImporter()` in `apps/cli/src/board/reader.ts:775-783`.
   - Preserve `source: row.source` in `apps/cli/src/desk/learn.ts:229-237`.
   - In `apps/cli/src/board/desk.ts`: verify upload magic bytes (`image`: PNG/JPEG/WebP/GIF; `audio`: ID3/MP3/RIFF-WAVE/Ogg/M4A; `text`: valid UTF-8 with no NUL bytes), return sanitized `item.id` in `path`, and allow `GET /api/desk/files/*` to serve `articles/<relative>` when prefixed with `articles/` (still strictly `jailed()`).
3. **UI client & view parity (`apps/board/src/desk/{client.ts,view.ts}`):**
   - Update `DeskClient` interfaces: `outputJson: string | null`, `updatedAt: number`, `createdAt: number`, `source?: string`, `comments?: number`, `shares?: number`.
   - Update `view.ts`: keep `'archived'` separate from active Kanban/idea lists (`isArchived(item)`), compute `ideaStreak` from `item.createdAt ?? item.updatedAt`, and dedupe cumulative metric snapshots (`source !== 'manual' && source !== 'csv'`) in `metricSeries`, `dailyViewBuckets`, `platformShares`, and `topPieces`.

**Rejected alternatives:**
- Building a Board-only HTTP runner wrapper separate from `spurAgentRunner` / `kk executor run` (duplicates execution semantics and drifts from CLI).

**Invariants & anti-patterns:**
- Never bypass `jailed()` in `GET /api/desk/files/*`; `..` and symlink escapes must still return 400/403.
- Never allow HTTP requests to override `bin` or `args` on executors/launchers.

**Handoff to dependents:**
- `0512` assumes `publishLauncher` is wired and `coverJson` preserves `coverFilename`/`coverText`/`prompt`.
- `0514` assumes `client.ts` and `view.ts` carry `createdAt`, `outputJson`, and accurate `archived`/`streak` projections.

### Plan

1. Replace `kk:image-gen` in `apps/cli/src/desk/agent.ts` with `runImageGenExecutor()` (`kk executor run image-gen`) and add `quality` / `adapt` adapters; update `produce.ts` (`plan.cover` + `prompt` retention) and `revise.ts` (`coverText` vs `cover` separation).
2. Fix `learn.ts:229-237` metric `source` forwarding and `board/desk.ts` upload magic-byte verification, sanitized upload `path`, and `articles/` file serving under `jailed()`.
3. Extract shared `createWorkflowPublishLauncher` into `apps/cli/src/desk/publish.ts` and wire `runners`, `publishLauncher`, and `accountImporter` in `apps/cli/src/board/reader.ts:775-783` and `apps/cli/src/commands/desk.ts:403-426`.
4. Fix `apps/board/src/desk/{client.ts,view.ts}` field drift (`outputJson`, `updatedAt`, `createdAt`, `'archived'`, cumulative metric dedupe, `createdAt` streak) and verify with unit/handler tests (`apps/cli/tests/desk/{produce,revise,learn}.test.ts`, `apps/cli/tests/board/{desk,reader-handler}.test.ts`, `apps/board/tests/desk/{client,view}.test.ts`).

### Solution

Wired the live seams, moved image rendering onto the generator plugin, and closed the
storage/UI contract drift.

**Image generation (`apps/cli/src/desk/agent.ts`, `produce.ts`, `revise.ts`)**
- `runImageGenExecutor()` renders through `kk executor run image-gen --in --out` with the frozen
  0104 envelope (job spec on the first doc's `metadata.imageGen`), picks `cover`/`illustration` per
  request, returns the artefact bytes, and cleans its temp dir in `finally`. There is no
  `kk:image-gen` skill — the previous `spur agent run` call could never have worked.
- `deskRunnersFromAgent(agent, { image })` now also exposes `judge` (validated
  `PASS|FAIL|NEEDS_REVISION`) and `adapt` (`{title, body}`), and takes the image seam so tests
  inject bytes instead of spawning a provider.
- `produce.ts` renders `plan.cover` to `cover-raw.png` beside the figures and stores
  `coverJson = { cover, coverText, coverFilename, images:[{anchor,caption,filename,prompt}] }`.
- `revise.ts` keeps the new figure prompt on regen and writes `coverText` without overwriting the
  `cover` art direction or `coverFilename`.

**Live Board wiring (`apps/cli/src/desk/publish.ts`, `board/reader.ts`)**
- `createWorkflowPublishLauncher()` is the one production launcher (`spur workflow run
  kk-publish.yaml --async --json`), shared by `kk desk publish` and the Board handler.
- `createDeskBoardHandler` now receives real `produce`/`revise`/`style`/`judge`/`adapt` runners, the
  publish launcher and `botReadbackImporter()`, so no `/api/desk/*` mutation answers 503
  `desk.runner.unavailable`.

**Contracts (`learn.ts`, `board/desk.ts`, `apps/board/src/desk/{client,view}.ts`)**
- `learnRules` forwards each metric row's `source`, so cumulative imports are not summed as deltas.
- Uploads verify the declared kind against the bytes (PNG/JPEG/GIF/WebP, MP3/WAV/Ogg/M4A, UTF-8
  without NULs) and return the sanitized `files/<dir>/<name>` path; `GET /api/desk/files/` serves
  `articles/...` through the same realpath jail.
- `DeskState`/`DeskClient` types match the store (`outputJson`, `createdAt`, `updatedAt`,
  `productions[].outputJson`, `accounts[].updatedAt`, metric `source`); `view.ts` exports
  `isArchived` (excluded from the active board), counts the streak from `createdAt`, and folds
  metrics through `effectiveMetrics` so a cumulative snapshot is counted once (newest day) while
  `manual`/`csv` rows stay additive — applied to `metricSeries`, `dailyViewBuckets`,
  `platformShares` and `topPieces`.

**Docs:** none needed beyond the design doc §4.1, which already described this contract.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — real `runners` (image + quality + adapt), shared `publishLauncher`, `accountImporter` wired into the handler | MET | `apps/cli/src/board/reader.ts:790` wires `deskRunnersFromAgent(spurAgentRunner())` (produce/revise/style/judge/adapt), `createWorkflowPublishLauncher()` and `botReadbackImporter()`; `apps/cli/src/desk/publish.ts:103` is the one launcher shared with `kk desk publish` (`apps/cli/src/commands/desk.ts:407`); judges/adapters at `apps/cli/src/desk/agent.ts:263,277`; covered by `apps/cli/tests/desk/agent.test.ts:91` and `apps/cli/tests/board/desk.test.ts:337` (routes with seams injected) |
| R2 — `kk executor run image-gen`, `plan.cover` rendered, prompt retained, `cover`/`coverText`/figure prompt separated | MET | `apps/cli/src/desk/agent.ts:132` (executor, envelope + `positions` anchor plan), `apps/cli/src/desk/produce.ts:270,290` (cover rendered, three-field `coverJson`), `apps/cli/src/desk/revise.ts:170` (prompt kept, `coverText` split); tests `apps/cli/tests/desk/agent.test.ts:122,155`, `apps/cli/tests/desk/produce.test.ts:135`, `apps/cli/tests/desk/revise.test.ts:113`, `apps/board/tests/desk-e2e.test.ts:147` |
| R3 — metric `source` preserved, upload magic-byte verification + sanitized path, `articles/` serving | MET | `apps/cli/src/desk/learn.ts:239`; `apps/cli/src/board/desk.ts:159` (kind-vs-bytes) and `:356` (`articles/` through `jailed()`); tests `apps/cli/tests/board/desk.test.ts:233,245` |
| R4 — UI client/view parity (`outputJson`, `updatedAt`/`createdAt`, archived, cumulative dedupe, streak) | MET | `apps/board/src/desk/client.ts:24-66` (payload types), `apps/board/src/desk/view.ts:68` (`effectiveMetrics`), `:84` (`isArchived`), `:205` (`createdAt` streak), `:321,634,666,698` (all four aggregators fold); tests `apps/board/tests/desk/view.test.ts:410-470` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity | MET | test | `apps/board/tests/desk-e2e.test.ts:133,147` (real handler + real CLI, cover contract), `apps/cli/tests/commands/desk-agent.test.ts` (real `image-gen` through the CLI) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- Design doc: `docs/design/kk-desk-v2-media-desktop.md` (§4.1)
- Downstream dependents: `0512` (freeze/publish presets), `0514` (Ideas tab UI)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History

- 2026-12-08T00:43:36.415Z todo → wip (system)
- 2026-12-08T00:49:03.630Z wip → testing (system)
- 2026-12-08T00:49:04.689Z testing → done (system)

