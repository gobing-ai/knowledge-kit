---
schema_version: 1
name: Per-domain learned site context loader, validator, and kk bot context CLI
status: todo
template: feature-impl
created_at: 2026-11-30T16:07:39.494Z
updated_at: "2026-11-30T16:07:39.576Z"
feature_id: A26
priority: P2
tags:
  - kk-bot
  - publish-harness
  - site-context
estimate_hours: 5

---

## 0469. Per-domain learned site context loader, validator, and kk bot context CLI

### Background

Feature A26 scenarios R1.1, R2.1, and R3.1. Absorbs `ego-lite`'s per-domain learning manifest and path-contained `notes/*.md` lookup (`vendors/ego-lite/package/ego-browser/src/learning/`) into `@gobing-ai/publish-harness/bot-site-context` and exposes a browser-free `kk bot context <bot-or-url> [--json]` verb.

### Requirements

- [ ] R1.1. Implement `SiteContextManifest` (`schemaVersion: 1`), `validateSiteContext()`, and `loadSiteContext()` in `packages/publish-harness/src/bot-site-context.ts` (exported as `@gobing-ai/publish-harness/bot-site-context`) with exact + `*.subdomain` matching and strict 2-segment `notes/*.md` path containment (no symlinks, no `..`, 64 KiB per-note cap).
- [ ] R2.1. Resolve ADR-042 roots (`~/.config/kk/site-context/` + optional project-local `<cwd>/.kk/site-context/` overlay) with deterministic project-over-user precedence and empty success when roots are absent; never read from `.works/`.
- [ ] R3.1. Register browser-free `kk bot context <bot-or-url> [--json]` in `apps/cli/src/commands/bot.ts` (resolving saved bot `defaultUrl`, direct http(s) URL, or bare hostname without importing Playwright) and update `docs/04_DESIGN.md` §1.12 in the same commit.

### Acceptance Criteria

- [ ] AC1 — R1.1: Load and validate per-domain site context with strict path containment
- [ ] AC2 — R2.1: Resolve ADR-042 config root with deterministic project-local overlay precedence
- [ ] AC3 — R3.1: Query learned site context browser-free via kk bot context

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: browser-free `packages/publish-harness/src/bot-site-context.ts` using `bot-fs.ts` `lstat`/`realpath` containment and `@gobing-ai/ts-runtime` `FileSystem`; `apps/cli/src/commands/bot.ts` imports `./bot` (`readBotSavedMetadata`) and `@gobing-ai/publish-harness/bot-site-context` lazily without touching `./browser` or Playwright. Rejected alternative: executing dynamic JS site tools (`runNodeSiteTool` in `ego-lite`) — read-only declarative notes and recipe metadata avoid arbitrary code execution. Invariants: missing roots succeed empty; symlink/traversal paths fail validation; `kk bot context` never launches a browser.

### Plan

1. Add `./bot-site-context` subpath export to `packages/publish-harness/package.json`.
2. Implement `packages/publish-harness/src/bot-site-context.ts` (manifest parser, containment validator, domain matcher, multi-root loader).
3. Register `kk bot context <bot-or-url> [--json]` in `apps/cli/src/commands/bot.ts` and update `docs/04_DESIGN.md` §1.12.
4. Add unit tests in `packages/publish-harness/tests/bot-site-context.test.ts` and `apps/cli/tests/bot-adapter.test.ts` covering exact/wildcard matching, symlink/traversal rejection, overlay precedence, and browser-free CLI invocation.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
