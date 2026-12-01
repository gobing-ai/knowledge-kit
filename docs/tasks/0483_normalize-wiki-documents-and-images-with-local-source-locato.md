---
schema_version: 1
name: Normalize wiki documents and images with local source locators
status: todo
template: feature-impl
created_at: 2026-12-01T16:56:53.208Z
updated_at: "2026-12-01T16:58:27.176Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - ocr
estimate_hours: 8

dependencies: ["0482"]
---

## 0483. Normalize wiki documents and images with local source locators

### Background

Implements R2 — Extract document and image evidence with page aware local OCR. packages/kk-wiki/src/markitdown.ts:76 has a bounded converter seam but no page-aware OCR guarantee. plugins/kk/skills/wiki-authoring/SKILL.md:17 supplies prose after source intake, not recognition. I2 0476 owns the planned normalization stage. Local probes found pdfinfo/pdftotext/pdftoppm but no Tesseract; language data and real OCR are unverified. Depend on Capture wiki files with immutable original evidence, inheriting I2 0475/0476/0478. E8 D1 L2 C1 R1.

### Requirements

- [ ] R1. Normalize supported text/PDF/image inputs with complete page accounting and validated line/page/box locators tied to the captured original hash.
- [ ] R2. Probe local tools/language data and enforce page/pixel/output/deadline limits; corrupt/encrypted/empty or unsupported extraction fails explicitly without losing the source.
- [ ] R3. Feed unverified normalization through the existing I2 review flow with no cloud fallback, auto install, silent truncation or direct page application.

### Acceptance Criteria

- [ ] AC1 — Extract document and image evidence with page aware local OCR

```gherkin
Scenario: AC1 — Extract document and image evidence with page aware local OCR (req: R1; R2; R3)
    Given captured text, mixed or scanned PDFs and images and provisioned local extraction tools and language data
    When the existing digestion normalization step processes each supported source
    Then normalized text and line, page or bounding box locators remain tied to the original hash
    And missing backends, unsupported encryption, corrupt files or empty recognition fail explicitly while preserving originals
    And recognition is local, unverified and never silently truncates pages or applies wiki prose
```

Verification: task-owned temporary-vault E2E replay and concrete retained artifacts; recognition success requires real provisioned backends, not mocked converter output.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:58:11.803Z

- Closed: I4 extends completed I2 capture/digest/inbox contracts; external entry prerequisites are 0475/0476/0478, with local task ordering recorded through Spur.
- Closed: formats, byte/page/pixel/duration/output limits and original/source-locator storage follow ADR-064 and docs/design/kk-wiki-file-media-intake.md.
- Closed: local-only Poppler/Tesseract and the discovered existing caption-worker CLI; no cloud fallback, automatic tool/model provisioning or model imports into kk-wiki.
- Closed: absent tools/language data/model blocks relevant execution/real-backend acceptance. Provisioning remains subject to project authorization; --auto planning grants no install permission.
- Closed: failing E2E cases precede implementation; real bilingual content/locator assertions and replay artifacts are required. No fake recognition-success evidence or skipped acceptance.
- Closed: no deployment, public binary publishing, new runtime/dependency or current workflow/config edits. Actual upstream interface conflicts require spec revision before implementation.

### Design

WHAT/WHERE: bounded helper/dispatch in plugins/kk/scripts/wiki-media-normalize.ts (planned), reuse 0476 normalization node/stage conventions; deterministic validation/custody via preceding task. New real media fixtures under plugins/kk/tests/fixtures and E2E tests. No new provider/ML imports in kk-wiki and no parallel workflow.
Algorithm: strictUTF8 text ->line locators. pdfinfo validates encryption/pagecount<=25; pdftotext -f/-l extracts each page. Rasterize text-empty pages with pdftoppm -scale-to2048; Tesseract eng+chi_sim TSV yields text/page/word boxes and confidence. PNG/JPEG dimension probe before OCR, original<=20MP. Validate boxes against actual raster, page accounting, all finite values, normalized output<=2MiB; totaljob<=900s.
Text-bearing PDF pages use embedded text; visual/image text on them is not automatically OCRed. Record that coverage limit/warnings and the required shortcut comment from design §4. Any OCR-needed page failing extraction fails the attempt, not a silent partial success.
Capabilities: require provisioned Poppler/Tesseract/languages on verification host. Missing backend ->existing I2 failed state with capability.unavailable, preserving source for retry. No MarkItDown-presence assumption, remote OCR or implicit fallback. Host tool installation/data provisioning needs separate policy authorization at execution; this task cannot claim real OCR PASS without it.
All subprocesses use controlled argv, house executor, owned scratch/output and process-group deadlines. Record backend version/params and diagnostic confidence; never invent human verification. New media normalized snapshot and segmentlocators go through predecessor's shared validation/writer and I2 proposal review.
Evidence: document-image-normalization.json with original/normalized hashes, per-page locators, real EN/ZH image and scanned/mixed PDF outputs and a replay command. Fakes may cover refusal branches only. Estimate8h.
Authority: ADR-048/063/064, docs/design/kk-wiki-file-media-intake.md. No new runtime/package/ML service, provider call, automatic install/model download, deployment or canonical prose write. Preserve existing URL/text/legacy CLI contracts. Future backend provisioning or workflow/config edits remain subject to project authorization rules; none occurs in planning. requireDiff=true, scoped source/tests/docs; retain partial artifacts after 90 minutes. Actual I2 names/interfaces must be checked after upstream completion; incompatible outcomes require spec revision, not invented adapters.



Real fixtures must assert independently annotated EN/ZH expected keywords plus correct page/box/line locators; zero exit or arbitrary nonempty text is insufficient.

### Plan

1. Verify custody task and completed 0476 stage contract; author failing E2E fixtures for UTF8 lines, multi-page text/scanned/mixed PDF, PNG/JPEG boxes, missing language packs, encrypted/corrupt/empty inputs and pixel/page/output limits before code.
2. Extend normalization dispatch with explicit local capability probes and controlled Poppler/Tesseract processing; retain per-page methods, coverage warnings and source-locator diagnostics.
3. Exercise real provisioned local backends on bilingual fixtures, plus cancellation/deadline/missing-tool paths; preserve originals and never accept incomplete outputs. Report provisioning blockers instead of skipping acceptance.
4. Capture hashes/locators/replay evidence, update surface docs; refresh bundle after future stage edits and verify executed runtime identity, then focused/full gates.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
