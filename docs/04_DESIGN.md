---
name: Design
doc: 04_DESIGN
owns: "SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO"
authority: derived
version: 2.90.0
created_at: 2026-07-22
updated_at: 2026-12-29
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
edit_rules: 99 §6.5
sync: [T3]
---

# Design — surface shapes

> Derived. Concrete shapes — every command, flag, config key, env var, schema, and DTO.
> Edit in the **same commit** as the surface change (constitution T3).

## 0. Design satellites

| Satellite | Area | Status |
| ----------- | ------ | -------- |
| [kk-itc-refactor.md](design/kk-itc-refactor.md) | DAG/child authoring, config/workspaces, publication presets, recovery and SEO handoffs | shipped (G21, ADR-040; tasks 0298–0303) |
| [daily-ai-news-editorial-delivery.md](design/daily-ai-news-editorial-delivery.md) | Episode editorial judgments, title, show notes, cover, publish trigger and native Daily AI Voice Board | shipped in part (L3, ADR-054; tasks 0384–0396 — surfaces below; live channel operations stay outside acceptance) |
| [content-pipeline-consolidation.md](design/content-pipeline-consolidation.md) | `content_types` registry, one bundle/plan schema, one publish core, the `article`/`news` verb set and simplified workflow node maps | shipped (G61, ADR-053; 0360–0369) |
| [kk-smart-seo.md](design/kk-smart-seo.md) | SEO/GEO audit workflow, decision catalogs, stages and one skill | partially shipped (G9, ADR-039; 0281-0284 collection, assessments, typed catalogs and enrichment shipped, 0285 the `kk-smart-seo` workflow + validated narrative + terminal status, 0286 the one `smart-seo` skill + its installed acceptance and documented consumer setup; a live-site audit and feature-level verification remain) |
| [kk-noun-verb-bots.md](design/kk-noun-verb-bots.md) | Strict noun/verb operations + named browser sessions | shipped (A22, ADR-037/038; tasks 0275–0278; surface §1.8/§1.12) |
| [kk-cli-surface.md](design/kk-cli-surface.md) | Operator `kk` binary + two-noun tree | shipped (A2/A21) |
| [kk-desk-board-ui.md](design/kk-desk-board-ui.md) | Media Desk Board module: kit shell, six tabs (G864's five views kept as history), Studio workbench, theme-token stylesheet | shipped in part (G864, ADR-069; tasks 0507–0509 done — feature-level verification pending) |
| [kk-bot-record-codegen.md](design/kk-bot-record-codegen.md) | `kk bot record` / `codegen` / `replay`: transcript schema, ranked-selector normalizer, response-derived receipt, rail-transcript rule | shipped verbs (0382, ADR-038 amdt 2026-11-17); recorder proven in real headless Chromium against a loopback page, live x/threads replay pending operator sessions |
| [kk-plugin-check.md](design/kk-plugin-check.md) | `kk plugin check` / `login` live readiness probe (ADR-032) | shipped verbs + all fifteen channels (E93, 0215+0216; E94 adds `weibo-pub`, 0291 adds `jike-pub`, 0292 adds `csdn-pub`, 0293 adds `cnblogs-pub`, 0294 adds `sspai-pub`, 0295 adds `xiaoyuzhou-pub`, 0296 adds `shipinhao-pub`, 0297 adds `bilibili-pub`, 0328 adds `linkedin-pub`) |
| [fan-in-and-fan-out-specification.md](design/fan-in-and-fan-out-specification.md) | `executor fan-in` merge and concurrent `executor fan-out` | shipped (B6) |
| [ingestion-plugin-specification.md](design/ingestion-plugin-specification.md) | Ingestion kind contract | shipped (C1) |
| [generator-plugin-specification.md](design/generator-plugin-specification.md) | Generator kind contract | shipped (D3) |
| [publish-plugin-specification.md](design/publish-plugin-specification.md) | Publish kind + transports | shipped (E2) |
| [emdash-pub.md](design/emdash-pub.md) | EmDash CMS publish channel | shipped (E5) |
| [multi-root-plugin-discovery.md](design/multi-root-plugin-discovery.md) | Built-in + user plugin discovery merge | shipped (B7, ADR-012) |
| [storm-evidence-cache.md](design/storm-evidence-cache.md) | STORM per-reference cache, markitdown normalization, digest contract | shipped (C5, ADR-013) |
| [ts-libs-logging-foundation.md](design/ts-libs-logging-foundation.md) | Catalog, output, diagnostics, and enforcement shapes | shipped (A3, ADR-014/ADR-015) |
| [itc-generating.md](design/itc-generating.md) | ITC generating skill — method + orchestration, no CLI | shipped (F3) |
| [voice-gen.md](design/voice-gen.md) | Voice generator plugin over local Voicebox REST | shipped (D5) |
| [kk-solo-podcast.md](design/kk-solo-podcast.md) | Solo-podcast product workflow over voice-gen | shipped (F5) |
| [aihot-ingest.md](design/aihot-ingest.md) | Ingestion plugin for aihot.virxact.com AI news | shipped (F6) |
| [dailynews-gen.md](design/dailynews-gen.md) | Generator plugin for daily news VoiceScript Content | shipped (F6) |
| [episode-plan-gen.md](design/episode-plan-gen.md) | Episode plan generator: score, dedup, select, translate flag — single upstream for article/script/show notes | shipped (F61, 2026-09-05) |
| [kk-daily-ai-voice.md](design/kk-daily-ai-voice.md) | Daily AI news voice broadcast workflow | shipped (F6) |
| [podcast-pub.md](design/podcast-pub.md) | microfeed podcast publish channel + instance deploy; Apple enclosure MIME gate and channel compliance checklist | shipped (E6; 0170/0173) |
| [remaining-wt-publish-harvest.md](design/remaining-wt-publish-harvest.md) | Leftover wt publish channels + browser drivers on the harness | shipped (E7) |
| [browser-publish-channels.md](design/browser-publish-channels.md) | InfoQ/Juejin/Substack/X-article script flows on ts-browser-automation + `publish-harness/browser` command library; per-channel transport verdict | shipped (E91, ADR-027; 0183–0188) |
| [weibo-threads-publish-channels.md](design/weibo-threads-publish-channels.md) | Weibo (script browser: post + 头条文章 draft) and Threads (official text API) publish channels on the x-pub split | implemented (E94); Threads API live-verified offline-only, Weibo post selectors pinned live 2026-10-12 and the 头条文章 half is entitlement-gated — live post/article evidence still open (0246, `docs/design/weibo-ui-discovery.md`) |
| [kk-daily-ai-voice-gap-analysis.md](design/kk-daily-ai-voice-gap-analysis.md) | Gap analysis vs ideal end-to-end daily pipeline | research (F61) |
| [ingestion-source-adapters.md](design/ingestion-source-adapters.md) | last30days + Horizon ingestion adapter briefs (Doc[] mapping) | research (F61) |
| [core-facts-template.md](design/core-facts-template.md) | Core-facts markdown template & blend contract prototype | prototype (F61) |
| [article-publish-fanout-brief.md](design/article-publish-fanout-brief.md) | Article generator home, podcast show notes, and fan-out shape brief | research (F61) |
| [omni-voice-gen.md](design/omni-voice-gen.md) | OmniVoice-backed (PyPI) Python voice generator plugin, drop-in for voice-gen | shipped (F611) |
| [kk-itc-end-to-end.md](design/kk-itc-end-to-end.md) | kk-itc idea → research → judge-gated draft → per-platform drafts (HITL + auto) | shipped (F41) |
| [gemini-tts.md](design/gemini-tts.md) | Gemini 3.8 TTS voice generator: hosted backend adapter over voice-gen, drop-in via `vdriver: gemini` | shipped (F612) |
| [xhs-image-cards.md](design/xhs-image-cards.md) | XHS card skill, image-gen presets, ordered Content images, browser draft/public Result | shipped (E8, ADR-024; 0167 xhs-pub script transport, 0168 xhs-images skill + presets) |
| [segmented-episode-speech.md](design/segmented-episode-speech.md) | Voice2 section synthesis, per-section cache, join, then the existing intro sting (ADR-034) | implemented (G13) |
| [voxcpm-daily-voice-driver.md](design/voxcpm-daily-voice-driver.md) | Standalone VoxCPM voice generator: private uv Python worker behind voice-gen (ADR-036) | implemented (G14) |
| [vibe-voice-driver.md](design/vibe-voice-driver.md) | Standalone VibeVoice voice generator (`vibe-voice-tts`) and `vdriver=vibe-voice` / `--engine vibe-voice` wiring (ADR-055) | implemented (G16) |
| [kk-wiki.md](design/kk-wiki.md) | `kk wiki` verb surface, vault frontmatter, config keys and Quartz publish projection | implemented I1 (ADR-048; twelve verbs in §1) |
| [kk-wiki-workspace.md](design/kk-wiki-workspace.md) | Wiki provenance, OKF adapters, recoverable digestion and Board reader/inbox | shipped (I2, ADR-063; 0470–0479); Board reader UI removed 2026-12-20 (`5d8328ad4`), API routes remain |
| [kk-wiki-graph-exploration.md](design/kk-wiki-graph-exploration.md) | Bounded graph API/reader exploration and offline retrieval comparison | implemented I3 explorer (0480: `GET /api/wiki/vaults/<id>/graph`, reader neighborhood panel since removed with the Board reader UI, `5d8328ad4`); retrieval comparison still planned |
| [kk-wiki-file-media-intake.md](design/kk-wiki-file-media-intake.md) | Binary capture, capability checks, local OCR/audio, upload authorization and source locators | implemented I4 (ADR-064; 0482–0485: `kk wiki capture --type file`, `kk stage run wiki-normalize|wiki-normalize-probe`, `POST /api/wiki/vaults/<id>/inbox/files`, `GET .../inbox/capabilities`, `GET .../captures/<cid>/original`; bounded recognition stages reuse bundled CLI runtime as documented in ADR-064) |
| [kk-wiki-attested-computation.md](design/kk-wiki-attested-computation.md) | Admitted count/sum profile, receipt/verdict protocol and computed-value reader/actions | implemented I5 (ADR-065; 0486–0488: `kk wiki computation plan|admit|revoke|run|attest|status`, `GET /api/wiki/vaults/<id>/computations/runs`, `GET .../computation-runs/<runId>`, `POST .../computations/actions/preview|confirm`, Board reader computation panel since removed with the reader UI, `5d8328ad4`) |
| [kk-wiki-okf-default.md](design/kk-wiki-okf-default.md) | Single OKF-compatible native wiki format, default writers, single-format hot paths and `kk wiki migrate-okf` | shipped (I6, ADR-067; 0489–0491: canonical schema, Markdown-link writers, dry-run-first migration + benchmark artifact) |
| [workflow-board-modules.md](design/workflow-board-modules.md) | Native Collect / Daily AI Voice / IT Content Board modules; recorded run settings with Settings → Workflows reuse; local reader and run capture surface | shipped (G8; 0252–0255); IT Content module retired (`7c4b91c67`), Daily AI Voice module removed (`5d8328ad4`) |
| [collect-store-views.md](design/collect-store-views.md) | Collect module read-only store views: cadence overview, run funnel, label quality, items browser and downstream yield over `.works/kk.db` | implemented (G81; feature still active) |
| [daily-voice-ops-console.md](design/daily-voice-ops-console.md) | Day-centric Daily AI Voice ops console: `projectDay()` digest, `/api/days*` routes, `kk news digest`, Today/Generation/Publishing/History tabs, guarded `POST /api/actions/<kind>` action plane, committed browser E2E; `kk news edit` artifact editor (G84); `kk news digest --push` webhook (G85) | shipped (G83–G85; 0439–0446); Board module removed 2026-12-20 (`5d8328ad4`), CLI and API remain |
| [kk-desk-interim-consoles.md](design/kk-desk-interim-consoles.md) | Media Desk interim `Daily AI News` / `IT Content` tabs over run folders: `/api/articles*` projector, article-family action kinds, `kk article edit`, Media Desk extension recipe | shipped (G88) |
| [daily-news-podcast-cover.md](design/daily-news-podcast-cover.md) | Quasi-news podcast cover rendering via layered generation and deterministic typography compositing (ADR-046) | done (L2; tasks 0347–0349, 2026-11-10) |
| [daily-news-visual-skills.md](design/daily-news-visual-skills.md) | Daily AI news cover, card and optional inline illustration authoring (ADR-057) | shipped (L4; 0424–0427, packaged replay verifies installed skill discovery) |
| [music-gen.md](design/music-gen.md) | Music brief → prompt text → `POST /api/lyria/generate`: brief schema and render order, request mapping with no instance defaults, preset precedence over portable data, non-idempotent paid-call policy, digest input, artifact record | shipped (D8; 0397 contract, 0398 plugin, 0399 presets, 0400 spend guard, 0401 `kk music`, 0402 authoring + judge, 0403 `kk-music` workflow, 0405 checks/delivery; 0404 dogfooded one accepted track 2026-11-20) |
| [media-provider-registries.md](design/media-provider-registries.md) | Voice engine registry, image routes and video provider table | shipped (B9; 0584–0586) |
| [generation-jobs-over-mcp.md](design/generation-jobs-over-mcp.md) | Voice, image and video generation jobs over MCP: slot, spending cap and tool limits | shipped (B81, ADR-076; 0587–0590) |
| [short-form-video-promotion.md](design/short-form-video-promotion.md) | Unified 9:16 vertical video generator (`video-gen`, Remotion + optional `google-colab-cli` GPU providers for Wan2.1 I2V / MuseTalk / EchoMimicV2) and three-channel publishing (`shipinhao-pub`, `xhs-pub` video profile, `youtube-pub`) (ADR-060) | implemented (D9; feature still active, children D92/D93 open) |

## 1. CLI commands

Package: `@gobing-ai/knowledge-kit` · Binary: `kk` (alias `knowledge-kit`) · Path: `apps/cli`.

```text
kk --help
kk --version
kk executor run <plugin> --in <path> --out <path> [--plugins-root <dir>] [--plugins-path <dir> …]
kk executor fan-in --in <f1> [--in <f2> …] --out <merged.json> [--plugins-root <dir> | --plugins-path <dir> …]
kk executor fan-out --content <content.json> --target <p1> [--target <p2> …]
                   --out <result.json> [--retry-from <prior-result.json>]
                   [--jobs <n>] [--serial] [--serial-target <plugin> …] [--target-timeout <ms>]
                   [--plugins-root <dir>] [--plugins-path <dir> …]
kk plugin status [--kind <kind>] [--json] [--plugins-root <dir>] [--plugins-path <dir> …]
kk plugin check [<name>…] [--kind <kind>] [--json] [--headed] [--timeout <ms>]
                 [--plugins-root <dir>] [--plugins-path <dir> …]
kk plugin login <name> [--plugins-root <dir>] [--plugins-path <dir> …]
kk article <verb> …                    # new|status|generate|publish|publish-plan|publish-check|publish-send|publish-settle|publish-report (§1.14)
kk news    <verb> …                    # same verbs; --type fixed to news, --run-date <YYYYMMDD> instead of --slug
kk news reconcile-artwork --queue <explicit-enrollments.json> [--db <path>] [--now <iso>]  # 0580 due step
kk stage run <stage> [args…]
kk lock acquire --name <lock> --run <id> [--ttl <ms>] [--db <path>]
kk lock release --name <lock> --run <id> [--db <path>]
kk job submit <kind> --in <request.json> --out <content.json> --works-dir <abs> [--key <key>] [--engine <name>] [--route <route>]   # spur.job/v1, §1.16
kk job status <kind> <jobId> --works-dir <abs>
kk job cancel <kind> <jobId> --works-dir <abs>
kk bot list
kk bot login <url> --save <bot>
kk bot logout <bot>
kk bot open <bot> [--login]
kk bot exec <bot> <url> [-X <method>] [-H <header>…] [-d <data>] [-o <file>] [-i] [-L] [-f] [-m <seconds>]
kk wiki ingest <source|-> [--type <url|pdf|html|rss>] [--out <dir>] [--json]
kk wiki publish --target <dir> [--json]
kk wiki sync <remote> [--dry-run] [--json]
kk wiki query <prompt> [--limit <n>] [--json]
kk wiki context <topic> [--depth <n>] [--json]
kk wiki merge <source> <target> [--json]
kk wiki compile [--dry-run] [--json]
kk wiki gc [--yes] [--json]
kk wiki summarize <page> --from <-|file> [--json]
kk wiki synthesize <topic|page> --from <-|file> [--type <pageType>] [--section <heading>] [--source <id>]… [--tag <tag>]… [--skip-tags] [--json]
kk wiki tag [<page>] [--pending] [--vocabulary] [--from <file>] [--tag <tag>]… [--apply] [--json]
kk wiki link [--fix] [--json]
kk wiki lint [--strict-tags] [--json]
kk wiki recover <operationId> [--json]
kk wiki import-okf <bundle> [--apply] [--json]
kk wiki export-okf --target <dir> [--json]
kk wiki migrate-okf [--vault <dir>] [--apply] [--include-user-edited] [--json]
kk wiki capture <source|-> --type <url|text|file> [--json]
kk stage run wiki-normalize <vault> <inputId>
kk wiki inputs [--json]
kk wiki input <id> [--json]
kk wiki proposal-validate <file> [--json]
kk wiki proposal-apply <id> [--reject] [--json]
kk wiki computation plan <page> --params <file> [--json]
kk wiki computation admit <page> --expected-definition <sha> [--json]
kk wiki computation run <page> --params <file> --expected-plan <sha> [--json]
kk wiki computation revoke <page> | attest <run-id> | status <run-id> [--json]
kk music render --in <brief.yaml> [--out <prompt.txt>] [--root <dir>] [--json]
kk music presets [--root <dir>] [--json]
kk music gen --in <brief.yaml> --out <content.json> [--yes] [--estimate-only]
              [--takes <n>] [--stem <slug>] [--force] [--reason <text>] [--json]
kk music library [--json]
kk music analyze <instanceId> [--yes] [--json]
kk music check <take> [--brief <brief.yaml>] [--analysis <path>] [--style <text>]
              [--duration-target <m:ss>] [--sections <n>] [--json]
kk music master <take> [--profile <name>] [--json]
kk store migrate [--db <path>]
kk store ingest --run <id> --in <Doc[].json> --new-ids <path> [--db <path>]
kk store backfill-facts [--db <path>]
kk store label --run <id> --new-ids <path> [--maker <name>] [--mode heuristic|decision] [--db <path>]
kk store label --replay <topic:t|run:id|since:24h> --maker <name> [--decisions <ids>] [--window 24h] [--db <path>]
kk store extract --topic <t> [--window 24h] [--limit <n>] [--include-selected]
                 --out <Doc[].json> [--db <path>]
kk store stats [--days <n>] [--json] [--db <path>]
kk store pool-count <file> --min <n>
kk store select --topic <t> --workflow <w> --run <id> --in <Doc[].json|metadata.docs> [--restore] [--db <path>]
                 # --restore: put this run's dropped rows for the input ids back to selected
kk store mark-published --topic <t> --run <id> [--in <Doc[].json|metadata.docs>] [--db <path>]
kk store release --run <id> [--topic <t>] [--db <path>]
kk schedule render <schedule> --platform launchd|cron|grok-bot [--repo <dir>] [--bot <name>] [--tz <iana>] [--cron <expr>]
kk ledger append --workflow <name> --run <run-id> [--works-dir <dir>] [--work-dir <dir>]
kk ledger sync --workflow <name> [--works-dir <dir>] [--work-dir <dir>]
kk ledger cutover-check --candidate <name> --baseline <name> --runs <n> [--works-dir <dir>]
kk board capture --workflow <name> --run <id> --work-dir <dir> --stamp <stamp>
                 [--definition-digest <sha256:digest>] [--setting <key=value> …]
```

| Command | Description | Status |
| --------- | ------------- | -------- |
| `executor run <plugin>` | Invoke a plugin with input/output files and contract validation | shipped (A21) |
| `executor fan-in` | Merge N `Doc[]` files into one (§1.5) | shipped (A21) |
| `executor fan-out` | Dispatch one `Content` to N publish targets concurrently, bounded by `--jobs`; `--serial-target` names are held out and run alone afterwards (§1.6) | shipped (A21) |
| `plugin status` | List discovered plugins grouped by kind with per-plugin health (`--kind` filter, `--json` report) | shipped (A21) |
| `plugin check` | Run each plugin's live readiness probe (`check` field, ADR-032; verdicts `verified`/`refused`/`error`/`unsupported`; §`plugin check`) | shipped (E93, 0215+0216) |
| `plugin login <name>` | Run the probe in `login` mode with inherited stdio; propagates the probe exit code | shipped (E93, 0215+0216) |
| `article <verb>` | Content-type operator entry points and workflow steps: `new`, `status`, `generate`, `publish`, `publish-plan`, `publish-check`, `publish-send`, `publish-settle`, `publish-report`; `--type` resolves `content_types` (§1.14) | shipped (0363–0364 plain+step verbs, 0365 launch verbs, G61) |
| `news <verb>` | `article` with `--type` fixed to `news` and `--run-date <YYYYMMDD>` instead of `--slug`; same shipped verbs (§1.14) | shipped (0363–0364 plain+step verbs, 0365 launch verbs, G61) |
| `store migrate` | Apply pending `@gobing-ai/kk-store` migrations; prints `{db, applied}` (§1.9) | shipped (task 0206) |
| `stage run <stage> [args…]` | Run one stage of the shared workflow stage runner with positional pass-through; the legacy `kk stage <stage>` spelling is normalized into this verb in `main()` before Commander parses (A22 R1/R2) | shipped (task 0275) |
| `lock acquire\|release` | Single-flight lock over the store for the scheduled collector; prints `{acquired}` / `{skipped, holder}` / `{released}` (§1.9). Canonical spelling; `kk store lock …` remains a hidden compatibility route on the same engines | shipped (task 0208; lifted from `store lock` by 0275) |
| `bot list\|login\|logout\|open\|refresh\|exec\|plan\|record\|codegen\|replay` | Named local browser sessions over the fixed default profile root: tab-separated inventory (with login/expiry/identity facts recorded at login), operator-confirmed login/save through a staged transaction, idempotent containment-checked logout behind the shared lease, headed reopen with optional re-login, in-place session refresh behind the channel's own rate guard, one authenticated request through the cached cookie session with a curl option subset, declarative headless collection execution via plan, a headed operator-session transcript recorder, a rail skeleton generator whose receipt comes from the recorded submit response, and a headed replay that stops before the submit step (§1.12) | shipped (task 0276; login-time session facts 0305; `exec` 0306; `plan` 0346/ADR-038 amdt; `record`/`codegen`/`replay` 0382/ADR-038 amdt 2026-11-17; `refresh` + open-session persistence 0465) |
| `job submit\|status\|cancel <kind>` | The `spur.job/v1` external-job contract a downstream project exposes to Spur's `job.await` action: one JSON object per call, durable submitter election on `SPUR_JOB_KEY`, a detached supervisor, and cancel that reaps the child tree and stops owned provider sessions (§1.16) | shipped (0464, ADR-066) |
| `store ingest` | Upsert one run's collected `Doc[]` into `items` + `collect_runs` (with per-plugin `source_counts` from `metadata.sources[].file`), write `--new-ids`; prints `{inserted, updated, unchanged}` (§1.9) | shipped (task 0208) |
| `store backfill-facts` | Recompute the typed item facts and the causal `story_id` clustering for every item (idempotent); prints `{updated}` (§1.9) | shipped (task 0227) |
| `store label` | Label the ids `ingest` filed — one raw observation per (decision, maker) through the kk decision catalog (the `LABEL_DECISIONS` table: the heuristic's five + the three judgment decisions the heuristic cannot signal), heuristic-first for those five and in-process through `@gobing-ai/ts-ai-decision`; the four graded dimensions are consulted only in `--mode decision`; a china-politics keyword hit writes a maker `keyword` floor and the model is still consulted; `--replay` re-labels a historical pool under a `replay-<epoch>` run id. Prints `{verdict, confidence, labeled, model, fallback, consults, consultMs, refused}`, or `{replayed, labeled, consults, consultMs, refused, run}` (§1.9) | shipped (task 0209; raw observations + replay 0226; judgment decisions + china-politics gate 0229; score positions + refusals 0240; in-process hub + graded-dimension pruning 0317) |
| `store extract` | Compile a topic profile into one store query and write the pool as `Doc[]` (labels inlined), excluding the topic's already-selected stories and gating on the profile's `where` keys (the shipped ai-news profile's `kk-item-china-politics: { lte: 1 }` excludes an unjudged item, fail-closed); prints `{count}` (§1.9) | shipped (task 0210; topic-scoped exclusion 0228; china-politics gate 0229) |
| `store pool-count <file> --min <n>` | Guard predicate over a pool artifact (`Doc[]` or an object carrying `metadata.docs`): exit 0 when it holds at least `--min` items, else nonzero; prints `{count, min}` | shipped |
| `store select` | Record a run's planned set as `selected` stories for one topic (idempotent); prints `{selected}` (§1.9) | shipped (task 0228) |
| `store mark-published` | Promote a run's `selected` rows to `published`; prints `{published}` (§1.9) | shipped (task 0228) |
| `store release` | Drop a run's `selected` rows so its items re-enter the pool; prints `{released}` (§1.9) | shipped (task 0228) |
| `schedule render` | Print the launchd plist / crontab line / Grok Bot routine definition for a shipped workflow (§1.11); installing or creating it is an operator action | shipped (task 0208; grok-bot platform 0343) |
| `ledger append` | Append one workflow run section to `<works-dir>/<name>/ledger.md` from `spur workflow trace`; prints `{workflow, ledger, appended}` (§1.10) | shipped (task 0207) |
| `ledger cutover-check --candidate <name> --baseline <name> --runs <n> [--works-dir <dir>]` | Read-only cutover readiness probe: the newest `--runs` candidate runs are all done and each matches the same-day baseline target set; prints `{ready, streak, required, reasons}`, exit 0 always (`ready` is the signal) | shipped (task 0212) |
| `ledger sync` | Append every finished run of the workflow missing from its ledger, oldest first (same printed shape) (§1.10) | shipped (task 0207) |

> **Surface status.** Rows marked *shipped* are live in `apps/cli` (transcribed from the code
> registrations). The first-layer nouns are `executor` and `plugin` (ADR-011, feature **A21**),
> extended by `stage` (§1.8, ADR-011 amendment 2026-09-18) and `store` (§1.9, task 0206) and
> `ledger` (§1.10, task 0207) and `schedule` (§1.11, task 0208) and `lock` (ADR-037, task 0275), and
> by the content nouns `article` / `news` (§1.14, ADR-053, shipped 0363–0365); the
> engines shipped with **A2** / **B6** keep their flags and exit codes, only the
> canonical paths changed. Hidden one-release aliases `invoke` / `fanin` / `fanout` / `plugins *`
> still reach the same engines but are not listed in `kk --help`; the same holds for the legacy
> `store lock …` route (ADR-037, task 0275). Non-canonical names are hidden, never announced:
> no deprecation text reaches stdout/stderr. §1.5/§1.6 are callable today. The
> spec's `--dedupe` flag is deliberately deferred, not shipped — see §1.5.

### `executor run`

| Arg / Option | Type | Required | Default | Description |
| -------------- | ------ | ---------- | --------- | ------------- |
| `<plugin>` | string | yes | — | Name of plugin to resolve from the merged registry |
| `--in <path>` | string | yes | — | Input file path (or source path for ingestion) |
| `--out <path>` | string | yes | — | Output file path written by plugin |
| `--plugins-root <dir>` | string | no | — | Exclusive single-root scan (isolation/tests only; no union with defaults) |
| `--plugins-path <dir>` | string[] | no | — | Extra plugin root to union with the default roots (repeatable; tree, kind collection, or single `plugin.json` dir) |

**Behavior:**

1. Resolves `<plugin>` name via `discoverAllPlugins` & `getByName`; `--plugins-root` selects
   an exclusive root through that same merged entry point, including single-plugin directories.
2. Validates input file against kind's input schema before spawn (fails loud if schema violated).
3. Spawns plugin entry executable with `--in <in>` and `--out <out>`.
4. On non-zero entry exit, fails loud and surfaces error message (returns entry exit code).
5. Validates output against the kind's output schema. Publish invocations additionally reject a
   parsed `Result { ok: false }` as an invocation failure (exit 1; artifact kept, 0110 I6).
   Manifest-declared `operations` dispatch (0110 I3) validates input/output per declaration;
   undeclared array dispatch is rejected pre-spawn. A plugin's stderr is forwarded to the caller on
   **both** exits (2026-10-22): a valid-yet-empty result explains itself only there, so a source
   emitting `[]` silently is otherwise indistinguishable from a healthy one.
6. `--plugins-root` and `--plugins-path` are mutually exclusive (usage error, exit 2).
7. Rejects `--in`/`--out` naming the same file — identity (dev+ino), not path string — pre-mutation (0110 I5, hardened 0157 R1) and unlinks the stale
   `--out` file before spawn, so only output produced by this invocation can establish success.

**Implementation:** `apps/cli/src/invoke.ts` (engine). Shipped in task 0110: the publisher input
schema is `Content` again; the podcast-pub array show-notes form is a manifest-declared
`operations["show-notes"]` (doc-list → markdown) reachable only through the executor's declared-op
dispatch — no undeclared `Doc[]` can bypass output-schema validation. Completion is fresh,
validated output (stale `--out` unlinked pre-spawn) and a valid `Result { ok: false }` exits 1
with the artifact preserved.

### `plugin status`

| Option | Type | Required | Default | Description |
| -------- | ------ | ---------- | --------- | ------------- |
| `--kind <kind>` | string | no | — | Filter by plugin kind (`ingestion`, `generator`, `publish`) |
| `--json` | boolean | no | `false` | Emit the machine-readable unified health report |
| `--plugins-root <dir>` | string | no | — | Exclusive single-root scan (isolation/tests only; no union with defaults) |
| `--plugins-path <dir>` | string[] | no | — | Extra plugin root to union with the default roots (repeatable; tree, kind collection, or single `plugin.json` dir) |

**Behavior:**

1. Default discovery runs `discoverAllPlugins` — a merged low→high scan of the package-shipped
   built-in tree, `~/.config/kk/plugins` (when present), CWD `./plugins` (when present and not the
   built-in realpath), `KK_PLUGIN_PATH` entries, and `--plugins-path` dirs (ADR-012).
   `--plugins-root` skips the defaults and scans that one root only.
2. Filters by `--kind` if specified. Health is **tree-wide**: `healthy` and `diagnostics` are
   computed over the full merged tree before filtering, so a `--kind` report can be
   `healthy: false` with every listed plugin healthy (unfiltered diagnostics name the offenders).
3. Builds the unified report `{ healthy, plugins, diagnostics }` — one entry per discovered
   `PluginRecord` (including `origin`: `builtin` \| `project` \| `user` \| `path`) augmented with
   `healthy` and `diagnostics`; tree-level discovery diagnostics (`misplaced`, `kind_mismatch`,
   `malformed`, `duplicate_name`, `shadowed`, `unreadable`) stay in the top-level `diagnostics`
   array and are never dropped.
4. `missing_entry` (entry file absent on disk) attaches to the owning plugin's `diagnostics` and
   counts toward that plugin's `healthy: false`.
5. Under `--json`, writes the unified object to stdout via `logger.out`; under standard text,
   prints records grouped by kind with a per-plugin `[healthy]` / `[unhealthy]` mark, then any
   diagnostics to stderr via `logger.error`.
6. Exits code `1` when any diagnostic exists (plugin-level or tree-level), `0` when healthy;
   exits `2` when `--plugins-root` and `--plugins-path` are combined.

**Implementation:** `apps/cli/src/commands/plugin.ts` (`registerPluginCommand`).

### `plugin check`

| Option | Type | Required | Default | Description |
| -------- | ------ | ---------- | --------- | ------------- |
| `<name>…` | string[] | no | all discovered | Probe only these plugins; an unknown name is a usage error (exit `2`) |
| `--kind <kind>` | string | no | — | Filter by plugin kind (`ingestion`, `generator`, `publish`); invalid value exits `1` |
| `--json` | boolean | no | `false` | Emit the machine-readable verdict report |
| `--headed` | boolean | no | `false` | Forward `--headed` to each probe (opt-in visible browser; headless is the default) |
| `--timeout <ms>` | number | no | 60000 | Forward `--timeout` to each probe; a probe exceeding it is killed and reported `error`, never `refused` (ADR-032 R3). A probe must therefore finish *inside* the value it is given — a browser probe reserves its launch/teardown overhead from that budget rather than spending all of it waiting. The default is 60s because the browser probes' own auth wait defaults to 30s and they print their verdict only after it: a 30s parent deadline raced the probe and reported `malformed probe output` instead of `refused — session expired` (2026-10-21) |
| `--plugins-root <dir>` / `--plugins-path <dir>` | as `plugin status` | no | — | Same exclusive-root semantics; combining them exits `2` (ADR-012 R6) |

**Behavior (ADR-032):** for every selected `PluginRecord` with a manifest `check` field, spawns
`<check> check [--headed] [--timeout <ms>]` through the sanctioned spawn seam (`spawnPluginProbe`,
`apps/cli/src/invoke.ts`) with piped stdio, the same operator-config env as `executor run`, and the
`KK_PLUGIN_KIND`/`KK_PLUGIN_NAME` env. Records without `check` are reported `unsupported` without spawning
(`status` still spawns no probe at all — R2). The last non-empty stdout line is parsed as
`{ status, reason?, profileDir?, detail }`; `verified`/`refused` are trusted only when the probe exited `0`/`1`, any
other combination collapses to `error`. A missing/malformed final line gives detail
`probe exit <n> (malformed probe output)`; a well-formed `{"status":"error","detail":…}` line (the probes'
exit-2 path, e.g. substack's unset `SUBSTACK_PUBLICATION_URL`) gives `probe exit <n>: <detail>`; any other
status/exit mismatch gives `probe exit <n>`. Raw probe stdout/stderr is never echoed (R5).
Every `refused` row carries `reason` (E99): `login-required` when the page stayed on login for 10 s (half the
budget if shorter) or no profile exists, otherwise `unconfirmed`, which is also the value for a probe that
gives no reason. A scan during the check cannot turn `login-required` into `verified`.
Probes run sequentially. Exit code: `0` when every verdict is `verified` or `unsupported`, `1` when any probe
is `refused`/`error`. Under `--json`: `{ ok, plugins: [{ name, kind, status, profileDir?, detail }] }` where
`ok` mirrors the exit code.

### `plugin login`

`kk plugin login <name>` takes one plugin that has a `check` field, spawns `<check> login` with **inherited**
stdio (interactive browser/credential flow), and exits with the probe's code. A missing/unknown plugin or one
without `check` is a usage error naming the `check` field (exit `2`); the probe's exit code propagates otherwise.

### 1.5 `executor fan-in` — shipped (A21; engine B6)

Merges N `Doc[]` files into one. Sibling of `executor run` so the single-plugin invoker contract
stays intact (ADR-006). Spec: `docs/design/fan-in-and-fan-out-specification.md` §1.2, §2.
Canonical path is `kk executor fan-in`; `kk fanin` is a hidden one-release alias (ADR-011).
A missing `--out` parent directory is created (ADR-016); a write that genuinely fails still exits
non-zero. Each source's own stderr is forwarded (`[source:<plugin>] …`) even when it exited 0
(2026-10-22) — a source that contributes nothing is otherwise silent.

```text
kk executor fan-in --in <f1> [--in <f2> …] --out <merged.json> [--plugins-root <dir> | --plugins-path <dir> …]
kk executor fan-in --source <plugin>:<f1> [--source <plugin>:<f2> …] [--source-timeout <ms>] [--source-timeout-override <plugin>:<ms> …] --out <merged.json> [--plugins-root <dir> | --plugins-path <dir> …]
```

| Option | Type | Required | Default | Description |
| -------- | ------ | ---------- | --------- | ------------- |
| `--in <file>` | string (repeatable) | yes* | — | Input `Doc[]` JSON files to merge |
| `--source <plugin>:<file>` | string (repeatable) | yes* | — | Ingestion source to spawn concurrently: plugin name and its input file |
| `--source-timeout <ms>` | positive integer | no | 1800000 | Per-source timeout; a source cut short is recorded as failed |
| `--source-timeout-override <plugin>:<ms>` | `<plugin>:<positive int>` (repeatable, once per plugin, plugin must be a `--source`) | no | — | Per-source timeout override for one named source — wins over `--source-timeout`/default for that source only (0099: the daily workflow pins `horizon-ingest:2700000` — horizon solo ran 28m39s in 0098 r7, straddling the 30m default) |
| `--out <file>` | string | yes | — | Output merged `Doc[]` JSON path |
| `--plugins-root <dir>` | string | no | — | Exclusive single-root scan for `--source` discovery (isolation/tests only; no union with defaults) |
| `--plugins-path <dir>` | string[] | no | — | Extra plugin root to union with the default roots for `--source` discovery (repeatable; tree, kind collection, or single `plugin.json` dir) |

\* At least one `--in` or `--source` is required (runtime exit `2`); the two modes combine.

**Behavior (`--in` merge mode):** validate each input against `DocListSchema` (missing / unreadable /
invalid-JSON / schema-violating file exits `1` naming the file) → dedupe by `Doc.id` (first-seen
wins; later duplicates contribute only their provenance) → append `metadata.sources: Array<{ file,
sourceUri? }>` in `--in` order → keep first-appearance order → write merged `Doc[]`. Exit `0` on
success, `2` on usage errors. **Deferred:** spec §1.2's `--dedupe <id|uri|none>` flag is **not
shipped** — id dedupe (default) is the only rule; add the flag if a `uri`-dedupe consumer appears
(task 0042).

**Source-runner mode (`--source`, L1 / ADR-019):** each `--source <plugin>:<inputFile>` resolves
against the same merged plugin registry as `kk invoke`, must be an `ingestion`-kind plugin, and is
spawned concurrently through `invoke.ts`'s async spawn seam (`spawnPluginEntryAsync`; fan-in never
spawns directly — `no-direct-process-spawn`). A failed, timed-out, or invalid-output source degrades
to a `metadata.sourceErrors[]` entry (`{ plugin, error, durationMs }`, echoed to stderr) on the
merged docs without aborting siblings; the output is written when ≥1 source succeeded (exit `0`),
and exit `1` with no output only when every source failed. Provenance for source docs is the plugin
name; merge order is `--in` inputs first, then `--source` declaration order (deterministic output).
`--source` discovery honours `--plugins-root` (exclusive single root) and `--plugins-path`
(union with the defaults); combining the two is a usage error (exit `2`, ADR-012 R6).

**Timeout semantics (0110 I2, shipped):** a `timeoutMs` timeout kills the source plugin's whole
process tree — descendants first, then the entry (`killProcessTree`, POSIX `pgrep -P` walk),
reaped via a self-managed timer so the tree walk runs while the entry is still alive. The result
surfaces as exit 1 with `timedOut: true`; sibling sources are unaffected. Existing timeout flags
stay unchanged.

### 1.6 `executor fan-out` — shipped (A21; engine B6)

Dispatches one `Content` to N publish targets **concurrently**, emitting one aggregate `Result`
(ADR-007 R4 amendment 2026-10-03: the engine runs one node at a time, so the fan-out is where N
independent publishers overlap — the same split ADR-019 made for `fan-in`).
Spec: `docs/design/fan-in-and-fan-out-specification.md` §1.3, §3–§6.
Canonical path is `kk executor fan-out`; `kk fanout` is a hidden one-release alias (ADR-011).
A missing `--out` parent directory is created (ADR-016); a write that genuinely fails still exits
with code 2.

```text
kk executor fan-out --content <content.json> --target <p1> [--target <p2> …] \
                    --out <result.json> [--retry-from <prior-result.json>] \
                    [--jobs <n>] [--serial] [--serial-target <plugin> …] [--target-timeout <ms>]
                    [--plugins-root <dir>] [--plugins-path <dir> …]
```

| Option | Type | Required | Default | Description |
| -------- | ------ | ---------- | --------- | ------------- |
| `--content <file>` | string | yes | — | `Content` JSON to publish |
| `--target <plugin>` | string (repeatable) | yes (≥1)\* | — | Publish plugin name per target; duplicate names are deduped, so each distinct target is attempted once |
| `--out <file>` | string | yes | — | Aggregate `Result` JSON path |
| `--retry-from <file>` | string | no | — | Prior `Result`; published/skipped targets carried as `skipped` (url/id **and metadata** preserved, 0110 I4), only prior failures re-dispatched; failures outside the explicit selection are retained as `failed` in the aggregate (0110 I7) |
| `--serial` | boolean | no | `false` | Dispatch the parallel batch one target at a time (pre-2026-10-03 behaviour; use when the transports share a resource) |
| `--jobs <n>` | number | no | every target at once | Concurrent-start bound for the parallel batch; `--jobs 1` is equivalent to `--serial` |
| `--serial-target <plugin>` | string (repeatable) | no | — | Target kept out of the parallel batch and run alone **after** it, e.g. a headed browser channel or a publisher that shares a checkout |
| `--target-timeout <ms>` | number | no | — | Per-target wall-clock budget; an overrun is recorded `failed` (`exceeded its <ms>ms budget`) and siblings continue |
| `--plugins-root <dir>` | string | no | — | Exclusive single-root scan (isolation/tests only; no union with defaults) |
| `--plugins-path <dir>` | string[] | no | — | Extra plugin root to union with the default roots (repeatable; tree, kind collection, or single `plugin.json` dir) |

\* `--target` is required unless `--retry-from` supplies the retry set; explicit `--target` values
then narrow the dispatch to the still-unpublished subset.

**Behavior:** validate `--content` against `ContentSchema` and every target against the publish
registry (default merged discovery via `discoverAllPlugins`; malformed flags, invalid content, an
unresolvable target, or combined `--plugins-root`/`--plugins-path` exits `2`) → dispatch the
non-serial targets together (bounded by `--jobs`) and the `--serial-target` names one at a time
afterwards, one `TargetOutcome` per target → write the aggregate `{ ok, summary: { total,
succeeded, failed, skipped }, targets }` (spec §3.1) to `--out`.

**Exit-code contract:**

| Outcome | Exit | Aggregate `Result` |
| --------- | ------ | -------------------- |
| All targets published | `0` | every dispatched entry `published` (carried retry entries `skipped`) |
| Some published, some failed | `1` | mixed entries; successes retain `published` |
| All targets failed | `1` | every entry `failed` |
| CLI / input error (malformed flags, invalid `--content`, unresolvable target, `--out` write failure) | `2` | nothing written to `--out` |

Partial success is **not** exit 0 — the run fails loud (ADR-007 R5), while successful targets stay
published and are individually re-runnable via `--retry-from` (spec §5).

**Timeout semantics (0248, shipped):** `--target-timeout <ms>` is the per-target wall-clock budget,
enforced by the owning spawn rather than by a fan-out-side race: on overrun the publisher's whole
process tree (descendants first, then the entry) is killed and reaped before the fan-out reads or
discards that target's temporary output, so a timed-out publisher leaves no live descendant and no
late output. The target is recorded `failed` naming the target and the budget; siblings continue.

**Retry semantics (0110 I4/I7, shipped):** prior ledgers are validated against kk-core's
`AggregateResultSchema` (`TargetOutcomeSchema` per entry), so a wrong-typed optional field
(`url: 5`) is a named input error rather than a silently dropped field; `TargetOutcome.metadata`
round-trips through read and
carry-forward (Surfdash's `postPath` survives), with a primitive `metadata` value in a prior
ledger named as an input error (exit 2). Aggregate order is `skipped` → retained `failed` →
fresh outcomes; unselected prior failures keep `ok: false` and exit 1. Target eligibility per
spec §5: without explicit targets, exactly the prior failures retry; an explicit `--target`
selection narrows the attempt set (deduped, published names stay skipped) and previously
unattempted names remain eligible. No new result fields or flags.

### `kk board` — Board reader and run capture (G8, task 0252)

Two verbs over the frozen contract in `docs/design/workflow-board-modules.md` §9.

**`kk board capture`** binds a run id to its canonical workspace and its sanitized effective
settings, then writes the immutable record `.works/.board/runs/<run-id>.json` and the workspace
ownership marker `<work-dir>/.kk-board-owner.json` atomically, revoking the previous owner first.

| Flag | Meaning |
| -------- | --------- |
| `--workflow <name>` | one of `kk-collect`, `kk-daily-ai-voice2`, `kk-itc`, `kk-news-generate`, `kk-article-generate`; the two G61 successors share their predecessor's artifact set and settings (`workflowFamily`, 0369 R8) |
| `--run <id>` | single safe path segment |
| `--work-dir <dir>` | run workspace below a works root (`.works/` or `works/`), or a canonical child of the configured works root when the caller passes it as a trusted binding (`kk news prepare`); a relative path resolves against the project. `/`, the home tree, the project root, an ancestor of the project, the config tree and a works root itself are refused |
| `--stamp <stamp>` | alphanumerics, dash, underscore, `T`/`Z` |
| `--definition-digest <sha256:…>` | optional; topology is recorded only on exact `spur workflow list --json` agreement, else a diagnostic and no topology |
| `--trusted-root <dir>` | optional; a configured works root whose canonical CHILD may be captured (an external ITC workspace). The root itself, the home/config tree and the project are refused; the ITC path defaults to the configured works dir |
| `--setting <key=value>` | repeatable; allowlisted per workflow. A non-allowlisted key is dropped, never captured; free text (topics, titles, prompts, paths) is never capturable |

Capture runs locally during workflow preparation. A failed
*optional* capture after a successful revocation warns and leaves artifact access disabled rather
than aborting production; a failed revocation refuses the result mutation entirely.

**Native Board module API (0447).** Spur loads the Bun ESM bundle declared in
`bootstrap.modules[].api` and mounts it at `/api/modules/<id>/*`. The paths below are
relative to that mount. For example, Collect health is `/api/modules/kk-collect/api/health`.
A gateway URL adds the project prefix before `/api/modules`. `kk board serve` is retired.

The read routes support `GET` and `HEAD`. Artifact reads check containment and symlinks,
recheck workspace ownership before returning bytes, cap text and JSON previews at 1 MiB, and
support media byte ranges. Main status codes are `400` for invalid identity or query,
`403` for a foreign origin or project, `404` for an unknown capture/artifact or changed owner,
`405` for a disallowed method, `416` for an unsatisfiable range, `422` for malformed evidence,
and `503` when Spur authority is unavailable.

**Day digest routes (G83, task 0439 — `docs/design/daily-voice-ops-console.md` §3).** Two read-only
routes serve the day-centric projection `projectDay()`; both are file-backed (no Board call) and
refuse everything outside the day directory.

| Route | Query | Answers |
| ------- | ------- | --------- |
| `/api/days/<YYYYMMDD>` | none | `DailyDigest` for one day; `404 board.day.not-found` names the looked-up directory, `400 board.day.invalid` for a non-`YYYYMMDD` key |
| `/api/days` | `from`/`until` (required `YYYYMMDD`, `from <= until`, at most 31 days) | `DaySummary[]`, newest first |
| `/api/days/<YYYYMMDD>/artifacts/<article\|script>` | none | `DayArtifactDocument` for the Generation tab's editor: the current bytes, their sha256, and both argv recipes computed server-side (`edit-artifact` against the current sha, `revert-artifact` when a backup exists). `400 board.day.artifact.unknown`, `404 board.day.not-found`. Read-only — the write is the action plane |

**Online Research routes (G51, task 0591 — `docs/design/online-research.md` §§2–4).** Read-only
routes serve `kk-storm-research` history and detail projections from the injected `worksDir`;
symlinks (including directory components and internal links) are rejected and reads are bounded at
16 KiB metadata, 2 MiB report, and 8 MiB docs.

| Route | Query | Answers |
| ------- | ------- | --------- |
| `GET /api/research/requests` | `q`, `status`, `cursor` (all optional; unknown params/invalid status/malformed cursor → `400`) | `ResearchPage` (`{items, nextCursor, actionsEnabled}`), 25 per page sorted `(createdAt DESC, id DESC)` |
| `GET /api/research/requests/<id>` | none | `ResearchDetail` (summary + `report`, `reportAvailability`, `sources`, `webSourceCount`, `localSourceCount`, `warnings`, `stage`, `error`); unknown ID → `404` |
| `POST /api/research/requests` | JSON `{requestId, question}` (≤8 KiB, canonical UUID v4, 1–500 code points, matching `Origin`, `board.actions.enabled`) | Reserves `board-<uuid>/` exclusively, launches `kk-storm-research` in file mode (`input_file`, `work_dir`), returns `202` with summary (`200` identical replay, `409` conflict/busy, `403`/`413`/`415`/`400` pre-dispatch refusal). Maps Spur `pending`/`queued`→`queued`, `running`→`running`, `failed`/`cancelled`→`failed`, `done`/`completed`→`complete` (with readable nonempty report) else `incomplete`; mismatched project/workflow/run or lost ack→`unknown` |

Registered in `bootstrap.modules` (`.spur/config.yaml`) as `kk-research` ("Online Research"),
built by `scripts/build-board.ts` (`BOARD_ENTRIES` entry `research`) into `apps/board/dist/research`
and `apps/cli/dist/board/research` alongside `kk-collect` and `kk-desk`.
| `/api/articles` | none (any query → `400`) | `ArticleRunSummary[]` for the IT Content picker: every `kk-article-generate/<slug>/` folder, newest first by folder mtime, at most 200 (G88/0563) |
| `/api/articles/<slug>` | none | `ArticleRunDigest`: request fields, `status` (byte-identical to `kk article status`), `step-timing.json` timeline, allowlisted artifacts by stage, `.itc-verdict.json` judge, per-window plan/receipt/check evidence (receipt URLs shown only when credential-free `http(s)`), `5-report/` ids, action log and server-built recipes. `400 board.article.slug.invalid`, `404 board.article.not-found` |
| `/api/articles/<slug>/artifacts/<id>` | none | `ArticleArtifactDocument` for an allowlisted id (`request`, `brief`, `docs`, `outline`, `draft[-ja\|-zh]`, `verdict`, `bundle`, `plan\|check\|outcome.<window>`, `report.<name>`); drafts carry `article-edit`/`article-revert` recipes. `400 board.article.artifact.unknown` (never echoes the id). Read-only; non-GET → `405` |

The digest routes carry the action plane's `board.actions.enabled` switch into the digest (`actions.enabled`),
read from `resolveKkConfigPath`, so the console renders recipes-only with a
reason when launches are off. `kk news digest` resolves the same switch through
`actionsEnabledFromConfig`, which is what makes the verb's `--json` output object-identical to
`GET /api/days/<day>` (asserted by the committed E2E).

With the two day routes and the four Collect store routes taking declared parameters, every other
route still refuses all of them. Shapes: `DailyDigest` (`{schemaVersion: 1, day, status,
generation, windows[], safety, attention[], sources, diagnostics, summary?, recipes?}`; G88/0565
added `summary` — exactly the object `kk news status --run-date <day>` prints — and `recipes`, the
server-built routine buttons: per window `news-publish-check`, dummy and live `publish-window` and
`publish-retry`, `rerender-step` voice/cards/render, and `cancel-run` only while the launch receipt
says `running`) and `DaySummary` (`{day, status,
runId, windows[], durations[]}`) in `apps/board/src/contracts.ts`; `DayStatus` is
`ok|attention|failed|running|unknown`, worst-of in that order, and `unknown` is what a day with no
recorded evidence answers — never `ok`.

**Collect store views (G81, task 0307 — `docs/design/collect-store-views.md` §3).** ADR-035's
2026-10-16 amendment lifts artifacts-only for `kk-collect` alone: four read-only routes project
`<project>/.works/kk.db` (never Spur, never a copy of the store into artifacts).

| Route | Query | Identity |
| ------- | ------- | ---------- |
| `/api/workflows/kk-collect/store/overview` | `runs=<id>,…` (1–25 ids matching the reader's run-id rule) | ids only select rows; no Board call |
| `/api/workflows/kk-collect/store/channels` | `from`/`until` (required nonnegative safe-integer epoch ms, `from < until`), `page` (≥1, default 1) | no Board call; one read-only aggregate, both tables, 30 days/page (0319) |
| `/api/workflows/kk-collect/runs/<id>/store` | none | project + Spur run detail (no capture record) |
| `/api/workflows/kk-collect/runs/<id>/store/items` | `page` (≥1), `source` (∈ the store's own values), `seen` (`new`/`reseen`), `decision`+`value` (`[A-Za-z0-9._-]{1,64}`, together or not at all), `selection` (`selected`/`published`/`dropped`/`none`) | project + Spur run detail (no capture record) |

Only these four routes accept query parameters; every other route still refuses all of them
(`400 board.query.invalid`), and another workflow on a store route is `404 board.route.unknown`.
The per-run routes authorize with the project + run-detail half of the shipped `authorize()`
(`authorizeRun`, which `authorize()` now delegates to), so a run that predates capture still has its
store views while every capture-gated route keeps its refusals.

Shapes (type-only in `apps/board/src/contracts.ts`): `CollectStoreOverview`
(`{availability, schemaVersion: 1, lastStoredAt, rows: Record<runId, CollectRunStoreRow | null>}`),
`CollectRunStore` (`{…, runId, row, labelQuality[]}`), `CollectStoreItems`
(`{…, runId, page, pageSize: 25, total, items[], sources[]}`), and (0319) `CollectChannelYield`
(`{…, fromMs, untilMs, timeZone, page, pageSize: 30, totalDays, sources[], plugins[], byDay[],
bySource, runsByDay[], lastPositiveAt}`). A row carries `sourceCounts`,
`inserted`, `updated`, `labelRows` (observations), `labeledItems` (distinct items),
`labelRowsBySource` and `yield` — items FIRST seen in the run by their strongest status
(`published` > `selected` > `dropped`). Titles cap at 300 characters and `url` is served only when
`canonical_url` is `http(s)`; `collect_runs.started_at`/`finished_at` are never shown as a duration.
`bySource` and `totalDays` cover the whole `[fromMs, untilMs)` interval; `byDay`/`runsByDay` are the
30-day page over the union of item/tick local-day keys, newest first, zero-filled on the missing side.

Read-only contract: the file is `stat`-ed first (a missing path is never opened — `openStore` would
create it), opened with `migrate: false`, closed per request, and no request changes `sqlite_master`
or any row count. Availability codes, all HTTP 200 with empty shapes instead of zeros:
`board.store.missing` (no store file), `board.store.unreadable` (open/busy/query failure),
`board.store.newer` (an unknown `__kk_store_migrations` id — `unknownKkMigrationIds`, shared with
the migration guard), `board.store.row-invalid` (unparseable `source_counts_json` → `{}`), and
`board.store.policy` (the kk config's label policy is unreadable: only the `effective` label lists
empty; run rows are still served). Messages are bounded and never carry raw SQLite text or a path.

**Operator setup (checkout).**

1. Install dependencies once: `bun install`. Its root `prepare` script runs
   `bun scripts/build-board.ts`, so the browser contributions are emitted into the gitignored
   `apps/cli/dist/board/<entry>` trees without a separate step (the root `build` and the CLI
   `build:bundle`/`prepack` invoke the same script, so a packed install ships them too). CI's
   `bun install --ignore-scripts` skips `prepare` and is covered by its explicit `bun run build`.
2. Declare each module in `.spur/config.yaml` under `bootstrap.modules`: `type: react`,
   `directory: apps/cli/dist/board/<entry>`, `api: apps/cli/dist/board/api.js`,
   `entry: index.js`, `styles: [index.css]`, and one of
   `id: kk-collect | kk-desk` (the two surviving modules; `kk-itc`, `kk-daily-ai-voice2`, and
   `kk-wiki` Board UI modules are retired while their CLI/workflows remain live). This
   checkout ships the declarations **enabled**
   — G8/0255, made safe by step 1. The host validates every `directory` at *server start*, so a
   checkout that skipped lifecycle scripts (or ran `git clean -xdf`) still needs one
   `bun scripts/build-board.ts` before serving; otherwise `spur self serve` fails with
   `bootstrap.modules[<i>] ("kk-…"): module directory "…" was not found`. An installed user points
   `directory` at their installed package's `dist/board/<entry>` tree and `api` at its
   `dist/board/api.js`. Both paths must resolve inside the project.
3. Start the Board: `spur self serve --host 127.0.0.1 [--port <n>]` (Spur ≥ 0.4.39 moved `serve` under `self`); the UI is `/board`.
4. Open `/board/modules/<id>`. Spur serves the browser bundles under `/modules/<id>` and the
   data through the same-origin module API. Use `/<project>/board/modules/<id>` on a project gateway.
   Definitions stay in **Settings → Workflows**.

**Restart / shutdown.** Stop the foreground Board with Ctrl-C. Restart it after changing a
module declaration or rebuilding the API bundle so Spur loads the new configuration and handler.
New captures become visible on subsequent requests. The module opens the KK store read-only
for its Collect views.

**Installed-package acceptance.** `apps/board/tests/installed-board.test.ts` packs the CLI
(`bun pm pack`, honoring `prepack`), installs the tarball into a throwaway project, starts the
installed `spur` Board against that project's declaration pointing at the installed
`dist/board/<entry>` trees and `dist/board/api.js`, and drives the three routes plus Settings → Workflows with real Chromium
(Playwright, pinned by the root catalog `playwright: catalog:`, declared in `apps/board`). It asserts
the served bundles are byte-identical to the installed package files, so no source-checkout import
can satisfy it. A missing Chromium binary FAILS the setup (`bunx playwright install chromium`) —
never a silent skip.

**Legacy evidence limits.** The reader serves only runs captured through `kk board capture` (0252+).
A pre-capture run has no `.works/.board/runs/<id>.json`: the reader answers `404` and the module shows
an explicit no-captured-results state — nothing is reconstructed from dates, mtimes or "latest"
folders. An existing workspace without a matching owner marker is `unverified`; a workspace owned by
another run is `superseded`, so its config and Spur progress survive but its artifact bytes are not
served. Workflow Config Summary shows only sanitized recorded run values — current definitions and
defaults live in Settings → Workflows, and uncaptured historical keys stay explicitly unknown.

**Guarded action plane (G83, task 0442).** The module API has one write route,
`POST /api/actions/<kind>`, over the closed kind allowlist (`publish-retry`, `publish-window`,
`generate-from-node`, `rerender-step`, `cancel-run`, `store-release`, G84's `edit-artifact`/`revert-artifact`,
and G88's `news-publish-check` plus the article family `article-new` `{slug, from}`, `article-generate`
`{slug}`, `article-publish` `{slug, window, dummy?}`, `article-publish-retry` `{slug, window, channels?}`,
`article-publish-check` `{slug, workDir, window}`, `article-edit`/`article-revert` — argv table in
`docs/design/kk-desk-interim-consoles.md` §5). An article kind locks `ops-console:article-<slug>`, a live
one confirms by typing the slug, and its audit lines land in `<works>/kk-article-generate/<slug>/actions.jsonl`. Off by default:
`board.actions.enabled: true` in `~/.config/kk/config.yaml` (resolved through `resolveKkConfigPath`) —
a Board restart picks it up. A POST requires the exact Board `Origin`, the matching `Host`, and
`X-KK-Action: 1`. The gateway validates the public request and rewrites Origin and Host to the
upstream Board values. The action and the digest use `resolveArgv` to produce the same command.

The handshake: a body without a token is a **preview** that resolves the argv (plus the dry-run
output for `publish-retry`) and mints a single-use 5-minute token bound to
`sha256(kind + '\0' + argv.join('\0'))`; presenting it **executes**. A live kind additionally needs
`typedConfirm` equal to the day. Single-flight is the store-backed lock `ops-console:<day>`
(`ops-console:run-<runId>` for a run-scoped kind whose id carries no day), TTL 2 h, released on child
exit. Refusal codes and statuses are closed: `actions.disabled` 403, `actions.kind.unknown` 404,
`actions.origin.refused`/`actions.host.refused`/`actions.header.missing` 403,
`actions.params.invalid`/`actions.confirm.missing` 400, `actions.token.invalid`/`actions.lock.held`
409. Every preview, launch, exit and refusal appends one line to
`<works>/kk-news-generate/<day>/actions.jsonl` (the day's digest carries the plane's `enabled` flag and
the bounded lines, so the Actions log tab needs no second route), and the launch line is written
**before** the child exists. The child is an argv array — no shell, no request data in its
environment; a `--json` stdout carrying `runId` is recorded for the console to follow.

**Day-centric Daily AI Voice console (G83, task 0440; Board module removed 2026-12-20, `5d8328ad4` — kept as history, successor tabs in ADR-072).** `apps/board/src/daily-voice/` was rewritten in
place at the same route id (`/board/modules/kk-daily-ai-voice2`, bookmarks survive) and lists **days,
not runs**: `GET /api/days/<YYYYMMDD>` for the open day and `GET /api/days?from&until` for History
(the default range is 14 days; the reader caps it at 31). Five tabs in the frozen order — Today
(status banner, generation card, publish-window strip, safety line, severity-ordered attention list
with copyable recipes, explicit all-clear), Generation (attempts and recorded step durations),
Publishing (window × target matrix with receipts rendered as text), History (per-day status, window
outcomes and a per-node duration trend; a day click deep-links into Today) and Actions log (the day's
recorded `actions.jsonl` lines, plus preview → confirm launch buttons over the day's recipes when the
guarded plane is enabled; recipes only, with the reason, when it is off). The selected day and tab live in the URL hash
(`#day=YYYYMMDD&tab=…`), validated on read so an operator-edited hash cannot select a foreign day.
`kk-board-daily-voice` stays the module's host identity class.

The Generation tab also carries the draft editor (G84, task 0445): a plain textarea plus the
server-computed diff, one artifact at a time (article body, voice script). It loads from
`GET /api/days/<day>/artifacts/<a>` — the sha and the argv come from the reader, never from the
browser — previews `edit-artifact`/`revert-artifact` (the diff or the revert diff), and confirms with
the returned token; a confirmed write (the plane awaits the verb and answers `200 {saved}` or the
verb's own refusal) triggers exactly one digest refetch, which renders `safety: stale` and the
`artifact-edited` recipes in place. A `409` keeps the operator's draft and offers
"reload current bytes", which replaces only the loaded bytes and sha. With `board.actions.enabled`
false the editor shows the copyable `kk news edit` recipe and no editable field.

Evidence (G83, task 0443; test removed with the module): `apps/board/tests/daily-voice-console.e2e.test.ts` was the repeatable
acceptance for the whole feature. It copies `apps/board/tests/fixtures/daily-voice-days/` (eleven days,
20261115–20261125, carrying the shipinhao `effect: none` failure, an engine-fallback day and a window
whose plan has no launch receipt) into a throwaway project, starts the reader against it, drives the
console in Chromium, and commits `apps/board/tests/artifacts/daily-voice-console/{today,generation,
publishing,history,action}.png`, `argv.log` (the stub `kk`'s recorded argv, asserted equal to the
previewed recipe) and `digest.json` (asserted equal to `GET /api/days/<day>`).

Retired with the run-centric layouts (feature R2): the voice2 fallback panels and their Summary /
Generation / Publishing views over one run selection, the G82 funnel and 2026-10-22 supply-context
panel (`supplyContextOf`), and `apps/board/src/daily-voice/view.ts` with its confidence-vocabulary
copy — the console reads a `DailyDigest` whose judge verdict the CLI projection already validated
against `HIGH|MEDIUM|LOW` (`apps/cli/src/board/day.ts`), so no browser-side copy remains to drift.
The reader-side per-run projections (`projectProgress`, `dagProducerState`) and the CLI's own
`WorkflowName` member stay: old `kk-daily-ai-voice2` capture records still resolve through the
per-run routes with an explicit reason instead of crashing.

**Board contribution ABI.** The three entries export `webModule = { apiVersion: 1, component }` using
the type-only `@gobing-ai/spur/board` declaration; the installed host advertises `react`,
`react/jsx-runtime` and `react/jsx-dev-runtime` as facade specifiers in `web/board-runtime.json`, and
the build externalizes exactly the three (the production JSX runtime emits only the first two). These
remain MEDIUM for a future host: the ABI is read from the installed Spur (kept at latest; the noted version is
the observation date's) and exercised end-to-end by
the installed-package test, but no forward-compatibility promise is made.

### Launch Board capture + the Daily AI Voice module (G8, task 0253)

The launch (`kk news generate`) binds the run through the shared capture seam before any result
producer runs: the engine injects the run identity (`vars.__runId`), its definition digest
(`vars.__definitionDigest`) and the allowlisted effective settings, and a refused revocation stops
the launch before it writes results. The retired `kk daily prepare --run/--definition-digest/
--setting` seam did the same from inside the workflow (2026-12-02). The capture runs after the
workspace is composed; the daily workspace lives
under the configured works root (``KK_WORKS_DIR`` > config `works_dir` > `<cwd>/.works`, ADR-042), which
is usually OUTSIDE the project: `captureRun` accepts a path outside a `.works`/`works` tree only when
the caller passes that exact configured root as a trusted binding, and then only its canonical CHILD
— never the root, the home/config tree or the project.

The `kk-daily-ai-voice2` module (`apps/board/src/daily-voice`, built to `apps/board/dist/daily-voice`
and `apps/cli/dist/board/daily-voice`) renders the four shared tabs over the reader's daily
projection (`apps/cli/src/board/daily-voice.ts`): a **Summary** that keeps execution status apart
from the published outcome, a **Results** tab with the article/cover/script/final audio, the run
report and per-channel draft/live/skipped/failed outcomes with validated public links, an
**Execution progress** tab built from the DAG's run-detail action rows (retry siblings stay distinct)
plus the captured digest-verified edges — unknown edges stay unknown and link Settings → Workflows —
and a **Workflow Config Summary** of the sanitized captured settings only. ADR-034 section audio is
optional: only recorded output descriptors are served, and absent evidence is `unavailable`, never
an invented zero. The digest-first topology capture, the artifact-only projection and the DAG
producer fallback are frozen in `docs/design/workflow-board-modules.md` §9.

Since 0320 (G82) the Summary tab also renders the **episode funnel** and one **supply-context
panel**. The funnel (`summary.funnel`, contract `DailyEpisodeFunnel`) is artifact-backed by the
run's own stage files — pool, annotation input, topic exclusions, QC rejections, post-dedup
candidates, plan, the floor/duration/script refusals and the duration verdict — with every count
carrying its fixed manifest artifact id in `evidence` (or `captured-settings` for the
floor/ceiling fallbacks); refusal-cleared candidates are unknown rather than zero, stage
disagreement (e.g. 2026-10-21: pool 3 vs annotated 7) keeps both numbers with a
`board.daily.funnel.mismatch` diagnostic instead of arithmetic, and a no-content run's gate follows
the precedence measured refusal → script refusal → QC floor → empty pool → qc-empty → unknown. The
funnel JSON artifact ids (`episode-*`) download as sanitized count/reason projections — bounded
rule/matched strings and refusal numbers, never the scraped doc bodies. The supply panel is the ONE
store consumption Daily has (ADR-035 amendment 2026-10-22): the 0319 channels aggregate fetched
through `BoardClient.storeChannels` for the half-open `[run.startedAt − captured window,
run.startedAt)` interval, rendered with the shared `ChannelYieldTable`/`PluginRunTable`, labeled
**configured context** because the extract ladder bounds are not persisted (the effective
extraction window is unknown), and kept visibly distinct from the artifact-backed funnel. A run
without a captured `window` or `startedAt` renders unknown and issues no store query.

### L3 editorial-to-publish surfaces (0384–0396, ADR-054)

The L3 batch replaced the daily episode's ad-hoc editorial and dispatch decisions with frozen
artifacts. The split the replay test
(`apps/cli/tests/editorial-publish-replay-0389.test.ts`) proves is the contract: **deterministic
validation is code**, **editorial judgement is the agent's** (`plugins/kk/skills/news-editorial`,
mode `align`), **per-target adaptation is the plugin's**.

| Surface | Shape | Owner |
| ------- | ----- | ----- |
| Episode identity / title | `metadata.episodeIdentity` `{version:1, date, issue, headline, title, coverHeadline, supportingSourceIds, status: frozen\|no-headline\|support-removed}`; title is `第<YYMMDD>期 · <当日要点>`, the cover headline is the same point | `plugins/kk/scripts/episode-identity.ts` (`freezeEpisodeIdentity`, `identityFromMetadata` — a retry reads the bundle's own identity back) |
| Editorial judgment ledger + run snapshot | `conclusion.md` machine block (`<!-- kk:judgment-ledger:begin -->…`) + `21-plan/<date>_judgment-snapshot.json` `{judgments, superseded, corrections[], preamble}`; the agent authors a *proposal*, the commit validates → locks → CAS → atomically writes | `plugins/kk/scripts/news-editorial-ledger.ts` (`commitAlignment`, `reconcileLedger`); proposal contract in the skill's `align` mode |
| Show notes + cards (0386) | `renderBriefShowNotes`: per-item bullets with the 0394 source, the measured timeline (`--:--` when a measurement is absent), the card region (`<!--kk:cards-->`), and `完整图文版：待文章发布回执` until a real article receipt exists | `plugins/publishings/podcast-pub/src/show-notes-brief.ts` |
| News cover (0387) | two centered crops composed for the same frozen point | `plugins/kk/scripts/cover-compositor.ts`, presets under `plugins/kk/publish-presets` |
| Publish payload cover inheritance | The bundle's own cover (first variant carrying `metadata.coverImage`, normally the primary `content.json`) is copied into every planned payload that does not name a cover, so a per-locale/per-channel variant never ships coverless (2026-12-12: the en Surfing post had no `image:` while zh/ja had one) | `apps/cli/src/publish-matrix.ts` `resolveBundleCover`; consumers read `metadata.coverImage` in each publish plugin |
| Publish payload `metadata.runDate` | Every planned payload carries the frozen window date as compact `YYYYMMDD` (`publish-matrix.ts` `planPublishMatrix`), so a channel never derives a slug from the wall clock; surfdash-pub's slug prefix falls back to `new Date()` (UTC) when neither `runDate` nor `date` is present, which minted a `20261212-…` en post for a `2026-12-11` run once the run crossed 16:00 PST (2026-12-12) | `apps/cli/src/publish-matrix.ts`; consumers `plugins/publishings/surfdash-pub/src/index.ts` (`metadata.runDate` must be `YYYYMMDD`) and `podcast-pub/src/seo.ts` (`isoFromRunDate`, digits-tolerant) |
| Dispatch ledger (0388) | `4-publish/dispatch-ledger.json` `{schemaVersion:1, runDate, window, frozenSource, bundleRunId?, entries[]}`; one frozen date per trigger (precedence `--run-date` → bundle `runDate` → clock), one entry per target with `dispatched\|pending\|retry\|blocked\|deferred\|off`; completed effects are adopted, never re-run | `apps/cli/src/publish-dispatch.ts`; the DAG that consumes it is `plugins/kk/workflows/kk-publish.yaml:50` |
| Channels card gate (0395) | a `shipinhao-pub` card carries the Official Account URL **only** from a confirmed receipt of the same bundle and the `mp.weixin.qq.com` host; planned-nothing / draft / stale-bundle / unsafe URL are four distinct refusals; the confirmed link is inserted at `{{official_account_url}}` or appended to the reviewed caption | gate + carriage: `apps/cli/src/publish-channels-link.ts`; the card payload itself stays in `plugins/publishings/shipinhao-pub` |
| Public corrections (0396) | `## 本期更正说明` + `<!--kk:corrections-->` block rendered from the snapshot's `corrections`/`preamble` — never fabricated (no frozen judgment ⇒ no block); also projected per target as `delivered\|pending\|manual\|blocked\|unsupported` | `plugins/publishings/podcast-pub/src/corrections.ts` |
| Board evidence route (0390/0391) | read-only `/api/workflows/<workflow>/runs/<runId>/evidence` envelope plus the three-view Daily AI Voice module (Summary/Generation/Publishing) driven by `NEWS_GENERATE_ARTIFACTS`; absence is `unavailable`/`unknown`, never a zero | `apps/cli/src/board/{reader,news,manifest}.ts`, `apps/board/src/daily-voice/` |

### Retired: `kk-itc` Board capture + the IT Content module (G8/0254, retired by G861/0500)

> **RETIRED (ADR-069 cutover, 2026-12-06).** The `IT Content` Board module, its backend projection
> (`apps/cli/src/board/itc.ts`), its `build-board` / `.spur/config.yaml` registrations and its
> `kk-itc`-projected results rendering are gone; the Media Desk module (1.18) replaces them, and
> legacy workspaces move through `kk desk migrate-itc`. The **capture** contract below is unchanged
> and still live for `kk-article-generate`, which keeps the `kk-itc` manifest family
> (`ITC_ARTIFACTS` and the section 9 setting allowlist). An article run now renders through the
> generic manifest projection instead of the retired projector.

`kk-itc` is a state machine. Its `prepare` node now declares and forwards `vars.__runId` and
`vars.__definitionDigest`, so after the existing `prepare-itc` staging succeeds it binds the run to
its workspace through `kk board capture --workflow kk-itc` (with the §9 ITC setting allowlist:
booleans `research,judge,auto,unslop,force,publish_live,cover_enabled,inline_images`, integer
`max_revisions`, enum `source_locale`). The capture runs *after* preparation and *before* any
authoring action; `prepareWorkspace`'s XOR/force validation, early `.revise-count` initialization
and solo-podcast sharing are untouched, and an out-of-breadth workspace (or an absent run identity)
only warns — it never aborts authoring. ITC's default workspace is `$works_dir/kk-itc/<kebab>`, so
the configured works dir is the trusted binding for a caller-supplied external `--work-dir`; `/`,
the home tree, the config tree and the project root are refused.

The IT Content module (`apps/board/src/itc`, built to `apps/board/dist/itc` and
`apps/cli/dist/board/itc`) renders the four shared tabs over the reader's ITC projection
(`apps/cli/src/board/itc.ts`, registered in the fixed ITC artifact manifest):

- **Summary** — run id/start/elapsed, execution status kept apart from the recorded result outcome,
  the judge verdict and confidence, the recorded revision rounds, the target counts and the run
  report, with every unknown explicit.
- **Results** — bounded outline alternatives and the selected outline, a bounded draft preview, the
  judge verdict/feedback, the recorded revision evidence, the optional cover illustration, the
  per-target outcomes and the final report. A native plan (one carrying `targets[]`) is projected
  from one keyed receipt per row — `4-publish/receipts/<key>.json` — with the effective key as the
  display target, `status === 'succeeded'` as success and the receipt's URL through the same public
  URL sanitizer; a receipt that names another key or another plan digest is never trusted, so a
  mis-filed receipt reads unknown rather than as another profile's send. A historical plan without
  `targets[]` keeps the variant/agent result paths: the publisher-written
  `4-publish/fanout-result.<variant>.json` and `4-publish/result.<target>.json` files, whose names
  come from the run's own `4-publish/publish-plan.json` (never a browser path), parsing BOTH
  recorded Result shapes (a fan-out `targets[]` aggregate and a single top-level `{ok, target, …}`
  object). Out-of-vocabulary judge confidences are reported unknown, never echoed.
- **Execution progress** — the state machine's recorded `states[]` visits and attempts, timings and
  operator-wait/failure diagnostics (shared with Collect); no execution action is offered.
- **Workflow Config Summary** — the sanitized captured run settings only; a legacy run without a
  capture reports uncaptured keys, not today's defaults. Current definitions stay in Settings →
  Workflows (`/board/settings/workflows`).

Revision counts are derived from the recorded `draft-revise`/`draft-autorevise` visits, never the
mutable `.revise-count` files; missing evidence is `unavailable`/`unknown`, never a zero. The
per-target derivation, the judge-confidence validation and the trusted-root binding are frozen in
`docs/design/workflow-board-modules.md` §9.

#### API/library claim sources and confidence

| Claim | Source | Local verification | Confidence |
| --- | --- | --- | --- |
| A module declaration is a `.strict()` discriminated `react`/`iframe` union, `id` must match `^[a-z][a-z0-9-]*$`, and a duplicate id or a reserved-host-identity collision is refused at config load | installed `@gobing-ai/spur` bundle: `boardModuleDeclarationSchema`, `validateBoardModuleDeclarations` | Read the emitted zod shapes in `node_modules/@gobing-ai/spur/spur.js` (0.4.2) | HIGH |
| The module PAGE route is `/board/modules/<id>` (the SPA mounts `.kk-board` there), while the ASSET route and the descriptor-advertised `route`/`entryUrl` use the bare `/modules/<id>` prefix (`/modules/<id>/index.js`); the declaration carries no route field | installed `BOARD_MODULE_ROUTE_PREFIX` / `boardModuleRoute(id)` plus the SPA router | Confirmed live with real Chromium and `GET /api/board/modules`: it lists `route: "/modules/kk-collect"` and `/modules/kk-collect/index.js` returns `text/javascript`, but the bare `/modules/kk-collect` page renders the SPA 404 while `/board/modules/kk-collect` mounts the module (`web/board-runtime.json` `reservedModules` are the separate `board/<route>` family) | HIGH |
| `bootstrap.modules` is validated by the RUNTIME schema only — the shipped `schemas/spur-config.schema.json` `bootstrap` block lists just logging/telemetry/database/scheduler | installed `schemas/spur-config.schema.json:20` and the bundle's `bootstrapSectionSchema` | Read both files in `node_modules/@gobing-ai/spur` (0.4.2) | HIGH |
| An ENABLED `bootstrap.modules` entry whose `directory` is missing (or resolves outside the project root) makes `spur serve` exit 1 before it listens; `enabled: false` starts normally | installed `node_modules/@gobing-ai/spur/spur.js` `prepareBoardModules` + the `bootstrap.modules[<index>] ("<id>"): <reason>` error shape | Probed live in a throwaway project: enabled with an absent/outside dir printed `bootstrap.modules[0] ("kk-collect"): "…" resolves outside the project root …` and exited 1; the same entry with `enabled: false` reached `Spur server listening on …` | HIGH |
| The host advertises `react`, `react/jsx-runtime` and `react/jsx-dev-runtime` (plus `react-dom`, `react-dom/client`, `react-router`, `react-router/dom`) at React 19.2.1 / ReactDOM 19.2.1 / React Router 7.11.0 | installed `web/board-runtime.json` | Read `node_modules/@gobing-ai/spur/web/board-runtime.json:4-11`; all seven named `web/_astro/board-facade-*.js` assets exist on disk | HIGH |
| The reader answers 400/403/404/405/416/422/503 for the cases this section names | the shipped reader in this repo | `apps/cli/src/board/reader.ts:207,217,296,414,488` and the per-status tests in `apps/cli/tests/board/reader.test.ts:177,189,202,266,326,371` | HIGH |
| `GET /api/runs/:runId/progress` answers 404 `RUN_NOT_FOUND` once the projection carries an `orphan-row` diagnostic, which is why DAG progress falls back to run-detail action rows | installed bundle: the progress handler guard and `projectWorkflowProgress`'s diagnostic push | Read both in `node_modules/@gobing-ai/spur/spur.js` (0.4.2); the fallback is `apps/cli/src/board/reader.ts:354` | HIGH |

## 1.7 `plugin.json` manifest surface
Product plugins live under kind collections (ADR-009):

| Collection | `kind` | Example |
| ------------ | -------- | --------- |
| `plugins/ingestions/<name>/` | `ingestion` | `plugins/ingestions/karakeep-local` |
| `plugins/generations/<name>/` | `generator` | `plugins/generations/content-gen`, `plugins/generations/image-gen` |
| `plugins/publishings/<name>/` | `publish` | `plugins/publishings/surfdash-pub` |

Default runtime discovery is a **merged multi-root scan** (ADR-012): the package-shipped built-in
tree, `~/.config/kk/plugins` (when present), CWD `./plugins` (when present and not the built-in realpath),
`KK_PLUGIN_PATH` entries, and repeatable `--plugins-path` dirs — low→high priority, a later root
shadowing an earlier `name` (with a `shadowed` diagnostic). `--plugins-root` is the exclusive
single-root override (isolation/tests only) and stays the same scan the old default `./plugins`
performed. Passing a collection directory itself is also valid as a root. `plugins/kk` is the
Claude Code capability plugin and is never discovered as a kk-core plugin.

Every product plugin directory carries a `plugin.json`. Schema:
`PluginManifestSchema` (`packages/kk-core/src/manifest.ts`), a `z.looseObject` — unknown keys are
preserved, not rejected.

| Field | Type | Required | Status | Description |
| ------- | ------ | ---------- | -------- | ------------- |
| `name` | string (min 1) | yes | shipped | Unique plugin name; the argument to `kk executor run` |
| `kind` | `ingestion` \| `generator` \| `publish` | yes | shipped | Selects the I/O data contract via `kindContract(kind)` |
| `entry` | string (min 1) | yes | shipped | Relative path to the executable entry the invoker spawns |
| `version` | string | no | shipped | Informational |

**Spawn seam (shipped).** `pluginEntryCmd` (`apps/cli/src/invoke.ts:125`) runs `.ts`/`.js` entries under
`bun`; any other `entry` is spawned **directly as an executable** — a non-TS plugin ships a shebang
wrapper as its entire integration seam (e.g. `omni-voice-gen`'s `bin/omni-voice-gen`, which execs
`uv run --project <plugin> python -m omni_voice_gen`). The manifest alone selects the spawn mode; no
`package.json` or runtime registration is required.
| `description` | string | no | shipped | Informational |
| `accepts` | `('brief' \| 'docs')[]` | no | **specified — not implemented** (D) | Generator-only. Declares which input shapes the plugin handles; defaults to both when absent. Lets a mismatch fail at **resolve time** rather than inside the plugin |
| `operations` | `Record<string, { input: 'doc-list' \| 'markdown', output: 'doc-list' \| 'markdown' }>` | no | shipped (0110 I3) | Named non-Result operations the plugin accepts (e.g. podcast-pub `show-notes`: doc-list → markdown). Only declared operations can receive non-`Content` inputs; undeclared array dispatch is rejected pre-spawn |
| `check` | string (min 1) | no | shipped (E93, 0215) | Relative path to the live-readiness probe entry. Present ⇒ `kk plugin check`/`login` spawn it (ADR-032 probe contract, §`plugin check`); absent ⇒ the plugin is `unsupported` for live checks. Resolved to an absolute path on `PluginRecord.check` |

**Resolve-time validation (shipped).** `kk executor run` resolves the manifest, selects the contract with
`kindContract(record.kind)` (`apps/cli/src/invoke.ts:271`), and validates the input file with
`contract.input.safeParse(json)` (`apps/cli/src/invoke.ts:326`) **before** spawning the entry — a
schema violation exits non-zero with `Input schema violation for kind '<kind>': <issues>`.

**Planned extension (feature D).** Once the generator contract widens to `GeneratorInput`
(`{ brief?, docs? }`, at least one), the same resolve-time step also checks the populated keys
against `accepts`. A brief-only input handed to an `accepts: ["docs"]` generator fails with a named
error rather than a silent empty `Content`. **Migration note:** the existing `content-gen` plugin
does *not* survive this change unchanged — its entry must read `{ docs: Doc[] }` instead of a
root-level `Doc[]` array, and should declare `"accepts": ["docs"]`.

**Declared operations dispatch (shipped, 0110 I3).** A publish `Doc[]` input is accepted only when
the manifest declares an `operations` entry with `input: 'doc-list'` — selection is first-match
across declared ops (`apps/cli/src/invoke.ts:311`). No matching op (or no `operations` at all) is
rejected **before spawn** (`Publish plugin '<name>' received a Doc[] array but declares no
doc-list operation; a Content object is required`). A matching op has its `Doc[]` validated with
`DocListSchema`, dispatches, and its `output` form decides completion checking — `markdown` ops
check artifact existence/non-empty only, `doc-list` ops validate the array. Ordinary `Content`
invocations bypass operations entirely and validate against `kindContract('publish').input`/`.output`
as before; a publish whose `Result` parses but carries `ok: false` fails the invocation
(`reported failure: <reason>`, exit 1, artifact kept for inspection, 0110 I6). `--in` and `--out`
naming the same file (dev+ino identity, not path string — 0157 R1) is rejected pre-mutation (0110 I5); the exact `--out` path is unlinked
before spawn, so success always reflects fresh output (delete-or-verify).

### 1.8 `stage` — shipped (F8; task 0133; canonical verb 0275)

`kk stage run <stage> [args…]` runs one stage of the shared workflow stage runner
(`plugins/kk/scripts/kk-workflow-stages.ts`) with positional pass-through, so workflow shell steps
do not re-resolve the script path themselves. Unknown options are allowed and forwarded. The exit
code is the stage's own; a non-zero code throws `CommanderError` (`kk.stage.failed`). The `stage`
group carries no default action: `kk stage` alone prints usage, `kk stage run --help` is the verb
help and `stage run` with no stage is a canonical usage error. The shipped `kk stage <stage> [args…]`
spelling stays a compatibility route: `main()` normalizes it to `stage run …` before Commander parses
(`normalizeStageArgs` in `apps/cli/src/commands/stage.ts`, A22 R2), preserving argv prefixes, the root
`-v`/`--verbose` globals, `--` separators and the order of data/unknown options; no stage identifier
is `run`, so the verb is reserved rather than ambiguous. It is a
first-layer noun **in addition to** `executor` / `plugin` (ADR-011 amendment 2026-09-18). The runner
is resolved by entry identity (task 0178): a **checkout entry** — the source marker
`apps/cli/src/stage.ts` exists and the real package root is that checkout's `apps/cli` — always
executes the checked-in source runner, so a divergent copy staged under `apps/cli/plugins/` (a
gitignored artifact) is never loaded and editing the runner takes effect without restaging; an
**installed entry** keeps its own package-shipped runner regardless of cwd, and the module-anchored
source fallback applies only to a genuine checkout whose package copy is missing. Runner and sidecar
resolution, and the delegated stage names, are in §7.

**Multi-format bundle freeze (G866 R2):**
- `kk stage run freeze-bundle <work_dir> <content_type> <run_id|-> <key>=<path>...`: hashes each named
  `Content` variant exactly as it sits on disk and writes `<work_dir>/4-publish/bundle.json` with
  `path` values resolved against the bundle's own directory, so a bundle and its variants move as one
  artifact. A variant that is missing, not JSON, or not a `Content` payload (no `body` string) refuses
  the freeze before the workflow reports success. Re-freezing the same run keeps the run date it was
  first frozen under, so the bundle's bytes change only when a variant or the run identity does —
  immutability is the digest, never a lock. `-` as the run id derives the identity from the run
  directory's name (the workflow that publishes no engine run id). Schema parity is pinned by
  `apps/cli/tests/multi-format-bundle.test.ts`, which parses every emitted bundle with `BundleSchema`.
- `kk-solo-podcast.yaml`, `kk-video-generate.yaml` and `kk-music.yaml` each gain one `freeze` state
  between their last verifying state and `done`, so podcast, video and song publish through the same
  frozen handover `kk-publish.yaml` consumes. `kk-desk` freezes its own productions in-process
  (`apps/cli/src/desk/freeze.ts`) and now records the item's real `contentType` (`article`, `image`, …)
instead of the hardcoded `article`.

**Daily short-video helpers (D94)**

- `bun plugins/generations/video-gen/src/daily-short-cli.ts plan <dayDir> <YYYYMMDD> <mode> <outDir>`
  joins the daily plans into `short-plan.json`. Modes are `editorial`, `hybrid-pip`, `avatar-single`
  and `avatar-stitched`.
- `bun plugins/generations/video-gen/src/daily-short-cli.ts synth <outDir>` takes the plan,
  `voice.yaml`, `media.json` and `runtime.yaml`. A successful voice and media check yields
  `brief.yaml` and `voice.wav.cuts.json`. Full-screen MuseTalk above 18 seconds batches segments
  of at most 15 seconds in one session. Set `colab.timeoutMs: 2400000` for three 15-second segments.
- `bun plugins/publishings/youtube-pub/src/index.ts --preflight` checks local OAuth configuration
  without network access. It refuses `--in` and `--out` and exits 1 on missing or invalid configuration.

**Video provider names and behavior table (B9 / 0586).** `packages/kk-core/src/video-providers.ts`
(subpath export `@gobing-ai/kk-core/video-providers`, no imports so the Board bundle pulls no Zod)
defines `VIDEO_RENDER_PROVIDERS` and `VideoRenderProviderName`; `VideoRenderProviderSchema` is
`z.enum(VIDEO_RENDER_PROVIDERS)`, and the CLI Media Desk schema, the storyboard handoff, the Board
storyboard options and video-gen all read that one list. `plugins/generations/video-gen/src/provider-table.ts`
owns one behavior row per provider (`VIDEO_PROVIDERS`, exhaustive over the names): modes, GPU default
and refusals, timeout, worker script and support files, Drive needs, failure rule and each provider's own
refusal/missing-setting messages; `GPU_PROVIDERS`, `EDITORIAL_PROVIDERS`, `AVATAR_PROVIDERS` and
`SHIPPED_PROVIDERS` derive from it. The two editorial Colab factories share one prepare path (H3's
provenance rides an optional table hook); avatar providers never fall back.

**Standalone video stages and the `kk-video-generate` workflow (D91, task 0457):**

- The local editorial brief accepts optional `imageCues`, one unique spoken phrase per still
  after the first. Cuts follow the selected clip's word timestamps. See
  [the narration-led short example](../plugins/generations/video-gen/README.md#narration-led-editorial-shorts).
- `kk stage run video-prepare <brief_file> <run_dir> <run_id> [runtime_file]`: resolves an authored
  `brief.yaml` (format → style → brief presentation precedence, `runtime_file` > operator `video:`
  config) into the generator's request at `<run_dir>/<run_id>/request.json`. The run id must be one
  plain path segment, and a run directory that already holds outputs is refused — a retry needs a
  fresh run id, so a stale render can never be read as this run's media. Every refusal (unknown
  preset/key, unreadable media, presenter/GPU mismatch, clip outside the source, `presenterWindows`
  that are unordered, overlapping, zero-length, on a non-`hybrid-pip` format or past the resolved reel
  length) happens before a renderer or GPU exists. Presentation overrides (`captionStyle`, `brandLabel`,
  `cta`, `aiLabel`) resolve brief → style → format → built-in. Shipped styles are `neutral`, `daily-ai`
  and `salty-pilot` (the 咸话咸说 pilot's show CTA, brand chip and always-on editorial chip); `aiLabel: always` draws the `AI生成` chip
  on an editorial (cloned-voice) reel, while `avatar`/`hybrid-pip` force exactly one chip and refuse
  `aiLabel: "off"` by name. `presentation.ctaByPlatform` (0553) holds platform-keyed outro copy
  (`shipinhao`, `xhs`, `bilibili`, `youtube`, `default`); the runtime file's `platform:` selects one and
  each layer resolves exact key → `default` → plain `cta`, with `sources.presentation.ctaPlatform`
  recording the winning selector. The request carries only the rendered text, and a platform key never
  authorises publishing or infers a channel. A brief may carry `clipId` (`C<episode>-<seq>`), which the Content metadata and
  every presenter timing record copy, and a presenter render writes `presenter-timing.jsonl`
  (per-window audio seconds, estimate, measured stage seconds, worker bootstrap/inference) beside its
  `video.mp4`.
- `kk stage run video-verify <run_dir> <run_id>`: proves the MP4 is *this run's* deliverable — the
  Content's `metadata.videoPath` must resolve to `<run_dir>/<run_id>/video.mp4`, the media must not
  predate the run's request, and one bounded `ffprobe` (local protocols, JSON) must report H.264 at
  1080×1920, ~30 fps, an AAC audio stream and a duration within 0.25 s of `metadata.durationSec`.
  `verification.json` is written only after every check passes; any miss exits nonzero.

`plugins/kk/workflows/kk-video-generate.yaml` is the standalone state machine over those stages and
the existing generator: `prepare → render → verify → freeze → done|failed`, with `render` submitting the
generator as a durable external job (`kind: job.await`, `wait: daemon`, §1.16). Vars: `brief_file`,
`run_dir` (the parent of the run's own `<__runId>` directory), optional `runtime_file`, and the
required absolute `works_root`; all paths travel as quoted argv, never as templated command text. The default is local editorial — a GPU provider must be named by the runtime
file or the operator config *and* carry `colab.gpu`, which the brief resolver enforces before
allocation. Outputs land under `<run_dir>/<__runId>/` (`request.json`, `content.json`, `video.mp4`,
`verification.json`). A checkout rehearsal must exercise this source through the checkout CLI
(`bun apps/cli/src/index.ts stage run video-prepare …`) and refresh the bundled plugins first; the
installed `kk` keeps running its own package copy until the package is rebuilt and reinstalled.

**Smart SEO stages and the `kk-smart-seo` workflow (G9, tasks 0281, 0282, 0283, 0284, 0285):**
- `kk stage run seo-preflight <work_dir> <options_file> [run_id] [require_decisions]`: validates options JSON (URL, scope, caps, timeouts), resolves/allocates workspace `.works/kk-smart-seo/<stamp>-<runId>` with create-new semantics (refusing overwrite of existing non-empty directories), records `.spur/run/<runId>-seo-work-dir.txt`, and atomically writes validated `options.json` and `manifest.json`.
- `kk stage run seo-collect <work_dir>`: executes bounded public site collection: connection-pinned public HTTP(S) transport with peer address verification, RFC 9309 robots.txt group matching/crawl delay, bounded non-expanding XML sitemap discovery, streaming HTMLRewriter facts extraction, and atomic artifact emission (`crawl.json` and `evidence/pages/<subjectHash>.json`).
- `kk stage run seo-check <work_dir>`: runs all 52 deterministic assessments across collected site and page facts, writing `checks.json` with explicit status (pass/fail/unknown/not-applicable), category, severity, evidence references, and dated primary sources.
- `kk stage run seo-judge <work_dir>`: dispatches bounded typed Spur catalog evaluations (22 decisions across site, page, pair and keyword catalogs) with compact serialized evidence (<=1800 units), shared call limits and timeout bounds, writing `judgments.json`.
- `kk stage run seo-enrich <work_dir>`: optional measured evidence. `performance` defaults to false, in which case the stage issues **no** provider request. When enabled it calls only the two fixed official endpoints — PSI `https://www.googleapis.com/pagespeedonline/v5/runPagespeed` (`PAGESPEED_API_KEY`) for lab metrics and CrUX `https://chromeuxreport.googleapis.com/v1/records:queryRecord` (`CRUX_API_KEY`, POST body, `PHONE`) for field metrics — over pinned public connections with redirects refused, a 2 MiB response ceiling, at most 3 pages and 12 attempts inside a 300-second stage budget. Lab and field evidence stay in separate collections (lab TBT can never satisfy a field INP requirement); field Core Web Vitals require all three p75 metrics (LCP ≤ 2500 ms, INP ≤ 200 ms, CLS ≤ 0.1) and a missing metric stays `null`/unknown rather than zero. A URL-level field miss records the origin fallback with `scope: "origin"` but never substitutes a passing origin result for a failed URL result. The same stage validates an operator-supplied `visibility_file` (≤ 1 MiB, ≤ 500 rows, `schemaVersion: 1`, matching site origin and locale, valid UTC instant) and writes `visibility.json`; future instants and scope/locale mismatches are hard input errors, while evidence older than 90 days is retained but moved to `excluded` so it cannot drive recommendations. Missing keys, HTTP failures and unusable samples persist `unavailable` entries and exit zero.
- `kk stage run seo-score <work_dir> [new_revision_dir]`: calculates technical and category pass ratios and coverage denominators (null if denominator zero), derives prioritized action items with stable IDs (`SEO-<ruleId>-<subjectHash>`), and writes `audit.json` and `digest.md`; in offline rescoring mode (`new_revision_dir`), copies immutable source inputs into a fresh revision directory with original `runId` and new `revisionId`.
- `kk stage run seo-report <work_dir>`: projects deterministic `report.json` and `report.md` from `audit.json` (and optional validated `narrative.json`), establishing final terminal delivery status (`done` or `partial`).

`plugins/kk/workflows/kk-smart-seo.yaml` is the integrated state machine over those stages (G9, task 0285 — shipped): `kind: state-machine`, version 2, initial `preflight`, the bounded chain `preflight → collect → check → enrich → judge → score → narrative → report`, and terminal `done|partial|failed` with `failed` the sole failure state. Every required stage carries an `action-ok` edge forward plus an `always` edge to `failed`; deterministic steps pass quoted environment data (`kk stage run seo-<stage> "$work_dir"`), never templated shell source, and `preflight` binds the resolved workspace back into `work_dir` with `file.read.into-var` from the run-bound `.spur/run/<runId>-seo-work-dir.txt`. `done` means every requested stage assessed its eligible evidence; `partial` is successful artifact delivery with missing requested evidence (an unavailable optional PSI/CrUX/typed-decision input is never a failed run); `report` selects the terminal from the validated `report.json.status`, while an absent or malformed report routes to `failed`. The workflow passes `require_decisions=true` as preflight's fourth positional argument, so an integrated run additionally proves the four SEO catalogs and their 22 decisions are served and fails with the `decisions.paths` registration pointer when they are not; collection-only stage use and the explicit offline fixture mode stay catalog-optional (consumer setup in §10 of `docs/design/kk-smart-seo.md`). The narrative action is one `agent.run` — fresh session, `timeoutMs: 120000`, `answerFile: <work_dir>/narrative.json`, `onError: continue` and an unconditional edge to `report`, so no revision loop exists. Its §9 schema accepts only the `summary|priorities|limits` headings and the `fact|action|limit` templates, each claim an `evidenceRef` of `{artifact: 'audit.json', jsonPointer}` addressing exactly one record in the matching `/facts`, `/actions` or `/limits` collection of the materialized `audit.json` and bound to that file's sha256 and the run id. Rendering is method-owned, so the agent selects and orders recorded references but cannot introduce a measurement, unit, diagnosis or prediction; an unknown key (including free-prose `text`), unknown id, prototype path, out-of-collection pointer or stale digest rejects the whole narrative, persists `narrative-diagnostics.json` and degrades to the labeled deterministic summary in `report.md` without failing the audit. The surface stays advisory and read-only: no site mutation, no publishing or scheduling step, and no ranking, citation or traffic promise — coverage, unknowns and limits are reported exactly as recorded.

**Smart SEO skill surface (G9, task 0286 — shipped):**

| Capability | Source path | Installed ID |
| ---------- | ----------- | ------------ |
| Fat skill (one entry point) | `plugins/kk/skills/smart-seo/SKILL.md` (+ one-level `references/`) | `kk:smart-seo` |
| Skill references | `plugins/kk/skills/smart-seo/references/{operations,method,seo-geo-sources,narrative}.md` | shipped beside the skill |
| Adapted-rubric attribution | `plugins/kk/references/smart-seo-attribution.md` (task 0281, extended by 0286) | `plugins/kk/references/` |

The skill covers URL intake, preflight/catalog registration, a bounded run, progress from workflow traces, high-severity evidence review, source/unknowns interpretation, the validated narrative, technical/on-page/content/local/ecommerce/international SEO plus GEO explanation, and offline rescoring. It labels observed **measurements** versus **heuristics**, keeps search-indexing, model-training and user-triggered crawler policies separate, states that `vendors/` is reference-only, marks specialist advice as consultation, and promises no ranking or citation outcome. Detail is deliberately in `references/` (the body stays inside repo rule **R44**'s 20,000-byte `SKILL.md` budget — measured 12,201 characters at 0286 implementation); no new slash command, subagent or product plugin kind was added.

**Workflow-level catalogs (task 0317).** Two decisions serve workflows rather than the label pass, in the same `plugins/kk/decisions/` directory: `kk-safety-verdict` (`kk-safety.yaml`; choice `pass|escalate|exclude`, fallback `escalate`) is the daily content-safety machine's publish verdict, consumed by `kk stage daily-safety-verdict` and the `judge -> clean` accept guard (§6, `docs/design/kk-collect-and-daily-voice2.md`); `kk-podcast-outline` (`kk-podcast.yaml`; choice `a|b|c`) is the solo-podcast outline binding the `outline-autopick` state asks under an auto profile (D12 in `docs/design/kk-solo-podcast.md`). Both degrade to a declared fallback with no maker configured, and neither is a substitute for the gate that consumes it: the daily gate stays authoritative on `block`/`revise`, and a solo-podcast fallback row is never treated as a pick. For `kk-safety-verdict` the fallback value and a judged value are handled differently by `publish-valid`, because they mean different things: a JUDGED `escalate` (`source: "model"`) refuses unattended publication (a human has to look), while an ABSTAINED row (`source: "default"` — the maker refused or was unavailable, so nothing was judged) is named on stderr by `kk stage daily-safety-verdict` and leaves the gate's own verdict in charge; 0338 originally admitted both, so a judged escalation could publish under `--skip-review` with no human anywhere. Measured 2026-11-20: fm-local's guardrails refuse safety-report text (7 asks since 11-05, every one `The model refused to answer`), so abstention is a normal outcome here, not an outage.

**Documented consumer setup (no new registration mechanism).** An installed consumer must make the shipped SEO catalogs servable, because `decisions.paths` is the whole search path: resolve the installed KK package root from the running executable (a checkout path is never correct) and **append** `<package-root>/plugins/kk/decisions` to the project's `.spur/config.yaml` `decisions.paths`, preserving every existing entry and maker setting. The catalogs declare `$schema: "@gobing-ai/spur/schemas/decision-catalog.schema.json"`, which Spur resolves through the module tree above the catalog's own directory — satisfied by construction for a global install, and requiring `spur` to stay resolvable from a project-local install; otherwise `decision status --json` reports `loadErrors` and preflight fails. Preflight with `require_decisions=true` fails until the path is registered, naming the missing catalog files/ids and this fix. Superskill exposes no `decisions.paths` merge operation, and the audit never writes user-global configuration (design §10).

**Installed acceptance evidence (0286).** `apps/cli/tests/smart-seo-installed.test.ts` packs `apps/cli` (honoring the `prepack` build), extracts the tarball into a throwaway consumer project in an unrelated temp directory, copies the fixture INPUT out of `plugins/kk/tests/fixtures/` into that project (the tarball deliberately prunes `tests/`), and then drives the real shipped `kk-smart-seo.yaml` with the real shipped stages resolved from the installation alone: preflight fails with the registration pointer, the documented append preserves the pre-existing path and maker mapping, `decision status|show|list` serve the consumer catalog plus all 22 SEO decisions with `catalog` resolving inside the installed package, and the real fixture workflow executes offline (empty `HOME` — no agent executor; provider keys stripped — no maker network call) to its terminal state with `report.json` `status: done`, `coverage.totalRules: 52` and the optional narrative settled as absent/rejected beside the deterministic summary. Isolation is asserted, not assumed: the project's `node_modules` holds only `@gobing-ai/{knowledge-kit,spur}`, the packed helpers import node/builtin or sibling modules only (no ancestor-resolved `linkedom`/`fast-xml-parser`), and no produced artifact contains a checkout path or a `vendors/` reference. Limits of this evidence: it is an offline fixture run over a synthetic one-page fixture, it exercises no live site, no real maker/model answer and no PSI/CrUX provider, and it validates workflow resolution plus catalog registration rather than the SEO accuracy of any finding.

**Remaining validation.** A live site audit, the operator-run acceptance named in design §11, is still outstanding, as is the feature-level verification for G9; nothing above should be read as a verified feature status or as evidence about a real site's search performance.

### 1.9 `store` — shipped (tasks 0206, 0208–0210)

`kk store migrate [--db <path>]` brings the kk SQLite store's schema up to date. It is the first verb
of the first-layer `store` noun, alongside `executor` / `plugin` / `stage`. It resolves the database
path as explicit `--db` → `store.db_path` in the kk config → `.works/kk.db` (a leading `~` expands; a
relative path resolves against cwd; the parent directory is created), applies every unjournaled
migration from `packages/kk-store`'s append-only `KK_MIGRATIONS` list, and prints
`{"db": <path>, "applied": <n>}`. It is **idempotent** — a second run against the same database
reports `applied: 0` from the `__kk_store_migrations` journal, taking no write lock. A failure exits 1
with `kk.store.migrate.failed: <cause>` (a `CommanderError` `main()` maps to the exit code).

The store opens WAL (`PRAGMA journal_mode = WAL`) and `busy_timeout = 30000` on every open, and a
failed migration closes the adapter before rethrowing, so a rejected open never leaks the handle.
`packages/kk-store/src/db.ts` owns that sequence; the noun owns only path resolution and the printed
shape. The schema is created from `defineTable(...).createTableSql`, so there is no hand-written DDL
to drift — see §4 for the package surface and `.spur/rules/boundary/dao-boundary.yaml` for the
ts-db/drizzle confinement rules.

`kk lock acquire --name <lock> --run <id> [--ttl <ms>] [--db <path>]` takes the named
single-flight lock through `LocksDao.acquire` and prints `{"acquired":true}`, or
`{"skipped":"locked","holder":<run>}` — **both exit 0**: a skip is the scheduler's normal overlap
answer, not a failure, and stdout is the lock contract the workflow's guard reads. The claim is
re-entrant for the same `--run`, and a claim older than its recorded TTL is stolen, which is what
covers a crashed holder. `--ttl` defaults to `7200000` (2 h: the observed 20261006 collection ran
~32 min); `kk-collect` pins `--ttl 14400000` (4 h) so a run is never overtaken mid-collect while the
claim still expires inside the 6 h tick cadence — a run killed between `lock` and `release` (a
`spur self serve` restart aborts the tick in the queue, so `release-failed` never runs) then costs one
tick instead of two: with a cadence-sized TTL the next tick reported `{"skipped":"locked"}` and
12 h of collection were lost (2026-11-15).
`kk lock release --name <lock> --run <id>` frees the lock **iff** that run still owns it and
prints `{released}` (`false` when the claim was already stolen or released). Failure exits 1 with
`kk.store.lock.failed: <cause>` — the flag/default/JSON/exit contract is route-independent.

Both verbs come from the single registrar `registerLockCommand(parent, hidden)` in
`apps/cli/src/commands/lock.ts`: `kk lock` registers it visibly and the hidden legacy `kk store lock`
group registers the same verbs over the same SQLite engines (A22 R3). `store lock …` keeps working —
`kk-collect` still shells it — but it is not listed in `kk store --help` and never prints a
deprecation line into machine output.

`kk store ingest --run <id> --in <Doc[].json> --new-ids <path> [--db <path>]` is the collector's
write path: it validates the input against `DocListSchema`, records the run's `collect_runs` row
(`start` → `finish` with the counts, `source_counts` derived from the blended docs'
`metadata.sources[].file` so per-plugin attribution is queryable), upserts through
`ItemsDao.upsertDocs` (one batch, so a rejected write stores nothing) and prints
`{inserted, updated, unchanged}`. `--new-ids` receives
the ids the next label pass must decide: the inserted ids plus the already-stored ids whose content
changed (whose `labels` rows the upsert deleted in the same batch). The DAO reports only the
inserted half, so the invalidated half is derived from the stored `title`/`body` **before** the
upsert — the two fields `content_hash` covers. Failure exits 1 with `kk.store.ingest.failed: <cause>`
and writes no `--new-ids` file.

**The typed item facts and the story key (task 0227, G32 D2/D5).** Ingest moves the deterministic
facts the four dimension scores are pure functions of out of `metadata_json` into typed `items`
columns: `engagement` (the largest finite number in `metadata.engagement`, mirroring the plugin's
`maxEngagement`), `body_chars` (`[...body].length`, counted in code points), `source_tier`
(`curated` for `aihot`, `community` for `rss`/`hackernews`, else `other` — the source-tier bases of
`IMPORTANCE_BASE`), `lang` (`metadata.lang`, else `zh` for a CJK-ideograph title, else `en` for a
Latin one, else NULL) and `domain` (`new URL(canonical_url).hostname`, lowercased, `www.` stripped,
NULL on a parse failure). `itemFacts(doc)` in `packages/kk-store/src/facts.ts` is the one derivation;
ingest fills the columns for every inserted or updated item (an unchanged item is not rewritten —
`content_hash` does not cover metadata), and `ItemsDao.backfillFacts` recomputes them for every row.

The same batch assigns each **inserted** item a `story_id`: the same event under two URLs shares one
story, so tomorrow's selection dedup can drop it. `storyIdForUrls(urls, candidates)` in
`packages/kk-store/src/story.ts` runs **first** on URL identity (0316 R1), where `urls` is the item's
own `canonical_url` plus `outboundUrls(body)`: a candidate matches when the item's body links contain
the candidate's `canonical_url`, or the candidate's body links contain the item's own URL — never on
body-vs-body intersection, so two link roundups citing one page stay separate. That merges the
link-post/primary-source pair whose titles share no token. `storyIdFor(title, candidates, threshold)`
is the fallback for URL-less pairs and tokenizes the title — NFKC + lowercase, a trailing outlet suffix
after ` - ` / ` | ` / `｜` / ` — ` dropped when it is ≤ 30 characters, punctuation/symbols removed,
CJK runs as character bigrams and Latin/digit runs as words — and takes the candidate with the best
token Jaccard at `>= threshold` (ties → earliest `first_seen_at`, then smallest `id`). Candidates are
the items inside `story.windowHours` of `now` plus the docs preceding it in the same batch; both
`ItemsDao.upsertDocs` (ingest) and `ItemsDao.backfillFacts` (repair) run the URL pass before the title
pass, so a twin never waits for a manual repair. A story's id is its earliest member's id, a `null`
match makes the item its own story, and an existing item
keeps the `story_id` it has (a later item never re-roots a story). This is deliberately NOT the
plugin's whole-string character-bigram `titleSimilarity`, which over-merges unrelated English titles.

`kk store backfill-facts [--db <path>]` (task 0227 R4) recomputes the facts for every item and then
the `story_id` in `first_seen_at, id` order, clustering each item only against EARLIER items inside
the window, so clustering stays causal and the earliest member keeps the root. It prints `{updated}`,
the count of rows whose values actually changed, and is **idempotent** — a second run prints
`updated: 0`. Failure exits 1 with `kk.store.backfill-facts.failed: <cause>`.

`kk store label --run <id> --new-ids <path> [--maker <name>] [--mode heuristic|decision]
[--db <path>]` is the labelling pass over the ids the last `ingest` filed: the inserted items plus
the already-stored items whose content changed. Every listed id gets **one observation per (decision,
maker)** (task 0226): the row key is `(item_id, decision_id, maker, run_id)`, so a second maker never
overwrites the first and a rerun of the same run updates in place. Each row carries the mapped
`value` (`score` for the 0–5 dimensions), `maker`, `source` (`heuristic` | `model` | `default`),
`confidence` — the verdict's `HIGH | MEDIUM | LOW` level, never `null` for a row this pass writes —
`run_id` (the `--run` value every row carries), `labeled_at`, and the **raw evidence** the verdict
alone used to drop: `raw_value` (the answer verbatim, before vocabulary mapping), `raw_confidence`
(the model's own 0–1 payload), `reason`, `duration_ms`, `catalog_version` (the catalog's `version`,
`'unknown'` when it cannot be read) and `content_hash` (the item's hash when the answer was made, so
an edit never orphans it). A heuristic annotation is always recorded as its own maker `heuristic`
with `source: heuristic` and `raw_confidence NULL` — whether or not the item was routed — because it
is the baseline every backtest compares a model against. An id the store does not hold is skipped
rather than failing the pass.

`kk store label --replay <selector> --maker <name> [--decisions <ids>] [--window <duration>]
[--db <path>]` re-labels a HISTORICAL pool with another maker (task 0226 R6): the selector is exactly
one of `topic:<profile>` (the profile's pool, compiled exactly as `extract` compiles it, with no
exclusion), `run:<collect-run-id>` (`items.first_seen_run` or `last_seen_run`) or
`since:<n><s|m|h|d>` (`first_seen_at` within the window). Every selected item is routed in decision
mode for the selected decisions (default: the whole catalog) and **only** the maker's observations are
written — no heuristic row, and no other maker's row is created, updated or deleted — under the run id
`replay-<epoch-ms>`. stdout is `{replayed, labeled, consults, consultMs, refused, run}` — `replayed`
counts items ATTEMPTED and `labeled` the rows WRITTEN, and `refused` maps `"<decision>@<maker>": n`
for answers outside the decision's vocabulary or level range (task 0317: an off-ladder answer
previously left no trace, so 27 attempts silently produced 6 rows). A selector matching 0 items
prints `replayed: 0` and exits 0. `--replay` is mutually exclusive with `--new-ids` and requires
`--maker`; either violation exits 1.

Labelling is **heuristic-first**. The **eight** decisions come from `plugins/kk/decisions/kk-items.yaml`,
registered through `decisions.paths` in `.spur/config.yaml` and served **in-process** by
`@gobing-ai/ts-ai-decision` (`apps/cli/src/decision-hub.ts`, task 0317 R8) — the package spur's own
`spur decision run` wraps. One warm maker serves the whole batch and `dispose()` releases it; the
catalog, the maker routing (`decisions.makers[<id>]` → `decisions.maker` → the catalog's own) and the
2000-character evidence bound match the subprocess path, which stays for one-off callers
(`apps/cli/src/itc-decision.ts`):
`kk-item-category` (MECE choice, fallback `non-ai`), `kk-item-quality|importance|urgency|impact`
(0–5 score rubrics, fallback `2`), and the three judgment decisions added by task 0229 —
`kk-item-china-politics` (0–3, fallback `3`), `kk-item-sensitivity` (0–3, fallback `1`) and
`kk-item-audience` (choice `general | practitioner | researcher`, fallback `general`). `LABEL_DECISIONS`
in `apps/cli/src/commands/store.ts` is the ONE table they live in: it carries each id's `kind` and its
choice vocabulary or level count, and `decisionValue` validates every answer against its own entry (a
choice label must be in vocabulary; a score decision answers a position on the rubric's level axis
in `[0, levels-1]`, and kk stores `String(Math.round(score))` as `value` while `raw_value` keeps the
exact answer; out-of-range positions and non-numbers are refused and counted under `refused: {"<decision>@<maker>": n}`, task 0240). The keyword heuristic stays the plugin's: `kk store label` calls
`kk executor run episode-plan-gen` with `EPISODE_PLAN_MODE=label`, which annotates **every** input Doc
(`metadata.category`, `metadata.scores`, `metadata.needs_model`) with no cap, dedup or filter, so
`apps/cli` imports no plugin source. In `heuristic` mode (the default) only items the heuristic files
`non-ai` while seeing an AI signal are routed to the hub, inheriting `.spur/config.yaml`
`decisions.makers`/`decisions.maker` unless `--maker` is explicitly passed; `--mode decision` routes
every item. The heuristic's five keep that routing, with one exception (task 0317 R2): the four
**graded** dimensions (`quality`, `importance`, `urgency`, `impact`) are consulted only in
`--mode decision`, because no kk consumer ranks on them — `planEpisode`'s `planScore` reads source,
relevance and engagement, and the outcome join in `scripts/decision-signal-report.ts` shows no
published-vs-dropped separation — so a collect run no longer pays ~4 model calls per item for scores
nothing reads. `--mode decision` remains the A/B surface that fills all eight. The three judgment
decisions have no heuristic signal, so they are consulted for **every** labelled item in both modes
and their consults count in `consults`/`consultMs`. Before
consulting, the **china-politics keyword prefilter** (0229 R4) scans the title plus the first 200
characters of the body, case-insensitively, for `store.labels.china_politics_terms`: on a hit it
writes a `kk-item-china-politics` observation with maker `keyword` (never `heuristic`), source
`heuristic`, value `3` and reason `keyword:<term>`, and the model is STILL consulted so a backtest
keeps both rows. A result
with `source: default` (`no-backend`, `timeout`, `error`, `low-confidence`), an out-of-vocabulary value
or a hub rejection (unknown decision id, input outside the declared contract) stores the **heuristic
value** with `source: default`: the pass exits 0 and a collect run never fails on labels. stdout is `{verdict, confidence, labeled,
model, fallback, consults, consultMs}` — `model` counts the `source: model` rows and `fallback` the
`source: default` ones, while `labeled` is every row written (the heuristic baseline included).
`consults` counts the `spur decision run` invocations the pass attempted and `consultMs` sums their
reported `durationMs` (the decision backend does not report token usage), both observable without
parsing `decision_logs`. The scratch under `<new-ids dir>/label/` (beside the store database for a
replay) is removed on the way out. Usage errors (a missing or malformed `--new-ids`, an unknown
`--mode`, a malformed replay selector, a missing `--maker`) exit 1 with
`kk.store.label.failed: <cause>`.

**The label config and the current label (task 0226 R3/R4).** `packages/kk-store/src/config.ts` owns
the ONE kk config reader, `readStoreConfig(configFile?)`, returning
`StoreConfig { dbPath?, labels: { priority, decisionPriority, minConfidence }, story: { threshold, windowHours } }`;
`readStoreDbPath`
(and, in turn, 0227's story keys and 0229's profile gate) reads through it. The keys are
`store.labels.priority` (maker names, best first; default `['*', 'heuristic']`, where `'*'` matches
any maker at its own position), `store.labels.decisions.<id>.priority` (optional; replaces the global
list for that decision id — `kk-item-china-politics` defaults to `['keyword', '*', 'heuristic']` when
the operator sets none, so the keyword hit is a hard floor and a non-hit falls through to the model),
`store.labels.china_politics_terms` (a non-empty string array, default the built-in top-leader and
central-institution list — `习近平`, `总书记`, `中共中央`, `政治局`, `中南海`, `党中央`, `Xi Jinping`,
`Politburo`, `Zhongnanhai`; never a generic term like `中国`/`China`/`Beijing`, because the prefilter
only ADDS exclusions) and `store.labels.min_confidence` (a number in `[0, 1]`, default `0.8` —
ADR-125's threshold, which is why the item-label catalog's own `minConfidence` is now `0`: every raw
answer is accepted and stored, and the threshold gates only which stored observation is current). A
missing, unreadable or unparseable file yields the defaults; a key that is PRESENT with the wrong type
or outside its domain throws `StoreConfigInvalidError` naming it, because a silently defaulted
priority or threshold changes which labels are current and therefore which items a topic pool holds.
The **story keys** (task 0227 R3) are `store.story.threshold` (the Jaccard a candidate must reach, a
number in `(0, 1]`, default `0.6`) and `store.story.window_hours` (the candidate window, a positive
integer, default `72`); ingest and `backfill-facts` read them through the same
`readStoreConfig`, under the same fail-loud rule.

One CTE builder, `labelsCurrentSql(policy)` in `packages/kk-store/src/dao/labels.ts`, defines
`labels_current` — one current row per `(item_id, decision_id)` — and every read uses it:
`ItemsDao.selectByProfile`'s joins, `ItemsDao.labelsFor` and `LabelsDao.currentFor(itemIds, policy)`.
A row is eligible when its `content_hash` is the item's CURRENT hash, its `source` is not `'default'`
(a degraded row is not a label), a `source 'model'` row clears `min_confidence`, its maker is in the
effective priority (or matched by `'*'`), and — for a `run_id` starting `replay-` — its maker is
listed BY NAME: `'*'` never admits a replay row, and an unlisted maker is filtered out in `WHERE`
rather than ranked last. Kept rows rank by priority position, then the latest `labeled_at`, then the
greatest `run_id`; row 1 wins. So under the default policy a model answer outranks the heuristic
baseline it was compared against, a below-threshold model answer is stored but never current (and
where it is the only row, the pair simply has no current label — fail-closed), a migrated v1 model
row and a new model row with NULL `raw_confidence` are both non-current (while a migrated heuristic
row at the same content hash remains current), and no replay can
displace production selection. There is no SQL VIEW (`bun:sqlite` ships window functions).

**The confidence level (G31 R14, task 0213).** Every verdict this surface emits carries exactly one
level from the closed `HIGH | MEDIUM | LOW` enum — the same vocabulary the judge-verdict gates use,
in one contract rather than a fourth mechanism. The model's
numeric 0–1 confidence is **mapped into the enum at this boundary** (`labels.confidence`) while the
payload itself is kept beside it in `raw_confidence` (task 0226, so a backtest can re-rank without a
new model call): `HIGH` at `>= 0.8`, `MEDIUM` at `>= 0.5`, `LOW` below it, and `LOW` for a
keyword-heuristic row, a degraded `source: default` row or a model answer whose payload carried no
number or a value outside the documented `0`–`1` range (non-finite included — the payload is untrusted
JSON, so an unreadable one fails closed rather than minting a confident level) — only a model answer with evidence can earn more than `LOW`, and a missing level is never
stored as `null` or silently defaulted. `min_confidence` is NOT part of this mapping: it gates
`labels_current` eligibility only. `labelConfidence(source, confidence)` is that mapping and `verdictConfidence(levels)` is
the pass's own level (the weakest among its rows, `LOW` for an empty pass), both exported by
`@gobing-ai/kk-store`. `labels.confidence` is declared `text` and holds exactly one of
`HIGH | MEDIUM | LOW` — migration `0002` adds it as `TEXT` so a migrated database converges on a
fresh one — and `labels.score` remains the separate 0–5 rubric value. The pass prints its verdict as `verdict: PASS` plus that level, which is what the
`kk-collect` `label` guard reads — through the same confidence-aware `jq` filter the judge gates use,
so a `PASS` whose level is missing or outside the enum reads as `PASS!`, is refused by name
(`kk-collect.label.confidence-refused: verdict '<v>' carries confidence '<c>', not HIGH|MEDIUM|LOW`)
and fails the run through `release-failed` instead of being read as a pass. Proof:
`plugins/kk/tests/verdict-confidence.test.ts` executes the REAL guard string over fixture verdict
lines (artifact `.spur/run/verdict-confidence/summary.json`); `apps/cli/tests/store-label.test.ts`
proves the producer half against a temp store.

`kk store extract --topic <t> [--window 24h] [--limit <n>] [--include-selected]
--out <Doc[].json> [--db <path>]` is the read path an episode workflow starts from — the answer to
"which stored items belong in this topic's pool?". The topic names a **profile file**
(`plugins/kk/decisions/extract/<topic>.yaml`), resolved from the working checkout first and the
installed package's own checkout second, exactly as `kk schedule render` resolves its templates;
the CLI never spawns a plugin, so extraction neither ingests nor labels (§1.5 stays the only plugin
entry).

The profile shape is `{ topic, where, order, limit }`:

```yaml
topic: ai-news
where:
  kk-item-category: { in: [ai-news, ai-industry, ai-technical, ai-research] }
  kk-item-quality: { gte: 2 }
  kk-item-importance: { gte: 3 }
  kk-item-china-politics: { lte: 1 }
order: [kk-item-urgency desc, kk-item-impact desc, first_seen_at desc]
```

`where` keys are decision ids from the kk item-label catalog (an unknown top-level key, an unknown
decision id, a malformed predicate or a non-positive `limit` exits 1 with
`kk.store.profile.invalid: <cause>`); each predicate is `{in: [...]}` or `{gte|gte: n}`. `order`
entries are `"<decision-id> asc|desc"` or `"first_seen_at asc|desc"`, most significant first, with
`i.id ASC` as the final tiebreak. `limit` defaults to the profile's own cap, or the episode cap
(20) when the profile omits it; `--limit` overrides both.

`packages/kk-store/src/profile.ts` owns `parseProfile` / `compileProfile`;
`ItemsDao.selectByProfile` owns the SQL as one parameterized statement: one `labels_current` join per
`where` key (the CTE above, so only the CURRENT observation for each decision participates),
`i.first_seen_at >= now - --window`, and a topic-scoped story exclusion,
`NOT EXISTS (SELECT 1 FROM selections s WHERE s.topic = ? AND s.story_id = i.story_id AND
s.status IN ('selected','published'))` — so no SQL leaves `packages/kk-store`. The exclusion is
ALWAYS on, scoped to `--topic` (task 0228 R4): an item planned for a run, published or not, never
re-enters that topic's pool, and a story re-reported under a new URL is excluded too. A second topic
is unaffected — one item may serve several. `--include-selected` is the explicit opt-out. A decision
named only by `order` left-joins (an item without that label is sorted, not dropped), while a `where`
decision with no `labels` row excludes the item: its join **is** the predicate. That is the point of
the shipping `kk-item-china-politics: { lte: 1 }` gate (0229 R5): an item with no current
china-politics answer — the model backend was down, or its answer was below threshold — is EXCLUDED
(fail-closed), so the pool shrinks toward safety instead of admitting an unjudged item. Level 0 and 1
clear the gate; level 2, 3 and a keyword-floor hit do not, while the Chinese-AI-industry items the
decision scores 0 stay eligible.

The pool is written to `--out` as `Doc[]` in the fan-in `blended.json` shape — `id`, `title`, `body`,
`sourceUri`, `mediaType` and the stored metadata plus `metadata.labels: { <decision-id>: value }`
(every stored answer for the item) — so `episode-plan-gen` consumes either file unchanged. stdout is
`{count}` and the store is only read (no `items`/`labels`/`collect_runs` writes). An **empty pool**
writes `[]`, prints `{"count":0}` and still exits 0: the workflow conditions on `count`, not on the
exit code. `--window` must be `'<n>s|m|h|d'` and `--limit` a positive integer; every other failure
(an unknown topic, a bad window or limit, an unreadable database) exits 1 with
`kk.store.extract.failed: <cause>`.

**AI-news supply diagnostic (task 0337).** `bun scripts/ai-news-supply-report.ts --db
<existing-path> --config <existing-kk-config> --profile
plugins/kk/decisions/extract/ai-news.yaml --at <ISO-8601-with-offset> [--hours 24,72,168]` is a
repository operator script, not a `kk` verb. The four path/time flags are required; `--hours` is an
optional list of distinct positive integers (default `24,72,168` — 72h is production voice3's extract
window); unknown or duplicate flags fail. It opens the
explicit SQLite path with native `bun:sqlite` readonly access, reads every window in one rolled-back
read transaction, and never migrates, labels, collects, reserves/releases, or calls a model/network.
Missing inputs, an invalid timestamp/config/profile, a non-`ai-news` or expanded predicate contract,
and unavailable required schema exit nonzero with no partial JSON.

stdout is one version-1 JSON document: `version`, `at`, `dbPath`, `profilePath`, the parsed
`profile`, the effective label `labelPolicy` (never the full config), `windows`, and `limitations`.
Each window carries cumulative `seen → category → quality → importance → moderation →
reservationExclusion → cap` gates with item, distinct non-null-story, null-story-item and removed
counts; `cappedItemIds` matches `ItemsDao.selectByProfile` for the same inputs. `sources` partitions
items once by stored source, trimmed UTF-16 body bucket (`<300`, `300..1499`, `>=1500`) and effective
quality-label maker. `labelCoverage` distinguishes `current` (the shared `labels_current` answer),
`staleOnly` (observations exist but none has the item's current hash) and `missing` (every other
no-current case, including policy-rejected current-hash rows). `blockedStories` counts distinct
fully profile-eligible stories before reservation exclusion: `published` wins over `selectedOnly`;
dropped and other-topic selections do not block AI news. The cap is not total eligible supply, body
length is not a quality judgment, and downstream QC/duration survival is outside this report.

**The topic-scoped selection ledger (task 0228).** The dedup ledger is the `selections` table —
`(topic, item_id, run_id)` identity plus `story_id`, `workflow`, `rank`, `reason`, `status`
(`selected` → `published` | `dropped`), `selected_at`, `published_at` — replacing `episode_usage`
(ADR-030 amendment, 0225). Three verbs own it:

- `kk store select --topic <t> --workflow <w> --run <id> --in <path> [--restore] [--db <path>]` records the
  run's planned set as `selected` rows. `--in` is a `Doc[]` or an object whose `metadata.docs` is one
  (the QC candidates file); any other shape fails loud. One row per distinct doc id, `rank` the
  1-based input order, `story_id` the item's stored story key, `reason` NULL in voice2. A doc id the
  store does not hold fails loud naming it and writes **nothing** (no partial ledger); an empty list
  writes nothing and prints `{selected: 0}`. Idempotent per `(topic, item_id, run_id)` — a repeat
  writes nothing and never resets a promoted row. stdout is `{selected}`; failures exit 1 with
  `kk.store.select.failed: <cause>`.
- `kk store mark-published --topic <t> --run <id> [--in <path>] [--db <path>]` promotes that run's
  `selected` rows to `published` and stamps `published_at`; `--in` narrows the promotion to the
  listed ids. A run with nothing to promote prints `{published: 0}` and exits 0. Failures exit 1 with
  `kk.store.mark-published.failed: <cause>`.
- `kk store release --run <id> [--topic <t>] [--db <path>]` moves that run's `selected` rows to
  `dropped`, returning its items to the pool — the operator's tool for a failed run. `published` rows
  are never touched: an aired episode must not silently re-admit. stdout is `{released}`; failures
  exit 1 with `kk.store.release.failed: <cause>`.

`kk store stats [--days <n>] [--json] [--db <path>]` is the read-only channel-width report
(2026-10-22): new items per **local** day per `items.source`, over the trailing `--days` window
(default 14), as a fixed-width table with a `TOTAL` row, or `{days, byDay, bySource}` under `--json`.
It exists because a thin day is only diagnosable if you can see *which* channel stopped delivering —
`collect_runs.source_counts_json` is per ingestion plugin, and one dead upstream shows up there as a
missing key, not a number. One SELECT through `CollectViewDao.channelYield`; day and DST boundaries
are SQLite's `localtime`. An empty window prints `no items in the window` and exits 0; a
non-positive `--days` exits 1 with `kk.store.stats.failed: <cause>`.

The retired `kk daily prepare --workflow <w>` named, on stderr, every other run still holding
`selected` rows for that workflow, each with the `kk store release --run <id>` that frees it (R7).
That hint went with the verb (2026-12-02); `kk store release` remains the operator's tool for a
live-but-failed run. A killed launch that cannot clean up itself is reclaimed before the next
generate: `kk news generate` releases the `selected` rows and marks the receipt `failed` for any
same-works-root run whose receipt is still `running`, whose `<workflow>-<run>` lock is gone or
expired, and that froze no bundle (2026-12-26).

### 1.10 `ledger` — shipped (task 0207)

`kk ledger` maintains a per-workflow run ledger at `<works-dir>/<workflow>/ledger.md` (default
`--works-dir .works`), rendered from `spur workflow trace --json` so every workflow — including
future ones — gets authoritative timing and token figures without kk-owned timing files.

| Arg / Option | Type | Required | Default | Description |
| -------------- | ------ | ---------- | --------- | ------------- |
| `--workflow <name>` | string | yes | — | Workflow name; selects `<works-dir>/<name>/ledger.md` |
| `--run <run-id>` | string | yes (`append`) | — | Run id to render |
| `--works-dir <dir>` | string | no | `.works` | Ledger root directory |
| `--work-dir <dir>` | string | no | — | Workflow `work_dir`; source of `<node>.summary.txt` result cells |

- `sync` runs at the first node and writes each run's section; the final-node `append` sees its own
  run still `running` and exits 1 (see `docs/design/kk-collect-and-daily-voice2.md` §7).
- Section shape: `## <startedAt UTC minute> · run <id first 8> · <status> · <XhYmZs> ·
  tokens: <in>/<out> (+<n> unknown)` plus an `<!-- run:<full id> -->` marker. The marker is the
  idempotency key: a run whose marker is already present is never appended twice, and `sync` skips
  it. The file is append-only; `sync` writes at most once per invocation and reports the run ids it
  added in `appended` (`[]` when nothing changed).
- The step table (`| Step | Status | Duration | Tokens in/out | Result |`) groups `events[]`
  entries with `kind: "action"` by `node`, in first-seen order; a node's several actions collapse
  into one row (durations summed), and the row is `failed` when any of its actions failed.
- Tokens are only ever reported figures: a step with no `agent.run` action renders `—`, an agent
  step sums `cost.exact.totals.{inputTokens,outputTokens}`, and any agent action whose `cost.exact`
  is null (including `cost.estimated`-only rows) renders `unknown` for the whole step and increments
  the header's unknown count. Estimated usage is never rendered.
- Result cells: the first line of `<work-dir>/<node>.summary.txt` when it exists (`sync`: newest missing run
  only), else the first failing action's `error`, else `ok`; pipes escaped, cell cut to 120 chars.
- Failures exit 1 with `kk.ledger.<reason>` and leave the ledger untouched: `run.running`,
  `trace.not-found`, `trace.spawn-failed`, `trace.invalid`, `list.invalid`, `write.failed`, and
  `workflow.invalid` for a `--workflow` that is not a flat file stem (`[A-Za-z0-9][A-Za-z0-9._-]*`;
  refused before any spawn, so the ledger can never land outside `--works-dir`).
  `KK_SPUR_BIN` overrides the `spur` binary (tests, non-PATH installs).

### 1.11 `schedule` — shipped (task 0208)

**Daily supervision.** `kk news generate` and `kk news publish` are the supervised entries. The
daily scheduler wrapper under `plugins/kk/scripts/` and the `daily-news:*` / `publish:article`
package scripts it fronted were retired in 0372 (see
`docs/design/content-pipeline-consolidation.md`); the invariants they carried survive in the verbs
and the workflows:

- **Single-flight per workflow and run day.** A launch takes a `kk lock acquire` name scoped to the
  workflow and its run stamp before the preflight and releases it on every exit. A launch that
  finds the lock held by another run says so and exits **6** without touching the incumbent's
  receipt.
- **One executor selector** (0360). Every retry node resolves by role, so a pinned executor that
  dies still has a live second attempt. The preflight probe is a real one-line agent round-trip,
  so a quota-dead executor is refused at minute 0 instead of mid-window.
- **Typed outcomes.** Generation and each publish window write their own receipt, and a run
  distinguishes process failure, interruption, timeout, no-content and incomplete delivery.
  `--unattended` is the scheduled posture: it never prompts, it diagnoses a gated miss, and it
  repairs tier 0 rather than silently dropping a window. SIGINT, SIGTERM and SIGHUP all take the
  failed-cleanup path. Before a launch spawns, it reclaims any same-works-root run whose receipt
  is still `running` but whose lock is gone or expired and that froze no bundle: its `selected`
  store rows become `dropped` and the receipt is marked `failed`, so a killed launch cannot starve
  the next day's pool (2026-12-26).

**Retired operator entries (0372).** `bun run daily-news:generate|publish|live|validate` and
`bun run publish:article` are gone with their scripts. Their replacements:

```bash
kk news generate --publish                          # the 04:30 scheduled posture
kk news publish --window after-generate             # today's bundle -> the first window
kk news publish --window overseas-rss --unattended  # the 07:00 scheduled posture
kk news publish --window cn-peak --unattended       # the 17:00 scheduled posture
```

**Planning caches (task 0338).**
**Planning caches (task 0338).** `daily-plan` and `daily-qc-content` write adjacent SHA-256 cache
fingerprints over decisive input bytes and settings. A changed pool, item cap, QC threshold,
duration floor or driver invalidates the relevant cache. A successful reevaluation removes an old
floor-refusal artifact. Changing the plan after authored downstream artifacts exist refuses with
an actionable error rather than silently mixing those artifacts with a different source plan.

**Primary publication receipts (task 0338).** The retired `kk daily publish-classify` preserved observed
successes when another primary receipt was absent or malformed; `publish-matrix`'s classifier (reached
through `kk news publish`) owns that today. `full` requires exactly one published success for each of
`surfdash-pub` and `podcast-pub`; duplicate or unrelated targets cannot establish it.

**Interrupted send recovery (task 0338).** Podcast create requests use a deterministic UUID
idempotency key over canonical request data and audio content identity, retaining the backend's
existing 24-hour idempotency window. Temporary audio path changes do not create a new identity;
changed content or media does. The Surfdash stage journals an intent before dispatch and records
`metadata.deliveryState: uncertain` when the dispatch has no usable receipt. That state must be
reconciled with the dated remote post before replay; an absent local receipt never proves a remote
send did not happen. Publisher failures are replayable only when their metadata explicitly says
`deliveryState: not-sent`; failures during or after postsurfing are `uncertain`.

**Safety control flow (task 0338; activated November 1).** Primary and fallback safety
producers use distinct states with artifact-contract guards. Review and judge calls have 20-minute
deadlines; remediation calls have 10-minute deadlines. `unattended` defaults to `false`; voice2
forwards `skip_review`. A genuine gate-status `escalate` refuses unattended publication, while a
decision-backend fallback cannot override an otherwise admitted gate. Remediation completion uses
`24-script/<date>_09_safety-revise_attempt.json` plus digest and structural checks, never a Git-diff
requirement on ignored run artifacts. Unchanged remediation still spends the existing bounded
budget before admission-only exclusions are classified.

`kk schedule render <schedule> --platform launchd|cron|grok-bot [--repo <dir>]` prints the scheduling
artifact for a shipped schedule from `plugins/kk/schedules/`, with `{{repo}}` bound to the `--repo`
checkout (default: cwd) and `{{home}}` to the operator's home. `grok-bot` prints a Grok Bot routine
definition instead (task 0343), with `--bot <name>` (required for grok-bot), `--tz <iana>` (default:
the rendering host's zone) and `--cron <expr>` (default `0 4,10,16,22 * * *`; must be 5 fields and
never fire twice within 5 minutes — Grok Bot routines accept >=5-minute intervals). It substitutes
only `{{bot}}`/`{{cron}}`/`{{tz}}` — no credential is bound into routine text; schedules without a
grok-bot template (kk-serve, the publish3 windows) are refused with the ADR-044 sentence.
**Installing it is an operator action** — kk never writes a crontab or a `LaunchAgents` plist, and
never creates the Bot routine; the command's only side effect is the text it prints
(`plugins/kk/README.md` §Schedule documents the install lines and the paste-into-routine step).

`spur self serve` **hosts the scheduler**: the `.spur/config.yaml` `bootstrap.scheduler` jobs (the daily
`kk-daily-ai-voice` tick) are enqueued by the job worker that lives inside the server, so the server
itself is what must be kept alive (2026-10-12). `kk-serve` is that keepalive (task 0265).

Both artifacts also bind `TYPESAFE_API_KEY` from the environment `render` runs in (2026-10-12).
The scheduled workflow labels its items through `kk store label`, which consults the `typesafe`
decision maker for `kk-item-china-politics` / `-sensitivity` / `-audience`; spur keeps that
credential env-only, and an OS-scheduled job inherits nothing from the operator's shell. Without it
every one of those labels degrades to its fail-closed default (`kk-item-china-politics` = 3), the
`ai-news` extract profile's `lte: 1` gate excludes the whole day, and the next daily tick finds an
empty pool and closes as no-content. An unset or empty value renders as the empty string, which
spur reads as "not set", so a keyless render still produces a valid artifact; in the plist the
value is XML-escaped (`&`/`<`/`>`), because one raw `&` makes `launchctl bootstrap` refuse the file.

| Schedule | Platform | Rendered artifact |
| ---------- | ---------- | ------------------ |
| `kk-collect` | `launchd` | plist for `ai.gobing.kk-collect` (`launchd.plist.tmpl`): `StartCalendarInterval` 04:00/10:00/16:00/22:00 local (6 h; sleep coalesces missed fires to one run at wake), `ProgramArguments` = `spur workflow run plugins/kk/workflows/kk-collect.yaml`, `WorkingDirectory` = `--repo`, `EnvironmentVariables` = `PATH` + `TYPESAFE_API_KEY`, stdout+stderr = `<repo>/.works/kk-collect/launchd.log` |
| `kk-collect` | `cron` | `0 4,10,16,22 * * * cd <repo> && TYPESAFE_API_KEY='<key>' spur workflow run plugins/kk/workflows/kk-collect.yaml >> <repo>/.works/kk-collect/launchd.log 2>&1` |
| `kk-serve` | `grok-bot` | refused: `schedule 'kk-serve' has no grok-bot template — cloud routines run store-free, browser-free work only (ADR-044)` — a keepalive server is Mac-local by definition (task 0343 R4) |
| `kk-collect` | `grok-bot` | routine definition (`kk-collect.grok-bot.md.tmpl`): Owner Bot `{{bot}}`, Schedule `{{cron}}` in `{{tz}}`, store-free collect-prepare + fan-in steps pushing `sync/kk-collect/<stamp>.json` to branch `kk-cloud-sync`, ADR-044 missing/stale policy and the `kk store ingest --run cloud-<stamp>` Mac import (task 0343) |
| `kk-serve` | `launchd` | plist for `ai.gobing.spur-serve` (`kk-serve.launchd.plist.tmpl`): `RunAtLoad` + `KeepAlive` true, `ThrottleInterval` 10, `ProgramArguments` = `spur self serve --cwd <repo> --host 127.0.0.1 --port 3003 --no-open`, `WorkingDirectory` = `--repo`, `EnvironmentVariables` = `PATH` + `TYPESAFE_API_KEY`, stdout+stderr = `<repo>/.works/spur-serve/serve.log` |
| `kk-daily-publish3-cn-peak` | `cron` | `0 17 * * *` local (`kk-daily-publish3-cn-peak.cron.tmpl`, task 0334/F09+): `kk news publish --window cn-peak --unattended`, `PATH` + `TZ=America/Los_Angeles`, log `<repo>/.works/kk-news-publish/cn-peak.log`. `kk news publish` derives `work_dir`/`run_date` from the window date. The live/draft matrix is the pinned preset's `cn-peak` rows (ADR-022 amendment), so the entry carries no `--live-channels`; a live row pauses at `send-confirm` only with `--live-confirm`, and every entry line stays free of cron's `%` grammar |
| `kk-daily-publish3-overseas` | `cron` | `0 7 * * *` America/Los_Angeles (`kk-daily-publish3-overseas.cron.tmpl`): `kk news publish --window overseas-rss --unattended` — **yesterday** `run_date`, no live consent (draft/dummy rows only), log `<repo>/.works/kk-news-publish/overseas.log` |
| `kk-daily-ai-voice3` | `cron` | `30 4 * * *` local, task 0334 R1/R6 (`kk-daily-ai-voice3.cron.tmpl`; the schedule name survives the 0369 cut-over, the payload does not): `kk news generate --publish`, `PATH` + `TZ=America/Los_Angeles`, log `<repo>/.works/kk-news-generate/generation.log`. The generation tick: cron only (the DAG has its own review pause, so launchd's fire-and-forget adds nothing). After successful generation, `--publish` launches the `after-generate` publish window |

`kk-serve` is **launchd only**: cron has no keepalive semantics, so `--platform cron` for it exits 1
with `schedule 'kk-serve' has no cron template (expected launchd)` and prints nothing (task 0265 R3);
`kk-collect` keeps both platforms. The two `kk-daily-publish3-*` windows and `kk-daily-ai-voice3` are
**cron only**: cn-peak's `wait-until` node absorbs the hosted-zone offset, the overseas tick and the
04:30 generation tick are plain daily fires, and the generation DAG pauses on its own `review` node,
so none of them needs launchd's calendar-interval or keepalive semantics. `kk-serve` freezes host/port as
template constants and keeps the hand plist's `Label`, so re-rendering replaces the installed agent in
place.

Templates resolve from `--repo`'s own `plugins/kk/schedules/`, falling back to the running
package's copy, so a checkout without the templates still renders. An unknown schedule or platform
exits 1 with `kk.schedule.render.failed: <cause>` and prints nothing — a typo must never emit a
partial schedule.

### 1.12 `bot` — shipped (A22; tasks 0276, 0277, 0305, 0306, 0465, 0466, 0467, 0468, 0469)

Named local browser sessions over the fixed default profile root
`~/.config/kk/browser-profiles` (derived from the OS home directory; no ambient env override
redirects it — A22 R1). The lifecycle lives in `packages/publish-harness/src/{bot,bot-fs,bot-transaction,profile-lease}.ts`
and the CLI registrar `apps/cli/src/commands/bot.ts`; the browser half of the harness is imported
lazily inside the actions, so `--help`, `bot list` and `plugin status` never need installed browser
binaries.

```text
kk bot list [--json]               # one tab-separated row per profile (`--json`: {bots:[…]}):
                                   # name<TAB>cached<TAB>defaultUrl<TAB>identity<TAB>lastLogin<TAB>expires
                                   # (each fact column prints `unknown` when absent)
kk bot login <url> --save <bot> [--plugin <name>]
                                   # headed login; a matched channel adapter saves site-verified
                                   # evidence without a prompt, otherwise operator confirmation (0277).
                                   # --plugin names the channel when several share the bot name or
                                   # homeUrl origin (wechatmp-pub / wechatmp2-pub both declare
                                   # `wechatmp`), which profileName/origin alone cannot settle
kk bot logout <bot>                # deletes that bot's contained profile; prints `<name>\tremoved|absent`
kk bot open <bot> [--login]        # reopens the saved page headed; prints `<name>\tclosed` on close
kk bot refresh <bot> [--headed] [--timeout <ms>] # re-verifies the saved session in place;
                                   # prints `<name>\trefreshed` (0465)
kk bot exec <bot> <url> [curl opts] [--browser-context] # one request with the cached cookies;
                                   # body bytes to stdout/`-o`
kk bot context <bot-or-url> [--json] # learned per-domain site context; browser-free (0469)
kk bot plan <bot> <file> [-o <dir>] [-m <sec>] # runs declarative collection plan under shared lease
kk bot record <bot> [-o <file>] [--include-text] [--url <url>]  # headed session → ordered transcript JSON (0600)
kk bot codegen <transcript> --plugin <p> --operation <op> [--apply] [--receipt-path <path>] [--allow-unredacted]
                                   # rail skeleton to stdout, or <op>-rail.generated.ts with --apply
kk bot replay <bot> <transcript> [--submit] [-o <dir>] [--submit-text <text>] [--file <path>] [--allow-unredacted]
                                   # headed replay, stops before the submit step; screenshot + replay.json
```

- **Recorded rails (2026-11, ADR-038 amdt):** `record` opens the bot's saved profile headed under one
  lease at its saved default page (`--url` supplies one for a profile made by a channel login script,
  which saves none; without either it exits 1) and writes an ordered transcript of navigations, clicks, keystrokes, file choices and mutating
  JSON responses. Selector resolution is ranked (`data-testid` > `name` > exact `aria-label` >
  `role`+exact text > exact text > structural path), never reads a class name, drops invisible targets
  and reports a multi-match as `ambiguous` rather than narrowing it. Typed text is
  `{redacted: true, length}` unless `--include-text`; secret-shaped response keys become
  `"<redacted>"`; headers and cookies are never written; SIGINT/SIGTERM close the context, flush the
  transcript and exit 130/143, so no lease marker survives.
- `codegen` aborts (exit 1, naming the step) on an ambiguous or structural-only step, and emits its
  receipt as a `page.waitForResponse` matcher armed before the submit click, reading the id from the
  recorded response — never from rendered text. The receipt is the last post-submit response on an
  endpoint the submit introduced (one that never fired before it), so neither an earlier upload nor a
  polled endpoint (x `HomeTimeline`, Threads `graphql/query`) is picked; no candidate yields an explicit `TODO receipt` plus a stderr warning. `--apply`
  requires `--plugin`/`--operation` to be lowercase slugs and `plugins/publishings/<p>/plugin.json` to
  exist under the cwd (run it from the repo root); otherwise it exits 2 and writes nothing.
- `replay` stops before the submit click unless `--submit`; it opens the transcript's `startUrl` when the
  recording has no leading navigate step, waits up to 15 s per step for a reachable target to render, then fails
  the run when the step does not resolve exactly one visible node outside `[aria-hidden="true"]`/`[inert]`
  (the recorder drops those targets too). Its per-step screenshots plus `replay.json` are the evidence a channel
  repair cites. `replayBot(…, { refTarget: { registry, refs } })` (0468) lets a caller act on a **click** step by
  snapshot ref instead of its recorded selector: the ref resolves frame-aware through `bot-snapshot` and the click
  lands on its page coordinates (the only way to reach an element inside a cross-origin iframe). A transcript with
  nothing mapped replays exactly as before, and a ref that no longer resolves stops the run with its own row.
- `rail-transcript-header` (`.spur/rules/structure/rail-transcript-header.yaml`, checker
  `scripts/check-rail-transcripts.ts`) requires every `plugins/publishings/*/src/*rail*.ts` and
  `*flow*.ts` to carry `// transcript: <path>` or `// transcript: none — <reason>`. Detail:
  [kk-bot-record-codegen.md](design/kk-bot-record-codegen.md).

- **Recovery contract (2026-11, ADR-050):** a profile is repaired, not abandoned. A `SingletonLock`
  naming this host and a pid that no longer exists is reclaimed (the three `Singleton*` entries are
  removed) instead of refused; a launch that dies inside startup with Playwright's bare "browser has
  been closed" quarantines `Default/Sync Data` to `Sync Data.broken-<stamp>` and relaunches once; a
  launch that still dies raises an error naming the profile directory and the manual repair. `login`
  announces the window and its deadline before blocking, so a wait is distinguishable from a hang.
- `list` enumerates direct, non-symlink profile directories, including legacy directories listed
  with `unknown`; an absent root is an empty success. The three fact columns are appended after the
  A22 three (positional parsers of `name/cached/defaultUrl` keep working): `identity` (the account
  label an adapter reported), `lastLogin` (profiles saved before 0305 recorded it fall back to the
  `bot.json` mtime — metadata is only ever rewritten by a successful login) and `expires`
  (estimated: earliest persistent httpOnly cookie expiry seen at login). It never inspects cookie
  databases or launches a browser.
- `login` validates the name (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`) and URL (http/https only, no
  embedded credentials, fragments stripped) before any filesystem or browser effect, works on an
  isolated staging profile under `~/.config/kk/browser-transactions/<name>-<uuid>/stage` while
  holding the shared lease, and promotes atomically via same-filesystem rename with a restorable
  backup. Generic sessions persist only origin+pathname as `defaultUrl`; the supplied URL is
  navigation input and is never echoed into failures or logs. Both login paths record the session
  facts at promotion (0305): `lastLoginAt`, `expiresAt` (earliest persistent httpOnly cookie
  expiry — an estimate, never a readiness claim) and, on the adapter path, the verdict's `identity`.
  A refused/cancelled login writes nothing, so previous facts survive; invalid adapter values are
  dropped rather than failing the login. Bot-mode channel login (`--url` given) runs through the
  package's `withProfilePage` so the facts are read after the readiness predicate passes and before
  the guaranteed context close — same single headed launch as `loginWithProfile`, which stays the
  non-bot path.
- `logout` deletes only the owned, inactive, contained profile directory behind the shared lease
  (`~/.config/kk/browser-leases/`); an absent bot is idempotent success; symlinked profiles are
  refused, never followed.
- `open` reuses the saved default URL and profile headed and stays until the context closes; it
  never invents a session for a missing, legacy or corrupt profile; `--login` completes the same
  login/save transaction and then reopens.
- `refresh` (`kk bot refresh <bot> [--headed] [--timeout <ms>]`, 0465 R1.1/R1.2) re-verifies the
  saved session in place and prints `<name>\trefreshed`; the same discovery rules bind a channel
  adapter, which then runs its own `check` probe (`--profile`, plus `--headed`/`--timeout` when
  asked, and **no** `--url`), so the channel owns the readiness predicate and its automation rate
  guard — an XHS 2 h cap refuses without spending budget here. Unbound bots get a generic
  `--headed`-optional navigation of the saved page with sign-in-wall and empty-jar heuristics. On
  success the existing `storage-state.json` is re-captured (by the adapter's own check when one is bound, E99) and `bot.json` gains
  `lastRefreshedAt` (+ the observed `expiresAt`, when one qualified); a refused, expired or
  rate-blocked session exits 1 with `kk bot login <url> --save <bot>` guidance and leaves both
  files byte-unchanged, and a legacy metadata-free profile never gains a `bot.json`. `--timeout`
  must be a positive integer number of milliseconds (anything else exits 2). An `open` window
  writes the same facts back through a debounced (1500 ms) in-session snapshot — a `close` listener
  fires after Playwright closed the context, where `storageState()`/`cookies()` throw — flushed
  before the lease is released, and an aborted open leaves both files untouched.
- Scheduled upkeep (0570, E99): `.spur/config.yaml` runs `kk-session-shipinhao` (`15 */4 * * *`) and
  `kk-session-refresh` (`15 4,16 * * *`: weibo, threads, linkedin); neither notifies. `kk-session-evening`
  (`0 21 * * *`) runs `bun scripts/session-evening-check.ts`: silent with exit 0 when every login lasts
  until 04:30, else one macOS notification, one `kk bot login …` line per channel on stdout, exit 1.
  Listing rules: `docs/design/kk-session-durability.md` §4.
- Channel binding (0277): a publish **or ingestion** plugin may declare `browserSession
  {profileName, homeUrl?}` (ingestion added by 0346); the `check` probe entry stays mandatory. This is
  the whole of the ingestion integration — the `kk bot` command set, flags, output and exit mapping are
  unchanged, and no `kk-collect` or fan-in code moved.
  Selection order is the saved `pluginName` (an unavailable or non-session adapter refuses rather
  than falling back), then a unique declared `profileName` equal to the bot name, then a unique
  literal `homeUrl` origin; ambiguity refuses and no match stays generic. A bound adapter runs the
  plugin's own `login` in bot mode (the parent supplies `--url`, so the adapter may write only
  within the leased staging profile) and persists only the verdict's canonical, plugin-owned
  `defaultUrl` — never the operator's URL, its query included.
- `exec` sends exactly one request through the bot's cached cookie session (0306): a **headless**
  persistent launch under the shared lease, so `BrowserContext.request` attaches only the cookies the
  browser itself would for that URL — nothing is exported from the profile and adapter special state
  (storage-state reinjection, storage tokens) is not emulated. The name is validated and the URL must
  be http(s) with no embedded credentials; unlike `login`, the URL is **sent as given** (query kept,
  a fragment never reaches the wire) and `normalizeBotDefaultUrl` is not used. The profile directory
  must already exist — `exec` never creates one, `bot.json` is not required, and a missing profile
  fails with `kk bot login <url> --save <name>` guidance (exit 1). The curl option subset is
  `-X/--request` (default `GET`, or `POST` when `-d` is given), repeatable `-H/--header`
  (`Name: value`, split on the first colon, trimmed; a repeated name is joined case-insensitively with
  `, `, or `; ` for `Cookie`), `-d/--data` (a literal, or `@file` read raw with
  no newline stripping), `-o/--output`, `-i/--include`, `-L/--location` (otherwise
  `maxRedirects: 0`, so a 3xx comes back as-is), `-f/--fail` and `-m/--max-time <seconds>`
  (milliseconds for Playwright; without it the 30 s request default applies — a bounded lease hold).
  Anything else, a header without a colon or an empty name, and a zero/negative/non-numeric
  `--max-time` and the stdin form `-d @-` are usage errors (exit 2); an unreadable `@file` is operational (exit 1). The whole
  body is buffered in memory and written as bytes: stdout via `process.stdout.write`, or the `-o`
  file — never the line-oriented `consoleOutput` seam, which would append a newline and mangle binary
  content. `-i` prefixes `HTTP <status> <statusText>` (Playwright exposes no protocol version) and one
  `Name: value` line per response header, then a blank line, written wherever the body goes (stdout, or the `-o` file, as curl does); `Set-Cookie`
  values print as `<redacted>`. Any HTTP response exits 0; `-f` with status ≥ 400 exits 1 with the body
  suppressed (no `-o` file is created unless `-i` has a header block to write).
  Playwright fetch/body errors are wrapped so the operational line carries the error class and a
  URL-stripped detail (any http(s) URL, including a `-L` redirect target, prints as `<url>`) — the request URL (its query can carry a token), cookie values and bodies never
  print. Out of scope: `-F`, `-b/-c`, `-u`, `-x`, `--retry`, `-k`, `--compressed`, streaming,
  adapter special state.
- `exec --browser-context` (0466 R3.1) runs the request with the **page's own `fetch()`** instead of
  `context.request`: the page navigates to the request's origin first (replaying `storage-state.json`
  when the profile has one), then `page.evaluate()` fetches with `credentials: 'include'`, so the
  site's cookies, `localStorage` tokens and fetch fingerprint apply. Status, headers and the body are
  returned with binary fidelity — the response `ArrayBuffer` crosses Playwright's JSON boundary as
  base64 and is decoded back into a `Buffer`, and a `-d` body is base64-encoded the same way. The
  trade-offs are CORS (the request is subject to the page's origin policy) and `followRedirects:
  false` mapping to `redirect: 'manual'`, where a browser hides a manual redirect's status (`0`); the
  default `context.request` path is unchanged and stays the right choice for those cases. Failures
  keep the same URL-free detail contract.
- `kk bot context <bot-or-url> [--json]` (0469, A26) reads the operator's **learned site context** and
  is browser-free by contract: the target is a saved bot's `defaultUrl`, a direct http(s) URL, or a
  bare hostname, and nothing here imports Playwright. Context is declarative data under two roots
  (ADR-042): the project overlay `<cwd>/.kk/site-context/` wins over `<home>/.config/kk/site-context/`,
  and `.works/` is never a source. Each domain directory holds `site.json`
  (`{schemaVersion: 1, domain, match?: 'exact'|'subdomains', notes?: string[], recipes?: Record<string,string>}`)
  plus `notes/<name>.md`; a note path is exactly two segments and must resolve inside its own domain
  directory, so a symlink, a `..` escape or an oversized note (64 KiB) is a `persistence` failure
  rather than a read. Matching is exact by default and `*.domain` with `match: 'subdomains'`; ties go
  to the project root, then the exact domain, then the longer domain. An absent root or an uncovered
  host is an empty success — `--json` prints `context: null`, text prints `<host>\tnone`.
- **`@gobing-ai/publish-harness/bot-snapshot`** (0467, A25): `captureStructuredSnapshot(page, {maxNodes?,
  maxBytes?, maxFrameDepth?, registry?})` renders a bounded, deterministic accessibility tree — one
  `[frame <depth>] <origin+pathname>` header per frame, then `<ref> <role> "<name>"` lines — reading
  each frame through its OWN CDP session, which is what lets a site-isolated (OOPIF) iframe
  contribute. `PageRefRegistry`/`RefMap` keep a ref stable while `(frameId, backendNodeId,
  documentId)` is unchanged and retire it when the frame's `loaderId` moves on; `parseRef` accepts
  `@3`, `ref=3`, `e3` and `3`; `resolveSnapshotRef(page, ref, {registry})` verifies the document and
  returns page-level centre coordinates (frame nesting offsets included) that a real mouse click can
  use. A same-process iframe shares its parent's renderer, so it is read from the ancestor session
  scoped by `frameId` rather than refused.
- **Library seams added in 0466** (harness only, no CLI verb):
  `clearScopedBrowserState(context, { origin?, cookie? })` clears ONE origin's storage
  (`Storage.clearDataForOrigin`, default subset `cookies,local_storage,session_storage,cache_storage,service_workers`)
  and/or ONE cookie (`Network.deleteCookies`), so a single-site reset never wipes the profile jar —
  the browser-wide `Network.clearBrowserCookies`/`Network.clearBrowserCache` are never sent, and an
  unscoped request (no origin, or a cookie with no domain/url) is a usage error. `withPageGuard(page,
  operation, fn, { timeoutMs?, dismissDialogs? })` races one page operation against a deadline
  (default 15 s): a modal dialog is always dismissed and then rejects with `PageDialogError`,
  a deadline loss stops the page loading (best-effort CDP `Page.stopLoading`) and rejects with
  `PageUnresponsiveError`, and both are `BotError('browser')`. `kk bot exec --browser-context` and
  `kk bot refresh` (generic path) already run under it.
- `plan` executes a declarative collection plan through the bot's cached profile (0346, ADR-038 amdt):
  `kk bot plan <bot> <file> [-o/--output <dir>] [-m/--max-time <seconds>]`. The name is validated,
  the profile must exist (missing profile fails exit 1 with login guidance), and `<file>` must be a readable
  JSON file declaring a valid `BotCollectionPlan` (missing, unreadable, or malformed JSON exits 2 as usage error).
  It runs in a single headless persistent context under the shared profile lease (`runBotCollection`).
  When `-o <dir>` is supplied, the directory is narrowed to `0700`, each artifact body is written as a `0600`
  file `<NN>-<id>.txt` (`NN` = zero-padded artifact index, unsafe id characters → `-`), and the summary JSON
  (`{ok, steps, artifacts[]}` with each artifact's `file` instead of its body) is written `0600` to
  `<dir>/result.json` and echoed to stdout. When `-o` is omitted, the full JSON result including bodies is printed
  to stdout. Failures write no file and print only the `kk.bot.failed:` contract line. `--max-time` bounds the
  whole-run timeout in seconds (0 < s ≤ 600, fractions rounded to ms; zero, negative, non-numeric or above 600 exit 2).
  Fail-closed exit mapping: exit 0 on success; exit 1 on operational failure (`authentication`, `empty`, or `browser`);
  exit 2 on usage error (`usage`).
- Exit contract: validation/usage failures print `kk.bot.failed: <detail>` to stderr and exit 2;
  operational failures exit 1 with the same contract line (`BotError.code === 'usage'` maps to 2).
  Profiles use owner-only 0700 directories and 0600 metadata (`bot.json`: schemaVersion,
  defaultUrl, optional pluginName, authenticationEvidence, optional
  lastLoginAt/expiresAt/identity/lastRefreshedAt — all additive, so schemaVersion stays 1 and stored
  values must be usable when present).
- Packaging: `playwright` is an explicit runtime dependency of `@gobing-ai/publish-harness`
  (catalog pin) and is excluded from the CLI bundle (`--external playwright`), so the installed
  CLI's help/list/status paths run without browser binaries.

Channel descriptor integration and site-verified login evidence are task 0277; the caller/recipe
migration review is task 0278.

### 1.13 Rendered collection runner — shipped (0346, ADR-038 amendment 2026-11-09; snapshot/ref steps 0468)

`@gobing-ai/publish-harness/bot-collection` exposes the collection substrate as both a typed TypeScript library function and the canonical `kk bot plan` CLI command:

```ts
runBotCollection(profileName: string, plan: BotCollectionPlan, options?: BotCollectionOptions): Promise<BotCollectionResult>
```

- **Plan (frozen, JSON data).** `steps[]` of `request | navigate | wait | click | scroll | extract`
  (each with a safe `id`), optional `responses[]` captures (`{id, origin?, pathPrefix}`) and an optional
  whole-run `timeoutMs`. Steps run sequentially in declaration order in one headless persistent
  context; a plugin generates the list in its own code — there is no URL templating, output-schema
  mapping, pagination engine, politeness policy or JavaScript-callback surface.
- **Snapshot extraction and ref targets (0468).** `extract` also accepts `format: 'snapshot'` (no
  `selector` allowed): it captures a structured snapshot (0467) into a `kind: 'snapshot'` artifact and
  fills the run's single `PageRefRegistry`. `wait` and `click` take **exactly one** of `selector` or
  `ref` (`3` or `@3`); a `ref` resolves through `bot-snapshot`, so a click lands on the element's
  page coordinates inside its frame. Refs survive from the `extract` to the later steps of the same
  run and are retired when the frame navigates. Declaring both targets (or neither) is a `usage`
  error before any side effect, and selector-only plans are unchanged.
- **Defaults and limits.** 30 s per step, 120 s whole run (max 600 s), 5 MiB per artifact, 20 MiB
  aggregate, 100 artifacts. A per-step timeout is clamped to the remaining run budget. The post-read
  caps bound what we return, not upstream Playwright buffering.
- **Validation before side effects.** The whole plan is validated (ids unique across steps and
  captures in `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`, http(s) credential-free URLs, exact capture origins,
  absolute `pathPrefix` without query/fragment) before the profile is checked, the lease acquired or a
  browser launched. A plan declaring no request/extract step and no capture is `usage`.
- **Ownership.** One lease acquisition and one launch per call; the profile must already exist
  (`not-found` with `kk bot login <url> --save <name>` guidance — the runner never creates or converts
  one). The listener set is registered before the first step, capture reads are awaited within the
  deadline, and the context is closed, capture promises drained, then the lease released on every
  success, failure and timeout path. A stored `expiresAt` is never read.
- **Artifacts.** `{id, kind: request|response|html|text|snapshot, body, status?, url?, stepIndex?}`; `url` is
  origin+pathname only. Response headers and `Set-Cookie` are never returned. Every declared capture
  and every request/extract artifact must be non-empty — a plugin with a genuinely quiet source
  omits optional capture declarations rather than weakening the runner's quiet-day guard.
- **Failures.** `BotError.code` gained `authentication` (explicit request/navigation/required-response
  401/403, or a final URL whose path carries `login|signin|sign-in|auth|sso`) and `empty` (a required
  capture with no match or an empty artifact); other explicit ≥400 statuses, transport failures, body
  reads and extract failures are `browser`. Details carry only `stepIndex`/`stepId`. Diagnostics are
  static or URL-stripped (`execFailureDetail`), and never include a query, fragment, header value,
  request data, cookie value or response body.
- **Probe.** `bun packages/publish-harness/scripts/bot-collection-probe.ts --profile <name> --plan
  <plan.json> --out <dir> [--profile-root <dir> --lease-root <dir>]` drives the same plan by hand
  (writes artifact bodies to `0600` files, `result.json` without bodies, `error.json` on failure, exit 2
  for `usage` and 1 otherwise) — a repository debugging script, deliberately not a `kk` surface.
- **Out of scope (documented limits, not certifications).** Cookie/storage export or import, HAR
  replay or response cache, a warm browser pool/daemon, a declarative recipe engine, generic crawling,
  retry/politeness policy, anti-bot/robots bypass, binary/media payloads, adapter special-state
  emulation, and live-site compatibility. Acceptance evidence is loopback-only:
  `apps/cli/tests/e2e-bot-collection.ts` (not part of the default unit gate).

### 1.14 `article` / `news` — Shipped (0363–0368, G61, ADR-053)

**Shipped (0363–0365).** The shared `new`, `status`, `generate` and `publish` verbs are registered
for both nouns. They resolve `content_types`, create/read the canonical run directory, and keep
`new --from` idempotent; `generate`/`publish` supervise exactly one workflow each through
`launchWorkflow` (`apps/cli/src/launch.ts`). Frozen contract (flags, exit codes, stdout, files):
`docs/design/content-pipeline-consolidation.md`.

- `kk article new` / `kk news new` and `kk article status` / `kk news status` are shipped (0363).
- `kk news status` reports the day's progress additively (0378): `progress` (`stages`, `completed`, `current`,
  `state` = `not-started|running|settled`, `startedAt`, `lastEndedAt`, `elapsedMs`, read from the run's JSONL
  `step-timing.json`), and `gate` (`pool` = `PASS|EMPTY|null`, `floorRefusal` with `estimatedMinutes`/`minMinutes`/
  `expansion`/`reason`, and `ladder` with the widen decision's `chosen` rung and `ratioUsed`). The pre-existing keys
  (`workDir`, `type`, `generate`, `bundle`, `windows`) keep their shapes; the stage total is what the run recorded, not
  a workflow-wide denominator, because a day spans several verbs.
- `kk news status` resolves the bundle the same way publish does (0435): `resolveBundlePath` (run root first,
  `4-publish/` fallback), so a news run whose freeze wrote the root bundle reports `bundle.runId`, `bundle.frozen` and
  the additive `bundle.variantCount` instead of `null`. The `4-publish/` article layout keeps its exact pre-0435
  summary shape.
- `kk news digest --run-date <day> [--json]` (G83, task 0439) renders the same `DailyDigest` the Board's Today tab
  reads: markdown by default, the raw projection under `--json`. `--days --from <day> --until <day>` prints the
  bounded History list instead. A day with no `kk-news-generate/<day>/` directory exits 1 and names the path it
  looked up; a malformed or missing `--run-date` exits 2. No figure is invented: a missing receipt, unreadable file
  or unbound publish plan renders `unknown` with its reason.
- Every episode-length estimate prints its own denominator and provenance (0434): the extract ladder projects the
  ADMITTED set (`poolChars × keepRate` converted at the recorded `keptRatio`), and `ladder.json`, the floor refusal and
  the post-spend duration refusal each carry `keptRatio`/`keptRatioSource`, `keepRate`/`keepRateSource` and (refusals)
  `keepRateAssumed`/`keepRateDrift`. A QC admission rate more than 5 points off the recorded day is reported on
  stderr — the ladder-vs-gate disagreement that made a 22.8 min forecast face measure 12.6 min is no longer silent.
- `generate` and `publish` are shipped (0365): lock → preflight → receipt → one `spur workflow run`
  child → cleanup, with `--dry-run` running the preflight only.
- `publish` launches the shipped `kk-publish` workflow (0366) for both nouns and passes `noun`
  (`news` | `article`), which selects the step verbs its nodes call.
- `content_types.<type>` is shipped with built-in `itc` and `news` resolution, plus the six Media
  Desk formats `article`, `image`, `storyboard`, `song`, `podcast` and `video` (G866); the five
  publish-step verbs are available on both nouns with named flags only.

```text
kk article new       --type <t> (--topic <text> | --from <file.md>) --slug <s> [--locale …] [--work-dir <dir>]
kk article generate  --type <t> --slug <s> [--agent <executor>] [--auto] [--adapt-only] [--skip-review] [--publish]
                     [--channels <a,b>] [--live-channels <a,b>] [--timeout-ms <n>] [--allow-dirty] [--dry-run]
kk article publish   --type <t> (--slug <s> | --run-date <YYYYMMDD> | --work-dir <dir>) [--window <w>]
                     [--preset <name>] [--channels <a,b>] [--live-channels <a,b>] [--live-confirm]
                     [--dummy] [--retry] [--agent <executor>] [--unattended] [--yes] [--timeout-ms <n>]
                     [--allow-dirty] [--dry-run]
kk article status    --type <t> (--slug <s> | --work-dir <dir>) [--window <w>]
kk news digest       --run-date <YYYYMMDD> [--json]
kk news digest       --days --from <YYYYMMDD> --until <YYYYMMDD> [--json]
kk news edit         --run-date <YYYYMMDD> --artifact article|script
                     (--from-file <path|-> --base-sha <sha256> | --revert)
kk article edit      --slug <slug> --artifact draft|draft-ja|draft-zh
                     (--from-file <path|-> --base-sha <sha256> | --revert)              # G88 (0564)
kk news digest       --run-date <YYYYMMDD> --push [--trigger generate|after-generate|cn-peak|overseas-rss]
                     [--dry-run]
kk article publish-plan | publish-check | publish-send | publish-settle | publish-report
                     --work-dir <dir> [--window <w>] …            # workflow steps, named flags only
                     # publish-send also takes [--retry] [--tier <n>] [--confirm-none]; --confirm-none
                     # re-attempts an unknown-effect live row after the operator verified it published nothing
kk article generate-check --work-dir <dir> --step outline|judge|adapt        # shipped (0368)
kk article generate-bundle --work-dir <dir> --stage variants|freeze          # shipped (0367/0368)

kk news <same verbs, --type fixed to news, --run-date <YYYYMMDD> instead of --slug>
kk news generate    [--inline-illustrations]                        # news-only: inline figures in the WeChat article (0426)
kk news prepare | generate-render | generate-voice [--engine <engine>] | generate-cards | report --work-dir <dir> …   # shipped (0367; vibe-voice G16; B9/0584: --engine accepts the names and aliases in plugins/kk/scripts/voice-engines.json and passes the canonical name on)
kk news prepare --work-dir <dir> [--refresh] [--ledger-sync]   # --refresh: drop the frozen pool + plan
kk news reconcile-artwork --queue <explicit-enrollments.json> [--db <path>] [--now <iso>]
```

**`kk news reconcile-artwork` (0580).** One deduplicated due step over an explicit enrollment
queue: it consumes only enrolled records whose `4-publish/artwork-status.json` is due (`partial`,
`dueAt <= now`), revalidates edition/parent/bundle/review-revision/safety/approved hashes, claims
item + revision under a store per-item lease, invokes podcast-pub `reconcile-artwork`, and persists
bounded retry state (retries after 1/5/15 minutes, then `exhausted` requiring operator action) plus
expected hosted assets and readback evidence in `4-publish/artwork-repair.json` for 0581. A conflict
is surfaced as `operator-action` and never mutates provider content; a missing queue is a no-op.

**`kk news edit` (G84, task 0444 — `docs/design/daily-voice-ops-console.md` §10).** The one write path
for a day's allowlisted drafts: `article` → `22-article/<day>_06_article-write_body.md` (which
`generate-render` re-derives from when it is newer than `_06_article_content.json`) and `script` →
`24-script/<day>_08_script_voicescript.yaml` (write-once in the render stage, so an edit survives a
re-render). The destination is never caller-supplied — the enum plus the day resolved from
`--run-date` produce it, so no input can reach another file. The body comes from `--from-file <path>`
or stdin (`-`), is capped at 256 KiB, and is written through a same-directory temp file + rename after
the previous bytes are backed up to `<day>/edits/<ts>-<artifact>.<ext>`; the verb prints
`{artifact, path, backup, sha256, reverted}` and exit 1 with a closed code on any refusal:
`news.edit.artifact.unknown`, `news.edit.day.invalid`, `news.edit.source.unreadable`,
`news.edit.body.empty`, `news.edit.body.too-large`,
`news.edit.base-sha.mismatch` (carrying `current=<sha>`), `news.edit.script.invalid` (a `segments`
array of at least two entries, each with non-empty `text`), `news.edit.frozen` (the day's bundle
carries `contentType`), `news.edit.lock.held` (`ops-console:<day>` held by anything other than this
invocation — the plane passes its holder to the child as `KK_LOCK_HOLDER`) and
`news.edit.no-backup`. Both edits and reverts hold the same per-day lock from the freshness and
freeze checks through the write. `--revert` restores the newest backup and backs up the bytes it replaces, so a
revert is itself revertible. The plane exposes the two matching kinds — `edit-artifact`
`{day, artifact, baseSha}` (preview returns the unified diff, execute writes the body to the child's
stdin) and `revert-artifact` `{day, artifact}` — with the token binding
`sha256(kind + argv + sha256(body))` and a stale `baseSha` answered as `409 actions.artifact.stale`
carrying the current sha, before any child exists. **`kk article edit` (G88, task 0564)** is the same
machinery keyed by `--slug` (a lowercase slug whose run folder `<works>/kk-article-generate/<slug>`
must exist): `draft` → `3-draft-draft-article.md`, `draft-ja`/`draft-zh` → `.ja.md`/`.zh.md`, backups
under `<slug>/edits/`, lock `ops-console:article-<slug>`, `news.edit.frozen` when
`4-publish/bundle.json` carries `contentType`; it shares the `news.edit.*` refusal vocabulary so the
plane maps one set. `projectDay()` re-arms the gate: a recorded safety
verdict whose digest no longer matches the draft (mirroring `safety-artifact-check.ts`'s
`draftDigest`), or an article body newer than `content.json`, reads `safety.stale` and raises the
`artifact-edited` attention rule with the ordered re-render recipes.

**`kk news digest --push` (G85, task 0446 — `docs/design/daily-voice-ops-console.md` §11).** One generic
webhook, configured as `notify.digest: {enabled (default false), url_env (default
`KK_DIGEST_WEBHOOK_URL`), body (markdown|json), min_status (ok|attention|failed)}`. The body is the
digest renderer's own output prefixed with `Status: <status> · attention: <n>` and the Board's
relative day link. JSON carries `status`, `attentionCount`, and `boardPath` up front. Order: render → enabled → URL variable → scheme
(`https`, or plaintext only for a loopback host, so a local stub works and a token never crosses the
wire unencrypted) → `min_status` floor (`ok < attention < failed`, `running`/`unknown` never clear
any floor) → per-trigger lock → receipt read → sha256 of the exact bytes → skip-if-equal → POST with
`AbortSignal.timeout(10_000)`, redirects refused, and no in-run retry → atomic receipt write. `<day>/notify-receipt.<trigger>.json`
records `{ts, trigger, digestStatus, digestSha256, httpStatus, error, errorCode, update}`; an unchanged
digest writes nothing and reports the earlier receipt, a changed one posts with `update: true`.
`--trigger` defaults to `generate` (the receipt is per trigger, so a window push never suppresses the
next one). Refusal/outcome codes are closed: `notify.digest.disabled` (exit 2), `url-env.unset`,
`url.not-https`, `http` (carries the status), `timeout`, `lock.held`, and `min-status.skipped` (exit 0). Only the
target host is ever printed — never the URL, never the value, never a token inside it — and `--dry-run`
prints the body plus the host, sends nothing and writes no receipt. The launch supervisor calls the
same module after writing its terminal receipt for every `kk-news-generate` launch (trigger `generate`)
and every `kk-publish` window launch (trigger = the window), best-effort: a throw or a refusal is one
stderr line and never changes the launch's status, exit code or receipt.

`prepare --refresh` resets a same-day run to its post-collect state, because two caches otherwise make
one unrecoverable. `daily-extract` keeps `10-collect/pool.json` byte-for-byte once a plan is authored
(0347 F6, so a retry resumes the same material), which turned a retry of a *thin* day into a replay
that could never recover — the pool cannot grow after later collects. And `daily-qc-content` embeds
`episode_min_minutes` in its cache fingerprint, so changing the floor invalidates the candidates cache
while the plan's descendants still exist; the stage then fails closed ("QC cache changed after
downstream artifacts were authored") and no re-entry is possible at all (both 2026-11-17). `--refresh`
deletes every derived phase (`10-collect`, `10-ingest`, `21-plan` … `5-report`, `4-publish`) plus
`pool-gate.json`/`bundle.json`/`run-report.summary.txt`, then the verb's normal stage sequence
re-extracts, re-plans and re-runs the QC gate in the same invocation. `run-date.txt` and the
remediation budget stay. It is a `prepare` flag only — the workflow node keeps its frozen-replay
posture, so a scheduled re-entry is unaffected — and it is destructive of derived artifacts, publish
receipts included, so it belongs to a day that is being re-derived, not to a published one.

`new`, `status`, `generate`, `publish`, the five `publish-*` verbs (0363–0365) and the six news
step verbs `prepare`, `generate-check`, `generate-render`, `generate-voice`, `generate-cards` and
`report` plus the shared `generate-bundle` (0367) are registered. Every line still marked planned
is accepted design, not surface: do not invoke it as if it exists.

- Exit codes: `0` done, `1` failed (the workflow ran and failed, or exited non-zero through
  `generate --publish`), `2` usage, `5` launch refused (preflight, missing bundle, window/CN-consent
  refusal), `6` another launch holds `<workflow>-<run>`.
- **Planned targets are required for the run's exit code (0423 R6).** A row the operator named on this
  invocation — `--channels <id>` or `--live-channels <id>` — is planned `required: true` even when the
  preset marks it optional, and `publish-settle` / `publish-report` exit `1` (`required targets failed`)
  when a window's every planned real (`mode !== 'dummy'`) row failed or never reported. So a run cannot
  report `done` while the only target it was asked to publish failed. Two tolerances stay: an unfiltered
  window whose optional syndication row fails beside a success still exits `0`, and a `--dummy`
  rehearsal never fails a window (it asserts nothing about the channel).
- Shipped config key `content_types.<type>` = `{workflow, writer_skill, publish_preset, channels}`;
  built-in types `news` and `itc` (0363) plus `article`, `image`, `storyboard`, `song`, `podcast` and
  `video`, which bind the Media Desk formats to `kk-desk-generate` / `kk-music` / `kk-solo-podcast` /
  `kk-video-generate` (G866). Resolution: flag → `content_types` →
  `workflows.<workflow>.publish_preset` → built-in.
- `generate` launches `content_types.<type>.workflow`, `publish` launches the literal `kk-publish`;
  the YAML path is `<workflows_dir>/<workflow>.yaml` when that override carries it, else
  `<package root>/plugins/kk/workflows/<workflow>.yaml`.
- Workflow vars: `work_dir`, `run_date` or `slug`, `run_id`, `agent` (only when `--agent` is given),
  `skill_dir` (generate only, from `writer_skill`), plus the per-verb vars of the design's §5;
  `publish` forwards `window`, `preset`, `channels`, `live_channels`, `live_confirm`, `dummy`,
  `retry`.
- `content_types.<type>.channels` maps `<plugin>` or `<plugin>/<variant>` to
  `off | dummy | draft | live` and is the operator switch for a channel; the preset supplies
  structure and the default mode; `--channels` / `--live-channels` override one run.
- Run directories: `<works>/<workflow>/<run>` (`kk-news-generate/<YYYYMMDD>`,
  `kk-article-generate/<slug>`); `kk-publish` writes inside the bundle's run directory. The frozen
  bundle is `<workDir>/4-publish/bundle.json`; the publish-step verbs and the RSS gate read it
  first and fall back to the root-level `<workDir>/bundle.json`, so a pre-cut-over run directory
  stays publishable with `--work-dir` (design §4.3, task 0366).
- Receipts: `generate` writes `<workDir>/schedule-receipt.json`; `publish` writes
  `<workDir>/4-publish/schedule-receipt.<window>.json`, so a publish window never overwrites the
  generation receipt it was admitted on. Both carry `schemaVersion`, `workflow`, `type`, `run`,
  `runId`, `status`, `executor`, `checkoutCommit`, `startedAt`, `finishedAt?`, `workDir`,
  `window?`, `reason?`, `exitCode` (and `writerSkill` on a generate, `dryRun` on a dry run).
- **Interrupted-launch recovery (task 0578).** Before a launch spawns, `launchWorkflow` classifies
  the edition attempt under its lock (`classifyNewsRecovery`, `apps/cli/src/news-recovery.ts`):
  it re-reads the receipt, lock, 0577 host lease, Spur attempt, 0574 pinned policy revision,
  retained artifact hashes, frozen bundle and settlement. Live or uncertain ownership stops with
  exit 6 without touching the receipt; only a proven abandoned attempt with no completed work takes
  the legacy reclamation path; a resumable attempt keeps its reservations and links `parentRunId`
  (Spur continue when paused/interrupted, a guarded handoff when frozen). Reconciled receipts carry
  `parentRunId`, `recovery` (`state`, `reason`, `resume`, ownership/policy/hashes) and `settlement`;
  `4-publish/handoff.<window>.json` is persisted before a publish send and an ambiguous delivery
  requires readback, never a resend.
- `generate --publish` prints the generation receipt with the publish receipt nested under
  `publish`; a refused chained publish reports its exit code and message and leaves the green
  generation receipt on disk. When the generation leg itself is not `done` (a `no-content` thin day is
  the normal case) the nested field is `publish: {status: "skipped", reason}` — the legacy window is
  deliberately not launched, and the receipt says so instead of omitting `publish` (2026-11-17).
- `generate --auto` is article-only: `itc` is the only shipped workflow that declares an `auto` var, so
  the flag is refused for any other resolved type (exit 2) rather than setting a var nothing reads.
- **`kk-publish` is shipped** (0366): `plugins/kk/workflows/kk-publish.yaml`, a nine-node DAG
  (`plan`, `check`, `send-confirm`, `send`, `send-retry`, `diagnose`, `repair`, `settle`, `report`)
  over one frozen bundle, for both content nouns. Each non-agent, non-pause node is one
  `kk ${vars.noun} publish-<step>` call. Vars: `work_dir`, `run_date`, `window`, `preset`,
  `channels`, `live_channels`, `live_confirm`, `dummy`, `retry`, `feed`, `noun`, `agent`.
  `dummy` carries the flag word (`--dummy`) rather than `true`/`false`: it is the one optional
  boolean switch a node command must add without a shell conditional (the engine rejects
  `${vars.x:+…}` as an undeclared reference), and `feed` pins the RSS gate's feed URL. Its bundle
  locator is `4-publish/bundle.json` with the pre-cut-over root-level `bundle.json` as a fallback
  (see "Run directories" below). The retired publish3 DAG was the scheduled path until
  0369 cut the scheduler over to `kk news publish`; both produce the same `4-publish/` file set and outcome per window
  (proven by `apps/cli/tests/kk-publish.e2e.test.ts`, AC3).
- Shipped workflows: `kk-publish` (0366), `kk-news-generate` (0367, twenty-two nodes — the twenty
  design nodes plus 0409's pre-freeze `localize` / `localize-check` pair — one executor var),
  `kk-article-generate` (0368, thirteen states, one executor var, `executor-probe` first) and
  `kk-artwork-reconcile` (0580, one shell node invoking `kk news reconcile-artwork --queue`). The
  article steps of the two shared verbs are the article column of one per-type table
  (`apps/cli/src/commands/content-generate-article.ts`): `--step outline` commits
  `2-outline/outline-approved.md` from the bounded pick, `--step judge` turns the agent verdict into
  `finish|autorevise|fail` with the budget bound to `workflows.kk-article-generate.max_revisions`
  (`workflows.kk-itc` still honoured as the fallback, 0368 R6), `--step adapt` verifies the adapted
  variants, `--stage variants` materializes `4-publish/content.json` (which keeps the generation-side
  `sourceLocale`/`variants[*].adapt|limits|switches`) and the ITC plan, and `--stage freeze` writes
  the article `4-publish/bundle.json` (`contentType`, `title`, no `episode`, one `{path, sha256}` per
  adapted file) and removes the ITC plan, whose last consumer was `adapt`. Publishing the article
  bundle is `kk article publish` over the shared `kk-publish` (no article-specific node).

  **News `generate-bundle` splits on its own stage boundary** (`apps/cli/src/commands/content-generate.ts`).
  `--stage variants` runs `daily-publish-prep` → `daily-bundle-variants` → `daily-safety-manifest`
  and writes no bundle; `--stage freeze` runs the matrix bundle **only** — it never re-renders
  `30-variants/*` and never re-writes the manifest. Between them, `safety-variants` runs the
  deterministic `kk stage daily-safety-variants-check` (ADR-059): it inherits the approved pre-TTS
  `safety` stamp (`status` + `excludedPlatforms`), verifies every manifest-listed variant's JSON
  schema and sha256, hard-blocks on deterministic PII hits, records soft attribution hints to
  `4-safety-variants/warnings.json`, and writes `4-safety-variants/safety.json` for `freeze`
  (replacing the post-TTS LLM judge loop while keeping the `variants` → `safety-variants` → `freeze`
  digest contract intact).
- Hidden compatible routes (ADR-037, 0369 R5): `kk itc …` is registered `hidden: true` — absent
  from `--help`, still answering for existing callers. `kk daily` retired with the voice1/v2 publish
  tail (2026-12-02, design §8); its run-report body is `kk news report`'s. Still planned: the
  `kk stage run` names listed in the design's stage migration table.
- **Scheduler lines (0369 R1/R2).** The three daily jobs in `.spur/config.yaml` call the verbs
  directly — `kk news generate --publish`, `kk news publish --window overseas-rss --unattended`,
  `kk news publish --window cn-peak --unattended` — and start no entry script
  (`apps/cli/tests/schedule-no-scripts.e2e.test.ts`). The separate `kk-artwork-reconcile` job (0580)
  runs `plugins/kk/workflows/kk-artwork-reconcile.yaml` every minute with workflow var `queue`
  (scheduled `.works/kk-news-generate/artwork-repairs.json`; the var default is empty). The old
  launchers and workflows stay in the tree until a production day on the new lines is evidenced; the
  `kk schedule` cron templates above still render the old launcher commands until that retirement.

### 1.15 `music` — shipped (D8, tasks 0397–0405)

`kk music` is the step owner for music generation over the self-hosted Lyria 3 instance; every verb
is a thin delegate to `plugins/generations/music-gen`, so no prompt rendering, spend rule, ffmpeg
argv or HTTP lives in the CLI. Paid verbs state `PAID` in `--help` and refuse without `--yes`
(the 0400 spend guard): `gen` and `analyze`. Free verbs never construct an instance client, so they
succeed with the instance unreachable: `render`, `presets`, `check`, `master` (`library` is a free
read-only `GET /api/generations`).

- **render** — resolve a `MusicBrief` through the presets and print the kk prompt text plus the
  request JSON (0397 R2/R3, 0399 R3); `--out` writes the prompt. Validates the brief, so it is the
  authoring loop's free check.
- **presets** — the shipped format and theme inventory with its evidence status (0399 R5; the table
  is generated, `README.md` is the index).
- **gen** — estimate (prompt, model, takes, unit price, total), confirmation, run-scoped duplicate
  refusal by the 0397 request digest, takes cap (default 2, hard maximum 4), one artifact and one
  sidecar per take. `--estimate-only` prints and exits 0 without opening a socket (0400 R1).
- **analyze** — cache-first: the instance manifest's cached analysis is returned without a paid call;
  only a take with no cached analysis pays once (0398 R3). An unconfigured `music.prices.analyze`
  renders `unpriced` and still demands `--yes`.
- **check** — local ffprobe/ffmpeg measurement and the pre-master take checks, written to
  `<take>.checks.json`; exits non-zero exactly when a row is `fail`. Loudness is **not** a take
  check: it is judged after `master`, on the encoded delivery file (0405 R2/R4). `--analysis` (or
  the sibling `<take>.analysis-<instanceId>.json`) satisfies `analysis.present`.
- **master** — two-pass `loudnorm` to a named delivery profile with an explicit `-ar`, written as
  `<artifact>.<profile>.<ext>`; the provider take is never modified (0405 R3).

Configuration lives in the `music:` block of the user config root with `KK_MUSIC_*` environment
overrides and documented defaults (`baseUrl` → `http://127.0.0.1:3000`, `timeoutMs`,
`defaultModel`, `takesCap` ≤ 4, `prices.{pro,clip,analyze}`, `delivery.<name>` with one built-in
`streaming` = −14 LUFS / −1 dBTP / wav / 44100). `--verbose` reports the winning layer per key; an
unreachable endpoint yields a one-line remediation naming the config key and file. A `takesCap`
above 4 is rejected at load. Every verb emits one stable `--json` envelope (artifact path, instance
id, digest, `paid`, spend, measurements, check rows), which is what the `kk-music` workflow's states
and the `music-authoring` skill consume. The workflow drives this surface only — it never shells a
plugin script or re-derives a request (0403).

### 1.16a `wiki synthesize` tags — shipped (I7, task 0492)

Authored tags ride the existing write verb: `--tag <tag>` is repeatable and `--skip-tags` is the
explicit opt-out. Nothing infers tags from text (ADR-068) — the authoring agent decides them.

- **`--tag <tag>`** — normalized with the page slug rule (`#Agent Skills`, `agent_skills` and
  `Agent Skills` all become `agent-skills`: NFKC lowercase, Unicode letters kept) and deduped
  first-seen-wins. A create writes exactly these tags; an extend unions them after the page's
  existing tags. Omit the flag and the page's tags are left untouched, legacy spellings included.
  A token that normalizes to nothing (`#`, `---`) exits 2 naming the token before any write.
- **`--skip-tags`** — writes no tags at all: a created page gets `tags: []`, an existing page keeps
  its values verbatim. Passing it together with `--tag` exits 2 naming both flags before config,
  source or stdin reads.
- **`--json` payload** — a successful write reports the persisted `tags` array and `tagsSkipped`
  (`true` only for an explicit `--skip-tags`). `summarize` has no tag input and its payload is
  unchanged.

```bash
kk wiki synthesize "Agentic Evals" --from - --tag agent-ambition --tag agent-skills --json
kk wiki synthesize concepts/vector-index.md --from notes.md --skip-tags
```

### 1.17 `wiki tag` — shipped (I7, task 0493; amended 2026-12-05)

The backfill setter for authored tags (ADR-068). It is the **setter**: `synthesize --tag` unions,
`tag` replaces. Nothing is inferred from page text.

```bash
kk wiki tag --pending --json                      # { pages: [{ path, title }] }, path-sorted, exit 0 when empty
kk wiki tag --vocabulary --json                   # { vocabulary: [{ tag, pages }] }, most-used first
kk wiki tag --from tags.json --apply              # a path→tags mapping written as one operation
kk wiki tag concepts/vector-index.md --tag retrieval --tag hnsw        # staged: { path, tags, applied: false }
kk wiki tag concepts/vector-index.md --tag retrieval --tag hnsw --apply  # writes, adds operationId
```

- **`--pending`** — enumerates valid indexed pages whose `tags` is empty. Exclusive with a page,
  `--tag`, `--from` and `--apply`; the mixed forms exit 2 naming `--pending`. A malformed page is
  `lint`'s finding, never a candidate. An operator-authored `index.md` (frontmatter `type: index`) is
  a page and is listed; a compiled `index.md`, `MAP.md` and `log.md` never are.
- **`--vocabulary`** — the census an author reads before naming a new tag:
  `{ vocabulary: [{ tag, pages }], pages }`, ordered by page count (descending) then tag, over every
  frontmatter tag in the vault. Exclusive with every other mode. It exists because tag choice is
  authored (ADR-068), so the reuse list is the only defence against a vault of one-off synonyms.
- **`--from <file>`** — a JSON mapping of `[{ path, tags }]` entries (a bare array or `{ pages: […] }`,
  `-` for stdin), normalized exactly like `--tag`, applied as **one** `applyManagedWrites` operation:
  one lock, one recovery journal, one `operationId`, and all-or-nothing preimage checks — a conflict
  on any page leaves every page unchanged (exit 1, `conflicts` naming the raced paths). Staged by
  default (`{ pages: [{ path, tags }], applied: false }`). Every entry is validated before the first
  byte is written: an unreadable page, a reserved document, an outside-content path, a repeated page
  (including two spellings of one path), an empty tag list or an unusable token exits 2 with nothing
  written. This is transport, not inference: the mapping states the decisions the agent made.
- **Editing** — needs a page and at least one `--tag`; tokens normalize through the same slug rule the
  synthesize path uses (`#Agent Skills` → `agent-skills`), and the normalized list **replaces** the
  page's tags. `--tag` alone stages: it renders the frontmatter, reports the resulting `tags` and
  writes nothing — no lock, no recovery journal.
- **`--apply`** — one `applyManagedWrites` operation (`kind: wiki-tag`) over the same raw preimage that
  was planned: vault lock, preimage check and recovery journal are inherited, and a conflict reports
  `operationId` + `conflicts` with no page change (exit 1).
- **Byte preservation** — only the frontmatter is re-rendered. Every byte after the original closing
  fence — its line ending, blank lines, trailing spaces and the presence or absence of a final newline —
  is spliced back unchanged, so the body is never reformatted. `updated_at` is not bumped, other
  metadata values (including `user_edited`) keep their values, and YAML layout/comments may
  canonicalize.
- **Exit codes** — 2 for usage: missing page or tags, mixed modes, unknown, reserved (`MAP.md`,
  `log.md`, a compiled `index.md`), outside-content or malformed target, unusable token, malformed
  mapping. 1 for vault config, I/O, lock and managed-write conflicts.

**`kk wiki tag --help`** carries the authoring convention (3–6 tags per page, a tag is a routing
signal for `kk wiki query` and `MAP.md`) so a CLI-only caller does not have to read the skill to
learn what a good tag set looks like.

### 1.17a `wiki lint` compiled drift and tag coverage — shipped (2026-12-05)

`lint` gains one finding code and one reported metric, both driven by state it already indexes:

- **`stale-compiled`** — `content/MAP.md` no longer matches `compileMap(pages)`, reported at
  `MAP.md:1` with the remedy `run `kk wiki compile``. An absent file is not drift (a vault is valid
  before its first compile). `index.md` is deliberately excluded: its render embeds a generation date
  and an operator-authored `type: index` page is one `compile` skips, so byte drift there proves
  nothing. This is the finding that a tag backfill needs — `MAP.md` lists every page's tags, so it goes
  stale the moment tags change, and until now `lint` called such a vault clean.
- **`tagCoverage`** — `{ pages, tagged, untagged }` in the `--json` payload, plus a
  `tags: <tagged>/<pages> pages tagged` line in the human output. Reported, never a finding: a
  missing tag list is a convention gap and blocking the nightly loop on it would fight §1.16a's
  "tagging is a chosen operation". Exit code is unchanged.
- **`--strict-tags`** — opts that same gap into a finding: every page with an empty `tags` list is
  reported as `untagged` (`page:1 no tags; run `kk wiki tag --pending --json``) and the exit code
  follows. Default off, because a vault mid-backfill legitimately carries untagged pages; a pipeline
  that must never ship one (a scheduled authoring loop whose agent can forget `--tag`) turns it on and
  keeps the default fail-open for everybody else. Reserved documents are never `untagged` — a compiled
  `index.md` has no tags slot to fill.

### 1.17b `wiki compile --dry-run` — shipped (2026-12-05)

`kk wiki compile` was the only corpus-wide write verb that applied immediately; `gc` plans unless
`--yes` and `tag` stages unless `--apply`. `--dry-run` reports `{ written, skipped, applied: false }`
from the same `needsWrite` comparison a real run makes, prints `would compile: <file>` plus
`dry run — re-run without --dry-run to write`, and takes no lock.

### 1.17c `wiki compile` hybrid index markers & `synthesize --type hub|moc` — shipped (2026-12-05)

- An operator-authored `content/index.md` (`type: index`) may embed deterministic marker blocks
  delimited by `<!-- kk:index:<kind> [limit=N] -->` and `<!-- kk:index:end -->` (`kind`: `stats`,
  `hubs`, `recent`, `top-linked`, `by-type`). `kk wiki compile` refreshes only those blocks in place
  while preserving frontmatter and all surrounding prose verbatim; a `type: index` page with no
  recognized markers is still skipped as before.
- `kk wiki synthesize --type <pageType>` accepts open `type` strings (ADR-067) and places `hub` /
  `moc` pages under `hubs/<slug>.md`.
- `kk wiki publish` copies compiled frontmatter-less `index.md` (`index.reserved` with `kind === 'index'`)
  alongside `index.pages` so Quartz always receives `content/index.md`.

### 1.18 `desk` — shipped (G86 0494–0498; G862–G868, ADR-069)

The Media Desk workbench: an interactive multi-format pipeline over a rebuildable SQLite index
(the `desk_*` tables in `<works_dir>/kk.db`, G869) whose canonical ideas are `desk-idea/v1` frontmatter Markdown under
`desk.root` (default `~/kk-desk/ideas`), with durable voice config under `~/.config/kk/desk/`
(ADR-042, ADR-069 amendment 2026-12-07).

| Verb | Shape | What it does |
| ------ | ------- | -------------- |
| `kk desk list [--limit n] [--status <s>] [--type <output_type>] [--json]` | read | Items, newest first; the two filters compose |
| `kk desk capture (--url <url> \| --title <t>) [--body <b>] [--type <output_type>] [--template <id>] [--ref <url\|collect-id>]... [--json]` | write | Create an idea — from its `output_type` template when `--body` is omitted; `--url` goes through the SSRF-safe harvester and is recorded as a `url` ref |
| `kk desk sync [--json]` | write | Reconcile `desk.root` Markdown with the SQLite index both ways: adopt new files, re-read externally edited ones, prune rows whose file vanished |
| `kk desk delete --item <id\|slug> [--json]` | write | Delete one item, its productions/chat/undo rows and its durable `.md` |
| `kk desk produce --item <id\|slug> [--stage plan\|draft\|all] [--mode article\|script-storyboard] [--shots <1-12>] [--style <card>] [--reference <text>] [--json]` | write | Plan-first production: stage 1 freezes the plan (facts/outline/anchors), stage 2 drafts sections + figures with ≤3 calls in flight and stores the immutable `ai_body` baseline; an `output_type: image` item produces through the image job instead |
| `kk desk revise --item <id\|slug> --message <text> [--quote <passage>] [--json]` | write | One scoped chat turn as surgical `{find, replace}` patches: one undo entry, only changed images regenerated, an ambiguous patch refuses the whole turn |
| `kk desk quality --item <id\|slug> [--json]` | write | `kk:taste-unslop` → `kk:content-judge` → `kk:content-safety`; verdicts land on a production row; any non-PASS is `exclude` |
| `kk desk freeze --item <id\|slug> [--locale <l>]... [--json]` | write | Adapts requested locales, hashes each `ContentSchema` variant written under `4-publish/variants/<key>.json`, and references them from `4-publish/bundle.json` (`BundleSchema`); a non-passing quality outcome cannot freeze |
| `kk desk publish --item <id\|slug> [--preset <name>] [--channels <list>] [--mode dummy\|draft\|live] [--live] [--json]` | write | Launches the shared `kk-publish.yaml` over the frozen bundle; the default preset follows the item format (`desk-article`, `desk-image`, `desk-music`, `desk-podcast`, `desk-video`; storyboard → `desk-article`); the default window is Rehearsal (`mode: dummy`, ADR-022) — `--mode draft`, `--mode live` or `--live` choose the other windows and the result names the mode |
| `kk desk export --item <id\|slug> [--out <dir>] [--json]` | write | Writes `article.md` + figures with per-file SHA-256 into `<works_dir>/kk-desk/exports/<slug>/` (or `--out`), never into a frozen `articles/<slug>/4-publish/` workspace; a hand-edited file is `*.backup-<ts>`-renamed first |
| `kk desk style list \| add --name <n> --tone <tone> [--directive <line>]... [--locale <l>] \| extract [--sample/--url]` | read/write | Merged card catalog (12 shipped bilingual presets + operator cards) and extraction from samples or a public URL |
| `kk desk insights import --csv <path\|-> \| learn \| rule --id --text [--activate] \| sync (--all \| --platform <p> --handle <h>) [--importer bot-readback\|external-cli --bin --arg]` | read/write | CSV metrics upsert, edit-ratio/platform rule proposals (stored INACTIVE), rule activation, and pluggable account sync. `import`ed counters are CUMULATIVE (newest snapshot wins); `manual`/CSV rows are ADDITIVE. Accounts dedupe posts by `(platform, external_id)`; a paid-credential `external-cli` adapter is argv-only (no shell) and reports `unavailable` with a reason instead of failing the sync. `--all` syncs every connected account in one Bot Fetch run (`<works_dir>/kk-desk/readback-runs/<runId>/`); `--platform`/`--handle` are optional but one of `--all` or both is required (nonzero exit otherwise) |
| `kk desk readiness [--project <path>] [--json]` | read | The G861 cutover gate: every G86 task `done` **and** `.spur/run/e2e/G86-desk-e2e.json` at `status: PASS`. Fails closed (exit 1) naming each unmet condition |
| `kk desk migrate-itc [--apply] [--json]` | read/write | Imports legacy `<works_dir>/kk-article-generate/<slug>/` workspaces into the desk store, figures and `articles/<slug>/4-publish/` evidence. **Dry run unless `--apply`**; idempotent by slug; the legacy workspace is read, never written |

- **Every `kk desk` verb also accepts `--desk-root <dir>`** (durable ideas root override) and every
  `--item` accepts an id **or** a slug. `GET /api/desk/templates` lists the six built-in
  `output_type` templates plus `<config dir>/desk/templates/<output_type>.md` overrides; the
  `ops` plane accepts `item.delete`, `outputType`, `templateId`, `refs`, `targetChannels`,
  `scheduledAt` and `publishedAt`; `/api/desk/produce` also accepts `mode: 'image'` with
  `imageJob { kind: cover|illustration|cards|free, prompt?, format?, style?, count? }`.
- **Voice & Insights UI (G863, task 0504):** the tab renders one card per connected account
  (platform · handle, importer, post count, top titles views-descending) with **Refresh metrics** and
  **Extract style from top posts**, plus a **Connect account** modal that states what the chosen
  adapter needs (`bot-readback` needs nothing; `external-cli` is argv-only and may report
  unavailable). Every action goes through the desk client, so a disabled action plane disables the
  controls instead of letting them fail.
- **Account routes (G863, task 0503):** `GET /api/desk/accounts` lists accounts + posts; `POST
  /api/desk/accounts/connect` registers `{platform, handle, importer}` (`external-cli` resolves its
  binary and arguments strictly from server configuration, never from the HTTP request body); `POST
  /api/desk/accounts/refresh` syncs one account now; `POST /api/desk/accounts/extract-style` feeds
  the account's top posts (engagement-sorted, 6,000-char capped) into style extraction. All three
  POST routes sit behind the same action-plane guard as every other desk mutation.
- **Bot feedback collectors (0561 R2):** `GET /api/desk/readback` (read-only) returns
  `{ sources, bots, accounts, recentRuns, configError? }` — `sources` is the resolved
  `readback.json` projection, `bots` readiness comes from the named-bot inventory, `recentRuns` is
  `listDeskRuns({ category: 'fetch' })`, and a malformed `readback.json` reports `configError`
  instead of a 500. `POST /api/desk/readback` (guarded, `DeskReadbackUpdateSchema`: `botProfiles?`,
  `plans?`, `endpoints?`, `cadence?` — per-platform display label (≤ 60 chars), `probeOnly?`,
  `platform?`) either runs the Test Probe against the
  candidate sources (`{ saved: false, probe }`, nothing written) or saves `readback.json` via
  `writeDeskReadback` (`{ saved: true, sources, probe }`); `writeDeskReadback` canonicalizes platform
  keys, writes plan paths under the desk config dir back relative to it (so a Configure save seeded
  from the anchored GET projection stays portable), and refuses `..` plan paths, bad bot names, and
  non-`http(s)` or loopback endpoints with
  `kk.desk.config.invalid: readback.json …` (mapped to a 400 `desk.readback.invalid`). `POST
  /api/desk/insights/sync` (guarded, `DeskInsightsSyncSchema`: `{ all?, platform?, handle? }`) runs
  `syncDeskReadback` and answers `{ runId, status, results, artifactDir }`. Every run writes
  `<works_dir>/kk-desk/readback-runs/<runId>/{run.json, step-timing.json,
  <platform>-<handle>.raw.json}` (`run.json`: `runId`, `category: 'fetch'`, `workflow:
  'desk-readback'`, `status`, `startedAt`, `finishedAt`, `durationMs`, `accounts[]`, `platforms[]`,
  optional `failedStep`/`error`) — the 0557 Run Inspector discovers the directory as a fetch run and
  carries `platforms` on the summary so a succeeded sync is attributed to its collector card, and a
  failing account marks the run `failed` while the other accounts still sync. `kk desk insights sync
  --all` and the Board route share the same runner (`apps/cli/src/desk/readback-sync.ts`); a single
  `--platform`/`--handle` sync keeps the legacy `{ platform, handle, available, inserted, ... }` JSON
  shape plus `runId`/`status`/`artifactDir`.
- **Storyboard mode (G862, task 0501–0502):** `--mode script-storyboard --shots <n>` (and `POST
  /api/desk/produce` with optional `mode` and `shots`) asks the plan for a locked `characters` sheet
  plus an ordered `shots[]` list; stage 2 renders each shot 16:9 as black-and-white line art (the
  desk-owned `desk-storyboard` preset, composed into every prompt with the characters prefix) at ≤3
  in flight, stores them as `productions.shots_json` with `shot-01.png…`, and the export writes
  `storyboard.md` (shot / visual / voice / seconds / frame) beside the frames. `POST
  /api/desk/produce/regen {target: 'shot', index}` re-renders ONE frame against the same characters
  sheet. Default `article` mode is unchanged: no chars sheet, no shots.
- **Cover regen (G87 R3, task 0558):** `POST /api/desk/produce/regen` accepts `target: 'cover'` with an
  optional `prompt` (1–4000 chars), `format` and `style` (1–80) beside `'figure'` (`anchor`), `'shot'`
  (`index`) and `'asset'` (`filename`). The cover prompt is the request's, else the item's stored
  `coverJson.cover`, else the item title; `format`/`style` fall back to the recorded cover job and then
  the stored `coverJson`, so a re-render never drops the picked presets. The image runner renders it
  through the `cover` job at `cover-raw.png` and the route persists the result: `coverJson` gains
  `cover` + `coverFilename` (+ `format`/`style` when known, other fields preserved) and a completed
  `cover` production `{job: {kind: 'cover', prompt, format?, style?}, images: ['cover-raw.png']}` is
  recorded. It answers 202 `{regenerated: 'cover-raw.png', target: 'cover', prompt}`; a cover with neither
  prompt nor title is 400 `desk.regen.invalid`. `target: 'asset'` re-renders ONE named rendered file in
  place from the job its producing production recorded (404 `desk.image.unknown` when no production lists
  it, 400 on a missing or path-like `filename`), forwards the recorded `format`/`style` (and keeps the
  `cards` kind) and records an `image` production. Runner failures on cover/asset regen answer 400
  `desk.produce.failed`. `DeskClient.regen(payload)` is the browser boundary; it also carries
  `target: 'figure' | 'shot'` with `anchor` / `index`.
- Roots: `--works-dir` / `--config` override the resolved workspace and kk config; `resolveDeskRoots`
  is the one resolver the CLI and the Board share.
- Text and prompt stages go through `spur agent run` (`apps/cli/src/desk/agent.ts`); image stages
  go through the shipped generator via `kk executor run image-gen`. Neither path calls an
  in-process provider (ADR-007). `--agent-bin` points the agent at another spur binary.
- Exit codes: `0` done, `1` an engine refusal (message printed, nothing half-applied).
- **Async runs and the HITL resume route (G866 R4/R5):** `kk desk publish` (and the Board's publish
  action) launch `kk-publish.yaml` with `--async --json`, persist the returned `runId` on the
  production row (`desk_productions.workflow_run_id`, indexed by migration `0006_desk_workflow_runs`)
  and return immediately. `GET /api/desk/items/:id` carries the production rows plus a
  `workflowRuns: [{runId, kind, status}]` projection read straight from `kk.db`, so the handler
  never blocks on a Spur call. `POST /api/desk/runs/:runId/continue` resumes a run **this desk
  launched** (an untracked id is 404 `desk.run.unknown`): its body is the strict
  `DeskRunContinueSchema` (`{answer?: 'yes'|'no'|'cancel', answerText?: string}`, at least one
  required), it forwards through the `createSpurWorkflowRunner` seam (`spur workflow continue <runId>
  --yes --no-logo --json` with `--answer`/`--answer-text`), and returns `{runId, status}`. A refusal
  from Spur answers 502 `desk.run.continue_failed`. The route sits behind the same action-plane guard
  as every other desk mutation (403 without `X-KK-Action: 1`, from another origin, or when
  `board.actions.enabled` is false), and `DeskClient.continueRun(runId, payload)` is its browser
  boundary.
- **Consolidated Publish Center backend (G87 R1, task 0560):** `POST /api/desk/publish`
  (`DeskPublishSchema`) accepts `mode: 'dummy' | 'draft' | 'live'` beside the legacy `live: boolean`
  (effective mode = `mode ?? (live === true ? 'live' : 'dummy')`). `publishDeskArticle` dispatches the
  three distinct `kk-publish.yaml` shapes: `dummy` → `dummy: '--dummy', live_channels: '',
  live_confirm: 'false'`; `draft` → `dummy: '', live_channels: '', live_confirm: 'false'`; `live` →
  `dummy: '', live_channels: <channels>, live_confirm: 'true'` (ADR-022's send-confirm pause stays
  armed; live is never auto-confirmed). The result carries `mode` beside the compatibility `dummy`
  boolean. Default preset/noun by `item.outputType`: `article → desk-article/article`, `image →
  desk-image/image`, `song → desk-music/music`, `podcast → desk-podcast/podcast`, `video →
  desk-video/video`, `storyboard → desk-article/article`. `GET /api/desk/channels` gains additive
  `presets: [{ name, digest, targets: [{ id, plugin, profile, variant, tier, mode, required,
  transport }] }]`, loaded by `collectPublishPresets` through `resolvePresetFromRoots` over
  `itc-main`, `desk-article`, `desk-image`, `desk-music`, `desk-podcast`, `desk-video` (project
  overrides first; a missing preset is skipped, never a second hand-coded table). `GET
  /api/desk/items/:id` gains additive `publishSummary: { bundle: { exists, path?, sha256?,
  safetyStatus?, variants: string[] }, receipts: [{ key, target, plugin, profile, mode, status,
  effect, attemptId, publicUrlVerified, url?, error?, finishedAt? }] }`: the bundle is read via
  `resolveBundlePath` + `BundleSchema` with the file's SHA-256 and variant keys, and receipts are the
  `ReceiptSchema`-validated rows under `4-publish/receipts/*.json`; `url` is projected only when it
  is an `http(s)` non-loopback URL.
- **One store for the workbench (G869 0527):** `openDeskStore` now opens `<works>/kk.db` — the same
  file `openStore` opens — with `journal_mode = WAL` and the shared `SQLITE_BUSY_TIMEOUT_MS = 30000`, and applies the
  **store's** migration journal (the desk tables arrive through `0005_desk_merge`). A caller passes
  `legacyDeskDbPath` (`<works>/kk-desk/desk.db`), which the opener folds in on first use and then
  leaves alone; `resolveDeskRoots().dbPath` and `deskPaths().db` resolve to `kk.db` while
  `legacyDbPath`/`legacyDb` keep pointing at the pre-merge file, and `files/`/`articles/`/`exports/`
  stay under `kk-desk/`. A pre-merge standalone `desk.db` is still recognized by its
  `__kk_desk_migrations` journal and upgraded through its own journal; the orphaned-`-wal` repair runs
  for either shape, because a sidecar whose main file is gone breaks any opener.
- **desk.db → kk.db merge (G869):** migration `0005_desk_merge` creates the seven Media Desk tables
  (`desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`,
  `desk_accounts`, `desk_account_posts`) plus their indexes at their **final** shape (every column the
  desk's own `0001`–`0006` journal added is inline, no `ALTER`) and a `desk_merge_state` marker table.
  The `desk_` prefix is what keeps zero collision with the store's own objects. `migrateLegacyDeskDb`
  (`packages/kk-store/src/desk/migrate-db.ts`) is the one-shot fold: absent legacy file → `no-legacy`
  with nothing written; marker present → `already-migrated`; otherwise it copies `desk.db` and its
  `-wal`/`-shm` sidecars into `<desk dir>/backups/desk-<stamp>.db` **before** any write, then
  `ATTACH`es the legacy file and copies all seven tables with `INSERT OR IGNORE` inside one
  `BEGIN IMMEDIATE` transaction that also records the marker. A pre-0510 database with unprefixed
  table names is accepted, and only the columns both schemas share are copied.
- **Captured reader comments (0561 R1):** additive migration `0006_desk_post_comments` adds
  `desk_account_posts.comments_json TEXT NOT NULL DEFAULT '[]'` to the store chain — the standalone
  desk chain adds the same column as `0007_desk_post_comments`. The cumulative integer `comments`
  count is unchanged; `ImportedPostSchema.commentItems` (`ImportedComment[]`, optional, max 200)
  serializes into `comments_json`, and `migrateLegacyDeskDb` copies it when the legacy file has it or
  lets the column default fill `'[]'` when it predates 0007.
- **Format-adaptive Studio (G868 R6; 0559 A/V studio):** `studio-panel.tsx` keeps only what all formats share — the
  title/save header, the action row and the revision rail — and delegates the body
  by `studioFormatOf(item)`: `studio-article.tsx` (editor with a live Markdown **preview built from
  parsed blocks**, never `dangerouslySetInnerHTML`; selecting text seeds the rail's quote; the 1920×1080
  cover compositor and the figure list), `studio-image.tsx` (prompt + `format`/`style` preset pickers
  read from `GET /api/desk/presets`, plus the rendered gallery), `studio-storyboard.tsx` (**every**
  recorded shot — the 6-tile cap is gone — with an editable Logline and Locked Character Sheet beside
  the grid, a daisyUI `<dialog class="modal">` Shot Lightbox beside Revise/Regenerate, and the Promote
  Storyboard → Video `brief.yaml` form), and `studio-media.tsx`/`studio-av.tsx` (`song`/`podcast`/
  `video`: the format-adaptive A/V production studio — live workflow stepper from
  `workflowStepsForFormat`, per-format pre-launch parameter form, editable brief/lyrics/script, an
  HTML5 `<audio>`/`<video>` player bound to `/api/desk/files/…` with the run's `.vtt` caption track, a
  contextual HITL decision card built by `buildHitlPrompt` that posts `answer`/`answerText` through
  `client.continueRun`, Take 01/02 players with `checks.json` LUFS/peak/verdict telemetry for
  `kk-music`, `verification.json` H.264/AAC/geometry/fps/duration probe for `kk-video-generate`, and
  `Inspect run` deep links to `#tab=inspector&run=<runId>` — **no** duplicate `ExternalJobsPanel`, which
  renders only in the Hub Needs Attention strip). The pure rules live in `studio-av-view.ts`; `av` tab
  hosts the A/V studio for `song`/`podcast`/`storyboard`/`video` items.
- **Insights controls (G868 R4):** the tab's `7d | 30d | 90d` presets drive `dailyViewBuckets`, the KPI cards (views, likes and the platform count), the top-pieces table and the chart/table from one `windowDays` — `metricsInWindow` folds cumulative rows first, then keeps the window's days, so every surface sums the same rows; **Import CSV** posts `POST /api/desk/insights/import` (`{csv}`, refused above the 200 000-character `CSV_IMPORT_LIMIT`) and **Add manual metrics** posts the ops plane `{op: 'metric.upsert', ...}` (non-negative integer `views`/`likes`/`comments`/`shares`, blank = 0); **Learn rules** posts `/api/desk/insights/learn` and lists the proposals, which stay inactive until the Styles tab activates them; the **Channels & Bots** grid projects `GET /api/desk/channels` verbatim (`channelCards`) and degrades to a hint when the route fails or is empty.
- **Styles, rules and the preset catalog (G868 R5):** `GET /api/desk/presets` (read-only) projects the
  four preset families the Styles tab browses — `image`, `music` and `video` as the YAML files under
  their generator plugins' `presets/{formats,styles|themes}` with a `~/.config/kk/<family>-presets`
  user overlay, and `voice` as the profile names of every engine whose entry in
  `plugins/kk/scripts/voice-engines.json` names a `profiles` file (both shapes: a top-level name map,
  or a `profiles` array whose entries carry a `name`) plus `~/.config/kk/voices/*-profiles.json`.
  An unreadable voice registry leaves the shipped list empty; user files still show. Order is
  low → high, so a user preset replaces the shipped one of the same name; an absent root is an empty
  family and one malformed registry is skipped, never a failed route. No plugin is imported, so no
  generator runtime reaches the Board API bundle. Writing rules and operator style cards are mutated
  through the ops plane — `rule.upsert` (`{id?, text, active}`), `rule.delete` (`{id}`),
  `style.upsert` (`{id?, name, locale, tone, directives}`) and `style.delete` (`{id}`) — which write the
  durable `<config>/desk/{rules.json,styles.json}` through the same config writers the CLI uses. A
  shipped style preset is immutable: editing or deleting one answers 400 `desk.style.builtin`, and an
  unknown rule answers 400. `DeskClient.presets()` is the browser boundary.
- **Schedule & Ops — full-width calendar and bot feedback collectors (G87 R6/R7, task 0561):** the Schedule
  sub-tab renders a 100%-width five-week Monday-first month grid (`table.kk-desk-month`, seven `th` columns,
  padded to five weeks and kept at six when the month needs it) inside a `Month (Full) | Week Focus` toggle
  with format filter chips (`All | Article | Image | Storyboard | Song | Podcast | Video`), Prev/Today/Next
  navigation and tall multi-line event cards (local `HH:MM` time, format badge, stage badge, click-to-open
  into the item's Studio tab); events sit on `scheduled_at` then `published_at` only, and an unscheduled item
  never lands on its edit day. Below the calendar a horizontal two-column `.kk-desk-rail` dock holds **Up Next
  Queue** (slotted, unpublished, soonest first) and **Unscheduled Ready** (staged `ready` with no slot, oldest
  waiting first); dragging a dock entry onto a day or picking it and pressing that day's `set` button posts
  `{op: 'item.update', id, patch: {scheduledAt}}` through the shell's guarded seam, and non-published event
  cards carry a clear button (`scheduledAt: null`). Published cards are inert. All geometry is pure in
  `apps/board/src/desk/schedule-view.ts` (`buildScheduleGrid`, `buildScheduleQueues`, `scheduleSlotPayload`,
  `focusDayFor`). The Collectors sub-tab (`collectors-panel.tsx`, replacing the interim
  `CollectorsNotice`) reads `GET /api/desk/readback` plus `GET /api/desk/accounts` and renders one card per
  platform from `collectors-view.ts` (`collectorCards`: bot profile + inventory readiness, `kk bot plan`/
  `kk bot exec` source, status pill, connected handles, the attributed Trace run) with **Configure** (the
  modal validates through `validateCollectorDraft`, saves via `POST /api/desk/readback` and offers **Test
  Probe** through the same route with `probeOnly: true`), per-card **Sync** (`POST /api/desk/insights/sync`
  with `{platform, handle}`), **↻ Sync All Ready Bots** (`{all: true}`), and `Trace →` links to
  `#tab=inspector&run=<runId>`. **Captured Audience Feedback** flattens every synced post's `commentsJson`
  (`audienceFeedback`, defensive parse + dedupe) and promotes a comment with **→ New Idea** (`item.create`)
  or **→ Learn Rule** (`rule.upsert`, `active: false`). Every mutating control honors the action-plane lock
  (`disabled` prop); Insights (`7d|30d|90d`, CSV/manual modals, Learn rules) and Brand & Styles (cards, rules,
  preset tabs) stay operational unchanged on the same sub-nav. Board CSS rules are scoped under
  `.kk-board.kk-board-desk` and consume `--color-spur-*` tokens only.
- **Media Desk 3.0 shell (G87, task 0556):** the tab strip is `hub · editorial · av · publish · ops ·
  inspector` and the hash carries
  `#tab=<hub|editorial|av|publish|ops|inspector>[&item=<id>][&type=<article|image|storyboard|song|podcast|video>][&run=<runId>][&ops=<schedule|insights|collectors|brand>]`;
  `ops` is read only under `tab=ops` and `type` is omitted at `all`. G88/0565 appends the interim content consoles
  `daily` (`Daily AI News · interim`, `&day=<YYYYMMDD>`, defaulting to the newest day of the last 31
  local days) and `itc` (`IT Content · interim`, `&slug=<slug>`); `day`/`slug` are kept only on their
  own tab and dropped when malformed (`docs/design/kk-desk-interim-consoles.md`). The `itc` picker reads
  `slug · state · title`, defaults to the newest folder, and its "New run from brief" form previews then
  launches `article-new`, selecting the folder once `/api/articles` lists it (G88/0566); both consoles read
  the configured works root (`KK_WORKS_DIR` > `works_dir`), not the Board's cwd. 2.0 tabs still resolve —
  `ideas`/`content` → `hub`; `schedule`/`insights`/`styles` → `ops` with `ops=schedule|insights|brand` —
  so saved links keep working. A hash that is only another spelling of the current state (a 2.0
  tab, a dropped `type=all`) is rewritten in place with `history.replaceState`, so it adds no
  history entry and Back still leaves the state; a real tab or Studio change keeps pushing one.
  Tab routing, legacy mapping and the Needs-Attention counts/deep links are pure functions in
  `view.ts` (`parseDeskHash`, `formatDeskHash`, `buildNeedsAttention`). **Failed Runs** and **Paused
  Operator Gates** have no producer yet — no production row is ever written `failed`, `paused` or
  `waiting` — so each shows `—` with *Not reported yet* rather than a `0` that would read as all
  clear (`NeedsAttentionCard.reported`); the card keeps its link. An item whose detail read fails is
  left out of the strip and the quality pills, and the shell names it (`1 item unreadable`).
- **Run Trace & Artifact Inspector (G87 R8, task 0557):** the `inspector` tab reads three run
  families through `apps/cli/src/desk/run-inspector.ts` (`listDeskRuns`, `inspectDeskRun`,
  `readRunArtifact`, `classifyRetrySafety`): **Generation** and **Publish** from
  `desk_productions.workflow_run_id` (plus the JSON output's `workDir` or the item's
  `kk-desk/articles/<slug>` dir), **Bot Fetch** from `<worksDir>/kk-desk/readback-runs/<runId>/run.json`
  (an absent `readback-runs/` tree yields zero fetch runs, never `ENOENT`), and matching Spur states
  under `<projectPath>/.spur/memory/runs/*.state.json` (desk workflow names or already-indexed run
  ids), with `.spur/run/<runId>` as the last-resort `workDir`. `GET /api/desk/runs` (read-only,
  same-origin, no `X-KK-Action`) answers `{runs: DeskRunSummary[]}` newest first, applying the query
  filters `category=generation|publish|fetch`, `status=running|paused|failed|succeeded`, `itemId` and
  `limit` (1–100, default 50); an out-of-domain value is 400 `desk.runs.filter_invalid`.
  `GET /api/desk/runs/:runId/artifacts` answers the run detail
  `{run, workDir?, timeline, artifacts, diagnostics, retry}` — the waterfall from `step-timing.json`
  plus one `publish:<key>` step per `4-publish/receipts/*.json` (and a synthetic `publish` step when
  `4-publish/` files exist without receipts), artifact rows carrying explicit
  `availability: 'available' | 'missing'` and their `stepId`, and deterministic diagnostics for
  missing expected artifacts, non-zero step exits, retryable (`status: 'failed' && effect: 'none'`)
  vs unsafe receipts, an invalid receipt, an expired bot profile (`kk bot login`) and a missing
  `brief.yaml` on a `kk-video-generate` run. With `?file=<relPath>` the same route answers one
  `DeskArtifactContent` `{path, availability, sizeBytes, truncated, content?, parsedJson?}`. Every
  artifact read is bounded and jailed: the run's `workDir` must resolve (symlinks followed through the
  `realpath` seam) under one of the allowlisted root families `<worksDir>/kk-desk/articles/*`,
  `<worksDir>/kk-desk/readback-runs/*`, `<worksDir>/(kk-music|kk-solo-podcast|kk-video-generate|kk-article-generate|kk-news-generate)/*`
  and `<projectPath>/.spur/run/*` (otherwise 403 `desk.artifact.outside_root`); the path must be
  relative with no leading `/`, no `\`, no NUL byte and no empty, `.` or `..` segment (400
  `desk.artifact.invalid_path`); its lowercase extension must be one of `.json`, `.md`, `.yaml`,
  `.yml`, `.txt`, `.log`, `.vtt` (403 `desk.artifact.forbidden`); the resolved realpath must stay
  inside that `workDir` (403 `desk.artifact.outside_root` on a symlink escape); a file missing on disk
  answers 200 with `availability: 'missing'`, `sizeBytes: 0` and no body, never a synthesized one; and
  the body is capped at `MAX_ARTIFACT_BYTES = 262144` bytes with `truncated: true` — a truncated
  `.json` returns raw text and is never `JSON.parse`d (`parsedJson` is set only for a complete
  `.json` body that parses). An unknown `runId` is 404 `desk.run.unknown` and a malformed encoded id
  400 `desk.path.invalid`. `POST /api/desk/runs/:runId/retry` sits behind the full action-plane guard
  (`board.actions.enabled`, same-origin `Origin`/`Host`, `X-KK-Action: 1`) and the strict
  `DeskRunRetrySchema` (`{target?: string(1–120)}`), and dispatches only what `classifyRetrySafety`
  proves safe: a publish receipt validated by `ReceiptSchema` with `status: 'failed' && effect: 'none'`
  (matched by receipt key or `receipt.target`), re-launched through the injectable `retryPublish`
  seam whose default narrows `publishLauncher` to `channels: target` with `dummy` from the receipt's
  `mode`; or a read-only Bot Fetch re-run through the injectable `retryFetch` seam. Any other publish
  receipt (`effect: 'unknown'` or `'confirmed'`, `status: 'uncertain'`, a malformed receipt, or no
  failed/`none` receipt at all) is 409 `desk.retry.unsafe`; a generation run is 409
  `desk.retry.use_resume` (resume it through `/api/desk/runs/:runId/continue` or Studio); a `workDir`
  outside the allowlisted roots is 403 `desk.artifact.outside_root`, an unknown run 404
  `desk.run.unknown`, a missing seam 503 `desk.runner.unavailable` and a seam failure 502
  `desk.run.retry_failed`. A dispatch answers 202
  `{runId, category, attempts: [{target, runId, status}]}` (`target: 'fetch'` for a fetch re-run).
  `DeskClient.runs(filter?)`, `runArtifacts(runId)`, `runArtifactFile(runId, file)` and
  `retryRun(runId, target?)` are the browser boundary; `run-inspector-panel.tsx` renders the 2-pane
  console (Run History sidebar with category pills `All | Generation | Publish | Bot Fetch`, a
  `Failed runs only` toggle and status badges; Node Execution Waterfall; artifact tree beside the
  `Structured JSON/File` | `Stdout/Stderr Log` | `Input → Output Diff` viewer with truncation/missing
  banners; diagnostics; `Copy Repro CLI`; and one Retry button per safe target only when the retry
  verdict is safe) over the kit-free `run-inspector-view.ts` (`filterRuns`, `buildStepWaterfall`,
  `computeLineDiff`, `buildReproCliCommand`, `canRetryRun`). `#tab=inspector` with no `run=` renders
  the `inspector-empty` empty state; `#tab=inspector&run=<runId>` opens that run.
- **Editorial & Visual Studio workbench (G87, task 0558):** `studio-panel.tsx` renders a two-row
  Editorial header — row 1 is the format badge, editable title and the seven actions `Save`,
  `Plan & Produce` (`POST /api/desk/produce` with the rail's selected `styleId`), `Undo`, `Quality
  gates`, `Freeze`, `Publish (draft)`, `Export`; row 2 is the six-step daisyUI stepper
  `Idea → Plan → Draft → Quality → Freeze → Publish` whose position is `computeLifecycleStep(item,
  productions)`. `.kk-desk-studio-body` is a single full-width column (the old `1.6fr 1fr` pair left an
  empty right column). `studio-article.tsx` is the 3-column Article Workbench (`260px` rail | `1fr`
  canvas | `320px` inspector): the rail holds the Document Outline (click scrolls the editor),
  attached refs, Style Card selector, a selection-triggered AI Passage Revision (quote chip + custom
  instruction textarea → `POST /api/desk/revise`), the persisted `chat` history and the `undo` stack
  (revert newest or one `seq`); the canvas holds the `Editor | Split | Preview` toggle, the locale
  tabs (`Source` plus frozen `ZH`/`JA`/`EN` from `detectLocaleVariants`), word/char counts, the
  Markdown editor and a sanitized block preview rendered as React elements (no HTML string, zero
  `dangerouslySetInnerHTML`); the inspector holds the three Quality & Safety judge cards
  (`kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` with expandable `findings[]`, from
  `parseQualityVerdicts`), the editable 16:9 Cover Compositor (`canvas` preview, overlay headline,
  cover prompt, **Regenerate Cover** → `client.regen({id, target: 'cover', prompt?})`, **Upload
  Image** → `POST /api/desk/upload`), and the H2-anchored figure strip with per-figure
  `client.regen({id, target: 'figure', anchor})`. `studio-image.tsx` exposes all four `imageJob.kind`
  branches (`cover`, `illustration`, `cards`, `free`) with Format/Style preset pickers from
  `/api/desk/presets`, a `1..4` count selector for `cards`, the visual brief editor, and the
  gallery / XHS card strip with a keyboard-closable (`Escape`) `<dialog class="modal">` lightbox and
  per-asset re-render (`cover-raw.png` → `produce/regen target: 'cover'`, any other asset →
  `produce/regen target: 'asset'` with its own `filename`). Every pure projection lives in the kit-free `apps/board/src/desk/studio-editorial-view.ts`
  (`extractMarkdownOutline`, `parseMarkdownBlocks`, `parseQualityVerdicts`, `detectLocaleVariants`,
  `parseDeskCover`, `buildImageJobRequest`, `computeLifecycleStep`); `DeskClient.item()` exposes the
  existing `chat` and `undo` arrays and `DeskClient.regen(payload)` carries `target: 'figure' | 'shot'
  | 'cover' | 'asset'` (`apps/cli/src/desk/schemas.ts` `DeskRegenSchema`). Image views address files through
  a per-file revision tag (`?v=<n>`) the panel bumps on every successful in-place regen/upload, so the
  cover compositor, figure strip and gallery thumbnails reload the rewritten bitmap.
- **Media Desk 2.0 UI surfaces (G868):** the 2.0 shell state lived in the module's hash as
  `#tab=<ideas|content|schedule|insights|styles>[&item=<id>][&type=<all|article|image|storyboard|song|podcast|video>]`
  (historical: the 3.0 shell above rewrites it on load);
  `type` is omitted at `all`, so a bare link keeps its pre-2.0 shape, and an unknown value falls back
  to `all` instead of an empty workbench. The Content Kanban moves cards with HTML5 drag-and-drop
  (persisting `stage`) while keeping the accessible `<select>` fallback, sorts inside each column with
  the same `sortItems` the table uses, and filters by tag chips derived from `tags_json` plus the
  format filter. The Schedule calendar places a pill on `scheduled_at`, then `published_at`, then
  `updated_at`, and drag/click scheduling (or the pill's clear control) writes `scheduledAt` through
  the guarded `ops item.update` seam; the calendar and its rails take the same search + format filter
  as the Kanban, and every drag source sets a `dataTransfer` payload (Firefox starts no drag without
  one). Status notices are dismissible and each failure renders a classified hint (`offline`,
  `board.actions.enabled` lock, 400 payload, 503 unconfigured runner) keyed on the refusal's `code`,
  which the shell keeps beside the message.
- **Publish Center and channel catalog (G867 R4; consolidated 0560):** the `publish` tab renders
  `apps/board/src/desk/publish-center.tsx` for the hash-selected item (item `<select
  aria-label="Publish item">` + `[data-testid="publish-empty"]` until one is chosen), anchored to
  `docs/design/prototypes/kk-desk/publish-center.html`: the Freeze Gate card (`publish-freeze-gate`:
  bundle existence, truncated SHA-256, safety badge, variant chips, `Re-freeze Bundle`/`Freeze
  Bundle` → `POST /api/desk/freeze` and `Export Local Bundle` → `POST /api/desk/export`), the
  format-filtered Tier 0 (`Tier 0 — Canonical & Blocking`) / Tier 1-2 (`Tier 1–2 — Syndication`)
  channel matrix with live `kk bot` readiness badges and a per-channel `Refresh bot`
  (`client.refreshBot`), the preset dropdown defaulted by `outputType`, the Rehearsal (`dummy`) |
  Draft (`draft`) | Live (`live`) selector, the 9-node `kk-publish` DAG strip
  (`publish-dag`/`publish-dag-node` with `data-node-id`/`data-state`), and the Delivery Receipts
  table (`publish-receipts`): status/effect badges, clickable URLs only when `isSafePublicUrl`,
  per-row `Retry` and `Retry Failed (effect: none)` → `client.retryRun(runId, target)` only for
  `status: 'failed' && effect: 'none'` receipts of a tracked publish run, and `Inspect Run` links to
  `#tab=inspector&run=<runId>`. The launch button (`publish-launch`) posts `launchPayload` (now
  carrying `mode`) with the chosen preset through `client.publish`/the shell's guarded `run`, and is
  disabled whenever `canLaunchPublish` refuses (no frozen bundle, no selected channel, or live with
  any selected channel not `ready`); every freeze/export/refresh/retry control is disabled when
  `board.actions.enabled` is off, so the 403 lock covers every mutation. Studio's duplicate top-bar
  `Publish (draft)` button (`studio-panel.tsx` action row is now Save, Plan & Produce, Undo, Quality
  gates, Freeze, Export) and bottom `PublishDrawer` mount are removed; Studio's header links to
  `#tab=publish&item=<id>` (`kk-desk-publish-link`). Every rule lives in the kit-free
  `apps/board/src/desk/publish-drawer-view.ts` (`modeOptions`, `selectionValid`, `launchPayload`,
  `channelBadgeLabel`, `readyChannels`, `platformChoices`, `publishReceipts`, plus
  `defaultPresetForFormat`, `filterChannelsByPreset`, `groupChannelsByTier`, `canLaunchPublish`,
  `isSafePublicUrl`, `buildPublishDagNodes`) because the component's `@gobing-ai/spur/board/ui` import
  is a types-only host module that `bun test` cannot load. `publish-drawer.tsx` was removed after the consolidation
  (superseded by `publish-center.tsx`); the view helpers stay exported.
  Voice Insights' platform selector reads the same `platformChoices(catalog.platforms)` instead of
  the retired six-name literal, falling back to the canonical list while loading; the catalog is read
  once per client, not on every selection. A recorded publish receipt's run id links to the Board's
  run detail (`DeskClient.runUrl` → `<board>/api/runs/<runId>`, gateway prefix kept).
- **First-party bot readback (G867 R3):** `botReadbackImporter` keeps its in-process `readPosts`
  seam and adds a real `kk bot` driver, both argv-only through the `ProcessExecutor` seam. Per
  platform the operator configures either a declarative collection plan (`plans[xhs] = <plan.json>`,
  run as `kk bot plan <bot> <plan>`) or a JSON endpoint (`endpoints[juejin] =
  https://…/{handle}`, fetched as `kk bot exec <bot> <url>`); a plan's artifacts are scanned for one
  carrying `{ "posts": [...] }`, an endpoint's body is parsed as the same payload, and every post is
  validated by `ImportedPostSchema` before the store sees it. The bot profile each platform reads
  through is `botProfiles[platform]`, defaulting to the canonical platform id, and `probe()` reports
  `unavailable` with `kk bot login <url> --save <bot>` guidance when that profile is missing or its
  recorded expiry has passed. Selectors and endpoints belong to the site, so the adapter never
  invents them: a platform with neither configured is a named `no collection plan or endpoint`
  refusal rather than a silently empty import. `fetchAccount(handle, platform?)` gained the optional
  platform so one adapter can serve the four bot-backed channels.
  The shipped Board and `kk desk insights sync` read those maps from the operator file
  `<dirname(config)>/desk/readback.json` (`{ botProfiles?, plans?, endpoints? }`, each keyed by
  platform; keys are canonicalized, a relative plan path is anchored at the `desk/` dir, endpoints
  must be `http(s)://`). It is re-read on every probe/fetch, so an edit needs no restart; a missing
  file is "nothing configured" and a malformed one reports `kk.desk.config.invalid: readback.json …`
  as `unavailable`. `probe(platform)` checks only the account's own platform, so a ready xhs bot
  never masks a missing juejin bot. `insights sync --platform` canonicalizes its id (`wechat` →
  `wechatmp`) and exits 1 with `kk.desk.platform.invalid` on a non-slug.
  `ImportedPostSchema.platform` canonicalizes every adapter's spelling the same way, so a `wechat`
  post updates the `wechatmp` row instead of splitting the `(platform, external_id)` dedupe key;
  a non-slug fails validation like any other malformed post.
- **Manifest-driven channels and bot readiness (G867 R1/R2):** platform ids are no longer a
  hardcoded enum. `apps/cli/src/desk/channels.ts` derives them from the discovered
  `plugins/publishings/*-pub` manifests (`wechatmp-pub` → `wechatmp`, `xhs-pub` → `xhs`), keeps
  `manual` for offline entries, and normalizes the one legacy alias (`wechat` → `wechatmp`), so
  existing `desk.db` accounts and metrics stay valid. `DeskPlatformIdSchema` is the validated
  replacement for the old enum in `metric.upsert` and `accounts/connect`, and the first-party
  importer's default platform list now names `wechatmp`.
  `GET /api/desk/channels` returns `{ schemaVersion: 1, platforms, channels }`: one row per publish
  plugin with its `publishing.profiles`, the bot its `browserSession.profileName` binds (`exists`,
  `loggedIn` — `null` when the inventory has no session facts), and a readiness verdict
  (`ready` | `needs-login` | `unavailable` | `unknown`). A missing or expired bot profile outranks a
  passing plugin probe, so a logged-out channel never reads `ready`. Probes are cached per handler for
  `CHANNEL_PROBE_TTL_MS` (30 s) behind an injectable seam, so opening Studio does not spawn a `check`
  child on every read. `POST /api/desk/bots/:name/refresh` (guarded by `board.actions.enabled`,
  same-origin and `X-KK-Action: 1`, with the name validated as one path segment) drops that plugin's
  cached verdict, re-probes, and answers the fresh row; an unbound name is 404 `desk.bot.unknown`.
  `DeskClient.channels()` / `refreshBot(name)` are the browser boundary.
  `POST /api/desk/generate` (`DeskGenerateSchema`: `{id, params?}` with a strict optional `params`
  block — `format`, `theme`, `directions` 1–6, `deliveryProfile`, `dryRun`, `voiceProfile`, `language`
  (`zh-CN`/`en`/`ja`), `targetDurationMin` 1–90, `briefFile`, `runtimeFile`) launches the long-running
  generation workflow the item's output type is registered to: `song` → `kk-music` with `idea_file` =
  the item's desk-idea Markdown or `topic` = its title (`format` defaults `song`; `theme`,
  `directions`, `delivery_profile`, `dry_run` forwarded when supplied); `podcast` → `kk-solo-podcast`
  with `work_dir = <works>/kk-solo-podcast/<slug>` (`voice_profile`, `language`,
  `target_duration_min` forwarded); `video` → `kk-video-generate` with `brief_file` resolved from
  `params.briefFile` else the latest completed `video-brief` production, verified inside `worksDir` and
  required to exist (still `kk.desk.generate.brief_required` when absent, `kk.desk.generate.brief_refused`
  when a path escapes the works root), plus `run_dir`, `works_root` and an optional `runtime_file`
  (`params.runtimeFile` else the promoted runtime beside the brief). It goes through the
  `createSpurWorkflowLauncher` seam (`spur workflow run <workflow>.yaml --vars … --async --json`),
  writes a `generate` production carrying the `runId` after a successful launch, and answers 202
  `{productionId, workflow, runId, status}`, so the continue route can resume the run's HITL gates.
  It refuses with 400 `desk.generate.refused` for in-process formats (`article`/`image`/`storyboard`
  use `produce`) and for a `video` item with no promoted brief.
  `POST /api/desk/storyboard/promote-video` (`DeskPromoteVideoSchema`: `{id, audioPath, format?`
  (`editorial`|`avatar`|`hybrid-pip`, default `editorial`), `style?` (`neutral`|`daily-ai`|`salty-pilot`,
  default `neutral`), `provider?` (one of the shared `VIDEO_RENDER_PROVIDERS` names: `local-ken-burns`|`wan21-i2v`|`comfyui-minimax-h3`|`musetalk`|
  `echomimic-v2`), `allowEditorialFallback?`, `createVideoItem?` (default `false`)}) materializes
  `<works>/kk-video-generate/<slug>/brief.yaml` from a `storyboard`/`video` item's shots: the audio
  path is realpath-jailed inside `worksDir` (403 `desk.video.audio_refused` on escape, 400
  `desk.video.audio_required` when missing), the brief carries only `VideoBriefSchema` keys (`title`,
  brief-relative `audio`, existing shot `images`, `format`, `style`, `description` from the `## Logline`
  section), and a sibling `runtime.yaml` matching `VideoRuntimeSchema` is written only when `provider`
  or `allowEditorialFallback` is given (local editorial stays the default). It records a completed
  `video-brief` production `{briefFile, runtimeFile, format, style, shotCount}` on the target item
  (a new `video` item when `createVideoItem` is true) and answers 201 `{briefFile, runtimeFile,
  targetItemId}`; `DeskClient.promoteStoryboardToVideo(payload)` is the browser boundary.
- Board parity: `/api/desk/*` exposes `state, items, items/:id, collect-inbox, templates, presets,
  insights, channels, runs, runs/:runId/artifacts, files/:path` (GET) and
  `ops, undo, capture-url, upload, produce, produce/regen, revise, export, style/extract,
  insights/import, insights/learn, quality, freeze, publish, generate,
  storyboard/promote-video, runs/:runId/continue, runs/:runId/retry, bots/:name/refresh` (POST). Every POST
  fails closed with 403 when `board.actions.enabled` is false, requires `X-KK-Action: 1`, refuses a cross-origin request or
  a `Host` ≠ `Origin`, parses its body through a strict Zod schema under a 512 KB cap, and serves
  media only through a `realpath` jail (403 on escape, 404 on absence). A model/launcher seam that is
  not configured answers 503 `desk.runner.unavailable`.

- **Board module UI (G864).** `apps/board/src/desk/` renders on the host kit
  (`@gobing-ai/spur/board/ui`: `ModuleShell`/`ModuleHeader`/`ModuleTabs` + `Card`/`Button`/`Badge`/
  `Diagnostic`/`EmptyState`/`Loading`) inside `.kk-board.kk-board-desk`, with the append-only tab strip
  `hub · editorial · av · publish · ops · inspector` (G87 shell; 2.0's
  `ideas · content · schedule · insights · styles` still resolve — see "Media Desk 3.0 shell") and the
  Studio workbench opened by selecting an item
  (the panel element persists so `ModuleTabs`' `aria-controls` never orphans). `#tab=<tab>&item=<id>`
  is the module's state, so reload and Back preserve both. One file per view —
  `hub-panel`/`content-panel`/`delegated-tabs`/`run-inspector-panel`/`schedule-panel`/
  `insights-panel`/`styles-panel`/`studio-panel`, plus
  `voice-insights` — over the pure projections in `view.ts` (`monthGrid`, `dailyViewBuckets`,
  `platformShares`, `topPieces`, `scheduleRail`, stage/series/cover rules) and
  `run-inspector-view.ts` (the Run Inspector's filter, waterfall, diff, repro and retry rules), and
  the single HTTP seam `client.ts`. All layout rules live in `apps/board/src/shared/board.css` scoped to
  `.kk-board-desk` and consume only `--color-spur-*` tokens, so light and dark follow the host theme;
  `vendors/dsh-media-desk` is a UX reference only and `scripts/tests/board-package.test.ts` asserts
  neither the emitted bundle nor its stylesheet mentions it.

## 2. Configuration keys

Product file: `$KK_CONFIG` (default `~/.config/kk/config.yaml`). Spur harness config stays under
`.spur/config.yaml`.

| Key | Type | Default | Description |
| ----- | ------ | --------- | ------------- |
| `works_dir` | string | `<cwd>/.works` | Works root for run workspaces (`KK_WORKS_DIR` wins). ADR-042: cwd-relative — headless/cron callers must run from a stable cwd or pin this key; the config root never holds disposable run data |
| `workflows_dir` | string | `$HOME/.config/kk/workflows` | User-override root for workflow YAMLs (`KK_WORKFLOWS_DIR` wins); resolution falls back: this → `KK_WORKFLOWS_SOURCE` → bun global → npm global → kk package root → repo checkout. ADR-042: an override silently wins over newer shipped copies — keep it deliberate and re-diff after upgrades, or omit the key |
| `defaults.maxResults` | int | `8` | STORM ingest cap |
| `defaults.fixture` | bool | `false` | STORM live vs fixture |
| `content_types.<type>` | object | built-in `itc` / `news` + the six Media Desk formats (G866) | Content workflow, writer skill, publish preset and per-channel mode switches; resolved by `kk article` / `kk news` (`0363`) |
| `image_routes.<cover\|card\|figure\|desk>` | object (`provider` required; optional `model`, `fallback`) | none |
| `jobs.cloned_voices` | list of profile names | empty (all cloned/replicated profiles refused) | B81 / 0590: voice profiles permitted for agent-mode jobs beyond stock `instruct`/`prompt` entries with no reference audio (every Gemini and Voicebox profile, every operator-added one). A refusal names this setting |
| `jobs.spend` | object (`cap_usd_30d`, `image_usd`, `voice_usd_per_1k_chars`) | none (paid agent jobs refused) | Agent-mode spending cap (B81 / 0589): a 30-day USD cap and per-provider prices (per image; per 1,000 voice characters); wrong types or negative numbers exit 2 naming the key; a paid provider without a price or a missing cap refuses the job, and every refusal says daily-run spending is not counted. Reservations live in `job_spend` (migration `0007_job_spend`), reserved atomically with the cap check before election and settled on success (voice to its estimate; image to priced `metadata.images[].provider`). A price of 0 must be written explicitly |
| `jobs.protected_start` | `HH:MM` local time | `04:30` | Daily-run protected window (B81 / 0588): a heavy local job starts only when its full deadline ends at or before the next occurrence and never within the 10 minutes after it; an invalid value exits 2 naming the key. The local-model slot lives as one `local-model` lock row in the `kk.db` of a configured absolute `works_dir` (or the job's own works root) |
 Named image provider routes (B9 / 0585, `docs/design/media-provider-registries.md` §3.2): `provider` is one of the 14 image provider names; omitted `model` means the provider's default; `fallback` is `true` or a provider list and omitting it means no fallback. Cover/card routes lose to a raw `cover_provider` / `xhs_provider` key in `workflows.kk-news-generate`; a raw `cover_model` / `cover_fallback` (or `xhs_*`) key replaces that route field; a figure route wins, else an h3-local cover carries over. `h3-local` always runs model `h3` with no fallback. An unknown route, provider, field, wrong type or unsafe model exits 2 naming the key; Media Desk resolves `desk` from the config per image request |
| `desk.root` | string | `~/kk-desk/ideas` | Durable Media Desk ideas root: one `<slug>.md` (`desk-idea/v1`) per item, outside disposable `.works/` (ADR-042). `--desk-root` beats `KK_DESK_ROOT`, which beats this key. A value resolving inside `works_dir` is refused (`kk.desk.root`, exit 1); `kk desk sync` rebuilds `desk.db` from it |
| `plugins.<collection>.<name>.env` | map of scalars | — | Injected into that plugin's process env at `spawnPluginEntry`. Real env vars win (`flag > env > config > compiled default`). Collection names: `ingestions` / `generations` / `publishings`. Missing file or missing key → no extra env. Empty-string values are skipped. |

## 3. Environment variables

| Var | Required | Description |
| ----- | ---------- | ------------- |
| `NODE_ENV` | no | Set to `test` by workspace test scripts |
| `POSTSURFING_BIN` | no (surfdash-pub) | Path to the `postsurfing` binary the Surfdash transport invokes (default: on PATH) |
| `ZENN_REPO` | yes (zenn-pub) | Zenn/GitHub repository path the Zenn transport publishes into (`npx --yes --package zenn-cli@0.5.4 zenn new:article` + pathspec-scoped `git add/commit -- articles/<slug>.md` + `git push origin main`). `npx <name>` resolves the npm package *named* `<name>`; package `zenn` was unpublished 2021-04-20, so `--package` names the real `zenn-cli` explicitly |
| `ZENN_USERNAME` | no (zenn-pub) | Zenn account name for the reported article URL (`https://zenn.dev/<user>/articles/<slug>`). Unset → `url` is omitted and `message` names this var, because `https://zenn.dev/articles/<slug>` (no username segment) 404s |
| `QIITA_TOKEN` | yes (qiita-pub) | Qiita API v2 token; sent as `Authorization: Bearer <token>` on `POST /api/v2/items` |
| `KNOWLEDGE_KIT_PUBLISH_TRANSPORT` | no | `fake` selects `FakeFileCliTransport` instead of the real transport — the offline harness switch, identical across `surfdash-pub` / `zenn-pub` / `qiita-pub` |
| `KNOWLEDGE_KIT_PROJECT_ROOT` | no | Project root the executor hands to every spawned plugin (default: the `kk` process cwd). `content-gen`'s STORM stages pass it as `spur agent run --cwd` so agents anchor to the project, not the plugin package dir |
| `KK_PLUGIN_PATH` | no | `path.delimiter`-separated (`:` POSIX / `;` win32) extra plugin roots to union with the default discovery roots; relative entries resolve against the cwd and returned roots are absolute (ADR-012); overridden by `--plugins-root` |
| `KK_CONFIG` | no | Path to the operator YAML (`works_dir`, workflow defaults, `plugins.<collection>.<name>.env`). Default: `~/.config/kk/config.yaml` |
| `KK_DESK_ROOT` | no (desk) | Durable Media Desk ideas root; beats config `desk.root`, loses to `--desk-root`. A path inside `works_dir` is refused (exit 1) unless a test fixture opts in via `allowIdeasInWorksDir` |
| `FIRECRAWL_API_KEY` | yes (web-search live) | Bearer token for the live Firecrawl client (task 0057; selected when `fixture` is absent/false) — unset → exit 1, no `--out` (fail loud) |
| `VOICEBOX_URL` | no (voice-gen) | Origin for Voicebox REST API (default: `http://127.0.0.1:17493`). Local origins (`127.0.0.1`/`localhost`/`::1`) are **auto-started** when not already healthy (0146): voice-gen spawns the server binary detached, polls `/health` for 30s (500ms interval, fixed defaults), logs stderr to `/tmp/voicebox-server.log`. Non-local URLs and a missing binary (`VOICEBOX_SERVER_BIN`, default `/Applications/Voicebox.app/Contents/MacOS/voicebox-server`; data dir `VOICEBOX_DATA_DIR`) are configuration errors — fail loud, never spawn |
| `VOICEBOX_REQUIRE_GPU` | no (voice-gen) | `1`/`true`/`yes` turns the silent-CPU-fallback report into a failure. `/health` answering `gpu_available: true` with a non-GPU `backend_variant` (e.g. `cpu`, measured at ~5.6x RTF on 2026-11-20) always logs a loud warning; this flag makes it fatal instead (task 0417 R2) |
| `DAILYNEWS_LANGUAGE` | no (dailynews-gen) | Broadcast language passed through `kk executor run`; `zh` (default) or `en` |
| `DAILYNEWS_TITLE` | no (dailynews-gen) | Optional broadcast title passed through `kk executor run` |
| `VOICEBOX_DEFAULT_PROFILE` | no (dailynews-gen/voice-gen/omni-voice-gen/gemini-tts/voxcpm-tts/vibe-voice-tts) | Default profile name/ID when the news workflow or segment/doc omits profile |
| `VOICEBOX_TIMEOUT_MS` | no (voice-gen) | Per-request timeout in ms (default: `600000`) — bounds both the generation poll and every Voicebox HTTP call (`/health`, `/profiles`, `/generate`, `/history/<id>`, `/audio/<id>`, `/transcribe`) |
| `VOICEBOX_POLL_MS` | no (voice-gen) | Poll interval in ms (default: `1000`) |
| `VOICEBOX_ENGINE` | no (voice-gen) | TTS engine override when script/profile omit it (`qwen` default; `qwen_custom_voice` has no clone support) |
| `VOICE_GEN_FAIL_ON_QC` | no (voice-gen, omni-voice-gen, gemini-tts, voxcpm-tts, vibe-voice-tts) | `true` fails generation when the QC audit fails (fidelity/duration/repetition); the daily workflow does **not** route on `metadata.qc.passed` — degradation-class audits publish warn-only and surface in the run report's `## 音频 QC` block (0140), while the credibility-damaging `repetition_detected` class is hard-failed upstream by 0139 R5a |
| — (per-segment verify) | no (voice-gen) | Unconditional post-generation check: each segment's audio is transcribed back and compared against the source text (`transcriptionFidelity`); below `TRANSCRIPTION_FIDELITY_FLOOR` (0.15) the segment is regenerated (≤2 retries) with a varied seed and halved `max_chunk_chars` (floor 100). Final attempt always accepted; the QC audit (which reuses the stored transcription) remains the backstop. Catches contiguous loop garbage the server's gap-based runaway detector misses (dogfood 2026-09-03) |
| `EPISODE_PLAN_MAX_ITEMS` | no (episode-plan-gen) | Caps selected episode items (default `20`); the daily workflow passes `plan_max_items` through |
| `EPISODE_PLAN_DATE` | no (episode-plan-gen) | Optional run date stamped into the plan Content metadata (`planDate`) |
| `EPISODE_PLAN_MODE` | no (episode-plan-gen) | Mode selector when the executor flag is unavailable: `plan` (default) or `filter`; precedence `--mode` flag > env > `plan`, unknown value → exit 1 naming both sources (0097 — the workflow's `quality-control-content` state sets `EPISODE_PLAN_MODE=filter` because `kk executor run` forwards only `--in`/`--out`) |
| `QC_CATEGORIES` | no (episode-plan-gen `--mode filter`) | Comma-list category allowlist for the quality controller (default `ai-news,ai-industry`); unknown category → exit 1 (fail loud) |
| `QC_MIN_QUALITY` / `QC_MIN_IMPORTANCE` / `QC_MIN_URGENCY` / `QC_MIN_IMPACT` | no (episode-plan-gen `--mode filter`) | Inclusive per-dimension minimums, integers 0–5 (defaults `2`/`3`/`2`/`1` — 0099 calibration from 0098 dogfood: 3/3/2/2 rejected 20/20 live candidates); non-integer or out-of-range → exit 1, never clamped |
| `QC_MIN_EPISODE_ITEMS` | no (episode-plan-gen `--mode filter`) | Episode floor (20261002, default `8`): when fewer docs survive the filter, rejects that failed ONLY the importance minimum (source-tier base — the softest dimension on a thin news day; quality/urgency/impact/category stay hard) backfill strongest-first (importance desc → planScore desc → plan order), each stamped `metadata.backfilled: true` and removed from the `.rejected.json` audit; best-effort when the eligible pool is short. Floor exceeds the spoken target because the prompt-layer 选题边界 drops policy items after this gate. Positive integer, non-integer or `0` → exit 1. Workflow pin: `qc_min_episode_items` (kk-daily-ai-voice) |
| `CONTENT_LANGUAGE` | no (content-gen) | Writing language directive for STORM outline/article/polish (`zh` = Simplified Chinese incl. title); the daily workflow passes `language` through |
| `KK_IMAGE_MAX_IMAGES` | no (image-gen) | Per-run image budget cap (compiled default `4`). Precedence `spec.maxImages` → this → default; non-integer or `< 1` → exit 1 naming the value |
| `H3_IMAGE_MLX_BIN` | no (image-gen) | Absolute path to the local `h3gen.sh` wrapper (default: unset). Its presence is the `h3-local` provider's whole readiness test — a venv, weights or mounted volume are NOT probed at selection time (0379, feature K2) |
| `H3_LOCAL_TIMEOUT_MS` | no (image-gen) | Per-call bound for one local H3 render (default `1800000`, 30 min): a cold 1024² text-to-image run measured 6–7 min and a two-reference edit 27 min 46 s, so a tighter default would kill paid-for local work. `ProviderOptions.timeoutMs` (tests) outranks it |
| MiniMax image retry | adapter behavior (0339) | Explicit generation failures with business code `1000`, `1001`, `1024`, `1033`, or transient HTTP status receive at most three same-provider/model attempts with 1s/2s backoff, sharing the existing 300s request deadline. Backoff aborts at that deadline. Numeric policy/auth/quota/parameter errors remain terminal even with vague messages or HTTP 5xx; diagnostics preserve `status_code`. Ambiguous transport errors and image-download failures do not regenerate. Cross-provider fallback remains opt-in. [Provider code reference](https://platform.minimax.io/docs/api-reference/errorcode). |
| `KK_IMAGE_DRY_RUN` | no (image-gen) | `1` composes every prompt and selects the provider but spends nothing (`metadata.dryRun: true`). The illustration anchor-plan check still runs on this branch (0169) |
| `KK_IMAGE_PRESET_PATH` | no (image-gen) | `path.delimiter`-separated extra preset roots, lowest → highest after builtin → `~/.config/kk/image-presets` → `<KNOWLEDGE_KIT_PROJECT_ROOT>/.kk/image-presets` (ADR-012 root order); non-directory entries are skipped |
| `SURFDASH_ROOT` | no (surfdash-pub) | Surfdash checkout root; default derives from `POSTSURFING_BIN` (`<root>/scripts/<cli>`). The article markdown must land at `content/posts/articles/<locale>/<slug>/index.md` |
| `SURFDASH_LOCALE` | no (surfdash-pub) | Content locale directory for the published post (default `zh`); the scheduled daily voice2 prepare/publish stages pin `zh` so an inherited caller locale cannot select the wrong source tree |
| `SURFDASH_AUTO_PUSH` | no (surfdash-pub) | `0` disables the post-publish deploy seam (git commit/push of the post path + live-URL poll); any other value or unset auto-pushes. Production deploys run from surfdash's `deploy.yml` on every push to `main` — without the seam the article 404s until a manual commit (dogfood 2026-09-12). Before writing anything the seam fast-forwards the checkout onto `origin/main` when local carries no commit of its own (2026-10-22: three publish days died on `! [rejected] main -> main (fetch first)` after the article had been committed on a stale base and the episode had already published); a **diverged** checkout fails the publish naming both counts instead of rewriting history, and an unreachable remote is not fatal (the push then reports the real error) |
| `SURFDASH_URL` | no (surfdash-pub) | Base URL for the live-URL poll and `url` in the Result (default `https://surfing.salty.vip`); article derived as `<base>/<locale>/posts/<slug>` |
| `VOICEBOX_MAX_CHUNK_CHARS` | no (voice-gen) | Max chunk characters (default: `800`, range 100–5000) |
| `VOICEBOX_CROSSFADE_MS` | no (voice-gen) | Crossfade duration in ms (default: `50`, range 0–500) |
| `VOICE_GEN_MP3` | no (voice-gen, omni-voice-gen, gemini-tts, voxcpm-tts, vibe-voice-tts) | When `true`/`1`/`yes`/`on`, transcode sibling WAV to `<outStem>.mp3` with ffmpeg (`libmp3lame`); `metadata.mp3Path` is the absolute MP3. Default off. Missing ffmpeg or transcode failure → fail-loud, no `--out` |
| `VOICE_GEN_MAX_RUN_MS` | no (voice-gen, omni-voice-gen, gemini-tts, voxcpm-tts, vibe-voice-tts) | Total render budget in ms, checked between segments (default: unset = unlimited); exceeded → fail loud before the next segment. Guard against a wedged TTS backend crawling for hours (voice-gen D14; omni-voice-gen D6) |
| `GEMINI_API_KEY` | yes (gemini-tts, or daily visual reviewer in `gemini` mode) | API key sent as `x-goog-api-key` on Gemini TTS/voice-create requests and on the daily visual-review `generateContent` call (either this or `GOOGLE_API_KEY` satisfies the reviewer). Missing → exit 1 before any network call (gemini-tts); the daily reviewer refuses launch exit 5 before work |
| `GOOGLE_API_KEY` | no (daily visual reviewer) | Alternative to `GEMINI_API_KEY` for the daily Gemini visual reviewer; either key satisfies readiness. An API key alone never selects `gemini` mode |
| `GOOGLE_BASE_URL` | no (gemini-tts, daily visual reviewer) | Gemini API origin (default `https://generativelanguage.googleapis.com`); the reviewer calls `<base>/v1beta/models/<model>:generateContent` |
| `GEMINI_TTS_MODEL` | no (gemini-tts) | `gemini-3.8-flash-tts` (default) or `gemini-3.8-flash-lite-tts`; anything else exits 1 naming both |
| `GEMINI_TTS_PROFILES` | no (gemini-tts) | Path to the profile map (`name → {voice}`). Default is the plugin `profiles.json` placeholder |
| `GEMINI_TTS_ASR` | no (gemini-tts) | `off` omits transcription and leaves fidelity/repetition unmeasured; any other value or unset runs ASR |
| `GEMINI_TTS_ASR_MODEL` | no (gemini-tts) | Text model for verbatim transcription (default `gemini-3.8-flash`) |
| `GEMINI_TTS_MAX_ATTEMPTS` | no (gemini-tts) | Retry cap for 429, 5xx, and network errors (default 4) |
| `GEMINI_TTS_TIMEOUT_MS` | no (gemini-tts) | Per-request `AbortSignal.timeout` in ms (default `120000`) |
| `GEMINI_TTS_SEGMENT_TIMEOUT_MS` | no (gemini-tts) | Wall-clock ceiling for ONE segment across every attempt and backoff (default `180000`), so a stalling endpoint cannot multiply the per-request timeout by the attempt count. HTTP 400/401/402/403/404 are terminal — auth/billing failures fail fast instead of retrying (task 0417 R1) |
| `VOXCPM_MODEL` | no (voxcpm-tts) | VoxCPM model id or local snapshot dir (default `openbmb/VoxCPM2`); resolved and retained explicitly before load and checked against vendor exclusion |
| `VOXCPM_DEVICE` | no (voxcpm-tts) | `auto` (default), `cpu`, `cuda`, `mps`; an unavailable requested device fails |
| `VOXCPM_PROFILES_PATH` | no (voxcpm-tts) | Path to the frozen `profiles` registry (default `<plugin-root>/profiles.json`) |
| `VIBEVOICE_MODEL` | no (vibe-voice-tts) | VibeVoice HuggingFace model id or local snapshot dir (default `microsoft/VibeVoice-1.5B`); canonicalized and checked against vendor exclusion |
| `VIBEVOICE_DEVICE` | no (vibe-voice-tts) | `auto` (default: `cuda` → `mps` → `cpu`), `cpu`, `cuda`, `mps`; unavailable requested device fails without silent CPU fallback |
| `VIBEVOICE_PROFILES_PATH` | no (vibe-voice-tts) | Path to the frozen VibeVoice `profiles` registry (`reference`, `cached_prompt`, or single-segment `instruct`; default `<plugin-root>/profiles.json`) |
| `VIBEVOICE_BATCH_MANIFEST` | no (vibe-voice-tts) | Path to JSON array of `{ in, out }` section entries for single-worker batch synthesis |
| `OMNIVOICE_PROFILE_REGISTRY` | no (omni-voice-gen) | Path to the JSON profile registry (profile name → `{ref_audio, ref_text}` clone / `{prompt}` saved clone prompt / `{instruct}` voice design); default `<plugin>/profiles.json`. Unknown profile name → exit 1 naming the profile (D4) |
| `OMNIVOICE_MODEL` | no (omni-voice-gen) | HuggingFace model id loaded via `OmniVoice.from_pretrained` (default: `k2-fsa/OmniVoice`) |
| `OMNIVOICE_DEVICE` | no (omni-voice-gen) | Torch device map override (default: auto — CUDA > MPS > CPU) |
| `OMNIVOICE_SPEED` | no (omni-voice-gen) | Speech speed multiplier (default: `1.0`) |
| `OMNIVOICE_ASR_MODEL` | no (omni-voice-gen) | ASR model for the post-generation fidelity check (default: unset → omnivoice default whisper) |
| `MICROFEED_BASE_URL` | yes (podcast-pub; fallback for surfdash-pub) | Base URL for self-hosted microfeed REST API (e.g. `https://<instance>.workers.dev`); `surfdash-pub` inherits it from `publishings.podcast-pub.env` when uploading a local fallback cover |
| `MICROFEED_API_KEY` | yes (podcast-pub; fallback for surfdash-pub) | microfeed named API key (`mf_…`) with write scope; inherited by `surfdash-pub` from `publishings.podcast-pub.env` for local cover uploads |
| `MICROFEED_TIMEOUT_MS` | no (podcast-pub) | Request / upload timeout in ms (default: `300000`) |
| `PODCAST_PUB_SEO` and the other D9 keys | no (podcast-pub) | Per-episode SEO, slug, numbering, summary, and duration rounding. Defaults and the legacy combination are in `docs/design/podcast-pub.md` (D9 / §5). `PODCAST_PUB_TITLE` remains the show-notes H1, not the episode title pattern. |
| `SUBSTACK_PUBLICATION_URL` | yes (substack-pub) | Publication the Substack editor URL is derived from: the URL without its trailing `/` or `/publish`, plus `/publish/post` (the bare route — Substack rewrites it to `/publish/post/<id>` on autosave; the legacy `/publish/post/new` never rewrites, measured 0193). Unset, blank or non-`https:` → `ok: false` naming this var before any browser opens (there is no default publication — `substack.com/new` picks an arbitrary one). A per-run `options.publicationUrl` (or the CLI's `--publication <url>`) wins |
| `KK_BROWSER_PROFILE_DIR` | no (x-pub `article`, xhs-pub, juejin-pub, infoq-pub, substack-pub, weibo-pub, jike-pub, csdn-pub, cnblogs-pub, sspai-pub, xiaoyuzhou-pub, shipinhao-pub, bilibili-pub) | Shared fallback browser profile dir for the `script` browser transports; a per-channel override wins (`X_PROFILE_DIR` / `XHS_PROFILE_DIR` / `JUEJIN_PROFILE_DIR` / `INFOQ_PROFILE_DIR` / `SUBSTACK_PROFILE_DIR` / `WEIBO_PROFILE_DIR` / `JIKE_PROFILE_DIR` / `CSDN_PROFILE_DIR` / `CNBLOGS_PROFILE_DIR` / `SSPAI_PROFILE_DIR` / `XYZF_PROFILE_DIR` / `SHP_PROFILE_DIR` / `BILIBILI_PROFILE_DIR`). Tiers are resolved by `resolveChannelProfileDir(channel, override)` (`@gobing-ai/publish-harness/browser`, ADR-027); blank values count as unset. Default `~/.config/kk/browser-profiles/<channel>` (`resolveBrowserProfileDir`) |
| `KK_BROWSER_CHANNEL` | no (every browser publish channel) | Playwright channel for `kkBrowserLauncher` (0214): `chromium` (default; full Chromium, also in headless mode) or `chrome` (installed Google Chrome). Blank counts as unset. Headed login and headless check then share one cookie store; Playwright's default headless shell can't read a headed login's cookies |
| `KK_BROWSER_DRIVER` | no (`shipinhao-pub` only) | Automation driver (E99, 0571): `playwright` (default, also when blank) or `patchright`; any other value is refused with the accepted list. A channel whose launcher did not opt in refuses `patchright` before claiming a lease or touching the profile. Set it under `plugins.publishings.shipinhao-pub.env` so other channels keep Playwright; unlike `KK_BROWSER_CHANNEL` it is not copied to sibling plugins |
| `AIHOT_SOURCE` | no (aihot-ingest) | `rss` (default) or `api` (legacy CMS path) |
| `AIHOT_FEED_URL` | no (aihot-ingest) | RSS feed override (default: the constant in `aihot-ingest/src/rss.ts`) |
| `HORIZON_DIR`, `HORIZON_UV` | no (horizon-ingest) | Horizon checkout (default: `~/tools/Horizon`) and uv binary (default: `uv`) |
| `LAST30DAYS_SKILL_DIR`, `LAST30DAYS_PYTHON` | no (last30days-ingest) | Skill directory (default: `~/.agents/skills/last30days`) and Python binary (default: `python3`) |
| `ARTICLE_DATE`, `ARTICLE_BODY_FILE` | no (daily-article-gen) | Article date (default: today); absolute path of an authored body that replaces the template body |
| `CORE_FACTS_DATE` | no (core-facts-gen) | Core-facts date (default: today) |
| `DAILYNEWS_SCRIPT_PLAN`, `DAILYNEWS_STYLE_FILE`, `DAILYNEWS_CURATE_EXCLUDED` | no (dailynews-gen) | Absolute paths set by the daily stage: script plan, style contract, curate exclusions; an unusable plan falls back to the template |
| `EPISODE_PLAN_PER_SOURCE_CAP`, `EPISODE_PLAN_BACKFILL_CAPPED` | no (episode-plan-gen) | Positive per-source item cap; `true` lets capped items backfill a short plan |
| `QC_MIN_CHARS` | no (episode-plan-gen) | Non-negative character floor for the `--mode filter` gate (default: `0`, off) |
| `NEWS_REPORT_DATE`, `NEWS_REPORT_REJECTED_FILE`, `NEWS_REPORT_TIMING_FILE`, `NEWS_REPORT_QC_FILE`, `NEWS_REPORT_PLAN_AUDIT_FILE`, `NEWS_REPORT_BLENDED_FILE` | no (news-report-gen) | Run date and artifact paths; set by `apps/cli/src/run-report.ts` |
| `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_BASE_URL`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_API_VERSION` | key and base URL for the `azure` provider (image-gen) | Azure OpenAI image credentials, endpoint, deployment name and API version (default: `2025-04-01-preview`) |
| `GEMINI_TTS_STYLE` | no (gemini-tts) | One style instruction that replaces every segment's own `instruct` |
| `VOICEBOX_MAX_VERIFY_ATTEMPTS` | no (voice-gen and drivers on it) | Re-synthesis retries per segment after a failed check (default: `2`; `0` leaves it to QC) |
| `VOXCPM_BATCH_MANIFEST` | no (voxcpm-tts) | Batch manifest of `{in, out}` entries rendered on one model load; same as `--batch` |
| `EMDASH_URL`, `EMDASH_TOKEN` | yes (emdash-pub) | EmDash base URL and REST token |
| `EMDASH_COLLECTION`, `EMDASH_PUBLIC_POST_PATH` | no (emdash-pub) | Target collection (default: `posts`); public path template, must contain `{slug}` |
| `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET` | yes for posts (x-pub) | OAuth 1.0a credentials for `POST /2/tweets`; the article path uses the browser profile |
| `X_ARTICLE_REST_MS` | no (x-pub) | `0` removes the rests between article segments (tests) |
| `KK_YOUTUBE_CLIENT_ID`, `KK_YOUTUBE_CLIENT_SECRET`, `KK_YOUTUBE_REFRESH_TOKEN` | yes (youtube-pub) | OAuth2 client and refresh token |
| `PODCAST_PUB_TRANSCRIPT`, `PODCAST_PUB_TRANSCRIPT_URL` | no (podcast-pub) | Enable the transcript (`true`/`1`/`false`/`0`); HTTPS URL of a hosted transcript |
| `PODCAST_PUB_BRIEF_WITHOUT_RECEIPT` | no (podcast-pub) | `true` renders brief notes without a cards file (review mode) |
| `SURFDASH_DIGEST_CHECK`, `SURFDASH_LISTEN_BACKFILL` | no (surfdash-pub) | Digest front-matter gate: `warn` or `off` (default: fail); `off` skips the listen-link backfill |
| `WECHATMP_HEADLESS` | no (wechatmp-pub) | `false` runs the console headed (default: headless) |
| `WECHATMP_ALLOW_PARTIAL_ENRICH` | no (wechatmp2-pub) | `1` tolerates capability-only enrichment warnings |
| `KK_THREADS_DEBUG_DIR`, `KK_WECHAT_DEBUG_DIR`, `KK_WEIBO_DEBUG_DIR` | no (threads-pub, wechatmp-pub, weibo-pub) | Directory for opt-in failure evidence (default: off) |
| `KK_COLAB_BIN`, `KK_COLAB_CACHE_DIR`, `KK_COLAB_SUPPORT_DIR` | no (video-gen) | Colab CLI (default: `colab`); remote weight cache (default: `/content/drive/MyDrive/kk-video-cache`); remote support directory (default: `/content`) |
| `KK_COLAB_ARGS` | set by video-gen | JSON argument list passed to the remote script |
| `KK_COMFYUI_ROOT`, `KK_COMFYUI_MODELS` | no (video-gen, remote) | ComfyUI root (default: `/content/ComfyUI`) and models directory override |
| `KK_ECHOMIMIC_REPO`, `KK_MUSETALK_REPO` | EchoMimic: yes unless `--repo`; MuseTalk: no (video-gen, remote) | Prepared checkouts; MuseTalk bootstraps itself when unset |
| `KK_WAN21_MODEL`, `KK_WAN21_OFFLOAD`, `KK_WAN21_STEPS` | no (video-gen, remote) | Model id (default: `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers`); `model` (default) or `none`; sampler steps |
| `KK_DRIVE_TOKEN_FILE`, `KK_DRIVE_CACHE_FOLDER_ID` | no (video-gen) | Drive token file (default: `~/.config/kk/drive-token.json`) and Drive folder id of the weight cache |
| `KK_CAPTION_MODEL`, `KK_CAPTION_LANGUAGE` | no (video-gen) | faster-whisper model or path (default: `small`); caption language (default: detected) |
| `KK_EXTERNAL_JOB_ID` | set by the job supervisor (video-gen) | Links external work to its job row; a direct run records none |
| `KK_VIDEO_GEN_DIR`, `KK_WIKI_ASR_MODEL_DIR` | model directory: yes for wiki audio | video-gen checkout that supplies the caption worker (default: discovered); local ASR model directory |
| `KK_BIN`, `KK_MUSIC_KK_BIN`, `SPUR_BIN`, `KNOWLEDGE_KIT_SPUR_BIN` | no (stages, content-gen) | Binary overrides (defaults: `kk`, `kk`, `spur`, `spur`) |
| `KK_STORM_AGENT` | no (content-gen) | Agent for the STORM steps (default: `auto`) |
| `KK_ITC_AUTO`, `KK_ITC_MAX_REVISIONS` | set by `kk article generate` | Auto mode and revision cap handed to the article stages |
| `KK_DECISION_HUB` | no (tests) | Module whose default export replaces the decision hub |
| `KK_WINDOW_WAIT` | no (tests) | `skip` returns at once from the publish-window wait; never set by a shipped job |
| `KK_EDITORIAL_COMMIT_OFFLINE`, `KK_PODCAST_PATCH_OFFLINE`, `KK_SURFDASH_PATCH_OFFLINE` | no (tests, rehearsal) | `1` commits without the store claim, or skips the named plugin patch |
| `RAIL_ROOT` | no (`scripts/check-rail-transcripts.ts`) | Root scanned for rail modules |

Variables the platform or harness owns are not listed: `NODE_PATH`, `PWD`, `TMPDIR`, `FORCE_COLOR`,
`CLICOLOR_FORCE`, `HF_HOME`, `MPLBACKEND`, `PYTHONUNBUFFERED`, `UV_PROJECT_ENVIRONMENT` and Spur's `SPUR_*`
run variables.

### Request timeouts

Bun's `fetch` — like WHATWG `fetch` — has no overall request deadline unless a `signal` is passed, so
a stalled peer would hang a workflow step until someone killed the run (task 0156 R5). Every plugin
HTTP call therefore passes `signal: AbortSignal.timeout(<ms>)`, sourced from one module-level
constant per plugin:

| Constant | Value | Scope |
| -------- | ----- | ----- |
| `PROVIDER_REQUEST_TIMEOUT_MS` | `300_000` | Every `image-gen` provider call. Declared in `src/providers/timeouts.ts` (a leaf module) and re-exported from `src/providers/types.ts` — it cannot live in `types.ts` directly, because that file builds the `PROVIDERS` registry from value imports of each adapter, so the constant would create a `types.ts ⇄ <adapter>` runtime cycle (TDZ on `create` for consumers that import an adapter first) |
| `ProviderOptions.timeoutMs` | optional | `image-gen` only, `@internal` test hook: providers resolve the timeout as `options?.timeoutMs ?? PROVIDER_REQUEST_TIMEOUT_MS`, so a test can drive the abort path without waiting 300s |
| `REQUEST_TIMEOUT_MS` | `120_000` | One per plugin in `aihot-ingest`, `web-search`, `emdash-pub`, `medium-pub`, `qiita-pub`, `x-pub`, `threads-pub` |
| `resolveVoiceboxTimeoutMs()` | `VOICEBOX_TIMEOUT_MS` or `600_000` | `voice-gen`, shared by `voicebox-client` and `voicebox-server` |

Already-signalled at the time of the fix and unchanged: `podcast-pub/src/microfeed-client.ts`
(`MICROFEED_TIMEOUT_MS`) and the `surfdash-pub` live-URL poll (`AbortSignal.timeout(5_000)`).

## 4. Public package surface

### `@gobing-ai/kk-core` (`packages/kk-core`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `DocSchema`, `ContentSchema`, `ResultSchema`, `DocListSchema`, `omniVoiceGenContentSchema` | Zod schemas | Pure data contract schemas; `omniVoiceGenContentSchema` pins omni-voice-gen audio output (`format: "audio"`, `metadata.generator: "kk:omni-voice-gen"`, F611/0121) |
| `TargetOutcomeSchema`, `AggregateResultSchema` | Zod schemas | Fan-out aggregate `Result` (spec §3.1): per-target `published \| failed \| skipped` outcomes + summary counters; prior-ledger reads validate through it (0110 I4, 0157 R11) |
| `TargetOutcome`, `AggregateResult` | types | Inferred from the two schemas above (0157 R11) |
| `BriefSchema`, `GeneratorInputSchema` | Zod schemas | **Specified, not implemented** (ADR-007 R3; feature D) |
| `Doc`, `Content`, `Result` | types | Inferred TypeScript types |
| `Brief`, `GeneratorInput` | types | **Specified, not implemented** (ADR-007 R3; feature D) |
| `PLUGIN_KINDS`, `PluginKind`, `PluginKindSchema` | constants & schema | Supported plugin lifecycle kinds |
| `PLUGIN_KIND_COLLECTIONS`, `PLUGIN_COLLECTION_KINDS`, `KK_CAPABILITY_COLLECTION` | constants | ADR-009 collection folder map |
| `collectionForKind(kind)`, `kindForCollection(name)` | functions | Kind ↔ collection directory |
| `kindContract(kind)` | function | Resolves I/O contract per plugin kind |
| `PluginManifestSchema`, `parsePluginManifest`, `PluginManifest` | schema & type | Validation for `plugin.json` manifests (loose object — unknown keys kept) |
| `OperationIOSchema`, `OperationIO`, `PluginOperation` | schema & types | Declared auxiliary-operation IO forms (`doc-list \| markdown`); surface on `PluginRecord.operations` (0110 I3) |
| `discoverPlugins(root)`, `discoverAllPlugins(opts)`, `resolvePluginRoots(opts)`, `listByKind`, `getByName` | functions | Per-root scan, merged multi-root discovery, root resolution, and registry filtering (ADR-012) |
| `PluginRecord`, `PluginOrigin`, `DiscoverAllOptions`, `DiscoveryDiagnostic`, `DiscoveryResult` | interfaces | Structured discovery output types (`misplaced`, `kind_mismatch`, `shadowed` codes; `origin` on every record) |
| `IMAGE_PROVIDER_NAMES`, `ImageProviderName`, `PINNED_IMAGE_MODELS` | constants / type | Shared image provider names (14, registry order) and the `h3-local` model pin `h3` (B9 0585) |
| `VIDEO_RENDER_PROVIDERS`, `VideoRenderProviderName`, `VideoRenderProviderSchema` | constants / type / schema | Ordered video provider names (zod-free `./video-providers` subpath) and the schema built from them (B9 0586) |
| `renderContentMarkdown(content)`, `renderContentMarkdownFile(in, out)`, `main()` | functions | Content → research-report markdown (frozen template) + `--in`/`--out` file/CLI wrapper (task 0058). **C5 (ADR-013):** drops the `## Outline` replay (applied to the byte-identical `plugins/kk/scripts/render-md.ts` copy too); references tail resolves cite ids to cached files |
| `resolveDailyReviewPolicy`, `redactDailyReviewPolicy`, `writeDailyReviewPolicyState`, `readPinnedReviewPolicyRevision`, `pinnedReviewPolicyConflict`, `reviewPolicyReapproved`, `expandReviewPath`, `reviewPolicyApprovalPath`, `DAILY_REVIEW_MODES`, `REVIEW_POLICY_STATE_FILE`, `REVIEW_POLICY_APPROVAL_FILE`, `DEFAULT_GEMINI_REVIEW_MODEL`, `DailyReviewPolicy*` types | functions, consts & types | One typed daily visual-review policy (L6 0574): explicit config first, `KK_DAILY_VISUAL_REVIEWER` offline-only, offline human default, never infers `gemini` from a key; validates readiness and computes a deterministic revision; redaction drops the executable path; run-level `.review-policy.json` state and pinned-revision approval helpers |
| `withLocalGenerationLease`, `acquireLocalGenerationLease`, `inspectLocalGenerationLease`, `localGenerationLeasePath`, `defaultLocalGenerationLeasePath`, `readBootId`, `readProcessStart`, `LOCAL_GENERATION_LEASE_WAIT_ENV`, `LOCAL_GENERATION_LEASE_PATH_ENV`, `LOCAL_GENERATION_LEASE_REASONS`, `LocalGenerationLeaseError`, `LocalGenerationLease*` types | functions, consts, class & types | Shared per-user local-generation host lease (L6 0577): owner-only 0600 record under the OS cache root (`~/Library/Caches/kk` on macOS, `$XDG_CACHE_HOME` or `~/.cache/kk` elsewhere), boot/start/group identity, heartbeat, bounded wait, structured contention/timeout/unknown/group-active reasons, read-only liveness inspection, `NODE_ENV=test`-only path override |

### `@gobing-ai/kk-store` (`packages/kk-store`)

The kk-owned SQLite store (ADR-030): schema, embedded migrations, DAOs, and the store path resolver.
It is the **only** package permitted to import `@gobing-ai/ts-db` or `drizzle-orm`, enforced by
`.spur/rules/boundary/dao-boundary.yaml`. The public surface is deliberately ts-db-free — no ts-db
type crosses `src/index.ts`.

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `openStore(opts)`, `Store`, `SQLITE_BUSY_TIMEOUT_MS` | function / interface / const | Lazily imports `createDbAdapter`, opens `{ driver: 'bun-sqlite', url: path }`, sets WAL + `busy_timeout`, applies `KK_MIGRATIONS`, returns the DAO bundle plus `appliedMigrations`; closes the adapter when a migration fails |
| `resolveStorePath(configFile?, explicitPath?)`, `DEFAULT_STORE_DB_PATH` | function / const | `--db` → `store.db_path` → `.works/kk.db`; expands `~`, resolves a relative path against cwd, creates parent dirs. Async: file IO goes through ts-runtime's `FileSystem` seam (the repo's `no-direct-fs-io` rule), and config path is passed in because `apps/cli` depends on this package, never the reverse |
| `canonicalUrl(url)`, `itemId(doc)`, `outboundUrls(text)` | functions | Pure identity helpers: lowercase scheme/host, drop the fragment and `utm_*`/`ref`/`ref_src`/`fbclid`/`gclid`, sort the remaining query params, strip the trailing slash (root excepted). `itemId` = `sha256(canonicalUrl)`, or `sha256(title + body)` for a URL-less Doc. `outboundUrls` returns the deduped canonicalized http(s) links in a body (trailing prose punctuation stripped) — the item's outbound identity for story clustering (0316 R1) |
| `ItemsDao`, `CollectRunsDao`, `LabelsDao`, `SelectionsDao`, `LocksDao` | classes | ts-db `EntityDao` subclasses over `items`, `collect_runs`, `labels`, `selections`, `locks`. `ItemsDao.upsertDocs(runId, docs)` upserts in one transaction and deletes that item's `labels` rows when `content_hash` changes; `LabelsDao.upsertLabel(input)` writes `value`/`score`/`confidence`/`run_id` per (item, decision), its `confidence` being the `HIGH \| MEDIUM \| LOW` verdict level (`labelConfidence(source, confidence)` maps the model's 0–1 payload into the enum, `verdictConfidence(levels)` is a pass's weakest level); `LocksDao.acquire(name, runId, ttlMs)` is the single-flight primitive (a stale holder is stolen past `acquired_at + ttl_ms`) |
| `itemFacts(doc)`, `ItemFacts`, `SourceTier` | function / types | The deterministic fact columns (0227 R1): `engagement`, `bodyChars`, `sourceTier`, `lang`, `domain` |
| `storyTokens(title)`, `storyIdFor(title, candidates, threshold)`, `storyIdForUrls(urls, candidates)`, `StoryPolicy`, `StoryCandidate`, `StoryUrlIdentity`, `DEFAULT_STORY_POLICY`, `DEFAULT_STORY_THRESHOLD`, `DEFAULT_STORY_WINDOW_HOURS` | functions / types / consts | Deterministic story key (0227 R2; URL identity 0316 R1): `storyIdForUrls` matches URL identity first — the item's own `canonical_url` or its `bodyUrls` against a candidate's `canonicalUrl`/`bodyUrls`, either direction — then `storyIdFor` clusters titles: CJK bigrams + Latin words, Jaccard at `>= threshold`; ties by earliest `first_seen_at` then smallest `id` |
| `ItemRecord`, `UpsertDocsResult`, `CollectRunRecord`, `LabelRecord`, `LabelSource`, `LabelConfidence`, `LockRecord`, … | types | Row and input types for the DAOs above; `LabelRecord.confidence` is the `HIGH \| MEDIUM \| LOW` level, `null` only on a row no `kk store label` pass wrote |
| `CollectViewDao`, `CollectViewChannelDay`, `CollectViewRunDay` | class / type | Read-only aggregate tier over the four Collect tables (GROUP BY only, no writes): `channelYield(sinceMs, untilMs?)` — new items per local day per `items.source`, behind `kk store stats` and the 0319 channels route — plus `channelRunYield(fromMs, untilMs)` (daily `collect_runs` ticks and validated plugin counts), and the Board reader's `runRows` / `itemSources` / `itemsPage` views |
| `openDeskStore(opts)`, `DeskStore`, `OpenDeskStoreOptions`, `Desk*Record`, `DESK_UNDO_LIMIT`, `jsonEqual`, `revertField` | function / interfaces / consts | The Media Desk store (ADR-069 amendment): opens `<works_dir>/kk.db` (WAL, shared 30 s `busy_timeout`), applies the store's migrations (`0005_desk_merge`), folds `legacyDeskDbPath` in via `migrateLegacyDeskDb`, still adopts a standalone pre-merge `desk.db` under `__kk_desk_migrations`, and mirrors `openStore`'s lifecycle — WAL suppressed when `migrate === false`, `close(): Promise<void>` — with `deleteItem(id)` cascading productions, chat and undo rows in one batch |
| `JobSpendDao`, `JobSpendRow` | class / type | Agent spending reservations over `job_spend` (migration `0007_job_spend`): `reserve(row, capUsd, now)` is one conditional INSERT with the 30-day cap check returning `reserved`/`retry`/`conflict`/`over-cap`, `settle(key, usd)` writes once, `settleToEstimate(key)` and `spentUsd(now)` (B81 0589) |

Migrations are embedded `KkMigration[]` (`{id, sql}`, append-only; `0001_kk_store_init` through
`0007_job_spend` today) whose DDL is derived from each `defineTable(...).createTableSql` — there is no hand-written DDL file — and
journaled in `__kk_store_migrations(id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`. A released id
is never edited. Because a fresh `0001` derives its DDL from the live schema, it already carries any
column a later migration adds; `applyKkMigrations` therefore skips (and reports) a `duplicate column
name` from `ALTER TABLE … ADD COLUMN` while every other error fails closed, so a fresh database and
one migrated from an older journaled `0001` converge on the same columns.

### `@gobing-ai/publish-harness` (`packages/publish-harness`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `PublishTransport` | interface | `{ kind: 'file-cli' \| 'browser', driver?: 'script' \| 'agent', publish(payload): Promise<Result> }` (ADR-008 amdt 2026-09-17) |
| `PublishTransportPayload` | interface | `{ content: Content, options?: Record<string, unknown> }` |
| `FakeFileCliTransport` | class | Offline fake for unit tests; `setNextResult` is sticky until `reset()` (every subsequent `publish()` returns it), records call log |
| `FakeBrowserTransport` | class | Offline fake for `kind: 'browser'`; same sticky `setNextResult` until `reset()`, records calls, `reset` |
| `BrowserDriver` | type | `'script' \| 'agent'` — required when `kind` is `browser` |
| `resolveBrowserProfileDir` | function | `~/.config/kk/browser-profiles/<channel>`; optional override (env/flag), always returned absolute |
| `trySelectors` | function | First attached (optionally visible) selector; point-in-time visibility check — `timeout` is forwarded to `isVisible` for `SelectorLocator` compatibility but Playwright ignores it (returns immediately); structural page type, no Playwright import |
| `mermaid-images` (`@gobing-ai/publish-harness/mermaid-images`) | module | `prepareMermaidImages(markdown, { channel, timeoutMs?, cacheDir?, renderPng? }) → { markdown, images }`: replaces fenced Mermaid diagrams with standalone cached PNG references and an ordered one-based occurrence list. Full contract in §Mermaid diagram images below |

> **0177:** the persistent-browser launcher moved out of this package into `@gobing-ai/ts-browser-automation` (`openPersistentBrowser` / `loginWithProfile` / `withProfilePage`); xhs-pub binds it directly. `launchPersistentBrowser` was removed — no in-repo consumer remains. **0214:** the default `BrowserLauncher` those operations receive is `kkBrowserLauncher` from `./browser` (full-Chromium channel + stealth launch); every browser channel passes it when no launcher is injected.

#### `@gobing-ai/publish-harness/browser` (`packages/publish-harness/src/browser.ts`)

Shared browser command library behind the `./browser` sub-path export (ADR-027, E91). Plugins that
only need the package root (`src/index.ts`) never load this module or
`@gobing-ai/ts-browser-automation` (R5).

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `createExclusiveFile(path)`, `chmod(path, mode)`, `mkdirExclusive(path, mode = 0o700)`, `rmdir(path)` | functions | Narrow browser filesystem primitives missing from the runtime seam, implemented by the existing private `bot-fs` adapter. Exclusive files use `wx` and `0o600`; exclusive directory creation returns false on an existing path; empty-directory removal returns false for absent/nonempty paths. Ordinary copy, rename and deletion continue through `createNodeFileSystem()` |
| `ChannelBrowserConfig` | interface | `{ channel, homeUrl, isAuthenticated, loginTimeoutMs?, checkHeadedOnly?, isLoginPage?, readIdentity?, sessionState? }`; `isAuthenticated` is the site-owned readiness predicate, `isLoginPage?(url)` (E99) says which URLs mean signed out (default: a sign-in path), `loginTimeoutMs` defaults to `180000`; `checkHeadedOnly` (0216) makes `runProfileCli check` skip the headless pass for WAF-451 channels (infoq, juejin, x `article`); `readIdentity?(page) => Promise<string \| null>` (0305) is the opt-in account label read during bot-mode login; `sessionState?` (0371) is `{ onAuthenticated?, onOpen? }` — additive optional hooks for a channel whose session lives in a captured `storageState` file rather than the profile cookie store (see `runProfileCli` and `wechatmp-pub`) |
| `captureSessionFacts(context, url)` | function | `{ expiresAt? }` — earliest `expires` among persistent httpOnly cookies `context.cookies(url)` returns (0305); cookie names/values never leave it |
| `execBot(name, request, options?)` | function | One `context.request.fetch` through the bot's persistent profile under the shared lease, headless (0306); body returned as a `Buffer`; Playwright errors wrapped so the URL never surfaces |
| `ChannelSessionResult` | interface | `{ status: 'verified' \| 'refused', reason?, profileDir, detail }`; `reason` (`SessionRefusalReason`: `login-required` \| `unconfirmed`) is present on every refusal; the detail carries the profile dir path only, never credentials or profile content |
| `resolveChannelProfileDir(channel, override?)` | function | `override` > `<CHANNEL>_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir(channel)`; blank tiers count as unset, no directory is created |
| `kkBrowserLauncher` / `createKkBrowserLauncher(loadPlaywright?)` | const / function | Default `BrowserLauncher` for every browser channel when none is injected (0214). It launches with `channel` from `KK_BROWSER_CHANNEL` (default `chromium`), `--disable-blink-features=AutomationControlled`, `ignoreDefaultArgs: ['--enable-automation']`, and a `navigator.webdriver` init script, so Google OAuth works. Profile semantics match upstream: an existing dir is adopted, headed creates a missing one with 0o700, headless refuses with `BrowserProfileMissingError`, and busy/missing-browser failures map to typed errors. A headed launch with no reachable display (`browserDisplayAvailable()` — Linux without `DISPLAY`/`WAYLAND_DISPLAY`) throws `BrowserDisplayUnavailableError` before any lease or profile dir is taken, and `launchPersistentContext` is bounded (20 s default) so a stalled launch throws `BrowserLaunchTimeoutError` and releases the profile lease. E2E: `bun packages/publish-harness/scripts/e2e-launcher-session.ts [artifact]` |
| `kkPatchrightBrowserLauncher` | const | `kkBrowserLauncher` for a channel that opted in to `KK_BROWSER_DRIVER=patchright` (E99, 0571). Playwright stays the default. Under Patchright the `navigator.webdriver` init script is skipped; every other launch option is the same. `patchright` is pinned to 1.55.2, the release that uses the same Chromium revision (1187) as Playwright 1.55.0, so no extra browser download is needed |
| `checkChannelSession(config, opts)` | function | Default launcher `kkBrowserLauncher`. Headless probe (`homeUrl` + predicate, no click, no content); a verified pass re-saves the session snapshot (the channel's `onAuthenticated` hook, or an existing `storage-state.json`), a failed save only warns, and an unverified pass writes nothing (E99), one headed retry unless `headedFallback: false`; `headedOnly: true` skips the headless pass entirely (beats `headedFallback: false`); a missing profile is refused immediately and never created; with no display the headed passes are dropped, so a headed-only probe refuses fast as unverifiable (`opts.displayAvailable` overrides the probe for tests) |
| `runProfileCli(config, argv?, deps?)` | function | `login\|check\|open [--profile <dir>] [--url <url>] [--timeout <ms>] [--headed]`; `login` is headed `loginWithProfile` for a plain channel, and takes the page-scoped path (no channel-owned launch) when it needs the authenticated page: bot mode (with `--url`, which also captures `captureSessionFacts` and `readIdentity` before the close and appends the `{status:'verified', profileDir, defaultUrl, expiresAt?, identity?}` verdict line the `kk bot` parent persists, 0305) or a configured `sessionState.onAuthenticated` (0371, whose capture keeps a landed snapshot a success when the context close then fails), `check` is `checkChannelSession` (`--headed` or `config.checkHeadedOnly` → `headedOnly: true`, 0216), `open` is `openChannelSession` (0277: requires both `--profile` and `--url`, headed, runs `sessionState.onOpen` before navigating and closes + refuses when it cannot restore the session, then waits for the operator's context close, asserts no authentication); exit 0 verified / 1 refused / 2 usage error, one line per message through the injected `stdout` |
| `waitUntil(predicate, timeoutMs, pollMs = 500)` | function | Poll to the deadline, then one final predicate call |
| `resolveSelector(page, selectors, opts?)` | function | First **attached** candidate of a selector list, polled to `timeoutMs`; throws naming `label` (default `selector`), every candidate and the deadline — the selector lists themselves stay site-owned in the plugin (E91-D3) |
| `pasteHtml(page, selector, html, opts?)` | function | Synthetic `ClipboardEvent('paste')` carrying `text/html` + `text/plain`, then asserts the editor text is non-empty |
| `fillCodeMirror(page, selector, markdown, opts?)` | function | CodeMirror 6 `view.dispatch` → CodeMirror 5 `CodeMirror.setValue` → `keyboard.insertText`, then asserts the editor text is non-empty |
| `uploadFile(page, selector, filePath, opts?)` | function | Attached `input[type=file]`; visibility is not required |
| `expectOutcome(probe, { timeoutMs, label, pollMs? })` | function | `{ ok: true, evidence }` or `{ ok: false, error }`; success only from an observed browser signal (E91-D6) |
| `markdownToHtml(markdown)` | function | `Bun.markdown.html` (E91-D4) — GFM tables, fenced code, task lists; no markdown dependency |
| `injectBrowserAntiDetection(page, options?)` | function | Opt-in MAIN-world anti-detection hooks for one page (0288). With `shieldProfile`, intercepts only the exact `/shield/webprofile` path (query allowed) on `allowedOrigins` across `fetch`, `XMLHttpRequest` and `navigator.sendBeacon`, answering the synthetic `{code:0,success:true,msg:'ok',data:{st}}` JSON receipt with a native-like `toString`; unrelated calls pass through untouched. Idempotent per document (same-config reinstall is a no-op, conflicting options throw); defaults install nothing |
| `queueBrowserFiles(page, files)` / `BrowserPendingFile` | function / type | Host-validated pending browser files (`{name, mimeType, base64}`; ≤20 files, ≤8 MiB decoded) queued onto the installed chooser hook; `input[type=file].click` with a valid one-shot batch assigns via `DataTransfer` and fires `input`+`change` instead of the native dialog; ineligible clicks keep native behavior (0288) |
| `IsAuthenticatedPredicate`, `BrowserLauncher` | types | Re-exported from `@gobing-ai/ts-browser-automation` for the config and deps seams |

Every helper failure throws an `Error` naming the selector (or the outcome label) and the timeout;
transports convert it to `{ ok: false, error }`. Site selectors and URLs stay in each channel plugin
(E91-D3) — this module never embeds one.

#### Publish transport verdict (ADR-027, E91)

Recorded per-publisher verdict and its reason; rationale in
[design/browser-publish-channels.md](design/browser-publish-channels.md) §1. `driver` is only
meaningful for `kind: 'browser'` transports.

| Publisher | Transport | Verdict | Reason |
| --------- | --------- | ------- | ------ |
| `infoq-pub` | browser · `script` | Implement | No public write API; ProseMirror editor at `xie.infoq.cn/draft/<id>` (entered via the home page's write button) |
| `juejin-pub` | browser · `script` | Implement | No public write API; bytemd editor (CodeMirror, markdown) |
| `substack-pub` | browser · `script` | Implement | No public write API; ProseMirror editor, HTML paste |
| `x-pub` `article` | browser · `script` | Implement | No Articles API; `x.com/compose/articles`, HTML paste + cover upload |
| `x-pub` `post` | `file-cli` (API v2, OAuth 1.0a) | Keep | Official, deterministic, headless; browser posting invites anti-bot flags |
| `threads-pub` `post` | `file-cli` (Threads Graph, two-step container → publish) | Keep | Meta's official publishing API, deterministic and headless; no browser path exists in this channel |
| `weibo-pub` `post` / `article` | browser · `script` | Implement | The open-platform share endpoint needs an approved app plus a bound safe-domain URL in every post; the web composer (post) and 头条文章 editor (article) are the delivery path, draft by default |
| `medium-pub` | `file-cli` (REST, integration token) | Keep | Works for existing token holders; the browser console path fights Cloudflare — **deferred** until the token path stops accepting posts (R12) |
| `qiita-pub` | `file-cli` (API v2) | Keep | Official API; a browser flow is strictly worse |
| `zenn-pub` | `file-cli` (zenn-cli + git sync) | Keep | Git sync is Zenn's official publishing model |
| `xhs-pub` | browser · `script` | Migrate plumbing | Already on the package (0177/ADR-024): profile resolution, `waitUntil` and the session check come from `@gobing-ai/publish-harness/browser`; its guard-wrapped `main()` stays |
| `wechatmp-pub` | browser · `script` | Migrate plumbing (poll only) | Only its poll loops move to `waitUntil`; login/check stay bespoke (storageState capture + cookie re-injection) and its profile dir has no `KK_BROWSER_PROFILE_DIR` tier |

#### Mermaid diagram images (E92, 0552)

`prepareMermaidImages(markdown, { channel })` in `packages/publish-harness/src/mermaid-images.ts`
(exported at `@gobing-ai/publish-harness/mermaid-images`) is the single diagram transform. Bodies with
no standalone `mermaid` fence take the no-render fast path (byte-identical Markdown, empty list).
The scanner reads standalone backtick/tilde fences with matching delimiter and length, interprets
only the `mermaid` info token, ignores Mermaid-looking lines inside other fences, preserves all
surrounding bytes and the closing line's original newline, and rejects an unclosed Mermaid opener.
Empty, unterminated, invalid and unrenderable blocks throw naming the channel and one-based diagram
index before any article content is sent; diagram source is never logged. Each occurrence is
replaced by `![mermaid diagram N](<absolute PNG path>)` and returned in document order so every
diagram rides the channel's existing image rail.

**Renderer.** A pinned `mermaid` release (`13.0.0`, dependency of `@gobing-ai/publish-harness`) is
bundled to a single browser IIFE during the repository build: `scripts/bundle-plugins.ts` stages
`dist/mermaid.browser.js` beside every targeted publish plugin's bundled entry, so an installed
plugin resolves the asset beside its runner with no checkout path, global install or network. Direct
source invocation builds the same asset once into `packages/publish-harness/dist/`. Rendering uses an
isolated, ephemeral Playwright Chromium context with no channel credentials, network offline and
all requests aborted; Mermaid runs with `securityLevel: 'strict'`, fixed light `default` theme,
device scale factor 2, 1200×900 viewport and `secure` keys that prevent source directives from
overriding those settings. The diagram container is captured after a bounded wait and all browser
resources close on success and failure.

**Cache.** Successful PNGs live in the OS temporary directory under `kk-mermaid-v1/` (private
0700 directory), keyed by SHA-256 over exact diagram source plus renderer identity/settings. A hit
is a complete valid PNG; missing, unreadable, truncated or non-PNG artifacts are misses. A render
publishes atomically from a unique temporary file, so an identical source reuses one PNG within an
article and across retries while the entry remains. Cache lifetime is temporary-directory retention;
the cache is never served remotely. There is no runtime switch, automatic capability detection or
cross-draft/account remote-upload deduplication.

**Target matrix.** Every listed operation prepares all diagrams before its body is sent; upload or
attachment failure prevents a successful draft or publish result (generated diagram index added to
the channel's existing error convention).

| Target | Seam |
| --- | --- |
| `wechatmp-pub` `文章` | Before `renderMarkdownTablesToPng` (DOM flow) and before CGI media preparation; generated PNGs ride the existing body-image upload paths. |
| `wechatmp2-pub` `文章` | Before `uploadResourcesOneByOne` and `文档导入`; generated PNGs upload one by one to WeChat CDN. |
| `linkedin-pub` `article`, `medium-pub` browser rail, `substack-pub`, `x-pub` `article`, `weibo-pub` `article` | Before each article block splitter; PNGs go through the native inline image/media control in document order. |
| `infoq-pub`, `juejin-pub` | Before existing inline-image URL rewriting; a generated PNG must upload and replace its local reference or the target fails (ordinary-image warnings unchanged). |
| `surfdash-pub` `prepare` / `publish` | Before mutating any locale Markdown: prepare all diagrams, host PNGs through the existing Microfeed upload (`uploadCoverToMicrofeed`), and rewrite the minted locale bodies to the returned HTTPS URLs. A refined locale post is kept byte-exact and not prepared. Preparation/hosting failure returns effect `none` with no file write or postsurfing spawn; prepared-file identity checks are unchanged. |

**Unchanged operations.** `zenn-pub`, `qiita-pub` and every unlisted operation (including non-article
modes such as X posts, Weibo posts, WeChat 贴图/视频/播客 and Surfdash `patch`/`sync`) keep their
existing Markdown paths and invoke no diagram renderer. Live channel rendering of Mermaid PNGs remains
unverified; the checked-in multilingual fixture under `packages/publish-harness/tests/fixtures/` and
the channel tests cover the local transformations.

### `@gobing-ai/surfdash-pub` (`plugins/publishings/surfdash-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `PostsurfingFileCliTransport` | class | `file-cli` transport: `postsurfing` CLI child process; requires `POSTSURFING_BIN` (default: on PATH); routes `options.operation`: `publish` (default) / `prepare` (materialize the local post and return `metadata.postPath` without invoking postsurfing/CMS/git, so locale scaffolding can precede the strict sync gate) / `scaffold-locale` (`sd translate` scaffold → `metadata.draftPath`; targets `en`/`ja`; `options.force: true` adds the explicit `--force` source-refresh flag) / `sync` (publish-orchestrator) — 0096. On publish success the transport commits + pushes all materialized locale post directories (`zh`/`en`/`ja`) to `main` without mutating `scripts/seo/daily-topics.json` (pathspec commit; a locally **edited** map is folded into it, because the site gate validated that state — ADR-056 amdt 2026-12-07; deploy.yml builds the site) and polls the article URL until 2xx (`metadata.live`, `metadata.gitCommit`; push acceptance is authoritative — an unverified URL stays non-fatal). Covers use an `https://` `metadata.coverImage` directly (or fall back to `uploadCoverToMicrofeed` when a local image path is supplied) instead of committing `./assets/cover.png` into `surfdash`. EmDash 401/`INVALID_TOKEN` errors surface with a regenerate-the-token hint. Path-derived metadata is validated before any filesystem effect (0156 R4): `metadata.runDate` must be `YYYYMMDD`, the resolved post dir must stay one segment under `content/posts/articles/<locale>`, and `metadata.coverImage` must carry a known image extension (`.png`/`.jpg`/`.jpeg`/`.webp`/`.gif`, or a valid `https://` image URL); a violation returns `ok:false` and writes nothing. Invalid `--in` Content yields the spec §2.5 `ok:false` Result plus a non-zero exit instead of an uncaught `SyntaxError` (0156 R7) |
| `uploadCoverToMicrofeed(filePath, options?)` | function | Fallback cover uploader (`src/media-upload.ts`): requests `POST /api/v1/media_files/presigned_urls` with `MICROFEED_BASE_URL`/`MICROFEED_API_KEY`, PUTs the image bytes, and returns the hosted `https://` `media_url` (`podcast-media.salty.vip`) so no local cover binary is committed to `surfdash` |
| `mapContentToSurfingMarkdown(content)` | function | Renders Surfdash markdown + frontmatter (title, description, tags, date, canonical_url, published) |
| `processPublishIO(inputPath, outputPath, transport?)` | function | `--in`/`--out` IO per the publish spec §1; forwards a top-level input `options` object to the transport (operation selection, 0096) |
| `main()` | function | `--in`/`--out` arg parsing; exit 0 success / 1 failure |

The daily locale gate also uses `options.operation: 'refine-prepared'` to run the site's owning
refiner on the prepared zh/en/ja files before validation, then `'publish-prepared'` to publish
without rematerializing the source. Both require `postPath` and `runDate`; final publication also
requires `expectedPostSha256` and `expectedLocaleFingerprint`. The publisher checks the three
locale identities before and after the remote orchestration, and scopes its content/asset commit
to all three dated locale directories. Validation receipts and successful cache reuse bind the
same paths, input bytes and locale fingerprint; a missing or changed identity blocks dispatch.

**Per-locale profiles and locale precedence (2026-11-28, task 0461).** `surfdash-pub` declares
`article-zh`/`article-ja`/`article-en` beside the source-locale `article` default: each carries its
fixed `locale` and a matching `metadata.locale` in **both** mode bindings (`{published:false,
locale}` draft, `{published:true, locale}` live), so a plan row can select one destination locale
per profile. Locale resolution in the shared `preparePost` path is: an explicitly supplied
`content.metadata.locale` wins (exact `zh|en|ja` membership, tested before any mutation or spawn — a
supplied blank, null or unsupported value returns `effect: none` naming `metadata.locale`), and only
an **absent** locale falls back to `SURFDASH_LOCALE ?? 'zh'`, whose diagnostic names that env var.
A non-digest with an explicit locale mints exactly one file — leaving the other locale directories
untouched even when the same Content also carries `metadata.surfdash.locales` — and its URL follows
the site's canonical form (English at `/posts/<slug>`, zh/ja at `/<locale>/posts/<slug>`). Digests
keep the 0409 bundled-locale contract: full-set validation, sibling minting and the single zh spawn.

**Multi-locale preset example (2026-11-28, task 0462).** `plugins/kk/publish-presets/itc-surfdash-locales.json`
is the opt-in example: three `surfdash-pub` rows whose `profile` is `article-<locale>`, whose `id` is
`surfdash-pub.article-<locale>` (the same key the native plan assigns), whose `variant` is
`<locale>-article`, and whose `metadata.locale` names the destination. It is deliberately **not**
wired into `itc-main`, whose single `surfdash-pub` row keeps profile `article`. Through the native
plan the three rows resolve to keys `surfdash-pub.article-zh|ja|en` with variants
`zh-article`/`ja-article`/`en-article` — the source-locale variant shares `content.json` (adapt
false), the two cross-locale variants are `content.<variant>.json` (adapt true) — so payloads land
at `4-publish/content.<key>.json`, receipts at `4-publish/receipts/<key>.json` and aggregates at
`4-publish/fanout-result.<key>[.retry].json`. Through the matrix the same rows are three distinct
`id`s with their own `4-publish/payloads/content.<id>.json`; a canonical matrix run therefore needs
a frozen bundle that carries all three variant files (the `zh-article` entry is a copy of the
article). A per-row failure stays data: a locale the plugin refuses before its spawn records
`effect: none`, `--retry` re-dispatches only that row — the two successes keep byte-identical
receipts — and `itc-report-summary` then closes on exactly the three keyed receipts. The end-to-end
proof is `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts` (real fan-out, real plugin, temporary
`SURFDASH_ROOT` and a postsurfing stub; its repeatable artifact is
`.works/test-artifacts/0462/summary.json`).

**The locale set rides the payload (2026-11-19, task 0409).** `metadata.surfdash.locales.{en,ja}`
carries `{title, body}` translations produced on the generate side (the news DAG's `localize` node,
gated by `localize-check` before the freeze). The publisher materializes one `index.md` per locale
beside zh — same slug, same cover assets, same refined-file protection — and then spawns
`postsurfing` once with the zh path. For a `sub-category:ai-daily` Content, a missing or blank
locale is refused **before** the spawn with `effect: none` and an error naming the locales (the
site's orchestrator requires the full set for a digest); a non-digest post still publishes zh alone,
which is why the `itc-main` preset is unaffected. The site keeps owning each locale's SEO
frontmatter (ADR-008): kk supplies the translated title and body, and the site's refine/retitle
rewrites description, key_points and the series title per locale.

Before committing and pushing to `main` the transport runs the site's own gate in the checkout —
`bun run sd check digest` plus `check:content`, `check:body` and `check:seo`, i.e. the same content
suite surfdash's `deploy.yml` runs — and the digest frontmatter gate covers **every existing locale
file** of the post, not only the zh primary. Both close the 2026-11-15 gap (surfdash GH #191): the
gate stopped at `check:content`, so `check:body` / `check:seo` findings (a localized cover asset the
build would 404, body-rule violations) surfaced only in the site's CI after the push, and a zh-only
digest check passed an untranslated en/ja sibling that `sync` had already handed to the CMS.

### `@gobing-ai/zenn-pub` (`plugins/publishings/zenn-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `ZennCliFileCliTransport` | class | `file-cli` transport: `npx --yes --package zenn-cli@0.5.4 zenn new:article` + `articles/<slug>.md` write + git scoped to that article (`rev-parse --abbrev-ref HEAD` must be `main`, then `add -- <path>`, `commit -m <msg> -- <path>`, `push origin main`) — the push runs for **drafts too**: Zenn only deploys from `main`, so a local-only file never appears in the Zenn dashboard; requires `ZENN_REPO`; `url` comes from `ZENN_USERNAME` |
| `mapContentToZennMarkdown(content)` | function | Renders Zenn frontmatter (title, type, emoji, topics, published) + body — **no `slug` key**: Zenn takes the slug from the filename and `zenn-cli` rejects the non-schema field |
| `processPublishIO(inputPath, outputPath, transport?)` | function | `--in`/`--out` IO per the publish spec §1; writes fail-loud `Result` |
| `main()` | function | `--in`/`--out` arg parsing; exit 0 success / 1 failure |

### `@gobing-ai/qiita-pub` (`plugins/publishings/qiita-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `QiitaApiTransport` | class | `file-cli` transport: `POST /api/v2/items` via `fetch` with Bearer token; requires `QIITA_TOKEN` |
| `mapContentToQiitaMarkdown(content)` | function | Renders Qiita frontmatter (title, block-style tags, private) + body |
| `processPublishIO(inputPath, outputPath, transport?)` | function | `--in`/`--out` IO per the publish spec §1; writes fail-loud `Result` |
| `main()` | function | `--in`/`--out` arg parsing; exit 0 success / 1 failure |

### `@gobing-ai/medium-pub` (`plugins/publishings/medium-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `MediumApiTransport` | class | `file-cli`: GET `/v1/me` then POST `/v1/users/{id}/posts`; `MEDIUM_INTEGRATION_TOKEN`; default `publishStatus: draft` |
| `mapContentToMediumPost(content, options?)` | function | Medium create envelope (title, markdown/html, tags≤5, draft default) |
| `processPublishIO` / `main()` | function | `--in`/`--out` IO; fail-loud Result |

The browser fallback stays **deferred** (ADR-027, E91 R12): the integration-token REST path is the
only `medium-pub` transport, and a console/Playwright flow is added only if that path stops
accepting posts — the browser route fights Cloudflare, so it is not worth maintaining speculatively.

### `@gobing-ai/wechatmp-pub` (`plugins/publishings/wechatmp-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `WechatmpBrowserTransport` | class | `browser`: persistent-profile console flow via `@gobing-ai/ts-browser-automation`; headless session preflight (readiness = `/cgi-bin/home`), draft-first; missing session refuses fast with `ok:false` |
| `markdownToWechatHtml` / `checkWechatSession` | function | R9 inline-safe markdown→HTML; headless preflight seam |
| `processPublishIO` / `main()` | function | `--in`/`--out`; default `publishStatus` `draft`; `WECHATMP_PROFILE_DIR` overrides the profile dir |
| `uploadAndCropCover` / `centerCropRect` | function | CGI media (task 0289, `src/cgi.ts`): filetransfer `scene=8` cover upload on an authenticated `https://mp.weixin.qq.com` page (frozen query `action=upload_material,f=json,scene=8,writetype=doublewrite,groupid=1,ticket_id,ticket,svr_time,token,lang,seq,t` + multipart `type,id,name,lastModifiedDate,size,file`), then `cropimage?action=crop_multi` centered 2.35:1 + 1:1 crops computed from the upload's ACTUAL dimensions (crop geometry exported pure for tests); receipts validated (HTTP ok, `base_resp.ret` 0/absent + `err_msg=ok`, numeric fileid, exact-host `mmbiz.qpic.cn` HTTPS); `WechatCgiSession={token,ticket,userName,uin?}`, `WechatUploadedImage={fileId,url,width,height}`; bounds 2 MiB/response, 30 s/request, no retry, page-side AbortController, secrets never logged |
| `prepareArticleMedia` | function | CGI media orchestration (task 0289, `src/cgi-media.ts`): `(page, session, {html, coverPath, localImages}) → WechatArticleMedia={html, cover:{wide,square}, images}` — body images classified (exact-host CDN passthrough / public HTTP(S) transfer via frozen `uploadimg2cdn` contract requiring `errcode=0+file_id+url` / explicit `localImages` mappings (img src → local path; read + uploaded like the cover), ≤10 MiB/file + 20 MiB aggregate + ≤30 sources), exact-source dedupe, `DOMParser`-in-page anchor→span normalization preserving nested markup with `on*`/`javascript:`/`data:`/`vbscript:` attributes dropped, failed required image throws `WechatMediaError` before mutated HTML returns; 180 s total deadline; `CoverPair.crops` (task 0290) carries the actual `crop_multi` box coordinates on the receipt |
| `extractWechatCgiSession` / `assertEligibleCgiDraft` | function | CGI draft (task 0290, `src/cgi-draft.ts`): session extraction in-page — `location.search` token first, then bounded (≤2 MiB snapshot) regex scan of known inline assignments for `token`/`ticket`/`user_name`/optional `uin`; no eval, snapshot never exported; missing required values throw secret-free `WechatCgiDraftError('session-missing')`. Deterministic eligibility: operation `文章` + `publishStatus` absent\|draft + plain title/body/digest/author metadata against an explicit allowed set — anything else (advanced `metadata.wechatmp.*`, layout/settings/original/reward, unknown keys) is ineligible → DOM path |
| `buildCreateArticlePayload` / `createWechatArticleDraft` | function | CGI draft creation (task 0290, `src/cgi-draft.ts`): frozen `operate_appmsg?t=ajax-response&sub=create&type=77&token&lang=zh_CN` multipart baseline (`operate_from=Chrome`, `AppMsgId=''`, `count=1`, `data_seq=0`, `title0/author0/digest0/auto_gen_digest0/content0/sourceurl0`, cover `cdn_url0/cdn_235_1_url0/cdn_1_1_url0/cdn_url_back0` + `crop_list0` from the ACTUAL 0289 crop coordinates, `share_page_type0/share_imageinfo0/categories_list0/compose_info0` inactive defaults — no invented vendor scalars); receipt gate (`ret` 0/absent + safe numeric id) then id+title readback via `appmsg?action=list_ex` before returning `{appMsgId, editPath}`; single-shot — HTTP failure/timeout marks `metadata.ambiguousSubmission=true`, never retries, never DOM-falls-back; `editPath` carries no token |

The 2026-09-29 refactor replaced the HTTP `draft/add` transport (which needed `WECHAT_APP_ID`/`WECHAT_APP_SECRET` and a `thumbMediaId`) with a console browser flow (xhs-pub pattern): the console's `新的创作` menu opens the editor for the requested **operation** — 文章 (`createType=0`), 贴图 (`8`), 视频 (`5`), 播客 (`7`) — on `/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=<N>&token=<session>…`, **in a new tab**. Eligible plain-article DRAFT runs bypass this editor entirely (task 0290, ADR-026 amd 2026-10-15): `runMode` dispatches operation `文章` + draft + eligibility-passing content through the same-origin `operate_appmsg` CGI route (`runCgiDraft`) before any mode entry — ineligible content, no body images (`metadata.images[]` is mandatory for 文章 via `validateModeInput`), or an invalid required cover hands back to the DOM flow silently pre-dispatch. Body images are never dropped on the CGI route: they ride the 0289 media pipeline as `<img src>` prepended before the body HTML with `localImages` src→path mappings (cover = top-level `metadata.coverPath` when present, else the first body image, mirroring the DOM's 默认首图为封面); an unreadable cover hands back pre-dispatch, while a body image that exists but breaches the 0289 read bounds (≤10 MiB/mime/nonempty) fails loud as `ok:false` stage `media-preparation` (matching the DOM path's own hard failure). Once dispatched the route never retries and never falls back (ambiguous create = `ok:false` + `metadata.ambiguousSubmission`). Success carries the read-back draft `id` and the token-free canonical `appmsg_edit` URL. Everything below remains the DOM flow for advanced metadata, other modes and public operations. The body is the main-frame `div.ProseMirror` (the iframe UEditor is retired); the title is the ProseMirror block carrying `data-placeholder="请在这里输入标题"` — `textarea#title` is a hidden mirror, so filling it alone saves an empty title. Per-mode limits: title 文章 `0/64`, 视频/播客 `0/20`; author `input#author` `0/8` (原创-gated); digest `textarea#js_description` `0/120`. 视频/播客 start behind a modal media dialog that **covers the save bar**, so the artifact must be attached first and a missing artifact fails before any browser opens. Save is `保存为草稿`; `发表` is the publish control and is never clicked on a draft run. The draft signal is the `草稿箱` row's `更新于` timestamp (auto-save is continuous, the URL does not change, and `系统繁忙，请稍后再试` is not a failure). The cover comes from a body image (`从正文选择`; the panel states 默认首图为封面) because the editor exposes no cover file input, and `一键排版` → `匹配目标格式` applies the platform layout.

For an explicit public run, the mass-send dialog is completed once using the measured visible `发表` button under `.mass-send__footer`; the legacy `确定` selector is not a publication acknowledgement. The default leaves the platform's 群发通知 setting untouched. A one-off opt-out is carried as `metadata.wechatmp.notifySubscribers: false`: the flow requires one uniquely visible `.mass_send__notify` switch, accepts an already-off state or turns an observed-on state off, verifies the resulting off state, and only then clicks the final button. Missing, ambiguous, or unreadable notification state fails closed before that final click; there is no public retry after an uncertain final click. If the initial mass-send click is refused before the final dialog with `当前编辑的草稿不是最新版本`, the measured one-time recovery action is the exact `查看新草稿` control: the flow follows the resulting same-page/new-tab editor, verifies the same canonical `appmsgid` plus full persisted snapshot/readiness, and re-enters the initial control once. Changed identity/content, a repeated stale refusal or an unknown outcome stops before the final click; no save/overwrite is attempted after `查看新草稿`.

The daily voice2 WeChat node settles after the Surfdash publish attempt so a successful receipt's
URL populates `metadata.wechatmp.originalUrl` (原文链接). The soft channel still runs on a failed
Surfdash attempt, with no fabricated original URL. Public saves require a canonical saved-editor
URL plus coherent persisted title/body/audio/cover identity before the first publication click;
read-only hydration reloads are bounded, and cannot repeat a save or public send.

The article public save contract (0338) is article-only: `WechatPage.saveDraftAndWait` arms the host
request listener before the physical `保存为草稿` click, then accepts only same-origin
`POST /cgi-bin/operate_appmsg` with `sub=create|update|edit` and full-article `title0` plus `content0`
fields, a completed 2xx response, and semantic `ret` `0` or `'0'`. Requests started before the click
are excluded. The canonical editor readback must preserve title/body/media/cover and the requested
`originalUrl`; WeChat CDN size variants (`/0`, `/300`, `/640`, `/1080`) are the same asset identity
when their stable path matches. After readback, two consecutive native `已保存` probes are required
before the first public click. The composition order is original URL → audio/media → cover → native
`一键排版` commit/save. `贴图`/`视频`/`播客` public operations retain their direct flow and do not
require this article save acknowledgement. The current remote rehearsal remains fail-closed before
the final public click on a platform stale-version/readiness refusal; remote success and unattended
HITL-free completion are not yet verified (see the measured discovery satellite).

| operation | `createType` | required artifact | title |
| --------- | ------------ | ----------------- | ----- |
| `article` (文章) | 0 | body image (cover source) | required |
| `image-text` (贴图) | 8 | ≥1 image | optional |
| `video` (视频) | 5 | one video | `0/20` |
| `podcast` (播客) | 7 | audio + cover | `0/20` |

An undeclared `operation` fails by name before any browser or profile work. Live console evidence, selectors and the drift list: `docs/design/wechatmp-ui-discovery.md`. Before either CGI or DOM article draft creation, `assertNoDuplicateDraft` reads the authenticated `list_ex` inventory (paging through `app_msg_cnt`), refuses an exact existing title with its `appmsgid` and `effect: none`, and fails closed when the list cannot be verified. A save without an observed `.weui-desktop-toast` within 15 s is a loud failure — the plugin never reports success it did not see. `src/profile-check.ts login|check|open` owns the one-time QR sign-in (`~/.config/kk/browser-profiles/wechatmp`). `login` and `open` run through the shared `runProfileCli` (0371) with the channel's `wechatSessionConfig`: `login` captures the durable `storage-state.json` on the page the readiness predicate accepted (mp.weixin.qq.com grant cookies do not survive a Chromium restart), `open` re-injects that state before navigating, and a bot-mode login verdict carries the cookie-derived `expiresAt`. `check` stays channel-owned because it re-injects the captured state, which the shared profile check cannot; the publish flow opens through the same `wechatBrowserLauncher` seam. No ADR-025 automation-guard: WeChat has issued no automated-activity warning; the headless preflight + draft default are the guard (conscious simplification). The daily workflow wires it as the `wechat-publish` state (`wechat_enabled: "true"`, draft-only — `wechat_live` stays a launch-time switch, outcome never enters `publish_status`). Draft metadata enrichment (2026-09-29; completed 2026-10-10): `metadata.wechatmp` drives post-save field filling in the editor — 合集 collection (`wechat_collection`, 每日AI资讯) and the cover are automated, 原创 / 赞赏 / 作者 / 原文链接 / 创作来源 stay automated under the 2026-10-13 re-measured selector maps (task 0272, after the operator console drifted): each settings row resolves through a candidate-selector probe before acting; a 赏-blocked account yields one explicit 前往开通/无法开启 warning, a build without the 原文链接 row yields one unavailable-capability warning (the `metadata.wechatmp.originalUrl` contract is kept for builds that expose it), and a build without 一键排版 skips silently — every enrichment failure stays fail-soft (`enrichWarnings`, leaked dialogs dismissed, draft save attempted) instead of stalling publish; committed DOM value/identity read-back is task `0260`'s real-Chromium regression. Settings dialogs use their own measured confirm labels: 原创 uses 确定 and 创作来源 uses 确认 (task 0318; 原文链接 uses a separate popover with an asynchronous 确定 anchor; the measured entries, visible-branch 原创 probe and passing live editor acceptance are tracked in `docs/design/wechatmp-ui-discovery.md`) — which replaced the 2026-09-29 model where 原创 required the author to resolve to the 赏账户 search (headless-unresolvable) and 赞赏/原文链接 were skipped: `author` now reaches the article's 请输入作者 field from `metadata.wechatmp.author` (the plugin previously read only the generic `metadata.author` and left the field empty), defaults the 赞赏账户 when the platform leaves it empty, and `claimSource` carries the platform's AI-generation declaration (`含AI生成内容`, matched verbatim — the platform renamed the radio from `内容由AI生成`, whose exact-text match failed the 2026-12-07 daily run) — WX-03's publish-time duty, verified 2026-11-11; the 2026-10-10 stance label (`个人观点，仅供参考`) was replaced 2026-11-19 because 创作来源 is single-select and the stance declares nothing about AI generation. The 封面 comes from 图片库 (`从图片库选择` → first item → 下一步 → 确认) — the image the same run uploaded as the audio material's cover — and, when an audio material runs, the library pick is deferred until after the audio is present (0272); `metadata.wechatmp.coverSource: 'body'` still selecting the 从正文选择 path. Audio embed (2026-09-29): the daily MP3 is wired by the stage as `metadata.wechatmp.audioPath/audioTitle/audioCoverPath`; `insertAudioMaterial` opens the editor toolbar audio dropdown (`#audio_music_plugin_btn`) before the measured `li.js_insertaudio` menu item (2026-10-13), dedupes against the 素材库 by whitespace-stripped title (3 retries while rows stream in), inserts the found material at the caret (placed at the article start) and verifies placement top via evalJs; when the 素材库 holds no same-title material it now UPLOADS one (2026-10-10) — 上传音频 → audio file → 上传封面 → cover file → title → the 《公众平台音频上传服务规则》 acknowledgement (found by its own label text; an unticked box is a loud warning, never a silent save) → 保存 → the newest (first) material → 插入. The collection is a workflow var (`wechat_collection`, arg 5 of `daily-publish-wechat`); the stage appends a WeChat-only closing line (【咸话咸说】 platform pointer) to the input body and resolves `workDir` to an absolute path (plugin child cwd = plugin dir, relatives would ENOENT).

### `@gobing-ai/wechatmp2-pub` (`plugins/publishings/wechatmp2-pub`, kind `publish`)

`文章` is authored through the console's own `文档导入` (Markdown import) instead of typed/pasted
text, so headings, tables and code blocks keep their imported structure: external/local images are
uploaded one by one to WeChat CDN and the Markdown rewritten to those URLs, then the `.md` is
uploaded through `#js_import_file` (`importMarkdownFile`), the title asserted after the import
(`文档导入` overwrites it with the filename stem), and the cover/enrich steps of `wechatmp-pub` run
unchanged. Other operations delegate to `wechatmp-pub`'s flow.

**`一键排版` is opt-in on this path** (`applyLayout` runs only when
`metadata.wechatmp.applyLayout === true`): on the current editor build 文档导入 already lays the
article out, and the legacy layout commit replaces the imported body with flat `section/span`
paragraphs — measured 2026-12-14, same draft: h2 8→0, table 1→0, pre 1→0, headings glued to the
preceding paragraph. The ITC payload builder (`apps/cli/src/itc-publish.ts`) supplies what the
plugin needs for a complete draft: `metadata.digest` from the excerpt (≤120 code points — `摘要`,
never the body's first line), and a variant's missing `coverImage` falls back to the source
`content.json` so `metadata.wechatmp.coverPath` is always set.

### `@gobing-ai/x-pub` (`plugins/publishings/x-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `XPostApiTransport` | class | `file-cli`: OAuth 1.0a `POST /2/tweets`; no browser fallback |
| `XArticleBrowserTransport` | class | `browser` / `driver: script`; headless session preflight, `x.com/compose/articles` Draft.js composer; observed `/compose/articles/edit/<id>` or fail-loud |
| `oauth1Header` | function | User-context OAuth 1.0a Authorization header |
| `processPublishIO` / `main()` | function | `--in`/`--out`; `options.operation` `post` (default) or `article` |

### `@gobing-ai/threads-pub` (`plugins/publishings/threads-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `ThreadsPostApiTransport` | class | `file-cli`: `POST /{THREADS_USER_ID}/threads` (`media_type=TEXT`) then `POST /{THREADS_USER_ID}/threads_publish` (`creation_id`); the `article` operation adds `text_attachment.plaintext` and never a main-post `link_attachment` |
| `ThreadsPostBrowserTransport` | class | `browser`, `kk bot` route: the web composer under the `threads` profile; the `article` operation refuses with `THREADS_POST_TRANSPORT=api` when the composer exposes no Text Attachment control |
| `buildThreadsArticlePayload` (`src/article-blocks.ts`) | function | Pure derivation for `article`: ≤`MAX_HOOK_CHARS` (500) hook post, ≤`MAX_ATTACHMENT_CHARS` (10,000) attachment, `MAX_THREADS_LINKS` (5) unique URLs, paragraph-boundary truncation |
| `THREADS_OPERATIONS` / `resolveOperation` | const / function | Declared set is `post` and `article`; an unknown operation, any `options.driver` and any `options.images`/`metadata.images` are refused by name before a transport is built |
| `getPublishTransport` | function | `FakeFileCliTransport` under `KNOWLEDGE_KIT_PUBLISH_TRANSPORT=fake`, else the Graph transport (`THREADS_POST_TRANSPORT=api`) or the browser composer, both carrying the resolved operation |
| `processPublishIO` / `main()` | function | `--in`/`--out`; validates the Content and the operation before resolving any transport |

`threads-pub` (2026-10-12, E94 / task 0243) is the Threads half of the x-pub split: text through Meta's official two-step publishing API (create a container, then publish it). The 2026-11-16 operator decision added a **browser rail** (`ThreadsPostBrowserTransport`, the `kk bot` route under the `threads` profile), kept beside the API path behind `THREADS_POST_TRANSPORT=api`; the earlier "no browser path at all" claim is stale. A `driver` option is still refused rather than ignored. Credentials are env-only (`THREADS_ACCESS_TOKEN` + `THREADS_USER_ID`), both checked, with `THREADS_USER_ID` named when absent, and are needed only by the API transport. Text is `content.body.trim() || content.title?.trim()` (the schema has no `text` field, exactly as x-pub), counted in code points against `MAX_TEXT_CHARS = 500`, and overlong text is refused **without truncation** — x-pub's `slice(0, 280)` is deliberately not copied. Each request carries `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`; a non-2xx, a non-JSON body, a missing/empty/non-decimal id and a timeout each return `ok: false` naming the step (`threads container` vs `threads_publish`), the HTTP status when a response exists (never the raw body) and a bounded Graph `error.message`, and a publish-step failure also names the created container id. Every error passes through a redactor that removes the token value in both its raw and percent-encoded forms, so no Result, stderr line or `--out` file can carry it. The permalink lookup is a best-effort GET and can only shorten the Result: it is accepted only as an HTTPS `threads.net`/`threads.com` URL without token material, and any failure or rejection omits `url` without flipping `ok`. Deferred by decision (E94 scope): Threads media and carousel posts (they need a public `image_url` host), token refresh automation, container-readiness polling and retries.

`threads-pub` `article` (2026-12-10, task 0528) publishes a ≤500-code-point hook post carrying a **Text Attachment** (Meta's `text_attachment` object, ≤10,000 characters). The derivation is pure (`buildThreadsArticlePayload`): image lines drop, Markdown tables become one bullet per row, headings/quotes/emphasis lose their markers, links become `label (url)`, the canonical URL is reserved first and the remaining unique URLs fill a 5-URL budget (an over-budget link keeps its label, an over-budget bare URL is removed), the hook is the title plus the first sentence-bearing paragraph (never a URL), and an attachment over 10,000 characters is cut at the last paragraph boundary with `Read full article: <canonicalUrl>` appended. `link_attachment_url` carries the canonical URL, so the API request sends **no** main-post `link_attachment` (Meta rejects an attachment link beside one). The operation stays live-only: `publishStatus: 'draft'` refuses as `post` does. On the API rail the attachment rides `text_attachment.plaintext`; on the browser rail the composer's Text Attachment control is resolved **before** the hook is typed, and its absence is a typed refusal naming `THREADS_POST_TRANSPORT=api` — a hook-only post is never reported as a published article. Text Attachments are text-only, so a supplied `metadata.coverImage` is not attached and the Result carries `metadata.mediaDropped: true`. `text_with_styling_info` (bold/italic ranges) is deferred: v1 is plaintext.

### `@gobing-ai/weibo-pub` (`plugins/publishings/weibo-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `WeiboBrowserTransport` | class | `browser` / `driver: script`; headless session preflight, then one headed flow. `article` fills 头条文章 and clicks `保存草稿` (default) or the publish control; `post` fills the **mobile composer** (`https://m.weibo.cn/compose/`, measured 2026-10-12), optionally uploads one image, and **submits through the page's own mobile API** (`POST https://m.weibo.cn/api/statuses/update` with the page's `st` token and session cookies) — a synthetic click on either front end produces no request |
| `WEIBO_OPERATIONS` / `resolveOperation` | const / function | Declared set is `post` and `article`; an unknown operation is refused by name before a transport is built. `options.driver` is resolved separately and refuses anything but `script` |
| `WEIBO_POST_SELECTORS` / `WEIBO_ARTICLE_SELECTORS` | const | Ordered selector ladders (fail-closed). The post composer and image input were pinned live by task 0246 (2026-10-12); the 头条文章 ladder stays provisional because that editor is entitlement-gated for the test account |
| `isWeiboAuthenticated` / `WEIBO_CONFIG` | const | Readiness predicate (no login redirect, composer or editor reachable) and its site-owned config for `checkChannelSession` and the operator CLI |
| `getPublishTransport` | function | `FakeBrowserTransport('script')` under `KNOWLEDGE_KIT_PUBLISH_TRANSPORT=fake`, else the browser transport |
| `processPublishIO` / `main()` | function | `--in`/`--out`; validates the Content, the operation and the driver before resolving any transport |

`weibo-pub` (2026-10-12, E94 / task 0244) is the Weibo half of the x-pub split: a script browser flow with **draft by default** (E91-D5) and **success only from an observed signal** (E91-D6). Refusals all precede the browser, in this order: operation → driver → `publishStatus` value → post-without-`public` → post text → cover → session preflight. The home composer has no draft, so `post` **requires** `metadata.publishStatus: 'public'` — refusing beats silently going live. A post accepts **one** image (`.png .jpg .jpeg .webp .gif .bmp`, ≤ 5 MB per Weibo's documented `pic` limit) and refuses more than one, a non-image or an oversized file by name; it is no longer text-only (0246 R9). `article` fills the 头条文章 editor (title, then the body through the shared `pasteHtml` as rendered HTML), attaches an optional cover from `options.coverPath ?? metadata.coverImage` (absolute, existing `.png|.jpg|.jpeg|.webp`, refused pre-browser otherwise), reads both fields back, then clicks `保存草稿` — or the publish control only for `public`. Every success is a *fresh* signal: a draft needs a 保存草稿 toast that was not on screen before the click or a URL that left the editor entry carrying a draft id, a live article needs a `ttarticle` show URL, and a post needs the status id returned by the mobile API submit (`POST /api/statuses/update`; a response without an id is a refusal carrying Weibo's own bounded error) — so an already-visible toast, the editor URL itself or a submit that returns no id is never an outcome. Failure messages are one bounded line: the step, the deadline and the operator recovery command (`bun plugins/publishings/weibo-pub/src/profile-check.ts login`), never a DOM dump, cookie or stack. The session preflight is headless and single-pass (`headedFallback: false`); `checkHeadedOnly` belongs to the operator CLI and is deliberately never forwarded to a publish preflight, so a refusal can never escalate to a headed window.

**Announcement contract (episode is out, 0246 R8/R11).** The channel's Content is an announcement: `title` = the episode name, `body` = one hook line inside ~140 characters (the feed's *display* budget — Weibo allows up to 5000, so an over-long hook is a content defect, never a refusal and never truncated) followed by the episode link on its own line, `metadata.publishStatus: 'public'`, and `options.coverPath` for exactly one image. A body over the budget is the producer's problem; the plugin validates input, uploads the cover with a fresh observed attachment, and reports the observed status URL. Invocation (the reusable handoff surface for any workflow; daily/ITC wiring is a separate feature):

```bash
kk executor run weibo-pub --in weibo-announcement.json --out weibo-result.json
```

```json
{ "title": "S05E12 · MoE 推理的显存账",
  "body": "新一期上线：MoE 推理到底吃多少显存？三种量化档位实测，结论有点反直觉。\nhttps://episodes.example.com/s05e12",
  "format": "markdown",
  "metadata": { "publishStatus": "public" },
  "options": { "operation": "post", "coverPath": "/abs/path/s05e12-cover.png" } }
```

Route and limits are measured: `docs/design/weibo-ui-discovery.md` §2b (mobile composer), §4a (send-path diagnosis — **the account is flagged `errno 200001` and must be activated**, which is the one blocker for every live leg), §4b/§4c (route options and this contract).

**Account prerequisite (measured 2026-10-12).** Every live leg needs an **activated, verified account**: an abnormal-state account answers the submit with `errno 200001 账号异常` and an activation link (`m.weibo.cn/security`). The plugin renders that refusal as `HTTP <status> errno <code>: <msg> (<action>: <url>)`, so the operator sees the required action rather than a bare failure. Nothing is published while the account is in that state, on any route. Operator CLI: `bun plugins/publishings/weibo-pub/src/profile-check.ts login|check|open [--profile <dir>] [--url <url>] [--timeout <ms>] [--headed]` over the shared `runProfileCli` (exit 0 verified / 1 refused / 2 usage); profile dir precedence `--profile` > `WEIBO_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `~/.config/kk/browser-profiles/weibo`. Deferred: the Weibo `statuses/share` API and the live 头条文章 selector measurements (blocked on the editor entitlement, 0246).

### `@gobing-ai/jike-pub` (`plugins/publishings/jike-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `JikeBrowserTransport` | class | `browser` / `driver: script`; headless session preflight, then one headed flow. Operation `post` only — an unknown operation, any `options.driver`, a non-public/absent `metadata.publishStatus` (ADR-022: live-only, 即刻 has no evidenced draft flow), an empty body, an invalid `options.topic`, or invalid images (nonexistent file, non-`.png .jpg .jpeg .webp .gif` extension, more than the source cap of 9 — jike.js:246/329-331) are all refused before any browser opens |
| `JIKE_POST_SELECTORS` | const | Composer, topic input, file input and send control, each citing its grounding line in the read-only extension evidence (jike.js windows 59-99 / 204-250 / 300-385); `fileInput` is marked **provisional** — the source pastes media via clipboard events (jike.js:264-274), and the refine directs a native `setInputFiles` on the composer-scoped input instead of porting the vendor MultiSync |
| `resolveTopic` / `processPublishIO` / `main()` | function | Topic pre-validation (nonstring/empty refused), `--in`/`--out`; validates the Content and the operation before resolving any transport |

`jike-pub` (2026-10-14, task 0291) posts 即刻 dynamics through the web composer (`https://web.okjike.com`) as a script browser flow with **live-only delivery** — the flow fills the composer, reads the body back (stage `text-readback`), then commits `options.topic` only when a chip whose exact text equals the requested 话题 exists in the topic list (jike.js:219-225; no first-item or structural fallback — a lookalike or missing chip is a typed `topic-commit` refusal before anything is sent), uploads `options.images` in caller order through the harness file helpers with a 正在上传 wait and the source's own media-count predicate (stage `image-upload`; jike.js:46-52/277-291), and only then clicks the composer form's 发送 control. Success is only a *fresh* strong signal (jike.js:59-79): a success toast that was not on screen before the click, or a new `/originalPost/|/post/` link whose card reads back the body; the source's weak signals (editor cleared, composer closed — jike.js:81-85) alone never report success. Profile tiers follow the shared browser seam: `options.profileDir` → `JIKE_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/jike`; login is operator-owned via `bun plugins/publishings/jike-pub/src/profile-check.ts login` (ADR-032), and a missing profile is refused before the flow. Failure messages are one bounded line naming the typed stage and the recovery command, never a DOM dump or stack.

### `@gobing-ai/csdn-pub` (`plugins/publishings/csdn-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `CsdnBrowserTransport` | class | `browser` / `driver: script`; headless session preflight, then one headed flow. Operation `article` only — an unknown operation, any `options.driver`, an unrecognized `metadata.publishStatus` (absent and `'draft'` mean draft — the frozen default; `'public'` publishes; anything else refuses per ADR-022's live-only posture for unmodeled states), empty title/body, an invalid cover path/extension, or a non-string/over-cap category/tag list are all refused before any browser opens |
| `CSDN_ARTICLE_SELECTORS` | const | Composer, title display/activator, title input, cledit body editor, tag input + committed-chip container, category control + option, publish-modal file input, 发布文章 entry and 发布 button, each citing its grounding line in the read-only editor-bundle evidence (csdn.js windows 32-41 / 202-207 / 223 / 249 / 340); `composer`, `tagInput`, `categoryControl`, `publishOpen`, `publishButton`, `coverInput` are marked **provisional** — grounded nodes (`titleDisplay`, `titleInput`, `bodyEditor`) drive readiness, provisional ones only fail loudly (typed stages, never silent fallback) |
| `DRAFT_SAVE_SELECTORS` | const | The frozen draft control `button.button-save[data-title="保存草稿"]` (Design refine pin; the top-level draft-labeled action only — the signed saveArticle API is never called) |
| `resolveOperation` / `processPublishIO` / `main()` | function | Operation validation (`article` only), `--in`/`--out`; validates the Content and the operation before resolving any transport |

`csdn-pub` (2026-10-15, task 0292) publishes Markdown articles through the CSDN web editor (`https://editor.csdn.net/md/`) as a script browser flow — every run writes to the real site (absent `publishStatus` defaults to a draft, `'public'` publishes live, and no offline/dry mode exists) — the flow probes grounded editor readiness (stage `editor-readiness`; provisional controls are recorded in the probe metadata, never guessed), fills the title through the grounded display-activator with strict whitespace-normalized readback (stage `title-readback`), fills the cledit `pre` body with real input events and reads the normalized text back (stage `body-readback`), opens the publish modal (stage `publish-open`), commits each requested tag with exact childless-leaf chip verification — the vendor's fixed 经验分享 tag is never substituted (csdn.js:206; stage `tag-commit`) — selects the requested category by exact option click with persisted-value readback and never accepts the source's empty-category silent fallback (csdn.js:207; stage `category-select`), and uploads the cover through the modal-scoped file input with a 上传中 settle and fresh media-count preview evidence (stage `cover-upload`; absent input is a typed refusal — no clipboard bridge, and the vendor's OBS/x-ca-* signing is deliberately not ported). Default (absent) and explicit `'draft'` runs are drafts: after field preparation (the publish modal is entered only when tags/category/cover are requested, and its final public submit is never clicked on a draft run) the flow activates only the top-level 保存草稿 control (stage `draft-enabled`), then confirms via a *fresh* id-bearing draft URL (`articleId=` editor shape or mp_blog shape) — stale, idless or toast-only states are typed `draft-save` failures with a bounded snapshot; the signed saveArticle API is never a fallback. `'public'` runs keep the public submit path. Baselines (toasts + receipt URLs, csdn.js:241-245/339-340) are captured before submit; success is only a *fresh* persisted receipt — for public runs `mp.csdn.net/mp_blog/creation/editor/<id>` (grounded csdn.js:340; `/article/details/<id>` provisional) or a fresh success toast — editor clearing alone never reports success; a fresh failure toast fails fast. Profile tiers follow the shared browser seam: `options.profileDir` → `CSDN_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/csdn`; login is operator-owned via `bun plugins/publishings/csdn-pub/src/profile-check.ts login` (ADR-032), and a missing profile is refused before the flow. Failure messages are one bounded line naming the typed stage and the recovery command, never a DOM dump or stack.

### `@gobing-ai/cnblogs-pub` (`plugins/publishings/cnblogs-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `CnblogsBrowserTransport` (src/flow.ts) | class | `browser` / `driver: script`; headless session preflight, then one headed flow. Operation `article` only — an unknown operation, any `options.driver`, an unrecognized `metadata.publishStatus` (absent and `'draft'` mean draft — the frozen default), empty title, unsupported requested fields (`metadata.coverPath`/`metadata.tags`/`metadata.images` — this task implements none of them, they are refused, never claimed applied), invalid `metadata.categories` (non-string/nonempty entries), or local (non-HTTPS) Markdown image references — the vendor's XSRF `upload.cnblogs.com` endpoint is deliberately not ported and local paths are never leaked — are all refused before any browser opens |
| `CNBLOGS_ARTICLE_SELECTORS` (src/selectors.ts) | const | Title `input#post-title`, cledit-free `textarea#md-editor` and optional `textarea#summary` digest, each citing its grounding line in the read-only extension evidence (cnblogs.js fill 20-32: title 22/25, editor 23/26, summary 30-31; register map 35-37); category panel, draft (`保存草稿`/`存为草稿`) and publish (`发布博文`/`发布`) controls, receipt regexes and the login regex are declared **provisional** (the source is fill-only and proves no save protocol) and fail closed — bounded resolution, no broad primary-button fallback |
| `resolveOperation` (src/index.ts) / `processPublishIO` / `main()` | function | Operation validation (`article` only), `--in`/`--out`; validates the Content and the operation before resolving any transport |

`cnblogs-pub` (2026-10-15, task 0293) publishes Markdown articles through the 博客园 web editor as a script browser flow — every run writes to the real site, and `publishStatus` defaults to a **draft** (`发布博文` runs only on explicit `'public'`). The flow probes editor readiness (stage `editor-readiness`), fills the title through `input#post-title` and the body through the native `textarea#md-editor` with real input events and value readback (stages `title-readback` / `body-readback`; a present digest fills `textarea#summary`), then commits each requested category by clicking the label-associated checkbox whose exact text equals the requested existing account category and verifying the checked state (stage `category-commit`; categories are never created and first matches are never silently taken). Confirmation is only a *fresh* id-bearing receipt (draft edit URL or post URL, `CNBLOGS_RECEIPT_URL_RES`) plus persisted title/body/category state observed after save — stale assignments and toasts never report success, and an ambiguous/idless state is a typed `draft-save`/`publish-open` failure with a bounded snapshot. Profile tiers follow the shared browser seam: `options.profileDir` → `CNBLOGS_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/cnblogs`; login is operator-owned via `bun plugins/publishings/cnblogs-pub/src/profile-check.ts login` (ADR-032), and a missing profile is refused before the flow. Failure messages are one bounded line naming the typed stage and the recovery command, never a DOM dump or stack.

### `@gobing-ai/sspai-pub` (`plugins/publishings/sspai-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `SspaiBrowserTransport` (src/flow.ts) | class | `browser` / `driver: script`; headless session preflight, then one headed flow. **Draft-only channel**: an explicit `metadata.publishStatus` of `'public'` (and any unrecognized status) is refused before any browser opens; absent and `'draft'` mean draft. An unknown operation, any `options.driver`, empty title/body, unsupported requested fields (`metadata.tags`/`metadata.images`/`metadata.categories` — this task implements none, they are refused, never claimed applied), or an invalid/missing `metadata.coverPath` local file are refused pre-browser |
| `SSPAI_ARTICLE_SELECTORS` (src/selectors.ts) | const | Title `textarea[placeholder="请输入标题..."]`, body `div[contenteditable="true"]` and the editor-scoped cover `input[type=file]` are grounded in the read-only extension evidence (sspai.js 26/50/82, 59-60, 32/38-40) — body is pasted as sanitized `text/html` through the shared `markdownToHtml` → plugin-local sanitizer → `pasteHtml` seam (source mechanism sspai.js 62-65); `a.editor-extra-button-preview` is grounded but is a **preview** control (sspai.js 68, 15-16) — probed read-only, reported, never clicked in the draft path; the save control (`保存草稿`/`保存`), editor URL `/post/write`, receipt regexes (`/post/<id>`, `/me/drafts/<id>`) and login regex are declared **provisional** (the source proves no save protocol; archive guides document draft saving historically only) and fail closed |
| `resolveOperation` (src/index.ts) / `processPublishIO` / `main()` | function | Operation validation (`article` only), `--in`/`--out`; validates the Content and the operation before resolving any transport |

`sspai-pub` (2026-10-15, task 0294) publishes Markdown articles to the 少数派 Matrix column as a script browser flow — every run writes to the real site, and this slice saves **drafts only** (`publishStatus: 'public'` is refused before launch). The flow probes editor readiness (stage `editor-readiness`), fills the grounded title with readback (stage `title-readback`), attaches a requested cover through the editor-scoped `input[type=file]` with assignment verification readback (stage `cover-attach`; a requested cover with no input, or an assigned-but-unverified input, is a typed failure — never the source's silent skip, sspai.js 17/43-45), pastes the sanitized HTML body and reads it back (stage `body-paste-readback`), then activates the provisional save control (stage `draft-save`). Success is only a *fresh* id-bearing receipt URL (`SSPAI_RECEIPT_URL_RES`) plus persisted title/body (and cover-state when requested) readback — stale, ambiguous or toast-only states are typed `draft-receipt`/`draft-save` failures with a bounded snapshot. Profile tiers follow the shared browser seam: `options.profileDir` → `SSPAI_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/sspai`; login is operator-owned via `bun plugins/publishings/sspai-pub/src/profile-check.ts login` (ADR-032), and a missing profile is refused before the flow. Failure messages are one bounded line naming the typed stage and the recovery command, never a DOM dump or stack.

### `@gobing-ai/xiaoyuzhou-pub` (`plugins/publishings/xiaoyuzhou-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `XiaoyuzhouBrowserTransport` (src/flow.ts) | class | `browser` / `driver: script`; headless session preflight, then one headed flow. **Draft-only channel**: an explicit `metadata.publishStatus` of `'public'` (and any unrecognized status) is refused before any browser opens; absent and `'draft'` mean draft. Refused pre-browser: unknown operation, any `options.driver`, `format !== 'audio'`, empty title/body, missing/empty `metadata.podcastId`, missing/invalid `metadata.audioPath`+`mp3Path` (MP3/M4A/WAV only), audio above the local 500 MiB KK v1 cap (labeled as a local bound, not a platform limit), non-positive/non-finite `metadata.duration` (provenance only, never a measured upload duration), unsupported requested fields, invalid/missing `metadata.coverPath` |
| `XYZF_AUDIO_SELECTORS` (src/selectors.ts) | const | Audio `input#upload`, title `input[name="title"]` and the Draft.js shownotes editor `div[data-contents="true"]` are grounded in the read-only extension evidence (xiaoyuzhou.js 27-28, 55-56, 65-75) — audio is attached via Playwright `setInputFiles` on the local path (never base64/DataTransfer-in-page, source mechanism xiaoyuzhou.js 46-50 is deliberately not reproduced), and the vendor's bare `.value` title assignment (marked reverse-engineering-uncertain, `逆向存疑`, at xiaoyuzhou.js 57-58) is replaced by native input/change events with readback; shownotes paste as sanitized `text/html` through the shared `markdownToHtml` → plugin-local sanitizer → `pasteHtml` seam; the cover control (form-scoped `上传封面/单集封面` file input) and the save control (`保存草稿`/`保存`), receipt regexes (`episode/<id>`, `podcast/<id>`) and login regex are declared **provisional** (the vendor marks covers unsupported, xiaoyuzhou.js 17, and never saves, xiaoyuzhou.js 6/18-19) and fail closed |
| `XYZF_UNSUPPORTED_URL_RE` (src/selectors.ts) | const | Official podcaster studio precondition: desktop Chrome 147+ required, otherwise an `unsupported-browser` page — observed as an environment failure **before** upload; `KK_BROWSER_CHANNEL=chrome` selects the installed Chrome (bundled Chromium 155.0.8059.40 observed 2026-10-14 only, no compatibility promise), Playwright pin unchanged |
| `resolveOperation` (src/index.ts) / `processPublishIO` / `main()` | function | Operation validation (`podcast` only), `--in`/`--out`; validates the Content and the operation before resolving any transport |

`xiaoyuzhou-pub` (2026-10-15, task 0295) publishes podcast episodes with Markdown shownotes to the 小宇宙 podcaster studio as a script browser flow — every run writes to the real site, and this slice saves **drafts only** (`publishStatus: 'public'` is refused before launch). The flow verifies the requested show identity from `metadata.podcastId` before any upload (stage `show-verify`; the first/default show is never used and an unconfirmable identity is a typed failure), attaches the local audio via `setInputFiles` and waits for a processing-ready media record in the form — file assignment alone is never success (stage `audio-upload`; 600 s media ceiling, typed `upload-processing`/`upload-timeout` failures), fills the title with native input/change events and readback (stage `title-readback`), pastes sanitized HTML shownotes into the Draft.js editor with readback (stage `shownotes-paste-readback`), attaches a requested cover with preview-identity verification when the platform control exists (stage `cover-attach`; missing control is a typed failure, never the vendor's `unsupported` silent skip), then activates the provisional save control (stage `draft-save`). Success is only a *fresh* id-bearing episode receipt URL (`XYZF_RECEIPT_URL_RES`) plus persisted title/audio-identity/shownotes (and cover-state when requested) readback — stale, ambiguous, autosave-assumed or toast-only states are typed `draft-receipt`/`draft-save` failures with a bounded snapshot. Profile tiers follow the shared browser seam: `options.profileDir` → `XYZF_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/xiaoyuzhou`; login is operator-owned via `bun plugins/publishings/xiaoyuzhou-pub/src/profile-check.ts login` (ADR-032), and a missing profile is refused before the flow. Failure messages are one bounded line naming the typed stage and the recovery command, never a DOM dump or stack.

### `@gobing-ai/shipinhao-pub` (`plugins/publishings/shipinhao-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `ShipinhaoBrowserTransport` (src/flow.ts) | class | `browser` / `driver: script`; headless session preflight, then one headed flow. Operations (0296 4-kinds, 2026-11-10): `shortVideo` (default), `audio`, `music`, `image` — one per platform post kind (视频/音频/音乐/图文). Default draft (`publishStatus` absent or `'draft'`), explicit `'public'` supported. Refused pre-browser: unknown operation, driver≠script, non-video format **for shortVideo only**, empty title/body, per-op media gates — `metadata.videoPath` (MP4/MOV, ≤2 GiB KK v1 cap) / `metadata.audio ?? metadata.audioFile` (MP3/M4A/WAV/AAC/FLAC) / `metadata.images` (non-empty array of PNG/JPEG/WebP strings or `{path}` objects), invalid `metadata.coverPath`/`metadata.tags`, non-boolean `metadata.original`, unrecognized `publishStatus`, cross-kind fields outside the per-op allowlist, and unsupported vendor enhancements (`scheduling`, `publishTime`). A requested `shortVideo` draft cover is normalized to the 3:4 slot before the browser opens: an exact 3:4 image passes through, otherwise it is centre-cropped to 3k × 4k (`k = floor(min(width/3, height/4))`) into a distinct temporary PNG that is deleted in `finally` (the source artwork is never modified); an unreadable or failed crop refuses before any launch. `shortVideo` draft confirmation reads the same-context draft manager (`SHP_DRAFT_MANAGER_URL`) in addition to the create-page persisted-state check |
| `SHP_VIDEO_SELECTORS` / `SHP_AUDIO_SELECTORS` / `SHP_MUSIC_SELECTORS` / `SHP_IMAGE_SELECTORS` / `SHP_DRAFT_MANAGER_SELECTORS` / `SHP_DRAFT_MANAGER_URL` / `SHP_HOME_URL_BY_OPERATION` (src/selectors.ts) + `runAudioPostFlow` (src/audio-flow.ts) | const | Per-operation selector tables sharing the video rails (title input, description editor, cover dialog controls, 声明原创 controls, 保存草稿 and 发表 buttons) plus a per-op media input ladder — `videoInput` / `audioInput` (accept-kind → extension → 上传音频 region → untyped) / `imagesInput` (`[multiple]`); ladders fail closed (a miss is a typed stage failure, never a wrong send). Per-op home URLs `/platform/post/<kind>` (Provisional until logged-in recon). The wujie-app root policy (shipinhao.js:3-5, 514-545) polls the open shadow root up to 30s and never falls back to document when `<wujie-app>` is present; direct creator form probes require a unique candidate. Media attach uses `setInputFiles` (single path, or the whole image array in one call) and verifies post-upload form appearance (600s ceiling, assignment alone never success); description pastes sanitized HTML through `markdownToHtml` → plugin-local sanitizer → `page.evaluate` paste; `metadata.original === true` executes the 3-step 声明原创 sequence with committed readback; cover commit verifies the post-dialog slot card; receipt accepts detail/video/audio/image/music works URLs (`SHP_RECEIPT_URL_RES`) and requires fresh id-bearing URL plus persisted state readback (the `shortVideo` draft rail instead confirms through `SHP_DRAFT_MANAGER_SELECTORS` on `/platform/post/draftListManager` — baseline ids before save, then exactly one fresh matching list+detail entry, with saved-detail cover/original state) |
| `resolveOperation` (src/index.ts) / `processPublishIO` / `main()` | function | Operation validation (ASCII names `shortVideo|audio|image|music`; `options.operation` wins over `content.metadata.operation`), `--in`/`--out`, ResultSchema validation |

**音频 has its own surface (2026-11-16).** Driving the video form (`发表视频` → `/platform/post/create`) with an .mp3 makes the site transcode it as a video whose 封面预览 stays `生成中` forever, so the post never persists and the receipt could only ever be `uncertain / unknown` (2026-11-15 run `kk-news-generate-20261115-1794799176832`). The audio operation now runs `runAudioPostFlow` (`src/audio-flow.ts`) against the real surface: dashboard → `内容管理` → `音频` (`/platform/post/audioManager`, tabs 音频 | 合集) → `发表音频` (`/platform/post/createAudio`), upload via the 文件 drop zone's file chooser (WAV/MP3, ≥10 s, ≥64 kbps, ≤1 GB) — that intake contract is now measured **before the browser opens** (`src/audio-envelope.ts`, refusal stage `audio-envelope`): `ffprobe` through the ts-runtime process seam, every broken limit named with both the measured value and the target, size checked first. A host without ffprobe warns instead of blocking, a file the process cannot stat warns (the upload step already fails loud), and a probe that ran and failed refuses — an unmeasured file is never treated as compliant, 标题 (≤40, clipped by code point), 描述 (≤3000, body + `#topic` tags), **封面 (mandatory — the form refuses to submit with 「请上传封面」; the chooser's `编辑音频封面` crop dialog is confirmed with `确认`)**, optional 合集 selected by **exact text** in the picker and verified by read-back, then `发表音频`. Receipt = a NEW row in 音频管理 carrying the title (counted before/after submit — the list is a div grid, not a table), never a URL shape. Draft is refused by name (this surface has no 保存草稿), and `collection` is refused for shortVideo/image/music so those three flows are unchanged. Profile tiers below still apply.

`shipinhao-pub` (2026-10-15, task 0296; four post kinds 2026-11-10) publishes to WeChat Channels (视频号助手， channels.weixin.qq.com) as a script browser flow — every run writes to the real site, defaulting to **draft** (`保存草稿`), with explicit `'public'` (`发表`) supported. Four operations share one `runPostFlow` rail (differences are data in a `POST_FLOW_SPECS` table, not code): `shortVideo` (视频， `metadata.videoPath` + optional cover), `audio` (音频， `metadata.audio ?? metadata.audioFile` + **required** `coverPath` + optional `options.collection` — the daily-news episode deliverable, on its own surface since 2026-11-16), `music` (音乐， same gates as audio), and `image` (图文， `metadata.images` array attached in one `setInputFiles` call; an explicit cover is refused — the array *is* the carousel). The format gate (`Content.format === 'video'`) applies to shortVideo only; other flows accept episode/article Content as-is. Per-operation media branches: shortVideo → videoPath+cover, audio/music → audio+cover, image → images[] with no cover. The flow traverses the `<wujie-app>` open shadow root when present (never falling back to document) or direct creator form evidence (stage `root-resolve`), attaches the local media via `setInputFiles` and waits for post-upload form appearance (stage `media-upload` / `upload-processing`), fills the title natively with readback (stage `title-readback`), pastes sanitized description/topics HTML and reads it back (stage `description-paste-readback`), optionally commits the explicit 声明原创 declaration sequence if `metadata.original === true` (stage `original-declare`), optionally attaches and commits a cover card (stage `cover-attach`; a requested shortVideo draft cover is first normalized to the 3:4 slot, exact 3:4 passing through and anything else centre-cropped into a temporary PNG removed in `finally`), and activates the save or publish control. Success for a `'public'` post — and for the draft rails other than `shortVideo` — requires a *fresh* id-bearing receipt URL plus persisted state readback; stale receipts and unobserved completion are typed failures. A `shortVideo` **draft** instead confirms through the same-context draft manager page (`/platform/post/draftListManager`, `SHP_DRAFT_MANAGER_SELECTORS`): the manager baseline snapshots the pre-save stable ids before 保存草稿, and the run then requires exactly one fresh id-bearing manager entry with matching normalized title/description plus saved-detail readback for the requested cover/original state — absent, stale, duplicate, mismatched or unreadable-baseline evidence is a typed `draft-receipt` failure with unknown outcome, never a second save. Selector ladders and per-op home URLs are **Provisional** for audio/music/image until a logged-in recon; the draft-manager selectors are fixture-backed by the sanitized `draft-list-manager`/`draft-detail` fixtures (no live capture attached to 0550). Profile tiers: `options.profileDir` → `SHP_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/shipinhao`; login is operator-owned via `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login` (ADR-032).

### `@gobing-ai/bilibili-pub` (`plugins/publishings/bilibili-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `BilibiliBrowserTransport` (src/flow.ts) | class | `browser` / `driver: script`; headless session preflight, then one headed flow. Target `bilibili`, operations `shortVideo` (default) and `dynamic`. For `shortVideo`, `publishStatus` defaults to draft (`保存草稿`), explicit `'public'` (`投稿`, resulting in `status: 'pending-review'`). Refused pre-browser: unknown operation, driver≠script, format≠video, empty title/body, title >80 chars (reject excess), missing videoPath, video above 2 GiB local cap, missing partition, tags >10 entries. For `dynamic`, `publishStatus: 'public'` is required (drafts unsupported, absent/draft refused pre-browser); requires body or images (max 9); partition/video/cover/audio fields refused |
| `BILI_VIDEO_SELECTORS` & `BILI_DYNAMIC_SELECTORS` (src/selectors.ts) | const | Video candidate selectors grounded in bilibili.js:290-556 (file input, title `input[maxlength="80"]`, tags input, cover dialog with " 完成 " crop confirm and slot preview verification, 自制 radio, submit button `span.submit-add`); dynamic selectors grounded in bilibili.js:158-287 and bilibili-main.js:33-86 (contenteditable editor `div[placeholder*="想和大家分享"]`, image upload via native file input, launch button `button.bili-dyn-publishing__action__launch`). Video attach uses `setInputFiles` on local path and verifies post-upload form appearance (600s ceiling, assignment alone ≠ success); dynamic attaches images via `setInputFiles` and reads back image count |
| `resolveOperation` (src/index.ts) / `processPublishIO` / `main()` | function | Operation validation (`shortVideo` and `dynamic`), `--in`/`--out`, ResultSchema validation |

`bilibili-pub` (2026-10-15, task 0297) publishes videos and dynamic posts to Bilibili (哔哩哔哩, member.bilibili.com / t.bilibili.com) as a script browser flow — every run writes to the real site. Operation `shortVideo` defaults to **draft** (`保存草稿`), with explicit `'public'` (`投稿`) resulting in a pending-review receipt with aid/bvid. The flow attaches the local video via `setInputFiles` and waits for post-upload form appearance (stages `video-upload` / `media-processing`), fills the title natively (≤80 chars, stage `title-fill`), selects the exact requested partition (stage `partition-select`), commits up to 10 tags with Enter key events (stage `tags-fill`), commits an optional cover card through the dialog ladder with " 完成 " confirmation and slot preview verification (stage `cover-attach`), selects 自制 when requested, fills the description editor (stage `description-fill`), then activates the save control (stage `draft-save`) and requires a *fresh* id-bearing draft receipt URL (stage `draft-receipt`) — a toast or an unchanged URL is a typed failure, never a claimed save; the explicit public rail submits via 投稿 and requires a fresh receipt with `status: 'pending-review'`, never a fabricated public URL. Operation `dynamic` publishes text and up to 9 images to Bilibili dynamic (`t.bilibili.com`) with explicit `'public'` status only (drafts refused pre-browser), pasting sanitized text (stage `text-fill`), attaching images via `setInputFiles` (stage `images-upload`), clicking the launch button (stage `publish-click`), and confirming only on a signal absent from the pre-click baseline — a fresh receipt URL, a newly visible toast, or a link not present before the click (stage `publish-receipt`). Profile tiers: `options.profileDir` → `BILIBILI_PROFILE_DIR` → `KK_BROWSER_PROFILE_DIR` → `~/.config/kk/browser-profiles/bilibili`; login is operator-owned via `bun plugins/publishings/bilibili-pub/src/profile-check.ts login` (ADR-032).

### `@gobing-ai/linkedin-pub` (`plugins/publishings/linkedin-pub`, kind `publish`)

| Export | Kind | Notes |
| ------ | ------ | ------- |
| `LinkedinBrowserTransport` | class | `browser` / `driver: script`; headless session preflight, then one headed flow. `post` refusal order, all pre-browser: driver ≠ `script` → `metadata.publishStatus` absent/`draft` (live-only, feed drafts are not addressable) or not `public` → empty body → body over `MAX_TEXT_CHARS` code points (never truncated) → more than one image or an invalid image (non-`.png .jpg .jpeg .webp .gif`, missing file) → session preflight. `article` refusal order: driver → `publishStatus` not in {absent, `draft`, `public`} → empty title → empty body → invalid `coverImage` → unresolvable inline image → session preflight |
| `LINKEDIN_OPERATIONS` / `resolveOperation` | const / function | `['post', 'article']`; an unknown operation is refused before any transport (ADR-029), and the default stays `post` |
| `LINKEDIN_ARTICLE_URL` / `LINKEDIN_ARTICLE_SELECTORS` | const | `https://www.linkedin.com/article/new/`; title, body editor, cover trigger, insert-media trigger, media-modal Next, placed-cover/inline markers, Publish + confirm, save marker — first entries pinned live 2026-12-10, the Publish confirm still provisional; a drifted selector is a typed stage refusal |
| `src/article-blocks.ts` | module | `splitLinkedinBodySegments`, `resolveLinkedinImagePath`, `renderLinkedinTableToPng`, `moveLinkedinCaretToEnd`, `composeLinkedinBody` — the per-plugin copy of the medium segmenter, reusing the harness primitives |
| `MAX_TEXT_CHARS` | const | `3000` — LinkedIn's per-post cap |
| `LINKEDIN_POST_SELECTORS` | const | Share trigger, modal composer, Post control provisional; `mediaButton` / `fileInput` pinned by the 2026-12-24 live run (0572): visible `Media` control opens the media editor; the main-frame file input carries `accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*"`, appears after that click and sits outside the composer and dialogs; a drifted selector is a typed stage refusal |
| `LINKEDIN_HOME_URL` / `LINKEDIN_LOGIN_URL_RE` / `LINKEDIN_LOGIN_INSTRUCTION` | const | `https://www.linkedin.com/feed/`; `/authwall\|/login\|/checkpoint` (provisional); `bun plugins/publishings/linkedin-pub/src/profile-check.ts login` |
| `isLinkedinAuthenticated` / `LINKEDIN_CONFIG` | predicate / const | Shared `checkChannelSession` seam config |
| `mediaProbeScript` / `probeMediaStep` | function | Bounded page-structure probe attached to a failed `image-upload` refusal as `metadata.mediaProbe`: one JSON answer per inspected frame (≤5 frames, ≤8 layers/inputs per frame, `accept` cut to 80 characters, ≤8 KB JSON — trailing frames counted in `framesOmitted` — and a 2 s whole-probe budget). Records visible dialogs/layers with media-node counts (`img`/`video`/`canvas`/`background`/`blob`), file inputs, open `shadowHosts` (closed roots are unreadable, not counted), allow-listed media-step control labels and `unknownControls`; a failing/empty/timed-out probe yields only `{ schemaVersion: 1, error: 'unavailable' \| 'timeout' }`. Never rejects; records no post text, account name, image URL, URL path/query or cookie |
| `LinkedinMediaProbe` / `MediaProbeFrame` / `LinkedinMediaSample` | type | frozen probe/sample shapes; `LinkedinMediaSample.phase` is `before \| during \| end` |
| `deps.measureMedia` / stage `measurement-stop` | option / stage | Optional constructor dependency only (no env var or payload option): no image or `operation: article` refuses before the browser; otherwise probes `before`, runs `uploadImage` while sampling `during` every 500 ms (continues to 30 s when unconfirmed), emits `end`, then returns directly before the toast/link baselines — `image-upload` when refused, `measurement-stop` when confirmed; both `ok: false`, effect `none` |
| `scripts/measure-media.ts` | script | `--profile <dir> --image <file> --out <file>` (all required, exit 2 on misuse before any browser); runs the production flow with `publishStatus: 'public'` and the fixed text `kk image step measurement`, writes `{ schemaVersion: 1, stage, error, samples }` with mode 0600, exits 0 only when an `end` sample was recorded; adds no lease code (the launcher owns the profile lease) |
| `getPublishTransport` / `processPublishIO` / `main()` | function | `--in`/`--out` entry; validates Content and operation before resolving a transport |

`linkedin-pub` (2026-11-04, task 0328, feature E9) posts one LinkedIn feed post (text plus at most one image)
through the web share box. Manifest: `check: ./src/profile-check.ts` (ADR-032 probe) and
`browserSession: { profileName: "linkedin", homeUrl: "https://www.linkedin.com/feed/" }` (A22). Success
is only an observed signal — a fresh `/feed/update/` or `/posts/` link whose card reads back the body, or a
fresh success toast; weak signals alone never report success. Profile directory: `options.profileDir`
override, else the shared `resolveChannelProfileDir('linkedin')` tiers under
`~/.config/kk/browser-profiles/linkedin` (ADR-042). Login is operator-owned (`kk bot login` or the probe's
`login` mode). The daily-voice preset row ships `dummy`; live delivery is opt-in through `live_channels`
after an operator live check.

`linkedin-pub` media probe and measurement (2026-12-24, task 0572, feature E911): a refused feed-post
image step (`stage: 'image-upload'`, effect `none`) also carries `metadata.mediaProbe` — the bounded page
probe described above; its own failure or 2 s timeout changes neither the refusal's stage, effect nor
error text and records only the fixed error code, and closed shadow roots stay unreadable (recorded as a
known limit of `shadowHosts`). The measurement mode is reachable only through the constructor dependency
`deps.measureMedia` — never an environment variable or payload option — and the operator script
`plugins/publishings/linkedin-pub/scripts/measure-media.ts` drives the same production flow to the end of
the image step and returns before Post on every path (`measurement-stop` when confirmed, `image-upload`
when refused). A live run needs the operator's explicit approval and a signed-in profile; its result is
recorded sanitized in the task's `## Testing`, because `.spur/run/` files do not travel.

`linkedin-pub` feed image repair (2026-12-24, task 0573, feature E911): the image step (`uploadImage` / `mediaEvidenceScript`) resolves the composing surface from the composer selector — the nearest visible dialog holding the composer, else the smallest visible container holding the editor and a visible media control — and never falls back to a whole-page count (`-1` when missing). The media-node baseline is read inside that surface before the `Media` control is clicked (the control itself is resolved inside the surface), the file goes to the measured main-frame input, then the step polls up to `PREVIEW_TIMEOUT_MS` for either a media editor dialog (it may render late) or direct composer evidence; when the editor opens its `Next`/`Done` confirm control is waited on, clicked once inside that editor and the editor must close; the composer surface must then reach baseline + 1. `PREVIEW_TIMEOUT_MS` is 6 s (twice the measured 2774 ms time to first preview, rounded up from 5.5 s, capped by `stepTimeoutMs`). Every failure stays `ok: false` at stage `image-upload` with effect `none` and the probe; Post is never clicked.

`linkedin-pub` `article` (2026-12-10, task 0528) drives LinkedIn's native long-form editor
(`LINKEDIN_ARTICLE_URL`). The body is composed in place from ordered segments — text pasted as HTML through
the harness `pasteHtml`, local images uploaded inline, Markdown tables rendered to a PNG off-page and
uploaded the same way — because the editor is ProseMirror and a whole-Markdown paste flattens tables and
drops local images. `metadata.coverImage` (an existing local `.png .jpg .jpeg .gif`) is uploaded as the
cover. Unlike `post`, the operation is **not** live-only: an absent or `draft` `publishStatus` succeeds on
the editor's auto-saved `/article/edit/<id>` URL, and only `public` completes the Publish dialog and
requires the `/pulse/` URL. Title and first-text-segment readback must match before either is reported; the
title field's own `maxlength` is read at runtime and an over-long title is refused, never truncated. The
Result carries `metadata.segments` (`markdown`/`image`/`table` counts) and the draft's `savedIndicator`
presence. Live behaviour pinned 2026-12-10: the session page opens on the feed and the flow enters the editor
with a `domcontentloaded` goto (the editor never fires `load`); each cover/inline image goes trigger → native
file chooser → media modal → Next, and counts only once its placed node renders; the title's first auto-save
creates the draft and re-initialises the body editor, so the flow waits for `/article/edit/<id>` before
composing; media after text first opens an empty paragraph, since the modal replaces the caret's block. The
Publish confirm dialog is still unmeasured (probing it publishes). A drifted control is a typed stage refusal
(`article-entry`, `article-cover`, `article-title`, `article-draft`, `article-body`, `article-publish`). Scheduling, tags/SEO fields, newsletter attach and
editing an existing article are out of scope.

### Leftover CMS browser plugins (`juejin-pub`, `infoq-pub`, `substack-pub`, `xhs-pub`)

Each is `kind: publish`, `PublishTransport.kind: 'browser'`. Offline tests use `FakeBrowserTransport`. Profile dir `~/.config/kk/browser-profiles/<channel>`. A missing or expired session is `Result.ok false` in one line naming the operator login command and the profile dir path — never a stack, cookie, or page HTML (ADR-027 channels; the shared `checkChannelSession` refusal).

`xhs-pub` (0177) opens its browser through `@gobing-ai/ts-browser-automation`: `makeDefaultOpenPage` defaults to `kkBrowserLauncher.launch` (0214, `defaultLauncher`, exported so the binding is provable offline), retaining its injectable launcher function and `OpenPage` seam. It closes the context if page setup fails; otherwise the publish flow owns closure. The profile helpers inject the upstream `BrowserLauncher` object (`{ launch({ profileDir, headless }) }`), and the publish path always passes `headless: false`. In a source checkout, `src/profile-check.ts` provides the operator CLI: `bun plugins/publishings/xhs-pub/src/profile-check.ts login|check|open [--profile <dir>] [--url <url>] [--timeout <ms>]` — `login` opens the headed creator console for a one-time sign-in, default `check` reads `bot.json` offline (exit 0 verified / 1 refused), and `check --headed` performs the explicit headed readiness probe. Profile dir precedence: `--profile` > `XHS_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir('xhs')`.

`xhs-pub` (image cards) defaults to `driver: 'script'` — ordered card images are uploaded with Playwright `setInputFiles` (`Upload ordered card images` in `docs/design/xhs-image-cards.md`); the `agent` driver fails fast (`unsupported driver … requires the script driver`). The flow follows the live console as measured 2026-09-25 (task 0174): the in-viewport 图文 tab is force-clicked first and doubles as the login gate; the image input is a hidden `input[type="file"][accept*=".jpg"]` found by attachment (not visibility); previews are counted as `img.preivew-image`; the body is TipTap ProseMirror and is typed rather than value-set; and the submit bar's `暂存离开`/`发布` controls live in the **closed** shadow root of `<XHS-PUBLISH-BTN>`, so they are resolved through CDP box models and clicked at the measured centre (a driver without CDP fails loud). Draft completion is confirmed only from a delta against the pre-entry baseline (the console's draft counter moved, or a `保存于<timestamp>` entry appeared that was not already there) — XHS autosaves uploads, so a merely readable counter is not evidence; an unobserved outcome is reported as a failure, never as success.

`xhs-pub` (2026-10-05, ADR-029 / feature E92) declares four operations instead of one image-text path: `image-text` (≤18 images), `video` (one video file), `long-article` (no upload — authored **in place from the markdown**, then `一键排版` → `匹配目标格式`; `导入链接` is excluded by decision because it is fed from a 公众号 source), and `podcast` (audio + cover through the modal; its RSS path is excluded). An undeclared `operation` fails by name before any browser or profile work. Mode entry switches the console's `.creator-tab`; the tab set mounts late and every tab renders an `aria-hidden` clone plus an off-screen clone (`x=-9726`), so only the on-screen instance may be clicked. The action bar's `暂存离开` lives in a **closed shadow root** in 图文 (light DOM in 写长文) and is resolved through the shared `findShadowControl` (`@gobing-ai/publish-harness/browser`) — the plugin no longer carries a private CDP walk. The draft signal is the `保存成功` toast plus the `草稿箱` counter, read through `readScopedSignal`; the URL does not change. Live evidence, selectors and drift: `docs/design/xhs-ui-discovery.md`.

`xhs-pub` (2026-10-09, ADR-025 amendment / task 0236) — **one visit may compose several notes.** A `Content` whose `metadata.followUps` holds further `Content` objects makes one headed visit run the primary operation and then each follow-up in the same browser session, after the single `allow('publish')` check; `record('publish')` still happens once per visit. Each operation is entered from the creator landing (its own `goto` + login gate + pre-entry draft baseline), gets its **own Result entry** (the primary is the visit's Result, its follow-ups are `metadata.followUps[]`), and keeps its own draft/publish rail: a draft claims a save only from a console signal, and the final `发布` control is clicked only on `publishStatus: 'public'`. Follow-ups are planned before the browser opens like the primary, but an unplannable follow-up (undeclared operation, missing artifact) or a failed one never fails the visit — it is that entry's `ok:false`. Every entry carries `metadata.operation` (the operation it was planned under, else its `followUps[<i>]` slot; a step's own metadata wins), so a failed or refused note is identifiable. The 发播客 modal was re-measured on 2026-11-06 (0236 R3): `去发布` advances to the full editor for either publish status, and the shared action bar offers `暂存离开` for draft and `发布` for public.

**ADR-025 (2026-11-13 amendment, task 0370):** publish opens exactly one headed visit. Its first step is a readiness gate bounded by `PREFLIGHT_TIMEOUT_MS` (90 s); refusal carries `itcDelivery.effect: 'none'` and names `kk bot login xhs`. The publish budget is consumed at that launch, including a dead-session visit. `profile-check.ts check` is offline by default: absent profile or expired/unreadable `bot.json` refuses, otherwise `verified` reports `offline:` with the recorded expiry or `expiry unknown`; it draws no automation budget. `check --headed` performs one headed probe and consumes the check budget. `login` and `open` use the shared `runProfileCli`, stay operator-interactive and uncapped, and bot-mode login reports cookie-derived `expiresAt`. Outcome capture observes context responses and page console events plus read-only DOM risk-text deltas, without replacing page globals. Both console visit kinds retain the **2 h** cap in `automation-guard.ts` (`~/.config/kk/xhs-automation.json`, override `KK_XHS_AUTOMATION_STATE`), and corrupt guard state fails closed. XHS remains off in publish presets; this change does not authorize a live visit or re-enablement.

`infoq-pub` (0185, ADR-027/E91) is the first of the four target channels built on the shared library: `InfoqBrowserTransport` is `kind: 'browser'`, `driver: 'script'` by default, and the `agent` driver fails fast (`unsupported driver 'agent' for infoq`). InfoQ's WAF 451s every headless load (measured 0191), so the `checkChannelSession` preflight runs **headed only** (`headedOnly: true`, 60 s budget) — an absent profile or an expired session returns `ok: false` naming `bun plugins/publishings/infoq-pub/src/profile-check.ts login` plus the profile dir path, and never a cookie, page HTML or stack — then opens `https://xie.infoq.cn/` through upstream `withProfilePage` (headed unless `options.headless === true`), dismisses the optional `知道了` feature notice, clicks `div.write-btn` and requires the URL to land on `/draft/<id>` (the entry creates the server-side draft; the id comes from that URL). It fills the title and the ProseMirror body through `pasteHtml(page, SELECTORS.body, markdownToHtml(content.body))` (E91-D4) plus one dispatched `input` event so autosave fires; the measured console has no summary field. No save control is clicked: the draft signal (E91-D6) is the autosave `已保存` indicator, read only from notification/save-status containers, within 30 s. `div.submit-btn` (`提交` — InfoQ's submit for editorial review, as the site has no self-publish) is clicked only when `content.metadata.publishStatus === 'public'` (E91-D5), any other value returns `ok: false` before a browser opens, and the live signal is a visible `提交成功`/`审核` toast or a URL that moved off the draft URL; no signal within 30 s returns `ok: false` naming the control and deadline, and a draft run never clicks `提交`. The Result is `{ ok, target: 'infoq', id?, url?, message, metadata: { driver, publishStatus, profileDir } }`, where `public` reports `infoq submitted for InfoQ editorial review`. Selectors (`writeEntry`/`noticeDismiss`/`title`/`body`/`live`) were measured by the 0191 draft dogfood (`docs/design/infoq-ui-discovery.md`). Operator CLI: `bun plugins/publishings/infoq-pub/src/profile-check.ts login|check|open [--profile <dir>] [--url <url>] [--timeout <ms>] [--headed]` (`check` is headed-only via `checkHeadedOnly`) over the shared `runProfileCli` (exit 0 verified / 1 refused / 2 usage). Profile dir precedence: `--profile` or `options.profileDir` > `INFOQ_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir('infoq')`.

`juejin-pub` (0186, ADR-027/E91) is the second of the four target channels built on the shared library: `JuejinBrowserTransport` is `kind: 'browser'`, `driver: 'script'` by default, and the `agent` driver fails fast (`unsupported driver 'agent' for juejin`). Juejin's headless editor readiness is non-deterministic (measured 0192), so the `checkChannelSession` preflight runs **headed only** (`headedOnly: true`, 60 s budget) — an absent profile or an expired session returns `ok: false` naming `bun plugins/publishings/juejin-pub/src/profile-check.ts login` plus the profile dir path, and never a cookie, page HTML or stack — then opens `https://juejin.cn/editor/drafts/new?v=2` through upstream `withProfilePage` (headed unless `options.headless === true`) and fills the title and the bytemd CodeMirror body through `fillCodeMirror(page, SELECTORS.body, content.body)` as **markdown** (no HTML conversion, E91-D4). Juejin autosaves the draft: the flow gives the autosave its 5 s window, presses `Meta+S`/`Control+S` once when the page still showed nothing, and requires the observed signal (E91-D6) — a URL on `/editor/drafts/<id>` or a visible `保存成功` toast — before reporting `ok: true`, `publishStatus: 'draft'`, the observed URL and the URL-carried id; no signal within 30 s returns `ok: false` naming the label and the deadline. The live path runs only for `content.metadata.publishStatus === 'public'` (E91-D5; any other value returns `ok: false` before a browser opens) and needs `content.metadata.category` plus a non-empty `content.metadata.tags`: the popup's `确定并发布` cannot confirm without them, so a live run missing either returns `ok: false` naming the field **before** any browser opens. It then clicks `发布`, picks the `.category-list .item` whose text is exactly the category, types each tag with `Enter`, clicks `确定并发布`, and requires a `/post/`- or `/published/`-shaped URL or a visible `发布成功` toast; a draft run never clicks a live control. The Result is `{ ok, target: 'juejin', id?, url?, message, metadata: { driver, publishStatus, profileDir } }`. Selectors are the wt seed's `title`/`body`/`publish`/`category`/`tagInput`/`confirm` entries; the operator draft dogfood (0192) re-measures `EDITOR_URL`, those selector lists and the draft signal. Operator CLI: `bun plugins/publishings/juejin-pub/src/profile-check.ts login|check|open [--profile <dir>] [--url <url>] [--timeout <ms>] [--headed]` (`check` is headed-only via `checkHeadedOnly`) over the shared `runProfileCli` (exit 0 verified / 1 refused / 2 usage). Profile dir precedence: `--profile` or `options.profileDir` > `JUEJIN_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir('juejin')`.

`substack-pub` (0187, ADR-027/E91) is the third of the four target channels built on the shared library: `SubstackBrowserTransport` is `kind: 'browser'`, `driver: 'script'` by default, and the `agent` driver fails fast (`unsupported driver 'agent' for substack`). The publication is required and publication-scoped (`SUBSTACK_PUBLICATION_URL`, or a per-run `options.publicationUrl`): the editor URL is that URL without its trailing `/` or `/publish`, plus `/publish/post` (the bare route; Substack rewrites it to `/publish/post/<id>` on autosave, the legacy `/publish/post/new` never does — measured 0193), so an unset, blank or non-`https:` publication returns `ok: false` naming the variable **before** any browser opens. The flow runs the same headless `checkChannelSession` preflight with `headedFallback: false` — an absent profile or an expired session returns `ok: false` naming `bun plugins/publishings/substack-pub/src/profile-check.ts login` plus the profile dir path, and never a cookie, page HTML or stack — then opens the publication's editor through upstream `withProfilePage` (headed unless `options.headless === true`) and fills the title, the optional `metadata.subtitle` and the ProseMirror body through `pasteHtml(page, SELECTORS.body, markdownToHtml(content.body))` as **rendered HTML** (E91-D4). Substack autosaves and rewrites the editor URL, so a draft run clicks nothing at all and success comes only from the observed signal (E91-D6): `ok: true`, `publishStatus: 'draft'`, the observed `/publish/post/<id>` URL and its id; no signal within 30 s returns `ok: false` naming the label and the deadline. The live path runs only for `content.metadata.publishStatus === 'public'` (E91-D5; any other value returns `ok: false` before a browser opens): it clicks `Continue`, then `Send to everyone now` — Substack's subscriber email — and requires a `/p/<slug>` or `/publish/posts/published` URL, so a draft run never clicks a live control. The Result is `{ ok, target: 'substack', id?, url?, message, metadata: { driver, publishStatus, profileDir } }`. Selectors are the wt seed's `title`/`subtitle`/`body`/`continue`/`send` lists; the operator draft dogfood (0193) re-measures the editor URL, those selector lists and the draft signal. Operator CLI: `bun plugins/publishings/substack-pub/src/profile-check.ts login|check|open [--publication <url>] [--profile <dir>] [--url <url>] [--timeout <ms>]` over the shared `runProfileCli` (exit 0 verified / 1 refused / 2 usage), taking the publication from `--publication` or `SUBSTACK_PUBLICATION_URL`. Profile dir precedence: `--profile` or `options.profileDir` > `SUBSTACK_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir('substack')`.

`x-pub` `article` (0188, ADR-027/E91) is the fourth target channel built on the shared library: `XArticleBrowserTransport` is `kind: 'browser'`, `driver: 'script'` by default, and the `agent` driver fails fast (`unsupported driver 'agent' for x article`). The flow runs a headless `checkChannelSession` preflight with `headedFallback: false` — an absent profile or an expired session returns `ok: false` naming `bun plugins/publishings/x-pub/src/profile-check.ts login` plus the profile dir path, and never a cookie, token, page HTML or stack — then opens `https://x.com/compose/articles` through upstream `withProfilePage` (headed unless `options.headless === true`), clicks the write control, fills the title (`content.title ?? 'Untitled'`; X mounts `textarea[placeholder="Add a title"]` only after its `[data-testid="twitter-article-title"]` display div is clicked, so the flow clicks it when the textarea is absent — measured 0194) and inserts the Draft.js body as **rendered HTML** (E91-D4) through a clipboard write plus paste keystroke in block-safe chunks: `splitPasteChunks` targets 2,000 UTF-16 code units at complete top-level Markdown blocks, keeps fences/lists/blockquotes and an indivisible oversized block whole, keeps reference-definition segments unsplit, and joins back to the exact source bytes (CRLF and trailing newlines included). The optional cover comes from `options.coverPath ?? content.metadata.coverImage` and must be an absolute path to an existing `.png|.jpg|.jpeg|.webp` file — anything else returns `ok: false` naming the path **before** any browser opens; when given, the hidden file input is filled with `uploadFile` directly (opening the add-photos picker first detaches X's handler — measured 0194), the visible `Apply` in X's "Edit media" crop dialog is clicked, and the cover must render in the composer (a non-avatar `twimg` image) within 30 s or the run returns `ok: false`. X autosaves the composer onto `/compose/articles/edit/<id>` (the write entry may already show an edit URL), so success comes only from the observed signal (E91-D6) **and** the composer readback guard: after every text paste and once more after cover handling, before accepting the draft signal or clicking `Publish`, `assertComposerComplete` renders each paste with the same `markdownToHtml` HTML, parses it in a detached document into ordered visible blocks (entities decoded; short and code text retained; native image/table subtrees excluded), and compares the cumulative normalized block sequence with the Draft.js editor's visible blocks (whitespace runs and nbsp normalized, empty spacer blocks removed, order and repeated blocks preserved; a whitespace-free equality fallback tolerates Draft.js splitting auto-linked bare domains in CJK prose — 2026-12-23 LeaderboardCoup run). A dropped, altered, reordered or stale append — or an absent editor even for empty expected prose — fails the run with the paste/segment position and bounded first-mismatch block/excerpt (e.g. `paste chunk 2/2 did not land in the composer … first mismatch at block 2 expected '短', composer has …`); it never accepts an already-visible edit URL or clicks Publish for an incomplete body. Rich image and native table segments keep their existing Insert → Media / Insert → Table checks between guarded prose segments. Offline reproduction and verification: `cd plugins/publishings/x-pub && bun test tests/article-blocks.test.ts tests/x-pub.test.ts tests/paste-chunks.test.ts tests/post-rail.test.ts tests/article-composer.e2e.test.ts` (the Playwright fixture `tests/article-composer.e2e.test.ts` runs the real transport against a local Draft.js-shaped composer that records the clipboard payload and can drop/reorder pastes) and `bun run lint` from the repository root. The historic 2026-12-15 JEPA truncation remains verified only at the failure-mechanism level: no original JEPA source fixture or authorized draft-only live session was available in this checkout, so its exact article length, segment offset and live replay evidence are unavailable/unverified. The live path runs only for `content.metadata.publishStatus === 'public'` (E91-D5; any other value returns `ok: false` before a browser opens): it clicks `Publish` and requires a URL that left `/edit/` and carries the article id, so a draft run never clicks the publish control. The Result is `{ ok, target: 'x', id?, url?, message, metadata: { operation: 'article', driver, publishStatus, profileDir } }`. Selectors are the `write`/`title`/`body`/`addPhotos`/`fileInput`/`publish` lists (`addPhotos` is kept declared but not clicked), re-measured by the 0194 draft dogfood (the seed's `tweetButton`/`Tweet` candidates are dropped — post-composer, tweet risk). Operator CLI: `bun plugins/publishings/x-pub/src/profile-check.ts login|check|open [--profile <dir>] [--url <url>] [--timeout <ms>] [--headed]` (`check` is headed-only via `checkHeadedOnly`, 0216) over the shared `runProfileCli` (exit 0 verified / 1 refused / 2 usage). Profile dir precedence: `--profile` or `options.profileDir` > `X_PROFILE_DIR` > `KK_BROWSER_PROFILE_DIR` > `resolveBrowserProfileDir('x')`. The `post` operation defaults to `XPostBrowserTransport` over the signed-in profile. `X_POST_TRANSPORT=api` selects `XPostApiTransport` (API v2, OAuth 1.0a). Both post transports refuse explicit draft requests. See [X composer discovery](design/x-article-ui-discovery.md#post-composer-contract-2026-11-16-and-2026-11-20).

### `@gobing-ai/web-search` (`plugins/ingestions/web-search`, kind `ingestion`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `buildFixtureDocs(topic, maxResults)` | function | Canned `Doc[]` from fixture entries; `id` = sha256(`sourceUri`) hex prefix — deterministic per ingestion spec §2.3 |
| `parseInput(raw)` | function | Validates `--in` JSON per the 0054 contract; throws on invalid JSON / missing or blank `topic` / non-positive `maxResults` |
| `searchFirecrawl(input, deps)` | async function | Live Firecrawl `POST /v2/search` → `Doc[]` (task 0057, feature C4); throws fail-loud diagnostics — missing key / transport error / non-200 / malformed body / hits-but-no-usable-markdown. **C5 (ADR-013):** live path scrapes via `/v2/scrape` → `markitdown` → `references/<doc-id>.md` cache → normalized body; per-URL scrape failure warns and keeps the snippet body; existing cache file is reused |
| `scrapeAndCacheDocs(docs, deps, outPath)` | async function | Scrape → `markitdown` → `references/<doc-id>.md` cache → normalized body per Doc (C5, ADR-013); cache hit reuses the file without a new scrape; per-URL failure warns and keeps the snippet body |
| `FetchLike`, `SearchDeps`, `MarkitdownRunner` | type & interface | Injectable live-path dependencies — fetch signature, env, clock, scrape runner, markitdown runner — tests never hit the network or the real binary |
| `computeId(uri)` | function | sha256(`sourceUri`) 16-hex `Doc` id; exported so workflow local-Doc mapping stays consistent (0059) |
| `main()` | function | `--in`/`--out` IO per the ingestion spec §2; exit 0 success / 1 failure |

`--in` JSON (API source, ingestion spec §2.2): `{ "topic": string (required), "maxResults": int (default 8), "fixture": boolean }`. `fixture: true` selects the offline stub; absent/false runs the **live Firecrawl client** (task 0057, feature C4): requires `FIRECRAWL_API_KEY` (§3), zero hits writes `[]` exit 0, any failure exits 1 with no `--out` (fail loud). **C5 (ADR-013):** live mode additionally requires the `markitdown` binary on PATH (missing → exit 1 naming it); writes `references/` under the `--out` directory; `fixture: true` needs neither.

### `@gobing-ai/aihot-ingest` (`plugins/ingestions/aihot-ingest`, kind `ingestion`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `AihotItemSchema`, `AihotSnapshotResponseSchema`, `AihotChangesResponseSchema` | Zod schemas | Official default-field API shapes; changes are `upsert(item) \| remove(id)` records |
| `processIngestionIO(options, depsOverride?)` | function | Fetch selected snapshot/changes, retain `upsert` items, and atomically write `Doc[]` plus optional cursor state |
| `AihotClient`, `createAihotClient(deps?)` | class & function | Client with injectable `fetch` and optional warning sink; invalid individual records warn and skip |
| `mapAihotItemToDoc(item)` | function | Maps an article to `Doc`, retaining source links and Aihot attribution in metadata |
| `main(depsOverride?)` | function | Executor surface `--in <config.json> --out <docs.json>`; direct entry also accepts `--limit`/`--cursor`/`--state-file`; exit 0 success / 1 failure |

`--in` config: `{ "limit"?: integer (1–100, default 10), "cursor"?: non-empty string, "stateFile"?: non-empty path }`.

### `@gobing-ai/episode-plan-gen` (`plugins/generations/episode-plan-gen`, kind `generator`)

Curates the blended news `Doc[]` into the episode plan — the single upstream shared by the article,
the audio script, and the show notes.

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `planEpisode(docs, options)` | function | Full pipeline: `cleanBody` → `planScore` → URL dedup (`normalizeUrl`) → title dedup (`titleSimilarity`, bigram Jaccard ≥ 0.6) → top `maxItems` by score. Losers of either dedup are recorded on the winner's `metadata.mergedFrom` (`{source, title, url}`); English-dominant titles get `metadata.needsTranslation: true`; each survivor carries `metadata.planScore` |
| `cleanBody(text)` | function | Strip `⭐️ x.y/10` ratings, `### [title](url)` heading copies and `**「label」**` research-note section headings, collapse blank-line runs to one, trim |
| `normalizeUrl(url)` | function | Dedup key: strip tracking params (`utm_*`, `ref`, `ref_src`, `fbclid`, `gclid`), sort the remaining query, strip fragment and trailing slash — the query is kept because it carries identity (`watch?v=`, `item?id=`) |
| `titleSimilarity(a, b)` | function | Bigram Jaccard similarity (0–1), CJK-aware |
| `docsToContent(docs, options)` | function | Wrap the plan as markdown `Content` carrying the selected `Doc[]` in `metadata.docs` — the executor's generator contract output; the workflow extracts `metadata.docs` to `21-plan/plan.json` for downstream steps |
| `filterAnnotated(docs, config)` | function | Quality-controller gate (`--mode filter`, 0094): annotated `Doc[]` → `{ kept, rejected }`; survivor = category in the `QC_CATEGORIES` allowlist AND every `metadata.scores` dim ≥ its inclusive `QC_MIN_*` min (score == min passes); each `RejectedDoc` carries every failed check (`category:not-in-allowlist`, `quality:2<3`); missing/invalid annotations exit 1 naming the doc id; rejection audit at `<out>.rejected.json` as `{ rejected, config, total }`; zero survivors is a valid exit-0 (`metadata.docs: []`) |
| `main()` | function | Executor `--in`/`--out` `--mode plan\|filter`; mode precedence flag > `EPISODE_PLAN_MODE` env > `plan` (unknown value → exit 1 naming both sources); env `EPISODE_PLAN_MAX_ITEMS` (default 20), `EPISODE_PLAN_DATE`, `QC_*` (filter mode); exit 0 success / 1 failure |

Daily workflow wiring: `plan_max_items` (default `"20"`) caps selection; `plan-translate` (agent.run, gated by `plan_translate_enabled`) translates `needsTranslation` items in place before the article step consumes the plan. `DAILYNEWS_MAX_ITEMS` is no longer set by the workflow — the plan is the single limiter. `--mode filter` (0094) is wired into the workflow since 0097: the `quality-control-content` state runs it as `EPISODE_PLAN_MODE=filter` (`kk executor run` forwards only `--in`/`--out`, so the mode rides the env channel) with the `done-no-content` terminal + `qc_*` vars + rejection audit at `21-plan/candidates.rejected.json`. Task 0189 R2: after the filter, the stage also applies the topic-boundary admission pass (data-driven rules from `plugins/kk/scripts/topic-boundary.json`, plus a published-after-run-date date-conflict check) to the candidates, recording each exclusion with id/rule/matched keyword at `${run_date}_04_quality-control-content_exclusions.json` and rewriting the candidates in place; zero kept docs leaves the empty candidates for the `done-no-content` edge. That pass runs **last**, after title dedup, so its exclusions are inside the floor-gate estimate (2026-10-22). The spec holds one rule since 2026-10-22 — `prc-leadership` (现任及历任国家最高领导人, zh names/titles plus pinyin) — because the five 0189 rules excluded whole classes of AI-industry news: every exclusion the store ever recorded was a `lawsuit` hit, including Character.AI's acquisition and Meta's torrent training-data case (operator ruling, spec `version: 2`).

**Voice engine registry (B9, 0584).** `plugins/kk/scripts/voice-engines.json` is the one source of voice engine facts: names, aliases, plugins, optional profile files and batch wiring (`env`, `manifest`, `label`), and the measured speech rates (`floorRate` plus each engine's `rates.fit` and `rates.ceiling`, each with its evidence). `plugins/kk/scripts/voice-engines.ts` exports `loadVoiceEngines(file)` (validates a non-empty engines array, required name/plugin/rates, positive finite rates, and unique names and aliases across the file; throws an `Error` carrying the path and the problem), `findVoiceEngine(registry, nameOrAlias)` and `voiceEngineNames(registry)`. The path is always an argument: stages use `SCRIPTS_DIR` (missing/malformed exits 1 before synthesis), the CLI `--engine` reads `dirname(resolveStagesScript())` (names and aliases accepted, canonical name passed to the stage, unknown engine exit 2), Board action/capture and `kk board capture` use `resolvePackageRoot()` + `plugins/kk/scripts` (action refused with the message; launch skips that setting), Media Desk presets use the `packageRoot` they already receive. The Board manifest's `vdriver` setting rule is `{ kind: 'voice-engine' }`; `resolveArgv` and `parseSetting` take the optional engine list and refuse the value when it is absent.

### `@gobing-ai/dailynews-gen` (`plugins/generations/dailynews-gen`, kind `generator`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `VoiceScriptSchema` | Zod schema | `{ title, language: "zh" \| "en", default_profile?, segments: [{ text, gap_ms?, instruct? }] }` |
| `processGeneratorIO(in, out, options?)` | function | Transform news `Doc[]` into validated VoiceScript YAML carried by markdown `Content` |
| `buildNewsVoiceScript(docs, options?)` | function | Construct VoiceScript with intro, story segments with `gap_ms`, and outro |
| `main()` | function | Executor `--in`/`--out`; options come from `DAILYNEWS_LANGUAGE`, `DAILYNEWS_TITLE`, `DAILYNEWS_DATE` (task 0189: `YYYYMMDD`/`YYYY-MM-DD` broadcast date for the greeting — a backfilled run must not greet the render date; garbled values warn and fall back to now), `VOICEBOX_DEFAULT_PROFILE`; direct flags override env; exit 0 success / 1 failure |

### `@gobing-ai/voice-gen` (`plugins/generations/voice-gen`, kind `generator`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `processGeneratorIO(in, out, client?, transcodeMp3?, generator?)` | function | Read Doc[], generate Voicebox audio Content, write out JSON + sibling WAV; optional ffmpeg MP3 when `VOICE_GEN_MP3` is set (D5/D13); `generator` (default `kk:voice-gen`) is stamped into `metadata.generator` so a sibling plugin can reuse the pipeline under its own tag (ADR-023) |
| `isMp3Requested(env?)` | function | Parse `VOICE_GEN_MP3` truthy values |
| `transcodeWavToMp3(wav, mp3)` | function | ffmpeg WAV → MP3 (`libmp3lame` `-qscale:a 2`) |
| `parseDocToVoiceScript(doc, envDefaultProfile?)` | function | Parse plain text or VoiceScript structure from Doc |
| `mergeVoiceScripts(scripts, docs, envDefaultProfile?)` | function | Merge multiple scripts into combined VoiceScript |
| `validateVoiceScript(script)` | function | Validate VoiceScript text/instruct caps, engine/language enums, and structure |
| `concatWavs(wavs, gapsMs?)` | function | Concat RIFF WAV buffers with optional gap silence |
| `createVoiceboxClient(opts?)` | function | Client factory for local Voicebox REST API |
| `main()` | function | CLI `--in`/`--out` entry point; exit 0 success / 1 failure |

`VoiceProvider.transcribe` is optional (`transcribe?`); both call sites guard with
`typeof client.transcribe === 'function'` (ADR-023). `package.json` declares
`"exports": { ".": "./src/index.ts" }` so a sibling plugin can import the pipeline as a workspace
dependency.

### `omni-voice-gen` (`plugins/generations/omni-voice-gen`, kind `generator`)

Python (make + uv) plugin; not a Bun workspace package — `plugin.json` is the only manifest and the
executable `bin/omni-voice-gen` shebang wrapper is the whole spawn seam (§1.7). Public surface is the
`omni_voice_gen` package under `src/`:

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `__main__.main(argv?)` | function | CLI `--in`/`--out` entry; exit 0 success / 1 failure with `omni-voice-gen failed: <msg>` on stderr (any `pipeline.run` exception); lazy `pipeline` import |
| `pipeline.run(in_path, out_path, backend?, transcoder?)` | function | voice-gen `processGeneratorIO` port: delete-then-render (stale `--out`/`.wav`/`.mp3` removed at start and on failure); empty `Doc[]` → notice Content with no model load; D4 profile order, ≤2 verify retries (fidelity < 0.15 / loudness dip; seed pins attempt 0 only), `VOICE_GEN_MAX_RUN_MS` between segments, `VOICE_GEN_FAIL_ON_QC`, `VOICE_GEN_MP3`; single validated `--out` write (`metadata.generator: "kk:omni-voice-gen"`, D8.2 duration basis) |
| `contract.Doc` / `contract.Content` | pydantic models | Mirror `@gobing-ai/kk-core` Doc/Content (unknown fields stripped, zod parity) |
| `contract.parse_doc_list(raw)` | function | Parse `Doc[]` JSON; raises `ValueError` with the reason on any violation |
| `contract.content_to_json(content)` | function | 2-space-indent JSON, nulls dropped (voice-gen `JSON.stringify` parity) |
| `contract.NOTICE_CONTENT` | constant | Empty-input notice `Content` (`format: "markdown"`, title `Notice`) |

Quality gate: `make coverage` (pytest + per-file line/function >= 90% via `scripts/coverage_gate.py`);
`make lint` (ruff). All pipeline modules shipped (tasks 0121–0125). The `kk-daily-ai-voice` workflow
selects the generator via the `vdriver` var (default `gemini` (gemini-tts, 2026-09-29 operator override); swap to omni-voice-gen with
`--vars '{"vdriver":"ominivoice"}'`, or opt into the standalone VoxCPM driver with
`--vars '{"vdriver":"voxcpm"}'` — its spoken rate measured 5.19 字/秒 on the 2026-10-15
production episode); see `docs/design/omni-voice-gen.md`, `docs/design/voxcpm-daily-voice-driver.md`.

### `@gobing-ai/gemini-tts` (`plugins/generations/gemini-tts`, kind `generator`)

Hosted backend adapter over voice-gen's pipeline (ADR-023): the only backend-specific code is the
`VoiceProvider` implementation; VoiceScript parsing, verify-retry, speed, concat, QC, and MP3 stay
voice-gen's. Depends on `@gobing-ai/voice-gen` (`workspace:*`); `scripts/bundle-plugins.ts` inlines
that import into the shipped `dist/index.js`.

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `main(argv?)` | function | CLI `--in`/`--out` entry; calls `processGeneratorIO(in, out, geminiClient, undefined, 'kk:gemini-tts')`; missing args exit 1 |
| `createGeminiVoiceClient(opts?)` | function | `VoiceProvider` over `POST {GOOGLE_BASE_URL}/v1beta/interactions` (`x-goog-api-key`); `health()` asserts the key + model allowlist with no network; `resolveProfile` passes `voice_…`/`voicekey_…` through and maps names via `GEMINI_TTS_PROFILES`/`profiles.json`; `generate` sends `speech_config` voice + `speech_metadata` style and buffers the decoded 24 kHz mono s16 WAV; `waitUntilDone` completes immediately; `downloadAudio` returns and evicts; `transcribe` omitted when `GEMINI_TTS_ASR=off` |
| `GEMINI_TTS_MODELS` / `GEMINI_TTS_DEFAULT_MODEL` / `GEMINI_ASR_DEFAULT_MODEL` | constants | `['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']`; defaults `gemini-3.8-flash-tts` / `gemini-3.8-flash` |

Operator helper `src/voice-create.ts` (run directly with `bun`, not a `kk` subcommand):

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `main(argv?, deps?)` | function | `--source --consent --name` plus optional `--store` (`true`\|`false`, default `true`) and `--model` (default `GEMINI_TTS_MODEL`, else `gemini-3.8-flash-tts`); prints the created `voice_…` id on stdout, exit 1 on any validation/API failure without echoing the key |
| `validateVoiceWav(bytes, role)` | function | Throws unless RIFF PCM 24 kHz mono 16-bit; `source` must also be 10–30 s. The message names the actual rate/channels/bits/duration |
| `createReplicatedVoice(opts)` | function | `POST {GOOGLE_BASE_URL}/v1beta/voices` `{store, voice:{model, type:'replicated', display_name, replicated:{source_audio, consent_audio}}}` with base64 WAV; returns `{ id }` |

Runbook (consent clip, renewal, profile-map wiring): `plugins/generations/gemini-tts/README.md`,
`docs/design/gemini-tts.md` §4.

### `@gobing-ai/voxcpm-tts` (`plugins/generations/voxcpm-tts`, kind `generator`)

Standalone VoxCPM generator (ADR-036): the only backend-specific code is the `VoiceProvider`
adapter — VoiceScript parsing, gaps, speed, concat, QC, and MP3 stay voice-gen's. Depends on
`@gobing-ai/voice-gen` (`workspace:*`) and ships an independent uv project (`pyproject.toml` +
`uv.lock`, `voxcpm==2.0.3` on Python 3.12) plus a private NDJSON worker `python/worker.py` the
adapter spawns as `uv run --project <plugin-root> --locked --no-dev python python/worker.py`.
`scripts/bundle-plugins.ts` inlines the TypeScript import into `dist/index.js`; the worker,
project files and `profiles.json` ship as copied assets. `vendors/` is never a runtime path.

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `main(argv?, options?)` | function | CLI `--in`/`--out` entry; creates the adapter, calls `processGeneratorIO(in, out, client, undefined, 'kk:voxcpm-tts')`, closes it (worker/signals/scratch) in `finally`; missing args exit 1 |
| `createVoxCpmClient(opts?)` | function | Invocation-scoped adapter `{ client, scratchDir, close() }`: lazy `uv` worker spawn (argv array, no shell), bounded integer-id NDJSON health/render (1 MiB frames, 64 KiB stderr), one in-flight render, terminal on malformed framing/timeout/exit, process-group teardown; `health` loads at most one model |
| `parseVoxCpmRegistry(raw, dir)` | function | Validate the frozen `profiles` registry (unique ids/names, per-mode required fields, relative assets, vendor exclusion) |
| `resolveVoxCpmWorkerCommand(pluginRoot)` | function | `uv run --project … --locked --no-dev python python/worker.py` |
| `assertNoVendorPath(path, label)` | function | Canonical vendor exclusion for every configured path (including symlinks) |
| `VOXCPM_TTS_GENERATOR` / `VOXCPM_DEFAULT_MODEL` / `VOXCPM_DEVICE(S)` | constants | `kk:voxcpm-tts`; `openbmb/VoxCPM2`; `auto`/`cpu`/`cuda`/`mps` |

Runbook (`VOXCPM_MODEL`/`VOXCPM_DEVICE`/`VOXCPM_PROFILES_PATH`, profile modes, control policy):
`plugins/generations/voxcpm-tts/README.md`; frozen spec `docs/design/voxcpm-daily-voice-driver.md`.

### `@gobing-ai/podcast-pub` (`plugins/publishings/podcast-pub`, kind `publish`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `PodcastPubTransport` | class | `file-cli` transport: Bearer REST client + two-phase presigned upload (audio, then optional local episode cover); requires `MICROFEED_BASE_URL`, `MICROFEED_API_KEY`; `publish` accepts additive assembly options `{audioFile, coverPath, durationSec}` and D9 SEO (`_microfeed.seo`, pattern slug on create, iTunes numbers). `options.operation`: `publish`, `show-notes`, `list`, `get`, `update`, `delete`, `validate`, `backfill-seo`, `patch-article-link` (`itemId`, plus `postPath` or `articleUrl` — reads live HTML via `getItem`, inserts/replaces the `完整图文版` link idempotently via `upsertArticleLinkHtml`, and writes `{ content_html }` via `updateItem`), `patch-cards` (`itemId`, plus `cards` or `cardsPath` — uploads the card PNGs to R2 and appends the `<!--kk:cards-->` region to `content_html` via `updateItem`, idempotent), `reconcile-artwork` (`itemId` plus bound `guid`/`url`/`edition`/`parentRunId`/`revision`/exclusive `claim`, approved `cover`/`social`/`cards` with sha256 and an `uploaded` hash memo — uploads every missing approved asset before one partial `updateItem` of only owned keys: `image`, `_microfeed.seo.social_image`, and one merged `kk-cards` region; fresh read before PUT, readback after uncertain response, conflict on identity/revision/concurrency mismatch, never creates or fans out; result metadata carries `status`, `changed`, `write`, `readback`, `uploads` and `expectedHostedAssets` for 0581); `verifyPublicArtwork: true` (with optional `approvedOrigins`) runs 0581 public verification on both the `publish` and `reconcile-artwork` paths and adds the structured `verification` observation to result metadata |
| `mapContentToEpisode(content)` | function | Maps Content to episode fields: `title`, `contentHtml` (sanitized HTML — markdown showNotes/body rendered via the closed-dialect renderer in `show-notes.ts`; `format: 'html'` bodies pass through), `status`, `audio` (`metadata.audioUrl` or `metadata.audioPath`/`audioFile`), `durationSeconds`, `imagePath` (non-http `coverImage`), `imageUrl` (http cover); throws `unsupported audio MIME type "<type>" for Apple Podcasts: expected one of <list>` when the resolved audio MIME (after any `metadata.mimeType` override) is outside the Apple allowlist `audio/mpeg`, `audio/x-m4a`, `audio/mp4`, `video/mp4`, `video/quicktime`, `video/x-m4v` — refused before any network call (0170) |
| `resolveAudioMimeType(ref, mimeType?)` | function | Extension → audio MIME mapping with override |
| `getPublishTransport()` | function | Returns `FakeFileCliTransport` when `KNOWLEDGE_KIT_PUBLISH_TRANSPORT=fake`, else `PodcastPubTransport` |
| `processPublishIO(inputPath, outputPath, transport?)` | function | `--in`/`--out` IO per the publish spec §1; supports `options.operation` (`publish`, `show-notes`, `list`, `get`, `update`, `delete`, `validate`, `backfill-seo`, `patch-article-link`, `patch-cards`, `reconcile-artwork`); a bare Doc[] `--in` selects `show-notes` and writes the markdown file to `--out` (render options via `PODCAST_PUB_TITLE` / `PODCAST_PUB_RUN_DATE` / `PODCAST_PUB_ARTICLE_BASE_URL` / `PODCAST_PUB_BRIEF_MODE` / `PODCAST_PUB_ARTICLE_POST_PATH`, plus the D9 `PODCAST_PUB_*` keys in `docs/design/podcast-pub.md` D9) |
| `renderShowNotesMarkdown(docs, opts)` | function | Renders plan Doc[] → show-notes markdown (L1 R6 port of the workflow's inline renderer): `# title`, a D9 summary paragraph (R3 text without the show prefix, then the Surfing cross-link), per-item `## N.` sections capped at two 。！？ sentences, `[来源：…]` links, full-article footer (default base `https://surfing.salty.vip`); with `articlePostPath` (0118) the footer is `<base>/<locale>/posts/<postSlug>` derived O(1) from the published path, else the legacy fallback `<base>/zh/posts/<runDate>-<slug>` and a stderr warning; `briefMode: true` + a postPath renders the timeline layout with `<style>` after the list; golden-fixture byte-pinned in the plugin tests |
| `main()` | function | CLI `--in`/`--out` entry point; exit 0 success / 1 failure |

### `@gobing-ai/knowledge-kit` (`apps/cli`)

| Export | Kind | Notes |
| -------- | ------ | ------- |
| `createProgram()` | function | Side-effect-free Commander factory |
| `runInvoke(opts)` | function | Invoke execution & contract validation engine |
| `bin: kk` (alias `knowledge-kit`) | binary | `dist/index.js` — Bun-target bundle staged by `prepack` (ADR-010) |
| published `dependencies` | manifest | `scripts/publish.ts` rewrites `catalog:` to the root catalog range and strips private `workspace:*` (kk-core) so `bun add -g @gobing-ai/knowledge-kit` can resolve; repo manifests keep `catalog:` (ADR-014) |

## 5. Spur project config (harness)

File: `.spur/config.yaml`

| Key | Value |
| ----- | -------- |
| `name` | `knowledge-kit` |
| `bootstrap.database.driver` | `bun-sqlite` |
| `bootstrap.database.url` | `.spur/spur.db` |
| `externalJobs.resources.colab-gpu` | `1` — the Spur admission lease the two video render actions declare; a second managed render waits instead of over-subscribing the GPU (§1.16) |

## 6. Design specifications

| Specification | Path | Description |
| --------------- | ------ | ------------- |
| Ingestion Plugin Specification | `docs/design/ingestion-plugin-specification.md` | Generic plugin authoring contract + Ingestion Plugin specification |
| Generator Plugin Specification | `docs/design/generator-plugin-specification.md` | Generator-kind authoring contract: Doc[]→Content mapping, owned STORM engine (D4), failure semantics |
| Publish Plugin Specification | `docs/design/publish-plugin-specification.md` | Publish-kind authoring contract: transport abstraction, Content→frontmatter mapping, Result conventions, generic §1 citation |
| Fan-In / Fan-Out Specification | `docs/design/fan-in-and-fan-out-specification.md` | `kk executor fan-in` / `kk executor fan-out` CLI surface, merge + dedupe semantics, concurrent non-serial dispatch, `--target-timeout` tree kill, aggregate partial-success `Result`, exit codes, `--retry-from` (task 0033; concurrency enforced 0248) |
| kk product CLI surface | `docs/design/kk-cli-surface.md` | Operator binary `kk`, two-noun tree `executor` + `plugin` (A21 / ADR-011 **shipped** 2026-08-12); A2 bin/help/register tree **shipped** 2026-08-12 |
| Web automation on the engine | `docs/design/web-automation-engine.md` | `web-automation` skill (discover/enhance/automate; cached-login profiles, stealth launch) + the proposed `@gobing-ai/ts-dual-workflow-engine` transition-flow with `auth` var, preflight/session-probe guards, HITL fresh-login node, startable `drive` re-entry, and confidence-gated verdicts (`confidence: HIGH\|MEDIUM\|LOW` required; missing/out-of-enum blocks — skill shipped 20261006; workflow = planned feature task) |
| STORM evidence cache | `docs/design/storm-evidence-cache.md` | `references/` cache in the 0056 layout, Firecrawl `/v2/scrape` → `markitdown` → body, digest-don't-index report contract (C5 / ADR-013 **shipped** 2026-08-16) |
| ITC generating skill | `docs/design/itc-generating.md` | Fat agent skill `itc-generating` + four distilled references, generic craft & platform playbooks (F3 **shipped** 2026-08-19) |
| Voice generator | `docs/design/voice-gen.md` | Voice generator plugin over local Voicebox REST API (D5 **shipped** 2026-08-19) |
| Solo-podcast workflow | `docs/design/kk-solo-podcast.md` | Product state-machine over voice-gen: HITL outline + VoiceScript + WAV (F5 **shipped** 2026-08-20) |
| Aihot news ingestion | `docs/design/aihot-ingest.md` | Ingestion plugin fetching curated AI news items from aihot.virxact.com into Doc[] (F6 **shipped** 2026-08-21) |
| Daily news generator | `docs/design/dailynews-gen.md` | Generator plugin compiling news Doc[] into broadcast VoiceScript Content (F6 **shipped** 2026-08-21) |
| Daily AI voice workflow | `docs/design/kk-daily-ai-voice.md` | **Retired 2026-12-02** (historical; successor `kk news generate`/`publish`). Product state-machine: one collect state (fan-in --source: aihot-ingest + last30days-ingest + horizon-ingest) -> core-facts-gen -> plan (episode-plan-gen + plan-translate) -> content QC (episode-plan-gen filter via EPISODE_PLAN_MODE; empty kept set -> done-no-content) -> article + cover + dailynews-gen script + the `${vars.vdriver}` voice driver (`gemini` -> gemini-tts default (2026-09-29), `voicebox` -> voice-gen, `ominivoice` -> omni-voice-gen, `voxcpm` -> voxcpm-tts (opt-in, ADR-036); unknown alias fails loud) -> publish (podcast-pub show notes + surfdash-pub/podcast-pub fan-out; failed targets -> publish-partial); daily audio defaults to MP3 with ID3 tags (0171), and `intro-music` joins from the raw render to a distinct `.intro.wav` output (0176) (F61 destination; restructured 2026-09-06 by 0097); the `xhs-write`/`xhs-publish` pair appends a Xiaohongshu card draft (lead-item card plan agent.run -> pinned `xhs-card` x `xhs-knowledge` presets -> `kk stage daily-xhs-render` -> `kk stage daily-publish-xhs`, draft unless `xhs_live`) as an independent, non-blocking target that never enters `publish_status` (E8); the `wechat-publish` state appends a WeChat MP draft (article → `kk stage daily-publish-wechat` → `wechatmp-pub` console browser transport, draft unless `wechat_live`) on the same independent, non-blocking terms (2026-09-29); a publishing run (`publish_enabled`) passes the `safety-review` → `safety-judge` verdict gate between `script` and `review`/`wrap-docs` (0189 R10: `kk stage daily-safety-prep <work_dir> <run_date> <platforms>` + `kk:content-safety` agent.run + `kk:content-judge` compliance agent.run + `kk stage daily-safety-gate <work_dir> <run_date> <safety_max_revise>` → `safety_status` pass\|escalate\|exclude\|revise\|block; the safety `review`/`judge` agent actions tolerate a failed run (`onError: continue`, 0270) so a missing/malformed report still reaches the fail-closed gate, `revise` stays failure-tolerant, and the deterministic prep/gate shells keep default-fail so the nested machine aborts loudly (0270); the safety verdict must carry a `HIGH\|MEDIUM\|LOW` confidence level — missing or out-of-enum values block (20261003); 20261005 the gate adjusts instead of halting: `revise` loops the drafts through `safety-revise` (`kk:content-safety` detect+revise agent.run + `kk stage daily-safety-revise`, budget `safety_max_revise`, default 2) back into `safety-review`, `exclude` drops the admission-blocked platforms from the run and publishes the rest (the stamp's `excludedPlatforms`, honoured by the per-target stages), escalate always pauses at `review` (20261007 operator decision: on the disposition contract only a finding marked `disposition:"escalate"` escalates — a report with no `disposition` field anywhere keeps the legacy any-RISK/escalate pause, fail-closed; gap/note/fix-class RISK on a clean pass lands in `exclude` at recorded risk with empty `excludedPlatforms`; a disposition-contract report must carry report-level `HIGH\|MEDIUM\|LOW` confidence — missing or out-of-enum blocks (20261007 amendment, ADR-033 R5)), and `daily-publish-prep` refuses drafts without a matching pass\|escalate\|exclude digest stamp — only draft-integrity findings (a PII finding on a blocked platform, or a must-pass `fail` outside the admission criteria), an out-of-contract verdict, or edited-after-review drafts reach `failed`); on a `block` the drafts are quarantined to `24-script/.quarantine-<run_date>-judge-block/` instead of being deleted, and the run continues to its normal terminal, so a rejected draft stays on disk for inspection rather than being re-judged in place (20261005); `kk stage daily-publish-completeness <work_dir> <run_date>` (called in `run-report`'s onEnter, terminal join point) records the independent channels' state (en/ja locales, XHS, WeChat, surfdash CMS re-sync) in `31-publish/<run_date>_17_publish_completeness.json` and warns on any gap — those channels never enter `publish_status`, so a hand-driven tail that skips them is otherwise invisible (20261003; 0220 moved out of classify into terminal stage)|
| kk-collect workflow | `docs/design/kk-collect-and-daily-voice2.md` §3, §5 | Product state-machine for standalone 6-hourly collection (task 0208, G31): `lock` (`kk ledger sync` + `kk stage collect-prepare` workspace composition + `kk lock acquire`, a held claim routes `skipped`) → `collect` (`kk executor fan-in --source` aihot/last30days/horizon with the 45 m horizon leash + `kk stage daily-collect-facts`) → `store` (`kk store ingest`) → `label` (`kk store label --run … --new-ids …`, task 0209 — heuristic-first decision labels) → `release` (`kk lock release`; the run's ledger section is written by the next tick's `kk ledger sync`, since an in-run `append` always refuses a `running` trace); `collect`/`store`/`label` failures route to `release-failed` (a state-machine aborts on a failed action without transitioning, so those actions continue-on-error behind a positive-artifact guard) so the lock is never left behind. The `label` guard reads the pass verdict through the confidence-aware `jq` filter (task 0213, G31 R14): only `verdict: PASS` with a `HIGH|MEDIUM|LOW` confidence reaches `release`, and a missing or out-of-enum level is refused by name and routed to `release-failed` — fail-closed without deadlocking. Collection only: it never generates, renders audio or publishes, and the store is the sole state it shares with the daily workflow. `plugins/kk/schedules/` + `kk schedule render` provide the operator-installed 6 h launchd/cron trigger **shipped (task 0208)** |
| kk-collect + daily voice2 | `docs/design/kk-collect-and-daily-voice2.md` (voice2 half retired 2026-12-02) | `@gobing-ai/kk-store` (ts-db SQLite, `store.db_path`, boundary rules), `kk store migrate\|lock\|ingest\|backfill-facts\|label\|extract\|stats\|select\|mark-published\|release`, `kk ledger append\|sync\|cutover-check`, `kk schedule render`, kk decision catalog + extraction profiles, 6h `kk-collect` state-machine, `kk-daily-ai-voice2` DAG (ADR-030/031, features G31 / G11 / G71 — **shipped**; G11 by tasks 0211–0212, first green dogfood run `4a9b22f0` 2026-10-08; 0237 turns the episode speech into an opening + one section per item + closing, cached per section under `30-audio/sections/<date>/` and joined by ffmpeg before the intro sting, with a pre-spend character-rate estimate calibrated to the measured driver rates; 0238 gives the two hard-fail `agent.run` producers `onError: continue` plus a `-retry` sibling on a second executor var (voice2 only — its owning doc carries the var; voice3 resolves retries by role since 0360) and makes every `21-plan/<date>_03_plan_plan.json` reader depend on both; the episode window is the var pair `episode_min_minutes`–`episode_max_minutes`, default 15–25 since 2026-10-09, and it drives **both** the estimate and the measured `daily-episode-duration` gate; since 2026-10-15 (ADR-036 amendment, reaffirmed 2026-10-20) voice2 defaults to `vdriver: "voxcpm"` and runs a three-tier voice chain — `generate` (the var), `generate-fallback` (gemini), `generate-fallback2` (omni); the 2026-10-20 measurement (`40 ms` cepstrum peak / `−16…−22 dB` pause floor vs gemini's `20–25 ms` / `−34…−37 dB`, via `kk stage audio-quality`) is recorded and monitored rather than acted on, with gemini one var away — where each fallback is gated on the pool count plus the absence of a valid upstream render, and `intro` waits on all three; since 2026-10-20 the DAG's `prepare` node starts with `kk stage daily-preflight <workflow.yaml>…`, which checks the workflow files this checkout ships against the dispatch switch of the stage runner the installed `kk` actually loads, and refuses at minute 0 naming any stage it lacks — the scheduler runs checkout YAML against the installed package, so a commit that adds a stage used to fail only where that stage was first reached (2026-10-20: `unknown stage: daily-safety-verdict` 29 minutes in at `safety`, nothing published)) |
| Daily voice script plan | `docs/design/daily-voice-script-plan.md` | `script-write` agent.run -> per-item script plan (intro/outro/lead/insight) under a checked-in style contract; dailynews-gen validates + builds from it, template fallback stamped `scriptSource` in the run report (F613 **shipped** 2026-09-25 by 0161+0162: `kk stage daily-script-style` snapshot, `script_write_enabled`+zh guarded `script-write` state with `onError: continue`, `NEWS_REPORT_SCRIPT_FILE` -> `脚本来源` line). ADR-045 / 0345: editorial selection and style contract live in `kk:news-editorial` skill (`plugins/kk/skills/news-editorial/`); `daily-script-style` snapshots it to `20-editorial/news-editorial/`; `curate` replaces plan-translate with deterministic `daily-curate-check <work_dir> <run_date> [--final]` gating; master script plan carries optional `cover`, `cards`, `items[].card`, `social` fields validated with style caps/banned phrases; `daily-script-check <work_dir> <run_date> <plugins_path> [min_minutes]` validates and conditions `script-write-fix` (with `min_minutes`, a rendered trial below the floor writes a `floor:duration` error so the fix rung can lengthen before render); `daily-editorial-render <work_dir> <run_date> <cards_enabled> <cards>` deterministically renders article body, cover brief, XHS card plan, and social copy; advisory `editorial-judge` evaluates news balance under `news-balance` rubric |
| Image-gen runtime fallback | `docs/features/D6_image-gen-runtime-fallback.md` | Opt-in `metadata.imageGen.fallback` on the image-gen envelope: absent = strict fail-fast (one provider, original error), `true` = retry down AUTO_ORDER (minus NEVER_AUTO), a list = retry in exactly that order; `metadata.attempts` records every failed provider try `{image, provider, model, errorClass, message}` (present only when non-empty), policy rejections never fall back, and each paid retry is WARN-logged on stderr first (D6 **shipped** 2026-09-25 by 0164–0166) |
| Audio quality stage | `docs/dogfood/2026-10-20-voxcpm-echo-triage.md` (local evidence), `docs/design/kk-daily-ai-voice.md` | `kk stage audio-quality [--json] [--baseline <file>] <file…>` and `kk stage audio-quality --treat <ref-in> <ref-out>`: a MEASURE-ONLY diagnostic for narrated audio, deliberately outside every workflow node. Reports peak/rms/crest/DC/clipping, short-term envelope quantiles (the room/wash floor), the energy-decay curve 50/100/200 ms after each phrase end, the real-cepstrum echo peak (delay + prominence), an envelope-autocorrelation repetition and the octave-band balance with centroid/rolloff; `--baseline` adds per-band deltas, `--treat` writes a de-boxed REFERENCE clip (82 Hz high-pass, −3.5 dB at 320 Hz, +2 dB at 3 kHz, compression, limiting). Thresholds are advisory and calibrated on this repo's own corpus (dry `gemini-tts` `20–25 ms @ 19–20 dB / −34…−37 dB` versus `voxcpm-tts` `40 ms @ 27–30 dB / −16…−22 dB`); `plugins/generations/voxcpm-tts/scripts/probe-long-render.py` renders a ~60 s sample so a driver or checkpoint change can be judged numerically in ~2.5 min (2026-10-20, task-less operator tooling) |
| Inline news figures (0426) | `docs/design/daily-news-visual-skills.md` | Opt-in via `kk news generate --inline-illustrations` (news-only, exit 2 on another noun). The launcher admits the target from the resolved publish preset — an enabled `wechatmp-pub` `文章`/`article` row, and `--channels` must select it — otherwise exit 5 **before** the launch. The workflow declares `inline_illustrations` (default `false`) plus the pinned `cover_provider`/`cover_model` the figure requests reuse; nodes `illustrations-plan` (agent, mode `inline`, after `safety` **and** `review`) and `illustrations-render` (`kk stage news-inline-illustrations`) are gated on the opt-in and the pool gate, and `variants` waits on the render node. The launcher passes the resolved figure provider/model/fallback through `cover_provider`/`cover_model` and `figure_fallback` (default `''`, the stage's seventh argument) — a `figure` route wins, else an h3-local cover carries over, else the workflow defaults — and the H3 budget counts figures when the resolved figure provider is `h3-local`; `image-gen` forces `h3-local` to model `h3` with no fallback for every caller (`PINNED_IMAGE_MODELS` in `@gobing-ai/kk-core`), and the stage adds `fallback` to its request and receipt settings only when non-empty. The stage validates the whole plan before any provider call — 1–2 figures, each anchored to one unique whole prose paragraph in body order (code/heading/quote/list/image blocks are ineligible), `sourceId` admitted, draft content-safety stamp + digest + `wechatmp` exclusion, and the same target admission on a direct workflow call — then renders or resumes one pinned `job: illustration` request per figure (`count`/`maxImages` 1, `format: illustration`, `style: technical-diagram`, `positions: [anchor]`, explicit `vars.concept`, no implicit fallback) and writes a per-figure receipt binding the article body hash, the settings and the image path + SHA-256; a figure is reused only when all four still match. `dailyBundleVariants` refuses a missing/stale receipt or a changed binary and materializes `![alt](kk-inline:figure-N)` + a caption paragraph **only** in `article@wechatmp-pub`, pinning `metadata.wechatmp.inlineFigures` (`{id,path,sha256,altText,caption}`); a run without a plan is byte-identical to before.`wechatmp-pub` uploads the pinned figures through the editor's own image input (the platform assigns the CDN URLs), inserts the body with each figure at its anchor and verifies the DOM holds every figure with its URL, escaped alt text, caption and order before saving — a text-only or appended-at-end body is a named failure, never a saved draft. **Packaged replay verification (L4 0427):** `apps/cli/tests/kk-news-generate.e2e.test.ts` packs and extracts the CLI outside the repo, executes its `dist/index.js` from a cwd without project kk assets, and proves installed writer-skill resolution with both success and missing-shipped-skill refusal. It checks both visual skills and their shared reference, replays default/cache/inline workflow wiring with explicit offline stage fixtures, and retains the tarball, fixture doubles and scenario outputs beside `.works/tmp/test-news-generate/0427-packaged-replay-receipt.json`. Real stage checks in `apps/cli/tests/kk-workflow-stages.test.ts` and `plugins/kk/tests/daily-cover-normalize.test.ts` prove renderer pins, legacy cover fallback, crop dimensions, card cache/order/attachment, and target-specific inline variants; the workflow fixture alone does not prove those stage semantics. |
| Daily news cover stage | `docs/design/kk-daily-ai-voice.md` | `kk stage daily-cover <work_dir> <run_date> <plugins_path> <provider> <model> <fallback> [<ref_provider> <ref_model>]`: reads the lead-item subject brief (`23-cover/<run_date>_07_cover-brief.json`, carrying `subject`, `headline`, optional `theme`/`category`/`leadSourceUri`/`referenceImages`), writes the image-gen `--in` envelope pinned to the shipped `daily-news-podcast-cover` format x `quasi-news-podcast` style (subject is the only per-run var, `maxImages: 1`; 0349 re-pin 2026-11-10), and runs `kk executor run image-gen`; a missing/invalid brief logs a fallback reason and renders the format's default subject (F614 **shipped** 2026-09-25 by 0163); an empty `<fallback>` (the `cover_fallback` var default) keeps strict fail-fast, `true`/a comma list opts into D6 runtime fallback (0166). **Lead og:image reference (0538):** opt-in via `workflows.kk-news-generate.cover_ref_provider` / `cover_ref_model` (both default `''`, appended as args 7–8 by `ARGS.cover`). When `<ref_provider>` is empty (default), no acquisition or network I/O occurs and the envelope is byte-identical to pre-0538. When `<ref_provider>` is set, `plugins/kk/scripts/cover-reference.ts` (`acquireLeadReference`) checks `KK_COVER_DISABLE_OG_REF=1`, operator `referenceImages[0]`, cached `23-cover/<date>_07_cover_source-ref.{jpg,png}`, or bounded https-only `og:image` fetch (≤5 s, ≤3 https redirects, ≤1 MB page, ≤5 MB JPEG/PNG with magic-byte check; skips `news.google.com`, `youtube.com`/`youtu.be`, `news.ycombinator.com`). On a hit, the stage renders once on `<ref_provider>`/`<ref_model>` with `referenceImages: [path]`, `extra: COVER_REF_INSTRUCTION`, and no `fallback`, then stamps `metadata.coverReference: { path, provider, model, url? }` into `23-cover/content.json`. Any acquisition miss or reference-render error logs one stderr line and falls back to the pinned text-only envelope on `<provider>`/`<model>`/`<fallback>` (never copies the ref outside `23-cover/`). `acquireLeadReference` never throws — it returns `LeadReference { path, url?, reason }`; `reason` is a hit (`override | cached | hit`, with `path` set) or a miss (`disabled | no-source | non-https | skip-host | page-fetch | no-og-image | image-fetch | content-type | too-large | bad-magic | write-failed`, with `path: null`). A filesystem failure after a validated download is the typed miss `write-failed` (0538 review fix: the stage calls it outside its render `try`, so a raw throw would cost the day its cover instead of degrading). `kk stage daily-cover-normalize <work_dir> <run_date>` normalizes the artifact to `23-cover/<run_date>_07_cover_cover.png` with deterministic CJK headline compositing + logo badge (0348); standalone verification runs without a cron: `bun plugins/kk/scripts/daily-cover-mock.ts --headline "…" --scene "…" --out <png> [--provider <p>] [--mock-bg]` (0349). **Scene direction is a skill, not a prompt** (L4 0424): `plugins/kk/skills/daily-news-cover/SKILL.md` (modes `scene` for the news plan, `brief` for the legacy `{"subject":…}` file) composes against the shared `plugins/kk/skills/news-editorial/references/daily-visual-composition.md` — ten patterns, nine worked examples, the protected headline/logo zones and the refusal list. Both prompt families read it in place from `visual_skill_root` (`kk news generate` passes `<package>/plugins/kk/skills`; the tracked voice/voice2 workflows default to the checkout-relative `plugins/kk/skills`), and the skill owns the scene only — `cover.headline`/`sourceIds`, the pins, the paths, the cache and the fallback stay with their existing owners |
| Daily XHS card stages | `docs/design/kk-daily-ai-voice.md` §7 · `docs/design/kk-collect-and-daily-voice2.md` §6 (`note_scope` / `podcast`; both workflows retired 2026-12-02, the stages stay live under `kk news generate-cards`) | `kk stage daily-xhs-render <work_dir> <run_date> <plugins_path> <count> <style> <provider> <model> <fallback> [<note_scope>]`: validates the card plan (exact count, cover-first, per-field caps). A shorter editorial plan must carry `requestedCards` equal to the configured count and contain cover, one or more content cards and closing in that order. Master-plan content subjects must be distinct, nonblank and ≤240 characters, renders one card per `kk executor run image-gen` call sequentially through the shipped internal recipe `presets/internal/daily-news-card.yaml` pinned to `quasi-news-podcast` in episode mode (generic decks retain `xhs-card` and the supplied style), checks keyed H3 episode receipts before reuse (legacy decks retain positional reuse), and packages `25-xhs/cards.json` + `25-xhs/content.json` with `metadata.images` in image order and `metadata.publishStatus: draft`. The optional `<fallback>` arg (0219, `xhs_fallback`, shipped `"true"`) is the cover stage's opt-in (0219 R1, shared `imageFallback` parse: `''`/absent keeps strict fail-fast, `'true'` retries down image-gen's AUTO_ORDER, anything else is a candidate list); a card whose `image-gen` call fails stops the loop with `xhs render: card <NN> failed … re-run daily-xhs-render to resume from card <NN>` and exits with the child's status (0219 R2) — with a generic-deck carve-out (0251): when the failure stderr names a compose safe-area overflow on `points[n]` fields only, the stage shortens those points (cut at the last non-final `。`/`！`/`？`, else keep 36 code points + `…`; nothing shortened means no retry), rewrites `25-xhs/cards/card-<NN>.in.json` in the same envelope shape, and retries image-gen once via the stderr-capturing `kkCaptured` sibling of `kk()` before taking the same stop; 0269 adds the companion carve-out — a failure the overflow sentence does NOT explain is the provider's, so the SAME envelope is retried once (the 2026-10-12 loss was a vendor flake on the call right after an overflow rewrite, and that exact saved envelope rendered first try by hand), while a failure that persists through both calls still stops the series, so a broken card costs one extra illustration and not the run's whole budget. `<note_scope>` (0235, voice2 passes `episode`) addresses the 上传图文 note to the whole episode: the packaged set appends the episode cover `23-cover/<date>_07_cover_cover.png` last when it exists (a 3:4 card 01 leads because image 1 sets the note's grid ratio; the set stays ≤ `XHS_MAX_CARDS` + 1, inside xhs-pub's `XHS_IMAGE_MAX` 18) and the body becomes the agent's lead paragraph (hashtags split off), then one numbered line per attached image in attach order — a card's `copy` + its first `points` entry, the cover `每日AI乱炖 <date> 本期封面` — then the hashtags; over `XHS_NOTE_BODY_MAX` (1000) only the lead is trimmed, never a numbered line, and a body that still overflows fails before the first card is rendered (nothing billed), and a missing cover logs `xhs render: no episode cover at <path> — the note carries the <N> cards only` without failing (R1/R2). A plan card's optional `itemId` (voice2's per-item content cards) is recorded on its `cards.json` entry. Absent or any other `<note_scope>` keeps the lead-item series and the agent's body byte-for-byte, which is what voice1 packages (R4). `kk stage daily-publish-xhs <work_dir> <run_date> <plugins_path> <live> [<podcast>]`: resolves `draft`|`public` from `<live>` (`xhs_live`, ADR-022) and runs `kk executor run xhs-pub` (default `script` driver, ADR-024), soft on failure and cached per requested status (a cache hit logs each recorded follow-up that did not complete — `publish-xhs cached: follow-up <operation> did not complete: <error>` — and never re-visits, since a re-visit would post a second 图文 draft). `<podcast>` (0236, voice2 passes `true`) attaches the episode's 发播客 note to the packaged note as `metadata.followUps`, built from the run's own `31-publish/<date>_13_publish-prep_content.json` — the final mp3 (`metadata.audioFile`, repeated as `metadata.audio`, the key `xhs-pub`'s 发播客 mode reads) and `23-cover`'s `metadata.coverImage`, plus `metadata.operation: "发播客"` and the run's `publishStatus`; a run with no such prep output logs `publish-xhs: no publish-prep Content at <path> — the 发播客 note is skipped` and carries the 图文 note alone, and a call without the trailing arg packages the 图文 note byte-for-byte as before (voice1). The pair is an independent, non-blocking target: it never contributes to `publish_status` (E8). `xhs_enabled` ships **on** (`xhs_enabled: "true"`, restored 2026-11-09; draft-only either way), and the plugin enforces a readiness gate inside its single headed visit plus a 2h publish/headed-check cap; default checks are offline (ADR-025). **Card art direction is a skill, not a prompt** (L4 0425): `plugins/kk/skills/daily-news-illustrations/SKILL.md` mode `card` owns each card's `subject` (one sourced scene per card, composed against the shared `news-editorial/references/daily-visual-composition.md`, cover/closing from the existing `dailyEditorialRender` fallback), while `copy`/`points`/`role`/`layout`/order, the pins, the per-card retry, the cached-artifact resume and the episode-cover attachment stay with their existing owners; every card-authoring prompt (`kk-news-generate` `script-write`/`script-fix`, both legacy `xhs-write`) resolves it from `visual_skill_root` |
| Daily AI voice gap analysis | `docs/design/kk-daily-ai-voice-gap-analysis.md` | Gap analysis vs ideal 3-stage daily pipeline (F61 task 0088) |
| Ingestion source adapters | `docs/design/ingestion-source-adapters.md` | last30days + Horizon external-CLI adapter briefs to Doc[] (F61 task 0089) |
| Core-facts template & blend contract | `docs/design/core-facts-template.md` | Core-facts markdown template and fan-in merge contract prototype (F61 task 0090) |
| Article & publish fan-out brief | `docs/design/article-publish-fanout-brief.md` | content-gen home, podcast show notes, and single-state fan-out brief (F61 task 0091) |
| kk-itc end-to-end | `docs/design/kk-itc-end-to-end.md` | kk-itc auto/HITL path, `kk stage itc-*` publish tail, target profile table, draft-default switch per target (F41 **shipped** 2026-09-22, ADR-021/ADR-022) |
| XHS image cards | `docs/design/xhs-image-cards.md` | XHS card series skill (`kk:xhs-images`), format `xhs-card`, style `xhs-knowledge`, ordered Content images, `xhs-pub` script-driver draft/public (E8 **shipped** 2026-09-25, ADR-024) |
| Content pipeline consolidation | `docs/design/content-pipeline-consolidation.md` | Frozen surface for G61/ADR-053: `content_types` registry, one bundle/plan schema for every content type, the `article`/`news` verb set and the simplified workflow node maps (status in §0) |

## 7. Workflow resolution (run-anywhere) and `/workflow-run` surface

Product workflows are authored under `plugins/kk/workflows/` (ADR-009 amendment — **design-time
SSOT**, packed in the npm tarball's `plugins/`). `/workflow-run` **runs the YAML in place** from
any cwd — no copy on the happy path. The `kk` package root is resolved from the binary itself
(`command -v kk` + symlink walk), so it works under bun/npm/nvm/homebrew prefixes.

### 7.1 Resolution order

| Priority | Path | Notes |
| -------- | ---- | ----- |
| 1 | `$workflows_dir/$NAME.yaml` (default `~/.config/kk/workflows/`) | User override — wins when present; nothing is copied. ADR-042: a stale override shadows shipped fixes invisibly — re-diff after upgrades |
| 2 | `$KK_WORKFLOWS_SOURCE/$NAME.yaml` | Environment override root |
| 3 | `$(dirname $(bun pm bin -g))/install/global/node_modules/@gobing-ai/knowledge-kit/plugins/kk/workflows/$NAME.yaml` | bun global install (guarded probe) |
| 4 | `$(dirname $(npm root -g))/node_modules/@gobing-ai/knowledge-kit/plugins/kk/workflows/$NAME.yaml` | npm global install (guarded probe) |
| 5 | `$pkg/plugins/kk/workflows/$NAME.yaml` | Installed package copy (resolved from the `kk` binary) |
| 6 | `plugins/kk/workflows/$NAME.yaml` | Repo checkout (development) |

**Semantics:**

- First hit wins; the resolved YAML is run **in place** — never copied on the happy path.
- `--force` → refresh the user override (priority-1 path) from the best available source, then run the override.
- To customize a workflow, copy it to `$workflows_dir/` (or use `--force`) — the override wins on every later run.
- Source missing from all roots → exit 1, stderr lists every searched root.
- Sidecars the machine executes are **not** copied. Daily-voice actions and the ITC tail use `kk stage <stage> [args…]`: the verb resolves `plugins/kk/scripts/kk-workflow-stages.ts` by entry identity (0178). A recognized checkout entry runs the checked-in source runner; missing source fails instead of loading the staged `apps/cli/plugins/` copy. An installed entry runs its own package-shipped copy. If the package candidate is absent, only a genuine checkout may use the module-anchored source fallback, never cwd (0157 R4). The verb spawns `bun <script> <stage> [args…]` with inherited stdio and exit-code passthrough. Legacy solo-podcast actions, ITC prepare and storm-research actions still resolve `$pkg/plugins/kk/scripts/kk-workflow-stages.ts` directly, with a cwd-relative fallback; 0178 does not change those calls. The runner resolves sidecars (`validate-voicescript.ts`, `wrap-voicescript-doc.ts`, `render-md.ts`) as explicit var → `$KK_WORKFLOWS_DIR` → the runner's scripts dir → `$HOME/.config/kk/workflows`.

### 7.2 `/workflow-run` command surface

```text
/workflow-run [name] <topic|--in file> [--dir <path>] [--playbook generic|english|wechat]
             [--research] [--judge] [--outline <a|b|c>] [--writer itc-generating|topic]
             [--auto] [--unslop true|false] [--max-revisions <N>] [--cover] [--inline-images]
             [--targets <a,b>] [--live] [--source-locale en|zh|ja]
             [--duration <min>] [--language <code>] [--script-approved]
             [--fixture] [--force]
```

| Profile | Target workflow | Workspace layout | Report artifacts |
| ------- | --------------- | ---------------- | ---------------- |
| `kk-storm-research` (default) | `kk-storm-research.yaml` | `$works_dir/kk-storm-research/<topic-id>` (0056 hash) | `$work_dir/content.md`, `$work_dir/content.json` |
| `kk-itc` (retired) | `kk-itc.yaml` (deleted; use `kk-article-generate.yaml`) | `$works_dir/kk-itc/<kebab>` (topic authoring) | `$work_dir/brief.md`, `$work_dir/2-outline/outline-approved.md`, `$work_dir/3-draft-draft-article.md`, `$work_dir/4-publish/` (`content.json`, `content.<variant>.json`, `publish-plan.json`, `fanout-result.<variant>.json`, `result.<target>.json`; publish tail runs), `$work_dir/5-report/report.md` + `report.json` (auto runs); F41 shipped 2026-09-22 (ADR-021/ADR-022) |
| `kk-solo-podcast` | `kk-solo-podcast.yaml` + `validate-voicescript.ts` + `wrap-voicescript-doc.ts` | `$works_dir/kk-solo-podcast/<date>` | `$work_dir/1-briefing-briefing.md`, `$work_dir/3-script-voicescript.yaml`, `$work_dir/4-audio/content.json`, `$work_dir/4-audio/content.wav` |
| `kk-music` | `kk-music.yaml` | `$works_dir/kk-music/<topic-slug>` | `$work_dir/idea.md`, `$work_dir/1-brief/brief-<nn>.{yaml,prompt.txt,render.txt}`, `$work_dir/3-takes/` (`content-<nn>.json`, the take, `<take>.take.json`, `<take>.checks.json`, `analysis-<instanceId>.json`, `explore.json`, `selection.json`, the `<name>.streaming.wav` delivery), `$work_dir/4-judge-input.md`, `$work_dir/4-verdict-music.json`, `$work_dir/5-run-report.{md,json}` (0403; format `song`, theme from `kk music presets`, `select` is the only operator pause) |

> **Historical:** the `kk-itc` workflow below was retired by G61 (0368): `kk-itc.yaml` and its author child were deleted in `86ec3defa`; `kk-article-generate.yaml` replaces them. Stage helpers and the `workflows.kk-itc` config block it introduced remain in use.

**`kk-itc` auto mode (0149):** three vars extend the HITL authoring pipeline without changing its default path: `auto` (`false`), `unslop` (`false`), `max_revisions` (`2`). Under `auto` the writer also writes `2-outline/outline-recommendation.json`; `kk stage itc-outline-pick` validates it and the pick is bound as the selected outline (no select pause), `draft-review` is skipped, the judge is mandatory, and NEEDS_REVISION loops through `draft-autorevise` (`.auto-revise-count`, capped at `max_revisions`) instead of failing; the interactive NEEDS_REVISION verdict now routes to `draft-revise` with the judge feedback shown, still capped at 3. `unslop` inserts a `kk:taste-unslop` in-place de-slop pass before review/judge. Every run under `auto` ends in the `report` state: `kk stage itc-report` writes `5-report/report.{md,json}` `{outcome, verdict, revisions}` and the outcome routes to done/failed. Both helpers live in `plugins/kk/scripts/itc-stages.ts` (node builtins only, dispatched from the shared runner switch). The judge gate only accepts a `PASS` that carries a `HIGH|MEDIUM|LOW` confidence: the guards read the verdict through a confidence-aware `jq` filter that renders an out-of-contract `PASS` as `PASS!`, which the out-of-contract catch-all routes to `failed` instead of publishing, and `kk stage itc-report` reports `outcome: failed` for such a verdict rather than depending on that routing (20261003; same contract as `daily-safety-gate`, pattern in `plugins/kk/skills/content-judge/references/workflow-integration.md`).

**`kk-itc` DAG entry, config and publication contract (G21 / ADR-040, tasks 0298–0303):** `plugins/kk/workflows/kk-itc.yaml` was a version-2 `kind: dag`; authoring lives in the `kk-itc-author` child state machine (`plugins/kk/workflows/kk-itc-author.yaml`) whose terminal `author-finish` state writes `<workDir>/.itc/author-complete.json` `{schemaVersion,parentRunId,childRunId,draftDigest,outlineDigest,judgeDigest|null,reviewMode:'manual'|'judged',status:'complete'}`. The DAG nodes are topic intake → prepare → `child-author` → `verify-child-freeze` → the optional `illustrate` branch (node `condition` on the snapshot's `coverEnabled`/`inlineImages`) and `adapt` (`kk:article-adapt`) → `adapt-verify` → `check-targets` → `send-confirm` → `fanout-send` → `fanout-recovery` → `reconcile-settle`, with `seo` and `report` depending only on `verify-child-freeze` so an all-skipped publication subtree still reports.

Native ITC stages (all through the `kk stage run` dispatcher; `apps/cli/src/`): `itc-plan.ts` (`PublishPresetSchema`, `resolveItcTargets`, `buildItcPublishPlan`), `itc-topic.ts` (`itc-topic-extract|validate|select`, `itc-selection-settle`), `itc-decision.ts` (`itc-decision` with ≤1800-UTF-16-unit evidence compacting), `itc-publish.ts` (`itc-materialize-plan`, `itc-check-targets`, `itc-send-targets`, `itc-reconcile-receipts`, `itc-export-seo`, `itc-report-summary`, `itc-author-verdict`) and `itc-config.ts` (`resolveItcOptions`, `resolveItcWorkspace`, `verifyItcOptionsSnapshot`).

*Capability-driven targets.* A publish plugin declares `publishing {defaultProfile, profiles{format, locale, limits, requires, modes{draft|live:{metadata}}}}` in its `plugin.json`; `PublishingCapabilitiesSchema` (`packages/kk-core/src/manifest.ts`) validates it strictly and only for `kind: publish`, and discovery carries it on `PluginRecord.publishing`. `buildItcPublishPlan` resolves variants and complete mode bindings from those declarations — the central `TARGET_PROFILES` table is gone. Editoral presets are strict JSON (`plugins/kk/publish-presets/<slug>.json`) resolved project-first (`.kk/publish-presets/<slug>.json`) then package, with a present-but-malformed override failing rather than falling through. Selection precedence is explicit `--targets` > `--publish-preset` > `workflows.kk-itc.publish_preset` > topic-profile `publishPreset` > none; exact duplicates collapse, conflicting profiles for one plugin are refused.

*Target keys (0460).* A persisted plan row's `target` is its **key**, and the key owns the row's artifacts. A plugin requested with one distinct resolved profile keeps the bare plugin name (G15 R7 compatibility: `content.<plugin>.json`, `receipts/<plugin>.json`, `fanout-result.<plugin>.json`); a plugin requested with several profiles is keyed `<plugin>.<profile>`, so `surf-pub` across `article-zh`/`article-ja` writes three independent namespaces. The key is frozen by the **requested** profile set before cover filtering, so a sibling skipped for an unmet requirement never renames the survivor, and an omitted profile resolves to the plugin's default before deduplication (so `{plugin}` and `{plugin, defaultProfile}` are one row). Planning refuses an ambiguous namespace before the plan is dispatchable, naming the key and the competing artifact: a key must be one file-name component, keys may not collide case-folded (macOS), and a key's payload, receipt or aggregate name may not overwrite a planned variant file or another key's artifact. `fanout`/`browser` dispatch groups keep their plugin selectors — the key belongs to the plan row, not to the executable a group hands a payload to.

*Isolated payloads and receipts.* `itc-materialize-plan` writes `4-publish/content.json` plus one `4-publish/content.<key>.json` per target (`<key>` = the row's `target`, falling back to `plugin` on historical plans), clearing the profile's mode-key union (`operation`/`published`/`publishStatus`/`private`/`mode`) before stamping that target's complete metadata map. `itc-send-targets` dispatches each target through the existing `kk executor fan-out` (browser targets via `--serial-target`) and writes `4-publish/receipts/<key>.json` `{schemaVersion:1,parentRunId,planDigest,payloadDigest,plugin,profile,target,mode,attemptId,status:'succeeded'|'failed'|'uncertain',effect:'none'|'confirmed'|'unknown',resultDigest?,aggregatePath,publicUrlVerified?}` — `plugin` stays the dispatch selector, `target` records the row's key. A successful invocation is a success even for a draft save, so `mode` stays explicit and a URL alone never proves a live public page: only plugin-owned `Result.metadata.itcDelivery` evidence (schema `{schemaVersion:1,effect,publicUrlVerified?}`) may strengthen the observation, and failed `Result.metadata` is now preserved by `fanout.dispatchOne`. `--retry` re-sends only `effect:'none'` failures into its own `fanout-result.<key>.retry.json` aggregate; confirmed successes and uncertain rows are never replayed. `itc-reconcile-receipts` looks a row's receipt up by its own key only (a sibling's bare-plugin receipt never evidences a keyed row) and settles a store selection only for a collected-topic run, under `chosen-source.json`'s `parentRunId`/`topicProfile`: any live success promotes, else an uncertain receipt retains, else it releases. `itc-report-summary` marks the outcome `failed` with `targetContractFailure {expected, observed, stale, mismatched?}` when the receipts are not exactly the plan's keys bound to its current digest — identity comes from `receipt.target ?? receipt.plugin`, and `mismatched` names a receipt whose file name disagrees with the identity it records; it also verifies the frozen judge verdict's `confidence` against the same `HIGH|MEDIUM|LOW` enum `itc-author-verdict` enforced: `report.json` carries the accepted level as `confidence` (`null` when no verdict file exists or the recorded value is outside the enum) and a `PASS` without an accepted level is reported `failed`, its `report.md` line stating `unknown (recorded value is outside HIGH/MEDIUM/LOW)` rather than echoing the value; the DAG's `report` node depends on `verify-child-freeze`, `reconcile-settle` and `seo`. `itc-export-seo` admits only live-mode, confirmed, `publicUrlVerified` URLs into `seo/published-pages.json` and otherwise records `not-assessed` with an empty list.

*Config and workspace.* `resolveItcOptions(launch, context)` strictly validates `workflows.kk-itc` — a missing config uses compiled defaults and ITC never creates one; a malformed file, an unknown declared key or a wrong-typed value throws naming the key/file and never the value, before any mkdir. Precedence is explicit per-option flag > `--auto` implied default (research/judge/unslop only, and only when not explicitly supplied) > declared env override (`KK_CONFIG`/`KK_WORKS_DIR`) > `workflows.kk-itc` > compiled default. `--playbook wechat` implies `zh` only without an explicit source locale. Workspaces are `<worksRoot>/kk-itc/<slug>` with `YYYYMMDD` appended when dated; a full `--dir` override wins; a relative `works_dir` resolves against the config's directory and only a leading `~` expands. The frozen `ItcEffectiveOptions` snapshot (`itc-options.json`) carries the digest of every declared non-secret value, and a resume verifies it with `verifyItcOptionsSnapshot` — a changed ambient config is a refusal, never a silent directory or publication-intent change. Collected-topic sources resolve as `status: 'intake'` with `workDir: null` until the topic is selected.

*Entry, decisions and run binding (G21 verification).* The entry (`/kk:workflow-run kk-itc`) pre-generates the run id, writes a launch JSON holding only the passed flags (`$ARGS.named` minus empty values; booleans typed) and runs `kk stage run itc-prepare --request <launch.json>`, so `itc-options.json` is frozen for that run before `spur workflow run kk-itc.yaml --run-id <id>`. A collected topic goes intake → `itc-topic-extract` → agent `topic-candidates.json` → `itc-topic-validate` → `itc-decision --topic <intakeDir> <runId>` (prints the id or `defer`; defer stops for the operator) → `itc-topic-select` → `itc-prepare --request … --chosen <intakeDir>`, which requires an intake snapshot and a `chosen-source.json` bound to the same `parentRunId`, finalizes it (`finalizeItcCollectedOptions`: chosen title → workspace + `displayTitle`, launch `topicProfile` wins) and copies `chosen-source.json`, `selected-docs.json` (as `docs.json`) and `topic-pool-manifest.json` into the workspace. The DAG `prepare` node freezes a direct launch the same way, refuses a snapshot whose `parentRunId` is another run unless `force=true`, and every downstream node (child vars, `illustrate`, `materialize-plan`, `seo`, `report`) reads the snapshot rather than raw vars, whose config-backed defaults are `""`. `ItcEffectiveOptions.publishPresetSource` (`launch`|`config`|null) lets `itc-materialize-plan` pass a preset as `explicitPreset` or `workflowConfigPreset`; a topic-profile preset is only a suggestion bound through `itc-decision` `kk-itc-preset-choice` (`4-publish/preset-decision.json`), and any value but `suggested` plans no targets. In the child, `outline-autopick` runs `itc-decision --outline <workDir> <runId>` over the real `2-outline/outline-option-{a,b,c}.md` slots (`2-outline/outline-decision.json`) and writes the pick to `2-outline/.auto-pick` — empty on defer, so the FSM pauses at `outline-select` instead of guessing. `candidateDigest` is optional and defaults to the sha256 of the candidate list. The compiled `seo` default is `off`. `send-confirm` is a `pause: true` node entered only for a live plan with targets: resuming approves the send, cancelling rejects it. `child-author` runs the child as an owned background process; a TERM/INT/HUP to the parent kills it, runs `spur workflow cancel <runId>-author` and exits 143. Receipts take `parentRunId` from the snapshot and `itc-send-targets` refuses to send without one. Plan transport is manifest-derived: a target whose plugin declares `browserSession` goes to the browser list, every other one to fan-out (no channel-name table).

*Board (G8/0254 amendment).* The ITC revision projection reads the `draft-revise`/`draft-autorevise` visits of the **authorized child** run (`authorizeItcChild` requires `author-run.json` to bind the parent run id, the expected `<parentRunId>-author` child id and the executed definition digest) and falls back to the parent's own `states[]` projection for historical single-FSM captures. Missing or mismatched child evidence yields `board.itc.child-unverified` with **null** revision counts, never a synthetic zero.

**`kk-itc` publish tail (0150/0151):** four launch vars extend the pipeline when publishing is in scope: `publish_targets` (empty = no publish tail), `publish_live` (`false`; live is never implied by auto), `source_locale` (`en`) and `browser_target` (internal file-cursor var). With targets set, judge PASS and draft-review yes route into `publish-entry` → `materialize` → `publish-plan` → `publish-gate`, and four more `itc-stages.ts` helpers own the work: `itc-materialize` writes the final draft to `4-publish/content.json` (`metadata.published` always a boolean); `itc-publish-plan` splits the targets into `kk executor fan-out` groups and browser targets in `4-publish/publish-plan.json` — the `<source_locale>-article` variant shares `content.json`, every other locale/format variant gets `content.<variant>.json`, and `itc-publish-fanout` stamps each variant's draft/live switches into the file metadata at send time (V3) and spawns one `kk executor fan-out --content <variant> --target … --out 4-publish/fanout-result.<variant>.json` per group — per-target failures stay data (`ok:false` aggregate rows plus the `.fanout-failed` marker), and `--retry` re-sends only failed groups once via `--retry-from` (`.publish-retry-count` caps at 1); `itc-publish-next` writes the `4-publish/.next-browser` cursor and the `publish-agent` self-loop runs one `agent.run kk:publish` per pending browser target (`4-publish/result.<target>.json`), bounded by the plan's browser list. `publish-gate` pauses at the `publish-confirm` HITL unless `auto ∧ ¬publish_live` (ADR-022); a declined answer routes to report with outcome `declined` and no publish call. `itc-report` then adds each target's ok/url/error plus the exact `kk executor fan-out --retry-from …` command for failed groups; any `ok:false` makes the outcome `failed`.

**Per-target payloads are re-derived at send time (2026-11, dogfood of the retired ITC publish tail):** `itc-send-targets` now rebuilds every `4-publish/content.<plugin>.json` from the plan's variant files (`prepareTargetPayloads`) immediately before dispatch, and warns when an `adapt:true` variant has no file and therefore falls back to the source article. Before this, payloads were snapshotted only by `itc-materialize-plan`, which in the retired `kk-itc` DAG runs **before** `adapt` — so a translated `content.<variant>.json` never reached the wire (measured 2026-11-12: a `ja-article` plan dispatched the Chinese original). The plan file is re-saved only when a payload actually changed, because the plan digest is a receipt-identity input and a byte-identical rewrite would re-key prior receipts.

**`kk-itc` readiness probes are data, not a gate (2026-11, ADR-049):** `itc-check-targets` no longer exits 1 on a refusing channel probe. It probes each distinct planned plugin once, writes `4-publish/check-targets.json` (`{schemaVersion, plugins:[{plugin, ok, detail?}]}`), prints every refusal and exits 0 — the `publish-matrix-check` warn-only contract (0332) for the same reason: a nine-channel fan-out must not be vetoed by one stale browser session, and the per-target receipt stays the authority on whether a channel could publish. Exit 1 is reserved for an unreadable plan or an unwritable probe file; a planned plugin missing from the tree is recorded as `{ok:false, detail:'plugin not installed'}` rather than skipped.

**Publishing a finished article (2026-11; the `publish:article` entry was retired in 0372 — use `kk article-generate` plus `plugins/kk/workflows/kk-publish.yaml`):** the retired script turned any Markdown file into a publishing run without re-authoring: it seeds `<works_dir>/kk-itc/<slug>/3-draft-draft-article.md` (frontmatter → `brief.md`; `--cover` → `4-illustrations/cover.<ext>`), freezes `itc-options.json` under its own pre-generated run id (`parentRunId`, which `itc-send-targets` requires), runs `itc-materialize-plan`, then drove the retired ITC publish tail and answered `send-confirm` with `--yes`. `itc-materialize-plan` runs twice: per-target payloads (`content.<plugin>.json`) are snapshotted from whichever variant files existed at plan time, so a translation written afterwards would otherwise never reach the wire. Variant files follow the same rule in the script: a variant sharing the source locale is copied from `content.json`; a cross-locale variant must be supplied with `--variant <name>=<file.md>` (title from its H1, body from the rest, `metadata` inherited from `content.json`) or accepted as source-locale text with `--copy-source`. `--tags`/`--description` write `brief.md`, which `itc-materialize-plan` carries into `content.json` metadata — a channel with a strict site schema (`surfdash-pub`) refuses a post without them. Flags: `--slug`, `--locale en|zh|ja` (default detected), `--preset`, `--targets`, `--variant`, `--tags`, `--description`, `--cover`, `--title`, `--work-dir`, `--live`, `--plan-only`, `--copy-source`, `--yes`, `--dry-run`.

**`kk-itc` illustrations + per-variant adaptation (0152):** two spend vars extend the tail: `cover_enabled` (`false`) and `inline_images` (`false`) — image generation is billed work, so it runs only when a var turns it on (R7). With either on, `publish-entry` routes into the `illustrate` state, whose `agent.run` invokes `kk:image-authoring` with `KK_NONINTERACTIVE=1 KK_IMAGE_AUTO_CONFIRM=1` to write `4-illustrations/cover.*` (plus `inline-*` figures when `inline_images=true`); a follow-up shell step fails when `cover_enabled=true` yielded no cover, and `itc-materialize` then picks the cover up into `metadata.coverImage`. After `publish-plan`, the `adapt` state runs only when the plan has an `adapt:true` variant (shell guard on `publish-plan.json`): its `agent.run` invokes the new thin skill `kk:article-adapt` (`plugins/kk/skills/article-adapt/`), which writes one Content file per `adapt:true` variant — translating `title`/`body` to the variant locale, applying the plan's `limits`, and keeping code blocks, URLs and `references` unchanged. The skill holds no platform table (the plan is the single SSOT) and never sets draft/live switch keys — `itc-publish-fanout` stamps them at send time (V3). A follow-up `kk stage itc-adapt-verify` step fails by name when a variant file is missing or lacks a non-empty `title`/`body`; the plan-time rejection of 0151 moved there, since `adapt` runs after `publish-plan` (design §3).

**`kk-itc` end-to-end profile flags (0153):** the `/workflow-run` kk-itc profile gains `--auto`, `--unslop true|false`, `--max-revisions <N>`, `--cover`, `--inline-images`, `--targets <a,b>`, `--live` and `--source-locale en|zh|ja`, binding the 0149–0152 vars end to end: `--auto` also defaults `research`, `judge` and `unslop` to `true` unless passed; `--live` binds `publish_live=true` only when passed explicitly (ADR-022 — `--auto` alone leaves `publish_live` false); `--playbook wechat` without `--source-locale` implies `zh`; the rest bind their same-named vars (`publish_targets`, `cover_enabled`, `inline_images`, `max_revisions`, `source_locale`).

**`kk-itc` UX enhancements (2026-11, itc-ux):** topic candidates widen from three to five slots `a`–`e` (`ItcTopicCandidateSchema`, `ItcTopicCandidatesArtifactSchema.candidates` `.max(5)`, `selectedCandidateId`), the `kk-itc-topic-choice` decision criteria cover all five slots, and the general IT extraction profile `plugins/kk/decisions/extract/it-topics.yaml` (modeled on `ai-news.yaml`; not category-scoped so general-IT pools draw from every `kk-item-category` value) collects them. The new canonical `kk itc candidates` verb (`apps/cli/src/commands/itc.ts` + `apps/cli/src/itc-candidates.ts`) runs one collected-topic sweep — `itc-topic-extract` → deterministic `topic-candidates.json` (one candidate per pool doc, slots `a`–`e`, each citing exactly its doc's id and source URI; a pool doc without a source URI is skipped rather than producing an unverifiable candidate) → `itc-topic-validate` → `itc-decision` — printing the shortlist and the served decision; `defer` is an outcome (exit 0), never an error. In the child FSM, `outline-select` now routes into an `outline-review` (`hitl.confirm`) → `outline-revise` (`hitl.input`) loop capped at 3 rounds exactly like `draft-revise` (`.outline-revise-count`); each round returns through `outline-write` (regenerating with the recorded feedback) back to selection, and an exhausted budget fails the child rather than silently committing the rejected outline. The `outline_bullets_only` var (`""` default) is passed from the DAG parent's child-var binding into `outline-write` and makes the writer produce bullet-only outline skeletons (H1 + bullets, no prose). The DAG gains a `plan_only` var (default `""`): when `"true"`, `send-confirm`, `fanout-send`, `fanout-recovery` and `reconcile-settle` are skipped by node condition so the run stops after the plan is materialized and checked, without any send and with the store selection retained for a later publish-tail re-entry. `send-confirm` also gates draft-only plans now: the condition pauses any plan with >0 targets (draft saves create real remote artifacts), not just a live one, so the copied tail node carries the same condition. Shipped-asset resolution is cwd-independent: `apps/cli/src/package-root.ts` (`resolvePackageRoot`) walks the cwd's kk tree first — a project checkout still shadows the installed package (ADR-012) — then the runtime script's real path, and `resolveTopicProfilePath` plus the DAG's `child-author` node (`kk binary realpath` fallback per the AGENTS.md convention) resolve their shipped files through it, failing loud when neither tree carries the asset.

Workspaces default to `$works_dir/<workflow-name>/<run-id>` per profile (`--dir` overrides). Existing `.works/`-era trees (flat `<kebab>`/`<topic-id>` dirs under `$works_dir`) are **not** migrated — rerunning against an old workspace requires an explicit `--dir`.

**`kk-daily-ai-voice` work_dir composition (0146):** headless callers (the 06:00 cron) pass only `run_date`; the daily-prepare stage composes the workspace as `$works_dir/kk-daily-ai-voice/<yyyymmdd>` (digits-only stamp — retried/resumed runs re-derive the same directory) and writes the effective path to the anchor file `.spur/runs/kk-daily-ai-voice/work-dir.txt`, which the workflow reads back into `vars.work_dir`. An explicit `--dir` still wins (manual profile), and `run_date.txt` mirrors the digits-only stamp so later stages glob artifacts deterministically. Composition roots at `works_dir` resolution: `$KK_WORKS_DIR` → config `works_dir` → `$HOME/.config/kk/works`.

**`kk-daily-ai-voice` MP3 enclosure + ID3 (0171):** `transcode_mp3` defaults to `"true"`, so `daily-generate` hands the voice driver `VOICE_GEN_MP3=true` and the voice Content carries `metadata.mp3Path`; `kk stage daily-publish-prep <work_dir> <run_date> [artist] [album]` publishes that MP3 and fails loud (exit 1) when the resolved audio is not `.mp3`, naming `transcode_mp3` — the WAV render never reaches podcast-pub. It then stamps ID3v2.3 `title` (article `title`), `artist` (`podcast_artist`, default `Robin Min`), `album` (`podcast_album`, default `咸话咸说`) and `date` (`run_date` as `YYYY-MM-DD`) with `ffmpeg -c copy` (no re-encode) into `<audio>.id3.tmp.mp3`, renames that over the original, and fails the stage when ffmpeg fails; an empty artist/album var omits that tag. The stamp runs after intro-music, whose mp3 re-transcode would otherwise strip tags stamped earlier.

**Delivery master (2026-12-12):** the episode MP3 had two owners — `VOICE_GEN_MP3` / `ensurePublishMp3` wrote CBR 64 kbps, and `daily-intro` overwrote the same path with VBR V2 (`-qscale:a 2`) whenever an intro was merged — so the show shipped 64.0 / 73.9 / 101.6 kbps depending on the day, at −19.4…−20.0 LUFS and a true peak of −0.76…+0.02 dBTP. `plugins/kk/scripts/audio-master.ts` now owns the envelope (mono, 48 kHz, **CBR 96 kbps** — Apple recommends 96–128 for mono; two-pass `loudnorm` to **−16 LUFS / −1.5 dBTP** applied before the encode) and `kk stage daily-quality-report` enforces it on the file that ships: measure, re-encode through the master when it misses, re-measure, then refuse. Measured on 20261212: −19.95 → −16.56 LUFS, −0.08 → −1.65 dBTP, 101.6 kbps VBR → 96 kbps CBR, 10.2 → 9.64 MB. Nothing reads the episode duration: length stays the script floor gate's job.

### 7.3 `/tell-me` command + `explain-things` skill surface

**`kk-daily-ai-voice2` duration gates (2026-10-22).** Three places decide whether a day is long
enough, and each now leaves a trace:

Voice2 and voice3 order `script-write` after `article` so the author reads completed editorial exclusions (0339).
Their non-final voice attempts (`generate`, `generate-fallback`) use action-level `onError: continue`;
putting it inside shell options does not dispatch the fallback after failure. The final voice attempt remains loud.

1. `daily-qc-content` runs the pre-spend pool estimate **after** topic admission and title dedup —
   `applyFloorGate` is the stage's last step. It used to run before them, so on 2026-10-22 it cleared
   a 4-item pool at 21.0 min that the boundary then cut to 3 (14.4 min), and the run paid 1 h 13 min
   of voxcpm synthesis for an episode the measured gate refused.
2. `daily-generate` takes `episode_min_minutes` as its 8th positional arg and estimates the authored
   VoiceScript (Σ `segments[].text` at `spokenCharRate(vdriver)`, **no** expansion factor) before it
   spawns the driver. Under the floor it writes the same
   `_11_generate_content_duration-refusal.json` artifact with `stage: "script"` and empties the
   candidates, so the run closes as no-content with no TTS spend and the run report names the script
   gate. Candidate text cannot carry this estimate — 20261020 planned 3968 chars and rendered 8.4
   min, 20261021 planned 4548 and rendered 17.9 — while 14 measured episodes deliver script chars at
   5.24–5.94/s, so the reuse of the slowest measured band over-predicts slightly: it never refuses an
   episode that would have cleared the floor. Since 2026-12-15 `daily-script-check` runs the same
   rendered-bytes estimate pre-render (it receives `episode_min_minutes` from `kk news generate-check
   --step script`) and writes a `floor:duration` validator error, giving `script-write-fix` one
   targeted chance to lengthen within the caps. A refusal that empties the candidates file also
   leaves the cache fingerprint matching the unchanged plan input; a rerun's `daily-qc-content`
   rebuilds the same deterministic candidate set instead of serving the empty file forever.
3. `daily-episode-duration` still measures the merged audio, and on a **pass** writes
   `30-audio/<date>_11_generate_content_duration.json` (`{measuredMinutes, minMinutes, maxMinutes,
   ok: true}`). A failing gate keeps its refusal artifact. A passing gate used to leave nothing,
   which is why the 8.4-min episode published on 2026-10-20 cannot be told apart after the fact from
   a stale stage body.

(Historical — `publish-classify` and `daily-patch-surfdash` retired 2026-12-02; the surfdash patch is `surfdash-pub patch` under `kk news publish`.) `publish-classify --fold-tail` also stopped escalating: `daily-patch-surfdash` skips with a warning
(exit 0) when the surfdash result carries no `postPath`, instead of failing. On 2026-10-21 the
surfdash `git push` was rejected (`fetch first`), classify correctly routed `partial`, and the
folded patch tail then failed the whole run — the podcast episode was live and the run read `failed`.
| Capability | Source path | Installed ID |
| ---------- | ----------- | ------------ |
| Fat skill | `plugins/kk/skills/explain-things/SKILL.md` (+ one-level `references/views.md`) | `kk:explain-things` |
| Thin slash wrapper | `plugins/kk/commands/tell-me.md` | `/tell-me` (`kk-tell-me`) |

Signature: `/tell-me [topic] [--eli5]`. The command carries routing metadata only (`allowed-tools:
["Skill"]`) and its sole operative line is `Skill(skill="kk:explain-things", args="$ARGUMENTS")`;
empty arguments forward unchanged so the skill owns conversation-topic fallback (else it stops with
a recovery instruction before creating any artifact). View selection — pseudocode / call tree /
component tree / file tree / Mermaid / diff / copyable block, with one focused HTML artifact as
last resort — lives in the skill body + `references/views.md`. No alias commands, no subagent, no
first-layer `kk` noun (F9; ADR-009 / ADR-011).

## image-gen style negative constraints (2026-11-15, task 0380, K3)

`StylePreset.negative` is rendered into the provider-visible prompt as one `avoid: …` segment. Composition order is
rendered format body → format keywords → style modifiers → optional `avoid: <negative>` → caller `extra`. Undefined
or empty negatives are omitted, so existing styles without the field keep byte-identical prompts. This is the
provider-independent fallback from task 0102: no native negative-prompt capability negotiation is introduced and
provider adapters are unchanged. The real `processGeneratorIO` path is pinned by a recording-provider regression in
`plugins/generations/image-gen/tests/image-gen.test.ts`.

## image-gen provider-neutral presets and evaluation (2026-11-15, task 0380, K3)

Format/style YAML never declares `provider`, `model`, or provider-specific options; provider/model selection belongs to
the job envelope and runner flags. `scripts/eval-style-presets.ts` accepts `--provider`, `--model`, `--candidates`,
`--work`, and `--concurrency`; defaults come from the existing `PROVIDERS` registry, evaluation work directories are
provider-namespaced by default, and each blind mapping/report records one provider/model. Use a separate candidate root
for each prompt revision and never reuse scores across providers or revisions. `--report --allow-partial` records
rejected and not-evaluated candidates without treating incomplete evidence as a pass.

`scripts/gen-samples.ts` accepts the same provider/model/concurrency controls. `assets/sample/provenance.json` records
the actual provider/model for every generated thumbnail and each README cell displays it; existing K1 samples retain
their documented MiniMax `image-01` origin. Switching providers therefore requires no preset edit and cannot silently
mix provider provenance.

## image-gen compose block + composed-card artifact (2026-10-01, task 0180, ADR-028)

Compose formats are format presets carrying a `compose` block. Schema (zod-validated in
`@gobing-ai/image-gen`):

```yaml
formats:
  - name: xhs-card
    width: 1080
    height: 1440
    compose:
      engine: text-card          # only engine shipped; unknown engine fails loud
      safeArea: 72               # px inset all [data-field] boxes must respect
      headlineMinPx: 64          # every headline starts at 1.5x this floor and steps down to it
      bodyMinPx: 36
      illustrationHeight: 640    # top band; 0 hides the band (text-only cards)
      palette: { background: '#FFFFFF', text: '#1F2328', accent: '#FF2442' }
      fonts: { headline: NotoSansSC-Bold.otf, body: NotoSansSC-Regular.otf }
```

Behavior: `compose(headline, points, role, compose, fontBytes, illustrationBytes?) -> PNG` is a
pure function (byte-identical for identical inputs, SHA-256 verified); text is typeset with the
pinned Noto Sans SC SubsetOTF fonts from `assets/fonts/` through headless Chromium (Playwright,
local, no network); overflow beyond `safeArea` fails loud naming the field. The headline fit is
measured **unwrapped** (`white-space: nowrap` during the loop) against a **shared** vertical budget
(`.text-panel` scrollHeight vs clientHeight, so headline + points must fit together) — measured
wrapped, the width check never fired and a 10-char cover headline took two lines and pushed the
bullets past the safe bottom; measured headline-only, every 4-bullet card overflowed and lost its
trailing point to the stderr remediation (2026-10-19). Non-compose formats
(`free`, `cover`, `daily-news-cover`, `illustration`) are unchanged.

Artifact: for compose formats the job returns `ImageArtifact` with `.path` = composed card PNG
and `.illustration = { path, bytes, width?, height? }` = raw provider output (written beside the
card as `<stem>-illustration<N>.<ext>`). Consumers (daily XHS stages, `xhs-pub`) read only
`.path`. Pre-spend: font cmap coverage fails loud naming field + code point;
`KK_IMAGE_DRY_RUN=1` runs the full pre-spend path (cmap check + text-only compose) without
provider spend. E2E evidence: `bun plugins/generations/image-gen/scripts/compose-e2e-artifact.ts`
(1080x1440 + SHA-256 determinism per variant); the bun-test E2E case runs in-suite on Bun 1.4.3
and skips only when Playwright's Chromium is absent.

Task 0181 (F616 R1) — text-free prompt contract: for compose formats the composed provider prompt
must stay text-free. `assertTextFreePrompt` (in `@gobing-ai/image-gen`'s compose module) refuses
pre-spend (dry runs included, before any font IO) when the prompt or any named contributor carries
a Han character, the headline, or any point as a literal substring (trimmed, length ≥ 2; numerals
and ordinary Latin words are fine), and the error names the offending segment (`the format
template`, `the style preset '<name>'`, `spec.extra`, `vars.<name>`) or falls back to `the
composed prompt`. The shipped `xhs-card` template states the text-free rule and `xhs-knowledge`
carries `negative: text, letters, numbers, Chinese characters, captions, watermark, logo`; the
daily `xhs-render` stage sends no `language` var and records each card's `illustrationPath` in
`cards.json`.

## image-gen preset canvas: exact-size gate + delivered-size recording (2026-10-02, task 0182)

Format presets declare a pixel canvas (`width`/`height` in `presets/formats/*.yaml`), but before 0182
only `aspectRatio` ever reached the provider. Task 0182 makes the declaration truthful: the declared
canvas reaches a provider that can honour it, and every written artifact records what was actually
delivered.

**Exact-size rule:** `ImageProvider.exactSize?(model, width, height): boolean` gates forwarding per
adapter and model. When the preset declares both edges and the resolved provider reports the
capability for the resolved model, the request carries `width`/`height` with `aspectRatio` omitted
(MiniMax reads width/height only when `aspect_ratio` is absent); otherwise the request keeps the
byte-identical aspect-only shape — no new validation failure for any existing preset × provider
pair. The gate runs per fallback candidate with that candidate's own model (D6: the primary's
`spec.model` never leaks to a candidate), so an exact-capable primary falling back to an aspect-only
provider records `sizeRequest: 'aspect'`. Only MiniMax `image-01` opts in today (512..2048 per edge,
divisible by 8); every other adapter keeps the default (absent method = aspect-only) until it opts
in on measured evidence.

**Delivered-size recording:** every written `ImageArtifact` records the delivered `width`/`height`,
measured from the bytes by `imageDimensions` (`src/bytes.ts` — header-only, no decode: PNG IHDR,
JPEG SOFn, WebP VP8/VP8L/VP8X; unparseable bytes return `null`, not a throw), plus
`sizeRequest: 'exact' | 'aspect'`. A declared canvas that comes back different emits
`WARN image-gen: <provider>/<model> delivered <WxH>; format '<name>' declares <WxH>`; unparseable
bytes omit the dimensions and emit one WARN instead. Both warn only — the bytes are already paid
for, and failing would delete them through the cleanup path. On the compose path the card keeps
0180's canvas assertion (an unparseable composed card still fails loud); the raw provider delivery
lands on `illustration.width/height` beside the card.

## image-gen local H3 provider (2026-11-15, task 0379, feature K2)

Robin's local Apple Silicon MLX runtime (`../gitops/apps/h3-image-mlx`, reached through its
`h3gen.sh` wrapper) is now an **opt-in** image-gen provider named `h3-local`. It reuses image-gen's
presets, prompt composition, exact-size negotiation, artifact recording and D6 fallback instead of
forking a second generator plugin — the runtime is a Python venv, so the adapter's transport is
spawning the wrapper (`src/providers/h3-local.ts`, the codex-cli precedent).

**Selection is never automatic.** `h3-local` is a member of `NEVER_AUTO` and stays out of
`AUTO_ORDER`: a render costs 3–28 minutes of wall time, and its real readiness (venv, 49 GB of
weights, a mounted external volume) is not env-expressible. `H3_IMAGE_MLX_BIN` only says where the
wrapper is; `isAvailable()` performs no subprocess or filesystem probe. Pin it with `--provider
h3-local` or `IMAGE_GEN_PROVIDER=h3-local`, and keep the cloud defaults until the K2 rollout gates
pass.

**XHS rollout (2026-11-16).** Fresh same-brief rehearsals passed the text-free and composition
gates: XHS rendered in 315 s (768×1024 illustration → 1080×1440 card), and the background cover
rendered in 268 s at exact 1344×576 and won the blind comparison. `kk-daily-ai-voice2` now pins
`xhs_provider: "h3-local"` / `xhs_model: "h3"` with `xhs_fallback: "true"`; rollback is
`minimax` / `image-01`. The consolidated `kk news` path takes the same explicit opt-in from the
machine-local `workflows.kk-news-generate` config, not a new compiled default. The retired
`kk-daily-ai-voice` workflow stays behaviorally frozen on MiniMax, and the cover pin also stays
`minimax` by default.

**Daily H3 routing (0540).** In `workflows.kk-news-generate`, set both `cover_provider` and
`xhs_provider` to `h3-local` for a fully local edition. Each pin independently selects model
`h3` and omits fallback even with a stale `"true"` or provider list. A mixed profile keeps
the other route's configured provider, model and fallback. The launch and stage logs report
`h3-local/h3 fallback=off` for local routes. Generic image-gen selection is unchanged.

The cover pin also applies to `--inline-illustrations` when enabled. A blank
`cover_ref_provider` leaves the reference override disabled. A conflicting reference provider
or model is pinned to local H3 for the attempt and any text-only retry. Restore the previous
workflow settings to roll back, including reference and fallback overrides. See the example
in `plugins/kk/config.example.yaml`.

**Daily H3 resume (0545).** The local cover and episode card stages retain per-scene
`art-cache/` records beside each review directory. The raw digest covers the source, role,
scene, reference bytes, framing, model and shipped art direction. The derived digest also
covers copy, geometry, composition assets and review contract. Set
`KK_DAILY_VISUAL_REVIEW_VERSION` when changing an offline rubric. The executable digest is
included automatically. Only the stage sets `KK_DAILY_CARD_REUSE`, a process-local JSON
object with a verified raw path and SHA-256 for copy-only composition.

On resume, a validated rejection permits one correction against the original scene.
A second rejection stays withheld. An interrupted correction without a complete output
requires reconciliation. See [local recovery](design/daily-h3-visual-review.md#resuming-local-artwork-0545).

**Daily H3 visual review (0544).** Cover, episode cards and optional figures each keep a
`review/` inventory, requests, receipts and a report under their output directory. An offline
reviewer can supply a sibling `*.decision.json` or run as `KK_DAILY_VISUAL_REVIEWER` (absolute
executable, one JSON stdin/stdout exchange per layer). Replay with
`bun plugins/kk/scripts/daily-visual-review.ts WORK_DIR YYYYMMDD`.
Only matching accepted reviews admit local images. Missing, malformed, pending and rejected
groups are omitted independently. `30-variants/artwork.json` records withheld reasons and
binds variant and accepted file hashes for freeze. A daily video using reviewed artwork needs
`32-video/<date>_video.mp4.artwork.json` from video-gen. It binds the MP4 to the ordered
cover and card hashes. A missing or stale receipt withholds all dependent video variants.
Re-render the video against the approved artwork to restore them. Existing safety checks still apply.
See [local review and release](design/daily-h3-visual-review.md#local-review-and-release-0544).

**Daily visual review policy (0574).** `workflows.kk-news-generate` declares
`visual_review_mode` (`offline` or `gemini`), `visual_review_executable`,
`visual_review_model` and `visual_review_limit_usd`. Explicit config wins; the legacy
`KK_DAILY_VISUAL_REVIEWER` executable applies to offline mode only, and an API key alone never
selects `gemini`. Without an executable, offline review preserves human `*.decision.json`
precedence. Launch and direct-generation ingresses resolve the policy through
`resolveDailyReviewPolicy` in `@gobing-ai/kk-core` and refuse exit 5 before work when the
executable is not an absolute existing file, the gemini credential (`GOOGLE_API_KEY` or
`GEMINI_API_KEY`) is absent, or the gemini `visual_review_limit_usd` is not positive. Missing
setup names carry no credential value, `--dry-run` writes nothing, and `--skip-review` is
independent. The resolved policy is pinned in `schedule-receipt.json` (`reviewPolicy`, redacted
without the executable path), stage review receipts/reports, and the run's `.review-policy.json`
state read by review stages and recovery replay. A changed revision is refused pending explicit
reapproval with `review-policy-approval.json` containing `{"revision": "<current>"}`.

**Gemini visual reviewer adapter (0575).** In `gemini` mode the configured executable may be
`plugins/kk/scripts/daily-gemini-review.ts`. It reads the pinned `.review-policy.json` state path
handed to it as `KK_REVIEW_POLICY_STATE` and sends Gemini 3.1 Flash-Lite one structured-output
`generateContent` request (no provider tools; base URL overridable with `GOOGLE_BASE_URL`; the
approved image root is the state file's directory) containing only re-encoded bound pixels without
metadata, allowlisted role/order/checks/count/headline/facts, and for final cards the
hash-verified ordered deck thumbnails. Local files, paths, bindings and credentials never leave
the host. Missing consent, invalid setup, stale or altered bytes, malformed regions, extra or
duplicate checks and contradictory outcomes stay `pending`; explicit failures stay `rejected`.
Per-request timeout and deadline are tuning overrides (`KK_REVIEW_REQUEST_TIMEOUT_MS`, default
60 s; `KK_REVIEW_DEADLINE_MS`, default 560 s via `KK_VISUAL_REVIEWER_CLIENT_TIMEOUT`).

**Review attempt ledger and decision reuse (0576).** Each edition owns a redacted
`review-ledger.sqlite` (Bun SQLite, independent of attempt ID). Decision identity (`decisionKey`)
covers role, image bytes and crop, ordered deck when relevant, source bindings, checks, prompt,
model, policy revision and adapter revision; `daily-visual-review` signs it into each request and
receipt and revalidates it in `inspectArtwork`. Before network I/O a short immediate transaction
reserves the request's worst-case billed cost and attempt, coalesces concurrent active claims,
and aborts with `cost-ceiling-reached` when the configured bound is unavailable or reached.
Transient timeouts, 429 and 5xx retry at most twice (three total attempts per request, shared
across restarts) with bounded jitter and `Retry-After` inside the caller deadline; authentication
failures, invalid output, lost responses and budget exhaustion stop without retry and keep
ambiguous charges reserved with explicit unknown usage. The ledger stores no credentials,
paths or payloads. Identical accepted replays make zero calls; changed bytes, deck order,
bindings or reviewer policy invalidate only affected evidence. Render identity in
`daily-artwork-cache.ts` excludes reviewer policy and review version, so a policy change never
re-renders artwork alone.

**Artwork delivery status (0579).** Audio delivery and artwork completeness are independent
outcomes (ADR-075). `daily-bundle-variants` freezes the enabled cover, social image and ordered
card intent from the plan files before filtering (zero requested cards is valid) with each asset's
acceptance, sha256 and withheld reason in `30-variants/artwork.json`; the freeze binds that
snapshot to `parentRunId`, the frozen bundle digest, reviewer revision and original episode
identity, and writes the separate versioned `4-publish/artwork-status.json` atomically. The frozen
bundle bytes stay untouched; a missing legacy record reads `unknown` with `source: missing` and
never enqueues. States are `partial | verifying | complete | exhausted`, tracked with
`attempt`/`maxAttempts` (3), `dueAt` (15 minutes after a partial record), age and `nextAction`
(`reconcile-artwork`, `verify-artwork`, `operator-action`, `none`); records are the durable due
input for delayed single-episode repair (0580). `kk news report` includes the bounded `artwork`
object on stdout and an `## Artwork` markdown section when a record exists; `kk news digest`,
`/api/workflows/kk-news-generate/runs/<id>/results`, `/api/days/<day>`, `GET /api/desk/items/<id>`
(publish summary), Publish Center and the daily console show the same reason, next action, age and
retry state. Only accepted assets ship; unsafe audio stays blocked by the safety gate, while
safety-cleared audio may publish with artwork `partial`.

**Podcast artwork reconciliation (0580).** Late review of one explicitly identified episode uses
`podcast-pub` operation `reconcile-artwork` under a Spur-owned recurring reconciliation step
(`plugins/kk/workflows/kk-artwork-reconcile.yaml`, scheduled by `.spur/config.yaml` job
`kk-artwork-reconcile` every minute; the job passes workflow var `queue:
.works/kk-news-generate/artwork-repairs.json` and the workflow var defaults to empty). The step
reads ONLY an explicit enrollment queue
(`{schemaVersion:1, records:[{edition, workDir, parentRunId, itemId, guid, url, revision,
title?, datePublishedMs?, expectedItemRevision?, approved:{cover?,social?,cards?}}]}`; no historical
scan) and claims each item + revision under a store-backed per-item lease. Before any provider write
it rechecks the 0579 eligible record (`partial`, due), edition/parent binding, frozen bundle
digest, review revision (new revision requires the matching `review-policy-approval.json` marker),
safety evidence (`pass` with matching episode variant digest) and approved asset hashes against the
frozen snapshot. The plugin verifies provider GUID, canonical URL, title/date identity, reuses the
hash-keyed uploads memo, requires every approved upload to succeed before any public mutation, and
writes a partial patch containing only changed owned keys (`image`, `_microfeed.seo.social_image`,
`content_html` with exactly one `kk-cards` region replacing any incomplete/duplicate owned region).
It re-reads fresh and compares the item digest immediately before PUT (no server ETag assumption;
exclusive writer guarantee is the per-item lease), preserves surrounding HTML, article link, audio
attachments, date, title, GUID and all other metadata/SEO/iTunes fields, never creates an episode or
fans out to another episode/channel, and reconciles an uncertain/lost PUT response by a readback GET
before any retry (a readback already carrying the expected owned state is success). Outcomes are
`reconciled | unchanged | verifying | conflict | retryable | uncertain`; conflicts stop the record as
`exhausted`/`operator-action` without writing, while retryable/uncertain attempts reschedule after
1, 5 and 15 minutes (initial attempt plus three retries; `attempt`/`maxAttempts` 4) and then surface
`exhausted`. Success updates the 0579 record (`verifying`, accepted assets, `reviewerRevision`) and
persists `4-publish/artwork-repair.json` carrying expected hosted assets (cover/social/card URLs,
sha256, mime, ordered cards and region hash), write confirmation (`performed`, `confirmed`,
`confirmedBy`, `effect`) and API readback evidence for public verification (0581). Generic
`patch-cards` and `patch-article-link` behavior is unchanged.

**Public artwork verification (0581).** `verifyPodcastArtwork` in
`plugins/publishings/podcast-pub/src/public-artwork.ts` treats an API acknowledgment as non-proof of
public visibility. It runs on the initial publication path (`publish` with `verifyPublicArtwork:
true`, which `publish-matrix` injects for a podcast target when the frozen
`4-publish/artwork-status.json` record exists) and on delayed repair (the `kk news reconcile-artwork`
payload sets `verifyPublicArtwork: true`). Every GET is credential-free (no Authorization/Cookie
headers, URL credentials refused), cache-aware (`Cache-Control: no-cache` and `Pragma: no-cache`
request headers), bounded (3 redirects, 5 s timeout, 2 MiB page, 5 MiB image) and restricted to
approved public origins — the expected canonical/asset URLs' origins or an explicit `approvedOrigins`
list — enforced on every manual redirect hop (cross-origin and excessive redirects stay partial). It
checks canonical link/`og:url`/GUID/item-id identity, the episode cover image, exactly one matching
`og:image`, exactly one ordered `kk-cards` region whose image URLs match the frozen card order (and
no region when zero cards were requested), decodes PNG/JPEG bytes, rejects default/channel images,
placeholders, HTML masquerading as images and missing reachable assets, and compares each expected
asset URL's sha256 with 0580's expected hosted hash (and the canonical card region hash when
present). Unknown transformations, missing expected hashes, wrong bytes and undecodable responses
stay `partial`. One call produces one structured observation (`observedAt`, `status:
complete|partial`, `canonicalUrl`, per-check booleans, discrepancy codes/details and per-asset
observed hashes); verification retries are separate from writes and run only on the existing
`kk news reconcile-artwork` due schedule. A repair result with a partial observation keeps the 0579
record `verifying`/`verify-artwork` with a bounded `dueAt` (1/5/15 min, then `exhausted`); a complete
observation marks it `complete`/`none`; the next due pass sees the item already reconciled and
performs zero PUTs/uploads (never repeating a confirmed write for edge-cache lag). The due step
persists the last `verification` observation and bounded `verificationHistory` (up to 16
observations with mismatch details and times) in `4-publish/artwork-repair.json` as the structured
record handed to 0582.

**Cloud review pilot gate and rollback (0583).** The implemented operator keys remain
`workflows.kk-news-generate.visual_review_mode` (`offline` default, `gemini` opt-in),
`visual_review_executable`, `visual_review_model` (default `gemini-3.1-flash-lite`) and
`visual_review_limit_usd` (positive hard ceiling in `gemini` mode; see `plugins/kk/config.example.yaml`
and `resolveDailyReviewPolicy`). `kk news generate --dry-run` prints the redacted `reviewPolicy`;
`kk news report --work-dir <dir>` emits the bounded `artwork` object and `## Artwork` section while
`kk news digest`, Board `/api/workflows/kk-news-generate/runs/<id>/results`, `/api/days/<day>`,
`GET /api/desk/items/<id>`, Publish Center and the daily console show the same artwork state; and
`kk news reconcile-artwork --queue <explicit-enrollments.json>` runs the bounded 0579–0581
repair/verify due step. The pilot decision table in
[design/daily-review-recovery.md § Proof and rollout](design/daily-review-recovery.md#proof-and-rollout)
gates opt-in activation: the same cleared labeled set compared under `offline` and `gemini` policies,
zero critical false accepts, no lower known-good acceptance than offline, no overlapping local
generation, no host memory alarm (`kern.memorystatus_vm_pressure_level` normal where exposed, swap
growth ≤ 256 MiB, peak RSS ≤ 1 GiB), completion inside the configured workflow deadline and at most
USD 0.05 per reference day across the 17-review workload (5 cover views + 12 card checks, counting
all billed retries and unknowns); any missing measurement or failed target yields HOLD. Paid calls,
the hard ceiling and activation each need separate operator approval; there is no automatic rollout
or new runtime API/scheduler surface. Explicit rollback switches `visual_review_mode` to `offline`
(or leaves reviews pending) under host admission: a changed pinned revision refuses exit 5 until
`review-policy-approval.json` names the offline revision, and pending repairs
(`4-publish/artwork-status.json`, repair state/queue), review evidence (`review-ledger.sqlite`,
receipts) and the 0577 local generation host lease policy stay intact with zero remote calls. L5
(`design/daily-h3-visual-review.md`) remains the offline baseline. Retained rehearsal evidence:
`.spur/run/0583-pilot-rehearsal.md` and `.spur/run/0583-pilot-rehearsal.json`.

**Daily scene evidence (0543).** `daily-editorial-render` writes `23-cover/<date>_07_scenes.json`
(version 1) with the frozen headline, history dates and ordered `cover` / `card-NN` records. Each
records the role, framing, subject, source IDs, evidence hash, change, uncertainty, visible object,
action, relation, comparison reason and blocking decision. Optional `visual` on a master cover object
or item card carries `object`, `action`, `relation` and a `change` excerpt copied from the admitted
title or body. Older subjects use a lexical approximation and the source title. This checks evidence
and common paraphrases, without claiming semantic or pixel validation.

Compare seven prior calendar dates newest first. Prefer a live sibling over `_archive/YYYYMMDD`
on a tie, then the first matching scene in plan order. Missing history is `cold-start`.
Normalize common verbs and object synonyms and ignore lighting terms. A framing change on the
same source can explain a `role-reprise`. Repeated detail scenes block as `repeat-series`.
A recent match blocks as `repeat-recent` unless `visual.followUpOf` names the latest matching date
and a changed verbatim excerpt supports the follow-up. Removed evidence and unsupported excerpts
block before rendering or cache reuse. Older briefs and plans without a scene record stay readable.

Only configured cover references use the existing bounded acquisition path (5 seconds per fetch,
5 MiB image cap). Match the admitted source URI and verify image magic. A cached image also needs
the selected SHA-256 from that scene. Record the provider, model, source ID, digest and reason when
available. A disabled, stale or failed reference retains the sourced text scene on the pinned route.

**Daily crop geometry (0542).** The cover brief and individual episode cards may carry
`focalBounds` as a normalized raw-image rectangle `{x, y, width, height}` with origin at
the top left. Include the entire silhouette and both ends of a comparison. A 1344×576
cover must clear the 2.35 and square crops and leave 12 px above the episode label.
The separate 1200×630 social card uses its own vertical margins. The compositor moves
art up by at most 20% of canvas height. Out-of-bounds evidence blocks rendering.
Missing bounds use an expected central envelope. This does not detect objects in pixels.

Episode cards use the cover's lighting preset and show emblem, an indigo panel and white
type. Only the 1080×880 art band is cropped. The renderer uses the delivered dimensions,
keeps the focal region between y=112 and y=864, and rejects impossible crops or frozen
copy overflow. Generic XHS cards retain their original format and overflow policy.

**H3 admission (0541).** `kk news generate` reports the local image estimate and refuses
launch with exit 5 if it exceeds `--timeout-ms` (default 13,500 s). The estimate reserves
287 s for each local cover, another 1,666 s for an enabled reference attempt, and 319 s per
local card or inline figure (two figures when opted in). It doubles that subtotal for one
repair per asset. This is an image-only estimate. Leave room for the queue and other stages.

Before spending, the H3 provider checks the executable wrapper and `bin/h3-image-mlx` in
`H3_VENV`, the readable tokenizer and nonempty safetensors in `diffusion_models`,
`text_encoders` and `vae` under `H3_MODELS_DIR`. The wrapper's adjacent settings supply
missing paths, then the defaults are sibling `.venv` and `models`. Each staging and output
volume must permit a probe write and have at least 64 MiB free. Missing prerequisites fail
image generation (exit 1) with a named remedy. The probe never fetches weights.

Processes sharing the local temporary directory serialize H3 calls through a SQLite write
lock. The worker monitors a control pipe and stops its group if the caller dies. Admission
also waits for a recorded surviving process group to exit before reusing the GPU.
`H3_LOCAL_QUEUE_MS` defaults to 120,000 ms.
`H3_LOCAL_TIMEOUT_MS` defaults to 1,800,000 ms per render. Timeout, SIGTERM and SIGINT
stop the wrapper process group. Configure these values in the image-gen plugin environment.

**Local generation host admission (0577).** VoxCPM and H3 share one owner-only (0600) per-user
host lease under the OS cache root (`kk/local-generation.lease`), independent of cwd, TMPDIR,
worktree and direct stage invocation. `withLocalGenerationLease` in `@gobing-ai/kk-core` records
boot id, owner start identity, heartbeat and the heavy child's process-group identity; dead
ownership is reclaimed only after the recorded group is proven gone, PID/PGID reuse is checked by
boot and start identity, never by a stale PID, and unknown ownership or an expired wait fails
closed. H3 acquires before spawning its guarded wrapper group and preserves the SQLite queue
timeout plus group marker; VoxCPM acquires before lazy worker creation, reuses the grant across
resident requests, and releases only after the child group is reaped (including cancellation and
failed startup). The lease is not held over remote or network waits. Failures carry structured
`local-generation-contention`, `local-generation-timeout`, `local-generation-unknown-ownership`
or `local-generation-group-active` reasons for recovery classification (0578). Owner liveness follows
boot id plus process-start identity, so a frozen owner heartbeat never justifies stealing a live
lease; an expired waiter fails closed instead. Bounded waits
default to 120,000 ms; H3 overrides with `H3_LOCAL_QUEUE_MS`, VoxCPM with
`KK_LOCAL_GENERATION_LEASE_WAIT_MS`. Tests (only under `NODE_ENV=test`) pin `KK_LOCAL_GENERATION_LEASE_PATH` at a
disposable fixture path; the override is never an operator setting.

**Sizes.** `exactSize()` accepts only canvases H3 can render (multiples of 32 within 256–4096), so a
preset declaring a legal canvas forwards `width`/`height` unchanged (`xhs-card`'s 1080×1440 does
not qualify and keeps the aspect path). An aspect-only request is translated to a 1024-short-side
canvas snapped to the same grid; an unparseable ratio falls back to 1024×1024. H3's `--seed`
defaults to 42, so a run is reproducible only by leaving it alone. A style's `negative` reaches H3 the
same way it reaches every other provider — as the composed `avoid: …` prompt segment (K3, 0380) —
because H3 has no native negative-prompt parameter to negotiate; both are documented limits, not
bugs.

**Failures stay actionable.** Timeout and non-zero exit raise with the wrapper's stderr tail, which
the D6 classifier reads as `transient`/`unknown` and therefore can fall back on; a run that exits 0
without writing its output is an explicit `no output` error rather than empty bytes. The temp
output is removed on success and on failure, and a timeout kills the wrapper's whole process group
so an orphaned Python render cannot keep holding the GPU.

## Repository workflow discovery

Workflow files: `plugins/kk/workflows/` is canonical. `.spur/workflows` is a relative symlink to
`../plugins/kk/workflows`; existing workflow paths remain valid and Settings → Workflows discovers
the plugin definitions via the project layer. The retired `feature-verification` wrapper (removed
with spur's script-absorption/lifecycle upgrade, ADR-142, live in @gobing-ai/spur@0.4.18) is gone:
feature verification runs through the bundled `feature-lifecycle` FSM — entering `verifying` executes
`spur feature verify <id>`, resolving SDLC action `check-feature` → `bun run spur-check-feature`
(fast `spur-check` gate plus `test:heavy`) — and records a receipt bound to `feature-lifecycle`, never to
a project workflow of that name.

## MCP tool registration surface — shipped (B8; task 0428; B81 0590 write job tools)

Spur's embedded MCP server reads two declarative surfaces here; `kk` owns neither the transport nor
the schemas (upstream `spur-new` 1447). An exposed name is `<namespace>_<name>`, where the namespace
comes from `plugins/kk/plugin.json` (`kk`). ADR-062 keeps the original four verbs read-only; ADR-076
adds the three generation-job write tools and still bars publishing, store and vault writes.

### `plugins/kk/mcp-tools.yaml`

Strict `schema_version: 1` manifest; unknown keys are rejected upstream, so `inputSchema`/`shell`
do not exist.

| Key | Type | Required | Description |
| ----- | ------ | ---------- | ------------- |
| `schema_version` | `1` | yes | Only accepted value |
| `tools[].name` | string (`^[a-z][a-z0-9_]{0,47}$`) | yes | Exposed as `kk_<name>` |
| `tools[].description` | string | yes | Shown in `tools/list` |
| `tools[].annotations` | `{readOnlyHint, destructiveHint, idempotentHint}`, all three booleans | yes | Meets the client's confirmation heuristics |
| `tools[].params` | `Record<param, {type: string\|number\|boolean, description?, enum?, default?, required?}>` | no | Typed allowlist; arguments are stringified before spawn |
| `tools[].command` | string[] | yes | Fixed argv prefix |
| `tools[].args` | `Record<param, string[]>` | no | Per-param argv fragments, appended in declaration order; a `{value}` must be a whole element (`--days={value}` is invalid) |
| `tools[].output` | `json` \| `text` (default `text`) | no | `json` parses stdout; a non-zero exit becomes a tool error carrying the stderr tail |
| `tools[].timeoutMs` | number (1000–120000, default 30000) | no | Per-call timeout |

Shipped tools — `output: json`, `command` on checkout source (`bun apps/cli/src/index.ts … --json`),
so this is a checkout-only surface. The original four carry `readOnlyHint: true` and no `effect`; the
three job tools (B81 0590) carry `effect` (`write`/`read`), annotations and a timeout:

| Tool | CLI verb | Effect / annotations / timeout | Params |
| ------ | ---------- | -------- | -------- |
| `kk_plugin_status` | `kk plugin status` | read-only, no `effect` | `kind` (enum `ingestion\|generator\|publish`) |
| `kk_store_stats` | `kk store stats` | read-only, no `effect` | `days` (number) |
| `kk_wiki_query` | `kk wiki query` | read-only, no `effect` | `prompt` (string, required), `limit` (number) |
| `kk_wiki_context` | `kk wiki context` | read-only, no `effect` | `topic` (string, required), `depth` (number) |
| `kk_job_submit` | `kk job submit --agent` | `write`, `readOnlyHint:false`, `destructiveHint:false`, `idempotentHint:true`, 30000 ms | `kind` (`voice\|image\|video-gen`, required), `key` (required), `text` (required, 1–1024 chars), optional `engine`, `voice`, `route` (`cover\|card\|figure\|desk`), `format` (`free\|xhs-card\|editorial`), `audio_job`, `image_job` |
| `kk_job_status` | `kk job status --agent` | `read`, `readOnlyHint:true`, `destructiveHint:false`, `idempotentHint:true`, 30000 ms | `kind` (`voice\|image\|video-gen`, required), `job_id` (required) |
| `kk_job_cancel` | `kk job cancel --agent` | `write`, `readOnlyHint:false`, `destructiveHint:true`, `idempotentHint:true`, 120000 ms | `kind` (`voice\|image\|video-gen`, required), `job_id` (required) |

A verb that exits 1 to report a finding (`kk wiki lint`) cannot be a manifest tool: the finding
list is lost to the stderr-tail error. With no configured vault the two wiki tools return an
uncaught `ENOENT` stack-trace tail.

### Workflow opt-in (`metadata.mcp`)

| Key | Type | Description |
| ----- | ------ | ------------- |
| `metadata.mcp.expose` | `true` | Exposes the workflow as a tool named from the workflow name: `kk-storm-research` → `kk_kk_storm_research` |
| `metadata.mcp.params` | `Record<var, {type, description?, enum?, required?}>` | Typed var allowlist; no `default` key exists, and undeclared vars keep their YAML defaults |

Workflow annotations are fixed upstream at write + non-idempotent and are not overridable per
workflow. Shipped opt-ins: `kk-storm-research` (`topic` required, `maxResults`, `fixture`),
`kk-smart-seo` (`options_file` required), `kk-collect` (`limit`, `last30days_topic`,
`horizon_hours`). Path, plugin-selection and engine vars (`work_dir`, `input_file`,
`plugins_path`, `render_script`, `ingestion_plugin`, `generator_plugin`, `stamp`, `__*`) are never
declared.

## publish-matrix stages: plan | check | send | classify | bundle | rss-gate | wait-until (2026-10-22, tasks 0321–0327, ADR-043)

The shipped `article|news publish-plan|publish-check|publish-send|publish-settle|publish-report`
verbs are the named-flag operator surface for these stages; the `kk stage run publish-matrix-*`
spellings below remain compatibility routes.

`kk stage run publish-matrix-*` — new stages, not a new noun (ADR-037 inventory
unchanged), dispatched from `apps/cli/src/publish-matrix-stage.ts` through
`apps/cli/src/commands/stage.ts` the same way `itc-*` is. Module: `apps/cli/src/publish-matrix.ts`
(`BundleSchema`, `PublishPlanRowSchema`, `PublishPlanSchema`, `targetId`, `planPublishMatrix`,
`checkPublishMatrix`, `sendPublishMatrix`, `classifyPublishMatrix` + `runPublishMatrixClassify`,
`runPublishMatrixBundle`, `runPublishMatrixRssGate`, `runPublishMatrixWaitUntil`).

**Preset extension (optional-only).** `PublishPresetTargetSchema` gains `id`, `operation`,
`variant`, `tier` (0–3, default 3), `window` (`after-generate`|`cn-peak`|`overseas-rss`, default
`after-generate`), `mode` (`off`|`dummy`|`draft`, default `draft`), `required` (default false) and
`options`. Every field is optional, so the shipped itc presets still validate and every itc target
still keys by plugin name. `mode` is closed over `off|dummy|draft|live`. Since ADR-022's
2026-11-12 amendment the preset **does** carry live consent: `daily-ai-voice.json` ships every
enabled row as `live`, a channel opts out with `mode: "off"`, and `--live-channels` still promotes a
single row for an ad-hoc window. A preset row that says `live` is what a scheduled run publishes.

**shipinhao 音频 is in that live set by default (2026-11-16).** The `shipinhao-pub` / `audio` row of
`daily-ai-voice.json` ships `mode: "live"` with `options: { collection: "每日AI乱炖" }` — the matrix
merges target `options` into the payload's `metadata`, which is where the plugin's 合集 selector reads
it. Two knowledge points make that row work: the payload is built through `ContentSchema`, so the
variant's top-level `options` block (`audioFile`/`coverPath`) is **stripped** and the plugin must fall
back to `metadata.audioFile` / `metadata.coverImage`; and the 音频 form **refuses to submit without a
封面** (「请上传封面」), so a cover is mandatory rather than optional on that surface. The row is
`tier: 1`, `required: false` — a shipinhao session lapse fails that row without failing the window.

`targetId(row)` = `id` ?? `${plugin}.${slug(operation)}` ?? `plugin`; the slug keeps CJK and maps
whitespace and `/` to `-`, so voice3's four xhs operations and two wechatmp operations get distinct
receipt/payload keys while itc rows keep their plugin key (feature G211 adopts this key).

**Content-type generalization (0364).** One schema carries both content types. `BundleSchema` gains
`contentType` (string, parsed default `news`) and optional `title`; `episode` becomes optional;
`schemaVersion` stays `1` because every change is additive or a relaxation, so a legacy bundle still
parses and the stage writers keep their bytes. Code that needs `episode`
(`runPublishMatrixRssGate`, podcast rows in `planPublishMatrix`) fails with an actionable error
naming the field instead of a `TypeError`. `PublishPlanRowSchema` gains `transport`
(`fanout` default | `browser`), `metadata` (record, forwarded to the shared `sendRows`) and
`modeSource` (`flag` | `config` | `preset`). `modeSource` is written only by the named
`publish-plan`, whose `applyChannelModes(preset, channels, liveChannels)` applies
`content_types.<type>.channels` (`<plugin>/<variant>` key beats `<plugin>`), records excluded rows in
`excluded[]` with reason `mode off (config)`, and rejects a key matching no preset row (exit 2,
nothing written). An effective config/preset mode of `off` vetoes `--live-channels`; named disabled
rows stay excluded instead of being promoted. `kk stage run publish-matrix-plan` does not read `channels`.

**HITL/2FA draft lock (2026-12-23).** `planPublishMatrix` / `applyChannelModes` keep the
platform-console-gated rows in `draft` mode even when `--live-channels`, a live `content_types`
mode, or a preset `mode: live` names them: `substack-pub` (email verification code),
`wechatmp-pub` / `wechatmp2-pub` (console verification / profile gate), `infoq-pub` (platform
review takedowns observed 2026-12-23 on three recent ITC posts), and `weibo-pub` with
`operation: article` (Geetest captcha on `下一步`). Their approval is `none` and a live token does
not make the row required; the workflow leaves the saved draft for the HITL step to promote.
`weibo-pub` `post` rows are unaffected (the daily social rail still publishes live).

**`publish-matrix-plan <workDir> --bundle <bundle.json> --preset <slug> --window <w> [--channels a,b] [--live-channels a,b] [--dummy]`**
writes `4-publish/plan.<window>.json` and `4-publish/payloads/content.<id>.json`, and appends a
`planned` line per row to `4-publish/publish-events.jsonl`. One row per preset target in that window
with `mode != off`:

```jsonc
{ "id": "xhs-pub.写长文", "plugin": "xhs-pub", "operation": "写长文", "variant": "article",
  "tier": 2, "window": "after-generate", "mode": "dummy", "required": false,
  "approval": "none", "status": "planned", "profile": "article",
  "payloadPath": "4-publish/payloads/content.xhs-pub.写长文.json", "payloadDigest": "<sha256>" }
```

Plan-level fields: `schemaVersion`, `window`, `bundleRunId`, `parentRunId` (bundle
`parentRunId`, else its `runId` — receipts bind to a run either way), `presetName`, `presetDigest`.
Payload build (task 0330): variant `Content` + `metadata.operation` + the operation-native mode
fields + `metadata.publishStatus` (`live` → `public`, else `draft`) with the row's `options` merged
underneath, so an option can never flip the row's mode. Mode keys are plan-owned: a preset `options`
entry carrying `publishStatus`, `published`, `status`, `skip_review` or `auto_publish` is refused
(exit 1) rather than overridden, and contradictory inherited keys (`publishStatus`, `published`,
`status`) are deleted from the merged metadata before the plan's own fields are written — a draft
row cannot inherit a variant's live-looking frontmatter. Native fields per plugin: `surfdash-pub`
gets `metadata.published` false/true, `podcast-pub` gets `metadata.status` `unpublished`/`published`
(matching its mapper and its legacy published default for direct calls); every other plugin keeps
reading `publishStatus`. Every planned row also carries additive `variantPath`/`variantDigest`
(0331 R1): the resolved source variant and its sha256 at plan time, so the reviewed-bytes binding
survives from bundle to plan to send. Draftless API short-post transports (`x-pub` post, `threads-pub` post) fail
on an explicit `publishStatus: draft` before the credential lookup and fail closed on any unknown
value; absent keeps the legacy live-only direct-call behavior (weibo-pub post already refuses
without `public`). `approval` is `required` for a live row — recorded, not enforced (the
workflow's pause node and the future console own that). Payload variant lookup is
`${variant}@${plugin}` then `${variant}`, so generate can ship channel-specific copy without a
preset change. The plan fails (exit 1, naming the target) on: an unknown preset slug, a preset row
carrying `mode: live`, a `--channels`/`--live-channels` token the preset never lists, a live
promotion the window does not list or that lands on a `dummy` target, `--dummy` combined with
`--live-channels`, a missing or digest-mismatched variant, a variant that is not valid Content, a
preset target with no `variant`, a preset target whose `options` carry a mode key, and two rows
resolving to the same id. Reviewed platform exclusions (0331 R4) drop every row of an excluded
destination before any mode/payload work: `bundle.safety.excludedPlatforms` identifiers map through
a `PLATFORM_EXCLUSIONS` table (content-safety platform names → preset plugin ids, e.g.
`xiaoyuzhou`/`apple-podcasts` → `podcast-pub`, `wechatmp` → `wechatmp-pub`) or match a preset plugin
id directly; an unknown identifier is a typo in the safety verdict and fails instead of silently
planning nothing. Evidence binding at plan time (0331 R1/R3): when the bundle carries `safety`,
every non-dummy row's variant key must be listed in `safety.variants` and must still hash to its
reviewed sha256 — an uncovered or edited variant refuses the plan; with no `safety` at all only the
dummy-capable bundles plan as before (live rows of an old bundle without evidence still refuse at
the evidence gate). The shipped migration preset keeps draftless short-post rows
(`x-pub post`, `weibo-pub post`, `threads-pub post`) `dummy` — launching them live requires an
explicit preset edit plus a `--live-channels` token, never an implicit promotion.

**Bundle contract (consumed here, produced by 0324):**

```jsonc
{ "schemaVersion": 1, "runId": "…", "runDate": "YYYY-MM-DD", "parentRunId": "…", "runs": [],
  "episode": { "title": "…", "guid": "…" },
  "variants": { "article": { "path": "variants/article.json", "sha256": "<sha256>" } },
  "safety": { "status": "pass", "digest": "…", "excludedPlatforms": [],
              "variants": { "article@x-pub": "<sha256>" } } }
```

`path` resolves against the bundle file's own directory and must match `sha256`; each entry parses
as kk-core `ContentSchema`. `safety` is additive (0331 R2/R3): the nested safety machine's
final-variant verdict, attached verbatim by the freeze; `variants` maps bundle variant keys to the
reviewed sha256, so a variant edited after review no longer matches, and `block` is deliberately
unrepresentable in the schema — a blocked variants review never freezes into a real-capable bundle.

**`publish-matrix-check <workDir> --window <w>` | `--preset <slug> --all-windows`** probes each
plugin's `check` entry (the shared `probePlugin` seam, same env injection and redaction as
`itc-check-targets`). The window form probes the distinct plugins of the plan's **non-dummy** rows
and writes `4-publish/check.<window>.json`; the preset form needs no plan — it probes the distinct
plugins of every `draft` row across **all** windows of the preset and writes
`4-publish/check.preflight.json` with `window: "preflight"`, because at generate time the bundle the
plan needs does not exist yet (task 0325). Both shapes are
`{schemaVersion, window, plugins:[{plugin, ok, reason?, detail?}]}`, where `reason` is `login-required` or
`unconfirmed` on a probe refusal, and both are warn-only: a refusal is printed and recorded and the stage exits 0; an empty probe set
passes and prints `no probes`. The one fatal case is the preset form naming a plugin that is not
installed — that is invalid preset data, not a runtime refusal. This replaces the hard-coded
`wechatmp-pub xhs-pub` probe list (feature G15 T-c); voice2's own node is unchanged.

**`publish-matrix-send <workDir> --window <w> [--retry] [--tier <n>]`** dispatches in tier order.
Before any dispatch (0331 R5) it revalidates every pending non-dummy row: the payload must still
hash to the plan's `payloadDigest` and the row's source variant to its `variantDigest` — a payload
or variant edited while the run sat at the `send-confirm` pause throws before any transport spawn
("changed after the plan was frozen" / "changed after the freeze"), naming the row and the re-run to
do. Tier 0 is the publication contract: serial and first, because later payloads may link it. When `podcast-pub` succeeds earlier in Tier 0 with a real (non-dummy) `https://` `metadata.imageUrl` (and `url`), `sendPublishMatrix` injects `metadata.coverImage` (and `metadata.podcastUrl`) into `surfdash-pub`'s resolved Tier 0 payload (`4-publish/payloads/content.<id>.resolved.json`) so the site article reuses the podcast CDN image URL. The
blocking rule is per payload, not per tier (2026-11-12 amendment): a failed tier-0 row fails only
the later rows whose placeholder cannot resolve, while rows that link nothing still dispatch — a
single surfdash CMS failure used to drop a whole day's planned posts. Rows at tier ≥ 1 get their
`{{article_url}}` / `{{podcast_url}}` placeholders resolved from the tier-0 receipts
(`surfdash-pub` → article, `podcast-pub` → podcast, each url inserted JSON-string-escaped) into
`4-publish/payloads/content.<id>.resolved.json`; a placeholder that stays unresolved fails that row
with `effect: none`, `error: unresolved-link`, and no spawn. A non-dummy row whose plugin is
`login-required` in `check.<window>.json` is held the same way (E99): the receipt error names the
`kk bot login` command and the `--window <w> --retry` rerun, the automatic retry pass keeps holding it,
and an operator retry probes again first, so a login releases it. `unconfirmed` and a missing or
unreadable check file hold nothing. Resend rules are inherited unchanged
from the shared `sendRows` loop, which the itc sender now also uses (`key` = plugin there, target id
here): skip a succeeded row, never resend a live row whose effect is `unknown`, and `--retry`
resends only `effect: none` failures. A plugin that refuses **before** it composes or saves anything
must carry `metadata.itcDelivery.effect = "none"` (xhs cap/session/preflight, wechatmp
session/validation/compose, weibo pre-save, shipinhao pre-submit, podcast-pub duplicate-slug 409); without it a genuinely retryable
refusal is recorded as `uncertain` and `--retry` skips it forever — the 2026-11-12 daily window lost
four channels that way. Receipts land in `4-publish/receipts/<id>.json`; the schema
gains optional `target`, `window`, `dummy`, `error`, `startedAt`, `finishedAt` beside the existing
`status`/`effect` shape, so an itc receipt is unchanged. `publish-events.jsonl` gets one
`sent`/`failed` line per receipt. `--tier <n>` restricts the pass to exactly that tier.

**Dummy mode (task 0322).** A `mode: dummy` row is planned, payload-built and schema-validated like
any other, then `send` writes the synthetic receipt
`{status: "succeeded", effect: "none", dummy: true, mode: "draft", url: "dummy://<id>", target, window, startedAt, finishedAt}`
and never calls the dispatcher — one branch in `sendRows` before `runFanout`, so no plugin process
and no network call happens (the rehearsal still parses the payload as kk-core `Content`; a payload
that is no longer valid Content gets a failed receipt with `error: "invalid-payload"`). Tier-2 link
placeholders of a *dummy* row resolve to the tier-0 `dummy://` urls, so a full all-dummy run needs no
network at all; a `draft`/`live` row never resolves from a dummy receipt, so a rehearsed tier 0 leaves
its placeholder unresolved and the row fails `unresolved-link` before dispatch.
A dummy receipt is a succeeded receipt for resend purposes (a rerun skips it) **except** that it
never blocks a real send: flipping the preset row to `draft` dispatches the target once on the next
run. itc rows never carry `mode: dummy`, so the branch is unreachable there.

**Generate-side payload builders and variants (task 0327).** The channel payload shaping that voice2
performed inside its publish stages is exposed as pure builders in
`plugins/kk/scripts/daily-stages.ts` — `buildSurfdashContent`, `buildPodcastContent`,
`buildWechatArticleContent`, `buildXhsEpisodeContent`, `buildXhsArticleContent`,
`buildXhsCardsContent`, `buildSocialContent` — each returning a `Content` and taking a
`PublishLinks { articleUrl, podcastUrl }`. voice2's own `daily-publish-*` stages call them with the
real tier-0 urls, so its outputs are unchanged. `kk stage run daily-bundle-variants <workDir>
<runDate> <pluginsPath>` calls them with `PLACEHOLDER_LINKS` (`{{article_url}}` / `{{podcast_url}}`)
and writes `30-variants/<key>.content.json` for `article`, `article@surfdash-pub`,
`article@xhs-pub`, `article@wechatmp-pub`, `episode`, `episode@podcast-pub`, `episode@xhs-pub`,
`episode@wechatmp-pub`, `cards@xhs-pub` and `social:{x,weibo,threads}` — the key `:` becomes `_` in
the file name. That is exactly the bundle's `variants` map (`key → {path, sha256}`), and the plan's
lookup order `${variant}@${plugin}` then `${variant}` is what lets a channel-specific variant win. A
variant whose source artifact is absent (channel disabled, cards never rendered, social copy not
authored) is skipped with a log line, never invented. Social copy is authored by the workflow's
`social-write` node into `26-social/<platform>.md` and wrapped here: the body is the post text, the
episode cover rides as `metadata.coverImage`, and the per-platform cap is a truncation backstop —
the prompt owns the limit, and a publish stage never re-authors (design §6). The cap is measured in the
channel's own unit: X's 280 is **weighted** (CJK counts 2, so ~140 汉字), while weibo's 2000 and
threads' 500 count characters. Truncation walks code points and records `truncatedFrom` plus
`truncatedUnit`, so an over-length draft is cut without splitting a surrogate pair and the operator can
see which unit was enforced.

**`publish-matrix-classify <workDir> --window <w> --run-date <stamp>`** (task 0326) turns the
window's receipts into `4-publish/outcome.<window>.json`
`{schemaVersion, window, runDate, status, published, targets, rows:[{id, tier, required, status, effect?, dummy}]}`
plus `4-publish/publish-status.<window>.txt` and the ledger's `publish-classify.summary.txt`
(`{status, published, targets}`). `classifyPublishMatrix(plan, receipts, runDate)` is pure, and the
status is computed over the **non-dummy** rows only: `full` when every one succeeded, `partial` when
at least one did, `none` when none did, `dummy` when the window holds only rehearsals. A planned row
with no receipt is `missing` and counts as not succeeded, so a window that never dispatched never
reads as published. The stage always exits 0 once it can read the plan (a missing plan reports
`none`) — routing is the workflow's job. For `after-generate` it also bridges the tier-0 owned
receipts' `aggregatePath` bytes into the legacy `31-publish/<runDate>_14_publish-surfdash_result.json`
/ `_16_publish-podcast_result.json` names, only when the row is non-dummy, so `run-report` and the board read them unchanged. The voice2
consumers it once also served (`daily-patch-surfdash`, `daily-publish-partial`, `kk daily
publish-classify`) retired 2026-12-02.

> **Retired in 0372.** The three sections below document the voice3 / publish3 DAGs as they were
> before the 0369 `kk news` consolidation. They are kept as the design record; the shipped surface is
> `plugins/kk/workflows/kk-news-generate.yaml`, `kk-publish.yaml` and `kk-article-generate.yaml`, and
> `docs/design/content-pipeline-consolidation.md` owns the mapping.

**The generate half (task 0324).** The retired voice3 DAG
(`kind: dag`) carried voice2's generation graph — `prepare` → read chain → `extract` → `plan` →
`qc-content` → `select` → translate → article/cover/script drafts → nested `safety` → `review` pause →
audio (split/generate/fallbacks/intro/audit/duration) → `pool-gate` → `quality` → `show-notes` →
`publish-prep` → card `cards-write`/`cards-render` — and then the generate-side tail this feature
adds. `pool-gate` sits **after `duration`, before `select`** (task 0329 F01/F06): the graph's one
supply verdict runs once the episode's real length is known, so a duration refusal can flip the
token to `EMPTY` and close the day before any consumer (publish3's `select` is the first reader and
depends on the gate).

| Node | What it does |
| --- | --- |
| `pool-gate` | the ONE `kk store pool-count --min 1` over the candidates file; records `PASS`/`EMPTY` at `.spur/run/<runId>-pool-gate.status`, never exits non-zero (an empty pool is a reported outcome, not a failure) |
| `quality` | verdict gate: `daily-quality-report` then `kk stage run daily-quality-verdict` — explicit failed QC, critical issues or a missing verdict exit 1 (voice3-only; voice2 stays report-only) |
| `publish-prep` | `kk stage run daily-publish-prep <workDir> <runDate> <artist> <album>` — the generation-owned episode assembly (MP3/ID3/cover/metadata), never reads voice2 dirs |
| `social-write` | `agent.run` (`onError: continue`) writing zh short posts to `26-social/{x,weibo,threads}.md` inside each platform's cap |
| `bundle-variants` | `kk stage run daily-bundle-variants … "${vars.cards_enabled}" "${vars.cover_enabled}"` → `30-variants/<key>.content.json`; wipes stale `*.content.json` first, and depends on every producer (`quality`, `social-write`, `publish-prep`, `cover-normalize`, `cards-render`, `pool-gate`) |
| `safety-variants` | (0331) when `pool-gate` says `PASS`: `kk stage run daily-safety-manifest` registers the sorted `30-variants/*.content.json` into `4-safety-variants/manifest.json` (`{schemaVersion, runDate, variants:[{key,path,sha256}]}`), then launches the nested `kk-daily-safety` machine with `safety_scope_dir=4-safety-variants`; skipped on `EMPTY` (the bundle freezes without evidence, like a never-run gate) |
| `bundle-freeze` | `kk stage run publish-matrix-bundle <workDir> --run-date <d> --run-id <id> [--preset <publish_preset>]` → `bundle.json`; a set selector is forwarded so a preset-required variant missing at freeze refuses before any write; depends on `safety-variants` so freeze admission sees the evidence |
| `generation-report` | `kk daily run-report --work-dir … --run-date … --pool … --candidates … --plugins-path … --qc-min-quality …` (real flags, no store writes) |
| `publish` | nested `kk-daily-publish3` when `auto_publish=true`, launcher vars stripped, gated on the pool token beside `generation-report` |
| `ledger` | `kk ledger append`, `onError: continue` |

**No channel enablement.** `xhs_enabled`, `wechat_enabled`, `xhs_live`, `wechat_live`, `xhs_cards` and
`publish_enabled` are gone: the publish preset owns which channels exist, and this graph publishes
nothing except through the nested window. What remains is generation switches — `cards_enabled` /
`cards` (billed card rendering, off by default because the preset's cards row is `off`),
`plan_translate_enabled`, `article_write_enabled`, `script_write_enabled`, `cover_enabled`,
`transcode_mp3`, `skip_review` — plus the five publish hand-off vars (`auto_publish`,
`publish_window`, `publish_preset`, `publish_dummy`, `publish_live_channels`). The 合集 tag a channel payload
carries is that channel's preset `options`, not a var. `publish_live_channels` (0334 R7) forwards
verbatim to the nested window's `live_channels`: empty by default — the var alone can never produce a
live send, only an operator launch that sets it, with tokens the plan stage validates against the
window, promotes rows — and `publish_dummy=true` plus a non-empty list refuse each other at plan time.

**Migration rehearsal surface (0334).** Three artifacts, all shipped but none installed:
the retired publish-window launcher — the script the cron entries used to call;
`plugins/kk/publish-presets/daily-ai-voice-migration.json` — the shipped matrix with explicit stable
row ids so rehearsal receipts and plan rows diff cleanly against preset edits; and the
`kk-daily-ai-voice3` schedule above. The launcher resolves `work_dir`/`run_date` in
America/Los_Angeles (today for `cn-peak`, yesterday for `overseas-rss`), reads the GENERATION bundle
at `<works>/kk-daily-ai-voice2/<digits>/bundle.json` (never the publish3 output directory), refuses a
missing or differently-dated bundle naming the expected path, refuses `--dummy` with `--live-channels`,
validates every token against the pinned preset's window rows (the legacy
`wechatmp-pub,xhs-pub,weibo-pub,x-pub` cn-peak list is refused by name — out-of-window tokens never
reach spur), and only then execs the retired publish3 DAG.
Rehearsal launch (generation + after-generate publish in one throwaway run, nothing installed, no
live tokens): `--vars '{"auto_publish":"true","publish_preset":"daily-ai-voice-migration","publish_dummy":"true"}'`.
The rehearsal surface is preparation only — installing any schedule, or promoting rows to
`live`, needs the operator's explicit cutover action (§ Rollout in the design doc).

**One pool guard, recorded as a token.** voice2 repeated `kk store pool-count --min 1` on twenty-one
conditions. `pool-gate` runs it once and writes `.spur/run/<runId>-pool-gate.status`; every node that
used to carry the guard checks that token instead — and since 0329, every consumer also *depends on*
the gate node, so the token is the graph result, not an ambient file. A token rather than a bare
`dependsOn`, because the engine skips a node only when **all** its dependencies were skipped — a
failed gate beside a done dependency would still admit the node, which is exactly the bug the second
copy of the guard used to prevent. The gate never exits non-zero: an empty pool records `EMPTY`, drops
a stale same-day `bundle.json`, and every downstream node skips on the token.

**No-content closes the whole publish path (0329 F06/F15).** A below-floor episode
(`dailyEpisodeDuration` refusal) writes the refusal artifact, empties the candidates, overwrites the
pool token to `EMPTY` and deletes any same-day `bundle.json` — a rerun stays exit 0 and idempotent
(`already recorded`). `daily-quality-verdict` rejects failed/missing QC by exit 1; `intro` admits the
refusal artifact so the audio chain still closes; `publish` fires only on the `PASS` token with
`auto_publish=true`.

**The variants safety scope (0331 R1/R2).** The nested `kk-daily-safety` machine gains one trailing
arg / var, `safety_scope_dir` (default `24-script`). The default keeps every drafts path byte-identical
to the pre-0331 machine (voice2 passes no scope); any other value re-roots the artifact set to
`<workDir>/4-safety-variants/`: `daily-safety-manifest` (new stage) registers the bundle's final
Content variants into `manifest.json`, `daily-safety-prep` writes a request whose `content` array is
the manifest-listed `{key,path,sha256}` entries (digest = sha256 over the sorted key/bytes pairs),
reviewers read what the request names, and `daily-safety-verdict` recomputes the CURRENT per-variant
sha256 at the last instant — a stamp mismatch refuses (`kk-daily-safety.judge.verdict-refused: variant
bytes changed after the review`) instead of silently re-binding evidence, writing `safety.json`
`{status, digest, excludedPlatforms[], variants:{key: sha256}}` only on admission. Remediation gets
its own budget (`.safety-revise-count-4-safety-variants` — a variants review never inherits the
drafts pass count), `revision-valid` refuses unchanged bytes, and the variants scope never
quarantines (the bundle is regenerated, not hand-repaired — a `block` there refuses the freeze via
the unrepresentable-status rule above). The scope-aware `safety-artifact-check` keeps `publish-valid`'s
historical argv (scope dir is the 5th slot there, 4th for the other kinds), so voice2's guards are
untouched.

**`publish-matrix-bundle` (the only `bundle.json` producer).** It lists `30-variants/`, validates each
file as kk-core `Content`, records `{path, sha256}` per key (the file name's `_` maps back to `:`), and
fills `episode.title` from the episode/article variant, else `每日AI乱炖 · <runDate>`. It refuses to
freeze when the article or episode variant is missing, and (0329 F02) when the resolved preset marks a
variant `required` that the run never produced — before any bundle write. Freeze admission (0331
R2/R3): it reads `<workDir>/4-safety-variants/safety.json` when present — malformed evidence refuses
the freeze outright, a valid record is attached verbatim as `bundle.safety`, its absence still
freezes (a dummy-capable bundle) because real planning is gated at plan time instead.
A re-freeze **dedups**
`runs[]` (a double append must not multiply) and appends its own run id **last**, so the bundle always
names the run that produced the frozen bytes; an unreadable prior bundle is replaced, not merged.

**The publish half (task 0323).** The retired publish3 DAG
(`kind: dag`) ran one **window** per launch; the channel matrix is never in the YAML. Vars:
`work_dir` (the voice3 day dir holding `bundle.json`), `run_date`, `window`
(`after-generate|cn-peak|overseas-rss`), `preset` (empty = the operator's selector), `channels`,
`live_channels`, `dummy`, `agent`.

Nodes and their gating rule:

| Node | Window | Notes |
| --- | --- | --- |
| `wait-until` | cn-peak | `publish-matrix-wait-until 09:00 Asia/Shanghai`; the schedule fires 17:00 local and this node sleeps the remainder (DST-safe, no-op when past) |
| `rss-gate` | every window (no-op outside overseas) | `publish-matrix-rss-gate [--date <YYYY-MM-DD|YYYYMMDD>] [--feed <url>]`; a miss is a **verdict in `4-publish/rss-gate.json`**, not a node failure (an HTTP error status or a 30 s fetch timeout is reason `fetch-failed`) |
| `plan` | hit or non-overseas | `publish-matrix-plan --bundle … --window …` (+ `--channels/--live-channels/--dummy` when set) |
| `check` | every planned window | `publish-matrix-check --window …`, warn-only |
| `send-confirm` | `pause: true`, condition = the plan has a live row **and** `live_confirm=true` (default `false`) | resume = approval; a scheduled run with live rows sends without stopping (ADR-022 amendment 2026-11-12); a draft window and a rehearsal never pause |
| `send` | depends on `check` **and** `send-confirm` | tier order, dummy-aware, receipt-keyed |
| `classify` | every sent window | `publish-matrix-classify --window … --run-date …` |
| `send-retry` | non-overseas, one bounded hop after `send` | `publish-matrix-send --window … --retry`: only live/draft **failures with `effect: none`** are resent — succeeded rows are skipped, an uncertain effect is never replayed, dummy rows never spawn a plugin. No unbounded back-edge; the outcome assertion rules after it |
| `patch-surfdash`, `patch-podcast`, `partial-marker`, `settle` | `patch-surfdash` and `patch-podcast` after-generate only (`onError: continue` — the sends already happened); `settle` non-overseas; `partial-marker` when `publish-status.<window>.txt` is `full\|partial\|none` (a `full` run deletes a stale marker; `dummy` skips) | the tail nodes on the bridged stage names (see below) |
| `outcome-assert` | after `ledger`, whenever an outcome file exists | `jq` every `required` real row must be `succeeded` — a partial window with failed required targets **fails the run** after report/ledger are written, preserving the outcome, receipts and incident evidence; a gated-miss day (no outcome file) stays done |
| `diagnose` | overseas + gate miss | `agent.run` (`role: scribe`, `onError: continue`) refining `4-publish/incident.{json,md}` |
| `repair` | after `diagnose` | `publish-matrix-send --window after-generate --retry --tier 0` — the one safe automatic repair |
| `bundle-runs` | after `classify` | appends this run id to `bundle.runs[]`, idempotently |
| `report` | after `bundle-runs` and `diagnose` | `5-report/publish-<window>.md` |
| `ledger` | after `report` | `kk ledger sync --workflow kk-daily-publish3 \|\| true` — an in-run append of the running run always refuses (`kk.ledger.run.running`), so each window backfills the earlier finished runs |

**Two engine facts the graph is shaped around.** A DAG node is skipped only when **all** its
dependencies were skipped, so (a) `send` lists `check` beside the conditional `send-confirm` — a
draft window still sends, while a gated plan still stops; (b) `report` lists `diagnose` beside
`bundle-runs` so a gated-miss day still writes its page. A node whose *only* dependency is
conditional would silently vanish from the chain. The RSS gate therefore always succeeds and
records its verdict, instead of failing and cascade-skipping the incident path.

**A gated miss** plans and sends nothing: `plan`'s condition requires `.hit == true`, and the gate
itself writes the deterministic incident floor (`class: rss-lag`, the feed URL, the miss reason)
before `diagnose` refines it from the bundle and receipts. `repair` may only resend tier-0 rows whose
receipt is `effect: none`; regenerating content stays an operator action (design §5a).

**Gate match rule (task 0555).** *Day:* the gate checks the bundle's own calendar day. `--date`
accepts `YYYY-MM-DD` or `YYYYMMDD` and must agree with every plan's `runDate` (a disagreement
exits 1 without a verdict — a wrong day never authorizes a send). Omitted, the day derives from each
plan's `runDate` when present, else `4-publish/run-date.txt`. The overseas entry runs the morning
after generation and passes that previous day's `run_date`. *Identity:* a known guid is
authoritative in both directions — `reason: guid` only when an item's `<guid>` equals the podcast
receipt's `guid`, and a different guid is `missing` even under a same-day title. Both podcast-pub
episode paths (hosted `audioUrl` and the two-phase local upload) record the created item id as
`metadata.guid`, which fanout copies into `receipt.guid` without dropping `itemId`/`imageUrl`.
*Fallback* (receipt without a guid, or no tier-0 receipt yet): the title must carry the run day as
`第YYMMDD期`, or `YYYYMMDD` / `YYYY-MM-DD` at non-digit boundaries — the three shipped title forms;
bare `YYMMDD` is never a day. A missing bundle is a `missing` verdict (exit 3), not an input error.

**Outcomes, retries and settlement (task 0333).** `classify` emits `full\|partial\|none\|dummy` and
keeps policy drops **visible**: plan and outcome carry an `excluded[]` (reasons
`excluded by bundle safety`, `mode off`, `not in --channels list`) beside the variant-missing
`omitted` rows. The retry rules live in `sendPublishMatrix` itself, so the workflow's single
`send-retry` hop and the operator's targeted rerun share one contract. `partial-marker` names the
exact failed target ids and points at `kk stage run publish-matrix-send <work_dir> --window <w>
--retry`; a later full window deletes the stale marker.
`patch-surfdash` derives its payload from the real surfdash receipt's
`aggregatePath` → `metadata.postPath` (never from legacy aggregates or a site-root argument); a
dummy or missing episode yields explicit empty links, and with no real tier-0 post evidence the
stage records an explicit skip and exits 0 — the graph cannot name channels, so the stage is its
own gate. A podcast URL change (e.g. a same-day slug conflict moving the episode to a suffixed URL)
collapses every prior 🎧 cross-link line into the current one at the first line's position, so a
stale link never survives beside it. `publish-matrix-patch-podcast` runs right after `publish-matrix-patch-surfdash` in the
`after-generate` window once both `podcast-pub` and `surfdash-pub` carry real `succeeded` receipts,
emitting `4-publish/patch-podcast.{result,payload}.json` and dispatching `podcast-pub`
`patch-article-link` (best-effort warning on non-zero exit so settlement still completes). `settle` (`publish-matrix-settle`) promotes the store selection only on receipt-proven
completion: every required real row must carry a CURRENT-bundle receipt
(`parentRunId` == the bundle's own run, `status: succeeded`, `effect: confirmed`, `mode: live`) —
drafted owned success and dummy rehearsals HOLD the selection (`marked: false`, exit 0, per-row
`unresolved[]` reasons), while a live-confirmed set marks published keyed to the bundle's
`parentRunId`. Since 0393 R2 the promotion is scoped to the validated final plan
(`21-plan/<stamp>_03_plan_plan.json`, passed as `mark-published --in`) and the run's remaining
`selected` rows — the reservations curation dropped — are released (`kk store release`), recorded
as `scope: "final"` + `finalItemIds[]` (a failed release is kept as `releaseError`, the aired set
stays published); a run with no readable plan keeps the whole-run promotion (`scope: "run"`). A
`no-content` generate launch recycles its reservation like a failed one, because a late
floor/duration refusal lands after `store-select`. Artifacts: `4-publish/settlement.<window>.json`,
`4-publish/patch-surfdash.{result,payload}.json`, `4-publish/partial-marker.<window>.txt`.

**Shipped preset.** `plugins/kk/publish-presets/daily-ai-voice.json` carries design §3's matrix,
each row assigned to exactly one window: the owned + domestic channels and the short-copy
`social:x`, `social:threads`, `social:linkedin` and `social:jike` rows run on `after-generate`,
while `social:weibo` stays on `cn-peak` for its domestic publishing slot. These social posts resolve
`{{podcast_url}}` directly from the tier-0 podcast receipt, so the `overseas-rss` RSS-propagation
gate cannot block them; that window now contains only disabled image rows. The Weibo long-article
row and the gap channels (小红书 写长文, 视频号 图文, threads images) plus the X article row are `off`.
**All three 小红书 rows
are `off` since 2026-11-13**: the account answered `AccountRiskControlError -9136` (risk control) on
its next publish, so the channel is opted out of every window until the operator clears it — the
`off` row keeps the intent visible in the plan's `excluded[]` instead of deleting it. A row's `variant` is the **shared** bundle key (`article`, `episode`, `cards`,
`social:x`): a channel-specific bundle variant is keyed `<variant>@<plugin>` and wins the lookup,
which is how generate ships channel copy without a preset edit.

**Capped channels get their own window (2026-11-12).** xhs allows one headed publish visit per 2h
(ADR-025), so two xhs rows in one window can never both run: the second was always refused as an
automation-cap failure. 小红书 上传图文 therefore belongs in `cn-peak`, 13h after 发播客, as its own
plan row with its own receipt — independently retryable, unlike a note carried inside another row's
`metadata.followUps`. That placement is kept while both rows are `off` (2026-11-13), so re-enabling
the channel restores one visit per window instead of reinstating the guaranteed cap collision. The
plugin's follow-up contract stays available to callers that really want one visit. The selector is `workflows.kk-news-generate.publish_preset` (default `daily-ai-voice`,
`plugins/kk/config.example.yaml`), resolved with the itc contract: a missing file/block means the
compiled default, an unknown key or a non-slug value is refused by name.

**Schedules.** `kk schedule render kk-daily-publish3-cn-peak|kk-daily-publish3-overseas --platform cron
--repo <checkout>` renders the two windows' cron entries; kk never installs them. The spur scheduler
also carries both as jobs (`kk-daily-publish3` at 07:00 and `kk-daily-publish3-cn-peak` at 17:00
local, each `publish --window … --unattended`), and the scheduled-posture check in
the 04:30 preflight used to require both. cn-peak fires
`0 17 * * *` local and carries `live_channels` in the rendered line — that installed line **is** the
operator's ADR-022 consent. overseas fires `0 7 * * *` and passes yesterday's `run_date`, because the
observed episodes land after 07:00. Neither has a launchd template (no keepalive semantics needed).

**Out of scope here:** the approval/monitoring console (the surface that would read a plan row's
`approval` and flip it to granted), new channel plugins, and voice2's retirement (done 2026-12-02: voice2's YAML and `kk daily publish-classify --fold-tail`
path are deleted).

**`zenn-pub` article transport (2026-11, ADR-051):** an article still deploys from a GitHub repository — the Zenn public API (`https://zenn.dev/openapi.yaml`, read 2026-11-12) covers Scraps, comments and images only, and `/public-api/v0/articles` answers 404, so a `ZENN_TOKEN` cannot publish an article. What the token replaces is the CLI: with `ZENN_GITHUB_REPO=owner/repo` and `GITHUB_TOKEN` (`contents:write`) the plugin commits `articles/<slug>.md` through the GitHub Contents API (an update reuses the blob sha), `ZENN_BRANCH` defaults to `main`, and `ZENN_USERNAME` supplies the article URL for a published article only — a `published: false` file has no public URL. Without both variables the local `zenn-cli` + `ZENN_REPO` path stays in force.

**`wechatmp-pub` editor drift (2026-11):** the `appmsg_edit_v2` editor no longer honours the synthetic `ClipboardEvent` paste, so `insertBody` falls back to a real click + `execCommand('insertHTML')` (plain text as the last resort) and measures the block with the ProseMirror placeholder widget excluded — that widget is DOM text, so a plain `textContent` read calls an empty editor filled. A paste also raises the editor's own preview modal, so dialogs are swept before the body click and before the cover step; `一键排版` opens a preview tab (`articlestruct`) whose `使用此排版` is committed when it can be found, and an unrecognized control now warns instead of failing the run. Still open: the 图片库 picker holds no row for the article's `metadata.coverImage`, so an article with no body image saves its draft with a cover warning.

## 1.16 `job` — shipped (0464, ADR-066)

`kk job` is the `spur.job/v1` contract a downstream project exposes to Spur's `job.await` action.
Each public call prints exactly one JSON object on stdout; diagnostics go to stderr.

| Verb | argv | prints |
| --- | --- | --- |
| `submit <kind>` | `--in <request.json> --out <content.json> --works-dir <abs> [--key <key>]` (reads `SPUR_JOB_KEY`); `voice` adds `--engine <name or alias>`, `image` adds `--route <cover\|card\|figure\|desk>` | `{jobId, provider}` (`colab` for video-gen, the canonical engine for voice, `image-gen` for image) |
| `status <kind> <jobId>` | `--works-dir <abs>` | `{state, progress?, message?, outputs?, error?}` |
| `cancel <kind> <jobId>` | `--works-dir <abs>` | `{cancelled, message?}` |
| `__supervise <kind> <jobId>` | `--works-dir <abs> --token <token>` | hidden: no JSON, exit code only |

`kind` is `video-gen`, `voice` or `image` (0587), one table per kind for plugin lookup, provider label
and deadline (video 2 h, voice 2 h, image 1 h); `voice` resolves its engine through the voice registry
(`--engine` name or alias, no fallback chain) and `image` resolves its route at submit into the request
snapshot's `docs[0].metadata.imageGen` (`provider`/`model`/`fallback`; a request that already names any
of the three is refused). The elected submitter writes `job.json` `{kind, target, plugin}` beside
`request.json`; the supervisor runs that plugin (missing file = legacy `video-gen`). `--key` and
`SPUR_JOB_KEY` must agree when both are set; a missing key is exit 2. Video keeps today's request hash;
voice and image hash `[target, requestText]`. `--works-dir` is mandatory and must be ABSOLUTE on every verb: the Spur
daemon polls `status`/`cancel` from its own environment, so a cwd fallback would read a different
store. The store is `<works-dir>/kk.db` (`external_jobs`, `external_job_sessions`, `job_spend`, migrations `0004`/`0007`).

**Exit codes.** Unknown kind/job, missing `SPUR_JOB_KEY`, invalid or aliasing paths, malformed request
JSON, and a repeated key with a different payload → `2`. Infrastructure or cleanup failures → nonzero
(the error keeps the job's ownership and reservation visible). A known terminal job failure is
`status` exit `0` — the failure is the payload, not the call.

**Agent mode over MCP (0590).** `plugins/kk/mcp-tools.yaml` adds `job_submit` (write, idempotent), `job_status` (read) and `job_cancel` (write, destructive) calling `bun apps/cli/src/index.ts job … --agent --json`; no publishing verb is exposed and the four existing read-only tools stay unchanged. `kk job … --agent` builds the request itself under `<works root>/external-jobs/agent-<first 16 hex of sha256(key)>/` (output `content.json`), refuses `--in`/`--out`/`--works-dir`/`--plugins-dir` and needs an absolute `works_dir` in kk config; it stores the key as `agent:<key>` (operator mode refuses that prefix) and status/cancel act only on agent-mode jobs. Refusals print `{"status":"refused","error":"<reason>"}` and exit 0; unexpected failures still exit 1. Voice jobs need `engine` and `voice`, with the profile checked against the file the engine will load and `jobs.cloned_voices`; image jobs need `route` and optional `format` (`free` or `xhs-card`); video jobs are editorial only and name a finished agent voice job (`audio_job`) and image job (`image_job`), resolved through the existing `video-prepare` stage, with artifacts confined to `external-jobs/`.

**Agent spending cap (0589).** `jobs.spend` (`cap_usd_30d`, `image_usd`, `voice_usd_per_1k_chars`) caps paid agent-mode jobs over the last 30 days by `created_at`. A local voice engine, an image job whose primary provider is `h3-local` (a paid provider that falls back to it is still paid) and adult agent video are free and skip the reservation. `job_spend` rows reserve the estimate in one conditional statement with the cap check before the submitter is elected, so two concurrent submits cannot both pass; the same key with the same hash proceeds as a retry, a different hash conflicts and an over-cap reserve names the estimate, recorded spend and cap. Estimates: voice price × characters ÷ 1000 × (1 + `VOICEBOX_MAX_VERIFY_ATTEMPTS` retries, default 2), read from the env the plugin child gets (config env block included); image highest price among provider and explicit fallbacks × count (`fallback: true` or no explicit provider refused). A missing price names `jobs.spend.<map>.<provider>`; a price of 0 must be written explicitly. Settlement on success: voice to its estimate, image to the sum of priced `Content.metadata.images[].provider`; a failed, crashed or cancelled job keeps its estimate, and an unpriced settled image keeps its estimate.

**Local-model slot (0588).** The `local-model` lock admits one heavy local job at a time: every voice engine except `gemini` (`local: false` in the voice registry; a missing value reads as true) and any image job whose resolved provider or explicit fallback list names `h3-local` (never `fallback: true`; without a provider the `IMAGE_GEN_PROVIDER` env decides). A waiting job stays `pending` with the message `waiting for the local model slot or the daily-run window`, keeps heartbeating, can be cancelled, and its deadline is set with `startDeadline` only when it takes the slot. An expired claim held by a dead job is cleaned up (reconcile) before the slot is taken; incomplete cleanup keeps waiting. `kk news generate` (not `--dry-run`) takes the slot at launch, cancelling a job that still holds it (bounded wait, never waits for the render), renews every 15 s and releases in `finally`; a slot failure only warns and generation starts anyway.

**Idempotency.** The unique-key insert is the submitter election: a repeated `SPUR_JOB_KEY` returns the
same `jobId` and never respawns, and a repeated key whose request hash or output path differs is
refused before anything is spawned or rewritten — kind, target, hash and output path all take part in
the identity check. The elected submitter snapshots the request under
`<works-dir>/external-jobs/<kind>/<jobId>/request.json` (+ `job.json`) and the child reads only that copy.

**Lifecycle.** `submit` starts a detached, unreferenced `kk job __supervise` (stdin closed, stdout and
stderr redirected to the job's `executor.log`), which spawns the plugin named in `job.json` (missing
file = legacy `video-gen`) as an ordinary `kk executor run <plugin> --in <snapshot> --out <content>`
async child, heartbeats every 15 s, enforces the persisted per-kind deadline (video 2 h, voice 2 h,
image 1 h; a waiting job gets its deadline when it takes the local-model slot), and stores a terminal
state only after fresh Content validation.
`cancel` persists the intent first, verifies the pid's argv carries this job's id AND token before
signalling it, then reaps the owned child tree and stops every unclosed remote session before
recording `failed`. A stop that cannot be confirmed fails the call (exit 1, one JSON error naming
the session) and leaves the job active with its reservation retained, so the next `cancel`/`status`
re-runs the cleanup instead of answering "already terminal". `status` reconciles a lost supervisor (dead pid, or a heartbeat older than 30 s
after the 30 s startup grace) through the same cleanup path, and never resubmits.

**Budget.** `kk job` itself never writes the CCU ledger. The video-gen runner reserves the full
projected window before allocation and settles once after confirmed teardown (§1.16 "Call sites"
below names the two render call sites); a cancelled or crashed reservation therefore overcounts
instead of undercounts.

**Board.** `GET /api/runs/external-jobs?status=active` (upstream projection, project gateway prefix)
feeds the *active renders* table — run, node, job, state, elapsed, progress and the `colab-gpu`
slot. kk ships no second job API. One component renders it for both modules (G866 R6):
`apps/board/src/shared/external-jobs.tsx` exports `ExternalJobsPanel({client, workflows})` — Daily AI
Voice keeps `kk-video-generate` + `kk-news-generate` (its default set) and Media Desk passes
`DESK_JOB_WORKFLOWS` (`kk-video-generate`, `kk-music`, `kk-desk-generate`). The filter is the
component's (`selectWorkflowRows`), the fetch is the panel's, and empty/unavailable stay explicit
states that never take the module down. The file is deliberately kit-free so it unit-renders through
`react-dom/server`; the browser proof (`apps/board/tests/external-jobs.heavy.test.ts`) still mounts
it in the real Generation tab.

**Call sites.** `kk-news-generate` submits its teaser through `kind: job.await` with `wait: worker`
(node `video`, after the new `video-request` node), `deadlineMs: 7200000`, `commandTimeoutMs:
120000`, and `outputs: {daily_video_content_path: content_path}`; `works_root` is pinned by
`kk news generate` to the absolute resolved works root. `wait: worker` is deliberate — the daily
scheduler must not require a running `spur serve`, and the node keeps its `onError: continue` plus
its `pool-gate`/request-exists condition so a failed or skipped render still costs nothing.

`kk-video-generate` uses the same action with `wait: daemon` (node `render`, id `render-video`,
`resource: colab-gpu`, `resumeRerun: true`, `outputs: {video_content_path: content_path}`): an
operator-launched standalone run releases its worker and an interrupted run re-enters the recorded
job instead of resubmitting. Settle it with `spur self serve` or `spur workflow continue --wait`; the
bound path is asserted to equal this run's own `content.json` before `video-verify` runs. Two
consequences of the operator-launched shape:

- `works_root` is a required var of this workflow (an absolute works root). `kk news generate` pins
  it for the daily run; a standalone `spur workflow run` must pass it. An empty root makes
  `kk job submit` exit 2, so a misconfigured run fails visibly instead of guessing a relative root
  the daemon could not resolve.
- The file declares no `$schema`. `@gobing-ai/spur` 0.4.54's shipped
  `state-machine-workflow.schema.json` has no `resumeRerun` on a state, while the engine's own schema
  and `composition-lint` require it for `job.await`; declaring the stale schema makes both
  `spur workflow validate` and `spur workflow run` refuse the file (`states[1].resumeRerun: unknown
  field`). Without the declaration both validate against the runtime schema the engine enforces.
  `plugins/kk/tests/video-stages.test.ts` pins the absence, and the note goes away once upstream
  ships the field.
