---
schema_version: 1
name: "Daily cover: news-specific imagery (concrete visuals + lead og:image reference)"
status: done
template: feature-impl
created_at: 2026-12-12T00:01:33.521Z
updated_at: "2026-12-12T03:43:57.616Z"
feature_id: F614

ac_altitude: task-local
estimate_hours: 10
priority: P2
done_forced: "false"
done_reason: unforced close
---

## 0538. Daily cover: news-specific imagery (concrete visuals + lead og:image reference)

### Background

**Goal**

Make the daily AI news cover background visibly about THAT DAY's lead story (the way the YouTube
podcast covers are), instead of a generic dark-tech wallpaper. Two complementary levers:

- **Plan A — concrete news-visual direction** (text-to-image, always on): the cover scene authored by
  `kk:daily-news-cover` depicts the tangible subject of the lead story, by theme.
- **Plan B — lead-story reference image** (image-to-image, opportunistic): fetch the lead item's
  `og:image`, pass it to a reference-capable image provider as `referenceImages`; on any failure fall
  back to Plan A (text-only) without failing the run.

**Background / evidence (2026-12-11 session)**

- Today's cover (run 20261211) used scene "a thin laptop ... bare dark desk ... three closed notebooks";
  the v2/v3 previews used "a faceted glass optical prism ... above notebooks". Neither shows anything
  about Gemini Notebook. Root cause: `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`
  (ten patterns + Refusals) and style `quasi-news-podcast` push every day to an abstract dark still life.
- Layout/typography/emblem work is DONE and committed (commits 92d2692e, 92827c05, 69c767c0):
  `plugins/kk/scripts/cover-compositor.ts`, `plugins/kk/skills/daily-news-cover/references/layout-themes.json`,
  `assets/general/xhxs-transparent.svg` (emblem incl. SALTY CLUB). Do NOT redo those.
- A first-cut of A+B was committed in `1dee91af` WITHOUT tests and WITHOUT live verification:
  - `plugins/kk/skills/daily-news-cover/SKILL.md`: theme table now lists "concrete news-visual direction".
  - `plugins/kk/scripts/daily-stages.ts`: `extractOgImageUrl`, `resolveLeadReferenceImage`, `dailyCover`
    passes `imageGen.referenceImages` + retry-text-only on failure; `dailyEditorialRender` writes
    `leadSourceUri` (and `theme`/`category`) into `23-cover/<date>_07_cover-brief.json`.
  Treat it as a draft to review, harden and test — not as done.

**Read this first (implementer essentials)**

- **A first-cut already exists, unverified.** Commit `1dee91af` contains a draft of A+B (`plugins/kk/scripts/daily-stages.ts`: `extractOgImageUrl`, `resolveLeadReferenceImage`, reference + text-only retry in `dailyCover`, `leadSourceUri` in the cover brief; `plugins/kk/skills/daily-news-cover/SKILL.md`: concrete-visual theme table). It has NO tests and was NEVER run live. Review and harden it; do not assume it is done or correct.
- **MiniMax cannot do scene image-to-image.** `plugins/generations/image-gen/src/providers/minimax.ts` sends `subject_reference: [{type: 'character', ...}]`, a character-consistency feature, not a scene/composition reference. The shipped cover pin is `minimax/image-01`, so Plan B needs a reference-capable provider: `seedream` (doubao-seedream 4.x+) or `codex-cli`. `h3-local` is far too slow for the daily path (6–28 min); `zai` is text-only. Plan B must be opt-in through a new var (`cover_ref_provider`, default empty = off); with it unset the behaviour and the prompt golden must stay byte-identical to today (see R5, AC5).
- **Many lead sources have no usable og:image** (Google News RSS wrapper links, Hacker News, YouTube, plain-text or paywalled pages). Plan B is best-effort: on any miss, fetch error, bad content-type, oversize file or provider error, fall back to the text-only render on the pinned provider. The run must still exit 0, with one log line stating why.
- **Rights and hygiene.** The og:image is third-party press imagery. It is only a conditioning input to a regenerated image. Never copy it into `30-variants/`, any `4-publish/` payload or the bundle, and never publish it as-is. Surface the reference path and source URL in the run report so the operator can audit.
- **Already done, do not redo:** layout, typography and emblem (commits `92d2692e`, `92827c05`, `69c767c0`): `cover-compositor.ts`, `layout-themes.json`, `assets/general/xhxs-transparent.svg`.
- **Scope boundary:** this task changes how the cover background image is chosen and generated. It does not touch the headline or episode-identity freeze, publishing, or the XHS/inline illustration paths.
- **Process notes:** write the failure cases first (E2E-first, no after-the-fact unit tests). Any new sibling script under `plugins/kk/scripts/` must be added to the lone-runner copies in `apps/cli/tests/kk-workflow-stages.test.ts` and to the bundling. After merging, sync the checkout to the installed kk (`bun run tools:fresh` prints the rsync lines) or the scheduled run keeps using the old code. `bun run gate` currently fails on the unrelated, pre-existing `no-dead-run-scoped-citation` rule; record it as pre-existing, do not fix it here.

**编码 agent 需要知道的事**
- 提交 1dee91af 里已有一版初稿，改动在 daily-stages.ts 和 daily-news-cover/SKILL.md。它没有测试，也没有实际跑过，只能当草稿评审和加固。
- MiniMax 做不了场景图生图。 它的 subject_reference 只支持 character 类型。方案 B 需要换成支持参考图的 provider，候选是 seedream 4.x+ 或 codex-cli，h3-local太慢不适合日常。任务 R5 里加了独立的 cover_ref_provider 变量，默认关闭。关闭时行为和现在逐字节一致。
- 很多头条拿不到 og:image，比如 Google News 的中转链接、HN、YouTube。方案 B 只能尽力而为，抓不到就静默退回方案 A 的纯文生图，运行不能因此失败。
- 版权。 抓来的图只能作为生图的输入，不能进入 30-variants/、发布 payload 或 bundle。

**Refine corrections (2026-12-11)** — `--depth ready` audit against the tree at `15722da3`:

1. "Ask the provider (`supportsReferenceImages`) instead of `SCENE_REF_UNSUPPORTED_PROVIDERS`" (R5) → `minimax.ts:162` returns `supportsReferenceImages: () => true` (character-only `subject_reference`, `minimax.ts:127`), so asking the provider would *enable* the broken path on the shipped pin → Plan B is gated **only** by the explicit `cover_ref_provider` setting; no provider capability probe in `dailyCover`.
2. "Workflow var in `plugins/kk/workflows/kk-news-generate.yaml` + DAG test" (R5) → the yaml has no cover state; its `cover_provider`/`cover_model` (L57-58) feed `news-inline-illustrations` only. `daily-cover` runs from `kk news generate`'s row stage (`apps/cli/src/commands/content-generate.ts:827`), args from `ARGS.cover` (L716-724), settings from `NewsStageSettings`/`NEWS_STAGE_DEFAULTS` (L117-152) merged from config `workflows.kk-news-generate` (`resolveNewsSettings`, L273) → new keys are **settings**, not yaml vars; `kk-news-generate-dag.test.ts` is untouched.
3. "Add a `refTemplate`/`refInstruction` preset segment or change `composePrompt`" (R4) → the job spec already has `extra` (`image-gen/src/job.ts:25`, appended last by `composePrompt`, `presets.ts:255-263`) → `dailyCover` sets `imageGen.extra` only when a reference is attached; no image-gen/preset schema change.
4. "Byte-for-byte golden for the podcast cover in `presets.test.ts`" (R1.3/AC5) → the only byte golden is `cover × editorial` (`presets.test.ts` R6); `daily-news-podcast-cover` has a `toContain` test (L557-577) → AC5 is pinned by an envelope-equality test in the existing F614 `daily-cover` suite (`apps/cli/tests/kk-workflow-stages.test.ts:2635`), not a preset golden.
5. Format/style "still-life/lab bias" (R1.3) → commit `92827c05` already moved both presets to Wired/Verge editorial tech-journalism; the lab bias survives only in the two **default** subject strings (`daily-news-podcast-cover.yaml` `variables.subject.default` + template fallback) → R1.3 narrowed to those defaults.
6. "Relax Refusals to allow screens/charts/devices" (R1.2) → screens and devices are already allowed (patterns 1, 2, 4 in `daily-visual-composition.md:46-57`); the real blockers are charts (no pattern) and the colour ban ("a style, colour, lighting or lens instruction", L139). Refusals are L133-143 (not L132-142) → R1.2 narrowed to: chart/display-without-numerals allowed, generic brand colour cue allowed, keep every other refusal.
7. "`cover.theme/category` may be stripped by `daily-script-check`/dailynews-gen" (R1.4) → `ScriptPlanCoverObjectSchema` (`dailynews-gen/src/script-plan.ts:115-119`) is a non-strict `z.object` used only via `safeParse` (L232) and never rewrites the file; `dailyEditorialRender` reads the raw master (`daily-stages.ts:5658-5743`) → keys survive today; R1.4 becomes declare-and-pin (add optional `theme`/`category` to the schema + one test), no behaviour fix. Run 20261211's master has no `theme` because it ran at 04:43, before `1dee91af` (15:15).
8. Draft fetches on the default path (not in the task) → `resolveLeadReferenceImage` (`daily-stages.ts:1306`) runs for every provider, so with the shipped `minimax` pin it still does network I/O and may leave `*_07_cover_source-ref.*` behind, and with an empty provider it attaches the ref → violates AC5 → fetch must be skipped entirely when `cover_ref_provider` is empty.
9. Draft retry (`daily-stages.ts:1389-1397`) keeps the same provider/model; with a ref provider that would retry on the ref provider → the text-only retry must restore the pinned provider/model.
10. "Offline E2E via `Bun.serve` + `kk executor run image-gen`" (Testing) → the stage runs as a subprocess with an https-only fetch, so a local http fixture cannot reach it; the F614 suite already has a fake `kk` that logs envelopes (`kk-workflow-stages.test.ts:2640-2655`) → acquisition logic is tested in-process through an injected curl runner; the stage path is tested through the fake `kk` plus the brief's operator `referenceImages` override. The `### Testing` section's plan is superseded by `### Plan` (Testing is owned by `spur task record`).
11. "Add the new sibling to `scripts/bundle-plugins.ts` if needed" (R3) → bundling copies `plugins/` wholesale; no edit. The lone-runner fixtures (`kk-workflow-stages.test.ts:288-289`, `3236-3246`) **do** need `cover-reference.ts` copied once `daily-stages.ts` imports it.
12. R6 Board day view (`apps/cli/src/board/day.ts`) has no cover surface → dropped (follow-up); the run-report line stays, but `news-report-gen` has no cover input today, so the report line is optional (R6) and the authoritative record is `23-cover/content.json` `metadata.coverReference`.
13. Google News "resolve the final URL once" (R3, optional) → dropped (YAGNI); wrapper hosts are a `skip-host` miss.
14. Feature F614's scenarios (R1-R4) describe the shipped pinned cover, not this change → ACs are `ac_altitude: task-local`. Estimate set to 10 h (was unset). No `wip` tasks touch these files (`spur task list --status wip` → empty). Task 0537 is the cancelled duplicate.

### Requirements

- [x] R1. — Plan A: concrete news-visual direction (skill + shared reference + presets)
  1. `plugins/kk/skills/daily-news-cover/SKILL.md`: keep the theme→concrete-visual table (`1dee91af`); add ≥1 worked scene per theme (`product`, `market`, `security`, `policy`, `research`, `news`), each ≤240 chars, lowercase English matching `^[a-z][a-z0-9 ,.'-]*$`, no text/logos/people, focal subject upper-centre, ending `empty dark lower third`.
  2. `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`: in `## Refusals` (L133-143) allow (a) a screen, display or chart that carries no legible text or numerals, (b) one generic brand-signature colour cue that is not a logo; keep every other refusal. Add one worked example (E9, chart/display pattern) so the test-pinned example count becomes 9; pattern count stays 10.
  3. `plugins/generations/image-gen/presets/formats/daily-news-podcast-cover.yaml`: replace the lab/prism/wafer default subjects (`variables.subject.default` and the template's `{{subject | …}}` fallback) with a neutral news-desk scene; template composition lines unchanged.
  4. `plugins/generations/dailynews-gen/src/script-plan.ts`: declare optional `theme` and `category` (strings, min 1) on `ScriptPlanCoverObject` + schema, so the skill's output is a documented contract.
- [x] R2. — Brief contract
  `23-cover/<date>_07_cover-brief.json` carries `subject`, `headline`, `theme?`, `category?`, `leadStoryTitle`, `leadSourceUri?`, `episodeIdentity` (already written by `dailyEditorialRender`, `daily-stages.ts:5820-5833`), plus the optional operator key `referenceImages: string[]` (absolute local paths). `coverBrief()` and `briefCoverMeta()` (`kk-workflow-stages.ts:913`, `932`) keep accepting a brief with none of the new keys.
- [x] R3. — Plan B reference acquisition module
  New `plugins/kk/scripts/cover-reference.ts` (no `daily-stages.ts` growth beyond the call site), exporting `extractOgImageUrl` (moved from the draft) and `acquireLeadReference`. Bounded: https only, ≤5 s per request, ≤3 redirects all https, page ≤1 MB, image ≤5 MB, `image/jpeg|image/png` content type **and** matching magic bytes; skip hosts `news.google.com`, `youtube.com`/`youtu.be`, `news.ycombinator.com`. Idempotent (an existing `<date>_07_cover_source-ref.{jpg,png}` is a hit without network). Operator `referenceImages[0]` (existing file) wins over fetching. `KK_COVER_DISABLE_OG_REF=1` disables fetching. Any miss leaves no ref file and yields exactly one stderr line.
- [x] R4. — Prompt semantics with a reference
  When a reference is attached, `dailyCover` sets `imageGen.extra` to the frozen `COVER_REF_INSTRUCTION`: use the reference only for subject, composition and colour mood; re-render as an original editorial image; no text, logos, watermarks or faces; keep the upper-centre focal band and the dark lower third. Without a reference, `extra` is absent.
- [x] R5. — Provider policy and failure ladder
  New settings `cover_ref_provider` / `cover_ref_model` (default `''`) in `NewsStageSettings` + `NEWS_STAGE_DEFAULTS`, appended as positional args 7 and 8 of `kk stage daily-cover` via `ARGS.cover`. `cover_ref_provider === ''` ⇒ no acquisition, no I/O, envelope identical to today. Set + reference hit ⇒ envelope uses `provider=cover_ref_provider`, `model=cover_ref_model` (omitted when empty), `referenceImages=[path]`, `extra`, and **no** `fallback`. Any image-gen failure on that call ⇒ one log line, rewrite the envelope to the original pinned provider/model/fallback without `referenceImages`/`extra`, retry once; a failure there fails the stage exactly as today. Remove `SCENE_REF_UNSUPPORTED_PROVIDERS`, `KK_COVER_FORCE_REF` and the `NODE_ENV === 'test'` short-circuit.
- [x] R6. — Record of what was used
  After a successful reference render, `dailyCover` merges `metadata.coverReference = {url?, path, provider, model}` into `23-cover/content.json`; a text-only render (miss or fallback) records nothing. Optional, lowest priority: one "封面参考图" line in the news run report when `coverReference` exists.
- [x] R7. — Docs (same commit as the surface, T3)
  `docs/04_DESIGN.md` daily-cover row (L2985): args 7/8, the two settings keys, brief `leadSourceUri`/`referenceImages`, the failure ladder, the off-by-default rule. `.spur/context/learnings.md`: dated lesson "MiniMax `subject_reference` is character-consistency only and `supportsReferenceImages` still returns true — never infer scene img2img from that flag".

**Out of scope / non-goals:** layout, typography, emblem (`cover-compositor.ts`, `layout-themes.json`, `xhxs-transparent.svg`); headline/episode-identity freeze; publishing; XHS/inline illustrations; Board day view; Google News URL resolution; choosing among multiple candidate images; face/watermark detection; any change to image-gen providers, `composePrompt` or preset schema; any change to `kk-news-generate.yaml` or its DAG test.

### Acceptance Criteria

- [x] AC1 — Concrete scene direction is test-pinned (req: R1)
  Given the updated reference and skill, `plugins/kk/tests/daily-visual-composition.test.ts` pins 10 patterns and 9 examples under the existing regex/≤240 rules, finds the chart/colour allowances and the kept refusals (`lettering`, `logo`, `recognizable real person`, `240 characters`), and finds one per-theme worked scene for all six themes in `daily-news-cover/SKILL.md`; the format's default subject no longer mentions `wafer`, `prism` or `lab` (`image-gen/tests/presets.test.ts`).
- [x] AC2 — Reference hit attaches the reference on the reference provider (req: R2, R3, R4, R5, R6)
  Given `cover_ref_provider=seedream`, `cover_ref_model=<model>` and a brief whose `referenceImages[0]` is an existing JPEG, when `kk stage daily-cover` runs against the fake `kk`, then the logged envelope has `provider: seedream`, that model, `referenceImages` = that path, `extra` = `COVER_REF_INSTRUCTION`, no `fallback`, and `23-cover/content.json` has `metadata.coverReference.provider === 'seedream'` (`apps/cli/tests/kk-workflow-stages.test.ts`, F614 suite). Separately, `acquireLeadReference` with an injected curl runner serving an og:image page and a JPEG writes `<date>_07_cover_source-ref.jpg` and logs `cover ref: hit <url>` (`plugins/kk/tests/cover-reference.test.ts`).
- [x] AC3 — Reference miss renders text-only and leaves nothing behind (req: R3, R5)
  Given a set `cover_ref_provider`, each of: no og tag, non-https og URL, skip host, curl failure, oversize, wrong content type, HTML bytes served as `image/jpeg`, redirect to http — `acquireLeadReference` returns `{path: null, reason}` with a distinct reason, writes no ref file and logs exactly one `cover ref: miss (<reason>)` line (`cover-reference.test.ts`); and the stage with no usable reference logs the envelope with the pinned provider/model/fallback, no `referenceImages`/`extra`, exit 0 (F614 suite).
- [x] AC4 — Reference provider error falls back to the pinned provider (req: R5)
  Given the fake `kk` fails whenever the envelope contains `referenceImages`, when the stage runs with a reference hit, then two envelopes are logged (reference provider, then the original pinned provider/model/fallback without `referenceImages`/`extra`), one `cover ref fallback:` line is printed, the stage exits 0 and `content.json` has no `coverReference` (F614 suite).
- [x] AC5 — Off by default is byte-identical (req: R5)
  Given `cover_ref_provider` empty (6-arg invocation and explicit `'' ''` args 7/8) and a brief carrying `leadSourceUri` and `referenceImages`, the logged envelope deep-equals the pre-change envelope (`job, format, style, vars, maxImages, provider, model[, fallback]` only), no `curl` is spawned (fake `curl` on PATH logs calls), and no `*_07_cover_source-ref.*` file exists (F614 suite); `NEWS_STAGE_DEFAULTS.cover_ref_provider === ''` and `ARGS.cover` emits 8 args (`apps/cli/tests/commands/content-generate.test.ts` / `content-generate-rows.test.ts`).
- [x] AC6 — The third-party image never leaves 23-cover (req: R3)
  The ref file is written only as `23-cover/<date>_07_cover_source-ref.{jpg,png}`; `dailyBundleVariants` and `coverNormalizeBody` read/delete only explicitly named cover files (`daily-stages.ts:3268`, `kk-workflow-stages.ts:969-1007`), asserted by a test that runs `daily-cover-normalize` with a ref file present and checks it is neither renamed nor copied.
- [x] AC7 — Gates (req: R1-R7)
  `bun run lint` clean; `bun run test` exit 0 with ≥90% line/function coverage on every changed file; `bun run gate` green except the pre-existing `no-dead-run-scoped-citation` rule failure, recorded as pre-existing.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-12T00:17:05.040Z

- **Q: Gate Plan B on provider capability or an explicit setting?** Closed: explicit `cover_ref_provider` only. `minimax.supportsReferenceImages` returns true but is character-only, so a capability probe is unsafe.
- **Q: Where does the reference instruction live?** Closed: `imageGen.extra` set by `dailyCover` (existing job field). Rejected: a new preset segment (schema change for one caller).
- **Q: Network client?** Closed: `curl` via `spawnSync` behind an injectable runner, because `dailyCover`/`timed` are synchronous and curl gives https-only (`--proto =https --proto-redir =https`), redirect caps, size caps and `%{content_type}` natively. Rejected: async `fetch` (would make the stage async for one call).
- **Q: Which ref provider is pinned?** Deferred to the operator: no default is shipped. Recommended trial value `seedream` + a `doubao-seedream-4-5-*`/`5-0` model (needs `ARK_API_KEY`); `codex-cli` also qualifies. Owner: Robin, after the live comparison.
- **Q: Fallback list during the reference attempt?** Closed: none. image-gen skips non-ref fallbacks when refs are present (`image-gen/src/index.ts:339-350`), so the ladder lives in `dailyCover`: one reference attempt, then the original pinned envelope.
- **Q: Google News redirect resolution, Board surface?** Deferred (YAGNI): revisit if the live miss rate on real runs is >60% or the operator asks for the Board view.

### Design

**WHAT / WHY.** The cover background should depict the lead story's tangible subject. Plan A (always on) changes only authored direction: skill, shared reference, default subject. Plan B (opt-in) conditions the render on the lead article's `og:image` through a reference-capable provider. It is off by default because the shipped pin (`minimax/image-01`) has character-only references.

**Frozen names**

| Name | Where | Value / shape |
| --- | --- | --- |
| `cover_ref_provider`, `cover_ref_model` | `NewsStageSettings`, `NEWS_STAGE_DEFAULTS` (`apps/cli/src/commands/content-generate.ts`) | `string`, default `''`; config `workflows.kk-news-generate.cover_ref_provider` |
| `kk stage daily-cover` args | `ARGS.cover` | `<work_dir> <run_date> <plugins_path> <provider> <model> <fallback> <ref_provider> <ref_model>` (7/8 optional, default `''`) |
| `plugins/kk/scripts/cover-reference.ts` | new sibling | exports `extractOgImageUrl(html, baseUrl): string \| null`, `acquireLeadReference(opts): LeadReference`, `type CurlRunner`, `interface LeadReference { path: string \| null; url?: string; reason: string }` |
| `acquireLeadReference` opts | | `{ coverDir, runDate, sourceUri?, overrides?: string[], curl?: CurlRunner, env?: NodeJS.ProcessEnv }` |
| ref file | | `23-cover/<run_date>_07_cover_source-ref.{jpg,png}` |
| `COVER_REF_INSTRUCTION` | exported const in `cover-reference.ts` | one English sentence (R4); test asserts the envelope `extra` equals it |
| `metadata.coverReference` | `23-cover/content.json` | `{ url?: string; path: string; provider: string; model: string }` |
| log lines (stderr) | | `cover ref: hit <url>` · `cover ref: override <path>` · `cover ref: cached <path>` · `cover ref: miss (<reason>)` · `cover ref fallback: retrying text-only on <provider>/<model>` |
| miss reasons | | `disabled`, `no-source`, `non-https`, `skip-host`, `page-fetch`, `no-og-image`, `image-fetch`, `content-type`, `too-large`, `bad-magic` |

**Algorithm: `dailyCover(args)`** (`plugins/kk/scripts/daily-stages.ts:1351`)
1. Build `imageGen` exactly as today (brief subject, format/style pins, provider, model, fallback).
2. If `refProvider === ''`, write the envelope, run image-gen and return. No acquisition, no log line, no new file (AC5).
3. Otherwise `ref = acquireLeadReference({coverDir, runDate, sourceUri: brief.leadSourceUri, overrides: brief.referenceImages})`. A miss is handled like step 2 (pinned envelope) after the module's single miss line.
4. On a hit, build `refGen = {...imageGen, provider: refProvider, model?: refModel, referenceImages: [ref.path], extra: COVER_REF_INSTRUCTION}` and delete `fallback`. Write it and run image-gen.
5. On a throw in step 4, log the fallback line, rewrite the envelope with the original `imageGen` and run once more. A throw here propagates (stage fails as today).
6. After a successful step 4, read `content.json`, merge `metadata.coverReference`, write it back.

**Algorithm: `acquireLeadReference`** (order matters)
1. `env.KK_COVER_DISABLE_OG_REF === '1'` → miss `disabled`.
2. The first `overrides[]` entry that is an existing file → `override` (no copy, no network).
3. Cached `<date>_07_cover_source-ref.{jpg,png}` exists → `cached`.
4. `sourceUri` empty → `no-source`; not `https:` → `non-https`; host in skip list (suffix match) → `skip-host`.
5. Page: `curl -fsSL --proto =https --proto-redir =https --max-redirs 3 --max-time 5 --max-filesize 1048576 <uri>`. Non-zero exit or empty body → `page-fetch`. `extractOgImageUrl` null → `no-og-image`.
6. Image: same flags with `--max-filesize 5242880 -o <tmp> -w '%{content_type}'`. Non-zero → `image-fetch`. Content type not `image/jpeg|image/png` → `content-type`. Size >5 MB → `too-large`. Magic bytes (`FF D8 FF` / `89 50 4E 47`) mismatch → `bad-magic`. Then rename `<tmp>` to the final name, with the extension taken from the magic bytes, not the URL. Every miss after step 6 starts deletes `<tmp>`.

**Anti-patterns (do not)**
- Do not probe `provider.supportsReferenceImages` to decide Plan B.
- Do not touch `composePrompt`, preset schemas or image-gen providers. Do not add a `fallback` list to the reference attempt.
- Do not keep `process.env.NODE_ENV` checks, `KK_COVER_FORCE_REF` or `SCENE_REF_UNSUPPORTED_PROVIDERS`.
- Do not copy the ref image outside `23-cover/`, and do not name it with the `_07_cover_cover` stem.
- Do not grow `daily-stages.ts` beyond the call site and the import. Do not edit `kk-news-generate.yaml`.
- Do not mock image-gen internals to test the ladder; use the existing fake `kk` envelope log.

**Primary targets:** `plugins/kk/scripts/cover-reference.ts` (new), `plugins/kk/scripts/daily-stages.ts` (`dailyCover`; remove draft helpers L1283-1349), `apps/cli/src/commands/content-generate.ts`, `plugins/kk/skills/daily-news-cover/SKILL.md`, `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`, `plugins/generations/image-gen/presets/formats/daily-news-podcast-cover.yaml`, `plugins/generations/dailynews-gen/src/script-plan.ts`, `docs/04_DESIGN.md`, `.spur/context/learnings.md`. Tests: `plugins/kk/tests/cover-reference.test.ts` (new), `plugins/kk/tests/daily-visual-composition.test.ts`, `plugins/generations/image-gen/tests/presets.test.ts`, `apps/cli/tests/kk-workflow-stages.test.ts` (F614 suite + lone-runner copies at L288-289 and L3236-3246), `apps/cli/tests/commands/content-generate{,-rows}.test.ts`, and `plugins/generations/dailynews-gen/tests/script-plan.test.ts`.

**Constraints carried from capture (verified):** image-gen skips non-ref fallback candidates when refs exist (`image-gen/src/index.ts:339-350`). Seedream accepts refs only on `doubao-seedream-4-0-*`/`4-5-*`/`5-0*` (`providers/seedream.ts:14`). `h3-local` is too slow for 04:30 and `zai` is text-only. Worst case the fetch adds about 10 s (two 5 s calls), and only when opted in.

**Dependencies / handoff:** none upstream (`dependencies: []`). It builds on shipped F614/0163 (`daily-cover`), 0166 (fallback arg) and 0347/0385 (brief shape). Downstream gets the stage args 7/8 and `metadata.coverReference`, which a later Board view can consume.

**Concurrency:** no `wip` tasks (checked 2026-12-11). Untracked `docs/tasks/0537_*` is the cancelled duplicate.

### Plan

0. **Precondition.** Working tree at or after `15722da3`. Run `proto trust .prototools` if this is a fresh worktree. After editing `plugins/kk/scripts/`, run `bun scripts/bundle-plugins.ts` (worktree launch preflight).
1. **Failure list first (R3, R5; AC2-AC5).** Write `plugins/kk/tests/cover-reference.test.ts` with an injected `CurlRunner` covering hit, override, cached, disabled, and every miss reason (a distinct reason each, no leftover file, exactly one log line). Add the stage cases to the F614 suite in `apps/cli/tests/kk-workflow-stages.test.ts`: off-by-default deep-equal plus a fake `curl` on PATH that must stay uncalled; a hit through the brief `referenceImages`; a miss; a fake `kk` that fails on `referenceImages` (fallback ladder); and `coverReference` in `content.json`. All tests start red.
2. **Implement `cover-reference.ts` (R3, R4).** Move `extractOgImageUrl` from the draft and add `acquireLeadReference` and `COVER_REF_INSTRUCTION` per Design. Add the file to both lone-runner copy lists.
3. **Rewrite `dailyCover` (R5, R6).** Parse args 7/8 and follow the Design algorithm. Delete the draft helpers and constants (`daily-stages.ts:1283-1349`) and restore the F614 JSDoc above `dailyCover`.
4. **Settings plumbing (R5).** Add `cover_ref_provider`/`cover_ref_model` to `NewsStageSettings` and `NEWS_STAGE_DEFAULTS`, and append both to `ARGS.cover`. Extend `apps/cli/tests/commands/content-generate.test.ts` and `content-generate-rows.test.ts` (unknown key still exits 2; new keys accepted as strings).
5. **Plan A content (R1).** Edit the visual-composition Refusals and add E9. Add the per-theme worked scenes to the skill. Replace the podcast-cover default subjects. Update `daily-visual-composition.test.ts` (9 examples, allowances, six themes) and `presets.test.ts` (default-subject assertion, no `wafer|prism|lab`).
6. **Schema declaration (R1.4, R2).** Add optional `theme`/`category` to `ScriptPlanCoverObject*`. Add a dailynews-gen test: a cover object with them validates, and one without them still validates. Add an old-shape-brief test, `{subject, headline}` only, so `coverBrief`/`briefCoverMeta` keep today's result.
7. **AC6 test.** Run `daily-cover-normalize` with a `*_07_cover_source-ref.jpg` present and assert the file is untouched and not renamed to the cover.
8. **Optional R6 report line.** Only if cheap in `news-report-gen`, otherwise record it as skipped in Solution.
9. **Docs (R7).** Update the `docs/04_DESIGN.md` daily-cover row and add the dated `.spur/context/learnings.md` lesson, in the same commit as steps 3-4.
10. **Gates (AC7).** Run `bun run lint`, then `bun run test` (read the exit code; per-file coverage ≥90%), then `bun run gate`. Record the `no-dead-run-scoped-citation` failure as pre-existing.
11. **Repeatable artifact.** A test or script writes `.spur/run/0538-cover-ab/manifest.json`, recording for a fixed fixture: the envelopes (off, hit, fallback), the ref path, and the miss reasons.
12. **Live verification (operator, needs creds, last).** Sync the install (`bun run tools:fresh` → rsync lines; copy `apps/cli/dist/index.js` after `bun run build`). Re-render run `20261211` into `.works/kk-news-generate/20261211/23-cover/preview-v4-ab/` (never overwrite the published `23-cover/`), using lead `https://arstechnica.com/ai/2026/12/gemini-notebook-upgrade-promises-93-fewer-hallucinations`. Produce three renders, (a) Plan A only, (b) Plan A + B with `seedream`, (c) the existing v3, for operator sign-off.

### Solution

Change-map (auto-generated — implement step did not record a Solution).
Each entry cites the first changed line per file (`file:line`).

| Change (`file:line`) |
|----------------------|
| `apps/cli/src/commands/content-generate.ts:120` |
| `apps/cli/src/commands/content-generate.ts:155` |
| `apps/cli/src/commands/content-generate.ts:728` |
| `apps/cli/tests/kk-workflow-stages.test.ts:1331` |
| `apps/cli/tests/kk-workflow-stages.test.ts:2691` |
| `apps/cli/tests/kk-workflow-stages.test.ts:2698` |
| `apps/cli/tests/kk-workflow-stages.test.ts:2864` |
| `apps/cli/tests/kk-workflow-stages.test.ts:292` |
| `apps/cli/tests/kk-workflow-stages.test.ts:3544` |
| `apps/cli/tests/kk-workflow-stages.test.ts:40` |
| `docs/04_DESIGN.md:2985` |
| `docs/tasks/0515_expand-content-types-registry-and-backfill-publishing-profil.md:113` |
| `docs/tasks/0515_expand-content-types-registry-and-backfill-publishing-profil.md:129` |
| `docs/tasks/0515_expand-content-types-registry-and-backfill-publishing-profil.md:148` |
| `docs/tasks/0515_expand-content-types-registry-and-backfill-publishing-profil.md:7` |
| `docs/tasks/0516_multi-format-4-publish-bundle-json-freeze-stages-and-desk-pu.md:120` |
| `docs/tasks/0516_multi-format-4-publish-bundle-json-freeze-stages-and-desk-pu.md:135` |
| `docs/tasks/0516_multi-format-4-publish-bundle-json-freeze-stages-and-desk-pu.md:7` |
| `docs/tasks/0517_async-spur-workflow-launches-workflow-run-id-persistence-and.md:139` |
| `docs/tasks/0517_async-spur-workflow-launches-workflow-run-id-persistence-and.md:157` |
| `docs/tasks/0517_async-spur-workflow-launches-workflow-run-id-persistence-and.md:7` |
| `docs/tasks/0518_shared-externaljobspanel-for-colab-gpu-renders-in-daily-ai-v.md:111` |
| `docs/tasks/0518_shared-externaljobspanel-for-colab-gpu-renders-in-daily-ai-v.md:126` |
| `docs/tasks/0518_shared-externaljobspanel-for-colab-gpu-renders-in-daily-ai-v.md:143` |
| `docs/tasks/0518_shared-externaljobspanel-for-colab-gpu-renders-in-daily-ai-v.md:7` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:124` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:128` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:140` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:144` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:163` |
| `docs/tasks/0519_manifest-driven-canonical-platform-ids-and-get-api-desk-chan.md:7` |
| `docs/tasks/0520_first-party-botreadbackimporter-over-kk-bot-plan-and-exec-fo.md:114` |
| `docs/tasks/0520_first-party-botreadbackimporter-over-kk-bot-plan-and-exec-fo.md:129` |
| `docs/tasks/0520_first-party-botreadbackimporter-over-kk-bot-plan-and-exec-fo.md:7` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:122` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:126` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:137` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:141` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:159` |
| `docs/tasks/0521_channel-aware-studio-publish-drawer-and-dynamic-voiceinsight.md:7` |
| `docs/tasks/0522_media-desk-2-0-shell-polish-drag-and-drop-content-kanban-and.md:137` |
| `docs/tasks/0522_media-desk-2-0-shell-polish-drag-and-drop-content-kanban-and.md:154` |
| `docs/tasks/0522_media-desk-2-0-shell-polish-drag-and-drop-content-kanban-and.md:7` |
| `docs/tasks/0523_insights-timerangepresets-csv-manual-modals-learn-rules-and-.md:111` |
| `docs/tasks/0523_insights-timerangepresets-csv-manual-modals-learn-rules-and-.md:126` |
| `docs/tasks/0523_insights-timerangepresets-csv-manual-modals-learn-rules-and-.md:7` |
| `docs/tasks/0524_styles-presets-editable-writing-rules-full-style-crud-and-mu.md:113` |
| `docs/tasks/0524_styles-presets-editable-writing-rules-full-style-crud-and-mu.md:128` |
| `docs/tasks/0524_styles-presets-editable-writing-rules-full-style-crud-and-mu.md:150` |
| `docs/tasks/0524_styles-presets-editable-writing-rules-full-style-crud-and-mu.md:7` |
| `docs/tasks/0525_format-adaptive-studio-workbench-article-image-storyboard-so.md:113` |
| `docs/tasks/0525_format-adaptive-studio-workbench-article-image-storyboard-so.md:117` |
| `docs/tasks/0525_format-adaptive-studio-workbench-article-image-storyboard-so.md:128` |
| `docs/tasks/0525_format-adaptive-studio-workbench-article-image-storyboard-so.md:132` |
| `docs/tasks/0525_format-adaptive-studio-workbench-article-image-storyboard-so.md:7` |
| `docs/tasks/0526_add-0005-desk-merge-migration-to-kk-db-and-backup-first-idem.md:117` |
| `docs/tasks/0526_add-0005-desk-merge-migration-to-kk-db-and-backup-first-idem.md:133` |
| `docs/tasks/0526_add-0005-desk-merge-migration-to-kk-db-and-backup-first-idem.md:7` |
| `docs/tasks/0527_switch-opendeskstore-and-cli-board-callers-to-unified-kk-db-.md:109` |
| `docs/tasks/0527_switch-opendeskstore-and-cli-board-callers-to-unified-kk-db-.md:124` |
| `docs/tasks/0527_switch-opendeskstore-and-cli-board-callers-to-unified-kk-db-.md:7` |
| `plugins/kk/scripts/daily-stages.ts:1278` |
| `plugins/kk/scripts/daily-stages.ts:1283` |
| `plugins/kk/scripts/daily-stages.ts:1289` |
| `plugins/kk/scripts/daily-stages.ts:1291` |
| `plugins/kk/scripts/daily-stages.ts:1326` |
| `plugins/kk/scripts/daily-stages.ts:1353` |
| `plugins/kk/scripts/daily-stages.ts:1368` |
| `plugins/kk/scripts/daily-stages.ts:1373` |
| `plugins/kk/scripts/daily-stages.ts:71` |
| `plugins/kk/scripts/cover-reference.ts:1` |
| `plugins/kk/tests/cover-reference.test.ts:1` |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | Plan A (concrete visual direction) shipped earlier and is outside this diff: commit `1dee91af` (theme→concrete-visual table + per-theme worked scenes) and `92d2692e`/`92827c05`/`69c767c0` (layout/typography/emblem). Structure pins green on the final tree: `plugins/generations/image-gen/tests/presets.test.ts` (35 pass), `plugins/kk/tests/daily-visual-composition.test.ts` (4 pass), `plugins/generations/dailynews-gen/tests/script-plan.test.ts` (38 pass). All drive-by edits to R1 files were reverted, so this change does not re-touch them. |
| R2 | MET | Brief contract consumed at `plugins/kk/scripts/daily-stages.ts:1340` (`leadSourceUri`) and `:1343` (`referenceImages`, operator key, absolute local paths — an operator trust boundary, matching the requirement text). Written by the pre-existing `dailyEditorialRender`; unchanged. Test: `apps/cli/tests/kk-workflow-stages.test.ts` (F614 AC5 block — brief carrying both keys is read but not acted on when off). |
| R3 | MET | New `plugins/kk/scripts/cover-reference.ts` exporting `extractOgImageUrl` and `acquireLeadReference`. Bounds pinned by test and visible in source: HTTPS-only + HTTPS-only redirects `cover-reference.ts:28` (`BASE_CURL_FLAGS`, `--proto =https --proto-redir =https --max-redirs 3 --max-time 5`), page ≤1 MB `:21`, image ≤5 MB `:22`, skip hosts `:26`, content-type AND magic-byte cross-check (`sniffImageMagic`, `parseContentType`). `daily-stages.ts` growth is the import (`:71`) and the call site (`:1348`) only. Unit: `plugins/kk/tests/cover-reference.test.ts` (19 pass). |
| R4 | MET | Frozen `COVER_REF_INSTRUCTION` at `plugins/kk/scripts/cover-reference.ts:14`; attached as `imageGen.extra` only on the reference branch at `plugins/kk/scripts/daily-stages.ts:1357`; absent on the default/text-only envelope (`runPinned`, `:1327`). Pinned verbatim by `cover-reference.test.ts` and by the AC2 envelope assertions in `kk-workflow-stages.test.ts`. |
| R5 | MET | Settings `cover_ref_provider`/`cover_ref_model` (default `''`) at `apps/cli/src/commands/content-generate.ts:120` (interface) and `:155` (defaults); positional args 7/8 at `:728`. Off-by-default short-circuit: `plugins/kk/scripts/daily-stages.ts:1337` returns before any acquisition or I/O. Failure ladder: miss → `runPinned()` `:1350`; provider throw → one `cover ref fallback: retrying text-only on <provider>/<model> (<error>)` line then `runPinned()` `:1372`. Tests: AC5 byte-identical envelope + zero curl spawns; AC3 full miss ladder; AC4 two-envelope fallback, exit 0. |
| R6 | MET | `metadata.coverReference = { path, provider, model, url? }` merged only after a successful reference render at `plugins/kk/scripts/daily-stages.ts:1378`; `url` omitted for override/cached hits (`:1383`); nothing recorded on miss or fallback. Test: AC2 asserts the object; AC4 asserts absence after fallback. |
| R7 | MET | `docs/04_DESIGN.md` daily-cover row documents args 7/8, both settings keys, brief `leadSourceUri`/`referenceImages`, the failure ladder and the off-by-default rule. `.spur/context/learnings.md` carries the dated MiniMax `subject_reference` lesson (character-consistency only; `supportsReferenceImages` is not a scene-img2img capability signal). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/kk/tests/daily-visual-composition.test.ts` (4 pass) and `plugins/generations/image-gen/tests/presets.test.ts` (35 pass) on the final tree; direction content lives in commits `1dee91af`/`92d2692e`, not in this diff. |
| AC2 | MET | test | `apps/cli/tests/kk-workflow-stages.test.ts` F614 "reference hit attaches the reference on the reference provider" — envelope `provider: seedream`, model, `referenceImages=[path]`, `extra === COVER_REF_INSTRUCTION`, no `fallback`; `23-cover/content.json` has `metadata.coverReference`. |
| AC3 | MET | test | `plugins/kk/tests/cover-reference.test.ts` — each miss (no og tag, non-https og URL, skip host incl. subdomains, curl failure, redirect-to-http refusal, exit-63 and streamed oversize, wrong content-type, HTML-as-jpeg, magic mismatch) returns `{ path: null, reason }` with a distinct reason, leaves no ref/tmp file, and logs exactly one `cover ref: miss (<reason>)` line. |
| AC4 | MET | test | `apps/cli/tests/kk-workflow-stages.test.ts` F614 "reference provider error falls back" — fake `kk` throws whenever `referenceImages` is present; two envelopes logged (ref provider, then original pinned provider/model/fallback without `referenceImages`/`extra`), exactly one `cover ref fallback:` line, stage exits 0, no `coverReference`. |
| AC5 | MET | test | `apps/cli/tests/kk-workflow-stages.test.ts` F614 "off by default is byte-identical" — 6-arg and explicit `'' ''` invocations; logged envelope deep-equals the pre-change key set; fake `curl` on PATH records zero calls; no `*_07_cover_source-ref.*` created, despite the brief carrying `leadSourceUri` + `referenceImages`. |
| AC6 | MET | test | `plugins/kk/tests/daily-cover-normalize.test.ts` runs `daily-cover-normalize` with a ref file present and asserts it is neither renamed nor copied; ref dest is only `<coverDir>/<runDate>_07_cover_source-ref.{jpg,png}` (`plugins/kk/scripts/cover-reference.ts:260`). |
| AC7 | MET | test | `spur task gate 0538 light` → PASS on the final tree (4 checks, 0 skipped: `format-lint:changed`, `typecheck:apps/cli`, `test:apps/cli`, `rules:pre`). Full suite earlier in this run: 7153 pass / 1 pre-existing environmental failure. `bun run gate` was not re-run in this worktree — see "Not claimed" below. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-12T00:17:14.840Z backlog → todo (system)
- 2026-12-12T00:31:12.850Z todo → wip (system)
- 2026-12-12T03:43:55.482Z wip → testing (system)
- 2026-12-12T03:43:57.606Z testing → done (system)

### Notes

Supersedes 0537 (cancelled: malformed section structure from first capture).
Status at capture: a first-cut of A+B is already in commit 1dee91af (daily-stages.ts, daily-news-cover/SKILL.md) with NO tests and NO live verification — review/harden, do not assume done.

