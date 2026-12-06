---
schema_version: 1
name: Desk storage, 3-way merge undo, voice config, and guarded /api/desk backend
status: todo
template: feature-impl
created_at: 2026-12-06T08:02:25.509Z
updated_at: "2026-12-06T19:32:47.179Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - board
  - storage
  - security
  - Q
estimate_hours: 8

---

## 0494. Desk storage, 3-way merge undo, voice config, and guarded /api/desk backend

### Background

Implements R2 (ADR-042 storage split), R8 (3-way merge undo), R11 (guarded /api/desk/* security boundary), and R12 (SSRF & disabled action-plane refusal) for feature G86 (Media Desk). Current-tree premises: apps/cli/src/board/reader.ts:736-799 mounts /api/wiki/* with `actionsEnabledFromConfig(fs)`, `resolveHostAddresses`, global Origin guard (`reader.ts:779-782`), and `board.actions.enabled`; packages/kk-store/src/schema/index.ts:10-20 defines .works/kk.db tables for read-only kk-collect inbox queries; docs/00_ADR.md:1719 (ADR-042) mandates config vs works split; docs/00_ADR.md:2335-2345 (ADR-069) and docs/design/kk-desk-article-workbench.md lock the kk-desk storage and security contracts. Zero edits to apps/cli/src/board/itc.ts or .works/kk.db schema.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` after reparenting under `G8`. Verified `apps/cli/src/board/reader.ts:744-790` exposes `actionsEnabledFromConfig(fs)` and `resolveHostAddresses` directly — reuse both in `createDeskBoardHandler` instead of duplicating config/DNS helpers.

### Requirements

- [ ] R1. Split storage per ADR-042: persist durable voice/style cards (styles.json) and active writing rules (rules.json) under ~/.config/kk/desk/, and disposable workbench state (items, productions, chat_messages, metrics, undo_log) in <works_dir>/kk-desk/desk.db (bun:sqlite WAL) plus files/ and articles/<slug>/ without modifying .works/kk.db.
- [ ] R2. Implement field-level 3-way merge undo (revertField) over a 30-entry undo_log so reverting an earlier edit preserves concurrent asynchronous production completions.
- [ ] R3. Mount /api/desk/* in apps/cli/src/board/reader.ts before workflow routes with read-only GET state/items/collect-inbox/insights/files and guarded POST ops/undo/capture-url/upload enforcing board.actions.enabled (403 when disabled), Origin/Host/CSRF checks, Zod mutation whitelists, DNS/IP SSRF blocking (assertPublicUrl), and realpath-jailed media serving.

### Acceptance Criteria

- [ ] AC1 — ADR-042 storage split isolates durable voice config from disposable workbench state
- [ ] AC2 — Three-way merge undo reverts an earlier edit without clobbering concurrent async completions
- [ ] AC3 — kk desk CLI parity and guarded /api/desk/* action plane enforce security boundaries
- [ ] AC4 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403

```gherkin
Scenario: R2 — ADR-042 storage split isolates durable voice config from disposable workbench state
  Given a configured KK config directory and works_dir
  When kk-desk initializes its storage and saves a custom voice card, an active writing rule, and an article item
  Then durable voice cards and active rules persist under ~/.config/kk/desk/
  And workbench items, chat history, schedules, metrics, undo records, and article runs persist under <works_dir>/kk-desk/ without modifying .works/kk.db

Scenario: R8 — Three-way merge undo reverts an earlier edit without clobbering concurrent async completions
  Given an item whose title or article is edited while an asynchronous image generation job is still running
  When the image generation completes and persists its output and the operator subsequently invokes undo for the earlier edit
  Then the earlier text mutation is reverted while the newly completed image output is preserved intact

Scenario: R12 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403
  Given a URL harvest request targeting localhost or a private IP range, or a /api/desk/* POST mutation when board.actions.enabled is false
  When the request reaches the kk-desk backend
  Then private or loopback URLs are rejected before any outbound fetch and disabled action-plane mutations fail closed with HTTP 403
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Establish the deterministic storage, undo, security, and HTTP API foundation for kk-desk so all authoring, CLI, and Board UI features share one safe backend seam.
WHERE: new apps/cli/src/desk/{schemas.ts,config.ts,store.ts,undo.ts,harvest.ts,collect-inbox.ts,style-presets.ts,index.ts}, new apps/cli/src/board/desk.ts (`createDeskBoardHandler`), additive route dispatch in apps/cli/src/board/reader.ts (right beside `/api/wiki/` at `reader.ts:783-790`, passing `allowActions = await actionsEnabledFromConfig(fs)` and `resolveDns: resolveHostAddresses`), new tests apps/cli/tests/{desk-store.test.ts,desk-security.test.ts}.
Contracts: DeskConfigStore reads/writes ~/.config/kk/desk/{styles.json,rules.json} (merging 12+ built-in bilingual style presets read-only); DeskDb wraps <works_dir>/kk-desk/desk.db with serialized transactions and tables items, productions, chat_messages, metrics, undo_log; revertField(before, after, current) restores keys where deepEqual(current[k], after[k]) and preserves diverged keys; assertPublicUrl resolves DNS via injected `resolveDns` (default `resolveHostAddresses`) and rejects loopback/RFC1918/link-local/ULA/IPv4-mapped-IPv6 plus re-validates redirects with size/timeout caps; collect-inbox opens .works/kk.db read-only and returns recent labeled items.
Security: POST /api/desk/* fails closed with HTTP 403 when board.actions.enabled is false; relies on reader.ts global Origin guard (`reader.ts:779-782`) plus Host/Origin match and `X-KK-Action: 1`; file serving resolves realpath inside <works_dir>/kk-desk/{files,articles} and rejects escapes; zero imports from vendors/ and zero edits to apps/cli/src/board/itc.ts.
Authority: ADR-035, ADR-042, ADR-069, docs/design/kk-desk-article-workbench.md §2–§3. Write failing tests first before implementation.

### Plan

1. Write failing tests in apps/cli/tests/desk-store.test.ts and apps/cli/tests/desk-security.test.ts covering ADR-042 path isolation, 3-way merge undo with concurrent image updates, SSRF IP/DNS blocking, disabled action plane 403, CSRF rejection, and realpath jail.
2. Implement apps/cli/src/desk/{schemas.ts,style-presets.ts,config.ts,undo.ts,store.ts,harvest.ts,collect-inbox.ts,index.ts}.
3. Implement apps/cli/src/board/desk.ts and wire /api/desk/* into apps/cli/src/board/reader.ts.
4. Run bun test on desk tests and bun run lint; verify git diff leaves kk-itc untouched.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)

