---
kind: design
title: Generation jobs over MCP
status: shipped
created_at: 2026-12-28
updated_at: 2026-12-29
related: [B81, B9, B8]
tags: [contract, B81, cli, mcp]
---

# Generation jobs over MCP

## 1. Issue and scope

Shipped for feature B81 (tasks 0577–0580, 2026-12-29). ADR-074 (Accepted) allows the write tools. At
design time agents could not start voice or image generation as a durable job, and ADR-062 kept the MCP surface read-only. This design
extends `kk job` and wraps it in three MCP tools. Publishing, store and vault writes, music jobs and changes in
Spur are out of scope.

## 2. Context and constraints

- At design time `kk job` handled `video-gen` only; §3.1 adds voice and image ([04 §1.16](../04_DESIGN.md)).
- Manifest tools take string, number or boolean parameters, cannot set environment variables, and must return
  within 120 seconds (30 by default). A string over 1,024 characters, or one that starts with `-`, is refused.
- Spur hides the output of a command that exits non-zero, so the agent sees only `non-zero exit`.
- A tool without an `effect` is denied to scoped callers.
- Spur checks a tool's `write` scope, but the operator token passes every scope. kk must enforce its own limits.
- The gateway's `allowedHosts` includes a public hostname, so a caller may not be on this machine.
- `kk lock` is one atomic statement per store and re-entrant for its holder
  (`packages/kk-store/src/dao/locks.ts:15`).

## 3. Solution

### 3.1 Job kinds

A small table gives each kind its plugin, provider label and deadline: `video-gen` (unchanged, 2 h), `voice` (2 h)
and `image` (1 h). `submit voice` takes `--engine`, and the voice registry gives the plugin. `submit image` takes
`--route`, which is resolved at submit and stored in the request snapshot. The kind, plugin and engine or route go in
`job.json` beside the snapshot, so no column is added. It is not the `JobProvider` interface that ADR-066 rejected.
A voice job names one engine and has no fallback chain. `submit` accepts `--key`; `SPUR_JOB_KEY` still works, and two different values exit 2.

### 3.2 One slot for heavy local models

- The slot is the `local-model` lock in the configured works root's `kk.db`. Every voice engine except
  `gemini` needs it, and so does an image request whose provider or explicit fallback list includes `h3-local`. Colab
  and hosted providers do not. The lock owner is the job id.
- The job supervisor takes the slot before it starts the render. While it waits, the job is `pending` with a
  message, and its deadline is set only when it gets the slot. It still sends
  heartbeats, so `status` does not treat it as lost.
- The holder renews a 60-second claim with its heartbeat. A waiting job that takes over an expired claim first
  runs the existing cleanup for the dead job, so an orphaned render cannot keep running beside it.
- A job starts only if its full deadline ends before the next protected window (`jobs.protected_start`, default
  `04:30`, local time), and never in the 10 minutes after it starts. After that the lock itself keeps jobs waiting
  while the daily run holds it.
- `kk news generate` takes the slot at launch and releases it when generation ends. If a job still holds it, the
  daily run cancels that job, with a bounded wait for its cleanup, and continues. It never waits for the render, and
  it starts even if the slot cannot be taken.
- Renders started directly with `kk executor run` do not take the slot. Only jobs and the daily run do.

### 3.3 Spending cap

`jobs.spend` holds a 30-day cap in USD (`cap_usd_30d`), prices per image (`image_usd`) and prices per 1,000 characters
of speech (`voice_usd_per_1k_chars`). Before it elects the job, `submit` reserves the estimate in `kk.db` with one
conditional insert that also checks the cap. The estimate uses the most expensive provider in an explicit fallback list
and counts repeated voice synthesis. A finished image job settles to the price of the provider it used; voice keeps its
estimate, and a crashed or cancelled job keeps its reservation. With no cap or no price, a paid agent job is refused, and
so is `fallback: true`. The ledger holds estimates from configured prices, not provider bills.
Video keeps its Colab ledger. Spend by the daily run is not counted, and the refusal says so.

The reservation table is a store migration, and an older installed `kk` refuses to write to a store that a newer
build has migrated. MCP tools run from the checkout, so the installed CLI bundle must be synced before the new code
first opens the live store. Otherwise the 04:30 run fails.

### 3.4 MCP tools

| Tool | Effect | Parameters |
| --- | --- | --- |
| `job_submit` | write | `kind`, `key`, `text`, optional `engine`, `voice`, `route`, `format`, `audio_job`, `image_job` |
| `job_status` | read | `kind`, `job_id` |
| `job_cancel` | write | `kind`, `job_id` |

The tools call `kk job … --agent`. That mode refuses `--in`, `--out`, `--works-dir` and `--plugins-dir`, builds the
request itself, and writes under `<works root>/external-jobs/`. A video job names finished voice and image jobs
instead of files, and only the `editorial` format is offered. `text` is limited to 1,024 characters. kk wraps voice
text in its own script, because `voice-gen` would otherwise read JSON or YAML text as a script that can choose a
profile. `job_status` and `job_cancel` accept only jobs created in agent mode, whose stored key starts with `agent:`.

A voice job must name its profile. The profile needs a line in `jobs.cloned_voices` unless its entry, in the file the
engine will load, equals a shipped `instruct` or `prompt` entry without reference audio. Every Gemini and Voicebox
profile and every operator-added profile therefore needs permission.

## 4. Contract and compatibility

- `kk job submit|status|cancel video-gen` keeps its arguments, output and exit codes.
- Refusals happen before any provider call and name the setting, estimate, recorded spend and cap that apply. Operator
  mode exits 2. Agent mode prints `{"status":"refused","error":"…"}` and exits 0, so that the agent can read it.
- `--agent` needs an absolute `works_dir` in kk config; otherwise the slot would not be machine-wide.
- Migration `0007_job_spend` adds the spend reservations; existing tables keep their columns.
- `job_status` returns output paths on this machine. Transferring files to a remote agent is not included.

**Acceptance proof.** `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` starts an isolated Spur server and calls the
three tools through a real MCP client, with stub plugins and a temporary works root. It covers a repeated key, two
local jobs, a killed holder, a simulated 04:30 window, the cap, an unpriced provider, a cloned voice, a path in
every parameter, and a client without write scope. The existing manifest test keeps the tool list exact.

## 5. Tradeoffs and open questions

- **Cancelling an agent job at 04:30** loses its work. The alternative delays the daily episode.
- **Dedicated tools rather than a Spur workflow:** agents get clear parameters, and kk owns more code. The workflow
  route stays the fallback if the tools need more than thin wrappers.
- **Separate repository:** rejected for now. Reconsider when another project uses these tools or rendering moves to
  another machine.
- **Text limit:** 1,024 characters is Spur's limit for one parameter. Longer scripts need a change in Spur or a tool
  that sends text in parts.
- **For Robin:** the cap amount, the provider prices, and whether any cloned voice is allowed. All three default to
  refusal.
