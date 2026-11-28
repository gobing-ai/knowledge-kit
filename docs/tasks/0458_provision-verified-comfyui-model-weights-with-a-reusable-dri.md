---
schema_version: 1
name: Provision verified ComfyUI model weights with a reusable Drive cache
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.386Z
updated_at: "2026-11-28T17:24:23.194Z"
feature_id: D91
priority: P2
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0458. Provision verified ComfyUI model weights with a reusable Drive cache

### Background

The shared runner can mount Drive for existing models, while the reference notebook uses a scoped Drive API client for a resumable, content-verified cache. Its four base H3 paths, lengths and SHA-256 values match the Hugging Face LFS metadata for revision `4b53a35191437de05370da548e59aeabe2a5a09a`. See `plugins/generations/video-gen/src/colab-runner.ts:183`, the pinned [notebook](https://gist.githubusercontent.com/lencx/46cc7be77b89ea1d4667b18938b432e3/raw/2558e87a65345ca128f2de5f83656e385b1c975f/ComfyUI%20Model%20Setup.ipynb), and [HF revision metadata](https://huggingface.co/api/models/Comfy-Org/MiniMax-H3/revision/4b53a35191437de05370da548e59aeabe2a5a09a?blobs=true). Covers D91 R6.

**Refine corrections (2026-11-27)**

- The mounted Drive used by existing workers and the notebook's Drive API cache are separate mechanisms. The new provisioner uses the scoped API cache and leaves other workers on their existing storage path.
- The cache contract previously left model pins and restore-only behavior implicit. The catalog pins the four base I2V weights and the worker restores only during a GPU render.

### Requirements

- [x] R1. Provision the pinned FL2VA model group from a manifest with source revision, destination, byte count and SHA-256.
- [x] R2. Preflight free space for missing weights, resume uploads from Drive's confirmed offset, and verify restored files before atomic promotion.

### Acceptance Criteria

- [x] AC1 — Drive cache restores verified weights on a fresh runtime (req: R1; R2)

- [x] AC1 — evidence. The cache fixture interrupts population, asserts the confirmed offset, then restores into a fresh temporary directory and verifies the bytes and corrupt-object rejection.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:51:04.022Z

Keep cache population separate from inference. Provenance and byte integrity are checked before local installation.

#### Q&A entry — 2026-11-28T06:56:41.229Z

Use the four verified base FL2VA weights from the pinned source. Scope population and restore to an independent Drive API cache.

### Design

Add `plugins/generations/video-gen/python/comfyui_model_cache.py` and a sibling `comfyui-h3-models.json`. Manifest rows are `repo`, `revision`, `relativePath`, `bytes` and `sha256`. Use `Comfy-Org/MiniMax-H3@4b53a35191437de05370da548e59aeabe2a5a09a` and the four base I2V weights verified in Background. Keep other model groups, turbo LoRA and changes to existing Wan/avatar caches outside scope. Reject unsafe paths and unknown fields. Provider acceptance uses the same immutable manifest.

Provide separate `populate` and `restore` operations. Populate checks missing bytes against Drive quota, stages pinned downloads, validates SHA-256 and size, verifies final upload metadata and persists resumable-session information privately on the current VM. Recovery follows the remote offset, and an expired session requires checking for an already completed object before replacement. Let restore adopt a matching local weight or stream Drive bytes into a sibling temporary file. Verify content before promotion; invalid or missing entries fail with the model path and the populate recovery step. Keep the model cache separate from media and read OAuth credentials through the intended runtime's approved secret path using `drive.file`. No secret values, upload-session URLs or weights in receipts.

0459 depends on the `restore` operation and model manifest, with a typed report of verified model/cache source. Keep real cache population and cold/warm GPU rehearsal in that task. Use the Drive REST behavior already proven in the reference and a fake transport harness with tiny payloads for this task.

### Plan

- [ ] Create tiny pinned-weight fixtures and fake Drive interruption, insufficient quota, stale object and corrupt restore responses.
- [ ] Implement the populate/restore contract with verified atomic installation and bounded errors. Record the launch command and approved secret reference without storing values.
- [ ] Add a repeatable Python cache fixture under the plugin tests that records resumed offsets and successful fresh-directory restore with no upstream model download.

### Solution

**The pinned set.** `plugins/generations/video-gen/python/comfyui-h3-models.json` carries the four
MiniMax H3 FL2VA weights at `Comfy-Org/MiniMax-H3@4b53a35191437de05370da548e59aeabe2a5a09a` — path,
remote path, byte count and SHA-256 each (40.07 GB total). The values are the pinned sizes/digests
published by the source, not measurements of a local copy.

**The provisioner.** `python/comfyui_model_cache.py` (stdlib only) validates that manifest strictly
(`load_manifest`, unknown fields / absolute or traversing paths / repeated paths / non-64-hex digests
refused), and exposes two operations:

- `populate` (`:205`) keys "missing" on the **cache**, not on the local tree — a VM that holds the
  weights is exactly the one that fills Drive. It preflights the missing bytes against the Drive quota,
  verifies every local weight's size and SHA-256 against the pin, resumes an interrupted upload from
  Drive's confirmed offset (`_upload_row`, session ids persisted owner-only in `--state`), adopts an
  already-completed object when a session has expired, and re-checks the object's reported size and
  digest after the upload.
- `restore` (`:296`) adopts a matching local weight or streams the object into a sibling `.part` file,
  verifies size + SHA-256 and promotes with `os.replace`; a corrupt or absent object fails naming the
  model path and the `populate` recovery step, and the `finally` removes any partial file.
- Receipts carry paths, sizes and digests only: no tokens, no upload-session URLs, no weight bytes.

`python/drive_client.py` is the `drive.file`-scoped transport behind the `DriveTransport` protocol:
quota via `about.get`, lookup via `files.list`, resumable upload via `files.create` + `Content-Range`
PUTs (308 answers carry the confirmed offset, 404/410 raise `UploadExpired`), download via
`alt=media`. The credential is read from the runtime's approved secret file
(`KK_DRIVE_TOKEN_FILE`, default `~/.config/kk/drive-token.json`) and never logged.

**Evidence.** `python/tests/test_comfyui_model_cache.py` runs the whole contract against an in-memory
Drive with tiny payloads: a dropped chunk (confirmed offset > 0 and < size), the resume, a fresh
runtime restoring verified bytes with no `.part` left behind, local adoption, quota refusal, a
tampered local weight, a corrupt cache object, a cold cache, an expired session adopting a completed
object, and seven manifest refusals. `plugins/generations/video-gen/tests/comfyui-cache.test.ts`
(heavy tier) runs that suite through the plugin's uv environment and asserts the scenario count, so a
silently emptied suite cannot read as green. `README.md` §5a documents both operations, the refusal
list and the credential path.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — Provision the pinned FL2VA model group from a manifest with source revision, destination, byte count and SHA-256 | MET | `plugins/generations/video-gen/python/comfyui-h3-models.json` (four MiniMax H3 FL2VA weights at `Comfy-Org/MiniMax-H3@4b53a35…`, each with `relativePath`/`remote`/`bytes`/`sha256`); `python/comfyui_model_cache.py:106` (`load_manifest` validates schema, group/repo/revision, and every row), `:168` (`resolve_local` re-checks containment), `:205` (`populate`). Tests: `python/tests/test_comfyui_model_cache.py` — manifest refusals (unknown field at document and row level, trailing `..`, absolute path, short digest, zero bytes, wrong schemaVersion) and the CLI's manifest summary (`test_manifest_rejects_unsafe_paths_unknown_fields_and_bad_digests`, `test_manifest_cli_prints_the_pinned_set…`) |
| R2 — Preflight free space for missing weights, resume uploads from Drive's confirmed offset, and verify restored files before atomic promotion | MET | Quota preflight before any transfer (`:209-219`); resume from `upload_offset` with the session persisted owner-only (`read_state`/`write_state` `:177`/`:186`, `_upload_row` `:265`); post-upload re-verification of the object's reported size/digest; `restore` (`:296`) streams to a `.part` sibling, verifies size + SHA-256 and promotes with `os.replace`, removing the partial in `finally`. Tests: `test_interrupted_population_resumes_then_restores_into_a_fresh_runtime` (confirms 0 < offset < size, then a fresh-directory restore whose bytes hash to the pin and leave no `.part`), `test_population_refuses_when_the_drive_has_no_room`, `test_restore_rejects_a_corrupt_cache_object_and_leaves_no_partial`, `test_restore_refuses_an_empty_cache_with_the_populate_recovery_step`, `test_expired_session_adopts_a_completed_object_instead_of_reuploading` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Drive cache restores verified weights on a fresh runtime | MET | test | `plugins/generations/video-gen/tests/comfyui-cache.test.ts` runs the fixture suite through the plugin's uv environment and asserts both the outcome and `Ran 9 tests`, so an emptied or skipped suite cannot read as green; the interruption/offset/fresh-restore scenario is the first fixture test above. The transport the fixture substitutes is the same protocol the production client implements (`python/drive_client.py:52`) |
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

- 2026-11-28T17:17:22.379Z todo → wip (system)
- 2026-11-28T17:24:21.507Z wip → testing (system)
- 2026-11-28T17:24:23.185Z testing → done (system)

