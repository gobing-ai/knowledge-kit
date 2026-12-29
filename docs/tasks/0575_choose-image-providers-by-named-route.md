---
schema_version: 1
name: Choose image providers by named route
status: todo
template: feature-impl
created_at: 2026-12-29T06:49:40.186Z
updated_at: "2026-12-29T07:06:01.684Z"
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
- Provider registry: `plugins/generations/image-gen/src/providers/types.ts:145`

**Refine corrections (2026-12-28)**
- "`cover_*` and `xhs_*` keys win when set" → the settings resolver merges defaults first, so a merged value cannot show whether the operator set it → precedence must read the raw `workflows.kk-news-generate` block.
- "An h3-local cover carries over to figures" → correct, and it is the only case: any other configured `cover_provider` does not reach figures, which use the workflow default `minimax`/`image-01` → kept and stated.
- "Add an optional figure fallback" → figure receipts compare the serialized settings, so an always-present field would invalidate existing receipts and pay for the figures again → the field is added only when non-empty.
- "image-gen forces h3-local" → the provider can also come from `IMAGE_GEN_PROVIDER`, not only the request → the pin applies to the resolved primary provider.
- "Routes replace the stage's H3 rule" → direct stage calls and resumed workflows bypass the CLI resolver → `dailyImageRoute` stays for its receipt identity and log line; image-gen is the authority.

Runs after the voice task because both edit `content-generate.ts` and `daily-stages.ts` and share one test file; it does not depend on its behavior. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. kk config accepts top-level `image_routes` with `cover`, `card`, `figure` and `desk`, each with a required provider and optional model and fallback. Each use sends its route's values.
- [ ] R2. Precedence follows the design §3.2 and uses the keys present in the raw config block. With no routes set, every request equals the one sent before this change, and existing figure receipts are still reused.
- [ ] R3. An unknown route, provider or field, a wrong type, or an unsafe model string exits 2 before launch and names the config key.
- [ ] R4. image-gen itself forces h3-local to model h3 with no fallback for every caller, whether the request or the environment chose it. The CLI uses the same constant for budgets and logs.
- [ ] R5. The H3 launch budget uses the resolved cover, card and figure providers.

Out of scope: the `ImageProvider` interface and adapters; `cover_ref_*`; `daily-cover-mock.ts` and the image-gen development scripts, which name a provider explicitly; a provider picker in Media Desk.

### Acceptance Criteria

- [ ] AC1 — An image route decides provider, model and fallback for its use (req: R1; R5)
- [ ] AC2 — Existing image settings win over routes and the default run is unchanged (req: R2)
- [ ] AC3 — An unknown image route or provider is refused before spending (req: R3)
- [ ] AC4 — The local H3 image provider always runs its own model without fallback (req: R4)

Evidence: `bun test apps/cli/tests/media-provider-registries.e2e.test.ts` compares recorded requests with the baseline. A stub script at `H3_IMAGE_MLX_BIN` proves the h3-local case. No paid call is possible.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:06:00.595Z

- **Closed: does an empty string count as set?** Yes. A key present in the block is set, so `xhs_fallback: ""` still means no fallback.
- **Closed: should a configured `cover_provider` other than h3-local start reaching figures?** No. That would change today's requests; use a `figure` route.
- **Closed: what if `cards` uses a route without `fallback`?** No fallback. The default `xhs_fallback: "true"` applies only when neither a route nor an `xhs_*` key is set.
- **Closed: should a bad `desk` route stop the daily run?** Yes. The whole `image_routes` block is validated at once, so an error is found before spending.

### Design

Follow [docs/design/media-provider-registries.md](../design/media-provider-registries.md) §3.2, §3.3 and §4.

**What and why**
- **Chosen:** one resolver in the CLI, because stages and the time budget need the provider before image-gen runs.
- **Rejected:** resolving inside image-gen (the work would happen twice); changing the `ImageProvider` interface.

**Frozen names**
- `packages/kk-core/src/image-providers.ts`: `IMAGE_PROVIDER_NAMES` (the 14 names in the registry's order, `as const`), `ImageProviderName`, `PINNED_IMAGE_MODELS = { 'h3-local': 'h3' }`. Exported from the package index. image-gen's `PROVIDERS` becomes `Readonly<Record<ImageProviderName, ProviderRegistration>>`; lookups by an arbitrary string go through a guarded helper.
- `apps/cli/src/image-routes.ts`: `parseImageRoutes(config)` validates the block; `resolveImageRoute(use, config)` returns `{ provider, model, fallback }`, or `undefined` for `desk` when nothing is set. `fallback` uses today's string form: `''`, `'true'` or a comma-separated list.
- Config type: `image_routes?: unknown` on `ContentConfigDocument` (`apps/cli/src/commands/content.ts:67`).

**Algorithm for cover and card**
1. If the raw block has the provider key, ignore the route and use the block merged over today's defaults.
2. Otherwise start from the route, or from today's defaults when there is no route. A route without a model gives an empty model, which means the provider's default.
3. Replace model or fallback with the raw block's value when that key is present.
4. Apply `PINNED_IMAGE_MODELS`: set the model and clear the fallback.

`resolveNewsSettings` writes the result into its existing `cover_*` and `xhs_*` fields, so the stage arguments do not change. The rule that moves `cover_ref_*` to h3 with an h3-local cover stays.

**Figure**
- A figure route wins. Otherwise an h3-local cover carries over. Otherwise the workflow defaults apply and the launch sets no variable, as today.
- The launch passes a route through the existing variables `cover_provider` and `cover_model`, which only the figure node reads (`kk-news-generate.yaml:407`), plus a new `figure_fallback` variable that defaults to `""`.
- `figure_fallback` is the seventh stage argument, after the preset path. The stage adds `fallback` to its request and receipt settings only when it is non-empty.
- These values reach a shell command. Validate the provider against the names, every fallback name too, and the model against `^[A-Za-z0-9][A-Za-z0-9._:/-]*$` before launch.

**Media Desk:** `ImageGenOptions` gains `route?: { provider, model, fallback }`. The default runner at `agent.ts:209` resolves it from kk config when an image is requested, so a config edit needs no Board restart. Without a route, the request has no provider field, as today.

**image-gen pin:** apply it in `index.ts` right after the primary provider is resolved and before the fallback order is built, keyed on `primary.name`. The dry run then reports the same model and order.

**Budget:** `content-launch.ts:383` counts figures when the resolved figure provider is h3-local, and covers and cards from their resolved providers.

**Anti-patterns:** deciding "set" from merged settings; adding an empty `fallback` to requests or receipts; importing image-gen into the CLI to get names; passing config text to the workflow shell without validation; adding route logic to stages.

**Handoff:** 0576 extends the same test file. 0577 relies on `resolveImageRoute` and `IMAGE_PROVIDER_NAMES`.

**Same commit:** `docs/04_DESIGN.md` §2 for `image_routes` and the changed stage rows, and an example in `plugins/kk/config.example.yaml`.

### Plan

1. Extend `apps/cli/tests/media-provider-registries.e2e.test.ts` (R2). Capture cover, card, figure and Media Desk requests from the current code as the baseline, including one existing figure receipt.
2. Add failing checks: each route reaches its request (R1); the precedence cases, including an empty-string key and a model-only key (R2); bad config with no recorded request (R3); an h3-local request that names another model and a fallback, and h3-local chosen through `IMAGE_GEN_PROVIDER` (R4); a budget refusal caused only by a figure route (R5).
3. Add the shared provider names and the pin, type `PROVIDERS` with them, and enforce the pin in image-gen (R4).
4. Add `image-routes.ts` and use it in `resolveNewsSettings`, the launch budget and Media Desk (R1, R2, R3, R5).
5. Add the `figure_fallback` variable and stage argument, empty by default (R1, R2).
6. Update `docs/04_DESIGN.md` and `plugins/kk/config.example.yaml`.
7. In a worktree, run `bun scripts/bundle-plugins.ts` after editing the workflow or scripts. Run `bun test apps/cli/tests/media-provider-registries.e2e.test.ts`, then `bun run gate`. After landing, sync the installed workflows, scripts and image-gen plugin and then the CLI bundle, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B9

### History
