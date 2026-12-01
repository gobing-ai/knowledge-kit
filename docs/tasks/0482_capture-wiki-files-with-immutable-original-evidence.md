---
schema_version: 1
name: Capture wiki files with immutable original evidence
status: todo
template: feature-impl
created_at: 2026-12-01T16:56:53.193Z
updated_at: "2026-12-01T16:58:05.879Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - files
estimate_hours: 6

dependencies: ["0475", "0476", "0478"]
---

## 0482. Capture wiki files with immutable original evidence

### Background

Implements R1 — Capture original file bytes durably before acknowledging intake. Current-tree premises: apps/cli/src/wiki/ingest.ts:49 supports only the existing extension/type route; packages/kk-wiki/src/raw.ts:64 writes text snapshots; docs/tasks/0475_capture-wiki-inputs-with-durable-attempt-history.md:72 defines future durable capture. I4's common entry depends on completed 0475/0476/0478 so custody, normalization result and inbox caller contracts are fixed before extension. This task owns deterministic file custody/CLI, not recognition/UI. E6 D1 L2 C1 R1.

### Requirements

- [ ] R1. Capture one supported regular file/byte stream within 25 MiB with independent signature/type, size and SHA-256 validation; reject symlinks, mutation during local reads and unsupported forms.
- [ ] R2. Persist original bytes and manifest with I2 journal/recovery before received, with duplicate/retry history and no overwrite/reapplication of accepted page material.
- [ ] R3. Define validated normalization/source locator storage and retain all original/normalized evidence through pending/referenced/recovery states while preserving legacy routes.

### Acceptance Criteria

- [ ] AC1 — Capture original file bytes durably before acknowledging intake

```gherkin
Scenario: AC1 — Capture original file bytes durably before acknowledging intake (req: R1; R2; R3)
    Given I2 durable capture and recovery and a supported file within the 25 MiB limit
    When the CLI or an authorized inbox request captures the file
    Then original bytes and their independently computed hash are durable before received is returned
    And a retry cannot overwrite the original or replay an accepted page update
    And invalid signatures, mismatched types, oversized or interrupted streams never become a successful capture
```

Verification: task-owned temporary-vault E2E replay and concrete retained artifacts; recognition success requires real provisioned backends, not mocked converter output.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:58:05.877Z

- Closed: I4 extends completed I2 capture/digest/inbox contracts; external entry prerequisites are 0475/0476/0478, with local task ordering recorded through Spur.
- Closed: formats, byte/page/pixel/duration/output limits and original/source-locator storage follow ADR-064 and docs/design/kk-wiki-file-media-intake.md.
- Closed: local-only Poppler/Tesseract and the discovered existing caption-worker CLI; no cloud fallback, automatic tool/model provisioning or model imports into kk-wiki.
- Closed: absent tools/language data/model blocks relevant execution/real-backend acceptance. Provisioning remains subject to project authorization; --auto planning grants no install permission.
- Closed: failing E2E cases precede implementation; real bilingual content/locator assertions and replay artifacts are required. No fake recognition-success evidence or skipped acceptance.
- Closed: no deployment, public binary publishing, new runtime/dependency or current workflow/config edits. Actual upstream interface conflicts require spec revision before implementation.

### Design

WHAT/WHERE: deterministic new packages/kk-wiki/src/{file-capture,media-snapshot}.ts, exports and GC retention; extend 0475 apps/cli/src/wiki/inputs.ts and commands/wiki.ts. Do not place converter/model calls in the package. Server upload consumes this same bounded byte helper in the later UI task.
Frozen formats: UTF8 txt/md, PDF, PNG/JPEG, WAV/MP3;25MiB; filename metadata<=255UTF8bytes without NUL/control/separators; reject archive/HTML/SVG/office/video/executable kinds. Signature/format mismatch is failure, not fallback. Disk/stream interruption yields no successful receipt.
Custody: generated .kk/wiki/inputs/<inputId>/<captureId>/{original.bin,manifest.json}; independent SHA256; inputId binds vault namespace+bytes. Flush bytes/manifest then received event+fsync under I2 short journal lock. Different bytes never replace originals; duplicate input records captures/attempts without replaying applied proposal. CLI file capture refuses symlinks/nonregular/moved input; no binary stdin mode.
CLI additive kk wiki capture <local-file> --type file --json; old text/url/- and legacy ingest unchanged. New FileNormalization shape and locator variants line/page/box/time are frozen in design §§3–5. Store immutable raw/file/<normalizationId>.md/.json through I2 recovery; identity includes original, backend/params and normalized bytes. Keep legacy RawSourceType unchanged.
Retention: GC/reference resolver protects binary and raw/file evidence for received/failed/pending/proposed/referenced/recovery states, fails closed on corrupt indexes. No auto pruning/publish of originals.
Dependencies: external0475/0476/0478 only on this entry task; downstream document/audio/UI tasks inherit them via local edges. Owned fixtures verify stream/disk/hash/signature/symlink/refusal/restart/duplicate/retention and legacy routes.
Evidence: file-capture-replay.json, original/manifest hashes, journal and dry-run GC transcript. Estimate6h.
Authority: ADR-048/063/064, docs/design/kk-wiki-file-media-intake.md. No new runtime/package/ML service, provider call, automatic install/model download, deployment or canonical prose write. Preserve existing URL/text/legacy CLI contracts. Future backend provisioning or workflow/config edits remain subject to project authorization rules; none occurs in planning. requireDiff=true, scoped source/tests/docs; retain partial artifacts after 90 minutes. Actual I2 names/interfaces must be checked after upstream completion; incompatible outcomes require spec revision, not invented adapters.

### Plan

1. Recheck completed I2 capture/digest/inbox contracts; write failing temporary-vault CLI/stream E2E cases including oversize without Content-Length, spoofed kind, symlink, concurrently changed file, disk failure, duplicate/restart and retained references.
2. Implement custody and normalization-result schemas/writer through house filesystem and recovery seams; wire additive file capture and exports without widening old ingest behavior.
3. Extend retention/reference resolution for original binaries and raw/file locators; prove failed normalization cannot lose originals and duplicate captures cannot replay applied prose.
4. Save replay JSON/hashes/transcripts; update surface docs, verify all callers, run focused checks then lint/tests/build/Spur gates.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
