---
kind: design
tags: [I4, wiki, files, media]
status: implemented
version: 1.0.0
created_at: 2026-12-01
updated_at: 2026-12-02
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# I4: file custody and local multimodal normalization

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/cli/tests/wiki-upload.e2e.test.ts`, `apps/board/src/wiki/upload.ts`.

## 1. Ownership and decision

ADR-064 extends ADR-048/063: kk-wiki owns deterministic byte custody, normalization-result validation,
journal/provenance and retention. CLI adapters own local file capture and guarded HTTP access;
bounded plugins/kk stage bodies invoke recognition tools and the existing caption worker. No OCR/
ASR library, provider client or executor dispatch is imported into kk-wiki. Spur's existing
kk-wiki-digest owns state transitions and review/apply. Imported documents remain data.

Alternatives: generic MarkItDown conversion cannot establish OCR coverage or local audio (the
installed helper invokes Google speech recognition). A new cloud/universal ingestion service adds
transfer, spend and infrastructure. Choose explicit local adapters and honest unavailable states.
Reuse video-gen's existing caption worker through its argv interface and resolved plugin directory,
not deep imports or duplicated model code. This is an explicit capability dependency; absent or
incompatible worker/model means unavailable, never a silent fallback.

I2 0475 durable capture, 0476 reviewed digestion, 0477 reader and 0478 inbox are shipped. I4
adds the `wiki-normalize` stage before proposal generation, mounts the reader/actions in the native
Board, and wires asynchronous digestion/retry. The string-only FileSystem lacks fsync, so binary
custody uses direct filesystem APIs; journal append remains un-fsynced (inherited I2 limit).

Implementation amendment (2026-12-02): installed raw stage scripts resolve their owning CLI's
internal runtime exports, with a recognized checkout fallback. The coordinator lives in kk-wiki and reuses its
validation, journal locking and recovery writes; recognition remains in scripts. Registry discovery
selects the existing caption worker. One exclusive normalization slot per vault spans recognition;
a crash leaves `normalization.lock` with its owner PID for operator inspection/removal. Converter
output is bounded to 16 MiB, accepted text to 2 MiB. Audio phases share one 900s deadline. Browser
uploads use XHR byte progress, cancellation during hashing/transfer, and pending-input polling.
The native callback normalizes asynchronously; explicit proposal authoring uses the existing
validator and reviewed apply API. The upload handler never generates prose.
The real-browser upload E2E lives under `apps/cli/tests/wiki-upload.e2e.test.ts` so server-side vault
mechanics resolve through the CLI's existing dependencies; it mounts the real Board component.
No I3 dependency exists. Backend/model provisioning is still explicit and outside intake.

## 2. Initial formats and budgets

One file per request: strict UTF-8 .txt/.md, PDF, PNG/JPEG and WAV/MP3. Reject archives, HTML/SVG,
office documents, video, playlists, executables, symlinks/directories on local CLI capture and
mismatched declared format/name/signature. Filename is bounded display metadata (255 UTF-8 bytes,
no NUL/control/path separators); actual file bytes determine supported kind. Generated custody
paths never contain that name. Do not treat MIME/extension as proof that content is safe.

Hard product budgets: 25 MiB original bytes, 25 PDF pages, 20 megapixels for source images,
300 seconds of audio, 2 MiB accepted normalized text, upload deadline 120s, normalization job
deadline 900s. One in-flight upload and one normalization slot per vault; the I2 vault lock has no
scopes, so uploads/normalization stage outside it and only journal appends take it.
Overflow, corrupt/encrypted media, empty text/silence or any page failure is explicit; never
silently truncate content and claim complete normalization. These are engineering budgets,
not measured performance promises or claims of an OS sandbox.

Bound stream reads independently of Content-Length, use exclusive owned staging paths, and handle
disk-full/cancel errors without received/success. Normalizers write owned output files; check file
sizes before loading and cap accepted result/output. Use the house process executor with argv
arrays, per-tool/job deadlines and process-group termination. No arbitrary request argv/env.

## 3. Deterministic custody and provenance

Extend planned capture additively:
kk wiki capture <local-file> --type file --json.
URL/text and legacy ingest signatures/envelopes stay supported. Binary stdin is outside this
initial file mode; '-' still works for existing text/URL behavior. CLI opens an actual regular
file without following symlinks and detects changes during capture; concurrent modification
fails rather than inventing a stable original.

Shared planned helper captureFile receives bounded bytes/metadata, expected size/hash where
provided, and the configured vault. Compute SHA-256 independently; retain original bytes under
the I2 .kk/wiki/inputs/<inputId>/<captureId> convention using generated identifiers, original.bin
and manifest.json inside the owned capture. Flush original + manifest, append received through
the existing I2 vault lock/journal (no journal fsync), then acknowledge. A normalized snapshotId does not exist yet.
inputId binds vault namespace and original-byte hash; duplicate bytes share identity and record
distinct captures/attempts without replaying an accepted proposal. Different bytes never replace
an original, and filename equality is not enough to infer source supersession.

Normalized evidence is an immutable pair raw/file/<normalizationId>.md and .json, written via I2
recovery, not a new mutable source database. normalizationId hashes original digest, backend
identity/version, parameter hash and output bytes. Keep legacy RawSourceType/ingest behavior;
this is an additive file-normalization document, not pretending audio is HTML.

Planned FileNormalization shape:
{ inputId, captureId, originalSha256, mediaKind, normalizer: {name,version,parametersHash},
  text, segments: [{text,locator,confidence?}], warnings }.
mediaKind is text|pdf|image|audio. Locators are validated tagged values:
line {startLine,endLine}, page {page}, box {page,x,y,width,height,imageWidth,imageHeight},
time {startSec,endSec}. Values are finite, in range, tied to the immutable original; serialize
stable locator strings for I2 SourceRef and claim footnotes. Confidence, when supplied by OCR,
is a backend diagnostic, not truth probability or human verification. No fabricated ASR confidence.

Retain originals and normalized sidecars for received/failed/pending/proposed/referenced/recovery
states. planGc scans only raw/<RAW_SOURCE_TYPES> and raw/tmp, so .kk/wiki/inputs and raw/file are
never candidates; no GC change, a test pins this. Preview/publish still projects content only: original binaries are never
automatically published or synced to new services. No automatic original retention pruning.

## 4. Page-aware document and image normalization

The existing normalization node branches by validated media kind; no second workflow/queue.
TXT/Markdown use strict UTF-8 with stable line locators, no evaluation of frontmatter/scripts.
For PDF, probe page count/encryption with local pdfinfo, extract each page using pdftotext -f/-l.
All pages must be accounted for. Text-empty pages rasterize via pdftoppm with max dimension 2048
and run Tesseract TSV. PNG/JPEG use bounded local dimension probing before OCR.
Use local Tesseract with eng+chi_sim language data; parse TSV text, word boxes and confidence.
Validate coordinates against the actual raster dimensions and page number.

Text-bearing PDF pages use embedded text; OCR only covers text-empty pages in this initial pass.
Record that coverage limit and warn when visual content is not represented; do not claim chart/
table/image semantics. Implementation comment:
shortcut: OCR only text-empty PDF pages, upgrade when inline image text on text pages is required.
If an OCR-needed page cannot be processed, fail the attempt with original and progress retained.

Readiness checks concrete required binaries/language data; no OCR claim from MarkItDown presence.
Tesseract was absent on the planning host and is provisioned by the operator (2026-12-01:
`brew install tesseract tesseract-lang`, recorded in README → External Dependencies). Missing
Tesseract/language data is normalization.failed
with reason capability.unavailable in the existing I2 failed state. Keep originals for retry.
Adding host binaries/data is separate operator provisioning subject to project approval policy;
no auto install. Real OCR E2E acceptance cannot be marked passed until a provisioned host runs it.
Recognition remains unverified and enters I2 proposal review, never direct canonical prose writes.

## 5. Local timestamped audio

Accept WAV/MP3 only after signature and ffprobe inspection, with protocol whitelist file,pipe,
duration/sample bounds and no playlist/external protocols. Metadata is insufficient: first decode
at most 301 seconds into owned 16kHz mono PCM/WAV, count actual samples, and reject more than 300
seconds or invalid/inconsistent duration. Never accept a silently truncated long input. Feed this
bounded local WAV to the existing caption worker, retaining original-file timestamps/hash;
do not use generic MarkItDown audio. Bound the decoded temporary output and test deceptive duration
metadata, so compression or false headers cannot bypass the sample budget.

Resolve the video-gen PluginRecord.dir via existing multi-root discovery; require its locked
project and python/align_captions.py contract. Spawn:
uv run --project <resolved-dir> --locked --offline --no-sync --no-dev python
<resolved-dir>/python/align_captions.py --audio <owned-path> --out <owned-json>
--model <existing-local-model-dir>.
Require host-only KK_WIKI_ASR_MODEL_DIR, a real existing model directory, and provisioned uv env;
HF_HUB_OFFLINE=1 and TRANSFORMERS_OFFLINE=1. No model names implying download, online sync, cloud
recognition, automatic wheel installation or fallback. Resolve only host-owned settings; browsers
cannot choose executables/projects/models. Record resolved worker/version/model digest/parameters.
The existing project already declares faster-whisper; no new ML dependency graph is introduced.

Validate worker JSON independently: nonempty words, finite nonnegative start/end within probed
duration, end>=start and nondecreasing starts. Preserve detected language and map word groups to
stable timestamp locators. Silence, malformed JSON, missing worker/model, deadline/cancel and
invalid time spans fail explicitly. Model availability and accuracy require actual fixture runs;
preflight file presence alone is not a successful recognition result. Tests must demonstrate no
download/remote calls; reuse the existing worker rather than modifying unrelated video behavior.

## 6. Guarded inbox transport and source review

Extend the planned 0478 inbox and its existing configured-vault API:
- GET /api/wiki/vaults/:vaultId/inbox/capabilities (via `kk stage run wiki-normalize-probe`; apps/cli
  cannot import stage scripts): per-kind available/reason and budgets. Availability
  means preflight satisfied, not certified recognition quality; refresh on attempt failure.
- POST /api/wiki/vaults/:vaultId/inbox/files (matched before the generic 256 KiB body read): raw application/octet-stream, never unbounded formData.
  Metadata includes ASCII percent-encoded display filename, declared kind/size and SHA-256.
  Bound metadata lengths and decode strictly. Same-origin/host/action header checks and actions
  enabled guard precede stream handling.
- The wiki inbox has no preview/token (action-plane tokens are argv-bound executor launches).
  Upload requires an exact, present Origin plus X-KK-Action: 1; declared name/kind/size/SHA-256
  headers must match independently streamed bytes. Mismatch launches no normalizer; identical
  bytes deduplicate by inputId and cannot replay applied page material.
- After durable capture return 202 with existing input/capture/attempt IDs. Launch the same I2
  digest job asynchronously. If launch fails, preserve received input and an actionable failed
  attempt/retry action; no false completed state.

Existing URL/text transport and FetchLike remain unchanged. Add one upload helper in the wiki
module (apps/board/src/wiki/upload.ts, reusing moduleApiRoot; the wiki module does not use BoardClient), using native XMLHttpRequest for real byte progress/cancel
and the same gateway-aware module URL construction; components do not issue their own requests.
Client checks 25 MiB before hashing for preview; server rechecks all values and stream bytes.

Use existing host controls for file selection, readiness, progress, cancel, failure and retry.
Do not offer unavailable OCR/audio processing as ready; errors still retain captured originals.
Keyboard users get the same actions and live status. Extraction preview shows page/box/time
locators, warnings and unverified state before I2 proposal review/apply. No automatic acceptance.

Source read/download handlers resolve input/capture IDs through the manifest, not request paths.
Raw originals are attachments with safe Content-Disposition and nosniff; no inline PDF/HTML/SVG.
Show safe rasterized page/image evidence and transcript timestamps through I2 reader conventions;
all text stays inert. No new public publishing surface or credentials.

## 7. Tasks, verification and known blockers

Four vertical tasks:
1. Custody/capture/retention contract and CLI is the I4 entry task, consuming completed I2
   0475/0476/0478 capture, normalization and inbox contracts (and transitive lock/raw/provenance
   prerequisites). This shared entry barrier lets later tasks inherit external prerequisites.
   E2E stream interruption, symlink, size/signature/hash mismatch,
   duplicate/disk failure and GC evidence.
2. Document/image normalization into the existing digest node; depends on task1 (inherits 0476).
   Real bilingual text, mixed/scanned PDF and image fixtures, plus unavailable/corrupt cases.
3. Audio normalization through the existing worker; depends on task1 (inherits 0476).
   Real provisioned model/worker on short ZH/EN samples; silence, missing model and timeout cases.
4. Browser upload/progress/source review; depends on task2–3 (inherits task1 and 0478).
   Real browser/API temporary vault, byte-progress/cancel/retry, guarded refusal and review flow.

Estimates 6h/8h/6h/8h; split by independently verifiable behavior, not schema/API/UI layers.
Each writes failure cases and E2E fixtures before implementation. Retain original/normalized hashes,
recognition/source-locator JSON, process evidence without sensitive bodies, screenshots and replay
commands. Fake process seams can verify refusal branches; cannot replace real recognition evidence.
Missing backend/model provisioning blocks relevant acceptance, never a skipped success.
Recognition fixtures carry independently annotated expected EN/ZH keywords and source page/box/time
locations. E2E must assert the expected recognized content and locator bounds against those fixtures;
converter exit zero or nonempty text alone cannot establish that recognition works.

Workflow stage-body edits belong to future implementation and need the project's explicit
workflow/config approval rules where applicable, refreshed bundle and installed-runtime checks.
No such edit, install, model download, live-vault mutation or deployment occurs in this planning run.
Final implementation owes lint/tests/build and Spur gates; prior suite failures remain separate.

## 8. Sources

[Research](../plans/2026-12-01-wiki-file-media-intake-brainstorm.md) records installed-source evidence
and primary MarkItDown, Tesseract and faster-whisper sources checked 2026-12-01. No recognition
accuracy or throughput result has been measured during planning.
