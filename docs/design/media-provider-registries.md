---
kind: design
title: Media provider registries
status: shipped
created_at: 2026-12-28
updated_at: 2026-12-29
related: [B9, B81]
tags: [contract, B9, cli, config]
---

# Media provider registries

## 1. Issue and scope

Shipped for feature B9 (tasks 0574–0576, 2026-12-29). At design time voice engine facts were repeated in the CLI, the Board
and the daily stages. At design time each image caller picked its own provider. Video selected providers with `if` branches
and repeats its provider list. The change moves those facts into one place per modality. It adds no generic
media interface: `ImageProvider`, the separate voice plugins, the workflow fallback nodes and the
omni-voice-gen Python pipeline stay as they are. Generation jobs over MCP are B81
([generation-jobs-over-mcp.md](generation-jobs-over-mcp.md)).

## 2. Context and constraints

- Stage scripts import only builtins and same-directory siblings (`plugins/kk/scripts/kk-workflow-stages.ts:37`),
  so a shared TypeScript package cannot serve them. `topic-boundary.json` is the existing data-file pattern.
- `kk stage` runs the installed scripts unless the CLI entry is the checkout (`apps/cli/src/stage.ts:45`).
  `resolvePackageRoot` prefers the cwd tree instead (`apps/cli/src/package-root.ts:40`).
- The Board bundle runs in the browser and has no `kk-core` dependency today.
- The launch preflight already compares `plugins/kk/scripts` between checkout and install.

## 3. Solution

### 3.1 Voice engines: `plugins/kk/scripts/voice-engines.json`

```json
{
    "floorRate": { "charsPerSecond": 6.0, "evidence": "..." },
    "engines": [
        {
            "name": "omnivoice",
            "aliases": ["ominivoice"],
            "plugin": "omni-voice-gen",
            "rates": {
                "fit": { "charsPerSecond": 5.6, "evidence": "..." },
                "ceiling": { "charsPerSecond": 5.6, "evidence": "..." }
            }
        }
    ]
}
```

Optional per engine: `profiles` (package-relative file), `batch` (`env`, `manifest`, `label`) and `local` (boolean; `false` for hosted `gemini`; a missing value reads as true, B81 0578).

| Engine | Alias | Plugin | Fit | Ceiling |
| --- | --- | --- | --- | --- |
| `voxcpm` | — | `voxcpm-tts` | 5.2 | 5.6 |
| `gemini` | — | `gemini-tts` | 4.95 | 5.4 |
| `omnivoice` | `ominivoice` | `omni-voice-gen` | 5.6 | 5.6 |
| `voicebox` | — | `voice-gen` | 5.6 | 5.6 |
| `vibe-voice` | `vibevoice` | `vibe-voice-tts` | 5.2 | 5.6 |

The values are today's, moved unchanged. The evidence comments in `daily-stages.ts` move into `evidence`.
A value changes only with measurements from finished episodes.

- One reader, `plugins/kk/scripts/voice-engines.ts`, takes the file path as an argument. **Stages** pass the sibling file.
- **CLI verbs** read `dirname(resolveStagesScript())`, so the CLI validates against the file its stage will use.
- **Board and Media Desk** use `resolvePackageRoot`, as Media Desk presets already do, because
  `process.argv[1]` is Spur there.
- Profile files have two shapes: a name map, and a `profiles` array with a `name` per entry. Media Desk reads both.
- Every reader accepts names and aliases. The CLI passes the canonical name to the stage. Recorded runs that
  hold an alias stay readable.
- After landing, sync the scripts before the CLI bundle: an older stage refuses the canonical name `omnivoice`.
- `VoiceboxClient` becomes `VoiceProvider`. This is a rename inside private workspaces, with no behavior change.

### 3.2 Image routes: `image_routes` in kk config

```yaml
image_routes:
  cover:  { provider: minimax, model: image-01 }
  card:   { provider: minimax, model: image-01, fallback: true }
  figure: { provider: minimax }
  desk:   { provider: openai, fallback: [google] }
```

`provider` is required. An omitted `model` means the provider's default. `fallback` is `true` or a list of
providers, and omitting it means no fallback.

Routes resolve in the CLI config resolver, not inside image-gen as the brainstorm proposed. The stages and the
H3 time budget need the resolved provider before image-gen runs, so resolving it there would do the work twice.

Precedence per use:

1. A provider named in the request.
2. `cover_*` or `xhs_*` keys. If the provider key is set, the route is ignored for that use, so a provider never
   gets another provider's model. A key counts as set when it is present in the config block, even if empty. If only the model or fallback key is set, it replaces that field of the route.
3. The route.
4. Today's default: `minimax`/`image-01` for cover, cards and figures; for Media Desk, image-gen's own choice.

An explicit figure route wins. Without one, an `h3-local` cover still carries over to figures, as today. The
figure stage gains an optional fallback argument, passed by a new workflow variable that defaults to empty.
`cover_ref_*` stays outside routes. `daily-cover-mock.ts` keeps its explicit `--provider`.

### 3.3 Provider names and the H3 rule

`packages/kk-core/src/image-providers.ts` exports the 14 image provider names, plus the fixed model of a pinned
provider (`h3-local` → `h3`). image-gen's `PROVIDERS` is typed by those names, so a missing row fails typecheck.
The CLI validates routes against the same names without importing the plugin.

image-gen enforces the pin on the provider it resolves, from the request or the environment: it replaces the
model and drops the fallback, whoever calls it. The CLI resolver
applies the same constant so budgets and logs are right. The stage keeps `h3` only as the identity in its artwork
receipts, because it cannot import `kk-core`; an end-to-end check compares the two.

### 3.4 Video provider table

`packages/kk-core/src/video-providers.ts` exports the ordered name list without importing Zod, and
`VideoRenderProviderSchema` is built from it. The package exposes the file as a subpath. The Board adds `kk-core`
as a workspace dev dependency and imports that subpath, which adds no third-party dependency.

video-gen holds the behavior table, typed as a record over the names:

| Provider | Modes | GPU default | Timeout | Drive token | On failure |
| --- | --- | --- | --- | --- | --- |
| `local-ken-burns` | editorial | none | — | — | error |
| `wan21-i2v` | editorial | A100, refuses T4 | 600 s | optional | Ken-Burns if allowed |
| `comfyui-minimax-h3` | editorial | A100, refuses T4 | 1,800 s | required, with cache folder | Ken-Burns if allowed |
| `musetalk` | avatar, hybrid-pip | T4 | 600 s | none | error (ADR-060) |
| `echomimic-v2` | avatar | A100, refuses T4 | 900 s | none | error (ADR-060) |

One editorial path replaces the two near-identical branches. `GPU_PROVIDERS`, `EDITORIAL_PROVIDERS` and
`AVATAR_PROVIDERS` derive from the table.

## 4. Contract and compatibility

- With no `image_routes`, image requests are the same as before the change.
- An unknown route name, provider, field or wrong type exits 2 and names the key, for example
  `image_routes.cover.provider`. This happens before launch, so nothing is spent.
- A figure provider or model reaches a shell command in the workflow. The provider must be a known name and the
  model must match `^[A-Za-z0-9][A-Za-z0-9._:/-]*$`; otherwise the launch exits 2.
- A missing or malformed `voice-engines.json` exits non-zero with the path and the problem. Duplicate names or
  aliases count as malformed.
- The H3 launch budget uses the resolved cover, card and figure providers.
- Existing CLI flags, config keys and recorded runs stay valid.
- Same-commit documentation: `04_DESIGN.md` §2 for `image_routes`, and the stage and video rows it changes.

**Delivery.** Three separate changes: voice, image, video. They land in that order because they share
one test file and two source files. None depends on another's behavior, so each product change reverts alone. After
each one lands, sync the installed scripts and CLI bundle before the next 04:30 run.

**Acceptance proof.** `apps/cli/tests/media-provider-registries.e2e.test.ts` starts the real CLI entry in a
temporary HOME, config and works root. Stub plugins record each request; `H3_IMAGE_MLX_BIN` points to a stub
script; Colab uses a fake executable. No network or paid call is possible because the environment has no provider
keys. Expected results:

- requests captured before the change equal those after it when no route is set;
- every engine and alias reaches its plugin, and a registry copy with one added engine is accepted everywhere;
- bad routes exit 2 with no recorded request.

A browser check opens the real Board and compares its video provider options with the shared list. The result is
kept as `.spur/memory/evidence/B9-feature-verification.json`.

## 5. Tradeoffs and open questions

- **JSON rather than a TypeScript module for voice:** the stages cannot import packages. The cost is runtime
  validation instead of type checking.
- **Three registries rather than one:** the modalities share too little. Rejected: a generic `MediaProvider`.
- **Routes in the CLI:** a direct `kk executor run image-gen` call ignores routes and must name its provider.
- **Rates:** the fit and ceiling rates for `voxcpm` differ. That is recorded, not corrected, because later
  episodes measured between the two.
- **No ADR:** the registries follow existing patterns and can be reversed one at a time.
