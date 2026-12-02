---
schema_version: 1
name: Capture wiki files with immutable original evidence
status: done
template: feature-impl
created_at: 2026-12-01T16:56:53.193Z
updated_at: "2026-12-02T17:35:40.554Z"
feature_id: I4
priority: P1
tags:
  - wiki
  - I4
  - files
estimate_hours: 8

dependencies: ["0475", "0476", "0478"]
done_forced: "false"
done_reason: unforced close
---

## 0482. Capture wiki files with immutable original evidence

### Background

Implements R1 — Capture original file bytes durably before acknowledging intake. This task owns deterministic file custody, the `--type file` CLI route, the shared FileNormalization contract and the single normalization stage/node that 0483/0484 extend. It does not own recognition or UI. E6 D1 L2 C1 R1.

Current-tree premises (verified 2026-12-01 at a03b3a17):
- I2 0475/0476/0478 are **shipped**, not planned. `captureWikiInput` (`packages/kk-wiki/src/journal.ts:173`) writes a JSON text envelope to `.kk/wiki/inputs/<inputId>/<captureId>` and appends `received`. `deriveInputId` and `InputRecord.originType` accept only `'url' | 'text'` (`journal.ts:59`, `journal.ts:91`). The reducer coerces any other originType to `'text'` (`journal.ts:241`). Event `kind` doubles as the input status (`received → normalizing → queued → …`, `failed`).
- `kk wiki capture <source|-> --type <url|text>` is `apps/cli/src/wiki/inputs.ts:40` (`runCapture`) behind `apps/cli/src/commands/wiki.ts:294`. The legacy `kk wiki ingest` route (`apps/cli/src/wiki/ingest.ts:49`, `detectSourceType`) and `RAW_SOURCE_TYPES = url|pdf|html|rss` (`packages/kk-wiki/src/raw.ts:13`) are separate and stay unchanged.
- `plugins/kk/workflows/kk-wiki-digest.yaml` has **no normalization node**: `inspect_input → validate_proposal → apply_proposal → compile_and_lint`. Nothing in the tree emits `normalizing`, and nothing turns a capture into a snapshot.
- The house `FileSystem` (`@gobing-ai/ts-runtime` 0.8.8, `src/file-system.ts`) is UTF-8 string-only and has no fsync. `sha256Hex` (`recovery.ts:98`) hashes strings, and `appendWikiEvent` (`journal.ts:110`) appends without fsync. kk-wiki currently imports no `node:fs`.
- `acquireVaultLock(vaultRoot, owner, operationId, fs)` (`recovery.ts:140`) is one per-vault `lock.json`; it has no named scopes.
- `planGc` (`gc.ts:55`) only scans `raw/<RAW_SOURCE_TYPES>/` and `raw/tmp`. Never scanned: `.kk/wiki/inputs/` and any new `raw/file/`.

**Refine corrections (2026-12-01)**
1. I2 capture/normalization/inbox are shipped, so the task no longer waits on "future" contracts. Deps 0475/0476/0478 are already met.
2. The task treated the I2 normalization stage as existing. It does not exist. This task now introduces the one `wiki-normalize` stage plus its `normalize_input` digest node, so that 0483/0484 add branches instead of racing to create it (the two are parallel siblings).
3. Binary custody cannot use `FileSystem`, which is string-only. The new module uses Bun/`node:fs/promises` directly for bytes, and `FileHandle.sync()` for the original and the manifest.
4. "Append received + fsync" claimed a journal fsync that `appendWikiEvent` does not provide. Durability is guaranteed for the original and manifest only. The journal's lack of fsync is recorded as an inherited I2 limit and is not changed here.
5. Dropped the planned "distinct lock scopes": the lock has no scopes. Bytes are staged outside the lock, and only the journal append takes the existing vault lock.
6. Dropped the GC extension: `planGc` never scans `.kk/wiki/inputs` or `raw/file`, so retention already holds without code. A test asserts this instead.
7. Re-estimated 6h → 8h for the added stage/node skeleton.

### Requirements

- [x] R1. Capture one regular local file of at most 25 MiB through `kk wiki capture <file> --type file`. The capture independently validates magic-byte kind (txt/md strict UTF-8, PDF, PNG, JPEG, WAV, MP3), size and SHA-256. It rejects symlinks, directories, mutation during the read, mismatched declared kind and unsupported forms. The URL/text routes and the legacy ingest route stay unchanged.
- [x] R2. Persist `original.bin` and `manifest.json` (both fsynced) under `.kk/wiki/inputs/<inputId>/<captureId>/` before appending `received`. Duplicate bytes share an `inputId` and record a new capture. A retry never overwrites an original or replays an applied proposal.
- [x] R3. Define and validate the `FileNormalization` contract and its immutable `raw/file/<normalizationId>.{md,json}` evidence. Add the single `wiki-normalize` stage and digest node. The stage emits `normalizing`, then `queued` with a snapshot or `failed` with a reason, keeps originals, and reports `capability.unavailable` for kinds whose branch is not yet implemented.

### Acceptance Criteria

- [x] AC1 — Capture original file bytes durably before acknowledging intake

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

**Files**
- New `packages/kk-wiki/src/file-capture.ts`: `detectMediaKind`, `captureWikiFile`, `FileNormalization`, `validateFileNormalization`, `writeFileNormalization`.
- Edit `journal.ts`: originType becomes `'url' | 'text' | 'file'`, `deriveInputId('file', sha)`, and the reducer keeps `'file'`.
- `apps/cli/src/wiki/inputs.ts`: `--type file` branch.
- New `plugins/kk/scripts/wiki-normalize-stages.ts`, plus a `case 'wiki-normalize'` in `kk-workflow-stages.ts`.
- `plugins/kk/workflows/kk-wiki-digest.yaml`: node `normalize_input` between `inspect_input` and `validate_proposal`.
- Export from `packages/kk-wiki/src/index.ts`.

**Frozen contract**
```ts
export type WikiMediaKind = 'text' | 'pdf' | 'image' | 'audio';
export const WIKI_FILE_MAX_BYTES = 25 * 1024 * 1024;
export function detectMediaKind(head: Uint8Array, name: string): { kind: WikiMediaKind; format: 'txt'|'md'|'pdf'|'png'|'jpeg'|'wav'|'mp3' } | undefined;
export interface FileCaptureManifest { version: 1; inputId: string; captureId: string; mediaKind: WikiMediaKind; format: string; displayName: string; byteLength: number; sha256: string; capturedAt: string }
export async function captureWikiFile(options: { vaultRoot: string; bytes: AsyncIterable<Uint8Array>; displayName: string; declared?: { kind?: WikiMediaKind; byteLength?: number; sha256?: string }; fileSystem?: FileSystem }): Promise<CaptureInputResult & { manifest: FileCaptureManifest }>;
export type SourceLocator =
  | { type: 'line'; startLine: number; endLine: number }
  | { type: 'page'; page: number }
  | { type: 'box'; page: number; x: number; y: number; width: number; height: number; imageWidth: number; imageHeight: number }
  | { type: 'time'; startSec: number; endSec: number };
export interface FileNormalization { version: 1; inputId: string; captureId: string; originalSha256: string; mediaKind: WikiMediaKind; normalizer: { name: string; version: string; parametersHash: string }; text: string; segments: { text: string; locator: SourceLocator; confidence?: number }[]; warnings: string[] }
export function validateFileNormalization(n: unknown, manifest: FileCaptureManifest, bounds?: { pages?: number; durationSec?: number }): { ok: true; value: FileNormalization } | { ok: false; error: string };
export function locatorString(l: SourceLocator): string; // e.g. "page=3", "box=3:10,20,100,40@2048x1536", "time=1.250-2.800", "line=4-9"
export async function writeFileNormalization(vaultRoot: string, n: FileNormalization, fs?: FileSystem): Promise<{ normalizationId: string; mdPath: string; jsonPath: string }>;
```

**Custody**
- Stream into `inputs/<inputId>.staging-<captureId>` with exclusive create (`wx`), counting bytes and hashing as the stream arrives. If the count passes the cap, abort and unlink, whatever the declared size said.
- Reject a declared size or SHA-256 that does not match. Detect the kind from the first 16 bytes plus the extension. Text must decode as strict UTF-8 (`TextDecoder('utf-8', { fatal: true })`).
- `inputId = in_${sha256('file:' + sha256).slice(0, 16)}`. The journal is per vault, so the vault namespace is implicit.
- Write `manifest.json`, `fsync` both files and the directory, rename staging into `inputs/<inputId>/<captureId>/`, then `appendWikiEvent` with `kind: 'received'` and `data { captureId, originType: 'file', originSummary: 'file:<sha12> <displayName> (<bytes> B)', payloadDigest: sha256, mediaKind }`.
- The display name is at most 255 UTF-8 bytes, with no NUL, control characters or `/`/`\\`. It never appears in a path.
- For a local file, the CLI calls `lstat` and refuses unless it is a regular non-symlink file. It opens with `O_NOFOLLOW`. When the stream ends it compares `fstat` size and mtime with the pre-read stat and refuses on a change (`wiki.capture.mutated`).

**Normalization evidence**
- `normalizationId = nrm_${sha256(originalSha256 + normalizer.name + version + parametersHash + jsonBytes).slice(0, 16)}`.
- It is written through `applyManagedWrites` with `preimageSha256: null` under `raw/file/`. Re-normalizing identical output is a no-op, and different output gets a new id. Nothing overwrites.
- The `.md` holds frontmatter `{ source: inputs/<inputId>/<captureId>, original_sha256, normalization_id }` plus the text, with locator strings on segment boundaries.
- Validation:
  - Every number is finite.
  - Lines: `1 ≤ start ≤ end`.
  - Pages: `1..bounds.pages`.
  - Boxes: inside the image dimensions.
  - Time: `0 ≤ start ≤ end ≤ durationSec`, with nondecreasing starts.
  - Text is non-empty and at most 2 MiB.
  - `originalSha256` must equal `manifest.sha256`.

**Stage**
- Invocation: `kk stage run wiki-normalize <vault> <inputId>`.
- Load the reduced record. An originType other than `file` is a pass-through no-op (exit 0), so URL/text digests keep working.
- Read the latest manifest, emit `normalizing`, and dispatch on `mediaKind` to a branch map. In this task every kind maps to `unavailable('<kind> normalization not implemented')`. 0483 fills text/pdf/image and 0484 fills audio.
- On success: `writeFileNormalization`, then emit `queued` with `snapshotId = normalizationId`.
- On failure: emit `failed` with `data.error = '<reason>: <detail>'`, where the reason is one of `capability.unavailable | media.invalid | budget.exceeded | deadline | recognition.empty`. The stage exits nonzero and the original stays.
- Deadline: 900 s through the house `NodeProcessExecutor`.

**Workflow node**
- `normalize_input` runs `kk stage run wiki-normalize "${vars.vault}" "${vars.input_id}"`.
- Editing `plugins/kk/workflows/` needs explicit operator approval at implement time, under the project's workflow-edit rule (I4 design §7). Without that approval, stop at a ready diff.
- After editing, run `bun scripts/bundle-plugins.ts` and sync to the installed package per AGENTS.md.

**Retention**
No GC change is needed. A test proves that `planGc` never lists `.kk/wiki/inputs/**` or `raw/file/**`.

**Not in scope**
Recognition, inbox HTTP, UI, binary stdin (`-` keeps its text/URL meaning), and journal fsync, which is an inherited I2 limit.

**Authority**
ADR-048/063/064 and `docs/design/kk-wiki-file-media-intake.md` §3. No new dependency or runtime.

**Evidence**
Retain `packages/kk-wiki/tests/artifacts/wiki-file-capture/capture-replay.json`, which holds hashes, IDs, journal lines and rejection codes.

**Run budget**
`requireDiff=true`. Budget 8h. Retain partial artifacts after 90 minutes.

### Plan

- [x] Write failing E2E tests in `packages/kk-wiki/tests/file-capture.test.ts` and `apps/cli/tests/wiki-capture-file.test.ts`, using a temp vault and real files. Cover each supported kind, oversize (stream above 25 MiB with a lying declared size), symlink, directory, a signature that does not match its extension, invalid UTF-8, a declared hash mismatch, mutation during the read, a duplicate capture (same `inputId`, new `captureId`), a disk/rename failure leaving no `received`, the validator's out-of-range locators, the stage pass-through for URL/text, `capability.unavailable` for unimplemented kinds, and a GC non-listing.
- [x] Implement `file-capture.ts` and the journal originType widening. Wire `--type file` into `runCapture` and update the help text.
- [x] Implement `wiki-normalize-stages.ts` with the branch map, the stage dispatch case, and the `normalize_input` digest node (after operator approval). Then run `bun scripts/bundle-plugins.ts` and the installed-package sync.
- [x] Write `capture-replay.json`. Update `docs/04_DESIGN.md` (capture surface and stage) and I4 design §3 in the same commit. Run `bun run lint`, `bun run test`, `bun run build` and `spur rule run`.

### Solution

Core file custody, CLI `--type file` route, `FileNormalization` contract, `wiki-normalize` stage, `04_DESIGN.md` surface docs, tests, and `capture-replay.json` were already landed on `main` (`ea75e202`, `8af38876`, `672190db`). This pass completed the remaining workflow wiring:

- `plugins/kk/workflows/kk-wiki-digest.yaml:16-30`: added the `normalize_input` DAG node (`dependsOn: [inspect_input]`) running `kk stage run wiki-normalize "${vars.vault}" "${vars.input_id}"`, and updated `validate_proposal` to depend on `normalize_input` (after explicit operator approval).
- Refreshed bundled plugins via `bun scripts/bundle-plugins.ts` and validated the workflow with `spur workflow validate plugins/kk/workflows/kk-wiki-digest.yaml --json`.

Verification repair (2026-12-02): UTF-8 signature prefixes may end within a multibyte code point; complete capture still uses fatal UTF-8 validation. Normalization validates malformed metadata without throwing. The stage now delegates original-byte rehashing, normalization validation, journal writes and guarded recovery to internal owning-CLI runtime exports (ADR-064 implementation amendment). A separate exclusive per-vault normalization slot prevents overlapping converters and releases on failure. Evidence: apps/cli/tests/wiki-normalization-boundary.e2e.test.ts and wiki-normalize-installed.test.ts. A crash-held slot requires inspection of its recorded PID before removal; no canonical write lock spans recognition.

Gate-alignment clarification: deterministic normalization coordination lives in packages/kk-wiki/src/file-capture.ts and is re-exported by the owning CLI; the CLI process/registry adapter has no direct filesystem import. Source boundary E2E is apps/cli/tests/wiki/normalization.test.ts. The browser-only XHR transport is the sole ADR-064 exception to no-xml-http-request; actual rule falsification at .spur/run/I4-xhr-negative.json proves backend XHR is still refused.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/kk-wiki/src/file-capture.ts:323; apps/cli/src/wiki/inputs.ts:53; apps/cli/tests/wiki-capture-file.test.ts:33; apps/cli/tests/wiki/normalization.test.ts:43 — bounded local file intake, symlink/directory/stdin refusals and concurrent mutation refusal |
| R2 | MET | packages/kk-wiki/src/file-capture.ts:182; packages/kk-wiki/tests/file-capture.test.ts:115; apps/cli/tests/board/wiki-upload.test.ts:179 — original and manifest fsync precede received, independent hash/size, duplicate identity and immutable retained bytes |
| R3 | MET | packages/kk-wiki/src/file-capture.ts:385; packages/kk-wiki/src/file-capture.ts:488; packages/kk-wiki/src/file-capture.ts:536; apps/cli/tests/wiki/normalization.test.ts:66; apps/cli/tests/wiki-normalize-installed.test.ts:18 — validate original/normalization, guarded immutable paired evidence, serialized conversion and safe failure/retry |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — Capture original file bytes durably before acknowledging intake | MET | test | packages/kk-wiki/src/file-capture.ts:323; apps/cli/src/wiki/inputs.ts:53; apps/cli/tests/wiki-capture-file.test.ts:33; apps/cli/tests/wiki/normalization.test.ts:43 — bounded local file intake, symlink/directory/stdin refusals and concurrent mutation refusal; packages/kk-wiki/src/file-capture.ts:182; packages/kk-wiki/tests/file-capture.test.ts:115; apps/cli/tests/board/wiki-upload.test.ts:179 — original and manifest fsync precede received, independent hash/size, duplicate identity and immutable retained bytes; packages/kk-wiki/src/file-capture.ts:385; packages/kk-wiki/src/file-capture.ts:488; packages/kk-wiki/src/file-capture.ts:536; apps/cli/tests/wiki/normalization.test.ts:66; apps/cli/tests/wiki-normalize-installed.test.ts:18 — validate original/normalization, guarded immutable paired evidence, serialized conversion and safe failure/retry |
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

- 2026-12-02T04:45:48.009Z todo → wip (system)
- 2026-12-02T04:48:16.836Z wip → testing (system)
- 2026-12-02T04:48:18.095Z testing → done (system)

