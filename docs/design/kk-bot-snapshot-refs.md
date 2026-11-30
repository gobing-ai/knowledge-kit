---
name: Structured page snapshot, element ref map, and OOPIF iframe support
kind: design
status: superseded
feature_id: A25
created_at: 2026-11-30
updated_at: 2026-11-30
---

# Structured page snapshot, element ref map, and OOPIF iframe support

> **Superseded (2026-11-30) — do not implement from this file.** This is the pre-implementation draft;
> the shipped seam is `docs/04_DESIGN.md` §1.12 (the `bot-snapshot` bullet) and §1.13 (snapshot/ref
> steps), with the decisions in ADR-038's 2026-11-30 amendment. Shapes below that differ from the
> tree: the identity type is `SnapshotRefIdentity` (`{frameId, backendNodeId, documentId}`, captured
> nodes extend it as `SnapshotNode`), the signature is `resolveSnapshotRef(page, ref, {registry})`
> returning page-level centre coordinates, and a same-process iframe is read from its ancestor's CDP
> session scoped by `frameId` rather than through a per-frame session.

Design for feature **A25**, absorbing proven snapshot/ref-map/OOPIF patterns from `vendors/ego-lite` (`ref-map.ts`, `page-ref-registry.ts`, `browser-runtime.ts`) into `@gobing-ai/publish-harness` without requiring a custom Chromium binary.

## 1. Snapshot & Ref Registry (`packages/publish-harness/src/bot-snapshot.ts`)

- Export subpath `@gobing-ai/publish-harness/bot-snapshot` in `packages/publish-harness/package.json`. Keep `browser.ts` one-way (does not import `bot-snapshot.ts`).
- **Types:**
  - `SnapshotRefEntry`: `{ refId: string; backendNodeId: number; role: string; name?: string; frameId: string; frameUrl?: string; documentId?: string; active: boolean }`
  - `RefMap` + `parseRef(input: string): string | null` accepting `@3`, `ref=3`, `e3`, or `3` (canonical numeric string).
  - `PageRefRegistry`: per-target ref store with `replace(targetId, entries)`, `merge(targetId, entries)`, `invalidateChangedDocuments(targetId, activeDocIds)`, `get(targetId, refInput)`. Retains `refId` for unchanged `(frameId, backendNodeId, documentId)` identities across snapshots and invalidates stale documents on navigation.
  - `StructuredSnapshotResult`: `{ text: string; refs: SnapshotRefEntry[]; truncated: boolean; frameCount: number }`
- **Capture algorithm (`captureStructuredSnapshot(page, options?)`):**
  - Default caps: `maxNodes = 2000`, `maxBytes = 256 * 1024`, `maxFrameDepth = 4`.
  - Uses Playwright `page.frames()` + CDP `context.newCDPSession(frame)` (which transparently attaches to both same-process iframes and cross-origin OOPIF targets in Playwright 1.55.0) to call `Accessibility.getFullAXTree` and `DOM.getDocument({ depth: 0 })` (for `documentId` / `frameId`).
  - Filters ignored/anonymous nodes, indents tree lines by depth, embeds child iframe subtrees inline under their owning iframe node, and assigns/preserves refs via `PageRefRegistry`.
- **Ref resolution (`resolveSnapshotRef(page, registry, targetId, refInput)`):**
  - Looks up the active `SnapshotRefEntry`, locates the matching `Frame` by `frameId`/`frameUrl`, opens a CDP session on that frame, resolves `backendNodeId` via `DOM.resolveNode` + `DOM.getBoxModel` / `ElementHandle`, and throws `BotError('browser', ...)` when stale or detached.

## 2. Integration into `kk bot plan` and `kk bot replay`

- **`packages/publish-harness/src/bot-collection.ts`:**
  - Widen `extract.format` to `'html' | 'text' | 'snapshot'` and `BotCollectionArtifact.kind` to `'request' | 'response' | 'html' | 'text' | 'snapshot'`.
  - Maintain one `PageRefRegistry` per `runBotCollection` invocation; allow `click` and `wait` steps to specify `{ selector?: string; ref?: string }` (mutually exclusive — reject both or neither at plan validation time with `BotError('usage')`).
  - `extract` with `format: 'snapshot'` returns the compact text snapshot as `body` (capped by `MAX_ARTIFACT_BYTES`) and populates the run's `PageRefRegistry` for subsequent `click`/`wait` ref steps.
- **`packages/publish-harness/src/bot-replay.ts`:**
  - Support optional `ref` and `frameUrl` lookup fallback in `replayBot()` using `bot-snapshot.ts` when a recorded step targets an iframe or ref-resolved control.
- **CLI & Docs:**
  - Update `apps/cli/src/bot-plan.ts` decoder to accept `format: 'snapshot'` and `ref` on `click`/`wait`.
  - Update `docs/04_DESIGN.md` §1.12/§1.13 in the same commit (T3).
