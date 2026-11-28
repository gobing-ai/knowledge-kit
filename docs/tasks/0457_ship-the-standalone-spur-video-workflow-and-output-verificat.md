---
schema_version: 1
name: Ship the standalone Spur video workflow and output verification
status: todo
template: feature-impl
created_at: 2026-11-28T06:50:25.386Z
updated_at: "2026-11-28T06:56:37.652Z"
feature_id: D91
priority: P2
estimate_hours: 4

dependencies: ["0455", "0456"]
---

## 0457. Ship the standalone Spur video workflow and output verification

### Background

The daily workflow already uses `kk executor run video-gen`; the executor removes stale Content at its exact --out path, while `renderReel` only checks that its MP4 exists and is nonempty. The installed stage loader is separate from the checkout entry. See `plugins/kk/workflows/kk-news-generate.yaml:525`, `apps/cli/src/invoke.ts:625`, `plugins/generations/video-gen/src/render.ts:64`, and `apps/cli/src/stage.ts:45`. Covers D91 R4–R5.

**Refine corrections (2026-11-27)**

- A successful executor command alone does not prove fresh media. The standalone workflow uses a run-scoped output directory and a separate probe receipt.
- Shell command templates cannot embed operator-supplied paths. Bind paths through quoted workflow environment variables or explicit argv arrays.

### Requirements

- [ ] R1. Provide a standalone Spur workflow that defaults to local editorial and exposes all existing compatible provider/mode combinations through the same generator.
- [ ] R2. Produce a fresh positive MP4 and typed Content, verify their agreement and return nonzero on missing, corrupt or mismatched output.

### Acceptance Criteria

- [ ] AC1 — The standalone workflow verifies a local MP4 and Content JSON (req: R2)
- [ ] AC2 — The standalone workflow dispatches every supported video mode (req: R1)

- [ ] AC1 — evidence. The real standalone E2E observes ffprobe, populated receipts and failure for a stale or mismatched file.
- [ ] AC2 — evidence. The standalone workflow rehearsal selects the valid mode/provider matrix through its input and checks actual executor/runner dispatch with a fake remote transport.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:51:02.456Z

Default to local editorial and require explicit GPU selection. Failed generation or stale output fails standalone verification.

#### Q&A entry — 2026-11-28T06:56:37.652Z

Verify only the current run's output in its run-ID directory and pass launch paths as data. Keep the output probe and receipt separate from render success.

### Design

Add `plugins/kk/workflows/kk-video-generate.yaml` with `brief_file`, `run_dir`, optional `runtime_file` and the engine run ID `__runId`. States are `prepare`, `render`, `verify`, `done`. Add `kk stage run video-prepare` and `kk stage run video-verify` through `plugins/kk/scripts/kk-workflow-stages.ts`, using a sibling `video-stages.ts`. Invoke the 0455 resolver from the bundled video plugin's sibling tree in a packaged run. Preserve one bounded command per action. Pass paths through quoted shell env expansion or a Spur `args` array; 0432's env support is in the installed runner. Use the managed budget from 0456. 0459 extends the eligible providers through the existing runtime config surface.

For a fresh run keep `request.json`, `content.json`, `video.mp4` and `verification.json` under `<run_dir>/<workflow-run-id>/`. Validate the run ID before constructing paths and refuse preparation over existing run outputs. A retry that re-enters render must produce a fresh media file before publishing Content. Check typed Content and verify its video path resolves to the current run's MP4. Run bounded `ffprobe` using local protocols and JSON output. Require H.264 video at 1080×1920 and 30 fps, AAC audio and positive duration within 0.25 s of Content metadata. Emit the verification receipt only after all checks pass. Default state failure stops the run. Publishing and scheduler changes are outside this task.

Refresh bundled plugins before a checkout rehearsal and exercise that source through the staged CLI, avoiding edits to the installed global copy.

### Plan

- [ ] Define the standalone workflow and the two video stages; build the checkout bundle and validate/dry-run the workflow with the actual Spur CLI.
- [ ] Add the real local fixture to tests/render-e2e.test.ts or register a sibling heavy workflow E2E. Run the workflow against the built CLI and inspect the MP4, Content and receipt.
- [ ] Exercise all existing modes with fake GPU transports, bad path input, stale render output and probe failures. Document workflow variables and the local rehearsal in docs/04_DESIGN.md and the plugin README.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
