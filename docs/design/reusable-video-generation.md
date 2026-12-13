# Reusable video generation

Status: Accepted design for D91 and ADR-061. Extends the [Daily AI short-form design](short-form-video-promotion.md).

## Input and ownership

- `brief.yaml` accepts `title`, `audio`, `images`, `format`, `style`, and optional `description`, `portrait`, `clip`, `presenterWindows`, and `presentation` overrides. Paths in the brief resolve against its directory. An absent clip starts at zero and uses the shorter of the source audio and the resolved duration target. An explicit clip must be within the source. A `hybrid-pip` brief may name `presenterWindows`: seconds on the rendered video, ordered and non-overlapping, one presenter clip per window, with the bubble hard cutting in and out; the windows never change the reel's length or audio. Producer and consumer keep their separation: 0529 ships the schema and the composition, 0530 one MuseTalk job per window. The Daily AI adapter retains its existing hook chooser and constraints.
- `presets/formats` defines the `editorial`, `avatar`, and `hybrid-pip` layouts and duration defaults. Keep 1080×1920 at 30 fps and H.264/AAC for the first release. `presets/styles` defines caption treatment, branding, an optional CTA and the `AI生成` disclosure (`aiLabel: always` on an editorial reel; a presenter mode forces one chip and refuses `off`). Ship neutral and Daily AI styles. Resolve presentation fields in order of brief overrides, style, format, then built-in defaults. Unknown keys and preset names, incomplete media and invalid mode/provider combinations fail preflight. Follow the checked-in music/image preset layout and strict parsing conventions.
- Runtime settings use explicit invocation overrides, then user configuration, then safe defaults. They cover provider, GPU, deadline, cache, shared works root, estimated spend limit, and explicit editorial fallback. Secrets come from the worker environment or its approved secret store. Presentation presets contain portable data.
- Keep the executor's `Doc[]` input. The brief preparation stage writes a typed explicit request in document metadata. The generator continues accepting the legacy daily request shape, resolving its inputs before calling the shared render path. Keep the daily paths, provider defaults, on-error policy, branded CTA, and Content metadata. The existing publisher schema gains the H3 provider identifier as an additive change.

## Standalone workflow

`plugins/kk/workflows/kk-video-generate.yaml` takes a brief path, a run directory, and optional runtime overrides. Spur sequences prepare, execute, and verify. Preparation checks input and writes a resolved request. Execution invokes `kk executor run video-gen`. Verification cross-checks Content and `ffprobe` output for a readable nonempty video, dimensions, frame rate, duration, and expected video and audio codecs. Persist request, MP4, Content JSON and verification receipt in the run directory. Reject a failed render or failed verification and avoid adopting artifacts from an earlier attempt.

Support local Ken Burns, Wan2.1 and H3 for editorial, MuseTalk and EchoMimicV2 for avatar, and MuseTalk for PiP. Local editorial is the standalone default. GPU invocation is explicit, including for avatar/PiP. Standalone failures propagate unless editorial fallback was explicitly enabled. Daily retains Wan fallback and best-effort workflow behavior. Resolve the same configured works root for all GPU jobs and serialize shared budget admission and settlement so concurrent workflows cannot both spend the same headroom.

## Narration-anchored editorial cuts (D911)

Oil's [video production case study](https://book.oiloil.org/blog/ai-video-automation-framework) motivates anchoring visual changes in the narration and reusing a constrained visual template. Keep the existing Remotion editorial composition and workflow. [HyperFrames](https://github.com/heygen-com/hyperframes) is an Apache-2.0 option for seekable HTML demos if those become a requirement. Remotion reuse depends on the operator's [license eligibility](https://www.remotion.dev/pricing).

An optional `imageCues` list carries one spoken phrase for each image after the first. The first image starts at frame zero. The renderer owns timing. After the existing word transcription step, it resolves each cue uniquely over the selected clip, then quantizes the onset to the render frame grid. Each cut must advance by at least one frame and leave at least one frame for the final image. Missing, repeated, and out-of-order phrases are actionable render failures. No cues means the existing equal-time behavior. Cue-driven briefs are supported only by the local editorial still-image mode. No GPU reservation or browser demo is needed to establish the timing feature.

The existing stage validation and bundle handover continue to prove the local deliverable. A fixture should confirm an actual visual cut moves with a retake. Operator review covers facts, caption accuracy, pacing, and legibility before handover to publishing. Browser demos can later enter as supplied clips or a tested local capture stage. Scheduled distribution and analytics need channel-specific permissions and a separate operating decision.

## ComfyUI and cache


- A plugin-owned worker executes one pinned MiniMax H3 FL2VA first-frame graph. Pin the ComfyUI revision and graph, validate required nodes before rendering, substitute only the typed input fields, and resolve output by prompt ID. The worker starts ComfyUI on loopback inside the GPU session. Return motion clips on the existing visual provider seam. Remotion uses the supplied narration as the final audio track.
- Provision models using a checked-in manifest of revision, relative path, bytes and SHA-256. Restore to a temporary local path, validate before installation and replace atomically. Reuse the gist's resumable upload and quota preflight for population using scoped Drive credentials. Separate cache population from inference so a warm job can restore only; a cache miss or invalid object must identify the missing weight and recovery path. Keep model state and credentials outside render artifacts.
- H3 is opt-in for the intended China deployment. Use the existing Colab runner for transfers, deadline, teardown, and accounting. The live acceptance run must verify account/runtime access, supported GPU and dependency combination, cold provisioning and a warm restore on a fresh runtime. Record elapsed time, GPU, cache source, estimated compute and output probe. Keep local and fake-GPU checks repeatable independently of live service access.

## Rollout

1. Land the brief/presets, migrate the Daily AI adapter internally, and verify both local paths.
2. Ship the standalone workflow with existing providers and shared spend accounting.
3. Verify cold/warm model provisioning and H3 motion on the target setup before enabling that provider for a production workflow.

The [model provisioning notebook](https://gist.github.com/lencx/46cc7be77b89ea1d4667b18938b432e3) and [ComfyUI server API](https://docs.comfy.org/development/comfyui-server/comms_routes) were reviewed on 2026-11-27.
