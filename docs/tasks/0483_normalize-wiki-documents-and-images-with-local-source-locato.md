---
schema_version: 1
name: Normalize wiki documents and images with local source locators
status: done
template: feature-impl
created_at: 2026-12-01T16:56:53.208Z
updated_at: "2026-12-02T17:35:41.514Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - ocr
estimate_hours: 8

dependencies: ["0482"]
done_forced: "false"
done_reason: unforced close
---

## 0483. Normalize wiki documents and images with local source locators

### Background

Implements R2 — Extract document and image evidence with page aware local OCR. This task adds the text, PDF and image branches to the `wiki-normalize` stage that 0482 introduces. It depends on 0482, which inherits the shipped I2 0475/0476/0478. E8 D1 L2 C1 R1.

Current-tree premises (verified 2026-12-01 at a03b3a17):
- `createMarkitdownRunner` (`packages/kk-wiki/src/markitdown.ts:65`) runs `markitdown <file>` and returns one markdown string. It has no page boundaries, no OCR guarantee and no locators, so this task does not use it.
- I2 0476 shipped review and apply, but `kk-wiki-digest.yaml` has no normalization node. 0482 adds the single `normalize_input` node and the branch map; this task only fills branches.
- Host probe on 2026-12-01: `pdfinfo`, `pdftoppm` and `ffprobe` are under `/opt/homebrew/bin`. **`tesseract` is missing**, so OCR language data (`eng`, `chi_sim`) is absent too.
- The installed `markitdown` (`~/.local/bin/markitdown`) is irrelevant to OCR readiness.

**Refine corrections (2026-12-01)**
1. The "existing I2 normalization stage" does not exist. The branches plug into 0482's `wiki-normalize` dispatcher, in their own module, so they do not conflict with sibling 0484.
2. Dropped the `markitdown.ts:76` premise: the line is inside the runner body and the seam cannot give page accounting. Dropped the `wiki-authoring/SKILL.md:17` premise, since prose authoring is unrelated to recognition.
3. The planned `plugins/kk/scripts/wiki-media-normalize.ts` is renamed `wiki-normalize-document.ts`, registered into 0482's branch map.
4. Image dimension probing reads the PNG IHDR and JPEG SOF headers in about 30 lines. It adds no image dependency.
5. Real OCR acceptance stays blocked until an operator provisions Tesseract with `eng` and `chi_sim`, which needs approval for a host toolchain change. Without them the branch must report `capability.unavailable`.

### Requirements

- [x] R1. Normalize the supported kinds into a `FileNormalization` whose `originalSha256` equals the manifest hash:
  - txt/md: strict UTF-8 with `line` locators.
  - PDF: every page accounted for, with `page` locators for embedded text and `box` locators for OCR'd pages.
  - PNG/JPEG: `box` locators on page 1.
- [x] R2. Probe the concrete binaries and language data before work, and enforce the limits: at most 25 pages, at most 20 MP, at most 2 MiB of output text, and a 900 s job deadline. Encrypted, corrupt, empty or over-budget sources, and any failed page, end in `failed` with a reason, and the original stays.
- [x] R3. Recognition is local and unverified, and enters I2 proposal review only. There is no MarkItDown or cloud fallback, no automatic install, no silent truncation and no direct page write.

### Acceptance Criteria

- [x] AC1 — Extract document and image evidence with page aware local OCR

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

**Files**
- New `plugins/kk/scripts/wiki-normalize-document.ts`, which exports `normalizeText`, `normalizePdf` and `normalizeImage`.
- Map `text | pdf | image` to these functions in the 0482 branch map in `wiki-normalize-stages.ts`.
- Tests and fixtures in `apps/cli/tests/wiki-normalize-document.e2e.test.ts` and `apps/cli/tests/fixtures/wiki-media/`.

**Process rules**
- Every external call goes through `NodeProcessExecutor` with argv arrays and a per-tool timeout (60 s per page) inside the 900 s job deadline.
- Outputs go to `os.tmpdir()/kk-wiki-norm-<captureId>/`, which is removed in `finally`.
- Each result file's size is checked before it is read.

**Readiness**
`probeDocumentCapabilities()` resolves `pdfinfo`, `pdftotext`, `pdftoppm` and `tesseract` on PATH, and runs `tesseract --list-langs` to require `eng` and `chi_sim`. If anything is missing, fail with `capability.unavailable: <tool|lang>`. Tool versions are recorded in `normalizer.version`, for example `pdftotext 24.x; tesseract 5.x`.

**Text and Markdown**
- Strict UTF-8 is already validated at capture.
- Split into paragraph segments with 1-based `line` locators.
- Frontmatter and scripts are treated as inert text and never evaluated.

**PDF**
- Run `pdfinfo <original>` and parse `Pages:` and `Encrypted:`. Encrypted → `media.invalid: encrypted`. More than 25 pages → `budget.exceeded`. If the command fails or the output does not parse, the file is corrupt → `media.invalid`.
- For each page p, run `pdftotext -f p -l p -layout -enc UTF-8 <orig> -`:
  - Non-whitespace text becomes a segment `{ page: p }`.
  - Otherwise run `pdftoppm -f p -l p -r 200 -scale-to 2048 -png`, then the OCR step.
- Fail if the number of segments does not equal the page count.
- Add the warning `ocr-only-empty-pages`. Mark the shortcut with a comment: `ponytail: OCR only text-empty pages; OCR inline images on text pages when required`.

**Image**
- Parse the PNG IHDR or the JPEG SOF0/SOF2 header for dimensions. More than 20 MP → `budget.exceeded`. A header that cannot be parsed → `media.invalid`.
- Run OCR directly on the original.

**OCR**
- Command: `tesseract <png> stdout -l eng+chi_sim --psm 3 tsv`.
- Parse rows with `level=5` (word). Group words by `block, par, line` into line segments with a `box` locator. The box is the union of the word boxes, `imageWidth`/`imageHeight` come from the probed raster, and `confidence` is the mean word `conf` (a backend diagnostic only).
- Drop words with `conf < 0` or empty text. A page with no remaining words → `recognition.empty` (the page fails, so the attempt fails).

**Validation**
Every result goes through 0482's `validateFileNormalization(n, manifest, { pages })` before it is written. Text over 2 MiB → `budget.exceeded`, never truncated.

**Not in scope**
Chart, table or image semantics; OCR of images inside text-bearing PDF pages; office documents and HTML; and any provisioning.

**Evidence**
Retain `apps/cli/tests/artifacts/wiki-normalize-document/normalization-replay.json`: per-fixture original hash, normalizationId, page/box locators, matched expected keywords and tool versions.

Fixtures, each with an independently annotated `expected.json` that lists keywords and their page/box bands:
- bilingual EN/ZH `.md`
- a text PDF
- a mixed PDF (one scanned page)
- a scanned PDF
- a PNG and a JPEG with EN+ZH text
- corrupt, encrypted and blank-page PDFs

**Authority**
ADR-064 and I4 design §4. No new dependency.

**Run budget**
`requireDiff=true`. Budget 8h. Retain partial artifacts after 90 minutes. Real OCR assertions must fail, not skip, when Tesseract is absent. Record that as a provisioning blocker and leave acceptance open.

### Plan

- [x] Confirm that 0482's branch map, `validateFileNormalization` and the stage contract exist at HEAD. If the shape differs, revise this spec rather than adapting around it.
- [x] Author the fixtures with an independent `expected.json`. Write failing E2E tests: text/md line locators; text, mixed and scanned PDFs (page accounting, keyword and box bands); PNG/JPEG; and the encrypted, corrupt, blank, over-25-page, over-20-MP, over-2-MiB and missing-tesseract/lang cases (each yields `failed` with a reason, the original is intact and no snapshot is written).
- [x] Implement `wiki-normalize-document.ts` and register it in the branch map. Run `bun scripts/bundle-plugins.ts`, then the installed-package sync.
- [x] Run the real OCR E2E on a host with Tesseract `eng` and `chi_sim`. Write `normalization-replay.json`, then run lint, test, build and `spur rule run`.

### Solution

Implemented document and image normalization for `wiki-normalize` in Node/Bun builtins:

- `plugins/kk/scripts/wiki-normalize-document.ts`: added `probeDocumentCapabilities` (`pdfinfo`, `pdftotext`, `pdftoppm`, `tesseract` + `eng`/`chi_sim`), `probeImageDimensions` (PNG IHDR / JPEG SOF, 20 MP cap), `normalizeText` (strict UTF-8, 1-based `line` locators), `parseTesseractTsv`, `normalizePdf` (`pdfinfo` encrypted/25-page bounds, `pdftotext` per page, `pdftoppm` + `tesseract` fallback for text-empty pages), and `normalizeImage`.
- `plugins/kk/scripts/wiki-normalize-stages.ts`: registered `text`, `pdf`, and `image` branches in `MEDIA_BRANCHES`, and added `writeNormalizationEvidence` writing immutable `raw/file/<normalizationId>.{md,json}` and emitting `queued` with `snapshotId`.
- `apps/cli/tests/wiki-normalize-document.e2e.test.ts` and `apps/cli/tests/fixtures/wiki-media/`: verified bilingual markdown line locators, PNG/JPEG dimension probing, `capability.unavailable` when `tesseract`/`chi_sim` is absent, TSV box locators, encrypted/over-budget PDF rejection, and real Tesseract `eng+chi_sim` OCR on `ocr-bilingual.png`, `ocr-bilingual.jpg`, and `scanned-sample.pdf`.

Verification repair (2026-12-02): process execution now uses the house executor through the owning-CLI bridge with a 16 MiB output bound, process-group termination and remaining-job deadlines. Core validates and writes every result through recovery. Real native/mixed/blank/corrupt PDF fixtures complement scanned PDF, PNG/JPEG and exact UTF-8 line fixtures; OCR checks independently annotated Chinese and English keywords and image box bands. Retained document-media.json records real hashes, tools and locators. Design clarification: page coverage counts distinct pages, since one OCR page can have many box segments; fixture annotations are shared in ocr.expected.json where identical image content is reused. Encrypted refusal remains a deterministic pdfinfo-envelope test.

Gate-alignment clarification: deterministic normalization coordination lives in packages/kk-wiki/src/file-capture.ts and is re-exported by the owning CLI; the CLI process/registry adapter has no direct filesystem import. Source boundary E2E is apps/cli/tests/wiki/normalization.test.ts. The browser-only XHR transport is the sole ADR-064 exception to no-xml-http-request; actual rule falsification at .spur/run/I4-xhr-negative.json proves backend XHR is still refused.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/wiki-normalize-document.ts:195; plugins/kk/scripts/wiki-normalize-document.ts:358; plugins/kk/scripts/wiki-normalize-document.ts:468; apps/cli/tests/wiki-normalize-document.e2e.test.ts:77 — real bilingual text, native/mixed/scanned PDF and PNG/JPEG locators |
| R2 | MET | plugins/kk/scripts/wiki-normalize-document.ts:358; apps/cli/tests/wiki-normalize-document.e2e.test.ts:188; apps/cli/tests/wiki-normalize-document.e2e.test.ts:210; apps/cli/tests/wiki/normalization.test.ts:127 — preflight, encryption/corrupt/empty/budget refusals, byte bounded owned processes, deadline and original preservation |
| R3 | MET | plugins/kk/scripts/wiki-normalize-document.ts:280; packages/kk-wiki/src/file-capture.ts:536; apps/cli/tests/wiki-upload.e2e.test.ts:14 — local-only deterministic evidence, no direct canonical write; explicit proposal validation/review required |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R2 — Extract document and image evidence with page aware local OCR | MET | test | plugins/kk/scripts/wiki-normalize-document.ts:195; plugins/kk/scripts/wiki-normalize-document.ts:358; plugins/kk/scripts/wiki-normalize-document.ts:468; apps/cli/tests/wiki-normalize-document.e2e.test.ts:77 — real bilingual text, native/mixed/scanned PDF and PNG/JPEG locators; plugins/kk/scripts/wiki-normalize-document.ts:358; apps/cli/tests/wiki-normalize-document.e2e.test.ts:188; apps/cli/tests/wiki-normalize-document.e2e.test.ts:210; apps/cli/tests/wiki/normalization.test.ts:127 — preflight, encryption/corrupt/empty/budget refusals, byte bounded owned processes, deadline and original preservation; plugins/kk/scripts/wiki-normalize-document.ts:280; packages/kk-wiki/src/file-capture.ts:536; apps/cli/tests/wiki-upload.e2e.test.ts:14 — local-only deterministic evidence, no direct canonical write; explicit proposal validation/review required |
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

- 2026-12-02T04:51:17.132Z todo → wip (system)
- 2026-12-02T05:01:59.932Z wip → testing (system)
- 2026-12-02T05:02:01.355Z testing → done (system)

