---
schema_version: 1
name: Read every voice engine fact from one registry
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.183Z
updated_at: "2026-12-29T07:05:58.720Z"
feature_id: B9
priority: P1
tags:
  - voice
  - registry
estimate_hours: 8

---

## 0574. Read every voice engine fact from one registry

### Background

Voice engine names, aliases, plugins, rates and batch settings are repeated in the CLI, the Board and the daily stages, so they can disagree.

Implements: R1 — Every caller accepts the same voice engines and aliases; R2 — Adding a voice engine is one registry entry; R3 — Speech rates are named by purpose and keep today's results; R4 — Voice engines share a neutral provider contract and stay separate plugins; R5 — An unreadable voice registry stops the run with its path; R6 — Media Desk lists voice profiles for every engine that has them.

Current code:
- CLI list and driver map: `apps/cli/src/commands/content-generate.ts:73`, `apps/cli/src/commands/content-generate.ts:81`
- Board lists: `apps/cli/src/board/actions.ts:41`, `apps/cli/src/board/manifest.ts:56`
- Stage driver map and batch map: `plugins/kk/scripts/daily-stages.ts:1966`, `plugins/kk/scripts/daily-stages.ts:2320`
- Rates: ceiling `plugins/kk/scripts/daily-stages.ts:2187`, floor `plugins/kk/scripts/daily-stages.ts:5282`, fit `plugins/kk/scripts/daily-stages.ts:5285`
- Media Desk profile files (two of the four that ship): `apps/cli/src/desk/presets.ts:56`
- Vendor-named contract: `plugins/generations/voice-gen/src/voicebox-client.ts:38`
- Data-file pattern to copy: `plugins/kk/scripts/kk-workflow-stages.ts:764`

**Refine corrections (2026-12-28)**
- "All callers accept the same names" → today the CLI flag accepts only `omnivoice`, the stage accepts only `ominivoice`, and the Board capture list has only `ominivoice` → every reader accepts names and aliases; this widens input only.
- "Media Desk only misses two files" → `profiles.json` has two shapes: a name map (gemini-tts, omni-voice-gen) and `{"profiles": [{"id", "name", …}]}` (voxcpm-tts, vibe-voice-tts). The reader uses `Object.keys`, so voxcpm shows as one preset called `profiles` → R6 now covers both shapes.
- "Replace the Board lists" → the Board checks engines in synchronous functions (`resolveArgv`, `parseSetting`), while the package root is resolved asynchronously → callers load the list and pass it in; see Design.
- "One added entry needs no other edit" → true only for an engine without special behavior. The gemini quota probe and fallback, the voxcpm speaker audit, `OMNIVOICE_SPEED` and the workflow fallback nodes are behavior, not registry facts → R2 is scoped to that.
- "Rates move unchanged" → the ceiling rate is chosen before the gemini-to-voicebox fallback, and unknown drivers silently use 5.6 in the estimate stages → both are now stated as behavior to keep.

Runs first in B9. Rubric: E8 D2 L3 C1 R1 = 15 → separate task (own rollback boundary).

### Requirements

- [ ] R1. Add `plugins/kk/scripts/voice-engines.json` with the shape and values in the design §3.1. The CLI `--engine` flag, the Board `rerender-step` action, Board settings capture and the daily stages read names, aliases, plugins and batch settings from it. `VOICE_ENGINES` (both copies), `ENGINE_DRIVERS`, `VOICE_DRIVERS` and `BATCH_MANIFEST_CONFIG` are removed.
- [ ] R2. A registry copy with one added engine is accepted by the CLI, the Board and the stages without another source edit, provided the engine needs no special behavior.
- [ ] R3. Fit, ceiling and floor rates come from the registry with today's values and evidence notes. No accept or refuse result changes, including for an unknown or empty driver in the estimate stages (5.6) and for a gemini run that falls back to voicebox (it keeps gemini's 5.4 ceiling).
- [ ] R4. Rename `VoiceboxClient` to `VoiceProvider` in the voice plugins, their tests and current docs. Names specific to the Voicebox server, and historical ADR, task and plan text, stay.
- [ ] R5. A missing, malformed or duplicate-name registry exits non-zero before synthesis, naming the path and the problem. `kk --help` and commands that use no engine still work.
- [ ] R6. Media Desk lists the shipped profile names of every engine whose entry names a profile file, for both profile file shapes. The list stays a union by name, with user files winning.

Out of scope: changing any rate value; the default engine (`voxcpm`); workflow fallback order; the omni-voice-gen Python pipeline; engine-specific behavior listed under Design.

### Acceptance Criteria

- [ ] AC1 — Every caller accepts the same voice engines and aliases (req: R1)
- [ ] AC2 — Adding a voice engine is one registry entry (req: R2)
- [ ] AC3 — Speech rates are named by purpose and keep today's results (req: R3)
- [ ] AC4 — Voice engines share a neutral provider contract and stay separate plugins (req: R4)
- [ ] AC5 — An unreadable voice registry stops the run with its path (req: R5)
- [ ] AC6 — Media Desk lists voice profiles for every engine that has them (req: R6)

Evidence: `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` runs the real CLI entry with stub plugins and no provider keys.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:05:03.285Z

- **Closed: should aliases be accepted everywhere?** Yes. It only widens accepted input, and the CLI passes the canonical name on.
- **Closed: one reader or two?** One. `apps/cli/src/desk/video-handoff.ts:4` already imports plugin source, so the CLI imports the stage reader and passes a path.
- **Closed: should Media Desk fail when the registry is unreadable?** No. Its preset list synthesizes nothing, so it keeps its rule of showing what it can read. Commands that synthesize fail.
- **Closed: should an unknown driver now fail in the estimate stages?** No. R3 forbids changed results; `daily-generate` already refuses it before synthesis.

#### Q&A entry — 2026-12-29T07:05:57.797Z

- **Closed: should aliases be accepted everywhere?** Yes. It only widens accepted input, and the CLI passes the canonical name on.
- **Closed: one reader or two?** One. `apps/cli/src/desk/video-handoff.ts:4` already imports plugin source, so the CLI imports the stage reader and passes a path.
- **Closed: should Media Desk fail when the registry is unreadable?** No. Its preset list synthesizes nothing, so it keeps its rule of showing what it can read. Commands that synthesize fail.
- **Closed: should an unknown driver now fail in the estimate stages?** No. R3 forbids changed results; `daily-generate` already refuses it before synthesis.

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.1.

**What and why**
- **Chosen:** a JSON file beside the stage scripts, because stages may import only builtins and siblings.
- **Rejected:** a TypeScript module in kk-core (stages cannot import it); moving engines into one plugin (their Python stacks conflict); a second reader in the CLI.

**Frozen names:** new file `plugins/kk/scripts/voice-engines.ts`, using only `node:` builtins:
- `loadVoiceEngines(file: string): VoiceEngineRegistry` reads synchronously, validates, and throws an `Error` whose message holds the path and the problem.
- `findVoiceEngine(registry, nameOrAlias): VoiceEngine | undefined`
- `voiceEngineNames(registry): string[]` returns names and aliases in file order.

Validation: `engines` is a non-empty array; `name`, `plugin` and both rates are present; rates are positive finite numbers; every name and alias is unique across the file.

**Who reads which path**

| Caller | Path | On error |
| --- | --- | --- |
| Stages | the scripts directory (`SCRIPTS_DIR`) | `failWith(1, …)` |
| CLI `parseEngine` | `dirname(resolveStagesScript())` | exit 1; an unknown engine still exits 2 |
| Board action and capture | `resolvePackageRoot()` + `plugins/kk/scripts` | action refused with the message; launch skips that one setting, as it does today |
| Media Desk presets | the `packageRoot` it already receives | shipped voice list is empty; user files still show |

The path is always an argument. Do not derive it from `import.meta.dir` inside the reader: the CLI bundle would inline the build checkout's path (`apps/cli/src/package-root.ts:39`).

**Board seam:** `resolveArgv(kind, params, voiceEngines?: readonly string[])` and `parseSetting(workflow, raw, voiceEngines?: readonly string[])`. Both stay synchronous. Only a request with an `engine` parameter or a `vdriver` setting needs the list; if it is absent they reject the value. Callers that load it: `action-plane.ts:356`, `commands/board.ts:46`, `launch.ts:649`. `recipeOf` callers never pass an engine, so they do not change. The manifest rule for `vdriver` becomes `{ kind: 'voice-engine' }`.

**Stage behavior to keep**
- Resolve the plugin once from the driver. Choose the ceiling rate at the same point as today, before the gemini fallback.
- The fallback targets at `daily-stages.ts:2040` and `:2290` look up `voicebox` in the registry.
- An unknown driver in the estimate stages uses the `voicebox` fit rate.
- Audio sidecars record the plugin name, so existing audio stays reusable.
- These stay in code: gemini quota probe, voxcpm speaker audit, `OMNIVOICE_SPEED` (keyed on canonical `omnivoice`), workflow fallback nodes.

**CLI:** the `--engine` help text becomes static, because commands are registered before any file is read. `ENGINE_DRIVERS[ctx.engine]` becomes the canonical name. The config value `vdriver` still goes to the stage as written.

**Rename:** `VoiceboxClient` → `VoiceProvider` and `VoiceboxGenerateBody` → `VoiceGenerateBody`, because every engine implements them. Keep `createVoiceboxClient`, `VoiceboxClientOptions`, the other `Voicebox*` types and the file `voicebox-client.ts`: they describe the Voicebox REST server or are only data shapes.

**Profiles:** `voiceRegistry()` in `presets.ts` takes `profiles[].name` when the file has a `profiles` array, otherwise the top-level keys. User files go through the same reader.

**Anti-patterns:** reading the registry at module load; caching it across Board requests; changing a rate; adding a registry flag for gemini or voxcpm special behavior; an engine list in help text or tests that is not read from the file.

**Rollout order:** sync the installed scripts before the CLI bundle. The new stage accepts both spellings; an old stage refuses `omnivoice`.

**Handoff:** 0575 relies on this task's end-to-end test file and stub plugins. 0577 relies on `loadVoiceEngines` and `findVoiceEngine`.

**Same commit:** `docs/04_DESIGN.md` rows for the changed surface.

### Plan

1. Create `apps/cli/tests/media-provider-registries.e2e.test.ts` (R1, R3). Reuse the temporary package layout from `apps/cli/tests/kk-news-generate.e2e.test.ts`, but with the real stage scripts and stub voice plugins. Record today's plugin, exit code and length decision for each accepted engine as the baseline.
2. Add failing checks: aliases in the CLI, Board action, capture and stage (R1); an added engine in a registry copy (R2); missing, malformed and duplicate registries, plus `kk --help` with a broken one (R5); real profile names from all four shipped files (R6).
3. Add the JSON file and `voice-engines.ts`, then replace the stage maps and rate branches (R1, R3).
4. Replace the CLI list and driver map, then the Board lists through the new parameter (R1, R2, R5).
5. Read Media Desk profile files from the registry and support both shapes (R6).
6. Rename the contract (R4). Update tests that name engine facts: `apps/cli/tests/board/manifest.test.ts`, `apps/cli/tests/daily-generate-sections.test.ts`, `apps/cli/tests/kk-workflow-stages.test.ts`.
7. Update `docs/04_DESIGN.md`, and `VoiceboxClient` mentions in `docs/03_ARCHITECTURE.md`, `docs/design/` and the plugin READMEs (R4).
8. Run `bun test apps/cli/tests/media-provider-registries.e2e.test.ts`, then `bun run gate`. After landing, sync the installed scripts first and the CLI bundle second, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B9

### History
