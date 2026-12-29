---
schema_version: 1
name: Read every voice engine fact from one registry
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.183Z
updated_at: "2026-12-29T06:49:40.209Z"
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

Runs first in B9. Rubric: E8 D2 L3 C1 R1 = 15 → separate task (own rollback boundary).

### Requirements

- [ ] R1. Add `plugins/kk/scripts/voice-engines.json` with the shape and values in the design §3.1. The CLI, Board and daily stages read names, aliases, plugins and batch settings from it, and their own lists are removed.
- [ ] R2. A registry copy with one added engine is accepted by all three callers without another source edit.
- [ ] R3. Fit, ceiling and floor rates come from the registry with today's values and evidence notes. No accept or refuse result changes.
- [ ] R4. Rename `VoiceboxClient` to `VoiceProvider` in the voice plugins, their tests and current docs. Names specific to the Voicebox server and historical ADR text stay.
- [ ] R5. A missing, malformed or duplicate-name registry exits non-zero before synthesis, naming the path and the problem.
- [ ] R6. Media Desk lists shipped profiles for every engine whose entry names a profile file.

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

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.1.

- **Chosen:** a JSON file beside the stage scripts, because stages may import only builtins and siblings.
- **Rejected:** a TypeScript module in kk-core (stages cannot import it); moving engines into one plugin (their Python stacks conflict).
- **Lookup:** CLI verbs use `dirname(resolveStagesScript())`; the Board and Media Desk use `resolvePackageRoot`.
- **Invariants:** rates move unchanged; workflow fallback order and omni-voice-gen are untouched; recorded runs that hold an alias stay readable.
- **Same commit:** `docs/04_DESIGN.md` rows for the changed surface.

### Plan

1. Create `apps/cli/tests/media-provider-registries.e2e.test.ts` with stub voice plugins in a temporary HOME. Record today's plugin, exit code and length decision for each accepted engine as the baseline.
2. Add failing checks for alias handling, the added engine, the unreadable registry and the Media Desk profile list.
3. Add the JSON file and its stage reader, then replace the stage maps and rate branches.
4. Replace the CLI, Board and Media Desk lists.
5. Rename the contract to `VoiceProvider`.
6. Run `bun test apps/cli/tests/media-provider-registries.e2e.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B9

### History
