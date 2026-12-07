---
schema_version: 1
name: Add six extensible output types including image with Markdown templates and CLI parity
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.013Z
updated_at: "2026-12-07T20:54:43.993Z"
feature_id: G865
priority: P1
tags:
  - desk
  - output-types
  - image
  - cli
estimate_hours: 6

dependencies: ["0510", "0512"]
---

## 0513. Add six extensible output types including image with Markdown templates and CLI parity

### Background

Implements R5 (Six extensible output types (including image) with Markdown templates, image production, and CLI parity). Media Desk needs built-in support for `article`, `image` (cover image, illustration, social card, free-form visual), `storyboard`, `song`, `podcast`, and `video`, along with per-type Markdown templates, `image-gen` production for `image` items, and CLI parity (`--type`, `--template`, `--url`, `--ref`, `--item <id|slug>`, `sync`, `delete`).

Rubric: E3 D2 L2 C1 R1 = 9 -> decompose (multi-format template registry + image production + CLI parity).

### Requirements

- [ ] R1. Create `apps/cli/src/desk/templates.ts` defining the 6 extensible built-in `output_type` definitions (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) and structured `desk-idea/v1` Markdown templates (with `image` supporting `cover`, `illustration`, `cards`, and `free` jobs).
- [ ] R2. Extend `apps/cli/src/desk/schemas.ts` and `apps/cli/src/board/desk.ts` (`ops`, `/capture-url`, `/produce`) to validate `output_type`, `template_id`, `refs[]`, and `image` preset/job parameters, routing `image`-type `/produce` calls through `kk executor run image-gen` using `~/.config/kk/image-presets/{formats,styles}/*.yaml`.
- [ ] R3. Upgrade `apps/cli/src/commands/desk.ts` with `capture --type --template --url --ref`, `--item <id|slug>` resolution across item verbs, `kk desk sync`, `kk desk delete`, and `list --status --type`.

### Acceptance Criteria

- [ ] AC1 — Six extensible output types (including image) with Markdown templates, image production, and CLI parity

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Centralize `OUTPUT_TYPES` and template rendering in `apps/cli/src/desk/templates.ts` (allowing custom template overrides later), add a dedicated `produceImageItem()` path over `image-gen` beside `produceArticle()` and `produceStoryboard()`, and share `--item <id|slug>` resolution across all CLI verbs.
Rejected: Branching separate API routes per `output_type` (duplicates auth/undo/sync logic across 6 endpoints).
Invariants: Every `output_type` persists identically in `desk-idea/v1` Markdown frontmatter and `desk_items`.

### Plan

1. Create `apps/cli/src/desk/templates.ts` with the 6 built-in `output_type` schemas and Markdown templates.
2. Update `apps/cli/src/desk/schemas.ts`, `produce.ts`, and `board/desk.ts` to handle `output_type`, `refs[]`, and `image` production via `image-gen`.
3. Extend `apps/cli/src/commands/desk.ts` with `--type`, `--template`, `--url`, `--ref`, `--item <id|slug>`, `sync`, and `delete`, plus comprehensive CLI & handler tests.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
