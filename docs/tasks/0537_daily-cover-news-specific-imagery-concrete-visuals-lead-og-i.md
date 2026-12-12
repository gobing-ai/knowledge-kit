---
schema_version: 1
name: "Daily cover: news-specific imagery (concrete visuals + lead og:image reference)"
status: cancelled
template: feature-impl
created_at: 2026-12-12T00:00:24.048Z
updated_at: "2026-12-12T00:01:49.847Z"
feature_id: F614

---

## 0537. Daily cover: news-specific imagery (concrete visuals + lead og:image reference)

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

### Requirements

- [ ] R1. — Plan A: concrete news-visual rules (skill + shared reference)
1. `plugins/kk/skills/daily-news-cover/SKILL.md`: keep the theme→concrete-visual table; add 3–5 worked
   examples per theme (scene string ≤240 chars, English, no text/logos/people) covering at least:
   product launch (e.g. tablet workspace with structured note cards and thin neural threads — NO app UI
   text), market selloff (dark trading display, steep red candlestick descent, no numerals), security
   (cracked steel padlock on server blade, red beacon), policy (courthouse/capitol facade, sealed
   dossier), research (optical bench / sensor array).
2. `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`: relax the parts that force
   abstraction. Specifically revisit "Refusals" (L132-142) and the ten patterns: allow depicting
   screens/charts/devices as long as they carry NO legible text/numbers; allow generic (non-logo)
   brand-signature colour cues; keep bans on logos, flags, recognizable people, readable text. The
   existing test `plugins/kk/tests/daily-visual-composition.test.ts` pins 10 patterns / 8 examples with
   regexes (`^[a-z][a-z0-9 ,.'-]*$`, no digits, ≤240) — update tests and examples together, keep the
   structural contract.
3. `plugins/generations/image-gen/presets/formats/daily-news-podcast-cover.yaml` and
   `.../styles/quasi-news-podcast.yaml`: keep "focal subject upper-centre, dark lower third" (compositor
   depends on it) but stop biasing toward a still-life/lab. Golden-prompt tests live in
   `plugins/generations/image-gen/tests/presets.test.ts` (R6 golden, byte-for-byte) — update goldens
   deliberately.
4. `news-editorial` `write` mode must author `cover.scene` + `cover.theme` + `cover.category`; verify the
   `script-write` prompt in `plugins/kk/workflows/kk-news-generate.yaml` (L195-199) makes the writer
   follow `daily-news-cover` mode `scene`, and that `cover.theme/category` survive
   `daily-script-check`/`dailynews-gen` validation (look in
   `plugins/generations/dailynews-gen/src/` for the master-plan schema; unknown keys may be rejected).

- [ ] R2. — Brief contract carries what Plan B needs
`23-cover/<date>_07_cover-brief.json` (written in `daily-stages.ts` `dailyEditorialRender`, ~L5729) must
carry: `subject`, `headline`, `theme?`, `category?`, `leadStoryTitle`, `leadSourceUri?`,
`episodeIdentity`. `coverBrief()` in `kk-workflow-stages.ts` (L913) and `briefCoverMeta()` (cover
normalize) must stay backward compatible with old briefs (missing new keys ⇒ unchanged behaviour).
Add a unit test that an old-shape brief still parses.

- [ ] R3. — Plan B: reference acquisition (testable, bounded)
Create a small pure module, e.g. `plugins/kk/scripts/cover-reference.ts` (do NOT keep growing
`daily-stages.ts`; note kk lone-runner tests copy sibling files — see the
`copyFileSync(coverCompositor, ...)` pattern in `apps/cli/tests/kk-workflow-stages.test.ts` L289/L3238 and
the "lone runner" note in AGENTS.md; any new sibling must be added to those copies and to
`scripts/bundle-plugins.ts` if needed):
- `extractOgImageUrl(html, baseUrl)`: og:image / og:image:secure_url / twitter:image, both attribute
  orders, relative URL resolution, https only.
- `fetchLeadReference({sourceUri, destDir, runDate, fetchImpl, now})`: injectable HTTP (default curl or
  `fetch`), 5 s per request / 10 s total, ≤1 MB HTML, ≤5 MB image, content-type allow-list, magic-byte
  sniff (JPEG/PNG) rather than trusting the extension, writes
  `23-cover/<date>_07_cover_source-ref.<ext>`, idempotent (cache hit returns the file), returns
  `{path|null, reason}` and logs one line (`cover ref: hit <url>` / `cover ref: miss (<reason>)`).
- Skip rules: non-https, `news.google.com` wrapper hosts (optionally resolve the final URL once with a
  HEAD/redirect follow limited to 3 hops), YouTube/HN hosts, empty body.
- Operator override: brief key `referenceImages: string[]` (absolute local paths) wins over fetching
  (lets the operator drop a better image in by hand). Env kill-switch `KK_COVER_DISABLE_OG_REF=1`.

- [ ] R4. — Plan B: prompt semantics when a reference is attached
When `referenceImages` is present, the composed prompt must tell the model to use the reference for
subject/composition/colour mood only, to re-render it as an original editorial image, to remove all
text/logos/watermarks/faces from the result, and to keep the upper-centre focal band and dark lower
third. Add a `refTemplate`/`refInstruction` segment to the format preset (preferred) or compose it in
`image-gen` `composePrompt` only when references exist — keep the no-reference prompt byte-identical so
the existing golden stays green. Add a golden for the with-reference prompt.

- [ ] R5. — Provider policy for reference mode
- Introduce an explicit workflow var (e.g. `cover_ref_provider`/`cover_ref_model`, default empty = Plan
  B off) in `plugins/kk/workflows/kk-news-generate.yaml` and its test
  (`apps/cli/tests/kk-news-generate-dag.test.ts` pins the var list — update deliberately), plumbed
  through `kk news generate` (`apps/cli/src/commands/content-generate.ts` ~L160 arg table) into
  `kk stage daily-cover` args (`kk-workflow-stages.ts` case 'daily-cover' passes `rest`).
- `dailyCover`: if a reference was obtained AND `cover_ref_provider` is set → use that provider/model for
  this call; otherwise (no ref, or ref provider unset) → current pinned provider, text-only. Remove the
  ad-hoc `SCENE_REF_UNSUPPORTED_PROVIDERS` set from the draft in favour of asking the provider
  (`supportsReferenceImages`) or the explicit var.
- Failure ladder: ref+refProvider → (any error) text-only on the pinned provider → existing
  `fallback` behaviour. Each rung logs one line; the run never fails because of Plan B alone.
- Cost guard: reference mode must not double-spend silently; log provider/model/ref used and record
  them in `23-cover/content.json` metadata (`coverReference: {url, path, provider, model}`).

- [ ] R6. — Observability and the run report
- `kk news report` / `23-cover` artifacts: surface "cover reference: hit/miss + source URL + provider"
  in `20261211_19_run-report_report.md` (see `plugins/generations/news-report-gen`) and, if cheap, in the
  Board Daily Voice day view (`apps/board`, `apps/cli/src/board/day.ts`). Optional / lowest priority.

- [ ] R7. — Docs
Update in the same commit as surface changes (constitution T3): `docs/04_DESIGN.md` (cover brief keys,
new workflow var, new stage behaviour), `docs/design/` cover section if one exists, `AGENTS.md` only if a
new "stage scripts must be rsynced" caveat appears. Add a dated lesson to `.spur/context/learnings.md`
about MiniMax `subject_reference` being character-only.

### R1 — Plan A: concrete news-visual rules (skill + shared reference)
1. `plugins/kk/skills/daily-news-cover/SKILL.md`: keep the theme→concrete-visual table; add 3–5 worked
   examples per theme (scene string ≤240 chars, English, no text/logos/people) covering at least:
   product launch (e.g. tablet workspace with structured note cards and thin neural threads — NO app UI
   text), market selloff (dark trading display, steep red candlestick descent, no numerals), security
   (cracked steel padlock on server blade, red beacon), policy (courthouse/capitol facade, sealed
   dossier), research (optical bench / sensor array).
2. `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`: relax the parts that force
   abstraction. Specifically revisit "Refusals" (L132-142) and the ten patterns: allow depicting
   screens/charts/devices as long as they carry NO legible text/numbers; allow generic (non-logo)
   brand-signature colour cues; keep bans on logos, flags, recognizable people, readable text. The
   existing test `plugins/kk/tests/daily-visual-composition.test.ts` pins 10 patterns / 8 examples with
   regexes (`^[a-z][a-z0-9 ,.'-]*$`, no digits, ≤240) — update tests and examples together, keep the
   structural contract.
3. `plugins/generations/image-gen/presets/formats/daily-news-podcast-cover.yaml` and
   `.../styles/quasi-news-podcast.yaml`: keep "focal subject upper-centre, dark lower third" (compositor
   depends on it) but stop biasing toward a still-life/lab. Golden-prompt tests live in
   `plugins/generations/image-gen/tests/presets.test.ts` (R6 golden, byte-for-byte) — update goldens
   deliberately.
4. `news-editorial` `write` mode must author `cover.scene` + `cover.theme` + `cover.category`; verify the
   `script-write` prompt in `plugins/kk/workflows/kk-news-generate.yaml` (L195-199) makes the writer
   follow `daily-news-cover` mode `scene`, and that `cover.theme/category` survive
   `daily-script-check`/`dailynews-gen` validation (look in
   `plugins/generations/dailynews-gen/src/` for the master-plan schema; unknown keys may be rejected).

### R2 — Brief contract carries what Plan B needs
`23-cover/<date>_07_cover-brief.json` (written in `daily-stages.ts` `dailyEditorialRender`, ~L5729) must
carry: `subject`, `headline`, `theme?`, `category?`, `leadStoryTitle`, `leadSourceUri?`,
`episodeIdentity`. `coverBrief()` in `kk-workflow-stages.ts` (L913) and `briefCoverMeta()` (cover
normalize) must stay backward compatible with old briefs (missing new keys ⇒ unchanged behaviour).
Add a unit test that an old-shape brief still parses.

### R3 — Plan B: reference acquisition (testable, bounded)
Create a small pure module, e.g. `plugins/kk/scripts/cover-reference.ts` (do NOT keep growing
`daily-stages.ts`; note kk lone-runner tests copy sibling files — see the
`copyFileSync(coverCompositor, ...)` pattern in `apps/cli/tests/kk-workflow-stages.test.ts` L289/L3238 and
the "lone runner" note in AGENTS.md; any new sibling must be added to those copies and to
`scripts/bundle-plugins.ts` if needed):
- `extractOgImageUrl(html, baseUrl)`: og:image / og:image:secure_url / twitter:image, both attribute
  orders, relative URL resolution, https only.
- `fetchLeadReference({sourceUri, destDir, runDate, fetchImpl, now})`: injectable HTTP (default curl or
  `fetch`), 5 s per request / 10 s total, ≤1 MB HTML, ≤5 MB image, content-type allow-list, magic-byte
  sniff (JPEG/PNG) rather than trusting the extension, writes
  `23-cover/<date>_07_cover_source-ref.<ext>`, idempotent (cache hit returns the file), returns
  `{path|null, reason}` and logs one line (`cover ref: hit <url>` / `cover ref: miss (<reason>)`).
- Skip rules: non-https, `news.google.com` wrapper hosts (optionally resolve the final URL once with a
  HEAD/redirect follow limited to 3 hops), YouTube/HN hosts, empty body.
- Operator override: brief key `referenceImages: string[]` (absolute local paths) wins over fetching
  (lets the operator drop a better image in by hand). Env kill-switch `KK_COVER_DISABLE_OG_REF=1`.

### R4 — Plan B: prompt semantics when a reference is attached
When `referenceImages` is present, the composed prompt must tell the model to use the reference for
subject/composition/colour mood only, to re-render it as an original editorial image, to remove all
text/logos/watermarks/faces from the result, and to keep the upper-centre focal band and dark lower
third. Add a `refTemplate`/`refInstruction` segment to the format preset (preferred) or compose it in
`image-gen` `composePrompt` only when references exist — keep the no-reference prompt byte-identical so
the existing golden stays green. Add a golden for the with-reference prompt.

### R5 — Provider policy for reference mode
- Introduce an explicit workflow var (e.g. `cover_ref_provider`/`cover_ref_model`, default empty = Plan
  B off) in `plugins/kk/workflows/kk-news-generate.yaml` and its test
  (`apps/cli/tests/kk-news-generate-dag.test.ts` pins the var list — update deliberately), plumbed
  through `kk news generate` (`apps/cli/src/commands/content-generate.ts` ~L160 arg table) into
  `kk stage daily-cover` args (`kk-workflow-stages.ts` case 'daily-cover' passes `rest`).
- `dailyCover`: if a reference was obtained AND `cover_ref_provider` is set → use that provider/model for
  this call; otherwise (no ref, or ref provider unset) → current pinned provider, text-only. Remove the
  ad-hoc `SCENE_REF_UNSUPPORTED_PROVIDERS` set from the draft in favour of asking the provider
  (`supportsReferenceImages`) or the explicit var.
- Failure ladder: ref+refProvider → (any error) text-only on the pinned provider → existing
  `fallback` behaviour. Each rung logs one line; the run never fails because of Plan B alone.
- Cost guard: reference mode must not double-spend silently; log provider/model/ref used and record
  them in `23-cover/content.json` metadata (`coverReference: {url, path, provider, model}`).

### R6 — Observability and the run report
- `kk news report` / `23-cover` artifacts: surface "cover reference: hit/miss + source URL + provider"
  in `20261211_19_run-report_report.md` (see `plugins/generations/news-report-gen`) and, if cheap, in the
  Board Daily Voice day view (`apps/board`, `apps/cli/src/board/day.ts`). Optional / lowest priority.

### R7 — Docs
Update in the same commit as surface changes (constitution T3): `docs/04_DESIGN.md` (cover brief keys,
new workflow var, new stage behaviour), `docs/design/` cover section if one exists, `AGENTS.md` only if a
new "stage scripts must be rsynced" caveat appears. Add a dated lesson to `.spur/context/learnings.md`
about MiniMax `subject_reference` being character-only.

## Acceptance criteria

- AC1 (A): Running the cover scene authoring on three sample leads (product launch, market selloff,
  vulnerability) yields scenes whose subject is recognisably the story's tangible object, passing the
  updated Refusals list; the examples in the reference are test-pinned.
- AC2 (B hit): With a lead whose page has an og:image and `cover_ref_provider` set to a ref-capable
  provider, `daily-cover` writes `*_07_cover_source-ref.*`, the `image-gen-in.json` contains
  `referenceImages`, and the produced `23-cover/content.json` records provider/model/ref. Verified by an
  offline test with an injected fetcher AND one live run (see Verification).
- AC3 (B miss): No og:image / fetch error / unsupported content-type / oversize ⇒ text-only render on
  the pinned provider, run exits 0, one `cover ref: miss (<reason>)` log line, no ref file left behind.
- AC4 (B provider error): Reference provider raising an error ⇒ automatic text-only retry; run exits 0.
- AC5: With `cover_ref_provider` unset (shipped default) behaviour is byte-identical to today: same
  `image-gen-in.json`, same prompt golden.
- AC6: No third-party image is ever copied into `30-variants/`, `4-publish/` payloads or the bundle.
- AC7: `bun run lint`, `bun run test` green with per-file coverage ≥90% for every new/changed file;
  `bun run gate` apart from the known pre-existing `no-dead-run-scoped-citation` rule failure
  (unrelated; record it as pre-existing rather than "fixing" it here).

## Test plan (E2E-first, per project rule: no unit tests written after the code)

Write the failure list first, then code:
1. Offline E2E: a local `Bun.serve` fixture serving an article HTML with og:image, an image endpoint, a
   no-og page, a 404, an HTML-as-image, an oversize image, a redirect-to-http. Drive
   `dailyCover` end-to-end through `kk executor run image-gen` with a fake image provider (see how
   `apps/cli/tests/kk-news-generate.e2e.test.ts` stubs agents and how image-gen tests use
   `KK_IMAGE_DRY_RUN=1`/fake providers). Assert the artifacts and log lines of AC2–AC6.
2. `KK_IMAGE_DRY_RUN=1` run proving the with-reference prompt (R4) and that no provider is spent.
3. Golden-prompt tests (R1.3/R4) in `plugins/generations/image-gen/tests/presets.test.ts`.
4. `daily-visual-composition.test.ts` updated for the relaxed reference.
5. Old-brief compatibility test (R2).
6. Produce a verifiable, repeatable artifact: `bun scripts/…` or a test that writes
   `.spur/run/<wbs>-cover-ab/{ref.jpg,cover-full.png,crop-1x1.png,manifest.json}` for a fixed fixture.

## Verification (manual, needs live creds — do last)

1. Sync checkout → installed kk (`bun run tools:fresh` prints the rsync lines; also copy
   `apps/cli/dist/index.js` if the CLI surface changed, per AGENTS.md "Editing apps/cli").
2. Re-run the cover stage for run `20261211` into a scratch dir (never overwrite the published
   `23-cover/`): use the existing preview pattern
   `.works/kk-news-generate/20261211/23-cover/preview-v3/` → create `preview-v4-ab/`.
   Lead sourceUri: `https://arstechnica.com/ai/2026/12/gemini-notebook-upgrade-promises-93-fewer-hallucinations`.
3. Compare three renders for review: (a) Plan A only, (b) Plan A + B, (c) current v3. Operator signs
   off visually.

## Out of scope

- Layout/typography/emblem (done). Re-publishing any past episode. Changing the headline/episode
  identity freeze. Fetching images for XHS cards or inline illustrations (could reuse the module later).
- Automatically choosing between multiple candidate images; face detection / watermark OCR (note as a
  follow-up if the audit of real runs shows problems).

## Pointers

- Skill: `plugins/kk/skills/daily-news-cover/SKILL.md`, `.../references/layout-themes.json`
- Shared reference: `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`
- Stages: `plugins/kk/scripts/daily-stages.ts` (`dailyCover`, `dailyEditorialRender`),
  `plugins/kk/scripts/kk-workflow-stages.ts` (`coverBrief`, `briefCoverMeta`, `coverNormalizeBody`)
- Compositor: `plugins/kk/scripts/cover-compositor.ts`
- image-gen: `plugins/generations/image-gen/src/{index.ts,job.ts,presets.ts,providers/*}`
- Presets: `plugins/generations/image-gen/presets/{formats/daily-news-podcast-cover.yaml,styles/quasi-news-podcast.yaml}`
- Workflow: `plugins/kk/workflows/kk-news-generate.yaml` (script-write prompt, vars), DAG test
  `apps/cli/tests/kk-news-generate-dag.test.ts`
- Related features: F614 (this task's home), L2, L4, D6 (runtime fallback), K3.

### Acceptance Criteria

- [ ] AC1 — (A): Running the cover scene authoring on three sample leads (product launch, market selloff,
  vulnerability) yields scenes whose subject is recognisably the story's tangible object, passing the
  updated Refusals list; the examples in the reference are test-pinned.
- [ ] AC2 — (B hit): With a lead whose page has an og:image and `cover_ref_provider` set to a ref-capable
  provider, `daily-cover` writes `*_07_cover_source-ref.*`, the `image-gen-in.json` contains
  `referenceImages`, and the produced `23-cover/content.json` records provider/model/ref. Verified by an
  offline test with an injected fetcher AND one live run (see Verification).
- [ ] AC3 — (B miss): No og:image / fetch error / unsupported content-type / oversize ⇒ text-only render on
  the pinned provider, run exits 0, one `cover ref: miss (<reason>)` log line, no ref file left behind.
- [ ] AC4 — (B provider error): Reference provider raising an error ⇒ automatic text-only retry; run exits 0.
- [ ] AC5 — With `cover_ref_provider` unset (shipped default) behaviour is byte-identical to today: same
  `image-gen-in.json`, same prompt golden.
- [ ] AC6 — No third-party image is ever copied into `30-variants/`, `4-publish/` payloads or the bundle.
- [ ] AC7 — `bun run lint`, `bun run test` green with per-file coverage ≥90% for every new/changed file;
  `bun run gate` apart from the known pre-existing `no-dead-run-scoped-citation` rule failure
  (unrelated; record it as pre-existing rather than "fixing" it here).

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

**Known constraints / traps (verify before coding)**

1. **MiniMax cannot do scene img2img.** `plugins/generations/image-gen/src/providers/minimax.ts`
   `buildSubjectReference` sends `subject_reference: [{type:'character', image_file}]` — a character
   consistency feature, not a scene/composition reference. The shipped cover pin is
   `minimax/image-01` (`~/.config/kk/config.yaml`, workflow vars `cover_provider/cover_model`). So Plan B
   needs a provider whose `supportsReferenceImages(model)` is true and whose reference semantics are
   real img2img: candidates `seedream` (doubao-seedream 4.x+, `providers/seedream.ts`), `codex-cli`
   (`--ref`), `h3-local` (`--reference`, very slow 6–28 min — not suitable for the daily path).
   `zai` is text-only. Decide the pin policy (see R5) and document it.
2. **`image-gen` skips fallback providers that lack reference support** (`index.ts` ~L339-350,
   `skipReason`). With `fallback` set and a reference attached, a non-ref provider is skipped; with no
   candidate left the run fails. The text-only retry in `dailyCover` must therefore drop the reference
   AND be allowed to use the original pinned provider.
3. **Many lead sources have no usable og:image**: Google News RSS (`news.google.com/rss/articles/...`
   redirect wrappers), Hacker News/YouTube items, plain-text posts, paywalled pages. Expect a ≥40% miss
   rate; Plan B must be best-effort and silent-on-miss.
4. **Rights / hygiene**: og:image is third-party press imagery. Never publish it as-is; it is only a
   conditioning input to a regenerated image. Do not store it outside the run dir; do not include it in
   any publish payload/bundle. Reject images with embedded text/logos/faces as sole subject is not
   detectable deterministically — mitigate with prompt (R4) and the Refusals list, and surface the
   reference path in the run report so the operator can audit.
5. `process.env.NODE_ENV === 'test'` currently short-circuits the fetch in the draft — replace with an
   injectable fetcher (R3) so tests exercise the real code path offline.
6. Network fetch inside a stage runner: keep it bounded (timeouts, max bytes, https only, no redirects to
   non-https, content-type must be image/jpeg|png, size ≤ provider limit; MiniMax is 10 MB, Seedream
   check docs). Never let the fetch block the daily 04:30 run for more than ~10 s total.

**Out of scope**

- Layout/typography/emblem (done). Re-publishing any past episode. Changing the headline/episode
  identity freeze. Fetching images for XHS cards or inline illustrations (could reuse the module later).
- Automatically choosing between multiple candidate images; face detection / watermark OCR (note as a
  follow-up if the audit of real runs shows problems).

**Pointers**

- Skill: `plugins/kk/skills/daily-news-cover/SKILL.md`, `.../references/layout-themes.json`
- Shared reference: `plugins/kk/skills/news-editorial/references/daily-visual-composition.md`
- Stages: `plugins/kk/scripts/daily-stages.ts` (`dailyCover`, `dailyEditorialRender`),
  `plugins/kk/scripts/kk-workflow-stages.ts` (`coverBrief`, `briefCoverMeta`, `coverNormalizeBody`)
- Compositor: `plugins/kk/scripts/cover-compositor.ts`
- image-gen: `plugins/generations/image-gen/src/{index.ts,job.ts,presets.ts,providers/*}`
- Presets: `plugins/generations/image-gen/presets/{formats/daily-news-podcast-cover.yaml,styles/quasi-news-podcast.yaml}`
- Workflow: `plugins/kk/workflows/kk-news-generate.yaml` (script-write prompt, vars), DAG test
  `apps/cli/tests/kk-news-generate-dag.test.ts`
- Related features: F614 (this task's home), L2, L4, D6 (runtime fallback), K3.

### Plan

<!-- Ordered implementation checklist. Fill before moving to todo/wip. -->

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

**Test plan (E2E-first, per project rule: no unit tests written after the code)**

Write the failure list first, then code:
1. Offline E2E: a local `Bun.serve` fixture serving an article HTML with og:image, an image endpoint, a
   no-og page, a 404, an HTML-as-image, an oversize image, a redirect-to-http. Drive
   `dailyCover` end-to-end through `kk executor run image-gen` with a fake image provider (see how
   `apps/cli/tests/kk-news-generate.e2e.test.ts` stubs agents and how image-gen tests use
   `KK_IMAGE_DRY_RUN=1`/fake providers). Assert the artifacts and log lines of AC2–AC6.
2. `KK_IMAGE_DRY_RUN=1` run proving the with-reference prompt (R4) and that no provider is spent.
3. Golden-prompt tests (R1.3/R4) in `plugins/generations/image-gen/tests/presets.test.ts`.
4. `daily-visual-composition.test.ts` updated for the relaxed reference.
5. Old-brief compatibility test (R2).
6. Produce a verifiable, repeatable artifact: `bun scripts/…` or a test that writes
   `.spur/run/<wbs>-cover-ab/{ref.jpg,cover-full.png,crop-1x1.png,manifest.json}` for a fixed fixture.

**Verification (manual, needs live creds — do last)**

1. Sync checkout → installed kk (`bun run tools:fresh` prints the rsync lines; also copy
   `apps/cli/dist/index.js` if the CLI surface changed, per AGENTS.md "Editing apps/cli").
2. Re-run the cover stage for run `20261211` into a scratch dir (never overwrite the published
   `23-cover/`): use the existing preview pattern
   `.works/kk-news-generate/20261211/23-cover/preview-v3/` → create `preview-v4-ab/`.
   Lead sourceUri: `https://arstechnica.com/ai/2026/12/gemini-notebook-upgrade-promises-93-fewer-hallucinations`.
3. Compare three renders for review: (a) Plan A only, (b) Plan A + B, (c) current v3. Operator signs
   off visually.

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-12T00:01:49.847Z backlog → cancelled (system)

