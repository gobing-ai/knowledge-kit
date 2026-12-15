---
schema_version: 1
name: Create and validate daily-news-video skill in plugins/kk
status: todo
template: feature-impl
created_at: 2026-12-15T01:34:49.963Z
updated_at: "2026-12-15T04:05:35.069Z"
feature_id: D94
priority: P1
tags:
  - skill
  - daily-news-video
  - superskill
  - D94

dependencies: ["0549", "0550"]
estimate_hours: 5
---

## 0551. Create and validate daily-news-video skill in plugins/kk

### Background

D94 R1 remains valid. plugins/kk/skills contains daily-news-cover and daily-news-illustrations but no daily-news-video. Consolidate the daily operator procedure using docs/design/daily-news-video-pipeline.md, plugins/generations/video-gen/README.md and docs/pilot-runbook.md under that plugin.

**Refine corrections (2026-12-14)**
- The proposed direct executor sequence is a manual path. plugins/kk/workflows/kk-video-generate.yaml:65–97 submits video-gen through job.await. Document both without altering the workflow.
- Bundling alone cannot establish agent discovery. Verify the installed skill against the local marketplace source (.claude-plugin/marketplace.json:10–11).
- The generation helper and offline preflight are pending 0549 and 0550. Require their tested examples before publishing instructions for those surfaces.

### Requirements

- [ ] R1: Deliver one discoverable daily-news-video skill with a reproducible five-stage example, format decision table, failure stops and three draft/private channel handoffs. Prove validation and local installation against the same source.

Exclude generator or publisher changes, workflow edits, live publishing, changing the main podcast and replacing GPU models.

### Acceptance Criteria

- [ ] AC1 — R1: Centralized daily-news-video skill owns the end-to-end short-video workflow (req: R1)
  Given plugins/kk/skills/daily-news-video/SKILL.md and the 0549/0550 fixtures, when the operator validates, evaluates, bundles and installs kk from the checkout, then validation reports no errors, the installed skill resolves with its references, and a walkthrough reproduces the five stages, both budgets and all three safe handoffs. Record command results and the installed path in Testing.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-15T04:05:32.604Z

Closed for D94. Use a single skill with embedded examples and optional relative references. Keep agent authoring separate from the existing render workflow. End the walkthrough at verified, reviewable payloads.

### Design

Create plugins/kk/skills/daily-news-video/SKILL.md with name daily-news-video, daily promotional short triggers and prerequisites following daily-news-cover. No new API. No overlapping WIP or parallel worktree at audit. Consume 0549 for the daily-short-cli.ts plan/synth commands, media evidence and supported runtime caps, and 0550 for actual adapters and preflight output. Stop if examples differ from tested interfaces.

1. Show one fresh run from 21-plan and 24-script, supported IDs and admitted facts. Refuse withheld or unsupported leads.
2. Give the 5.6 chars/s minus gaps formula, exact count convention and VoiceScript YAML with zh and robin-news. Tabulate editorial, hybrid-pip and stitched avatar at 35–45s / 190–240 chars, single avatar at 15–18s / 85–100. Include source review.
3. Show Doc[] to voxcpm-tts, measured WAV and metadata.qc.passed checks. Rewrite failed scripts without slicing episode audio.
4. Separate brief media from runtime provider and GPU. Cover editorial stills/motion, bounded PiP windows, avatar portrait and MuseTalk over 18 through 45s with ≤15s segments on one budgeted session. Include cost refusal and fallback disclosure.
5. Show kk stage run video-prepare <brief> <run_dir> <run_id> [runtime], kk executor run video-gen --in <root>/request.json --out <root>/content.json and kk stage run video-verify <run_dir> <run_id> with root=<run_dir>/<run_id>. Distinguish managed job submission. Check verification.json, Simplified Mandarin words.json and visible 完整节目播客 · 请搜索「咸话咸说」 separately.

End with XHS 上传视频 draft metadata.video and title ≤20, Shipinhao shortVideo draft metadata.videoPath plus requested cover and fresh manager proof, and YouTube --preflight with private default and redacted setup guidance. Require explicit operator approval before any remote action. Never retry uncertain saves.

### Plan

- [ ] 0. Confirm 0549 and 0550 examples and receipts, local marketplace source, Bun, kk and superskill availability. Inventory current installed targets before sync.
- [ ] 1. Define a walkthrough from upstream fixtures covering both budgets, failures and all channels. Author R1 and check all relative paths and commands.
- [ ] 2. Run superskill skill validate plugins/kk/skills/daily-news-video --json and superskill skill evaluate plugins/kk/skills/daily-news-video --json. Resolve errors and record findings.
- [ ] 3. Run bun scripts/bundle-plugins.ts, inspect bundled SKILL.md and run superskill install kk --marketplace .claude-plugin/marketplace.json --dry-run. Verify intended targets and source before the authorized install without --dry-run. Compare installed content and references.
- [ ] 4. Replay AC1 locally with fixture transports. Record discovery, command outcomes, example artifacts and any unavailable live checks. Run bun run gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
