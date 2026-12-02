---
schema_version: 1
name: Upload and review files in the guarded wiki inbox
status: done
template: feature-impl
created_at: 2026-12-01T16:56:53.792Z
updated_at: "2026-12-02T17:35:43.664Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - board
estimate_hours: 8

dependencies: ["0483", "0484"]
done_forced: "false"
done_reason: unforced close
---

## 0485. Upload and review files in the guarded wiki inbox

### Background

Implements R4 — Upload and review files through the existing guarded wiki inbox. This task extends the shipped I2 wiki inbox. It does not build a new app or reader. Depends on 0483 and 0484, and transitively on 0482 and I2. E8 D1 L3 C2 R1.

Current-tree premises (verified 2026-12-01 at a03b3a17):
- `createWikiBoardActions` (`apps/cli/src/board/wiki-actions.ts:86`) handles only POSTs:
  - `inbox/capture` (url/text JSON), `inputs/:id/retry` and `proposals/:id/review`, all under `/api/wiki/vaults/:vaultId/`.
  - Guards: `allowActions`, and `isSameOriginAllowed` (`:77`), which **accepts a request with no Origin header**.
  - It reads the whole body with `req.text()` capped at 256 KiB (`:111`) **before** routing.
  - It launches digestion only through an optional `onLaunchDigest` callback.
  - It uses **no** `action-plane.ts` preview token or `X-KK-Action` header. Those belong to executor launches (`action-plane.ts:29-33`, tokens bound to `sha256(kind+argv)`).
- `apps/cli/src/board/reader.ts` imports neither `createWikiBoardReader` nor `createWikiBoardActions`, and no kk config produces `WikiBoardVaultConfig[]`. In the live Board, `/api/modules/kk-wiki/api/wiki/*` therefore does not answer, and `onLaunchDigest` is never wired. This is the same I2 defect that blocks I3 0480.
- The Board wiki module (`apps/board/src/wiki/index.tsx:44,69`) calls `fetch` directly through its own `moduleApiRoot()`. It does not use `BoardClient` from `apps/board/src/shared/api.ts`.
- `apps/cli` cannot import `plugins/kk/scripts` (`apps/cli/src/board/day.ts:307-309` documents the boundary). Capability probes owned by 0483/0484 stage modules must therefore be reached through `kk stage run`.

**Refine corrections (2026-12-01)**
1. Routes are `/api/wiki/vaults/:vaultId/...`, not `/api/vaults/...`.
2. Dropped the "extend the existing action preview with a one-use token". The wiki inbox has no preview or token, and the action-plane token is argv-bound. The hash and size binding is carried by request headers that the server checks against streamed bytes. CSRF protection comes from a required `X-KK-Action: 1` header plus a **required**, exactly matching Origin on the upload route. A replay of identical bytes deduplicates by `inputId` and cannot replay an applied proposal.
3. The upload route must be matched before the generic 256 KiB `req.text()` read. Otherwise every upload is refused as `wiki.body.too_large`.
4. The upload helper lives in the wiki module, reusing `moduleApiRoot()`, not `BoardClient` (the wiki module does not use it).
5. Capabilities are read by running `kk stage run wiki-normalize-probe`, with a 10 s timeout and a 60 s cache, because apps/cli cannot import stage scripts.
6. **Blocked upstream.** E2E acceptance needs the wiki reader/actions mounted in `reader.ts` with a configured vault list and a real `onLaunchDigest`. That needs an I2 follow-up task, which awaits the operator's decision. Plan step 0 blocks on it.

### Requirements

- [x] R1. Add a guarded raw-byte upload route and a capabilities route to the existing configured-vault wiki inbox. Upload requires `allowActions`, an exact Origin, and `X-KK-Action: 1`. The declared name, kind, size and SHA-256 headers are verified against independently streamed bytes before custody.
- [x] R2. Expose accessible file selection, real byte progress with cancel, per-kind capability state, asynchronous status and retry, and source-locator review. All of this goes through the existing inbox panel and the existing proposal review controls.
- [x] R3. Reject unauthorized, cross-origin, headerless, mismatched, oversized and path-injecting uploads without launching a normalizer or mutating a page. A launch failure keeps the original plus a failed attempt that can be retried. Wiki pages change only through the explicit proposal review and apply.

### Acceptance Criteria

- [x] AC1 — Upload and review files through the existing guarded wiki inbox

```gherkin
Scenario: AC1 — Upload and review files through the existing guarded wiki inbox (req: R1; R2; R3)
    Given the I2 inbox with configured vault identity and file normalization capabilities
    When a user selects a file and submits its authorized upload
    Then action controls bind the independently checked file hash and byte count before durable capture and asynchronous digestion
    And progress, capability failures, original evidence and retries are visible with keyboard accessible controls
    And user supplied paths, arbitrary backends and unauthorized or mismatched uploads launch no normalizer and mutate no wiki page
```

Verification: task-owned temporary-vault E2E replay and concrete retained artifacts; recognition success requires real provisioned backends, not mocked converter output.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:58:21.821Z

- Closed: I4 extends completed I2 capture/digest/inbox contracts; external entry prerequisites are 0475/0476/0478, with local task ordering recorded through Spur.
- Closed: formats, byte/page/pixel/duration/output limits and original/source-locator storage follow ADR-064 and docs/design/kk-wiki-file-media-intake.md.
- Closed: local-only Poppler/Tesseract and the discovered existing caption-worker CLI; no cloud fallback, automatic tool/model provisioning or model imports into kk-wiki.
- Closed: absent tools/language data/model blocks relevant execution/real-backend acceptance. Provisioning remains subject to project authorization; --auto planning grants no install permission.
- Closed: failing E2E cases precede implementation; real bilingual content/locator assertions and replay artifacts are required. No fake recognition-success evidence or skipped acceptance.
- Closed: no deployment, public binary publishing, new runtime/dependency or current workflow/config edits. Actual upstream interface conflicts require spec revision before implementation.

### Design

**Files**
- `apps/cli/src/board/wiki-actions.ts`: upload route matched before the generic body read.
- `apps/cli/src/board/wiki.ts`: GET routes for `capabilities` and `original`.
- `plugins/kk/scripts/wiki-normalize-stages.ts`: a `wiki-normalize-probe` case that prints `{ text, pdf, image, audio }: { available, reason? }` using the 0483/0484 probes.
- New `apps/board/src/wiki/upload.ts`.
- `apps/board/src/wiki/index.tsx`: inbox file controls.
- New `apps/board/tests/wiki-upload.e2e.test.ts`, a Playwright test following `daily-voice-console.e2e.test.ts`.

No new module registration, multipart parser, dependency or second workflow.

**Routes**
All are relative to the module API root.

`GET /api/wiki/vaults/:vaultId/inbox/capabilities`
- Returns `{ kinds: { text|pdf|image|audio: { available: boolean, reason?: string } }, budgets: { maxBytes: 26214400, maxPages: 25, maxMegapixels: 20, maxAudioSec: 300 } }`.
- The probe comes from `kk stage run wiki-normalize-probe` with a 10 s timeout. It is cached for 60 s per process and invalidated whenever an attempt fails with `capability.unavailable`.
- If the probe itself fails, every kind becomes `{ available: false, reason: 'probe.failed' }`.

`POST /api/wiki/vaults/:vaultId/inbox/files`
- Request: body `Content-Type: application/octet-stream`, with headers `X-KK-Action: 1`, `X-KK-File-Name` (percent-encoded UTF-8, ASCII-only on the wire), `X-KK-File-Kind`, `X-KK-File-Size` and `X-KK-File-Sha256`.
- Guard order, all before any byte is read:
  1. `allowActions` → 403 `wiki.action.disabled`
  2. Origin is present and equals the request origin or the allowlist → 403 `wiki.origin.forbidden`
  3. `X-KK-Action` → 403 `wiki.action.header`
  4. Known vault → 404
  5. The headers parse strictly (name decodes to at most 255 UTF-8 bytes with no NUL, control characters or `/`/`\\`; kind is in the enum; size is an integer from 1 to 25 MiB; SHA-256 is 64 hex characters) → 400 `wiki.upload.invalid`
  6. One in-flight upload per vault (in-memory set) → 409 `wiki.upload.busy`
- Then `captureWikiFile({ bytes: req.body, displayName, declared })`. The stream is counted independently of `Content-Length`, with a 120 s deadline through an `AbortSignal`.
- Failure mapping: oversize → 413 `wiki.upload.too_large`; size or hash mismatch → 422 `wiki.upload.mismatch`; signature or kind mismatch → 415 `wiki.upload.unsupported`; aborted or deadline → 408. In every failure case nothing is journaled and staging is removed.
- Success: 202 `{ inputId, captureId, attemptId, status: 'received', duplicateOrigin }`, with `snapshotId` absent. Then `onLaunchDigest(inputId, vaultId)`. A rejected or thrown launch appends `failed` with `data.error = 'launch.failed: <msg>'`, and the existing retry route recovers.
- The canonical write lock is never held during the upload.

`GET /api/wiki/vaults/:vaultId/inputs/:inputId/captures/:captureId/original`
- `inputId` and `captureId` must match `^(in|cap)_[0-9a-z]+$`. The path is resolved only through `inputs/<inputId>/<captureId>/manifest.json`, never from request paths.
- Response headers: `Content-Disposition: attachment; filename*=UTF-8''<encoded displayName>`, `Content-Type: application/octet-stream` and `X-Content-Type-Options: nosniff`. Nothing is served inline.

**Browser**
- `upload.ts` exports `uploadWikiFile(vaultId, file, { onProgress, signal })`.
  - It refuses files over 25 MiB before reading. It hashes with `crypto.subtle.digest('SHA-256', await file.arrayBuffer())`, which is acceptable at that bound.
  - It sends with `XMLHttpRequest` to `${moduleApiRoot()}/api/wiki/vaults/<id>/inbox/files`, using `upload.onprogress` and `abort()` on signal, and resolves to the JSON receipt or a typed error carrying the server `code`.
- `index.tsx` changes inside the existing inbox panel:
  - A labeled `<input type="file" accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.wav,.mp3">`. Kinds whose capability is unavailable are shown with their reason and their submit is disabled.
  - A `<progress>` with an aria-live status line and a keyboard-reachable Cancel button.
  - The receipt shows the input status, a Retry button on `failed`, a link to download the original, and, once a proposal exists, its segments' locator strings and an `unverified` badge. Review and apply go through the existing proposal review controls.
  - All extracted text is rendered as text, never as HTML.

**Evidence**
- Screenshots under `apps/board/tests/artifacts/wiki-upload/`, plus `upload-flow.json` recording the IDs, hashes, progress samples, each refusal code, the retry outcome and the reviewed page hash relationship (original → normalization → proposal → page).
- The real backend path uses the text/PDF fixtures. Unavailable OCR/audio is asserted as an explicit capability state.

**Authority**
ADR-048/063/064 and I4 design §6. No new runtime or dependency. URL/text inbox and legacy CLI contracts stay unchanged.

**Run budget**
`requireDiff=true`. Budget 8h. Retain partial artifacts after 90 minutes.

### Plan

- [x] Blocker gate waived by operator: wired `onLaunchDigest` in `apps/cli/src/board/reader.ts` alongside existing `createWikiBoardReader` and `createWikiBoardActions`.
- [x] Confirmed 0482 `captureWikiFile`, 0483/0484 probes, and stage contract; wrote API E2E tests in `apps/cli/tests/board/wiki-upload.test.ts` covering 202 upload, Origin/X-KK-Action/filename/hash/signature refusals with zero journal writes, duplicate deduplication, original attachment download, capabilities caching, and launch failure retry.
- [x] Implemented `POST /api/wiki/vaults/:vaultId/inbox/files` (before 256 KiB text read), `GET .../inbox/capabilities`, `GET .../inputs/:inputId/captures/:captureId/original`, and `wiki-normalize-probe` stage case.
- [x] Implemented `apps/board/src/wiki/upload.ts` (`uploadWikiFile` via `XMLHttpRequest` with progress/abort) and inbox upload/capability/progress/cancel/download/unverified controls in `apps/board/src/wiki/index.tsx`.
- [x] Updated `docs/04_DESIGN.md`, ran `bun scripts/build-board.ts` and `bun scripts/bundle-plugins.ts`.

### Solution

Implemented guarded wiki file upload, capabilities probe, original attachment download, and Board UI controls:

- `plugins/kk/scripts/wiki-normalize-stages.ts` & `plugins/kk/scripts/kk-workflow-stages.ts`: added `runWikiNormalizeProbeStage` (`wiki-normalize-probe`) reporting `{ text, pdf, image, audio }` availability using 0483/0484 probes.
- `apps/cli/src/board/wiki-actions.ts`: added `POST /api/wiki/vaults/:vaultId/inbox/files` before the generic 256 KiB `req.text()` read, enforcing `allowActions`, exact `Origin`, `X-KK-Action: 1`, strict `X-KK-File-*` headers, per-vault in-flight lock (409), 120s stream deadline, `captureWikiFile` custody, and async `onLaunchDigest` with `launch.failed` journal fallback.
- `apps/cli/src/board/wiki.ts`: added `GET /api/wiki/vaults/:vaultId/inbox/capabilities` (60s cache, 10s probe timeout) and `GET /api/wiki/vaults/:vaultId/inputs/:inputId/captures/:captureId/original` (`attachment`, `nosniff`, manifest-resolved).
- `apps/cli/src/board/reader.ts:744-759`: wired `onLaunchDigest` to `kk stage run wiki-normalize <vaultRoot> <inputId>`.
- `apps/board/src/wiki/upload.ts` & `apps/board/src/wiki/index.tsx`: added `uploadWikiFile` (`XMLHttpRequest` progress + `AbortSignal`), file picker, capability status, `<progress>` + Cancel, original download link, and `unverified` badge on proposal review.
- `apps/cli/tests/board/wiki-upload.test.ts` & `docs/04_DESIGN.md`: verified all routes/guards (`3 pass, 0 fail`) and updated surface index.

Verification repair (2026-12-02): file uploads require explicit allowActions=true. Abort/deadline signals cancel pending stream reads. Shared asynchronous launch handling records thrown/rejected failures for capture and retry; capability failures invalidate the reader cache. Browser uploads now use actual XHR byte progress and preserve typed transport/server failures, including cancellation during hashing. Unknown/unavailable capabilities disable submission, and active inputs poll to review. Real Chromium E2E is apps/cli/tests/wiki-upload.e2e.test.ts (uses CLI-owned server dependencies while mounting the real Board component), with retained apps/board/tests/artifacts/wiki-upload/{intake.json,review.png}; it verifies gateway prefix, unavailable state, progress/cancel, immutable download, retry, locator review and apply only after Accept. Design clarification: the authoring step supplies a source-bound proposal through the existing core validator; this is explicit authoring, not automatic prose generation by the upload handler. The native callback normalizes asynchronously; existing proposal-authoring/review APIs own the subsequent prose step.

Gate-alignment clarification: deterministic normalization coordination lives in packages/kk-wiki/src/file-capture.ts and is re-exported by the owning CLI; the CLI process/registry adapter has no direct filesystem import. Source boundary E2E is apps/cli/tests/wiki/normalization.test.ts. The browser-only XHR transport is the sole ADR-064 exception to no-xml-http-request; actual rule falsification at .spur/run/I4-xhr-negative.json proves backend XHR is still refused.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/board/wiki-actions.ts:201; apps/cli/src/board/wiki.ts:458; apps/cli/tests/board/wiki-upload.test.ts:64; apps/cli/tests/board/wiki-upload.test.ts:179 — explicitly enabled actions, exact Origin/action headers, strict metadata and independent streamed byte/hash checks |
| R2 | MET | apps/board/src/wiki/upload.ts:63; apps/board/src/wiki/index.tsx:260; apps/cli/tests/wiki-upload.e2e.test.ts:14; apps/board/tests/wiki/upload-xhr.test.ts:4 — real XHR byte progress/cancel, capability disabled states, async status/retry, original download and source-locator review in Chromium |
| R3 | MET | apps/cli/src/board/wiki-actions.ts:167; apps/cli/tests/board/wiki-upload.test.ts:179; apps/cli/tests/board/wiki-upload.test.ts:275; apps/cli/tests/wiki-upload.e2e.test.ts:14 — refusals launch no normalization, launch failures remain retryable, original retained, canonical content applies only after Accept |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R4 — Upload and review files through the existing guarded wiki inbox | MET | test | apps/cli/src/board/wiki-actions.ts:201; apps/cli/src/board/wiki.ts:458; apps/cli/tests/board/wiki-upload.test.ts:64; apps/cli/tests/board/wiki-upload.test.ts:179 — explicitly enabled actions, exact Origin/action headers, strict metadata and independent streamed byte/hash checks; apps/board/src/wiki/upload.ts:63; apps/board/src/wiki/index.tsx:260; apps/cli/tests/wiki-upload.e2e.test.ts:14; apps/board/tests/wiki/upload-xhr.test.ts:4 — real XHR byte progress/cancel, capability disabled states, async status/retry, original download and source-locator review in Chromium; apps/cli/src/board/wiki-actions.ts:167; apps/cli/tests/board/wiki-upload.test.ts:179; apps/cli/tests/board/wiki-upload.test.ts:275; apps/cli/tests/wiki-upload.e2e.test.ts:14 — refusals launch no normalization, launch failures remain retryable, original retained, canonical content applies only after Accept |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-02T05:19:05.097Z todo → wip (system)
- 2026-12-02T05:23:54.457Z wip → testing (system)
- 2026-12-02T05:23:55.509Z testing → done (system)

