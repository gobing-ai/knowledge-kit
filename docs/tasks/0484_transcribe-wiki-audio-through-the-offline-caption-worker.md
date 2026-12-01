---
schema_version: 1
name: Transcribe wiki audio through the offline caption worker
status: todo
template: feature-impl
created_at: 2026-12-01T16:56:53.791Z
updated_at: "2026-12-01T16:58:27.925Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - audio
estimate_hours: 6

dependencies: ["0482"]
---

## 0484. Transcribe wiki audio through the offline caption worker

### Background

Implements R3 — Transcribe audio offline with source bound timestamps. plugins/generations/video-gen/src/captions.ts:16 supplies offline locked uv worker argv; python/align_captions.py:79 transcribes and emits word timestamps. packages/kk-core/src/registry.ts:193 supplies multi-root discovery. The video-gen environment exists, but local model cache readiness is not proven. Depend on Capture wiki files with immutable original evidence, inheriting I2 0475/0476/0478. E6 D1 L2 C1 R1.

### Requirements

- [ ] R1. Reuse the resolved local caption worker for bounded WAV/MP3 and preserve valid word/segment timestamps tied to original binary evidence.
- [ ] R2. Refuse missing worker/model, unsupported audio, silence, invalid time spans, cancellation and deadline failures while retaining the captured input and actionable attempt error.
- [ ] R3. Prevent cloud recognition, automatic model/environment provisioning and false human-verification events.

### Acceptance Criteria

- [ ] AC1 — Transcribe audio offline with source bound timestamps

```gherkin
Scenario: AC1 — Transcribe audio offline with source bound timestamps (req: R1; R2; R3)
    Given captured WAV or MP3 audio and the resolved existing caption worker with a provisioned local model
    When the existing digestion normalization step transcribes the bounded audio
    Then text and valid timestamps identify evidence in the original immutable audio
    And missing models, silence, invalid timestamps and deadline failures preserve the input with an actionable failed attempt
    And no cloud speech call, automatic model download or human verification event occurs
```

Verification: task-owned temporary-vault E2E replay and concrete retained artifacts; recognition success requires real provisioned backends, not mocked converter output.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:58:16.854Z

- Closed: I4 extends completed I2 capture/digest/inbox contracts; external entry prerequisites are 0475/0476/0478, with local task ordering recorded through Spur.
- Closed: formats, byte/page/pixel/duration/output limits and original/source-locator storage follow ADR-064 and docs/design/kk-wiki-file-media-intake.md.
- Closed: local-only Poppler/Tesseract and the discovered existing caption-worker CLI; no cloud fallback, automatic tool/model provisioning or model imports into kk-wiki.
- Closed: absent tools/language data/model blocks relevant execution/real-backend acceptance. Provisioning remains subject to project authorization; --auto planning grants no install permission.
- Closed: failing E2E cases precede implementation; real bilingual content/locator assertions and replay artifacts are required. No fake recognition-success evidence or skipped acceptance.
- Closed: no deployment, public binary publishing, new runtime/dependency or current workflow/config edits. Actual upstream interface conflicts require spec revision before implementation.

### Design

WHAT/WHERE: audio helper and dispatch in the new plugins/kk/scripts/wiki-media-audio.ts, invoked from the existing I2 normalization stage; deterministic result storage through custody task. Reuse video-gen/python/align_captions.py CLI; do not deep-import sibling TypeScript or duplicate Whisper code.
Readiness: discover video-gen PluginRecord.dir via normal multi-root registry; check required worker/locked environment and an existing host-only KK_WIKI_ASR_MODEL_DIR. No browser selected backend/model/path and no bare model name triggering download.
Frozen invocation: uv run --project<resolvedDir> --locked --offline --no-sync --no-dev python<resolvedDir>/python/align_captions.py --audio<ownedPath> --out<ownedJson> --model<existingLocalDir>; HF_HUB_OFFLINE=1/TRANSFORMERS_OFFLINE=1. Existing faster-whisper dependency stays in its already-owned environment.
Probe WAV/MP3 via local ffprobe, protocols file,pipe only, duration<=300s. Existing worker decodes16kHzmono via ffmpeg; jobdeadline900s under house process executor. No generic MarkItDown audio route (installed helper calls Google speech).
Validate output: nonempty words, finite0<=start<=end<=duration, startsnondecreasing, preserve language; store stable time locators, no fabricated ASR confidence. Silence/invalidJSON/modelmissing/timeout produce existing failedattempt, source retained, no snapshot success. Offline/missing-model tests must prove zero remote calls/downloads.
Evidence: audio-normalization.json, original/transcript hashes and timestamps, sanitized command/backend/modelidentity and replay using real short EN/ZH samples on provisioned model. Missing model blocks acceptance, never skips it. Estimate6h.
Authority: ADR-048/063/064, docs/design/kk-wiki-file-media-intake.md. No new runtime/package/ML service, provider call, automatic install/model download, deployment or canonical prose write. Preserve existing URL/text/legacy CLI contracts. Future backend provisioning or workflow/config edits remain subject to project authorization rules; none occurs in planning. requireDiff=true, scoped source/tests/docs; retain partial artifacts after 90 minutes. Actual I2 names/interfaces must be checked after upstream completion; incompatible outcomes require spec revision, not invented adapters.



Real fixtures must assert independently annotated EN/ZH spoken keywords and valid locator time bands against original audio, not merely JSON shape or nonempty transcript.

### Plan

1. Verify custody and I2 stage contracts plus resolved worker argv; write failing E2E checks for short EN/ZH speech, silence, bad signatures/duration, missing model/worker, invalid timestamps, duplicate/retry and deadline cancellation before implementation.
2. Implement host-only readiness and controlled offline invocation of the existing worker, with strict timestamp/source validation and no model package import into kk-wiki.
3. Run actual provisioned model on bilingual short fixtures with outbound access disabled; verify missing-model paths make no download/network attempt and preserve originals. Record any provisioning blocker.
4. Retain transcript/source/timestamp replay evidence, update docs, refresh future stage bundle/runtime identity and run focused/full gates without changing unrelated video behavior.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
