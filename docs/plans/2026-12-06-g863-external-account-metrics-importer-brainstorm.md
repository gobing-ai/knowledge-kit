---
kind: plan
title: G863 — External Social-Account Metrics and Post Importer for kk-desk — Brainstorm
status: draft
tags: [brainstorm, kk-desk, insights, importer, G863]
needs_design: true
run_id: c08ef5b6-f586-4144-95cf-9b3f04bf5317
created_at: 2026-12-06
---

# G863 — External Social-Account Metrics & Post Importer for `kk-desk` — Brainstorm

## Overview

`G863` closes the creator analytics & voice-cloning loop in `kk-desk` (`G86`) by adding a pluggable external social-account post and metrics importer — inspired by `vendors/dsh-media-desk/src/monid.js` (`postsToMaterial` engagement-sorted style extraction and deduplicated cumulative-vs-manual metrics) — without hard-coding a paid third-party scraper (`monid` / TikHub) as a core dependency.

## Approaches

### Approach A (Recommended): Pluggable `DeskAccountImporter` Interface + First-Party Readback Adapter + Opt-In No-Shell External CLI Adapter
- Define `DeskAccountImporter` (`id`, `label`, `platforms[]`, `probe()`, `fetchAccount(handle, opts)`) under `apps/cli/src/desk/importers/`.
- Store connected account metadata in `desk.db` (`accounts` table) and deduplicate imported posts/metrics by `(platform, external_id)` while separating `source: 'imported'` cumulative snapshots from `source: 'manual' | 'csv'` entries in `computeInsights()` (preventing double-counting).
- Ship two concrete adapters:
  1. **First-party readback adapter** (`bot-readback`): uses `kk`'s existing browser-profile / channel receipt readbacks where available with zero third-party spend.
  2. **Opt-in external CLI adapter** (`external-cli`, e.g., `monid`): invokes the operator-configured binary via no-shell `Bun.spawn` argv (never `sh -c`), fails cleanly with an actionable message when absent, and never bundles paid credentials.
- Expose `kk desk insights sync [--account <id>] [--adapter ...] [--json]`, guarded `POST /api/desk/accounts/*` routes, and Voice & Insights UI controls (`Connect account`, `Refresh metrics`, `Extract style from top posts` sorted by engagement).
- *Pros:* Zero vendor lock-in; works out of the box with first-party readbacks and degrades gracefully when no external CLI is installed; feeds real engagement data into `kk-desk`'s style extraction and rule learning.
- *Cons:* Requires clean adapter abstraction and deduplication tests.

**Sources:** `vendors/dsh-media-desk/src/monid.js:368-517`, `vendors/dsh-media-desk/src/learn.js:39-43`, `docs/design/kk-desk-article-workbench.md §2–§5`.

### Approach B: Hard-Code `monid` / TikHub Only
Port `vendors/dsh-media-desk/src/monid.js` directly.
- *Pros:* Mirrors upstream.
- *Cons:* Forces every operator onto a paid third-party CLI/API and leaves WeChat MP / YouTube / Surfdash unsupported.

### Approach C: Manual/CSV Only (No Account Importer)
Rely solely on `G86`'s manual/CSV metrics entry.
- *Pros:* Zero extra code.
- *Cons:* Misses automatic style extraction from top-performing published posts and ongoing account metric refreshes.

## Recommendation
**Adopt Approach A.** A pluggable adapter seam with deduplicated ingestion, a first-party readback adapter, and an opt-in no-shell external CLI adapter delivers full creator analytics without paid-dependency lock-in.

## Design Summary
`G863` extends `kk-desk` (`G86`) additively with two cohesive deliverables:
1. **Backend & CLI (`apps/cli/src/desk/importers/`):** `DeskAccountImporter` contract, `accounts` table + `external_id` dedupe in `desk.db`, cumulative-vs-manual metric separation in `learn.ts`, engagement-sorted `postsToStyleMaterial()` feeding existing `style-extract.ts`, `bot-readback` + opt-in no-shell `external-cli` (`monid`) adapters, guarded `/api/desk/accounts/*` routes, and `kk desk insights sync` CLI verb.
2. **Voice & Insights UI (`apps/board/src/desk/voice-insights.tsx`):** `Connect account` modal, connected-account cards with `Refresh metrics` and `Extract style from top posts` actions, graceful adapter-availability status, and E2E fixture coverage.

`needs_design: true` — adds `accounts` table + `external_id` dedupe key, pluggable importer interface, new `/api/desk/accounts/*` endpoints, `kk desk insights sync` CLI verb, and Voice & Insights UI controls.
