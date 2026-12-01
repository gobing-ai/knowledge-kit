---
kind: plan
tags: [brainstorm, wiki, I4, media]
needs_design: true
run_id: 0de286f9-36ae-41b7-a210-39fe8eb82efb
created_at: 2026-12-01
status: proposed
---

# I4: safe binary intake and traceable local recognition

## Overview

Extend the I2 capture/digest/inbox contracts with a single-file upload, immutable binary custody,
page-aware document/image extraction and timestamped local audio transcription. Keep all recognition
outside the model-free wiki library. Four vertical tasks are enough; no new web app or generic
conversion framework is warranted.

## Current-tree evidence

- apps/cli/src/wiki/ingest.ts:49 accepts only the existing URL/PDF/HTML/RSS routes. It does not
  implement durable browser upload or binary custody. packages/kk-wiki/src/markitdown.ts:76 has
  bounded external conversion but does not promise OCR/page locators.
- I2 tasks 0475/0476/0478 define durable capture, reviewed digestion and an inbox accepting URL/text.
  They are future dependencies, not shipped implementations.
- plugins/generations/video-gen/src/captions.ts:16 already runs an offline locked uv caption worker.
  python/align_captions.py:79 uses local faster-whisper and returns word timestamps. Reuse its
  CLI contract, not a deep TypeScript import into a sibling plugin.
- packages/kk-core/src/registry.ts:17 supplies a discovered plugin dir for resolving that worker;
  preserve multi-root discovery instead of assuming a checkout path.
- apps/cli/src/board/action-plane.ts:20 owns mutation controls and token binding. Binary requests
  must retain those controls and bind the actual content hash.
- Local probes on 2026-12-01 found MarkItDown, pdfinfo/pdftotext/pdftoppm, ffmpeg/ffprobe and uv;
  Tesseract and a standalone whisper command were absent. The video-gen uv project/venv exists.
  No assumption is made that its model cache is complete.

## Primary sources and interpretation

[MarkItDown](https://github.com/microsoft/markitdown) documents optional format dependencies, OCR
plugins and cloud integrations. Its installed audio helper at
/Users/robin/.local/share/uv/tools/markitdown/lib/python3.13/site-packages/markitdown/converters/_transcribe_audio.py
calls recognize_google. Therefore do not route uploaded audio through generic MarkItDown conversion
when claiming local-only processing. A converter executable alone is not evidence every format works.

[Tesseract's manual](https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html) documents
language selection and TSV output with page/word boxes and confidence fields. Use those as source
locators; scores are recognition diagnostics, not truth or human verification. OCR requires a
provisioned binary and English/Chinese language data. Neither is installed by this plan.

[faster-whisper](https://github.com/SYSTRAN/faster-whisper) documents local transcription; the
installed transcribe.py supports local-only model lookup. The existing caption worker already uses
an offline uv command and returns timestamps. Require an existing explicit local model directory,
offline flags and a capability probe; never silently fetch model weights or call cloud speech.

Installed Poppler help verifies per-page text extraction (-f/-l) and bounded raster dimensions
(-scale-to). Reuse these operator tools for page locators and image-only PDF pages. Do not infer
that a mixed PDF is fully digested just because one page had text.

All external claims checked 2026-12-01. No recognition accuracy, performance or readiness is claimed
from documentation alone; real bilingual fixture runs are required during implementation.

## Approaches

1. File upload plus generic MarkItDown: least code, but cannot guarantee original-byte provenance,
   page locators or local audio processing; insufficient as the whole feature.
2. **Durable file custody with explicit local adapters — recommended:** reuse I2 history/recovery,
   existing Poppler/caption paths and a capability-gated Tesseract adapter. Missing backends produce
   actionable errors and retained originals. No automatic install/download or provider calls.
3. A universal cloud document service: broader formats, but adds external transfer, credentials,
   spend and a new operating dependency without evidence this increment needs them.

## Design Summary

Allow one UTF-8 txt/md, PDF, PNG/JPEG or WAV/MP3 file per capture, at most 25 MiB; no archives,
HTML, SVG, office documents, video or recording UI. These are explicit initial format boundaries.
Browser filenames are display metadata only. Validate signatures/type consistency, bound streaming
bytes, store under generated IDs and fsync original bytes before received. Duplicate bytes reuse
custody without replaying accepted page changes; different bytes never replace an original.

Extend existing capture with type=file, preserving URL/text and all legacy ingest routes. Binary
payloads stay under .kk/wiki/inputs and normalization under raw/file with immutable output/locator
sidecars; I2 journal, recovery and GC retention apply. Recognition outputs remain unverified and
enter the same proposal/review/apply flow. Add no provider imports to kk-wiki.

Readiness exposes separate text/PDF/OCR/audio capabilities. Documents get line/page/bbox locators;
audio gets bounded word/segment timestamps tied to the original hash. Default local-only OCR
requires operator-provisioned Tesseract; audio reuses the resolved caption worker with an existing
local model. Installing new host tools or model weights still requires the project's authorization
policy at execution, not implicit approval from this planning run.

Browser upload uses a raw binary body, not an unbounded multipart parser. Existing same-origin/
action controls authorize a one-use preview token bound to vault, byte count, format and SHA-256.
The server independently hashes bounded bytes; mismatch/refusal launches no normalizer.
Show progress, capability errors, retries, extraction warnings and original-source locators; no new
reader or digest pipeline is introduced.

## Scope, sequence and evidence

1. Binary custody/capture + capability-independent provenance, retention and replay tests.
2. Page-aware local document/image OCR over custody, with real scanned/mixed PDF and image fixtures.
3. Offline timestamped audio normalization over custody, reusing the caption worker.
4. Browser upload/readiness/retry integrated into the existing I2 inbox.

Each task owns E2E evidence before production code. Backend tests need real provisioned tools/model
on the verification host; mocks only prove refusal/contract branches and cannot claim recognition
works. Missing tooling is a reported blocker, never a skipped acceptance pass. Preserve existing
working changes from I2/I3 planning; no implementation, installation, workflow edits or deployment here.

## Self-review

PASS: explicit formats, bounded resources, original custody, local-only behavior, unavailable states,
human review, upstream dependencies and repeatable evidence. needs_design=true for binary API and
cross-component recognition ownership. Operator auto mode selects approach 2.
