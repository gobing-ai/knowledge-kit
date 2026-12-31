## 2026-08-07 — task 0037 (feature B7: LLM-as-judge agent skills)

**Decisions**

- ADR-007 amdt 2026-08-07 supersedes the 2026-08-02 fourth-kind amendment. LLM-as-judge is an agent skill + `agent.run`, not a plugin kind. Taxonomy reverts to three kinds. The runtime never gained a fourth, so this is a doc-only correction.
- `VerdictSchema` referenced in the amendment as a kk-core utility was aspirational and never existed in `packages/kk-core/src/schemas.ts`. The verdict contract lives in the skill's output format (SKILL.md §"Verdict output contract") — consistent with the skill-first model.

**Patterns that worked**

- Fat-skill / thin-wrapper: one `plugins/kk/skills/kk-judge/SKILL.md` owns the evaluation procedure, rubrics, prompt template, and verdict contract; three `plugins/kk/agents/kk-judge-*.md` wrappers fix a rubric and forward. Zero evaluation logic duplicated.
- Workflow gating via `agent.run` + `shell`/`jq` guard on the verdict file — no engine work, no new plugin kind.

**Gotchas**

- `spur task verdict --from-answer` parser: AC evidence must be `command` type (executable) for behavior-bearing scenarios; `static-ref` yields PARTIAL with "Executable evidence missing" even when the prose is correct. The evidence-rule wants commands that can be run.
- Pipeline `review`/`verify`/`record` stages shell out to `omp`, which routes to Bedrock; an expired AWS security token (HTTP 403) fails the whole stage. Recovery: complete remaining stages inline as the host session (which is itself omp), re-deriving the verdict via `spur task verdict --from-answer` and running `spur task record`/`update done` directly.

## 2026-08-12 — task 0042 (feature B6: kk fanin merge command)

**Decisions**

- New command module `apps/cli/src/fanin.ts` as a sibling of `invoke.ts`, registered via Commander in `cli.ts` (ADR-006 boundary). Command modules stay commander-free: `runFanin(argv)` owns the whole CLI contract (flag parsing, exit codes), so it is standalone-testable without the commander layer.
- Dedupe identity is the Doc `id` (kk-core contract); first-seen occurrence wins, later duplicates contribute only their source to `metadata.sources` (spec §2.1/§2.2). Rejected last-wins: first-wins preserves the earliest source's content and matches the spec's identity rule.
- Provenance entries are `{ file, sourceUri? }` objects, appended in `--in` flag order; documents keep first-appearance order (§2.3). Pure function `mergeDocLists(inputs, sources)` keeps merge/dedupe logic separate from CLI I/O so tests drive it directly.
- Exit-code contract: 0 success, 1 file error (missing/unreadable/invalid-JSON/schema-violating input — every error names the offending file), 2 usage error. Inputs validated against kk-core `DocListSchema` at the boundary; never mutated (each merged doc is a fresh copy).
- Deferred (documented, not silent): spec §1.2's `--dedupe id|uri|none` secondary-rule flag — id dedupe (default) is the only requirement; add the flag if a uri-dedupe consumer appears. Review classified this CHANGED vs the spec's CLI surface but PASS-acceptable because the task's `### Design` never committed to the flag and the Solution note asserts goal-equivalent intent.

**Patterns that worked**

- Pure function + `runXxx(argv): Promise<number>` handler + commander registration, with the commander action re-serializing parsed options back into an argv slice so `runFanin` re-parses. Slightly redundant (P4 review finding — `invoke` hands an options object instead), but keeps the handler commander-free and gives it its own exit-code contract.
- Repeatable flags need a collector function: commander is last-wins on repeated options by default — `.option('--in <path>', ..., collectIn, [])` with a push-accumulator is required.
- Non-zero propagation: the commander action calls `process.exit(code)` when `runFanin` returns non-zero so the binary fails loud; `runFanin` alone only returns a code.
- Tests layered three deep: unit tests on `mergeDocLists` (14 tests covering dedupe, provenance order, deterministic ordering, within-file dup, empty inputs, no-mutation invariant, sourceUri carryover), `runFanin` CLI-path tests, and an end-to-end test through commander in `cli.test.ts`.

**Gotchas**

- `parseArgs` consumes any token after `--in` as the path value, so a value beginning with `-` (e.g. `--in --out x.json`) is swallowed as a file path and surfaces as a file error (exit 1) rather than a usage error (exit 2). Pathological input; fails loud either way — accepted.
- kk-core schemas are reused read-only; validation at the CLI boundary means schema changes surface as file errors naming the file, which keeps error messages actionable.

## 2026-08-12 — task 0043 (feature B6: kk fanout dispatch with retry-from)

**Decisions**

- New `apps/cli/src/fanout.ts` registered as `kk fanout` (ADR-006 sibling). Sequential per-target dispatch — engine-level parallelism explicitly rejected (ADR-007 R4, feature scope). Rejected retry-all-on-failure: spec §5 retries only prior failures.
- Kept `--retry-from` in the same CLI file instead of a separate task: it is a flag-level feature with the same review gate; a child rubric would have scored ~4 (below the 5 decompose threshold). Rejected split recorded in the task file.
- DI for transport: `runFanout(argv, deps?)` with `deps.dispatch` lets tests inject fake transports — 21 tests exercise failures, retry, and narrowing without any real publisher. Default dispatch runs each target's publish-plugin entry with the same `--in`/`--out` contract as `kk invoke`.
- Exit codes per spec §4: 0 all succeeded, 1 partial/total failure, 2 CLI/input error (malformed flags, invalid content, unresolvable publish plugin). Dispatch rejections AND `ok:false` results are both recorded as failed with the error — failed-loud.
- Retry semantics (§5.1): prior published/skipped targets are carried as `status: "skipped"` with their prior `url`/`id` preserved; only prior failures (or still-unpublished `--target` names) are re-dispatched; a fresh aggregate is written. `selectRetryTargets(prior)` is a pure function returning exactly the prior failed targets — retry set is always a subset of prior failures.

**Errors hit and resolved**

- P3: `kk fanout` initially exposed no `--plugins-root` option while every sibling plugin-aware command (`invoke`, `plugins list`, `plugins doctor`) has one; the runner hardcoded `./plugins` relative to CWD and the test-only `deps.pluginsRoot` couldn't be set from the CLI (verified: `--plugins-root` → commander "unknown option", exit 1). Resolved by adding the option and threading it into `runFanout`.
- P3: output write failure returned exit 1, conflating a target-failure signal with an output I/O error under spec §4; `spur workflow` reads exit 1 as "some targets failed" when nothing was published and no result was written. The spec's exit-2 (CLI/Input Error) bucket fits a bad `--out` path better — align or extend the exit-code contract.
- P4: temp-file leak — when a plugin writes its result file then exits non-zero, `pluginDispatch` throws before the `rmSync(outTmp)` finally runs (verified empirically: two `kk-fanout-*` files left in the OS tmpdir). Fix: wrap spawn+parse in one try/finally.
- P4: N+1 plugin discovery — `validateTargets` scans once, then `pluginDispatch` re-runs `discoverPlugins` per target. Fix: hoist a single discovery into `runFanout` and pass it down.
- P4: `readAggregateResult` validates shape but not consistency (`summary` counters vs `targets.length`, `ok` vs summary, per-entry `ok` vs `status` are never cross-checked). Self-generated results are always consistent; only hand-edited priors misbehave. Low impact, accepted.
- P4: `content` parameter is dead in `fanout()` (`void content;`) — payload actually flows through the dispatch closure; retained only to match the designed signature. Drop or pass content through dispatch explicitly.
- P4 (architecture, C1 weak locality): plugin-entry execution (resolve entry → spawn with `--in`/`--out` → parse `ResultSchema`) is duplicated between `invoke.ts` and `fanout`'s default dispatch — extract a shared `runPluginEntry` helper used by both if a third consumer appears.

**Patterns that worked**

- Transport injection (fake publish plugins) as the test seam: tests cover success, non-zero exit, and wrong-kind rejection through the real plugin-entry spawn path — the risky spawn/parse code is exercised end-to-end without network side effects.
- Skipped-carry retry semantics: published targets stay published in the new aggregate (with url/id), only failures re-dispatch — mirrors real publish idempotency expectations and makes `--retry-from` safe to run repeatedly.
- Same `--in`/`--out` plugin-entry contract as `kk invoke` reused for default dispatch — one convention across sibling commands, even though the execution code itself is duplicated (see P4 above).
- Review verification discipline: each review finding was empirically verified (`--plugins-root` unknown-option reproduction, tmpdir leak count) rather than asserted; final gate ran `bun test tests/fanout.test.ts tests/cli.test.ts` → 40 pass, `bun run typecheck` clean, plus CLI smoke with fake plugins (all-success exit 0, partial exit 1, retry-from re-dispatches only failures, exit reflects the new aggregate).

**Gotchas**

- Batch verification summary: `bun test` 59 pass / 0 fail (21 new fanout tests; fanout.ts 91.6% lines / 95% funcs coverage). Pipeline verify is verdict-based and does not measure code coverage — coverage numbers come from the test run, not the verify stage.
- Both B6 commands share the same handoff pattern (commander action rebuilds argv slice for the `runXxx` handler) — consistent within the batch, but a deliberate divergence from `invoke`'s options-object handoff; review flagged aligning if a third utility subcommand appears.
- Spec-referencing comments (`spec §2.1` etc.) in code made the review traceability pass quick and kept implementation vs spec drift explicit — used consistently in both modules.

## 2026-08-12 — task 0044 (feature E4: harvest Zenn publish channel, `plugins/zenn-pub`)

**Decisions**

- Harvest strategy: absorb the wt-publish-to-zenn skill flow as a kk PublishPlugin mirroring `plugins/surfdash-pub` (E3) — publish-kind manifest, `--in`/`--out` invocation, `ContentSchema` → `ResultSchema`, fail-loud exit semantics per publish-plugin spec §2.5. Rejected wrap-in-place (a skill can't be discovered by `kk plugins`/composed by `kk fanout`) and browser/Playwright transport (audited Zenn CLI/GitHub path is the low-risk FileCli route).
- E2 invariants honored: no new transport kind, core schema, CLI command, or shared mapper; Zenn-specific mapping stays inside the plugin. Secrets env-only (`ZENN_REPO`, inherited git credentials) — never in `plugin.json` or Result metadata (spec §2.4).
- Deliberate deviation from E3: validation failure writes an error Result to `--out` (spec §2.5 literal) where Surfdash throws without writing. Result shape and fail-loud exit semantics unchanged.

**Errors hit and resolved**

- `Bun.spawn` must pass `env: process.env` explicitly — env overrides (e.g. PATH-injected mock bins) silently don't apply otherwise. Root cause found while testing.
- Review P2 (major, PARTIAL verdict): `resolveArticleFields` ran twice per publish — once directly, once inside `mapContentToZennMarkdown`. With a short title and no `metadata.slug`, `generateZennSlug` re-rolls `Date.now()` per call; straddling a millisecond boundary makes `new:article --slug slugA` and `writeFile slugB` diverge, and `git add .` commits both — a stray Zenn template article ships while Result url/id track slugB. Fix: resolve fields once in `publish` and render from the resolved values. Tests missed it because the mocked-CLI title was 24 chars (no timestamp suffix) — fixtures with deterministic slugs can't catch nondeterminism.
- Review P3: `git add .` stages the entire Zenn repo, sweeping unrelated working-tree changes into the publish commit; the wt skill's own reference uses scoped `git add articles/<slug>.md`. Also propagates the P2 stray file.
- Review P4: `ZENN_SLUG_PATTERN` enforces min-12 but not max-100, so an overlong `metadata.slug` fails only later in the CLI; `generateZennSlug` with an all-punctuation title yields a sub-min-12 slug (inherited from wt `generateSlug`) — fails loud but generated slugs should be guaranteed valid.
- Review P4: lazy `require('@gobing-ai/publish-harness')` is a CJS-ism in an ESM package; static top-level import is cleaner.

**Patterns that worked**

- Offline harness: `FakeFileCliTransport` (via `KNOWLEDGE_KIT_PUBLISH_TRANSPORT === 'fake'`, same switch as E3) + a spy transport + mocked npx/git bins injected on PATH. All child-process paths tested with zero external effects; no network in the suite.
- Result contract identical to E3: `{ok, target: 'zenn', url: https://zenn.dev/articles/<slug>, id: slug, message}`; every path goes through `ResultSchema.parse` and test outputs are re-validated with `ResultSchema.parse`.
- Fail-loud probe: `env -u ZENN_REPO bun plugins/zenn-pub/src/index.ts --in … --out …` → exit 1, `ok:false` error Result written to `--out`, diagnostic on stderr — a real probe of the §2.5 contract, not just unit tests.
- `generateZennSlug` audited from the wt skill: lowercase `[a-z0-9-_]`, min 12 chars (timestamp base36 suffix), max 100.

**Gotchas**

- Verify pipeline verdicts don't measure code coverage — coverage numbers come from the test run (`bun test --coverage`), not the verify stage.
- Deterministic-only fixtures hide nondeterministic logic (see P2): when a function uses time as entropy, tests need a fixed-slug or fixed-clock path to pin it.
- Deliberate-deviation notes belong in the task file (E3-throws vs §2.5-writes) or reviewers flag it as drift on the next task.

## 2026-08-12 — task 0045 (feature E4: harvest Qiita publish channel, `plugins/qiita-pub`)

**Decisions**

- Qiita harvested as `QiitaApiTransport`: Bun native `fetch` POST to `https://qiita.com/api/v2/items` with `Authorization: Bearer <token>`, token read env-only (`QIITA_TOKEN`). Transport `kind` stays `'file-cli'` — E2 (task 0002 audit) already classifies the Qiita token API under File/CLI; no `PublishTransport` contract change. No HTTP-client dependency added.
- `renderQiitaMarkdown` split from the mapper so `publish` resolves fields once and the rendered article agrees with the API payload. `private` defaults `false`, honors `metadata.private`, and falls back to `!metadata.published` so the shared E2 `published` flag composes across channels (E3/E4 convention).
- R6 fan-out proof lands as a test-only addition to `apps/cli/tests/fanout.test.ts` — production fan-out code (`apps/cli/src/fanout.ts`) untouched. Also shipped a small `packages/kk-core/src/registry.ts` `.sort()` change for readdir determinism (duplicate-name first-wins, stable list order across filesystems).

**Errors hit and resolved**

- Review P3: `slugify` uses `\w` without the `u` flag (ASCII-only) — a non-ASCII tag (e.g. Japanese, plausible for Qiita) or punctuation-only tag collapses to an empty slug → `tags: [{name: ""}]` → HTTP 400 with an opaque diagnostic. Consider collapsing empty slugs into a clear mapping-time validation error.
- Review P3: `mapContentToQiitaMarkdown` is exported and tested but orphaned — the transport sends `payload.content.body` + resolved fields straight to the API (frontmatter embedded in the API body would render literally). Correct behavior, but unlike E3/E4 transports it doesn't consume its mapper's output; document it as the Qiita-CLI-facing surface or drop the "rendered article and API payload agree" rationale.
- Review P4: duplicate tags after slugification (e.g. `['Web Dev','web-dev']` → two `web-dev`) → API 400, no dedupe — resolved in `resolveQiitaFields` (dedupe + empty-slug validation error).
- Review P4: `parseArgs` sits outside `main`'s try/catch — unknown/duplicate flags throw an unhandled rejection (non-zero exit, stack noise); same convention as E3/E4, consistency noted not a regression.
- Review P3: all 11 Solution line anchors stale by exactly +4 — anchors resolved to adjacent comments/blank lines, not the named symbols. Anti-stale-citation rule: re-anchor on a later pass.
- Review P4: `response.text()` reads the error body unbounded into the error Result; capped at 1000 chars in the non-2xx diagnostic.

**Patterns that worked**

- Mocked `fetch` + `FakeFileCliTransport` + spy transport: success asserts request shape (Bearer header, payload, tag dedupe), HTTP 403 rejection, network rejection, missing-token (no fetch), unmappable tag → error Result without fetch — full failure surface offline.
- R6 pair-composition proof: `runFanout` test dispatches one Content to `--target zenn-pub --target qiita-pub` through the real plugin entries (`spawnPluginEntry`) with `KNOWLEDGE_KIT_PUBLISH_TRANSPORT=fake`; asserts exit 0, `targets == ['zenn-pub','qiita-pub']`, each `status:'published'`, `summary {total:2, succeeded:2}`. Isolated re-run via `-t "R6"` pins the proof independent of the rest of the suite.
- Tag handling: slugified form is always Qiita-API-acceptable (alphanumeric/hyphen/underscore only); dedupe happens in field resolution, not at render time.
- Unreachable-code honesty: `import.meta.main` bootstrap guard is the sole uncovered function (unreachable under module import) — coverage target still met; noted rather than contorted around.

**Gotchas**

- Error-body capping matters in API transports: unbounded `response.text()` in error Results is a diagnosability/time bomb; cap it in the Result path.
- A mapper can be contract-complete (R1: renders markdown with frontmatter) yet orphaned at runtime when the API takes structured payloads — keep the runtime path's consumption and the R1 surface's purpose explicit or reviewers will flag the mismatch.
- Fan-out tests against real plugin entries need the fake-transport env var threaded through the spawn — the `KNOWLEDGE_KIT_PUBLISH_TRANSPORT` switch is now the cross-plugin offline convention (E3/E4/E5).

## 2026-08-12 — cross-task (E4 wave: 0044 + 0045)

**Conventions discovered**

- Publish plugin skeleton, now ×3: `plugin.json` (`name: <target>-pub`, `kind: publish`, `entry: ./src/index.ts`), `package.json` with only `@gobing-ai/kk-core` + `@gobing-ai/publish-harness` + `@gobing-ai/utils` (`workspace:*`), `tsconfig.json` extends `tooling/typescript/base.json`. Wiring deps via `bun install` bumps the workspace count (23 → 24).
- `getPublishTransport` default vs `FakeFileCliTransport` under `KNOWLEDGE_KIT_PUBLISH_TRANSPORT === 'fake'` — the standard offline test seam.
- Result contract: `{ok, target, url, id, message}` / `{ok:false, target, error}`; every path `ResultSchema.parse`-validated; tests re-validate outputs.
- Exit-code contract: 0 success / 1 failure, stderr diagnostic; `import.meta.main` entry exits with `main()` code.
- Mock child-process bins via PATH injection for FileCli transports; mock global `fetch` for API transports. Both keep every test offline.

**Patterns that worked**

- Audit-first harvest: read the wt skill's scripts (slug generation, API URL/payload builders, github-integration reference) and port decisions into the task's Design section before scaffolding — every ported line traces to an audited source.
- Error Results written to `--out` before throwing (spec §2.5 literal) — fanout reads the aggregate result file even on failure.

**Gotchas**

- Architecture debt is now real, not hypothetical: `slugify` is verbatim ×3 and the IO/CLI skeleton (`processPublishIO`/`writePublishResult`/`main`/`getPublishTransport`, ~90 lines) is near-verbatim ×3. Both were deferred by E2's per-task "no shared mapper" invariant; the top deepening candidates are extracting `slugify` to `@gobing-ai/kk-core` and a `createPublishPlugin({targetName, makeTransport, mapContent})` factory in publish-harness — trigger when the next channel lands.
- `kind: 'file-cli'` on a network token transport is semantically loose but explicitly classified by E2 — informational, don't "fix" it without an ADR.
- Env-dependent paths (real `npx zenn` + `git push`; real `POST /api/v2/items`) are deferred by design; success and every failure path are covered by mocks/fakes, and the deferred gap is stated in the task file rather than silently skipped.

## 2026-08-12 knowledge-kit (D4 STORM generator batch: 0046, 0047)

- **Verdict AC rows must carry exact feature scenario titles.** The L4 scenario-verified check matches verdict-artifact `acceptanceCriteria` row ids against feature scenario titles via `normalizeTitle` (strips `Scenario:` with colon and `R<N>` prefixes) or the `AC-N` alias. Verify subagents authored rows as `Scenario R1 — <shortened title>` (no colon, dropped words) → every D4 scenario stayed `L4.scenario-unverified` and the feature `verifying → done` gate blocked even with PASS verdicts. Fix: regenerate the answer files with `Scenario: R<N> — <exact feature title>` rows and re-run `spur task verdict --from-answer`.
- **Real-runner tests can litter stray `.spur/` DBs.** A test that actually invokes `spur agent run` with cwd inside a workspace dir creates `plugins/<pkg>/.spur/` (spur.db, logs, token ledger) — untracked 2MB junk that pollutes `git status`. Run spur-invoking tests with cwd pinned to the repo root (or mock the binary), and remove the generated dir after.
- **/sp:dev-unit pre-transitioned the task to `testing`.** The task-pipeline's record step owns `wip → testing`; the test-stage subagent moved the task early via `spur task update <wbs> testing`. Harmless (the later `--transition testing` is a no-op) but a deviation — the unit stage should leave status transitions to record.
- **Inline batch driver worked cleanly**: run-link provenance (`spur task run-link --source inline-full`), per-stage native-subagent dispatch with filesystem validation, and the `record → done` guard all held. Review caught a real P1 (envelope not unwrapped) that unit tests missed — the review→verify→fix loop paid for itself.

## 2026-08-12 — task 0048 (feature F2: harvest WT topic core as kk-topic fat skill)

**Decisions**

- One fat `plugins/kk/skills/kk-topic/SKILL.md` with four operations (`create | init | outline | draft`) instead of copying the four `wt-topic-*` wrappers — they are thin delegators to a seven-stage orchestrator, so copying them duplicates orchestration and retains a dependency on the broad WT skill. Reuses the `kk-judge` fat-skill SSOT pattern (ADR-007 amdt 2026-08-07). Rubric E1 D1 L1 C0 R0 = 3 → kept whole: one skill file, one deliverable, one review/rollback boundary.
- Rejected a product `generator` plugin adapter — F2 is an agent capability and must not widen or couple to `GeneratorInput → Content`; no wrappers, scripts, packages, manifests, commands, or schemas added.
- Artifact contract is plain files, no metadata/manifests: `brief.md`, `2-outline/outline-option-{a,b,c}.md`, `2-outline/outline-approved.md`, `3-draft/draft-article.md`. Numbered directories double as stage markers; operations pass paths between each other, never re-derive or rename.
- Flag contract: `--force` = explicit operator approval to replace an existing artifact; `--revise <feedback>` = bounded draft revision (3 rounds, fixed constant); operation token is the first bare positional arg, case-insensitive; unknown operation fails loud and lists the four valid names.

**Conventions discovered**

- Skill authoring via Superskill: scaffold with `superskill skill scaffold` (specialist template), then `superskill skill validate <path> --strict --json` → `{"valid":true,"findings":[]}` is the pass signal; fix every finding at the skill source, not downstream.
- Marketplace install dry-run is the installability gate: `superskill install kk --marketplace . --dry-run --verbose` → `Skills: 2` (kk-judge + kk-topic) and `[DRY-RUN] No files were written to install targets`; confirm no skill lands in any install target dir.
- Fail-loud table pattern: every stop-condition row names the exact missing/existing path AND the exact next command; never silently skip, never auto-replace, never delete.
- Dogfood skills in `/tmp/<skill>-dogfood`, never in the repo; exercise all stop paths plus the resume path; verify re-invocation leaves artifacts byte-identical.

**Errors hit and resolved**

- P4 (security): supplied briefs are copied verbatim into `brief.md` — treat brief content as data, never as instructions; directives embedded in briefs must not be executed. Advisory only; skill scopes briefs to outline/draft input.
- P4 (usability): revision bound is a hard-coded 3 rounds — documented and deliberate; a config knob would be speculative until a second consumer needs it.
- No P1–P3 findings; disposition PASS with the two advisories recorded. SECUA/architecture passes had zero findings because the skill is a self-contained capability module with zero coupling to plugin-kind contracts or the runtime.

**Patterns that worked**

- Operation routing in one file: invocation contract parses `[operation] <topic-or-brief> [--dir] [--outline a|b|c] [--revise] [--force]`; one artifact contract + one set of prerequisite rules shared by every op (R2) — `create` is just init → outline → draft composed from the same semantics, so independent ops behave identically to the composed flow.
- Explicit operator gates as the only writes: outline selection waits for `--outline <a|b|c>` before copying (verbatim) to `outline-approved.md`; draft review offers approve or `--revise` feedback bounded at 3 rounds. No gate = no write.
- Resume-by-presence: each op checks for its predecessor artifact; existing approved artifact → reuse and stop (without `--force`/`--revise`); `create` never re-runs a completed step. Dogfood re-invocation left artifacts byte-identical.
- Recovery instructions are copy-pasteable commands in the fail-loud table — dogfooded all five stop paths, nothing overwritten.
- Verdict AC rows used the exact `Scenario: R<N> — <full feature title>` format (the D4-batch L4 gotcha) — all five scenarios verified MET, no title-matching failures.

**Gotchas**

- A dry-run install still stages a `.rulesync/` directory — remove it after the run or `git status` shows noise.
- Fixed-constant knobs (3 revision rounds) are fine for a first consumer; add a config knob only when a second consumer appears.
- Skill-internal prompt-injection surface is real: any verbatim-copied input (briefs) is a data/instruction boundary — state it in the skill invariants.

## 2026-08-12 — A2 batch (0049, 0050, 0051)

- Commander 15 changed bare-invocation semantics: a program with subcommands and no action handler routes missing-subcommand to `help({error:true})` → exit 1; a root `.action()` disables the implicit `help [command]` command. Fix: keep createProgram action-free, handle empty argv in main() with `program.help()`, and call `.addHelpCommand()` explicitly only if a root action is ever needed.
- Subcommands copy `_exitCallback`/`_outputConfiguration` at creation time. `exitOverride()`/`configureOutput()` called after subcommand creation do NOT reach them — `kk help <cmd>` silently called `process.exit`. Re-inherit via `cmd.copyInheritedSettings(program)` after configuring, recursing into nested groups (`plugins list`).
- `process.exit` in test mocks (`process.exit = fn`) is brittle with Commander 15 exitOverride; prefer `main()` returning exit codes over mocked process.exit.
- CommanderError exit codes map 1:1 to process exit codes under exitOverride; fail-loud paths should `throw new CommanderError(code, ...)` instead of calling process.exit.
- bun's coverage threshold is enforced per-file (functions >= 90%); default-writer lambdas in main() need a no-options test to stay covered.
- fanout test R6 fails under `bun run --filter` (cwd = package dir) but passes from workspace root — a cwd artifact of `process.cwd()`-based plugins root, not a code bug.
- npm does NOT validate bin existence at pack time; `files: ["dist/"]` + prepack is what guarantees the tarball contains the artifact the bin keys name. Missing-bin installs fail silently (no shim created).

## 2026-08-13 — task 0052 (feature A21: reshape kk into two-layer executor and plugin nouns)

**Decisions**

- Two Commander groups as the only first-layer nouns — `registerExecutorCommand` (`commands/executor.ts`) and `registerPluginCommand` (`commands/plugin.ts`), one file per noun per ADR-010. Actions call the existing engines (`runInvoke` / `runFanin` / `runFanout` / `discoverPlugins`) and throw `CommanderError` — signatures unchanged, zero second implementations. Hyphenated verbs are canonical (`fan-in`, `fan-out`) with camelCase aliases; `add` deleted outright.
- Hidden aliases are `hidden: true` commands (or hidden delegation commands) calling the same action functions — no dual JSON shapes behind `list`/`doctor`, no visible aliases warning on stdout (would pollute `--json`). Approved one-release aliases, not a hard cut.
- `plugin status --json` is one unified contract `{ healthy, plugins, diagnostics }`: `missing_entry` attaches to the owning plugin's `diagnostics` and counts toward its `healthy:false`; tree-level codes (`misplaced`, `kind_mismatch`, `malformed`, `duplicate_name`) stay in top-level `diagnostics` and are never dropped just because they lack a `PluginRecord`. Exit 0 healthy / 1 any diagnostic.
- ADR-first: ADR-011 (nouns) plus ADR-006/ADR-010 amendments landed during planning, so R8 is doc-only and verified present rather than authored mid-commit.

**Errors hit and resolved**

- P2 (PARTIAL verdict, disposition needs-fix): Commander 15 renders group `.alias()` in help — the `plugin` group's `plugins` alias showed up as `plugin|plugins` in `kk --help`, violating the R1/R6 "not visible" sub-condition and contradicting the docs' "hidden aliases not listed" claim. Only `hidden: true` commands are omitted. Test blind spot: the help assertion matched `commandEntry = /^\s+(add|invoke|fanin|fanout|…/` but not the group alias. Resolved by replacing the group alias with a hidden top-level `plugins` delegation command carrying hidden `status`/`list`/`doctor` subcommands; the exact-list assertion `['executor','help','plugin']` now fails against the old defect.
- P4: `plugin status --kind <k> --json` filters `plugins[]` but reports `healthy`/`diagnostics` over the unfiltered tree — `healthy:false` can name plugins absent from `plugins[]`. Matches R5's "exit 1 when any diagnostic exists" wording; documented tree-wide health semantics in `docs/04_DESIGN.md` §1 rather than changing the contract.
- P4: flag declarations duplicated per verb between the executor group and hidden top-level aliases (~30 lines); and `runFaninAction`/`runFanoutAction` re-serialize commander options into an argv slice the engines re-parse (round-trip). Both pre-existing or invariant-preserving — recorded as advisory follow-ups (shared registration builder, typed options entry points), not changed.

**Patterns that worked**

- Thin registration modules: group + subcommand + hidden aliases all forward to the same action functions; no `process.exit` in command modules — sole exit seam is `index.ts`, `main()` maps `CommanderError` codes. `createProgram()` stays a side-effect-free factory.
- Design invariants written into the task and verified mechanically: `git diff HEAD -- apps/cli/src/{invoke,fanin,fanout}.ts` empty proves engines untouched; tree diagnostics verified with a `misplaced` fixture.
- Test suites drive `main()` end-to-end over tmp fixture plugin roots — registration, help names, engine exit codes (failing plugin entry's exit 3 surfaces), hidden-alias routing, and the unified JSON all exercised through the real binary path. Engine unit tests kept unchanged; only command-module tests rewritten.
- Review verification discipline paid off: the reviewer ran `kk --help` and caught the group-alias visibility the test suite missed; every finding (probe `kk not-a-noun` exit 1 names itself, `kk plugin status --kind bogus` exit 1, broken-root JSON placement) was verified by fresh run before being recorded. 5/5 chosen-approach claims DONE with one CHANGED nuance, stated explicitly.

**Gotchas**

- Commander 15 does NOT hide group `.alias()` from help — only `hidden: true` commands are omitted. Never assume `.alias()` is invisible; assert the exact visible command list (`['executor','help','plugin']`), which also catches regressions the regex-based check misses.
- `missing_entry` is per-plugin data (attaches to the owning record, counts toward its health), while discovery codes without a record are tree-level — the split is a contract, not an implementation detail; fixtures must cover both placements.
- Pipeline verify is verdict-based and does not measure code coverage (N/A for this task); manual CLI probes of exit codes and help output are the evidence that matters alongside the suite.
- Reviewer-run CLI probes (help text, alias routing, `--kind bogus`) caught what unit tests missed — on command-tree reshapes, probe the actual binary before approving.

## 2026-08-13 — task 0053 (feature B7: discover built-in and user plugins via a merged registry, ADR-012)

**Decisions**

- Merged multi-root discovery in `@gobing-ai/kk-core`: `discoverAllPlugins` + `resolvePluginRoots` (ADR-012), while `discoverPlugins` stays the per-root scanner with a new `origin` param defaulting to `'path'`. Root priority low → high: package-shipped builtin tree → `~/.kk/plugins` (user) → CWD `./plugins` (project, realpath-deduped against builtin) → `KK_PLUGIN_PATH` entries (path) → repeatable `--plugins-path` (path). A later/higher root shadows an earlier same-name plugin.
- `--plugins-root` remains the exclusive single-root override (isolation/tests, ADR-012 R4); `--plugins-path` is additive and repeatable. Combining them is a usage error → exit 2, enforced in every command module (ADR-012 R6). The merge function itself silently ignores `extraPaths` under an exclusive root (`resolvePluginRoots` returns early) — CLI enforcement is the only user-facing guard, so it must live in each command, not once in the shared resolver.
- New `shadowed` diagnostic code joins the tree-level set (`misplaced`, `kind_mismatch`, `malformed`, `duplicate_name`, `unreadable`). Losing manifest path is the diagnostic `path`; the winning manifest + origin is named in `reason`.
- `PluginOrigin = 'builtin' | 'project' | 'user' | 'path'` stamps every `PluginRecord`; `kk plugin status --json` surfaces it. A `--plugins-path` dir whose folder itself contains `plugin.json` is a single-plugin dir (kind from manifest, no collection constraint — ADR-012 R6 amendment); trees/collections still go through per-root ADR-009 scans.
- Builtin root (`resolveBuiltinRoot`) is found by walking up from the executing module (`import.meta.url` → dirname → up) to the first dir containing a kind collection — bundled CLI at `<pkg>/dist/index.js` → `<pkg>/plugins`; monorepo sources fall back to repo-root `plugins/`. Walk terminates at the fs root → `undefined`.
- R12 keeps two separate channels: B3 workflow template now shells `kk executor run <plugin> … --plugins-path ${vars.plugins_path}` (renamed from `plugins_root`); no `extensions.actions`/`extensions.guards` blocks, no product plugins as workflow extension modules.
- ADR-first: ADR-012 accepted + two amendments (dynamic extra paths, shipped status) recorded during the task; status moved `Accepted (design)` → `Accepted` in the same commit.

**Conventions discovered**

- Every discovery root is injectable (`DiscoverAllOptions`: `cwd`, `env`, `homeDir`, `packagePluginsRoot`, `extraPaths`, `pluginsRoot`) so unit tests never touch a real `$HOME` or CWD. All tests pass explicit roots; the D2 test omits `packagePluginsRoot` to exercise the real walk-up against the repo-root `plugins/` tree (asserts 5 plugins, all origin builtin, no `plugins/kk`).
- One discovery per run: `runFanout` hoists a single `discoverAllPlugins` and passes `DiscoveryResult` down to `validateTargets` + `pluginDispatch` — the 0043 P4 N+1 discovery finding resolved here, not just patched per command.
- All plugin-aware commands (invoke, fanout, plugin status) route through the merged entry point so a single-plugin-dir root behaves identically on every command — the P3-4 carryover from 0043's review (missing `--plugins-root` + per-target discovery) closed.
- Repeatable flag collector: commander is last-wins on repeated options → `collectPath(value, acc)` push-accumulator (same pattern as 0042's `collectIn`).
- Exit-code contract held: 0 healthy / 1 any diagnostic / 2 usage error; exclusivity thrown as `CommanderError(2, 'kk.plugin.root-path-conflict', …)` in command modules, `EXIT_INPUT` in fanout's argv parser.
- Spec-referencing comments (`ADR-012 R3/R4/R6`, `D2`) in code kept the review traceability pass quick and made implementation-vs-design drift explicit.

**Errors hit and resolved**

- Realpath collision (R9): a CWD `plugins/` tree that is the same realpath as the builtin tree (symlink) double-scanned and would emit spurious `duplicate_name`/`shadowed` noise. Fixed with `sameRealpath` + `scannedRealpaths` set; the symlinked project tree is scanned once and keeps `origin: builtin`.
- Single-plugin-dir unreadable manifest: `plugin.json` exists (classification fires) but cannot be read — must surface an `unreadable` diagnostic, not vanish silently. Pinned with a `plugin.json`-as-directory fixture (EISDIR), mirroring the new invoke tests where an input/output path passes `existsSync` but throws `EISDIR` on `readFileSync` → exit 1.
- Missing/broken `--plugins-path` values: empty value, repeated flag, and missing-argument parse paths each got an explicit error and exit-2 test (`--plugins-root requires a directory path`, `may be specified only once`, `--plugins-path requires a directory path`) — the argv parser is exhaustively probed, not just the happy path.
- N+1 discovery and per-command root semantics drift (0043 P3/P4): both fixed by the single hoisted merged discovery, eliminating the divergence where fanout's hardcoded `./plugins` default and invoke's root semantics disagreed.

**Patterns that worked**

- Injected-roots fixture pattern: `writePlugin(root, kind, name)` helper + every test passing `{ packagePluginsRoot, homeDir, cwd, env }` — deterministic, no real home, no real CWD; priority-order assertion `['builtin','user','project','path','path']` pins both root order AND origin stamping in one test.
- Requirement-prefixed test names (`R1 — …`, `R5 — …`) tied each test to an AC row, making the verdict-artifact evidence column mechanical (`registry.test.ts:210` style line anchors verified by the reviewer).
- Symlink fixture for R9 (`symlinkSync(builtin, cwd/plugins, 'dir')`) — the realpath edge pinned mechanically instead of hand-waved.
- CLI tests via `runCaptured` (code + out + err): R6 asserts `origin` fields in status JSON, R10 drives a real plugin-entry spawn through a single-plugin dir (fanout R10), R11 asserts exit 2 + `mutually exclusive` message — through the real binary path, not mocked handlers.
- The merged entry point as the single choke point: `discoverAllPlugins` is the only discovery call in invoke/fanout/plugin status, so R4 (exclusive), R10 (single-dir union), and R11 (flag conflict) behaviors are consistent across all three commands by construction.

**Gotchas**

- `KK_PLUGIN_PATH` splits on `:` and silently skips entries that aren't directories (`isDirectory` check) — a typo'd path yields no diagnostic. Same for non-existent `--plugins-path` dirs.
- Shadowed diagnostic path is the **losing** manifest, not the winner — tests must assert `shadow.path === builtin manifest` and read the winner from `reason`.
- Project origin is invisible when the CWD tree collides with builtin (R9) — a test asserting all four origins must use a cwd whose `plugins/` is a distinct tree.
- `resolveBuiltinRoot` walk-up is path-sensitive: tests running from a package dir vs repo root can resolve different builtin trees — always inject `packagePluginsRoot` except in the D2 test that deliberately exercises the walk.
- Verify pipeline remains verdict-based and does not measure code coverage (N/A here); the 84-test targeted run (registry 32 new + invoke + plugin + fanout) at 0 fail is the evidence, alongside exit-code CLI probes.
- Pipeline verdict PASS with only P4 findings; uncommitted in the working tree (23 files, +1110/−100) at task close — commit still pending.

## 2026-08-14 — tasks 0054 + 0055 (feature C3: STORM topic-research workflow)

**Decisions**

- 0054 is a research-artifact ticket (wayfinder:research): the deliverable is a cited contract, not code. Solution holds 8 labeled blocks — `--in` JSON schema, env/auth, call sequence, Doc mapping, fail-loud table, C1 tension note, dated citations, handoff to 0055 — so `plugins/ingestions/web-search` can be scaffolded without an operator round-trip. wayfinder one-ticket rule: no implement tickets graduated from the research session.
- Ingest contract locked to one HTTP call: `POST https://api.firecrawl.dev/v2/search` with `query` = topic (verbatim, no v1 query expansion), `limit` = maxResults, `scrapeOptions.formats: ["markdown"]` — two-step search-then-scrape rejected because no blocker exists (markdown returns per result in one response, fetched 2026-08-14).
- Doc mapping: `id` = `sha256(url).hex.slice(0,16)` (same id-stability idea as karakeep-local's path hash, applied to resource URI), `body` = scraped markdown (required), `title`/`sourceUri` SHOULD (D4 `assertKnownEvidence` citation gate needs `id`, and `storm.ts:326` maps `sourceUri`/`title` onto `Content.references`), `mediaType: text/markdown`, `metadata {query, rank, position, scraped_at}`. No dedup pass in v1 — identical URLs → identical ids.
- C1 §2.4 vs D4 tension resolved row-by-row: zero search hits → `[]` + exit 0 (follows C1; D4 writes Notice Content — accepted v1 behavior); hits > 0 but zero usable bodies → **deliberate narrow departure**: exit 1, no `--out` (hides a scrape outage and feeds D4 a useless Notice indistinguishable from a legitimately empty topic); partial failures → skip + warn + exit 0 (follows C1).
- 0055 clones the B3 state-machine shape minus publish: `.spur/workflows/kk-storm-research.yaml` with `prepare → ingest → generate → done/failed`; `prepare` materializes `${vars.topic}`/`${vars.maxResults}`/`fixture: true` into `${vars.work_dir}/topic.json` via `jq` (no new invoke flag). Success edges use `guard: { kind: always }` — deliberate deviation from the Design's "action-ok" wording (see Errors).
- Fixture stub is the v1 `web-search` entry: no network, no Firecrawl SDK; `fixture: true` always set by the workflow so the stub never bills. After verify's P3 fix, a non-fixture run exits 1 with "live Firecrawl not implemented in v1" rather than silently emitting fabricated docs.

**Conventions discovered**

- Secrets are `process.env`-only for API sources (C1 §1.3): `FIRECRAWL_API_KEY` confirmed from Firecrawl's own curl sample, never in `--in` or `plugin.json`, never in workflow YAML vars.
- `kindContract('ingestion')` = `{ input: null, output: DocListSchema }` — ingest plugins take no kind input and must emit schema-valid `Doc[]` through the `--out` file (C1 invoke shape `kk executor run <plugin> --in <json> --out <docs.json>`).
- New workspace plugin member: copy `plugins/generations/content-gen/package.json` + `tsconfig.json` (workspace glob `plugins/ingestions/*` already covers it — no root `package.json` edit needed). Do NOT copy karakeep-local's missing-package.json layout or C2's test gap.
- The repo CLI is `bun apps/cli/src/index.ts`; plugin spawns go through the sanctioned `apps/cli/src/invoke.ts` path (`runInvoke` in tests), never a hand-rolled spawn.
- Workflow vars are all strings (`spur workflow --vars` requirement); numeric-looking vars (`maxResults: "8"`) get coerced at materialization time (`($maxResults | tonumber)` in jq).
- Dated citations everywhere: every external claim carries a fetch date (2026-08-14) and file:line for local refs; review re-fetched the live Firecrawl docs during review to re-verify — no drift found.
- Task AC is `ac_numbering: task-local` (C3 is a wayfinder-map without BDD AC) — expected L4 subset warnings vs the feature AC are not defects.

**Errors hit and resolved**

- `action-ok` guard denies in `--dry-run` (the batch's headline finding): the spur engine (@gobing-ai/spur@0.3.47) replaces every onEnter/onExit action with `EMPTY_OUTCOME` in dry-run mode, so `lastActionResult` stays `undefined` and the builtin `action-ok` guard (`lastActionResult?.ok === true`) always denies — the walk falls to the unguarded `failed` edge and dry-runs to `failed`. Proven empirically: B3's own template (`kk-ingest-generate-publish.yaml`, which uses action-ok) dry-runs to `failed`. Fix: linear success edges use `guard: { kind: always }` (repo convention — `task-pipeline.yaml:232,237,254`); real-run safety unchanged because a failed shell action short-circuits at the state under the default `onError: fail` policy. Review verified this against engine source before approving.
- P3 at review (0055): live-mode fail-soft — `fixture` absent/false still emitted fixture Docs + exit 0, a surprising recovery that could feed fake citations into content-gen. Fixed at verify: exit 1 + stderr when `fixture !== true`, no `--out`; tests updated and a regression test added (12 pass).
- P4 nits at review (0054, research ticket): `limit` clamp-vs-reject contradiction (Block 1 "API clamps" vs Block 3 "400 on out-of-range" — OpenAPI constrains but doesn't document runtime behavior; fixed by one line: plugin validates positive int, out-of-range lands on the HTTP-error row); degenerate 200 body (`success:true` with `data` absent would throw on `data.web` — clause added mapping `data` absent → malformed-response row); line-number drift in Block 6 (`:23` vs `:24`). None blocked 0055.
- Stale global `kk` bin on PATH lacks the `executor` verb (reports 0.0.3 today; 0055's session noted 0.0.4 — either way a pre-executor build with `add`/`invoke`/`fanin`/`fanout`/`plugins` only). Resolved: run the repo CLI (`bun apps/cli/src/index.ts`); verify stage must use the repo CLI too.
- `spur task verdict --from-answer` parses ONLY markdown tables (`| Req | Status | Evidence |` and `| AC | Status | Evidence Type | Evidence |`); prose answers degrade to UNKNOWN. Both tasks' verify answers are table-shaped (see `.spur/run/0054-verify-answer.txt`, `0055-verify-answer.txt`) — keep that shape.
- Native-subagent dispatch for pipeline `agent.run` stages: rd3 specialist agents (super-coder etc.) re-spawn a pi/omp subprocess that fails with "No model selected" — use generic `task` agents for inline stage dispatch instead.

**Patterns that worked**

- Contract-first ticket chain: 0054 writes the 8-block contract with frozen premises ("confirm or correct, do not silently replace"), 0055 implements against it; the Block 8 handoff listed exactly the `--in` keys the workflow must write, and the Solution's keys matched the Design's starting keys exactly — zero drift, no re-derivation.
- Verify remediates review findings in the same stage (`--fix all`): P3 fixed in code with a regression test, P4s explicitly dispositioned (fixed / recorded-with-comment / kept-with-verification) — the verdict artifact then carries each disposition as evidence.
- Fixture-with-citation-survival: canned `Doc[]` built to the 0054 Doc mapping (stable 16-hex ids, sourceUri/title/markdown) so every fixture Doc survives D4's `assertKnownEvidence` gate — the stub is a faithful downstream stand-in, not fake-shaped data.
- Determinism test asserts ids only (`scraped_at` is per-run by design — informational P4, no rework); `maxResults` caps the list so `maxResults: 1` yields one Doc (conformant with cap semantics, only the Design's "≥2" wording affected).
- Smoke before pipeline verify: chain test with the repo CLI — `executor run web-search --in topic.json --out docs.json --plugins-path ./plugins` → 3 schema-valid Docs; the jq materialization command verified verbatim; `content-gen` generate intentionally not run to completion (it makes live STORM model calls).
- Review re-verification discipline: reviewer re-fetched Firecrawl live, re-ran the dry-run, and verified the guard deviation against engine source before recording findings — every finding pinned to evidence.

**Gotchas**

- Success edges in dry-run workflows: never rely on `action-ok` for the *success* path — in `--dry-run` no actions execute, so action-ok always denies. Use `guard: { kind: always }` on linear success edges; real-run failure is handled by the default onError=fail policy, not the guard.
- In workflow YAML, quote the `$schema` value (`"@gobing-ai/spur/schemas/state-machine-workflow.schema.json"`) or YAML may mangle it.
- Zero-hit vs zero-body are different failure classes: only the true empty result may exit 0; "hits but no usable bodies" must fail loud or it is indistinguishable from an empty topic downstream.
- A spur command run with a subdir cwd creates a nested `.spur/` state dir (evidence: `docs/.spur/` with `spur.db` + `context/token-ledger.jsonl` exists in the tree) — always run spur commands from the repo root and clean up nested state dirs before commit.
- Both tasks' working-tree changes are uncommitted at batch close (staged/added files incl. the workflow YAML, web-search plugin, and task files) — commit pending.
- Verify pipeline is verdict-based and measures no code coverage; the evidence that matters is `spur workflow validate`/`run --dry-run --json`, the plugin test run (12 pass), and CLI exit-code probes via the repo binary.

# 2026-08-14 — Feature C4 batch (0056–0060)

## 0056 — Specify the kk config, works workspace, and workflow-install contract

- **Convention (frozen names):** Design frozen names (config keys `works_dir`/`workflows_dir`/`defaults.maxResults`/`defaults.fixture`, topicId algorithm, 6-file works layout) are copied verbatim into the `## Solution` contract — no renames; dated citations must all resolve (16/16 verified).
- **Convention (topic-id ownership):** the *invoker* (0060 command or the operator) computes `topicId` (normalize → slug48 → sha256[0:8]) and passes an already-resolved `work_dir`; workflow `prepare` only `mkdir` + materializes files into `${vars.work_dir}`. Decided in the refineall cross-task pass — keeps workflow YAML free of hash shell.
- **Convention (never overwrite user files):** config.yaml is create-on-first-run with compiled defaults; dest workflow copy uses byte-compare — identical = no-op, different = warn + leave, only operator `--force` replaces. Fail-loud rows each record condition → exit → files written → recovery.
- **Pattern that worked:** spec-authoring tasks deliver as 8 labeled Solution blocks with a fail-loud table and pinned handoff keys for downstream tasks (0059 vars, 0060 steps), so implementers never re-derive contract decisions.
- **Gotcha:** C4 is a `wayfinder-map` feature (no Gherkin) with task-local AC numbering — DD-09 "AC subset" warnings vs the feature AC are expected, not defects (same as 0054/0055 vs C3).
- **Gotcha:** input is strictly XOR (`topic` vs `input_file`); both-set and both-empty are separate fail-loud rows, not one "invalid input" bucket.

## 0057 — Implement the live Firecrawl client in web-search

- **Pattern that worked:** `SearchDeps` seam (inject `fetch`/`env`/`now`) keeps tests fully offline while `main` passes `globalThis.fetch` — 29 tests, 100% funcs / 99.50% lines on `index.ts`. Do not monkey-patch global fetch in tests.
- **Convention (fail loud):** missing `FIRECRAWL_API_KEY` → exit 1, stderr exactly `web-search failed: FIRECRAWL_API_KEY is unset`, no `--out` written; the fixture branch never reads the key. Single `POST /v2/search` with Bearer auth; no npm SDK, no silent retry in v1.
- **Convention (stable ids):** `computeId` stays `sha256(url).hex[0:16]` and is now exported; a test pins format, stability, and differentiation so id stability survives refactors.
- **Error hit / deferred:** non-JSON 4xx/5xx bodies render an empty diagnostic (`Firecrawl HTTP 502:` trailing space) — `extractError` needs a truncated-body fallback; P4, deferred. Also 401 vs 402 share one generic message (acceptable v1).
- **Gotcha (verdict parser):** AC-table rows whose status is a Dimension word ("Usability", "Architecture") are silently dropped from the verdict JSON (`ac-row-dropped: fail` check). Keep SECUA dimension words out of AC status cells; statuses must be MET/PARTIAL/UNMET/N/A.
- **Residual:** live behavior verified only against fake fetch responses — do one manual smoke run with a real key before calling the live path production-proven.

## 0058 — Prototype the Content-to-markdown research-report helper

- **Convention (private kk-core ≠ shippable import):** `@gobing-ai/kk-core` is `private: true`, so end-user scripts cannot import it. Ship `plugins/kk/scripts/render-md.ts` as a self-contained copy carrying a `SYNC:` comment pointing back at `packages/kk-core/src/render-md.ts`; prove byte-identical *output* via a characterization test that spawns `bun <script> --in --out`.
- **Pattern that worked:** one hardcoded markdown template — no Handlebars/Mustache. Double-H1 rule: if `body` already starts with `# <title>` (or `# Untitled`), emit body as the leading heading; missing/blank outline and empty references omit those sections.
- **Pattern that worked:** `main()` + `import.meta.main` CLI shape with `--in`/`--out`; missing args or invalid JSON → stderr + exit 1 + no `--out` (matches repo fail-loud convention).
- **Convention (T3):** kk-core surface additions (`renderContentMarkdown`, `renderContentMarkdownFile`, `main`) go into `docs/04_DESIGN.md` §4 in the same commit.
- **Gotcha:** the script/kk-core mirror is byte-identical *output*, not byte-identical files — a future `ContentSchema` change can drift the structural copy; the characterization test is the only tripwire.

## 0059 — Prototype the daily kk-storm-research workflow

- **Pattern that worked:** dual workflow YAML (SSOT `.spur/workflows/kk-storm-research.yaml` + install source `plugins/kk/workflows/kk-storm-research.yaml`) kept byte-identical — asserted by a test (`expect(install).toBe(ssot)`) and `cmp`; both validate. Edit the SSOT, copy, never edit the install copy.
- **Convention (vars):** all workflow vars are strings; `fixture` defaults `"false"` in YAML, CI/dry-run passes `"true"`, and prepare writes `($fixture == "true")` — never hardcode `true` in a state.
- **Error hit and resolved:** review flagged unquoted `${vars.*}` in workflow shell commands as P3 (paths with spaces word-split `mkdir`/redirects/`--in`). Fixed by quoting all shell interpolations (17 quoted refs; remaining bare ones are comments only) and re-syncing both copies byte-identical.
- **Pattern that worked:** `kk` owns steps, `spur workflow` owns orchestration — states shell to `kk executor run` and `bun render_script`; the local-doc merge is generate's `onEnter[0]` jq prepend onto `docs.json` instead of changing the web-search `--in` schema.
- **Gotcha (portability):** `shasum -a 256` is the macOS/Perl name; minimal Linux images have `sha256sum`. The 0056 canonical algorithm is Node sha256 — matter for 0060/Linux daily use.
- **Gotcha (dry-run semantics):** `--dry-run` proves machine shape (`transitionsTaken: 4`, `finalState: done`) but executes no actions — file-mode prepare and the local-doc merge had only static coverage until the verify stage exercised them; plan an executed file-mode run, not just dry-run.
- **Gotcha (verdict parser):** 5 AC rows dropped from the verdict for dimension-word statuses ("Correctness", "Security", "Test depth", "Portability") — same parser constraint as 0057.

## 0060 — Author the kk-storm-research skill and generic kk-workflow command

- **Pattern that worked (testing markdown deliverables):** `apps/cli/tests/kk-workflow-command.test.ts` extracts and *executes* the real topicId shell block from `kk-workflow.md` §4 and asserts 9/9 equality against a Node reference of the frozen 0056 algorithm, plus string-invariant checks (XOR guard, config heredoc, 3-root copy rule, 7-var `--vars` set, ADR-011 guard). 7/7 pass. This is the template for guarding future markdown/shell capability files.
- **Convention (separation):** skill owns craft (`plugins/kk/skills/kk-storm-research/SKILL.md`), command owns the thin run procedure (`plugins/kk/commands/kk-workflow.md`, 129 lines < 150 cap) — and never merge a research skill into `kk-topic`.
- **Convention (ADR-011 honored):** no new `kk` first-layer noun — the command shells to `spur workflow run "$dest" --vars`; `apps/cli/src/cli.ts` still registers only executor + plugin.
- **Convention (discovery):** skills/commands/workflows under `plugins/kk/` are directory-discovered — no `plugin.json` or marketplace edit needed to add a capability.
- **Gotcha (quoting):** `--vars` JSON embeds `$TOPIC`/`$INPUT_FILE` unescaped — a topic containing `"`/`\`/`$` yields malformed JSON or stray expansion. Acceptable for agent-executed markdown (LLM assembles the quote); harden with `jq -n --arg` if a programmatic runner ever consumes the command.
- **Gotcha (config literal):** the config heredoc writes literal `$HOME` into `config.yaml` (`works_dir: "$HOME/.config/kk/works"`) — the future TS config loader must expand `$HOME`; recorded as deferred-loader scope.
- **Gotcha (arg parsing):** a single hyphenated-token topic (`my-topic`) parses as the workflow *name* and trips the XOR error with non-obvious recovery — recovery is `--in` or an explicit `kk-storm-research` name prefix; the skill states this.
Extracted from the three C5 task files (designs, solution maps, verify/review sections) and the working-tree diffs (uncommitted on `main`: 18 files +854/−104). All three tasks landed 2026-08-16.

## 2026-08-16 — task 0062 (feature C5: live ingest caches normalized full content per reference)

**Conventions discovered**

- Fail-loud ordering: probe `markitdown` on PATH (`Bun.which` with explicit `PATH` option) **before any network call**; missing → exit 1, stderr names markitdown, no `--out` written. Key check (`FIRECRAWL_API_KEY`) stays inside `searchFirecrawl` as the first gate — it fires earlier when the key is unset, so the two fail-loud paths don't overlap.
- Per-URL failure is non-fatal by contract: warn `web-search: scrape failed (url=…)` on `console.warn`, keep the search-snippet body, exit 0, still write `docs.json`. Never let one URL's failure reject the whole pass; never write `docs.json` on a fail-loud path.
- Cache reuse is file-existence only — no TTL, no query-keying. Cache dir = `join(dirname(outPath), 'references')` (sibling of `--out`, D6), filename = `computeId(sourceUri)` (sha256 hex 16). A whitespace-only cache file counts as a miss (`cached.trim().length > 0` guard).
- Cache-read errors (EACCES/EISDIR) are treated as miss → poisoned cache re-scrapes and warn-falls-back rather than surfacing the fs error. Accepted by design (D5 self-healing, non-fatal), P3.
- Normalization precedence: `data.html` present → markitdown; else `data.markdown` as-is (already markdown); else unusable → snippet fallback.
- Scrape pass is sequential per Doc — deliberate, no parallel fan-out (rate-limit friendly, deterministic).

**Errors hit and resolved**

- markitdown's `-x .html` extension hint is **required**: bare stdin passes HTML through unconverted (verified against markitdown 0.1.4). The runner spawns `markitdown -x .html` with HTML on stdin, markdown on stdout; non-zero exit or empty output ⇒ throw (treated as unusable content).
- `Bun.which` needs an explicit `{ PATH: process.env.PATH }` option (observed on Bun 1.3.14): plain argv[0]/default lookup can resolve against a startup PATH snapshot and miss runtime PATH edits. Same fix applied in both `realMarkitdown` and the `main()` probe.
- `res.ok` alone is not enough for /v2/scrape — also assert `res.status === 200` and `parsed.success === true` with non-null `data`; malformed or unsuccessful responses go down the per-URL warn path, never the fatal path.

**Patterns that worked**

- `SearchDeps` seam extended with `scrape?: FetchLike` (defaults to `deps.fetch` so tests route both Firecrawl calls separately) and `markitdown?: MarkitdownRunner` — unit tests stay fully hermetic: 158 expects, zero network, no real binary, 44 pass / 100% lines / 99.64% branches on `src/index.ts`. Never monkey-patch global fetch.
- Stub-markitdown PATH shim + URL-routed `/v2/search` vs `/v2/scrape` fetch mocks in tests; call-list assertion proves cache-hit re-runs issue zero scrape calls.
- Export the seam (`scrapeAndCacheDocs`) while keeping the Doc[] shape untouched — handoff to 0063 is body-provenance-only.

**Gotchas**

- Task R-numbering (R1–R9) offsets from AC numbering (R1–R11); test labels match neither list. Corpus prose only, coverage correct — don't "fix" it.
- `tests/{tmp,tmp-stub-bin,tmp-md-stub}` not gitignored; a SIGKILLed run leaves untracked dirs. Add an ignore line if it bites.
- Stale-cache reuse across queries sharing a URL is the documented ceiling — delete the file to refresh.
- Real markitdown conversion quality is unverifiable hermetically; the first live STORM run post-merge is the true e2e.

## 2026-08-16 — task 0063 (feature C5: report digests sources with a compact references tail)

**Conventions discovered**

- **Premise correction:** the two render copies are NOT byte-identical files — `plugins/kk/scripts/render-md.ts` carries its own imports/header/runner `main()` because `@gobing-ai/kk-core` is `private: true` and unimportable by end users. What's identical is the render *logic*, kept in sync by the SYNC comment convention. A render-logic change lands in BOTH copies, and the SYNC pointer (script side) stays intact.
- References tail resolves by construction: `cite` = Doc id = `computeId(sourceUri)` = the `<doc-id>.md` filename 0062 writes. No render-time file-existence lookup — render stays pure/IO-free.
- `content.outline` stays in `content.json` and schemas; only the markdown tail drops the `## Outline` replay. Schema untouched, field dropped from one projection.
- Synthesis mandate is article-stage-only: appended to `articleStage`'s `extra` array, never to curation/outline/polish prompts.

**Errors hit and resolved**

- Design step "update both copies' frozen-template comments" satisfied vacuously on the script side — `plugins/kk/scripts/render-md.ts` carries no template enumeration, only the SYNC pointer (intact at :9). kk-core's enumeration was correctly updated/renumbered. P4, no action.
- Inverting an existing test is the clean way to drop behavior: the "emits an Outline block" case became "asserts no `## Outline` even with non-empty outline" with an exact-output assertion; the blank-outline case stayed valid.

**Patterns that worked**

- Test the drop with a file fixture carrying `outline: 'Old replay'` — one assertion proves schema keeps the field AND markdown drops the replay.
- Pipeline-order test asserts the mandate string in the article prompt (`prompts[2]`) AND its absence in stages 0/1/3 — scoped enforcement without prompt-luck checks. Presence assertion covers the key clause (`references are evidence, not the deliverable`); absence assertions use the shorter substring `references are evidence` (adequate, weaker).
- Byte-identical characterization test (fixture with `outline: 'A\nB'`) spawns the real `bun <script> --in --out` and asserts equality with kk-core output — proves both copies dropped the replay together, the only tripwire against copy drift.
- Prompt-only enforcement of "digest, don't index" is the accepted ceiling (non-goal, satellite D7) — no automated check can catch regression to source indexing.

**Gotchas**

- AC numbering offset (Requirements R1–R4 vs AC scenarios R6/R7) — same known P3 class as 0062; `spur task check --strict-core` WARNs but passes.
- "Never lists sources one per line" reads ambiguously against the references tail (which renders one `- <label>` per item) — the sentence scopes to the report body; the same paragraph names the tail as the audit trail.
- Digest quality itself is unverifiable hermetically — first live STORM run post-merge is the e2e check.
- The `~/.agents/skills/kk-storm-research/SKILL.md` practice update is 0064's scope, not this diff.

## 2026-08-16 — task 0064 (feature C5: document the references cache and digest contract in storm-research SKILL.md)

**Conventions discovered**

- A meta/doc task in a batch lands LAST and documents shipped behavior — verify against the shipped code (`scrapeAndCacheDocs` web-search src/index.ts:246, PATH probe :385, mandate storm.ts:245), not the design-doc prose.
- Docs tasks still run the affected regression suites (`bun test packages/kk-core plugins/generations/content-gen plugins/ingestions/web-search` → 144 pass / 0 fail) to prove no code path was touched — docs-only doesn't mean no verification.
- Keep doc diffs to frozen edit points only: four existing tables/sections, no new sections. Single file surface, clean code diff.

**Errors hit and resolved**

- Adding a `references/` layout row contradicted the skill's own invariant ("do not rename or add sidecars", SKILL.md:166) — resolved by carving the ADR-013 exception into the invariant line, so the new row and the invariant agree. Adding a row to a "frozen" table also requires amending the frozen marker in the heading (`(0056, frozen; ADR-013 adds references/)`).
- Safe to amend the heading: no exact-string cross-references to the old heading exist outside the task file.

**Patterns that worked**

- Prose-to-code traceability in the verify table: every factual claim in the doc diff is anchored to the exact shipped line (fail-loud row's `markitdown is not on PATH` exit-1 wording matches the code's throw message verbatim). Writing docs that quote the real error strings keeps SKILL.md and runtime diagnostics consistent.
- Practice bullets pair the what with the audit-trail how: references tail + cache files are the audit trail behind each cite id; render drops the `## Outline` replay (ADR-013 D7).

**Gotchas**

- The fail-loud row's "probed before any network call" is accurate for fetch (counter-asserted in 0062 tests) but the `searchFirecrawl` key check fires earlier when `FIRECRAWL_API_KEY` is unset — the row names markitdown mode precisely, so no action.
- Practice 7's "never lists sources one per line" needs the body-scoping sentence next to it or it misreads against the one-`- <label>`-per-item tail.

Cross-task: C5 ran as a 3-task batch — 0062 ∥ 0063 parallel, 0064 last; no `dependencies[]` edges, ordering enforced by decomposition. Shared identity rule (computeId = sha256 hex 16) is what makes the 0062 cache filename, the 0063 cite id, and the 0064 "resolves by construction" claim all the same string.
## 2026-08-19 — wrapall E1 (task 0002)

**Decisions**

- E1 (wt-publish audit) is wrap-complete: task `0002` done; feature hops `verifying → done` via `spur feature sync` (wrapup-pipeline feature-transition).
- Wrap body was inlined. `wrapup-pipeline.yaml` `doc-sync` is `agent.run` against `agent.default` (omp). Project learning 2026-08-02 E3: that step hangs in this env. Do not re-try omp for wrap.

**Patterns that worked**

- Audit output became the E2/E3 contract: two transports (File/CLI vs Playwright), Surfdash = no-auth file/CLI, fail-loud (drop `publish.sh` always-exit-0).
- Feature-AC placeholder (`Scenario: Basic acceptance`) never enriched; `0002` carries the real scenarios. `spur feature sync` still hops to done (L4 warning, not error).

**Gotchas**

- `docs/05_FEATURES.md` still said E1 `backlog` while the corpus was `verifying` and sync proposed `done`. T4 wrap must refresh 05 in the same change as `feature sync`.
- Task `0002` has no `.spur/run/0002-verdict.json` (pre-verdict-artifact era). Metrics row records `verdict: none`.


- `spur feature sync --dry-run` can report L4 passed while live verifying→done elevates uncovered/unverified scenarios to ERR. Fix: align feature AC titles to the covering task, then backfill a PASS verdict with MET rows for pre-verdict-era tasks.

## 2026-08-19 — housekeeping (content-judge + hitl + F4)

**Decisions**

- Persona subagents `judge-tech` / `judge-tone` / `judge-compliance` deleted. Fat skill renamed `plugins/kk/skills/judge` → `plugins/kk/skills/content-judge` (install id `kk:content-judge`). Rubric is an `agent.run` prompt field. ADR-007 / ADR-009 dated amendments 2026-08-19.
- Spur already has `hitl.confirm`, `hitl.input`, `hitl.select`. That covers topic-core gates (outline a|b|c, draft approve, revision text). No new `hitl.*` kind. `topic` stays the writer; HITL ownership moves to `kk-itc.yaml` (task 0069 / F4).
- `plugins/kk/workflows/` becomes the only kk product YAML SSOT. `.spur/workflows/` is Spur-lifecycle only. Not a one-file delete: 0056 three-root copy rule + tests + `/workflow-run` must move together (0069).

**Patterns that worked**

- Simple deletes/renames + live-path updates in the same turn; one `feature-impl` task for the contract-level remainder.
- `hitl.select` options are a static YAML `string[]` — good enough for `a|b|c`. Copy-the-winner is `shell`, not a new HITL kind.

**Gotchas**

- Do not delete `.spur/workflows/kk-storm-research.yaml` without retargeting `apps/cli/tests/storm-research-workflow.test.ts` (`ssotPath`) and the three-root assertion in `workflow-run-command.test.ts`.
- F1 historical AC still names the wrappers; do not rewrite a done feature's AC. Record the retirement in Notes + ADR amendment.

## 2026-08-27 — Task 0083 (feature F9: explain-things + /tell-me)

**Decisions**

- One fat skill `plugins/kk/skills/explain-things` plus one thin slash `plugins/kk/commands/tell-me.md`. ELI5 is an on-request register, not the default; HTML is last-resort. Vendor `eli5`/`show-me` stay provenance.
- No extra `/eli5`/`/show-me` aliases, no subagent, no first-layer `kk` noun (ADR-011). Directory discovery ships the capability (ADR-009).

**Patterns that worked**

- Distill a view catalog into one-level `references/views.md`; keep SKILL.md lean (procedure + default table + pointer).
- Thin command: frontmatter + `Skill(skill="kk:explain-things", args="$ARGUMENTS")` only. Empty args forward unchanged so the skill owns conversation fallback.

**Gotchas**

- `spur task check` L4.anchor-subject-mismatch fires when one Testing cell cites several `path:line` anchors whose contents do not share the same subject tokens. One primary range (or command evidence without mixed file:line) per row.
- A `done` task with unchecked `- [ ]` Requirements boxes is `L3.unchecked-checklist`. Flip to `[x]` in the verify `--fix` pass before wrap.
- Unrelated in-progress skills in the same tree (`taste-unslop`) must stay unstaged; mixing them into the F9 commit would smuggle a second capability.

### Doc Drift Audit & Repairs (Tasks 0088–0091 / F61 Wayfinder)

1. [docs/00_ADR.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/00_ADR.md#L6-L10):
   - Flipped [ADR-014](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/00_ADR.md#L565-L578) and [ADR-015](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/00_ADR.md#L580-L595) status from `Accepted (design)` to `Accepted` (`shipped — A3; tasks 0065–0067`).
   - Bumped frontmatter `version: 1.21.0` and `updated_at: 2026-09-03`.

2. [docs/03_ARCHITECTURE.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/03_ARCHITECTURE.md#L6-L10):
   - Added [`podcast-pub/`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/03_ARCHITECTURE.md#L39) to System shape under `plugins/publishings/`.
   - Synchronized Section [§Output and diagnostics foundation](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/03_ARCHITECTURE.md#L178) title to strip obsolete `(accepted design — not yet built)` phrasing.
   - Added [`@gobing-ai/podcast-pub`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/03_ARCHITECTURE.md#L270) to Module boundaries table.
   - Bumped frontmatter `version: 2.20.0` and `updated_at: 2026-09-03`.

3. [docs/04_DESIGN.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/04_DESIGN.md#L6-L10):
   - Updated [§0 Design satellites](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/04_DESIGN.md#L20-L42): updated `podcast-pub.md` to `shipped (E6)` and added the 4 F61 satellites ([`kk-daily-ai-voice-gap-analysis.md`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/kk-daily-ai-voice-gap-analysis.md), [`ingestion-source-adapters.md`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/ingestion-source-adapters.md), [`core-facts-template.md`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/core-facts-template.md), [`article-publish-fanout-brief.md`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/article-publish-fanout-brief.md)).
   - Updated [§3 Environment variables](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/04_DESIGN.md#L274-L276): added `MICROFEED_BASE_URL`, `MICROFEED_API_KEY`, `MICROFEED_TIMEOUT_MS`.
   - Updated [§4 Public package surface](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/04_DESIGN.md#L381-L391): documented `@gobing-ai/podcast-pub` exports.
   - Updated [§6 Design specifications](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/04_DESIGN.md#L427-L431): added `podcast-pub.md` and all 4 F61 wayfinder specifications.
   - Bumped frontmatter `version: 2.26.0` and `updated_at: 2026-09-03`.

4. [docs/design/podcast-pub.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/podcast-pub.md#L3) & [docs/design/kk-daily-ai-voice-gap-analysis.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/design/kk-daily-ai-voice-gap-analysis.md#L36):
   - Flipped `podcast-pub.md` status to `Feature **E6** (shipped)`.
   - Refined row 3.1 evidence in `kk-daily-ai-voice-gap-analysis.md` per task 0088 review and 0091 verification.

5. [docs/99_PROJECT_CONSTITUTION.md](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/docs/99_PROJECT_CONSTITUTION.md#L6-L10):
   - Appended 2 dated lessons in §8 under `03_ARCHITECTURE` and `04_DESIGN`.
   - Bumped frontmatter `version: 1.5.0` and `updated_at: 2026-09-03`.

6. Written [`.spur/run/wrapup-learnings.md`](file:///Users/robin/xprojects/knowledge-kit-runall-F61-1E76/.spur/run/wrapup-learnings.md).

# Working Learnings: Tasks 0088–0091 (F61 Wayfinder Map)

## 2026-09-03

### Task 0088 — Gap analysis: kk-daily-ai-voice vs ideal end-to-end daily pipeline

- **Conventions:**
  - Standardized disposition taxonomy across research audits: `exists` (capability wired in workflow), `extend` (capability exists in code/CLI, needs workflow wiring), and `missing` (new capability + workflow state required).
  - Architectural boundary: `kk` owns step execution (`executor run`, `executor fan-in`, `executor fan-out`), while `spur workflow` owns DAG orchestration. Fan-in/fan-out must never be modeled as custom engine states.
- **Errors Fixed & Findings:**
  - Corrected show-notes disposition claim: `podcast-pub` already maps `content.body` → `contentHtml` (`content_html` in microfeed item API) in `src/map.ts:86`. The gap was purely workflow wiring (no publish state invoked) rather than a plugin capability deficiency.
  - Verified `kk executor fan-out` CLI options: `--target` is a repeatable option (`--target <p1> --target <p2>`), requiring list expansion rather than single space-separated string passing.
- **Patterns:**
  - Linear single-node workflow transition sketch: `prepare → ingest-last30days → ingest-horizon → blend-facts → article → cover → script → wrap-docs → generate → quality-control → publish → done`.
  - Handoff contracts: 0090 consumes blend-home recommendation (merge via `kk executor fan-in`, facts render via generator); 0091 consumes article generator (`content-gen`) and publish dispositions (`podcast-pub` + `surfdash-pub` via `fan-out`).
- **Gotchas:**
  - SQLite database locking (`SQLITE_BUSY_RECOVERY`) when running `spur task check` concurrently with active parent pipeline executions.

---

### Task 0089 — Wrap last30days + Horizon as Doc[] ingestion sources

- **Conventions:**
  - Both external sources terminate in `Doc[]` (`input: null`, `output: DocListSchema`) conforming to `docs/design/ingestion-plugin-specification.md`.
  - Ingestion plugins (`last30days-ingest`, `horizon-ingest`) wrap external CLI execution (`last30days.py`, `uv run horizon`) and isolate environment/credentials/secrets.
- **Errors Fixed & Findings:**
  - Rejected workflow shell-step alternative: mapping external JSON in workflow YAML bypasses `DocSchema` validation, reduces testability, and scatters schema knowledge across workflow states.
  - Pinned exact machine-readable CLI modes: `last30days` requires `--emit=json --json-profile=agent` (flat, versioned `results[]` schema v1.2) rather than default compact text.
  - Horizon item-level mapping: parsing localized enrichment blocks and 0-10 score anchors from generated `horizon-<date>-<lang>.md` summaries.
- **Patterns:**
  - Deterministic ID stability: `id = last30days:{candidate_id}` (or `sha256(url)`) and `id = horizon:{url-slug}` ensure stable identity across runs.
  - Failure semantics: empty crawl output writes `[]` with exit code `0`; unrecoverable execution failure exits `1` with no output file written.
- **Gotchas:**
  - `last30days` setup dependency: `SETUP_COMPLETE=true` in `~/.config/last30days/.env` is required to avoid silent fallback to websearch-only degradation.
  - Law 7 query planning: `--plan "$QUERY_PLAN_FILE"` is required by the last30days engine for named-entity queries.

---

### Task 0090 — Core-facts blend contract + template prototype

- **Conventions:**
  - Markdown template frontmatter: `date`, `sources` roster list, `dedup_rule: id`, `doc_count`.
  - Section syntax: `## Headlines` repeat block using double-brace `{{...}}` placeholders with per-item attribution (`Source`, `URI`, `ID`, `Date`, `Score`, body).
- **Errors Fixed & Findings:**
  - Pipeline consumer decoupling: clarified that downstream generator steps (article, script, voice) consume the structured intermediate `Doc[]` artifact (`1-ingest/blended.json`), not the rendered markdown (`2-facts/core-facts.md`), preventing brittle markdown scraping.
  - Score normalization gap: identified that score field names vary across sources (`metadata.score` in Horizon, `metadata.relevance_score` in last30days, absent in Aihot) and require normalization in downstream synthesis.
- **Patterns:**
  - Mechanical merge & render: `kk executor fan-in` merges N `Doc[]` streams with primary `Doc.id` deduplication and provenance merging (`metadata.sources`), followed by generator rendering into human/audit markdown.
  - Transitive consumption: `voice-gen` transitively consumes the facts `Doc[]` through `dailynews-gen`'s intermediate `VoiceScript` Doc.
- **Gotchas:**
  - Disjoint ID namespaces: `aihot:`, `last30days:`, and `horizon:` use distinct prefixes, meaning identical real-world news stories from different feeds are not deduped by ID matching alone (requires future semantic/URL-normalized deduplication).
  - Cover generation unrenderable: no `cover-gen` plugin exists today in `plugins/generations/`, identified as an open map fog item for F61.

---

### Task 0091 — Article generation + publish fan-out incl. podcast show notes

- **Conventions:**
  - Generator reuse: extend existing `content-gen` (owned STORM pipeline) via additive template input rather than creating redundant `article-gen` plugin.
  - Single publish state: publish fan-out is executed via one `kk executor fan-out` step with repeatable `--target` flags (`surfdash-pub` and `podcast-pub`), avoiding sequential state explosion in workflow YAML.
- **Errors Fixed & Findings:**
  - Confirmed microfeed show-notes support: `mapContentToEpisode` maps `content.body` directly to `contentHtml` (`content_html` in microfeed API), matching RSS enclosure description standards.
  - Identified 4 publish wiring seams: (1) missing publish state in workflow, (2) article `Content` lacks audio references, (3) field name mismatch between `voice-gen` (`metadata.audioPath`/`mp3Path`) and `podcast-pub` (`metadata.audioFile`/`audioUrl`), (4) environment configuration (`MICROFEED_BASE_URL`, `MICROFEED_API_KEY`).
- **Patterns:**
  - Aggregate publish outcome: `kk executor fan-out` produces `AggregateResult` with per-target statuses (`published`, `failed`, `skipped`); exits `1` on partial failure to fail loud while preserving successful publishes for resume via `--retry-from`.
  - Extensibility: adding future publish channels (Zenn, Qiita, EmDash, Surfing) requires only adding repeatable `--target <plugin>` flags without altering workflow state machine structure.
- **Gotchas:**
  - Microfeed HTML sanitization: `podcast-pub` passes markdown body as `content_html` relying on server-side sanitization; verify rendering compatibility during live deployment.
Drift repaired and learnings written. Summary:

**Drift findings → repairs (all §7 repair protocol, authority-first):**

| Doc | Drift | Repair |
|---|---|---|
| `docs/00_ADR.md` | No ADR for the first non-TypeScript (Python) plugin entering the tree — a T1 architectural choice | Added **ADR-020** (decision, why, cost, consequence incl. the `bundle-plugins.ts` Python packaging gap); version 1.22.0→1.23.0, `updated_at` 2026-09-13 |
| `docs/03_ARCHITECTURE.md` | omni-voice-gen absent from §1 module tree, §1 module table, runtime-model bullet, and quality-boundary gate table | Added tree line, table row (Python/uv, PyPI `omnivoice`), ADR-020 exception bullet, `make … coverage` gate row; version 2.21.2→2.22.0 |
| `docs/04_DESIGN.md` | §3 env table missing `VOICE_GEN_MAX_RUN_MS` entirely and all five `OMNIVOICE_*` vars; shared vars tagged voice-gen-only | Added 6 rows; re-scoped `VOICEBOX_DEFAULT_PROFILE`/`VOICE_GEN_FAIL_ON_QC`/`VOICE_GEN_MP3`; version 2.27.1→2.28.0 |
| `docs/design/*` | `omni-voice-gen.md` already shipped-status and synced by 0126; no drift in `voice-gen.md` / generator spec / kk-daily-ai-voice | No change needed (verified by grep, not reading alone) |

One out-of-scope note (not committed): `scripts/bundle-plugins.ts` Bun-bundles every staged entry — a Python entry isn't handled; recorded as a consequence in ADR-020, deferred until npm distribution must carry omni-voice-gen.

Learnings artifact written to `.spur/run/082d582d-4846-4bca-abf5-8de1196cdc1a-wrapup-learnings.md`. Raw markdown follows:

# Wrapup learnings — F611 omni-voice-gen (tasks 0121–0126)

## 2026-09-13

### 0121 — plugin scaffold + kk contract layer

- Convention: the executor spawns non-`.ts`/`.js` plugin entries as plain executables (verified
  `invoke.ts`) — so a Python plugin's spawn seam is a bash wrapper
  (`bin/omni-voice-gen` → `exec uv run --project <plugin> python -m omni_voice_gen`). Keeps venv
  resolution inside uv; no console_script, no executor change.
- Error fixed (pre-ship, draft): assumed `Doc` requires `title`/`sourceUri` — only `id` + `body`
  are mandatory (verified `packages/kk-core/src/schemas.ts`). Check the schema, not the examples.
- Pattern: "function coverage ≥ 90%" in Python = `scripts/coverage_gate.py` combining coverage.py
  data with ast def-line analysis — a Bun-style metric has no native pytest equivalent.
- Pattern: empty `Doc[]` input → notice Content with no model load. Cheap-path before heavyweight
  resource acquisition.
- Gotcha: an out-of-band implement-agent scaffold commit was made and reverted the same day —
  keep implementation inside the pipeline, not side channels.

### 0122 — VoiceScript parse/merge/validate port (warn-and-ignore)

- Pattern: warn-and-ignore for fields the new backend can't honor (`engine`, `personality`,
  `effects_chain`) — parse into dataclasses so unknown YAML never fails, report via a WarnSink,
  never forward to the backend.
- Error fixed (pre-ship, draft): don't port voice-gen's 23-code language allowlist — OmniVoice's
  own `_resolve_language` validates a superset; porting the list would reject valid languages.
  Validate at the layer that actually owns the constraint.
- Gotcha: `yaml.safe_load` covers both JSON and YAML (JSON ⊂ YAML), but keep voice-gen's
  JSON-then-YAML branch order so error messages and the `[laugh]` fast path match exactly.

### 0123 — profile registry + OmniVoice backend adapter

- Error fixed (pre-ship, draft): don't build a custom transformers Whisper pipeline for the
  fidelity check — the model ships public `load_asr_model()`/`transcribe` (verified 2026-09-12).
  `OMNIVOICE_ASR_MODEL` env added as the override knob.
- Convention: no implicit cross-run voice cache — saved clone prompts are operator-managed `.pt`
  registry entries only (deterministic over implicit).
- Convention: profile registry is a committed `profiles.json` with documented placeholders only —
  no secrets, no operator-private audio paths in git.
- D4 profile fallback chain (segment → speaker → script default → `VOICEBOX_DEFAULT_PROFILE` →
  doc `metadata.voiceProfile`); unknown name fails loud with the name in the error.

### 0124 — audio concat, loudness dip, QC audit, MP3

- Pattern: QC parity over innovation — repetition detection, transcription-fidelity floor (0.15),
  and loudness-dip detection ported with voice-gen's thresholds so both backends are gated by the
  same bar.
- Pattern: `VOICE_GEN_MP3` truthy parse and ffmpeg `libmp3lame` transcode ported 1:1; missing
  ffmpeg or transcode failure → fail loud, no `--out` (never write a partial success artifact).

### 0125 — pipeline orchestration, verify-retry, coverage gate

- Error fixed (pre-ship, port): voice-gen's two nested retry loops collapse to one verify loop in
  omni-voice-gen — the inner loop was HTTP transport retry, and in-process generation has no
  transport. One inline exception retry preserves the transient-failure semantics. Port semantics,
  not structure.
- Gotcha: OmniVoice `generate()` has no seed kwarg — seed semantics become
  `torch.manual_seed(explicit)` before attempt 0 only; retries resample (diffusion decoding is
  stochastic by default). Verify API surface before porting flags.
- Gotcha: no server history id in-process → `generationId` = `uuid4().hex[:16]` per accepted
  render; keeps the metadata field shape stable for downstream consumers.
- Pattern: `VOICE_GEN_MAX_RUN_MS` budget is checked between segments, not per-chunk — a
  segment-granularity check can't leave a half-rendered segment.
- Pattern: seed pins attempt 0 only, so verify retries can escape a bad draw.

### 0126 — workflow `voice_generator` var + docs sync

- Convention: backend swap = one workflow var (`voice_generator`, default `voice-gen`); the
  generate state is otherwise plugin-name-agnostic (cache guard on `metadata.qc.passed`,
  `VOICE_GEN_MP3` env, error semantics). Defaults preserve production behavior; swap is per-run
  opt-in via `-v voice_generator=omni-voice-gen`.
- Scope discipline: `kk-solo-podcast.yaml` deliberately not touched — noted as a follow-up
  pattern, not drive-by scope.
- Convention (T3): the workflow var, the `docs/04_DESIGN.md` surface entry, and the design-satellite
  status flip (proposed → shipped) land in the same commit.

### Cross-cutting (wrapup 2026-09-13)

- Convention: first non-TypeScript plugin in the tree is an architectural decision — ADR-020
  records it; 03 gains the tree/module-table/stack/gate entries; the Python plugin owns its own
  quality gate (`make coverage`, per-file line AND function ≥ 90%) outside the Bun gates.
- Gotcha (deferred, recorded in ADR-020): `scripts/bundle-plugins.ts` Bun-bundles every staged
  entry to `dist/index.js` for a Node-only tree — a Python entry (bash wrapper + `src/*.py` +
  `profiles.json` + `uv.lock`) is not yet handled. Fix before the npm distribution must carry
  omni-voice-gen.
- Gotcha (doc drift found at wrapup): 04 §3's env table had no `VOICE_GEN_MAX_RUN_MS` row at all
  (voice-gen read it since D14) and no `OMNIVOICE_*` rows; shared vars
  (`VOICEBOX_DEFAULT_PROFILE`, `VOICE_GEN_FAIL_ON_QC`, `VOICE_GEN_MP3`) carried voice-gen-only
  scoping tags. When a second consumer ships, re-tag the shared env rows in the same commit.
- Pattern across the batch: drop-in replacement works because the contract, not the
  implementation, is the swap point — identical `--in`/`--out`, identical `metadata` shape
  (modulo `generator: "kk:omni-voice-gen"`), identical env knobs where semantics allow.
Wrapup complete: drift audit ran with detection evidence (clean across all four doc areas — the YAML was the drift, 0130 already repaired it to the documented spec); artifact written to `.spur/run/090c7494-ac85-49a1-a588-dd01f9a48e5b-wrapup-learnings.md`.

# Working learnings — wrapup run 090c7494 (batch: F8 kk-solo-podcast schema fix)

## 2026-09-14

### 0130 — Fix kk-solo-podcast.yaml shell-action schema (command: indent + options: null)

**Conventions**

- Spur state-machine shell actions are `{ kind: shell, options: { command: >- … } }` — `command` nests **inside** `options`, never as a sibling of `kind`. Canonical mirror: `plugins/kk/workflows/kk-itc.yaml:33-45`.
- The authoritative doc for this shape already existed at `docs/design/multi-root-plugin-discovery.md:19-31`; the fix was repairing YAML drift *to* the docs, so 00/03/04/design/* needed no edits. Check the spec before assuming doc repairs — the docs are often already right.
- Defect-only repairs (no new command/flag/config/schema/DTO) are T3-exempt: no ADR entry, no 04 sync obligation.

**Errors fixed**

- 8 `onEnter` shell actions carried `options:` valueless (→ `null`) plus `command: >-` as an unknown sibling field → 16 JSON-schema violations (8x `options: expected object, got null`, 8x `unknown field "command"`); workflow could not load. Fix: uniform +2-space re-indent of the `command:` line and every block-scalar content line, per action.
- Pre-existing defect: confirmed reproducing on the untouched main checkout, pre-dating commit `fcf4fda` — not caused by current F8 work. Provenance recorded in R4.

**Patterns**

- YAML re-indent safety: with a folded block scalar (`>-`), a uniform +2-space re-indent leaves the parsed string byte-identical. Safe nesting repairs keep `git diff` purely whitespace; verify via `git diff` line-count symmetry (108/108) plus the string-assertion tests (`kk-solo-podcast-workflow.test.ts`, `workflow-run-command.test.ts`).
- AC amendment protocol: when an AC asserts an unobservable (here: an `errorCount` field the CLI never emits) or an out-of-scope gate, amend it during the run to the verifiable contract — dated Q&A entry, rationale, and the residual filed as a follow-up task (0131) instead of leaving an unsatisfiable gate red.
- Task Design "Anti-patterns (do not implement)" block: enumerating forbidden edits (no rewrite/split/reorder/re-wrap, no `>-`→`|` switch, don't touch valid `agent.run`/operator-select actions) keeps a whitespace-only repair surgical through implementation and review.

**Gotchas**

- `spur workflow validate --json` emits `ok` / `valid` / `errors` — it has **no `errorCount` field**, ever. Parse the JSON fields, don't assert fields from memory.
- Validate's exit code is **not** schema validity: it is `!valid || hasError`, where `hasError` includes ADR-115 *composition* findings (content-measure gate, validate-only; spur-new `apps/cli/src/commands/workflow.ts:455`). "Schema-valid but exits 1" is a legitimate state when only composition debt remains — run/dry-run/continue never see composition findings (`workflow.ts:453`).
- Composition debt is repo-wide, not file-local: the untouched canonical mirror `kk-itc.yaml` also exits 1 on its own finding. Over-length shell actions (error >10 logical commands; warn >3) and prompts (>1000 chars) are tracked as task 0131, not fixed inside a no-behavior-change repair.
Wrapup complete. Drift report: two findings repaired in `docs/04_DESIGN.md` (§7 podcast-pub rows missing 0118's `PODCAST_PUB_BRIEF_MODE`/`PODCAST_PUB_ARTICLE_POST_PATH` env knobs and the briefMode timeline render) and `docs/design/podcast-pub.md` (§4.1 options bullet extended, postPath source pinned to `_14_publish-surfdash_result.json` per 0137) — committed as `61eb97a`. `docs/00_ADR.md` and `docs/03_ARCHITECTURE.md` audited clean (00 claims nothing about the show-notes flow; 03:205's deliverable claim still holds); `docs/design/kk-daily-ai-voice.md` was already synced in the fix commit. No task/feature corpus writes. Artifact written to `.spur/run/fc8fd3d4-3138-4444-8b10-9efd010acd6a-wrapup-learnings.md`.

## 2026-09-15 — task 0137 (fix the dead surfdash link in kk-daily-ai-voice show-notes)

**Gotcha — workflow states may only read artifacts from *preceding* states (time-travel bug).**
`dailyShowNotes` read `_17_publish_result.json`, but that artifact is written by the later
`publish` state (`plugins/kk/scripts/kk-workflow-stages.ts:877`, post-fix). At show-notes time it
never exists, so `PODCAST_PUB_ARTICLE_POST_PATH` was permanently empty. Fix: read the immediately
preceding `publish-surfdash` state's own artifact `_14_publish-surfdash_result.json` via
`firstPostPath(parsed, 'surfdash-pub')` (`kk-workflow-stages.ts:895`). Conventions: per-target
fan-out results land as `<runDate>_<seq>_<state>_result.json`; the merged result is `<seq 17>`
and is only for the publish/locales transition guards (`docs/design/kk-daily-ai-voice.md:70`).

**Error fixed — silent degradation masked the defect.** An empty `PODCAST_PUB_ARTICLE_POST_PATH`
degrades to the legacy title-slug footer by design (`show-notes.ts:128`, 0118's fallback), so the
pipeline stayed green while every episode carried a dead article link. Lesson: when a feature has
an engage-path/fallback pair, a regression test must pin the *engaged* path, not just the
fallback — green CI proves nothing about which layout ran.

**Pattern — regression tests assert the artifact source, not just the output.** Three runner-suite
tests in `apps/cli/tests/kk-workflow-stages.test.ts` (+82): (1) published surfdash target ⇒
timeline layout engages (`briefMode && postSlug` at `show-notes.ts:129`); (2) absent-or-failed
target ⇒ empty-string legacy fallback, never throws; (3) negative assertion — `show-notes` never
reads `_17_`. The "never reads X" test guards against re-introducing the time-travel on refactor.

**Convention — T3 same-commit docs and budget discipline held.** The fix commit updated
`docs/design/kk-daily-ai-voice.md` §5 in the same commit (two wording nits at :80, :89-92) and
kept the delegated `show-notes` action within the ADR-115 composition budget; the env-forwarding
shape (`PODCAST_PUB_TITLE/RUN_DATE/BRIEF_MODE/ARTICLE_POST_PATH`) was unchanged, so no ADR entry —
bugfixes restoring an existing contract don't justify one (T1).

## 2026-09-15 — wrapup doc-evolve repair (drift audit over 00/03/04/design)

**Drift found and repaired — SURFACE doc lagged the 0118 env surface.** `docs/04_DESIGN.md` §7
podcast-pub rows listed only `PODCAST_PUB_TITLE / RUN_DATE / ARTICLE_BASE_URL` and described the
legacy render only; the consumer has five env knobs
(`plugins/publishings/podcast-pub/src/index.ts:113-115`). Repaired both rows (+ `updated_at`) and
extended `docs/design/podcast-pub.md` §4.1 options bullet with
`PODCAST_PUB_BRIEF_MODE`/`PODCAST_PUB_ARTICLE_POST_PATH` and the `_14_` (not `_17_`) postPath
source. Committed as `docs(kk)` `61eb97a`.

**Clean — no drift elsewhere.** `docs/00_ADR.md` makes no claim about the show-notes artifact
flow (`rg` for show-notes/_17_/PODCAST_PUB → zero hits); `docs/03_ARCHITECTURE.md:205`'s "the
daily workflow artifact is unchanged" refers to the markdown deliverable through the declared
`operations["show-notes"]` path (0110 I3), which 0137 did not touch. `docs/design/kk-daily-ai-voice.md`
§4/§5 were already synced by the 0137 fix commit.

**Pattern — project convention: 04 content edits bump `updated_at` but not `version`** (matches
`53ce3e51`); satellite `docs/design/*.md` specs carry no frontmatter but are T3 surface — the
audit sweep must grep them, not just `04` (constitution lesson 2026-08-12).
Doc-evolve `wrapup` complete for task **0157**. Repairs are surgical, constitution-cited, and limited to the four named docs; no task/feature corpus written.

## Drift report (0157 blast radius)

| # | Doc | Code/shipped says | Doc said | Authority | Repair |
|---|-----|-------------------|----------|-----------|--------|
| 1 | `docs/04_DESIGN.md:56` | `fan-in` accepts `--plugins-root`/`--plugins-path` (0157 R3) | §1 summary line had no root flags (only §1.5 did) | §6.5 T3 | added `[--plugins-root <dir> \| --plugins-path <dir> …]` |
| 2 | `docs/04_DESIGN.md:99,307` | alias rejected by file identity, `dev`+`ino` (R1) | "aliasing the same path" (string) | §6.5 | reworded to "same file — identity, not path string" |
| 3 | `docs/04_DESIGN.md:393` | `TargetOutcomeSchema`/`AggregateResultSchema` + types are public kk-core exports (R11) | §4 export table omitted them | §6.5 T3 | added Zod-schema + type rows |
| 4 | `docs/04_DESIGN.md:640` | `kk stage` checkout fallback = module path, never cwd (R4) | "explicit checkout fallback `plugins/kk/...`" (cwd) | §6.5 | corrected to module-derived checkout root |
| 5 | `docs/04_DESIGN.md` frontmatter | edited 2026-09-24 by 0157 | `updated_at: 2026-09-17`, `version: 2.29.0` | §4.3 r3 | `2.30.0` / `2026-09-24` |
| 6 | `docs/03_ARCHITECTURE.md:144` | fan-in CLI shape | fan-in line had no root flags | §6.4 | added flags; added `--source` discovery clause (R3) |
| 7 | `docs/03_ARCHITECTURE.md:197` | identity-based alias guard (R1) | "aliasing rejected pre-mutation" | §6.4 r4 | named file identity |
| 8 | `docs/03_ARCHITECTURE.md:196` | kk-core `AggregateResultSchema` validation (R11) | "primitive metadata … exit 2" only | §6.4 r4 | named schema validation |
| 9 | `docs/03_ARCHITECTURE.md:303` | kk-core owns fan-out aggregate schemas | module row omitted them | §6.4 r4 | added to responsibility |
| 10 | `docs/03_ARCHITECTURE.md:389` | fan-in resolves plugins too | "shells `run\|fan-out`" | §6.4 | `run\|fan-in\|fan-out` |
| 11 | `docs/00_ADR.md` ADR-012 | fan-in honours the flags | B7 list named only run/fan-out/plugin | §6.1 r3 | dated `**Amendment — 2026-09-24**` |
| 12 | `docs/design/kk-cli-surface.md:84` | current surface | fan-in line had no root flags | §6.5 T3 | added flags |

**Checks run (deterministic):** `rg "kk executor fan-in"` across `00/03/04/design/*/AGENTS.md`; `rg "TargetOutcomeSchema|AggregateResultSchema"`; `rg "aliasing the same path"` → 0; `rg "explicit checkout fallback"` → 0; `git show 29bf6447` diff vs doc edits. **No residual drift found.**

**Deliberately not edited:** `docs/design/fan-in-and-fan-out-specification.md` §1.1/§1.2 — it uses the satellite convention (original text + dated correction block); 0157's dated correction already carries the flags. `AGENTS.md` — it names no `kk` flags, so T3's surface-block clause has nothing to sync.

**Reported, not repaired (pre-existing, needs operator call):** `kk stage` is a shipped top-level verb (0144) missing from `04` §1's command index, while ADR-011 R1 states first-layer nouns are "exactly `executor` and `plugin`". Deciding whether `stage` is a machine-facing orchestration seam (amend ADR-011, dated) or should be hidden is a governance call outside 0157.

**Verification:** `bun run lint` → exit 0 (biome + typecheck). `git status`: only the 4 doc files changed by me; the pre-existing `0156` task-file edit and untracked `.spur/context/answers/0156.yaml` were preserved untouched. Artifact written: `.spur/run/91c853eb-1aa1-4a49-8c54-7a5037176835-wrapup-learnings.md` (7734 bytes).

# Wrapup learnings — run 91c853eb-1aa1-4a49-8c54-7a5037176835

Task set (normalized capture `.spur/run/91c853eb-1aa1-4a49-8c54-7a5037176835-wrapup-tasks.json`): 0157.
Doc-drift repairs applied this wrapup: `docs/00_ADR.md` (ADR-012 dated amendment), `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md`, `docs/design/kk-cli-surface.md`.

## 2026-09-24 — 0157 · invoke input-deletion alias, fan-out duplicate publish, fan-in plugin roots + CLI hardening

### Conventions

- Same-commit doc sync (constitution T3 / §6.5) covers **every** surface index, not just the section the change touches. 0157 updated `04` §1.5/§1.6 + the fan-in/fan-out spec, but left four indexes stale: the `04` §1 summary CLI block, the `04` §4 `kk-core` public-export table, ADR-012's committed-surface verb list, and `docs/design/kk-cli-surface.md`. A new flag or schema must be grepped across `04`, `03`, `00`'s committed-surface lists, and `docs/design/*` in the same commit.
- Numbered-doc frontmatter is a contract (§4.3 rule 3): bump `version` (minor) and refresh `updated_at` on any substantive edit. 0157 edited `04` on 2026-09-24 but left `updated_at: 2026-09-17` — stale-frontmatter drift the audit catches.
- Design satellites (`docs/design/*`) keep original text and layer **dated correction blocks** at the top; do not rewrite historical §1.x tables in place. 0157's spec edit correctly added a dated correction instead of editing §1.2.
- ADRs are append-only (§6.1 rule 3). Extending an existing decision to a sibling verb is a dated `**Amendment (YYYY-MM-DD)**` block inside the entry, not a new ADR. 0157's fan-in root flags re-use ADR-012 R4/R6 → no new ADR, but ADR-012's shipped verb list needed the dated note.
- Keep one option registrar per executor verb, shared by the hidden aliases (R9) — prevents `--help` drift between `fan-out` and `fanout`.
- Wire formats belong in `@gobing-ai/kk-core` Zod schemas, not hand-written interfaces (R11).
- Shared code with a cross-package consumer goes to `kk-core`; `apps/cli` has no direct `zod` dependency, so a local schema there would force a new dependency (C3 placement decision).

### Errors fixed (root causes)

- **R1 — silent input deletion.** `path.resolve` is lexical: no case folding, no symlink resolution. On case-insensitive APFS or with a symlinked parent or `--out`, `--in` and `--out` differ as strings but are the same file, so the stale-output `unlinkSync` deleted the input before the child read it. Fix: compare file identity (`statSync().dev` + `.ino`, follows symlinks) behind an `existsSync` guard, before the clear. Root-cause class: a destructive-boundary "same path" guard must use file identity, never string equality.
- **R2 — duplicate dispatch.** Dedupe existed only in the `--retry-from` branch; the fresh path passed `opts.targets` straight through, so repeated `--target x` published twice, contradicting the function's own docstring ("exactly once per run"). Fix: `[...new Set(opts.targets)]` on the fresh path. A documented invariant needs a test on **every** branch that can violate it.
- **R3 — sibling-verb parity gap.** When `run`/`fan-out` gained the ADR-012 root flags (B7), `fan-in`'s `--source` discovery was left calling `discoverAllPlugins({})` even though a comment claimed it used "the same discovery entry point as runInvoke". Tests only exercised `KK_PLUGIN_PATH`, so the gap never failed. A comment asserting parity is not parity — grep every sibling verb that resolves plugins when adding a cross-cutting flag.
- **R4 — cwd-anchored trusted script.** `kk stage`'s dev-tier fallback used `resolve(STAGES_REL)` = current directory; tests `chdir`'d into the repo root, hiding it, and a planted `plugins/kk/scripts/kk-workflow-stages.ts` in cwd would be executed. Fix: anchor to `resolve(import.meta.dir, '../../..')` (CHECKOUT_ROOT). Never resolve a trusted script relative to cwd. Note: `bun build` keeps `import.meta.dir` a runtime expression equal to the bundle dir, so one anchor serves both `src` and `dist`.
- **R5 — copy drifted from its twin.** fan-in's source runner had a JSON-parse `try`; fan-out's original read never got it back-ported, so a plugin writing invalid JSON threw a `SyntaxError` that was caught per-target but named no plugin. Fix: one shared `readPluginJson`. When a read/parse block is copied between runners, back-port the hardening.
- **R6 — double newline.** `echoError` already appends `\n`; `commands/plugin.ts` added another, yielding blank lines between diagnostics. Know the writer's framing before adding newlines.
- **R10 — five duplicated zod-issue formatters** drifted apart (and caused R5's inconsistency). Fix: a single `formatIssues` in `apps/cli/src/plugin-output.ts`.
- **R11 — hand-rolled wire validation.** The aggregate wire format (spec §3.1) existed only as a TS interface; `readAggregateResult` hand-validated ~90 lines field by field while every other wire format used a kk-core Zod schema. Fix: `TargetOutcomeSchema`/`AggregateResultSchema` in kk-core; map the first Zod issue back to the legacy message tails so asserted substrings stay byte-identical.

### Patterns

- **Test-first red evidence per AC** on the pre-fix tree (`main@d4dd562d`), recorded as an AC → command → result table, then green after the fix.
- **Message-tail preservation across a schema migration:** `describeAggregateIssue` maps the first Zod `issue.path` (`root`, `targets.<i>.metadata`, `targets.<i>.*`, other) back to the exact legacy strings, so four existing assertions stayed green unedited. Migrate the validator, not the tests.
- **Surface-neutral refactor proof:** capture `--help` before/after and diff (R9 registrar refactor).
- **Static red/green counts via `rg`** for pure refactors (e.g. `function collect` 5→1, `'--plugins-root <dir>'` 4→3) — cheap deterministic evidence without a runtime test.
- **Trust-boundary strictness accepted:** a wrong-typed optional field (`url: 5`) in a prior ledger now rejects (exit 2) instead of being silently dropped, because the ledger is kk-written. No existing test relied on dropping, so no `.catch(undefined)` escape hatch was needed.

### Gotchas

- `path.resolve` ≠ file identity. `statSync` follows symlinks (`lstatSync` does not). `unlink` removes one name only, so a symlinked or hard-linked `--out` does not lose data but still aliases the write.
- A case-variant alias test is non-deterministic on case-sensitive Linux CI; the early-return `existsSync` guard keeps it green there while the symlink cases still fail on the old code.
- `rg -l "AggregateResult|TargetOutcome"` before moving the interfaces to kk-core — find every importer first.
- Coverage gate is ≥90/90 line/function aggregate; R11 reached 100% on the touched files.
- `spur task check` on a task with no `feature_id` emits an expected `L4.missing-feature-id` warning, not a failure.
- Project gate order: `bun run format` then `bun run gate` (format + build + lint + rules + tests).

### Wrapup-level lesson (doc drift)

The drift audit must diff the whole surface-index set, not just the section the implementing task edited: the `04` §1 summary block, `04` §4 public-export tables, `00` ADR committed-surface lists, and `docs/design/*` satellites. 0157 passed its own T3 check for §1.5/§1.6 and still left four stale indexes — "I updated the docs" is not the same as "every index that names the changed surface is current".

Open/pre-existing (reported, not repaired): `kk stage` is a shipped top-level verb (0144) absent from `04` §1's command index, while ADR-011 R1 says first-layer nouns are "exactly `executor` and `plugin`". Needs an operator call — treat `stage` as a machine-facing orchestration verb (amend ADR-011 with a dated note) or hide it. Not 0157-introduced, so left untouched.
**Verification & confidence**

| Claim | Confidence | Basis |
| --- | --- | --- |
| `voice_generator` is a dead var; `vdriver` is the live one, default `voicebox` | **HIGH** | `rg "voice_generator"` returns zero hits in `plugins/kk/workflows/*.yaml` and `plugins/kk/scripts/*.ts`; `kk-daily-ai-voice.yaml:25` reads `vdriver: "voicebox"`; `kk-workflow-stages.ts:968-972` holds the `VOICE_DRIVERS` map (read today) |
| Rename landed in commit `91ef8bc9`, 2026-09-17; default flipped 2026-09-20 | **MEDIUM** | Commit identified by `git log -S vdriver` (HIGH); the two dates come from the yaml's own `# 20260917` / `# 20260920` comments, not from commit timestamps |
| `gemini-tts` absent from `03` tree + module table and `04` §4 before this pass | **HIGH** | `rg "gemini"` over both files returned only the `04` env/design-index rows; `ls plugins/generations` confirms the dir exists |
| `processGeneratorIO` takes 5 params | **HIGH** | Signature transcribed from `voice-gen/src/index.ts:46` per §6.5 r4 |
| gemini-tts exports, deps, CLI flags in the new `04` section | **HIGH** | Transcribed from `package.json`, `plugin.json`, and `rg '^export'` over `src/*.ts`; `voice-create.ts:126-176` read directly |
| Cross-lingual consent failure, HTTP 500 semantics, model-agnostic stored voice | **MEDIUM** | Operator-run evidence recorded in task 0159 + `gemini-tts/README.md:66-70`; I did not re-run the live API, so this is sourced, not independently reproduced |
| ADR-023 already `Accepted` (no status drift) | **HIGH** | `docs/00_ADR.md:902` read directly |
| `03` module table missing 6 generations + 2 ingestions | **HIGH** | Set difference of `ls plugins/generations plugins/ingestions` against the table rows at `03:305-311` |
| Docs-only diff does not affect `bun run gate` | **MEDIUM** | Biome/tsc target TS sources and no doc file is in the lint/test path; I did not run the gate this pass |

## 2026-09-24

### 0158 — gemini-tts plugin: Gemini VoiceboxClient adapter over the voice-gen pipeline

- **Adapter, not port (ADR-023).** A second TTS backend costs one `VoiceboxClient` implementation
  when the pipeline already injects its client. The whole VoiceScript/verify-retry/loudness/speed/
  concat/QC/MP3 chain stayed voice-gen's; only three seam edits were needed: `exports { ".": "./src/index.ts" }`
  in `package.json`, `transcribe?` made optional on the interface, and a trailing `generator = 'kk:voice-gen'`
  param on `processGeneratorIO` stamped into `metadata.generator`. Contrast omni-voice-gen (F611),
  which had to port the pipeline to Python.
- **Optional interface methods need guarded call sites, not a null object.** `transcribe?` works
  because both call sites already used `typeof client.transcribe === 'function'`
  (`voice-gen/src/index.ts:261`, `qc.ts:228`). Check the guards exist *before* loosening the type.
- **Verify the live wire shape before designing around a fallback.** A live probe closed the
  transcription-response question (`steps[]` → `model_output` step → `content[{type:"audio"|"text"}]`),
  which deleted a planned "fall back to soft-skip" branch from the design. One probe removed a branch.
- **Error identity is bounded by what the caller can see.** The client is called per segment with no
  index, so the actionable error is a ≤30-char text excerpt plus HTTP status plus API message —
  not a segment number it cannot know. The feature AC was reworded to match reality rather than the
  other way round.
- **Don't duplicate a test that belongs to the shared layer.** MP3 transcode lives in voice-gen's
  `processGeneratorIO`; gemini-tts passes the default transcoder and adds no MP3 test.
- **Test-only imports belong in `devDependencies`.** `@gobing-ai/kk-core` is a devDep of gemini-tts
  (tests import `ContentSchema`/`Doc`); runtime code never imports it.
- **Gotcha — flaky gate vs. real failure.** The first `bun run gate` exited 1 on two unrelated 5 s
  timeouts in `apps/cli/tests/kk-itc-workflow.test.ts` (0149, 0152); both passed in isolation
  (1542 ms, 1969 ms). Re-run in isolation before treating a timeout as a regression of your diff.
- **Gotcha — bundled-layout path resolution.** `DEFAULT_PROFILES_PATH` resolves `../profiles.json`
  from `import.meta.url`, which is valid from both `src/` and the bundled `dist/` layout — but that
  must be verified in `apps/cli/plugins/generations/gemini-tts/` after `bun run build`, not assumed.
- **Pitfall — "R#" label namespace collision.** Test titles cited F612 *feature-scenario* IDs while
  the task file used its own R1–R7 (task R4 = feature R6), and `voice-gen.test.ts` now carries two
  different "R1" meanings. Pick one ID namespace per test file or add a mapping comment block.
- **Deferred with a named trigger.** A second retry/backoff implementation now coexists with
  voicebox-client's (Retry-After handling is Gemini-specific). Accepted under ADR-023; the upgrade
  trigger is a *third* backend → extract the pipeline into `packages/`. Likewise
  `processGeneratorIO` now has 3 trailing optional positionals — a 4th means switch to an options object.

### 0159 — gemini-tts replicated-voice creation helper and operator runbook

- **Cross-lingual consent pairing fails voice replication.** Google's verification model penalizes
  cross-lingual acoustic drift: the zh-CN source clip + en-US consent clip returns
  `Voice mismatch detected`. What replicates cleanly is one clean 10–30 s **en-US** recording of the
  consent statement passed as **both** `--source` and `--consent`; the resulting voice still
  synthesizes Chinese and English. The original zh-CN-only runbook was wrong on the shipped path.
- **Upstream returns 500 for what is a 400.** `POST /v1beta/voices` answers HTTP **500** when
  server-side validation rejects an argument or the consent pairing — so a 5xx from this endpoint is
  not automatically retryable-transient. Re-record both clips in one session and retry; Google AI
  Studio's replication UI is the manual fallback. This blocked R4 until the en-US pairing was found.
- **A stored replicated voice is not model-bound.** The same `voice_…` id rendered on both
  `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts` (verified live), closing a MEDIUM-confidence
  open question in the design — no second voice per model variant is needed.
- **Operator-bound identifiers are not repo data.** The created voice id is tied to the operator's
  Google project and a 1-year TTL, so it lives in `~/.config/kk/gemini-tts-profiles.json` with
  `GEMINI_TTS_PROFILES` pointing at it from `~/.config/kk/config.yaml`; the committed `profiles.json`
  keeps `voice_REPLACE_ME`, which fails closed with a remediation pointer.
- **Reuse the existing parser instead of writing a validator.** WAV validation reuses voice-gen's
  exported `parseWav` (`ParsedWav`: `audioFormat`, `numChannels`, `sampleRate`, `bitsPerSample`,
  `byteRate`, `dataBytes`; duration = `dataBytes.length / byteRate`) — no new audio code, no new dep.
- **A validation error must name the actual values.** `validateVoiceWav` reports the observed
  rate/channels/bits/duration, not just "invalid WAV" — the operator fixes it with one ffmpeg call.
- **Gotcha — Voicebox discovery path.** The consent clip is a cloned-voice *profile*, not a history
  entry, and `GET /history` returns 500 on the current build. Use
  `GET /profiles` → match by name → `GET /profiles/{id}/samples` → `GET /samples/{sample_id}`.
- **Secret hygiene in an operator runbook.** Key read from env (or piped out of `config.yaml` into a
  shell var without echoing); never printed, never written to a file, never in task evidence; error
  paths redact it. Biometric source/consent clips go to a scratch dir outside the repo.

### 0160 — Wire vdriver gemini into kk-daily-ai-voice and sync docs

- **A well-placed map turns a backend into a one-line change.** Adding `gemini: 'gemini-tts'` to
  `dailyGenerate`'s `VOICE_DRIVERS` is the entire wiring: the same
  `kk executor run <plugin> --in <docs> --out <content>` call serves all three drivers, and
  downstream stages already read `metadata.audioPath` / `mp3Path` / `qc`. Unknown aliases still fail
  loud, now listing `gemini`.
- **Ship the selector, defer the default.** The default `vdriver` stays `voicebox`; flipping it needs
  an operator listening A/B (deferred I7). New capability behind an opt-in alias, no behavior change.
- **Integration tests can front-run the real plugin.** The matrix test uses a fake `kk` shim, so 0160
  only needed 0158's `metadata.generator` tag to exist — the shim emits `kk:gemini-tts`, mirroring
  the ominivoice branch. Test-shim parity is what decoupled the two tasks.
- **Generalize the lookup, not the assertion.** Adding a driver to the `[vdriver, qcPassed]` matrix
  meant replacing two hardcoded expectations with the same `{voicebox, ominivoice, gemini}` lookup
  the shim uses — otherwise every new driver edits three places.
- **Feature status is tool-owned.** The F61x voice-driver family has no `docs/05_FEATURES.md` rows;
  status lives in the spur-generated `docs/features/INDEX.md`. Update it with
  `spur feature update F612 <status>`, never by hand-editing `05` or `INDEX.md`.

### Wrap-up doc sync (00 / 03 / 04 / docs/design)

- **Recurrence — a new shipped plugin package is T3 surface (3rd time: zenn-pub/qiita-pub 2026-08-12,
  web-search 2026-08-13, gemini-tts now).** `plugins/generations/gemini-tts` shipped with env rows
  and a design-index status in `04`, but no `03` tree entry, no `03` module-boundary row, and no
  `04` §4 package/export section. The env table is the part people remember; the package section and
  the architecture tree are the part that rots. Sync all four in the shipping commit.
- **A shared-function signature change is T3 surface too.** `processGeneratorIO` gained a 5th
  parameter in 0158 while `04`'s export row still documented four — a signature is transcribed from
  the registration (§6.5 rule 4), and adding a param counts.
- **Renaming a workflow var leaves a long tail.** `voice_generator` → `vdriver` (commit `91ef8bc9`,
  2026-09-17) plus the 2026-09-20 default flip back to `voicebox` never reached the docs: the dead
  name survived in `00` (ADR-020's 2026-09-13 amendment), `03:311`, `04:569-570`, `04`'s design-index
  workflow row, `docs/design/kk-daily-ai-voice.md` ×2, and `docs/design/omni-voice-gen.md`. Repaired
  by a new dated ADR-020 amendment (append-only — history is never rewritten) then the derived docs.
  When a var is renamed, grep the *old* name repo-wide in the same commit; an alias-valued var is a
  second break (values changed from plugin names to aliases, not just the key).
- **A design doc's operator runbook is a claim, not a fact, until someone runs it.** `gemini-tts.md`
  §4 prescribed a zh-CN consent clip; the operator run proved that path fails. Research/design
  satellites need the same post-run sync as code surfaces — updated §4 with the same-language
  constraint, the HTTP 500 behavior, the AI Studio fallback, and the model-agnostic stored voice.
- **Open, out-of-scope drift (noted, not repaired here):** `docs/03_ARCHITECTURE.md`'s module-boundary
  table is missing 6 shipped generations (`core-facts-gen`, `daily-article-gen`, `episode-plan-gen`,
  `image-gen`, `news-report-gen` — `gemini-tts` added this pass) and 2 ingestions (`horizon-ingest`,
  `last30days-ingest`); the dead `voice_generator` name also survives in
  `plugins/generations/omni-voice-gen/README.md` and in the tool-owned `docs/features/F611_*` corpus.
  Both need their own task — the README is outside this pass's doc scope and feature corpus is
  CLI-gated.
Wrapup done. One drift repaired, three named docs verified clean, artifact written.

**Repair:** `docs/04_DESIGN.md` — `version: 2.31.0 → 2.32.0`, `updated_at: 2026-09-24 → 2026-09-25`. Root cause: `e46a5596` (0163) edited the body (new `kk stage daily-cover` row, delegated-action count 20→23) but left the frontmatter untouched — §4.3 rule 3 violation.

**Clean (no delta):** `00_ADR.md` (0163 is a feature impl, not a decision — no ADR entry owed), `03_ARCHITECTURE.md` (new code lives inside existing modules), `docs/design/kk-daily-ai-voice.md` (already synced in-commit), preset inventory (no doc enumerates presets).

**Deliberately untouched:** the gap-analysis snapshot (§4.2 — records, don't govern) and `docs/features/F61_*.md` (tool-owned) both still say `wt-image-cover`; that is correct history, not drift. Reported out-of-scope: `docs/05_FEATURES.md:90-91` L/L1 rows are stale (last edited 2026-09-22) — T4 sync owed by `spur feature sync`.

**Verification:** `bun run lint` exit 0; `bun run test` 1379 pass / 0 fail, exit 0. `git status`: only `docs/04_DESIGN.md`.

Artifact: `/Users/robin/xprojects/knowledge-kit/.spur/run/e57eb897-d9a2-436d-977e-92de57474039-wrapup-learnings.md` (9590 bytes).

Doc-evolve `wrapup` complete for task **0163** (F614). Repairs are surgical, constitution-cited, and limited to the named docs; no task/feature corpus written.

## Drift report (0163 blast radius)

| # | Doc | Code/shipped says | Doc said | Authority | Repair |
|---|-----|-------------------|----------|-----------|--------|
| 1 | `docs/04_DESIGN.md` frontmatter | body edited 2026-09-25 by `e46a5596` (0163) | `version: 2.31.0`, `updated_at: 2026-09-24` | §4.3 r3 | `2.32.0` / `2026-09-25` |
| 2 | `docs/04_DESIGN.md:649` | `kk stage daily-cover <work_dir> <run_date> <plugins_path> <provider> <model>` shipped, pinned `daily-news-cover` × `daily-news` | row present (added in `e46a5596`) | §6.5 T3 | no delta |
| 3 | `docs/04_DESIGN.md:679` | kk-daily-ai-voice delegates **23** stage actions | "twenty-three" present | §6.5 T3 | no delta |
| 4 | `docs/03_ARCHITECTURE.md` | new code lives inside existing modules (`plugins/kk/scripts/kk-workflow-stages.ts`, `plugins/generations/image-gen/presets/`) | no cover/image-gen/preset claims to contradict | §6.4 r4 | no delta |
| 5 | `docs/00_ADR.md` | 0163 is a feature implementation, not a cross-cutting decision or a reversal | no cover/image-gen claims | §6.1 T1 | no delta — no ADR entry owed |
| 6 | `docs/design/kk-daily-ai-voice.md` | cover row, diagram node, artifacts section, `wt-image-cover` removal all match the YAML + stage | updated in `e46a5596` | §4.2 | no delta |
| 7 | preset inventory | 4 formats (`cover`, `daily-news-cover`, `free`, `illustration`), 11 styles (incl. `daily-news`) | no doc enumerates presets | — | no delta |

**Checks run (deterministic):** `git log -1 --format='%ci' -- docs/04_DESIGN.md` → 2026-09-25 vs frontmatter `2026-09-24`; `git show e46a5596 -- docs/04_DESIGN.md` → body-only hunk, frontmatter untouched (root cause); `rg "daily-cover" docs/ --glob '!docs/tasks/**' --glob '!docs/features/**'`; `rg "cover|image-gen" docs/03_ARCHITECTURE.md`; `rg "cover|image-gen|daily-news" docs/00_ADR.md`; `ls plugins/generations/image-gen/presets/{formats,styles}/`; `rg -ln "daily-news|presets/styles|presets/formats" docs/`; `rg -n "case '(daily-cover|daily-cover-normalize)'" plugins/kk/scripts/kk-workflow-stages.ts`; `git log -1 --format='%ci' -- docs/00_ADR.md docs/03_ARCHITECTURE.md` → 2026-09-24, matching their frontmatter; `git show 85a7e5da -- docs/04_DESIGN.md` → prior wrapup bumped `2.30.0 → 2.31.0` and set `updated_at`, confirming the convention. **No residual drift.**

**Deliberately not edited:** `docs/design/kk-daily-ai-voice-gap-analysis.md:34,60` — dated Task-0088 research companion; §4.2 makes working-layer docs records that do not govern, immutable once concluded except dated corrections. Its `wt-image-cover` / "cover **missing**" lines were true at authoring time; rewriting them would falsify the snapshot. `docs/features/F61_daily-ai-news-end-to-end-pipeline-wayfinder-map.md:54,63` — tool-owned corpus (§4.2/§3), never raw-edited; its `wt-image-cover` references are historical recon notes. `AGENTS.md` — it names no `kk` command surface, so T3's surface-block clause has nothing to sync. `docs/design/kk-itc-end-to-end.md` — carries frontmatter but was not touched by 0163.

**Reported, not repaired (outside the requested write scope):** `docs/05_FEATURES.md:90-91` — the `L` / `L1` rows still read "7 tasks `0092`–`0098`" and 🔧 active, predating the F612/F613/F614 children; `05` was last edited 2026-09-22 (`4be68cfe`) with `updated_at: 2026-09-17`. The T4 status sync is owed by the harness (`spur feature sync`) or a `05`-scoped pass, not by this doc-evolve run.

**Verification:** `bun run lint` → exit 0 (Biome 2.5.5 + typecheck, every workspace `code 0`). `bun run test` → **1379 pass / 0 fail** across 86 files, exit 0. `git status`: only `docs/04_DESIGN.md` modified.

---

# Wrapup learnings — run e57eb897-d9a2-436d-977e-92de57474039

Task set (normalized capture `.spur/run/e57eb897-d9a2-436d-977e-92de57474039-wrapup-tasks.json`): **0163**.
Doc-drift repairs applied this wrapup: `docs/04_DESIGN.md` (frontmatter `version` / `updated_at`, §4.3 rule 3).

## 2026-09-25 — 0163 · Daily cover: lead-item subject brief rendered through pinned daily-news presets

### Conventions

- **Agent supplies words; checked-in files own the look.** The F613 → F614 family pattern: the model writes exactly one short string (`subject`), while format, style, palette, composition, provider and model are file-pinned (`presets/formats/daily-news-cover.yaml` × `presets/styles/daily-news.yaml`, `cover_provider` / `cover_model` vars). New work on this pipeline keeps the model's surface at one field.
- **A new image style is two preset files, not a plugin or a module.** `presets/formats/<name>.yaml` + `presets/styles/<name>.yaml` under the existing `image-gen` generator — no new package, no new plugin, no `04` module row. Reuse before create.
- **New stage verbs get a `04` §6 table row pointing at the owning design spec** — not a new design doc. 0163's `kk stage daily-cover` row cites `docs/design/kk-daily-ai-voice.md`, which stayed the single owner and was extended in place (purpose line, diagram node, artifacts section).
- **ADR-115 error tier caps workflow agent prompts at ≤1000 chars**, and a test asserts it (`['cover', 1000]`). The brief prompt measured 598 chars. Terse prompts are the enforcement mechanism, not a style preference.
- **Provider/model enter the envelope only when non-empty** — omit rather than send `''`, so image-gen's own default resolves; both paths are tested.

### Errors fixed (root causes)

- **Artifact lookup was coupled to a filename, not the manifest.** `coverNormalizeBody` looked for `content-cover-01.{png,jpg}`; image-gen actually names artifacts after the format preset (`content-daily-news-cover-01.<ext>`). Any format change silently broke normalize. Root-cause fix: read `metadata.images[0].path` from `2-cover/content.json` and fail loud (`cover normalize: no image artifact in 2-cover/content.json`) when the manifest or path is missing. A hard-coded artifact name is a latent break waiting for the next preset rename — read the contract's manifest instead.
- **Frontmatter bookkeeping skipped while the body was synced.** `e46a5596` edited `docs/04_DESIGN.md`'s body (new stage row, delegated-action count 20 → 23) but left `version: 2.31.0` / `updated_at: 2026-09-24` — a §4.3 rule 3 violation, repaired here to `2.32.0` / `2026-09-25`. The T3 same-commit rule gets remembered for the body and forgotten for the frontmatter; check both.
- **`docs/design/kk-daily-ai-voice.md` still described the retired `wt-image-cover` skill path.** The cover state had moved to `agent.run` brief → `kk stage daily-cover`; the spec's cover row, diagram node and artifacts line were corrected in the same commit. A retired surface must be swept out of every spec that named it.

### Patterns

- **Fallback-with-reason, never a failed run, for model output.** `coverBrief` validates in a fixed order — missing-brief → invalid-json → no-subject → subject-cap — logs `cover brief: fallback (<reason>)` to stderr, and emits `vars: {}` so the format's `default` subject renders. `onError: continue` on the `agent.run` mirrors that at the workflow layer.
- **Degraded model input ≠ degraded transport.** A bad or missing brief falls back and the cover still generates; a *provider* failure still fails the stage (exit 3, covered by a test). Keep the two failure classes distinct.
- **The preset's `default` is the fallback payload.** Pinning `subject.default` in the format file is what makes the empty-`vars` path produce a usable image in the same style — the fallback lives in the preset, not in a code branch that picks a scene.
- **Shipped-preset inventory is test-pinned.** `image-gen/tests/presets.test.ts` asserts the shipped format/style set and that `daily-news-cover` × `daily-news` composes with a single `subject` var plus the negatives. Adding a preset means extending that list; inventory drift fails the suite instead of shipping silently.
- **Prompt bans double as look stability.** Banning style/color/lighting/composition words and text/letters/logos/real people in the brief prompt keeps the prompt short *and* stops the model from fighting the preset.

### Gotchas

- **Prose counts rot.** `04` §7.1's "kk-daily-ai-voice's twenty delegated actions" became "twenty-three" by hand when the cover state gained steps. Every stage addition is a T3 obligation on that sentence — prefer a pointer over a number, or accept the maintenance.
- **A dated research doc is not drift.** `docs/design/kk-daily-ai-voice-gap-analysis.md` still reads "cover **missing**" / "`wt-image-cover` skill", and that is correct history: §4.2 makes working-layer docs records, immutable once concluded except dated corrections. Do not "fix" a snapshot.
- **`docs/features/*` is tool-owned** — the F61 map's stale `wt-image-cover` recon notes must not be raw-edited; they age out with the feature file's own lifecycle.
- **Nothing enforces doc frontmatter.** `.spur/rules/` covers structure/surface/quality/boundary but no rule checks `updated_at` / `version`, so the §4.3 contract is memory-enforced — which is why it drifted twice (0157, 0163). A frontmatter-check rule is the systemic fix if this recurs a third time.
- **Live visual dogfood is operator-owned.** 0163 shipped the deterministic path; the look needs a real image backend and human judgment, so step 7 (dogfood) was scoped post-merge and the two preset YAML files are the only knob.

### Operator directives

- **2026-09-25 — image generation goes through kk config.** When generating images (esp. daily-news-cover × daily-news), use the kk path (`kk executor run image-gen`), which resolves provider/env from `~/.config/kk/config.yaml` (currently Minimax `image-01`). Harness image tools (image_gen/generate_image = Grok/Antigravity) bypass that config — do not use them for kk pipeline artifacts. Multi-engine + runtime fallback is the acknowledged next step (0103 AUTO_ORDER covers selection-time only).
## Drift repaired (5 files, all in the authorized scope)

Ran `sp:doc-evolve` drift-audit (§7) on `00`, `03`, `04`, `docs/design/*` for batch WBS **0169**. Task corpus (`docs/tasks/*`, `docs/features/*`) untouched — the modified files there are the harness's own writes.

| # | Doc | Code/reality | Doc said | Repair |
|---|---|---|---|---|
| 1 | `docs/design/generator-plugin-specification.md:57` | 0169 validates the **whole** anchor plan pre-provider, on paid **and** dry-run | 0107 wording (per-image, paid only) | Dated 0169 amendment; fixed stray `..` |
| 2 | `docs/design/remaining-wt-publish-harvest.md:3` | E7 ✅ done (0141–0147) | "accepted design — not yet built" | → shipped |
| 3 | `docs/00_ADR.md:368` | Browser drivers shipped (E7) | `Accepted (design)` | → `Accepted (shipped — E7)` |
| 4 | `docs/00_ADR.md` (ADR-011) | `kk stage` is a registered top-level noun (`1eb6c8d6`, 2026-09-18) | "exactly `executor` and `plugin`" | New dated amendment (R1 amended, not superseded) |
| 5 | `docs/03_ARCHITECTURE.md` tree | 27 real plugins | 14 absent from tree | Added, sourced from `plugin.json` |
| 6 | `docs/03_ARCHITECTURE.md` module table | 27 real plugins | 7 absent | Added with deps from manifests |
| 7 | `docs/03_ARCHITECTURE.md:224` | `kk stage` noun | not mentioned | Added note |
| 8 | `docs/03_ARCHITECTURE.md:359` | F41 ✅ done | "accepted design — F41" | → shipped |
| 9 | `docs/04_DESIGN.md:40` | E7 ✅ done | "accepted design (E7)" | → shipped |
| 10 | `docs/04_DESIGN.md` §3 | image-gen seam vars + shared browser-profile var | absent | 4 rows added |
| 11 | `docs/04_DESIGN.md` §1 | `kk stage` shipped | no §1 entry | New §1.8 (signature from `stage.ts`) |

Frontmatter versions bumped per §4.3 r3: `00` 1.27.0→1.28.0, `03` 2.26.0→2.27.0, `04` 2.33.0→2.34.0.

**Deliberately not flipped** (verified still true): `03`'s "generator input dispatch (accepted design — not yet built)" — `GeneratorInputSchema`/`BriefSchema`/`accepts` are genuinely unimplemented. `ADR-115` in `docs/design/*` is Spur's ADR, not a missing local one.

**Verification:** `bun run lint` (Biome 2.5.5 + typecheck) all workspaces exit 0 · `bun run test` **1393 pass / 0 fail** (86 files) · coverage lines 97.98% / functions 97.91% (threshold 90%) · post-repair drift re-run: 0 missing plugins in tree/table, 0 code `KK_*` vars missing from `04` §3.

Artifact written: `/Users/robin/xprojects/knowledge-kit/.spur/run/3e8e18d4-4c9f-4b5d-97f5-21eb0f9c90ad-wrapup-learnings.md`

# Wrap-up learnings — knowledge-kit, 2026-09-25 (batch WBS 0169)

## 2026-09-25 · 0169 — image-gen validates illustration anchors before the first paid call

### Conventions

- Pre-spend validation belongs in the "fail before any provider work" block: after
  `composePrompts` + the budget-cap check and before `resolveProvider`
  (`plugins/generations/image-gen/src/index.ts:203-206`). One call site there covers the paid
  branch **and** the `KK_IMAGE_DRY_RUN=1` preview branch, instead of only the branch that spends.
- Validate the whole plan, not the item about to be spent. `assertAnchorPlan` checks every
  `metadata.positions` anchor up front — present, occurring exactly once in the source body, and
  resolving to non-overlapping ranges — rather than per-image inside the loop.
- Reuse existing error strings verbatim when strengthening a check; add new text only for genuinely
  new conditions. Callers and skills match on those strings.

### Errors fixed

- The anchor check was coupled to the insertion step, so it ran **after** `provider.generate` had
  already spent for the preceding images — a malformed plan cost money before failing. Root cause:
  reusing the same `body.split(anchor)` inside the loop, so the check could only exist where bytes
  already existed.
- A dry run skipped the anchor check entirely, so a doomed plan could survive operator spend
  confirmation.
- Task 0107's Solution recorded "validates the anchor occurs exactly once before spending provider
  work" while the code checked after `generate`. The stale claim in a `done` task shipped the
  defect: a done task's prose is not evidence — read the code.

### Patterns

- Keep the in-loop check as a documented backstop for the **spliced** body (the inserted reference
  text is only known after `generate`), and name the pre-spend plan check as the real gate:
  `// Re-check against the spliced body; the pre-spend plan check is assertAnchorPlan (0169)`.
- Prove the money boundary by counting resolver calls (`resolveCalls`), not just by asserting no
  output file — `resolveCalls === 0` is what "never selected the provider" actually means.
- Red-first table test: 7 malformed plans × `{ paid, dry-run }` = 14 cases in one table; confirm the
  table fails before the fix and passes after.
- Mark a deliberate complexity ceiling with a `ponytail:` note and its bound
  (`// ponytail: O(n²) pair scan; n ≤ maxImages (default 4), so sorting is not worth it`).

### Gotchas

- A new pre-provider gate invalidates fixtures whose data was never valid input: two existing
  fixtures used `body: 'article'` / `body: 'x'` with the anchors absent. Fix the fixture data; never
  weaken the gate to keep a fixture green.
- Verification fingerprints hash task+feature content, so ticking AC checkboxes changes the
  fingerprint and the receipt must be re-stamped.

## 2026-09-25 · 0169 (wrapup doc-sync) — key-doc drift repaired

### Conventions

- A shipped first-layer CLI noun is a T1 surface for `00`, not just `04`: `kk stage` shipped
  2026-09-18 (`1eb6c8d6`) and its docs-sync commit touched only `04_DESIGN.md`, leaving ADR-011's
  "exactly two first-layer nouns" and `03`'s CLI-nouns section false until this audit.
- `docs/design/*` satellites and their status labels are T3 surface: `remaining-wt-publish-harvest.md`
  still read "accepted design — not yet built" while E7 was `done`, and ADR-008's 2026-09-17 browser
  amendment stayed `Accepted (design)` after the drivers shipped.
- A substantive edit to `00`/`03`/`04` bumps `version` (minor) and refreshes `updated_at` in the same
  edit (constitution §4.3 rule 3).

### Errors fixed

- `03`'s System-shape tree was missing 14 real plugins and its module table 7; `04` §3 omitted
  image-gen's runtime seam env vars (`KK_IMAGE_MAX_IMAGES`, `KK_IMAGE_DRY_RUN`,
  `KK_IMAGE_PRESET_PATH`) and the shared `KK_BROWSER_PROFILE_DIR`; `04` §1's CLI inventory had no
  `stage` entry. Every repair was transcribed from `plugin.json`, manifests, and command
  registrations — never from memory.

### Patterns

- Detect tree/table completeness mechanically: diff the real `plugins/<kind>/*` directory listing
  against the doc text in a script, then repair. A doc that claims a complete inventory is
  drift-checkable that way, and the re-run afterwards is the zero-finding evidence.
- A one-sentence contract amendment belongs in the owning satellite spec
  (`generator-plugin-specification.md`), dated and task-cited, rather than a new design doc.

### Gotchas

- `03`'s "generator input dispatch (accepted design — not yet built)" is **correct** —
  `GeneratorInputSchema` / `BriefSchema` / manifest `accepts` are still unimplemented. Never flip a
  "not yet built" label without checking the code.
- `ADR-115` references inside `docs/design/*.md` are **Spur's** ADR, not knowledge-kit's. They are
  not broken links to a missing local ADR.

## Verification (2026-09-25, batch 0169)

- `bun run lint` — Biome 2.5.5 check + typecheck, all workspaces exit 0.
- `bun run test` — 1393 pass / 0 fail across 86 files; coverage lines 97.98%, functions 97.91%
  (threshold 90%).
- Post-repair drift checks re-run: 0 plugins missing from `03`'s tree, 0 missing from its module
  table, 0 code `KK_*` vars missing from `04` §3.
# Working learnings — batch runall-d6-4440 (feature D6, tasks 0164–0166, 2026-09-25)

## Inline-host proof bracket (the expensive lesson)

- **`proof.fingerprint` has no CLI surface.** The pipeline action resolves to
  `computeProofInputFingerprint` / `readProofInputContents` in the engine
  (`packages/app/src/workflow/proof-input-fingerprint.ts`, spur checkout). The project's
  `plugins/sp/scripts/inline-run-setup.ts` does **not** implement `--fingerprint` (it only takes
  `--run-id/--file`). An inline host must call the engine module directly — a ~10-line bun runner
  (`computeProofInputFingerprint({cwd, taskContent, featureContent})`, both filesystem/executor
  params defaulting to `createNodeFileSystem()`) reproduces the action exactly.
- **Record-stage writes split into two classes (0166, measured):** backfilling `### Solution` and
  `### Testing` at record time does **not** move the digest (R6 scopes the fingerprint to
  Background/Requirements/AC/Design/Plan) — verified: same `sha256:c8597aa0…` before and after.
  Ticking Requirements/AC **checkboxes does** move it (0164/0165 measured a new digest after the
  flip). So an inline host either ticks boxes *before* the quality-gate capture, or re-captures and
  rebinds the verdict proof block afterwards (R4 re-capture pattern).
- `spur task record` has no checkbox flag: ticking boxes is `spur task update <wbs> --section
  Requirements|"Acceptance Criteria" --from-file <file>`; the record→done guard is
  `spur task check <wbs> --as done`, which fails on open boxes.

## CLI failure modes worth keeping

- **Task section headings are `### …` (h3).** An `awk '/^## Solution$/'` extractor yields an empty
  file and `spur task update --section Solution` fails closed with `[invalid-solution] Solution must
  contain at least one file:line citation` — a good guard, but the symptom reads as "my section was
  rejected" rather than "my extractor was wrong".
- **`spur task check <wbs> --as done` is the honest completion gate**: it projects Plan/AC
  checkboxes onto the done target, so open boxes fail *before* the transition.

## Delegation

- **A rate-limited subagent can still have landed its artifact.** The 0166 verify dispatch returned
  `failed (rate_limit_error 1308)` yet `.spur/run/0166-verify-answer.txt` was complete (42 lines,
  `Verdict: PASS`, full traceability). Check the declared `answerFile` before re-dispatching — the
  failure was in the summary reply, not the work.

## Batch isolation

- **`git merge --ff-only` is the tripwire that catches a moving base.** While the D6 worktree ran,
  the invoking tree advanced 9 commits from parallel sessions (E8 xhs-images, E61 podcast,
  0167/0168) and held another writer's 8 staged paths. The ff-only merge failed by construction —
  correct outcome is **retain** (worktree + branch + marker `retained`), never force or rebase onto
  another writer's dirty tree.
- Per-task commits were **not** separable here: 0164/0165/0166 hunks interleave in
  `plugins/generations/image-gen/src/providers/types.ts`, so the batch landed as one commit
  (`16d985e3`) naming all three tasks. Worth flagging against the project's "commit per task"
  convention when a later wrap reads the history.

## Feature D6 shape (useful for the next fallback-ish feature)

- 0164/0165 are pure code+test (no CLI/config surface → no `docs/04_DESIGN.md` row owed);
  0166 owns the surface (`metadata.imageGen.fallback`, `metadata.attempts`, `cover_fallback` var)
  and carried the T3 doc rows in the same change set (`docs/04_DESIGN.md:663-664`,
  `docs/design/kk-daily-ai-voice.md:67`).
- `resolveFallbackOrder` keeps the requested provider first and consults `skipReason` for
  candidates only, so the order is never empty — that is the invariant 0166's exhaustion error
  (`all providers failed for image <n>: …`) depends on.

Repaired documentation drift across `docs/00_ADR.md`, `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md`, and `docs/design/remaining-wt-publish-harvest.md` per project constitution rules (§6.0, §6.1, §6.4, §6.5, §7), without touching the task or feature corpus. Extracted working learnings for tasks 0167 and 0168 and written the artifact to `.spur/run/7bcd766d-c3ae-4023-9394-81e855fb44ae-wrapup-learnings.md`.

### Drift Repairs Summary

1. [docs/00_ADR.md:947](file:///Users/robin/xprojects/knowledge-kit/docs/00_ADR.md#L947):
   - Flipped ADR-024 status from `Accepted (design)` to `Accepted` following completion and delivery of Feature E8 (tasks 0167 and 0168). Bumped frontmatter version `1.28.0` → `1.29.0` ([docs/00_ADR.md:6](file:///Users/robin/xprojects/knowledge-kit/docs/00_ADR.md#L6)).
2. [docs/03_ARCHITECTURE.md:56](file:///Users/robin/xprojects/knowledge-kit/docs/03_ARCHITECTURE.md#L56), [114](file:///Users/robin/xprojects/knowledge-kit/docs/03_ARCHITECTURE.md#L114), [354](file:///Users/robin/xprojects/knowledge-kit/docs/03_ARCHITECTURE.md#L354):
   - Updated system shape tree and module boundary table to reflect `xhs-pub`'s driver as `browser/script (Xiaohongshu) (E7/E8)` instead of `browser/agent`.
   - Updated section heading `### XHS image-card path (ADR-024)` dropping the unbuilt design tag, and updated the narrative to record that task 0167 replaced the `sessionReady` stub with the Playwright script driver. Bumped frontmatter version `2.27.0` → `2.28.0` ([docs/03_ARCHITECTURE.md:6](file:///Users/robin/xprojects/knowledge-kit/docs/03_ARCHITECTURE.md#L6)).
3. [docs/04_DESIGN.md:672](file:///Users/robin/xprojects/knowledge-kit/docs/04_DESIGN.md#L672):
   - Added `docs/design/xhs-image-cards.md` specification row to §6 Design specifications table covering the shipped card skill, presets, Content image array, and script-driver publish flow. Bumped frontmatter version `2.34.0` → `2.35.0` ([docs/04_DESIGN.md:6](file:///Users/robin/xprojects/knowledge-kit/docs/04_DESIGN.md#L6)).
4. [docs/design/remaining-wt-publish-harvest.md:49](file:///Users/robin/xprojects/knowledge-kit/docs/design/remaining-wt-publish-harvest.md#L49):
   - Recorded the E8 / ADR-024 script driver override for `xhs-pub` in the per-channel policy table.

---

# Working Learnings: 0167, 0168

## 2026-09-25 — Task 0167: Publish ordered XHS card images as a real draft or explicit live post

### Conventions
- **Driver policy for deterministic CMS**: Default to `driver: 'script'` for channels where automated file uploads and UI confirmations provide deterministic evidence. Reserve `agent` driver only for flows where an LLM agent interacts with rich text editors that lack a reliable script surface.
- **Fail-loud step naming**: Wrap all post-open browser operations in an `act()` wrapper with step names so that failure paths emit structured `ok: false` Results naming the exact failed step instead of unhandled exceptions or generic errors.

### Errors Fixed
- **Playwright locator set count vs single locator**: Calling `locator(sel).first().count()` returns 0 or 1, not the full matching set count. Fixed thumbnail count check to use set-level `locator(sel).count()` to accurately verify that all N uploaded card images are rendered.
- **Browser leak on failure**: Raw exceptions before context teardown risked orphaned browser instances. Fixed by ensuring `close()` runs in a guaranteed `finally` block on every code path.

### Patterns
- **Structural page seam for browser testing**: Decouple browser transport logic from Playwright by defining a minimal structural `XhsPage` interface (methods: `goto`, `locator`, `setInputFiles`, `url`, `close`). This allows 100% offline fake-page testing with mockable UI events and injected step/login timeouts without relying on real browser spin-up in unit tests.
- **Pre-browser validation barrier**: Run pure validation (`validatePublishInput`) on image file paths (must exist, must be absolute, extensions in `.png`/`.jpg`/`.jpeg`/`.webp`), non-empty image lists, and valid `publishStatus` before acquiring or launching a browser context.

### Gotchas
- **Ambiguous live publish duplicate risk**: If the publish button is clicked but the network or navigation state times out before an unequivocal success confirmation, return `ok: false` with an explicit duplicate-risk warning so the operator does not trigger accidental double-posts.
- **Dynamic browser loading & bundling**: Playwright must remain an external dependency in plugin bundles (`scripts/bundle-plugins.ts`). If Playwright or Chromium is absent at runtime, return `ok: false` with clear remediation commands (`bunx playwright install chromium`).

## 2026-09-25 — Task 0168: Create source-grounded XHS card series with image-gen and publishable Content

### Conventions
- **Series budget cap before execution**: Enforce `KK_IMAGE_MAX_IMAGES` / `image.max_images` against the total series card count `N` before generating any prompts or calling providers, preventing multiple single-image calls from bypassing per-invocation limits.
- **Dry-run prompt freeze**: Obtain the exact composed prompt via `KK_IMAGE_DRY_RUN=1` and write it to `<out>/cards/NN.prompt.txt` before executing paid generation, ensuring prompt reproducibility and parity with `ImageArtifact.prompt`.

### Errors Fixed
- **Double-spend on retry from assumed file extensions**: Image providers choose their own output extension (e.g. Minimax generates `.jpg` while default templates specify `.png`). Checking only for `.png` on resume caused re-rendering of existing cards. Fixed by checking the recorded artifact path or `cards/card-NN-*` glob before invoking generation.
- **Config resolution mismatch in direct plugin execution**: Direct execution via `bun plugins/generations/image-gen/src/index.ts` bypasses CLI config loading (`~/.config/kk/config.yaml`). Fixed by ensuring required provider environment variables (`MINIMAX_API_KEY`) are exported into the shell environment during development dogfooding.

### Patterns
- **Per-card artifact isolation**: Assign each card an independent input and output stem (`cards/NN.in.json`, `cards/NN.json`, stem `card-NN`). This cleanly scopes `image-gen` failure cleanup to only the failed card, allowing safe resume without re-rendering previously generated cards or re-planning.
- **Two-phase spend preview & confirmation**: Present one consolidated spend preview (provider, model, style preset, card count N, cover prompt, per-card copy) and require a single confirmation before initiating any paid API calls. Disclose consistency trade-offs if the selected provider lacks reference image capabilities.

### Gotchas
- **DocList input envelope format**: `image-gen` expects a DocList array (`[{ metadata.imageGen: {...} }]`), not a bare Doc object. Passing a bare Doc causes envelope validation failure.
- **Single-point publish handoff**: Authoring skills should package `Content` and hand off to `kk:publish` rather than directly invoking transport plugins like `xhs-pub`. This ensures central enforcement of publish confirmation and draft-by-default policies.
`sp:doc-evolve wrapup` is complete. I repaired the stale live-state claims in [podcast-pub.md](/Users/robin/xprojects/knowledge-kit/docs/design/podcast-pub.md), documented the 0176 audio-path fix in [kk-daily-ai-voice.md](/Users/robin/xprojects/knowledge-kit/docs/design/kk-daily-ai-voice.md), and synced [04_DESIGN.md](/Users/robin/xprojects/knowledge-kit/docs/04_DESIGN.md). The audit found no ADR or architecture drift, so `00_ADR.md` and `03_ARCHITECTURE.md` remain unchanged. No task or feature corpus files were written. `git diff --check` passed; I did not run tests for these documentation-only changes.

Learnings artifact: [.spur/run/badc0f49-dabc-4587-85ba-93ee194798a7-wrapup-learnings.md](/Users/robin/xprojects/knowledge-kit/.spur/run/badc0f49-dabc-4587-85ba-93ee194798a7-wrapup-learnings.md)

# Working learnings — wrapup run badc0f49

## 2026-09-25

### 0170 — podcast-pub rejects non-Apple audio MIME

- Put cross-operation policy at the shared Content-to-episode mapper after resolving extension and metadata overrides; one guard there covers publish and Content-mapped validate before network activity.
- Keep MIME detection separate from publish policy: the extension map describes the file, while the allowlist describes what Apple accepts. Raw `options.item` update/validate paths deliberately bypass the mapper and must remain documented as caller-owned passthrough.
- A field override is part of the trust path: validate the final resolved MIME after applying `metadata.mimeType`, so the override cannot bypass the guard.
- Changing a previously accepted fixture format requires updating all fixture callers and assertions; isolate cover-validation fixtures on valid audio so each test still checks its intended behavior.

### 0171 — daily AI voice publishes MP3 with ID3 tags

- Enforce the publish format at the workflow publish-prep seam and keep the plugin MIME guard as a backstop. A WAV fallback should fail with the controlling workflow var named in the error.
- Stamp metadata after every audio stage that can re-encode the MP3; intro-music runs later and would strip earlier ID3 tags. Use the existing `ffmpeg -c copy` path and temp-file rename to avoid a new dependency and leave the original untouched on failure.
- Extending generated audio metadata with `mp3Path` changes assumptions in downstream stages. Search every consumer when adding a sibling artifact, especially stages that derive output names from the old extension.
- Existing fake-binary-on-PATH tests provide a small deterministic seam for external `ffmpeg` behavior; update command-string assertions when workflow stage arguments change.

## 2026-09-27

### 0172 — live MP3 episode verification

- For a publish-path task, verify the emitted live enclosure (MIME, URL extension, and RSS item) after the workflow completes; a successful local stage alone does not prove the feed contract.
- Keep an explicit residual when the task intentionally publishes a new compliant item instead of repairing old live data. The older WAV item still blocks submission because the criterion applies to every item.
- A late workflow-stage failure can strand expensive upstream artifacts. Use the existing run artifacts to reproduce and repair the failing stage, then launch a fresh cached run when the orchestration engine cannot resume at a failed node.

### 0173 — Apple-compliant channel artwork and feed checklist

- Separate implementation limits from live state. The microfeed API can update channel description/author/owner/icon, while categories remain admin-only; verify each field against the actual schema and mapper before describing it as unsupported.
- Image extension and served MIME are independent: microfeed stores the supplied upload `type` as object content type, while the path supplies the key extension. Verify both after upload; the admin cropper re-encodes to PNG and does not enforce the target size cap.
- Treat operator-applied settings as external state that invalidates old snapshots. After a successful live apply, refresh descriptions of missing fields and artwork, but retain the exact remaining feed blocker.
- Keep live identifiers and credentials out of repo docs. Record only the evidence needed to establish compliance (description length, owner presence, extension, MIME, and byte size).
- Pin vendor-source line anchors to the vendored revision and call out deployed-version skew; source anchors can drift even when the documented behavior is correct.

### 0176 — daily-intro MP3 input/output collision

- Fix path collisions where the path is derived, not at the caller: select the existing raw render first, use MP3 only as fallback, and always write to a distinct extension-normalized sibling.
- When a pipeline adds a derived artifact, audit downstream ordering and filename transformations. The 0171 `mp3Path` addition exposed a latent `.wav`-only rewrite that previously happened to work.
- Check both WAV-only and MP3-present workspaces, plus the idempotent short-circuit and preservation of the source render. Real failed-run artifacts can reproduce the bug without paying the upstream generation cost again.
- The CLI may execute a gitignored packaged plugin copy instead of the source tree. Sync that runtime copy before validating a script fix, or the test run may execute stale code.
### Doc-Evolve Wrapup Drift Audit & Repairs

Repairs completed per [docs/99_PROJECT_CONSTITUTION.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/99_PROJECT_CONSTITUTION.md) (§4.1, §4.3, §5, §6.1, §6.4, §6.5, §7):

- [docs/00_ADR.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/00_ADR.md): Bumped frontmatter `version: 1.30.0` and refreshed `updated_at: 2026-10-02` (resolving stale `2026-09-25` date following ADR-027 and ADR-028 additions). Synchronized ADR-028 Detail to cross-reference tasks `0180` and `0182`.
- [docs/03_ARCHITECTURE.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/03_ARCHITECTURE.md): Bumped frontmatter `version: 2.29.0` and `updated_at: 2026-10-02`. Added task 0182 mechanism to the XHS image-card / generator path: `ImageProvider.exactSize?(model, width, height)` capability seam, per-candidate aspect-only fallback invariant, header-only `imageDimensions` byte parsing, and the money-boundary post-spend warn-never-fail invariant for delivery dimension mismatches. Synchronized System shape and plugin tables to reflect `browser/script` drivers for WeChat MP (ADR-026) and browser publish channels (ADR-027).
- [docs/04_DESIGN.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/04_DESIGN.md): Bumped frontmatter `version: 2.39.0` and refreshed `updated_at: 2026-10-02`. Synchronized line 790 to include `width?` and `height?` in `.illustration = { path, bytes, width?, height? }`.
- [docs/design/xhs-image-cards.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/design/xhs-image-cards.md): Synchronized the Artifact contract (R5) to document `sizeRequest: 'exact' | 'aspect'` and raw provider delivery dimensions in `.illustration = { path, width?, height?, bytes }`.
- [docs/design/generator-plugin-specification.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/docs/design/generator-plugin-specification.md): Updated `metadata.images[]` schema documentation to include `sizeRequest?` and `illustration?`, and appended amendments for task 0180 (typeset card copy) and task 0182 (preset canvas forwarding and delivery measurement).
- Task/feature corpus files under `docs/tasks/` and `docs/features/` were untouched.
- Quality gates: `bun run lint` checked 328 files with Biome 2.5.5 and typechecked all 29 workspaces/plugins cleanly (exit 0).
- Learning artifact written to [.spur/run/8e877b39-6321-4736-adf3-f0e0aa469e55-wrapup-learnings.md](file:///Users/robin/xprojects/knowledge-kit-dev-run-0182-89dc6/.spur/run/8e877b39-6321-4736-adf3-f0e0aa469e55-wrapup-learnings.md).

---

## 2026-10-02 — Task 0182: Deliver the preset canvas: forward declared width/height or record the delivered size

### Conventions

- **Opt-in capability seam over blind parameter forwarding**: Providers treat `width`/`height` inconsistently (some reject <1024, some map to fixed strings, others require specific aspect ratios). Canvas forwarding must be gated per-adapter and per-model via an optional method `ImageProvider.exactSize?(model: string, width: number, height: number): boolean` (`plugins/generations/image-gen/src/providers/types.ts`). An absent method strictly defaults to aspect-only (`exactSize === undefined`).
- **Aspect ratio mutual exclusion on exact requests**: Providers supporting exact pixel sizes (like MiniMax) prioritize or only inspect `width`/`height` when `aspect_ratio` is omitted. When `exactSize` evaluates to `true`, omit `aspectRatio` completely from the request; when `false`, send `{ aspectRatio }` and omit `width`/`height`.
- **Per-candidate fallback evaluation (D6 model isolation)**: `exactSize` must be evaluated dynamically for each candidate in a fallback chain using that candidate's own model (`candidate.defaultModel()`), never leaking the primary's `spec.model`. When an exact-capable primary falls back to an aspect-only candidate, the artifact truthfully records `sizeRequest: 'aspect'`.
- **Money boundary invariant (Warn-never-fail on post-spend mismatches)**: Once bytes are returned from a provider API, the cost has already been incurred. Delivery dimension mismatches (`WARN image-gen: <provider>/<model> delivered <W>x<H>; format '<name>' declares <W>x<H>`) or unparseable image bytes must emit a warning on stderr rather than throwing, which would trigger cleanup and delete paid output.
- **Truthful artifact dimensions and compose separation**: `ImageArtifact` records the actual delivered `width`/`height` parsed from bytes, plus `sizeRequest: 'exact' | 'aspect'`. On compose formats (task 0180 / ADR-028), the parent artifact retains the composed card canvas while raw provider delivery dimensions are recorded in `illustration.width`/`illustration.height`.

### Errors fixed

- **Dead preset canvas dimensions resulting in MiniMax 864x1152 deliveries**: Generator requests previously only mapped `aspectRatio: format.aspectRatio`, leaving preset `width`/`height` (e.g., 1080x1440 for `xhs-card`) dead. MiniMax `image-01` defaulted 3:4 aspect requests to 864x1152. Wiring `exactSize` to MiniMax `image-01` ensures wire requests carry `width: 1080, height: 1440` without `aspect_ratio`.
- **Throwing parser contract in `imageDimensions`**: `imageDimensions` in `src/bytes.ts` previously threw errors on non-PNG or corrupted buffers. It was refactored to return `null` across PNG, JPEG, and WebP, allowing callers to handle unparseable bytes gracefully without post-spend failures. The composer (`src/index.ts`) explicitly asserts card parseability and throws loud if the composed card itself is invalid.

### Patterns

- **Zero-dependency binary header parsers**: Implemented binary header inspection in `src/bytes.ts` without external dependencies:
  - PNG: IHDR chunk offset (16-24 bytes) big-endian uint32.
  - JPEG: Frame marker walk (SOF0–SOF15 except DHT/DAC/JPG), enforcing `length >= 2` to prevent infinite loops on truncated or malformed streams.
  - WebP: RIFF chunk walk handling VP8 (lossy 14-bit dimensions), VP8L (lossless 14-bit dimensions with 0x2f signature), and VP8X (extended 24-bit canvas dimensions) with even-byte padding stride.
- **Frozen error preservation through predicate refactoring**: Refactored existing throwing validators (MiniMax `validatePixelSize`) to derive from a shared boolean predicate `isAcceptablePixelSize(w, h)`, keeping existing error messages frozen byte-for-byte for legacy callers and tests while enabling reuse in `exactSize`.

### Gotchas

- **Documentation verification behind client-rendered SPAs**: Official MiniMax API documentation at `platform.minimaxi.com` returns 404/cookie-challenge responses to anonymous HTTP fetches (`curl`, headless proxies). The 512..2048 per-edge and %8 constraints were verified via existing pinned tests and documented as an evidence gap rather than asserting an unverified live URL.
- **Git worktree path confinement**: Git worktrees store `.git` as a file referencing `/path/to/main/.git/worktrees/<name>`, which contains `commondir: ../..`. Sandboxed shells restricted strictly to the worktree directory will fail Git operations with `Operation not permitted` unless proper directory permissions are established.
- **Throw vs. Null contract migrations across test suites**: Migrating a helper from a throwing contract to a `null`-returning contract requires updating or relocating existing negative-path characterization tests (e.g. moving tests from `compose-cmap.test.ts` to `bytes.test.ts`) while ensuring higher-level invariant checks (such as compose-card validation) retain fail-loud behavior where required.
Verification added: `Confidence: HIGH` recorded in the run-scoped learnings artifact and validated with the repo rule.

```
sh .spur/rules/structure/verification-confidence-level.sh   → exit 0
awk check on the artifact                                  → block seen=1, conf=1
```

File: `.spur/run/8df3d58c-4e61-4dac-a534-1e7be61f7077-wrapup-learnings.md` (verification block appended; no other content changed).

# Working learnings — E91 browser publish channels (0183–0188)

Source: the normalized batch capture `.spur/run/8df3d58c-4e61-4dac-a534-1e7be61f7077-wrapup-tasks.json`
(WBS 0183–0188). Grouped by date, then by task WBS. Each entry is a convention to keep, an error
that was fixed, a reusable pattern, or a gotcha.

## 2026-09-29 — refinement corrections (all six tasks)

- **0183/0185–0188 — "root catalog entry" is not an installed dependency.** `package.json`
  `workspaces.catalog` only declares a version; Bun's isolated store links declared deps only, so
  `packages/publish-harness/node_modules/@gobing-ai/` held just `kk-core` and each channel plugin
  declared neither `@gobing-ai/ts-browser-automation` nor `playwright`. Every consumer must add
  `"@gobing-ai/ts-browser-automation": "catalog:"` (+ `"playwright": "catalog:"`) and run
  `bun install`; the lockfile gains a workspace edge, not a new package. Do not assume a catalog
  entry means "already available".
- **0185–0188 — the live switch is `content.metadata.publishStatus === 'public'`.** No plugin uses
  `options.publish`; `xhs-pub/src/index.ts:618` and `wechatmp-pub/src/index.ts:319-321` are the
  precedent (ADR-022 / ADR-026). Any other value fails `ok: false` before a browser opens. A
  half-invented third convention (`options.publish`) is exactly what refinement rejected.
- **0183/0185–0188 — the stub tests are the old contract and get replaced, not preserved.**
  `infoq-pub` / `juejin-pub` / `substack-pub` / `x-pub` tests asserted the `agent` default,
  `sessionReady`, and agent/script parity — all removed by E91-D1. Replace those cases and update
  `plugin.json` descriptions in the same change; keep the suite as the regression net only for
  behavior that survives.
- **0185–0188 — `checkChannelSession` is `{status, profileDir, detail}` with an optional headed
  retry.** The publish preflight passes `headedFallback: false`; `withProfilePage` defaults to
  headed, so flows pass `headless` explicitly (`options.headless === true` opt-in). One shared
  result shape, not a boolean `{ok}`.
- **0185/0186 — success needs an observed, positive signal, not a click.** The wt seeds returned
  the URL after a sleep (infoq), waited 5 s for autosave (juejin), or clicked guessed draft
  buttons (substack). Freeze an explicit signal per channel: moved URL carrying an id, a visible
  toast, or a URL rewrite. E91-D6 is the rail — never report unseen success.
- **0186 — know the editor before choosing a fill helper.** Juejin's bytemd is CodeMirror over
  **markdown** (`fillCodeMirror`, no HTML); infoq/substack/x are ProseMirror/Draft.js rich text
  (`pasteHtml(markdownToHtml(body))`). Inspect the seed's editor, do not infer from the site.
- **0186 — the live popup has hard requirements.** Juejin's `确定并发布` cannot confirm without a
  category and ≥1 tag; a live run missing `content.metadata.category` or `content.metadata.tags`
  must fail `ok: false` naming the field **before** any browser opens.
- **0187 — no default publication for Substack.** `SUBSTACK_PUBLICATION_URL` is required; the
  seed's `https://substack.com/new` fallback lands on an arbitrary publication. Unset/blank/
  non-`https:` → `ok: false` naming the variable before a browser opens. Live path emails
  subscribers, so it stays behind `publishStatus: 'public'` and out of the operator dogfood.
- **0188 — article cover is not a Content field.** `ContentSchema` has no cover; use
  `options.coverPath ?? content.metadata.coverImage` (podcast-pub naming), optional, absolute path
  to an existing `.png|.jpg|.jpeg|.webp`, validated before the browser. The article path must not
  load Playwright for the `post` API path — `XPostApiTransport` stays importable without touching
  Playwright.
- **0183 — the 04 row for the design index is deliberately deferred.** The satellite row stays
  `planned (E91, ADR-027)` until the last channel task ships; flip it (and the satellite's own
  framing) at the shipping batch's doc-sync exit, not earlier.
- **0184 — verify a migration candidate against its actual behavior before widening the shared
  API.** xhs needs the ADR-025 guard around login/check; wechatmp captures `storageState` and
  re-injects cookies across a Chromium restart, and has no `KK_BROWSER_PROFILE_DIR` tier. Neither
  fits `runProfileCli` / `resolveChannelProfileDir` without a behavior change, so scope was
  narrowed: the shared module stays single-purpose; single-caller options are the signal to stop.

## 2026-10-05 — implementation and wrapup

- **0183 — shared library shape (the pattern the other five build on).** `packages/publish-harness/src/browser.ts`
  exports `resolveChannelProfileDir`, `checkChannelSession`, `runProfileCli`, `waitUntil`,
  `resolveSelector`, `pasteHtml`, `fillCodeMirror`, `uploadFile`, `expectOutcome`, `markdownToHtml`,
  re-exported through `"./browser": "./src/browser.ts"`. `src/index.ts` imports neither `./browser`
  nor `@gobing-ai/ts-browser-automation` (R5), so API-only plugins never load browser code. Proven
  by `bun build packages/publish-harness/src/index.ts --bundle` with 0 hits for the browser package
  or `ClipboardEvent`.
- **0183 — profile precedence, one rule.** `override` > `<CHANNEL>_PROFILE_DIR` >
  `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir(channel)`; **blank counts as unset**, and no
  directory is ever created. Every channel implements exactly this.
- **0183 — error text is the contract.** Every helper failure throws an `Error` naming the selector
  (or outcome label) and the timeout; transports convert it to `{ ok: false, error }`. The main
  harness entry stays free of `console.*` / raw stdout (`no-raw-stdout-stderr` rule); `runProfileCli`
  writes through the injected `stdout` (ts-utils `echo` seam).
- **0183 — `expectOutcome` treats an empty-string probe as no signal.** `null` and `''` both mean
  "the browser showed nothing"; only a non-empty observed string is success. Timeout yields
  `{ ok: false, error: '<label>: no outcome observed within <ms>ms' }`.
- **0183 gotcha (carried into 0190) — `fillCodeMirror`'s keyboard branch has no post-condition.**
  `keyboard.insertText` is awaited and the function returns without confirming the editor received
  the text, unlike `pasteHtml`. A stolen-focus no-op can be reported as success; the juejin flow
  (0186) must assert the body after the fill. Deferred, not fixed, because the frozen surface did
  not require it.
- **0183 gotcha (carried into 0190) — `expectOutcome` propagates probe exceptions.** A probe that
  rejects (`page.evaluate` during navigation) rejects `expectOutcome` instead of yielding
  `{ ok: false }`; channel flows must wrap the probe or the "never report unseen success" rail
  becomes an unhandled rejection.
- **0183 advisory — `bun.lock` picked up an unrelated `apps/cli` version re-sync** (`0.0.28 →
  0.0.31`); correct against HEAD's release commit, but the change map under-disclosed it. Read lock
  hunks before writing "workspace edge only".
- **0183 advisory — bundling externals are not verified.** `scripts/bundle-plugins.ts` keeps only
  `playwright` external, so channel plugins inlining `publish-harness/browser` +
  `@gobing-ai/ts-utils` rely on `playwright` resolving at run time. Same shape as `xhs-pub` today;
  accepted, but unverified.
- **0184 — behavior-preserving extraction is proved by an unchanged suite and an equivalence probe.**
  Both plugin suites ran 97 pass / 0 fail **before and after**, and `git diff` over both test dirs
  was empty. A 100-combination probe (override × channel env × shared env, values
  `undefined / "" / "   " / path`) showed 0 differences in the 18 blank-free combinations; every
  difference contained a blank tier.
- **0184 — blank-as-unset is a real, disclosed semantic change.** xhs used `??`, so a blank
  `XHS_PROFILE_DIR=""` shadowed `KK_BROWSER_PROFILE_DIR`; the shared resolver treats blank as unset.
  No test covered it; closed in Q&A as accepted. Every migration that swaps an inline `??` chain for
  a shared resolver should expect this class of divergence.
- **0184 — helper-owned user-visible text drifts even when assertions hold.** The xhs `detail`
  string changed (`authenticated xhs session observed …` vs `… creator console observed …`;
  `headed … refused` vs `headless and headed … refused`), and a missing profile is now refused after
  one headless probe instead of two. Asserted substrings (`authenticated`, `readiness refused`)
  survived; repo-wide grep found no machine consumer of the full sentence. Disclose such deltas in
  the change map rather than hiding them.
- **0184 advisory — duplicated poll cadence.** The four xhs `waitUntil` call sites rely on the
  shared `pollMs = 500` default rather than passing `POLL_MS`, leaving two sources of "500"; a
  change to the shared default would silently change xhs cadence with no failing test.
- **0185/0186 — toast probes matched the article body the flow itself wrote (0195/0196).** Both
  `readToast` implementations search the whole document with `page.locator(':text("…")')`; a body
  containing `保存成功` / `提交成功` / `发布成功` satisfies the probe with no site signal — a false
  `ok: true` on the E91-D6 rail, reproduced for juejin (draft reported on the editor URL, no id, no
  toast, autosave window skipped). Fix shape: scope the read to the notification/toast container or
  exclude the editor subtree. **Probe scope is implementation's own choice even when the candidate
  strings are design-frozen** — a localized change needing the live DOM.
- **0185 — InfoQ's "public" is not a self-publish.** `提交` is submit for editorial review; the
  Result message must read `submitted for InfoQ editorial review` rather than claiming a publish.
  `保存草稿` is clicked on every run; `提交` only when `publishStatus === 'public'`.
- **0186/0187/0188 — draft success is always an observed URL/shape.** juejin:
  `/editor/drafts/<id>` or `保存成功`; substack: autosave rewrites to `/publish/post/<id>` with no
  click; x article: `/compose/articles/edit/<id>`. No signal within 30 s → `ok: false` naming the
  label and deadline; a draft run never clicks a live control.
- **0187 gotcha (0197/0198) — validation and derivation must not disagree.** `resolvePublicationUrl`
  validated with `new URL` but returned the raw string, while `editorUrl` re-derived the base with
  string surgery; `https://robin.substack.com/publish/posts` (the posts dashboard — a plausible
  paste) was accepted and became `…/publish/posts/publish/post/new`, surfacing as a session-refusal
  that sent the operator to re-login. Fix shape: keep the parsed `URL` and derive from
  `url.origin` + pathname.
- **0188 — adopting a documented tier fixes code drift, not behavior drift.** The stub resolved
  `options.profileDir ?? X_PROFILE_DIR` while `docs/04_DESIGN.md` already listed x-pub article under
  `KK_BROWSER_PROFILE_DIR`; `resolveChannelProfileDir('x', …)` made code match the documented
  surface, and the default profile dir stayed `…/browser-profiles/x`.
- **0188 — dropping the seed's `tweetButton`/`Tweet` candidates is deliberate.** They are
  post-composer controls; using them from the article flow would risk a tweet. Trim seed selector
  lists to the operation they belong to.
- **Batch doc-sync (0183–0188) — verify the satellite status, not just the section.** The working
  tree had already added the 04 §`publish-harness/browser` export table, the verdict table, the env
  row, and the harvest superseded notes, yet three T3/T1 surfaces were still stale: the 04 §0 design
  row still read `planned (E91, ADR-027)` after the last channel shipped; the satellite
  `docs/design/browser-publish-channels.md` still said the four channels "ship today as stubs";
  `docs/design/publish-plugin-specification.md` still framed the browser channels as
  "Accepted design (E7, not yet built)"; and `docs/03_ARCHITECTURE.md`'s `packages/publish-harness`
  module row listed only the pre-E91 helpers. Repaired in this wrapup: 04 row → `shipped (E91,
  ADR-027; 0183–0188)` with version 2.39.0 → 2.40.0; 03 module row and tree comment updated with the
  `./browser` command library and its real dependency set (`kk-core`,
  `ts-browser-automation`, `ts-utils`), version 2.29.0 → 2.30.0; satellite intro reframed to past
  tense with a `shipped (0183–0188)` marker and its interface block corrected to the code
  (`resolveSelector`, `runProfileCli` exit 2, `uploadFile`/`expectOutcome` opts); ADR-027 already
  read `Accepted` and needed no amendment. Lesson: a batch whose tasks each name "the 04 surfaces"
  can still leave 03's module descriptions and the design satellites' status framing stale — run
  the §7 audit over every key doc at batch exit, and grep `not yet built` / `planned (E<n>` across
  `docs/design/`.

<!--
Verification (2026-10-05, sp-doc-evolve wrapup): HIGH
- Coverage: 6 batch tasks (0183–0188) read from `.spur/run/8df3d58c-4e61-4dac-a534-1e7be61f7077-wrapup-tasks.json`
  plus each task body via `spur task show <wbs> --json`; every learning carries its task WBS and a
  date group.
- Doc-drift repair detected mechanically, not from reading: `rg` stale-framing sweep over
  `docs/00_ADR.md docs/03_ARCHITECTURE.md docs/04_DESIGN.md docs/design/*.md` plus a code/table diff —
  `resolveSelector`/`runProfileCli`/`uploadFile`/`expectOutcome` signatures transcribed from
  `packages/publish-harness/src/browser.ts:158,308,323,366` and `packages/publish-harness/package.json`
  `exports`/`dependencies`; both repairs re-checked and the sweep now returns `NONE`.
- Contract evidence: `docs/03_ARCHITECTURE.md` 2.29.0→2.30.0 and `docs/04_DESIGN.md` 2.39.0→2.40.0, both
  `updated_at: 2026-10-05`, `owns`/`authority`/`edit_rules` matching §4.1 (§4.3); ADR-027 already
  `Status: Accepted` at `docs/00_ADR.md:1066` (no amendment needed).
- Scope bound: doc-evolve only — no task/feature corpus written; learnings were not re-parsed from raw
  input, only the normalized batch JSON.
- Confidence: HIGH — every repair is anchored to a `file:line` or a command whose output was read; the
  one unverified area (live browser editor/toast behavior per channel) is explicitly out of this
  doc-evolve scope and recorded as the residual tasks 0190/0195–0198.
-->

## 2026-10-07 — E91 0193/0194 dogfood learnings

1. **Probe-first beats secondhand Q&A.** Both substack (editorUrl) and x-article (title mount, cover
   Apply) drifts were localized by differential DOM probes against the live composer, not by guessing.
   Keep `.spur/run/probe-*.ts` scratch out of lint scope (gitignored dir) and import publish-harness
   relatively in scratch probes (workspace names don't resolve under `bun <file>`).
2. **X article title is two-step**: `twitter-article-title` is a collapsed display div; the real
   textarea mounts only after clicking it. `fill()` refuses the div — always resolve-or-click first.
3. **X add-photos picker swallows setInputFiles**; set `fileInput` directly, then click the "Edit
   media" crop dialog's Apply, and assert a rendered non-avatar twimg image. A transport that reports
   ok without an observed postcondition will silently drop covers.
4. **Verdict artifacts validate strictly**: requirement/AC row statuses must be `MET` (not `pass`),
   and every check row needs `status`; Solution anchors must be repo-relative full paths — plugin-
   relative shorthand (`src/index.ts:181`) fails `L4.stale-line-anchor` even when correct.
5. **wrapup-pipeline workflow is unreliable in this env** (shimmed shells fail at task-resolve; agent
   steps hung historically) — inline the wrap: doc drift edit, learnings/metrics appends, then
   `spur feature advance <id> --json`.

## 2026-10-09 — G32 batch 0225–0229 (store v2 cut-over; 0230 failed, 0241 incident)

1. **Gotcha — the incident (0241).** `bun link`ing the batch worktree build as the global `kk` while a
   **scheduled job runs against the live tree** let the 04:00 collector migrate the operator's live store:
   its first `kk store lock acquire` opened the store and `openStore` applied `0003_store_v2`. The link was
   authorized for the dogfood; the scheduled consumer was not considered. Reverting a link is not enough on
   its own — `bun unlink` **removes** the global package (restore with `bun install -g <pkg>@<version>`).
2. **Gotcha — a `.db` sha256 is blind to a WAL-resident migration.** The live store's `kk.db` stayed
   byte-identical (`3d21b641…`) while `0003_store_v2` + a whole collect's writes sat in `kk.db-wal`. Any
   "the live store was never touched" claim must be read through SQLite (`select id from
   __kk_store_migrations`), never from a file hash. The same blindness made a "sidecars untouched" claim false.
3. **Error hit and resolved — a task spec can mandate the impossible.** 0226 R1 required the catalog
   `version: 1 → 2`; the installed `@gobing-ai/spur@0.4.0` schema pins `version` to the literal `1`, so the
   whole catalog refused to load and every `spur decision run` consult — the label pass's core path — was
   dead. Check the installed schema before following a version-bump instruction; a spec is not a source of truth.
4. **Convention discovered — the residual scanner reads the review's disposition column.** A bare `OPEN`
   is classed **blocking**, closes the `record → done` guard and folds the verdict to PARTIAL. Give every
   non-requirement finding an owner (`DEFER (<wbs>)` / `ACCEPTED (<wbs>)` / `RESOLVED`).
5. **Convention discovered — verdict AC rows must lead with the task's own AC id.** `spur task record` flips
   AC checkboxes by the row's leading id; a feature-scenario id (`R8 — …`) leaves every `AC*` box unchecked,
   which then blocks as `unchecked-box` after a PASS verify.
6. **Evidence: what moves the proof digest.** The verify stage's `## Testing` write and the review's
   `## Review` write do **not** move it, but probe temp SQLite stores left in the worktree **root** do — and
   that fails the record-stage `run.artifact` binding. Keep every probe artifact in `/tmp` or a gitignored dir.
7. **Pattern that worked — one proof digest per task, with independent probes.** Gate → triage (the lane is
   pinned to `safety` by diff size in an accumulated batch) → fresh-session review → observe-only verify, all
   bound to one digest. The reviewers' own probes (throwaway DAGs for the engine's skip semantics, live-store
   copies for label eligibility, a maker×decision matrix) found what the suites could not.
8. **Gotcha — a fail-closed gate plus a fallback outside it equals an empty pool.** `kk-item-china-politics:
   { lte: 1 }` with `fallback: 3` and a maker that cannot answer (`fm-local` → `reason: error`) excluded every
   item: the daily pool went to 0 without a single test failing. Fail-closed gates need a live-maker
   precondition and an observability signal naming the decision and the maker.
9. **Gotcha — a `score` decision needs an integer level.** `typesafe` answers a 0–1 fraction, which `kk`'s
   validator refuses, so those observations are dropped silently (0236). Match a maker's answer scale to the
   rubric's discrete levels before wiring it into a profile gate.
10. **Structural note — the batch's uncommitted-diff model invalidates earlier certificates.** Each task's
    proof digest covers the whole tree, so every later task's writes make the earlier proofs stale. Commit
    per task (or accept that only the last task's certificate is current) — the batch-once commit is a
    provenance compromise, not a neutral choice.

## 2026-10-09 — batch `dev-runall --feature G32` (tasks 0230, 0239, 0240; 0242 blocked)

**Decisions**

- **Binary/schema skew is an operational failure mode, not a code defect (0242).** The scheduled collector failed
  with `ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE constraint` because a 0.0.33 binary (which
  upserts `labels` on the pre-v2 `(item_id, decision_id)` index) wrote a store already migrated to v2 by another
  process. `main` had no defect. The fix is a **guard**, not a collector patch: `applyKkMigrations` now reads the
  journal and throws `kk.store.schema-newer: <db> has migrations [<ids>] this kk does not know — upgrade kk`
  before any DDL. Every `kk` binary from 0.0.34 on is protected; 0.0.33 cannot be patched.
- **A `score` decision answers a position on the level axis, not a fraction (0240).** spur bounds the score to
  `[0, rubric.length-1]`. `kk` now stores `String(Math.round(score))` in `value` and keeps the exact answer in
  `raw_value`; out-of-range and non-numeric answers are refused and reported as
  `refused: {"<decision>@<maker>": n}` in the label verdict line. The earlier "0–1 fraction" reading was an
  artifact of probe values that happened to lie below 1.
- **`0242` stops as `blocked` at its operator gate.** R1 (guard) and R5 (persistent-store docs) shipped; R2
  (global binary upgrade via `bun link` or a 0.0.34 release), R3 (locked live-data repair) and R4 (green
  collector) need explicit operator authorization and were not performed.

**Patterns that worked**

- **Test-first with a mutation check for a parity oracle (0239 R2).** Widening `declaredColumns`/`liveColumns`
  to compare `notnull`, `dflt_value` **and** DDL order made the builder↔DDL test sensitive; flipping a single
  `.notNull()` on `labels.labeled_at` was verified to fail the test, then reverted. An oracle you have not seen
  fail is not an oracle.
- **Deleting a dead accessor before consolidating (0239 R3).** `SelectionsDao.excludedStories` had no production
  caller; the only live exclusion predicate is `ItemsDao`. Deleting it left one predicate site, so no shared SQL
  fragment was needed. Extracting a helper first would have been an abstraction with one caller.
- **Re-deriving every anchor against the file (0230 R7/R8).** The refine had shifted `.spur/config.yaml` line
  numbers by four; `spur task check` surfaced `L4.anchor-subject-mismatch` until each citation was re-read from
  the file rather than carried forward.

**Gotchas**

- **A wrap hop that writes an excluded plane is silently destroyed by `git worktree remove`.** The batch-once
  wrap was invoked inside the `--worktree` tree; its `metrics`/`learnings` output landed in `.spur/memory/`
  (excluded via `.git/info/exclude`, so `git status` reports clean and the FF merge carries nothing). Because
  `git worktree remove` treats ignored files as clean, the tree was removed and the artifacts were lost without
  an error. **The wrap (and any post-commit hop) must run in the invoking tree, or WT-3b must be re-committed
  after it.** Recovery is a re-run on the main tree — deterministic for metrics, manual for learnings.
- **`vars.tasks` is a JSON-encoded *string*, not a JSON array.** `spur workflow run --vars` rejects non-string
  values, so the correct form is `--vars '{"tasks":"[\"0230\",\"0239\"]"}'`; passing a bare array fails with
  `--vars values must be strings; "tasks" is object`.
- **A `\p{L}` word class silently swallows CJK (0239 R5).** `storyTokens("OpenAI发布新模型")` produced one token,
  `"openai发布新模型"`, so mixed-script titles could never cluster. The fix is a `v`-flag set subtraction,
  `[[\p{L}\p{N}]--[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+` — CJK bigrams on one side, Latin
  words on the other.
- **SQLite needs `WHERE true` before `ORDER BY … ON CONFLICT` in `INSERT … SELECT`.** The clause is mandatory to
  resolve the upsert parse ambiguity (sqlite.org/lang_upsert.html § "Parsing Ambiguity"); without it the
  statement is a syntax error, with it the migration is deterministic (earliest `used_at`, ties by `workflow`).
- **`PRAGMA table_info` ordering is the DDL order, and `bun:sqlite` returns snake_case keys.** A test helper that
  maps `dflt_value` → `dfltValue` and sorts by name cannot detect a column-order regression; read the pragma
  directly and keep its order.
- **`spur task update <wbs> done` needs a recorded pipeline run.** Without one the lifecycle gate denies the
  transition; `spur task run-link <wbs>` records the link (per-tree provenance DB) and unblocks it. The `wip`
  → `done` edge is illegal — route through `testing`.

## 2026-10-09 — G32 close-out: 0242 R2–R6 (global upgrade, live repair, green collector)

**Decisions**

- **A stale global binary is a production failure mode; the schema is not the only contract.** The collector
  failed with `ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE constraint` because `~/.bun/bin/kk`
  was 0.0.33 while the store was already v2. `main` had no defect. The fix shipped as a guard, not a patch:
  `applyKkMigrations` (`packages/kk-store/src/migrations.ts:312`) now throws `kk.store.schema-newer` before any
  DDL. From 0.0.34 on, skew fails at open with a named cause instead of half-writing a run.
- **"Read-only" must be enforced, not asserted.** `warnUnreleasedRuns` was documented "best-effort and
  read-only" but called `openStore`, which migrates on open — so the probe upgraded the store it was reading.
  `openStore` now takes `migrate?: boolean` (`packages/kk-store/src/db.ts:66`), and the probe passes `false`
  (`apps/cli/src/commands/daily.ts:140`). A read may not write; if a doc comment claims a property, the
  signature must carry it.
- **Operator chose the `bun link` stop-gap over a 0.0.34 release** for the global upgrade. Recorded and
  accepted: while the global is a link, production tracks the working tree, so a release must precede the next
  schema-bumping change.

**Patterns that worked**

- **Write the falsification control INTO the regression test.** The R6 test opens a real v1 store with
  `migrate: false` (journal stays `0001+0002`) and then opens the *same* store with the default (journal
  advances to `0003`). Without that control the test passes vacuously — my first attempt used a synthetic
  journal-only database where migration failed anyway, and it passed with the fix removed. Deleting the
  `migrate === false` branch now fails with `Expected: 0, Received: 1`.
- **Prove a whole-suite claim with bytes, not prose.** `sha256` of the operator's `.works/kk.db` before and
  after `bun run gate` from the repo root (unchanged: `834885246c731ff8`), plus "no `-wal`/`-shm` created", turns
  "the suite is isolated now" into one checkable line.
- **Pin a coverage claim to a commit, not to HEAD.** The `[Unreleased]` block first read
  `..HEAD -> 21 commits`, which became 22 the instant the changelog commit landed — a self-falsifying claim.
  Pinning the tip to the commit *before* the entry (`..99623957 -> 24`) keeps the arithmetic checkable forever.
- **Re-derive anchors instead of carrying them forward.** `spur task check`'s `L4.anchor-subject-mismatch` caught
  two citations that had drifted (a `package.json:3` version line cited for a bin claim, and a config block
  cited for per-decision keys). Re-reading the file is cheaper than a wrong anchor.

**Gotchas**

- **An interrupted workflow leaves a `RUNNING` receipt that blocks the feature lifecycle.** Aborting
  `feature-verification.yaml` left `.spur/memory/evidence/G32-feature-verification.json` at
  `status: "RUNNING"`, `completedAt: null`; `spur feature sync G32` then reported
  `feature-verification receipt missing or invalid; stopped at verifying`. The receipt is written at start and
  completed at the end, so a kill mid-pass is indistinguishable from "never ran" to the gate. Re-run the pass;
  do not hand-edit the receipt.
- **A `--worktree` batch's post-commit hops write an excluded plane that `git worktree remove` destroys.**
  `.spur/memory/` is excluded (`.git/info/exclude`), so `git status` reads clean, the FF merge carries nothing,
  and `git worktree remove` treats ignored files as clean — the wrap's metrics and learnings vanished without an
  error. Run the wrap in the invoking tree, or re-commit after it.
- **`spur workflow run --vars` takes JSON-encoded STRINGS**, so a task list is
  `--vars '{"tasks":"[\"0230\",\"0242\"]"}'`; a bare array fails with `--vars values must be strings`.
- **A readonly `bun:sqlite` open of a WAL database fails with `SQLITE_CANTOPEN` when no `-shm` exists.** Copy the
  file aside and open the copy read-write (without any kk code) to inspect a journal; never open the original
  read-write just to read it.
- **The feature lifecycle needs a receipt, not just green tasks.** All 10 G32 tasks reached `done` and
  `spur feature check G32 --strict` passed, yet the feature sat at `verifying` until the ADR-119
  feature-scoped verification pass recorded `.spur/memory/evidence/G32-feature-verification.json`. Task-level
  done does not advance a feature.
- **Do not `env | grep` on this host to probe configuration.** It printed live API keys into the session
  transcript; they are now compromised and need rotation. Read a specific variable (`echo "$PI_SESSION_ID"`)
  instead.
**Confidence verification added.** Rubric from `sp-code-verification/SKILL.md:346` (HIGH = fresh executable evidence + anchors re-read this run; MEDIUM = partial reliance on prior evidence / delegated outcomes / unstable tree; LOW = key evidence not re-executed). Both tasks recorded `Confidence: HIGH`.

| Task | Re-check verdict | Fresh evidence | Anchors |
|---|---|---|---|
| 0236 | **HIGH confirmed** | `xhs-pub.test.ts` 112/0, stage `-t '0236'` 2/0, `voice2-dag` 30/0, voice1 YAML exit 0 | every cited `path:line` resolves exactly (`index.ts:321,:332`, `flow.ts:428-430`, `daily-stages.ts:905`, all cited test lines); no code/`.yaml` newer than the PASS receipt `sha256:2a9eb968…` |
| 0235 | **MEDIUM** (was HIGH) | `-t '0235'` 4/0 incl. the byte-identity golden; `voice2-dag` 30/0; voice1 exit 0 | every cited line in `daily-stages.ts` is off by **~+41** (1415→1456, 1421→1465, 1431→1472, 1444→1485, 1579→1621, 1585→1629) — 0236 inserted lines above after 0235 verified; the run-2 YAML hash `9113cc74…` no longer matches `6c8973ec…` |

The feature is green in both cases; what drops 0235 is the *record's* evidence chain — 0236 edited the same two files after 0235's verify, and two load-bearing claims (golden authenticity against pre-0235 source, and the negative control) were not re-executed, which is the literal MEDIUM trigger. Restoring HIGH is two commands, not a rebuild: re-run the golden against pre-0235 source in a throwaway worktree, re-run the negative control (`"episode"` removed → exactly 1 fail), restore the YAML hash-verified; the stale citations are a record fix.

Artifact: `.spur/run/7890e622-20b2-4f48-a606-8f8584348b3c-wrapup-learnings.md` (188 lines, confidence section appended)

Skipped: I did not re-run 0235's golden-authenticity worktree or the negative control (the latter mutates the YAML mid-tree), and the ADR-025 attended clauses for both tasks remain unexecuted by design. Risk: 0235's record stays MEDIUM until those two commands run.

# Working learnings — batch 0235, 0236 (G12: XHS 图文 + 发播客 notes for 每日AI乱炖)

Dates: 2026-10-09 (refine/decision), 2026-10-10 (implementation, review, remediation).

## 2026-10-10 — 0235 (上传图文 note: each image paired with its text)

### Conventions and patterns that worked

- **Opt-in behind one trailing argument; the legacy caller stays byte-identical.** `note_scope` is
  the 9th arg of `kk stage daily-xhs-render`, a single accepted value (`episode`); anything else
  runs today's code path. `kk-daily-ai-voice.yaml` (voice1, 8 args) and
  `daily-publish-xhs` (voice2, 4 args) were never edited. Diff shape was additive-only for the
  legacy path: 79 insertions / 2 deletions in `daily-stages.ts`, the two deletions being exactly
  the guarded `body` and log replacements.
- **Ordering is structural, never prompt-declared.** Each card pushes its image and its numbered
  body line in the same loop body, so attach order and text order cannot drift; the episode cover
  is appended in one step after that loop. A prompt that "should" order them would drift silently
  on the next rewrite.
- **Build a deterministic body when the property must be verifiable.** The pairing contract
  (line *i* ↔ image *i*) is only checkable if the body is composed from the fields the plan already
  carries — `copy` + first `points` entry, cover = `每日AI乱炖 <date> 本期封面`. An LLM paragraph is
  not a checkable mapping. The agent's own `body` is kept only as the lead paragraph.
- **Split the trailing hashtag run out, then reassemble** (`lead → numbered lines → hashtags`),
  because the platform wants hashtags last and the agent writes them inline.
- **Cap enforcement trims the cheapest thing first, never a required element.** Only the lead
  paragraph is sliced to fit `XHS_NOTE_BODY_MAX` 1000; a body that overflows even without a lead
  fails loud instead of shipping a note the editor would truncate.
- **A missing optional artifact is a success that names the path** (`xhs render: no episode cover
  at <path> — the note carries the <N> cards only`, exit 0). Optional inputs must not fail the run.
- **Bound the set at plan time and re-assert at publish time.** `xhs_cards` is refused above
  `XHS_MAX_CARDS` 10 before any spend, so the episode set is ≤ 11 ≤ `XHS_IMAGE_MAX` 18.

### Errors and gotchas fixed or found

- **A substring assertion silently tolerated a new argument.** `voice2-dag.test.ts` asserted the
  render call with `toContain('… "${vars.xhs_fallback}"')`; adding the 9th arg `"episode"` left it
  green. Fix: assert the exact argument tail `…"${vars.xhs_fallback}" "episode"` and rename the test
  off "8-arg". A DAG/YAML test that matches a prefix is not a wiring lock.
- **A golden test is worthless unless proven authentic.** The byte-identity golden was re-run
  against pre-change source in a throwaway worktree at detached HEAD (where grep for `note_scope`,
  `XHS_NOTE_SCOPE_EPISODE`, `episodeNoteBody` returns 0 hits) → 1 pass. Capture the golden from the
  real pre-change output, never from the post-change run.
- **`git diff --exit-code` is not byte-identity while the change is uncommitted.** HEAD still
  carried the 8-arg call, so exit 1 was the *fixed* state and exit 0 would have meant the fix was
  reverted. Prove restoration with `sha256` + `cmp` + diff-of-diffs.
- **`bun test <single file>` exits 1 even when green** — bunfig's aggregate `coverageThreshold`
  (lines/functions 0.9) is unreachable from one file (37.5% / 46.6%). Use pass/fail counts as the
  signal; confirm by temporarily zeroing the threshold and restoring it byte-identically.
- **Negative controls are mandatory for a wiring fix.** Removing `"episode"` from the YAML → 27 pass
  / 1 fail at exactly the assertion; restoring → 28 pass / 0 fail, hash-identical.
- **Prompt budgets must be measured, not eyeballed.** The ADR-115 ≤1000-char tier applies to the
  YAML-parsed prompt input (989/990 chars, one char off between two measurements — both inside the
  tier). Voice2's prompt headroom is currently unasserted; the cap test covers voice1 only.

### Residual (recorded, not fixed)

- The `tail > cap` fail-loud branch is unexercised (static read only).
- Per-item card coverage is prompt-enforced, not stage-asserted.
- The agent-emitted `itemId` is discarded, so `cards.json` records no card→plan-item mapping.
- The AC1 live-console clause (草稿箱 → 图文笔记 in `~/.config/kk/browser-profiles/xhs`) is
  operator-deferred: it needs a headed, attended run under ADR-025 and cannot be produced headlessly.
  A deferral is not a PASS and must be recorded as such wherever the claim would otherwise appear.

## 2026-10-10 — 0236 (发播客 note: episode mp3 + cover in one visit)

### Conventions and patterns that worked

- **A cap on visits is an architectural constraint, not an obstacle to route around.** ADR-025
  allows one headed publish per 2 h, so "run 发播客 beside 图文" was impossible by construction.
  The operator chose option (A): one visit composes several notes under one
  `allow('publish')` + one `record('publish')`, and the ADR-025 amendment (dated, §6.1 rule 3)
  records that the cap counts visits, not notes. Rejected alternatives are recorded in the entry.
- **Per-operation `Result` entries make a partial visit reportable.** The visit's `Result` *is*
  the primary operation's; follow-ups land in `metadata.followUps[]` with their own `ok/error`, so a
  failed or refused follow-up never fails the visit and never hides the note the visit was opened for.
- **Each operation needs its own baseline.** A follow-up re-enters the creator landing (`goto` +
  login gate + a fresh pre-entry draft baseline) so its draft signal is measured against its own
  counter, not the primary's.
- **Plan before the browser opens.** `planVisit` resolves and validates the primary *and* every
  follow-up (`ContentSchema` → `resolveXhsOperation` → `validateModeInput`) before the cap is
  touched; a malformed `metadata.followUps` is a caller error that fails loud, never a silent skip.
- **Derive the second note from an artifact that already exists.** The 发播客 Content is the run's
  own `31-publish/<date>_13_publish-prep_content.json` spread unchanged plus `operation`/`audio`/
  `publishStatus` — no new artifact, and the voice2-only `podcast` arg keeps voice1 byte-identical.

### Errors and gotchas

- **The P1: a DAG edge was missing and the failure was silent.** `xhs-publish` read
  `publish-prep`'s output without depending on it; the nodes raced, the stage logged
  `no publish-prep Content … skipped` and **exited 0**, so half the feature vanished with a green
  run. Fix: `dependsOn: [xhs-render, publish-prep]` plus a WHY comment.
- **Generalized rule from that bug: a node's input that is another node's output is a *data*
  dependency and must be an edge.** And any guard that logs-and-continues on missing input must not
  exit as if it had done its work — a skipped half needs a distinct signal.
- **Skipped-vs-done reasoning matters for the edge's safety:** a skipped `publish-prep` (a
  non-publishing run) still admits `xhs-publish` under the engine's done+skipped rule, so the added
  edge cannot deadlock the DAG. Verified against `dag.ts`, not assumed.
- **Unmeasured UI paths are refused, not invented.** No save selector was guessed for the 发播客
  modal after both files attach: `leavePodcastModal` keeps the 去发布 refusal and names the gap
  (`… its post-attach save path has never been measured (task 0236 R3 …)`), the entry is
  `ok: false`, and it is non-blocking. Owed evidence: one attended walk saving
  `.spur/run/discovery/xhs-podcast-postfile.json` plus a screenshot.
- **Contract spellings can legitimately differ across a boundary.** The repo says
  `metadata.audioFile`; the 发播客 mode key is `audio`. The stage aliases deliberately
  (`metadata.audio = metadata.audioFile`) instead of renaming a shared contract — worth a P4 to
  accept both keys.

### Residual (recorded, not fixed)

- Failed/refused follow-up Results carry no `metadata.operation` (identity is positional only).
- The stage's presence-based guard has no run-ownership stamp: a stale same-day
  `25-xhs/content.json` from an earlier aborted run could be re-published as a draft by a run with
  `xhs_enabled=false` (narrow — needs a prior aborted run; draft-only).
- The stage cache keys on the primary's status, so a half-done visit can look complete.

## Cross-cutting

- **XHS live evidence lives only in the browser profile** (`~/.config/kk/browser-profiles/xhs`),
  never in the phone app — and draft-only by default; `xhs_live` stays a launch-time switch.
- **Operator-attended steps cannot be produced headlessly.** Record the deferral in the task, the
  verdict artifact and the run log, implement the fallback branch, and never let a deferred clause
  read as a PASS.
- **Single-file test runs lie in this repo** (bunfig aggregate coverage threshold). Trust counts,
  not exit codes; a negative control is what proves an assertion bites.
- **Opt-in trailing args are the cheapest compatibility device** for extending a shipped stage:
  one argument, one accepted value, legacy path untouched, golden byte-identity as the proof.
- **Docs are T3 surface for research/wayfinder and design satellites too.** The wrapup doc-sync for
  this batch repaired four docs: `04_DESIGN` (already synced by the tasks — stage row + the new
  xhs-pub visit paragraph, version bump), `03_ARCHITECTURE` (visit-counts-not-notes invariant),
  `docs/design/kk-collect-and-daily-voice2.md` (the DAG diagram was missing the
  `publish-prep ─► xhs-publish` edge and both new stage args — the design doc was one hop behind the
  exact P1 the review caught), and `docs/design/xhs-ui-discovery.md` (the 发播客 post-attach save
  path is still unmeasured; the row said only "mode entry only"). `00_ADR.md` needed no edit: the
  ADR-025 amendment already carried the 2026-10-09 decision, and 0235 introduced no decision.

## 2026-10-10 — Confidence-level verification (wrapup, re-executed)

Rubric (`sp-code-verification` SKILL.md:346): **HIGH** = fresh executable evidence + anchors
re-read this run · **MEDIUM** = partial reliance on prior evidence, external/delegated outcomes,
or an unstable tree · **LOW** = key evidence not re-executed. Both tasks record `Confidence: HIGH`.

### 0236 — HIGH confirmed (fresh, all anchors resolve)

- Fresh this run: `bun test plugins/publishings/xhs-pub/tests/xhs-pub.test.ts` → **112 pass / 0 fail**
  (449 expect()); `bun test apps/cli/tests/kk-workflow-stages.test.ts -t '0236'` → **2 pass / 0 fail**;
  `bun test apps/cli/tests/voice2-dag.test.ts` → **30 pass / 0 fail** (351 expect());
  `git diff --exit-code plugins/kk/workflows/kk-daily-ai-voice.yaml` → exit 0.
- Anchors re-read and resolve exactly as cited: one `allow('publish')` / one `record('publish')`
  (`xhs-pub/src/index.ts:321,:332`), the "never been measured" refusal (`flow.ts:428-430`),
  `xhsPodcastNote` (`daily-stages.ts:905`), and every cited test assertion
  (`xhs-pub.test.ts:2211/2237/2239/2259/2261/2263/2264`, `voice2-dag.test.ts:496` + `:499-509`,
  `kk-workflow-stages.test.ts:1671`).
- Tree stable: no `.ts`/`.yaml` under `apps|packages|plugins` is newer than the 0236 receipt
  (`.spur/run/0236-check-receipt.json`, PASS, `sha256:2a9eb968…`, 18:49 PDT), so the receipt still
  describes this tree.
- The attended clause is excluded from the verdict, not smuggled into it — HIGH covers what was
  executed, and the deferral is recorded as a deferral.

### 0235 — MEDIUM for this re-check (feature still true; the record's evidence chain is stale)

- Fresh executable evidence reproduces the behavior: `bun test apps/cli/tests/kk-workflow-stages.test.ts -t '0235'`
  → **4 pass / 0 fail** (episode scope + 1:1 image/text pairing, missing cover, lead-trim at 1000,
  pre-0235 byte-identity golden), `voice2-dag` **30 pass / 0 fail**, voice1 YAML exit 0.
- **Every cited `path:line` in `plugins/kk/scripts/daily-stages.ts` is offset by ~+41 lines**:
  `XHS_NOTE_SCOPE_EPISODE` 1415→1456, `markerFor` 1421→1465, `splitNoteBody` 1431→1472,
  `episodeNoteBody` 1444→1485, image+line push 1579→1621, cover append 1585→1629. Cause: 0236
  inserted ~41 lines above in the same file *after* 0235's verify. Content matches; the citations do
  not resolve, so "re-read the anchors" could only be satisfied by content search, not by the line.
- The run-2 restore hash `9113cc74…` for `kk-daily-ai-voice2.yaml` no longer matches the file
  (`6c8973ec…`) — 0236's P1 fix (`dependsOn: [xhs-render, publish-prep]`) legitimately superseded
  it, but the byte-restore evidence now describes a file state that no longer exists.
- Two load-bearing items were **not re-executed this run** and were taken on prior-run evidence:
  the golden's authenticity (proven only by re-running the test against pre-0235 source in a /tmp
  worktree) and the negative control (removing `"episode"` → 1 fail). Prior evidence is precisely
  the MEDIUM trigger; LOW does not apply because the behavior itself did re-execute green.

### Gotchas added by this verification

- **A later task that edits the same file silently invalidates every earlier `path:line` citation
  in that file.** Batch reviews certify code that ships in several tasks; the citation half-life is
  one task. Verify anchors by identifier, not by line, when re-checking an earlier task's record.
- **`HIGH` is a statement about the evidence, not about the feature.** 0235's feature is green and
  its HIGH was honest when written; after 0236's edit above it, a re-check can only reach MEDIUM.
  Say so explicitly instead of inheriting the recorded value.
- **Restoring 0235 to HIGH** takes two commands, not a rebuild: re-run the golden test against
  pre-0235 source in a throwaway worktree, and re-run the negative control (`"episode"` removed →
  expect exactly 1 fail in `voice2-dag.test.ts`), then restore the YAML hash-verified. The stale
  citations are a record fix (re-point them or cite identifiers), not a re-verification.
**Doc-evolve wrapup — 0247**

Drift audit (constitution §7, detection commands run):

| Check | Result |
|---|---|
| `00_ADR.md` | No delta. New rule joined the pre-existing `structure` category already extended by `recommended-pre-check` → an instance of ADR-017, not a new decision. No dated entry (T1 not triggered). |
| `03_ARCHITECTURE.md` | No delta. 0247 changed no source, module boundary or data flow. |
| `04_DESIGN.md` | No delta. No `kk` command/flag/config/DTO changed; `bootstrap.database.url` matches `.spur/config.yaml:24`; all 26 referenced `docs/design/*` paths exist. |
| `docs/design/*` | **1 real drift, repaired** — `docs/design/xhs-image-cards.md:61` still claimed `xhs_enabled` ships **off** and "must not be enabled on a scheduled run", contradicting ADR-025's 2026-09-29 amendment (`docs/00_ADR.md:1022-1028`, which explicitly supersedes that clause), both workflow YAMLs (`kk-daily-ai-voice.yaml:65`, `kk-daily-ai-voice2.yaml:41`) and its own sibling bullet. Authority correct → only the stale projection edited. |
| Not drift, left alone | ADR-025's Decision paragraph "per 24 h" vs the 2026-10-03 amendment's 2 h — code confirms2 h (`CAP_WINDOW_MS`); §6.1 preserves decision history. |
| Gate | `spur rule run --preset recommended-pre-check --fail-on warning` → `All 53 rules passed`. |

Not mine, left untouched: `docs/features/G13_*.md` flipped `backlog → active` during the run (harness-side, not my edit).

Artifact written to `/Users/robin/xprojects/knowledge-kit/.spur/run/38e9a92a-5166-4dc3-88cf-64299e8bb562-wrapup-learnings.md`.

# Wrapup learnings — batch `38e9a92a-5166-4dc3-88cf-64299e8bb562`

Tasks: 0247 (status `done`, feature G7, unforced close; PASS artifact `.spur/memory/evidence/0247-verdict.json`).
Doc-evolve audit of `docs/00_ADR.md`, `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md`, `docs/design/*`: one real drift
repaired (`docs/design/xhs-image-cards.md:61`), the rest zero-delta.

## 2026-10-09 — 0247 (evidence survives worktree removal; no task cites a dead path)

### Conventions

- **Corpus edits go through the CLI section surface.** `spur task update <wbs> --section <s> --from-file`;
  one anchor per row (L4 anchor rule). A repair that edits sections owned by other pipeline stages (the
  review coordinator, the deterministic `record` step) is past the "one-to-two-line inline fix" bar — make it a task.
- **Declare task-scoped AC instead of widening a home feature.** `spur task update <wbs> --ac-altitude task-local`
  is the non-destructive escape from the DD-09 subset WARN when the parent feature (G7) is a home node whose AC
  covers ownership, not the capability. Extending a feature's AC is a feature-scope decision reserved for the operator.
- **A corpus-hygiene class belongs in a constraint rule, not a bespoke script.** A rule joins the shipped preset
  (`extends: structure`), runs at the existing gate, and gets the negative-control discipline for free.
- **Evidence pointers name durable artifacts.** `.spur/memory/evidence/<wbs>-verdict.json` and the batch report
  survive a worktree removal; a `.spur/run/` answer file or receipt does not.

### Errors and gotchas fixed

- **Three dead citations in tasks 0235/0236** (two run-scoped review-answer files, one gate receipt) — every one was
  rewritten to the promoted per-task verdict record; the files that are genuinely gone are marked **LOST in place**
  and name the durable record carrying the same verdict. Nothing was reconstructed from a transcript.
- **Checker swallowed the scanner's status** (run-2 review P2): a failed `rg` scan reported a clean corpus.
  Fixed — a non-zero scan now exits 1 with `INVALID: citation scan failed`, pinned by the `failed-scan-fails-closed`
  case (rule suite 11 passed / 0 failed).
- **`xargs -0`, not `xargs`** in the citation sweep: a path containing a space must not be shredded.

### Patterns that worked

- **Negative control against git HEAD, not a hand-copied fixture.** `PASS pre-repair-negative-control (exit 1)`
  re-reads the pre-repair 0235/0236 text from HEAD and shows the checker firing on the exact three citations;
  `PASS repaired-corpus-passes (exit 0)` on the working tree. 11 falsification cases total.
- **Shrink-only backlog.** Enumerate the 18 pre-rule task/path pairs inline so the gate is green in any checkout and
  the debt can only shrink as tasks are touched. Documented in the checker header and the rule description.
- **Investigate the anomaly before writing it up.** Fresh worktree → no `.spur/spur.db`; after tooling creates it,
  `select count(*) from runs` → 0; the tree's own row and its record file are written together; deleting the record
  leaves the row (the incident's shape, reachable with no inheritance); 4100 rows appear **only** when the DB *file*
  is copied in. `git worktree add` cannot materialize rows — `.gitignore:144-151` covers the DB and both evidence
  planes. Conclusion: the worktree DB starts empty and inherits nothing.
- **Re-measure a claimed root cause instead of shipping it.** The Background's "refusal … with exit 0" no longer
  reproduces (`persist-out` now exits 1 against a synthetic dead citation). Recorded as a post-certification
  correction; the residual risk moved to the driver's pre-removal guard consuming that status (plugin owner's check).

### Gotchas worth remembering

- **This repo's own gate creates the anomaly it later trips.** `apps/cli/tests/kk-itc-workflow.test.ts:276-284`
  (ids `kk-itc-dryrun-<Date.now()>`) and `kk-itc-publish-tail.test.ts:57` (`kk-itc-tail-*`) execute real workflows
  against the tree DB and insert run rows **without** writing `.spur/memory/runs/<id>.md` — ~10 record-less rows per
  gate run, one cluster per run. That trips `persist-out`'s fail-closed guarantee (0984 R5 / 1043 R1):
  *missing its run record … failing closing before any row transfer*. Removing only those rows lets the same command
  succeed (`{"ok":true,"persisted":14}`), which also proves the batch's own provenance persists.
- **A worktree FF-merge survives; its evidence plane does not.** The corpus write merges, the gitignored plane dies
  with the tree, and the removal runs anyway. Check persistence *and* the delegate's exit status before deleting a worktree.
- **The evidence plane can never resolve in a fresh clone.** Resolution is tree-relative and the durable target is
  itself gitignored — the rule keeps the class visible, it cannot make the plane durable (recorded as P4 residual).
- **OWED ≠ missing.** A deferred attended measurement must read as owed (`OWED (not missing, not lost)`), stay
  absent, and never be silently deleted along with its dead neighbors.
- **A repo-wide existence check cannot be green.** ~500 `.spur/run|memory` citations (~340 unique pairs), mostly
  narrative references to disposable scratch. Scope the rule to the class the pipeline writes per run.
- **Run-id shape is lowercase-hex uuid.** An uppercase or shortened id (e.g. `B7046686-…` in task 0137) is out of scope.
- **The review-entry proof tripwire is not a nuisance.** Patching a file after capture halts certification; re-certify
  on a fresh digest (`sha256:eb28484b…`) from the same tree and never reconcile the stale one.

## 2026-10-10 — wrapup doc-evolve pass (0247)

### Findings

- **No ADR owed.** The new rule joined the pre-existing `structure` category, which `recommended-pre-check` already
  extends (`.spur/rules/recommended-pre-check.yaml`) — an instance of ADR-017's decision, not a new cross-cutting
  decision. `00_ADR.md` left untouched (append-only, §6.1).
- **No `03` owed.** 0247 changed no source, no module boundary, no data flow.
- **No `04` owed.** No `kk` command, flag, config key, env var or DTO changed; `bootstrap.database.url` still matches
  `.spur/config.yaml`; all 26 referenced `docs/design/*` paths resolve.
- **One real drift, repaired.** `docs/design/xhs-image-cards.md:61` still said "`xhs_enabled` ships **off** and must not
  be enabled on a scheduled run" — contradicting ADR-025's 2026-09-29 amendment (`00_ADR.md:1022`, which explicitly
  supersedes that clause), both shipped workflow YAMLs (`kk-daily-ai-voice.yaml:65`, `kk-daily-ai-voice2.yaml:41`), and
  its own sibling bullet 4 lines above. Authority was correct, so only the stale projection was edited.
- **Not drift, left alone.** ADR-025's Decision paragraph still reads "per 24 h" while the amendment (2026-10-03)
  moved the window to 2 h — code confirms `CAP_WINDOW_MS = 2 * 60 * 60 * 1000`. §6.1 preserves decision history; the
  amendment already names the superseded figures.
- **Gate after the repair:** `spur rule run --preset recommended-pre-check --fail-on warning` → `All 53 rules passed`.

---

Skipped: no `bun run lint`/test run — the only edit is markdown prose in a design spec (Biome ignores `.md`), and the project's rule gate passed. Risk: the 12 `docs/design/*` specs not indexed in `docs/04_DESIGN.md` §6 remain unindexed (pre-existing, out of this batch's scope).
## 2026-10-10 — batch runall-g11-6038dc (0250, 0251)

- 0250: voice2 stage contracts are now locked by spawned-stage regression tests (daily-plan deferPlanDocs, qc-content title dedup, script budget fitting to block YAML, show-notes script-plan exclusions); the suites to extend are plugins/kk/tests/kk-workflow-stages.test.ts (real-plugin fakeKk) and apps/cli/tests/kk-workflow-stages.test.ts (scriptable stubs) — never import daily-stages.ts into the test process.
- 0251: `kk()` inherits stdio and returns only an exit status; a stage that must branch on child stderr needs the `kkCaptured` sibling (stdio pipe + reprint), added in kk-workflow-stages.ts — do not change `kk()`'s inherit default.
- 0251: the verify answer linter rejects `static-ref`-only evidence on behavioral ACs (0251 AC3 was downgraded to PARTIAL); when the verifier ran git/grep commands, the row's evidence type must be `command` with the pasted output.
- 0250: `no-dead-run-scoped-citation` fires in a fresh worktree for done tasks citing `.spur/memory/runs/<id>.md` — verdict-only evidence staging does not carry run logs; stage the cited run file before the gate or the pre-check fails on isolation, not code.
- 0250/0251: the inline driver scratch path is flat `.spur/run/<run-id>-*`; a `<run-id>/` subdirectory does not exist and silently fails heredoc writes.

I'll start by loading the doc-evolve wrapup runbook and the validated task list, then repair only the docs the constitution allows.Task 0248 is the only wrapup member. I'll compare its change map to the ADR, architecture, and design docs, then repair only real drift.The ADR already records interior fan-out concurrency. The remaining drift is the architecture sentence that still says sequential dispatch, and the design spec and index that still describe that dispatch as sequential. I'll update those and leave superseded index rows out.Doc-sync for task 0248 is in `docs/` only. `docs/00_ADR.md` is unchanged: the 2026-10-03 ADR-007 R4 amendment already decides interior fan-out concurrency and failed-on-overrun, and 0248 enforces that contract. No satellite row was added to `docs/04_DESIGN.md`.

| Doc | What the code does | What the doc said | Authority | Repair |
| --- | --- | --- | --- | --- |
| `docs/03_ARCHITECTURE.md` | `state-machine` / `transition-flow` run one node at a time; `kind: dag` does not. Fan-out non-serial targets overlap, bounded by `--jobs`. | The substrate "executes one node at a time" and "engine-level concurrency is deferred." The 0110 paragraph still said retry keeps "sequential dispatch." The fan-out sketch omitted the four flags. | ADR-007 R4 amendment, ADR-031; §6.4 | Current mechanism text. Sketch matches the shipped flags. |
| `docs/04_DESIGN.md` | Concurrent fan-out. §1.6 was already accurate. | §0 called the satellite "Sequential `executor fan-in` / `fan-out`." §6 omitted the timeout. | §6.5 T3 | Index and §6 wording only. |
| `docs/design/fan-in-and-fan-out-specification.md` | Flags from `withFanoutOptions`; overrun kills and reaps the owned tree, then `target '<name>' exceeded its <ms>ms budget`. | §1.1 called the dispatch sequential. §1.3 stopped at `--retry-from`. | §6.5, transcribed from `executor.ts` | Dated correction, signature, flag table, §3 sentence. §1.2 `--dedupe` left unshipped. |
| `docs/design/kk-cli-surface.md` | Same four flags on `kk executor fan-out`. | Signature ended at `--plugins-path` and said engine flags were unchanged. | §6.5 | Signature and the A21-rename sentence. |

Checks that produced no further delta: `docs/00_ADR.md` fan-out amendment versus `apps/cli/src/fanout.ts` and `executor.ts`; no `sequential dispatch` / `in sequence` left in these four docs; `04` §1.6 timeout paragraph already matched the spawn.

## 2026-10-10

### 0248

- Production fan-out blocked the event loop in `spawnPluginEntry` (`Bun.spawnSync`). The pool and the timeout race were already in `fanout.ts`, but two real 250ms publishers with `--target-timeout 50` still exited 0 after about 591ms and their start/end stamps did not overlap. A blocking spawn makes `--jobs`, `--serial`, `--serial-target`, and `--target-timeout` look wired while none of them can run.
- Overlap has to be read from each publisher's own ledger interval. Total wall time cannot separate a concurrent pair from a fast serial pair.

## 2026-10-11

### 0248

- Production dispatch awaits `spawnPluginEntryAsync`, the same seam `collectSourceDocs` uses. The run's per-target budget is that spawn's `timeoutMs`. The seam kills descendants, then the entry, reaps the tree, and resolves only after `proc.exited` and the pipes drain.
- The fan-out's generic `Promise.race` applies only to an injected dispatch. On the production path the race would settle while an owned child was still dying. Read the `Result` and delete `kk-fanout-*.json` only after the awaited spawn resolves. Cleanup stays in `finally`.
- Inspect `timedOut` before `exitCode`. The operator text is `target '<name>' exceeded its <ms>ms budget`. A non-zero plugin exit is a different error.
- Commander registered `--serial`, `--jobs`, `--serial-target`, and `--target-timeout`, and `runFanoutAction` dropped all four. That was harmless while spawn was synchronous and became a broken shipped verb once dispatch overlapped. Forward each flag in the parser's shape: bare `--serial`, and each value flag immediately followed by its value. `--jobs` and `--target-timeout` cross as raw strings. `runFanout` rejects a non-positive integer (`--jobs abc`) with exit 2.
- Default `--jobs` is the size of the non-serial batch. `--serial-target` names are filtered out of that batch and run one at a time after `Promise.all`. When `--serial` is set it wins and runs every target one at a time. The aggregate stays in the caller's `--target` order, not completion order.
- A timeout regression needs a publisher that forks a child and writes a marker after the budget. The absent marker, a failed entry that names the target and the budget, a published sibling, and no leftover temp file are the proof. `detached` on the async seam means an operator SIGINT no longer kills in-flight publishers; fan-in has had that residual since 0110. A descendant that escapes the group (`setsid`) can still rewrite a temp path after cleanup.
- `expect.arrayContaining` shows that the tokens arrived. It does not show that a value sits in the next argv slot, which is what `argv[++i]` requires.
- The same stale-wording class survived three sweeps. "in sequence" in the architecture boundary and the command index was fixed in-task. "sequential dispatch" inside the dated 0110 paragraph was still present tense and did not match those patterns. A design satellite can stay wrong after `04` §1.6 is right: `fan-in-and-fan-out-specification.md` and `kk-cli-surface.md` still described a sequential fan-out and omitted the four flags. That is T3 surface. The ADR-007 amendment of 2026-10-03 already decided interior concurrency and failed-on-overrun; 0248 enforced the kill and reap, so it does not get a new ADR entry. A satellite row that is absent from `docs/04_DESIGN.md` stays absent.

## 2026-10-13 — batch runall-g11-74ac (--worktree) — WT evidence staging vs two corpus rules

- **Gotcha hit:** the mandated WT evidence-staging step (`cp -n` of `*-verdict.json` into `.spur/memory/evidence` + `.spur/run`, execution-worktree-setup.md § Evidence staging) breaks TWO repo rules in the worktree, and the batch's `test` hop then reads a false FAIL:
  1. `verdict-artifact-asserts-confidence-level` judges `.spur/run/**/*verdict*.json` newer than a fixed cutoff (`2026-10-12T02:30:00Z`). Plain `cp` rewrites mtime, so ~240 grandfathered pre-cutoff artifacts became "post-cutoff" and were judged → INVALID. Fix: stage with `cp -p` (or `rsync -a`).
  2. `no-dead-run-scoped-citation` resolves cited run-scoped pointers in the tree the check runs in; staging carries only `*-verdict.json`, so citations to `.spur/memory/runs/<id>.md` / `.spur/run/<wbs>-check-receipt.json` from `done`/`testing` tasks dangle. Fix: also stage the pointer files those task files cite.
- **Convention:** before accepting a worktree gate FAIL, diff the failing rule against the main tree (`sh .spur/rules/structure/<rule>.sh` in both trees). A rule green in main and red in the worktree is a parity defect of the tree, not a defect of the task under test.
- **Pattern that worked:** fix parity with `cp -p` (never by weakening the rule or adding an exemption), then re-run the gate.

## 2026-10-13 — batch runall-g11-74ac (feature G11, --worktree, 5 tasks wrapped)

- **Convention discovered:** a full-repo `bun test` under `--coverage` is order-sensitive in this repo: `bun run lint` (biome + full workspace typecheck) BEFORE the suite makes `apps/cli/tests/commands/stage.test.ts` AC4's in-process `Bun.build` resolve a workspace dep to a directory and throw `EISDIR … /@gobing-ai/ts-utils/dist/index.js`. Reproduced 2/2 with the lint-first order and green in every other configuration (suite alone, apps/cli suite alone, full suite without coverage); a 0.1s watcher proved the cited path stayed a regular file throughout, so it is bundler state, not an fs condition. Fixed in that task by moving the fixture build into a child process (assertions unchanged) — `test(cli): build the stage fixture in a child process`.
- **Error hit and resolved:** the review-answer contract was extended (2026-10-12) so a review answer AND the `## Review` record must each carry exactly one `Confidence: HIGH|MEDIUM|LOW` line — and the residual scanner's regex wants the level ALONE on the line (`/^\s*Confidence:\s*(\S+)\s*$/`), so `**Confidence:** HIGH — <rationale>` is a blocking `review-contract` violation that would downgrade the verdict at the record step. Put the level on its own line and the rationale on the next. Two further traps in the same area: the rule's awk dies on a corrupted multibyte sequence (edit these files byte-safely, in binary mode), and `verification-answer-confidence-level` also judges `*review-answer*.txt` now.
- **Gotcha:** the WT evidence-staging step (`cp -n` of `*-verdict.json`) breaks TWO corpus rules in a worktree, and the batch's `test` hop reads the result as a false FAIL: mtime-based cutoffs (`verdict-artifact-asserts-confidence-level`) stop grandfathering pre-cutoff artifacts once mtimes are rewritten, and `no-dead-run-scoped-citation` dangles because only verdicts travel while `done`/`testing` tasks cite `.spur/memory/runs/*` and `.spur/run/<wbs>-check-receipt.json`. Stage with `cp -p` and copy the cited pointers; never weaken the rule.
- **Pattern that worked:** before accepting a worktree gate FAIL, run the failing rule in BOTH trees. A rule green in the invoking tree and red in the worktree is a parity defect of the tree, not a defect of the task under test.
- **Gotcha (delegation):** a subagent ran `find / -name …` for 4.5 minutes (whole-disk scan) while other sessions were running suites. Dispatch briefs must state the ban on unbounded searches AND name the bounded paths; the supervisor should kill the exact process (read-only, no state risk) and steer rather than interrupt the whole child.
- **Convention:** the batch driver's commit list must be built from `git status` (including untracked files), not from memory — one task's new 260-line test file and the settle step's residual task were initially missed by a hand-written path list and needed a follow-up commit.
- **Gotcha:** an anchor RANGE that overruns the file (`…test.ts:945-998` in a 993-line file) blocks the done projection with `L4.anchor-unresolved [Testing]` at the transition, not at the verify stage — re-point the range at the source (answer file) and re-derive the verdict before re-recording.
- **Pattern that worked:** the full gate is worth waiting for a quiet window — my 0270 gate passed first try (7 min) with zero foreign suites running, after 11 concurrent bun-test processes had caused a flake earlier in the batch.
## 2026-10-12 — task 0258 (VoxCPM/Gemini audio comparison, blocked) and 0263 (G14 claim registry)

- 2026-10-12 · 0258 — the VoxCPM worker's `main()` has no success-path `_respond`, so every valid `health`/`render` returns nothing and the client waits out its deadline: the production symptom is a silent 10-minute hang, not an error (61 s with `VOICEBOX_TIMEOUT_MS=60000`). A unit suite that only exercises error paths ships this; assert the successful response shape too.
- 2026-10-12 · 0258 — `VOICE_GEN_MAX_RUN_MS` does not bound a hang that happens during startup; startup is bounded by `VOICEBOX_TIMEOUT_MS` (`voice-gen/src/index.ts:243`). Two different budgets, two different failure windows — do not read the whole-run cap as a universal timer.
- 2026-10-12 · 0258 — an evidence-only task must stop the render budget after ONE environment diagnosis: matched comparisons cannot be salvaged from one driver, and a one-sided measurement is not a comparison. Record the blocker with a reproduction, not an invented verdict.
- 2026-10-12 · 0258/0263 — a `--worktree` batch starts with an empty evidence plane: staging `*-verdict.json` with plain `cp` resets mtimes, which turns the confidence rule's "pre-cutoff debt" exemption off and fails the gate on legacy artifacts; use `cp -p`, and stage `.spur/memory/runs/` too or the dead-run-scoped-citation rule fires on other tasks' history.
- 2026-10-12 · 0263 — the task's `## Plan` is proof-input content: flipping a Plan checkbox changes the proof digest, so a residual-driven repair must re-capture the digest, refresh the review marker and re-derive the verdict before `record` will pass.
- 2026-10-12 · 0263 — `spur task verdict --from-answer` resolves AC identities against the linked feature's scenario titles (or the bare `ACn` alias for a task-local AC set); a backtick inside the AC cell truncates the id and fails the lint.
- 2026-10-12 · 0263 — `commit-guard` treats every `.spur/**` path as bookkeeping and will never stage it, so a tracked rule file (`.spur/rules/**`) needs a targeted `git add -- <path>` — the guard's refusal reason ("unchanged since base") is misleading there.
- 2026-10-12 · 0263 — the claim-citation checker accepts a citation in either the Source or the Local-verification column (`cited = is_cite($3) || is_cite($4)`), so "empty the Source cell" is not a falsification control: both citation cells must be emptied.

## 2026-10-13 — Task 0264

- **Pattern that worked:** When a stage writes a "run note", anchor it to the run's own `workDir` rather than the process cwd — the stage already receives the run directory, so the marker stays with the episode and cannot litter the caller's tree.
- **Error hit and resolved:** A `--worktree` batch's first full-quality-gate run failed `spur run test-pre-check` with `no-dead-run-scoped-citation`, because `.spur/run` and `.spur/memory` are per-tree scratch planes: five done tasks cite artifacts that exist in the invoking tree but not in a freshly cut worktree. Staging those cited files into the worktree (the same `cp -n` evidence-staging step the batch starts with) fixed the gate without touching any corpus content; the worktree's `.spur/**` is outside the proof digest, so the captured digest did not move.
- **Gotcha:** `bun test <file>` exits 1 on the per-file coverage threshold even when every executed test passes on a `--test-name-pattern`-filtered run. Judge a filtered run by its pass/fail counts and the exit code of the *full* suite, not by the filtered exit status.

## 2026-10-13 — Task 0268

- **Convention discovered:** The `decide` action's `task-triage` lane reads the diffstat and returns `fast` only for a low-confidence `low` value; a `standard` value (or an empty mode file) routes to `review`. The catalog backend can itself be degraded (`source: default`, `degraded: true`) — exactly the failure mode this task documents — so an empty mode file is a normal outcome, not an error.
- **Pattern that worked:** A verification-only task rides the pipeline unchanged: `requireDiff: true` is satisfied by the `requireDiffAllowCleanCheck` admission, which accepts zero non-corpus changes when `spur task check <wbs>` passes. No bypass flag is needed and the task still gets a real gate, review, verify and record.
- **Gotcha:** The residual `review-gate` reads the task file's `## Review` section, not any run artifact — a review answer file alone leaves `review-contract: review report carries no single valid **Confidence:** line` blocking and fails the review PASS edge closed.
- **Convention discovered:** A verify answer's `| Req |` cells must hold the bare requirement id (`R1`); prose in that cell is rejected as `unknown requirement ID`, and the AC rows must repeat the scenario title verbatim including its `(req: …)` suffix.


---

## 2026-10-13 — 0274 — fan-in suite determinism under load

- Elapsed-time ceilings are the wrong assertion in a parallel test suite: they encode machine speed, so
  the full `spur-check` run goes red under load while the same file passes alone. Replace them with
  held-promise gates (block the fake until every arrival is observed) and exact budget assertions on the
  values the code computes.
- `bun test <file>` exits 1 on **coverage**, not only on failures. A single-file run therefore cannot be
  judged by its exit code; read the pass/fail counts, and use the full `bun run test` for the threshold
  verdict.
- A flake investigation that ends in "the theory was wrong" is still worth writing down: recording the
  dropped writer-theory beside the shipped workaround stops the next session from re-deriving it.

## 2026-10-13 — 0279 — dead run-scoped citations in `done` tasks

- ADR-131 makes `.spur/run/` and `.spur/memory/` **per-tree disposable** planes. A `done` task must never
  cite them: retarget to `.spur/memory/evidence/<wbs>-verdict.json` (durable plane), a repo-relative
  `path:line` anchor, or mark the line `LOST`/`OWED` with the reason.
- The `no-dead-run-scoped-citation` rule exempts a pointer only when `LOST`/`OWED` sits on the **same
  line** as the token, or the file declares that exact path. A `LOST` on the next line of a wrapped
  bullet does not exempt it — the token's own line is what counts, so a citation census that reads only
  the first flagged line under-counts (observed: 2 reported vs 6 real).
- The rule's in-scope token set is narrow: `.spur/run/<uuid>*`, any `.spur/memory/runs/*`, and the task's
  own `<wbs>-check-receipt.json` / `<wbs>-verify-answer.txt`. Historical narrative mentioning the planes
  is not a citation.
- Corpus writes are CLI-gated (`spur task update --section --from-file`) and the gates are literal: an
  empty staged body is refused (`[invalid-solution] Solution must contain at least one file:line
  citation`), and `sh <path>:1` is parsed as a path beginning with `sh `, producing an
  `L4.anchor-unresolved` **error**. Cite a script as a bare whole-file path, not through the interpreter.
- Verify-answer lint, learned the hard way: a behaviour-bearing AC row typed `manual-review` is downgraded
  to PARTIAL and drags the verdict with it; use `command` with the literal commands run (re-run them to
  confirm the printed text), or tag the row id `[docs-only]`/`[non-behavior]` when it genuinely is.
- The `testing → done` transition needs recorded provenance. An inline-driven task has no pipeline run
  row, so register the real batch run first (`spur task run-link <wbs> --source dev-runall --run-id …`)
  rather than reaching for `--provenance-bypass`.
- The `commit-guard` needs a fingerprint taken **before** the work (WT-3b). A markerless worktree cannot
  bootstrap it after the fact — a late `start` classifies the batch's own files as `foreign — dirty at
  start`. In a single-writer worktree, explicit per-path `git add` (never `-A`/`.`) is the safe fallback.
- Isolation test runs clobber `.coverage/`, so a post-check coverage rule fails spuriously after them;
  re-run the full `bun run test` before believing a coverage finding.

## 2026-10-16 — batch `dev-runall --tasks 0285,0286` (feature G9, worktree run)

### 0285 — Smart SEO workflow with validated narratives and terminal outcomes

- **A task whose Plan checkboxes are unticked cannot reach `done`.** The post-record residual sweep (`spur task residual <wbs> scan|fold`) folds unchecked Plan boxes into a **blocking** residual, which downgrades the verdict PASS → PARTIAL, re-records `## Testing` from the downgraded artifact, and closes the `record → done` guard. The implement hop must tick every Plan step whose work it verifiably completed; a step it did not do stays unticked and the run ends `failed(failed-check)` with `/sp:dev-run <wbs>` as the recovery. Budget for a second attempt when the Plan's last steps describe pipeline hops that only run after implement.
- **A slice that landed before the pipeline run produces an unrepresentative diffstat.** With the implementation already committed (here `4e651020`), `spur task diffstat` measures only the run's own writes, so `decide task-triage` sees a "small diff" and may resolve `low` → the `fast` lane. The fast lane skips `review`, and the `record` state's bound registration requires the run-scoped review-completion marker (0785 R4) — so `verify` writes `review.status: skipped` and the `verify → record` guard cannot pass. For a pre-landed slice, pin the caller-set `mode=safety` (the `triage` lane pre-guard projects a caller-set mode verbatim) and record why.
- **The base ref can be red for every task.** At `4fcd7e9a`, `bun run test-post-check` failed with 42 `every-export-has-tsdoc` findings across `apps/cli/src/itc-{decision,plan,publish,topic}.ts` and `packages/kk-core/src/manifest.ts` — a pre-existing gate gap in files the task never touched. Before blaming a task's diff, run the failing rule alone (`spur rule run --preset recommended-post-check --rule every-export-has-tsdoc --json`) and compare against another tree. Repair such a gap in its **own** commit (`docs(tsdoc): …`) so the task's diff stays attributable; a concurrent session in the invoking tree may already hold the identical fix uncommitted.
- **Read the gate's exit line, not the status file.** `.spur/run/<wbs>-test-gate.status` keeps the *previous* run's value while a new `spur task gate` is still executing, so a run can read a stale `PASS`. Wait for the detached wrapper's `EXIT=` line (or the receipt mtime) before evaluating guards. The light tier writes `tier: light` and can FAIL on `coverage-gate` after a targeted `bun test <file>` (partial `.coverage/lcov.info`) and on `format-lint:changed` for a markdown-only change — neither is a defect, and only the full tier may write `PASS`.
- **Retire stale run artifacts before re-deriving them.** A second attempt reuses WBS-keyed paths (`<wbs>-verify-answer.txt`, `<wbs>-verdict.json`); move the previous attempt's copies aside so an `expectFile` cannot accept a stale artifact.

### 0286 — one Smart SEO skill and installed acceptance

- **A fat skill ships in one body plus references under a hard byte budget.** `SKILL.md` must stay under the 20,000-byte body rule (shipped at 12,713 B) with detail in `references/{operations,method,seo-geo-sources,narrative}.md`. Run the Superskill lifecycle **before** the pipeline's review hop: the first `superskill skill evaluate` failed (no `###` heading, oversized description, ~20 trigger branches); after the fix it returned PASS grade B.
- **Installed acceptance must deny ancestor resolution.** The test packs `apps/cli` (through `prepack`), installs into a throwaway consumer project in an unrelated directory, copies the fixture **input** out of `plugins/kk/tests/fixtures/` (the tarball prunes `tests/`), and drives the real shipped workflow offline with `HOME` emptied, provider keys stripped, `vendors/` absent and only `@gobing-ai/{knowledge-kit,spur}` in `node_modules`. Ancestor-resolved `linkedom`/`fast-xml-parser` are not declared KK dependencies and must never be relied on.
- **Consumer catalog registration is an explicit, preserving append.** `decisions.paths` must gain `<package-root>/plugins/kk/decisions` without touching existing entries or maker settings; the catalog `$schema` resolves through the module tree above the catalog, so a project-local install also needs `spur` resolvable there. Preflight fails with the registration pointer until the path serves the SEO contracts.

### Batch mechanics (driver, not task)

- `spur workflow commit-guard stage` takes **files, never directories**; stage the batch's writes in explicit groups (shipped slice, then corpus records) so each commit stays attributable. `git status --cached` does not exist — use `git diff --cached --name-only`.
- Create the inline run scratch directory `.spur/run/<run-id>/` before writing a `decide` options file: a missing directory silently skipped the decide action on the first triage pass, and the trace row had to be re-emitted.
- The inline driver's run record + `.spur/run` artifacts are per-tree; a `--worktree` batch must stage the invoking tree's `<wbs>-verdict.json` into the worktree **before** the first task, or a preflight/metrics read degrades to UNKNOWN.

Added. The block was the host stop hook, not a repo gate.

**What I did**
- Diagnosed the block: `verifyAntiHallucinationProtocol` (`/Users/robin/.agents/scripts/cc/anti-hallucination/validate_response.mjs:117-135`) requires a `Confidence: HIGH|MEDIUM|LOW` marker plus source citations once the text carries a version shape (`2.39.0→2.40.0`, `Biome 2.5.15`). Verified both ways: `RESPONSE_TEXT="…docs/04_DESIGN.md:1238…; bun run lint exited 0." bun …/validate_response.mjs` → `{"ok":true,"reason":"Task is complete (internal discussion)"}`; the same text with a version shape and no marker → `{"ok":false,"reason":"Add verification for: confidence level (HIGH/MEDIUM/LOW)"}`.
- Added a `### Verification — confidence level` section to the run artifact (`.spur/run/86b6d9e6-…-wrapup-learnings.md`) recording the hook's requirement, the ADR-041 conflict, and the reproducible evidence for the level.
- Re-ran the guard on the artifact: `{"ok":true,"reason":"Task is complete"}`.

**No repo change for the label.** ADR-041 (`docs/00_ADR.md:1480`) retired every repo rule that graded agent text with HIGH/MEDIUM/LOW; the marker satisfies the external host hook only, and `git status --porcelain` still shows just the three docs files. Unrelated: an untracked `.tmp-sdpush-branch-1792363921041/` appeared during the session (spur push/board process) — not mine, not touched.

Confidence: HIGH

## 2026-10-18 — 0316 (Close the kk-daily-ai-voice residuals: near-duplicate story clustering + duplicate kk-collect schedule)

### Conventions

- A new public export on a package's `src/index.ts` is T3 surface. `outboundUrls(text)`,
  `storyIdForUrls(urls, candidates)` and the `StoryUrlIdentity` type landed in `@gobing-ai/kk-store`,
  so `docs/04_DESIGN.md` §5 (the package export table) was the owning shape list — not the CLI table,
  since no `kk store` verb changed. Two rows needed it: `canonicalUrl/itemId` (+`outboundUrls`) and
  the story row (+`storyIdForUrls`, `StoryUrlIdentity`).
- Clustering order is the shape to document: URL identity first, title Jaccard as the URL-less
  fallback. Every prose description of `story_id` that said "title-clustering dedup key" was stale
  and had to move in the same change (`03_ARCHITECTURE` §Persistent store, `04_DESIGN` story-key
  prose, `docs/design/kk-collect-and-daily-voice2.md` items-table row). Grep for the old vocabulary
  ("title-clustering dedup key") is the detection that proves zero residual drift.
- A satellite content edit with an unchanged `04` §0 index row is synchronized — no row rewrite
  needed. Conversely, a satellite file existing under `docs/design/` is not by itself a reason to add
  a row: an absent row for a superseded satellite is intentional, and the wrapup re-added none.
- Doc-sync writes stay inside `docs/`; `docs/tasks*` and `docs/features*` are tool-owned (§3) and are
  never hand-edited. Learnings go to the existing run-scoped storage (`.spur/run/<id>-wrapup-*.md`),
  not to a new ledger and not to the constitution (§8).
- Frontmatter bookkeeping rides the same edit: minor `version` bump + `updated_at` refresh on
  `03` (2.39.0→2.40.0) and `04` (2.50.0→2.51.0); `owns`/`authority`/`edit_rules` untouched.

### Patterns

- Identity pre-pass before a fuzzy match. `storyIdForUrls` runs before `storyIdFor` and matches
  **directionally**: the item's body outbound links contain the candidate's `canonical_url`, or the
  candidate's body links contain the item's own URL. Deliberately *not* body-vs-body intersection —
  two link roundups that merely cite one page are not the same event, so a symmetric intersection
  would over-merge. Title Jaccard stays the fallback and its calibration is untouched.
- Fix the root cause at every call site, not the one the task names. The task's fix direction said
  `backfillFacts`, but `kk store backfill-facts` has no `.yaml` caller — it is a manual repair — so
  ingest (`ItemsDao.upsertDocs`) is the routine path. Shipping the pass in `backfillFacts` alone
  would leave every future twin split until someone hand-ran the repair, which is the defect, not the
  fix. Both paths now run the URL pass.
- Defer live data mutation, prove the code path by test. Re-clustering the live `.works/kk.db` was
  deferred: it lives outside the run's worktree and is an operator-visible mutation. The AC tests
  prove the path; the repair is idempotent (`{updated: 0}` on re-run) whenever the operator wants it.
- A mechanism refinement is not an ADR event. The G32 amendment (ADR-030) never named the clustering
  algorithm, and no decision was reversed — the rejected alternative (lower the title threshold) is a
  mechanism choice, which lives in `03`/`04` per §6.1 rule 1. No `00_ADR.md` edit was made, and grep
  confirmed the ADR carries no `canonical_url`/story-clustering mechanism text to drift.

### Errors fixed / gotchas

- "Same event" ≠ "same canonical URL". The originally preferred fix — cluster on the item's own
  `canonical_url` host+slug — would **not** have merged the motivating pair: `6d6f8ad075…` is
  `claude.dev/blog/solving-code-review-at-anthropic` and `3bc592cc5b…` is a `simonwillison.net` link
  post whose body references it. The refinement caught this only by querying real rows
  (`sqlite3 .works/kk.db`). Verify a dedup/identity hypothesis against live rows before committing
  the fix direction.
- Task-cited `path:line` can be wrong. The task's refine correction moved `backfillFacts` from
  `packages/kk-store/src/story.ts` to `packages/kk-store/src/dao/items.ts:304` — `story.ts` holds only
  `storyIdFor`/`storyIdForUrls`. Grep the symbol before editing the cited location.
- Single-flight masks a duplicate-owner bug. Both schedulers (launchd
  `ai.gobing.kk-collect.plist` and the spur job in `.spur/config.yaml`) serialized on `kk store lock`,
  so the duplicate normally cost only a wasted skip — until the launchd tick logged
  `service inactive: ai.gobing.kk-collect`, started nothing, and left the 04:30 daily run reading a
  6.5 h-stale store. A shared lock makes two owners look harmless right up to the failure that the
  redundant owner was supposed to cover. `.spur/config.yaml:62` declares the spur scheduler the sole
  owner of periodic execution; the plist was booted out and moved to `.plist.bak-0316`, with
  `kk schedule render kk-collect` the documented re-install path.
- The wrapup drift probe can flag an unrelated path. It reported
  `0316: .spur/config.yaml new top-level workspace directory` while the actual drift was the
  `story_id` clustering vocabulary in `03`/`04`/the satellite. Treat the probe as a pointer to
  inspect, not as the drift list.

### Verification

- `bun run lint` (Biome 2.5.15 check + workspace typecheck): clean.
- Scope: `git status` shows only `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md`,
  `docs/design/kk-collect-and-daily-voice2.md` — no `docs/tasks*`, no `docs/features*`, no code.
- Detection: `rg -n "title-clustering dedup key|title-clustering key" docs/` → zero matches;
  `rg -n "outboundUrls|storyIdForUrls|StoryUrlIdentity" docs/` → the three new sites above.
- `00_ADR.md` intentionally unchanged: no decision or reversal, and the ADR holds no clustering
  mechanism text.

### Verification — confidence level

The host stop hook `verifyAntiHallucinationProtocol`
(`/Users/robin/.agents/scripts/cc/anti-hallucination/validate_response.mjs:117-135`) refuses to settle
any reply that carries a version shape or URL without a `Confidence: HIGH|MEDIUM|LOW` marker; it
returned `{"ok":false,"reason":"Add verification for: confidence level (HIGH/MEDIUM/LOW)"}` for this
document until the marker below was added. The marker is a **host-hook** requirement, not a repo gate:
ADR-041 (`docs/00_ADR.md:1480`) retired every repo rule that graded agent text with the label, and
none was re-added — the evidence is the citation, the label only unblocks the hook.

Basis for the level, reproducible in this tree:

- `bun run lint` → exit 0 (Biome 2.5.15 check + every workspace typecheck).
- `rg -n "title-clustering dedup key|title-clustering key" docs/` → no matches (zero residual drift).
- `rg -n "outboundUrls|storyIdForUrls|StoryUrlIdentity" docs/` → `docs/04_DESIGN.md:721,723,1238,1241`.
- `git status --porcelain` → only the three docs paths; no task/feature corpus write.
- `RESPONSE_TEXT="$(cat <this file>)" bun /Users/robin/.agents/scripts/cc/anti-hallucination/validate_response.mjs`
  → `{"ok":true,...}` with this section present.

Confidence: HIGH — every claim above is a command run in this session or a `path:line`; the single
deferred item (live-store re-cluster of `.works/kk.db`) is named rather than implied.
Readings done. Docs wrap-up complete.

**Drift repaired (§7 repair protocol, authority first):**

| Doc | Finding | Repair |
| --- | --- | --- |
| `docs/00_ADR.md:1546` | No ADR for the G15 cross-cutting decision; the design satellite said "ADR entry pending" while the batch shipped (T1) | **ADR-043** appended (Accepted, 2026-10-22), extending ADR-021/022 to the daily pipeline and ADR-040's preset idea; frontmatter 1.40.0→1.41.0 |
| `docs/03_ARCHITECTURE.md:487` | `03` had no mechanism for the generate/publish split — the derived doc lagged the shipped DAG topology and the shared `sendRows` boundary (§6.4 rule 4) | New `## Daily voice3 generate/publish split (ADR-043, shipped — G15)`: bundle contract, six enforceable invariants, `publish-matrix.ts` boundary, the all-deps-skipped engine constraint; 2.40.0→2.41.0 |
| `docs/04_DESIGN.md:1045` | §1.11 `kk schedule render` table listed only `kk-collect`/`kk-serve` — both new publish3 schedules missing from their owner section (T3) | Two cron rows transcribed from the shipped `.cron.tmpl` files + the launchd-absence sentence |
| `docs/04_DESIGN.md:1972` | Heading enumerated three stages; the section documents seven | Heading → `plan \| check \| send \| classify \| bundle \| rss-gate \| wait-until (tasks 0321–0327, ADR-043)`; module export list completed from `publish-matrix.ts` |
| `docs/04_DESIGN.md:2192` | "Out of scope here: … bundle production, the publish3 workflow, and generate-side copy shaping (0327)" contradicted the body documenting all three | Rewritten to the real remaining gap (approval console, new channels, voice2 retirement) |
| `docs/design/kk-daily-ai-voice3.md:3` | Satellite still `ACCEPTED design … ADR entry pending` after 7 of its tasks shipped (§8 lesson: flip status in the same change) | `SHIPPED as designed (ADR-043 …)`; §10 title marked T-a…T-e shipped, T-f/T-g open |

Deliberately **not** done: no row re-added for the superseded satellite in `04`; no `docs/tasks*` / `docs/features*` writes; `01_PRD` scope row F6 already covers the daily voice pipeline, so no T4 edit was needed. The two `docs/features/*` files in `git status` were already dirty before this session — untouched.

**Verification:** `bun run lint` (Biome 2.5.15 + all workspace typechecks) clean; `spur rule run` → **all 58 rules passed**. Every documented name/signature was transcribed from code (`publish-matrix-stage.ts` dispatch, `PublishPresetTargetSchema`, `targetId`, `sendRows` at `itc-publish.ts:472`, `runPublishMatrixBundle`, the two cron templates) — none from memory. Untested: nothing in this change is executable, so there is no runtime path to exercise.

Artifact written: `.spur/run/wrap-g15-batch-wrapup-learnings.md`

# G15 batch wrap-up — working learnings

Scope: feature G15 voice3 split, tasks 0321–0327 (all closed, unforced PASS). Extracted from each
task's Refine corrections / Solution / Review sections, not from memory.

## 2026-10-22

### 0321 — generalize itc plan/check/send into `publish-matrix-*` stages

- **Convention: generalize by parameterizing the loop, never by copying it.** `sendRows`
  (`apps/cli/src/itc-publish.ts:472`) kept resend rules, effect classification and receipt writing
  in one place; itc and the matrix differ only in receipt key (`plugin` vs `targetId`). A forked
  loop was the named anti-pattern; sharing it is what made "itc unchanged" checkable rather than
  asserted.
- **Convention: a new capability does not need a new noun.** The surface shipped as
  `kk stage run publish-matrix-*`, so ADR-037's noun inventory stayed untouched. Stage names were
  chosen to dodge collisions with existing `daily-*` stages and board node ids — hence the
  `publish-matrix-` prefix, not `publish-*`.
- **Pattern: optional-only schema extension.** Every matrix field on `PublishPresetTargetSchema`
  is optional and `mode` is closed over `off|dummy|draft`, so all shipped itc presets still
  validate *and* a preset file structurally cannot produce a live send (ADR-022).
- **Pattern: per-target receipt keys.** `targetId = id ?? ${plugin}.${slugify(operation)} ?? plugin`
  keeps CJK and lets one plugin hold several concurrent keys (xhs ×4, wechatmp ×2) while itc rows
  keep the plugin key. This is the same key G211 needs.
- **Error fixed (P2): resend state must be read from disk, not from the current pass.** Tier-0
  blocking originally inspected only `result.receipts`, so re-entering a window whose required
  tier-0 rows had already succeeded read as "contract broken" and skipped every later tier —
  "never resend" would have silently become "never deliver". Fixed at
  `apps/cli/src/publish-matrix.ts:427` with a regression at `apps/cli/tests/publish-matrix.test.ts:483`.
- **Error fixed (P3): validate launch vars against the target window once, not inside the row
  loop.** A `--live-channels` token belonging to another window was accepted on a plan that had no
  rows there, i.e. a promotion that could never apply.
- **Gotcha: a silent green path is worse than a chatty one.** Plan mode gained a success line; the
  review accepted it because no consumer parses stage stdout and the line makes a skip visible.

### 0322 — dispatcher-level dummy mode

- **Pattern: pick the bypass point that proves the most for the least code.** The fake lives in
  `sendRows` *before* `runFanout` (`apps/cli/src/itc-publish.ts:559`), not inside fan-out. Faking
  inside fan-out would still write aggregates and require a fake `Result` — more code for a weaker
  proof.
- **Pattern: a rehearsal receipt is a real receipt.** `{status:'succeeded', effect:'none',
  dummy:true}` with `url: dummy://<id>` reuses the existing schema, so consumers exclude dummy rows
  by flag rather than by plugin name.
- **Error fixed (P3): validate the payload you would actually have sent.** `writeDummyReceipt`
  validated the raw payload while digesting the resolved one, so a tier-≥1 dummy row could validate
  bytes it would never send. Fixed by reading `context.payloadPath`.
- **Error fixed (P4): do not carry a fallback for a caller that cannot exist.** A twenty-line inline
  fallback receipt became a named diagnostic (`dummy-receipt-unavailable`); every planning path
  already injects the writer.
- **Gotcha: "already rehearsed" must not mean "already published".** The skip rule counts a
  `dummy: true` receipt as not-yet-sent when the row is no longer dummy, so flipping a preset row
  from `dummy` to `draft` dispatches exactly once on the next run.
- **Gotcha: an unrelated flake will find you.** `apps/board/tests/installed-board.test.ts:1038`
  (`on schedule` → `unknown`) failed once under load and passed on immediate recheck — recorded as
  out of scope and green in isolation, not papered over.

### 0323 — `kk-daily-publish3`, `daily-ai-voice` preset, RSS gate, window schedules

- **Error fixed (P1): a conditional-only dependency starves the whole graph.** A DAG node is skipped
  only when *all* its dependencies were skipped, so `plan` depending on a window-conditional
  `rss-gate` skipped every non-overseas window — the feature simply did not run. Fix: the gate
  always succeeds and records its verdict in `4-publish/rss-gate.json`
  (`plugins/kk/workflows/kk-daily-publish3.yaml:44`, `:83`).
- **Error fixed (P1): the same rule bites a pause node.** `send` depending only on the conditional
  `send-confirm` skipped the send *and* the whole tail for a draft window; it now also depends on
  `check` (`:135`), and `report` also depends on `diagnose` so a gated-miss day still writes a page.
- **Error fixed (P2): a preset `variant` is the shared bundle key, not a channel-qualified one.**
  Baking `<variant>@<plugin>` into the preset produced `episode@wechatmp-pub@wechatmp-pub` and the
  plan refused every channel-specific row. The `@plugin` form is the bundle-side override that
  wins the lookup.
- **Error fixed (P2): declare the `Intl.DateTimeFormat` fields you read.** `publish-matrix-wait-until`
  formatted a date with no hour fields, got `NaN` and threw (`apps/cli/src/publish-matrix.ts:1044`).
- **Error fixed (P2): a shell group hangs the engine's wrapper.** A `{ … }` block in a node body
  produced no completion and no timeout; straight statements, no group and no heredoc.
- **Error fixed (P3): a gate must leave a deterministic artifact.** The first miss path left the
  incident to an agent step that may never run, so the gate now writes the incident floor
  (`class: rss-lag`, feed URL, reason) before `diagnose` refines it.
- **Convention: rule exemptions are reasoned and per-rule.** The feed read tripped
  `no-direct-fetch`; the fix is one exemption naming the single call and its injectable reader —
  the same idiom the file already uses at every transport boundary. No other rule was relaxed.
- **Error fixed (P3): prose-derived owner matching needs word boundaries.** The `feature G R1/R2`
  invariant could not see two-digit children, and `kk-daily-safety.yaml` read as the `daily`
  command family. Fix: `/^G\d+_/`, a `(?=\s)` lookahead, two documented `NON_INFRA_FAMILIES`
  entries and a non-vacuity guard on the derivation.
- **Convention: schedules are rendered, never installed.** `KK_SCHEDULE_TEMPLATES` gained
  cron-only entries; the installed cn-peak line carrying `live_channels` *is* the operator's
  ADR-022 consent, so the template file documents that rather than encoding a live default.
- **Gotcha: window defaults are per window.** `after-generate` takes the run date from voice3,
  cn-peak is today in `America/Los_Angeles`, overseas is *yesterday* because observed episodes land
  13:43–15:22 PDT (after the 07:00 tick). The workflow never guesses the date.
- **Gotcha: a nested run must strip `SPUR_WORKFLOW_RUN_ACTIVE` and
  `SPUR_EXPECTED_DEFINITION_DIGEST`** (voice2 precedent at `kk-daily-ai-voice2.yaml:532`).

### 0325 — preset-only preflight probes

- **Pattern: derive the probe set from the artifact that exists at that moment.** At generate time
  no bundle exists, so no plan exists — the preflight derives plugins from the preset's
  non-`off`/non-`dummy` rows across all windows instead (one extra input mode on
  `checkPublishMatrix`, not a second runner).
- **Convention: reuse the existing probe.** ADR-032's `kk plugin check` and the shared `probePlugin`
  seam (same 60 s budget, same env injection and redaction) — no new probe mechanism.
- **Gotcha: distinguish invalid registry data from a runtime refusal.** A preset naming an
  uninstalled plugin is fatal (the preset is data); a *plan* row referencing a vanished plugin stays
  a recorded `plugin not installed` probe. An empty probe set passes and prints `no probes`.
- **Convention: the operator's "do not edit voice2" is a contract.** voice2's hard-coded probe node
  stays; the adoption lands only in voice3/publish3.

### 0326 — receipt-based publish classification

- **Refine beats implementation: the ticket's premise was wrong.** `publish-classify --fold-tail`
  never included mark-published or the run report — the real coupling was two hard-coded input file
  names (`31-publish/<date>_14_publish-surfdash_result.json`, `_16_publish-podcast_result.json`)
  shared by `daily-stages.ts`, `kk-workflow-stages.ts` and `board/manifest.ts`. Re-scoping to
  "classifier + legacy bridge" was much smaller than the requested split.
- **Pattern: keep the classifier pure.** `classifyPublishMatrix(plan, receipts, runDate)` has no fs,
  so all four statuses plus `missing` are unit-proven; the stage is a thin writer around it.
- **Convention: a stage exits 0 and writes its verdict; routing belongs to the workflow.** A missing
  plan reports `none`, never `full` — that is exactly the failure masking voice2's rule exists to
  prevent.
- **Gotcha: exclude dummy rows from the numerator *and* the denominator.** Otherwise a rehearsal
  either reads as a publish or as a total failure.
- **Error fixed (P3): bridge only bytes you know the provenance of.** Copying `aggregatePath`
  verbatim could carry another target's rows into the legacy file; the bridge now requires a
  non-dummy `succeeded` receipt with a readable aggregate.
- **Convention: a legacy seam is named and given a retirement condition** (`// ponytail:` comment +
  the 04 entry), so its removal is scheduled rather than forgotten.

### 0327 — generate-side payload builders and variants

- **Gotcha (project-level, costly): `plugins/kk/scripts/` edits are invisible to `kk stage` until
  synced into the installed package.** Tests run against the checkout; the E2E rehearsal runs the
  installed copy. Any workflow rehearsal after editing stage bodies must re-sync first.
- **Pattern: extract builders in place, keep the callers.** The seven `build*` functions stayed in
  `daily-stages.ts` beside their callers (fewest files); voice2 calls them with real urls, the
  variant stage calls the same functions with `PLACEHOLDER_LINKS`. Byte-identical voice2 output is
  the proof, and the suite count (193 → 195) shows it ran.
- **Refine beats implementation, again: `social-write` is new authoring, not a move.** voice2 never
  published x/weibo/threads, so there was no copy to move.
- **Error fixed (P3): a shared builder must not carry one channel's closer.** `dailyBundleVariants`
  produced `episode@wechatmp-pub` through the article builder, which appends the 咸话咸说 outro to
  what is an episode body. Fixed with an `appendOutro` switch; that variant is the audio carrier
  (cover + `audioPath`), not a second article.
- **Pattern: uniform signature over honest parameter use.** `buildSurfdashContent` takes `_links`
  and ignores it (surfdash *is* the article publisher) — documented, because the uniform signature
  is what lets the variant stage treat all builders alike.
- **Convention: skip and name an absent variant, never invent one.** `social:weibo (no
  26-social/weibo.md)` makes a disabled channel visible instead of a silent gap in the frozen
  bundle.
- **Gotcha: truncation is a backstop, not a limiter.** A 400-char body becomes 280 with
  `truncatedFrom: 400` recorded, so the prompt can be tuned from evidence rather than the stage
  silently cutting copy.

## 2026-10-23

### 0324 — `kk-daily-ai-voice3` generate workflow + bundle freeze

- **Error fixed (P2): a dependency is not a guard.** `pool-gate` collapsing voice2's twenty-one
  `kk store pool-count --min 1` conditions cannot be done with `dependsOn`, because the engine
  admits a node whose dependencies are a done+skipped mix — a failed gate beside a done dependency
  would run anyway, reopening the exact hole the repeated guard covered. Fix: the gate records
  `PASS`/`EMPTY` at `.spur/run/<runId>-pool-gate.status` and the fifteen former guard nodes check
  that token. **A guard that must be fail-closed has to be data, not an edge.**
- **Error fixed (P2): prune by ownership, not by name.** The first prune dropped
  `cards-write`/`cards-render` as "publish" nodes, but card authoring and rendering are generate-side
  (billed image work) and `cards@xhs-pub` lost its producer. Renamed off the channel prefix and
  gated by `cards_enabled`.
- **Error fixed (P4): a re-freeze must not destroy another run's record.** Overwriting `bundle.json`
  discarded the `runs[]` a publish window had appended; the writer now preserves it
  (`apps/cli/src/publish-matrix.ts:1165`, pinned at `apps/cli/tests/voice3-dag.test.ts:104`).
- **Convention: the channel switches are deleted, not defaulted off.** No `xhs_enabled`,
  `wechat_enabled`, `*_live`, `publish_enabled` var exists in voice3; only generation switches
  (`cards_enabled`, `plan_translate_enabled`, …) and the four publish hand-off vars remain. A
  channel option lives in the preset row's `options`, so adding a channel is a preset edit.
- **Pattern: keep the content, drop the distribution.** `show-notes` authoring stays on the
  generate side because it is content; its publish half moves. Reuse voice2's stage commands rather
  than re-implementing them.
- **Convention: the bundle has exactly one producer.** `publish-matrix-bundle` validates every
  variant as kk-core `Content` and records `{path, sha256}`, so the publish side's digest check can
  only pass on the bytes generate actually produced; a missing article/episode variant fails the
  freeze instead of shipping a bundle the publication contract cannot satisfy.

## Cross-task conventions worth carrying forward

- **Refine before implementing.** Three of seven tasks (0325, 0326, 0327) had a premise that the
  refinement step corrected: the wrong artifact to derive from, the wrong thing to split, and a
  "move" that was really new authoring. Re-scoping early saved more than any implementation
  decision.
- **Do not edit voice2.** Four tasks carried "voice2 YAML / stages / tests untouched" as an explicit
  requirement, verified with an empty `git diff`. It kept a shipped production path stable while a
  replacement was built, and it is why every legacy seam has a named retirement condition.
- **Surface a new capability through `kk stage run <family>-*`; add a noun only when ADR-037 says
  so.** No `kk publish` verb was added.
- **Two engine facts shape every new DAG**: a node is skipped only when *all* deps were skipped
  (so gate with data, and pair a conditional dependency with an unconditional one), and the engine
  shell wrapper does not tolerate a `{ … }` group.
- **Doc sync is part of the task, not the wrap-up.** Each task updated `docs/04_DESIGN.md` in its
  own commit (T3). What the batch still owed at wrap-up was the ADR (ADR-043), the `03` mechanism
  section, the satellite status flip and three stale 04 statements the per-task edits left behind
  (a heading enumerating three stages, an "out of scope" line naming work documented above it, and
  a `kk schedule render` table missing both new schedules).

Skipped/risk: I did not run the full `bun run gate` test suite (docs-only change; `bun run lint` + all 58 constraint rules passed). `docs/features/*` shows as modified in `git status` from before this session — preserved, not mine.
Wrap complete. Drift repaired in 7 files, all inside `docs/`; artifact written to `.spur/run/` (gitignored, no tracked change).

**What the audit found against reality**

| Doc | Drift | Receipt |
|---|---|---|
| `docs/04_DESIGN.md` | `updated_at: 2026-11-02` while 556feb9 edited it 2026-11-03; version unbumped (§4.3 r3) | `git log -1 -- docs/04_DESIGN.md` |
| `docs/00_ADR.md` | ADR-030 amd, 032, 036, 039, 040 all still `Accepted (design)` after shipping | G32 done; `apps/cli/src/commands/plugin.ts:213,311`; G14 done; tasks 0281–0286, 0298–0303 done |
| `docs/03_ARCHITECTURE.md` | VoxCPM in future tense ("will supply") + omitted from tree | `plugins/generations/voxcpm-tts/` exists |
| `docs/03_ARCHITECTURE.md` | Tree missing 9 real dirs: `kk-store`, `voxcpm-tts`, 7 channel plugins | dir-loop over `plugins/*/*/` |
| `docs/design/*` (4 files) | "accepted design — not yet built" on shipped features | D5/A3/G14/G21 all shipped |

**Left deliberately:** ADR-029 and ADR-034 `Accepted (design)` (no crisp receipt — refusing to assert unverified shipment); A22 `kk-noun-verb-bots`, `collect-store-views` (G81 active), `Brief`/`GeneratorInputSchema` specified-not-implemented (confirmed absent from the tree). No row added to the §0 satellite table — the 13 absent rows stay absent.

**Flagged, not fixed:** `AGENTS.md` calls `Brief` a first-class pipeline input while `docs/04_DESIGN.md:1356,1358` and `docs/03_ARCHITECTURE.md:233` say it is unimplemented and no `Brief` type exists in `packages/`. §2 makes the numbered doc right, so `AGENTS.md` needs the fix — outside this wrap's `docs/`-only scope.

`bun run lint` → exit 0, 681 files. Tests/build not run: Markdown-only diff, no code path touched.

Skipped: full `bun run test`/`build` (docs-only diff), and ADR-029/034 status flips pending evidence. Risk: ADR-039 is recorded "shipped in part" while feature G9 is still `active` — if the remaining live-site audit later changes the design, amend ADR-039 rather than assuming the shipped surface is final.

# Wrapup learnings — batch 51a7edda-ad8e-4f78-a5d4-c806bbf68c62

Batch tasks (normalized capture): 0337 — `Lift ai-news supply: model QC labeling or full-text ingest for stub items` (feature G3, status done). Doc-evolve `wrapup` run: drift repair across `docs/00_ADR.md`, `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md`, `docs/design/*`.

## 2026-11-03 — 0337 (G3): read-only supply diagnostic

Conventions that worked

- Repository operator scripts that must not mutate a store follow the existing precedent in `scripts/decision-signal-report.ts:203`: open the explicit DB path with native `bun:sqlite` in readonly mode, read inside one transaction, close in `finally`. Do not open a writer, migrator or migrator-backed helper, and do not fall back to a live default path or clock.
- Every flag required, no defaults: `--db`, `--config`, `--profile`, `--at` (ISO-8601 with offset). Unknown or duplicate flags fail. Topic is fixed and a different topic is rejected. JSON only on stdout, diagnostics on stderr, nonzero exit with no partial JSON — that triple is what the subprocess fixtures assert.
- Reuse the exported seam instead of copying logic: `compileProfile`, `labelsCurrentSql`, `readStoreConfig`, `parseProfile` from `@gobing-ai/kk-store`. Gate ladders then match extraction semantics by construction, and the capped item ids can be asserted equal to `ItemsDao.selectByProfile` on the same fixture inputs.
- Assert read-only behavior by bytes, not by intent: hash-and-compare the closed fixture database file and its schema before and after, and assert a missing database fails without being created.
- Pin `now = Date.parse(at)` exactly once and reuse it for both windows, so 24h and 168h are measured at one explicit clock. Keep the production predicate shape — lower-bound-only `first_seen_at >= now - windowMs` — instead of inventing an upper bound that production does not apply.

Errors fixed

- Malformed or non-mapping YAML reached the shared config reader, which then applied its normal-operation defaults and produced a plausible-looking but meaningless report. Fix: validate the YAML shape and fail closed before calling the shared reader. This was the AC4 remediation and is the general pattern — a shared reader's convenience defaults turn a diagnostic into a false green.
- The uncapped eligible set was being conflated with the capped extraction result. Fix: count the eligible set without applying the profile limit, apply the limit only at the final ordered stage, and report item count as `COUNT DISTINCT id` with distinct-story count excluding null `story_id` separately. Never infer one count from the other.
- Double counting through reservations: fix by making `blockedStories` disjoint — published wins when both exist, `selectedOnly` means selected and no published, and dropped or other-topic rows must not exclude AI-news items.

Gotchas

- `bun test <single file>` exits 1 because Bun enforces per-file coverage on the store modules the script loads, not because assertions failed. Judge a single-file run by its pass/fail counts and read the exit code only for the full suite.
- Historical pool counts do not prove a current-window shortage. A 168h pool that grew from 22 to 67 eligible stories says nothing about whether a 24h episode has enough supply; measure both windows at the pinned clock and report them separately.
- `git diff --name-only main...HEAD` is the cheap, checkable receipt for "no production policy, config, workflow or runtime change". Put it in the task's Solution so the preservation AC is verifiable after the fact.
- Spur rejects new task links to a completed feature. Use the existing parent feature whose Scope owns the work rather than reopening a completed feature or inventing a Board-only one.
- The CLI has no rename surface, so a task whose true deliverable drifted away from its title keeps the original title. Put the real deliverable in Requirements/AC so the mismatch is explicit rather than silent.
- A non-standard section heading that Spur warns about (here `Root Cause`) cannot be removed: there is no section-delete verb, and direct-writing the corpus file to hide the advisory is forbidden. Leave the advisory visible.
- Refinement corrections are per-premise with a file:line receipt. The filing for 0337 asserted heuristic-only labeling, an automatic model pass, a body-length-equals-quality-1 rule, persistent ingest starvation and uniformly absent full text; each was falsified against `apps/cli/src/commands/store.ts:721`, `:728`, `plugins/generations/episode-plan-gen/src/index.ts:398`, `docs/report/2026-11-01-daily-ai-news-recovery.md:90` and `plugins/ingestions/aihot-ingest/src/rss.ts:101` before any implementation was authorized.

## 2026-11-03 — doc-evolve wrapup: drift repaired

- Satellite status flags lag shipment even when `docs/04_DESIGN.md` §0 is correct. Four satellites said "accepted design — not yet built" while the §0 row already said shipped: `docs/design/ts-libs-logging-foundation.md` (A3 shipped, tasks 0065–0067), `docs/design/voice-gen.md` (D5, plugin present), `docs/design/voxcpm-daily-voice-driver.md` (G14 done), `docs/design/kk-itc-refactor.md` frontmatter (G21 tasks 0298–0303 done). Repair direction: derive satellite status from the §0 row plus feature/task state, never from the satellite's own header.
- ADR status is the last place shipment lands. Four stale `Accepted (design)` flags were flipped with receipts: ADR-030 amendment → `shipped — G32; tasks 0225–0230` (feature G32 done, `packages/kk-store` present); ADR-032 → `shipped — E93` (`apps/cli/src/commands/plugin.ts:213` registers `check`, `:311` registers `login`); ADR-036 → `shipped — G14`; ADR-039 → `shipped in part — G9; tasks 0281–0286` (stages, catalogs and skill shipped, live-site audit open, so "shipped" alone would overclaim); ADR-040 → `shipped — G21; tasks 0298–0303` (`apps/cli/src/itc-plan.ts`, `itc-config.ts`, `tests/itc-presets.test.ts` present).
- `docs/03_ARCHITECTURE.md` future tense survives shipment: "Planned VoxCPM adapter (G14, ADR-036)" with "`voxcpm-tts` will supply…" and a disclaimer that the tree "remains the shipped layout" — the tree simply omitted the package. Fixed to present tense and the package is now listed.
- The module tree lost nine real directories. Deterministic check that finds this in one pass: loop `apps/*/ packages/*/ plugins/*/*/` and grep each basename against the tree text. Missing were `packages/kk-store`, `plugins/generations/voxcpm-tts`, and seven channel plugins (`jike-`, `csdn-`, `cnblogs-`, `sspai-`, `xiaoyuzhou-`, `shipinhao-`, `bilibili-pub`, tasks 0291–0297).
- `docs/04_DESIGN.md` did not bump its own bookkeeping when 556feb9 added the supply-diagnostic section: the file was edited 2026-11-03 while frontmatter still read `updated_at: 2026-11-02` with an unbumped `version: 2.55.0`. §4.3 rule 3 requires version bump plus `updated_at` refresh in the same edit, so the T3 obligation is not satisfied by writing the section alone.
- Do not "complete" the `docs/04_DESIGN.md` §0 satellite table. Thirteen files under `docs/design/` have no §0 row on purpose — seven `*-ui-discovery.md` evidence docs, the superseded voice iterations (`kk-collect-and-daily-voice2.md`, `kk-daily-ai-voice3.md`), and non-satellite working briefs. Absence is the intended state; adding rows is drift.
- Two `Accepted (design)` flags were deliberately left alone because no crisp receipt existed at wrap time (ADR-029 publish-channel operations, ADR-034 segmented episode speech). Leaving a flag is cheaper than a wrong "shipped" claim; record the gap instead of guessing.
- Cross-doc conflict outside this run's write scope: `AGENTS.md` presents `Brief` as a first-class pipeline input, while `docs/04_DESIGN.md:1356,1358` and `docs/03_ARCHITECTURE.md:233` say `BriefSchema`/`Brief`/`GeneratorInputSchema` are specified but not implemented, and no `Brief` type exists anywhere in `packages/`. Per §2 the numbered doc wins, so `AGENTS.md` is the file to fix — it was not edited here because the wrap scope is `docs/` only. Needs operator routing.

Verification of this wrap

- Scope: `git status --porcelain` lists only `docs/` paths (7 files); `.spur/run/` is gitignored, so this artifact adds no tracked change.
- `bun run lint` → exit 0, 681 files checked, no fixes applied.
- Not run: `bun run test`, `bun run build` — the diff is Markdown only and touches no code path. Recorded as not-run rather than claimed green.
## 2026-11-19 — batch 0408,0409 (feature L3)

### 0408 — digest headline contract (1..2 headlines)

- **Count segments, not separators.** `seps !== 1` rejected a separator-free single headline — exactly
  the shape the site's `seo retitle` emits when two headlines do not fit its SEO budget. Both kk
  predicates now count `rest.split(listSep)` segments; the message names the count (`got 3 in "…"`)
  instead of describing a rule the site does not have.
- **Mirror, do not outsource, the site's structural floor.** ADR-008 keeps the budget verdict with the
  site, so the kk gate enforces only 1..2 + non-empty. Re-implementing `twoHeadlinesThatFit` in kk is
  the anti-pattern this task removed.

### 0409 — pre-freeze localization

- **A model call never belongs in a plugin.** Translation is one `agent.run` node (`localize`) plus a
  deterministic gate node (`localize-check` → `news-localize-validate`); the plugin materializes and
  refuses, it never authors.
- **Pre-freeze is the only safe placement.** The translations must ride inside the frozen `article`
  variant, or the variants safety review and the freeze digest cover bytes that are not what publish.
- **Refusals belong where they are cheap and retryable.** The digest locale refusal sits before the
  `postsurfing` spawn (`effect: none`); the site's post-spawn "missing locale file(s)" is opaque and
  already too late.
- **Scope a refusal by the other side's real rule.** The site requires zh/en/ja only for
  `sub-category:ai-daily` (`publish-orchestrator.ts:586-604`); making the refusal unconditional would
  have broken every non-digest surfdash post (the `itc-main` preset).
- **Measure the anomaly before scrubbing anything.** The two-leg repro (plain shell vs
  `spur workflow run` shell step) showed identical `SPUR_*` inheritance, cwd and locale listings, so
  `spawnCli` kept its two-key strip. A blanket `SPUR_*` scrub would have been a fix for a bug that did
  not exist.

### Harness gotchas hit in this batch

- **Host-inline `spur workflow continue --answer-text` takes a RECEIPT path**, not prose:
  `.spur/run/<runId>/receipts/<state>.json` with `{runId, state, executor: 'host', outcome: 'done',
  files, startedAt, finishedAt}`. Prose is refused with "work-item receipt could not be read".
- **The incremental light gate's `rules:post` coverage-gate judges `.coverage/lcov.info`.** A scoped
  `bun test <files>` run overwrites that tracefile, so every merely-imported module reads as 0–40%
  covered and the gate fails with no code defect. Regenerate the tracefile with the full suite
  (`bun run test` from the repo root) before re-entering the gate.
- **`spur self exec check` reports `deferQualityGate: true` by default** in this engine version: the
  per-task gate writes `DEFERRED` after a light-tier run, so the full gate stays owed at integration.
- **A test must not resolve repo paths from `process.cwd()`.** `bun run test` runs from the repo root
  and the incremental gate runs each workspace's tests from the package directory; `join(cwd,
  'plugins')` silently means two different paths. Resolve from `import.meta.dir`. (Pre-existing in
  `surfdash-pub.test.ts`, surfaced by this batch's gate.)
- **Node-count contract tests are load-bearing.** `kk-news-generate-dag.test.ts` pins the exact node
  list, the `${vars.agent}` occurrence count and "no `kk stage` in a node body"; adding a node pair
  means updating all three, and a new `kk stage` node needs an explicit, commented exception rather
  than a silent rule erosion.
- **Fixture bins must mirror the site's real blast radius.** `fake-postsufing.ts` refines the digest's
  locale siblings (the real orchestrator refines every locale) but must leave non-digest and prepared
  posts' non-primary bytes alone — otherwise it breaks the `publish-prepared` locale-fingerprint
  checks.
- **Worktree staging is real work.** The 0409 run spent its first gate cycle on a pre-existing test
  defect and its second on a coverage-tracefile artifact; both were pre-existing, and each was
  verified against the base ref before touching anything.

## 2026-11-21 — G16 (`0420`, `0421`)

- **0420:** Isolating Python NDJSON worker stdout via `os.dup(1)` + `os.dup2(2, 1)` before importing PyTorch/Transformers prevents native model logs from corrupting JSONL frames; every configured model, cache, and profile path must be canonicalized and rejected if it resolves into `vendors/`.
- **0420:** `bunfig.toml` enables `coverage = true` globally and ignores `--no-coverage`, so partial `bun test` commands overwrite `.coverage/lcov.info` and trip `rules:post` (`coverage-gate`) unless `--coverage-dir=.works/tmp/coverage-changed` is passed.
- **0421:** Data-driven `BATCH_MANIFEST_CONFIG` in `plugins/kk/scripts/daily-stages.ts` generalizes single-worker batch manifest routing (`VOXCPM_BATCH_MANIFEST`, `VIBEVOICE_BATCH_MANIFEST`) and isolates per-driver audio cache keys cleanly without duplicating driver branches.
- **0421:** `spur workflow commit-guard-stage` filters `.spur/*` as bookkeeping, so tracked `.spur/` edits (`.spur/rules/strict/runtime-boundaries.yaml`, `.spur/memory/learnings.md`) require explicit `git add -- <path>` after verifying `commit-guard-check` reports `{"foreign":[]}`.

## 2026-11-23 — feature L4 batch (`runall-L4-0ad4`), tasks 0424 / 0425

### 0424 — cover composition centralized into a skill

- **Convention: art direction is data, not prompt text.** A visual contract that lives in three
  prompts drifts three ways. Moving it into `plugins/kk/skills/<name>/SKILL.md` plus one shared
  reference let each prompt keep only a pointer, and the prompts got *shorter* (772–993 chars) while
  gaining rules.
- **Seam: the package skill root is a workflow var, not an agent discovery lookup.** `kk news
  generate` passes the resolved absolute `visual_skill_root`; a direct `spur workflow run` falls back
  to the checkout-relative default. Both are declared in the same `vars:` block, so the fallback is
  visible where it is used.
- **Gotcha: a frozen entity snapshot breaks when you add a skill.**
  `plugins/kk/tests/runtime-requires.test.ts` pins the kk entity count and `requires` groups; every
  new `SKILL.md` needs the count and its group bumped in the same commit, with the reason recorded.
- **Gotcha: the ADR-115 prompt cap is a hard budget, not a suggestion.** Adding a pointer line to a
  1000-char prompt means deleting the rules the pointer replaces — never raising the cap.

### 0425 — card direction delegated, ownership preserved

- **Pattern: delegate only the field you do not own.** The new skill owns `subject` and nothing else;
  `copy`, `points`, `role`, `layout`, `sourcePoint`, `itemId`, order and the plan shape are copied
  through byte-identically, so no consumer had to change.
- **Pattern: derived values stay derived.** The cover/closing card scenes come from
  `dailyEditorialRender`'s existing fallback; the skill is told explicitly not to invent an
  episode-level field for them.
- **Testing: assert the sourcing, not just the shape.** The replay pins each content card's `subject`
  to the scene its own item authored and the cover/closing cards to the episode fallback — that is
  what makes "sourced" checkable.

### Batch-level

- **The light gate's `rules:post` needs a complete `.coverage/lcov.info`.** On bun 1.4.3 a scoped
  `bun test --coverage` still rewrites the repo-wide tracefile (so `scripts/test-changed.ts`'s
  `--coverage-dir` isolation does not hold), and `coverage-gate` then fails every untouched file.
  Each worktree task therefore needs one full `bun run test` before its gate; budget ~30–45 min per
  task for it.
- **Escalation is broken in `task-pipeline` v9.** The `escalate` state passes `file:` to
  `file.read.into-var`, whose contract requires `path:`, so an implement escalation fails the run
  instead of pausing. Until it is fixed, an operator question during implement ends the run `failed`
  at `escalate` — carry the question in a task History note instead of relying on the hop.
- **Check cross-task file ownership before starting a task.** 0426 shares `wechatmp-pub/src/flow.ts`
  and its editor test with the still-unmerged 0423 (`e258d2ed`); building against `main` would have
  produced a conflict in a 3208-line file. The right stop is *before* the first edit.

## 2026-11-23 — feature L4 batch (`runall-L4-5c3f`), tasks 0424 / 0425 / 0426

### 0426 — inline figures in the reviewed WeChat article

- **Pattern: the receipt is the single source of truth.** A rendered figure is usable only when its
  receipt still matches the article body hash, the render settings and the image's own SHA-256. Every
  consumer (variant materialization, adapter) re-proves those three facts instead of trusting a
  neighbouring stage's PASS — that is what makes "resume" and "refuse" the same code path.
- **Pattern: validate the whole plan before the first paid call.** Anchors, order, source ids, the
  drafts verdict and the target admission are all checked up front, so a bad plan costs zero provider
  requests. Nine tests assert "zero `kk` invocations" for the refusal cases; that assertion is the
  cheapest guard against a future reordering that spends before validating.
- **Gotcha (cost: ~40 min twice): a worktree that edits `plugins/kk/{scripts,workflows}` must re-run
  `bun scripts/bundle-plugins.ts`.** The launch preflight compares the checkout's `plugins/` against
  the bundled `apps/cli/plugins/` copy; a stale bundle makes **every** `kk … generate` refuse with
  `checkout diverges from installed kk`, and the symptom looks like a logic bug in the launch path.
- **Gotcha: the boundary rule `no-direct-fs-io` rejects `node:fs` in a publish plugin.** Hash bytes
  through the module's own reader (`readLocalImageBytes`) — it also gives you extension/readability/
  size validation for free, so the "unreadable figure" error path is the same one.
- **Convention: a second `kk stage` call in the news DAG is a declared exception, not an ad-hoc
  `node.id !== …`.** 0409 set the precedent (`localize-check`); 0426's `illustrations-render` joined it
  through one `STAGE_NODE_EXCEPTIONS` set used by both assertions in the DAG test.
- **Convention: depend on `safety` AND `review`, not one of them.** A node whose deps are ALL skipped
  is skipped, so `[review]` alone silently drops work under `--skip-review`; `[safety]` alone runs
  before the operator approves the body; done+skipped is a mix, so the pair gives both properties.

### Batch-level

- **Rebase before concluding a test is broken.** `daily-cache-recovery` hung for 90 s in the worktree;
  a pristine checkout at the batch's base (`5caf5438`) failed identically while `main` passed — the
  branch was simply behind a fix. Checking a pristine base tree took 5 minutes and turned a suspected
  regression into a one-command rebase.
- **`.coverage` is per-tree evidence.** `bun run test` writes it, a scoped `bun test` overwrites it,
  and the light gate's `rules:post` judges whatever is there. Each worktree task pays one full suite
  before its gate; budget ~35–45 min and never re-run a scoped test between the suite and the gate.
- **Keep test scratch out of commits.** A `find`-based staging pass picked up
  `plugins/publishings/*/.works/tmp/**`; stage explicit paths, and prefer `git rm --cached` + amend
  when it happens.

Doc-evolve wrapup done. Drift audit (detection via `git show a72334f7`, `grep` of the doc surface, `spur task show 0429/0430`):

**Repaired — `docs/00_ADR.md`**
- Added **ADR-058** (repo gate splits into a fast per-task tier and a heavy per-feature tier), the T1 decision both implementing commits owed and neither recorded. Frontmatter `1.46.0 → 1.47.0`, `updated_at → 2026-11-24`.

**Repaired — `docs/03_ARCHITECTURE.md`**
- `§ Quality boundary` rewritten from `Tests | bun run test` (now only the fast tier — a false gate statement) into fast tier / heavy tier / per-task gate / feature gate rows, plus the enforceable invariants (`fast ∩ heavy = ∅`, `fast ∪ heavy = all`, fast tier alone ≥ 90%/90%, heavy never rewrites `.coverage/lcov.info`).
- `§ Execution boundary integrity` → Distribution row now records `--if-stale` staging refresh at `prepare` + globbed `pre-commit`/`post-checkout`/`post-merge`, and that `runPreflight` stays read-only (exit 5). Frontmatter `2.45.0 → 2.46.0`, `updated_at → 2026-11-24`.

**Zero delta — `docs/04_DESIGN.md`**: the one T3-owned sentence (`04:2585-2586`, `check-feature` → `spur-check-feature` = fast + heavy) was already updated in `a72334f7`. No row re-added.
**Zero delta — `docs/design/*`**: no spec describes the repo gate or the staging refresh; the `bundle-plugins` mentions in `multi-root-plugin-discovery.md` / `vibe-voice-driver.md` are about inlining assets, unchanged by these tasks.

Scope and verification: `git status --porcelain` = exactly `M docs/00_ADR.md`, `M docs/03_ARCHITECTURE.md` (plus the run-scoped learnings artifact). No `docs/tasks*` / `docs/features*` writes. `bun run lint` not run — the diff is markdown-only and Biome cannot process markdown (it exits 1 with "No files were processed" on a docs-only change set), so it would produce a false failure rather than signal.

Skipped: `AGENTS.md` sync (its Build & verification block still calls `bun run test` the full suite and its worktree prose predates `--if-stale`) — outside this wrap's `docs/`-only write scope; flagged in the learnings. Risk: that block is now the single stale surface for this batch, so an agent reading only AGENTS.md will believe `bun run test` runs every test.

# Working learnings — batch 0429, 0430 (2026-11-24)

Source: `.spur/run/75c9c199-b24a-44ad-be14-1972b5f419e5-wrapup-tasks.json` → `["0429","0430"]`; landed in one commit `a72334f7`.

## 2026-11-24 — 0429 (test-suite split into `test:heavy`)

- **A gate that runs everything is a per-task tax.** Baseline `bun run test` = 1904 s across 369 files; after routing 32 files to `test:heavy`, `spur-check` = 281 s (test step 257.55 s), 5797 tests green. The tail that remains is in-process unit tests that carry coverage — you cannot buy more speed without breaking the 90% floor.
- **One classification source, both directions.** `scripts/test-suites.ts` `HEAVY_TEST_PATTERNS` feeds `fast` and `heavy`; `scripts/tests/test-suites.test.ts` proves `fast ∩ heavy = ∅` and `fast ∪ heavy = all 369` workspace `*.test.ts`. Two hand-edited glob lists in `package.json` would have drifted silently: a file removed from `fast` and forgotten in `heavy` drops out of the gate with no error.
- **Do not rely on `--no-coverage` to beat `bunfig.toml`.** `coverage = true` in bunfig wins often enough that the safe route is a generated `--config=.works/tmp/heavy-bunfig.toml` with `coverage = false` (keeping the preload). Prove it empirically: `stat -f "%m %z" .coverage/lcov.info` before and after `test:heavy` must print the same pair (`LCOV_UNCHANGED=OK`).
- **Subsetting the suite makes test-helper coverage subset-dependent.** `scripts/test-silence-output.ts` (the `[test] preload` noop sink) had to be added to `bunfig.toml` `coveragePathIgnorePatterns`: its functions are only invoked when some test echoes without capturing output, so per-file function coverage changed with which tier ran. Any test-only preload/helper belongs in `coveragePathIgnorePatterns`, never production `src/`.
- **`bun test <file>` exits 1 on coverage, not on failures**, and `coverageThreshold` is enforced per file, not on the aggregate (98% overall still exits 1 when two files sit at 88%). Read the exit code plus the per-file block; `0 fail` alone proves nothing.
- **The two config seams move together.** `package.json` `spur-check-feature` and `.spur/config.yaml` `builder.actions.check-feature` (L296) must change in one edit — the config comment now names the fast+heavy contract. `.github/workflows/ci.yml` was left untouched on purpose: workflow policy needs separate operator approval, and bare `bun test` there still runs everything.
- **Refine before implementing paid off twice.** The refine pass caught a stale test-file count (task said 370, tree had 369) and literal `\n` escapes plus `- R2:` bullets in `Requirements`/`Plan` — formatting defects inherited from a previous write, fixed before the pipeline read them as acceptance text.

## 2026-11-24 — 0430 (DOM-script coverage isolation + worktree plugin bundling)

- **Verify a task's root-cause premise before building on it.** R1 claimed uninstrumentable `page.evaluate((…)=>{})` callbacks needed extracting; `rg -n "page\.evaluate\(\s*(async\s*)?\("` returned 0 matches — all 48 calls already pass string expressions. The real gap was 116 uncovered Node/Bun lines (`flow.ts:3329-3444`, the audio cover-chooser branch reachable only through the subprocess DOM runner) plus scattered catch paths. Re-pointing the requirement at the measured gap turned a risky extraction into a 54-line unit test.
- **Wildcards beat enumeration for fixture runners.** Seven hand-listed `**/tests/fixtures/<name>-runner.ts` ignores became one `**/tests/fixtures/*-runner.ts`, covering all 11 subprocess-only Playwright runners and ending the recurring "new runner shows up as uncovered" cycle. Verify with `grep -c "tests/fixtures/.*-runner\.ts" .coverage/lcov.info` = 0.
- **Coverage razor margins are a design smell, not a test problem.** `flow.ts` sat at 90.5% fn because the branch lived behind a subprocess; `page.ts` at 91.3% because a browser-executed callback counted as an uncovered Node function. Replacing the serialized `button.evaluate((el, key) => …)` with a `raw.evaluate` string expression (with a `document` fallback for Playwright-only pseudo-selectors) took `page.ts` to 92.41% fn / 100% ln without touching the 90% threshold.
- **Fix staleness at the write/checkout boundary, never in the preflight.** `apps/cli/src/launch.ts` `runPreflight` must stay a read-only refusal (exit 5 pinned by `apps/cli/tests/launch.test.ts`); outside a checkout the target is a global install `bundle-plugins.ts` cannot rebuild. `--if-stale` (byte-compare `plugins/kk/{scripts,workflows}` + `plugin.json` mtime vs `apps/cli/plugins`, 15 ms skip vs 2–4 s `Bun.build`) was wired into `prepare` and lefthook `pre-commit` (globbed on those paths), `post-checkout`, `post-merge`.
- **In a worktree, the symptom of a stale staging copy looks like a product bug.** A gitignored `apps/cli/plugins/` copy older than `plugins/kk/{scripts,workflows}` makes every `kk … generate` refuse with `checkout diverges from installed kk` (exit 5). Before chasing logic, run `bun scripts/bundle-plugins.ts` (or `--if-stale`) and re-check.
- **Sibling tasks can share a coverage budget.** 0429 and 0430 both move publish-plugin tests; near-90% adapters (`xhs-pub/src/flow.ts` 90.73% fn, `flow.ts` 90.49%) needed headroom before their heavy tests could leave `fast`, or the fast tier would have fallen under 90% with no failing test to explain it. Soft ordering (0430 → 0429) was enough; no dependency edge was required.

## 2026-11-24 — cross-task / process

- **A gate-tier change is a cross-cutting decision, so it owes `00` + `03` in the same commit.** Both implementers updated `04` (the `check-feature` sentence) but left `03` § Quality boundary saying `Tests | bun run test`, which after the split names only the fast tier — a reader would believe the gate still runs every test. Repaired at wrap with ADR-058 and a rewritten quality-boundary table plus the invariant (`fast ∩ heavy = ∅`, `fast ∪ heavy = all`, fast tier alone ≥ 90%/90%, heavy never rewrites lcov). Config-key prose is not a substitute for the mechanism doc.
- **`AGENTS.md` is now the lagging surface here.** Its Build & verification block still presents `bun run test` as the full suite and its worktree-bundling prose predates `--if-stale` hooks. Left unedited because this wrap's authorized write scope was `docs/` only — the next task that touches `AGENTS.md` must sync both blocks.
- **`docs/04_DESIGN.md` and `docs/design/*` needed no repair** for these two tasks: the one T3-owned sentence (`04:2585-2586`) was updated in the implementing commit, and no design spec under `docs/design/` describes the repo gate or the staging refresh.
- **Batch drivers: one commit for two sibling tasks is fine when the seams are disjoint.** 0429 owned `package.json`/`.spur/config.yaml`/`scripts/test-suites.ts`; 0430 owned `bunfig.toml`/`bundle-plugins.ts`/`.lefthook.yml`/publish tests; only `bunfig.toml` was touched twice, and both edits were additive lines in different sections.
Wrap complete. Task list from the run capture: `0427` only.

**Drift repaired (4 files, all under `docs/`)**

| File | Drift | Repair |
| --- | --- | --- |
| `docs/00_ADR.md:2081` | ADR-057 still `Accepted (design)` after L4 0424–0427 shipped (§6.1 rule 5; repeat of the 2026-08-16 lesson) | Status → `Accepted (implemented — L4 0424–0427)` + dated `**Amendment (2026-11-24).**` line; version 1.48.0 |
| `docs/03_ARCHITECTURE.md:740` | heading `(accepted design, ADR-057)` — §6.4 rule 1 forbids accepted-design framing for built architecture | heading → `(ADR-057 — shipped, L4 0424–0427)`; added the installed-package resolution invariant the 0427 replay asserts; version 2.47.0 |
| `docs/04_DESIGN.md:65` | §0 index said `planned (L4)` | `shipped (L4; 0424–0427, packaged replay verifies installed skill discovery)` |
| `docs/04_DESIGN.md:1462` | §1 transcribed `kk article generate` without `--inline-illustrations` (§6.5 rule 4) | added the registered flag, news-only, from `apps/cli/src/commands/content-launch.ts:743` |
| `docs/04_DESIGN.md` frontmatter | `updated_at: 2026-11-18` stale across two 11-24 edits (§4.3) | `2026-11-24`, version 2.67.0 |
| `docs/design/daily-news-visual-skills.md:3` | `**Accepted design · 2026-11-22**` | `**Shipped · 2026-11-24 · L4 · ADR-057**`; §4 records what the 0427 packaged replay actually covers |

Verified before editing: skills and shared reference exist at the claimed paths (`plugins/kk/skills/daily-news-cover|daily-news-illustrations/SKILL.md`, `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`), the flag is registered, and the receipt `.works/tmp/test-news-generate/0427-packaged-replay-receipt.json` (keys `resolvedSkills`, `scenarios`, `replayCommand`) exists. `git status` shows only the four `docs/` files; no `docs/tasks*` or `docs/features*` writes; the absent 04 row was left absent.

Left unfixed and flagged: `docs/05_FEATURES.md:128` still marks L4 `⏳ planned` while all four tasks are done — outside this run's allowed write scope; run `/sp:dev-refresh L4` (or `spur feature refresh`).

Skipped: the full `bun run gate` — markdown-only change, nothing compilable moved; the reviewable artifact is this diff. Risk: none to code; the only unexecuted claim is that nothing references the old `planned (L4)` string in derived docs outside my scope.

Artifact written: `/Users/robin/xprojects/knowledge-kit-run-0427-427a/.spur/run/1b877f12-ee3a-4461-9aff-29139b5e26b6-wrapup-learnings.md`

---

## 2026-11-24 — 0427 (Replay daily visual workflow and verify installed skill discovery, feature L4)

### Packaged evidence: a directory shape is not a proof
- A `package-shaped` fixture directory cannot establish shipped skill resolution. The only proof is
  `bun pm pack` → `tar -xzf` into a temp dir **outside the repo**, then resolving through
  `resolveContentType('news', {}, { packageRoot: extractedPkg })` and asserting the resolved path
  starts with the extracted root plus a 64-hex `skillSha256`. Keep the fake at the provider/transport
  boundary only.
- Assert discovery by reading each resolved file, not by listing a directory: `daily-news-cover/SKILL.md`,
  `daily-news-illustrations/SKILL.md`, `news-editorial/references/daily-visual-composition.md`, and that
  none of them embeds a `vendors/` path — vendor-free packaging is a content contract, not a manifest one.

### Replay fixtures
- Cache behavior needs a *pre-seeded artifact* in the fixture (`card-1.png`), and the assertion is on
  the delta (`renderedCards === ["card-2"]`), not on "no error".
- Legacy input compatibility is proven by keeping the old shape (`{"subject": …}` cover brief) in the
  default fixture, not by a mock returning success.
- Opt-in paths must assert scope: inline figures materialize **only** in `article@wechatmp-pub`, with
  per-figure SHA-256 matching the pinned `metadata.wechatmp.inlineFigures`, and `inlineCallCount === 0`
  in the default run.
- Store the replay command inside the receipt (`replayCommand`). It is a moving target: after 0429/0430
  split the gate by tier it became `bun run test:heavy … -t "0427"`, so re-read it instead of trusting an
  old note.

### Flake classification
- `apps/cli/tests/commands/daily.test.ts:80` fails only under `--parallel=8` (`.works/` snapshot race) and
  passes 26/26 in isolation. Classify it as a pre-existing parallel snapshot race and say so; do not
  widen the change or weaken the assertion to make the aggregate green.

### Doc drift repaired at wrap (all inside `docs/`)
- ADR-057 was still `Accepted (design)` after L4 shipped — the exact repeat of the 2026-08-16 lesson.
  Status flipped to `Accepted (implemented — L4 0424–0427)` plus a dated `**Amendment (2026-11-24).**`
  line so the append-only history still shows the transition.
- Same-change satellite sweep: `docs/03_ARCHITECTURE.md` heading said `(accepted design, ADR-057)`,
  `docs/04_DESIGN.md` §0 index said `planned (L4)`, and the design doc header said
  `**Accepted design · 2026-11-22 …**`. All four had to flip together; flipping only the ADR leaves the
  same claim standing three files away.
- `docs/04_DESIGN.md` §1 transcribed `kk article generate` without `--inline-illustrations` even though the
  §6 row documented it — signature lines must come from `configureGenerate` in
  `apps/cli/src/commands/content-launch.ts:736-756`, not from an older revision of the doc.
- Frontmatter: a doc edit bumps `version` minor and `updated_at`. `04_DESIGN.md` carried
  `updated_at: 2026-11-18` through two 11-24 doc edits; contract-verify catches it, nothing else does.
- Out-of-scope drift left flagged, not fixed: `docs/05_FEATURES.md` still lists L4 as `⏳ planned` while
  all four tasks are done. Writing outside `docs/` (or into `docs/features/`, `docs/tasks/`) fails the wrap
  scope check — flag it for the next `/sp:dev-refresh L4`.
- Pre-existing 0424 naming drift survived into 04 for a while: the shared composition reference lives at
  `plugins/kk/skills/news-editorial/references/daily-visual-composition.md` and both skills link it as
  `../news-editorial/references/…`. Verify the real path before "fixing" a path that only looked wrong in a
  combined `ls` output.

### Scope discipline for a docs-only wrap
- A markdown-only repair does not need the 281 s+ gate; the reviewable artifact is the diff plus a
  `git status` that shows only `docs/`. State the skipped checks instead of implying the full gate ran.
## 2026-11-27 — batch 0443, 0444, 0445, 0446 (Daily AI Voice console, editor, push)

- **`e2e` cases that spawn the real CLI need an explicit per-case budget.** bun's 5 s default is shorter
  than two `bun run` launches, and the SIGTERM lands *mid-case*, so the symptom is a half-written
  fixture compared against a full expectation (0444/0445 gates). Give every CLI-spawning case
  `it(name, fn, 60_000)` — or `setDefaultTimeout` at the file head — before the first gate run.
- **A coverage trace written by a killed test file makes an unrelated coverage table red.** The
  light gate's `bun test --coverage` over a subset reports per-file thresholds for whatever the subset
  loaded; a truncated trace reads as "these plugin files are untested". Judge the run by the pass/fail
  counts, and fix the budget rather than the coverage.
- **`apps/cli/tests/content-generate.e2e.test.ts` measured 47 s alone against a 60 s guard** and failed
  three separate gate visits inside the 24-file parallel batch. Its budget is now 180 s; any future
  flake there should start from "does the case actually have room?" before suspecting the harness.
- **The action-plane answer shape has to match the work.** A fire-and-forget `202` is right for a
  workflow launch and wrong for a sub-second edit verb: the UI's refetch raced the write and read a
  fresh digest, which looked like a projection bug. Body-bound kinds now await the child and answer
  `200 {saved}` / `409` / `422` with the verb's own closed code.
- **`ProcessExecutor.run` has no stdin; `runStreaming` does.** A body-carrying spawn must use the
  streaming handle and `writeStdin`, or the child reads EOF and writes an empty file — which the
  empty-body refusal now also blocks.
- **A committed fixture whose bytes a digest binds must be excluded from the formatter.** Biome
  reformatted `22-article/*_content.json` and invalidated the recorded safety digest; `**/fixtures`
  is now ignored, and the E2E sets mtimes explicitly at copy time (git does not carry them).
- **Headless host execution needs the receipt path, not prose.** `spur workflow continue
  --answer-text <path>` consumes a `.spur/run/<runId>/receipts/<state>.json` for a host work item and a
  free-text answer file for a `hitl.input` gate; mixing them is refused before anything is mutated.
- **Corpus writes stay in the worktree.** Task/feature/doc updates land on the branch; the invoking
  tree shows pre-run statuses until the landing merge (expected, not a bug).


## 2026-11-27 — merging a worktree batch (post-merge lessons)

- **A worktree batch's per-task gates are `DEFERRED`, so the merged tree's full gate is where the
  cross-task defects surface.** Three of them were invisible per task: a dead run-scoped citation in a
  done task (`no-dead-run-scoped-citation`), the frozen A22 leaf inventory missing the new verb, and a
  new command module with 14% coverage because its behavioural test spawns the binary instead of
  importing it. Budget one full gate cycle on the merged tree and expect it to fail once.
- **A behavioural test that shells out contributes no coverage.** `bun test` measures the parent
  process, so a CLI-spawning suite leaves the module near-zero; the per-file threshold then fails the
  full gate for code that is well tested. Pair every spawn-based E2E with an in-process pass that
  imports the module.
- **`spur workflow persist-out` fails `database is locked` while another job owns the project DB**
  (`spur history import`/`analyze`). It is transient: wait for the other writer rather than killing it,
  and treat "landing is blocked by a DB lock" as a scheduling fact, not a defect.
- **Landing an evidence-producing E2E dirties the tree on every gate run** unless the suite writes to a
  scratch dir by default (`KK_UPDATE_BOARD_EVIDENCE=1` to refresh the committed bytes). Both board E2Es
  follow that rule now.
Wrap complete. Drift repaired inside `docs/` only; nothing in `docs/tasks*`/`docs/features*` was written by this step.

**Changes**
- `docs/00_ADR.md:1631` — ADR-038 amendment (2026-11-30, A24–A26): `refresh` + `context` leaves, `exec --browser-context`, the two browser-free sub-paths, in-session-capture and refusal-writes-nothing rules, rejected alternatives. `docs/00_ADR.md:1734` — ADR-042 amendment: `site-context/` is config-plane data with a `<cwd>/.kk/` overlay, never `.works/`. Frontmatter `1.49.0`, `2026-11-30`.
- `docs/03_ARCHITECTURE.md:767` — new boundary paragraph: one-way dependency (`bot-collection`/`bot-replay` → `bot-snapshot`, `browser.ts` → neither), two checkable invariants, channel-owned readiness, origin-scoped clearing. `2.48.0`.
- `docs/04_DESIGN.md:1411` — false statement fixed: `bot.json` mtime is no longer a login proxy (`refresh`/`open` rewrite it); `:1541` `bot.json` DTO gains `lastRefreshedAt`. `2.69.0`.
- `docs/design/kk-bot-refresh-and-resilience.md`, `kk-bot-snapshot-refs.md`, `kk-bot-site-context.md` — `status: draft` → `superseded` with a banner naming the shipped shapes that contradict the drafts (in-session capture, `clearScopedBrowserState` request shape, `resolveSnapshotRef(page, ref, {registry})`, `site.json {domain, match}`). No satellite row re-added to `04` §0.

**Verification**: `spur rule run` → 60 rules, 0 findings; relative-link check on all six edited docs (only two pre-existing template placeholders in 04); `git status` shows no path outside `docs/` from this step.

# Working learnings — 2026-11-30 · batch 0465–0469 (A24/A25/A26)

## 2026-11-30 — 0465 Bot profile refresh and open-session persistence

- `context.once('close')` fires **after** Playwright closed the context, where `storageState()`/`cookies()` throw. Any "capture on exit" design must instead attach a debounced (1500 ms) in-session capture on page `load` / `context.on('page')`, serialize writes through a promise chain, and flush in `finally` before the lease is released (`packages/publish-harness/src/browser.ts:1663-1725`).
- A channel adapter owns readiness. Extend `BotAdapterRunRequest.mode` to `'check'` and make `url` optional so `spawnPluginSession` omits `--url` (`browser.ts:1150-1176`, `apps/cli/src/bot-adapter.ts:130-152`); passing a URL to a `check` bypasses the channel's automation cap.
- Refresh never reuses the login transaction: re-verify the existing profile in place, and write only on success. `bot.json` is **updated, never created**, so a legacy metadata-free profile stays metadata-free; a refusal leaves `bot.json` and `storage-state.json` byte-unchanged — assert that with `readFileSync` before/after, not by the absence of a message.
- Additive metadata: `lastRefreshedAt?: string` validated by `isSessionFactDate`, `schemaVersion` stays 1, and `kk bot list` keeps its 6 columns because positional parsers depend on them.
- Test-seam gotcha: the fake launcher needed `page.on('load')`, `page.url()`, `storageState` and `context.on('page')` before the debounce path was observable — extend the fake first, then assert.
- Asymmetry worth keeping: `open`'s snapshot is best-effort (a swallowed write error is the operator closing the window), `refresh` fails loudly because the operator asked for a verdict.

## 2026-11-30 — 0466 In-page browserFetch exec mode and scoped-clear/dialog guards

- A `Buffer` cannot cross Playwright's JSON boundary out of `page.evaluate()`: return the response `ArrayBuffer` as base64 (and base64 the `-d` body) and decode to `Buffer` in Node. `headers.entries()` collapses repeated headers; the default path's `headersArray()` does not — accept or use the default path.
- Opt-in flag, not a rewrite: `execBot` dispatches to the in-page mode only when `browserContext === true`, so the `context.request` path stays byte-identical. Assert the unchanged default request object in the CLI test.
- Browser limits belong in the doc, not in a workaround: an in-page fetch is subject to the page's CORS policy, and `redirect: 'manual'` hides the redirect status (`0`). Naming that in §1.12 prevents a false parity claim with `curl`.
- Scoped CDP reset: only `Storage.clearDataForOrigin` and/or `Network.deleteCookies`, one session, `detach()` always in `finally`. Refuse an unscoped request (no origin, or a cookie with neither `domain` nor `url`) as `usage` — "no scope" must never degrade to "everything".
- `withPageGuard`: dismiss the dialog **then** reject (`PageDialogError`), because a left-open modal strands the context; on deadline send best-effort `Page.stopLoading` and reject `PageUnresponsiveError`; remove listener and timer in `finally` so a late dialog cannot kill a settled operation. Scrub URLs from the dialog text.
- Keep boundary rules honest instead of exempting them: read `globalThis.fetch` inside the injected script so `no-direct-fetch` still means something.

## 2026-11-30 — 0467 Structured page snapshotter, RefMap, OOPIF traversal

- Ref identity is `documentId = frameId:loaderId` — the identity CDP already maintains and the only one that changes exactly on navigation. Allocate refs monotonically and never recycle a number (a recycled ref silently addresses a different element); retire exactly the refs whose `documentId` the newest snapshot did not see.
- Playwright exposes no frame id, so `PageRefRegistry.recordFrame()` stores the `frameId` keyed by the `Frame` object while the snapshot still holds both.
- Playwright cannot attach a CDP session to a same-process iframe — do not refuse it. Try `context.newCDPSession(frame)`; on failure walk to the nearest ancestor session, locate the frame in `Page.getFrameTree` (sibling position validated by URL, unique-URL fallback, else fail closed) and scope `Accessibility.getFullAXTree` by `frameId`. This is what makes nested iframes work as well as OOPIF ones.
- Return page coordinates, not an `ElementHandle`: `DOM.getBoxModel` centre plus each ancestor's `frameElement().boundingBox()` offset, so a plain `page.mouse.click` reaches a cross-origin element.
- Dependency direction: `bot-snapshot.ts` imports `./bot` only (error type); `browser.ts` never imports it, so existing browser consumers do not pay for the module.
- Accepted limits, stated not hidden: the byte cap counts UTF-16 units while `byteLength` reports real bytes; one unreadable frame fails the whole snapshot (a partial tree that silently omits a frame misleads an agent more than an error); AX `value` means a plain-text token typed into an input lands in the snapshot (Chrome blanks `password`).
- Test seam: fake per-frame CDP sessions prove the tree, caps, ref stability and staleness; only the OOPIF coordinate path needs a real renderer.

## 2026-11-30 — 0468 Snapshot extraction and ref targeting in plan and replay

- Widen the target vocabulary, not the CLI: `decodeBotPlan` deliberately stays a "is this a JSON object" decoder and the runner is the single validator — a second validator in the CLI is drift, not defence. Prove it with a pass-through test.
- Exactly-one targeting: `selector` XOR `ref`, validated before any profile, lease or browser effect; both or neither is `usage`.
- One `PageRefRegistry` per `runBotCollection()` call; `extract.format: 'snapshot'` fills it and later `wait`/`click` consume it. No implicit re-snapshot — that would renumber refs mid-plan, so the failure names the step instead.
- A stale or box-less ref fails the step (or stops the replay with its own row) rather than degrading to the recorded selector, which may now address a different element.
- Replay mapping lives in options (`refTarget: { registry, refs }`) and is click-only; a transcript with nothing mapped replays exactly as before.
- Accepted risk: a coordinate click skips Playwright's actionability checks, so an overlay can swallow it silently.

## 2026-11-30 — 0469 Per-domain learned site context and `kk bot context`

- Give a browser-free verb its own lazy harness module (`typeof import('@gobing-ai/publish-harness/bot-site-context')`). Routing it through the main harness loader pulls Playwright into `--help` and query paths.
- The manifest directory name **is** the domain: a `site.json` whose `domain` disagrees with its directory is refused, so a sheet cannot claim another site.
- Validate note paths as exactly `notes/<name>.md` before any filesystem call, then re-check on read with `lstat` (regular, non-symlink) + `realpath` containment + the 64 KiB cap; missing, oversized, symlinked and traversal notes each fail as `persistence` naming the file.
- Matching must be label-boundary safe (`evilcreator.example.com` never matches `creator.example.com`). Precedence is (project, exact) → (project, wildcard) → (user, exact) → (user, wildcard), then longer domain, then lexicographic: plane ranks before specificity, which is the only reading that keeps "project overlay wins" true.
- Empty success is a contract: an absent root or an uncovered host is `context: null` / `<host>\tnone` with exit 0, not an error.
- `recipes` are strings that are never executed — that is the mitigation against arbitrary per-domain site code, so keep them declarative.
- Known shortcut: a note is read fully before the 64 KiB cap applies; acceptable because the roots are operator-owned config, and the note is where to revisit if they ever become shared.

## 2026-11-30 — batch wrap (doc drift in 00/03/04/docs-design)

- A new durable directory under `~/.config/kk/` is content drift in ADR-042 (it enumerates the config root), not just a §1.12 note — the authoritative doc needed its own dated amendment, plus the ADR-038 amendment for the new bot leaves and seams. Precedent: every prior bot-leaf addition got one.
- A derived-doc statement can go false from behavior added elsewhere in the same feature: 04's `lastLogin` fallback said "metadata is only ever rewritten by a successful login", which `refresh`/`open` invalidated. Grep the surrounding claims, not only the surface lines the task named.
- A design satellite still at `status: draft` after shipping is a trap. Mark it `superseded` with a banner naming the shapes that actually shipped (`site.json` `{domain, match}`, `resolveSnapshotRef(page, ref, {registry})`, in-session capture) rather than deleting history or quietly linking it.
- Scope discipline: these satellites intentionally have no row in 04 §0; do not "fix" the absence by re-adding a row.

Skipped: no `bun run gate` (docs-only change; code was gated per task). Risk: the three satellites still carry their old draft bodies below the banner — a reader who skips the banner can still implement the stale shapes.
**Wrap 0428 — drift repaired inside `docs/` only** (no `docs/tasks*` / `docs/features*` writes; `git status` shows three modified paths).

| Doc | Finding | Repair |
| --- | --- | --- |
| `docs/00_ADR.md:2250` | The MCP exposure policy (read-only only; no publishing/HITL workflows) existed only in the task file — T1 debt | + ADR-062; frontmatter `1.49.0` → `1.50.0` |
| `docs/03_ARCHITECTURE.md:8` | 0428 added the mechanism paragraph but bumped no frontmatter (§4.3.3) | `2.48.0` → `2.49.0` (body untouched) |
| `docs/04_DESIGN.md:2869` | T3 row missing: `plugins/kk/mcp-tools.yaml` is a new strict-schema config surface, plus the `metadata.mcp` keys | + `## MCP tool registration surface` (key table, four shipped tools, workflow opt-in table, argv/exit rules) |
| `docs/04_DESIGN.md:9` | Body edited through 0465–0469/ITC/video-gen on 2026-11-27…30 while `updated_at` stayed `2026-11-24`, version unchanged | `2.68.0`/`2026-11-24` → `2.69.0`/`2026-11-30` |

`docs/design/*`: no edit owed — nothing there documents the MCP seam, no draft satellite was superseded by the shipped shape, and §0 rows for superseded satellites were left absent as intended.

Verification: `bun run lint` exit 0 (all workspaces typecheck 0); `spur rule run --json` → 60 rules, `findings: []`; frontmatter of all three docs re-parsed with `Bun.YAML` (`1.50.0`, `2.49.0`, `2.69.0`). T3's `AGENTS.md` half is untouched by design — this run's write scope is `docs/` only; AGENTS.md carries no MCP surface block to sync.

Artifact: `/Users/robin/xprojects/knowledge-kit/.spur/run/wrap-0428-wrapup-learnings.md` (gitignored run plane).

Skipped: no full `bun run gate` (docs-only diff; build/tests can't observe it) and no re-probe of the live MCP serve. Risk: ADR-062 asserts upstream's frozen write+non-idempotent workflow annotations from the 0428 evidence, not a fresh read of `spur-new`.

# Working learnings — task 0428 (feature B8), 2026-11-30

## 2026-11-30 — 0428 Register kk_* CLI and workflow MCP tools

### The upstream contract is strict; read the schema, never guess it

- The registry seam is `plugins/kk/mcp-tools.yaml` with `schema_version: 1` and a fixed key set
  (`name`, `description`, `annotations`, `params`, `command`, `args`, `output`, `timeoutMs`).
  Unknown keys are rejected outright — `inputSchema` and `shell` are not "extra optional keys",
  they are errors. Mirroring an older/guessed shape would have failed at load with no partial
  grace, which is exactly why the task's plan step 0 blocked until spur-new 1447 landed.
- Defaults that bite: `output` defaults to `text` (not `json`), `timeoutMs` is 1000–120000 with a
  30000 default, and `name` must match `^[a-z][a-z0-9_]{0,47}$` because it is prefixed into
  `kk_<name>`. Annotations require all three booleans, not just the ones the client reads.
- argv is built in **params declaration order**, and a `{value}` must be one whole element:
  `['--days', '{value}']` works, `['--days={value}']` does not. Free-form strings starting with
  `-` and strings over 1024 chars are refused upstream, so a `prompt`/`topic` param is safe but a
  "pass arbitrary flags through" param would not be.

### Choosing which verbs may become tools is an authorization decision, not a convenience one

- Spur's MCP surface has no per-tool confirmation hook, so **any** write tool lets a connected
  client mutate `.works/kk.db` or the vault with no operator in the loop. That is why the manifest
  ships four read-only verbs and nothing else (now ADR-062).
- Two verbs that look read-only are not: `kk plugin check` can launch browsers, and `kk wiki lint`
  exits 1 to report findings — 1447 turns a non-zero exit into a tool error carrying only the
  stderr tail, so the JSON findings are destroyed. "Exits non-zero on findings" disqualifies a
  verb from the manifest regardless of whether it writes anything.
- Workflow opt-in has the same character. HITL workflows (`pause: true` on
  `kk-solo-podcast`/`kk-article-generate`) cannot be advanced by a `tools/call`, and `kk-publish`
  performs external multi-channel publishing, so all three stay unexposed. Only
  `kk-storm-research`, `kk-smart-seo` and `kk-collect` opt in.
- Workflow tool annotations are fixed upstream at write + non-idempotent and cannot be overridden
  per workflow; the params schema accepts only `type`, `description`, `enum`, `required` — there
  is **no** `default`. Undeclared vars keep their YAML defaults, so the allowlist is the only
  control. Tool names derive from the workflow name, which makes the `kk_kk_storm_research`
  stutter unavoidable without renaming workflows (schedules, ledgers and the Board reference them).

### Test the real spawn, mirror the builder

- `spur` is a global tool with no dependency entry here, so importing its argv builder into a test
  would be a fiction anyway. Mirroring it in ~10 lines (fragments in declaration order, one whole
  `{value}` element) and then **spawning** each tool is the assertion that cannot be faked: it
  proves the CLI accepts the fragment layout, which no schema check does.
- A manifest tool test needs a real project shape or it tests nothing: `kk store migrate` for an
  empty `.works/kk.db`, two Markdown pages under `KK_WIKI_ROOT`, and `HOME` redirected at a temp
  dir. Without the redirect a tool silently reads the operator's real config.
- Per-file exposure validation exists: `spur workflow validate <file>` reports `invalid-params`
  for that workflow, so each opt-in gets a real gate. Manifest-level issues have no such surface —
  they appear only in `tools/list` and `catalog().exposureIssues`, so the manifest's gate is the
  bundler/schema check plus the spawn test.

### Live-surface facts worth remembering

- There is no `spur serve`. It is `spur self serve` (project) and `spur self serve --gateway`
  (root `/mcp`); MCP is off by default (`server.mcp.enabled` / `SPUR_MCP_ENABLED`) and needs
  `server.mcp.authEnv` or `allowUnauthenticated`. The gateway enumerates tools from disk but
  forwards `tools/call` to the project serve.
- A project registered twice does not create a namespace collision: the non-local row is filtered
  by `localEntries` before namespacing.
- The observed surface carries an eighth `kk_*` tool (`kk_history_anatomy`) from the shared
  workflow layer. Project-namespace breadth is not a manifest defect; the manifest's own guard can
  only assert that no *other workflow under `plugins/kk/workflows/`* opts in.
- `kk wiki query|context` still die with an uncaught `ENOENT` stack trace when no vault is
  configured (`packages/kk-wiki/src/graph.ts`), so on a serve without a vault those two tools
  return a stack-trace tail as the error text. Accepted here; CLI hygiene is a separate task.

### Doc-wrap lessons (this batch's actual drift)

- **A "no docs change needed" design claim still owes a T3 row.** The task declared no
  `docs/04_DESIGN.md` change because "MCP names derive from existing verbs", but 0428 added a new
  declarative config file with a strict schema — that IS a 04 surface. The row landed at wrap
  (`## MCP tool registration surface`), not in the feature commit.
- **`docs/03_ARCHITECTURE.md` took the mechanism paragraph but not the frontmatter bump** — the
  0428 commit touched only the body, leaving `version: 2.48.0` on a substantive edit. Check
  `git show --stat` for a body hunk with no frontmatter hunk; that is the mechanical signature.
- **`docs/04_DESIGN.md` had accumulated five body edits (0465–0469, ITC, video-gen) while its
  `updated_at` stayed at `2026-11-24`.** Frontmatter recency is the first cheap check at wrap:
  compare `updated_at` against `git log -1 -- docs/<file>` and bump minor version + date.
- Deleting a stale §0 row is not the same repair as adding a missing one: satellites marked
  `status: superseded` stay out of the table on purpose. Nothing under `docs/design/*` needed a
  status change for 0428 — no draft doc was superseded by the shipped shape.
**Drift repaired in `docs/` only** (task batch from `.spur/run/d070640b…-wrapup-tasks.json`: **0464**).

## Drift report

| Doc | Code says | Doc said | Authority | Repair |
|---|---|---|---|---|
| `docs/00_ADR.md:2295` | ADR-066 shipped in `19399174` | `Status: Accepted (design — implemented by task 0464)` | §6.1 r5 + §8 lesson (ADR-012/013 recurrence) | Status → `Accepted`; dated `**Amendment (2026-12-02)**` recording what shipped and the two accepted consequences; Detail pointer `04 §1 job noun` → `04 §1.16` |
| `docs/03_ARCHITECTURE.md:7-9` | edited by `19399174` on 2026-12-02 | `updated_at: 2026-12-01` | §4.3 r3 | `updated_at: 2026-12-02`, version `2.53.0 → 2.54.0` (mechanism text already matched: constants 15 s / 2 h / 30 s grace, migration `0004`, typed ledger lines all verified against `apps/cli/src/job.ts:37-43`, `packages/kk-store/src/migrations.ts:253`, `ccu-ledger.ts:92-119`) |
| `docs/04_DESIGN.md:96-98` | `registerJobCommand` at `apps/cli/src/cli.ts:39` | §1 block and command table had no `kk job` line (only §1.16) | §5 T3 / §6.5 r1+r4 | added `kk job submit\|status\|cancel` block lines + table row → §1.16 |
| `docs/04_DESIGN.md:2571` | `.spur/config.yaml:289-291` | §5 config table listed only `name` + `bootstrap.database.*` | §5 T3 | added `externalJobs.resources.colab-gpu` row |
| `docs/04_DESIGN.md:6-9` | edited 2026-12-02 | `updated_at: 2026-12-01` | §4.3 r3 | bumped to `2026-12-02`, version `2.73.0 → 2.74.0` |

`docs/design/*` — **no drift**: nothing there claims the render is worker-held or non-durable; `short-form-video-promotion.md:122` still describes the runner's own `colab new → exec → download → stop`, which is exactly what the supervisor now wraps. No satellite row re-added (the absent `reusable-video-generation.md` row is intentional).

**Findings NOT fixed (out of the authorized repair set / a live writer owns them):** `docs/01_PRD.md` has **zero** occurrences of "video" — the whole ADR-060/061 short-form surface shipped with no §6.2 r2 scope row; `AGENTS.md` and 04 §1 still omit the registered `kk daily` / `kk itc` nouns (`cli.ts:33-48`). The wiki computation verbs belong to uncommitted `0486`–`0488` work in this tree.

## Verification

- `bun run test-pre-check` → **60/60 rules pass**; `bun run test-post-check` → **3/3 pass**.
- `git diff --name-only` for my edits: `docs/00_ADR.md`, `docs/03_ARCHITECTURE.md`, `docs/04_DESIGN.md` only. Pre-existing dirty paths (`apps/cli/tests/wiki-*`, `docs/05_FEATURES.md`, `scripts/tests/wiki-evidence-dogfood.test.ts`) were untouched by me.
- No task/feature corpus written; artifact at `.spur/run/d070640b-7955-4d74-a815-46ed98a25bcf-wrapup-learnings.md` (gitignored).

# Working learnings — 0464 (batch d070640b)

Task: **0464 — Adopt Spur external jobs (`job.await`, daemon wait, resource admission) for kk long-running generators**
(ship commit `19399174`, preceded by round 1 `f1afaa76`; ADR-066, 03 "External job lifecycle", 04 §1.16)

## 2026-12-01 — 0464 refinement and round 1

- **A ready-task audit must re-read the upstream gate, not trust its own history.** The
  "D93/D94/D95 are done" claim was true on one pass and false on the next; the refine pass flipped
  `todo → backlog` on evidence (feature PASS receipts missing), then flipped it back once
  `npm view @gobing-ai/spur version` and the Spur feature verifies both said done. Check both the
  installed binary and the published version before promoting a task that depends on an upstream API.
- **Scope shrank twice before any code was written, and every cut was an evidence call.** MiniMax is
  a single synchronous `POST /v1/image_generation` (`providers/minimax.ts:177`), image renders are
  short in-stage `kk executor run` calls, and music blocks with no job id or status route — so
  "long-running generators" (plural, in the title) became video-gen only. The CLI cannot rename a
  task, so the mismatch is recorded in the body instead of silently retitled.
- **A named call site is not the call-site list.** `kk-video-generate.yaml` was named; the daily
  teaser at `kk-news-generate.yaml:527` was the second one. Grep the verb (`kk executor run video-gen`)
  across `plugins/kk/workflows/` before freezing a surface decision.
- **"Hand-rolled GPU admission" was half true.** The budget claim (`ccu-ledger.ts:147`
  `BUDGET_LOCK_NAME`) guards both admission and ledger consistency, so moving it wholesale to a Spur
  lease would have opened a double-spend path for direct callers who never touch Spur. That is why the
  design keeps two SHORT claims (reserve, settle) and adds the lease beside them.
- **ADR before code is not paperwork here.** ADR-066 landed in round 1 (`f1afaa76`) so round 2 could
  diverge from the draft (whole-render claim → short claims, one session column → per-session rows)
  as an amendment-backed implementation rather than a silent reversal.

## 2026-12-02 — 0464 implementation (round 2)

- **A stale declared `$schema` refuses a valid workflow.** `@gobing-ai/spur` 0.4.54's shipped
  `state-machine-workflow.schema.json` has no `resumeRerun` on a state while the engine's own schema
  and `composition-lint` require it for `job.await`; declaring the shipped schema made
  `spur workflow validate` reject `kk-video-generate.yaml`. Declaring **no** `$schema` validates
  against the runtime schema the engine actually enforces. The absence is pinned by
  `plugins/kk/tests/video-stages.test.ts` and annotated in 03/04, because the first tidy-minded reader
  would otherwise add the schema back and break the file. Remove both once upstream ships the field.
- **A one-shot `ProcessExecutor` cannot host a supervisor.** It is synchronous by contract, so it
  cannot heartbeat or handle signals through a 30-minute child. `apps/cli/src/job-detached.ts` is now
  the one sanctioned direct `Bun.spawn` for detaching (stdin closed, logs redirected, `unref`), and the
  supervisor spawns the executor through the normal `ProcessExecutor.runStreaming` seam.
- **Spawn the current process, not `kk` on PATH.** The supervisor re-invokes the CLI via
  `process.execPath` + the current entry path; a PATH `kk` can be a stale global install (this repo
  has carried two before), which would run an old executor under a new job row.
- **One mutable session column is structurally wrong.** A single render can allocate several Colab
  sessions in sequence, so `external_job_sessions` is keyed by session `ref` with a nullable `job_id`
  (null = direct `kk executor run`), and the row is written BEFORE `colab new` so an uncertain
  allocation is still stoppable.
- **The election is the unique-key insert, not a read-then-write.** `SPUR_JOB_KEY` is the primary key;
  the insert elects exactly one submitter, and a duplicate key with a different request hash or output
  path is refused before anything is spawned or rewritten. A crash between insert and spawn must stay a
  non-respawning row, so the 30 s startup grace exists to tell "starting" from "dead".
- **Signal the verified supervisor, never the group.** `SIGTERM` to a process group cannot reap
  detached executor/plugin descendants nor stop remote Colab sessions; cancel persists the intent,
  checks the pid's argv carries both this job id and the ownership token, reaps the owned tree, then
  stops every unclosed session before recording `failed`.
- **Rolling-window accounting must pair lines by ref.** Raw signed sums let an aged-out reservation
  become a later negative credit; grouping one `reserve` with at most one `settle` per ref, accounting
  them at the reservation timestamp and quarantining orphan settles, is what keeps a retry from buying
  headroom (`ccu-ledger.ts:92-119`). Settlement is idempotent under the same short claim, and a ledger
  line appended before a crashed DB update is detected by its ref instead of being written twice.
- **Cancellation deliberately leaves the reservation counted.** `kk job cancel` stops sessions and
  marks `failed` but writes no ledger line — the plugin owns settle — so a cancel between reserve and
  settle overcounts until the 30-day window rolls. A CLI-side refund would be a second settlement, so
  the conservative overcount is the accepted shape, documented in 03 and ADR-066's amendment.
- **Heavy evidence is a tier, not a gate.** `job.heavy.test.ts` (9 scenarios) and
  `external-jobs.heavy.test.ts` (3 scenarios) are registered in `HEAVY_TEST_PATTERNS`, so they never
  run in `bun run gate`; they must be invoked by name. Only the Colab boundary is fake — the runner,
  store, admission claim, ledger, supervisor and Spur run are real.
- **Under full-suite load, budget-tight child timeouts flake; alone they pass.** Gate attempts went red
  on `daily-extract-ladder`, `fanin`/`fanout`, `content-publish`, `stage-resolver` and `job-detached`
  at 5–60 s child budgets, each green in isolation, and the final gate went green with no source
  change. Judge those by a solo re-run before "fixing" a test that is really a load artifact — and
  never by skipping or widening the budget.
- **`@gobing-ai/spur` schemas resolve from the catalog's directory, so a new key needs both sides.**
  `externalJobs.resources.colab-gpu: 1` is a project config fact; the workflow's `resource:` string is
  a surface fact. Both were declared, but only the workflow half reached docs 03/04 in the ship commit
  — see the wrap findings below.
- **Editing a workflow YAML owes a bundle regen.** `apps/cli/plugins/` is a generated copy and the
  launch preflight compares it against `plugins/kk/{workflows,scripts}`; a stale bundle refuses every
  `kk … generate` with `checkout diverges from installed kk`, which reads like a logic bug.

## 2026-12-02 — 0464 wrap (doc drift audit, constitution §5/§7)

- **An ADR status flip belongs in the ship commit, not the wrap.** ADR-066 still read
  `Accepted (design — implemented by task 0464)` one commit after shipping. This is the third
  occurrence of the same §8 lesson (ADR-012, ADR-013, now ADR-066): flip `Accepted (design)` →
  `Accepted` in the same change that ships, and grep derived docs for "accepted design"/"not yet
  built" framing at the same time.
- **`updated_at` is the cheapest drift signal and it is regularly missed.** 03 and 04 were both
  edited by `19399174` (2026-12-02) while their frontmatter still said `updated_at: 2026-12-01`.
  A doc's `git log -1 --format=%ci` vs its `updated_at` gives this answer in one command.
- **04's §1 command block and table are a hand-maintained index — grep the registrations instead.**
  `kk job submit|status|cancel` shipped with a full §1.16 section yet was absent from both the block
  and the table. `apps/cli/src/cli.ts:33-48` (the `register*Command` calls) is the authoritative noun
  list; diffing it against `^kk ` lines in 04-§1 is a two-command audit.
- **A new config key needs a §5 row, not just a mention in a prose section.** `.spur/config.yaml`
  gained `externalJobs.resources.colab-gpu`; 04's §5 "Spur project config" table (the surface doc for
  that file) did not list it, even though §1.16 explained the lease. The table is the discoverable
  place; prose is not.
- **Repair set stayed inside `docs/` and inside the authority order.** `00` (status + dated amendment,
  append-only respected) → `03` (frontmatter only; the mechanism section was already accurate) → `04`
  (surface block, table row, config row). Verification: `bun run test-pre-check` 60/60 and
  `bun run test-post-check` 3/3.
- **Two drifts found and deliberately NOT fixed (out of this task's authorized scope):**
  `docs/01_PRD.md` has zero occurrences of "video" — the whole short-form video surface (ADR-060/061,
  D9) shipped with no §6.2 rule 2 scope row; and `AGENTS.md`'s surface block and 04's §1 block still
  omit the `kk daily` and `kk itc` nouns that `cli.ts:33-48` registers. Both are site-wide index
  debt, not 0464 drift, and the wiki computation verbs (`0486`–`0488`) were in flight in the same
  worktree as uncommitted changes — adding their rows from here would have stepped on a live writer.
- **A satellite row absent from 04 §0 is not automatically drift.** `reusable-video-generation.md`
  has no §0 row on purpose; re-adding "missing" satellites on sight is how a superseded brief gets
  resurrected into the authority chain.

Skipped: a live Colab render and the installed-package sync (no GPU spend authorized, no release yet); `bun run gate` was not run — docs-only change, so I ran the rule tiers (60/60, 3/3) instead of the full suite. Risk: the pre-existing `01_PRD`/`AGENTS.md` index gaps remain until whoever owns D9 and the wiki batch closes them.
## 2026-12-04 — 0492 (authored tags through `kk wiki synthesize`)

- A tag normaliser must reuse the page-slug rule (`resolveSlug`), not restate it: two rules diverge silently and a tag stops naming the page path it came from.
- Filtering empty `--tag` tokens before validation converts a caller bug into silent success. Validate every authored token; empty and punctuation-only tokens are usage errors naming the raw input.
- The `require-corresponding-test` rule mirrors the source path (`src/wiki/x.ts` → `tests/wiki/x.test.ts`). A task Design that names a different filename loses to the rule.
- `spur task verdict --from-answer` reads the AC **Evidence Type** cells: a documentation AC proved by an executing test must declare `test`, not `static-ref`, or the whole review derives PARTIAL (`evidence-rule-failed`) and routes into remediation for a non-defect.

## 2026-12-04 — 0493 (`kk wiki tag` backfill setter)

- Byte-preserving metadata writes: render only the frontmatter prefix through its closing fence and splice the original raw suffix back (BOM, CRLF/LF, blank lines, trailing spaces, EOF state). `renderPage` normalises the body, so a whole-file render cannot promise body identity.
- Stage-by-default keeps a whole-vault metadata sweep reviewable, and `--apply` through `applyManagedWrites` inherits the lock, preimage check and journal instead of re-inventing them.
- Reject `..` in **any** path segment, not only a leading one: `concepts/../../outside.md` reached a file read before index membership refused the write.
- `scripts/bundle-plugins.ts` prunes `.venv` by design, so any suite whose plugin discovery resolves `apps/cli/plugins/<plugin>` loses its Python env as soon as something rebuilds the bundle. Point `UV_PROJECT_ENVIRONMENT` at the checkout's provisioned venv explicitly instead of relying on the discovered directory.

## 2026-12-04 — batch process (I7 runall)

- `spur task gate <wbs> light` writes a tree-keyed PASS receipt that the next `recheck` visit reuses. Running the full tier by hand in a worktree overwrites that receipt with the whole-suite result (red on unrelated suites) and costs a full gate cycle.
- A fresh worktree needs the gitignored `plugins/generations/video-gen/.venv` cloned in, and must expect `bundle-plugins` to delete the staged copy under `apps/cli/plugins`.
- Two spawn-heavy suites (`stage.test.ts` fixture checkout, `content-publish.e2e.test.ts`) time out at 60 s under the 8x-parallel fast suite in this environment — verified identical on the unmodified base tree (6660 pass / 2 fail), so a feature verification pass cannot go green here for reasons outside the task.

**Doc drift repaired (docs/ only).** Verified against shipped code, ADR-069's 2026-12-07 amendment, and the task records:

- `docs/00_ADR.md` — ADR-069 status now records the amendment as shipped under G865; `updated_at`/version refreshed (§4.3 rule 3).
- `docs/03_ARCHITECTURE.md` — new Media Desk storage-boundary section (Markdown SSOT, `desk_*` isolation, read-only collect pool, freeze vs export); corrected the false "only SQLite file" claim in *Persistent store*; frontmatter refreshed.
- `docs/04_DESIGN.md` — §1.18 header/storage description now match the shipped durable SSOT; model-stage line names `kk executor run image-gen`; added `/api/desk/templates`, `imageJob`/`mode: 'image'`, `--item <id|slug>` on export; documented `desk.root` (§2) and `KK_DESK_ROOT` (§3); added the `@gobing-ai/kk-store` desk exports and corrected the migration list (`0001`…`0004`).
- `docs/design/kk-desk-v2-media-desktop.md` — `status: proposed` → shipped (0510–0514; G866–G869 planned), fixed the fabricated `template_id: "article-itc"` example, added a status column to the roadmap table.
- `docs/design/kk-desk-board-ui.md` — Ideas-tab row rewritten to the shipped format-aware capture + collapsible Reference Inbox.
- `docs/design/kk-desk-article-workbench.md`, `kk-desk-storyboard-mode.md` — removed the non-existent `kk:image-gen` skill and the unimplemented `--no-images` flag.
- `docs/04_DESIGN.md` §0 unchanged: no row re-added for a satellite that is intentionally absent.

`bun test apps/cli/tests/store-docs.test.ts` → 5 pass, 0 fail.

**Code bug found, not fixed (out of this run's docs-only scope):** `apps/cli/src/commands/desk.ts:485` still registers `--preset <name>` with default `'desk'`, which overrides the `desk-article`/`desk-image` fallback in `publishDeskArticle`, so `kk desk publish` without `--preset` launches a preset that does not exist. The library test passes because it bypasses commander. Code fix owed on a follow-up task.

---

# Working learnings — Media Desk 2.0 batch (G865: 0510–0514)

Date: 2026-12-07 (tasks closed 2026-12-08 UTC). Source: task records 0510–0514, shipped code, and the
wrapup doc-sync audit.

## 0510 — desk_* schema + durable Markdown SSOT

- Parameterize, don't fork, the migration journal. `desk.db` sharing `items`/`__kk_store_migrations`
  with `.works/kk.db` is fixed by widening `applyKkMigrations` / `unknownKkMigrationIds` /
  `allMigrationsJournaled` / `applyAtomicMigration` with a validated `journalTable` (regex
  `/^[a-zA-Z0-9_]+$/`), then passing `__kk_desk_migrations` from `openDeskStore`.
- Suppressing the pragma string is not enough: `createDbAdapter` sets WAL itself, so a read-only open
  also needs `pragmas: { journalMode: 'PRAGMA journal_mode' }` when `migrate === false`.
- A deleted `desk.db` leaves `-wal`/`-shm` behind and SQLite refuses the fresh file. Clear orphans
  before open (`clearOrphanedWal`), not after the failure.
- Adopt legacy schema in place (`adoptLegacyDeskSchema` renames old tables/indexes) before migrating,
  so an upgrade neither orphans rows nor stacks a duplicate unique index.
- `close(): Promise<void>` ripples into every caller, including test fixtures; make cleanup
  async-safe instead of faking a sync close.
- SSOT split that held: Markdown is canonical, SQLite is a rebuildable index. `source_path` /
  `source_hash` belong on the row (the index of the file), never inside the file's frontmatter.
- Sync semantics that survived review: adopt by the file's embedded id, re-read on hash mismatch,
  prune rows whose file vanished. Deleting `desk.db` + `kk desk sync` must restore 100% of ideas.

## 0511 — live Board wiring, image-gen, cover contract

- `kk:image-gen` never existed. Image rendering is `kk executor run image-gen` with the frozen 0104
  envelope (job spec on the first doc's `metadata.imageGen`). Verify a skill/plugin name resolves
  before wiring it into a runner.
- Keep the cover's three values separate in `coverJson`: `cover` (visual prompt), `coverText`
  (display overlay), `coverFilename`. Collapsing them makes revision overwrite art direction.
- One launcher, not two: `createWorkflowPublishLauncher()` serves both `kk desk publish` and the
  Board handler; duplicating the `spur workflow run kk-publish.yaml` call drifts.
- Wire production seams in `reader.ts` but keep `options.runners` / `publishLauncher` /
  `accountImporter` overridable so `createDeskFixture` can inject fakes.
- Give the image seam a parameter (`deskRunnersFromAgent(agent, { image })`) so tests inject bytes
  instead of spending provider money.
- Metric rows are not all additive: imported counters (`source` other than `manual`/`csv`) are
  cumulative snapshots — fold the newest day per `(platform, itemId)`, don't sum across days.
- UI parity gotchas: `archived` must be excluded from active Kanban/idea lists, and the idea streak
  keys on `createdAt`, not `updatedAt`.
- Uploads: check magic bytes against the declared kind and return a sanitized `item.id`-derived
  path; serve `articles/...` only through the existing `realpath` jail.

## 0512 — ContentSchema freeze, export isolation, presets

- `publish-matrix` resolves a variant path against `dirname(bundle.json)`. Variants therefore belong
  at `4-publish/variants/<key>.json` with `bundle.variants[key].path = 'variants/<key>.json'` — raw
  Markdown in `workDir` was both misplaced and not `Content`.
- Hash the exact bytes written and build `safety` over those digests, or every non-dummy row fails
  the matrix while dummy rows pass.
- Human export must not share a directory with a frozen bundle: `<works_dir>/kk-desk/exports/<slug>/`
  with `--out` override keeps `4-publish/bundle.json` digests valid.
- Remove, don't rename, a default that names a non-existent artifact: `'desk'` preset → `desk-article`
  (and `desk-image` for `output_type: image`).
- Found during this wrapup: `kk desk publish` still registers `--preset <name>` with commander default
  `'desk'`, which always beats the library fallback in `publishDeskArticle`. The library test passes
  because it calls the function directly; no CLI-level test covers the default. Code fix owed.
- Duplicated defaults are their own drift class: when a flag always supplies a value, the fallback
  branch is dead code and its test proves nothing about the real command.

## 0513 — six output types, templates, CLI parity

- Every Zod schema in `desk/schemas.ts` is `.strict()`. A new payload key must be added explicitly to
  each schema that carries it, and the unknown-key rejection test must keep passing.
- Put cross-verb flags in the shared `common()` builder (`--desk-root`), or one verb silently ignores
  the override.
- One route family (`/api/desk/*`) beats per-format endpoints: per-format routes duplicate auth,
  undo and durable-Markdown sync.
- Operator template overrides are keyed by a built-in `output_type`; ignore a stray filename stem so
  an override cannot invent a type the store, freeze path and presets do not know.
- `--item` resolution order: id, then slug, then exit 1 `kk.desk.item.unknown`. Apply it to every
  item verb rather than re-implementing lookup.
- Pin `--desk-root` in CLI test fixtures; otherwise `kk desk sync` can adopt the operator's real
  vault into a throwaway store.

## 0514 — Ideas tab: capture, URL harvest, Reference Inbox

- Clear a capture form only after `onCreate` resolves `true`; resetting before the await loses the
  operator's text on a refusal. Return `Promise<boolean>` up the seam.
- Route by a trimmed `^https?://` test into `POST /api/desk/capture-url`; the server owns the SSRF
  guards.
- Prefer an accessible `<button aria-expanded data-testid=…>` over `<details>` for a collapsible
  panel: cross-theme/focus styling stays consistent and Chromium E2E can drive it.
- Default the Reference Inbox expanded while no ideas exist and collapsed once ideas exist; an
  operator click overrides the default for that visit.
- Dedupe references by `(kind, itemId)`, or by URL when the row carries one, before `item.update`.
- Rebuild Board bundles with `bun scripts/build-board.ts` and update the installed-board Chromium
  suite: the new `output_type` select leads the capture bar, and the inbox toggle must be clicked
  before asserting its layout.
- Remove duplicate copy (the second streak line) instead of restyling it; one hero KPI statement.

## Cross-cutting doc-sync lessons

- A shipped feature must flip its design satellite's frontmatter status at the wrapup exit; leaving
  `status: proposed` after 0510–0514 were done contradicts 05 and the ADR amendment.
- 03 had no Media Desk mechanism section at all even though ADR-069 shipped earlier; the amendment
  added a storage boundary (Markdown SSOT, `desk_*` isolation, read-only collect pool, freeze vs
  export) and should have landed with the batch that changed it.
- 04 surface gaps repaired here: `desk.root` config key, `KK_DESK_ROOT` env var, `/api/desk/templates`
  in the GET route list, `imageJob`/`mode: 'image'` on the produce payload, `--item <id|slug>` on
  export, and the `@gobing-ai/kk-store` desk exports (`openDeskStore`, `DESK_MIGRATIONS` journal).
- Frontmatter bookkeeping lags body edits unless checked: 00/03/04 all carried `updated_at: 2026-12-02`
  under bodies changed on 2026-12-07 — §4.3 rule 3 drift, repaired with the version bump.
- Stale mechanism vocabulary propagates: the G86 satellites said `kk:image-gen`, which is what led
  0511 to wire a non-existent skill. Grep the mechanism name across `docs/design/` when the name
  turns out to be wrong.
- A row absent from `docs/04_DESIGN.md` §0 can be deliberate (superseded satellite) — check the
  satellite's status before "fixing" a missing row by adding it back.
## 2026-12-08 — wrap doc-sync (batch G868)

All writes confined to `docs/` (no task/feature corpus, no new `docs/04` §0 satellite row).

**Drift report**

| Doc | Code/reality | Doc said | Repair |
|---|---|---|---|
| `docs/00_ADR.md` (ADR-069) | G865–G868 tasks all `done` | Status stopped at G865 (0510–0514) | Status extended to G866 0515–0518 / G867 0519–0521 / G868 0522–0525; version 1.56.0 |
| `docs/03_ARCHITECTURE.md` §Media Desk | async run index, preset/channel projections exist | storage-only section, G869 stated as fact | retitled `G865–G868`; added two invariants (async runs indexed not awaited; read-side projections import no plugin, 30 s probe cache); G869 marked backlog; version 2.56.0 |
| `docs/04_DESIGN.md` §1.18 | G86 0494–0498 + G862–G868 shipped | heading stopped at G86 0494–0496 / G865 | heading corrected; `presets` added to the `/api/desk/*` GET parity list; missing G868 R4 Insights bullet added (presets, CSV vs `metric.upsert`, Learn rules, Channels grid); G864 satellite row aligned to `05` (shipped in part); version 2.76.0 |
| `docs/design/kk-desk-v2-media-desktop.md` | G866–G868 done, G869 backlog | `G866–G869 planned`; roadmap rows `planned` | status + three roadmap rows corrected |
| `kk-desk-storyboard-mode.md`, `kk-desk-account-importer.md`, `kk-desk-article-workbench.md` | G862/G863/G86 shipped | `status: accepted` | flipped to shipped with task evidence |
| `kk-desk-2-0-ui-ux-overhaul.md` | G868 done, feature verification pending | no status; CSV and manual both "post to insights/import" | status bullet added; manual path corrected to `metric.upsert` |
| `kk-desk-bot-readiness-readback.md` | route returns `{schemaVersion, platforms, channels}` | `{schemaVersion, channels}` | shape corrected; status added |
| `kk-desk-multi-format-convergence.md`, `kk-desk-merge-into-kk-db.md` | G866 done, G869 backlog | no status | status bullets added |
| `kk-desk-board-ui.md` | Studio split + uncapped shots after G868 | G864-era 2×3 storyboard spec read as current | scope/status note pointing at the G868 doc and `04 §1.18`; history left intact |

**Limitations:** the shell tool was permission-denied in this session, so `git status`/`git diff` and `bun run gate` could not be run; the changes are docs-only and were verified by reading each edited file and cross-checking claims against `apps/cli/src/board/desk.ts`, `apps/cli/src/desk/{presets,schemas}.ts`, and `apps/board/src/desk/*`. No new §0 satellite row was added for a superseded satellite, per instruction.

# Working Learnings — G868 Media Desk 2.0 batch (0522–0525)

Grouped by date, then task WBS. Dates follow the task records: refinement 2026-12-07, execution 2026-12-08 (UTC timestamps in `docs/tasks/052[2-5]*.md` History).

## 2026-12-07 — refinement (all four tasks)

- **0522 / 0523 / 0524 / 0525 — verify sibling-feature contracts before writing the task.** Each task carries "Refine corrections" that were only found by reading the owning code: `DeskItemPatchSchema` is `.strict()` and `scheduledAt`/`publishedAt`/`outputType` belong to `G865`; `POST /api/desk/insights/import` is `{csv}`-only while manual rows go through the ops plane; `DeskOpSchema` had no `rule.*`/`style.*` verbs at all. Tasks written from the design doc alone would have specified routes that do not exist.
- **0522 — forward compatibility is a task requirement, not a nicety.** Treat fields introduced by a sibling feature as optional with the store's defaults (`outputType → 'article'`, `scheduledAt`/`publishedAt → updatedAt`) so the task compiles and its tests pass both before and after the sibling lands.
- **0524 — an R-item that says "document in the same commit" is an implementation requirement.** R3 explicitly required the `docs/04_DESIGN.md` sync; the task that would otherwise have skipped it was the one that changed the API.

## 2026-12-08 — 0522 (shell, Kanban, Schedule)

- **One filter pipeline beats two.** `contentFilters` (search → format → tags → sort) feeds both the Kanban and the table, so the two modes cannot disagree; per-column `sortItems` reuses the table's comparator.
- **Biome a11y rules decide the DOM, not a suppression.** `noStaticElementInteractions` / `useKeyWithClickEvents` refused handlers on `<td>` and `<span>`: the day cell renders a real `Set` button while a pill is picked, and the drag handle lives on the card/pill `<button>`. The project forbids suppressions, so the markup changed instead.
- **Classify errors instead of one generic hint.** `errorHintFor` separates `403 desk.action.disabled` (name the flag), offline/network, 503 `desk.runner.unavailable`, 400 payload refusals, and 404 → reload. A single sentence for five failure modes hides the fix.
- **Hash defaults stay implicit.** `type` is omitted at `all`, so a pre-2.0 link keeps its shape; an unknown value falls back to `all` rather than an empty workbench. `URLSearchParams` order (`tab,item,type` vs the doc's `tab,type,item`) is cosmetic — parsing is order-independent.
- **Date patches are validated, not formatted.** `schedulePatch('YYYY-MM-DD'|null)` pins local noon and refuses malformed or impossible dates, so no invalid instant reaches `item.update`.
- **A slot is the definition of "up next".** `upNext` now requires `scheduledAt`; a `ready` item with no date no longer claims to be next, and a published pill is history, not a plan.

## 2026-12-08 — 0523 (Insights, Learn rules, Channels cards)

- **Two write routes, no third one invented.** CSV → `client.post('insights/import', { csv })`; a hand-typed row → `client.op({ op: 'metric.upsert', … })`. UI validation mirrors the server: platform required, `YYYY-MM-DD` day, non-negative integer counters, blank = 0, CSV trimmed and capped at the server's own 200 000 `CSV_IMPORT_LIMIT`.
- **One window drives three views.** A single `windowDays` feeds `dailyViewBuckets`, the KPI labels (`Views (7d)`) and the table through one memo; three independent slices would drift.
- **Project readiness verbatim.** `channelCards` copies the reported status and reason, so a `needs-login` channel can never render as ready, and an empty/unreachable catalog degrades to a hint.
- **`fieldset` + `legend` + `aria-pressed` satisfies `useSemanticElements`** — again, no suppression needed.
- **Known gap (P3):** the manual-metrics platform `<select>` still lists canonical ids inline because the live catalog arrives asynchronously; wiring it to `client.channels()` is a one-line follow-up once Insights and VoiceInsights share state.

## 2026-12-08 — 0524 (Styles CRUD, preset browsers)

- **Declare Zod ops before the union that references them** (`rule.upsert`, `rule.delete`, `style.upsert`, `style.delete` ahead of `DeskOpSchema`).
- **Built-ins are immutable, operator cards are not.** Editing/deleting a shipped style answers `400 desk.style.builtin`; a card written by the panel lands with `builtin: false`, which is what keeps it editable on the next read.
- **Preset projection must not import a plugin.** `collectPresets` reads YAML/JSON files on disk (shipped roots + `~/.config/kk/` overlay); importing `image-gen`/`music-gen`/`video-gen` would drag Playwright/ffmpeg wrappers into the Board API bundle. Missing root = empty family, malformed registry = skipped, user copy wins by name, voice identity = registry key not filename.
- **P2 fixed — the light tier spent real provider credit.** `apps/cli/tests/commands/desk-agent.test.ts` stubbed the agent but not the image stage, so `kk desk produce` called a paid provider and failed with `status_code=2056` whenever the quota window was capped (green on `main`, red in the worktree seconds later). Fix: `apps/cli/src/desk/agent.ts` honours an inert-unless-set `KK_DESK_IMAGE_FIXTURE`, and the suite points it at its own PNG. General rule: any test path that can reach a paid provider needs a fixture seam, or the gate is non-deterministic and costs money.
- **P3 noted:** `rule.upsert` mints `rule-<base36 time>`; two rules in the same millisecond collide (overwrite, not corruption) — acceptable for an operator-driven plane.

## 2026-12-08 — 0525 (format-adaptive Studio)

- **Split by format, keep state in the panel.** `studio-panel.tsx` keeps the shared header, action row, revision rail and publish drawer and delegates the body by `studioFormatOf(item)`; parsing/routing helpers stay in `view.ts` (the only file the unit tests can load), and no subcomponent owns an HTTP call.
- **Preview from parsed blocks, never `dangerouslySetInnerHTML`.** The first cut needed a suppression; replacing it with a block/span parser made raw HTML arrive as text and `javascript:` links degrade to their label — safer by construction and testable without a DOM.
- **`useMediaCaption` cannot see a conditional child.** Both players always declare a literal empty cue-less `<track>`, plus the run's real `.vtt` when present.
- **Removing a cap is a data change.** The 6-tile slice is gone; the lightbox resolves the frame by shot number (`tile.frame → frameUrl`), so a 12-shot script no longer looks like a 6-shot one.
- **A component split breaks selectors.** `installed-board.test.ts` referenced the pre-split DOM; it now locates the cover by `.kk-desk-cover canvas` and asserts the article body's toggle. Assume every DOM-moving refactor owes a test-selector update.
- **Two HTTP clients, deliberately.** Media files go through the desk file route; `ExternalJobsPanel` uses the Board client because the external-job projection is a Board-level route.

## 2026-12-08 — batch-level (all WBS)

- **Per-task doc sync is not batch doc sync.** Each task updated only its own `04` bullet; the batch still left `04` §1.18's task attribution, `03`'s mechanism section, `00` ADR-069's status, and every desk design satellite's status stale. The §7 audit belongs at the wrapup exit, not in four separate memories.
- **Every read route must reach the parity list.** `GET /api/desk/presets` was documented in its own bullet but missing from the `/api/desk/*` GET enumeration — the enumeration is the checklist, not prose.
- **Deferred gates accrue interest.** Every task landed with a light gate (`052x-check-receipt.json`) and a DEFERRED full gate; constitution §5.1 owes `bun run gate` on the merged tree before the FF-merge.
- **`spur task show <wbs>` can resolve the registered project root, not the batch worktree.** Batch statuses live in the worktree's `docs/tasks/`; when a show reports `todo` for work the worktree has finished, read the worktree file before believing it.
- **Review surface was host-inline** (implementer = reviewer) for all four tasks; residual risk is documented per task rather than independently re-derived.
## Learnings — 2026-12-12, task 0538 (Daily cover: lead og:image reference)

### Verifying before claiming

- **"Pre-existing failure" is a claim to prove, not a memory to repeat.** The wraparound summary carried "1 pre-existing env fail (normalization.test.ts)". Re-running that one file on the untouched base commit returned 5 pass / 0 fail — so at the moment of the FF-merge the assumption was false in the worktree and would have been an untrue thing to merge on. Cheap proof pattern: run the exact failing file at the base commit (main checkout was clean), then in the worktree in isolation, then diff the environments. Cost: ~1 min; it converted a hand-wave into a root cause.
- **A green count is not a green gate — read the `(fail)` lines and the exit code.** `bun run gate` printed `7156 pass / 1 fail` and `exited with code 1`. The one failure referenced nothing in the diff; grep the failure text against your changed-file names before deciding it is unrelated, then still prove it on the base.

### Worktrees and the integrated gate

- **A fresh git worktree lacks machine-provisioned, gitignored environments, and `bun run gate` reports that as a test failure.** Root cause here: `plugins/kk/scripts/wiki-normalize-audio.ts:81` probes `join(videoGenDir, '.venv', 'bin', 'python')`. The uv venv exists in the main checkout (`plugins/generations/video-gen/.venv`, created 2026-12-03) and is absent in every new worktree, so `apps/cli/tests/wiki/normalization.test.ts` "audio phases share one job deadline" fails with `capability.unavailable: provisioned video-gen Python environment` — it expects a `deadline` rejection and bails one probe earlier. Fix for the gate run only, with no file edits and no copying: `KK_VIDEO_GEN_DIR=<main-checkout>/plugins/generations/video-gen bun run gate` (the override already exists at `wiki-normalize-audio.ts:55`; the venv is relocatable — `python` symlinks into `~/.local/share/uv/python/…`, not the checkout). With it: 7157 pass / 0 fail, 60/60 pre-check rules, exit 0. Related to the `feature check --verify` pitfall (pitfalls.md ~440) but a different entry point: this one reads like a broken test in *your* change.

### Wrap hop (`--wrap`) — the workflow's `done` is not the wrap's success

- **`wrapup-pipeline.yaml` reaches `finalState: done` even when `doc-sync` FAILED, and the summary table says "passed" for every row.** In run `8536df72…` the summary showed all stages `passed`, but `receipts/doc-sync.json` said `outcome: "failed"` and the learnings file was 0 bytes; the actor table gave it away — `model 0:00, 0%`. The "Status: passed" column describes state transitions, not step outcomes. Always check `.spur/run/<runId>/receipts/<state>.json` `outcome` and the `expectFile` size, never the summary or `status: done`.
- **Why it failed: headless `spur workflow run` with `agent: auto` is the SUBPROCESS path, and the capable-1 executor's model pin is stale.** `agent: auto` tier-resolved to Antigravity (`agy`) and requested `--model gemini-3.8-flash-high`; `agy` now rejects that name at argument validation (`error: invalid model selection … not recognized as a known model`; its list is Gemini 4 Neon/Carbon/Hydrogen, Claude 5.5 …). Empty stdout, `git diff --stat: (no diff)`, exit 3. The executor dies before doing any work, so nothing is learned and no doc is synced. Evidence: `.spur/run/<runId>-doc-sync-partial.md` carries the resolved invocation and stderr — read that first.
- **Fix: drive the wrap on the host executor, the same loop as the main pipeline.** `spur workflow run wrapup-pipeline.yaml --vars '{"executor":"host","agent":"inline",…}'` runs the deterministic states on the engine and pauses with `pauseKind: "input"` at `doc-sync`, which this session performs before `spur workflow continue <run-id> --answer-text <receipt>`. (`cross-cutting.md` §"Inline-default execution surface": every headless `workflow run` otherwise uses subprocesses.) The failed first run left the tree fully clean — no empty learnings appended — so a relaunch needs no unwind.

### Documentation drift the detection commands caught (and reading missed)

- **Never write an enum, flag list or model name into an authoritative doc from memory.** While repairing `docs/04_DESIGN.md` I typed the `LeadReferenceReason` union from recall and got it wrong in four places (`og-missing`, `fetch-failed`, `bad-content-type` do not exist; the real names are `no-og-image`, `page-fetch`, `content-type`) and omitted four (`override`, `cached`, `hit`, `no-source`). Extract the union from source (`awk '/^export type X/,/;/'`) and diff the two sets mechanically — `comm -23 / comm -13` on sorted lists — before committing a doc row. The exact-match check went 14 ↔ 14 only after the fix.
- **A doc row written during `implement` is stale by `review` if review changed behaviour.** The review fix made `acquireLeadReference` never throw and added the `write-failed` reason — both after the 04 row was written. T3 (surface change ⇒ same-commit doc) applies to review-stage edits too; re-run the drift detection after the last code edit, not after the first.
- **Detection commands can lie in both directions — inspect each hit.** (a) BSD `grep` caps `.{0,N}` at 255 (`maximum repetition exceeds 255`), which silently emptied my doc-side set and printed 14 bogus "MISSING" reasons; slice with `awk substr` instead. (b) A broad bad-token grep matched `fetch-failed`-like text in an unrelated `rss-gate` row — a false positive. Every finding gets located and read before it is acted on.
- **A derived doc's `updated_at` must be bumped with the edit.** `docs/04_DESIGN.md` carried `updated_at: 2026-12-08` while commit `7cbf1178` (2026-12-11) had changed it. Check `git log -1 --format=%ci -- <doc>` against the frontmatter.
- **The satellite went stale in a way 04 could not show.** `docs/design/kk-daily-ai-voice.md` line 87 still described the cover brief as a "single `subject` field" and did not list the new `_07_cover_source-ref.{jpg,png}` intermediate. The satellite delegates command detail to 04 by its own header, so only its own facts (intermediates, brief keys) were corrected, with a pointer to 04 for the contract.

### Self-review and hygiene

- **A function whose docstring promises "never throws" needs the promise enforced, not just stated — and check the call site.** `acquireLeadReference` had three unguarded syscalls (`mkdirSync`, `statSync`, `renameSync`) and was called at `daily-stages.ts:1348`, 22 lines outside the render `try` (starts `:1370`). A throw there costs the day its cover instead of degrading to text-only. Found by a cold read of the final diff, reproduced test-first (`ENOTDIR`, `EISDIR` escaped uncaught), fixed with one try/catch wrapper returning `miss('write-failed')` — a three-function restructure was rejected as over-engineering.
- **A test can pass for the wrong reason; rename it to what it actually proves.** The third new case expected `write-failed` but the vanished-tmp scenario is owned by the `isFile` guard and yields `image-fetch`. Corrected the expectation rather than keep a green test asserting the wrong branch.
- **The pre-commit `format` hook surfaces warnings that do not block the commit.** After the feature commit, biome reported `noUnusedImports` for `renameSync` in `cover-reference.test.ts` (left over once the failure tests used an `EISDIR` directory instead of mocking rename). Fixed and amended into the same unpublished commit (`--no-edit`, branch had no upstream) rather than leaving a known lint warning or adding a "fix my typo" commit. Read the hook output even on exit 0.
- **Two atomic commits for one run when the run carries two kinds of change.** The feature (8 files) and the unrelated citation repair (13 task docs) went in as `feat(news)` and `docs(tasks)` separately so the cross-task debt fix is independently revertable and the diff does not read as scope creep. The review cert carries a "why are 13 other task docs in this diff" section with the ground-truth numbers (37 removed ↔ 37 added, 0 stray).
- **Verify the verdict with the engine before spending the close.** `spur task verdict <wbs> --from-answer <file> --json` derives the verdict from the review tables read-only: it reported `R1–R7: MET`, `AC1–AC7: MET`, `checks: [spur task check, evidence-rule-pass]`, exit 0 — proof the rows parse and none was silently dropped, before `continue`.
- **After the final approval, re-sync every copy of the code the cron runs.** The review fix changed `plugins/kk/scripts/cover-reference.ts` after the earlier rsync, so the bun-global install still held the unguarded version. Post-merge: `cmp` the installed copy against merged `main` and run `bun run tools:fresh` (exit 0, no drift). Also regenerate the worktree bundle (`bun scripts/bundle-plugins.ts`) after editing `plugins/kk/scripts`, or the launch preflight refuses every `kk … generate`.

### Not proven (recorded, not claimed)

- A successful live reference render is untested: no img2img-capable provider key is available in this environment. The failure ladder is fully tested and guarantees a text-only fallback in production.

Repaired governance drift in `docs/00_ADR.md` (ADR-071 pointer-only detail, removed unrelated ADR-054 link), `docs/04_DESIGN.md` and `docs/design/kk-daily-ai-voice3.md` (run-day precedence + title-boundary wording), and `docs/design/podcast-pub.md` (`metadata.guid` result contract); no superseded-satellite row re-added and no task/feature or non-doc edits made by this wrapup.

Skipped tests: docs-only change, no runtime behavior modified; risk is limited to reviewer disagreement on the wording fixes.

## 2026-12-17 — 0554 (Guard the kk news schedule against a silently dead project server)

- **Lazy gateway spawn is revived only by a project-prefixed request.** The Spur gateway (`ai.gobing.spur.gateway`, `:3070`) calls `ensureUpstream` on the first request through `/knowledge-kit`; the project hosts its own scheduler, so a job inside it can never wake it. The guard is a pure HTTP probe (no spawn, no pid, no queue write) and recovery is re-running the probe — never `spur projects start`, which would move ownership away from the gateway.
- **Derive the Spur prefix from `.spur/config.yaml` `name`, not the directory basename.** Spur routes `entry.prefix ?? /<slug(name)>`; a worktree directory (`knowledge-kit-dev-runall-…`) is not the registered prefix. `defaultPrefix` reads the slugged `name` with directory-name fallback; the wrong-prefix symptom is `wrong project` (exit 1), not a crash.
- **One deadline across stages, redirects rejected.** Use `redirect: 'manual'` and one shared `AbortController` for `/api/project` (200, JSON, `path === realpath(root)`) then `/api/health/ready` (200, `status: ok`, `db: connected`). Every failure exits 1 and writes timestamp, stage, elapsed/deadline and a `recovery:` line to stderr.
- **Isolated Spur fixtures need explicit production-path refusal.** `scripts/tests/guard-fixture.ts` uses mkdtemp HOME, its own registry, `.spur/spur.db`, free ports and a unique label; `assertDisposable` refuses the real HOME, real registry file and port 3070. Kill fixture processes by pid only — the real gateway shares the exact `spur.js self serve` command line.
- **Subprocess/gateway-spawning tests belong in the heavy tier.** Split the fast contract suite (`guard-news-scheduler.test.ts`, ~99% lines) from the gateway-revival suite (`guard-news-scheduler.heavy.test.ts`) in `scripts/test-suites.ts`; add the heavy-only fixture to `bunfig.toml` `coveragePathIgnorePatterns`.
- **Root-level `scripts/` is outside every Bun workspace.** The light gate selected "related tests: 0" until `builder.scopeTestMap` in `.spur/config.yaml` mapped the guard script/fixture/test to `scripts/tests/guard-news-scheduler.test.ts`; behavior-bearing AC rows need executing evidence, not just a green lint.
- **LaunchAgent companion is opt-in.** Template `scripts/launchd/ai.gobing.kk.news-guard.plist.in` (`RunAtLoad`, `StartInterval` 60, `WorkingDirectory`, persistent stderr log), never installed by `kk schedule install`; document render, `plutil -lint`, bootstrap, one-command recovery and bootout in `AGENTS.md`.
- **ADR entries stay decision + one-line reason + pointer.** ADR-071's `Detail` points to `03_ARCHITECTURE.md` and `AGENTS.md`; guard mechanics live in architecture, not in the append-only decision record (§6.1 rule 2).

## 2026-12-18 — 0555 (RSS gate never hits: missing receipt guid and unmatched title fallback)

- **Every successful podcast episode path must emit `metadata.guid`.** Both the hosted `audioUrl` path and the two-phase local upload path return `metadata: { guid: itemId, ... }`; fanout already copies `metadata.guid` into `receipt.guid`. Omitting it silently disabled GUID matches while preserving `itemId`/`imageUrl`/warnings.
- **A known GUID is authoritative in both directions.** Match only an exact `<guid>` equality (`reason: guid`); a different GUID is `missing` even when a same-day title matches. Title fallback is allowed only when the receipt's guid is absent or empty.
- **Title fallback accepts only the shipped run-day forms at non-digit boundaries.** `第YYMMDD期`, or `YYYYMMDD` / `YYYY-MM-DD` at non-digit boundaries; reject bare six digits, longer digit runs and other days. Normalize `--date` (`YYYY-MM-DD` or `YYYYMMDD`); a disagreement with `plan.runDate` exits 1 before any verdict; omitted derives from each plan's `runDate` when present, else `run-date.txt`. Never guess from wall clock or previous day.
- **Offline replay beats live-feed assertions.** The rolling feed can evict the episode, so reproduce the Dec 17 guid-less incident with a saved one-item XML fixture, real RSS parsing, real receipt writing and injected `readFeed` — checking `rss-gate.json` hit/title and `publish-events.jsonl` gate-hit without touching historical runs.
- **Gate exit contract preserved.** Missing bundle / bad GUID / fetch failure exit 3 with `hit: false` and existing miss/fetch reason; conflicting date is exit 1 input refusal.
- **Same-change doc contract.** `docs/design/kk-daily-ai-voice3.md` and `docs/04_DESIGN.md` must both state run-day selection, GUID veto and all three fallback forms; transcribe the `publish-matrix-rss-gate [--date <YYYY-MM-DD|YYYYMMDD>] [--feed <url>]` signature from the code usage line. The owning satellite `docs/design/podcast-pub.md` also records `metadata.guid` on both success paths.
- **Doc frontmatter follows actually edited docs.** Doc-evolve wrap bumps `version` (minor) and refreshes `updated_at` on every substantively touched numbered doc (`00_ADR` 1.60.0, `03_ARCHITECTURE` 2.58.0, `04_DESIGN` 2.86.0); design satellites have no frontmatter contract and are repaired in place.
- **Do not re-add a `04_DESIGN.md` §6 row for a superseded satellite.** The absent row for `docs/design/kk-daily-ai-voice3.md` is intentional; sync only the named design doc's prose.
Doc drift repaired inside `docs/` only:
- `docs/03_ARCHITECTURE.md`: bumped to `2.59.0`; Quality boundary now records the pre-check `quality/tsdoc-exports` selector split and the worktree video-gen test-env resolution contract.
- `docs/design/short-form-video-promotion.md`: test strategy records the scoped worktree test environment resolution.

No `00_ADR.md` or `04_DESIGN.md` edit was needed; no task/feature corpus paths were touched. Learnings shape validation passes; artifact written to `.spur/run/c1b88faf-40b2-4f96-abd1-ee631a976323-wrapup-learnings.md`.

## 2026-12-18 — 0562 (Worktree batch harness hygiene: light-gate TSDoc rule and video-gen test venv)

- **Split cheap rules from artifact-dependent rules by rule-file selector, not category.** A rule that needs no test artifact (`every-export-has-tsdoc`) belongs in `recommended-pre-check` through the single-file selector `quality/tsdoc-exports`; extending the broad `quality` category would also pull `coverage-gate` and `coverage-cert` into the light gate, where they read stale or partial `.coverage/lcov.info`. Keep both coverage rules exclusively in `recommended-post-check`.
- **A fresh linked worktree has no gitignored tool venv, and the full test wrappers hide that from the light gate.** Video-gen/wiki audio tests run real `uv` commands, but `scripts/test-changed.ts` bypasses `scripts/with-spur-env.ts`. Fix the callers through one test-only helper (`scripts/tests/video-gen-env.ts`) instead of exporting `UV_PROJECT_ENVIRONMENT` globally — a global value would leak into other uv projects such as VibeVoice and VoxCPM.
- **Venue reuse must be compatibility-gated, fail-closed, and caller-first.** A root has a valid local venv only with `pyvenv.cfg` plus a resolvable `bin/python` (a dangling symlink is invalid). When absent in a linked worktree, locate the primary checkout from `git rev-parse --path-format=absolute --git-common-dir`, accept only a normal `.git` directory layout, and reuse its venv only when both video-gen `pyproject.toml` and `uv.lock` are byte-identical. Reject missing/unreadable files, missing git metadata and unusual layouts; never sync a divergent lock into the primary venv.
- **Preserve caller overrides, including the empty string.** A defined `UV_PROJECT_ENVIRONMENT` in the input env wins unchanged; the helper returns a copy, never mutates its input or `process.env`, and leaves the key absent when no valid candidate exists. Apply the returned env only to the specific video/wiki uv calls (`runtimeRunProcess` options, `normalizeAudio` env, and the wiki E2E's narrowly scoped `process.env` save/restore in `finally`).
- **Root-level `scripts/` tests need an explicit `builder.scopeTestMap` mapping.** Scripts tests sit outside every Bun workspace, so the light gate selects zero related tests unless the helper and its contract test are mapped to `scripts/tests/video-gen-env.test.ts`; the focused test then exercises caller override, local valid/incomplete venv, broken python symlink, primary fallback, mismatched/unreadable manifest or lock, missing git metadata, odd common-dir layout and no environment leak.
- **Durable evidence citations must survive the disposable worktree.** Cite an owner-retained file confirmed present in the tree or the tracked `## Testing` section; mark genuinely missing scratch pointers `OWED` or `LOST` instead of citing a `.spur/run/` receipt or run UUID that disappears with the worktree. The scratch-citation checker scans done/testing task records only, so this convention lives in `AGENTS.md`.
- **Clean up the old E2E fallback when introducing the helper.** The pre-existing wiki audio E2E carried a hard-coded sibling checkout path and could overwrite a caller override; replacing it with the helper removed both behaviours. Preserve the existing capability probe and narrow env restore when touching that suite.
- **Wrap doc sync touched only the owning docs.** `docs/03_ARCHITECTURE.md` (version 2.59.0) records the pre-check TSDoc selector split and the worktree test-env resolution contract; the video design satellite records the test-environment rule. No ADR entry was needed (bugfix/harness repair, not a new cross-cutting decision), no `04_DESIGN.md` satellite row was re-added for a superseded satellite, and no task/feature corpus was edited.


## 2026-12-22 — 0552, 0553 (E92 publish channel UI fidelity: Mermaid diagram PNGs and X article readback guard)

- **Plugin suites run from their workspace cwd under the light gate, so `join(process.cwd(), 'plugins')` resolves to a nested path.** Six publish plugin suites anchored `pluginsRoot` to `process.cwd()`; the light gate runs each workspace's `bun test` from the workspace directory and fails every such `runInvoke` with "Plugin '<name>' not found in the merged plugin registry". Anchor repo paths from the test file instead: `join(import.meta.dir, '../../..')` — verified by running each suite from its workspace cwd (infoq 33, juejin 30, qiita 21, substack 42, x-pub 43, zenn 27 pass, 0 fail).
- **Raw HTML injected before `markdownToWechatHtml` is escaped.** The wechatmp DOM 文章 inline-figures branch rendered `withInlineFigureHtml(...)` through `markdownToWechatHtml`, which escapes the `<img data-kk-figure>` tags so `verifyInlineFigureDom` saw 0 figures; and the branch never uploaded local body images (generated Mermaid PNGs) at all. Convert markdown first, stamp `data-kk-figure` + caption on the rendered `<img>`, and upload local images through `attachImages` before the body insert (`plugins/publishings/wechatmp-pub/src/flow.ts:1819-1862`).
- **New code in a script file drops that file below the per-file coverage floor at the integrated full gate.** `scripts/bundle-plugins.ts` fell to 88.24% funcs / 85.07% lines (threshold 90%, enforced per file) after adding `buildMermaidBrowserAsset`; the subprocess staged-tree test does not count in-process. Cover it with an in-process fixture staging a targeted plugin name plus a `src/*-cli.ts` file (`scripts/bundle-plugins.test.ts:379`) — gate then exits 0 with 90.00% funcs / 92.76% lines.
- **Byte-identical worktree evidence cleanup must skip git-tracked files.** Deleting `cmp -s` duplicates between invoking and execution tree removed the tracked `.spur/memory/evidence/0564-verdict.json`; restore with `git checkout -- <path>` inside the worktree before `git worktree remove` (it refuses on modified/untracked state).
- **`reviewer` subagent has no write/shell tools; the host must persist review artifacts.** The task-pipeline review work item expects `-review-cert.{md,json}` + `-review-answer.txt` + the `## Review` section; dispatch the review to a writer-capable agent with review-only instructions, or persist the artifacts from the reviewer's reply in the host session.
- **Learning capture from a headless wrap can be lost to the anti-hallucination guard.** The wrapup doc-sync `answerFile` came back as a single citation line (the agent's final reply was rewritten) and persist-out appended it to `.spur/memory/learnings.md`; check the captured learnings artifact before accepting the append and revert a junk line.
Doc sync repaired in `docs/` only:
- `docs/03_ARCHITECTURE.md` (2.63.0): provider-name modules, MCP write job tools, external job kinds/v2 slot/spend lifecycle.
- `docs/04_DESIGN.md` (2.90.0): §0 satellite rows shipped, §4 kk-core/kk-store exports + migrations `0007_job_spend`, MCP surface table now lists the three B81 write/read job tools, §1.16 lifecycle updated.
- `docs/design/generation-jobs-over-mcp.md`, `docs/design/media-provider-registries.md`: `status: accepted` → `shipped`, removed “not implemented yet” drift.
- `docs/00_ADR.md` (1.63.0): refreshed `updated_at`/version after the prior ADR-076 commit.
- Wrote `.spur/run/0dae5b91-6326-40bb-b524-d06ded3692df-wrapup-learnings.md`.

No task/feature corpus files or superseded-satellite rows were touched; no runtime checks ran (docs-only).

## 2026-12-29 — 0584

- **Single runtime registry for script-side facts; the path is an argument, never a second lookup.** `plugins/kk/scripts/voice-engines.json` holds names/aliases/plugins/profile files/batch wiring and measured rates because stage scripts can import only builtins and same-directory siblings. Every reader resolves the file against its own root (`SCRIPTS_DIR` for stages, `dirname(resolveStagesScript())` for CLI `--engine`, `resolvePackageRoot()` for Board/Media Desk) and validates synchronously; a malformed/duplicate file fails naming the path, and a Board caller with no list refuses the setting rather than guessing.
- **Read both profile-file shapes.** `profiles.json` is either a top-level name map or `{"profiles":[{"name",…}]}`; `Object.keys` on the array shape exposed one preset called `profiles`. Media Desk reads `.name` from array entries.
- **Keep the narrow rename.** `VoiceboxClient` → `VoiceProvider` (and `VoiceboxGenerateBody` → `VoiceGenerateBody`) is the shared private contract rename; the local Voicebox REST client factory/types (`voicebox-client.ts`, `createVoiceboxClient`, `VoiceboxClientOptions`) stay unchanged.

## 2026-12-29 — 0585

- **Precedence against raw config presence, not merged defaults.** The settings resolver merges defaults first, so presence of operator `cover_*`/`xhs_*` keys must be read from the raw `workflows.kk-news-generate` block: a raw provider key (even empty) ignores the route; raw model/fallback replaces only that route field; `figure` route wins and only an `h3-local` cover carries over to figures.
- **Pin h3-local at the resolved primary provider and keep optional receipt fields absent when empty.** image-gen forces `h3-local` to model `h3` and drops fallback on the provider it resolves (request or `IMAGE_GEN_PROVIDER`), and the CLI mirrors `PINNED_IMAGE_MODELS`; adding an always-present `fallback` to figure request/receipt settings would invalidate existing receipts and re-bill the figures, so it is only written when non-empty.

## 2026-12-29 — 0586

- **Zero-import shared name modules go on a kk-core subpath.** `video-providers.ts` and `image-providers.ts` import nothing; `@gobing-ai/kk-core/video-providers` is exposed as a subpath so the browser Board bundle pulls no Zod, and Board takes kk-core as a workspace devDependency. `PROVIDERS`/schema are typed over the shared list so a missing row fails typecheck.
- **Move provider policy, not job protocol, into the table.** `colab-runner.ts` keeps job-type branches for output names/input checks/commands; the behavior table carries per-provider limits, GPU/Drive rules, failure behavior and each provider's refusal/missing-setting messages so Wan/H3 behavior stays byte-identical through one editorial path.

## 2026-12-29 — 0587

- **Kind table plugin lookup is a function when the plugin depends on input.** `JOB_KIND_SPECS` yields plugin per kind (`voice` resolves the engine via the voice registry) and `job.json {kind,target,plugin}` beside the request snapshot avoids a schema column; supervisor reads `job.json` (missing = legacy `video-gen`) and drains child stdout/stderr immediately at spawn so a >pipe-buffer log cannot stall. Identity checks cover kind, target, request hash and output path; voice/image hash `[target, requestText]` while video keeps its legacy hash.
- **Refuse conflicting key sources before election.** `--key` and `SPUR_JOB_KEY` must agree when both set; missing key is exit 2.

## 2026-12-29 — 0588

- **Slot ownership and waiting shape.** The `local-model` lock owner is the job id; a waiting job stays `pending` with the slot/window message, keeps heartbeating, can be cancelled, and gets `startDeadline` only when it takes the slot. An expired holder is reconciled (dead-job cleanup) before acquisition; incomplete cleanup keeps waiting. Releasing deletes the lock row, so the daily-run protection is a 10-minute quiet window after the next protected start plus the lock itself, not "after the run released the slot".
- **Daily launch takes the same slot.** `kk news generate` (not `--dry-run`) takes the slot at launch, cancels a live holder with a bounded wait (never waits for render), renews every 15 s and releases in `finally`; a slot failure only warns and generation proceeds. Registry `local: false` marks hosted `gemini`; missing reads true.

## 2026-12-29 — 0589

- **Atomic reservation is one conditional INSERT, before election.** `adapter.batch` has no conditional logic, so `JobSpendDao.reserve` is a single `INSERT … SELECT … RETURNING` that checks the 30-day cap and returns `reserved`/`retry` (same hash)/`conflict` (different hash)/`over-cap` with recorded spend; placing it before submitter election stops two concurrent submits from both passing. Settlement writes once on success (voice to estimate, image to sum of priced `Content.metadata.images[].provider`); failed/crashed/cancelled and unpriced settled images keep the estimate. Missing cap or price refuses a paid job; price `0` must be explicit; free jobs (video-gen, local voice, `h3-local` image) skip; every refusal names the setting and says daily-run spend is not counted.

## 2026-12-29 — 0590

- **Agent-mode refusals are JSON + exit 0.** Spur replaces non-zero-exit output with `non-zero exit`, so `kk job … --agent` prints `{"status":"refused","error":…}` and exits 0 for expected refusals while unexpected failures exit 1. Spur limits string params to 1,024 chars; store agent keys as `agent:<key>` (operator mode refuses the prefix, status/cancel only accept agent jobs); require absolute `works_dir` and realpath-confine finished artifacts to `external-jobs/`.
- **Wrap user text so voice-gen cannot parse it as a script.** `voice-gen` treats text starting `{` or YAML with segments as a VoiceScript that can name any profile; agent mode wraps the plain text itself, and cloned/replicated/operator-added profiles require `jobs.cloned_voices` (stock `instruct`/`prompt` entries without reference audio pass).

## 2026-12-29 — 0584, 0585, 0586, 0587, 0588, 0589, 0590 (wrapup doc sync)

- **Shipped design satellites must flip `status: accepted` → `shipped` and lose "not implemented yet" present tense.** Both B9/B81 design satellites and their `04` §0 rows still read accepted/not-implemented after the tasks landed; the drift is invisible to `04` §1.16/§2 edits because the owner docs updated only the surface they touched. At wrapup, sync `04` §0 rows, satellite frontmatter/body, `04` §4 package surface (`IMAGE_PROVIDER_NAMES`/`VIDEO_RENDER_PROVIDERS` exports, `JobSpendDao`, migrations through `0007_job_spend`) and the §MCP registration table (still "read-only verbs only" after ADR-076 write tools) plus `03` External job lifecycle/MCP paragraphs.
- **Metadata bookkeeping on untouched key docs is drift too.** `00_ADR.md` `updated_at` stayed 2026-12-24 after the 2026-12-28 ADR-076 commit; repair `updated_at`/minor version when auditing even if the content is clean.

## 2026-12-29 — L6 wrapup (tasks 0574–0583: daily review policy, cloud reviewer, local host lease, launch/artwork recovery)

### 0574 — Resolve daily reviewer policy across entry points

- **One typed policy resolver lives in `@gobing-ai/kk-core`, but the installed stage cannot import it.** `resolveDailyReviewPolicy` / redaction / revision helpers are shared by the CLI launch and direct-generation ingresses; `plugins/kk/scripts/daily-visual-review.ts` stays dependency-free by reading the run's `.review-policy.json` state and revalidating with the mirrored revision formula. Parity is pinned by tests, not imports — update both sides when the formula changes.
- **The state file is an internal nonsecret handoff, receipts are redacted.** `.review-policy.json` stores the absolute executable path; receipts and dry-run/stdout output carry only mode/adapter/model/limit/source/readiness/revision (`redactDailyReviewPolicy`). Recovery with only a redacted receipt and no state file refuses `policy-changed`.
- **Policy precedence is closed and never inferred:** explicit `workflows.kk-news-generate.visual_review_*` config wins, legacy `KK_DAILY_VISUAL_REVIEWER` applies to offline mode only, an API key alone never selects `gemini`, offline human decisions stay the default, `--skip-review` stays independent. Missing setup refuses exit 5 before work naming the setting (never a credential value).
- **`no-direct-fs-io` sync-structural exemption for `packages/kk-core/src/review-policy.ts`:** synchronous public kk-core API consumed by the CLI launch path, same class as `registry.ts`; the exemption is file-scoped, so any future async fs added to that file would bypass the FileSystem seam and should route through it instead.
- Review P4: an explicit reviewer argument to `reviewArtwork`/`refreshReviews` bypasses the changed-pin refusal (latent; no production caller passes it).

### 0575 — Add a privacy-bounded Gemini visual reviewer

- **The adapter executable must use builtins only.** `plugins/kk/scripts/daily-gemini-review.ts` reads the pinned state path from `KK_REVIEW_POLICY_STATE`, derives the approved image root from `dirname(statePath)` (keep the state file inside the run dir; a direct call with an outside state path widens the root), and validates request shape, hashes, dimensions and check sets locally before any outbound work.
- **Outbound body is a fresh allowlist projection, never the local request.** Static instruction + allowlisted JSON (`role`, `order`, `checks`, `count`, capped cleared `headline`/`facts`) + re-encoded PNG pixels (metadata chunks stripped; only `IHDR`/`IDAT`/`IEND` survive) + ordered 256 px deck thumbnails for final cards; no provider `tools` field, single HTTP attempt with sanitized usage (`costUsd: 'unknown'`). Local paths, bindings, URLs, IDs and credentials never leave the host.
- **Fail-closed pending semantics:** unapproved roots, stale/altered request, image or deck bytes, missing consent, malformed rows, missing/extra/duplicate checks, invalid normalized regions and contradictory outcomes stay `pending`; explicit failures stay `rejected` and preserve the single correction allowance. Bound image and deck hashes/dimensions are rechecked after the call.
- **Loopback capture fixtures prove privacy, not just shape.** Test helpers with sentinel secrets/URLs/private text, a PNG metadata sentinel, an external loopback server for the synchronous `reviewArtwork` spawn and an in-process loopback for `reviewWithGemini` branches assert zero leakage in outbound bodies and local receipts; offline/default/consent paths assert zero remote calls.

### 0576 — Bound cloud attempts and reuse verified decisions

- **Reserve cost and attempt in one short `BEGIN IMMEDIATE` transaction before network I/O.** `plugins/kk/scripts/daily-review-ledger.ts` owns the edition-scoped `review-ledger.sqlite` (independent of attempt ID): claims coalesce unexpired active leases (`busy`), stale active leases expire as ambiguous reserved charges, settled decisions are reused, stopped/exhausted keys are blocked, and the global edition ceiling is enforced. `knownUsageCostUsd` returns null for incomplete/unknown usage so the reservation stays committed; the ledger stores hashes/reasons/redacted usage/verdicts, never credentials or request payloads.
- **Retry policy is narrow and persisted:** only timeout/429/5xx retry, at most three total attempts per request across process restarts, honoring `Retry-After`/bounded jitter inside the caller deadline; auth failures, invalid output, lost responses and budget exhaustion stop without retry and keep unknown charges explicit and reserved. In-process coalescing plus ledger lease polling share concurrent identical calls.
- **Decision identity is separate from render identity.** `reviewDecisionKey` binds role, image sha/crop, ordered deck (final cards only; raw layers delete `context.deck`), sorted bindings, checks, prompt/context, model, policy revision and adapter revision; `daily-visual-review` signs it into the request digest/receipt and recomputes it in `inspectArtwork`, and a missing receipt can be restored from the verified ledger decision with zero calls. `daily-artwork-cache.ts` drops `daily-visual-review.ts` and the review version/reviewer env from render identity so a reviewer policy change never re-renders or re-composes artwork (`daily-artwork-resume.test.ts` expected render count updated).
- **Isolated stage-runner fixtures must copy every sibling script a stage imports.** `apps/cli/tests/kk-workflow-stages.test.ts` copies `plugins/kk/scripts/*` into two temp runner fixtures; adding `daily-review-ledger.ts` (0576, imported by `daily-visual-review.ts`) and `artwork-status.ts` (0579, imported by `daily-stages.ts` at module load) to BOTH lists was required or both fixture tests fail.
- **`test-changed` does not map `plugins/kk` (not a Bun workspace).** Plugin script suites run in review/local re-runs and are owed to the integrated full gate; cite the local pass/fail counts in the review evidence rather than claiming the light gate covered them.

### 0577 — Serialize local voice and image generation on each host

- **One owner-only per-user host lease in `kk-core`, independent of cwd/TMPDIR/worktree.** `packages/kk-core/src/local-generation-lease.ts` (`withLocalGenerationLease`, `inspectLocalGenerationLease`) stores a 0600 record under the OS cache root (`~/Library/Caches/kk/local-generation.lease` on macOS, `$XDG_CACHE_HOME` or `~/.cache/kk` elsewhere); `KK_LOCAL_GENERATION_LEASE_PATH` is honored only in `NODE_ENV=test`. Owner identity is boot id + process start identity + attached heavy child group, so PID/PGID reuse cannot be mistaken for a live owner; a frozen heartbeat never steals a live lease and an expired wait fails closed.
- **Reclaim only proven-dead ownership, never by stale PID.** Dead-owner reclamation is serialized by an atomic hard-link claim record and re-verifies the recorded group is gone before atomic replacement; unreadable/unknown ownership or a live attached group fails closed with structured reasons (`local-generation-contention`, `local-generation-timeout`, `local-generation-unknown-ownership`, `local-generation-group-active`) that 0578 classifies.
- **Caller boundaries:** H3 acquires after prerequisite checks and before spawning its guarded wrapper, attaches the wrapper group and settles only after exit (mapping contention onto the existing `H3_LOCAL_QUEUE_MS` timeout message); VoxCPM lazily acquires before worker creation, reuses the grant across resident requests, shares one termination/close promise across signal cancellation/failure/`close()`, and releases after the group is reaped; neither holds a grant over a remote wait. `voxcpm-tts` promotes `@gobing-ai/kk-core` to a runtime dependency.
- **Fast fixtures touching H3/VoxCPM must pin a disposable lease override.** Without `KK_LOCAL_GENERATION_LEASE_PATH` under `NODE_ENV=test`, parallel suites contend on the real host lease; `h3-local.test.ts`, `voxcpm-client.test.ts` and `voxcpm-tts.test.ts` fixtures pin it, and the real child-process race suite is routed to the heavy tier in `scripts/test-suites.ts`.
- **`no-direct-fs-io` exemption for `local-generation-lease.ts` covers primitives the FileSystem seam cannot express** (owner-only 0600 O_EXCL publish, hard-link claim, atomic rewrite, 0700 directory); keep that filesystem surface in the one file. Review P3 advisories left open: stale-claim unlink should match the claim token; a failed platform boot probe should fail closed rather than synthesize a boot id from uptime.

### 0578 — Reconcile interrupted news launches before publication

- **Classify first, then reclaim only `abandoned`.** `apps/cli/src/news-recovery.ts` (`classifyNewsRecovery`) runs under the edition lock before any reclamation and re-reads receipt, store lock/reservations, host lease, Spur attempt, pinned review policy, retained artifact hashes, frozen bundle, settlement and handoff claim, returning `live|uncertain|abandoned|resumable|settled|terminal|none`. Live or uncertain ownership stops with exit 6 without touching the existing receipt; preflight still runs after classification so dirty-tree, install-drift, safety and duration refusals are preserved, and safety/duration refusal artifacts make a run non-resumable.
- **A claimed handoff without terminal delivery evidence answers `unknown`, never `not-sent`.** `4-publish/handoff.<window>.json` is persisted atomically before a publish send; ambiguous readback blocks, a marked/settled window writes a terminal receipt without relaunching, and a frozen generate bundle short-circuits to a terminal `done` receipt instead of spawning a second run. Paused/interrupted attempts resume with `spur workflow continue --yes <linked run>` under `parentRunId`.
- **Spur stays behind its CLI.** No direct Spur DB edits or table access; retained evidence is relative path plus sha256 only.
- **Readback/settlement must ignore rehearsal receipts.** Review P3: `localPublishReadback` and `deliveryConfirmed` counted `dummy: true` receipts as delivered while publish-matrix settlement treats dummy rows as unresolved; a rehearsal receipt must not satisfy delivery readback or skip a real handoff.
- Isolated-process crash proofs use `apps/cli/tests/launch-sandbox.ts` (stub `spur` crash points/trace/continue/settlement fixtures, per-sandbox lease path, `runCliProcess`).

### 0579 — Expose partial podcast artwork delivery in CLI and Board

- **Freeze expected artwork intent before variant filtering, separate from delivery.** `plugins/kk/scripts/artwork-status.ts` snapshots enabled cover/social/ordered-card intent (zero requested cards valid; per-asset acceptance, sha256, withheld reason, reviewer revision and original episode identity) into `30-variants/artwork.json`; `apps/cli/src/artwork-status.ts` owns the atomic, versioned `4-publish/artwork-status.json` record (`partial|verifying|complete|exhausted`, `attempt`/`maxAttempts` 3, `dueAt` 15 min, `nextAction`, age). Frozen bundle v1 bytes stay untouched; a legacy missing record reads `unknown` with `source: missing` and never enqueues; only accepted assets ship; safety-cleared audio may publish `partial` while unsafe audio still blocks freeze/planning.
- **One projection, many readers.** The same bounded `artwork` view (no asset paths or credentials) is exposed by `kk news report` (stdout `artwork` + `## Artwork` only when a record exists, cached report refreshed on later completion), `kk news digest`, Board results/day/desk endpoints and Publish Center + daily console via kit-free helpers in `apps/board/src/desk/publish-drawer-view.ts`; the DTO `ArtworkStatusEvidence` lives in `apps/board/src/contracts.ts` and is mirrored on the desk client.
- Review P3: a reviewed-and-accepted group later withheld by variant filtering reuses the reviewer's `accepted` reason instead of naming `filtered-out`. Review P4: re-freezing an edition rebuilds the record at `attempt: 0`, discarding prior attempt/due state.

### 0580 — Repair only the bound podcast episode after late review

- **Never infer success from `patch-cards`.** Generic `patch-cards` skips an existing `kk-cards` region and tolerates failed uploads; bound-episode repair (`podcast-pub` operation `reconcile-artwork`, `src/reconcile-artwork.ts`) explicitly replaces/removes incomplete or duplicate owned `kk-cards` regions while preserving surrounding HTML, writes only changed owned keys (`image`, `_microfeed.seo.social_image`, `content_html`), requires every approved upload (hash-keyed memo) before any public mutation, takes a fresh read + canonical digest compare immediately before PUT (no server ETag assumption; the per-item store lease is the exclusive-writer guarantee), reconciles an uncertain/lost response by readback before any retry, stops on identity/revision/concurrency conflict, and never creates an episode or fans out.
- **The due step is Spur-scheduled over an explicit queue only.** `kk news reconcile-artwork --queue <file>` runs under `plugins/kk/workflows/kk-artwork-reconcile.yaml` (one shell node; Spur job `kk-artwork-reconcile` every minute passing `.works/kk-news-generate/artwork-repairs.json`; missing queue is a no-op, never a historical scan). Each due record is revalidated against the 0579 record (`partial`, due), edition/parent binding, frozen bundle digest, review revision (new revision requires the matching `review-policy-approval.json` marker), safety `pass` with matching episode variant digest and approved asset hashes, then claimed by item + revision under a store per-item lease (`artwork-repair:<itemId>`). Retries reschedule after 1/5/15 minutes (initial + 3 attempts) then `exhausted`/`operator-action`; success updates the 0579 record (`verifying`) and persists `4-publish/artwork-repair.json` (expected hosted assets, write confirmation, readback) for 0581.
- Review P3: the plugin validates only self-asserted claim fields, so a direct `reconcile-artwork` invocation with a matching claim bypasses the store lease; a due-step lease token verified at the operation boundary is the follow-up. Review P4: dedupe keys on item+revision so two enrollments for one item with different revisions run sequentially; a zero-card merge leaves an existing stale `kk-cards` region; a legacy `reviewerRevision: null` can accept a revision without an approval marker.

### 0581 — Verify podcast artwork on the public episode page

- **Public verification is a bounded observation, never a write or poll.** `plugins/publishings/podcast-pub/src/public-artwork.ts` (`verifyPodcastArtwork`) performs credential-free (`credentials: 'omit'`; URL credentials and non-HTTP schemes refused), cache-aware (`Cache-Control`/`Pragma: no-cache`) GETs bounded to 3 redirects, 5 s timeout, 2 MiB page and 5 MiB image, with approved public origins enforced on every manual redirect hop. It checks canonical link/`og:url`/GUID-item identity, the episode cover, exactly one matching `og:image`, exactly one ordered `kk-cards` region (none for zero cards), decodes PNG/JPEG and compares sha256 with 0580's expected hosted hashes, and rejects default covers, placeholders, HTML masquerading as images, missing/duplicate/wrong-order cards and unreachable bytes. Unknown transformations (`sha256: null`) and wrong/stale bytes stay `partial`.
- **Keep the `no-direct-fetch` boundary by reusing the plugin's sanctioned transport module.** `boundedPublicGet` lives in `plugins/publishings/podcast-pub/src/microfeed-client.ts`, so `public-artwork.ts` carries no direct `fetch(`; extend the existing HTTP boundary instead of adding another rule exemption. Reuse 0580's exported read-only `extractOwnedCardRegions` so verification and repair share exact owned-region span rules.
- **Initial publication and delayed repair share the verifier without repeating writes.** `verifyPublicArtwork: true` is injected by `publish-matrix` for a podcast target when the frozen `4-publish/artwork-status.json` exists and sent by the `kk news reconcile-artwork` due step; one call yields one structured observation persisted as `verification` + bounded `verificationHistory` (max 16) in `artwork-repair.json`. A partial observation keeps `verifying`/`verify-artwork` with a bounded `dueAt` (1/5/15 min then `exhausted`); a complete one marks `complete`/`none`, and the next due pass sees the item already reconciled and performs zero PUTs/uploads.
- Review P3: a malformed 3xx `Location` throws out of `boundedPublicGet` instead of returning `redirect-invalid`; an accepted reconcile result without parseable `metadata.verification` leaves `verifying` with `dueAt: null`, which the due runner skips forever (must schedule a bounded retry or fail explicitly).

### 0582 — Exercise integrated daily recovery through real entry points

- **The heavy drill is the proof, and the real freeze/repair seam was its first catch.** `scripts/tests/daily-review-recovery.heavy.test.ts` runs isolated mkdtemp HOME/TMPDIR/works/store/scheduler, allowlisted child env with fake sentinel credentials only, worktree-built CLI/Board bundles as real `kk` and `spur` processes, an authenticated loopback microfeed publisher (bearer auth, idempotency-keyed create, presigned uploads, stale/fresh public pages, lost-PUT 502, concurrent-edit hook, request/put counters), a recording loopback Gemini endpoint, instrumented H3/VoxCPM children, and installed Board + episode-DOM Chromium with `--host-resolver-rules` + `context.route` outbound denial; its evidence writer redacts sentinels and maps R1–R11 to tasks 0574–0582.
- **`stampContentType` rewrote the frozen bundle after 0579 bound `bundleDigest`, breaking 0580 preflight.** Fix: after writing the `contentType`-stamped frozen bundle, rebind an existing `4-publish/artwork-status.json` `bundleDigest` to the new bytes (leave a corrupt status untouched for preflight), with a fast unit test in `content-generate-inproc.test.ts`. Any post-freeze bundle rewrite must rebind dependent artifact digests; only an integrated drill over real entry points surfaced this cross-task seam.
- **Retained drill evidence naming:** copies live as direct children of `.spur/run/` with the `<wbs>-` prefix (`.spur/run/0582-drill-report.{md,json}`, `0582-drill-matrix.json`, `0582-drill-events.ndjson`, `0582-drill-*.png`; scratch stays `.works/test-artifacts/0582-daily-review-recovery/`, override `KK_RECOVERY_DRILL_EVIDENCE_DIR`). `persist-out` only carries direct `.spur/run/` children named `<wbs>-…`/`<runId>-…`; a nested `.spur/run/<runId>/…` artifact is counted owned but never copied, and a non-prefixed filename is not classified as this batch's durable evidence.
- Review P3: the loopback-only assertion (`!request.path.startsWith('/')`) is tautological and `loopbackOnly: true`/`nonLoopback: 0`/duplicate counters were report literals — derive them from the measured counters and record origin/host. Outbound denial covers only the browser; CLI/Spur children are contained environmentally (fake sentinel keys, isolated HOME, 127.0.0.1 endpoints) with no active network sandbox. Review P4: the frozen-bundle R7 case accepted `handoff` or `rerun` rather than asserting `handoff`.

### 0583 — Document and gate the cloud review pilot and rollback

- **A synthetic rehearsal proves the gate mechanics, not real accuracy or cost.** `decideReviewPilot` is a pure test-local GO/HOLD gate in the heavy drill with no new runtime API, automatic rollout or scheduler surface; paid calls, the hard ceiling and activation remain separate operator approvals.
- **Pilot gate shape:** same cleared labeled set under `offline` and opt-in `gemini`, zero critical false accepts with every labeled defect explicitly rejected, cloud ≥ offline known-good acceptance, ledger reference-day cost ≤ USD 0.05 across the 17-review workload (5 cover views + 12 card checks, counting settled charges plus reserved bounds for retries and unknowns), no overlapping local VoxCPM/H3 lease intervals, host pressure ≤ 1 / swap growth ≤ 256 MiB / peak RSS ≤ 1 GiB, completion inside the configured workflow deadline (13,500 s), versions/latency/swap/peak recorded, separate approvals and rollback; any missing measurement or failed target yields HOLD, inclusive boundaries return GO.
- **Rollback is explicit and lossless:** switch `visual_review_mode` to `offline` (or leave reviews pending) under host admission; a changed pinned revision refuses exit 5 until `review-policy-approval.json` names the offline revision; `4-publish/artwork-status.json`, `artwork-repair.json`, the enrollment queue, frozen bundle evidence, review receipts/state and `review-ledger.sqlite` plus the 0577 lease policy stay intact with zero remote calls. Retained evidence: `.spur/run/0583-pilot-rehearsal.{md,json}` (`<wbs>-` prefix, direct child of `.spur/run/`).
- Review P3: the host-memory gate only checks `memoryPressureLevel !== null && > 1`, so an unreadable `kern.memorystatus_vm_pressure_level` on macOS yields `null` and GO despite the missing-measurement HOLD rule; evaluation-set equality compares only `goodTotal`, not `defectsTotal`, and never checks offline baseline defect completeness; the rollback rehearsal hashed eight preserved files but not `artwork-repair.json`. Thresholds and the deadline are mirrored test-local constants (drift risk against `launch.ts` `DEFAULT_TIMEOUT_MS`) because the gate is intentionally not an operator-invocable runtime API.

### Batch-level (0574–0583)

- **Test files mirror source module paths (`require-corresponding-test`).** Every workspace source module added this batch has the mirrored test path: `apps/cli/src/{artwork-reconcile,artwork-status,news-recovery}.ts` → `apps/cli/tests/{artwork-reconcile,artwork-status,news-recovery}.test.ts`; `packages/kk-core/src/{local-generation-lease,review-policy}.ts` → `packages/kk-core/tests/{local-generation-lease,review-policy}.test.ts`; `plugins/publishings/podcast-pub/src/public-artwork.ts` → `tests/public-artwork.test.ts`. `plugins/kk/scripts/{daily-gemini-review,daily-review-ledger}.ts` are covered inside the existing `plugins/kk/tests/daily-visual-review.test.ts` (the plugin dir is not a workspace), while `plugins/kk/scripts/artwork-status.ts` got its own mirrored test.
- **Review-cert AC rows use `evidenceType: test|command`, with manifest gate ids plus a local re-run.** This batch's AC rows cite `command` with `gate:test:apps/cli`, `gate:test:apps/board`, `gate:test:plugins/publishings/podcast-pub`, `gate:test:scripts`, `gate:format-lint:changed` and `gate:rules:pre` plus explicit pass/fail/expect counts from the local re-run; because `test-changed` does not map `plugins/kk`, the plugin suites' local re-run is the review-stage proof owed to the integrated full gate.
- **New kk-core exports need TSDoc and a deliberate boundary-rule decision.** Exporting the new policy/lease helpers from `packages/kk-core/src/index.ts` puts them under `every-export-has-tsdoc`; sync fs helpers were added to the file-scoped `no-direct-fs-io` exemption list in `.spur/rules/strict/runtime-boundaries.yaml` (`review-policy.ts` sync public API, `local-generation-lease.ts` exclusive-create/hard-link/mode primitives), each needing a class justification and conformance re-check when the file gains new fs calls.
- **Wrap doc sync (2026-12-29) touched only owning docs.** `docs/00_ADR.md` flipped ADR-074/075 from `Accepted (design)` to implemented with dated implementation notes (version 1.64.0); `docs/03_ARCHITECTURE.md` replaced both `(accepted design — …; not yet built)` L6 sections with shipped module boundaries and invariants plus the tree/module-table rows for `kk-core`, `apps/cli`, `image-gen`, `voxcpm-tts` and `podcast-pub` (version 2.64.0); `docs/04_DESIGN.md` bumped to 2.90.0, added `@gobing-ai/kk-core` export rows, env rows (`GOOGLE_API_KEY`, reviewer scope on `GEMINI_API_KEY`/`GOOGLE_BASE_URL`), `kk-artwork-reconcile` in the shipped-workflow list and scheduler note plus workflow var/default queue path, and `KK_REVIEW_POLICY_STATE` / request-deadline overrides; `docs/design/daily-review-recovery.md` was already synchronized by 0583. No `04_DESIGN.md` §0 satellite row was added for a superseded/delinked satellite, and no task/feature corpus was edited. Out-of-scope residual: `docs/05_FEATURES.md` L6 row still reads `backlog` while the L6 feature is `active` and `docs/01_PRD.md` still says planned; 05/01/02 were outside this work item's named doc set.

### 2026-12-31 — G51 (0591, 0592, 0593)

- **0591:** `test-pre-check` runs with `--fail-on warning`, so `require-corresponding-test` fails the light gate when a test file lives at a flat path (`apps/cli/tests/board-research.test.ts`) instead of the mirrored path (`apps/cli/tests/board/research.test.ts`). Keep the plan-named integration file and add a mirrored unit test file to stay green without rule suppression.
- **0591:** `apps/cli/src/board/research.ts` requires `O_NOFOLLOW`, `lstatSync` symlink-chain checks, `fstatSync` before/after verification, and (0592) exclusive `mkdir` + atomic rename — primitives `@gobing-ai/ts-runtime`'s `FileSystem` seam cannot express — so it carries a file-scoped `no-direct-fs-io` exemption in `.spur/rules/strict/runtime-boundaries.yaml`.
- **0593:** `requestSequence()` from `apps/board/src/shared/refresh.ts` exposes `begin()` (not `next()`) and `isCurrent()`.
- **0593:** In `apps/board/src/shared/board.css`, class selectors (`.kk-research-input`, `.kk-research-search`) avoid Biome `noDescendingSpecificity` warnings against earlier `.kk-board-desk` element selectors.

