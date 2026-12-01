---
schema_version: 1
name: Register kk_* CLI and workflow MCP tools via plugins/kk/mcp-tools.yaml and metadata.mcp
status: done
template: feature-impl
created_at: 2026-11-24T05:37:29.878Z
updated_at: "2026-12-01T03:54:34.728Z"

feature_id: B8
ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 3
done_forced: "false"
done_reason: unforced close
---

## 0428. Register kk_* CLI and workflow MCP tools via plugins/kk/mcp-tools.yaml and metadata.mcp

### Background

Expose `knowledge-kit` (`kk`) workflows and direct CLI capabilities as `kk_*` MCP tools through Spur's embedded MCP server (`spur-new` Task `1447` / Feature `B91`), so coding agents and the Spur gateway root `/mcp` can invoke `kk` tools without shelling out or duplicating server infrastructure.

**Cross-repo dependency (resolved 2026-11-27):** `spur-new` Task `1447` is `done` (`fc315c9fc`, merged `fb9ba17d3`; `1445`/`1446` landed earlier). The installed global `spur` 0.4.49 ships the manifest loader and typed `metadata.mcp.params`. 1447's Q&A (`spur-new/docs/tasks5/1447_…md:152`) names this task as the `kk` follow-up ("`kk_store_*`, `kk_wiki_*`, plus `metadata.mcp` on selected workflows").

**Refine corrections (2026-11-23)**

1. Manifest shape (old R1: `inputSchema`, `shell: false`, `output: json`) → the frozen 1447 R1 contract is `schema_version: 1`, `tools[]` with `name` (`^[a-z][a-z0-9_]{0,47}$`, exposed as `kk_<name>`), `description`, all three `annotations` booleans, optional `params` (`{type, description?, enum?, default?, required?}`), fixed `command` argv, per-param `args` fragments (`{value}` = one whole element), `output: json|text`, `timeoutMs`; strict, no `inputSchema`/`shell` keys (they would be rejected as unknown) → R1 rewritten to that contract.
2. Workflow annotations (old R2: `readOnlyHint`/`idempotentHint` per workflow) → 1447 correction 3 / 1421 R2 freeze workflow tools as write + non-idempotent; no override exists → removed; R2 now uses `metadata.mcp.params` (typed allowlist) only.
3. Old R1 surfaces `kk content` and `kk schedule list/status/validate/show` → `kk content` is not a CLI noun (`apps/cli/src/index.ts` registers board/bot/article/news/executor/ledger/lock/music/plugin/schedule/stage/store/wiki); `kk schedule` has only `render` (`apps/cli/src/commands/schedule.ts:302`) → dropped.
4. "read-only and guarded write" CLI tools → every non-read verb in scope mutates the store/vault (`store migrate|ingest|label|select|mark-published|release`, `wiki ingest|synthesize|merge|gc|publish|sync`); `kk plugin check` may launch browsers (`plugin.ts:354` comment) → manifest is read-only only: `plugin status`, `store stats`, `wiki query`, `wiki context`. `wiki lint` dropped: it exits 1 on findings (`commands/wiki.ts:43-47`), and 1447 R3 turns any non-zero exit into a tool error carrying only the stderr tail, so the JSON findings would be lost.
5. Command `bun run apps/cli/src/index.ts …` → kept as checkout source (installed `kk` drifts from the checkout, AGENTS.md "Editing apps/cli"), but spelled `["bun", "apps/cli/src/index.ts", …]`; 1447 R3 runs it with `cwd = ctx.cwd` (the project root).
6. Workflow set (old R2: 6 workflows) → `kk-publish` performs external multi-channel publishing (`live_channels`, `live_confirm`) — exposing it to any MCP client bypasses the operator-authorization rule for publishing; `kk-solo-podcast` (`pause: true` at `:94,:196`) and `kk-article-generate` (`:93,:115,:186`) pause on HITL gates that an MCP `tools/call` cannot answer → all three removed. Kept: `kk-storm-research`, `kk-smart-seo`, `kk-collect`.
7. Tool names → `workflowToolName` (`spur-new packages/app/src/services/mcp-workflow-tools.ts:33-38`) yields `kk_kk_storm_research`, `kk_kk_smart_seo`, `kk_kk_collect` (stutter accepted; renaming workflows is out of scope).
8. Old R3 "`spur workflow validate` exposes `kk_*` tools" → 1447 correction 8: validate filters exposure issues to the workflow file and is not a manifest surface; issues surface via `tools/list` / `catalog().exposureIssues` / Integrations → R3 rewritten.
9. Feature B8 had only a placeholder scenario → ACs are `task-local` (B8 now carries feature-level scenarios as of 2026-11-27; the task stays `task-local`).

**Refine corrections (2026-11-27, against spur-new `main` @ `f5f691c4d`)**

10. **Contract landed unchanged.** The manifest schema is in `spur-new/packages/app/src/services/mcp-manifest-tools.ts:28-77` (strict; `output` default `text`; `timeoutMs` 1000–120000, default 30000), mirrored by `apps/cli/schemas/mcp-tools.schema.json`. The fragment rules are in `:125-176`, and argv is built in `params` declaration order at `:353-425`. The workflow params schema (`mcp-workflow-tools.ts:61-73`) accepts only `type`, `description`, `enum` and `required`; it has **no `default`**. The frozen opt-ins use none of the excluded keys, so they conform. `workflowToolName` is now at `mcp-workflow-tools.ts:54-59`, and the `kk_kk_*` stutter is confirmed. Workflow annotations stay frozen at write + non-idempotent (`docs/design/embedded-mcp-server.md`, "Workflow tools"). Plan step 0's blocking gate is cleared.
11. **Read-only verbs re-probed 2026-11-27 from the checkout.** `plugin status --json` and `store stats --json --days 1` exit 0 with JSON. `wiki query` and `wiki context` exit 1 with an **uncaught `ENOENT` stack trace** (`lstat …/knowledge-kit/content`, from `packages/kk-wiki/src/graph.ts:91` via `buildVaultIndex`) when no vault is configured. AC1 is unaffected because it seeds a vault under `KK_WIKI_ROOT`. On a live serve with no configured vault, though, the two wiki tools return a tool error carrying a stack-trace tail. This is accepted for this task (CLI hygiene is out of scope); AC3 calls `kk_store_stats`. Deferred: a clean "vault not found" error in `kk wiki`, as a separate kk task.
12. **Serve surface.** There is no `spur serve`. The commands are `spur self serve` (project) and `spur self serve --gateway` (root `/mcp`). MCP is off by default (`server.mcp.enabled` / `SPUR_MCP_ENABLED`). It needs `server.mcp.authEnv` (or `allowUnauthenticated`), see `embedded-mcp-server.md` §2, and kk's `.spur/config.yaml` has no `server.mcp` block. The gateway lists manifest and workflow tools from disk but forwards `tools/call` to the project serve (`spur-new/packages/app/src/services/project-gateway.ts:807-835,869-930`). knowledge-kit appears twice in `spur projects list`, but the `spur.robinmin.net` row is non-local and filtered out by `localEntries` (`:550-555`), so there is no `namespace-collision`.
13. **`spur workflow validate` does check exposure for the file it validates** (`spur-new/packages/app/src/services/workflow-inspect-ops.ts:221-226,425-440`), which reports `invalid-params` and the other reasons for that workflow. Plan step 3 is a valid per-file gate. Manifest issues still surface only through `tools/list` and the Integrations MCP tab.
14. **Concurrency refreshed.** The worktree `knowledge-kit-runall-L4-5c3f` no longer exists, and `0426` is `done`. The current tree has unrelated uncommitted video-gen and doc changes (tasks 0449/0451/0452). Do not stage them.
15. **Reference manifest upstream:** `spur-new/plugins/sp/mcp-tools.yaml` (`sp_plugin_smoke`).

### Requirements

- [x] R1. Add `plugins/kk/mcp-tools.yaml` (`schema_version: 1`, strict 1447 R1 contract) declaring exactly four read-only tools, each with `annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true}`, `output: json`, and `command` starting `["bun", "apps/cli/src/index.ts", …, "--json"]`: `plugin_status` (param `kind` enum `ingestion|generator|publish`), `store_stats` (param `days` number), `wiki_query` (param `prompt` string required, `limit` number), `wiki_context` (param `topic` string required, `depth` number).
- [x] R2. Opt `plugins/kk/workflows/{kk-storm-research,kk-smart-seo,kk-collect}.yaml` into MCP with `metadata.mcp.expose: true` plus a typed `metadata.mcp.params` allowlist: storm-research → `topic` (string, required), `maxResults` (number), `fixture` (boolean); smart-seo → `options_file` (string, required); collect → `limit` (number), `last30days_topic` (string), `horizon_hours` (number). Path, executable, plugin-selection and engine vars (`work_dir`, `input_file`, `plugins_path`, `render_script`, `ingestion_plugin`, `generator_plugin`, `stamp`, `__*`) are never declared. No workflow annotations.
- [x] R3. With `spur` ≥ 0.4.49 (contains 1447) and an MCP-enabled `spur self serve` for this checkout, `tools/list` on the knowledge-kit serve and on the gateway root `/mcp` lists the 4 manifest tools and 3 workflow tools with zero `catalog().exposureIssues` (no `no-namespace`, `builtin-collision`, `duplicate`, `invalid-manifest`, `invalid-params`), and `tools/call kk_store_stats` returns parsed JSON.

**Out of scope:** write/mutating `kk` verbs as manifest tools; `kk-publish`, `kk-solo-podcast`, `kk-article-generate`, daily/music/example workflows; renaming workflows to drop the `kk_kk_` stutter; any edit in `spur-new`; a kk-side copy of the manifest JSON Schema; fixing the `kk wiki` missing-vault `ENOENT` (correction 11, separate task).

### Acceptance Criteria

```gherkin
Scenario: AC1 — every manifest tool runs its argv to exit 0 and parseable JSON (req: R1)
  Given `plugins/kk/mcp-tools.yaml` parsed with Bun.YAML and an isolated temp project (empty `.works/kk.db` via `kk store migrate`, a two-page vault under `KK_WIKI_ROOT`, HOME pointed at the temp dir)
  When each tool's argv is built as `command` + its `args` fragments filled with test values (argv[1] resolved to the repo's `apps/cli/src/index.ts`) and spawned with cwd = the temp project
  Then each exits 0, stdout parses as JSON, the four names are exactly `plugin_status, store_stats, wiki_query, wiki_context`, every tool has `readOnlyHint: true` and `output: json`, and no fragment embeds `{value}` inside a larger element
  # apps/cli/tests/mcp-tools-manifest.e2e.test.ts

Scenario: AC2 — exposed workflows declare only safe, existing vars (req: R2)
  Given the three opted-in workflow YAMLs
  When their `metadata.mcp` blocks are read
  Then each has `expose: true`, every `params` key exists in `vars`, no `params` key is in the forbidden set (work_dir, input_file, plugins_path, render_script, ingestion_plugin, generator_plugin, stamp, any `__` var), no `annotations` key is present
  And no other workflow under `plugins/kk/workflows/` declares `metadata.mcp.expose: true`
  # apps/cli/tests/mcp-tools-manifest.e2e.test.ts

Scenario: AC3 — the live Spur MCP surface lists all kk tools cleanly (req: R3)
  Given `spur` ≥ 0.4.49, knowledge-kit registered in `spur projects`, `spur self serve` running for this checkout with `SPUR_MCP_ENABLED=true` and `SPUR_MCP_AUTH_ENV` naming a set token variable, and the gateway (`spur self serve --gateway`) running
  When `tools/list` runs on the project `/mcp` and on the gateway root `/mcp`, and `tools/call kk_store_stats {days: 1}` runs
  Then the 7 names `kk_plugin_status, kk_store_stats, kk_wiki_query, kk_wiki_context, kk_kk_storm_research, kk_kk_smart_seo, kk_kk_collect` are listed, exposure issues are empty, and the call returns `{days, byDay, bySource}`
  # manual E2E; JSON-RPC transcript saved to .spur/run/0428-mcp-e2e.json and cited in Testing
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-24T05:44:50.509Z

- **Q: Which CLI verbs become manifest tools?** Decided: read-only, side-effect-free verbs only (`plugin status`, `store stats`, `wiki query`, `wiki context`). Mutating verbs need a guard story Spur does not provide (no per-tool confirmation); `plugin check` can open browsers; `wiki lint` exits 1 on findings and would surface as an error. Deferred: write tools, when Spur adds a confirmation/approval hook for manifest tools.
- **Q: Which workflows are exposed?** Decided: `kk-storm-research`, `kk-smart-seo`, `kk-collect`. `kk-publish` is excluded (external publishing needs explicit operator authorization); `kk-solo-podcast`/`kk-article-generate` are excluded (HITL pauses unanswerable over MCP). Deferred: HITL workflows, when Spur's MCP surface documents paused-run continuation.
- **Q: `kk` on PATH or checkout source?** Decided: `bun apps/cli/src/index.ts` — the checkout is what the serve's project root is; the installed `kk` is known to drift.
- **Q: Rename workflows to avoid `kk_kk_*`?** Decided: no; workflow names are referenced by schedules, ledgers and the Board.
- **Q: Ship kk work before 1447 lands?** Decided: no. Plan step 0 blocks; the strict upstream schema would refuse a manifest written against a guessed contract. Owner of the unblock: spur-new 1447.

#### Q&A entry — 2026-11-27

- **Q: Is the 1447 precondition met?** Decided: yes. 1447 is `done`, installed `spur` 0.4.49 ships it, and the landed schema matches the frozen Design (correction 10). The earlier "ship before 1447? no" decision is now satisfied.
- **Q: Fix the `kk wiki` missing-vault crash here?** Decided: no. It is CLI hygiene that predates MCP. AC1 seeds a vault, and AC3 exercises `kk_store_stats`. File a separate kk task if the live wiki tools must fail cleanly.

### Design

**WHAT:** two declarative artifacts consumed by Spur 1447 — a strict `plugins/kk/mcp-tools.yaml` and `metadata.mcp` blocks on three workflows — plus one bun:test file. **No new API**: no TS source change in `apps/cli` or `packages`, no new `kk` verb, no `docs/04_DESIGN.md` surface change (MCP names derive from existing verbs/workflows; add one line under the plugin layout in `docs/03_ARCHITECTURE.md` only if it already documents `plugins/kk/` files).

**WHY:** namespace `kk` already resolves from `plugins/kk/plugin.json` (`name: "kk"`); 1447 makes the manifest and params the only registration seam, with the spawn path limited to operator-authored project manifests (1447 ADR-152 amendment).

**Frozen manifest (`plugins/kk/mcp-tools.yaml`):**

```yaml
schema_version: 1
tools:
  - name: plugin_status
    description: List discovered kk plugins grouped by kind with health marks.
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    params:
      kind: { type: string, enum: [ingestion, generator, publish], description: Filter by plugin kind }
    command: [bun, apps/cli/src/index.ts, plugin, status, --json]
    args: { kind: ["--kind", "{value}"] }
    output: json
  - name: store_stats
    description: New-item yield per local day per source channel (read-only).
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    params:
      days: { type: number, description: Trailing window in days }
    command: [bun, apps/cli/src/index.ts, store, stats, --json]
    args: { days: ["--days", "{value}"] }
    output: json
  - name: wiki_query
    description: Rank wiki vault pages against a prompt.
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    params:
      prompt: { type: string, required: true, description: Search prompt }
      limit: { type: number, description: Maximum hits (default 10) }
    command: [bun, apps/cli/src/index.ts, wiki, query, --json]
    args: { prompt: ["{value}"], limit: ["--limit", "{value}"] }
    output: json
  - name: wiki_context
    description: Pack a wiki topic page and its graph neighbours into one Markdown block.
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
    params:
      topic: { type: string, required: true, description: Topic title or slug }
      depth: { type: number, description: Neighbour depth (default 1) }
    command: [bun, apps/cli/src/index.ts, wiki, context, --json]
    args: { topic: ["{value}"], depth: ["--depth", "{value}"] }
    output: json
```

Verified flags: `plugin.ts:329-333`, `store.ts:1670-1675` (default db = kk config `store.db_path`, else `.works/kk.db` under cwd), `commands/wiki.ts:193-205` (vault from `resolveWikiConfig`, `KK_WIKI_ROOT` override at `wiki/config.ts:56`). Positional `{value}` after `--json` is accepted by Commander. Free-form strings that start with `-` are refused upstream (`buildManifestArgv`, `mcp-manifest-tools.ts:353-425`), as are strings longer than 1024 chars; both are acceptable for prompts and topics. No `timeoutMs` is declared, so the 30000 ms default applies. That is enough for these local reads; add it only if a probe shows `wiki_query` near the limit on a large vault. Without a configured vault, the wiki tools fail with a stack-trace tail (correction 11).

**Frozen workflow opt-ins** (append a top-level `metadata:` block; keep existing keys untouched):

```yaml
# kk-storm-research.yaml
metadata:
  mcp:
    expose: true
    params:
      topic: { type: string, required: true, description: Research question (sentence mode) }
      maxResults: { type: number, description: Search results per query (default 8) }
      fixture: { type: boolean, description: Use the stub ingestion (dry run) }
# kk-smart-seo.yaml
metadata:
  mcp:
    expose: true
    params:
      options_file: { type: string, required: true, description: Path to the UTF-8 JSON options file (max 64 KiB) }
# kk-collect.yaml
metadata:
  mcp:
    expose: true
    params:
      limit: { type: number, description: Items per source (default 10) }
      last30days_topic: { type: string, description: last30days source topic }
      horizon_hours: { type: number, description: Lookback window in hours (default 6) }
```

Upstream validates typed arguments against `metadata.mcp.params` and then stringifies them (`true` → `"true"`, `8` → `"8"`), matching the YAML string defaults. Undeclared vars keep their YAML defaults (allowlist, 1447 R4). `kk-collect` is lock-guarded single-flight, so an MCP call racing the 6 h tick fails cleanly rather than double-collecting.

**Test file `apps/cli/tests/mcp-tools-manifest.e2e.test.ts`:** parse with `Bun.YAML.parse`; for AC1 build argv in-test (command + fragments, `{value}` substituted, declaration order — mirror of 1447 R3, ~10 lines, no import from spur), replace argv[1] with the absolute repo path, spawn with `Bun.spawn`, cwd/HOME/`KK_WIKI_ROOT` on a `tmp/test-mcp-tools` scratch dir; seed via `kk store migrate` and two vault Markdown pages. AC2 is a pure YAML assertion over `plugins/kk/workflows/*.yaml`.

**Anti-patterns:** no `inputSchema`/`shell` keys (strict schema rejects them); no `{value}` inside a larger element (`--days={value}`); no `kk` (PATH) in `command`; no workflow `annotations`; no mutating verb in the manifest; do not import Spur internals into tests; do not edit `spur-new`.

**Concurrency (2026-11-27):** single worktree on `main`. Unrelated uncommitted changes exist in video-gen and docs (tasks 0449/0451/0452), and none of them touches `plugins/kk/mcp-tools.yaml` or the three workflow files. Re-check `git status -- plugins/kk` before editing.

### Plan

0. **Precondition (verified 2026-11-27):** spur-new `1447` is `done`, and the installed `spur` 0.4.49 ships the loader. The frozen Design matches the landed schema (correction 10). If the upstream schema changes before you implement, re-check it and re-refine.
1. (R1, R2) Write `apps/cli/tests/mcp-tools-manifest.e2e.test.ts` covering AC1 + AC2, and confirm it fails because the files are absent.
2. (R1) Add `plugins/kk/mcp-tools.yaml` exactly as frozen. Validate it once, ad hoc and uncommitted, against `spur-new/apps/cli/schemas/mcp-tools.schema.json`.
3. (R2) Append the three `metadata.mcp` blocks, then run `spur workflow validate plugins/kk/workflows/<name>.yaml --json` on each. This reports per-file exposure issues, including `invalid-params` (correction 13).
4. Run the new test, then `bun run gate` (format, build, lint, rules, tests). Per-file coverage is unaffected because no TS source is added.
5. (R3) Manual E2E:
   - `SPUR_MCP_ENABLED=true SPUR_MCP_AUTH_ENV=<VAR> spur self serve --no-open` in this checkout, with `<VAR>` exported;
   - `spur self serve --gateway --no-open` (or the installed gateway LaunchAgent);
   - JSON-RPC `tools/list` on the project `/mcp` and the gateway root `/mcp`, then `tools/call kk_store_stats {"days":1}`;
   - save the transcript to `.spur/run/0428-mcp-e2e.json` and cite it in Testing (AC3).
6. If the published plugin bundle must carry the manifest (`scripts/bundle-plugins`), confirm `mcp-tools.yaml` is copied with `plugins/kk/`. Otherwise note it as checkout-only in Solution. The manifest's `command` points at `apps/cli/src/index.ts`, so it only works in a checkout anyway.

### Solution

Declarative only — no `apps/cli` or `packages` source change, no new `kk` verb, no `docs/04_DESIGN.md` surface change (MCP names derive from existing verbs and workflows).

| Path | Change | Why |
| --- | --- | --- |
| `plugins/kk/mcp-tools.yaml:1-47` | **new** — `schema_version: 1` + four read-only tools (`plugin_status`, `store_stats`, `wiki_query`, `wiki_context`), each `command: [bun, apps/cli/src/index.ts, …, --json]`, per-param `args` fragments with a whole `{value}` element, `output: json`, all three `annotations` booleans | The only registration seam Spur 1447 reads. Read-only only: every mutating verb (`store migrate|ingest|label|…`, `wiki ingest|synthesize|…`) would let an MCP client mutate the store/vault with no per-tool confirmation, and `plugin check` can launch browsers. `wiki lint` stays out because it exits 1 on findings, which 1447 R3 would surface as an error carrying only the stderr tail |
| `plugins/kk/workflows/kk-storm-research.yaml:159-168` | appended `metadata.mcp` — `expose: true`, params `topic` (string, required), `maxResults` (number), `fixture` (boolean) | Typed allowlist only; `work_dir`/`input_file`/`plugins_path`/`render_script`/`ingestion_plugin`/`generator_plugin` stay unexposed |
| `plugins/kk/workflows/kk-smart-seo.yaml:255-262` | appended `metadata.mcp` — `expose: true`, param `options_file` (string, required) | Same allowlist rule; the workflow allocates its own `work_dir` |
| `plugins/kk/workflows/kk-collect.yaml:298-307` | appended `metadata.mcp` — `expose: true`, params `limit` (number), `last30days_topic` (string), `horizon_hours` (number) | `stamp`/`plugins_path` stay unexposed; the workflow is lock-guarded single-flight, so a racing MCP call fails cleanly instead of double-collecting |
| `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:1-218` | **new** — AC1 + AC2. Parses the manifest with `Bun.YAML`, mirrors the upstream argv builder (fragments in declaration order, one whole `{value}` element), spawns all four tools against a temp project (`kk store migrate`, two vault pages under `KK_WIKI_ROOT`, `HOME` redirected) and asserts exit 0 + parseable JSON; asserts every exposed workflow's `params` keys exist in its `vars`, none is in the forbidden set, no `annotations` and no `default` key, and that no other workflow opts in | No import from spur: it is a global tool, not a dependency, so the builder is mirrored in ~10 lines and the real spawn is the assertion that cannot be faked |
| `docs/03_ARCHITECTURE.md:751-755` | one paragraph under Repository workflow discovery naming `plugins/kk/mcp-tools.yaml` and `metadata.mcp` as the registration surface | `docs/03_ARCHITECTURE.md` already owns where `plugins/kk/` files live; the seam is worth one paragraph, and `docs/04_DESIGN.md` does not change |

**Residual, recorded not fixed:** `scripts/bundle-plugins.ts` stages the whole `plugins/` tree, so `mcp-tools.yaml` does reach `apps/cli/plugins/`, but `STALE_CHECK_TREES` (`scripts/bundle-plugins.ts:227`) covers only `kk/workflows` and `kk/scripts`, so `--if-stale` will not restage for a manifest-only edit. The manifest's `command` points at `apps/cli/src/index.ts` anyway, so it is a checkout-only surface today; extending the staleness check is out of this task's scope.

**Second residual:** the wiki tools still crash with an uncaught `ENOENT` stack trace when no vault is configured (accepted by this task's Q&A; CLI hygiene is a separate task).

**Residuals resolved (2026-11-30, verify `--fix all` pass).** Both residuals above are now fixed:
- **Missing-vault `ENOENT`.** New `resolveVaultConfig` in `apps/cli/src/wiki/config.ts` turns a missing content directory into a `WikiConfigError`. Every vault-indexing verb now exits 1 with `wiki content directory not found: <path> (set wiki.content in kk.config.json or KK_WIKI_CONTENT)` instead of a stack trace. Covered verbs: `lint`, `link`, `query`, `context`, `publish`, `sync`, `summarize`, `synthesize`, `merge`, `compile` and `gc`. `ingest` keeps the plain resolver because it may run before any page exists. Regression test: `apps/cli/tests/wiki/retrieval.test.ts` (describe `vault-reading verbs without a content directory`).
- **Manifest-only staleness.** `isStagedPluginsStale` in `scripts/bundle-plugins.ts` now byte-compares `kk/mcp-tools.yaml` (`STALE_CHECK_FILES`), so `--if-stale` restages after a manifest-only edit. Regression test: `scripts/bundle-plugins.test.ts` (`reports stale after a manifest-only edit to kk/mcp-tools.yaml`).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — `plugins/kk/mcp-tools.yaml` declares exactly four read-only tools with the frozen 1447 contract | MET | `plugins/kk/mcp-tools.yaml:1-47`; shape asserted at `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:102-133`; every argv spawned to exit 0 + JSON at `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:135-158`; re-run 2026-11-30: `bun test apps/cli/tests/mcp-tools-manifest.e2e.test.ts` → 8 pass / 0 fail |
| R2 — three workflows opt in with a typed `metadata.mcp.params` allowlist, no workflow annotations, no path/plugin/engine var | MET | `plugins/kk/workflows/kk-storm-research.yaml:159-165`, `plugins/kk/workflows/kk-smart-seo.yaml:255-259`, `plugins/kk/workflows/kk-collect.yaml:298-304`; guarded at `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:189-218`; re-run 2026-11-30: `spur workflow validate plugins/kk/workflows/<name>.yaml --json` → `valid: true` for all three |
| R3 — a live MCP-enabled serve and the gateway list the 4 manifest + 3 workflow tools with zero exposure issues, and `tools/call kk_store_stats` returns parsed JSON | MET | `.spur/run/0428-mcp-e2e.json` (recordedAt 2026-11-30T16:44:00Z): project serve `/mcp`, gateway project route and gateway root `/mcp` each list all seven names with `exposureIssues: []`, and the call returns `{"days":1,"byDay":[],"bySource":{}}` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — every manifest tool runs its argv to exit 0 and parseable JSON | MET | test | `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:135-158` (re-run 2026-11-30: 8 pass / 0 fail) |
| AC2 — exposed workflows declare only safe, existing vars | MET | test | `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:189-218` (same run) |
| AC3 — the live Spur MCP surface lists all kk tools cleanly | MET | command | transcript `.spur/run/0428-mcp-e2e.json` (gitignored run plane; there is no copy under `.spur/memory/evidence/`); re-checked 2026-11-30 with a `jq -e` filter over `.surfaces[]` asserting `kk_store_stats` and `kk_kk_collect` are listed, `exposureIssues` is empty and `storeStatsCallStatus == 200` on all three surfaces → `true` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

# Review — 0428

Scope: the five-file change (manifest, three workflow opt-ins, one e2e suite, one architecture paragraph). No TypeScript source changed, so there is no runtime behaviour to trace beyond the declared data.

## Findings

- **P1:** none.
- **P2:** none. The manifest carries only read-only verbs, no `shell`, no `inputSchema`, and no `{value}` embedded inside a larger argv element, so the one trust boundary this task adds (an MCP client reaches `kk` directly) cannot mutate the store/vault.
- **P3-1 — `--if-stale` will not restage for a manifest-only edit.** `scripts/bundle-plugins.ts:227` compares only `kk/workflows` and `kk/scripts`, so `plugins/kk/mcp-tools.yaml` reaches `apps/cli/plugins/` only on a full restage. Harmless today (the manifest's `command` points at `apps/cli/src/index.ts`, a checkout-only surface), recorded in Solution, out of scope.
- **P3-2 — the wiki tools still die with an uncaught `ENOENT` stack-trace tail when no vault is configured.** Accepted by this task's Q&A (CLI hygiene predates MCP); a `tools/call` against a serve with no vault returns that trace as the error text.
- **P3-3 — an eighth `kk_*` tool appears on the live surface (`kk_history_anatomy`).** It is not from this manifest: it is a workflow tool from the shared workflow layer surfaced under the project namespace. AC2's own guard (no other workflow *under `plugins/kk/workflows/`* opts in) is green, so this is a namespace-breadth observation, not a task defect.
- **P4 — the test's `boolean` fragment branch is unreachable with the current manifest.** Kept deliberately: it mirrors the upstream argv contract (boolean params contribute presence fragments, never `{value}`), so the day a boolean tool is declared the suite still proves the shape.

## Traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 — `plugins/kk/mcp-tools.yaml` declares exactly four read-only tools with the frozen 1447 contract | MET | `plugins/kk/mcp-tools.yaml:1-47`; structure asserted at `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:102-133`; every argv spawned to exit 0 + JSON at `:135-158` |
| R2 — three workflows opt in with a typed `metadata.mcp.params` allowlist, no workflow annotations, no path/plugin/engine var | MET | `plugins/kk/workflows/kk-storm-research.yaml:159-168`, `plugins/kk/workflows/kk-smart-seo.yaml:255-262`, `plugins/kk/workflows/kk-collect.yaml:298-307`; guarded at `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:189-218`; per-file `spur workflow validate` reports `valid: true` for all three |
| R3 — a live MCP-enabled serve and the gateway list the 4 manifest + 3 workflow tools with zero exposure issues, and `tools/call kk_store_stats` returns parsed JSON | MET | `.spur/run/0428-mcp-e2e.json` — project serve `/mcp`, gateway project route, and gateway root `/mcp` each return 200 with all seven names, `exposureIssues: []`, and `{"days":1,"byDay":[],"bySource":{}}` from the call |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 — every manifest tool runs its argv to exit 0 and parseable JSON | MET | test | `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:135-158` (8 pass / 0 fail) |
| AC2 — exposed workflows declare only safe, existing vars | MET | test | `apps/cli/tests/mcp-tools-manifest.e2e.test.ts:189-218` |
| AC3 — the live Spur MCP surface lists all kk tools cleanly | MET | command | transcript `.spur/run/0428-mcp-e2e.json`; `jq -e '[.surfaces[] | ((.kkTools \| index("kk_store_stats")) != null) and ((.kkTools \| index("kk_kk_collect")) != null) and ((.exposureIssues \| length) == 0) and (.storeStatsCallStatus == 200)] \| all' .spur/run/0428-mcp-e2e.json` → `true`; live surface is the 2026-07-28 revision (`Mcp-Protocol-Version` header + `server/discover`), re-probed single-claimant because the gateway withholds a shared `kk` namespace while the worktree and main checkout are both registered |

SECUA: no new attack surface in code; the added surface is declarative and read-only. Architecture: the seam stays in Spur (transport, schemas, exposure), kk owns only the manifest and the opt-in blocks, matching ADR-009/ADR-012's plugin-home rule; the one documentation touch names the seam where `plugins/kk/` files already live.

Verdict: PASS

### References

- Upstream contract and loader (spur-new task `1447`, `done`; commit `fc315c9fc`):
  - task: `/Users/robin/xprojects/spur-new/docs/tasks5/1447_downstream-mcp-tool-registration-manifest-mcp-tools-yaml-and.md`
  - manifest schema: `packages/app/src/services/mcp-manifest-tools.ts:28-77`, `apps/cli/schemas/mcp-tools.schema.json`
  - argv builder: `mcp-manifest-tools.ts:353-425`
  - execution: `apps/server/src/modules/mcp/index.ts:273-321`
  - workflow params schema and naming: `packages/app/src/services/mcp-workflow-tools.ts:54-73`
  - validate exposure: `packages/app/src/services/workflow-inspect-ops.ts:221-226`
  - gateway: `packages/app/src/services/project-gateway.ts:550-555,807-835,869-930`
  - surface doc: `docs/design/embedded-mcp-server.md`
  - example manifest: `plugins/sp/mcp-tools.yaml`
- Plugin manifest: `plugins/kk/plugin.json` (`name: "kk"`, the only `plugins/*/plugin.json`)
- CLI verbs: `apps/cli/src/commands/plugin.ts:325-361`, `store.ts:1670-1675`, `wiki.ts:43-47,193-210`, `schedule.ts:299-312`; missing-vault crash at `packages/kk-wiki/src/graph.ts:91`
- Workflows: `plugins/kk/workflows/` (symlinked at `.spur/workflows`)
- Concurrency at refine time (2026-11-27): single worktree on `main`; unrelated uncommitted changes from tasks 0449/0451/0452

### History

- 2026-11-24T05:45:00.326Z backlog → todo (system)
- 2026-12-01T00:44:58.801Z todo → wip (system)
- 2026-12-01T01:14:47.470Z wip → testing (system)
- 2026-12-01T01:14:48.673Z testing → done (system)

