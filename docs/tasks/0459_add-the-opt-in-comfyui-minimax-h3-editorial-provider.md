---
schema_version: 1
name: Add the opt-in ComfyUI MiniMax H3 editorial provider
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.387Z
updated_at: "2026-11-29T00:29:48.165Z"
feature_id: D91
priority: P2
estimate_hours: 5

dependencies: ["0457", "0458"]
done_forced: "true"
done_reason: "Operator deferred the live cold/warm China rehearsal (R2/AC1) to task 0463: fresh Colab VMs receive no Drive credential or ComfyUI checkout yet; runbook in plugins/generations/video-gen/README.md section 5c. Provider is opt-in and fixture-verified (R1 MET)."
---

## 0459. Add the opt-in ComfyUI MiniMax H3 editorial provider

### Background

The provider protocol already returns a clips layer, but the current Colab download loop selects `clip-N.mp4` for Wan and `presenter.mp4` for every other job. The notebook exports an editable H3 UI graph. Automated execution uses ComfyUI's API graph, prompt ID and history. See `plugins/generations/video-gen/src/visual-provider.ts:22`, `plugins/generations/video-gen/src/colab-runner.ts:203`, the [ComfyUI server API](https://docs.comfy.org/development/comfyui-server/comms_routes) and [native I2V workflow](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native). Covers D91 R7.

**Refine corrections (2026-11-27)**

- The current runner's remote filename branch would fetch a presenter for H3. Introduce explicit validated remote artifact names and cover existing jobs in the same runner regression.
- Colab CLI availability and the model manifest were verified. China runtime access, suitable GPU fit, and the pinned runtime/graph's live behavior remain acceptance evidence owned by this task.

### Requirements

- [x] R1. Register an explicit H3 editorial provider and execute a pinned first-frame ComfyUI API graph through the shared budgeted Colab runner.
- [ ] R2. Preserve original narration and publish typed provider and cache provenance. Produce cold and fresh-runtime warm acceptance evidence for the intended China setup.

### Acceptance Criteria

- [ ] AC1 — MiniMax H3 provides optional editorial motion in the China deployment (req: R1; R2)

- [ ] AC1 — evidence. Provider and runner regression fixtures verify routing and narration; a live cold/warm standalone rehearsal supplies the China runtime and MP4 evidence.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:51:05.590Z

Choose an opt-in H3 editorial visual provider for the intended China deployment. Preserve user narration and require live deployment evidence before production use.

#### Q&A entry — 2026-11-28T06:56:44.768Z

Use the explicit comfyui-minimax-h3 provider ID. Route downloads by validated output names and require live China runtime evidence before enabling the provider.

### Design

Use `comfyui-minimax-h3` as the local provider ID and additive `VideoRenderProviderSchema` value. Extend `request.ts`, `visual-provider.ts` and `colab-runner.ts`. Add `python/colab_comfyui_h3.py` and a versioned `python/comfyui-h3-i2v-api.json`. Pin one ComfyUI commit and baseline I2V graph compatible with 0458's four files; check the commit/node schema before shipping the pin and record exact versions in the fixture/receipt. Use a fixed prompt suited to motion, validated first-frame assets, and a bounded native-frame clip length. Keep generated audio out of the final mix. Start ComfyUI on loopback inside the VM, check required nodes with `/object_info`, submit with `/prompt`, and retrieve output from ID-scoped history with one deadline. Reject failed, missing, unexpected or out-of-directory artifacts. Use an explicit supported GPU and assert runtime fit with evidence rather than assuming support from the quantized filename.

Consume 0458's manifest and restore operation. Pass the worker and pinned assets through an explicit runner upload contract or the existing script transfer mechanism; local sibling files are not present in a fresh VM. Add explicit safe remote names for expected outputs (H3 and Wan clips `clip-N.mp4`, avatar `presenter.mp4`). Transfer only expected, unique basenames from the attempt directory. Preserve 0457's workflow and receipt interface and the prior providers' fallback rules. Explicit standalone fallback remains an operator runtime switch. Keep H3 opt-in for the intended China deployment, with live access/GPU verification before production enablement. Generic graphs, text-to-video, LoRA and automatic daily migration are outside scope.

### Plan

- [ ] Build a small fake ComfyUI server/Colab fixture for shape, queue errors, timeout, output validation and unchanged Wan/avatar downloads. Pin ComfyUI and the I2V API graph after checking its required node schemas.
- [ ] Wire the 0458 restore and explicit file staging into the worker and run the 0457 standalone flow against the fake provider and a real local renderer.
- [ ] With an authorized target account and supported GPU, populate cold and run again on a fresh VM from the warm cache. Save GPU/runtime refs, cache source, elapsed time, estimated CCU and ffprobe/Content receipts. Leave the live criterion pending if that environment is unavailable.

### Solution

**Provider registration.** `packages/kk-core/src/schemas.ts:97` adds `comfyui-minimax-h3` to
`VideoRenderProviderSchema` (additive); `src/request.ts` ships it as an editorial provider and
`src/brief.ts` treats it as a GPU provider, so a brief must name it in the runtime layer **and** carry
`colab.gpu` — the resolver refuses otherwise before anything is allocated.

**Provider seam.** `src/visual-provider.ts` gains `createComfyuiH3Provider` (A100 default, `T4`
refused, 1800 s budget) returning the same `clips` layer Wan2.1 returns, plus an H3 branch in
`prepareVisualLayer` with the identical fallback rule: the daily path falls back to local Ken-Burns,
a standalone brief propagates unless it asked for the fallback. `src/index.ts` routes both GPU
editorial providers through one seam and only the worker script differs.

**Runner artifact routing (the refine correction).** `src/colab-runner.ts:99` replaces the
`wan21 ? clip : presenter` ternary with an explicit `remoteArtifactName(jobType, index)` table
(H3 and Wan → `clip-N.mp4`, presenters → `presenter.mp4`) and `assertTransferableArtifact`
(`:107`) refuses anything that is not a single plain basename; the download loop also rejects a
worker that declares the same remote artifact twice. `ColabJobType` gained `comfyui-minimax-h3` and
`buildColabArgv` now emits its own argv (`--first-frame … --out-dir … --frames 73`, no audio path —
the narration stays the shell's).

**Worker and pin.** `python/comfyui-h3-i2v-api.json` records the ComfyUI commit, the eight required
nodes, the fixed motion prompt, the 736×416/24 fps geometry and 73 frames, plus the four 0458 weight
names. `python/colab_comfyui_h3.py` restores the verified cache (0458), starts ComfyUI on loopback,
preflights `/object_info` against the pinned node list, submits `/prompt`, polls `/history/<id>` under
one deadline, and copies exactly one expected artifact — rejecting failed, missing, unexpected or
out-of-directory results.

Tests: `tests/h3-provider.test.ts` (provider registration and refusals, worker argv, the artifact-name
table, an end-to-end run through `main()` that keeps the narration and reports the H3 provider, plus
both fallback directions) and `python/tests/test_colab_comfyui_h3.py` (graph pin vs the 0458 manifest,
prompt shape, node preflight, artifact selection, CLI refusals), both run by the heavy
`tests/comfyui-cache.test.ts` wrapper. `README.md` §5b documents the provider, the pin and the
deployment rehearsal.

### Testing

**Pipeline verify results**

- Verdict: PARTIAL (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Provider `plugins/generations/video-gen/src/visual-provider.ts:140` routes through the budgeted runner and stages the worker's siblings (`plugins/generations/video-gen/src/visual-provider.ts:159`, `plugins/generations/video-gen/src/colab-runner.ts:323`); graph pinned to Comfy-Org/ComfyUI@5f0d863a (`plugins/generations/video-gen/python/comfyui-h3-i2v-api.json:5`; upstream https://github.com/Comfy-Org/ComfyUI/blob/5f0d863aa0c52425ff27d48747bc45f9ab83c454/comfy_extras/nodes_minimax_h3.py and its `blueprints/Image to Video (MiniMax H3).json`); prompt mirrors the blueprint `plugins/generations/video-gen/python/colab_comfyui_h3.py:149`; VM contract (KK_COLAB_ARGS, staged support dir, frame into ComfyUI input) `plugins/generations/video-gen/python/colab_comfyui_h3.py:69`, `plugins/generations/video-gen/python/colab_comfyui_h3.py:80`, `plugins/generations/video-gen/python/colab_comfyui_h3.py:321`; tests `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:37`, `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:57`, `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:165`, `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:175`, `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:187`, `plugins/generations/video-gen/tests/colab-runner.test.ts:207`, `plugins/generations/video-gen/tests/h3-provider.test.ts:117` |
| R2 | PARTIAL | Narration kept and typed provenance published: schema `packages/kk-core/src/schemas.ts:110`, parse `plugins/generations/video-gen/src/colab-runner.ts:181`, emit `plugins/generations/video-gen/src/index.ts:76`, runtime commit `plugins/generations/video-gen/python/colab_comfyui_h3.py:112`; tests `plugins/generations/video-gen/tests/h3-provider.test.ts:173`, `plugins/generations/video-gen/tests/colab-runner.test.ts:126`, `plugins/generations/video-gen/python/tests/test_colab_comfyui_h3.py:142`. DEFERRED to task 0463 by operator decision: live cold + fresh-VM warm rehearsal on the China runtime (needs VM credential delivery + ComfyUI bootstrap, then operator inputs; runbook `plugins/generations/video-gen/README.md:304`) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — MiniMax H3 provides optional editorial motion in the China deployment | PARTIAL | test | Regression fixtures `plugins/generations/video-gen/tests/h3-provider.test.ts:173`, `plugins/generations/video-gen/tests/h3-provider.test.ts:219`, `plugins/generations/video-gen/tests/h3-provider.test.ts:240` verify routing, narration and fallback; live China MP4 evidence DEFERRED to task 0463 (`plugins/generations/video-gen/README.md:304`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PARTIAL)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PARTIAL) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T17:29:12.863Z todo → wip (system)
- 2026-11-29T00:29:43.330Z wip → testing (system)
- 2026-11-29T00:29:48.073Z testing → done (system)

