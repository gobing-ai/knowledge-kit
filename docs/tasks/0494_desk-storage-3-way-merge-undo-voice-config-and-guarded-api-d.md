---
schema_version: 1
name: Desk storage, 3-way merge undo, voice config, and guarded /api/desk backend
status: done
template: feature-impl
created_at: 2026-12-06T08:02:25.509Z
updated_at: "2026-12-06T21:59:45.723Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - board
  - storage
  - security
  - Q
estimate_hours: 8

ac_altitude: task-local
done_forced: "false"
done_reason: unforced close
---

## 0494. Desk storage, 3-way merge undo, voice config, and guarded /api/desk backend

### Background

Implements R2 (ADR-042 storage split), R8 (3-way merge undo), R11 (guarded /api/desk/* security boundary), and R12 (SSRF & disabled action-plane refusal) for feature G86 (Media Desk). Current-tree premises: apps/cli/src/board/reader.ts:736-799 mounts /api/wiki/* with `actionsEnabledFromConfig(fs)`, `resolveHostAddresses`, global Origin guard (`reader.ts:779-782`), and `board.actions.enabled`; packages/kk-store/src/schema/index.ts:10-20 defines .works/kk.db tables for read-only kk-collect inbox queries; docs/00_ADR.md:1719 (ADR-042) mandates config vs works split; docs/00_ADR.md:2335-2345 (ADR-069) and docs/design/kk-desk-article-workbench.md lock the kk-desk storage and security contracts. Zero edits to apps/cli/src/board/itc.ts or .works/kk.db schema.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` after reparenting under `G8`. Verified `apps/cli/src/board/reader.ts:744-790` exposes `actionsEnabledFromConfig(fs)` and `resolveHostAddresses` directly — reuse both in `createDeskBoardHandler` instead of duplicating config/DNS helpers.

### Requirements

- [x] R1. Split storage per ADR-042: persist durable voice/style cards (styles.json) and active writing rules (rules.json) under ~/.config/kk/desk/, and disposable workbench state (items, productions, chat_messages, metrics, undo_log) in <works_dir>/kk-desk/desk.db (bun:sqlite WAL) plus files/ and articles/<slug>/ without modifying .works/kk.db.
- [x] R2. Implement field-level 3-way merge undo (revertField) over a 30-entry undo_log so reverting an earlier edit preserves concurrent asynchronous production completions.
- [x] R3. Mount /api/desk/* in apps/cli/src/board/reader.ts before workflow routes with read-only GET state/items/collect-inbox/insights/files and guarded POST ops/undo/capture-url/upload enforcing board.actions.enabled (403 when disabled), Origin/Host/CSRF checks, Zod mutation whitelists, DNS/IP SSRF blocking (assertPublicUrl), and realpath-jailed media serving.

### Acceptance Criteria

- [x] AC1 — ADR-042 storage split isolates durable voice config from disposable workbench state
- [x] AC2 — Three-way merge undo reverts an earlier edit without clobbering concurrent async completions
- [x] AC3 — Guarded /api/desk/* action plane enforces its security boundaries (403 when disabled, CSRF, Origin/Host, SSRF, realpath jail); `kk desk` CLI parity is 0496's deliverable
- [x] AC4 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Establish the deterministic storage, undo, security, and HTTP API foundation for kk-desk so all authoring, CLI, and Board UI features share one safe backend seam.
WHERE: new apps/cli/src/desk/{schemas.ts,config.ts,harvest.ts,collect-inbox.ts,style-presets.ts,index.ts}, new packages/kk-store/src/desk/{migrations.ts,undo.ts,store.ts}, new apps/cli/src/board/desk.ts (`createDeskBoardHandler`), additive route dispatch in apps/cli/src/board/reader.ts (right beside `/api/wiki/`, passing `allowActions = await actionsEnabledFromConfig(fs)` and `resolveDns: resolveHostAddresses`), new tests apps/cli/tests/{desk/harvest.test.ts,desk/config.test.ts,desk/schemas.test.ts,desk/style-presets.test.ts,desk/collect-inbox.test.ts,board/desk.test.ts} and packages/kk-store/tests/desk/{store.test.ts,undo.test.ts}.
**Storage-layer correction (implementation, 2026-12-06).** The DB half (`store.ts`/`undo.ts`/`migrations.ts`) lives in `packages/kk-store/src/desk/`, not `apps/cli/src/desk/`: the repo's `raw-sql-only-in-kk-store` and `ts-db-only-in-kk-store` rules (ADR-030) make any SQL or ts-db import outside the store package a gate error, so desk.db is a second store owned by the store package and `apps/cli` reaches it through `openDeskStore`. Test files mirror their source path (`tests/<dir>/<file>.test.ts`) because `require-corresponding-test` fails the pre-check otherwise.
Contracts: DeskConfigStore reads/writes ~/.config/kk/desk/{styles.json,rules.json} (merging 12 built-in bilingual style presets read-only); `openDeskStore` wraps <works_dir>/kk-desk/desk.db (WAL, own migration journal) with tables items, productions, chat_messages, metrics, undo_log; `revertField(before, after, current)` restores a field only while it still holds the edit's value and preserves a diverged one, bounded by DESK_UNDO_LIMIT (30) entries per item; `assertPublicUrl` resolves DNS via injected `resolveDns` (default `resolveHostAddresses`), reuses the wiki inbox's private-range policy, and `harvestPublicUrl` re-validates every redirect hop under a 2 MB / 15 s / 3-hop budget; collect-inbox reads .works/kk.db through the existing read-only `storeItems` projection.
Security: POST /api/desk/* fails closed with HTTP 403 when board.actions.enabled is false; relies on reader.ts global Origin guard plus Host/Origin match and `X-KK-Action: 1`; every body is parsed by a strict Zod schema under a 512 KB cap; file serving resolves realpath inside <works_dir>/kk-desk/{files,articles} and answers 403 on escape, 404 on absence; zero imports from vendors/ and zero edits to apps/cli/src/board/itc.ts.
Authority: ADR-030, ADR-035, ADR-042, ADR-069, docs/design/kk-desk-article-workbench.md §2–§3. Write failing tests first before implementation.

### Plan

1. Write failing tests in apps/cli/tests/desk-store.test.ts and apps/cli/tests/desk-security.test.ts covering ADR-042 path isolation, 3-way merge undo with concurrent image updates, SSRF IP/DNS blocking, disabled action plane 403, CSRF rejection, and realpath jail.
2. Implement apps/cli/src/desk/{schemas.ts,style-presets.ts,config.ts,undo.ts,store.ts,harvest.ts,collect-inbox.ts,index.ts}.
3. Implement apps/cli/src/board/desk.ts and wire /api/desk/* into apps/cli/src/board/reader.ts.
4. Run bun test on desk tests and bun run lint; verify git diff leaves kk-itc untouched.

### Solution

| File | Lines | What / why |
|------|-------|------------|
| `packages/kk-store/src/desk/migrations.ts` | 1–77 | `DESK_MIGRATIONS` — the frozen desk.db DDL (`items`, `productions`, `chat_messages`, `metrics`, `undo_log` + slug/metrics/undo indexes). Lives in the store package because `raw-sql-only-in-kk-store` (ADR-030) forbids SQL in `apps/cli`. |
| `packages/kk-store/src/desk/undo.ts` | 1–58 | `revertField(before, after, current)` — the 3-way rule: restore only while the field still holds what the edit wrote, so a concurrent production survives. `DESK_UNDO_LIMIT` (30) bounds the log. |
| `packages/kk-store/src/desk/store.ts` | 1–446 | `openDeskStore` + the `DeskStore` surface: WAL open, own migration journal, item CRUD with per-field undo recording (one `adapter.batch` per edit, pruned to 30), `revert`, productions, chat, metrics upsert. Lazy `@gobing-ai/ts-db` import so nothing else loads the SQLite driver. |
| `packages/kk-store/src/index.ts` | +13 | Barrel exports for the desk surface. |
| `apps/cli/src/desk/config.ts` | 1–172 | Durable half of ADR-042: `~/.config/kk/desk/{styles.json,rules.json}` (derived from `resolveKkConfigPath()`, never hard-coded), Zod-validated, fail-loud on a malformed file. |
| `apps/cli/src/desk/style-presets.ts` | 1–166 | 12 built-in bilingual presets (6 zh-CN / 6 en) + `styleCatalog` merge (same id overrides, new id appends; presets never written to disk). |
| `apps/cli/src/desk/harvest.ts` | 1–167 | `assertPublicUrl` reuses the wiki inbox SSRF policy (`validateInboxUrl`); `harvestPublicUrl` re-validates every redirect hop under a 2 MB / 15 s / 3-hop budget; `htmlToText` reduction. |
| `apps/cli/src/desk/collect-inbox.ts` | 1–70 | Read-only `kk-collect` supply through the existing `storeItems` projection; unavailable store degrades to `available:false`, never an empty inbox. |
| `apps/cli/src/desk/schemas.ts` | 1–98 | Strict Zod mutation whitelist (`ops` discriminated union, undo, capture-url, upload) + `MAX_DESK_BODY_BYTES` (512 KB); unknown keys are rejected, not ignored. |
| `apps/cli/src/desk/index.ts` | 1–49 | Barrel for the CLI-side seam. |
| `apps/cli/src/board/desk.ts` | 1–420 | `createDeskBoardHandler`: GET state/items/item/collect-inbox/insights/files; POST ops/undo/capture-url/upload. Fails closed (403) when `board.actions.enabled` is false, refuses cross-origin and Host≠Origin, requires `X-KK-Action: 1`, realpath-jails media (403 escape / 404 absent). |
| `apps/cli/src/board/reader.ts` | +19 | Mounts `/api/desk/*` ahead of the wiki routes, reusing `actionsEnabledFromConfig` + `resolveHostAddresses`; legacy `kk-itc` untouched. |
| `packages/kk-store/tests/desk/{store,undo}.test.ts` | 1–216, 1–29 | 16 tests: schema creation/idempotent open, item CRUD + undo window, the R8 concurrent-production revert, productions/chat/metrics; `revertField` structural-equality cases. |
| `apps/cli/tests/board/desk.test.ts`, `apps/cli/tests/desk/*.test.ts` | 295 + 261 | 32 tests: action-plane security (403/CSRF/Origin/Host/oversize/unknown key), full item lifecycle through the API, undo route, SSRF + redirect re-validation + size cap, durable-config isolation, preset merge, schema whitelist, inbox degradation. |

**Deviation from the task's Where list (recorded in `## Design`):** the DB half lives in `packages/kk-store/src/desk/`, not `apps/cli/src/desk/` — `raw-sql-only-in-kk-store` and `ts-db-only-in-kk-store` are error-severity gate rules, so desk.db is a second store owned by the store package. Test files mirror their source path because `require-corresponding-test` fails the pre-check otherwise.

**Not in this task:** Studio revision pipeline, bundle freeze, UI (0495–0497). `chat_messages` stores turns and their `patch_json`; applying a patch is 0495's job.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-store/src/desk/migrations.ts:1` (desk.db DDL), `packages/kk-store/src/desk/store.ts:194` (openDeskStore over `<works_dir>/kk-desk/desk.db`), `apps/cli/src/desk/config.ts:67` (durable `~/.config/kk/desk` root), `apps/cli/tests/desk/config.test.ts:26` (split asserted: styles.json under the config dir, nothing in the works root), `apps/cli/tests/desk/collect-inbox.test.ts:23` (`.works/kk.db` untouched, read-only) |
| R2 | MET | `packages/kk-store/src/desk/undo.ts:55` (revertField 3-way rule), `packages/kk-store/src/desk/store.ts:312` (revert reads the live column), `packages/kk-store/tests/desk/store.test.ts:139` (title edit reverted while the completed production keeps `outputJson`), `packages/kk-store/tests/desk/store.test.ts:166` (diverged field kept) |
| R3 | MET | `apps/cli/src/board/desk.ts:93` (handler), `apps/cli/src/board/reader.ts:806` (mount), `apps/cli/src/board/desk.ts:281` (403 when disabled), `apps/cli/src/board/desk.ts:411` (`X-KK-Action`), `apps/cli/src/board/desk.ts:125` (realpath jail), `apps/cli/tests/board/desk.test.ts:150` (full item lifecycle through the API), `apps/cli/tests/board/desk.test.ts:262` (403/CSRF/Origin/Host) |
| AC1 — ADR-042 storage split isolates durable voice config from disposable workbench state | MET | `apps/cli/tests/desk/config.test.ts:26` (`test`), `packages/kk-store/tests/desk/store.test.ts:60` (`test`) |
| AC2 — Three-way merge undo reverts an earlier edit without clobbering concurrent async completions | MET | `packages/kk-store/tests/desk/store.test.ts:139` (`test`), `packages/kk-store/tests/desk/undo.test.ts:7` (`test`) |
| AC3 — Guarded /api/desk/* action plane enforces its security boundaries (403 when disabled, CSRF, Origin/Host, SSRF, realpath jail); `kk desk` CLI parity is 0496's deliverable | MET | `apps/cli/tests/board/desk.test.ts:167` (`test`) — 403 when disabled, CSRF refusal, Origin/Host mismatch, realpath jail; `apps/cli/tests/desk/harvest.test.ts:17` (`test`) — SSRF |
| AC4 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403 | MET | `apps/cli/tests/desk/harvest.test.ts:17` (`test`), `apps/cli/tests/board/desk.test.ts:167` (`test`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC4 MET, no open P1–P2 finding.

## Findings

**P2 — Upload bytes bypass the FileSystem seam.** `apps/cli/src/board/desk.ts:398` writes with `Bun.file(target).write(bytes)`. The ts-runtime seam is text-only, so binary has nowhere else to go, and the path stays inside the sanitized jail; the repo's precedent (`wiki.ts`, `reader.ts`) also reads binary through `Bun.file`. Disposition: accepted for 0494, with the file-name sanitizer (`safeFileName`) and the item-scoped directory as the compensating control. Follow-up: give desk binary IO one dedicated module if G861 moves media into the wiki vaults.

**P3 — An oversized body was buffered before the cap check.** Fixed in this pass: `readBody` now refuses on `content-length` first and keeps the post-read byte check as the authority for chunked bodies (`apps/cli/src/board/desk.ts:262`).

**P3 — A GET can create the workbench database.** `GET /api/desk/state` opens (and therefore creates) `<works_dir>/kk-desk/desk.db`. This is intended — the workbench exists on first open — but it means a read route has a write side effect. Documented at `store()`; no change.

**P3 — `metric.upsert` does not verify the item exists.** Account-level rows legitimately carry an empty `item_id`, so the check cannot be blanket; a metric for a deleted item stays orphaned. Accepted (metrics are disposable analytics, and 0504 owns the importer contract).

**P3 — Duplicate WBS in the corpus blocks CLI addressing.** `spur task path 0493` resolves to `0493_bootstrap-musetalk-…`, shadowing `0493_backfill-…`; the dead-citation repair for the shadowed file had to be a direct edit (disclosed in the batch report). Not this task's scope; filed as an observation.

**P3 — AC3 over-scoped its task.** The AC originally read "kk desk CLI parity and guarded /api/desk/* action plane …", but the task's Requirements are R1–R3 and the `kk desk` noun is task 0496's deliverable. The AC was narrowed to what this task guarantees, naming 0496 for the CLI half, and the task now declares `ac_altitude: task-local` so the DD-09 feature-subset rule does not demand a feature ship criterion the task deliberately does not carry.

## Disposition (review coordinator)

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)
- 2026-12-06T21:13:02.156Z todo → wip (system)
- 2026-12-06T21:59:44.818Z wip → testing (system)
- 2026-12-06T21:59:45.720Z testing → done (system)

