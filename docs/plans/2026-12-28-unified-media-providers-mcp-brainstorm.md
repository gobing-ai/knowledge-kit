---
kind: plan
title: Unified media providers and generation over MCP — Brainstorm
status: proposed
created_at: 2026-12-28
updated_at: 2026-12-28
related: [B8, D5, D6, D91, G14]
tags: [brainstorm, voice, image, video, mcp]
needs_design: true
run_id: b935ec24-08c0-4a04-90cf-9ebd720d2e12
---

# Unified media providers and generation over MCP — Brainstorm

## Overview

Image generation already has one interface and a provider registry. Voice shares a client interface but
keeps engine facts in the callers. Video has an interface and picks providers with `if` branches. Agents
can start none of these as durable jobs except video, and only through the CLI.

Evidence, read 2026-12-28:

- Voice engine lists or maps: `apps/cli/src/board/actions.ts:41`, `apps/cli/src/board/manifest.ts:56`,
  `apps/cli/src/commands/content-generate.ts:73` and `:82`, `plugins/kk/scripts/daily-stages.ts:1966`.
  Batch support is a further map at `:2320`.
- Speech rates: `daily-stages.ts:2187` (gemini 5.4, others 5.6), `spokenCharRate` at `:5285` (gemini 4.95,
  voxcpm and vibe-voice 5.2, others 5.6), `SCRIPT_FLOOR_CHAR_RATE` 6.0 at `:5282`.
- h3-local rule: `content-generate.ts:312` and `daily-stages.ts:1281`.
- Video branches: `plugins/generations/video-gen/src/visual-provider.ts:242` and `:273`.
- Jobs: `apps/cli/src/job.ts` accepts `video-gen` only (ADR-066, `docs/04_DESIGN.md` §1.16).
- Stage scripts may import only builtins and same-directory siblings
  (`plugins/kk/scripts/kk-workflow-stages.ts:37`).

## Approaches

### A. Data registries per modality, then extend `kk job` (recommended)

Voice facts go in a JSON file beside the stages. Image routes go in kk config and resolve inside image-gen.
Video gets a table in video-gen. `kk job` gains a small table of kinds, and three MCP manifest tools wrap it.

- **For:** keeps every working interface; each part ships alone; reuses the job tables and `kk lock`.
- **Against:** three lookups rather than one; the CLI must read the JSON from the resolved stage directory.
- **Sources:** `plugins/kk/scripts/topic-boundary.json` (same pattern), `apps/cli/src/stage.ts:39`, ADR-066.

### B. One generic `MediaProvider` across modalities

- **For:** one concept and one registry.
- **Against:** images return bytes from one call, video runs budgeted Colab sessions, and voice renders
  resumable sections with audio checks. The shared part would be trivial. Robin excluded it.
- **Sources:** `image-gen/src/providers/types.ts:60`, `visual-provider.ts:27`, `voicebox-client.ts:38`.

### C. Expose generation as Spur workflows over MCP

A workflow with `metadata.mcp` and a `job.await` node replaces the three manifest tools.

- **For:** Spur supplies the job key, status, cancel and lease; three kk workflows are already exposed so.
- **Against:** agents use generic workflow tools, and the daily voice stage would still hold no lease.
- **Sources:** `apps/cli/tests/mcp-tools-manifest.e2e.test.ts` (`EXPOSED_WORKFLOWS`), `.spur/config.yaml:334`.

## Recommendation

Take A. Keep C as the fallback if the design finds that the manifest tools need more than thin argv wrappers.

## Design Summary

- **Voice:** `voice-engines.json` in `plugins/kk/scripts` holds canonical name, aliases, plugin, profile file,
  batch manifest and rates by purpose (`fit`, `ceiling`, `floor`) with evidence. Stages read it directly; the
  CLI and Board read the same resolved file. Existing spellings, `ominivoice` included, stay valid aliases.
- **Rates:** the first change moves the current values without changing them. A value changes only with
  evidence from finished episodes.
- **Image:** routes `cover`, `card`, `figure` and `desk` give provider, model and fallback. Explicit request
  values and the `cover_*`/`xhs_*` keys win over the route. image-gen enforces the h3-local rule.
- **Video:** one table keyed by `VideoRenderProviderSchema` holds worker, accelerator limits, timeout and Drive
  requirements. H3 still requires its Drive token and cache; avatars still fail closed (ADR-060).
- **Jobs and MCP (follow-up feature):** a table of kinds, an argv idempotency key, one lock for heavy local
  models that the daily run also holds, protection for the 04:30 window, a cap checked before spawn, server-chosen
  paths, and cloned voices refused unless permitted. A new ADR amending ADR-062 comes first.
- **Unchanged:** `ImageProvider`, the separate voice plugins, workflow fallback nodes, the omni Python pipeline.
- **Order:** voice registry, image routes, job extension, MCP tools, video table.

## Next Steps

1. Robin decides at the idea-evaluation gate.
2. Create the provider feature and file the MCP feature with real Goal, Scope and AC.
3. Write the design and the draft ADR, then stop at the design-approval gate.
