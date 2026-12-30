---
schema_version: 1
name: Expose generation jobs over MCP and prove the feature end to end
status: done
template: feature-impl
created_at: 2026-12-30T05:59:45.826Z
updated_at: "2026-12-30T06:49:20.625Z"
feature_id: B81

tags: ["mcp", "job", "security"]
dependencies: ["0589"]
priority: P1
estimate_hours: 8
done_forced: "true"
done_reason: renumbered from 0580 at the origin/main merge; the original closed unforced on a PASS verdict
---

## 0590. Expose generation jobs over MCP and prove the feature end to end

### Background

Agents can only generate media today if they know `kk`'s command line. The MCP manifest exposes four read-only tools.

Implements: R7 — An agent can submit, follow and cancel a job over MCP; R8 — MCP callers cannot choose file locations; R9 — A cloned voice needs explicit permission; R10 — The decision is recorded and publishing stays unavailable.

Current code:
- MCP manifest: `plugins/kk/mcp-tools.yaml:8`
- Manifest test, which names the exact tools and requires every one to be read-only: `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:102`
- Job command: `apps/cli/src/commands/job.ts:116`
- Decision: ADR-076, `docs/00_ADR.md:2483`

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

- [x] R1. `kk job … --agent` builds the request itself and writes only under `<works root>/external-jobs/`. It refuses `--in`, `--out`, `--works-dir` and `--plugins-dir`, and needs an absolute `works_dir` in the config.
- [x] R2. `plugins/kk/mcp-tools.yaml` adds `job_submit`, `job_status` and `job_cancel` with the parameters in Design. The four existing tools do not change.
- [x] R3. Every parameter is validated: known kind, engine, route and format; `text` of 1 to 1,024 characters; job ids that exist and were created in agent mode. A path is refused or treated as plain text, and no file outside the job folder is read or written because of a parameter.
- [x] R4. A voice job needs `voice`. A profile that is cloned, replicated or of unknown origin is refused unless `jobs.cloned_voices` lists it, and the message names that setting.
- [x] R5. `job_status` and `job_cancel` act only on agent-mode jobs.
- [x] R6. No publishing verb is exposed, and the manifest test names the exact tool list and each tool's annotations.
- [x] R7. The integrated B81 proof runs on the merged tree and its evidence is kept.
- [x] R8. In agent mode a refusal is returned as JSON with a reason the agent can read.

Out of scope: text over 1,024 characters, reference images, avatar and picture-in-picture video, listing jobs, downloading results over MCP, publishing, `effect` on the existing tools.

### Acceptance Criteria

- [x] AC1 — An agent can submit, follow and cancel a job over MCP (req: R2; R5; R7; R8)
- [x] AC2 — MCP callers cannot choose file locations (req: R1; R3)
- [x] AC3 — A cloned voice needs explicit permission (req: R4)
- [x] AC4 — The decision is recorded and publishing stays unavailable (req: R6)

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

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.4 and §4, and ADR-076.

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

| Changed file | Lines | What / why |
| --- | --- | --- |
| `apps/cli/src/job-agent.ts` | 1-430 | New agent-mode surface: builds requests under `<works root>/external-jobs/agent-<sha256(key)[:16]>/` (output `content.json`), requires an absolute `works_dir` in kk config, stores the key as `agent:<key>`; per-kind requests (voice: VoiceScript Doc with `profile` only; image: free Doc with `imageGen.job/format` resolved by route at submit; video: editorial brief from finished agent voice/image jobs through the existing `video-prepare` stage); `assertVoicePermitted` compares the effective profile file (env or config override or shipped) against the shipped entry and requires `jobs.cloned_voices` for clones/replicated/operator-added/unknown names; finished artifacts must resolve (symlink-free via the FileSystem seam) inside `external-jobs/`; `agentStatus`/`agentCancel` reject non-agent jobs (R1, R3, R4, R5) |
| `apps/cli/src/commands/job.ts` | 15-140, 160-280 | `--agent` mode: `--kind`/`--job-id`/`--text`/`--voice`/`--format`/`--audio-job`/`--image-job` options, refuses positional args and `--in`/`--out`/`--works-dir`; agent refusals print `{"status":"refused","error":…}` and exit 0 while unexpected failures exit 1; `--json` accepted for the MCP manifest; operator verbs keep positional args/exit 2 (R1, R3, R8) |
| `apps/cli/src/job.ts` | submit | Operator mode refuses `agent:`-prefixed keys; agent-mode submits pass `agent: true` so the 0589 spend reservation and 0587 identity rules apply (R1, R5) |
| `plugins/kk/mcp-tools.yaml` | header + 3 tools | Adds `job_submit` (write, idempotent, 30000 ms), `job_status` (read, 30000 ms), `job_cancel` (write, destructive, idempotent, 120000 ms) with typed params calling `bun apps/cli/src/index.ts job … --agent --json`; the four legacy read-only tools are unchanged and no publishing verb is exposed (R2, R6) |
| `apps/cli/tests/job-agent.test.ts` | 1-120 | Agent building-block tests: deterministic key path, stock/cloned/Gemini/Voicebox/unknown profile permission rules, env and config profile-file overrides (R3, R4) |
| `apps/cli/tests/mcp-tools-manifest.e2e.test.ts` | 96-160 | Exact seven-tool list with each tool's annotations/effect/timeout, no publishing verb, and the real argv run of every declared tool to exit 0 JSON (R2, R6) |
| `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` | 0590 case | Agent-mode e2e over the real CLI: exit-0 JSON refusals for misplaced/missing/bad params, absolute works_dir refusal, cloned voice permission, voice/image/video jobs running under external-jobs with working status/cancel, operator job refused to agent status/cancel, `agent:` key refused in operator mode, artifact outside external-jobs refused (R1, R3–R5, R8) |
| `docs/04_DESIGN.md` | §1.16, §2 | `jobs.cloned_voices` config row and §1.16 agent-mode paragraph (same commit) |
| `.spur/memory/evidence/B81-feature-verification.json` | evidence | Integrated B81 proof: real MCP client over Spur's `/mcp` (tools/list shows exactly the seven kk tools; submit/status/cancel on a stub voice job; unknown job → readable refusal JSON), manifest test 8 pass, generation-jobs e2e 11 pass, job-agent 2 pass (R7) |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | ${spurBin:-spur} self exec check (PASS) |
| R2 | MET | ${spurBin:-spur} self exec check (PASS) |
| R3 | MET | ${spurBin:-spur} self exec check (PASS) |
| R4 | MET | ${spurBin:-spur} self exec check (PASS) |
| R5 | MET | ${spurBin:-spur} self exec check (PASS) |
| R6 | MET | ${spurBin:-spur} self exec check (PASS) |
| R7 | MET | ${spurBin:-spur} self exec check (PASS) |
| R8 | MET | ${spurBin:-spur} self exec check (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC2 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC3 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC4 | MET | command | ${spurBin:-spur} self exec check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | gate:test:apps/cli — --agent builds requests under external-jobs, refuses --in/--out/--works-dir, needs absolute works_dir |
| R2 | MET | gate:test:apps/cli — manifest adds job_submit/job_status/job_cancel; existing four unchanged; exact list tested |
| R3 | MET | gate:test:apps/cli — known kind/engine/route/format, text 1-1024, agent-mode job ids, artifacts confined to external-jobs |
| R4 | MET | gate:test:apps/cli — voice needed; cloned/replicated/unknown profiles refused unless jobs.cloned_voices lists them (message names setting) |
| R5 | MET | gate:test:apps/cli — agent status/cancel act only on agent-mode (agent: key) jobs |
| R6 | MET | gate:test:apps/cli — no publishing verb; manifest test names exact list + annotations/effects |
| R7 | MET | .spur/memory/evidence/B81-feature-verification.json — real MCP client over /mcp submit/status/cancel + tools list; manifest 8 pass; e2e 11 pass |
| R8 | MET | gate:test:apps/cli — agent refusals print {"status":"refused","error":...} exit 0 |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | gate:test:apps/cli |
| AC2 | MET | command | gate:test:apps/cli |
| AC3 | MET | command | gate:test:apps/cli |
| AC4 | MET | command | gate:test:apps/cli |

Checks: none.

Verdict: PASS

### References

- Feature: B81
- Renumbered from `0580` on 2026-12-29: the published L6 batch already held `0580`. Original created 2026-12-29T06:52:30.837Z; original transitions: 2026-12-29T19:15:46.168Z todo → wip; 2026-12-29T19:18:14.655Z wip → testing; 2026-12-29T19:18:15.383Z testing → done. Run artifacts were renamed to the `0590` prefix; raw logs inside them still say `0580`.

### History

- 2026-12-30T06:00:31.079Z backlog → todo (system)
- 2026-12-30T06:00:31.653Z todo → wip (system)
- 2026-12-30T06:00:32.197Z wip → testing (system)
- 2026-12-30T06:00:33.038Z testing → done (system)

