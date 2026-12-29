---
kind: design
title: Generation jobs over MCP
status: proposed
created_at: 2026-12-28
updated_at: 2026-12-28
related: [B81, B9, B8]
tags: [contract, B81, cli, mcp]
---

# Generation jobs over MCP

## 1. Issue and scope

Proposed for feature B81; nothing here is implemented. ADR-074 (Accepted) allows the write tools. Agents
cannot start voice or image generation as a durable job, and ADR-062 keeps the MCP surface read-only. This design
extends `kk job` and wraps it in three MCP tools. Publishing, store and vault writes, music jobs and changes in
Spur are out of scope.

## 2. Context and constraints

- `kk job` handles `video-gen` only (`apps/cli/src/job.ts:29`; [04 §1.16](../04_DESIGN.md)).
- Manifest tools take string, number or boolean parameters, cannot set environment variables, and must return
  within 120 seconds.
- Spur checks a tool's `write` scope, but the operator token passes every scope. kk must enforce its own limits.
- The gateway's `allowedHosts` includes a public hostname, so a caller may not be on this machine.
- `kk lock` is one atomic statement per store and re-entrant for its holder
  (`packages/kk-store/src/dao/locks.ts:15`).

## 3. Solution

### 3.1 Job kinds

A small table gives each kind its plugin, provider label and deadline: `video-gen` (unchanged), `voice` and
`image`. It is not the `JobProvider` interface that ADR-066 rejected. A voice job names one engine and has no
fallback chain. `submit` accepts `--key`; `SPUR_JOB_KEY` still works, and two different values exit 2.

### 3.2 One slot for heavy local models

- The slot is the `local-model` lock in the configured works root's `kk.db`. Local voice engines and any image
  request that could reach `h3-local` need it. Colab and hosted providers do not.
- The job supervisor takes the slot before it starts the render. While it waits, the job is `pending` with a
  message, and its deadline has not started. It still sends heartbeats, so `status` does not treat it as lost.
- The holder renews a 60-second claim with its heartbeat. A waiting job that takes over an expired claim first
  runs the existing cleanup for the dead job, so an orphaned render cannot keep running beside it.
- A job starts only if its full deadline ends before the next protected window (`jobs.protected_start`, default
  `04:30`), or after that day's run has released the slot.
- `kk news generate` takes the slot at launch and releases it at the end. If an agent job still holds it, the
  daily run cancels that job and continues. It never waits.
- Renders started directly with `kk executor run` do not take the slot. Only jobs and the daily run do.

### 3.3 Spending cap

`jobs.spend` holds a 30-day cap in USD and a price per provider. Before spawning, `submit` estimates the cost and
reserves it in `kk.db` in the same transaction that checks the cap. A finished job settles the reservation; a
crashed one keeps it, so the ledger can overcount but not undercount. With no cap or no price, an MCP caller is
refused. Video keeps its Colab ledger. Spend by the daily run is not counted, and the refusal says so.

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
instead of files. `text` is content only and has a length limit. `job_cancel` accepts only jobs created in agent
mode.

A voice profile that uses a real sample is refused unless `jobs.cloned_voices` lists it. A profile whose origin kk
cannot determine is treated as cloned.

## 4. Contract and compatibility

- `kk job submit|status|cancel video-gen` keeps its arguments, output and exit codes.
- Refusals exit 2 before any provider call and name the setting, estimate, recorded spend and cap that apply.
- `--agent` needs an absolute `works_dir` in kk config; otherwise the slot would not be machine-wide.
- A new store migration adds the spend reservations. Existing tables keep their columns.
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
- **For Robin:** the cap amount, the provider prices, and whether any cloned voice is allowed. All three default to
  refusal.
