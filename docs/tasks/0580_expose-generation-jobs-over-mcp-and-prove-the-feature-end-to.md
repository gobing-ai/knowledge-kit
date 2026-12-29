---
schema_version: 1
name: Expose generation jobs over MCP and prove the feature end to end
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.837Z
updated_at: "2026-12-29T07:14:44.077Z"
feature_id: B81
priority: P1
tags:
  - mcp
  - job
  - security
estimate_hours: 8

dependencies: ["0579"]
---

## 0580. Expose generation jobs over MCP and prove the feature end to end

### Background

Agents can only generate media today if they know `kk`'s command line. The MCP manifest exposes four read-only tools.

Implements: R7 — An agent can submit, follow and cancel a job over MCP; R8 — MCP callers cannot choose file locations; R9 — A cloned voice needs explicit permission; R10 — The decision is recorded and publishing stays unavailable.

Current code:
- MCP manifest: `plugins/kk/mcp-tools.yaml:8`
- Manifest test, which names the exact tools and requires every one to be read-only: `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:102`
- Job command: `apps/cli/src/commands/job.ts:116`
- Decision: ADR-074, `docs/00_ADR.md:2483`

Runs last, because the write tools must not ship before the slot and the cap. It also owns the integrated proof for B81. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

**Refine corrections (2026-12-28)**
- "A refusal reaches the agent" → Spur replaces the output of any non-zero exit with `non-zero exit` → agent mode prints refusals as JSON and exits 0.
- "`text` within the limit" → Spur refuses string parameters over 1,024 characters → that is the limit; longer scripts are out of scope.
- "Text cannot inject anything" → `voice-gen` parses a body that starts with `{`, or YAML with segments, as a script that can name any profile (`plugins/generations/voice-gen/src/voicescript.ts:199`) → `kk` wraps the text itself.
- "A `voice` field in Gemini's profiles is a stock voice" → the shipped `robin-news` entry is a slot for a replicated voice (`plugins/generations/gemini-tts/profiles.json`) → every Gemini profile needs permission.
- "Profiles are in the shipped file" → each engine can load another file through an environment variable → permission is checked on the file the engine will really load.
- The three new tools need an `effect`, or Spur denies them to scoped callers. The four existing tools have none; changing them is out of scope.
- `kk job` has no `--json` flag, which the manifest test requires as the last argument.

### Requirements

- [ ] R1. `kk job … --agent` builds the request itself and writes only under `<works root>/external-jobs/`. It refuses `--in`, `--out`, `--works-dir` and `--plugins-dir`, and needs an absolute `works_dir` in the config.
- [ ] R2. `plugins/kk/mcp-tools.yaml` adds `job_submit`, `job_status` and `job_cancel` with the parameters in Design. The four existing tools do not change.
- [ ] R3. Every parameter is validated: known kind, engine, route and format; `text` of 1 to 1,024 characters; job ids that exist and were created in agent mode. A path is refused or treated as plain text, and no file outside the job folder is read or written because of a parameter.
- [ ] R4. A voice job needs `voice`. A profile that is cloned, replicated or of unknown origin is refused unless `jobs.cloned_voices` lists it, and the message names that setting.
- [ ] R5. `job_status` and `job_cancel` act only on agent-mode jobs.
- [ ] R6. No publishing verb is exposed, and the manifest test names the exact tool list and each tool's annotations.
- [ ] R7. The integrated B81 proof runs on the merged tree and its evidence is kept.
- [ ] R8. In agent mode a refusal is returned as JSON with a reason the agent can read.

Out of scope: text over 1,024 characters, reference images, avatar and picture-in-picture video, listing jobs, downloading results over MCP, publishing, `effect` on the existing tools.

### Acceptance Criteria

- [ ] AC1 — An agent can submit, follow and cancel a job over MCP (req: R2; R5; R7; R8)
- [ ] AC2 — MCP callers cannot choose file locations (req: R1; R3)
- [ ] AC3 — A cloned voice needs explicit permission (req: R4)
- [ ] AC4 — The decision is recorded and publishing stays unavailable (req: R6)

Evidence: `.spur/memory/evidence/B81-feature-verification.json`, covering the MCP client run and the exact tool list.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:14:15.749Z

- **Closed: how are agent jobs marked?** The stored key is `agent:<key>`. Operator mode refuses keys with that prefix. No column.
- **Closed: what does an agent get back?** The content path under the job folder, from `job_status`. Agents on this machine can read it.
- **Closed: why exit 0 on a refusal?** Spur hides the output of a failed command, so the agent could not learn which setting is missing. Operator mode keeps exit 2.
- **Closed: which video formats?** Only `editorial` with the local renderer. The others need a portrait file or a Colab GPU.
- **Closed: how many images can a video use?** One, from one finished image job. Add a list when someone needs it.
- **Unverified until rollout:** whether the Spur gateway's environment has the provider keys. Without them, paid jobs fail in the provider, not in `kk`.

#### Q&A entry — 2026-12-29T07:14:42.035Z

- **Closed: how are agent jobs marked?** The stored key is `agent:<key>`. Operator mode refuses keys with that prefix. No column.
- **Closed: what does an agent get back?** The content path under the job folder, from `job_status`. Agents on this machine can read it.
- **Closed: why exit 0 on a refusal?** Spur hides the output of a failed command, so the agent could not learn which setting is missing. Operator mode keeps exit 2.
- **Closed: which video formats?** Only `editorial` with the local renderer. The others need a portrait file or a Colab GPU.
- **Closed: how many images can a video use?** One, from one finished image job. Add a list when someone needs it.
- **Unverified until rollout:** whether the Spur gateway's environment has the provider keys. Without them, paid jobs fail in the provider, not in `kk`.

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.4 and §4, and ADR-074.

**Tools**

| Tool | Parameters | `effect` | Annotations | `timeoutMs` |
| --- | --- | --- | --- | --- |
| `job_submit` | `kind`, `key`, `text` (required); `engine`, `voice`, `route`, `format`, `audio_job`, `image_job` | `write` | not read-only, not destructive, idempotent | 30000 |
| `job_status` | `kind`, `job_id` | `read` | read-only | 30000 |
| `job_cancel` | `kind`, `job_id` | `write` | not read-only, destructive, idempotent | 120000 |

Commands start with `bun apps/cli/src/index.ts job …` and end with `--agent --json`. Free text is passed as the value of a named option (`--text`, `--job-id`), never as a positional argument.

**Per kind** (`apps/cli/src/job-agent.ts`). Any parameter that does not belong to the kind is refused.

| Kind | Needs | Request `kk` writes |
| --- | --- | --- |
| `voice` | `text`, `engine`, `voice` | one Doc whose body is `JSON.stringify({ segments: [{ text, profile: voice }] })` |
| `image` | `text`, `route`; optional `format` | one Doc with the text as body and `metadata.imageGen = { job: 'free', format }` |
| `video-gen` | `text`, `audio_job`, `image_job` | an `editorial` brief: title and description from the text, audio and image paths from the two jobs |

- `format` must be a shipped preset that works with job `free`: today `free` and `xhs-card`. Default `free`.
- The video brief becomes a request through the existing `kk stage run video-prepare` code path, so there is one brief parser.
- `audio_job` and `image_job` must be finished agent jobs. Read `metadata.audioPath` and `metadata.images[0].path` from their content, resolve symlinks, and refuse a path outside `external-jobs/`.
- Output is `external-jobs/agent-<first 16 hex of sha256(key)>/content.json`. It must depend only on the key, because a repeated submit compares the output path.

**Voice permission.** Load the profile file the engine will load: its environment variable (`VOXCPM_PROFILES_PATH`, `VIBEVOICE_PROFILES_PATH`, `OMNIVOICE_PROFILE_REGISTRY`), including values set in the `kk` config, else the shipped file. A voice needs no permission only if its entry equals the shipped entry of that name **and** that entry is `instruct` or `prompt` with no reference audio. All others need a line in `jobs.cloned_voices`: every Gemini and Voicebox profile, and every operator-added one. An unknown name is refused.

**Refusals.** With `--agent`, a `JobUsageError` prints `{"status":"refused","error":"<reason>"}` to stdout and exits 0. Unexpected failures still exit 1. Reasons name settings and values, never a secret or a file's content.

**Integrated proof (feature R1–R11).** `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` on the merged tree: an isolated Spur server, a real MCP client, stub plugins, a temporary works root and no provider keys. Submit, status and cancel work over MCP, the job survives the end of the tool call, and every refusal happens before a provider call.

- **Rejected:** a tool that takes a request file; one blocking generate tool; a separate MCP server.
- **Do not:** rely on Spur scopes as the only guard, since the operator token passes all of them; accept a path in any form; fall back to a default voice.
- **Invariants:** missing settings mean refusal. `kk` keeps calling its own generators through the CLI.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.cloned_voices`, and the read-only header comment in `plugins/kk/mcp-tools.yaml`.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: a path in every parameter, text that is itself a JSON or YAML voice script, text starting with `-`, 1,025 characters, an unlisted cloned voice, an operator-added profile, a Gemini profile, a profile file replaced through the environment, an operator's job id, a symlinked result, and a client without write scope (R1, R3–R5, R8).
2. Add `--agent`, `--json` and `job-agent.ts` (R1, R3, R5, R8).
3. Add the voice permission check (R4).
4. Add the three tools and update the manifest test with the exact list and annotations per tool (R2, R6).
5. Update the docs listed in Design. Run the end-to-end test and `apps/cli/tests/mcp-tools-manifest.e2e.test.ts`, then `bun run gate`.
6. On the merged tree, run the integrated proof and write `.spur/memory/evidence/B81-feature-verification.json` (R7).
7. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run. Check that the gateway has the provider keys without printing them.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
