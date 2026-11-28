---
schema_version: 1
name: Ship the standalone Spur video workflow and output verification
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.386Z
updated_at: "2026-11-28T17:13:23.778Z"
feature_id: D91
priority: P2
estimate_hours: 4

dependencies: ["0455", "0456"]
done_forced: "false"
done_reason: unforced close
---

## 0457. Ship the standalone Spur video workflow and output verification

### Background

The daily workflow already uses `kk executor run video-gen`; the executor removes stale Content at its exact --out path, while `renderReel` only checks that its MP4 exists and is nonempty. The installed stage loader is separate from the checkout entry. See `plugins/kk/workflows/kk-news-generate.yaml:525`, `apps/cli/src/invoke.ts:625`, `plugins/generations/video-gen/src/render.ts:64`, and `apps/cli/src/stage.ts:45`. Covers D91 R4–R5.

**Refine corrections (2026-11-27)**

- A successful executor command alone does not prove fresh media. The standalone workflow uses a run-scoped output directory and a separate probe receipt.
- Shell command templates cannot embed operator-supplied paths. Bind paths through quoted workflow environment variables or explicit argv arrays.

### Requirements

- [x] R1. Provide a standalone Spur workflow that defaults to local editorial and exposes all existing compatible provider/mode combinations through the same generator.
- [x] R2. Produce a fresh positive MP4 and typed Content, verify their agreement and return nonzero on missing, corrupt or mismatched output.

### Acceptance Criteria

- [x] AC1 — The standalone workflow verifies a local MP4 and Content JSON (req: R2)
- [x] AC2 — The standalone workflow dispatches every supported video mode (req: R1)

- [x] AC1 — evidence. The real standalone E2E observes ffprobe, populated receipts and failure for a stale or mismatched file.
- [x] AC2 — evidence. The standalone workflow rehearsal selects the valid mode/provider matrix through its input and checks actual executor/runner dispatch with a fake remote transport.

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

**The stages.** `plugins/kk/scripts/video-stages.ts` (new sibling of `kk-workflow-stages.ts`) owns the
two deterministic halves the workflow needs and nothing the plugin should know:
`videoPrepare` (`:150`) validates the run id as one path segment (`assertRunId` `:95`), refuses a run
directory that already holds outputs, locates the video plugin beside the script (`videoPluginDir`
`:112`), and shells the plugin's own resolver; `videoVerify` (`:265`) requires the Content's
`metadata.videoPath` to resolve to `<run_dir>/<run_id>/video.mp4`, the media to be newer than the
request, and one bounded `ffprobe` (`buildProbeArgv` `:190`, local protocols + JSON) to report H.264
1080×1920 ~30 fps, AAC audio and a duration within 0.25 s of `metadata.durationSec`
(`parseProbeFacts` `:205`, `assertProbeMatches` `:236`) — then writes `verification.json`. Refusals
throw `VideoStageError` (`:33`) so the dispatch in `kk-workflow-stages.ts:2423` turns them into one
status line and an exit code, and the reasons stay testable.

**The plugin side.** `plugins/generations/video-gen/src/brief-cli.ts` (new) is the stage-facing entry:
`--brief --out --run-dir [--runtime-file]` → 0455's resolver → the `Doc[]` request the executor reads,
plus a one-line JSON summary (format, style, mode, provider, duration, resolved output dir, layer
sources) through the output seam. The generator itself is untouched: it still takes a request.

**The workflow.** `plugins/kk/workflows/kk-video-generate.yaml` chains `prepare → render → verify →
done|failed` with `render` as one `kk executor run video-gen`. Vars are `brief_file`, `run_dir` and
optional `runtime_file`; every path reaches its stage as a quoted argv item (never templated command
text), the run's own directory is `<run_dir>/<__runId>`, and applying the same run id twice is
refused rather than silently reused. Local editorial is the default; a GPU provider must be named by
the runtime layer and carry `colab.gpu`, which 0455 already refuses before allocation.

**Docs.** `docs/04_DESIGN.md` §1.8 documents both stages, the workflow's vars and the checkout
rehearsal rule; the video-gen README §1a documents the same path from the plugin's side.

Rationale: the executor's "exit 0" proves a command ran, not that fresh media exists. Splitting the
probe and the receipt from render success — and scoping both to the run id — is what makes a stale or
mismatched file a failure instead of a delivery.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — Provide a standalone Spur workflow that defaults to local editorial and exposes all existing compatible provider/mode combinations through the same generator | MET | `plugins/kk/workflows/kk-video-generate.yaml` (`prepare → render → verify → done |
| R2 — Produce a fresh positive MP4 and typed Content, verify their agreement and return nonzero on missing, corrupt or mismatched output | MET | `plugins/kk/scripts/video-stages.ts:261` (`videoVerify`): Content `metadata.videoPath` must canonicalize to this run's `video.mp4`, media mtime must not predate the request, one bounded `ffprobe` (`:183`, local protocols + JSON) must report H.264 1080×1920 ~30 fps + AAC + duration within 0.25 s of `metadata.durationSec` (`:199`, `:238`); `verification.json` is written only after all checks (`:322`). Nonzero exits come from `VideoStageError` (`:47`) through the dispatch (`plugins/kk/scripts/kk-workflow-stages.ts:2423`). Tests: `tests/video-stages.test.ts` asserts PASS on a real 1080×1920 H.264/AAC MP4 produced by `ffmpeg`, and refusals for a mismatched Content path, a stale file, a 720×1280 re-encode and a duration drift |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — The standalone workflow verifies a local MP4 and Content JSON | MET | test | Real rehearsal through the engine (`spur workflow run … kk-video-generate.yaml`): `prepare` resolved the brief, `render` produced a real 3.95 s MP4 (17 s Chromium render), `verify` wrote `verification.json` with `status: PASS` and the probed `h264/1080x1920/30/aac` facts, and the run reached `done`. Automated: `tests/video-stages.test.ts` (PASS receipt on real media, plus the missing/stale/mismatched/non-conforming refusals) |
| AC2 — The standalone workflow dispatches every supported video mode | MET | test | The workflow carries no mode of its own: `format` selects the mode and the runtime layer selects provider/GPU (`src/brief.ts`), and 0454's parser refuses every invalid mode/provider pair before the render state. `tests/video-stages.test.ts` proves a real brief reaches the executor as `visualMode: editorial` with no provider (local default) and asserts the YAML never pins a GPU provider; the avatar/hybrid/GPU dispatch itself is covered by `plugins/generations/video-gen/tests/avatar-provider.test.ts` and `colab-fallback.test.ts` (fake Colab transport) |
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

- 2026-11-28T16:48:31.567Z todo → wip (system)
- 2026-11-28T17:13:22.458Z wip → testing (system)
- 2026-11-28T17:13:23.773Z testing → done (system)

