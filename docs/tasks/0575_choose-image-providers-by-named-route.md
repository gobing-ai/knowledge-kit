---
schema_version: 1
name: Choose image providers by named route
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.186Z
updated_at: "2026-12-29T06:49:57.155Z"
feature_id: B9
priority: P1
tags:
  - image
  - config
estimate_hours: 8

dependencies: ["0574"]
---

## 0575. Choose image providers by named route

### Background

Cover, card, figure and Media Desk images each choose a provider in their own code. The rule that h3-local means model h3 without fallback is written twice outside image-gen.

Implements: R7 — An image route decides provider, model and fallback for its use; R8 — Existing image settings win over routes and the default run is unchanged; R9 — An unknown image route or provider is refused before spending; R10 — The local H3 image provider always runs its own model without fallback.

Current code:
- Settings merge, defaults and the first copy of the H3 rule: `apps/cli/src/commands/content-generate.ts:277`, `apps/cli/src/commands/content-generate.ts:142`, `apps/cli/src/commands/content-generate.ts:312`
- Second copy of the H3 rule: `plugins/kk/scripts/daily-stages.ts:1281`
- H3 time budget and figure variables: `apps/cli/src/commands/content-launch.ts:383`, `apps/cli/src/commands/content-launch.ts:397`
- Figure stage call, which passes no fallback: `plugins/kk/workflows/kk-news-generate.yaml:407`
- Media Desk request, which names no provider: `apps/cli/src/desk/agent.ts:151`
- Provider registry: `plugins/generations/image-gen/src/providers/types.ts:136`

Runs after the voice task because both edit `content-generate.ts` and `daily-stages.ts`; it does not depend on its behavior. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. kk config accepts `image_routes` with `cover`, `card`, `figure` and `desk`, each with a provider and optional model and fallback. Each use sends its route's values.
- [ ] R2. Precedence follows the design §3.2. With no routes set, every request equals the one sent before this change.
- [ ] R3. An unknown route, provider or field, a wrong type, or an unsafe model string exits 2 before launch and names the config key.
- [ ] R4. image-gen itself forces h3-local to model h3 with no fallback for every caller. The CLI uses the same constant for budgets and logs.
- [ ] R5. The H3 launch budget uses the resolved cover, card and figure providers.

### Acceptance Criteria

- [ ] AC1 — An image route decides provider, model and fallback for its use (req: R1; R5)
- [ ] AC2 — Existing image settings win over routes and the default run is unchanged (req: R2)
- [ ] AC3 — An unknown image route or provider is refused before spending (req: R3)
- [ ] AC4 — The local H3 image provider always runs its own model without fallback (req: R4)

Evidence: `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` compares recorded requests with the baseline. A stub script at `H3_IMAGE_MLX_BIN` proves the h3-local case. No paid call is possible.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.2, §3.3 and §4.

- **Chosen:** one resolver in the CLI, because stages and the time budget need the provider before image-gen runs.
- **Rejected:** resolving inside image-gen (the work would happen twice); changing the `ImageProvider` interface.
- **Shared names:** `packages/kk-core/src/image-providers.ts`; image-gen's `PROVIDERS` is typed by it, so a missing row fails typecheck.
- **Invariants:** a provider never receives another provider's model; figure values that reach the workflow shell are validated first; `cover_ref_*` stays outside routes; Media Desk without a route keeps image-gen's own choice.
- **Same commit:** `docs/04_DESIGN.md` §2 for `image_routes` and the changed stage rows.

### Plan

1. Extend `apps/cli/tests/media-provider-registries.e2e.test.ts`: capture cover, card, figure and Media Desk requests from the current code as the baseline.
2. Add failing checks for routes, precedence, bad config and an h3-local request that names another model and a fallback.
3. Add the shared provider names and the pin, and enforce the pin in image-gen.
4. Add the resolver and use it for the daily run, the launch budget and Media Desk.
5. Add the optional figure fallback variable and stage argument, empty by default.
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
