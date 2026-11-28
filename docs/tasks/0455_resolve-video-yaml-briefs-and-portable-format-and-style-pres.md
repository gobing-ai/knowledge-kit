---
schema_version: 1
name: Resolve video YAML briefs and portable format and style presets
status: done
template: feature-impl
created_at: 2026-11-28T06:50:25.383Z
updated_at: "2026-11-28T07:44:16.386Z"
feature_id: D91
priority: P2
estimate_hours: 4

dependencies: ["0454"]
done_forced: "false"
done_reason: unforced close
---

## 0455. Resolve video YAML briefs and portable format and style presets

### Background

The plugin request parser validates mode/provider compatibility and the portrait requirement, and music-gen uses Bun YAML with a strict preset contract. See `plugins/generations/video-gen/src/request.ts:69`, `plugins/generations/music-gen/src/presets.ts:442`, and `plugins/generations/music-gen/README.md:102`. Covers D91 R2–R3.

**Refine corrections (2026-11-27)**

- The brief and runtime loader had no agreed entry or precedence for operator settings. This revision fixes the file names, YAML fields, validation boundary and the handoff to workflow preparation.

### Requirements

- [x] R1. Resolve strict brief, format/style and runtime YAML with stable precedence and brief-relative media paths.
- [x] R2. Reject missing or unreadable media, unknown keys or presets, and invalid provider/mode combinations before rendering or GPU allocation.

### Acceptance Criteria

- [x] AC1 — Video presets resolve deterministically from portable YAML (req: R1)
- [x] AC2 — Invalid briefs stop before renderer or GPU allocation (req: R2)

- [x] AC1 — evidence. tests/brief.test.ts observes merged fields, canonical media paths and the request envelope.
- [x] AC2 — evidence. tests/brief.test.ts verifies preflight errors; 0457's workflow rehearsal verifies a failed prepare action prevents both downstream actions.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T06:50:58.766Z

Brief override wins over style, format and built-in presentation defaults. Provider and runtime options are configured separately.

#### Q&A entry — 2026-11-28T06:56:32.129Z

Use editorial and neutral when format and style are omitted. Keep runtime settings in the video config or optional runtime_file. A GPU provider requires a configured GPU class.

### Design

Consume 0454's `ExplicitVideoRequestSchema` and common mode/provider validation. Add `plugins/generations/video-gen/src/brief.ts` with `resolveVideoBrief`, shipped `presets/formats/{editorial,avatar,hybrid-pip}.yaml`, and `presets/styles/{neutral,daily-ai}.yaml`. Define `brief.yaml` keys as `title`, `audio`, `images`, `format`, `style`, plus optional `description`, `portrait`, `clip` and `presentation`. Use the existing `FileSystem` seam for reads and `Bun.YAML.parse` for decoding. Use `clip: {startSec, endSec}` and the 0454 presentation fields. Default omitted format/style to `editorial`/`neutral`, and format durations to 60 seconds subject to the source length. A still is required for editorial and PiP. An avatar can use an empty still list with a readable portrait. Resolve media paths against the brief file, validate local readable nonempty files, and reuse the plugin audio probe when checking explicit clip bounds.

Resolve presentation as brief → style → format → built-ins. Resolve an optional explicit `runtime_file` over operator `video` config in `KK_CONFIG` and safe defaults. Runtime fields are `provider`, `allowEditorialFallback` and `colab: {gpu, timeoutMs, maxMonthlyCcu, cacheDir}`. Require a named GPU provider for avatar/PiP and a valid GPU class when a GPU provider is selected. Provider settings, credentials and arbitrary preset paths are outside portable preset schemas. The managed works root belongs to 0456.

Expose `resolveVideoBrief` to 0457 as the owner of the start-stage request preparation. Return a single `Doc[]` request for the executor. Document the YAML and shipped names in the video README. Workflow orchestration, renderer behavior and H3 changes belong to 0457, 0454 and 0459 respectively.

### Plan

- [ ] Add a real audio/still fixture and malformed YAML, missing asset, unknown-key, traversal-like preset name and provider mismatch cases.
- [ ] Implement strict preset lookup and the normalized coalescing rules; pass the merged request through 0454's parser.
- [ ] Use tests/brief.test.ts to verify request serialization and ensure bad input never reaches an expensive collaborator; pass the fixture to the standalone flow test in 0457.

### Solution

**The loader.** `src/brief.ts` is new and owns the three-layer resolution the brief contract needs.
`VideoBriefSchema` (`:64`) is strict (`title`, `audio`, `images?`, `format?`, `style?`, `description?`,
`portrait?`, `clip?`, `presentation?`); `VideoFormatPresetSchema` (`:80`) and `VideoStylePresetSchema`
hold portable preset data only, and `VideoRuntimeSchema` (`:95`) holds the operator runtime
(`provider`, `allowEditorialFallback`, `colab`) so no provider/GPU/credential can ride in a preset.
`resolveVideoBrief` (`:379`) runs brief → presets (`findShippedFormat` `:202`, name validated as one
lowercase path segment before any read) → media readability → mode/provider/GPU policy
(`assertRuntimeForMode` `:326`) → clip bounds against the probed source (`resolveClip` `:350`) and
returns `{ request, input, format, style, sources }`, where `input` is the single `Doc[]` envelope the
executor consumes and `request` is 0454's `ExplicitVideoRequest` re-validated by its own parser.

**Precedence.** `mergePresentation` (`:248`) resolves each presentation field brief → style → format →
built-in (`captionStyle: kinetic`) and reports the winning layer per field; `resolveRuntime` (`:295`)
takes an explicit `runtime_file` whole, else the operator config's `video:` key
(`KK_CONFIG` / `~/.config/kk/config.yaml`), else defaults. Runtime settings never deep-merge across
layers, so the effective GPU class is always a value the operator actually wrote.

**Shipped presets.** `presets/formats/{editorial,avatar,hybrid-pip}.yaml` (visual mode + 60s default)
and `presets/styles/{neutral,daily-ai}.yaml` (presentation only) — portable data, documented in
`README.md` §1a alongside the brief YAML and the refusal list.

**Consequences for the request contract (0454 files, minimal).** A PiP/avatar brief may legitimately
carry no stills, so `ExplicitVideoRequestSchema.imagePaths` no longer demands one (`src/request.ts:96`)
and the mode rule moved next to the ladder: only `avatar` may have an empty list
(`src/request.ts:211`). `RenderInput.coverPath` became optional (`src/inputs.ts:69`), `emitContent`
omits it when absent (`src/index.ts:66`), and the avatar branch stages the audio alone when there are
no stills (`src/render.ts:50` `stageAudio`, `src/index.ts:195`).

Rationale: the brief is authored data, the presets are portable data, the runtime is operator data, and
0454's parser is the single validator — a brief cannot express anything the renderer refuses.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — Resolve strict brief, format/style and runtime YAML with stable precedence and brief-relative media paths | MET | `plugins/generations/video-gen/src/brief.ts:64` (strict `VideoBriefSchema`), `:80`/`:95` (format/style vs runtime split), `:202` (`findShippedFormat` — name validated as one lowercase segment before any read), `:248` (`mergePresentation`: brief → style → format → built-in), `:295` (`resolveRuntime`: runtime_file → `video:` config → defaults, whole-layer replace), `:379` (`resolveVideoBrief` resolves every media path against the brief file). Shipped presets: `plugins/generations/video-gen/presets/formats/{editorial,avatar,hybrid-pip}.yaml`, `presets/styles/{neutral,daily-ai}.yaml`. Tests: `plugins/generations/video-gen/tests/brief.test.ts:52` (defaults, canonical paths, envelope, avatar-no-stills), `:137` (both runtime layers + defaults) |
| R2 — Reject missing or unreadable media, unknown keys or presets, and invalid provider/mode combinations before rendering or GPU allocation | MET | Refusals live in the loader before any renderer/GPU exists: unreadable YAML/brief (`:190`), unknown or traversal-like preset name (`:159`), missing/empty audio, image or portrait (`:205`), still/portrait requirements per format (`:415`), GPU-provider-without-GPU-class and presenter-provider rules (`:326` `assertRuntimeForMode`), clip order + source bound against the probe (`:350` `resolveClip`). Tests: `tests/brief.test.ts:176` (seven refusal groups, all asserting the throw and nothing spawned), plus `tests/request-inputs.test.ts:110` for the 0454-side still rule |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Video presets resolve deterministically from portable YAML | MET | test | `tests/brief.test.ts:52` asserts the merged fields, canonical (brief-dir-resolved) media paths, the `Doc[]` envelope and the per-field precedence (`:69` asserts `brief`/`style`/`builtin` provenance). Presets are portable by schema: `VideoFormatPresetSchema`/`VideoStylePresetSchema` (`src/brief.ts:80`) carry no provider/GPU/credential field, and an invalid shipped preset document is refused by name (`tests/brief.test.ts:196`) |
| AC2 — Invalid briefs stop before renderer or GPU allocation | MET | test | `tests/brief.test.ts:176-300` — every refusal (unknown key, malformed YAML, unknown/traversal preset, missing audio/image/portrait, mode media rule, provider/GPU policy, clip bounds) throws from the loader; the loaders never construct `ExplicitVideoRequest` before passing those checks, and the render path is 0457's next step. The zero-spawn side is `tests/request-inputs.test.ts` + `tests/video-gen.test.ts` (0454) and `tests/avatar-provider.test.ts:198` for the avatar-without-stills shape |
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

- 2026-11-28T07:36:13.950Z todo → wip (system)
- 2026-11-28T07:44:14.255Z wip → testing (system)
- 2026-11-28T07:44:16.376Z testing → done (system)

