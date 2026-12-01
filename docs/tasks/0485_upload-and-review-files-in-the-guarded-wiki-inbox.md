---
schema_version: 1
name: Upload and review files in the guarded wiki inbox
status: todo
template: feature-impl
created_at: 2026-12-01T16:56:53.792Z
updated_at: "2026-12-01T16:58:29.689Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - board
estimate_hours: 8

dependencies: ["0483", "0484"]
---

## 0485. Upload and review files in the guarded wiki inbox

### Background

Implements R4 — Upload and review files through the existing guarded wiki inbox. apps/cli/src/board/action-plane.ts:20 owns action authorization; apps/board/src/shared/api.ts:108 owns browser HTTP calls; docs/tasks/0478_submit-and-review-wiki-digestion-from-the-board-inbox.md:75 freezes planned I2 capture endpoints. Depend on Normalize wiki documents and images with local source locators and Transcribe wiki audio through the offline caption worker (transitively custody and external I2 intake barrier). This extends one existing inbox, not a new app or reader. E8 D1 L3 C2 R1.

### Requirements

- [ ] R1. Add action-authorized bounded raw uploads and capabilities to the existing configured-vault inbox, binding token authorization to independently verified file metadata/bytes.
- [ ] R2. Expose accessible file selection, real upload progress/cancel, capability failures, asynchronous status/retry and source-locator review through existing I2 controls.
- [ ] R3. Reject unauthorized/replayed/mismatched/path-injecting uploads, preserve originals on launch failure, and require the existing explicit proposal review/apply before wiki changes.

### Acceptance Criteria

- [ ] AC1 — Upload and review files through the existing guarded wiki inbox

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

WHAT/WHERE: extend 0478 CLI Board inbox/action handlers, apps/board/src/{contracts.ts,shared/api.ts,wiki/} and native browser/API E2E fixtures; consume shared custody and document/audio readiness. No new app/module registration, multipart parser/dependency or second digest workflow.
Planned API relative to existing module routes: GET /api/vaults/:vaultId/inbox/capabilities; POST /api/vaults/:vaultId/inbox/files with raw application/octet-stream. Strict ASCII percent-encoded display filename, declaredkind/size/SHA256 metadata,255UTF8byte name/25MiB body caps. Server streaming enforcement ignores trust in Content-Length; no Request.formData full-buffer parser.
Extend existing preview/action controls: actions.enabled, exactOrigin/Host/X-KK-Action, one-use token bound to vault/name/kind/size/hash. Consume token for thatattempt; hashsize mismatch/refusal spawns no normalizer. Browser cannot specify filesystem roots, backendcommands or model paths. One in-flight uploadpervault,120s deadline; do not hold canonical write lock during upload.
After custody+received fsync ->202 existinginput/capture/attempt IDs, snapshotId absent until normalization. Launch same I2 digest asynchronously; launchfailure retains source and failedattempt/retry. New preview needed after cancellation; duplicate upload cannot replay pageapply.
BoardClient specialized nativeXHR upload method stays inside shared/api.ts for real progress/cancel and existing gateway-prefixed URL construction; old FetchLike/text/url calls unchanged. Hash bounded clientFile for preview; server independently checks.
UI uses existing controls with live keyboardaccessible status, readiness/errors and source evidence. Raw original download resolved by IDs+manifest with attachment/nosniff, no arbitrarypaths/inlinePDF/HTML/SVG. Safe raster/page/box and transcript timestamps use existing source-review conventions, no automatic acceptance or publishing.
Evidence: browser screenshots, upload-flow.json with IDs/hashes/progress/refusal/retry outcomes and reviewed resulting page hashes; real backend fixture path for supportedmedia, missingbackend path explicit. Estimate8h.
Authority: ADR-048/063/064, docs/design/kk-wiki-file-media-intake.md. No new runtime/package/ML service, provider call, automatic install/model download, deployment or canonical prose write. Preserve existing URL/text/legacy CLI contracts. Future backend provisioning or workflow/config edits remain subject to project authorization rules; none occurs in planning. requireDiff=true, scoped source/tests/docs; retain partial artifacts after 90 minutes. Actual I2 names/interfaces must be checked after upstream completion; incompatible outcomes require spec revision, not invented adapters.

### Plan

1. Verify predecessor capabilities and I2 inbox/action contracts; author failing temporary-vault browser/API E2E for normal upload, byteprogress, keyboard, cancel/retry, unavailable OCR/audio, forged/replayed token, wronghash/size, pathmetadata and launch failure.
2. Implement guarded raw-byte endpoint and capability projection using existing token/URL/path controls and custody helper; return durable IDs before asynchronous normalization/digestion.
3. Add specialized shared-client upload and existing-inbox controls, source preview/download and explicit review/apply; verify safe labels, gateway paths and original/proposal/page hash relationships.
4. Capture screenshots/uploadflowJSON and replaycommand, verify old URL/text flow and rejects are unchanged; update docs, run browser/focused checks then required full gates.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
