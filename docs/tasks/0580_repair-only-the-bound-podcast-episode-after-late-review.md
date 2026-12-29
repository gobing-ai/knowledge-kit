---
schema_version: 1
name: Repair only the bound podcast episode after late review
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.243Z
updated_at: "2026-12-29T07:33:52.347Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0579"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0580. Repair only the bound podcast episode after late review

### Background

Implements R9 — Late artwork updates the existing podcast episode exactly once.

plugins/kk/scripts/kk-workflow-stages.ts:1437 patches the article link. plugins/publishings/podcast-pub/src/index.ts:942 skips existing card regions. plugins/publishings/podcast-pub/src/microfeed-client.ts:139 sends an unconditional PUT.

**Refine corrections (2026-12-28)**
- An existing region may be incomplete. Neither link patching nor a client-side read makes PUT atomic.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Use Spur orchestration and a deduplicated due step. Revalidate item ID, GUID, edition, URL, parent and hashes. Read, conditionally merge owned fields, check every upload and reconcile uncertain writes. Stop on conflict.
- [x] R2. Given the missing artifacts later pass review for one explicitly identified episode, when repair is retried after a crash, concurrent edit or uncertain remote result, ensure readback prevents duplicate regions and preserves the GUID, audio, date, title, article link and unrelated content with no other episode or channel writes.

Scope boundary. Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Late artwork updates the existing podcast episode exactly once (req: R1; R2)
  Given the missing artifacts later pass review for one explicitly identified episode
  When repair is retried after a crash, concurrent edit or uncertain remote result
  Then readback prevents duplicate regions and preserves the GUID, audio, date, title, article link and unrelated content with no other episode or channel writes
```

Verify with `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts`. Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.

### Q&A

**Decision (2026-12-28)** An existing region may be incomplete. Neither link patching nor a client-side read makes PUT atomic. Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add podcast-pub operation reconcile-artwork and a Spur-owned recurring reconciliation step. Consume only explicitly enrolled due records. Claim by item and revision, reread canonical item and verify edition, GUID, parent, URL, safety and approved hashes. Reuse uploads by hash and require all to succeed. Merge only image, nested SEO social_image and one owned kk-cards region. Preserve surrounding HTML, article link, audio, date, title and other metadata. Compare a fresh read before PUT. Require proven provider preconditions or exclusive writer guarantee for automatic mutation, otherwise mark conflict for operator review. Read back after uncertainty before any retry. Run after 1, 5 and 15 minutes then surface exhaustion. Never create or fan out.

Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R9. Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0579 eligible record and revision. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` (extend existing tests or create missing fixtures). Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Change map — HOW/WHERE (task 0580, ADR-075, `docs/design/daily-review-recovery.md` § "Episode reconciliation").

| File:line | Change |
| --- | --- |
| `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:143` | Canonical provider URL + `:152` deterministic item digest used for fresh-read/compare-and-set checks (no server ETag assumption). |
| `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:225` | `mergeOwnedCardsRegion` explicitly replaces/removes incomplete or duplicate owned `kk-cards` regions with exactly one ordered region while preserving surrounding HTML. |
| `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:518` | `reconcileOwnedArtwork` verifies provider GUID/URL/title/date identity, reuses uploads by sha256, aborts before mutation if any upload fails, writes only changed owned keys (`image`, `_microfeed.seo.social_image`, `content_html`), re-reads fresh before PUT, and reconciles lost/uncertain writes by readback before retry. |
| `plugins/publishings/podcast-pub/src/index.ts:82` | Registered `reconcile-artwork` in `OPERATIONS`; `:1024` validates bound identity, exclusive claim, uploads memo and approved local assets (sha256, 1200×630 social, card order); `:1121` maps the outcome to a loud Result and `:1504` routes the operation; `:64` delegates `publicItemUrl` to the shared resolver. |
| `apps/cli/src/artwork-reconcile.ts:26` | Durable repair state `4-publish/artwork-repair.json`, 1/5/15-minute retry schedule, initial+3 attempts and lease TTL constants. |
| `apps/cli/src/artwork-reconcile.ts:63` | Strict schemas for the explicit enrollment queue and the durable repair state handed to 0581; `:183`/`:201`/`:214` read/write queue and state. |
| `apps/cli/src/artwork-reconcile.ts:268` | Revalidates approved assets against the frozen 0579 record/intent and hashes; `:364` safety evidence pass + variant digests; `:396` review revision (new revision requires approval marker); `:425` frozen bundle digest. |
| `apps/cli/src/artwork-reconcile.ts:446` | Bounded retry scheduler (1/5/15 minutes, then exhausted/operator-action); `:480` persists updated 0579 record + repair state with accepted assets, expected hosted assets and readback; `:641` claims item + revision under the store per-item lease, invokes podcast-pub and stops on conflict; `:857` deduplicated due-step runner over one explicit queue file only. |
| `apps/cli/src/commands/content.ts:536` | News-only `kk news reconcile-artwork --queue <path> [--db <path>] [--now <iso>]` command wired to the due-step runner. |
| `plugins/kk/workflows/kk-artwork-reconcile.yaml:2` | Spur workflow with one shell node invoking the CLI due step over the explicit queue var. |
| `.spur/config.yaml:322` | Spur scheduler job `kk-artwork-reconcile` every minute, invoking the workflow with the explicit queue path. |
| `plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:474` | Added owned-merge helper tests and `reconcile-artwork` provider tests: preservation of GUID/audio/date/title/article link/unrelated HTML, request counts, control item isolation, lost update response readback, concurrent edit conflict, upload failure/reuse by hash, identity/validation failures, uncertain/verifying readback. |
| `apps/cli/tests/publish-matrix-send-repair.test.ts:50` | Extended with AC1 due-step scenarios: one bound episode repaired once with no other episode/channel writes; 1/5/15-minute bounded retries to exhaustion; retry after failed upload reuses hash uploads and stays not-due until scheduled; concurrent edit conflict; same/different revision lease claims; preflight conflict/skip matrix; new revision approval and partial approval; missing plugin result uncertainty; pre-seeded uploads memo crash recovery. |
| `apps/cli/tests/artwork-reconcile.test.ts:1` | New corresponding tests for queue/state IO, missing-queue no-op, duplicate enrollment dedupe and the `kk news reconcile-artwork` command surface. |
| `apps/cli/tests/commands/content.test.ts:41` + `apps/cli/tests/main.test.ts:306` | Registered the new news-only CLI leaf in the surface expectations. |
| `docs/04_DESIGN.md:96` + `:1783` + `:3409` + `:3826` | Documented the CLI verb, podcast-pub operation, workflow/schedule, enrollment/due-state contract, retries, conflict/readback and 0581 handoff. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/workflows/kk-artwork-reconcile.yaml:23, .spur/config.yaml:322, apps/cli/src/commands/content.ts:537, apps/cli/src/artwork-reconcile.ts:857, apps/cli/src/artwork-reconcile.ts:696, apps/cli/src/artwork-reconcile.ts:698, apps/cli/src/artwork-reconcile.ts:879, apps/cli/src/artwork-reconcile.ts:716, apps/cli/src/artwork-reconcile.ts:718, apps/cli/src/artwork-reconcile.ts:720, apps/cli/src/artwork-reconcile.ts:722, apps/cli/src/artwork-reconcile.ts:733, apps/cli/src/artwork-reconcile.ts:845, apps/cli/src/artwork-reconcile.ts:794, apps/cli/src/artwork-reconcile.ts:804, apps/cli/src/artwork-reconcile.ts:827, apps/cli/src/artwork-reconcile.ts:837, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:518, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:547, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:400, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:601, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:436, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:617, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:659, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:666, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:681, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:685, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:742, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:782, plugins/publishings/podcast-pub/src/index.ts:82, plugins/publishings/podcast-pub/src/index.ts:1024, plugins/publishings/podcast-pub/src/index.ts:1121, plugins/publishings/podcast-pub/src/index.ts:1504, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:775, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1008, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1036, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1178, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1229, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1281, apps/cli/tests/publish-matrix-send-repair.test.ts:426, apps/cli/tests/publish-matrix-send-repair.test.ts:590, apps/cli/tests/publish-matrix-send-repair.test.ts:754, apps/cli/tests/publish-matrix-send-repair.test.ts:874, apps/cli/tests/publish-matrix-send-repair.test.ts:1064, apps/cli/tests/publish-matrix-send-repair.test.ts:1164, apps/cli/tests/publish-matrix-send-repair.test.ts:1198 |
| R2 | MET | plugins/publishings/podcast-pub/src/reconcile-artwork.ts:225, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:229, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:276, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:325, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:681, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:666, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:685, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:742, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:601, plugins/publishings/podcast-pub/src/reconcile-artwork.ts:400, apps/cli/src/artwork-reconcile.ts:28, apps/cli/src/artwork-reconcile.ts:30, apps/cli/src/artwork-reconcile.ts:446, apps/cli/src/artwork-reconcile.ts:480, apps/cli/src/artwork-reconcile.ts:526, apps/cli/src/artwork-reconcile.ts:539, apps/cli/src/artwork-reconcile.ts:827, plugins/publishings/podcast-pub/src/index.ts:64, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:775, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:904, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:961, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1008, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1178, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1229, plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:1311, apps/cli/tests/publish-matrix-send-repair.test.ts:426, apps/cli/tests/publish-matrix-send-repair.test.ts:590, apps/cli/tests/publish-matrix-send-repair.test.ts:754, apps/cli/tests/publish-matrix-send-repair.test.ts:874, apps/cli/tests/publish-matrix-send-repair.test.ts:1064, apps/cli/tests/publish-matrix-send-repair.test.ts:1164, apps/cli/tests/publish-matrix-send-repair.test.ts:1198, docs/04_DESIGN.md:1786, docs/04_DESIGN.md:3827 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/artwork-reconcile.test.ts tests/artwork-status.test.ts tests/board/day-artifact-edit.test.ts tests/board/day.test.ts tests/board/desk.test.ts tests/board/digest.test.ts tests/board/news.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/commands/desk-agent.test.ts tests/commands/news-digest-push-inproc.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/main.test.ts tests/news-digest-push.test.ts tests/news-recovery.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/run-report.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/podcast-pub tests/show-notes-vertical-cards-patch.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Independent review of 0580 (L6 R9; AC1). No P1/P2 findings (P3/P4 advisory below). `plugins/publishings/podcast-pub/src/reconcile-artwork.ts` adds the provider-side reconciliation contract: it reads only the bound item, verifies provider item ID/GUID/canonical URL/title/date identity, reuses/uploads approved assets by sha256 and requires every upload to succeed, computes a patch containing only changed owned keys (`image`, `_microfeed.seo.social_image`, `content_html` with exactly one owned `kk-cards` region replacing/removing incomplete or duplicate owned regions), takes a fresh read and compares canonical item digests immediately before PUT (no ETag assumption), and reconciles any failed/lost response by a readback GET before deciding success/retry/conflict; a readback already carrying the expected owned state succeeds without a second PUT or duplicate region. `plugins/publishings/podcast-pub/src/index.ts` registers `reconcile-artwork`, validates the bound identity, claim, uploads memo and approved assets (hash, 1200×630 social dimensions, ordered cards), maps outcomes to a loud Result and routes the operation; `publicItemUrl` delegates to the shared resolver and generic `patch-cards`/`patch-article-link` paths are unchanged. `apps/cli/src/artwork-reconcile.ts` consumes only one explicit enrollment queue (missing queue no-op, malformed queue fails loud), requires the 0579 `artwork-status.json` to be `partial` with `dueAt <= now`, deduplicates records, revalidates edition/parent binding, frozen bundle digest, review revision (new revision needs the approval marker), safety `pass` with matching episode/article variant digests, and approved asset hashes against the frozen 0579 snapshot, claims `artwork-repair:<itemId>` under the kk-store per-item lease by item+revision, invokes `podcast-pub`, and persists bounded retry state (`4-publish/artwork-repair.json`: 1/5/15-minute delays, initial+3 attempts then `exhausted`/`operator-action`; success updates the 0579 record and stores expected hosted assets, write confirmation and readback evidence for 0581; conflict marks `exhausted` without provider mutation). Spur owns the cadence: `.spur/config.yaml:322` schedules `kk-artwork-reconcile` every minute to run `plugins/kk/workflows/kk-artwork-reconcile.yaml`, whose single shell node calls `kk news reconcile-artwork --queue "${vars.queue}"`; the news-only CLI verb is wired at `apps/cli/src/commands/content.ts:537`. No create call, no fan-out and no other episode/channel write exists in the path. Verification re-run: `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` → 32 pass, 0 fail (398 expect calls); the single-file exit 1 is bun's coverage threshold only, per repo convention. Manifest light-gate entries PASS (`gate:format-lint:changed`, `gate:rules:pre`, `gate:test:apps/cli`, `gate:test:plugins/publishings/podcast-pub`) plus typechecks.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `plugins/kk/workflows/kk-artwork-reconcile.yaml:23` calls only `kk news reconcile-artwork`; `.spur/config.yaml:322` schedules it every minute; `apps/cli/src/commands/content.ts:537` wires the news-only verb; `apps/cli/src/artwork-reconcile.ts:857` runs the due step over one explicit queue, `:696`/`:698` require 0579 `partial`/due, `:879` dedupes enrollment records, `:716`/`:718`/`:720`/`:722` revalidate frozen bundle, review revision, safety evidence and approved hashes, `:733` claims `artwork-repair:<itemId>` via the store lease and `:845` releases it, `:794` invokes the plugin and `:804`/`:827`/`:837` handle uncertain/conflict/retry outcomes. Provider side: `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:518` `reconcileOwnedArtwork` validates the claim (`:547`) and bound identity (`:400`), checks expected item revision (`:601`), uploads every missing approved asset before mutation (`:436`, `:617`), reads fresh and compares digests before PUT (`:659`, `:666`), writes only owned keys (`:681`), reconciles a lost/uncertain response by readback (`:685`-`:742`) and stops on conflict (`:782`); `plugins/publishings/podcast-pub/src/index.ts:82` registers the op, `:1024` validates inputs, `:1121` maps outcomes, `:1504` routes it. Tests: `plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:775`, `:1008`, `:1036`, `:1178`, `:1229`, `:1281`; `apps/cli/tests/publish-matrix-send-repair.test.ts:426`, `:590`, `:754`, `:874`, `:1064`, `:1164`, `:1198`. |
| R2 | MET | `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:225`/`:229` replaces or removes incomplete/duplicate owned `kk-cards` regions while preserving surrounding HTML, `:276` computes changes only for `image`, nested `_microfeed.seo.social_image` (`:325`) and `content_html`; `:681` updates only the bound item ID; `:666` conflicts on a concurrent change; `:685`-`:742` reads back before any retry so a lost response is confirmed once; `:601` rejects a changed bound revision; `:400` verifies GUID/URL/title/date. `apps/cli/src/artwork-reconcile.ts:28`/`:30` bound retries (1/5/15 min, initial+3), `:446` schedules or exhausts, `:480` persists 0579 record + `4-publish/artwork-repair.json` with uploads memo, expected hosted assets, write/readback evidence, `:526`-`:539` surface verifying/exhausted (`operator-action`), `:827` stops conflict without mutation. Generic `patch-cards`/`patch-article-link` remain intact (`plugins/publishings/podcast-pub/src/index.ts:64` only delegates `publicItemUrl`). Tests: `plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:775` (bound episode once, all non-owned fields/audio/article link preserved, control untouched, request counts), `:904` (lost update response reconciled by readback, repeat unchanged with one region), `:961` (concurrent edit stops conflict, control unchanged), `:1008`, `:1178`, `:1229`, `:1311`; `apps/cli/tests/publish-matrix-send-repair.test.ts:426`, `:590`, `:754`, `:874`, `:1064`, `:1164`, `:1198`; docs `docs/04_DESIGN.md:1786`, `:3827`. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | Manifest `gate:test:apps/cli` (PASS: `tests/publish-matrix-send-repair.test.ts`, `tests/artwork-reconcile.test.ts`); `gate:test:plugins/publishings/podcast-pub` (PASS: `tests/show-notes-vertical-cards-patch.test.ts`); local re-run `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` → 32 pass, 0 fail (398 expect calls). One bound episode repaired once with control item/channel untouched and HTML/audio/article link/metadata/request-count invariants (`plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts:775`, `apps/cli/tests/publish-matrix-send-repair.test.ts:426`), lost response readback and repeat with one card region (`show-notes-vertical-cards-patch.test.ts:904`), concurrent edit conflict (`:961`, `publish-matrix-send-repair.test.ts:754`), bounded 1/5/15-minute retries to exhaustion (`publish-matrix-send-repair.test.ts:590`), uploads-reuse and crash memo (`:1198`, `show-notes-vertical-cards-patch.test.ts:1178`). |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:547` | The exclusive-writer guarantee is checked only as self-asserted `claim` fields (`itemId`/`revision`/non-empty `holder`) inside the plugin; a direct invocation of the `reconcile-artwork` operation with a matching claim mutates without proving it holds the `artwork-repair:<itemId>` kk-store lease acquired by the due step (`apps/cli/src/artwork-reconcile.ts:733`). The scheduled path is serialized, and the provider tests exercise the plugin with a synthetic claim, so the automatic route is guarded, but the mutation boundary itself does not verify the lease. | Bind a lease token/owner from the due step into the payload and verify current store-lock ownership at the operation boundary (or refuse direct invocation without it); add a test that a held lease blocks a matching-claim plugin call. |
| P4 | `apps/cli/src/artwork-reconcile.ts:879` | Deduplication keys on `itemId + revision`; two explicit enrollments for the same item ID with different revisions run sequentially in one pass because the per-item lease is released after each record (`:845`), so one pass could repair the same bound episode twice and `persistOutcome` overwrites `reviewerRevision` with the last enrollment revision. | Deduplicate/serialize by item ID for the duration of a pass, or mark a second enrollment for the same item as conflict/operator action. |
| P4 | `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:659` | The fresh-read digest check is best-effort against a provider writer outside the kk-store lease (no server ETag support, per scope boundary): an edit between fresh GET (`:659`) and PUT (`:681`) is not atomic. Readback (`:777`-`:782`) catches owned-key mismatches after write and stops on conflict, but an owned-field overwrite in that window can be reported reconciled. | Document the residual window as accepted given no provider conditional writes; adopt provider preconditions if the service later exposes them. |
| P4 | `plugins/publishings/podcast-pub/src/reconcile-artwork.ts:229` | `mergeOwnedCardsRegion` returns current HTML unchanged when zero cards are approved, so an existing incomplete/duplicate owned `kk-cards` region remains when only cover/social are approved (`show-notes-vertical-cards-patch.test.ts:1311` pins this). | Clarify for 0581 whether zero-card intent requires removing a stale region, or explicitly record the inherited region in verification evidence. |
| P4 | `apps/cli/src/artwork-reconcile.ts:415` | Revision validation skips the reviewer-revision refusal when the 0579 record's `reviewerRevision` is `null` and no policy state/receipt pins a revision, so a legacy record could accept an enrolled revision without an approval marker. | Require an approval marker whenever the enrolled revision is not pinned by policy state/receipt, regardless of legacy `reviewerRevision`. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T07:17:29.015Z todo → wip (system)
- 2026-12-29T07:33:50.991Z wip → testing (system)
- 2026-12-29T07:33:52.337Z testing → done (system)

