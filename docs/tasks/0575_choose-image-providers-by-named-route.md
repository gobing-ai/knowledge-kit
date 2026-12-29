---
schema_version: 1
name: Choose image providers by named route
status: done
template: feature-impl
created_at: 2026-12-29T06:49:40.186Z
updated_at: "2026-12-29T17:26:59.454Z"
feature_id: B9
priority: P1
tags:
  - image
  - config
estimate_hours: 8

dependencies: ["0574"]
done_forced: "false"
done_reason: unforced close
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

- [x] R1. kk config accepts top-level `image_routes` with `cover`, `card`, `figure` and `desk`, each with a required provider and optional model and fallback. Each use sends its route's values.
- [x] R2. Precedence follows the design §3.2 and uses the keys present in the raw config block. With no routes set, every request equals the one sent before this change, and existing figure receipts are still reused.
- [x] R3. An unknown route, provider or field, a wrong type, or an unsafe model string exits 2 before launch and names the config key.
- [x] R4. image-gen itself forces h3-local to model h3 with no fallback for every caller, whether the request or the environment chose it. The CLI uses the same constant for budgets and logs.
- [x] R5. The H3 launch budget uses the resolved cover, card and figure providers.

Out of scope: the `ImageProvider` interface and adapters; `cover_ref_*`; `daily-cover-mock.ts` and the image-gen development scripts, which name a provider explicitly; a provider picker in Media Desk.

### Acceptance Criteria

- [x] AC1 — An image route decides provider, model and fallback for its use (req: R1; R5)
- [x] AC2 — Existing image settings win over routes and the default run is unchanged (req: R2)
- [x] AC3 — An unknown image route or provider is refused before spending (req: R3)
- [x] AC4 — The local H3 image provider always runs its own model without fallback (req: R4)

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

| Changed file | Lines | What / why |
| --- | --- | --- |
| `packages/kk-core/src/image-providers.ts` | 1-41 | New shared provider surface: `IMAGE_PROVIDER_NAMES` (14 names, registry order), `ImageProviderName`, `PINNED_IMAGE_MODELS = { 'h3-local': 'h3' }` (R4); exported from `packages/kk-core/src/index.ts` |
| `apps/cli/src/image-routes.ts` | 1-210 | New resolver: `parseImageRoutes(config)` validates the whole block at once (unknown route/provider/field, wrong type, unsafe model → `ImageRoutesConfigError` naming the key, exit 2 at CLI callers); `resolveImageRoute(use, config)` implements §3.2 precedence (raw `cover_*`/`xhs_*` key wins over route by presence, model/fallback field replacement, figure route / h3-local cover carry-over / defaults, desk `undefined` when unset) and applies the pinned-model rule (R1, R2, R3, R4) |
| `apps/cli/src/commands/content.ts` | 64-72 | `ContentConfigDocument` gains `image_routes?: unknown` |
| `apps/cli/src/commands/content-generate.ts` | 280-340 | `resolveNewsSettings` writes the resolved cover/card route values into `cover_*`/`xhs_*` (stage arguments unchanged), keeps the `cover_ref_*` h3 rule; a bad block exits 2 naming the key (R1, R2, R3) |
| `apps/cli/src/commands/content-launch.ts` | 38-44, 376-412 | Launch resolves the figure route (route wins, h3-local cover carries over, else defaults), counts figures in the H3 budget only when the resolved figure provider is `h3-local`, and passes provider/model/`figure_fallback` into the workflow vars (R1, R5) |
| `plugins/kk/workflows/kk-news-generate.yaml` | 57-62, 405-410 | New `figure_fallback: ""` var; `news-inline-illustrations` gets it as the seventh stage argument (R1, R2) |
| `plugins/kk/scripts/daily-stages.ts` | 3985-4060 | `dailyInlineIllustrations` accepts the seventh `fallback` argument and adds `fallback` to the request and receipt `settings` only when non-empty (existing receipts still match, R2) |
| `plugins/generations/image-gen/src/providers/types.ts` | 8-15, 136-150, 296-330 | `PROVIDERS` typed `Readonly<Record<ImageProviderName, ProviderRegistration>>`; guarded `imageProvider(name)` lookup for arbitrary strings (R4) |
| `plugins/generations/image-gen/src/index.ts` | 3-30, 198-250, 370-460 | After the primary provider resolves, a pinned provider's model is forced (`h3`) and the fallback cleared before the order is built, so the dry run and every caller share it (R4) |
| `apps/cli/src/desk/agent.ts` | 1-15, 108-190 | `ImageGenOptions.route`; the default runner resolves `image_routes.desk` from the kk config per image request and adds provider/model/fallback to the `imageGen` envelope only when set (R1, R2, R3) |
| `plugins/kk/config.example.yaml`, `docs/04_DESIGN.md` | same commit | `image_routes` example and §2 config row; inline-figure row states the figure route, seventh argument, budget and image-gen pin (same-commit docs) |
| `apps/cli/tests/media-provider-registries.e2e.test.ts`, `apps/cli/tests/image-routes.test.ts`, `packages/kk-core/tests/image-providers.test.ts`, `apps/cli/tests/kk-workflow-stages.test.ts` | tests | Route resolution/precedence/exit-2 tests, image-gen h3-local pin tests (request model forced, fallback candidates never consulted), figure budget refusal, seventh-argument request/receipt test, shared name list test (R1–R5) |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| R4 | MET | bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts (PASS) |
| R5 | MET | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/action-plane-edit.test.ts tests/board/action-plane.test.ts tests/board/actions-article.test.ts tests/board/actions.test.ts tests/board/capture.test.ts tests/board/manifest.test.ts tests/commands/board.test.ts tests/commands/content-edit-article.test.ts tests/commands/content-edit-unit.test.ts tests/commands/content-edit.test.ts tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/commands/content-publish.test.ts tests/commands/content.test.ts tests/content-generate.e2e.test.ts tests/content-launch.e2e.test.ts tests/content-nouns.e2e.test.ts tests/content-publish.e2e.test.ts tests/content-status-bundle-0435.test.ts tests/content-status-progress.test.ts tests/content-types.test.ts tests/desk/agent.test.ts tests/desk/presets.test.ts tests/image-routes.test.ts tests/kk-news-generate.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/media-provider-registries.e2e.test.ts (PASS) |
| AC4 | MET | command | bun scripts/test-changed.ts packages/kk-core tests/image-providers.test.ts tests/index.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | gate:test:apps/cli, gate:test:plugins/generations/image-gen — routes drive cover/card/figure/desk values (media-provider-registries.e2e.test.ts, image-routes.test.ts) |
| R2 | MET | gate:test:apps/cli — raw cover_*/xhs_* key wins by presence; route model/fallback field replacement; figure receipts without fallback reused |
| R3 | MET | gate:test:apps/cli — unknown route/provider/field, wrong type and unsafe model exit 2 naming the key before launch |
| R4 | MET | gate:test:plugins/generations/image-gen, gate:test:packages/kk-core — image-gen forces h3-local model h3 and drops fallback for request/env-selected provider; IMAGE_PROVIDER_NAMES/PINNED_IMAGE_MODELS shared |
| R5 | MET | gate:test:apps/cli — H3 launch budget refuses with the figure route (1276s) and not without it |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | gate:test:apps/cli, gate:test:plugins/generations/image-gen |
| AC2 | MET | command | gate:test:apps/cli |
| AC3 | MET | command | gate:test:apps/cli |
| AC4 | MET | command | gate:test:plugins/generations/image-gen, gate:test:packages/kk-core |

Checks: none.

Verdict: PASS

### References

- Feature: B9

### History

- 2026-12-29T17:26:23.962Z todo → wip (system)
- 2026-12-29T17:26:58.656Z wip → testing (system)
- 2026-12-29T17:26:59.449Z testing → done (system)

