---
schema_version: 1
name: Provision verified ComfyUI model weights with a reusable Drive cache
status: todo
template: feature-impl
created_at: 2026-11-28T06:50:25.386Z
updated_at: "2026-11-28T06:56:41.231Z"
feature_id: D91
priority: P2
estimate_hours: 5

---

## 0458. Provision verified ComfyUI model weights with a reusable Drive cache

### Background

The shared runner can mount Drive for existing models, while the reference notebook uses a scoped Drive API client for a resumable, content-verified cache. Its four base H3 paths, lengths and SHA-256 values match the Hugging Face LFS metadata for revision `4b53a35191437de05370da548e59aeabe2a5a09a`. See `plugins/generations/video-gen/src/colab-runner.ts:183`, the pinned [notebook](https://gist.githubusercontent.com/lencx/46cc7be77b89ea1d4667b18938b432e3/raw/2558e87a65345ca128f2de5f83656e385b1c975f/ComfyUI%20Model%20Setup.ipynb), and [HF revision metadata](https://huggingface.co/api/models/Comfy-Org/MiniMax-H3/revision/4b53a35191437de05370da548e59aeabe2a5a09a?blobs=true). Covers D91 R6.

**Refine corrections (2026-11-27)**

- The mounted Drive used by existing workers and the notebook's Drive API cache are separate mechanisms. The new provisioner uses the scoped API cache and leaves other workers on their existing storage path.
- The cache contract previously left model pins and restore-only behavior implicit. The catalog pins the four base I2V weights and the worker restores only during a GPU render.

### Requirements

- [ ] R1. Provision the pinned FL2VA model group from a manifest with source revision, destination, byte count and SHA-256.
- [ ] R2. Preflight free space for missing weights, resume uploads from Drive's confirmed offset, and verify restored files before atomic promotion.

### Acceptance Criteria

- [ ] AC1 — Drive cache restores verified weights on a fresh runtime (req: R1; R2)

- [ ] AC1 — evidence. The cache fixture interrupts population, asserts the confirmed offset, then restores into a fresh temporary directory and verifies the bytes and corrupt-object rejection.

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
