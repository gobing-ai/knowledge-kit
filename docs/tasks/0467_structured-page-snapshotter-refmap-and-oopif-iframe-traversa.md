---
schema_version: 1
name: Structured page snapshotter, RefMap, and OOPIF iframe traversal
status: todo
template: feature-impl
created_at: 2026-11-30T08:44:58.948Z
updated_at: "2026-11-30T08:44:59.006Z"
feature_id: A25
priority: P2
tags:
  - kk-bot
  - publish-harness
  - snapshot
  - oopif
estimate_hours: 6

---

## 0467. Structured page snapshotter, RefMap, and OOPIF iframe traversal

### Background

Feature A25 scenarios R1.1, R2.1, and R3.1. Absorbs `ego-lite`'s `RefMap` / `PageRefRegistry` (`vendors/ego-lite/package/ego-browser/src/page-ref-registry.ts`) and OOPIF iframe snapshot traversal into `@gobing-ai/publish-harness/bot-snapshot` without requiring a custom Chromium binary.

### Requirements

- [ ] R1.1. Implement `captureStructuredSnapshot(page, options?)` in `packages/publish-harness/src/bot-snapshot.ts` (exported as `@gobing-ai/publish-harness/bot-snapshot`) returning bounded compact accessibility/interactive tree text (`maxNodes = 2000`, `maxBytes = 256 * 1024`, `maxFrameDepth = 4`) with deterministic numeric ref ids.
- [ ] R2.1. Implement `RefMap`, `parseRef()` (accepting `@3`, `ref=3`, `e3`, `3`), and `PageRefRegistry` retaining unchanged `(frameId, backendNodeId, documentId)` identities across snapshots and invalidating stale refs on document navigation.
- [ ] R3.1. Support nested and cross-origin OOPIF iframes via Playwright `page.frames()` + CDP `context.newCDPSession(frame)` (`Accessibility.getFullAXTree`, `DOM.getDocument`, `DOM.resolveNode`) and expose `resolveSnapshotRef()` resolving frame-scoped refs to live elements.

### Acceptance Criteria

- [ ] AC1 — R1.1: Capture a bounded structured page snapshot with deterministic element refs
- [ ] AC2 — R2.1: Maintain stable element refs across snapshots and invalidate stale documents
- [ ] AC3 — R3.1: Traverse nested and cross-origin OOPIF iframes during snapshot and ref resolution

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
