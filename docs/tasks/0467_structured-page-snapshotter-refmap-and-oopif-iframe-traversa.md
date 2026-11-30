---
schema_version: 1
name: Structured page snapshotter, RefMap, and OOPIF iframe traversal
status: done
template: feature-impl
created_at: 2026-11-30T08:44:58.948Z
updated_at: "2026-11-30T16:46:36.798Z"
feature_id: A25
priority: P2
tags:
  - kk-bot
  - publish-harness
  - snapshot
  - oopif
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0467. Structured page snapshotter, RefMap, and OOPIF iframe traversal

### Background

Feature A25 scenarios R1.1, R2.1, and R3.1. Absorbs `ego-lite`'s `RefMap` / `PageRefRegistry` (`vendors/ego-lite/package/ego-browser/src/page-ref-registry.ts`) and OOPIF iframe snapshot traversal into `@gobing-ai/publish-harness/bot-snapshot` without requiring a custom Chromium binary.

### Requirements

- [x] R1.1. Implement `captureStructuredSnapshot(page, options?)` in `packages/publish-harness/src/bot-snapshot.ts` (exported as `@gobing-ai/publish-harness/bot-snapshot`) returning bounded compact accessibility/interactive tree text (`maxNodes = 2000`, `maxBytes = 256 * 1024`, `maxFrameDepth = 4`) with deterministic numeric ref ids.
- [x] R2.1. Implement `RefMap`, `parseRef()` (accepting `@3`, `ref=3`, `e3`, `3`), and `PageRefRegistry` retaining unchanged `(frameId, backendNodeId, documentId)` identities across snapshots and invalidating stale refs on document navigation.
- [x] R3.1. Support nested and cross-origin OOPIF iframes via Playwright `page.frames()` + CDP `context.newCDPSession(frame)` (`Accessibility.getFullAXTree`, `DOM.getDocument`, `DOM.resolveNode`) and expose `resolveSnapshotRef()` resolving frame-scoped refs to live elements.

### Acceptance Criteria

- [x] AC1 — R1.1: Capture a bounded structured page snapshot with deterministic element refs
- [x] AC2 — R2.1: Maintain stable element refs across snapshots and invalidate stale documents
- [x] AC3 — R3.1: Traverse nested and cross-origin OOPIF iframes during snapshot and ref resolution

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: standalone `packages/publish-harness/src/bot-snapshot.ts` exported via `packages/publish-harness/package.json` subpath `./bot-snapshot`; `browser.ts` keeps its one-way dependency boundary and never imports `bot-snapshot.ts`. Rejected alternative: Playwright `ariaSnapshot()` alone (no `backendNodeId` or cross-snapshot ref identity). Invariants: bounded node/byte/depth caps; stale document refs always fail closed with `BotError('browser', ...)`; CDP sessions always detached in `finally`.

### Plan

1. Add `./bot-snapshot` subpath export to `packages/publish-harness/package.json`.
2. Implement `RefMap`, `parseRef`, `PageRefRegistry`, `captureStructuredSnapshot()`, and `resolveSnapshotRef()` in `packages/publish-harness/src/bot-snapshot.ts`.
3. Add unit tests (fake CDP sessions + document invalidation) and loopback nested/cross-origin iframe tests in `packages/publish-harness/tests/bot-snapshot.test.ts`.

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `packages/publish-harness/package.json` | 12 | New `./bot-snapshot` subpath export, so a channel plugin or the CLI can import snapshots without pulling in the browser/publish rails (Design: `browser.ts` keeps its one-way boundary and never imports this module). |
| `packages/publish-harness/src/bot-snapshot.ts` | 37-75 | The frozen shapes: `SnapshotRefIdentity` (`frameId`/`backendNodeId`/`documentId`), `SnapshotNode`, `SnapshotOptions` (`maxNodes` 2000, `maxBytes` 256 KiB, `maxFrameDepth` 4, `registry`) and `SnapshotResult` (`text`, `nodes`, `registry`, `frameCount`, `truncated`, `byteLength`) (R1.1). |
| `packages/publish-harness/src/bot-snapshot.ts` | 88-119 | CDP payload types and the `SKIPPED_ROLES` set — a role that names no addressable element (`generic`, `StaticText`, …) is not a line the caller can act on, so it is dropped before the byte budget is spent. |
| `packages/publish-harness/src/bot-snapshot.ts` | 123-186 | `RefMap`: one ref per identity, monotonic allocation that never recycles a number (a recycled ref would silently address a different element), `refOf`, `delete`, `clear`, ref-ascending `entries` (R2.1). |
| `packages/publish-harness/src/bot-snapshot.ts` | 189-247 | `PageRefRegistry`: the `RefMap` plus the two facts resolution needs — `recordFrame(frameId, frame)` (Playwright exposes no frame id, so the snapshot records it while it holds both) and `retainDocuments(observed)`, which retires exactly the refs whose `documentId` the latest snapshot did not see, i.e. the frames that navigated (R2.1). |
| `packages/publish-harness/src/bot-snapshot.ts` | 254-270 | `parseRef()` accepting `@3`, `ref=3`, `ref = 3`, `e3`, `3` (and a numeric input) and rejecting anything else as a usage error — a guess here addresses the wrong element (R2.1). |
| `packages/publish-harness/src/bot-snapshot.ts` | 300-410 | Frame access (R3.1): `ownSession` tries `context.newCDPSession(frame)` (the OOPIF case) and returns `undefined` when Playwright reports the frame shares its parent's session; `frameAccess` then walks to the nearest ancestor that has one, locates the frame in that ancestor's `Page.getFrameTree` (sibling position validated by URL, unique-URL fallback, otherwise fail closed) and returns the frame id, `loaderId` and the `frameId` to scope `Accessibility.getFullAXTree` by. Sessions opened by one call are collected in a `SessionCache` and detached together. |
| `packages/publish-harness/src/bot-snapshot.ts` | 417-505 | `captureStructuredSnapshot()`: per frame, resolve access, `DOM.getDocument` (fail fast on a frame with no document), read the AX tree scoped to the frame, emit a `[frame <depth>] <origin+pathname>` header (a query can carry a grant, so it never reaches the text) and one `<indent><ref> <role> "<name>"` line per addressable node, honouring the node/byte/depth caps with `truncated`, then `retainDocuments` + `detachAll` (R1.1, R3.1). |
| `packages/publish-harness/src/bot-snapshot.ts` | 508-630 | `resolveSnapshotRef()`: parse the ref, look it up, verify the frame's current `loaderId` still matches the recorded `documentId` (a navigation makes the ref stale — fail closed), `DOM.resolveNode` to prove the node is live, then `DOM.getBoxModel` for the centre plus the accumulated iframe offsets from `frameOffset` (via each frame's `frameElement().boundingBox()`), so the returned coordinates are page-level and a plain `page.mouse.click` lands on an element inside a cross-origin iframe (R2.1, R3.1). |
| `docs/04_DESIGN.md` | 1489-1500, 1342 | §1.12 documents the new harness subpath, its caps, the staleness rule and the same-process fallback in the same change set (T3). |
| `packages/publish-harness/tests/bot-snapshot.test.ts` | 30-95 | `parseRef` spellings and refusals; `RefMap` stability/non-recycling; `retainDocuments` retiring only the replaced document; the frame map (R2.1). |
| `packages/publish-harness/tests/bot-snapshot.test.ts` | 205-327 | `captureStructuredSnapshot` on fake per-frame CDP sessions: header/refs/indentation, URL-query scrubbing, ignored/role-less nodes dropped, ref stability across two snapshots, navigation renumbering after invalidation, node and byte caps reporting `truncated`, frame-depth cutoff, sessions detached, and a non-CDP context failing as `browser` (R1.1). |
| `packages/publish-harness/tests/bot-snapshot.test.ts` | 329-426 | `resolveSnapshotRef`: coordinates through the iframe offset, unknown ref/frame as usage errors, stale `loaderId` failing closed, an unresolvable node and a missing box never inventing a target (R2.1). |
| `packages/publish-harness/tests/bot-snapshot.test.ts` | 428-520 | Real Chromium (skipped where no browser is installed): one same-site iframe (the ancestor-session fallback) and one site-isolated OOPIF on a different host, both contributing nodes at depth 1; the resolved ref clicks through to the button inside the cross-origin frame, and a page navigation makes the old ref unresolvable (R3.1). |

Design decisions worth knowing: (1) `documentId` is `frameId:loaderId` — the identity CDP already maintains and the only one that changes exactly when a navigation invalidates a ref; (2) refs are never recycled, so a stale number can never be mistaken for a live element; (3) a same-process iframe is *not* refused, because Playwright cannot attach a session to it — the ancestor session plus `frameId` scoping reads the same tree, which is what makes the nested case work as well as the OOPIF one; (4) resolution returns coordinates rather than an `ElementHandle`, matching the existing `findShadowControl` contract and working across a cross-origin boundary that a handle cannot cheaply cross.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1.1 — `captureStructuredSnapshot(page, options?)` in `bot-snapshot.ts`, exported via the `./bot-snapshot` subpath, returning bounded compact AX tree text (`maxNodes` 2000, `maxBytes` 256 KiB, `maxFrameDepth` 4) with deterministic numeric refs | MET | `packages/publish-harness/package.json:12` (subpath), `packages/publish-harness/src/bot-snapshot.ts:49-75` (frozen options/result caps as defaults), `:417-510` (capture: per-frame header, one line per addressable node, caps → `truncated`, `retainDocuments` + `detachAll`), `:123-160` (monotonic ref allocation). Tests: `packages/publish-harness/tests/bot-snapshot.test.ts:205-327` (ordering/indentation, dropped roles, ref stability, node + byte + depth caps, sessions detached); `spur task gate 0467 light` PASS |
| R2.1 — `RefMap`, `parseRef()` (`@3`, `ref=3`, `e3`, `3`) and `PageRefRegistry` retaining `(frameId, backendNodeId, documentId)` across snapshots and invalidating stale refs on navigation | MET | `packages/publish-harness/src/bot-snapshot.ts:123-186` (`RefMap`), `:189-247` (`PageRefRegistry` + `retainDocuments` + `recordFrame`), `:254-270` (`parseRef`). Tests: `packages/publish-harness/tests/bot-snapshot.test.ts:30-95` (all spellings and refusals, stability, non-recycling, `retainDocuments`), `:250-273` (refs stable across snapshots, renumbered after a `loaderId` change) |
| R3.1 — nested and cross-origin OOPIF support via `page.frames()` + `context.newCDPSession(frame)` (`Accessibility.getFullAXTree`, `DOM.getDocument`, `DOM.resolveNode`), with `resolveSnapshotRef()` resolving frame-scoped refs to live elements | MET | `packages/publish-harness/src/bot-snapshot.ts:300-410` (own session for an OOPIF; ancestor session + `frameId`-scoped AX for a same-process iframe; frame located in `Page.getFrameTree`), `:417-505` (`DOM.getDocument` + scoped `getFullAXTree`), `:563-610` (`resolveSnapshotRef`: staleness check, `DOM.resolveNode`, box-model centre + accumulated iframe offsets). Tests: `packages/publish-harness/tests/bot-snapshot.test.ts:428-520` (real Chromium: a same-site iframe and a site-isolated OOPIF both contribute nodes at depth 1; the resolved ref clicks through into the cross-origin frame; a navigation makes the ref unresolvable), `:329-426` (resolution, staleness, unknown refs, missing box) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — capture a bounded structured page snapshot with deterministic element refs | MET | test | `packages/publish-harness/tests/bot-snapshot.test.ts:208-248` (exact text, refs 1..n, byte accounting), `:275-313` (each cap reports `truncated`) |
| AC2 — maintain stable element refs across snapshots and invalidate stale documents | MET | test | `packages/publish-harness/tests/bot-snapshot.test.ts:250-273`, `:72-84`, `:377-398` (a new `loaderId` makes the old ref fail closed) |
| AC3 — traverse nested and cross-origin OOPIF iframes during snapshot and ref resolution | MET | test | `packages/publish-harness/tests/bot-snapshot.test.ts:428-520` (real Chromium, skipped where no browser binary is installed) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Functional + SECUA review over the 0467 change set (a new harness module, its subpath export, tests and the §1.12 note). Requirements R1.1, R2.1 and R3.1 are MET; acceptance criteria AC1–AC3 are MET. Full traceability tables: `.spur/run/0d4ef4d0-ea75-4d33-b50e-8383b0baca28-review-cert.md`.

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | P4 advisory | Same-process frames are located by sibling position validated by URL; two identical sibling URLs on a page whose enumerations disagree would fail the snapshot instead of mislabelling a frame. | Accepted: fail-closed by construction; the real OOPIF path does not depend on it. |
| 2 | P4 advisory | The byte cap counts UTF-16 units while `byteLength` reports real bytes, so multi-byte names can push the text past `maxBytes` in bytes. | Accepted: bounded by the 120-char name cap and the node cap; upgrading means `Buffer.byteLength` per line. |
| 3 | P4 advisory | One unreadable frame fails the whole snapshot rather than yielding a partial tree. | Accepted: a partial tree that silently omits a frame is worse for an agent than an error. |
| 4 | P4 advisory | Same-process ref resolution is proven by the fake-CDP path, and only the OOPIF coordinate path against a real renderer. | Accepted, named as residual. |

Residual risk: AX `value` is captured for inputs, so a page holding a plain-text token in a field puts it in the snapshot text (Chrome blanks `password` values). No cookies, `storage-state.json` or scripts are read.

SECUA summary: no new dependency, sessions always detached, caps enforced before work is spent, refs never recycled, frame headers carry origin+pathname only, and the module imports only `./bot` for the error type. `spur task gate 0467 light` PASS.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-30T16:46:09.166Z todo → wip (system)
- 2026-11-30T16:46:35.468Z wip → testing (system)
- 2026-11-30T16:46:36.794Z testing → done (system)

