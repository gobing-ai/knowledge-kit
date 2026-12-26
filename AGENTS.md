# AGENTS.md

Entry point for AI coding agents in this repository. `CLAUDE.md` and `GEMINI.md` symlink here.

**Read this first every session.** Lean: harness routing + project facts + where depth lives.
Does **not** restate skill runbooks or the full `spur` / `superskill` verb catalogs.

---

## Project

**knowledge-kit** — a spur-orchestrated **ingest → create → publish** platform, built as a
Bun + TypeScript + Biome CLI monorepo. Product binary: `kk` (package `@gobing-ai/knowledge-kit`, `apps/cli`).
Shared libraries: `@gobing-ai/*` (e.g. `@gobing-ai/kk-core`, `@gobing-ai/publish-harness`). Spur project
name: `knowledge-kit`.

> **The name is historical.** knowledge-kit is not only a knowledge-management tool: content
> creation and multi-channel publishing are first-class, co-equal capabilities, and **ingestion is
> optional** — a pipeline may start from a `Brief` (topic → article) with no ingested documents.
> See `docs/00_ADR.md` → **ADR-007** for the repositioning; renaming was considered and rejected.

**The product model.** Product plugins are directories with a `plugin.json` manifest, discovered
under kind collections (`plugins/ingestions|generations|publishings/<name>/`, ADR-009). Default
runtime discovery is a multi-root union (package-shipped built-ins + user/project/`KK_PLUGIN_PATH`,
ADR-012 — shipped, feature B7). Agent
skills, slash commands, subagents, hooks, and rules live only in `plugins/kk`. Three kinds:

| Kind | Contract |
| ------ | ---------- |
| `ingestion` | `source → Doc[]` (optional in a pipeline) |
| `generator` | `Doc[] \| Brief → Content` |
| `publish` | `Content → Result` |

> **LLM-as-judge is not a plugin kind.** Quality gating is delivered as agent skills + `agent.run`
> (ADR-007 amdt 2026-08-07). See `plugins/kk/skills/content-judge/SKILL.md`.

A **pipeline** is a `spur workflow` whose states shell out to `kk` subcommands. **`kk` owns steps;
`spur workflow` owns orchestration** — never the reverse. The workflow engine executes one node at
a time (`type: parallel` is an inert schema field — see `docs/03_ARCHITECTURE.md`), so fan-in and
fan-out are `kk`'s own subcommands, not engine features (fan-out dispatches its targets concurrently).

This project uses two complementary first-class harness tools:

- **Spur** — `spur` provides deterministic project corpus/ops; the `sp` agent surface
  (`/sp:dev-*` commands + `sp:*` subagents/skills) drives planning, execution, review, and docs
  hygiene.
- **Superskill** — `superskill` installs plugin capabilities across supported coding agents and
  manages the authoring and quality lifecycle for skills, commands, agents, hooks, and main-agent
  configs.

Prefer these entry surfaces over ad-hoc process unless the operator overrides for a one-off.

### Layout

```
apps/
  cli/            # @gobing-ai/knowledge-kit — Commander binary (executor, plugin)
  board/          # @gobing-ai/kk-board — native Spur Board modules (G8, ADR-035)
packages/
  kk-core/        # @gobing-ai/kk-core — Doc/Content/Result contracts + kindContract
  kk-wiki/        # @gobing-ai/kk-wiki — model-free wiki vault mechanics (ADR-048)
  kk-store/       # @gobing-ai/kk-store — SQLite store (items/labels/stories, ADR-030)
  publish-harness/  # @gobing-ai/publish-harness — publish transport abstraction + fake transports
scripts/          # repo build/publish/hook scripts (bundle-plugins, build-board, publish)
tooling/
  typescript/     # shared tsconfig presets
plugins/
  ingestions/     # product ingestion plugins (`kind: ingestion`)
  generations/    # product generator plugins (`kind: generator`)
  publishings/    # product publish plugins (`kind: publish`)
  kk/             # Claude Code plugin: skills, commands, agents, hooks, rules
                  # (capability names omit kk- — superskill install prefixes `kk:`)
docs/design/      # per-kind authoring specs (ingestion, generator, publish, fan-in/fan-out)
.spur/            # Spur config, rules, workflows, templates
```

Command surface: `docs/04_DESIGN.md` §1.
For daily promotional shorts, see `plugins/kk/skills/daily-news-video/SKILL.md` for
`daily-short-cli.ts plan|synth`, the video stages and draft/private channel checks.
Daily art direction lives in `daily-news-cover` and `daily-news-illustrations`. Short editorial
XHS plans carry `requestedCards` and omit filler. See `docs/design/daily-news-visual-skills.md` §2.
For local H3 settings, review decisions, selective resume and rollout checks see
`docs/design/daily-h3-visual-review.md`. Preserve the internal daily recipe when bundling image-gen.

- **Runtime / package manager / test runner:** Bun `1.4.3`. Prefer `bun:*` APIs over `node:*`
  unless Bun lacks the API.
- **Lint + format:** Biome **`2.5.15`** only (`@biomejs/biome` root devDependency +
  `.prototools`). No ESLint, no Prettier. Always use `bun run lint` / `bun run format` so the
  pinned binary is used — not a system `biome` on PATH.
- **Build orchestration:** Bun workspaces (Turborepo available where present).
- **Tool versions:** pinned in `.prototools` via [proto](https://moonrepo.dev/proto). Run
  `proto use` to install. Exception: `spur` and `superskill` are never pinned — always run and record
  "latest" (bare CLI, `@latest` installs); version numbers belong only in point-in-time evidence, not live
  configs.
- **Untrusted config:** `biome`, `cog` and `lefthook` are `[plugins.tools]` entries, so proto ignores
  them until this checkout is trusted. Run `proto trust .prototools` once per clone/worktree; without
  it the lefthook shim exits 1 and the pre-push hook dies with `proto::tool::untrusted_plugin`
  (CI is auto-trusted, so only local machines hit this).
- **Single global install:** keep exactly one `spur` on PATH (the bun-global one) — a second npm-global
  copy shadows it and silently downgrades the engine. `bun run` also puts ancestor `node_modules/.bin`
  dirs on PATH, so a copy in `~/package.json` counts even when `which spur` looks right.
- **Reproducing a CI-only Spur failure:** CI installs the npm release, while the local `spur` may link to
  a source checkout reporting the same version. proto's `bun` shim puts `~/.bun/bin` back at the front of
  PATH, so install the release in a scratch dir, put its `node_modules/.bin` first, and call the real
  binary (`~/.proto/tools/bun/<version>/bun`) with an isolated `HOME`.
- **Git hooks:** Lefthook. **Conventional commits:** cocogitto (`cog`).

Never introduce a new runtime, package manager, linter, or formatter.

---

## Harness-first contract

All product development work goes through the harness by default.

### Harness tool routing

| Need                                                   | Route to                                                                       | Avoid                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ | -------------------------------------------------- |
| Plan a feature (intake → AC → tasks)                   | `/sp:dev-plan`, `/sp:dev-idea`                                                 | Freeform feature files without gates               |
| Drive one task end-to-end                              | `/sp:dev-run <wbs>` or **`sp:super-coder`**                                    | Implement with no task / no pipeline               |
| Batch or parallel task runs                            | `/sp:dev-runall`, `/sp:dev-parallel` → **`sp:super-coder`**                    | Unordered multi-task thrash                        |
| Multi-step corpus CLI (tasks/features/rules/workflows) | **`sp:expert-spur`**                                                           | Raw Write/Edit on corpus files                     |
| Look up `spur` verbs / flags / `--json`                | Skill **`sp:spur-cli`**                                                        | Inventing flags from memory                        |
| Create/edit/list tasks or features                     | **`spur task` / `spur feature`** (`--section --from-file`)                     | Direct-writing task/feature corpus files           |
| Verify requirements / AC                               | `/sp:dev-verify`                                                               | Self-reported “done”                               |
| Review (SECUA + traceability + architecture)           | `/sp:dev-review` or **`sp:super-reviewer`**                                    | Unstructured “LGTM”                                |
| Tests / coverage                                       | `/sp:dev-unit`                                                                 | Untested production paths as done                  |
| Constraint gate / rule authoring                       | **`spur rule`**; `/sp:rule-scan`, `/sp:rule-add`, `/sp:rule-refine`            | Skipping `spur rule run`                           |
| Workflow author / run                                  | **`spur workflow`**; `/sp:workflow-add`, `/sp:workflow-refine`                 | Ad-hoc shell as the lifecycle                      |
| Docs drift / sync / lessons                            | Skill **`sp:doc-evolve`** + `docs/99_PROJECT_CONSTITUTION.md`                  | Patching derived docs over authority               |
| Wrap completed work                                    | `/sp:dev-wrap`, `/sp:dev-wrapall`                                              | Skipping learnings / doc sync                      |
| Session index / memory                                 | Skill **`sp:indexed-context`** + `.spur/context/`                              | Full-tree re-reads every turn                      |
| Install / sync a plugin across coding agents           | **`superskill install <plugin>`**                                              | Hand-copying per-platform adapters                 |
| Capability authoring / quality lifecycle               | **`superskill <noun> --help`** (`agent`, `skill`, `command`, `hook`, `magent`) | Bypassing the noun's validation / evaluation gates |

**Non-negotiable (unless operator overrides):**

1. **CLI-gated corpus writes** — `spur task update` / `spur feature update` (etc.). Never
   direct-write task/feature corpus files.
2. **Gates before done** — `spur task check` / `spur feature check` / `spur rule run`; pipeline
   done needs a real verify **PASS**.
3. **`--json` for machines** — parse CLI with `--json`.
4. **Route, don’t invent** — verbs → `sp:spur-cli`; lifecycle → `/sp:dev-*` / `sp:super-coder`;
   multi-noun corpus → `sp:expert-spur`; review → `sp:super-reviewer`; docs process →
   `sp:doc-evolve`.
5. **Keep tool ownership explicit** — project lifecycle/corpus/gates → Spur; plugin installation
   and capability lifecycle → Superskill.

**Platform fallback:** Platforms without slash commands and/or subagents still use the harness
via `spur` / `superskill` CLIs and skills.

---

## Documentation

**Process SSOT:** `docs/99_PROJECT_CONSTITUTION.md`. Operate with **`sp:doc-evolve`**.

**Conflict rule:** lower number wins on content (`00` decisions, `01` scope, `99` process). Fix
authority first, then derived docs, then this file.

### Doc map

| Doc                               | Owns the question                      | Authority                    | Read / edit when                                |
| --------------------------------- | -------------------------------------- | ---------------------------- | ----------------------------------------------- |
| `docs/00_ADR.md`                  | **WHY** — cross-cutting decisions      | **Authoritative**            | Structural change; dated entry before diverging |
| `docs/01_PRD.md`                  | **WHAT** — vision, users, scope        | **Authoritative on scope**   | New feature/command; scope changes              |
| `docs/02_ROADMAP.md`              | **WHEN** — phases                      | Derived                      | Phase placement / status                        |
| `docs/03_ARCHITECTURE.md`         | **HOW** — boundaries, data flow        | Derived (ADR wins)           | Cross-module / seam / schema                    |
| `docs/04_DESIGN.md`               | **SURFACE** — commands, flags, schemas | Derived                      | Same commit as surface code (T3)                |
| `docs/05_FEATURES.md`             | **STATUS** — feature tree              | Derived                      | Feature status changes (T4)                     |
| `docs/99_PROJECT_CONSTITUTION.md` | **PROCESS**                            | **Authoritative on process** | Before editing numbered docs                    |
| `AGENTS.md` (this file)           | **ENTRY**                              | Derived                      | First every session                             |

**Routing:** decision → `00`; scope → `01`; mechanism → `03`; surface → `04`; phase → `02`;
feature status → `05`.

---

## Code style (enforced by Biome 2.5.15 / `biome.json`)

- 4-space indent, `lineWidth` 120.
- **Single quotes**, semicolons always, trailing commas everywhere.
- `interface` for object shapes, `type` for unions/intersections.
- Imports/exports are auto-sorted by Biome — don't hand-order them.
- `any` is an **error** (`noExplicitAny`). Narrow the type; if unavoidable, justify with
  `// biome-ignore`.
- TS source imports use extensionless relative specifiers.
- Workspace imports: always `@gobing-ai/*`, never deep relative paths into a sibling package.

---

## Build & verification

```bash
bun run gate            # final quality gate: format + build + lint + rules + tests
bun run lint            # biome 2.5.15 check + typecheck  (the gate)
bun run format          # biome check --write
bun run autofix         # format then typecheck
bun run test            # unit tests (dots reporter) + coverage → .coverage/
bun run test:full       # unit tests (detailed console) + coverage
bun run build           # all workspaces with a build script
bun run dev             # workspace dev scripts
bun run spur-check      # lint + pre-check + test (dots) + post-check
bun run spur-check:full # lint + pre-check + test:full (detailed) + post-check
bun run tools:fresh     # warn if installed spur/superskill is behind npm latest or PATH-shadowed
```

CLI binary: `@gobing-ai/knowledge-kit` exposes `bin: { kk: "./dist/index.js", "knowledge-kit":
"./dist/index.js" }`; `prepack` runs the bun build so npm pack sees the bundle (ADR-010 R5).

### Verification gate (all must pass before "done")

1. `bun run lint` clean — Biome 2.5.15 and typecheck.
2. `bun run test` passes; no test skipped, `.skip`'d, or commented out to go green.
3. `bun run build` succeeds across workspaces that declare a `build` script.
4. `git status` shows only intentional changes.

If a check fails, fix the root cause. **Never** bypass with `--no-verify`, `--force`, or new
`biome-ignore` suppressions added solely to silence the gate.

**Worktree batches:** each task's gate is `DEFERRED`, which leaves the integrated full gate owed
(`docs/99_PROJECT_CONSTITUTION.md` §5.1). Run `bun run gate` on the merged tree **before** the batch's
FF-merge; a red result blocks the merge and goes back to the task that owns the failing scope.

**Worktree test environment and portable evidence.** Video-gen and wiki audio tests resolve a
provisioned local video-gen venv (`scripts/tests/video-gen-env.ts`), or a compatible
primary-checkout venv (byte-identical `pyproject.toml` and `uv.lock`) in a linked worktree; the
helper passes `UV_PROJECT_ENVIRONMENT` only to those uv calls, so caller overrides and other uv
projects stay untouched and no manual export is needed. Cite durable evidence in `## Solution` /
`## Testing`: an owner-retained file confirmed present in the tree, or the tracked Testing section;
label a genuinely missing scratch pointer `OWED` / `LOST` instead of citing a `.spur/run/` receipt
or UUID that travels only in a disposable worktree.

**Worktree landing validates every file in the worktree's `.spur/memory/evidence/`.**
`spur workflow persist-out` classifies durable evidence strictly (`<wbs>-verdict.json`,
`*-feature-verification.json`), so WT-2's `*-verdict.json` staging copies of legacy-named evidence
(e.g. `0085-verify-verdict.json`) halt the landing with `unclassified durable evidence`. Those
worktree copies duplicate the invoking tree — delete the byte-identical worktree copies (in
`.spur/memory/evidence/` and `.spur/run/`) before re-running `persist-out`; never touch the
invoking copies.

### Editing `plugins/kk/scripts/` (stage bodies)

`kk stage <name>` resolves its runner from the **installed** package that the `kk` on PATH belongs
to, not from this checkout — product *plugins* resolve the opposite way (the project root shadows the
install). A stage edit is therefore live for `kk executor run` but invisible to `kk stage`, and every
scheduled workflow (the 04:30 `kk news generate` run included) keeps executing the old body. Resolve the
package root from the CLI instead of assuming a location: this machine carries two installs, the live
bun-global one (`~/.bun/install/global/node_modules/@gobing-ai/knowledge-kit`) and a stale
`~/node_modules/@gobing-ai/knowledge-kit`, and on 2026-10-21 two merged daily-run fixes sat inert behind
that staleness while the scheduled run kept replaying the old failure.

```bash
KK_PKG="$(dirname "$(dirname "$(python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$(command -v kk)")")")"
rsync -a plugins/kk/scripts/ "$KK_PKG/plugins/kk/scripts/"
grep -c expectedItemSections "$KK_PKG/plugins/kk/scripts/daily-stages.ts"   # confirm the sync landed
```

Until this repo is released and reinstalled, that copy is the one the cron actually runs.

**The decision layer needs `@gobing-ai/spur` resolvable from the checkout.** `plugins/kk/decisions/*.yaml`
and `.spur/config.yaml` declare `$schema: "@gobing-ai/spur/schemas/…"`, and Bun resolves that from the
catalog's own directory — but Spur is a global tool with no dependency entry here, so a bare
`kk store label` / `spur decision` needs the checkout's `node_modules/@gobing-ai/spur` symlink. Three
consumers, three owners: `bun run …` gets `NODE_PATH` from `scripts/with-spur-env.ts`; scheduler jobs
get it from the `kk schedule render` plist; an operator's own shell gets the symlink, which
`bun run prepare` (`scripts/link-spur.ts`) re-creates after every install because `bun install` prunes
it. Diagnose with `spur --no-logo decision list | grep -c plugins/kk/decisions` (0 = the layer is
invisible, and `kk store label` exits at catalog load while spur's `decide` silently loads zero project
catalogs); repair with `bun scripts/link-spur.ts`. Do not export `NODE_PATH` in a shell rc instead — it
leaks this checkout's global tree into every project on the machine. A linked worktree's
`post-checkout` setup runs `bun install --frozen-lockfile --ignore-scripts` and then explicitly runs
`bun scripts/link-spur.ts` before building the Board. This restores the symlink without invoking
`prepare`; without it, typecheck fails to resolve `@gobing-ai/spur/board` (task 0562).

**The kk news schedule guard is opt-in (ADR-071).** The Spur gateway (`ai.gobing.spur.gateway`, `:3070`)
spawns a project's server lazily on the first request through its prefix, and nothing in the
`kk news generate` schedule makes one — after a gateway replacement the project stays idle and the
04:30 tick silently never runs (2026-12-17). `bun scripts/guard-news-scheduler.ts` is that request:
it probes `/knowledge-kit/api/project` (identity: `path` = this checkout) and `/api/health/ready`
(`status: ok`, `db: connected`) under one 20 s deadline, and exits 1 with the failing stage plus a
`recovery:` line on stderr. Load it as a LaunchAgent so it also runs after login:

```bash
L=~/Library/Logs/kk/news-guard.err.log; mkdir -p "$(dirname "$L")"
sed -e "s|{{LABEL}}|ai.gobing.kk.news-guard|" -e "s|{{BUN}}|$(command -v bun)|" \
    -e "s|{{SCRIPT}}|$PWD/scripts/guard-news-scheduler.ts|" -e "s|{{ROOT}}|$PWD|" -e "s|{{LOG}}|$L|" \
    scripts/launchd/ai.gobing.kk.news-guard.plist.in > ~/Library/LaunchAgents/ai.gobing.kk.news-guard.plist
plutil -lint ~/Library/LaunchAgents/ai.gobing.kk.news-guard.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ai.gobing.kk.news-guard.plist  # install: RunAtLoad + every 60 s
launchctl print gui/$(id -u)/ai.gobing.kk.news-guard | grep 'last exit code'            # 0 = healthy
tail -n 20 ~/Library/Logs/kk/news-guard.err.log                                        # FAILED <stage> … + recovery: line
bun scripts/guard-news-scheduler.ts                                                     # one-command recovery
launchctl bootout gui/$(id -u)/ai.gobing.kk.news-guard && rm ~/Library/LaunchAgents/ai.gobing.kk.news-guard.plist  # remove
```

Spur keeps ownership of every job: the guard only issues HTTP requests — never `spur projects start`
(that would take the project away from the gateway), never a pid or the queue — and missed ticks are
not replayed. `scripts/tests/guard-news-scheduler.test.ts` (fast tier) pins the failure contract;
`scripts/tests/guard-news-scheduler.heavy.test.ts` proves revival against an isolated Spur instance;
`bun scripts/tests/guard-news-scheduler.drill.ts` is the no-replay + launchd drill.

**Check the sync before the next tick, not at it.** `kk news generate`'s launch preflight refuses
(exit 5) when the checkout's `plugins/kk/{workflows,scripts}` differ from the install, because the
executed stage body is the installed one — on 2026-11-16 the 04:30 tick was refused and the day
produced no episode, 4.5 h after commit `5fd38638` changed `daily-stages.ts` with no re-sync.
`bun run tools:fresh` runs the same comparison, names every drifted file and prints the rsync
lines (warn-only; `--strict` exits nonzero, including the unrelated stale-shadow warnings).

**In a worktree, refresh the bundled copy before any launch.** `apps/cli/plugins/` is a gitignored
copy of `plugins/` produced by `bun scripts/bundle-plugins.ts`, and the launch preflight compares the
checkout's `plugins/kk/{workflows,scripts}` against it. A worktree that edits a stage body or a
workflow therefore refuses **every** `kk … generate` with `checkout diverges from installed kk` until
the bundle is regenerated — the symptom reads like a logic bug in the launch path, not staleness
(2026-11-23, feature L4 batch: one wasted gate cycle). Run `bun scripts/bundle-plugins.ts` after
editing either directory, and again after a rebase that touches them.

**Batch-driver scratch must be a direct child of `.spur/run/`, named `<wbs>-…` or `<runId>-…`.**
`spur workflow persist-out` enumerates `.spur/run/`'s direct children for files this batch owns, so a
file like `.spur/run/<runId>/0424-solution.md` is counted as owned (`0424-…`) but never copied — the
`persist-check` before worktree removal then blocks the landing on evidence that cannot travel
(2026-11-23, same batch). Write driver artifacts as `.spur/run/<wbs>-solution.md`,
`.spur/run/0424-review.md`, `.spur/run/<runId>-…` at the top level; only the host work-item receipts
(`.spur/run/<runId>/receipts/<state>.json`) belong in a per-run directory.

### Editing `apps/cli` / `packages` (the `kk` binary itself)

The same staleness applies one layer up: `kk` runs `dist/index.js` from that package, so a CLI or
store change (a new verb, a seam fix) is invisible to every scheduled job until the built bundle is
copied in. `plugins/kk/scripts/` is read as source, but `apps/cli/` is read as **build output**.

```bash
bun run build
cp apps/cli/dist/index.js "$KK_PKG/dist/index.js"   # back it up first if unsure
kk store stats --days 1                              # confirm the new surface answers
```

### Testing

- Tests live in `tests/` next to the code (`<workspace>/tests/*.test.ts`), using `bun:test`.
- Coverage target: **line >= 90% and function >= 90% per file** (`bunfig.toml`'s
  `coverageThreshold`). Measured 2026-10-12: bun enforces it per file, not on the aggregate — a full
  suite reporting 98% overall still exited 1 because two files sat at 88%, and it prints `0 fail`
  either way, so read the exit code, not the pass count alone.
- **`bun test <file>` exits 1 on coverage, not on failures.** One file under-covers the modules it
  loads, so judge a single-file run by its pass/fail counts; `bun run test` exits 0 only when every
  file clears 90%. Still read the coverage row of every file you changed: helpers under `tests/` that are
  not `*.test.ts` count too, and one below 90% fails CI with `0 fail`.
- Names describe behavior under a condition; assertions tie to the requirement.
- For CLI output, assert via `logger` / stdout writers (not log-format coupling).

---

## Architecture decision record (binding)

`docs/00_ADR.md` is authoritative. Read it before non-trivial changes to the workspace graph, CLI
surface, or cross-package boundaries. Contradictions require a new dated ADR entry first.

For plugin packaging, invocation completion, cancellation, and retry changes, read
`docs/03_ARCHITECTURE.md` → **Execution boundary integrity** for required behavior and known gaps.

---

## Spur CLI surface

**Not the verb catalog.** For flags, exit codes, and `--json` shapes → skill **`sp:spur-cli`**.
Lifecycle → `/sp:dev-*` / **`sp:super-coder`**. Multi-noun corpus → **`sp:expert-spur`**.

```bash
spur <noun> <verb> … --json
spur <noun> --help
```

`spur self serve` mounts the KK Board backend for Collect and Media Desk from
`bootstrap.modules[].api`. `bun scripts/build-board.ts` builds the browser assets and
`apps/cli/dist/board/api.js`. The UI uses `/api/modules/<id>/*` on the Board origin and retains
a project gateway prefix. `kk board capture` records run evidence during workflow preparation.

---

## Superskill CLI surface

Spur owns project lifecycle/corpus; Superskill owns plugin install and capability quality.

```bash
superskill install <plugin> --dry-run
superskill <agent|skill|command|hook|magent> --help
```

---

## Conventions & boundaries

### Config vs works split (ADR-042)

- `~/.config/kk/` is **mission-critical only**: `config.yaml`, presets/registries (`image-presets/`,
  `voices/` incl. all voice profile registries), `browser-profiles/`, `backups/`, and
  `<channel>-automation.json` guard state. Nothing disposable or per-run lives here.
- The works root holds only `kk.db*` and `<workflow-name>/<run>` dirs (`<YYYYMMDD>` digits for
  daily-cadence, `<topic-slug>` for topic-cadence, `<run-id>` otherwise, optional `_archive/`,
  `tmp/test-<name>` for test scratch).
  Everything is disposable **except `kk.db`**. Spur artifacts (`.board/`, task archives, incident
  evidence) never go here.
- Compiled `works_dir` default is `<cwd>/.works` — headless/cron callers must pin `works_dir` or
  run from a stable cwd. A `workflows_dir` override silently beats shipped workflow copies — prefer
  the fallback chain and re-diff any override after upgrades.

- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, …); breaking changes in a
  `BREAKING CHANGE:` footer.
- **Merge commits:** the `prepare-commit-msg` hook rewrites git's generated `Merge branch …` subject
  into `chore: merge <sha> into <branch>` (`scripts/merge-commit-subject.ts`), keeping git's own text
  in the body. cog's `commit-msg` hook parses merges as Conventional Commits, so without the rewrite a
  merge-based `git pull` cannot commit, leaves `MERGE_HEAD` behind, and every later pull dies with
  "You have not concluded your merge"; a leftover merge is concluded with plain `git commit` (the hook
  fixes the subject). Human-written messages are never touched.
- Cross-workspace imports use `@gobing-ai/<pkg>` only.
- Never commit secrets or `.env*`. Never edit `.github/workflows/` without approval.
- Surgical changes only — no drive-by refactors or speculative abstractions.
- Surface changes keep `docs/04_DESIGN.md` in the **same commit** (T3).

---

## Indexed context

Project context under `.spur/context/`, tracked in git except `token-ledger.jsonl` (gitignored), via **`sp:indexed-context`**:

1. `anatomy.md` — file one-liners + token estimates
2. `learnings.md` — conventions / decisions
3. `pitfalls.md` — do-not-repeat
4. `buglog.md` — historical bugs
5. `memory.md` — session log
6. `token-ledger.jsonl` — auto; never hand-edit

If `.spur/context/` is absent, continue; do not block.


### CLI noun/verb and named browser bots (A22 — shipped)

A22 / ADR-037/038 shipped canonical `stage run`, top-level `lock acquire|release`, and `bot list|login|logout|open|exec`; the older spellings stay hidden compatible routes. Surface: `docs/04_DESIGN.md` §1.8/§1.12; design: `docs/design/kk-noun-verb-bots.md`. Keep site readiness and special authentication-state handling in channel plugins.
