## [Unreleased]

## [0.2.22] - 2026-12-31

### Added

- feat(board): ship Online Research Board module (0593) (b2e410662)
<!-- src: apps/board/src/research/index.tsx:579 · confidence: HIGH -->

- feat(board): launch isolated STORM requests and recover status (0592) (38837fe5e)
<!-- src: apps/cli/src/board/research.ts:94 · confidence: HIGH -->

- feat(board): read STORM history and project report evidence (0591) (8f2ea11b3)
<!-- src: apps/cli/src/board/research.ts:682 · confidence: HIGH -->

### Fixed

- fix(board): harden research launch, replay, and gateway tests (c11f93ed3)
<!-- src: apps/cli/src/desk/runs.ts:86 · confidence: HIGH -->

### Other

- docs(g51): mark Online Research done and record verification (e2529f0ba)

- chore(wrap): dev-run G51 close-out writes (284e62250)

- docs: plan G51 online research in Spur Board (794c19e07)

- chore: disable bootstrap modules in spur config (5b19ba80b)

## [0.2.21] - 2026-12-29

### Added

- feat(jobs): media provider registries and durable generation jobs (B9, B81) (aa59caf9f)
<!-- src: apps/cli/src/job-agent.ts:342 · confidence: HIGH -->

### Fixed

- fix(jobs): settle an expired slot holder before taking the local slot (220202d38)
<!-- src: apps/cli/src/job-supervisor.ts:351 · confidence: HIGH -->

- fix(jobs): count verify retries and paid fallbacks in spend estimates (82831d99a)
<!-- src: apps/cli/src/job-spend.ts:121 · confidence: HIGH -->

### Changed

- refactor(kk): move shared config reader out of commands/content (af136d799)
<!-- src: apps/cli/src/kk-config.ts:12 · confidence: HIGH -->

### Other

- test(kk): keep the Commander tree out of the Board API bundle (810fb0e9b)
<!-- src: scripts/tests/board-package.test.ts:97 · confidence: HIGH -->

- chore(project): upgrade project dependencies (9734e1562)
<!-- src: package.json:17 · confidence: HIGH -->

- docs: mark B9 and B81 features and tasks done (cc21a260d)

- docs: refine B9 and B81 designs and tasks after review (53462c39d)

- docs: plan media provider registries and generation jobs over MCP (e44ac3f22)

## [0.2.20] - 2026-12-28

### Fixed

- fix(kk): SEO fetches that allow loopback resolve `localhost` without a DNS server, so they work when the resolver has no record for it
<!-- src: plugins/kk/scripts/seo-fetch.ts:250 -->

## [0.2.19] - 2026-12-28

### Fixed

- fix(kk): ask each decision's question and send item text as evidence, so fewer items fall back on a model refusal (1b1d5bab3)
<!-- src: package.json:19 · confidence: HIGH -->

### Other

- chore(config): enable the daily publish and collect schedules (dea2a4648)

## [0.2.18] - 2026-12-26

### Fixed

- fix(kk): block CN trade-war and PRC-retaliation body items before synthesis (083b2fbc2)
<!-- src: plugins/kk/scripts/cn-lead-gate.ts:580 · confidence: HIGH -->

- fix(kk): recover abandoned launches and handle SIGHUP (e63bb7414)
<!-- src: apps/cli/src/launch.ts:486 · confidence: HIGH -->

### Other

- chore: merge 092755e3 into main (296fae8f4)

- docs: mark lost check-receipt citations in tasks 0572 and 0573 (eaf3973ce)

## [0.2.16] - 2026-12-25

### Added

- feat(podcast-pub): add patch-cards operation for published episodes (9c668a239)
<!-- src: plugins/publishings/podcast-pub/src/index.ts:78 · confidence: HIGH -->

- feat(publishings): repair LinkedIn image upload and add media probe (E911) (30212af2b)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:1636 · confidence: HIGH -->

- feat(publish): hold signed-out rows; add opt-in Patchright driver (b7e3f936c)
<!-- src: apps/cli/src/publish-matrix.ts:1213 · confidence: HIGH -->

### Fixed

- fix: canonicalize the Board reader project path for symlinks (8171343a8)
<!-- src: apps/cli/src/board/reader.ts:210 · confidence: HIGH -->

- fix: replace a dangling spur symlink instead of failing (c3cabc2db)
<!-- src: scripts/link-spur.ts:53 · confidence: HIGH -->

- fix(publishings): wait for a late-rendering LinkedIn media editor (60a175567)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:1672 · confidence: HIGH -->

- fix: authenticate Board reader and news guard against Spur (4191af338)
<!-- src: apps/cli/src/board/reader.ts:192 · confidence: HIGH -->

- fix: raise timeouts for the visual reviewer and slow cancellation tests (483a035a5)
<!-- src: plugins/kk/scripts/daily-visual-review.ts:124 · confidence: HIGH -->

- fix(wechatmp-pub): upload the audio cover through the real chooser (99d102eff)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:307 · confidence: HIGH -->

- fix(image-gen): step points down until the card text panel fits (de75df6c5)
<!-- src: plugins/generations/image-gen/src/compose/card.ts:379 · confidence: HIGH -->

- fix: reject curated plans that cannot reach the episode floor (22fdd2026)
<!-- src: plugins/kk/scripts/daily-stages.ts:5641 · confidence: HIGH -->

- fix: make history-daily-report probe its pinned model, not the login (b77b41155)
<!-- src: .spur/config.yaml:171 · confidence: HIGH -->

### Other

- test: follow the current Collect UI and auth in the live verify script (9bf7be6f9)
<!-- src: apps/board/scripts/verify-collect-live.ts:455 · confidence: HIGH -->

- chore(scheduler): turn the 04:30 daily news job back on (c5bf1b6fa)
<!-- src: .spur/config.yaml:231 · confidence: HIGH -->

- docs(tasks): update tasks after verification (5f957dab0)

- build(kk-wiki): drop the kk-core dependency and sync the design doc (435d8329e)
<!-- src: packages/kk-wiki/package.json:13 · confidence: HIGH -->

- chore: merge eaa014abe into main (42565db7a)

- docs(podcast-pub): document patch-cards design operation (eaa014abe)

- test: isolate cover compositor temp-svg cleanup check (e6784d1cb)
<!-- src: plugins/kk/tests/cover-compositor.test.ts:292 · confidence: HIGH -->

- test(wechatmp-pub): follow the real cover chooser in daily-draft test (1521cf471)
<!-- src: plugins/publishings/wechatmp-pub/tests/daily-draft-fixes.test.ts:196 · confidence: HIGH -->

- chore(wrap): dev-runall feature:E911 close-out writes (3ac90c690)

- chore: add a script to archive old kk-news-generate runs (a033085b5)
<!-- src: scripts/move-kk-news-archive.sh:8 · confidence: HIGH -->

- chore(scheduler): add session upkeep jobs, toggle spur jobs (cc11cfe58)
<!-- src: .spur/config.yaml:315 · confidence: HIGH -->

- docs(features): add E911 LinkedIn image-upload repair and tasks (d72130736)

## [0.2.14] - 2026-12-23

### Added

- feat(publish): render Mermaid diagrams to PNGs for article channels (0552) (e905ef3b0)
<!-- src: packages/publish-harness/src/mermaid-images.ts:355 · confidence: HIGH -->

- feat(board): add IT Content interim console tab to Media Desk (79ccced12)
<!-- src: apps/board/src/desk/itc-tab.tsx:115 · confidence: HIGH -->

- feat(board): add Daily AI News interim console tab to Media Desk (a71c72b21)
<!-- src: apps/board/src/desk/daily-tab.tsx:15 · confidence: HIGH -->

- feat(board): add IT Content article run projection and /api/articles routes (7e910f87b)
<!-- src: apps/cli/src/board/article.ts:175 · confidence: HIGH -->

- feat(board): add article-family action kinds and kk article edit verb (f4fca2e89)
<!-- src: apps/cli/src/commands/content-edit.ts:372 · confidence: HIGH -->

### Fixed

- fix: lock HITL-only channels to draft and guard X autolinks (52002ff43)
<!-- src: apps/cli/src/publish-matrix.ts:340 · confidence: HIGH -->

- fix(publish-harness): lazy-load playwright in mermaid renderer (29bc97c47)
<!-- src: packages/publish-harness/src/mermaid-images.ts:276 · confidence: HIGH -->

- fix(ci): create GitHub Release on publish so the repo homepage shows the version (2aa63e5c4)
<!-- src: .github/workflows/publish.yml:102 · confidence: HIGH -->

- fix(ci): format 0564 verdict evidence for biome (9b80f1941)
<!-- src: .spur/memory/evidence/0564-verdict.json:2 · confidence: HIGH -->

- fix(wechatmp): refuse reward capability and duplicate article drafts (0406) (f8ebfdac7)
<!-- src: plugins/publishings/wechatmp-pub/src/cgi-draft.ts:519 · confidence: HIGH -->

- fix(board): reopen the desk store after a SQLite I/O error (a63ac31a5)
<!-- src: apps/cli/src/board/desk.ts:441 · confidence: HIGH -->

- fix(board): match daisyUI 5 card-border class in desk styles and E2E (a5adfc2e3)
<!-- src: apps/board/src/shared/board.css:1317 · confidence: HIGH -->

- fix(x-pub): block-safe article chunking and composer readback guard (0553) (883873912)
<!-- src: plugins/publishings/x-pub/src/article-blocks.ts:327 · confidence: HIGH -->

### Other

- docs: close G89 board status reconciliation and task 0567 (acd2bbfd)

- docs: transition verified feature records to done (2631b9f5)

- docs: close retired daily-voice features and record G89 dispositions (43598b06)

- docs: sync docs to shipped status and correct stale facts (08fe5ddf)

- docs: add 2026-12-22 session review report (a785b380)

- chore(wrap): record 0552/0553 session learnings (4dd2c47e)

- test(surfdash-pub): isolate spawn probe from workflow run env (fdc189c9)
<!-- src: plugins/publishings/surfdash-pub/tests/spawn-path-repro.test.ts:99 · confidence: HIGH -->

- docs(x-pub): record measured post composer contract and readback guard (f27a2cfc)

- chore(wrap): dev-run --all E92 close-out writes (012bf5d0)

- test(publish): cover staged Mermaid asset and CLI bundling (0552) (7de796a8)
<!-- src: scripts/bundle-plugins.test.ts:379 · confidence: HIGH -->

- docs(features): mark G88 Media Desk interim consoles done (dbfffd72)

- test(cli): drive kk news digest --push in process (e722e379)
<!-- src: apps/cli/tests/commands/news-digest-push-inproc.test.ts:63 · confidence: HIGH -->

- docs(plan): plan G88 Media Desk interim consoles for daily news and IT articles (3a49314b)

## [0.2.13] - 2026-12-20

### Added

- feat(board): add reload icon button and JSON syntax highlighting (bb2b566fa)
<!-- src: apps/board/src/desk/run-inspector-view.ts:347 · confidence: HIGH -->

- feat(board): restyle publish center and run inspector on daisyui v5 (e14fb84c7)
<!-- src: apps/board/src/desk/publish-center.tsx:408 · confidence: HIGH -->

- feat(board): restyle desk panels and studio on daisyui v5 (36f449d8f)
<!-- src: apps/board/src/desk/hub-panel.tsx:151 · confidence: HIGH -->

### Changed

- refactor(board): remove wiki reader and daily ai voice modules (5d8328ad4)
<!-- src: AGENTS.md:368 · confidence: HIGH -->

### Other

- chore(config): disable kk-session-refresh schedule job (73b46e4ed)
<!-- src: .spur/config.yaml:272 · confidence: HIGH -->

- chore(project): upgrade project dependencies (236addd9b)
<!-- src: package.json:15 · confidence: HIGH -->

## [0.2.12] - 2026-12-18

### Fixed

- fix(harness): run link-spur in post-checkout and record 0562 evidence (daf041379)
<!-- src: .lefthook.yml:34 · confidence: HIGH -->

- fix(harness): tighten worktree video venv resolution and landing notes (069a2dd9d)
<!-- src: scripts/tests/video-gen-env.ts:25 · confidence: HIGH -->

- fix(harness): run TSDoc rule in light gate and resolve worktree video venv (74ccbf9f9)
<!-- src: .spur/rules/recommended-pre-check.yaml:30 · confidence: HIGH -->

- fix(board): surface shell mutation transport errors and keep fetch platforms through the run seed merge (0a2b8281a)
<!-- src: apps/board/src/desk/index.tsx:270 · confidence: HIGH -->

### Other

- docs(tasks): update tasks after refinment (47a985685)

## [0.2.11] - 2026-12-18

### Added

- feat(board): add the full-width editorial schedule calendar, kk bot feedback collectors and Brand Studio (fda1fe13c)
<!-- src: apps/cli/src/desk/readback-sync.ts:22 · confidence: HIGH -->

- feat(board): consolidate publish into the Publish Center with freeze gate, tiered channel matrix and delivery receipts (1367547fe)
<!-- src: apps/board/src/desk/publish-center.tsx:194 · confidence: HIGH -->

- feat(news): guard the kk news schedule and bind the RSS gate to the episode guid (27bb6ba33)
<!-- src: scripts/guard-news-scheduler.ts:4 · confidence: HIGH -->

- feat(board): build the format-adaptive A/V production studio with answerText HITL and the storyboard-to-video brief bridge (2752dbe0b)
<!-- src: apps/board/src/desk/studio-av.tsx:579 · confidence: HIGH -->

- feat(board): build the Editorial & Visual Studio 3-column workbench and 4-branch image studio (bfa1068e5)
<!-- src: apps/board/src/desk/studio-editorial-view.ts:53 · confidence: HIGH -->

- feat(board): add the Run Inspector with run trace, artifact viewer and safe recovery actions (0eafff0cd)
<!-- src: apps/cli/src/desk/run-inspector.ts:803 · confidence: HIGH -->

- feat(board): build the Desk v3 six-tab shell with Command Hub and Needs Attention strip (d8d3c21a2)
<!-- src: apps/board/src/desk/hub-panel.tsx:22 · confidence: HIGH -->

### Fixed

- fix(board): satisfy Biome specificity and optional-chain lint on desk css and collectors (35e16ba8e)
<!-- src: apps/board/src/desk/collectors-view.ts:97 · confidence: HIGH -->

- fix(jike-pub): stop the test afterEach rm from deleting the next test's fixture (b33454f46)
<!-- src: plugins/publishings/jike-pub/tests/jike-pub.test.ts:43 · confidence: HIGH -->

- fix(news): keep gateway ok flags out of the guard result and record 0554/0555 evidence (1ca307712)
<!-- src: scripts/guard-news-scheduler.ts:150 · confidence: HIGH -->

### Other

- docs(tasks): rewrite 0556-0561 acceptance evidence rows with file:line anchors (828ac252d)

- chore: merge b33454f46 into main (48b772a90)

- chore(wrap): close G87 feature status and evidence note (d108f3596)

- chore: merge b8db37fea into sp/runall-g87-b283 (e5ec2c327)

- chore: merge 1ca307712 into main (b8db37fea)

- docs(desk): document the exported inspector and A/V view symbols (372d4c278)

- docs(tasks): drop stale scratch artifact citation from 0555 Plan (a531a1e50)

- chore(wrap): dev-runall 0554,0555 close-out learnings (6c4ae6077)

- chore(project): keep design prototypes out of Biome and ignore the Board scratch store (be7f3f20d)

- docs(tasks): plan G87 media desk v3 desktop and bot feedback loop (46c8240b9)

- docs(tasks): add scheduler guard and RSS-gate diagnosis tasks (96e9ba9f2)

## [0.2.10] - 2026-12-16

### Fixed

- fix(x-pub): compare composer text markup-agnostically and paste chunks through the clipboard (c696decc0)
<!-- src: plugins/publishings/x-pub/src/article-blocks.ts:253 · confidence: HIGH -->

- fix(surfdash-pub): keep all key-point labels in daily topics entries (1cf500619)
<!-- src: plugins/publishings/surfdash-pub/src/topic-claims.ts:147 · confidence: HIGH -->

- fix(news): keep localized episode titles within 80-char surfdash budget (8e11bdb0e)
<!-- src: plugins/kk/workflows/kk-news-generate.yaml:436 · confidence: HIGH -->

### Other

- chore: merge 8e11bdb0e into main (2a974216a)

## [0.2.9] - 2026-12-16

### Added

- feat(publish-presets): add Surfdash English article target to itc-main (5d9765d46)
<!-- src: plugins/kk/publish-presets/itc-main.json:36 · confidence: HIGH -->

- feat(kk): add daily-news-video skill with walkthrough and channel handoffs (0551) (de43b5969)
<!-- src: plugins/kk/skills/daily-news-video/SKILL.md:46 · confidence: HIGH -->

- feat(publishings): xhs video bridge, shipinhao draft confirmation, youtube preflight (0550) (9deb13eb7)
<!-- src: plugins/publishings/shipinhao-pub/src/selectors.ts:312 · confidence: HIGH -->

- feat(video-gen): daily short planner, synth and batched MuseTalk segments (0549) (e6dd53bd4)
<!-- src: plugins/generations/video-gen/src/daily-short-cli.ts:333 · confidence: HIGH -->

### Fixed

- fix(schedule): stop binding TYPESAFE_API_KEY in rendered jobs (1135a8be3)
<!-- src: plugins/kk/schedules/cron.tmpl:16 · confidence: HIGH -->

- fix(x-pub): guard against truncated article bodies on paste (eabf14502)
<!-- src: plugins/publishings/x-pub/src/index.ts:409 · confidence: HIGH -->

- fix(zenn-pub): refuse CJK-only tags that collapse to empty topics (c4336fd95)
<!-- src: plugins/publishings/zenn-pub/src/index.ts:103 · confidence: HIGH -->

- fix(weibo-pub): recognise the v5 editor history URL as a live article (26adcbc76)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:972 · confidence: HIGH -->

- fix(wechatmp-pub): count only uploaded images and define snapshot norm helper (4a59d272a)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:875 · confidence: HIGH -->

- fix(publish): report target URLs and status and forward platform options (a0aebe20b)
<!-- src: apps/cli/src/commands/content-publish.ts:464 · confidence: HIGH -->

- fix(publishings): classify duplicate podcast slug as effect none and collapse stale cross-links (481827be4)
<!-- src: plugins/publishings/podcast-pub/src/index.ts:147 · confidence: HIGH -->

- fix(kk): pre-check the daily script floor and rebuild refusal-emptied candidates (ccf9d04f3)
<!-- src: plugins/kk/scripts/daily-stages.ts:161 · confidence: HIGH -->

- fix(ci): install fonts-noto-cjk for the video-gen CJK outro render (b4e2c37a3)
<!-- src: .github/workflows/ci.yml:38 · confidence: HIGH -->

- fix(publish-harness): fail fast on a display-less headed browser launch (99ae15218)
<!-- src: packages/publish-harness/src/browser.ts:250 · confidence: HIGH -->

- fix(publishings): close 0550 cover-crop cleanup and bridge follow-ups (c25afe72c)
<!-- src: plugins/publishings/shipinhao-pub/src/cover-crop.ts:60 · confidence: HIGH -->

- fix(video-gen): close 0549 follow-ups on batching, retry and presenter inputs (3669c29a5)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:390 · confidence: HIGH -->

- fix(hooks): install locked workspace links before fresh worktree builds (6827eab51)
<!-- src: .lefthook.yml:32 · confidence: HIGH -->

- fix(video-gen): normalize Mandarin captions and update the podcast outro (193f186b7)
<!-- src: plugins/generations/video-gen/python/align_captions.py:79 · confidence: HIGH -->

### Other

- docs(tasks): repair dead run citations and add mermaid/X guardrail tasks (a9c5533ac)

- chore: merge 643d7125 into main (bdcf478ca)

- chore(project): upgrade project dependencies (030043c25)

- chore(schedule): refresh browser bot sessions twice daily (643d7125f)
<!-- src: .spur/config.yaml:282 · confidence: HIGH -->

- docs(d94): mark the video pipeline implemented and document short-video helpers (fd3131e56)

- docs(kk): correct daily-news-video handoff and walkthrough examples (c695054d5)

- docs(features): sync D94 to done after feature verification PASS (a1241c33e)

- docs(tasks): record 0550 review and completion (bd85395b6)

- docs(d94): prepare the video pipeline tasks and valid Gherkin scenarios (1bdeccef9)

- docs(tasks): cite the committed draft verification for 0548 (bd5f54d6a)

- chore(project): upgrade project dependencies (1bce10107)

- test: repair the fast tier after preset, paste and coverage drift (356bc77e3)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:3897 · confidence: HIGH -->

## [0.2.8] - 2026-12-14

### Fixed

- fix(news): require the visual change excerpt to be a literal substring (7bac2bd8)
<!-- src: plugins/kk/skills/news-editorial/SKILL.md:126 · confidence: HIGH -->

- fix(cli): let kk bot login --plugin pick the channel when a bot name or origin is shared (1f4e5da1)
<!-- src: apps/cli/src/bot-adapter.ts:71 · confidence: HIGH -->

- fix(cli): give the wechatmp ITC payload its 摘要 and a variant cover fallback (89d768c2)
<!-- src: apps/cli/src/itc-publish.ts:386 · confidence: HIGH -->

- fix(wechatmp2-pub): keep the 文档导入 body; 一键排版 becomes opt-in (874fedc9)
<!-- src: plugins/publishings/wechatmp2-pub/src/flow.ts:63 · confidence: HIGH -->

- fix(zenn-pub): push drafts so Zenn shows them and drop the non-schema slug key (73d21743)
<!-- src: plugins/publishings/zenn-pub/src/index.ts:211 · confidence: HIGH -->

### Other

- docs(design): record wechatmp2-pub 文档导入, zenn draft push and login --plugin (43f80a1d)

- chore: merge 7bac2bd8 into main (6db6aa47)

- test(cli): expect --plugin on kk bot login in the argv-shape fixture (e953aca3)
<!-- src: apps/cli/tests/commands/bot.test.ts:260 · confidence: HIGH -->

## [0.2.6] - 2026-12-13

### Added

- feat(cover): centralize news editorial cover system in daily-news-cover skill (92d2692e)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:932 · confidence: HIGH -->

- feat(cover): use transparent emblem, minimal news eyebrow, and AI tech-journalism presets (92827c05)
<!-- src: plugins/kk/scripts/cover-compositor.ts:514 · confidence: HIGH -->

- feat(cover): include SALTY CLUB in transparent emblem and bold news-broadcast typography (69c767c0)
<!-- src: plugins/kk/scripts/cover-compositor.ts:144 · confidence: HIGH -->

- feat(news): extend daily stages and update daily news cover skill (1dee91af)
<!-- src: plugins/kk/skills/daily-news-cover/SKILL.md:40 · confidence: HIGH -->

- feat(news): add lead og:image reference for the daily cover (0538) (7cbf1178)
<!-- src: plugins/kk/scripts/cover-reference.ts:186 · confidence: HIGH -->

- feat(video-gen): show the host bubble only inside presenter windows (149df06b)
<!-- src: plugins/generations/video-gen/src/props.ts:210 · confidence: HIGH -->

- feat(video-gen): force the AI生成 chip on every frame of every mode (502f7384)
<!-- src: plugins/generations/video-gen/src/brief.ts:58 · confidence: HIGH -->

- feat(video-gen): ship the salty-pilot style preset (ee2c7744)
<!-- src: plugins/generations/video-gen/presets/styles/salty-pilot.yaml:6 · confidence: HIGH -->

- feat(video-gen): one MuseTalk job per presenter window under a T4 budget (8de39ed4)
<!-- src: plugins/generations/video-gen/src/index.ts:385 · confidence: HIGH -->

- feat(video-gen): record per-segment presenter timing and a clip id (058c0140)
<!-- src: plugins/generations/video-gen/src/index.ts:410 · confidence: HIGH -->

- feat(news): refine daily cover visual direction and plan schema (0538) (4720bcbb)
<!-- src: plugins/generations/dailynews-gen/src/script-plan.ts:41 · confidence: HIGH -->

- feat(video-gen): retune the MuseTalk T4 cost model from the 0534 live jobs (7300c818)
<!-- src: plugins/generations/video-gen/src/visual-provider.ts:334 · confidence: HIGH -->

- feat(image-gen): add a local H3 provider and ship the daily card recipe (d5cd4681)
<!-- src: plugins/generations/image-gen/src/providers/h3-local.ts:272 · confidence: HIGH -->

- feat(news): keep only reviewed local artwork in the daily bundle (a1cf5b02)
<!-- src: apps/cli/src/publish-matrix.ts:2579 · confidence: HIGH -->

### Fixed

- fix(news): add humanizer-zh step, lead diversity, duplicate slug guard, and wechatmp picker cleanup (49f5ace9)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:3572 · confidence: HIGH -->

- fix(wechatmp-pub): upload a cover through the picker's hidden file input (0529) (afeb5a0e)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:1495 · confidence: HIGH -->

- fix(publish): freeze the run date into payloads and publish every Surfing locale (d2b5eac0)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:991 · confidence: HIGH -->

- fix(publish): inherit the bundle cover into every payload (0c115ef2)
<!-- src: apps/cli/src/publish-matrix.ts:694 · confidence: HIGH -->

- fix(video-gen): keep stage seconds additive for a stage timed twice (c632d078)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:593 · confidence: HIGH -->

- fix(video-gen): ship the video brief CLI bundled so an installed prepare can start (f75b6df9)
<!-- src: scripts/bundle-plugins.ts:172 · confidence: HIGH -->

- fix(publish): capture and replay the threads/linkedin session snapshot (8f8711a0)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:409 · confidence: HIGH -->

- fix(shipinhao): give the audio cover the vendor's commit budget and one re-attach (c2ea575b)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-flow.ts:48 · confidence: HIGH -->

- fix(shipinhao): refuse an audio file that breaks the form's intake contract (21f576ce)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-envelope.ts:135 · confidence: HIGH -->

- fix(audio): pin one delivery master and gate it before publish (2c5c429c)
<!-- src: plugins/kk/scripts/audio-master.ts:19 · confidence: HIGH -->

- fix(audio): use the sanctioned fs and output seams, and pin the envelope tests (fe882285)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-envelope.ts:16 · confidence: HIGH -->

### Changed

- refactor(commands): make --fix an option on /kk:article and /kk:news (b44c9670)
<!-- src: plugins/kk/commands/article.md:4 · confidence: HIGH -->

### Other

- docs(context): record the 2026-12-10 session-death recovery, tier-scoped retries and draft verification (ced83e1f)

- test(smart-seo): align test timeout with 60s close deadline under parallel load (f07df520)
<!-- src: plugins/kk/tests/smart-seo-workflow.test.ts:782 · confidence: HIGH -->

- chore: merge f07df520 into main (c0b3fdbe)

- chore(project): bump the locked workspace versions to 0.2.5 (5a7a0c5f)
<!-- src: bun.lock:28 · confidence: HIGH -->

- docs(spur): propose D92 digital-human short-video pilot feature and tasks 0529-0536 (b369f356)

- Merge pull request #19 from gobing-ai/docs/digital-human-shortvideo-pilot (97194d86)

- chore: merge 97194d86 into main (9578078b)

- docs(spur): add F614 daily cover imagery tasks 0537-0538 (6d9b5073)

- docs(spur): refine D92 digital-human pilot feature and tasks 0529-0536 (15722da3)

- docs(tasks): mark 37 dead run-scoped check receipts LOST (0515-0527) (6822db60)

- docs: sync 04_DESIGN and daily-voice satellite for 0538 cover reference (951fe698)

- docs(video-gen): add the digital-human pilot runbook and brief templates (ece4339b)

- docs(spur): record D92 batch learnings and the parked pilot proof (6ffeb92f)

- docs(spur): note the retired D92 worktree and where the park evidence went (ff1dcfdb)

- test(video-gen): expect resolved aiLabel on editorial video-prepare (66ae2c49)
<!-- src: plugins/kk/tests/video-stages.test.ts:140 · confidence: HIGH -->

- docs(spur): sync D92 task statuses and anchor verification evidence (068ab251)

- docs(spur): move the deferred driving-video upgrade out of D92 into D93 (c8dc2ea7)

- chore: merge 97194d86 into main (5e2a2bd7)

- docs(storm-research): add sixteen research practices reference (35ff1e97)

- docs(spur): record the 0534 live T4 pilot proof and close the task (4e1cffb5)

- chore: merge 35ff1e97 into main (9f39575f)

- docs(spur): record the 2026-12-12 daily-publish pitfalls (b10ea372)

- docs(spur): correct the video号 cover finding to the measured evidence (4d740775)

- docs(spur): record the bitrate-owner, pathspec-commit and install-sync pitfalls (e5ab2521)

- docs(design): record the pinned audio envelope and the 视频号 cover recon (cc4866ad)

- docs(task): make 0547 implement-ready (187014e1)

- docs(task): refine 0536 premises and hold it in backlog (0c7ca657)

- docs(task): move 0536 to todo (2000f93b)

- docs(task): record 0539 on headline preservation and grounded artwork (edb2fb68)

- docs(adr): accept ADR-070 and close L5 after the completed replay (acb5bcb5)

- docs(task): reconcile 0536's todo status with its trigger gate (04503796)

- docs(task): re-anchor L5 task evidence and close G61 (fe456968)

## [0.2.5] - 2026-12-10

### Added

- feat(commands): add /kk:article and /kk:news with generate, publish, check and fix (dba459d3)
<!-- src: plugins/kk/commands/article.md:8 · confidence: HIGH -->

- feat(publish): add the article operation to linkedin-pub and threads-pub (0692d202)
<!-- src: plugins/publishings/linkedin-pub/plugin.json:15 · confidence: HIGH -->

- feat(wechatmp2-pub): add the markdown-import publishing channel (fe537ee1)
<!-- src: plugins/publishings/wechatmp2-pub/src/import-md.ts:42 · confidence: HIGH -->

- feat(wechatmp-pub): render markdown tables as PNG cards and upload them to the CDN (98eb6ab0)
<!-- src: plugins/publishings/wechatmp-pub/src/page.ts:63 · confidence: HIGH -->

### Fixed

- fix(threads-pub): open the composer dialog, attach text via Attach text + Done, and submit the dialog Post (84e5e3c0)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:95 · confidence: HIGH -->

- fix(linkedin-pub): verify the trailing body readback and wait for draft autosave (a97dd789)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:836 · confidence: HIGH -->

- fix(linkedin-pub): resolve relative inline images via metadata.coverImage (3ebea3d3)
<!-- src: plugins/publishings/linkedin-pub/src/article-blocks.ts:130 · confidence: HIGH -->

- fix(linkedin-pub): pin the article rail to the live editor (927c3813)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:961 · confidence: HIGH -->

- fix(weibo-pub): upload inline images via the toolbar modal and confirm the draft save (b3ec8bae)
<!-- src: plugins/publishings/weibo-pub/src/article-blocks.ts:23 · confidence: HIGH -->

- fix(test): isolate the spur registry and await board server teardown (9178d272)
<!-- src: scripts/test-suites.ts:195 · confidence: HIGH -->

- fix(news): ignore show-name slugs in URLs and catch emphasized names (da1087d4)
<!-- src: plugins/kk/scripts/series-names.ts:72 · confidence: HIGH -->

- fix(news): rename the English show to Salty Club (e2940ef4)
<!-- src: plugins/kk/scripts/series-names.ts:29 · confidence: HIGH -->

- fix(substack-pub): upload inline images and table PNGs and wait for autosave (e664358f)
<!-- src: plugins/publishings/substack-pub/src/article-blocks.ts:10 · confidence: HIGH -->

- fix(medium-pub): upload inline images and table PNGs without truncation or extra blank lines (93f8d4c7)
<!-- src: plugins/publishings/medium-pub/src/article-blocks.ts:10 · confidence: HIGH -->

- fix(x-pub): insert article images and tables natively via the Insert menu (51e96318)
<!-- src: plugins/publishings/x-pub/src/article-blocks.ts:195 · confidence: HIGH -->

- fix(infoq-pub): call the page's window.fetch when uploading body images (8c5340d2)
<!-- src: plugins/publishings/infoq-pub/src/index.ts:309 · confidence: HIGH -->

- fix(wechatmp-pub): clear pre-uploaded scratch images before the body paste and wrap list item paragraphs (7dc3b609)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:1765 · confidence: HIGH -->

- fix(wechatmp-pub): wire ITC metadata defaults, upload inline images and render markdown tables (70f4657e)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:445 · confidence: HIGH -->

- fix(juejin-pub): upload local inline images via bytemd and wait for the draft update (8654fe3c)
<!-- src: plugins/publishings/juejin-pub/src/index.ts:234 · confidence: HIGH -->

- fix(infoq-pub): upload inline images, wait for draft hydration and fix the cover preview selector (8e572838)
<!-- src: plugins/publishings/infoq-pub/src/index.ts:69 · confidence: HIGH -->

- fix(publish): propagate slug and multi-locale surfdash-pub targets in itc-main (e027f436)
<!-- src: apps/cli/src/itc-publish.ts:147 · confidence: HIGH -->

- fix(kk-article-generate): make the outline recommendation mandatory in auto mode (d2af17dd)
<!-- src: plugins/kk/workflows/kk-article-generate.yaml:58 · confidence: HIGH -->

- fix(itc-publish): take cover, tags and description from the request envelope (23f9ff65)
<!-- src: apps/cli/src/itc-publish.ts:166 · confidence: HIGH -->

- fix(content-gen): read agent JSON past non-JSON fences and result envelopes (fb088115)
<!-- src: plugins/generations/content-gen/src/agent-json.ts:16 · confidence: HIGH -->

- fix(wechatmp): scope the audio upload control to its dialog and release it when a step throws (14c1e64c)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:190 · confidence: HIGH -->

- fix(surfdash-pub): fail the digest pre-check under the site's two-key-point floor (35e64686)
<!-- src: plugins/publishings/surfdash-pub/src/digest-check.ts:10 · confidence: HIGH -->

- fix(surfdash-pub): carry a locally edited topic map in the publish commit (fd9c775e)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:547 · confidence: HIGH -->

- fix(news): follow WeChat's renamed AI-generation 创作来源 label (b230d7da)
<!-- src: plugins/kk/scripts/daily-stages.ts:2756 · confidence: HIGH -->

- fix(skills): declare humanizer-zh as a local-fs skill (8dfe860e)
<!-- src: plugins/kk/skills/humanizer-zh/SKILL.md:4 · confidence: HIGH -->

### Other

- chore(publish-presets): add a linkedin-pub article target to itc-main (a6872729)
<!-- src: plugins/kk/publish-presets/itc-main.json:98 · confidence: HIGH -->

- test(article-publish): assert the renamed wechatmp2-pub channel id (30578aa6)
<!-- src: apps/cli/tests/article-publish-dogfood.test.ts:60 · confidence: HIGH -->

- test(threads-pub): cover the article rail's defensive clicks (3aefbc0d)
<!-- src: plugins/publishings/threads-pub/tests/post-rail.test.ts:58 · confidence: HIGH -->

- test(wechatmp2-pub): cover the shipped upload ops (70f6577a)
<!-- src: plugins/publishings/wechatmp2-pub/tests/wechatmp2-pub.test.ts:261 · confidence: HIGH -->

- test(wechatmp-pub): cover the markdown table PNG card path (7f2a801f)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:239 · confidence: HIGH -->

- test(infoq-pub): cover the hydration and save-wait rejections (70f441d1)
<!-- src: plugins/publishings/infoq-pub/tests/infoq-pub.test.ts:66 · confidence: HIGH -->

- test(juejin-pub): cover the bytemd inline image upload (9f72419d)
<!-- src: plugins/publishings/juejin-pub/tests/juejin-pub.test.ts:73 · confidence: HIGH -->

- test(publish): re-pin the channel, preset and locale inventories (4d890ff0)
<!-- src: apps/cli/tests/content-types.test.ts:69 · confidence: HIGH -->

- docs(skills): push article authoring toward essay craft and add a zh humanizer (cf2ec757)
<!-- src: plugins/kk/skills/itc-generating/references/generic-craft.md:80 · confidence: HIGH -->

- docs(wechatmp): record the renamed 创作来源 label in the design doc and fixture (c580ab61)
<!-- src: docs/04_DESIGN.md:2595 · confidence: HIGH -->

- docs(tasks): update tasks after refinement (dd826cc4)

- docs(context): record the 2026-12-08 close-out, kk 0.2.4 upgrade and the unattributed live-store migration (d33c5d0f)

- docs(context): record the 2026-12-08 wechatmp audio-dialog root cause and draft repair (0c2d2071)

- docs(context): record the 2026-12-07 视频号 catch-up (e8aee0fc)

- docs(context): close out the 2026-12-07 daily publish repair (8d0b7892)

- chore: merge 4cf9e744 into main (cd20044d)

- Merge pull request #18 from gobing-ai/cursor/salty-club-show-rename-ad54 (4cf9e744)

- chore: merge 60c4e6b4 into main (1a4745bc)

## [0.2.4] - 2026-12-08

### Added

- feat(desk): open the workbench on the shared kk.db (4688c665)
<!-- src: apps/cli/src/desk/roots.ts:137 · confidence: HIGH -->

- feat(store): fold the desk tables into kk.db behind a backup-first migrator (32056260)
<!-- src: packages/kk-store/src/desk/migrate-db.ts:27 · confidence: HIGH -->

- feat(board): split Studio into format-adaptive bodies (5b468a59)
<!-- src: apps/board/src/desk/studio-article.tsx:15 · confidence: HIGH -->

- feat(desk): editable styles and rules with a read-only preset catalog (479e3e2d)
<!-- src: apps/cli/src/desk/presets.ts:18 · confidence: HIGH -->

- feat(board): insights time-range presets, metric modals, learn rules and channel cards (90635dec)
<!-- src: apps/board/src/desk/insights-panel.tsx:94 · confidence: HIGH -->

- feat(board): desk shell filters, Kanban drag-and-drop and slot-keyed schedule (0bcb57ff)
<!-- src: apps/board/src/desk/view.ts:231 · confidence: HIGH -->

- feat(board): add the channel-aware Studio publish drawer (a4c30c3b)
<!-- src: apps/board/src/desk/publish-drawer.tsx:27 · confidence: HIGH -->

- feat(desk): collect account posts through kk bot plan and exec (0eeedbca)
<!-- src: apps/cli/src/desk/bot-inventory.ts:20 · confidence: HIGH -->

- feat(desk): derive platform ids from the manifests and expose channel readiness (14bc1b5c)
<!-- src: apps/cli/src/desk/channels.ts:26 · confidence: HIGH -->

- feat(desk): launch song and podcast generation async from the Board (094977d9)
<!-- src: apps/cli/src/desk/runs.ts:124 · confidence: HIGH -->

- feat(board): share the external-jobs panel with Media Desk (91804f1d)
<!-- src: apps/board/src/shared/external-jobs.tsx:106 · confidence: HIGH -->

- feat(desk): persist workflow run ids and resume paused runs from the Board (84a6a8b9)
<!-- src: apps/cli/src/desk/runs.ts:15 · confidence: HIGH -->

- feat(kk): freeze podcast, video and music into 4-publish/bundle.json (9dbad405)
<!-- src: plugins/kk/scripts/freeze-stages.ts:61 · confidence: HIGH -->

- feat(cli): register the six Media Desk content types and backfill publishing profiles (2a203e38)
<!-- src: apps/cli/src/content-types.ts:43 · confidence: HIGH -->

- feat(desk): Media Desk 2.0 — durable Markdown SSOT, live seams, six output types (a68bd07a)
<!-- src: apps/cli/src/desk/markdown-store.ts:17 · confidence: HIGH -->

### Fixed

- fix(board): seed the installed suite into the shared kk.db (4564fc8e)
<!-- src: apps/board/tests/installed-board.test.ts:537 · confidence: HIGH -->

- fix(board): scope the insights KPI and top pieces to the time-range preset (10841018)
<!-- src: apps/board/src/desk/view.ts:900 · confidence: HIGH -->

- fix(board): keep the refusal code for hints and give every drag a payload (8f3b58f0)
<!-- src: apps/board/src/desk/view.ts:323 · confidence: HIGH -->

- fix(board): link receipts to their run detail and stop re-probing the catalog (25b292ab)
<!-- src: apps/board/src/desk/publish-drawer.tsx:118 · confidence: HIGH -->

- fix(desk): reach real readback and canonical platform ids (079191a2)
<!-- src: apps/cli/src/desk/config.ts:136 · confidence: HIGH -->

- fix(desk): forward the chosen image job, format and style to image-gen (ef9f39d7)
<!-- src: apps/cli/src/desk/produce.ts:404 · confidence: HIGH -->

- fix(desk): align Ideas tab shell blocks with the module header (936255e2)
<!-- src: apps/board/src/shared/board.css:1322 · confidence: HIGH -->

- fix(desk): bound Collect inbox URLs, capture inputs, and KPI cards inside ModuleShell (8bee0360)
<!-- src: apps/board/src/shared/board.css:1490 · confidence: HIGH -->

### Changed

- refactor(publish-matrix): inject the settle stage's process executor (e3256a1d)
<!-- src: apps/cli/src/publish-matrix-stage.ts:26 · confidence: HIGH -->

### Other

- style(test): use template literals for the freeze-bundle calls (320fae99)
<!-- src: apps/cli/tests/multi-format-bundle.test.ts:90 · confidence: HIGH -->

- chore(G869): record the feature close-out (621f1023)

- docs(desk): correct the documented busy timeout to the shared 30 s (6c4fd868)
<!-- src: docs/04_DESIGN.md:2084 · confidence: HIGH -->

- docs(desk): describe the desk tables as living in kk.db (a208bd13)
<!-- src: docs/03_ARCHITECTURE.md:91 · confidence: HIGH -->

- chore(wrap): record the G869 close-out writes (72c37b88)

- docs(G869): drop the AC checklist duplicating the gherkin scenarios (90d5f641)

- docs(G868): record the 2026-12-08 re-verify fix pass in the task corpus (52aa6fc7)

- docs(wrap): record the G868 doc-sync audit and batch learnings (d2b050f4)

- chore(G868): record the feature close-out (996e5976)

- chore(wrap): dev-run --all G868 close-out writes (bab4d015)

- docs(G868): sync the 2.0 surface docs and feature status (fc18939b)

- docs(G867): record the fix pass on 0519-0521 (279770c8)

- test(desk): keep the agent suite off the paid image provider (07b36194)
<!-- src: apps/cli/tests/commands/desk-agent.test.ts:54 · confidence: HIGH -->

- docs(G868): drop the AC checklist duplicating the gherkin scenarios (ea4d4d7f)

- chore(G867): record the 0521 close-out in the corpus (ce757b87)

- docs(G866-G869): record the Media Desk 2.0 close-out evidence (51372b0c)

- docs(G867): drop the AC checklist duplicating the gherkin scenarios (87011f07)

- docs(G866): sync the content-type, freeze, run-link and shared-panel surfaces (8bea1034)

- docs: qualify the store test paths in the 0510 R2 evidence (17ab7d08)

- docs(G866): drop the AC checklist duplicating the gherkin scenarios (7c44fba7)

- chore(G865): sync the feature to done after the 0510–0514 batch landed (0df99180)

- docs(G865): sync the Media Desk docs to the shipped 2.0 surface (46e39783)

- docs(G866-G869): add Media Desk 2.0 design specs and task batch (e9167732)

- docs(G865): harden the five Media Desk task specs after refine (5a47b39d)

- docs(G865-G869): plan the Media Desk 2.0 multi-format desktop (d96db4e5)

## [0.2.3] - 2026-12-07

### Added

- feat(desk): rebuild the Media Desk Board module on the Spur Board UI kit (G864) (e98b6b2b)
<!-- src: apps/board/src/desk/index.tsx:266 · confidence: HIGH -->

### Fixed

- fix(desk): sync Studio draft on server refresh and lock Connect on 403 (G864) (a63df173)
<!-- src: apps/board/src/desk/studio-panel.tsx:130 · confidence: HIGH -->

### Other

- docs(desk): plan the G864 Media Desk Board UI redesign feature and tasks (5814962d)
<!-- src: docs/design/kk-desk-board-ui.md:22 · confidence: HIGH -->

## [0.2.2] - 2026-12-06

### Added

- feat(desk): workbench storage, 3-way undo, and the guarded `/api/desk` plane (ed7198a0)
<!-- src: packages/kk-store/src/desk/store.ts:277 · confidence: HIGH -->

- feat(desk): plan-first production, surgical revision, voice learning, safe export (89734082)
<!-- src: apps/cli/src/desk/produce.ts:225 · confidence: HIGH -->

- feat(desk): quality gates, bundle freeze, publish handoff, and the `kk desk` CLI (603941ce)
<!-- src: apps/cli/src/commands/desk.ts:131 · confidence: HIGH -->

- feat(desk): the Media Desk Board module (Ideas, Pipeline, Studio, Schedule, Insights) (b503efa5)
<!-- src: apps/board/src/desk/index.tsx:727 · confidence: HIGH -->

- feat(desk): G861 cutover gate and non-destructive `kk desk migrate-itc` (7c4b91c6)
<!-- src: apps/cli/src/desk/readiness.ts:84 · confidence: HIGH -->

- feat(desk): G862 opt-in script-storyboard mode with line-art shot rendering (7c4b91c6)
<!-- src: apps/cli/src/desk/storyboard.ts:129 · confidence: HIGH -->

- feat(desk): G863 pluggable account importers with `(platform, external_id)` dedupe (7c4b91c6)
<!-- src: apps/cli/src/desk/importers/index.ts:181 · confidence: HIGH -->

### Fixed

- fix(desk): jail article slugs, harden media responses, fix undo stack-pop (f68a430d)
<!-- src: apps/cli/src/desk/roots.ts:32 · confidence: HIGH -->

- fix(desk): server-owned importer config, per-item metric totals, resilient shots (bbebcf08)
<!-- src: apps/cli/src/board/desk.ts:328 · confidence: HIGH -->

- fix(wiki): stop duplicating `user_edited`, close fences strictly, map tag errors (8b997aad)
<!-- src: apps/cli/src/wiki/tags.ts:100 · confidence: HIGH -->

### Other

- test(desk): drive the model-bearing CLI verbs against a stubbed agent (fbe7661e)
<!-- src: apps/cli/tests/commands/desk-agent.test.ts:69 · confidence: HIGH -->

- test(desk): the G86 acceptance suite and its repeatable artifact (12489626)
<!-- src: apps/board/tests/desk-e2e.test.ts:68 · confidence: HIGH -->

- test(desk): cover the reader mount and the inbox item projection (9887ceb5)
<!-- src: apps/cli/tests/board/reader-handler.test.ts:114 · confidence: HIGH -->

- test(desk): close the merged-tree coverage and TSDoc gaps (acb35d92)
<!-- src: apps/cli/tests/desk/storyboard.test.ts:243 · confidence: HIGH -->

- docs(desk): plan the G86 Media Desk workbench under ADR-069 (3348c356)
<!-- src: docs/00_ADR.md:2335 · confidence: HIGH -->

- docs(tasks): renumber the I7 wiki tasks to 0505/0506, freeing 0492/0493 (b50b1b62)
<!-- src: docs/tasks/0505_carry-authored-tags-through-the-wiki-synthesize-write-path.md:19 · confidence: HIGH -->

- docs(tasks): refine corrections on the G86 follow-up tasks (8870819d)
<!-- src: docs/tasks/0499_g86-readiness-preflight-and-non-destructive-kk-desk-migrate-.md:28 · confidence: HIGH -->

- docs(features): G86, G861, G862 and G863 done, with the ADR-069 cutover note (00b4ab56, d99d0926, f0510649, 4247e610)
<!-- src: docs/05_FEATURES.md:117 · confidence: HIGH -->

- docs(desk): correct the §1.18 account/storyboard surface (f4f882d3)
<!-- src: docs/04_DESIGN.md:2020 · confidence: HIGH -->

## [0.2.1] - 2026-12-05

### Added

- feat(wiki): refresh index marker blocks and add hub page type (08c3ac40)
<!-- src: packages/kk-wiki/src/compile.ts:215 · confidence: HIGH -->

- feat(wiki): add tag census, batch mapping and tag-strict lint (0342f797)
<!-- src: apps/cli/src/wiki/tags.ts:269 · confidence: HIGH -->

### Fixed

- fix(job): poll for running in the daemon-wait heavy test instead of sampling (9743fbea)
<!-- src: apps/cli/tests/commands/job.heavy.test.ts:464 · confidence: HIGH -->

- fix(vibe-voice-tts): floor transformers>=4.52.1,<4.53 to clear Dependabot #76 #77 (907bad0d)
<!-- src: plugins/generations/vibe-voice-tts/pyproject.toml:28 · confidence: HIGH -->

- fix(tasks): mark 0453's lost check receipt (430ab957)
<!-- src: docs/tasks/0453_make-colab-wan2-1-i2v-and-avatar-runs-viable-live-perf-drive.md:181 · confidence: HIGH -->

- fix(voxcpm-tts): floor datasets>=5.0.1, replacing the fsspec override (934ed930)
<!-- src: plugins/generations/voxcpm-tts/pyproject.toml:16 · confidence: HIGH -->

- fix(voxcpm-tts): floor fsspec>=2026.6 to clear CVE-2026-104851, later collapsed into the datasets floor (89baa759)
<!-- src: plugins/generations/voxcpm-tts/pyproject.toml:13 · confidence: HIGH -->

- fix(vibe-voice-tts): floor pillow>=13 to clear 43 Dependabot alerts (3e2594f4)
<!-- src: plugins/generations/vibe-voice-tts/pyproject.toml:13 · confidence: HIGH -->

### Other

- test(bot): run the real-Chromium replay suite in the heavy tier (6a0facdb)
<!-- src: scripts/test-suites.ts:76 · confidence: HIGH -->

- chore: merge 9743fbea into main (d4b1c625)

- docs(context): record tier-2 TTS lock pitfalls (baseline-first, 4.53 MPS cliff) (0d7be3e7)

- docs(context): record uv.toml override and dependabot-comment pitfalls (f92f76e3)

## [0.2.0] - 2026-12-05

### Added

- feat(video-gen): bootstrap MuseTalk on a fresh Colab VM (0493) (324a8a8a)
<!-- src: plugins/generations/video-gen/python/colab_musetalk.py:150 · confidence: HIGH -->

- feat(video-gen): default Wan2.1 I2V to the 4-step distill LoRA (0492) (25b1ee47)
<!-- src: plugins/generations/video-gen/python/colab_wan21_i2v.py:39 · confidence: HIGH -->

- feat(wiki): author page tags through synthesize and add the tag backfill verb (4e17c268)
<!-- src: apps/cli/src/commands/wiki.ts:304 · confidence: HIGH -->

- feat(video-gen): make Wan2.1 Colab runs viable live (0453 R1-R3) (cd6bbd72)
<!-- src: plugins/generations/video-gen/python/colab_wan21_i2v.py:65 · confidence: HIGH -->

### Fixed

- fix(wiki): measure kk wiki tag coverage in the fast tier (3eb825e8)
<!-- src: apps/cli/src/wiki/tags.ts:137 · confidence: HIGH -->

- fix(video-gen): strip proxy-token queries from the kept Colab worker log (5ab51be9)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:288 · confidence: HIGH -->

- fix(video-gen): install ftfy on stock Colab, default Wan2.1 to 25 steps (6924c990)
<!-- src: plugins/generations/video-gen/python/colab_wan21_i2v.py:141 · confidence: HIGH -->

- fix(spur): repoint the daily news jobs off the credit-exhausted executor (8010e59b)
<!-- src: .spur/config.yaml:227 · confidence: HIGH -->

- fix(kk): name the executor probe's JSON-enveloped cause in the launch refusal (ae110564)
<!-- src: apps/cli/src/launch.ts:316 · confidence: HIGH -->

- fix(video-gen): keep the cause line of a long colab CLI failure (9cdb3499)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:248 · confidence: HIGH -->

- fix(video-gen): stage H3 support files flat under /content (20e37f3a)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:121 · confidence: HIGH -->

- fix(video-gen): list skipped verified objects in the populate receipt (607eae3c)
<!-- src: plugins/generations/video-gen/python/comfyui_model_cache.py:227 · confidence: HIGH -->

### Other

- chore: merge 7dd9a993 into main (5acc5af0)

- test(schedule): repin the daily news jobs to the opencode executor (1348d575)
<!-- src: apps/cli/tests/schedule-no-scripts.e2e.test.ts:27 · confidence: HIGH -->

- chore: merge b02a9eb2 into main (7dd9a993)

- docs(tasks): record the I7 wiki-tag verification evidence (c657422f)

- test: keep suite fixtures off shared build output and store (638bec7e)
<!-- src: scripts/test-suites.ts:177 · confidence: HIGH -->

- chore(learnings): harvest the I7 wiki-tags batch (db1a66e3)

- docs(context): close out the 2026-12-04 视频号 catch-up (409d8e7f)

- docs(wiki): plan authored wiki tags with --skip-tags and backfill (f0006aee)

- docs(context): record the 2026-12-04 daily news incident lessons (e7d1663d)

- docs(tasks): close 0453 and split the leftovers into 0492 and 0493 (2d4bc38d)

- docs(tasks): record the 0453 implement pass (R1-R3 code, live steps open) (b02a9eb2)

- docs(video-gen): document the Wan2.1 Drive cache, perf knobs, worker log (794a93b9)

- docs(video-gen): note that H3 runs on an L4 as well as an A100 (0d5932dd)

- docs(tasks): close 0463 on the operator-confirmed H3 rehearsal host (851d8a55)

- chore: merge 41c9ac7b into main (5485bca4)

- docs(tasks): record the 0463 live L4 cold/warm H3 rehearsal as PARTIAL (e9150fbc)

- docs(CHANGELOG.md): add change log (41c9ac7b)

## [0.1.33] - 2026-12-03

### Fixed

- fix(wiki): report `link --fix` conflicts with the recoverable operation id (968db7cb)
<!-- src: apps/cli/src/wiki/link.ts:67 · confidence: HIGH -->

- fix(wiki): separate compiled MAP sections with a blank line (90ad2831)
<!-- src: packages/kk-wiki/src/compile.ts:57 · confidence: HIGH -->

- fix(kk): bind STORM stage variables with `jq -n --arg` so quoted topics and paths stay valid JSON (bc28479a)
<!-- src: plugins/kk/commands/workflow-run.md:202 · confidence: HIGH -->

- fix(wiki): apply `link --fix` through one recoverable write operation (bef0a952)
<!-- src: packages/kk-wiki/src/link.ts:195 · confidence: HIGH -->

## [0.1.32] - 2026-12-03

### Added

- feat(video-gen): refresh the Drive credential in place (1b85a69f)
<!-- src: plugins/generations/video-gen/python/drive_client.py:53 · confidence: HIGH -->

- feat(wiki): add recoverable kk wiki migrate-okf and hot-path benchmark (0491) (0924f076)
<!-- src: apps/cli/src/commands/wiki.ts:155 · confidence: HIGH -->

- feat(wiki): emit relative Markdown links from every kk-wiki writer (0490) (ffc97daf)
<!-- src: packages/kk-wiki/src/link.ts:40 · confidence: HIGH -->

- feat(wiki): unify kk-wiki on the canonical OKF-compatible representation (0489) (9095e0d8)
<!-- src: packages/kk-wiki/src/page.ts:16 · confidence: HIGH -->

- feat(video-gen): implement 0463 R1/R2 Colab H3 bootstrap and credential delivery (544b2501)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:117 · confidence: HIGH -->

- feat(kk): record wiki sources and protect links from retitling (b7786be6)
<!-- src: apps/cli/src/commands/wiki.ts:264 · confidence: HIGH -->

### Fixed

- fix(wiki): escape backslashes in quoted scalars and strip trailing whitespace from rendered sources (7bc54789)
<!-- src: packages/kk-wiki/src/page.ts:232 · confidence: HIGH -->

- fix(video-gen): make the H3 cache populate resumable and observable (26ee5970)
<!-- src: plugins/generations/video-gen/python/comfyui_model_cache.py:45 · confidence: HIGH -->

- fix(cli): report a cancelled stage as its forwarded signal (5e6eb6de)
<!-- src: apps/cli/src/stage.ts:144 · confidence: HIGH -->

- fix(cli): pass the buffered fetch through the 0.9.0 provider options (37c89eee)
<!-- src: apps/cli/src/decision-hub.ts:214 · confidence: HIGH -->

### Changed

- refactor(kk): clear the last voice1/v2 leftovers (9d477fda)
<!-- src: apps/cli/src/publish-matrix.ts:1102 · confidence: HIGH -->

- refactor(kk): retire the `kk daily` noun and keep its report body (76ff5316)
<!-- src: apps/cli/src/run-report.ts:223 · confidence: HIGH -->

- refactor(kk): run workflow stages through `kk stage run` (5c415583)
<!-- src: plugins/kk/workflows/kk-solo-podcast.yaml:47 · confidence: HIGH -->

- refactor(kk): retire the voice1/v2 daily workflows and their publish tail (78fe9c2e)
<!-- src: .spur/config.yaml:176 · confidence: HIGH -->

### Other

- docs(tasks): mark the 0491 check-receipt citation LOST per ADR-131 (cb3d4bd2)

- chore: merge abb8cb13 into main (41c236ac)

- chore: merge 2596e941 into main (abb8cb13)

- test(kk): raise the music workflow e2e budget to the heavy tier's 120 s (de00e3c1)
<!-- src: plugins/kk/tests/kk-music-workflow.test.ts:31 · confidence: HIGH -->

- test(cli): isolate daily cache-recovery run dirs from the shared temp dir (f70451b0)
<!-- src: apps/cli/tests/daily-cache-recovery.test.ts:23 · confidence: HIGH -->

- test(cli): point the daily script-ordering e2e at kk-news-generate (3dc3fd3a)
<!-- src: apps/cli/tests/daily-script-ordering-e2e.test.ts:14 · confidence: HIGH -->

- test: isolate the bundle staleness case from the staged tree (17446a2c)
<!-- src: scripts/bundle-plugins.test.ts:747 · confidence: HIGH -->

- chore(project): raise the python plugin floor to 3.11 and refresh lockfiles (026897b9)
<!-- src: plugins/generations/video-gen/pyproject.toml:5 · confidence: HIGH -->

- docs(tasks): refresh the I6 evidence tables against the landed tree (8cdf322a)

- test(wiki): lock the destructive-GC refusal to the migrate-okf hint (b8fc4827)
<!-- src: packages/kk-wiki/tests/gc.test.ts:146 · confidence: HIGH -->

- chore(project): upgrade python plugin lockfiles (2596e941)
<!-- src: plugins/generations/omni-voice-gen/uv.lock · confidence: MEDIUM -->

- chore(project): upgrade zod to 4.6.6 (148e0a38)
<!-- src: apps/cli/package.json:65 · confidence: HIGH -->

- chore: ignore __pycache__ (cffd5ef8)
<!-- src: .gitignore:18 · confidence: HIGH -->

- docs(tasks): record the 0463 pipeline verify and review results (c4f8212c)

- test: stop two E2E cases racing the evidence they assert (7ca13b95)
<!-- src: apps/board/tests/daily-voice-console.e2e.test.ts:639 · confidence: HIGH -->

- docs(video-gen): add the Colab H3 operator setup runbook (41ebc788)
<!-- src: plugins/generations/video-gen/setup.md:3 · confidence: HIGH -->

- docs(features): record I6 at verifying after the batch (96579e24)

- docs(context): record the I6 batch learnings and pitfalls (a371cd09)

- test(board): drive the wiki-graph fixtures with relative Markdown links (0490) (47289c50)
<!-- src: apps/board/tests/wiki-graph-navigation.e2e.test.ts:78 · confidence: HIGH -->

- docs(wiki): refine the I6 wiki-OKF task batch against the tree (f9e80eef)

- docs(wiki): record ADR-067 for the OKF-compatible wiki default (85c188bc)
<!-- src: docs/00_ADR.md:2311 · confidence: HIGH -->

- chore(project): upgarde project dependecies (68bdc8f1)
<!-- src: package.json:15 · confidence: HIGH -->

- chore(project): upgrade project dependencies — only the bun.lock workspace version moved, 0.1.29 → 0.1.31 (cd969cb8)
<!-- src: bun.lock:28 · confidence: HIGH -->

## [0.1.31] - 2026-12-02

### Fixed

- fix(board): wait for neighborhood load in wiki-graph-navigation e2e (03e0796a)
<!-- src: apps/board/tests/wiki-graph-navigation.e2e.test.ts:205 · confidence: HIGH -->

- fix(ci): provision media/OCR tools, uv Whisper model, and job heavy timeouts (6f4df6fc)
<!-- src: .github/workflows/ci.yml:31 · confidence: HIGH -->

## [0.1.30] - 2026-12-02

### Added

- feat(job): declare the standalone `kk job submit video-gen` call site as a `kind: job.await` state, so an operator render no longer needs the engine's own tick (19399174)
<!-- src: plugins/kk/workflows/kk-video-generate.yaml:74 · confidence: HIGH -->

- feat(wiki): implement I5 attested computations — definition review, execution admission, replay verification and per-run attestation — with the Board reader actions and exact-decimal result formatting (f31766f3)
<!-- src: apps/cli/src/board/wiki-computations.ts:170 · confidence: HIGH -->

- feat(wiki): implement I4 — Board-uploaded file capture, local OCR/audio normalization and the guarded inbox upload path (0482-0485) (667a33c0)
<!-- src: apps/cli/src/board/wiki-actions.ts:156 · confidence: HIGH -->

- feat(wiki): project a root page's two-hop neighborhood for the native reader, with hard node/edge caps, deterministic order and unresolved-reference diagnostics (2dc9ea00)
<!-- src: packages/kk-wiki/src/neighborhood.ts:61 · confidence: HIGH -->

- feat(job): run the daily video render as a durable Spur external job under an out-of-process supervisor, so a CLI exit no longer kills the render (f1afaa76)
<!-- src: apps/cli/src/job-supervisor.ts:52 · confidence: HIGH -->

- feat(kk-wiki): capture wiki files with immutable original evidence and add the normalize stage that derives text and media from them (ea75e202)
<!-- src: packages/kk-wiki/src/file-capture.ts:182 · confidence: HIGH -->

- feat(wiki): serve pages, inbox and proposal review from the Board reader, re-validating a stored proposal against the live vault before accept or reject (5ca6ae3d)
<!-- src: apps/cli/src/board/wiki.ts:216 · confidence: HIGH -->

- feat(wiki): tokenize bilingual queries as Latin words plus CJK bigrams and rank pages deterministically, with a bounded context packer and a repeatable retrieval eval (c69e9ba1)
<!-- src: packages/kk-wiki/src/query.ts:22 · confidence: HIGH -->

- feat(board): add the wiki inbox capture, retry and proposal-review endpoints behind an allowlisted vault, same-origin gate, size caps and SSRF-safe URL checks (485c0584)
<!-- src: apps/cli/src/board/wiki-actions.ts:374 · confidence: HIGH -->

- feat(board): add the native kk-wiki Board reader module and its read-only adapter, with realpath containment and inert HTML rendering (0478593d)
<!-- src: apps/cli/src/board/wiki.ts:72 · confidence: HIGH -->

- feat(wiki): add reviewed, resumable proposals with `proposal-validate` / `proposal-apply` and the kk-wiki-digest workflow (0476) (0e39bc5c)
<!-- src: packages/kk-wiki/src/proposal.ts:95 · confidence: HIGH -->

- feat(wiki): journal every vault input capture with attempt history and expose the `inputs` / `input` history verbs (0475) (f683a6ef)
<!-- src: packages/kk-wiki/src/journal.ts:91 · confidence: HIGH -->

- feat(wiki): add explicit `import-okf` / `export-okf` adapters that preserve unknown external types and fabricate no dates or verifications (0474) (41d9daeb)
<!-- src: packages/kk-wiki/src/okf.ts:46 · confidence: HIGH -->

- feat(wiki): resolve bilingual page identities, Markdown links, bounded redirects and backlinks through one canonical resolver (0473) (0e4ec01f)
<!-- src: packages/kk-wiki/src/graph.ts:206 · confidence: HIGH -->

- feat(wiki): keep raw snapshots immutable and fail destructive GC closed when an unparseable page's references cannot be established (0472) (bd937edb)
<!-- src: packages/kk-wiki/src/gc.ts:157 · confidence: HIGH -->

- feat(wiki): add the vault lock, durable operation/recovery manifests and the guarded inbound merge (0471) (056df9c0)
<!-- src: packages/kk-wiki/src/recovery.ts:13 · confidence: HIGH -->

- feat(wiki): preserve unknown nested frontmatter extensions across a parse-to-render round trip and classify reserved documents (0470) (0b4a780e)
<!-- src: packages/kk-wiki/src/page.ts:30 · confidence: HIGH -->

- feat(mcp): register the read-only kk CLI tools and the workflow `mcp` opt-ins in `plugins/kk/mcp-tools.yaml` (0a01b40a)
<!-- src: plugins/kk/mcp-tools.yaml:7 · confidence: HIGH -->

- feat(bot): add profile refresh, in-page exec, structured snapshot refs and learned per-site context (8bd56a0f)
<!-- src: apps/cli/src/commands/bot.ts:203 · confidence: HIGH -->

- feat(wiki): add `--section` to `synthesize` for a section-targeted append instead of a whole-page write (#15) (d07a3447)
<!-- src: apps/cli/src/wiki/write-verbs.ts:119 · confidence: HIGH -->

- feat(video-gen): stage the H3 worker's support files into the Colab runtime and document the runbook (d69128fb)
<!-- src: plugins/generations/video-gen/python/colab_comfyui_h3.py:2 · confidence: HIGH -->

- feat(video-gen): pin the H3 provider to the real ComfyUI graph and publish its provenance (44c71fd6)
<!-- src: plugins/generations/video-gen/python/colab_comfyui_h3.py:60 · confidence: HIGH -->

- feat(surfdash-pub): add per-locale profiles with `metadata.locale` precedence (c4cd0551)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:53 · confidence: HIGH -->

- feat(cli): key ITC publish targets by the plan row rather than the plugin, so one plugin can carry several profiles (9376744e)
<!-- src: apps/cli/src/itc-plan.ts:438 · confidence: HIGH -->

- feat(video-gen): resolve authored briefs (format, then style, then brief presentation) beside one shared GPU budget and a standalone video workflow (ea84f695)
<!-- src: plugins/generations/video-gen/src/brief.ts:64 · confidence: HIGH -->

- feat(cli): resolve the managed works root at the plugin invocation boundary instead of the process cwd (fd158935)
<!-- src: apps/cli/src/works-dir.ts:17 · confidence: HIGH -->


### Fixed

- fix(job): keep the job active when the remote stop fails instead of landing a terminal state over a live render (4a2f63f0)
<!-- src: apps/cli/src/job-supervisor.ts:90 · confidence: HIGH -->

- fix(wiki): refuse an empty or oversized inbox upload before the write and survive an aborted request (af499cc5)
<!-- src: apps/board/src/wiki/upload.ts:64 · confidence: HIGH -->

- fix(wiki): list unresolved references even when the neighborhood is root-only (f8122d0f)
<!-- src: apps/board/src/wiki/graph.tsx:180 · confidence: HIGH -->

- fix(video-gen): assert the missing-browser refusal without driving the renderer (#16) (28c8b2e3)
<!-- src: plugins/generations/video-gen/src/render.ts:98 · confidence: HIGH -->

- fix(cli): resolve the restored plan path through `ctx.fs.exists` so `storeRestore` works under the injected filesystem (7aa446b9)
<!-- src: apps/cli/src/commands/content-generate.ts:693 · confidence: HIGH -->

- fix(kk): harden the resume selections, the show-notes card URL and the matrix cross-links — an unparseable store route no longer reads as a filled selection (5203232a)
<!-- src: apps/cli/src/commands/content-generate.ts:509 · confidence: HIGH -->

- fix(wiki): align the proposal verbs to the A22 two-word surface and clear the gate coverage (f5fd4405)
<!-- src: apps/cli/src/commands/wiki.ts:331 · confidence: HIGH -->

- fix(bundle): restage the bundled plugin copy when `kk/mcp-tools.yaml` alone changes (b86944e9)
<!-- src: scripts/bundle-plugins.ts:230 · confidence: HIGH -->

- fix(wiki): exit 1 when the vault content directory is missing instead of indexing an empty vault (d97f1d49)
<!-- src: apps/cli/src/wiki/config.ts:187 · confidence: HIGH -->

- fix(kk): enforce the 13-minute script floor guidance and localize the title and date rules (05dd7aa0)
<!-- src: plugins/kk/skills/news-editorial/SKILL.md:96 · confidence: HIGH -->

- fix(bot): count the snapshot caps in bytes of the rendered text rather than in characters (96f0e8b4)
<!-- src: packages/publish-harness/src/bot-snapshot.ts:460 · confidence: HIGH -->

- fix(wiki): pass an http(s) source to markitdown as a URL instead of joining it onto the cwd (#11) (63823e97)
<!-- src: apps/cli/src/wiki/ingest.ts:51 · confidence: HIGH -->

- fix(wiki): give frontmatter `sources` one meaning and report dead entries as findings (#13) (cbee14f9)
<!-- src: packages/kk-wiki/src/findings.ts:9 · confidence: HIGH -->

- fix(wiki): never rewrite a `user_edited` page from `link --fix` (#14) (cf211547)
<!-- src: packages/kk-wiki/src/link.ts:106 · confidence: HIGH -->

- fix(wiki): resolve `content/`-prefixed and absolute synthesize targets to the existing page (#12) (02bd2398)
<!-- src: packages/kk-wiki/src/synthesize.ts:78 · confidence: HIGH -->

- fix(kk): backfill importance-only rejects after the shrink and re-enable the capped backfill (463ad479)
<!-- src: plugins/kk/scripts/daily-stages.ts:301 · confidence: HIGH -->

- fix(episode-plan-gen): backfill unused `maxItems` slots from capped items when the other sources cannot fill the plan (2328afa0)
<!-- src: plugins/generations/episode-plan-gen/src/index.ts:192 · confidence: HIGH -->


### Changed

- refactor(wiki): route the installed stage scripts through the owning CLI runtime instead of a checkout-relative import (3a280fe5)
<!-- src: apps/cli/src/index.ts:5 · confidence: HIGH -->

- refactor(wiki): move `moduleApiRoot` into the upload module (4a442706)
<!-- src: apps/board/src/wiki/upload.ts:4 · confidence: HIGH -->

- refactor(kk-wiki): move the local file-capture seam into the package (8af38876)
<!-- src: packages/kk-wiki/src/file-capture.ts:323 · confidence: HIGH -->


### Other

- docs(features): mark I4 done with its completion verification (e9e57cfc)

- docs(tasks): update the I4 task verification evidence (664f177c)

- test(cli): capture the stdout body bytes in the bot exec browser-context test (486221dd)
<!-- src: apps/cli/tests/commands/bot.test.ts:627 · confidence: HIGH -->

- chore: merge 28c8b2e3 into main (5cc7839e)

- docs(wiki): record I4 as implemented with its verification repairs (19daa5ff)

- docs(features): mark I3 done with its completion verification (c8881eb7)

- test(wiki): keep the evidence suites from rewriting checked-in snapshots unless the update flag is set (31243a2a)
<!-- src: apps/cli/tests/wiki-computation-attestation-dogfood.test.ts:178 · confidence: HIGH -->

- docs(job): wrap 0464 with the ADR-066 amendment and the surface index entry (8595f45b)

- test(wiki): refresh the I5 computation and normalize evidence artifacts (4c1f89ec)
<!-- src: apps/cli/tests/artifacts/wiki-normalize-document/normalization-replay.json:3 · confidence: HIGH -->

- test(wiki): cover the computation dispatch and the normalize probe stage (6ec567ce)
<!-- src: plugins/kk/scripts/wiki-normalize-stages.ts:4 · confidence: HIGH -->

- test(wiki): reject a per-category citation regression even when the aggregate citation score improves (e06a8ac3)
<!-- src: packages/kk-wiki/tests/graph-retrieval-eval.test.ts:189 · confidence: HIGH -->

- test(job): cover the hidden `__supervise` failure path (0464) (83a02830)
<!-- src: apps/cli/tests/commands/job.test.ts:90 · confidence: HIGH -->

- chore: merge 40a35f50 into main (982b6ec9)

- test: widen the packaged-replay budget to 480s for the news e2e (20d95498)
<!-- src: apps/cli/tests/kk-news-generate.e2e.test.ts:1003 · confidence: HIGH -->

- test(job): cover the supervision loop and the detached launch (0464) (40a35f50)
<!-- src: apps/cli/tests/job-supervise-loop.test.ts:11 · confidence: HIGH -->

- docs(kk-wiki): document the file-capture types and helpers (672190db)

- docs(wiki): plan I5 attested computation at ready depth (4007f399)

- docs(tasks): record the I2 Board evidence for 0470-0479 (e3e850d5)

- docs(features): update I3 feature status after 0481 close (f15c7218)

- docs(wiki): refine the I4 media-intake design and the 0482-0485 tasks (e9ed0337)

- docs(tasks): update the wiki tasks after refinement (a03b3a17)

- chore: merge sp/runall-i2-i201 (feature I2) into main (cf14a6c4)

- docs(wiki): plan I3, I4 and I5 with accepted designs and ready tasks (af361ee9)

- test(store): widen the locker child's startup wait under 8x parallel workers (f2d75bc9)
<!-- src: packages/kk-store/tests/kk-store.test.ts:132 · confidence: HIGH -->

- test(cli): widen the fanout R2/AC2 sibling budget for 8x parallel workers (828ba0c1)
<!-- src: apps/cli/tests/fanout.test.ts:1491 · confidence: HIGH -->

- docs(wiki): add TSDoc comments on the eval report exports (dec98a25)

- test(wiki): cover the CLI dispatch and the recovery-conflict output (c27bf0e3)
<!-- src: apps/cli/tests/commands/wiki.test.ts:130 · confidence: HIGH -->

- docs(tasks): refine the I2 tasks 0470-0479 to implement-ready depth (5941d5d9)

- docs(wiki): plan the evidence-preserving workspace and tasks 0470-0479 (7cccbad5)

- docs(tasks): record the 0428 residual fixes and close feature B8 (b0267c82)

- test: raise the subprocess bounds and run the MiniMax scenarios concurrently (287f6dad)
<!-- src: plugins/generations/image-gen/tests/minimax-recovery-e2e.test.ts:31 · confidence: HIGH -->

- docs(wrap): sync 0428 docs — ADR-062 and the MCP surface section (832565eb)

- docs(features): sync B8 status for 0428 (80a00d2c)

- docs(tasks): retarget the 0428 MCP transcript citation at the run plane (7395655b)

- docs(tasks): add new tasks (3e7209ee)

- chore(wrap): capture the 0465-0469 learnings (3f7b18d3)

- chore(wrap): close out the 0465-0469 batch (ba8ebd67)

- docs(features): plan A24-A26 bot refresh, snapshot refs and site context (35c37070)

- docs(tasks): refine the Colab tasks 0453/0463 and file 0464 for Spur external jobs (3f10e824)

- chore: add the gemini-api-cli skill and document the shared GEMINI_API_KEY (8ab9a40b)
<!-- src: plugins/kk/config.example.yaml:47 · confidence: HIGH -->

- docs(tasks): close 0459 and defer the live H3 rehearsal to 0463 (924dd56f)

- docs(tasks): record partial verification evidence for 0459 (43a01d72)

- docs(features): close the verified features F, G1, G211, G33 and M (5a8f241a)

- docs(features): project the refreshed task and feature statuses (a41a16b3)

- docs(tasks): cite test anchors in the 0448-0452 verify tables (e13715ed)

- test(cli): define the repo-root anchor in cutover.test.ts (7c2ec3da)
<!-- src: apps/cli/tests/cutover.test.ts:29 · confidence: HIGH -->

- docs(context): record the G211 batch learnings (315ef2e7)

- docs(context): record the G211 batch pitfalls (ef021492)

- docs(tasks): refine the G211 multi-profile publish tasks 0460-0462 (6cacd60d)

- test(cli): write repeatable evidence under the repo root (a581e11c)
<!-- src: apps/cli/tests/cutover.test.ts:302 · confidence: HIGH -->

- style(video-gen): apply biome's formatting to the lock-client test (09641448)

- chore(tests): give the fast tier a realistic per-test budget (3fdce75e)
<!-- src: scripts/test-suites.ts:123 · confidence: HIGH -->

- docs(features): home the standalone video workflow in the feature tree (02c316b6)

- docs(context): record the D91 batch learnings and pitfalls (f4e11bf8)

- docs(tasks): record the D91 batch evidence (70393eb3)

- docs: sync the feature statuses and index after the closed tasks (badc8e2a)

- docs(tasks): plan G211 multi-profile publish and add 0460-0462 (16d87c07)

- docs(video-gen): plan reusable briefs and the MiniMax H3 provider (7e2a2c3d)

- docs(wiki): record Tesseract provisioning in the file-intake design (fe6b0237)

- refactor(README): update the project README.md (a679b540)

- test(kk-wiki): evaluate the seeded graph ranking against the bilingual baseline (0481) (c6b1480a)
<!-- src: packages/kk-wiki/tests/fixtures/graph-ranking.ts:50 · confidence: HIGH -->

- chore(deps): update bun.lock (612aefc4)

- test(cli): prove multi-profile fan-out and ship the multi-locale preset example (f7c85843)
<!-- src: apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:20 · confidence: HIGH -->

- test(video-gen): cover the kk lock client behind the shared budget claim (99f877c0)
<!-- src: plugins/generations/video-gen/tests/colab-runner.test.ts:82 · confidence: HIGH -->

- test(fanin): give the timeout-degradation case a leash a loaded machine can hold (5915d1d5)
<!-- src: apps/cli/tests/fanin.test.ts:641 · confidence: HIGH -->

## [0.1.29] - 2026-11-27

### Added

- feat(board): mount each module's `bootstrap.modules[].api` contribution under `/api/modules/<id>/*` so a module reads its data on the Board origin instead of a second loopback reader; the browser client no longer honours a `kkApi` reader origin (BREAKING) (d698dac8)
<!-- src: apps/board/src/shared/api.ts:187 · confidence: HIGH -->

- feat(board): add the daily AI Voice day console over one `projectDay()` projection behind `GET /api/days/<day>` and `GET /api/days?from&until`, with the committed eleven-day fixture and digest artifacts (d5d02d02)
<!-- src: apps/cli/src/board/day.ts:747 · confidence: HIGH -->

- feat(board): commit the daily Voice day-console and draft-editor browser E2E suites with their evidence artifacts, plus 0447's reader-handler half (99bca331)
<!-- src: apps/board/tests/daily-voice-console.e2e.test.ts:469 · confidence: HIGH -->

- feat(video): add the `video-gen` generator that renders the daily episode's 45–60s 9:16 teaser from its audio, plan and cover, with the Colab visual providers and the always-local fallback (f95253b0)
<!-- src: plugins/generations/video-gen/src/index.ts:97 · confidence: HIGH -->

- feat(daily-safety): replace the post-TTS variants LLM gate with the deterministic `daily-safety-variants-check` stage that inherits the pre-TTS stamp, verifies the manifest digest and hard-blocks on PII (0a6abff8)
<!-- src: plugins/kk/scripts/daily-stages.ts:5371 · confidence: HIGH -->


### Fixed

- fix(video-gen): give `colab new` its own 600s allocation cap, since a live A100 allocation outran the shared 120s stage cap and forced the Ken-Burns fallback (b8965b71)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:75 · confidence: HIGH -->

- fix(news): declare the variants node's dependency on `video` so the daily bundle can no longer run before the clips exist (ec71e49f)
<!-- src: plugins/kk/workflows/kk-news-generate.yaml:536 · confidence: HIGH -->

- fix(video-gen): name each Colab attempt's session with a fresh UUID so a retry's teardown cannot stop another attempt's session (145fdad2)
<!-- src: plugins/generations/video-gen/src/colab-runner.ts:79 · confidence: HIGH -->

- fix(news): post the digest once per trigger under a `notify.digest:` store lock, refuse redirects, allow plain http only on loopback, and add the relative Board day link plus the attention count (d25c3cde)
<!-- src: apps/cli/src/news-digest-push.ts:218 · confidence: HIGH -->

- fix(news): hold `ops-console:<day>` across the whole freshness-to-write window of a direct edit, and refuse a malformed `--run-date` before the artifact resolves (bd636563)
<!-- src: apps/cli/src/commands/content-edit.ts:224 · confidence: HIGH -->

- fix(youtube-pub): stat and size-check the clip before the resumable init, keep refusals to the HTTP status, and mark the snippet embeddable instead of madeForKids (c23b3d11)
<!-- src: plugins/publishings/youtube-pub/src/youtube-client.ts:172 · confidence: HIGH -->

- fix(video): derive the caption waveform from audio decoded to 16 kHz PCM and restrict ffprobe to `file,pipe` so a playlist URL cannot be fetched (7ec8362a)
<!-- src: plugins/generations/video-gen/python/align_captions.py:55 · confidence: HIGH -->

- fix(wechatmp-pub): scope the audio title input to `.audio-upload-dialog` so the background picker dialog stops intercepting title entry (e0f2f556)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:314 · confidence: HIGH -->

- fix(news-editorial): scope snapshot corrections and the editorial preamble to the superseding run (1d60eb98)
<!-- src: plugins/kk/scripts/news-editorial-ledger.ts:473 · confidence: HIGH -->

- fix(kk-store): promote a `dropped` selection when an item is explicitly marked published, without touching a `published` row (144311c7)
<!-- src: packages/kk-store/src/dao/selections.ts:103 · confidence: HIGH -->

- fix(wechatmp-pub): poll the editor body for up to 1500ms after paste and clear residual content before the insert fallbacks (20f11668)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:951 · confidence: HIGH -->

- fix(tasks): restate 0443's AC1 evidence as the light gate's 6/6 result so no task cites a disposable run-scoped receipt (bf568b19)


### Changed

- chore(project): bump the `@gobing-ai/ts-*` catalog from ^0.8.4 to ^0.8.8 (61aefa74)
<!-- src: package.json:17 · confidence: HIGH -->

- chore: merge e0f2f556 into main (f45268c7)

- chore: merge 1d60eb98 into main (f859d22b)

- chore(board): re-capture the committed daily-voice E2E evidence from the merged-tree gate run (4a649771)

- chore(wrap): write the runall 0443–0446 close-out learnings and the architecture note (7be147c7)

- chore(hooks): rebuild the board bundles from the checkout and merge lefthook hooks (266ffb1d)
<!-- src: .lefthook.yml:28 · confidence: HIGH -->

- chore: merge 0a6abff8 into main (c1cb81cb)

- chore: merge 70780ae0 into main (ac362f31)

- chore(daily-voice): turn the daily preset's x-pub article and post rows off for the account appeal (b039338f)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:99 · confidence: HIGH -->

- chore(daily-voice): turn the daily-ai-voice preset's x-pub post off and drop its live override (70780ae0)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:99 · confidence: HIGH -->

- chore: merge 20f11668 into main (8280af11)


### Other

- docs(tasks): add the video-gen README (aa87c15b)

- docs(tasks): close the video batch with live Colab evidence and record 0451/0452's limits — the Wan2.1 A100 run timed out at 45 min, headless Drive mount needs per-VM consent, and the avatar live run was skipped for lack of a portrait (1787997c)

- docs(tasks): re-verify 0428's frozen MCP contract against spur 0.4.49 and move it to todo (eb066f10)

- docs(tasks): re-anchor the video batch's requirement rows to the tests that now prove them (21403562)

- docs(context): record the four worktree-batch merge lessons (3ba1762d)

- docs(tasks): update the 0447 task after verification (4b5ece89)

- docs(tasks): cite the proving test in the 0443–0446 requirement and AC rows (14478a32)

- test(board): write the daily-voice browser evidence only under `KK_UPDATE_BOARD_EVIDENCE=1` (82a09fe2)
<!-- src: apps/board/tests/daily-voice-console.e2e.test.ts:22 · confidence: HIGH -->

- test(cli): drive the edit verb and the native reader handler in-process, covering every refusal and both write paths (4e485bf8)
<!-- src: apps/cli/tests/commands/content-edit-unit.test.ts:95 · confidence: HIGH -->

- test(cli): add `news edit` to the frozen A22 leaf inventory (3d5584bd)
<!-- src: apps/cli/tests/main.test.ts:251 · confidence: HIGH -->

- docs(D9): close 0448 and 0450 and reopen 0449/0451/0452 for the unverified live GPU legs (1f274a64)

- docs(process): bump the constitution version for the batch landing gate (85f12c76)

- docs(process): mirror the batch landing gate in AGENTS.md (f30687d5)

- docs(process): add constitution §5.1 requiring the integrated full gate before a worktree batch lands (9c5cfae2)

- docs(context): record the D9 batch learnings and session memory (babc0e40)

- test(news): register the `video` node in the news DAG shape contract (b8c51873)
<!-- src: apps/cli/tests/kk-news-generate-dag.test.ts:115 · confidence: HIGH -->

- docs(D9): lowercase the feature scope headings so feature check --strict passes (4ea953ce)

- docs(board): file 0447 for the Spur native module backend migration (9f2a3adb)

- docs(video-gen): record ADR-060 and the D9 design and task batch (2f80483b)


## [0.1.28] - 2026-11-25

### Added

- feat(daily-voice): replace the run-centric Daily AI Voice module with a day-centric console — one `projectDay()` projection behind `GET /api/days/<day>` and `GET /api/days?from&until` rendered by `kk news digest`, with a guarded `POST /api/actions/<kind>` write route (75c568dc)
<!-- src: apps/cli/src/board/day.ts:604 -->


### Fixed

- fix(news): estimate the script floor at the measured 5.6 band for every driver, so the pre-spend floor no longer depends on the TTS driver (0fa10840)
<!-- src: plugins/kk/scripts/daily-stages.ts:5536 -->

- fix(news): re-settle the pool gate after a post-synthesis duration refusal, so a no-content day no longer freezes a bundle (9c94613c)
<!-- src: apps/cli/src/commands/content-generate.ts:1015 -->

- fix(launch): record a HITL pause as incomplete and keep the run resumable instead of cancelling it (25e24632)
<!-- src: apps/cli/src/launch.ts:703 -->

- fix(news): resolve the editorial-judge rubric through `visual_skill_root` rather than a cwd-relative checkout path (efcfb89d)
<!-- src: plugins/kk/workflows/kk-news-generate.yaml:261 -->

- fix(aihot-ingest): decode padded decimal and hex numeric entities, and decode `&amp;` last so a double-encoded reference unwraps once (650a1c64)
<!-- src: plugins/ingestions/aihot-ingest/src/rss.ts:58 -->

- fix(threads-pub): pass the first body URL as an explicit `link_attachment` instead of relying on the implicit card rule (ebf06472)
<!-- src: plugins/publishings/threads-pub/src/index.ts:200 -->

- fix(weibo-pub): require the site's own `/api/config` login flag before posting, and send `X-XSRF-TOKEN` on the mobile write endpoint (02e6a1e5)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:299 -->

- fix(weibo-pub): snapshot the session at login and replay it on every launch, so one sign-in stays reusable (9ebe8914)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:411 -->

- fix(shipinhao-pub): persist the console session and pre-crop a square 音频 cover before the form's own crop dialog sees it (4277d106)
<!-- src: plugins/publishings/shipinhao-pub/src/flow.ts:929 -->

- fix(publish-harness): keep quarantined-profile targets unique inside one second (916f9fe7)
<!-- src: packages/publish-harness/src/browser.ts:264 -->

- fix(publish-harness): name the replayed session line `channel session:` now that the rail is shared (21986797)
<!-- src: packages/publish-harness/src/session-state.ts:150 -->


### Changed

- refactor(daily-voice): move the action plane's config switch, argv spawn and store lock beside `createActionPlane`, leaving the reader only the POST dispatch (352c1bdd)
<!-- src: apps/cli/src/board/action-plane.ts:200 -->

- refactor(publish-harness): host the channel session rail in the shared package as `channel*`, with the profile's own cookies still winning (3dc74e28)
<!-- src: packages/publish-harness/src/index.ts:5 -->

- refactor(shipinhao-pub): run the cover crop through `NodeSyncProcessExecutor` instead of `node:child_process` (790c42f6)
<!-- src: plugins/publishings/shipinhao-pub/src/cover-crop.ts:24 -->


### Other

- docs(daily-voice): record the G83 design — the ADR-035 amendment, the ops-console design doc, and G84/G85 as follow-up features (b0302a20)

- docs(daily-voice): sync the G83 feature row and record the batch learnings (30d1c938)


## [0.1.26] - 2026-11-25

### Added

- feat(news): close the L3 batch — link and cover fallbacks, one estimate denominator, honest status, session checks (a4201b94)
<!-- src: apps/cli/src/publish-matrix.ts:1979 · confidence: HIGH -->


### Fixed

- fix(news): calibrate the CN-lead gate on a two-family fixture (b39145fb)
<!-- src: plugins/kk/scripts/cn-lead-gate.ts:455 · confidence: HIGH -->

- fix(cli): read the news bundle from the run root in kk news status (d9dec4c4)
<!-- src: apps/cli/src/commands/content.ts:394 · confidence: HIGH -->

- fix(linkedin-pub): give the session preflight a 90 s budget (77b3f56b)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:145 · confidence: HIGH -->

- fix(publish): run the linkedin preflight headed, not headless (456357bc)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:286 · confidence: HIGH -->


### Changed

- chore: merge main into the L3 batch branch (35658e0c)

- chore: merge 4f760a58 into main (44d98e81)

- chore: merge ddea1534 into main (d8688474)


### Other

- docs(tasks): record the PASS verdicts for 0433 and 0436 (3f821ec1)

- docs(tasks): record re-verification verdicts for 0431-0436 (e6e6617c)

- docs(tasks): refine 0438 — committed two-family fixture, narrower refusal dead end (810a1747)

- docs(tasks): refine 0437 — the composer break is a regression after a live post (f19f1924)

- docs(design): record the unified estimate denominator and the resolved status bundle (2a319dda)

- docs(context): record the host-executor batch, review-loop and worktree-landing lessons (98735c1d)

- docs(tasks): renumber the CN-lead calibration follow-up to 0438 (f877a1ff)

- docs(tasks): record the inline 0435 fix (2d90f629)

- docs(context): record the browser-login findings from the 2026-11-24 recovery (5d956d72)

- docs(tasks): renumber the orphaned 0431 session-check task to 0436 (9b45f160)

- docs(tasks): file the session-check and browser-lease findings (a8238bbd)

## [0.1.25] - 2026-11-24

### Added

- feat(news): centralize daily cover and card illustration direction (61c8cca4)
<!-- src: apps/cli/src/commands/content-launch.ts:370 · confidence: HIGH -->

- feat(news): inline figure admission, plan validation and renderer (b4d0506e)
<!-- src: apps/cli/src/commands/content-launch.ts:373 · confidence: HIGH -->

- feat(news): materialize inline figures in the WeChat variant and place them at their anchors (228407f8)
<!-- src: plugins/kk/scripts/daily-stages.ts:2314 · confidence: HIGH -->

- feat(article-publish): add Weibo target, Medium browser fallback, and --adapt-only (5c91399c)
<!-- src: apps/cli/src/commands/content-launch.ts:397 · confidence: HIGH -->


### Fixed

- fix(cli): name the repair when the launch preflight sees a diverged copy (d737e621)
<!-- src: apps/cli/src/launch.ts:352 · confidence: HIGH -->

- fix(publish): hash figure bytes through the plugin reader, not node:fs (6e450d72)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:764 · confidence: HIGH -->

- fix(wechatmp-pub): pin the publish behaviour against the WeChat console (9feed6d2)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:3193 · confidence: HIGH -->

- fix(shipinhao-pub): probe the session headed and honour the channel posture (6971f345)
<!-- src: plugins/publishings/shipinhao-pub/src/flow.ts:1030 · confidence: HIGH -->

- fix(wechatmp-pub): accept the console settled audio-upload form (814df9e5)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:3238 · confidence: HIGH -->

- fix(publish): complete the WeChat MP body, image and cover insertion (1b44b419)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:658 · confidence: HIGH -->

- fix(publish): arm the lease guard before acquiring a bot profile (0ceee981)
<!-- src: packages/publish-harness/src/bot-replay.ts:277 · confidence: HIGH -->

- fix(cli): count the card series one level down (abe9a641)
<!-- src: apps/cli/src/commands/content-generate.ts:882 · confidence: HIGH -->

- fix(wechatmp-pub): report what the audio dialog shows when the upload stalls (2549905e)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:3254 · confidence: HIGH -->

- fix(publish-harness): let a channel set its own session-check deadline (6dd6da82)
<!-- src: packages/publish-harness/src/browser.ts:94 · confidence: HIGH -->

- fix(episode-plan-gen): keep identity-bearing query params in the URL dedup key (e7a82805)
<!-- src: plugins/generations/episode-plan-gen/src/index.ts:291 · confidence: HIGH -->

- fix(cli): pass item sourceUri into the store label heuristic (07e0d02b)
<!-- src: apps/cli/src/commands/store.ts:307 · confidence: HIGH -->

- fix(publish): honest drafts, headed Medium and signal-safe bot leases (5caf5438)
<!-- src: apps/cli/src/bot-adapter.ts:141 · confidence: HIGH -->

- fix(cli): isolate help exit codes from signal state (032faf41)
<!-- src: apps/cli/src/main.ts:48 · confidence: HIGH -->

- fix(news-editorial): align the OG promo guidance and close 0410 (2bcbc51c)
<!-- src: plugins/kk/skills/news-editorial/SKILL.md:105 · confidence: HIGH -->

- fix(publish): enable Weibo OG card mode and move social promo posts to after-generate (e6390567)
<!-- src: plugins/kk/scripts/daily-stages.ts:2664 · confidence: HIGH -->

- fix(daily-stages): merge short WeChat key points and shrink the longest point on card overflow (e2aa8e53)
<!-- src: plugins/kk/scripts/daily-stages.ts:2259 · confidence: HIGH -->

- fix(article-publish): publish seeded articles and keep drafts off live (bf39bf38)
<!-- src: apps/cli/src/commands/content-generate-article.ts:509 · confidence: HIGH -->

- fix(episode-plan-gen): scale the per-source cap with plan_max_items and backfill to the spoken-char floor (65dcc41d)
<!-- src: plugins/generations/episode-plan-gen/src/index.ts:191 · confidence: HIGH -->


### Changed

- perf(news): glob kept-ratio records instead of opening every sibling (5d59097f)
<!-- src: plugins/kk/scripts/daily-stages.ts:431 · confidence: HIGH -->

- chore(daily-stages): keep the WeChat MP reward opt-out until the account is authorized (c1ad1af7)
<!-- src: plugins/kk/scripts/daily-stages.ts:2437 · confidence: HIGH -->

- chore(features): sync the G61 status after task 0422 (f1813dfd)

- chore(wrap): dev-run --all 0426,0427 close-out writes (5dab360e)

- chore(wrap): dev-run --all feature:L4 close-out writes (37dcd04b)


### Other

- test(shipinhao-pub): follow the headed-only preflight (26bd159c)
<!-- src: plugins/publishings/shipinhao-pub/tests/shipinhao-pub.test.ts:545 · confidence: HIGH -->

- test(store): follow the importance-first pool order and the sourcedness bonus (4bf766ea)
<!-- src: apps/cli/tests/store-extract.test.ts:186 · confidence: HIGH -->

- test(publish): pin social promo RSS decoupling (1a517197)
<!-- src: apps/cli/tests/publish-matrix.test.ts:830 · confidence: HIGH -->

- docs(features): plan B8 MCP tool registration with task 0428 (04ce4a56)

- docs(tasks): record the 0423 shippable pass on main (d2121a21)

- docs(features): file the L4 daily news visual skills with ADR-057 and tasks 0424-0427 (febce484)

- docs(tasks): update tasks after refinement (ea8d9b79)

- docs(tasks): file the 0423 a2ui-intro publish follow-up (d0be4a37)

## [0.1.24] - 2026-11-22

### Added

- feat(surfdash-pub): share podcast-media covers and stop daily-topics mutation (f6e27af4)
<!-- src: plugins/publishings/surfdash-pub/src/media-upload.ts:33 · confidence: HIGH -->
- feat(surfdash-pub): accept episode-identity titles without headline parsing (8a1f1611)
<!-- src: plugins/publishings/surfdash-pub/src/digest-check.ts:42 · confidence: HIGH -->
- feat(podcast-pub): add vertical cards and the full-article link (a7a2b057)
<!-- src: plugins/publishings/podcast-pub/src/show-notes-brief.ts:24 · confidence: HIGH -->
- feat: render a 1200x630 Open Graph card for the daily episode (21f6ba25)
<!-- src: plugins/kk/scripts/cover-compositor.ts:442 · confidence: HIGH -->
- feat: publish illustrated promo posts from the daily voice workflow (ca7a2af5)
<!-- src: plugins/kk/scripts/daily-stages.ts:2504 · confidence: HIGH -->

### Fixed

- fix(podcast-pub): omit an empty seo.description instead of a bare colon (313dd262)
<!-- src: plugins/publishings/podcast-pub/src/seo.ts:700 · confidence: HIGH -->
- fix(threads-pub): wait for the async OG card before posting (54ba3ef8)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:76 · confidence: HIGH -->
- fix(linkedin-pub): wait for the async link preview before posting (72a5bfc7)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:664 · confidence: HIGH -->
- fix(content-launch): keep a live row when an earlier one is off (cc7f19ea)
<!-- src: apps/cli/src/commands/content-launch.ts:224 · confidence: HIGH -->
- fix(shipinhao-pub): recognize the new login page so expiry fails fast (5e907e82)
<!-- src: plugins/publishings/shipinhao-pub/src/selectors.ts:90 · confidence: HIGH -->
- fix(linkedin-pub): attach the cover image and dismiss the media editor (98e7a4fc)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:249 · confidence: HIGH -->
- fix(x-pub): find an enabled submit across page and inline composers (b9e05109)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:262 · confidence: HIGH -->
- fix(wechatmp): stop requesting 赞赏 and clean the daily 今日要点 digest (32c4ed11)
<!-- src: plugins/publishings/wechatmp-pub/src/enrich.ts:143 · confidence: HIGH -->

### Changed

- chore(deps): bump @gobing-ai ts-* libraries to ^0.8.4 (c043ed9d)
<!-- src: package.json:18 · confidence: HIGH -->

### Other

- chore: merge d752e4cd into main (f83e9385)
- test(cover-compositor): cover social card helpers without macOS sips (d752e4cd)
- test(smart-seo): keep decision runs out of the project spur.db (568e9508)
- test(board): ignore the host-owned SSE idle cut in console-error checks (d140c8db)
- docs: restate task 0410 as illustrated promo-post rails (ca842412)

## [0.1.23] - 2026-11-21

### Added

- feat(music): dogfood one accepted track, promote song x synthwave (77e07c8f)
<!-- src: plugins/generations/music-gen/presets/formats/song.yaml:33 · confidence: HIGH -->
- feat(news): prune published episode wavs in publish-report (3fe4bfb0)
<!-- src: apps/cli/src/commands/content-publish.ts:440 · confidence: HIGH -->
- feat(voice): fail fast on billing 4xx, surface Voicebox CPU fallback, add voicebox to the daily chain (73f27e96)
<!-- src: plugins/generations/gemini-tts/src/gemini-client.ts:148 · confidence: HIGH -->
- feat(voxcpm-tts): harden worker stderr, MPS fail-fast, and batch reuse (0416 partial) (41eaf6f5)
<!-- src: plugins/generations/voxcpm-tts/src/voxcpm-client.ts:374 · confidence: HIGH -->
- feat(daily): carry the frozen episode identity to the surfdash article (d9120687)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:1770 · confidence: HIGH -->
- feat(vibe-voice-tts): add standalone VibeVoice TTS generator plugin and uv worker (5dc5a2ad)
<!-- src: plugins/generations/vibe-voice-tts/pyproject.toml:4 · confidence: HIGH -->
- feat(voice): wire vibe-voice vdriver across daily stages, CLI, board and docs (7d48fd52)
<!-- src: apps/cli/src/board/manifest.ts:56 · confidence: HIGH -->

### Fixed

- fix(wechatmp-pub): refuse a duplicate draft title before creating (0b159de5)
<!-- src: plugins/publishings/wechatmp-pub/src/cgi-draft.ts:485 · confidence: HIGH -->
- fix(kk-music): make the workflow runnable end to end headlessly (08b988eb)
<!-- src: plugins/kk/workflows/kk-music.yaml:138 · confidence: HIGH -->
- fix(schedule): bind NODE_PATH in the kk-serve plist so the decision layer loads (b3aa2c25)
<!-- src: plugins/kk/schedules/kk-serve.launchd.plist.tmpl:74 · confidence: HIGH -->
- fix(music-gen): resolve the preset root from the packaged layout (a8156f0d)
<!-- src: plugins/generations/music-gen/src/presets.ts:673 · confidence: HIGH -->
- fix(news): close a sub-floor script refusal as no-content, not a failed run (53816bda)
<!-- src: apps/cli/src/commands/content-generate.ts:952 · confidence: HIGH -->
- fix(safety): require a human for a judged kk-safety-verdict escalation (8251759a)
<!-- src: plugins/kk/scripts/safety-artifact-check.ts:159 · confidence: HIGH -->
- fix(spur-link): re-create the checkout's @gobing-ai/spur link on install (144bc83e)
<!-- src: scripts/link-spur.ts:30 · confidence: HIGH -->
- fix(news): pass the plan cap to `kk store extract` so the pool is not pre-trimmed (2783cad8)
<!-- src: apps/cli/src/commands/content-generate.ts:625 · confidence: HIGH -->
- fix(wechatmp): read the 赞赏 row's own refusal instead of clicking a 0x0 box (c9ba2bf7)
<!-- src: plugins/publishings/wechatmp-pub/src/enrich.ts:309 · confidence: HIGH -->
- fix(x-pub): stop pressing Escape on the compose page, and accept the inline submit (177320f9)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:232 · confidence: HIGH -->
- fix(x-pub): ask enablement, not attachment, when resolving the submit control (6b42e3e1)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:251 · confidence: HIGH -->
- fix(content-generate): accept the voicebox engine in generate-voice (876c6205)
<!-- src: apps/cli/src/commands/content-generate.ts:65 · confidence: HIGH -->
- fix(music-gen): split connect probe from synchronous paid POSTs (0414) (efae4f0b)
<!-- src: plugins/generations/music-gen/src/adapter/instance.ts:41 · confidence: HIGH -->
- fix(wechatmp): request 赞赏 and stop losing the audio at the picker close (ca24a947)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:2956 · confidence: HIGH -->
- fix(x-pub): confirm a sent post on X's own toast, and click the real submit (653894e9)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:435 · confidence: HIGH -->
- fix(daily): commit the surfdash post this run left uncommitted instead of skipping (2ee11f63)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:1665 · confidence: HIGH -->
- fix(threads-pub): fix composer text check and nested Post button click (43b273ef)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:61 · confidence: HIGH -->
- fix(threads-pub): read the composer back, and find the Post control where Threads renders it (b8fcc358)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:361 · confidence: HIGH -->
- fix(threads-pub): click the composer's Post via the role engine, not a CSS label match (35f7b45f)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:326 · confidence: HIGH -->
- fix(linkedin-pub): measure the composer, and report it when Post cannot be resolved (540e37c3)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:113 · confidence: HIGH -->
- fix(linkedin-pub): screenshot the page when Post cannot be resolved (63d30832)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:475 · confidence: HIGH -->
- fix(linkedin-pub): click Post through the role engine, and retry a cold share box (20457d63)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:423 · confidence: HIGH -->

### Changed

- build(generations): hardlink uv wheels instead of copying them (a8698cb5)
<!-- src: plugins/generations/voxcpm-tts/uv.toml:5 · confidence: HIGH -->
- perf(daily): switch xhs cards to minimax (0418) and add safety review digest (0419) (752a89ac)
<!-- src: plugins/kk/scripts/daily-stages.ts:4368 · confidence: HIGH -->

### Other

- docs(evidence): note that 0404's mock takes lived in the batch worktree (6efeab69)
- chore(rules): exempt the schedule render fs-io site (454e5ce6)
- docs(tasks): record 0404's gate pause on a concurrent writer (da2d5789)
- chore(project): upgrade project dependencies (86cbac7f)
- test(content-generate): cover the registration seam, itemCount and the pre-freeze bundle summary (db5819a6)
- docs(tasks): close 0404 with its verification record, and file 0415 (0ae8727d)
- test(content-generate): three more measured cases, and drop the 0415 task file (0af61734)
- docs(feature): update existing feature files (4c113f8e)
- test(content-generate): reach the per-file function threshold through the exported row seam (f95bbf5a)
- docs(tasks): file 0415-0419 after today's voice-chain stalls (f9f3db70)
- chore: ignore .spur/tmp directory (4224480e)
- docs(tasks): close 0415 with host memory and cache offload record (779ced95)
- docs(tasks): record the 0415-0419 batch findings on 0416 (8543cb62)
- chore: merge sp/runall-0415-0419-1cca into main (cbad024f)
- test(daily-generate): support VOXCPM_BATCH_MANIFEST in section shim and fix 0417 evidence ref (8ad82072)
- docs(tasks): mark 0416 done with M4 MPS batch and bfloat16 probe evidence (44cc8e24)
- docs(voice): add VibeVoice driver ADR, design, feature G16, and tasks (a9f6f309)
- style(threads-pub): wrap the getByRole signature types (8087ea78)
- test(wechatmp): pin the 2026-11-20 赞赏 decision the daily builder now ships (74b892dd)
- test(x-pub): cover the post-click evidence and the submit resolution (fdd26824)
- test(threads-pub): cover the role-engine submit and the suggestions layer (d9cc430d)
- test(board): name the failed request when a console error arrives (1443e486)
- style(linkedin-pub): format the role-engine submit change (62b87679)
- chore(wrap): dev-runall G16 close-out writes (acb93bb1)
- chore: merge sp/runall-g16-002235 into main (2a3b854c)

## [0.1.21] - 2026-11-19

### Added

- feat(music-gen): land the D8 music capability batch (35a72bbb)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:184 · confidence: HIGH -->
- feat(news): close the 0392 selection-evidence gap on current main (0600c51c)
<!-- src: apps/cli/src/topic-attempts.ts:18 · confidence: HIGH -->
- feat(kk): 0403 ship the kk-music workflow (b8c7c4e8)
<!-- src: plugins/kk/workflows/kk-music.yaml:34 · confidence: HIGH -->
- feat(kk): 0402 add the music-authoring skill and the music-quality rubric (999587ab)
<!-- src: plugins/kk/skills/music-authoring/SKILL.md:3 · confidence: HIGH -->
- feat(cli): 0401 add the kk music noun over the music-gen plugin (feb2a6fe)
<!-- src: apps/cli/src/commands/music/verbs.ts:205 · confidence: HIGH -->
- feat(music-gen): 0405 measure takes and loudness-normalize to a profile (de7b3835)
<!-- src: plugins/generations/music-gen/src/audio/checks.ts:31 · confidence: HIGH -->
- feat(podcast): deliver traceable public corrections in the next episode (0396) (24ffa7c4)
<!-- src: plugins/publishings/podcast-pub/src/corrections.ts:25 · confidence: HIGH -->
- feat(music-gen): 0400 guard paid calls with an estimate, confirmation and dedupe (3f6572f9)
<!-- src: plugins/generations/music-gen/src/artifact.ts:96 · confidence: HIGH -->
- feat(music-gen): 0399 ship format and theme presets with a generated index (a7945b83)
<!-- src: plugins/generations/music-gen/scripts/gen-preset-index.ts:18 · confidence: HIGH -->
- feat(music-gen): 0398 ship the generator plugin and the lyria adapter (8fcc5cc3)
<!-- src: plugins/generations/music-gen/src/adapter/index.ts:22 · confidence: HIGH -->
- feat(music-gen): 0397 freeze the brief, render, request and preset contract (867675c1)
<!-- src: plugins/generations/music-gen/src/brief.ts:14 · confidence: HIGH -->
- feat(publish): bind Channels cards to the confirmed Official Account article (0395) (813406f4)
<!-- src: apps/cli/src/publish-channels-link.ts:24 · confidence: HIGH -->
- feat(publish): unify the news publish trigger on one frozen date (0388) (7b848979)
<!-- src: apps/cli/src/publish-dispatch.ts:30 · confidence: HIGH -->
- feat(cover): compose news covers for the two centered crops (0387) (34b42aa8)
<!-- src: plugins/kk/scripts/cover-compositor.ts:38 · confidence: HIGH -->
- feat(podcast): restore concise show notes and reuse episode cards (0386) (7a600aef)
<!-- src: plugins/publishings/podcast-pub/src/index.ts:293 · confidence: HIGH -->
- feat(news): refine daily audience, spoken script and canonical episode title (0385) (cc08fbf6)
<!-- src: plugins/generations/dailynews-gen/src/editorial-claims.ts:17 · confidence: HIGH -->
- feat(news): render traceable source citations from verified provenance (0394) (afad9605)
<!-- src: plugins/kk/scripts/source-citation.ts:33 · confidence: HIGH -->
- feat(news): reconcile and protect daily editorial judgments (0384) (260562dd)
<!-- src: plugins/kk/scripts/daily-stages.ts:4885 · confidence: HIGH -->
- feat(news): calibrate daily topic filters and report candidate losses (0392) (f6c4ce57)
<!-- src: apps/cli/src/commands/daily.ts:521 · confidence: HIGH -->
- feat(board): redesign Daily AI Voice board around generation and publishing evidence (0390) (4b46e7ab)
<!-- src: apps/board/src/daily-voice/evidence.ts:34 · confidence: HIGH -->
- feat(board): bind Daily AI Voice Board to current news run and publish evidence (0391) (9c4d8213)
<!-- src: apps/cli/src/board/collect.ts:249 · confidence: HIGH -->

### Fixed

- fix(news): settle only the aired plan and recycle no-content reservations (dc2a4b3b)
<!-- src: apps/cli/src/publish-matrix.ts:1274 · confidence: HIGH -->
- fix(harness): reserve the browser launch inside the channel-check deadline (8566cb1a)
<!-- src: packages/publish-harness/src/browser.ts:183 · confidence: HIGH -->
- fix(harness): draw each pass's browser launch from the check deadline (36c3b261)
<!-- src: packages/publish-harness/src/browser.ts:176 · confidence: HIGH -->
- fix(kk): declare AI generation in the wechatmp 创作来源 field (032fc0d3)
<!-- src: plugins/kk/scripts/daily-stages.ts:2082 · confidence: HIGH -->
- fix(harness): spend one check budget across both channel-probe passes (2ca1e940)
<!-- src: packages/publish-harness/src/browser.ts:168 · confidence: HIGH -->
- fix(cli): 0401 home the music workflow and pack the new workspace package (fcc2b6eb)
<!-- src: apps/cli/package.json:52 · confidence: HIGH -->
- fix(tasks): renumber colliding D8 and issue tasks out of the L3 WBS range (109f8c86)
  <!-- borderline: a corpus renumbering, no behaviour claim — every file it touched is a task or feature doc -->
- fix(kk): commit the shipinhao audio cover before submitting (130c9c22)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-flow.ts:192 · confidence: HIGH -->
- fix(kk): stop the news freeze stage from re-rendering reviewed variants (404efb69)
<!-- src: apps/cli/src/commands/content-generate.ts:858 · confidence: HIGH -->
- fix(cli): mark a truncated launch refusal so the cause survives (b659279d)
<!-- src: apps/cli/src/launch.ts:185 · confidence: HIGH -->
- fix(store): keep series selection continuity across re-clustering (0393) (43308794)
<!-- src: packages/kk-store/src/dao/items.ts:281 · confidence: HIGH -->

### Changed

- docs(kk): sync the kk music surface and un-nest the D8 change maps (4d6bb8a4)
- docs(features): sync the D8 and G41 feature tables after the merge (4edb2610)
- docs(features): add D8 music generation as backlog (5cc22885)

### Other

- chore: merge 95a6b652 into main (cb39df72)
- docs(context): record the shipinhao audio publish after the session refresh (95a6b652)
- docs(tasks): update evidence tables after the refinement pass (ab035854)
- docs(tasks): updat tasks after refinment (8921b8c8)
- docs(context): record the 2026-11-19 daily-news dogfood findings (3e07d5d7)
- chore(project): add new things into .gitignore (5df08664)
- docs(memory): preserve the L3 batch report and review verdicts (54b7700a)
- chore: merge main into sp/runall-l3-20261117-210220 (53ae95c3)
- docs(memory): record the L3 batch report and process lessons (9bc5b5c4)
- test(news): replay the editorial-to-publish flow and sync the derived docs (0389) (062df62f)
- docs(tasks): updat tasks after refinment (b8c12764)
- chore: merge 130c9c22 into main (27532fda)
- chore(memory): update memory (cd53ab9f)
- docs(tasks): file the wechatmp enrichment and shipinhao publish defects (4f7a645e)
- chore(spur): move the history report to 08:15 and pick a live reviewer (eab19412)
- chore(task): close 0376 and 0378 on the 2026-11-17 evidence (cec48af8)
- docs(report): add the 2026-11-17 history anatomy daily report (ac1f05c6)
- docs(task): plan l3 daily-ai-news editorial and delivery (e9b3ad93)

## [0.1.20] - 2026-11-17

### Added

- feat(kk): record bot sessions and generate channel rails from them (999bc8e9)
<!-- src: packages/publish-harness/src/bot-record.ts:2 -->
- feat(kk): add 即刻 (jike) to the daily social promotion set (e95b2507)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:144 -->
- feat(x-pub): post through the signed-in web composer (50d69bb9)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:2 -->
- feat(threads-pub): post through the signed-in web composer (442fcd81)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:2 -->
- feat(xhs): opt voice2's cards into the local H3 provider (42b11754)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:58 -->
- feat(tools): report a checkout-vs-install divergence before the next tick (2a32182f)
<!-- src: scripts/check-tool-freshness.ts:16 -->
- feat(shipinhao): publish 音频 on its own createAudio surface (806b13b6)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-flow.ts:2 -->
- feat(news): explain a news day's pool ladder in the report and status (075b3a26)
<!-- src: apps/cli/src/commands/daily.ts:590 -->
- feat(news): judge the pool by the ratio the last run actually delivered (5fd38638)
<!-- src: plugins/kk/scripts/daily-stages.ts:323 -->
- feat(cli): report a news day's stage progress and gate verdict from status (cd0c8b2c)
<!-- src: apps/cli/src/status-progress.ts:53 -->
- feat(wechatmp): embed the episode audio in the 公众号 article (122c1951)
<!-- src: plugins/kk/scripts/daily-stages.ts:2044 -->
- feat(publish): require a recorded override before a draftless row goes live (6ac3dc8a)
<!-- src: apps/cli/src/publish-core.ts:164 -->
- feat(scripts): seed a fresh worktree's coverage corpus from its base tree (6bac8bbc)
<!-- src: scripts/seed-worktree-coverage.ts:2 -->
- feat(scripts): report when the running scheduler's payloads drifted from config (c2e14960)
<!-- src: scripts/check-scheduler-drift.ts:2 -->
- feat(board): read kk-news-generate and show retired-layout days as retired (9033e844)
<!-- src: apps/board/src/daily-voice/view.ts:493 -->
- feat(image-gen): parameterise the style evaluation by provider (108afe76)
<!-- src: plugins/generations/image-gen/scripts/eval-style-presets.ts:9 -->
- feat(image-gen): record each sample's provider and model (26dc6ce7)
<!-- src: plugins/generations/image-gen/scripts/gen-samples.ts:11 -->
- feat(image-gen): add an opt-in local H3 provider (d6c3c069)
<!-- src: plugins/generations/image-gen/src/providers/h3-local.ts:123 -->
- feat(image-gen): append a style's negative as an avoid prompt segment (9bac376a)
<!-- src: plugins/generations/image-gen/src/presets.ts:89 -->

### Fixed

- fix(x-pub): scale the composer waits to the step timeout (cc955b67)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:240 -->
- fix(threads-pub): cap the new-thread entry wait to the step timeout (d49f8b9b)
<!-- src: plugins/publishings/threads-pub/src/post-rail.ts:233 -->
- fix(publishings): resolve channel profile dirs from the channel id (b2b4fe92)
<!-- src: plugins/publishings/x-pub/src/post-rail.ts:141 -->
- fix(shipinhao-pub): let the 音频 rail reach its measured steps (8d31e85d)
<!-- src: plugins/publishings/shipinhao-pub/src/audio-flow.ts:40 -->
- fix(surfdash-pub): stop overriding curated daily-topics entries (70f0c3a4)
<!-- src: plugins/publishings/surfdash-pub/src/topic-claims.ts:190 -->
- fix(weibo-pub): read the image id from the upload response (ef88293c)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:559 -->
- fix(linkedin-pub): address the redesigned feed instead of the old share box (c354c7d6)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:80 -->
- fix(news): measure the floor gate against the set it estimates (361e67e4)
<!-- src: plugins/kk/scripts/daily-stages.ts:444 -->
- fix(kk-collect): keep the lock TTL inside the tick cadence (1e219d82)
<!-- src: plugins/kk/workflows/kk-collect.yaml:74 -->
- fix(gate): keep a changed-scope test run out of the repo-wide coverage corpus (d9f4dbaf)
<!-- src: scripts/test-changed.ts:9 -->
- fix(surfdash): run the site's full content gate and check every locale digest (434ecacd)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:462 -->
- fix(wechatmp): fail the row when requested enrichment did not apply (bec762a2)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:2625 -->
- fix(publish): let a draft drop an unresolved cross-link (2e4a9f03)
<!-- src: apps/cli/src/publish-matrix.ts:1538 -->
- fix(gate): stop failing the changed-file check when Biome has nothing to check (b3958ac0)
<!-- src: scripts/lint-changed.ts:4 -->
- fix(publish): let an operator-confirmed unknown-effect row be re-sent (4835e394)
<!-- src: apps/cli/src/publish-core.ts:321 -->
- fix(publish): read the bundle and its variants where generation froze them (bf7fc527)
<!-- src: apps/cli/src/publish-matrix.ts:145 -->
- revert(preset): return the draftless social rows to dummy (aed9a3a1)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:96 -->
- fix(cli): classify the probe verdict by its last parseable line (38cb0aaa)
<!-- src: apps/cli/src/invoke.ts:297 -->
- fix(schedule): give the 04:30 generate six hours, not four (dfeb88c5)
<!-- src: .spur/config.yaml:152 -->
- fix(news): raise the ai-news pool cap to 40 after measuring admission (236547f9)
<!-- src: plugins/kk/decisions/extract/ai-news.yaml:15 -->
- fix(news): raise the pool cap to 32 so a week-wide day can clear the floor (a024ed28)
<!-- src: plugins/kk/decisions/extract/ai-news.yaml:11 -->
- fix(news): report the floor ratio the refusal actually used (56390fc8)
<!-- src: plugins/kk/scripts/daily-stages.ts:388 -->
- fix(news): widen the floor ladder on the measured spoken ratio (c6414ff3)
<!-- src: plugins/kk/scripts/daily-stages.ts:312 -->
- fix(schedule): pass --skip-review to the 04:30 generate (ad334f16)
<!-- src: .spur/config.yaml:160 -->
- fix(news): count a bare Doc[] pool so plan and QC run (72894080)
<!-- src: apps/cli/src/commands/content-generate.ts:222 -->
- fix(schedule): run the kk news verbs under one supervised host (0b1095f5)
<!-- src: .spur/config.yaml:63 -->
- fix(launch): recycle a green generate that froze no bundle (99be5d14)
<!-- src: apps/cli/src/launch.ts:620 -->
- fix(daily): release reservations when a done run published nothing (f18b52e9)
  <!-- borderline: every file this touched (plugins/kk/tests/daily-scheduled-run.test.ts, plugins/kk/scripts/daily-scheduled-run.ts) was retired in 86ec3def; no surviving anchor -->
- fix(shipinhao-pub): give the session preflight the probe's own budget (71097588)
<!-- src: plugins/publishings/shipinhao-pub/src/flow.ts:78 -->
- fix(daily): resolve the operator kk past Bun's node_modules shadow (840b4c2b)
  <!-- borderline: every file this touched (plugins/kk/tests/daily-scheduled-run.test.ts, plugins/kk/scripts/daily-scheduled-run.ts) was retired in 86ec3def; no surviving anchor -->

### Changed

- test(shipinhao-pub): cover the audio flow's uncovered branches (0d51973e)
<!-- src: plugins/publishings/shipinhao-pub/tests/audio-flow.test.ts:368 -->
- test(wechatmp): pin the reward-blocked default and its opt-in (ffb07f61)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:2661 -->
- test(scripts): make the changed-scope runners injectable and cover them (6d4cc470)
<!-- src: scripts/test-changed.ts:36 -->
- test(schedule): treat a deliberately disabled job as present-and-disabled (09a3827e)
<!-- src: apps/cli/tests/schedule-no-scripts.e2e.test.ts:31 -->
- test(kk-store): align the profile fixtures with the pinned ai-news limit (e9a66a5b)
<!-- src: packages/kk-store/tests/profile.test.ts:53 -->
- test(schedule): expect the pinned --agent on the three kk news jobs (56472d58)
<!-- src: apps/cli/tests/schedule-no-scripts.e2e.test.ts:25 -->

### Other

- docs(task): correct 0382 against the 2026-11-16 recordings (5fc1b159)
- docs(features): register 0382 in the A22 feature tree (ad5c639f)
- docs(corpus): file 0382 — record bot sessions into channel rails (daf1abfe)
- docs(context): record the social-channel measurement sessions (27866c80)
- docs: sync the design surface and task corpus with the shipped changes (f8300ee8)
- chore(gate): keep test scratch fixtures out of lint and the index (155c01bc)
<!-- src: biome.json:19 -->
- docs(image-gen): record rejected K3 style evaluations (6396c861)
- docs(evidence): preserve the K3 style evaluation reports (0685ace6)
- chore(preset): restore the overseas social rows to live (d3fa70af)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:96 -->
- docs(learnings): record how the two task-pipeline gate defects were fixed (2b2a3203)
<!-- src: scripts/tests/lint-changed.test.ts:1 -->
- chore(preset): stop sending the wechatmp episode row (28ae93ad)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:29 -->
- docs(tasks): rescope 0377, split 0378, file the 0382/0383 gaps (1d5ca1ec)
- chore(tasks): promote 0378 to todo for the batch run (5e5e706b)
- docs(task): record the 0376 observation and the clock blocker (05637501)
- docs(task): file 0381 for the plugin-check refusal message (a4bcbb9a)
- docs(feature): record K3 preset neutrality and the v1 evaluation outcome (ca125aa7)
- chore(preset): send the overseas social rows live for the 2026-11-15 test (c5dc1057)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:96 -->
- docs(image-gen): record how to run the local provider and its text constraint (c959c085)
- docs(image-gen): correct the h3-local negative-prompt note after K3 (75c22500)
- docs(learnings): record the h3-local and gate-repair lessons from 0379 (2b3fecc0)
- docs(tasks): mark the lost run-scoped citations and repair 0374's done_reason (9bc4bf51)
- docs(feature): file K3 with task 0380 and the negative-segment design note (869e9e6c)
- docs(skill): resolve the image style from preset evidence before prompting (9fa1bc31)
- chore(image-gen): record preset provenance and add the A/B eval script (a37bf42c)
<!-- src: plugins/generations/image-gen/scripts/eval-style-presets.ts:7 -->
- chore(schedule): pause the 17:00 cn-peak tick while a generation is in flight (efe2a197)
<!-- src: .spur/config.yaml:197 -->
- docs(feature): file K2 local H3 image generation with task 0379 (1974c515)
- docs(task): move 0377 to wip with the three-defect solution notes (2fe70a65)
- docs(task): file 0377 (floor-gate measure) and 0378 (progress surface) (de2dd057)
- docs(task): close 0373 on the cutover and defer the scheduled day to 0376 (243eddbc)
- docs(task): close 0374 as done and record the live proof on 0373 (fa9e6207)
- docs(task): re-scope 0373 to the same-host cutover and file 0374 (61df898c)
- chore: merge 01ae0e87 into main (6e743ac5)
<!-- src: .claude-plugin/marketplace.json:1 -->
- chore: merge 100fbd1e into main (e3352256)
<!-- src: apps/cli/src/commands/content-generate.ts:1 -->
- chore(daily): restore the production QC gates (71913652)
  <!-- borderline: every file this touched (plugins/kk/workflows/kk-daily-ai-voice3.yaml) was retired in 86ec3def; no surviving anchor -->
- chore(daily): widen today's QC gates for the 2026-11-13 episode (384cc9b2)
  <!-- borderline: every file this touched (plugins/kk/workflows/kk-daily-ai-voice3.yaml) was retired in 86ec3def; no surviving anchor -->

## [0.1.19] - 2026-11-14

### Fixed

- fix(publish): let an effective off mode veto --live-channels (068ccb68)
<!-- src: apps/cli/src/publish-matrix.ts:339 · confidence: HIGH -->

### Changed

- feat(cli): cut the scheduler and board over to the G61 verbs (7cbcc781)
<!-- src: .spur/config.yaml:150 · confidence: HIGH -->

### Removed

- chore(workflows): retire the daily launchers and the ITC/publish3 workflows (86ec3def)
<!-- src: plugins/kk/schedules/kk-daily-ai-voice3.cron.tmpl:17 · confidence: HIGH -->

### Other

- docs(surface): point the schedules, templates and design docs at the kk news verbs (b47ace5a)
<!-- src: plugins/kk/schedules/kk-daily-publish3-cn-peak.cron.tmpl:24 · confidence: HIGH -->
- fix(publish): record flag-wins precedence for `--live-channels` (7fcb0c13)
  <!-- borderline: no current-behaviour claim — 068ccb68 reversed this the same day -->
- test(publish): cover a failing store mark-published at settlement (b9d9e6d6)
<!-- src: apps/cli/tests/publish-matrix-0333.test.ts:358 · confidence: HIGH -->
- docs(code): drop references to the retired launcher and DAG filenames (e3f768ba)
- docs(corpus): refresh the 0369 evidence and file the 0372 retirement (9df2cd24)
- docs(task): record the 0372 retirement evidence (R2-R6 landed, R1 outstanding) (1f2360fe)
- docs(corpus): refresh the E9 evidence to the shipped offline check (54339f44)
- docs(task): record how 0372 landed on main (c9a1d6a8)

## [0.1.18] - 2026-11-14

### Added

- feat(daily): schedule the cn-peak window every afternoon (6be59a91)
<!-- src: .spur/config.yaml:186 · confidence: HIGH -->
- feat(content): retain article and news commands pending verification (365011c8)
<!-- src: apps/cli/src/commands/content.ts:465 · confidence: HIGH -->
- feat(cli): 0365 in-binary launch supervisor and the plain generate/publish verbs (16ee9fcc)
<!-- src: apps/cli/src/launch.ts:460 · confidence: HIGH -->
- feat(content): unify publish steps and verify tasks 0362-0364 (caf06957)
<!-- src: apps/cli/src/commands/content-publish.ts:484 · confidence: HIGH -->
- feat(publish): route wechatmp login and open through the shared bot session path (473263d6)
<!-- src: packages/publish-harness/src/browser.ts:1348 · confidence: HIGH -->
- feat(publish): 0366 one kk-publish workflow for both content nouns (baa53705)
<!-- src: plugins/kk/workflows/kk-publish.yaml:2 · confidence: HIGH -->
- feat(generate): 0367 news generate step verbs and the kk-news-generate workflow (2e0ccde7)
<!-- src: plugins/kk/workflows/kk-news-generate.yaml:2 · confidence: HIGH -->
- feat(generate): 0368 article step verbs and the kk-article-generate FSM (c027bcd6)
<!-- src: apps/cli/src/commands/content-generate-article.ts:585 · confidence: HIGH -->
- feat(launch): one executor var, a traffic probe first, and a single-flight daily lock (d9dd08db)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:90 · confidence: HIGH -->

### Fixed

- fix(publish): keep every planned row reachable in a window (e68c93ac)
<!-- src: apps/cli/src/publish-matrix.ts:1457 · confidence: HIGH -->
- fix(publish): mark pre-send refusals as effect none (8f3f7225)
<!-- src: plugins/publishings/wechatmp-pub/src/index.ts:75 · confidence: HIGH -->
- fix(weibo-pub): drive the v5 article rail through 下一步 (a162854d)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:99 · confidence: HIGH -->
- fix(daily): turn off xhs publishing after risk control (d1d1ca0e)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:37 · confidence: HIGH -->
- fix(xhs-pub): capture outcomes outside the page (1095d009)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:353 · confidence: HIGH -->
- fix(test): resolve global spur schemas in gates (28b1df6e)
<!-- src: scripts/with-spur-env.ts:51 · confidence: HIGH -->
- fix(publish): skip the wall-clock window wait in the AC3 parity rehearsal (cff35112)
<!-- src: apps/cli/src/publish-matrix.ts:1793 · confidence: HIGH -->
- fix(content): close the 0365 and 0366 residual findings (cf78fde8)
<!-- src: apps/cli/src/commands/content-launch.ts:386 · confidence: HIGH -->
- fix(tooling): resolve Spur by package name so a checkout on PATH works (1be670e5)
<!-- src: scripts/spur-env.ts:38 · confidence: HIGH -->

### Changed

- refactor(publish): extract the neutral publish core from the itc modules (687dc5b8)
<!-- src: apps/cli/src/publish-core.ts:347 · confidence: HIGH -->

### Other

- chore(tasks): retire the 0365 and 0366 residual tasks (872d8f8c)
- chore: merge cdbda2d6 into sp/runall-g61-9beb (701d0d93)
- chore(project): add history anatomy (cdbda2d6)
- chore(0370): merge xhs-pub safety fixes (3cc82d19)
- chore(spur): record task 0370 verification (dd84e4a1)
- chore(spur): repair stale task evidence ownership (cc5e1a5e)
- chore(spur): disable the project scheduler (6a1713ea)
<!-- src: .spur/config.yaml:62 · confidence: HIGH -->
- chore(0371): promote the task to todo for its pipeline run (fd9f6a00)
- test(news): drop the useless String.raw in the spur stub (2846845e)
<!-- src: apps/cli/tests/kk-news-generate.e2e.test.ts:265 · confidence: HIGH -->
- test(generate): spell the workflow var literals as escaped templates (a7aaccca)
<!-- src: apps/cli/tests/kk-article-generate-fsm.test.ts:102 · confidence: HIGH -->
- docs(features): G61 status after the content-pipeline batch (cba03879)
- docs(tasks): 0369 blocked on the operator-gated cut-over (b5604c1d)
- docs(tasks): retain batch evidence under its wrap run (312356fa)
- docs(tasks): link durable batch wrap evidence (3527185b)
- docs(content): wrap completed tasks 0362-0364 (7e64934f)
- docs(corpus): refresh G61 after the rebase (9617426c)
- docs(corpus): record the 0360-0361 batch learnings and pitfalls (512c1edb)
- docs(corpus): record G61 as active and retire three dead run-scoped citations (f9d9b39f)
- docs(publish): freeze the G61 surface and file tasks 0363-0371 (233070e1)
- docs(publish): plan the shared publish core and article/news verbs (901a4fe1)

## [0.1.17] - 2026-11-12

### Added

- feat(juejin-pub): attach the cover image in the publish popup (bc72c747)
<!-- src: plugins/publishings/juejin-pub/src/index.ts:183 · confidence: HIGH -->
- feat(zenn-pub): deploy articles through the GitHub contents API (00f779b6)
<!-- src: plugins/publishings/zenn-pub/src/index.ts:331 · confidence: HIGH -->
- feat(cli): publish a finished article without re-authoring (f1622992)
<!-- src: scripts/publish-article.ts:8 · confidence: HIGH -->
- feat(infoq-pub): upload metadata.coverImage into the draft (50a1a074)
<!-- src: plugins/publishings/infoq-pub/src/index.ts:221 · confidence: HIGH -->
- feat(publish): let the daily preset own live consent (ADR-022 amendment) (e87015bf)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:11 · confidence: HIGH -->

### Fixed

- fix(itc): skip a cover-requiring publish target instead of aborting the whole plan, expand a leading `$HOME` in `works_dir`, and ship the `itc-main` preset (ede7d925)
<!-- src: apps/cli/src/itc-plan.ts:489 · confidence: HIGH -->
- fix(itc): keep the publish tail alive when a channel probe refuses — `itc-check-targets` records probes as data and exits 0, and `itc-send-targets` re-derives each payload from the plan's variant files (91fd13ca)
<!-- src: apps/cli/src/itc-publish.ts:387 · confidence: HIGH -->
- fix(bot): repair a broken browser profile instead of refusing to launch (51dd05a6)
<!-- src: packages/publish-harness/src/browser.ts:192 · confidence: HIGH -->
- fix(wechatmp-pub): drive the v2 editor's paste, dialogs and cover picker (30202fcd)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:732 · confidence: HIGH -->
- fix(cover): inline the background so sips renders it (166baa79)
<!-- src: plugins/kk/scripts/cover-compositor.ts:140 · confidence: HIGH -->
- fix(wechatmp-pub): route a cover-carrying article to the CGI draft route, which carries `coverImage` (e891ab81)
<!-- src: plugins/publishings/wechatmp-pub/src/cgi-draft.ts:81 · confidence: HIGH -->
- fix(surfdash-pub): record a pre-dispatch refusal as `effect: none` instead of `unknown` (2f8b7971)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:236 · confidence: HIGH -->
- fix(juejin-pub): probe the cover path through the FileSystem seam (1ab86921)
<!-- src: plugins/publishings/juejin-pub/src/index.ts:192 · confidence: HIGH -->
- fix(validate): let the daily-news posture check read an injected `KK_SPUR_CONFIG` (209bc1f7)
<!-- src: scripts/daily-ai-news.ts:858 · confidence: HIGH -->
- fix(infoq-pub): probe the cover path through the FileSystem seam (2fa21e2e)
<!-- src: plugins/publishings/infoq-pub/src/index.ts:227 · confidence: HIGH -->

### Other

- chore: merge pull request #10 from fix/itc-publish-plan-bugs (2043ee81)
- docs(publish): record the itc probe, profile-repair and zenn decisions (acc88021)
- chore(spur): disable the project scheduler (673b8454)
- docs(report): add the daily history-forensics reports (36dca9e5)
- chore: merge origin/main into main (499bc6bb)
- docs(publish): follow the ADR renumbering after the merge (2672c5d4)
- docs(dogfood): record the 2026-11-11 daily-news runs (923652aa)
- test(wechatmp-pub): pin the editor insertion primitives (bb3dee5b)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:732 · confidence: HIGH -->
- docs(dogfood): record the 2026-11-12 daily-news publish run (f4cbb45c)
- chore(project): turn on sheduler job (1341bc06)
<!-- src: .spur/config.yaml:62 · confidence: HIGH -->
- chore: merge 50a1a074 into main (d5706af7)
- test(voice3): launch the publish3 rehearsal with live_confirm (d9585343)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:602 · confidence: HIGH -->

## [0.1.16] - 2026-11-11

### Added

- feat(daily): add daily-triage collector for failed run post-mortems (525cc9a)
<!-- src: plugins/kk/scripts/daily-triage.ts:23 -->
- feat(daily): split safety infra-fail from content block (0347 F4) (cd7a1c0)
<!-- src: plugins/kk/scripts/daily-stages.ts:3656 -->
- feat(daily): preflight executors and tree before spending the window (0347 F1) (c9cb0a0)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:154 -->
- feat(daily): adjust publish preset channels and unify social notice with cards (2194994)
<!-- src: plugins/kk/publish-presets/daily-ai-voice.json:2 -->
- feat(cover): quasi-news podcast cover presets and lead-story Hook headline extraction (0347) (441f3d2)
<!-- src: plugins/generations/image-gen/presets/formats/daily-news-podcast-cover.yaml:2 -->
- feat(cover): deterministic Chinese typography and podcast logo compositing (0348) (6ab49e1)
<!-- src: plugins/kk/scripts/cover-compositor.ts:70 -->
- feat(cover): integrate quasi-news presets and standalone mock cover runner (0349) (b18b4aa)
<!-- src: plugins/kk/scripts/cover-compositor.ts:129 -->
- feat(kk-wiki): add the kk wiki noun with raw ingest (0a96298)
<!-- src: apps/cli/src/commands/wiki.ts:50 -->
- feat(kk-wiki): index the vault and lint wikilinks (66e64a4)
<!-- src: apps/cli/src/wiki/lint.ts:25 -->
- feat(kk-wiki): place authored summaries and synthesized pages (9712849)
<!-- src: apps/cli/src/wiki/write-verbs.ts:20 -->
- feat(kk-wiki): merge, compile and gc the vault (91c0ce6)
<!-- src: apps/cli/src/wiki/maintenance.ts:15 -->
- feat(xhs-pub): adopt vendor-proven outcome verification for xhs publishes (0350) (12dcead)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:870 -->
- feat(kk-wiki): publish, sync and retrieval verbs (81edb8a)
<!-- src: apps/cli/src/wiki/retrieval.ts:15 -->
- feat(daily-news): make the two scheduled jobs one-line script delegates (f7a964e)
<!-- src: scripts/daily-ai-news.ts:20 -->
- feat(daily-news): add the operator go-live command for after-generate live sends (f87589e)
<!-- src: scripts/daily-ai-news.ts:45 -->
- feat(shipinhao): extend shipinhao-pub to four post kinds (shortVideo/audio/image/music), audio first (7e227b9)
<!-- src: plugins/publishings/shipinhao-pub/plugin.json:12 -->
- feat(daily-news): show a per-part generation breakdown in validate (694135e)
<!-- src: scripts/daily-ai-news.ts:51 -->

### Fixed

- fix(surfdash-pub): upsert daily-topics and fail-closed gate before push to main (193b1b8)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:488 -->
- fix(content-gen): retry STORM JSON stages and unwrap Grok mode-json envelopes (9ddd7e9)
<!-- src: plugins/generations/content-gen/src/storm.ts:172 -->
- fix(xhs-pub): assign error names in constructors for coverage-attributable functions (820c0ad)
<!-- src: plugins/publishings/xhs-pub/src/errors.ts:18 -->
- fix(xhs-pub): close outcome-verification gaps from the verifyall fix pass (0350) (c5536e0)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:955 -->
- fix(xhs-pub): route console overlays with coordinate clicks and verify drafts by wire completions (8aa2bc2)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:55 -->
- fix(wechatmp-pub): keep the dialog sweeps best-effort when the page dies (d56f392)
<!-- src: plugins/publishings/wechatmp-pub/src/enrich.ts:30 -->
- fix: give the script floor gate its own char rate (scriptFloorCharRate) (6cbbefd)
<!-- src: plugins/kk/scripts/daily-stages.ts:1052 -->
- fix: print full porcelain lines in the preflight dirty-path refusal (9df8c6f)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:94 -->
- fix(shipinhao-pub): live-validated unified-create surface — 100-char description clip + draft-save confirm rail (94f8171)
<!-- src: packages/kk-core/src/content-limits.ts:174 -->

### Changed

- refactor(surfdash-pub): move topic-claims IO onto the FileSystem seam (d01ffe4)
<!-- src: plugins/publishings/surfdash-pub/src/topic-claims.ts:20 -->

### Other

- docs(feature): update existing feature files (19e5190)
- chore(daily): repoint daily executors to pi-deepseek and agy-gemini (a5a3656)
<!-- src: .spur/config.yaml:152 -->
- docs(daily): plan quasi-news podcast cover (ADR-046, L2, 0347-0349) (27e07b1)
- test(daily): align safety reviewer and scheduled run tests with 0347 F4 (18fc785)
<!-- src: apps/cli/tests/voice2-dag.test.ts:849 -->
- test(daily): align migration rehearsal with 2194994 preset targets (350fe94)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:19 -->
- style: biome-format plan-freeze test (4c38d17)
<!-- src: plugins/kk/tests/daily-plan-freeze.test.ts:1 -->
- test(daily): align migration rehearsal with 2194994 preset targets (444ae8e)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:19 -->
- test(cli): pin F7 done-with-incident semantics in the C09 migration fixture (edf20f4)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:834 -->
- chore: merge main into sp/runall-0347-0348-0349-57fe (25b0b2f)
- docs(changelog): cite the surfdash-pub daily-topics fail-closed fix (cf97858)
- docs: plan the kk wiki vault CLI as feature I1 (1565b4b)
- docs(tasks): renumber I1 tasks to 0350-0354 (da736fe)
- docs(cover): sync docs/04 cover row and docs/05 L2 row for 0347-0349 wrap (3bf3455)
- chore: commit in-flight main-checkout work from spur-dev-runall-1322-1325 session (59da3f5)
- chore: merge 3bf3455 into main (c40688f)
- docs: L2 design index row planned->done (tasks 0347-0349 shipped) (7ec89ef)
- chore: keep one-off xhs draft repair scripts from 11-09 incident (d03a8f8)
- docs: record xhs preview egress pitfall and 0350 vendor-pattern task (6da9ee8)
- docs(cover): refresh 0347/0348 verify evidence with line-range citations (2f30ef5)
- test(daily): align expected agent vars with planner role (cbbc961)
<!-- src: scripts/tests/daily-ai-news.test.ts:243 -->
- chore(task): promote 0350 backlog to todo for dev-run (967ffc9)
- chore(kk-wiki): reword the page-shapes marker list (c329b5a)
- docs(cover): refresh 0349 verify evidence with refreshed gate rows (8571b3c)
- docs(task-0350): record review outcome in the task Review section (db9b10c)
- chore(wiki): close feature I1 with its verification receipt (47bcfb5)
- docs(task-0350): add P4 findings table to Review section (satisfies L3 done gate) (ec7d7d8)
- docs(task-0350): record Testing section and close task as done (e6e0b3c)
- chore: merge e6e0b3c into main (471c9f8)
- docs(tasks): tighten the I1 verification evidence (bd59d7d)
- docs(context): record dev-run 0350 verdict-gate pitfalls (d92fcb7)
- chore: merge bd59d7d into main (dcb8962)
- Merge pull request #8 from gobing-ai/fix/surfdash-pub-topic-claims (c485406)
- chore: merge c485406 into main (2c4fd44)
- test(wiki): replace non-null assertions with a requireSlug helper (5b3b1b1)
<!-- src: packages/kk-wiki/tests/summarize.test.ts:2 -->
- chore(xhs-pub): track the tmp-xhs-repair diagnostic probes (fbe0c14)
- docs(report): add the 2026-11-11 history-anatomy daily report (9746098)
- chore(xhs-pub): drop the 20261110 diagnosis probes (75be449)
- docs(content-safety): verify WeChat AI-identification rules (CAC 标识办法 + 2025-08-31 platform notice) (c307522)
- docs(context): log shipinhao audio known-gap and hidden-dialog pitfall (274418b)
- docs(context): hand off shipinhao tmp-recon disposal location (dd5decc)
- test(cover): mute compositor log noise and cover sips error branches (cfabefb)
<!-- src: plugins/kk/tests/cover-compositor.test.ts:45 -->
- Merge pull request #9 from gobing-ai/fix/storm-json-mode-retry (130785b)

## [0.1.15] - 2026-11-09

### Added

- feat(bot): add plan verb for declarative collection runs (d356308)
<!-- src: apps/cli/src/commands/bot.ts:398 -->
- feat(daily): centralize news editorial logic, master renders, and news-balance judge (0345) (1b1fe7c)
<!-- src: plugins/kk/scripts/daily-stages.ts:4123 -->
- feat(bot): add rendered collection runner for ingestion sessions (de45df7)
<!-- src: packages/publish-harness/src/bot-collection.ts:622 -->
- feat(daily): centralize editorial policy and quicken validation (0fd30f9)
<!-- src: plugins/kk/skills/news-editorial/SKILL.md:56 -->
- feat(podcast-pub): add inert podcast:transcript support gated on measured offsets (da47b25)
<!-- src: plugins/publishings/podcast-pub/src/transcript.ts:48 -->

### Fixed

- fix(bot): normalize plan response captures before running (bb6c894)
<!-- src: packages/publish-harness/src/bot-collection.ts:639 -->
- fix(wechatmp-pub): rescue library cover when the audio upload fails late (17b4818)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:2745 -->
- fix(daily): re-derive stale article pairs and teach article-write the heading contract (53b4445)
<!-- src: plugins/kk/scripts/daily-stages.ts:515 -->
- fix(bot): harden collection runner verification (0346) (a09fb71)
<!-- src: apps/cli/tests/e2e-bot-collection.ts:165 -->
- fix(daily): repair voice3 production operations (8b6e9b5)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:41 -->

### Changed

- refactor(daily): name the fixed editorial article opening line (004aab2)
<!-- src: plugins/kk/scripts/daily-stages.ts:4293 -->
- refactor(bot): extract plan-file decoding into bot-plan module (5ddfc3d)
<!-- src: apps/cli/src/bot-plan.ts:12 -->

### Other

- chore(wechatmp-pub): capture dialog inventory on the audio cover-chooser close stall (d532f2c)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:970 -->
- test: exclude decision-hub fixture from coverage, adjust compose e2e (93be009)
<!-- src: bunfig.toml:16 -->
- test(dailynews-gen): verify curate-excluded ids via DAILYNEWS_CURATE_EXCLUDED (98b18a7)
<!-- src: plugins/generations/dailynews-gen/tests/script-plan.test.ts:496 -->
- test(podcast-pub): replace direct fetch assignment with spyOn to pass http rules (dd3d33e)
<!-- src: plugins/publishings/podcast-pub/tests/transcript.test.ts:86 -->
- docs: refresh web-automation and publish skill guidance (204f47f)
- docs: record task 0345 pipeline verify verdicts (cc9e45e)
- docs(learnings): record wechatmp SIGTRAP pitfall and 11-09 report (bbfbb2f)
- docs(learnings): add task 0345 voice3 editorial centralization learnings (1eeeeee)
- docs(context): record 0346 collection substrate learnings and traps (c7d08ca)
- docs(features): refresh G3 roster after 0346 completion (83afc32)
- docs(tasks): add 0346 bot collection substrate task (2288b66)
- docs(tasks): fold never-shipped plan items 1-2 into item 3 after verify (8efbeee)
- docs(tasks): trim task 0345 to 15 shipped/remaining plan steps and 10 R-items to pass the fixed precheck-size gate (operator override accepted 2026-11-09; R5 superseded row and shipped steps 1-2 removed, evidence under Testing) (d199e85)
- docs(tasks): update task files after refinement (28da920)
- chore(run): task 0345 precheck-size found (11 R / 17 Plan items vs max 10/16) — operator override accepted 2026-11-09, counts trims to follow (f500dd7)
- chore(run): start task 0345 run in worktree dev-run-0345-2639 on sp/run-0345-2639 (base 28da920) (8ccf2b6)

## [0.1.14] - 2026-11-07

### Fixed

- fix(weibo-pub): v5 article cover attach — lazy image library wait + crop-step poll + settings-panel preview probe (ed98304)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:813 -->

### Other

- chore(daily): format spawnSync options block in inspectGenerationOnly (8e0cd6c)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:328 -->
- test(weibo): add then remove the publish DOM probe within the release (fcfabca, 799609c)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:841 -->

## [0.1.13] - 2026-11-06

### Added

- feat(scheduler): add kk-daily-publish3 overseas window with voice3 second trigger (8dc78ba)
<!-- src: .spur/config.yaml:181 -->
- feat(publish): update daily-ai-voice preset channels and cn-peak schedule (9caa84b)
<!-- src: plugins/kk/schedules/kk-daily-publish3-cn-peak.cron.tmpl:30 -->

### Fixed

- fix(test): keep laDate TZ across the Linux date fallback (32326bc)
<!-- src: apps/cli/tests/voice3-migration-0334.test.ts:139 -->
- fix(workflows): hoist action onError out of options and guard placement (7b943de)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:227 -->
- fix(surfdash-pub): replace console.log with echoError for rule compliance (4f30453)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:1171 -->
- fix(scheduler): unblock history-daily-report budget cap and pin reviewer executor (487f643)
<!-- src: .spur/config.yaml:96 -->
- fix(weibo-pub): support v5 article editor cover library and draft save (13e6a7c)
<!-- src: plugins/publishings/weibo-pub/src/index.ts:798 -->
- fix(cli): inherit KK_BROWSER_CHANNEL and bound wait-until midnight wrap (5b7fc04)
<!-- src: apps/cli/src/invoke.ts:103 -->
- fix(xhs-pub): resolve 发播客 cover modal selector and dismiss mask (aca4588)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:411 -->
- fix(surfdash-pub): scope runSiteGate digest errors to owned date posts (7e5f6a5)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:488 -->
- fix(xhs-pub): route the 发播客 chooser path through the page seam (e02bd16)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:528 -->
- fix(xhs-pub): measure and walk the 发播客 post-attach modal path (0236 R3) (708a49e)
<!-- src: plugins/publishings/xhs-pub/src/flow.ts:60 -->
- fix(wechatmp-pub): podcast library reuse + createType-7 editor DOM (0b149f3)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:74 -->
- fix(daily): voice3 launch scaffold + surfdash cover ride-along and payload dateStamp (f839058)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:38 -->
- fix(safety): add surfdash and xhs platform references (2f662b4)
<!-- src: plugins/kk/skills/content-safety/references/platforms/surfdash.md:27 -->

### Other

- test(wechatmp-pub): add helper branch tests and clean up dead closures for >=90% function coverage (19a45b5)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:132 -->
- test(cli): align voice3 migration assertions with updated active targets (edbac76)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:772 -->
- chore(schedule): cut daily job over to voice3 + 72h window (d8d4197)
<!-- src: .spur/config.yaml:164 -->
- docs(context): record dogfood publish recovery learnings and pitfalls (71afe9f)
<!-- src: .spur/context/pitfalls.md:324 -->
- docs(tasks): record post-fix verification evidence and sync K1 to done (89288dd)

## [0.1.12] - 2026-11-05

### Added

- feat(voice3): add a linkedin.post dummy entry to the migration preset (ee77565)
<!-- src: plugins/kk/publish-presets/daily-ai-voice-migration.json:119 -->
- feat(kk): schedule render grok-bot platform for cloud routines (task 0343) (4e99b8b)
<!-- src: apps/cli/src/commands/schedule.ts:172 -->
- feat(kk): annotate kk plugin entities with runtime requires (task 0342) (2054d7e)
<!-- src: plugins/kk/skills/topic/SKILL.md:10 -->
- feat(itc): test the outline loop, plan_only stop and the draft send gate; mirror them in the publish tail (83bd342)
<!-- src: plugins/kk/workflows/kk-itc-publish-tail.yaml:44 -->
- feat(itc): widen the topic-choice criteria to general IT slots and cover the new DAG vars in tests (253b567)
<!-- src: plugins/kk/decisions/kk-itc.yaml:16 -->
- feat(itc-author): bounded outline review loop and a bullets-only outline var (a33ec57)
<!-- src: plugins/kk/workflows/kk-itc-author.yaml:134 -->
- feat(itc): add the canonical kk itc candidates verb for the collected-topic sweep (37bb4b4)
<!-- src: apps/cli/src/commands/itc.ts:52 -->
- feat(itc): widen topic candidates to five slots a-e and add the it-topics extraction profile (8f7fa88)
<!-- src: plugins/kk/decisions/extract/it-topics.yaml:12 -->
- feat(voice3): prove voice3 replacement with offline multi-window migration rehearsal (0335) (ef0acf5)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:428 -->
- feat(image-gen): add preset sample gallery and README index (6e43795)
<!-- src: plugins/generations/image-gen/README.md:43 -->
- feat(voice3): prepare migration schedules, safe preset and live-window launcher (0334) (99537e8)
<!-- src: plugins/kk/scripts/voice3-publish-window.ts:3 -->
- feat(publish3): receipt-aware outcomes, one bounded retry, and store settlement (a51aad5)
<!-- src: apps/cli/src/publish-matrix.ts:97 -->
- feat(publishings): add linkedin-pub plugin, probe, preset row and social:linkedin variant (dev-run 0328 batch writes) (3ab4e60)
<!-- src: plugins/publishings/linkedin-pub/src/index.ts:520 -->
- feat(store): add ai-news supply diagnostic (556feb9)
<!-- src: scripts/ai-news-supply-report.ts:4 -->

### Fixed

- fix(tests): declare pool-gate in the script-ordering fixture DAG (e2934f8)
<!-- src: apps/cli/tests/daily-script-ordering-e2e.test.ts:36 -->
- fix(tests): pin voice3 live podcast row to the offline transport (62f131f)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:428 -->
- fix(voice3): pin migration rehearsal to fake transport to keep the live podcast row offline (e07e799)
<!-- src: apps/cli/tests/voice3-migration.e2e.test.ts:428 -->
- fix(tasks): mark run-scoped evidence pointers LOST with the runall worktree (2c966d2)
- fix(wechatmp-pub): treat a hydrating body prefix as incomplete in stale recovery (da3770c)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:1595 -->
- fix(daily): translate via work-dir outputs installed by surfdash-refine (28075db)
<!-- src: plugins/kk/scripts/daily-stages.ts:4235 -->
- fix(wechatmp-pub): wait out the mass-send dialog mount before reporting missing (f137bcd)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:1959 -->
- fix(surfdash-pub): keep a sibling's own canonical in normalizeLocaleFrontmatter (d790ede)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:740 -->
- fix(daily): treat YAML block indicators as syntax in readKeyPointItems (5c4a165)
<!-- src: plugins/kk/scripts/daily-stages.ts:2076 -->
- fix(itc): resolve shipped profiles and the child author workflow from the package root (5609ffe)
<!-- src: apps/cli/src/package-root.ts:8 -->
- fix: stop counting category-3 PII notes as blocks in daily safety gate (d82cb3b)
<!-- src: plugins/kk/scripts/daily-stages.ts:3210 -->
- fix(image-gen): drop wrapper fallback when its variable is empty (4e7f895)
<!-- src: plugins/generations/image-gen/src/presets.ts:207 -->
- fix(store): harden ai-news supply verification (53a3901)
<!-- src: scripts/ai-news-supply-report.ts:386 -->
- fix(publish): bind matrix receipts, links and RSS proof to the current bundle revision (0332) (e28eaf5)
<!-- src: apps/cli/src/publish-matrix.ts:1200 -->
- fix(publish): carry reviewed variant safety and platform exclusions through publish (0331) (fb7968d)
<!-- src: apps/cli/src/publish-matrix.ts:423 -->
- fix(publish): enforce operation-specific draft and live boundaries (0330) (580bc3c)
<!-- src: apps/cli/src/publish-matrix.ts:502 -->
- fix(daily): order script authoring after the article and fix voice fallback (ebc1c48)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:512 -->
- fix(image-gen): retry explicit transient minimax failures on the same provider (e6042c4)
<!-- src: plugins/generations/image-gen/src/providers/minimax.ts:206 -->
- fix(voice3): repair generation closure, pool routing and complete episode bundles (0329) (0e3a6f5)
<!-- src: plugins/kk/scripts/daily-stages.ts:728 -->

### Other

- chore: merge 454e924 into main (30226e3)
- merge pull request #5 from gobing-ai/pi/itc-ux — the itc candidates verb, package-root resolution and author/publish-tail workflow gates (454e924)
- docs(tasks): re-anchor verification evidence for 0341-0343 and stale line citations (7fb71e7)
- docs(G15): record feature verification pass and active->done sync (ce407aa)
- test(voice3): dump violating rehearsal rows on expectDone failure behind REHEARSAL_DEBUG_CWD (8070614)
- chore: merge sp/runall-f81-7837 into main (F81 tasks 0342-0343) (d92c320)
- docs(tasks): retarget 0330/0332 evidence citations at the durable verdict plane (aa300dd)
- chore: merge 3b331a5 into main (4009dc9)
- chore(deps): align bun.lock with the 0.1.11 package version released in 6badc5eb (e5d94f9)
<!-- src: bun.lock:28 -->
- chore(itc): satisfy the structure and lint gates for the new itc files (2c17480)
- chore(itc): clear the biome warnings the new files introduced (02f4252)
- docs(wrap): close out G15 runall batch 0329-0335 and record harness learnings (3b331a5)
- chore: retry daily run on claude instead of codex-sol (13812ff)
<!-- src: .spur/config.yaml:148 -->
- docs(tasks): bind tasks 0341-0343 AC scenarios to F81 R1-R3 for DD-09 coverage (b8c9413)
- docs: file F81 feature and tasks 0341-0343 for grok-bot cloud routines (ee14cc6)
- docs: synchronize shipped project records (00df253)
- docs: file K1 feature and task 0340 for image-gen sample gallery (69f9a59)
- test(image-gen): run compose e2e in-suite on bun 1.4.3 (6fcb310)
<!-- src: bunfig.toml:14 -->
- docs(tasks): drop residual follow-ups 0340/0341 (bdfb0c5)
- test(publishings): add linkedin cap backstop and check registry guard (5fb340d)
<!-- src: apps/cli/tests/kk-workflow-stages.test.ts:2320 -->
- docs(tasks): close 0328 done with verdict evidence; file residual follow-ups 0340/0341 (dev-run 0328 close writes) (803b0c0)
- docs(tasks): author review findings and traceability for 0328 (dev-run 0328 review writes) (74a168d)
- test(publishings): register linkedin-pub in shipped-inventory expectations (dev-run 0328 remediate writes) (a41335b)
<!-- src: packages/kk-core/tests/registry.test.ts:269 -->
- docs: synchronize shipped project records (294be71)
- docs: refine completed wechat settings repair (3111f95)
- docs: sync kk-collect feature status (9313128)
- docs: record ai-news diagnostic verification (658b7d9)
- docs: record the 2026-11-03 publication outcome (7bd248d)
- docs: record the 2026-11-03 daily recovery and publishing plan (9404c2d)
- docs(tasks): refine 0337 and cancel 0336 as superseded by 0338 (5cbae22)

## [Unreleased]

### Added

- feat(surfdash-pub): run `sd seo listen-link --backfill --write` before site gate and commit in publish (when auto-push is on) and patch flows, including backfilled posts in the scoped commit pathspec (best-effort, skippable via `SURFDASH_LISTEN_BACKFILL=off`)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:392 -->

### Fixed

- fix(surfdash-pub): run the surfdash site gate (`bun run sd check digest`, then `bun run check:content`, in the surfdash checkout) before every commit and push to main, on both the publish and the patch path. On failure, refuse to push and report the command, its output and the failing post; `SURFDASH_DIGEST_CHECK=warn` echoes the failure and pushes anyway, and `off` skips it. The in-process digest-check copy stays only as a fast pre-check
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:391 -->

## [0.1.11] - 2026-11-02

### Added

- feat(kk): run the scheduled daily job under a supervised launcher (bfb733b)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:50 -->

### Fixed

- fix(daily): release no-content reservations only without a send (abb9838)
<!-- src: plugins/kk/scripts/daily-scheduled-run.ts:143 -->
- fix(podcast-pub): make create idempotent with a deterministic key (5d2d87a)
<!-- src: plugins/publishings/podcast-pub/src/index.ts:311 -->
- fix(surfdash-pub): parse folded yaml lists, journal send intent (f454b54)
<!-- src: plugins/publishings/surfdash-pub/src/digest-check.ts:82 -->
- fix(publish-matrix): keep dummy links off real rows, escape urls (2387b89)
<!-- src: apps/cli/src/publish-matrix.ts:114 -->
- fix(kk): guard daily safety retries with artifact contracts (9fba11e)
<!-- src: plugins/kk/scripts/safety-artifact-check.ts:7 -->
- fix(daily): fail closed on publish receipts and key planning caches (d70ed10)
<!-- src: plugins/kk/scripts/daily-stages.ts:1631 -->

### Other

- docs(tasks): record the 0338 activation approval and review evidence (411717b)
- docs: record the 0338 recovery evidence and sync derived docs (b14215a)
- docs(tasks): file voice3 corrective batch 0329-0335 from the audit (ca47ee9)
- docs(tasks): update task files after verification (11c6977)
- docs(tasks): update task files after verification (abbacde)

## [0.1.10] - 2026-10-24

### Added

- feat(kk-core): add a quote-aware sentence splitter that keeps closing quotes with their sentence and never splits dotted tokens such as Character.AI (056bc67)
<!-- src: packages/kk-core/src/sentences.ts:43 -->

### Fixed

- fix(daily): retry the safety review, judge and revise steps on the capable tier, sharing each prompt via a YAML anchor, because one failed executor otherwise left no artifact and the gate failed closed as `block` (e74b5d1)
<!-- src: plugins/kk/workflows/kk-daily-safety.yaml:105 -->
- fix(daily): gate the locale frontmatter summary before the CMS sync, failing loud on an empty description or a key_points count that diverges from the zh post, after a spliced summary published (e324aac)
<!-- src: plugins/kk/scripts/daily-stages.ts:1934 -->
- fix(kk): normalize retired series names and English/Japanese key_points labels during translate-sync via a new per-locale name table, so a leftover name or over-long label fails the sync instead of publishing (6b69527)
<!-- src: plugins/kk/scripts/daily-stages.ts:3134 -->
- fix(kk): pin the en/ja series names and their openers in the voice2 translate prompt, so the translator cannot invent a name (d4544f8)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:932 -->
- fix(surfdash-pub): use each locale's own series name in the podcast listen cross-links instead of hardcoding the zh name in every locale (6ab4f1d)
<!-- src: plugins/publishings/surfdash-pub/src/patch.ts:70 -->
- fix(surfdash-pub): require a cover on disk and add a digest frontmatter gate after refine and after the locale sync, dropping the first-body-paragraph description fallback (abe5e1c)
<!-- src: plugins/publishings/surfdash-pub/src/digest-check.ts:134 -->
- fix(ingest): guard the last30days skill-dir spawn, so a dangling skill symlink fails with the real problem instead of reading as a missing interpreter (75cac5b)
<!-- src: plugins/ingestions/last30days-ingest/src/index.ts:40 -->
- fix(ingest): probe the last30days skill dir through the ts-runtime filesystem seam (b5d8005)
<!-- src: plugins/ingestions/last30days-ingest/src/index.ts:42 -->

### Other

- docs(context): record the 2026-10-20 last30days outage post-mortem (82820c9)
<!-- src: .spur/context/learnings.md:551 -->
- docs(context): record the 2026-10-24 daily-run post-mortem (72588da)
<!-- src: .spur/context/pitfalls.md:290 -->

## [0.1.9] - 2026-10-23

### Added

- feat(store): add `kk store stats` for per-day, per-source channel yield so publish outcomes read from the store instead of ad-hoc queries (45394e5)
<!-- src: apps/cli/src/commands/store.ts:1311 -->
- feat(board): render the real channel yield and episode funnel in the Collect and Daily summaries, replacing the stand-in panels (b41d706)
<!-- src: apps/board/src/collect/panels.tsx:94 -->
- feat(podcast-pub): fill microfeed episodes with per-item SEO so each episode ships searchable show text (047945f)
<!-- src: plugins/publishings/podcast-pub/src/seo.ts:18 -->
- feat(cli): add the publish-matrix plan/check/send stages over the itc publish core (0321) (54570c4)
<!-- src: apps/cli/src/publish-matrix.ts:399 -->
- feat(cli): add a dummy publish mode that writes synthetic no-effect receipts, so the matrix runs end-to-end without touching live channels (0322) (7565eb4)
<!-- src: apps/cli/src/publish-matrix.ts:54 -->
- feat(cli): derive session-preflight probes from the publish preset (0325) (0912924)
<!-- src: apps/cli/src/publish-matrix.ts:515 -->
- feat(cli): classify publishes from receipts with a legacy 31-publish bridge, replacing tail-scraped detail (0326) (bf1c45a)
<!-- src: apps/cli/src/publish-matrix.ts:120 -->
- feat(publish): add kk-daily-publish3 windows, the daily-ai-voice preset, an overseas-RSS gate and schedules (0323) (263b746)
<!-- src: apps/cli/src/publish-matrix.ts:411 -->
- feat(publish): add the kk-daily-ai-voice3 generate workflow with a bundle-freeze stage (0324) (c28ef98)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice3.yaml:795 -->

### Fixed

- fix(daily): extend the extract window ladder to ×7, capped at 168h, so a supply-collapsed day fills from a week of store backlog instead of closing as no-content (246dc14)
<!-- src: plugins/kk/scripts/daily-stages.ts:295 -->
- fix(board): close the 0320 review residuals on the daily voice tab (b0cb11f)
<!-- src: apps/cli/src/board/daily-voice.ts:560 -->
- fix(publish): expand ~ in the preset config path, keep the ledger summary on an unplanned window, and enforce X's weighted social cap (a9a789f)
<!-- src: apps/cli/src/publish-matrix.ts:1127 -->
- fix(git): rewrite git's generated merge subject into a Conventional Commit so cog's commit-msg hook no longer rejects merge-based pulls (c25b0ec)
<!-- src: scripts/merge-commit-subject.ts:2 -->
- fix(podcast-pub): route SEO diagnostics and plan IO through the project seams (4a9c5f2)
<!-- src: plugins/publishings/podcast-pub/src/seo.ts:11 -->
- fix(kk): refuse a post path where translate-sync expects the marker file (626e670)
<!-- src: plugins/kk/scripts/daily-stages.ts:3063 -->
- fix(publish): fast-forward the surfdash checkout before writing a post (cd2c849)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:352 -->
- fix(tooling): keep the hook installer alive when proto refuses the untrusted config (d3f23bf)
<!-- src: scripts/install-hooks.ts:12 -->
- fix(surfdash-pub): stop inventing the canonical URL and assert the site refined the post (f4b29b4)
<!-- src: plugins/publishings/surfdash-pub/src/index.ts:126 -->
- fix(kk): narrow the daily topic boundary to PRC top leadership (87e3917)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:851 -->
- fix(kk): skip the surfdash patch when the publish has no postPath (ced5f05)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:1198 -->
- fix(kk): refuse an under-length daily episode before the TTS spend (8d981b5)
<!-- src: plugins/kk/scripts/daily-stages.ts:225 -->
- fix(cli): forward a plugin's stderr when it exits 0, so a zero-exit plugin's warnings still surface (82ec130)
<!-- src: apps/cli/src/fanin.ts:320 -->

### Changed

- refactor(daily): extract channel payload builders and add the generate-side variant stage (0327) (a1c0e1d)
<!-- src: plugins/kk/scripts/daily-stages.ts:1784 -->

### Other

- test: diagnose the smart-seo cancellation flake under suite load (a6fdf72)
<!-- src: plugins/kk/tests/smart-seo-workflow.test.ts:812 -->
- docs(tasks): refresh review evidence for publish and daily tasks (05c9594)
- chore: ignore /.omo agent-tool session state (8d42cd3)
- chore(wrap): dev-runall feature:G15 close-out — ADR, architecture, design sync and learnings (3df912a)
- chore(wrap): batch learnings for the G15 run (834db28)
- docs(tasks): mark 0319 check receipt LOST (discarded with agent worktree, ADR-131) (5d03bca)
- docs(tasks): mark 0318's run-scoped evidence LOST after the run-plane cleanup (5f1c012)
- docs(agents): name the CLI bundle in the installed-package sync (8a6d783)
- docs(task): plan the real Summary tabs for Collect and Daily AI Voice (0d89608)
- docs(tasks): Add new tasks (771b55d)
- docs(tasks): Add new tasks (a5605d3)
- chore: merge sp/runall-0319-0320-f9bf (board channel yield and episode funnel) (3172202)
<!-- src: apps/board/src -->
- chore: merge origin/main into main (161b0d5)
- chore: reconcile local main with origin/main (5b9c481)
- Merge pull request #1 from gobing-ai/cursor/podcast-pub-seo-f865 (8cadad4)
<!-- src: plugins/publishings/podcast-pub -->

## [0.1.8] - 2026-10-21

### Added

- feat(board): accept a well-formed http(s) Board origin through `isHttpOrigin` and keep the loopback rule only for a cross-origin reader, so a Board served on a LAN address (`spur serve --host 0.0.0.0`) is usable while a malformed origin still fails loud (a68ce3a)
<!-- src: apps/board/src/shared/api.ts:172 -->

### Fixed

- fix(store): widen the `ai-news` extract allowlist to the whole AI taxonomy (`ai-news, ai-industry, ai-technical, ai-research`), in lockstep with the workflow's `qc_categories`, so the extract profile no longer closes the day as no-content upstream of the widened QC gate (479a257)
<!-- src: plugins/kk/decisions/extract/ai-news.yaml:21 -->
- fix(decisions): record the Apple Foundation Models CLI licence precondition in the migration runbook — until `sudo fm license` is accepted every `fm-local` decision answers `no-backend` and `kk-item-category` falls back to `non-ai`, which starves the `ai-news` pool even though collection worked (c940606)
<!-- src: docs/migration.md:180 -->
- fix(daily): restore the pre-revision VoiceScript structure inside the safety budget when the remediation pass drops a spoken item, so the run converges in the gate instead of dying hours later at the TTS seam with `plan item count (6) does not match script item sections (5)` (1dc218e)
<!-- src: plugins/kk/scripts/daily-stages.ts:2209 -->
- fix(daily): count the episode's included items as plan items minus the article's `metadata.excludedIds`, via the shared `expectedItemSections` that `daily-generate` and `daily-safety-revise` both read, so a recorded exclusion no longer fails the run (8c21fee)
<!-- src: plugins/kk/scripts/daily-stages.ts:2184 -->
- fix(decisions): route the four labelling decisions back to `fm-local` after the operator accepted the FM1 licence, keeping them named explicitly so an unlicensed machine fails visibly instead of silently emptying the pool (2874ee6)
<!-- src: .spur/config.yaml:265 -->
- fix(wechatmp): raise the readiness poll's `PROFILE_OVERHEAD_MS` reserve from 8s to 25s so a cold `KK_BROWSER_CHANNEL=chrome` start fits inside the deadline and reports the real `refused` verdict instead of `malformed probe output` (f27b99b)
<!-- src: plugins/publishings/wechatmp-pub/src/profile-check.ts:35 -->
- fix(plugin): raise the `kk plugin check` default timeout to 60s so the parent deadline outlasts a browser probe's own 30s auth wait, which it previously raced into `probe exit 1 (malformed probe output)` (39a2f4a)
<!-- src: apps/cli/src/commands/plugin.ts:209 -->
- fix(wechatmp): add dialog-scoped audio and cover upload-input fallbacks for this build's bare `input[type=file]` and `image/bmp, image/png, …` accept list, which every accept-qualified candidate missed and left the draft without its player and covers (6868ac0)
<!-- src: plugins/publishings/wechatmp-pub/src/flow.ts:218 -->
- fix(wechatmp): read the 原创 committed probe from the visible `#js_original` row branch instead of an unscoped union that matched the open dialog's hidden template, so a fresh draft no longer reads as uncommitted and re-opens rows it already committed (45ba558)
<!-- src: plugins/publishings/wechatmp-pub/src/enrich.ts:95 -->
- fix(wechatmp): repair the 文章 settings rail to the measured 2026-10-21 editor — 原创 from `#js_original .setting-group__content-info` with its own `确定`, 创作来源 from `.allow_click_opr` with its own `确认`, and 原文链接 through its measured popover with an asynchronous-close wait and row readback — then replaying the production rail on a fresh editor with nothing saved or published (6126369)
<!-- src: plugins/publishings/wechatmp-pub/src/enrich.ts:55 -->

### Changed

- chore(daily): pause the XHS target in the voice2 workflow (`xhs_enabled: "false"`) until the evidence gap is explained — the plugin reported today's draft as saved while the console showed the operator none (953cc32)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:56 -->
- docs(agents): resolve the stage-body sync target from `command -v kk` instead of a hard-coded path, because this machine carries a live bun-global install and a stale `~/node_modules` copy that left two merged daily-run fixes inert (261b3b1)
<!-- src: AGENTS.md:215 -->
- docs(wechatmp): record the sixth measurement pass over the 2026-10-21 draft's warnings — the audio-input miss, the probe-6 settings shapes, and the rail repair that followed (f1543b2)
<!-- src: docs/design/wechatmp-ui-discovery.md:42 -->
- docs(wechatmp): refine 0318's R1–R5 to the measured selectors and the per-dialog confirm labels, so the requirement rows name what the build actually renders (5ff479d)
<!-- src: docs/tasks/0318_wechatmp-settings-rail-measure-and-repair-entries.md:48 -->

## [0.1.7] - 2026-10-20

### Fixed

- fix(daily): name the intro sting under `~/.config/kk/voices/` and expand `~/` / `$HOME/` in `dailyIntro`, because the quoted `"${vars.intro_music}"` argument reaches the stage unexpanded (fe24fed)
<!-- src: plugins/kk/scripts/daily-stages.ts:1324 -->

### Changed

- docs(migration): transport the whole `.works` tree instead of only the store, and record the diverge-then-merge procedure — halt the scheduler, then merge `collect_runs` → `items` → `labels` by explicit id (9cee53d)
<!-- src: docs/migration.md:260 -->
- docs(migration): back the works-tree completeness claim with a file-level diff — 0 source-only paths against 48 target-only ones (be58434)
<!-- src: docs/migration.md:574 -->
- docs(migration): verify the final-state claims and restate the rollback as a two-command sequence, with only the `launchctl enable` half exercised (3f1298b)
<!-- src: docs/migration.md:596 -->
- docs: retarget the intro sting to the config root in migration C7 and the segmented-episode note, dropping the retired `.works` symlink (93a4f54)
<!-- src: docs/migration.md:26 -->

## [0.1.6] - 2026-10-20

### Added

- feat(kk): add the measure-only `kk stage audio-quality` diagnostic — cepstrum echo peak, pause floor, offset decay curve and band balance, registered lazily in the runner (6381a52a)
<!-- src: plugins/kk/scripts/kk-workflow-stages.ts:1655 -->
- feat(rules): gate the closed `HIGH|MEDIUM|LOW` confidence vocabulary with a checker that reads every declared array, jq accept-edge and comparison chain (aab95930)
<!-- src: .spur/rules/surface/confidence-level-enum.yaml:42 -->
- feat: stamp `sub-category:ai-daily` on every daily article this generator emits (481e0960)
<!-- src: plugins/generations/daily-article-gen/src/index.ts:127 -->

### Fixed

- fix(kk): fail a daily run at minute 0 when the installed stage runner lacks a stage its workflow invokes (fb36a65e)
<!-- src: plugins/kk/scripts/daily-stages.ts:1999 -->
- fix(cli): keep the TypeSafe decision response readable under Bun by handing the SDK an already-buffered response (1ee84e1f)
<!-- src: apps/cli/src/decision-hub.ts:286 -->
- fix(rules): treat a confidence comparison chain split across lines as one site, so a dropped level is caught (da2f1438)
<!-- src: .spur/rules/surface/confidence-level-enum.sh:75 -->

### Changed

- chore(spur): retire the `feature-verification` wrapper references — add the `spur-check-feature` action target and drop the two assertions that required the deleted workflow (b5f9ae87)
<!-- src: package.json:35 -->
- docs(voxcpm): record the 40 ms echo lattice and keep voxcpm as primary under monitoring, with gemini as the measured-dry escape hatch (be94c265)
<!-- src: docs/00_ADR.md:1391 -->
- docs(voxcpm): cite the model-API claims in the plugin README and register that file in the citation rule (35dea34f)
<!-- src: plugins/generations/voxcpm-tts/README.md:112 -->
- docs(adr): cite the 2026-10-20 API and version claims — the SDK body drain, the spur 0.4.15→0.4.16 SDK jump, the `voxcpm` `_generate` signature (3223c622)
<!-- src: docs/00_ADR.md:1352 -->
- docs(voxcpm): name the monitored lattice in the generate tier's description (bf7cdc53)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:564 -->
- docs: verify every migration claim in the mac mini runbook and withdraw the low-power-mode inference (92dc2845)
<!-- src: docs/migration.md:63 -->
- docs: correct the migration runbook for the bundle transfer and the laya runtime, removing the retired `feature-verification.yaml` (84666668)
<!-- src: docs/migration.md:125 -->
- docs: add the mac mini migration runbook for the scheduled jobs (6ac935a3)
<!-- src: docs/migration.md:1 -->
- docs: record the mac mini migration evidence, findings and cutover (cef927ed)
- docs: record the first live scheduled tick on the mac mini (c6f7ba24)
- docs(dogfood): index the 2026-10-20 daily-voice findings (868daba2)

## [0.1.5] - 2026-10-19

### Added

- feat(store): label items through an in-process decision hub, resolving the catalog from the checkout then the install (c68c2008)
<!-- src: apps/cli/src/decision-hub.ts:182 -->
- feat(board): rebuild the Collect module as six tabs — Summary, Run Details, Items, Selections, Progress, Config — keeping `?tab=` aliases resolving (9f38a42d)
<!-- src: apps/board/src/collect/index.tsx:79 -->
- feat(store): page collect selections at 25 rows and enrich item label detail (5f5fd977)
<!-- src: packages/kk-store/src/dao/collect-view.ts:17 -->
- feat(store): `kk store label --replay` reports `{replayed, labeled, consults, consultMs, refused, run}` so a refused answer is no longer invisible (1a3ace1c)
<!-- src: apps/cli/src/commands/store.ts:1011 -->
- feat: widen the daily extract window ×2/×3 when the pool misses `episode_min_minutes`, capped at 72h (ca13561b)
<!-- src: plugins/kk/scripts/daily-stages.ts:289 -->

### Fixed

- fix(cli): accept `127.0.0.1` and `localhost` on one port as the same loopback reader origin and echo the request origin (b3d405cb)
<!-- src: apps/cli/src/board/reader.ts:92 -->
- fix(board): clear the run modal's cached store row when the target run changes (c386399f)
<!-- src: apps/board/src/collect/index.tsx:346 -->
- fix: measure card headlines unwrapped against the shared text-panel height so a long headline steps down instead of pushing points past the safe bottom (ec9ad0a2)
<!-- src: plugins/generations/image-gen/src/compose/card.ts:303 -->

### Changed

- chore(project): bump the `@gobing-ai/ts-*` catalog to ^0.5.32 (ac76c50f)
<!-- src: package.json:18 -->
- chore: stop listing the installed package's catalogs under `decisions.paths` — a registered layer outranks shared and shadowed newer bundled copies (584eb6d5)
<!-- src: .spur/config.yaml:254 -->
- chore(config): restore the `laya-local` maker for `kk-item-quality` (467f66ee)
<!-- src: .spur/config.yaml:262 -->
- chore(config): pin feature completion's `check-feature` action to `bun run spur-check` (aeee4f02)
<!-- src: .spur/config.yaml:208 -->
- test: close the 0317 Collect console coverage and TSDoc gaps (cc545772)
<!-- src: apps/board/tests/collect/panels.test.tsx -->
- test(board): accept the six-tab Collect console in the installed suite (cf812efc)
<!-- src: apps/board/tests/installed-board.test.ts:659 -->
- test(cli): gate the stage cancellation cases on the child's ready file (7e65b704)
<!-- src: apps/cli/tests/stage.test.ts:264 -->
- test(cli): split the workflow var reference in the voice2 dag assertion (f436b996)
- test: cover the extract ladder's 72h cap and record that `kk stage` runs the installed scripts copy (3a928421)
<!-- src: AGENTS.md:203 -->
- docs(tasks): re-anchor the 0317 evidence and register G33 (74c029f8)
- docs(context): record the 0317 decision-maker learnings and pitfalls (cf530537)
- docs(context): scope the confidence-field learning to the reply surface (52671204)
- docs(config): record the 2026-10-19 laya re-check in decisions.makers (d4cf0848)
- docs(tasks): add new tasks (e803c6d3)

## [0.1.4] - 2026-10-19

### Added

- feat(board): enable the workflow modules from a plain install (51afdef)
<!-- src: package.json:24 -->

### Fixed

- fix: surface the cause of a plugin bundle failure (450af77)
<!-- src: scripts/bundle-plugins.ts:61 -->

### Changed

- docs(tasks): mark the lost check receipts as historical evidence (4548a0b)
- chore(rules): drop the orphaned verdict-artifact fixtures (e9cc3ca)
<!-- src: .spur/rules/fixtures -->
- docs(memory): update memory (05a243f)

## [0.1.3] - 2026-10-18

### Added

- feat(store): cluster near-duplicate stories by URL identity (0316) (465d6cf9)
<!-- src: packages/kk-store/src/story.ts:161 -->
- feat(itc): record the judge's confidence level in the run report (d79c27b7)
<!-- src: apps/cli/src/itc-publish.ts:705 -->
- feat(kk-itc): publish-tail DAG as the failed-run re-entry seam (60cadb03)
<!-- src: plugins/kk/workflows/kk-itc-publish-tail.yaml -->
- feat(board): collect store views for the Collect module (G81 0307-0309) (3de9ac27)
<!-- src: packages/kk-store/src/dao/collect-view.ts -->
- feat(board): redesign the Collect module with Overview, Run detail and Items tabs (741a7c3b)
<!-- src: apps/board/src/collect/panels.tsx:63 -->
- feat(x-pub): add the article-zh profile (b447f390)
<!-- src: plugins/publishings/x-pub/plugin.json:50 -->
- feat(wechatmp-pub): fall back to metadata.coverImage for the article cover (c4a814d2)
<!-- src: plugins/publishings/wechatmp-pub/src/modes.ts:231 -->
- feat(board): serve read-only Collect store projections from the kk board reader (7179f9da)
<!-- src: apps/cli/src/board/collect-store.ts:158 -->
- feat(rules): gate confidence levels in run-plane review/verify answers (07ba7ec5)
<!-- src: docs/00_ADR.md:1480 · the rule family was retired by ADR-041 -->
- feat(kk): land A23 bot session facts and bot exec (76caf1e2)
<!-- src: packages/publish-harness/src/bot.ts -->
- feat(kk): add kk bot exec with a curl option subset (5f2e575f)
<!-- src: apps/cli/src/byte-output.ts:27 -->
- feat(kk): record bot session facts at login and show them in kk bot list (fd6ff8d6)
<!-- src: packages/publish-harness/src/bot.ts:36 -->

### Fixed

- fix(store): merge summary-class twins via a lone reference URL (0316) (193ff9a6)
<!-- src: packages/kk-store/src/dao/items.ts:184 -->
- fix(workflow-run): drop workflows_dir from the first-run config template (7a38e0f0)
<!-- src: plugins/kk/commands/workflow-run.md:70 -->
- fix(cli): default the works root to <cwd>/.works, never the config root (d283ce71)
<!-- src: apps/cli/src/itc-config.ts:372 -->
- fix(kk): bind the HITL review gates to a decision point (1236 R3) (77c30e9f)
<!-- src: plugins/kk/workflows/kk-itc-author.yaml:79 -->
- fix(itc): redact config-injected values a probe echoes in its refusal detail (c06461bc)
<!-- src: apps/cli/src/itc-publish.ts:361 -->
- fix(kk): stop the ai-news pool profile front-running the thin-day QC backfill (08881724)
<!-- src: plugins/kk/decisions/extract/ai-news.yaml:20 -->
- fix(board): drop a previous run's response when the selection changes (76c7cf72)
<!-- src: apps/board/src/collect/index.tsx:199 -->
- fix(kk-store): stop a read-only open from converting the journal mode (770e3c44)
<!-- src: packages/kk-store/src/db.ts:79 -->
- fix(itc): never resend an unknown-effect live target; close the 0314/0315 residuals (430b9a8c)
<!-- src: apps/cli/src/itc-publish.ts:432 -->
- fix(itc): hand the readiness probe the same plugin env as the exec path (1d929de6)
<!-- src: apps/cli/src/itc-publish.ts:342 -->
- fix(board): reset the item page when the selected run changes (8b2b5df9)
<!-- src: apps/board/src/collect/index.tsx:356 -->
- fix(board): read a WAL checkpoint as a read-only side effect (2269ed30)
<!-- src: apps/board/scripts/store-digest.ts:27 -->
- fix(kk-store): never set journal_mode on a read-only open (63ec8b10)
<!-- src: packages/kk-store/src/db.ts:69 -->
- fix(kk): close the bot exec curl-parity gaps and redact redirect URLs (cfa8dd41)
<!-- src: apps/cli/src/commands/bot.ts:250 -->
- fix(itc-publish): re-dispatch re-attempts and surface probe refusal detail (0b9207c5)
<!-- src: apps/cli/src/itc-publish.ts:353 -->
- fix(itc-publish): hand plugins an absolute cover path (edfc87c1)
<!-- src: apps/cli/src/itc-publish.ts:52 -->
- fix(kk): write the itc author run ledger with jq, not a heredoc (bd1dc162)
<!-- src: plugins/kk/workflows/kk-itc-author.yaml:40 -->
- fix(spur): align feature-verification with the current CLI surface (c0875e47)
<!-- src: plugins/kk/workflows/feature-verification.yaml -->

### Changed

- docs: correct stale 0317 citations to 0311 R3 (fb2b3865)
<!-- src: apps/cli/src/itc-publish.ts:361 -->
- docs(tasks): add 0317 follow-up for horizon-ingest outbound-link stripping (29a7d32a)
- docs(tasks): updat tasks after verification (7fda350c)
- docs: sync 03/04 architecture and design with story clustering by URL identity (0316) (43ce5d74)
<!-- src: docs/03_ARCHITECTURE.md:150 -->
- test: move test scratch dirs from repo root to .works/tmp/ (bcd2a9dc)
<!-- src: AGENTS.md:260 -->
- docs: add ADR-042 splitting the config root from the works root (8da0c6ad)
<!-- src: docs/00_ADR.md:1492 -->
- docs(tasks): updat tasks after refinment (382514bf)
- chore(project): upgrade project dependencies (58489267)
<!-- src: package.json:15 -->
- docs(board): record the read-only store residual as resolved (0309 #6) (e24142e7)
- docs(tasks): re-anchor the Collect-board redesign evidence tables (0308, 0309) (7151b54b)
- chore(rules): drop dangling references to the retired confidence rule (0ece1f9f)
<!-- src: .spur/rules/structure/api-library-claim-citation.yaml:8 -->
- docs(tasks): re-anchor the Collect-board evidence table (0307) (7dfedbc4)
- docs(design): record the DAG mid-run fresh-start harness limitation (0f4c0691)
<!-- src: docs/design/kk-itc-refactor.md:225 -->
- docs(report): add the 2026-10-18 history-anatomy report (b5366333)
<!-- src: docs/report/2026-10-18-history-anatomy.md -->
- docs(tasks): re-anchor the ITC and bot evidence tables to this run (6b454671)
- test(kk): capture bot usage errors through the output seam (c6642038)
<!-- src: apps/cli/tests/commands/bot.test.ts:95 -->
- chore(rules): retire the confidence-level rule family (ADR-041) (a38288a4)
<!-- src: docs/00_ADR.md:1480 -->
- docs(tasks): file the daily-voice residuals as 0316 (bbe91b42)
- test(kk-store): pin the ai-news importance gate at 2 (aeae8e16)
<!-- src: packages/kk-store/tests/profile.test.ts:43 -->
- docs(features): register the G211 and G212 profile-aware publish features (45fc3240)
<!-- src: docs/features/INDEX.md:79 -->
- test(board): extract the store-digest classifier and close the 0312/0313 residuals (3861c3d1)
<!-- src: apps/board/scripts/store-digest.ts:38 -->
- test(board): cover the live-store checkpoint classification (58bcbe26)
<!-- src: apps/board/tests/scripts-live-digest.test.ts -->
- docs(kk): record the A23 bot.json facts in the A22 satellite (04ca5db0)
<!-- src: docs/design/kk-noun-verb-bots.md:67 -->
- docs(context): record the G81 batch lessons and pitfalls (50801997)
- chore(corpus): re-file the G81 batch residual follow-ups as 0312 and 0313 (4b5a9ef0)
- chore(corpus): drop colliding residual follow-ups before landing (938944eb)
- test(board): verify the Collect module on the installed Board and the live store (56c38412)
<!-- src: apps/board/scripts/verify-collect-live.ts -->
- docs(report): add the 2026-10-17 history-anatomy report (834ce08a)
<!-- src: docs/report/2026-10-17-history-anatomy.md -->
- docs(corpus): re-anchor the A23 verification records (794ee2aa)
- docs(kk): document the A23 harness API rows in the surface table (24ef8aa9)
<!-- src: docs/04_DESIGN.md:84 -->
- docs(corpus): file kk-itc dogfood follow-ups (21227670)
- chore(kk): add the itc-main publish preset (f667d41e)
<!-- src: .kk/publish-presets/itc-main.json -->
- docs(features): record A23 done (078177d2)
<!-- src: docs/features/A23_kk-bot-session-facts-and-authenticated-exec.md -->
- docs(kk): plan G81 collect module redesign as three tasks (78b4a0c6)
<!-- src: docs/features/G81_collect-module-redesign-store-backed-run-results-progress-and-yield.md -->
- docs(kk): accept read-only Collect store views over the kk store (ea549852)
<!-- src: docs/design/collect-store-views.md -->
- docs(kk): plan A23 bot session facts and bot exec (0e75b9d5)
<!-- src: docs/features/A23_kk-bot-session-facts-and-authenticated-exec.md -->

<!--
Verification (2026-10-18, sp-dev-changelog): HIGH
- Coverage: 66 bullets = 66 commits in the exact range @gobing-ai/knowledge-kit-v0.1.2..fb2b3865
  (`git rev-list --count @gobing-ai/knowledge-kit-v0.1.2..fb2b3865` -> 66), each short hash exactly once
  (the section's hashes against `git log --format=%h <range> | sort` -> empty diff in both directions,
  0 duplicates). The tip is pinned to fb2b3865, the HEAD at generation time, so the count stays
  checkable after this entry lands (HEAD is deliberately not the range end). `g8-0255-parked` is not an
  ancestor of HEAD, so `git describe --tags --abbrev=0` resolved the range start to
  @gobing-ai/knowledge-kit-v0.1.2.
- Mapping: feat->Added 12, fix->Fixed 18, docs 24 + test 6 + chore 6 -> Changed 36 (12+18+36 = 66). The
  header carries the operator-supplied `--version 0.1.3`; no tag exists for it (`git tag -l "*0.1.3*"` ->
  empty) and apps/cli/package.json:3 still reads 0.1.2, so this section names a planned version, not a
  published artifact.
- Claim annotations: 53 of the 66 bullets assert what code, a workflow, a config, a rule or a checked-in
  artifact does and carry exactly one `src:` comment holding one anchor — 40 `path:line`, 13 whole-file
  path. The other 13 are bookkeeping — task status records, evidence-table re-anchors, corpus filings,
  context entries — and carry none, the same line the 0.1.0 and 0.0.35 entries drew.
- The two merge commits carry a path anchor rather than a line, because the bullet claims what the merge
  landed: 3de9ac27 cites packages/kk-store/src/dao/collect-view.ts, 76caf1e2 cites
  packages/publish-harness/src/bot.ts.
- Anchor derivation: each anchor comes from that commit's own `-U0` added lines
  (`git show -U0 --format= <hash> -- <path>`) matched back into the working tree, then the cited line was
  read in the tree to confirm it carries the claimed behaviour — not copied from a hunk header, which
  drifts. An artifact deleted later in the same range cites its owner instead: 07ba7ec5 (the
  confidence-level run-plane gate) cites docs/00_ADR.md:1480, because ADR-041 deleted its rule files.
- Confidence: HIGH — coverage and mapping reconcile against `git log` for the range, `git show --stat`
  confirms every cited file exists at the cited path, all 40 `path:line` anchors were re-read in the tree
  (e.g. packages/kk-store/src/dao/items.ts:184, apps/cli/src/itc-publish.ts:705,
  plugins/kk/decisions/extract/ai-news.yaml:20), and the level is earned by those citations.
  Deliberately NOT claimed: this entry verifies provenance — range, mapping, anchors, the level — not the
  truth of each commit message beyond the cited line, and no bullet's runtime behaviour was exercised;
  the 13 unannotated bullets rest on the bookkeeping classification above, so a mis-classified one would
  be unannotated rather than wrong. The rule that owns this check was retired by ADR-041, so it was run
  by hand from the pre-retirement revision — `git show a38288a4^:.spur/rules/structure/
  verification-confidence-level.sh` -> /tmp/vcl.sh, then `sh /tmp/vcl.sh CHANGELOG.md` -> exit 0 (this
  block carries exactly one `Confidence:` line and it cites); no gate enforces it now.
-->

## [0.1.2] - 2026-10-16

### Fixed

- fix(xhs-pub): retry a transient creator-console navigation once (1d3e3dc1)
<!-- src: plugins/publishings/xhs-pub/src/page.ts:191 -->
- fix(wechatmp-pub): end the probe inside its --timeout budget (d6ef3476)
<!-- src: plugins/publishings/wechatmp-pub/src/profile-check.ts:122 -->
- fix(kk): report the independent publish channels in the run report (70b70ae8)
<!-- src: plugins/generations/news-report-gen/src/index.ts:431 -->

## [0.1.1] - 2026-10-16

### Fixed

- fix(kk): carry the seo subject url outside the decision parameters (f88e3b05)
<!-- src: plugins/kk/scripts/seo-decisions.ts:109 · HIGH -->

### Changed

- chore(spur): drop the agent-usage-refresh bootstrap job (d574586b)
<!-- src: .spur/config.yaml · HIGH -->

## [0.1.0] - 2026-10-16

### Added

- feat(kk): ship the G9 smart-seo skill and installed acceptance (60f71909)
<!-- src: plugins/kk/skills/smart-seo/SKILL.md · HIGH -->
- feat(kk): run the Smart SEO workflow with validated narratives (task 0285) (4e651020)
<!-- src: apps/cli/src/stage.ts:103 · HIGH -->
- feat(kk): audit the finished episode for speaker consistency (advisory) (d5d7e02c)
<!-- src: plugins/kk/scripts/daily-stages.ts:470 · HIGH -->
- feat(seo): enrich audits with separate lab field and imported query evidence (task 0284) (a6f2f9af)
<!-- src: plugins/kk/scripts/seo-enrich.ts · HIGH -->
- feat(bilibili-pub): add bilibili shortVideo and dynamic publish plugin (0297) (22a0fe1d)
<!-- src: plugins/publishings/bilibili-pub/src/index.ts · HIGH -->
- feat(kk-itc): resolve entry config, workspace and Board child evidence (0303) (66907956)
<!-- src: apps/cli/src/itc-config.ts · HIGH -->
- feat(kk-itc): dispatch targets with isolated payloads and receipts (0302) (f17aedb6)
<!-- src: apps/cli/src/itc-publish.ts · HIGH -->
- feat(seo): assess SEO meaning through typed Spur catalogs with honest fallbacks (task 0283) (0d7b4f51)
<!-- src: plugins/kk/decisions/kk-seo-page.yaml · HIGH -->
- feat(kk-itc): persist bounded semantic decisions and child FSM (0301) (7467a90a)
<!-- src: apps/cli/src/itc-decision.ts · HIGH -->
- feat(voxcpm): add a speaker-consistency audit for rendered episodes (8ea9a159)
<!-- src: plugins/generations/voxcpm-tts/scripts/audit-speaker-consistency.py · HIGH -->
- feat(kk-itc): resolve topic channel presets with explicit target overrides (0300) (fdf6f9ca)
<!-- src: apps/cli/src/itc-plan.ts:9 · HIGH -->
- feat(seo): produce reproducible SEO assessments and stable prioritized reports offline (task 0282) (6a75683e)
<!-- src: plugins/kk/scripts/seo-report.ts · HIGH -->
- feat(kk-itc): select evidence-backed topics from collection store (0299) (b49c5f41)
<!-- src: apps/cli/src/itc-topic.ts · HIGH -->
- feat(kk-itc): plan publication from discovered plugin capabilities (0298) (c11264f8)
<!-- src: apps/cli/src/itc-plan.ts · HIGH -->
- feat(shipinhao-pub): add shipinhao shortVideo publish plugin with wujie shadow traversal (0296) (12cbd7f0)
<!-- src: plugins/publishings/shipinhao-pub/src/index.ts · HIGH -->
- feat(seo): collect bounded public-site SEO facts with robots and network enforcement (task 0281) (fa33c992)
<!-- src: plugins/kk/scripts/seo-fetch.ts · HIGH -->
- feat(kk): add voxcpm-first voice driver fallback chain to daily voice2 (9fe68296)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:28 · HIGH -->
- feat: add filterable run selectors to board module headers (22606b52)
<!-- src: apps/board/src/collect/index.tsx:108 · HIGH -->
- feat(xiaoyuzhou-pub): add xiaoyuzhou podcaster draft-only audio publish plugin (0295) (2dafd7c6)
<!-- src: plugins/publishings/xiaoyuzhou-pub/src/index.ts · HIGH -->
- feat(sspai-pub): add sspai Matrix draft-only Markdown publish plugin (0294) (7e5507af)
<!-- src: plugins/publishings/sspai-pub/src/index.ts · HIGH -->
- feat(cnblogs-pub): add cnblogs Markdown article publish plugin (0293) (5330e3a2)
<!-- src: plugins/publishings/cnblogs-pub/src/index.ts · HIGH -->
- feat(csdn-pub): add CSDN Markdown article publish plugin (0292) (ae79691d)
<!-- src: plugins/publishings/csdn-pub/src/index.ts · HIGH -->
- feat(jike-pub): Jike dynamic-post publish plugin with topic tagging (0291) (914aed20)
<!-- src: plugins/publishings/jike-pub/src/index.ts · HIGH -->
- feat(wechatmp-pub): CGI draft creation and token extraction (0290) (d1ff02b3)
<!-- src: plugins/publishings/wechatmp-pub/src/cgi-draft.ts · HIGH -->
- feat(wechatmp-pub): CGI media pipeline — cover auto-crop and body image CDN migration (0289) (d46b2ca6)
<!-- src: plugins/publishings/wechatmp-pub/src/cgi-media.ts · HIGH -->
- feat(publish-harness): browser anti-detection and file-dialog suppression (0288) (71fe84e9)
<!-- src: packages/publish-harness/src/browser-anti-detection.ts · HIGH -->
- feat(kk-core): add content limit counting and thread segmentation (aaa59973)
<!-- src: packages/kk-core/src/content-limits.ts · HIGH -->

### Fixed

- fix(kk): generate the smart-seo test certificate via files, not /dev/stdout (3c2b829b)
<!-- src: plugins/kk/tests/smart-seo-collect.test.ts:249 · HIGH -->
- fix(smart-seo): fix issues with smart-seo (f4227fb6)
<!-- src: apps/cli/tests/smart-seo-installed.test.ts:108 · HIGH -->
- fix(kk): require the narrative answer file before the report step (1757a896)
<!-- src: plugins/kk/workflows/kk-smart-seo.yaml:133 · HIGH -->
- fix(kk): record seo decision timeouts as fallbacks, not cancellations (368f4714)
<!-- src: plugins/kk/scripts/seo-decisions.ts:149 · HIGH -->
- fix(kk): leave visibility unmeasured when no snapshot is supplied (829e9f5b)
<!-- src: plugins/kk/scripts/seo-enrich.ts:116 · HIGH -->
- fix(kk): emit deferred smart-seo rules as unknown, not not-applicable (64c8761f)
<!-- src: plugins/kk/scripts/seo-rules.ts:1517 · HIGH -->
- fix(kk): exclude informational rules from seo category scores (5ae498af)
<!-- src: plugins/kk/scripts/seo-rules.ts:1782 · HIGH -->
- fix(kk): record deterministic seo judgments with deterministic provenance (3651b8eb)
<!-- src: plugins/kk/scripts/seo-decisions.ts:332 · HIGH -->
- fix(kk): keep seo request timers armed until the body ends (08f78a5a)
<!-- src: plugins/kk/scripts/seo-fetch.ts:299 · HIGH -->
- fix(kk): state one FAQ rich-result retirement date across surfaces (512463f3)
<!-- src: plugins/kk/scripts/seo-rules.ts:487 · HIGH -->
- fix(kk): write the seo-score digest and seo-report markdown atomically (596fd415)
<!-- src: plugins/kk/scripts/seo-stages.ts:845 · HIGH -->
- fix(kk): correct the FAQ rich-result retirement date (5bcc77cf)
<!-- src: plugins/kk/scripts/seo-rules.ts:484 · HIGH -->
- fix(publishings): close the cnblogs-pub and xiaoyuzhou-pub re-verification gaps (296153f2)
<!-- src: plugins/publishings/cnblogs-pub/src/flow.ts:91 · HIGH -->
- fix(kk-core): hard-cut an over-long URL instead of one code point per segment (63981574)
<!-- src: packages/kk-core/src/thread-segmentation.ts:130 · HIGH -->
- fix(kk-itc): strip surrounding quotes from comma-list entries (cd8c8f1c)
<!-- src: apps/cli/src/itc-publish.ts:77 · HIGH -->
- fix(kk-itc): bind the run snapshot to receipts, decisions and outline autopick (ebc9c2d6)
<!-- src: apps/cli/src/itc-publish.ts:382 · HIGH -->
- fix(kk-itc): close the gaps the 0298-0303 verification left open (cfb2e0cf)
<!-- src: apps/cli/src/itc-config.ts:91 · HIGH -->
- fix(kk-itc): require a finish disposition before the workflow advances (ba672145)
<!-- src: plugins/kk/workflows/kk-itc-author.yaml:364 · HIGH -->
- fix(kk-itc): validate the topic pool and the plan inputs (5b2f4da3)
<!-- src: apps/cli/src/itc-topic.ts:107 · HIGH -->
- fix(kk-itc): verify the config keys and date the workspace leaf (1d8f6b4b)
<!-- src: apps/cli/src/itc-config.ts:230 · HIGH -->
- fix(omni-voice-gen): ship an instruct string the model accepts (2faeb3f2)
<!-- src: plugins/generations/omni-voice-gen/profiles.json:3 · HIGH -->
- fix(voxcpm): refuse a second segment on an instruct profile (2b561566)
<!-- src: plugins/generations/voxcpm-tts/src/voxcpm-client.ts:520 · HIGH -->
- fix(kk-itc): keep the packed bundle checkout-free and retarget the verdict tests (cf7343e2)
<!-- src: apps/cli/src/itc-plan.ts:126 · HIGH -->
- fix(publishings): close the unquoted javascript:/data: sanitizer gap and the CGI 摘要 parity gap (45281331)
<!-- src: plugins/publishings/bilibili-pub/src/flow.ts:120 · HIGH -->
- fix(voxcpm): ignore a per-request instruct on reference profiles (5acbe5e9)
<!-- src: plugins/generations/voxcpm-tts/src/voxcpm-client.ts:541 · HIGH -->
- fix(voxcpm): warn when an instruct profile is used (bc063f86)
<!-- src: plugins/generations/voxcpm-tts/src/voxcpm-client.ts:522 · HIGH -->
- fix(kk): calibrate the voxcpm spoken-char rate to its measured 5.19 字/秒 (225bac1c)
<!-- src: plugins/kk/scripts/daily-stages.ts:2031 · HIGH -->
- fix(kk): recalibrate gemini speech rate for the episode fit gate (b06f7b27)
<!-- src: plugins/kk/scripts/daily-stages.ts:2029 · HIGH -->
- fix(kk): harden plan-translate delivery for headless agy (0238 R2) (e49b2c9a)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:264 · HIGH -->

### Changed

- docs(tasks): record G9 re-verification verdicts (0ab79f86)
- test: silence stage output in the itc and smart-seo suites (e5f3c5d7)
<!-- src: apps/cli/tests/capture.ts · HIGH -->
- docs(context): record the 0285/0286 dev-runall learnings and memory (4805e37b)
- test(publishings): replace non-null assertions in the CGI media fixture (71d9bb5d)
<!-- src: plugins/publishings/wechatmp-pub/tests/wechatmp-cgi-media.test.ts · HIGH -->
- chore(merge): land the dev-runall 0285,0286 batch (G9 smart-seo) (8b576dd6)
- docs(design): mark the G9 smart-seo satellite shipped (5c1cdf63)
- docs(tasks): record the G9 batch verdicts for 0285 and 0286 (fb93d05b)
- docs(report): add the 2026-10-16 history-anatomy report (a257452c)
- docs(tasks): record the 0287-0297 verdicts and close E95-E98 (0137fdee)
- chore: ignore .zvec-grep and refresh the verification tooling (cf874ebf)
<!-- src: .gitignore:8 · HIGH -->
- docs(kk-itc): document the decision, plan, publish and topic contracts (7ac3d60b)
<!-- src: apps/cli/src/itc-decision.ts · HIGH -->
- docs(tsdoc): restore missing export docs required by the post-check gate (a945a37f)
<!-- src: packages/kk-core/src/manifest.ts · HIGH -->
- test(kk): add focused smart-seo cancellation, dispatch and narrative suites (4fcd7e9a)
<!-- src: plugins/kk/tests/smart-seo-dispatch.test.ts · HIGH -->
- docs(tasks): record the 0298-0303 verdicts as PASS (996d6284)
- test(kk-itc): cover the stage, request and verdict boundaries (bc2aee9b)
<!-- src: apps/cli/tests/itc-publish.test.ts · HIGH -->
- test(kk): cover the cancellable stage seam and the narrative validator (0c526ced)
<!-- src: apps/cli/tests/stage.test.ts · HIGH -->
- docs(features): home the kk-smart-seo workflow under G9 (c5215f99)
- chore: merge the 0285 Smart SEO workflow batch into main (29cd2030)
- test(kk): verify the confidence level on the auto disposition path (edcf1d93)
<!-- src: plugins/kk/tests/verdict-confidence.test.ts · HIGH -->
- docs(tasks): record the 0298-0303 pipeline verify verdicts (2f57ef38)
- docs(tasks): updat tasks after verification (d641b2db)
- docs: the indexed-context files are tracked, only the ledger is ignored (c9128d7a)
<!-- src: .gitignore:147 · HIGH -->
- chore(rules): retire the asserted-confidence rules and move seo test scratch to tmpdir (f4575741)
<!-- src: plugins/kk/tests/smart-seo-collect.test.ts:512 · MEDIUM -->
- chore: merge main into the G21 kk-itc batch branch (ad285f11)
- style(kk-itc): drop the unused ITC workflow constant (264d9470)
<!-- src: plugins/kk/tests/verdict-confidence.test.ts · MEDIUM -->
- chore: merge the G9 smart-seo batch (tasks 0281-0284) into main (36f20d93)
- chore: merge main into the G21 kk-itc batch branch (329cb3a0)
- refactor(kk-itc): route ITC stages through the FileSystem and output seams (34454e80)
<!-- src: apps/cli/src/itc-stage.ts:4 · HIGH -->
- chore: merge main (G21 kk-itc, voxcpm voice line) into the runall 0288-0297 batch branch (d7a6cfc8)
- docs(voxcpm): note that a per-request instruct is ignored on anchored profiles (980bc2c5)
<!-- src: plugins/generations/voxcpm-tts/README.md:88 · HIGH -->
- docs: record the clone's speaking rate against the instruct draws (fdc038a8)
- docs: record voxcpm speaker anchoring and the operator voice registries (0660d781)
- chore(voice): stop committing the operator voice clip (50bb37b6)
<!-- src: plugins/generations/omni-voice-gen/profiles.json:3 · MEDIUM -->
- docs(context): record the voxcpm driver-switch gates, rate calibration and daily-script cache pitfalls (617aaa33)
- docs: record voxcpm as the standing kk-daily-ai-voice2 default and its tiered voice chain (d5aefcdb)
<!-- src: plugins/kk/workflows/kk-daily-ai-voice2.yaml:28 · HIGH -->
- style(cli): narrow the voice-tier node lookup and assert the driver var without template syntax (bf6d2ece)
<!-- src: apps/cli/tests/voice2-dag.test.ts:1003 · HIGH -->
- docs: refine G21 kk-itc tasks to ready depth (abc34a1c)
- docs: accept ADR-040 and plan the G21 kk-itc refactor (fafc1ed3)
- docs: add 2026-10-15 history-anatomy daily report (e04d1865)
- docs(spur): record agy sandbox and staged-write pitfalls (722aa627)
- test(kk-core): add thread-segmentation coverage and TSDoc for base-red gate (e9b16a05)
<!-- src: packages/kk-core/tests/thread-segmentation.test.ts · HIGH -->
- docs: file the G9 0284 enrichment task (0f234f2d)
- chore: enable spur bootstrap sections (68970248)
<!-- src: .spur/config.yaml:24 · HIGH -->
- docs: accept ADR-039 and plan the G9 smart-seo audit feature (5628c6c8)
- docs: record yijianfa review and derive publisher features and tasks (dfe92ac5)
- refactor: consolidate board module styles into one shared board.css (7150f4dc)
<!-- src: apps/board/src/shared/board.css · HIGH -->

<!--
Verification (2026-10-16, sp-dev-changelog): HIGH
- Coverage: 102 bullets = 102 commits in the exact range @gobing-ai/knowledge-kit-v0.0.37..3c2b829b
  (`git rev-list --count @gobing-ai/knowledge-kit-v0.0.37..3c2b829b` -> 102), each short hash exactly
  once. The tip is pinned to 3c2b829b, the HEAD at generation time, so the count stays checkable after
  this entry lands (HEAD is deliberately not the range end). `g8-0255-parked` and `runall-f41-merged`
  are not ancestors of HEAD, so `git describe --tags --abbrev=0` resolved the range start to
  @gobing-ai/knowledge-kit-v0.0.37.
- Mapping: feat->Added 27, fix->Fixed 29, docs 25 + chore 10 + test 7 + style 2 + refactor 2 ->Changed 46
  (27+29+46 = 102). The header carries the operator-supplied `--version 0.1.0`; no tag and no release
  exist for it (`git tag -l "*0.1.0*"` -> empty) and apps/cli/package.json:2 still reads 0.0.37, so this
  section names a planned version, not a published artifact.
- Claim annotations: 76 of the 102 bullets assert something about code, a workflow, a config or a
  checked-in artifact and carry exactly one `src:` annotation comment holding one anchor and one level
  (73 HIGH, 3 MEDIUM). The other 26 are bookkeeping — task/feature status records, plan and report
  filings, context entries and merge commits — and carry none. Every anchor was re-read in the merged
  tree at 3c2b829b rather than copied from a commit's hunk header, and drifted anchors were corrected at
  read time (e.g. plugins/kk/scripts/seo-decisions.ts:332, apps/cli/src/itc-topic.ts:107,
  plugins/kk/scripts/daily-stages.ts:2029).
- The three MEDIUM bullets name the evidence their anchor does not cover:
  - f4575741 (retire the asserted-confidence rules): `.spur/rules/structure/verdict-confidence-proof.*`
    and `verdict-artifact-confidence-level.*` are deleted from the tree, so the cited test line covers
    only the tmpdir half of the subject.
  - 50bb37b6 (stop committing the operator voice clip): the untracked clip is a git fact (`git ls-files
    plugins/generations/omni-voice-gen/voices` -> empty, and `.gitignore` carries the guard), while the
    cited line is the profile that reads its instruct instead.
  - 264d9470 (drop the unused ITC workflow constant): the deletion exists only in that commit's diff, so
    the anchor names the containing test file.
- Source citations for API/library claims — every bullet asserting what an external system does, checked
  against the primary source rather than the commit that quotes it:
  - 512463f3 and 5bcc77cf carry Google's FAQ rich-result retirement date
    (plugins/kk/scripts/seo-rules.ts:487 and :484). https://developers.google.com/search/updates states
    "The FAQ rich result feature is no longer shown in Google Search results" and the May 7, 2026 removal
    date both lines carry.
  - d5d7e02c, bc063f86, 5acbe5e9, 2b561566 and 980bc2c5 rest on VoxCPM's speaker model.
    https://voxcpm.readthedocs.io/en/latest/usage_guide.html states "If you do not provide a reference
    audio, VoxCPM generates a random voice each time" and "the timbre will not stay consistent across
    calls", "Use `reference_wav_path` in Voice Cloning mode for a stable timbre", and "When Hi-Fi mode is
    enabled, the control instruction is ignored" — the mechanism those commits guard against. The
    within-episode spread that motivated them (2026-10-15, F0 swing) stays this repo's own measurement,
    recorded at plugins/kk/scripts/daily-stages.ts:470 and plugins/generations/voxcpm-tts/README.md:88.
  - Named, not confirmed: e49b2c9a's headless-agy sandbox denial and 2faeb3f2's acceptance of the new
    instruct string have no upstream source; both bullets are graded on the fix they name (a cited
    workflow line and a cited profile line), not on the third-party behaviour a commit comment asserts.
  - Every other annotated bullet asserts what this repo's own code, workflow, config or checked-in
    artifact does, so its path or path:line citation is the source of record and no external one is owed.
- Confidence: HIGH — coverage and mapping reconcile against `git log` for the range, `git show --stat`
  confirms every cited file exists at the cited path, each path:line anchor was re-read in the tree
  (plugins/kk/scripts/seo-rules.ts:487, packages/kk-core/src/content-limits.ts, .spur/config.yaml:24), and
  each externally changeable claim is quoted above from its primary source.
  Deliberately NOT claimed: this entry verifies provenance — range, mapping, citations, the level — not
  the truth of
  each commit message's own description beyond the cited line, and no bullet's runtime behaviour was
  exercised; both rules that own these two checks were run by hand over this file —
  `.spur/rules/structure/verification-confidence-level.sh CHANGELOG.md` -> exit 0 (this block carries
  exactly one level line, and it cites) and `.spur/rules/structure/api-library-claim-citation.sh
  CHANGELOG.md` -> exit 0 (that rule judges `API/library claim sources and confidence` tables, of which
  this file has none, so the citation evidence it would require lives in the per-bullet src comments and
  the URLs above instead); they are the only gates this section is checked against.
-->

## [0.0.36] - 2026-10-14

### Added
- feat(cli): bind named bot sessions to browser channels via browserSession descriptors (0277) (2617915c)
- feat(harness): named bot lifecycle with leases, transactions and CLI surface (0276) (52f7845e)
- feat(cli): canonical stage run and top-level lock acquire/release (0275) (39f03563)
- feat(kk): close a thin day as no-content on both refusal paths (0266) (4ff0587d)
- feat(kk): render the spur-serve keepalive as a schedule artifact (0265) (4b0d633b)
- feat(kk): probe the enabled publish sessions up front (voice2) (26c9c01b)
- feat(kk): ship the installed Board acceptance layer and the degraded-label warning (0255, 0268) (ba3a3600)
- feat(weibo): land the E94/0246 Weibo announcement channel (bd537df5)
- feat(weibo): send the app's own request headers on the page-api submit (0a9ee4b1)
- feat(weibo): submit posts through the mobile composer's own API (d446894e)
- feat(kk): add an opt-in VoxCPM voice driver to both daily workflows (08689ca5)
- feat(weibo-pub): post multi-image announcements through the mobile composer (44ff5421)
- feat(rules): gate the confidence level a Review record claims (9a7f31aa)
- feat(g8): land the Collection, Daily AI Voice and IT Content Board modules (0252-0254) (1ebfd524)
- feat(publish): land the E94 threads-pub and weibo-pub channels (0243-0246) (c0498d12)
- feat(publish): add threads-pub and weibo-pub publish channels (E94) (510d202e)
- feat(g8): inspect IT Content authoring runs and target results in the Board (5f1c647e)
- feat(rules): gate the review answer's confidence level (a4b5d1cf)
- feat(rules): add verdict-artifact confidence rule (8404b4d1)
- feat(g8): inspect daily voice DAG runs and multimedia results in the Board (586eb2a0)
- feat(g8): inspect collection runs through a native Board module and local reader (c5777c7c)
- feat(rules): require the API/library claim block on the declared registry (8bb4ced5)
- feat(rules): gate the verification answer's confidence level (2dc4e4e3)
- feat(rules): gate API/library claim citations and earned confidence (3cd49c5d)

### Fixed
- fix(ci): provision the @gobing-ai sibling tree the Board suite resolves against (ce1edd73)
- fix(wechatmp-pub): verify console steps against committed editor state (0260) (90dc440e)
- fix(ci): run the chromium install from apps/board to match the pinned playwright (b63bdda4)
- fix(ci): put the built kk on PATH and pin the Playwright chromium download (0bf49c54)
- fix(rules): read artifact mtimes GNU-first so the cutoff holds on Linux (f38b34fe)
- fix(workflows): declare terminalReason on every failure transition (ce58758f)
- fix(weibo-pub): keep article covers on the narrow extension set (8a95da66)
- fix: widen history-refresh scheduler cadence and timeouts (d9be04bd)
- fix(kk): make the daily duration refusal idempotent across a kill (a7f01774)
- fix(wechatmp-pub): re-measure the enrichment rail against the drifted console (0272) (91478ad7)
- fix(kk): anchor the daily-publish-partial marker to the run workDir (698d72e9)
- fix(kk): let a failed safety reviewer reach the gate (0270) (5d52ecf3)
- fix(image-gen): retry a transient provider failure before falling back (0269) (088913ef)
- fix(tests): unpin the decisions path list and stop the board fixture inheriting the nested-run guard (e0aec4c9)
- fix(kk): answer successful VoxCPM worker requests and record the matched audio comparison (0fdc5f74)
- fix(kk): close the remaining single points of failure in the daily run (610a53b7)
- fix(kk): harden the daily voice run against the failures of 2026-10-12 (1742d6e7)
- fix(kk): reach the shared decision catalogs and await the settings link (32182b55)
- fix(tasks): re-create the gate-determinism task as 0271 after a WBS collision (aa611214)
- fix(kk): stop serving an empty-pool report as a content run's cache hit (71ddd61e)
- fix(cli): bind the typesafe credential into rendered schedules (8219c737)
- fix(rules): judge a declared confidence level, not a mention or a suffix (d8be2227)
- fix(rules): judge claimed confidence levels, not mentions, and keep the answer suite hermetic (1e52058e)
- fix(kk): refuse a below-floor pool before the TTS spend (1092690c)
- fix(publishings): route the published-post patch through the FileSystem seam (62b67afa)
- fix(cli): 0248 overlap production fan-out and enforce the publisher deadline (f1447c2f)
- fix(kk): drop the trailing card point when no point can shorten (ebcd80db)
- fix(cli): pass the caller's environment to a spawned stage (1447c13c)
- fix(kk): carry the section segments into the joined episode content (4d3193b2)
- fix(cli): 0248 overlap production fan-out and enforce the publisher deadline (5fceda73)
- fix(wechatmp): close enrichment modals before the draft save (8791adc9)
- fix(kk): ensure daily audio has the requested publish MP3 (30aeecb3)

### Changed
- docs(task): record 0260 Solution/Review/Testing and park blocked pending attended run (3f239430)
- chore(project): upgrade project dependencies (a63105f3)
- docs: sync task and feature statuses across G11 and the index (f6a64570)
- docs(0280): cancel the retry-sibling task, fixture fix already shipped (5e432165)
- docs(0260): refine the enrichment contract against the offline audit (54782db3)
- docs(0280): replace the scheduling-race hypothesis with the identified cause (e07afeb7)
- docs(0276): retarget the check-receipt citation at the durable verdict (d68dd08a)
- chore(a22): record batch learnings, pitfalls and the synced feature index (6811a211)
- docs(a22): mark the feature shipped after tasks 0275-0278 verified (56e4ce51)
- docs(review): freeze the A22 caller inventory and migrate the kk-collect lock callers (0278) (b5dccf4e)
- test(cli): use a codex retry stub in the voice2-dag recovery ACs (82512a1a)
- chore: merge sp-dev-runall 0274,0279 into main (ba37034b)
- chore(wrap): sp-dev-runall 0274,0279 close-out writes (65d6b40e)
- docs(tasks): file 0280 for the voice2-dag retry-sibling flake (6536d008)
- docs(tasks): retarget dead run-scoped citations in done tasks (ebd6a5ed)
- test(cli): make the fan-in suite deterministic under load (8c35da26)
- chore(project): upgrade project dependencies (46123a80)
- test: reclaim a stale board build lock below the waiter deadline (d3d6a1e2)
- docs: refresh e94 verify citations and transition features to done (4907804e)
- test: harden load-flaky fanin leash and board tab coverage; refresh verify citations (4eb197b9)
- docs(tasks): refresh verify citations after the voice2 gate re-run (7a808917)
- test(kk): cover the unknown vdriver rejection in daily-generate (dd5d1ef9)
- docs(tasks): refresh verify citations across the voice2 batch (e2f6d3fc)
- test(kk): guard the daily suite against a stray voice2 workdir (bb53b4be)
- chore: merge main (G7 reopen, A22 plan, publish-partial anchor) into the runall batch branch (d1d06ed1)
- docs(features): reopen G7 with task 0279 for its dead citations (ed9ddb38)
- docs: plan A22, a strict noun-verb kk CLI with named browser bots (450f999d)
- docs(tasks): drop a transient temp-path citation from 0264 (c0fdefae)
- chore(wrap): dev-runall 0260,0264,0268 close-out writes (e4dea177)
- docs(features): reopen E92, hold G11 active, close G14 and 0248 (2cc0086c)
- docs(tasks): refine the G11 batch, cancel 0273, and file 0274 (9fbf841d)
- chore: merge main (tool pins) into the G11 batch branch (a5e05542)
- chore(tools): align the tool pins with the 1.4.3 Bun baseline (ca7fe0d0)
- chore: merge main (VoxCPM G14 line) into the G11 batch branch (2060ff91)
- docs(features): G11 back to active with the batch's closed tasks (8b4d2c5a)
- docs(tasks): file 0274 for the load-sensitive full gate and record the pitfall (5594c615)
- docs(features): mark G14 done after the feature-verification pass (051ea8a9)
- test(image-gen): cover the transient retry path (0269) (36ab886c)
- docs(dogfood): attribute the G14 VoxCPM voice-driver dogfood in the index (b45a7789)
- test(cli): pin the works root in the daily prepare tests (0267) (92d72250)
- docs(tasks): record the review confidence level for 0265 (b522bff0)
- test(cli): build the stage fixture in a child process (741a0cb5)
- docs(features): advance G14 to verifying after the 0258/0263 closes (ca1c607c)
- chore(tasks): drop the discharged VoxCPM follow-up task before landing (d1dd11cd)
- chore(wrap): 0258 close-out learnings (quota, fallback, driver-aware cache) (0acb884d)
- docs(tasks): file the VoxCPM worker success-response fix (b950f516)
- chore(wrap): dev-runall 0258,0263 close-out learnings (e6f946ad)
- docs(rules): put the G14 API/library claims under the citation registry (0eb858a8)
- docs(plans): record the 2026-10-12 VoxCPM/Gemini daily-audio comparison evidence (49d7ea2a)
- docs(tasks): record the audio-dialog recipe and the re-run hang in 0272 (11be7bd9)
- docs(tasks): record the 0269 and 0270 implementations (5be97d3b)
- docs(sp): record the worktree evidence-staging parity gap (008792ad)
- docs(tasks): record the 原创 mechanism and the 赞赏 account precondition (844405fc)
- test(kk): accept the installed decision catalog path (25137d53)
- docs(features): reopen G11 for its live tasks (7f107305)
- docs(tasks): file 0272 for the WeChat MP enrichment rail (96ba9fbd)
- docs(tasks): refine 0265 and 0266 against measured evidence (4b540f70)
- test(cli): stop measuring this host's jitter in the fanout concurrency tests (fefd9808)
- chore(wrap): dev-runall 0255,0268 close-out writes (fa1d930e)
- test(kk): scope the report-confidence verification to the voice2 path (6b553305)
- test(kk): verify the report-level confidence level on both sides of the gate (3d9afcf9)
- docs(tasks): file the XHS retry and safety-gate gaps from the 2026-10-12 run (02aca7a3)
- chore(project): upgrade project dependencies (fbe2a5fa)
- chore(project): upgrade project dependencies (a3c41223)
- chore(tasks): refine the follow-ups and file the label-degradation tasks (8a31367f)
- docs(weibo): close 0246 on the announcement channel (ffd90d35)
- docs(weibo): record the live verification of the announcement channel (c7b6ec9f)
- chore(tasks): file the G14 claim-registry and publish-artifact follow-ups (d5249772)
- chore(spur): move the kk-collect cron to :35 past each 6-hour slot (4502e5cf)
- test(cli): guard the fixture's fourth segment instead of asserting it (884960f3)
- docs(weibo): make 0246 runnable — scope it to the remaining work (bdf9f0a5)
- docs(weibo): record the confirmed account diagnosis and the announcement contract (b6d13931)
- docs(context): record the G14 worktree-batch learnings (5c7efc62)
- docs(weibo): make 0246 the episode-announcement channel, ready to re-implement (2f9c748a)
- docs(weibo): diagnose the silent send and make 0246 re-implementable (450ebe8b)
- docs(g8): retarget 0252's gate citation at the persisted receipt (47fcddf4)
- test(weibo): pin the entitlement-gated editor refusal; retire the two placeholder tasks (22bd504c)
- docs(g8): restore the claim blocks the merge resolution dropped (c0593c42)
- docs(tasks): add new tasks (bbcf0440)
- docs(tasks): add new tasks (8520e310)
- docs(context): record the E94 batch learnings (ea4e86ac)
- docs(weibo): keep the discovery note free of dead scratch citations (17ad25c4)
- chore(rules): require the claim block in ADR-035, architecture and design (15a06ffc)
- docs: evidence the API/library claims in ADR-035, architecture and design (f221659f)
- docs(tasks): updat tasks after refinment (99e87b80)
- docs: refine the G14 VoxCPM tasks against the current tree (3562c6c0)
- docs(G8): record the claim discipline and the 0252 handoff in the remaining tasks (5dab4812)
- docs(0252): record API/library claim sources and confidence (565cdfe9)
- docs: correct the E94 weibo/threads plan and add its ready audit (701c598b)
- test(cli): keep the daily stage tests off the repo's real anchor and markers (d555dcb3)
- docs(AGENTS): coverageThreshold is enforced per file, not on the aggregate (c8404540)
- test(wechatmp): cover the modal guard and name the blocking dialog (35ad36b2)
- chore(tasks): cancel 0259 — its subject was fixed by the 0248 wrap (2b5e141a)
- docs(fan-out): record the concurrent dispatch and its timeout in the owning docs (835c9381)
- docs(tasks): file 0260 for the wechatmp-pub console repairs (87f07fbd)
- refactor(surfdash-pub): own the published-post patch and drop the CMS gate (7f3d8c9b)
- docs(context): record the response guard's hedge-word dimension (2e0940e9)
- test(kk): write a real WAV in the daily-generate stub so the MP3 transcode can run (33840e6d)
- docs(G14): refine VoxCPM tasks to implementation readiness (5e7a9bfa)
- docs(G8): correct the Board surface claims after auditing installed Spur 0.4.2 (508e579e)
- docs(G14): decompose the VoxCPM driver plan into tasks 0256-0258 (e6b9a23c)
- docs(G14): add ADR-036 and the VoxCPM daily voice driver design (adf41778)
- docs(tasks): add new tasks (fd3efc0d)
- docs(G8): plan native Board visibility for the three key workflows (ffff1dfc)
- chore(spur): keep one physical home for repository workflows (0d26a73a)

### Other
- revert(image-gen): drop the plugin-side retry superseded by the stage-level retry (0269) (142c4397)

<!--
Verification (2026-10-14, sp-dev-changelog): HIGH
- Coverage: 162 bullets = 162 commits in the exact range @gobing-ai/knowledge-kit-v0.0.35..ce1edd73, each short
  hash exactly once, no bullet without a commit and no commit without a bullet
  (`git rev-list --count @gobing-ai/knowledge-kit-v0.0.35..ce1edd73` -> 162; bidirectional `comm -3` of
  `git log --format=%h` against the section hashes -> empty in both directions, 0 duplicates). The tip is
  pinned to ce1edd73, the HEAD at generation time, so the count stays checkable after the entry lands
  (HEAD is deliberately not the range end). The `g8-0255-parked` tag is not reachable from HEAD, so
  `git describe --tags --abbrev=0` resolved the range start to @gobing-ai/knowledge-kit-v0.0.35.
- Mapping: feat->Added 24, fix->Fixed 32, docs 64 + chore 22 + test 18 + refactor 1 ->Changed 105,
  revert->Other 1 (24+32+105+1 = 162). The header carries the operator-supplied `--version 0.0.36`; no tag
  exists for it (`git tag -l "*v0.0.36*"` -> empty), matching the 0.0.35 precedent of an uncut release.
- Source citations for API and library behavior claims: the section authors none — verified mechanically, not
  asserted: each of the 162 section bullets string-equals its commit subject (`git show -s --format=%s <hash>`
  vs the bullet text between `- ` and the trailing ` (<hash>)`; checked per bullet -> 0 mismatches), so every
  API/library/behavior token originates in a quoted commit subject and its source is that commit's diff, not
  an external doc. The only version strings are `1.4.3` (ca7fe0d0 "…1.4.3 Bun baseline") and `0.4.2`
  (508e579e "…installed Spur 0.4.2"), both inside quoted subjects, checkable via `git show -s ca7fe0d0` /
  `git show -s 508e579e`. Every claim in this verification is a local git fact cited with the
  command that checks it; the audited artifact is the `## [0.0.36]` section of CHANGELOG.md.
- The confidence level itself is earned and checked, not just declared: the contract — exactly one
  whole-word `Confidence: HIGH|MEDIUM|LOW` line per block, HIGH requires at least one evidence citation —
  is enforced by .spur/rules/structure/verification-confidence-level.sh:47,:76-98 (run by hand -> pass),
  and every load-bearing claim in this block reconciles mechanically: coverage 162/162 verbatim subjects
  (per-bullet `git show -s` string-equality), mapping re-derived from the subjects as feat 24, fix 32,
  docs 64 + chore 22 + test 18 + refactor 1 + revert 1 = 162, and the HIGH citation floor is met (the
  `CHANGELOG.md` dotted path above). Deliberately NOT claimed: HIGH covers this entry's provenance —
  coverage, mapping, citation — not the truth of each commit message's own description; the bullets are
  quoted subjects, not independently re-verified behavior claims.
-->

## [0.0.35] - 2026-10-10

### Added

- feat(kk): schedule the daily voice job on the voice2 store workflow at 04:30 (641b40ad)
- feat(wechatmp): fully automate the daily MP draft, and keep bookkeeping out of reader-visible bodies (7030e8d0)
- feat(kk): runall feature:G11 batch writes — 0250 voice2 stage-contract tests, 0251 xhs overflow retry (ac35573b)

### Fixed

- fix(kk): name the judge verdict path in the voice2 safety gate (3a07088d)
- fix(kk): match the voice2 MP 合集 tag to the real 每日AI资讯 collection (12a9ca6d)
- fix(dailynews-gen): derive the canonical date-only episode title (545536ae)
- fix(kk): retry xhs points whose truncation keeps length (5c894c74)
- fix(kk): pass the duration budget to daily-script and pin the safety-judge output path (5b25b0d4)
- fix(voice-gen): make the verify-retry budget configurable (9f80d6c6)
- fix(kk): bundle manifest-declared readiness probes at staging (5c18dd27)
- fix(kk): run the daily voice cron on hosted Gemini TTS and keep unattended safety escalations from halting it (532006c8)
- fix(kk): bundle manifest-declared readiness probes at staging (f1ad1986)
- fix(kk): keep the voice2 script inside the pre-spend budget (3330fd2e)
- fix(review): reject mismatched probe verdicts and triage runtime defects (a6c4f721)

### Changed

- docs(tasks): record 0212 dogfood PASS and 0251 fix evidence (79c698d6)
- docs(tasks): re-anchor evidence tables and clarify voice2 xhs retry comment (38273ba2)
- chore(git): land runall feature:G11 batch — 0250 voice2 stage-contract tests, 0251 xhs overflow retry (f7fb7554)
- docs(tasks): updat tasks after refinment (c6202f12)
- docs(tasks): add 0250 and 0251 voice2 backlog tasks (c0d19166)

<!--
Verification (2026-10-10, sp-dev-changelog): HIGH
- Coverage: 19 bullets = 19 commits in the exact range @gobing-ai/knowledge-kit-v0.0.34..3a07088d, each short
  hash exactly once, no bullet without a commit and no commit without a bullet
  (`git rev-list --count @gobing-ai/knowledge-kit-v0.0.34..3a07088d` -> 19). The tip is pinned to the commit
  BEFORE this changelog entry, so the count stays checkable after the entry lands (HEAD is deliberately not
  the range end). Two commits in the range share one subject — `f1ad1986` and `5c18dd27`, both
  "bundle manifest-declared readiness probes at staging" — and each carries its own bullet, one per commit.
- Mapping: feat->Added 3, fix->Fixed 11, docs+chore->Changed 5 (3+11+5 = 19). The header carries the
  operator-supplied `--version 0.0.35`. No release was cut and no tag exists for it, and
  `apps/cli/package.json:3` still reads 0.0.34, so this section names a planned version, not a published
  artifact.
- Source citations for API and library behavior claims (verified against the merged tree at line level):
  - hosted-TTS verify retries are budgeted by `VOICEBOX_MAX_VERIFY_ATTEMPTS`, default 2:
    plugins/generations/voice-gen/src/index.ts:220
  - the article's canonical episode title is `每日AI乱炖 · YYYY-MM-DD`:
    plugins/generations/daily-article-gen/src/index.ts:111
  - the voicescript default title derives that same date-only string:
    plugins/generations/dailynews-gen/src/script-builder.ts:373
  - the 选题边界 note is stripped from the published body and its ids move to `metadata.excludedIds`
    (regex at plugins/generations/daily-article-gen/src/index.ts:151, stripper at
    plugins/generations/daily-article-gen/src/index.ts:154, id hand-off at
    plugins/generations/daily-article-gen/src/index.ts:190)
  - the show-notes stage filters on `metadata.excludedIds` instead of re-parsing the note:
    plugins/kk/scripts/daily-stages.ts:1842
  - WeChat 文章 settings ride `metadata.wechatmp` — reward at plugins/kk/scripts/daily-stages.ts:1182,
    claimSource at plugins/kk/scripts/daily-stages.ts:1187, coverSource at
    plugins/kk/scripts/daily-stages.ts:1190, originalUrl at plugins/kk/scripts/daily-stages.ts:1191
  - the editor's 作者 field is filled from `metadata.wechatmp.author`:
    plugins/publishings/wechatmp-pub/src/flow.ts:733
  - the cover defaults to 从图片库选择: plugins/publishings/wechatmp-pub/src/flow.ts:557
  - the audio material is uploaded when the 素材库 holds no same-title entry:
    plugins/publishings/wechatmp-pub/src/flow.ts:1002
  - each settings row opens from its own row control (plugins/publishings/wechatmp-pub/src/enrich.ts:26)
    and 创作来源 takes the operator's stance text (plugins/publishings/wechatmp-pub/src/enrich.ts:174)
  - the MP 合集 is 每日AI资讯 in both workflows: plugins/kk/workflows/kk-daily-ai-voice.yaml:85,
    plugins/kk/workflows/kk-daily-ai-voice2.yaml:53
  - the voice2 safety judge names its verdict path prefix:
    plugins/kk/workflows/kk-daily-safety.yaml:76
  - voice1's `daily-script` receives the duration budget:
    plugins/kk/workflows/kk-daily-ai-voice.yaml:313
  - the daily voice job runs voice2 at 04:30: .spur/config.yaml:86, .spur/config.yaml:110
- Regression evidence (checks that fail without the cited behaviour):
  plugins/generations/daily-article-gen/tests/daily-article-gen.test.ts:191,
  plugins/generations/dailynews-gen/tests/dailynews-gen.test.ts:145,
  plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:1100,
  plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts:1135,
  apps/cli/tests/voice2-dag.test.ts:641
- Confidence: HIGH — coverage and mapping reconcile against `git log` for the range, and every behaviour
  claim above cites the shipped source at line level. Deliberately NOT claimed: no release, tag or version
  bump (`apps/cli/package.json:3` still reads 0.0.34); the WeChat MP selector set for the audio-upload form,
  the 图片库 cover picker and the settings dialogs is fixture-tested but NOT yet verified against the live
  console, so the first live draft run is the outstanding evidence; and bun's per-file `coverageThreshold`
  behaviour (`bunfig.toml:10`) is an observation from one local experiment, not upstream documentation.
-->

## [0.0.34] - 2026-10-09

### Added

- feat(rules): keep the confidence level's proof in the durable verdict (1156) (525b2abd)
- feat(rules): verify the confidence level in task and feature records (cd22731d)
- feat(kk): let the workflow's episode window drive the pre-spend estimate (aae1f994)
- feat(kk): synthesize voice2 episode sections and join them (0237) (0772e7e0)
- feat(rules): fail dead run-scoped evidence citations (0247) (31f62375)
- feat(kk): pair each XHS note image with its text and upload the episode podcast note (0235, 0236) (90e45811)
- feat(store): dev-runall feature:G32 batch writes (0230, 0239, 0240, 0242) (902f78ae)
- feat(store): kk store v2 — schema, labels, facts, selections, decisions (b5984ed3)

### Fixed

- fix(rules): pin the scratch-citation fixture to the pre-repair revision (90d348e0)
- fix(kk): retry voice2 agent producers two tiers above the primary (a3b93c43)
- fix(kk): refuse a non-numeric episode window before synthesis (2705087e)
- fix(kk): guard the voice2 authoring agents on their own output (07897fa8)
- fix(kk): repair the plan envelope and the voice-rate calibration (0237, 0238) (d3fb9941)
- fix(kk): bound voice2 agent.run recovery and add the missing plan edges (0238) (ca4bc94f)
- fix(kk): name and gate every daily XHS note entry (0235, 0236) (4102168d)
- fix(kk-store): declare drizzle-orm as a direct dependency (e95f4244)
- fix(kk-store): stop the test suite and the daily probe migrating the live store (fa3ff1af)
- fix(kk): scaffold locales from the surfdash publish result (2061e964)
- fix(image-gen): stop prompting MiniMax for poster-style text (18af1f53)
- fix(kk): rework the daily voice2 disclosure and content path (011a4254)

### Changed

- test(kk): keep workflow runs' spur rows in the temp workspace (b029ebb6)
- chore(project): upgrade .gitignore (ad8faf80)
- docs(feature): update features after implementation (02da474b)
- docs(design): correct the superseded xhs_enabled clause (0247 wrap) (8ad16f8f)
- docs(tasks): close 0238 with the ac5-live-16 evidence (0237, 0238) (dcc5f15d)
- docs(tasks): correct the auto-appended live-run summaries (0238) (d61caff7)
- docs(tasks): record the voicebox-only rule and the kk-resolution hazard (0238) (92d17d8a)
- docs(tasks): record the live voice2 verification evidence (0237, 0238) (97768efa)
- build(plugins): keep a plugin's local .venv out of the bundle (a320162c)
- chore(project): upgrade project dependencies (f1ed5752)
- docs(tasks): add new tasks (4491347d)
- docs(project): close out G32 and propose the E94 publish channels (a54c1f6d)
- docs(tasks): re-verify G32 batch 0225-0242 and re-point stale anchors (4524f2d0)
- docs(changelog): re-earn the Unreleased block and capture the close-out learnings (09ab41d6)
- docs(tasks): updat tasks after verification (8f861bfa)
- docs(tasks): close 0242 — global kk upgraded, live store repaired, collector green (99623957)
- docs(changelog): close the G32 batch with an earned HIGH confidence level (a55aef75)
- chore(wrap): capture the G32 store-v2 batch learnings (0230, 0239, 0240) (e75232ff)
- docs(adr): ADR-025 amendment, one XHS visit may compose several notes (fcae1614)
- docs(tasks): refine 0235-0238 to implementation-ready and pin 0242's migrator (3034adc4)
- chore(project): add new scheduled job kk-collect (6dcc73fa)
- docs(tasks): refine remaining G32 tasks to implementation-ready (f0f6cb25)
- docs(tasks): bind 0241's ACs with command evidence and close it clean (4a7db505)
- docs(tasks): fill 0240/0241/0242 and close the incident record (c6b6a1cc)
- chore(tasks): promote 0239 (consolidated store-v2 residuals) to todo (40eb3eb3)
- chore(tasks): consolidate the store-v2 residuals and clear the last WBS collisions (27777998)
- chore(tasks): file 0238 for the daily DAG's agent.run artifact failures (b56fd503)
- docs(kk): correct the stale catalog-version prose and the 0230 config anchors (7c35e0dc)
- chore(wrap): capture the G32 batch learnings and the incident resolution (441df601)
- chore(tasks): G32 corpus — 0225–0229 done, 0230 failed, residuals filed (60d87b95)
- docs: record the store v2 cut-over (b8bf4e24)
- docs(kk): file G12 XHS notes and the G13 speech plan (5c6982a1)
- docs(store): plan the kk-collect store v2 cut-over (0f695d7d)

## [Unreleased]

### Added

- feat(store): kk store v2 — schema, labels, facts, selections, decisions (b5984ed3)
- feat(store): dev-runall feature:G32 batch writes — 0230, 0239, 0240, 0242 (902f78ae)

### Fixed

- fix(kk-store): stop the test suite and the daily probe migrating the live store (fa3ff1af)
- fix(kk): scaffold locales from the surfdash publish result (2061e964)
- fix(image-gen): stop prompting MiniMax for poster-style text (18af1f53)
- fix(kk): rework the daily voice2 disclosure and content path (011a4254)

### Changed

- docs(tasks): close 0242 — global kk upgraded, live store repaired, collector green (99623957)
- docs(changelog): close the G32 batch with an earned HIGH confidence level (a55aef75)
- docs: record the store v2 cut-over (b8bf4e24)
- docs(store): plan the kk-collect store v2 cut-over (0f695d7d)
- docs(kk): file G12 XHS notes and the G13 speech plan (5c6982a1)
- chore(tasks): G32 corpus — 0225–0229 done, 0230 failed, residuals filed (60d87b95)
- chore(wrap): capture the G32 batch learnings and the incident resolution (441df601)
- docs(kk): correct the stale catalog-version prose and the 0230 config anchors (7c35e0dc)
- chore(tasks): file 0238 for the daily DAG's agent.run artifact failures (b56fd503)
- chore(tasks): consolidate the store-v2 residuals and clear the last WBS collisions (27777998)
- chore(tasks): promote 0239 (consolidated store-v2 residuals) to todo (40eb3eb3)
- docs(tasks): fill 0240/0241/0242 and close the incident record (c6b6a1cc)
- docs(tasks): bind 0241's ACs with command evidence and close it clean (4a7db505)
- docs(tasks): refine remaining G32 tasks to implementation-ready (f0f6cb25)
- chore(project): add new scheduled job kk-collect (6dcc73fa)
- docs(tasks): refine 0235-0238 to implementation-ready and pin 0242's migrator (3034adc4)
- docs(adr): ADR-025 amendment, one XHS visit may compose several notes (fcae1614)
- chore(wrap): capture the G32 store-v2 batch learnings — 0230, 0239, 0240 (e75232ff)

<!--
Verification (2026-10-09, sp-dev-changelog): HIGH
- Coverage: 24 bullets = 24 commits in the exact range @gobing-ai/knowledge-kit-v0.0.33..99623957, each short
  hash exactly once, no bullet without a commit and no commit without a bullet
  (`git rev-list --count @gobing-ai/knowledge-kit-v0.0.33..99623957` -> 24). The tip is pinned to the commit
  BEFORE this changelog entry: the entry's own commit is excluded by construction, so the count stays
  checkable after it lands (HEAD is deliberately not the range end).
- Mapping: feat->Added 2, fix->Fixed 4, docs+chore->Changed 18 (2+4+18 = 24). The header is `[Unreleased]`: no
  version bump and no tag is claimed, because `apps/cli/package.json:3` still reads 0.0.33 and no release was cut.
- Source citations for API and library behavior claims (verified against the merged tree at line level):
  - store v2 labels observation identity: packages/kk-store/src/migrations.ts:161 (labels_observation_unique)
  - store v2 typed item facts: packages/kk-store/src/schema/items.ts:30, apps/cli/src/commands/store.ts:661
  - `0003_store_v2` episode_usage copy is collision-safe and deterministic (0239 R1):
    packages/kk-store/src/migrations.ts:183
  - schema-skew guard refuses a store newer than the binary (0242 R1): packages/kk-store/src/migrations.ts:312
  - a read-only open never migrates the store it reads (0242 R6): packages/kk-store/src/db.ts:66,
    apps/cli/src/commands/daily.ts:140
  - a score answer is a level position rounded to the nearest level, exact answer kept in raw_value (0240 R1):
    apps/cli/src/commands/store.ts:667-668
  - refused answers are counted per decision@maker in the label verdict (0240 R2):
    apps/cli/src/commands/store.ts:1052
  - mixed-script titles tokenize at the script boundary (0239 R5): packages/kk-store/src/story.ts:51
  - topic-scoped story exclusion rides the profile query (0228): packages/kk-store/src/dao/items.ts:441
  - decision catalog and per-decision maker routing: plugins/kk/decisions/kk-items.yaml:144, .spur/config.yaml:174
- Confidence: HIGH — coverage and mapping reconcile against `git log` for the range, and every behaviour claim
  above cites the shipped source at line level. Three claims are deliberately NOT made: no version, tag or
  release is asserted for this section (`apps/cli/package.json:3` still reads 0.0.33); no release was cut
  after the repair, so the global `kk` is still a `bun link` into this tree rather than a published artifact;
  and the G32 feature-scoped verification receipt is not claimed — it is `RUNNING` from an interrupted pass
  at `.spur/memory/evidence/G32-feature-verification.json`.
-->

## [0.0.33] - 2026-10-08

### Added

- feat(store): configure decision maker via .spur/config.yaml (82daa898)
- feat(store): source_counts in collect_runs and consult usage in label verdict (515b7b39)
- feat(kk): move publish completeness snapshot to terminal stage (0220) (94064ad8)
- feat(kk): opt daily XHS render into image-gen vendor fallback (0219) (0edcabb1)
- feat(kk): collect 6-hourly at fixed 04/10/16/22 local times (ee6ac814)
- feat: voice2 rollout — ledger cutover-check, dogfood fixes, docs sync (0212) (33b22874)
- feat(kk): 0211 R7 — move voice2-touched daily-* stages into plugins/kk/scripts/daily-stages.ts (852f5b0c)
- feat: require HIGH|MEDIUM|LOW report confidence on disposition-contract safety reports (ADR-033 R5) (7bd35596)
- feat(publish-harness): default kk browser launcher and headed channel checks (task 0214) (b6b623aa)
- feat(kk): add plugin check/login readiness probes (ADR-032, task 0215) (84380115)
- feat: narrow daily safety-gate escalate trigger to disposition:"escalate" findings (ce864ed2)
- feat(kk-store): HIGH|MEDIUM|LOW confidence on the kk-collect label surface (task 0213) (7552b050)
- feat(kk-store): topic profiles + `kk store extract|mark-used` (task 0210) (63911a07)
- feat(kk-decisions): decision catalog + `kk store label` heuristic-first labeling (task 0209) (c1a014e5)
- feat(kk-collect): standalone 4-hourly collection workflow (task 0208) (e10302b9)
- feat(ledger): add `kk ledger append|sync` — per-workflow run ledger (task 0207) (75a7c5bb)
- feat(e91): tasks 0191-0192 done — infoq/juejin dogfood with headed-only session gates (df825e45)
- feat(kk-store): add the kk SQLite store and the `kk store migrate` verb (4e3f349d)
- feat(kk): confidence-gated verdicts in web-automation verify gate (6cd63af4)
- feat(kk): web-automation skill + dual-workflow-engine design (a54f35d2)
- feat(e92): close tasks 0200-0205 with PASS verdicts; feature E92 done (8a45760e)
- feat(sp): task 0200 wechatmp attended items resolved — verdict upgraded PARTIAL→PASS (db2baf5f)
- feat(sp): task 0204 x publish console discovery — measured walk, draft-save proven (76ce3f72)
- feat(sp): task 0203 substack publish console discovery — measured walk, draft-save proven (d58046e9)
- feat(sp): task 0202 juejin publish console discovery — measured walk, draft-save proven (c4880e73)
- feat(sp): task 0201 infoq publish console discovery — measured walk, login + draft-save proven (11bcf9ce)
- feat(sp): task 0205 declared mode operations with named pre-browser refusal (635234ba)
- feat(sp): tasks 0203 0204 substack/x discovery blocked on missing profiles, blockers recorded (e5ccf912)
- feat(sp): task 0202 juejin discovery blocked at expired session, blocker recorded (4502a5d7)
- feat(sp): task 0201 infoq discovery blocked at expired session, blocker recorded (a8673a05)
- feat(sp): task 0200 wechatmp console re-measurement, draft signals and drift deltas (259450e4)
- feat(sp): task 0199 xhs publish console per-mode discovery with recorded UI drift (3451f46a)

### Fixed

- fix(image-gen): loopback font serving and deadline for chromium compose (8a76919b)
- fix(kk): add kk-collect collect-prepare stage, pass composition lint (84cd8cd0)
- fix(kk): read ledger sync summaries for the newest missing run only (6cee336f)
- fix(kk): stage output via echo targets, progress to stderr (0218) (ffae1a8b)
- fix: de-flake kk-itc dry-run walk tests with --no-log (0218) (d3c0ebe6)
- fix(e91): x article title mounts via display-div click; cover attaches through crop-dialog Apply (measured 2026-10-07) (f5b2926f)
- fix(e91): substack editorUrl uses bare /publish/post route (draft URL rewrite measured 2026-10-07) (b6417b8e)
- fix(kk): ledger refuses non-stem workflow names (path-traversal guard) (d0252bc0)
- fix(kk-collect): keep the label guard under spur's composition-lint limit (cde44526)
- fix(kk): gate-rule compliance for branch-exposed commands (store, daily) (c8ab8179)
- fix(cli): show a probe's own error detail in kk plugin check (76ce9b5f)
- fix(publishings): end probe exit-2 paths with an ADR-032 error verdict (b8a4ae71)
- fix(kk): keep headed-login cookies through headless channel checks (191937f6)
- fix(kk-daily-ai-voice): voicebox fallback when gemini quota probe fails (7fd290b4)
- fix(kk-daily-ai-voice): version-stamp the kk binary each run (2efeed1d)

### Changed

- docs(tasks): update 0212 re-verify evidence and set 0222 feature id (659feb3a)
- docs(context): record 0219 and 0220 wrapup learnings (0e10f4e7)
- docs(task): record completion for task 0220 (d567aac7)
- test(cli): add daily prepare formatRunDate coverage test (0220) (7ab7aaf7)
- docs(task): record completion for task 0219 (6221d553)
- docs(0212): record post-merge evidence notes (155df7b1)
- chore(context): append 0212 voice2-rollout learnings and pitfalls (7c612fa9)
- chore: merge sp/run-0212-e7d51f81 — voice2 rollout, ledger cutover-check, docs sync (0212) (043f4813)
- docs(tasks): capture stub issues 0222-0224 (unrefined, excluded from runall batch) (906fdd14)
- chore(0212): task record — verdict PASS, review findings table, plan checklist, solution backfill (07559468)
- docs(tasks): updat tasks after refinment (7e5e7351)
- docs: record sync-first ledger contract and re-point collect anchors (73b094ce)
- docs(tasks): updat tasks after verification (6a8ddc90)
- docs(tasks): updat tasks after verification (d9db69d9)
- test: unset SPUR_EXPECTED_DEFINITION_DIGEST in spawned workflow envs (75abc5aa)
- docs(e91): fold measured dogfood flows into design; feature done (053fa02a)
- refactor(e91): xhs reuses the shared harness waitUntil poll (0184) (4df9a442)
- test: make feature G's workflow-tree rules executable (0221) (739a3a4d)
- chore(spur): feature index update for G2 active (0218) (5d9c1410)
- chore(spur): task 0218 lifecycle corpus updates (feature G2 active, task history) (80869398)
- chore(e91): record wrap learnings; feature transition to done (361f1911)
- docs(e91): fold 0194 measured x-article title/cover contract into UI discovery (baa03aeb)
- chore(spur): record 0193 substack-pub dogfood pipeline sections (bf931846)
- docs(tasks): record task 0217 re-verification (PASS after fix pass) (14f9db94)
- test(store-docs): fail cleanly when the G31 feature file is missing (0217) (60dd476a)
- test(store-docs): drop hard-coded 0213 from the G31 status case; document the agreement invariant (0217) (4a520691)
- docs(tasks): record task 0217 verification and completion (e34b4561)
- chore: merge sp/0211-daily-voice2 — task 0211 done (DAG daily workflow, R7 plugin-owned stages) (5a054ea1)
- docs(tasks): updat tasks after verification (63044904)
- chore(kk): 0211 — record R7 solution, verify PASS, close task done (65e61d66)
- docs(G31): re-verify tasks 0206, 0208-0210 and 0213 (b27998dd)
- docs(G31): record the real feature status and a durable confidence inventory (6325c984)
- chore(context): append session memory log entry (bd72ded9)
- docs(E93): re-verify both tasks and close the feature (e17e68ab)
- chore(project): upgrade project dependencies (dfad707a)
- docs(e91): drop pasted task-0192 AC triple (duplicate AC3 scenario name) (2bb6051a)
- docs(tasks): updat tasks after verification (13681b7f)
- docs(E92): re-verify all seven tasks; close stale discovery-doc gaps (73949cc7)
- docs(tasks): updat tasks after refinment (ac22c851)
- chore(0211): park the partial 0211 implementation (UNVERIFIED, R7 incomplete) (9ed42dab)
- docs(tasks): point task 0211 at its parked partial branch (65f875b5)
- docs: record stale kk-install pitfall (bun link apps/cli) (e1c0701d)
- docs(tasks): refine 0217 and 0218 to todo (0b70da01)
- docs(kk): close 0216 — all six channels verified on the probe contract (94b9e527)
- docs(tasks): file 0217 and 0218 from the G31 batch session findings (c95f8cf5)
- chore(integration): merge sp/runall-g31-d3b771 onto main (889e8064)
- docs(memory): update memory (d9b0614e)
- docs: record 2026-10-07 robin-news voice death and renewal in gemini-tts runbook (e9e67c73)
- docs(kk): record task 0214 — launcher channel/steal fix corpus (9d89e661)
- docs(kk): plan the plugin check/login readiness probe (adr-032, e93) (39784a01)
- docs(tasks): updat tasks after refinment (77da04ff)
- chore(0206): record task 0206 done — kk-store verified and certified (90fb9117)
- test(kk-daily-ai-voice): expect quota-probe call in R5 plugin call log (17359a22)
- test(kk-daily-ai-voice): expect the gemini quota-probe render in the plugin call log (82875eab)
- docs(features): require HIGH|MEDIUM|LOW confidence on kk-collect and voice2 verdicts (c86a11c2)
- docs(sp): repurpose root G as the kk workflows parent; plan store + DAG (ad9ae1be)
- docs(sp): memory — E92 final close + L4 scenario-matcher learnings (8be647fe)
- docs(features): re-id feature Q as E92 under E9 (publish-channel UI fidelity) (9943fa4b)
<!--
Verification (2026-10-08, sp-dev-changelog): HIGH
- Coverage: 105 bullets = 105 commits in @gobing-ai/knowledge-kit-v0.0.32..HEAD, each short hash exactly once.
- Mapping: feat->Added 32, fix->Fixed 15, refactor+docs+chore+test->Changed 58. Header [0.0.33] - 2026-10-08
  matches --version 0.0.33 and `date +%F`.
- Source citations for API and library behavior claims (verified against commit source at line level):
  - configure decision maker via .spur/config.yaml: apps/cli/src/commands/store.ts:1017, .spur/config.yaml:162 (82daa898)
  - source_counts in collect_runs and consult usage in label verdict: apps/cli/src/commands/store.ts:245, :890 (515b7b39)
  - collect 6-hourly at fixed 04/10/16/22: plugins/kk/schedules/launchd.plist.tmpl:35, plugins/kk/schedules/cron.tmpl:13 (ee6ac814)
  - publish completeness snapshot moved to terminal stage: plugins/kk/workflows/kk-daily-ai-voice2.yaml:591 (94064ad8)
  - daily XHS render opted into image-gen vendor fallback: plugins/kk/scripts/daily-stages.ts:266 (0edcabb1)
  - daily-* stage handlers moved into plugins/kk/scripts/daily-stages.ts: plugins/kk/scripts/daily-stages.ts:7 (852f5b0c)
  - plugin check/login readiness probes (ADR-032): apps/cli/src/commands/plugin.ts:351, :361 (84380115)
  - HIGH|MEDIUM|LOW confidence on kk-collect label surface: apps/cli/src/commands/store.ts:348 (7552b050)
  - topic profiles + `kk store extract|mark-used`: apps/cli/src/commands/store.ts:914, :936 (63911a07)
  - decision catalog + `kk store label` heuristic-first labeling: apps/cli/src/commands/store.ts:721, plugins/kk/decisions/kk-items.yaml:1 (c1a014e5)
  - standalone collection workflow: plugins/kk/workflows/kk-collect.yaml:1 (e10302b9)
  - `kk ledger append|sync` per-workflow run ledger: apps/cli/src/commands/ledger.ts:215, :225 (75a7c5bb)
  - SQLite store and `kk store migrate`: apps/cli/src/commands/store.ts:47, packages/kk-store/src/migrations.ts:1 (4e3f349d)
  - default kk browser launcher and headed channel checks: packages/publish-harness/src/browser.ts:21 (b6b623aa)
  - loopback font serving and deadline for chromium compose: plugins/generations/image-gen/src/compose/chromium.ts:16, :68 (8a76919b)
  - kk-collect collect-prepare stage: plugins/kk/scripts/kk-workflow-stages.ts:35 (84cd8cd0)
  - ledger sync newest missing run selection: apps/cli/src/commands/ledger.ts:192 (6cee336f)
  - stage output via echo targets, progress to stderr: apps/cli/src/commands/stage.ts:15 (ffae1a8b)
  - ledger non-stem workflow name path-traversal guard: apps/cli/src/commands/ledger.ts:119 (d0252bc0)
  - probe error detail in kk plugin check: apps/cli/src/commands/plugin.ts:201 (76ce9b5f)
  - preserve headed-login cookies through headless channel checks: packages/publish-harness/src/browser.ts:29 (191937f6)
  - voicebox fallback on gemini quota probe failure: plugins/kk/workflows/kk-daily-ai-voice.yaml:24 (7fd290b4)
- Confidence: HIGH — coverage, mapping, and all 22 cited API behaviors verified at line level.
-->
<!-- verification: 22/22 API claims cited; confidence HIGH -->

## [0.0.32] - 2026-10-05

### Added

- feat(publishings): xhs multi-mode publish channel (ADR-029) (2f519fcb)
- feat(publishings): wechatmp multi-mode publish channel (ADR-029) (bb2fdfa3)
- feat(publishings): merge E91 browser publish channels (0183-0188) (f2e53bc9)
- feat(publishings): E91 browser publish channels on ts-browser-automation (16b7d517)
- feat(safety): adjust the drafts and exclude blocked platforms instead of failing the run (3c3923d0)

### Fixed

- fix(publishings): narrow the 草稿箱 scope back and drop the slow probe (3dce56e2)
- fix(publishings): broaden the 草稿箱 row scope and report the page URL on failure (371ea24b)
- fix(publishings): bound the MP draft-box step — navigate its route, never click (2b29cb20)
- fix(publishings): restore the MP session's localStorage half, and read the draft from 草稿箱 (6b999b0a)
- fix(plugin): enhance wechatmp (e4345e60)
- fix(plugin): enhance wechatmp (ca630448)
- fix(publishings): 一键排版 applies the layout directly — it is not an option menu (3f8b2d77)
- fix(kk-daily-ai-voice): heal the article cache pair when content.json is gone (99f492c6)
- fix(safety): never grade an unverifiable rule as a must-pass failure (85306223)
- fix(publishings): fix the E91 residuals directly and cancel their tracking tasks (5d3932de)

### Changed

- build: refresh the packaged plugin tree with the bundler (ff6dd87b)
- refactor(publishings): move the closed-shadow CDP probe into the shared harness (92a00d13)
- docs(adr): ADR-029 — a publish channel is one plugin, its types are operations (209148db)
- docs(corpus): de-obligate a deleted probe citation in task 0186 Review (e34b4dc2)
- docs(planning): feature Q + tasks 0199-0205 for publish-channel UI fidelity (ff3fdfb2)
- chore(project): upgrade project dependencies (c9c8f453)
- chore(project): update .gitignore (addb3eba)

<!--
Verification (2026-10-05, sp-dev-changelog): HIGH
- Coverage: 22 bullets = 22 commits in @gobing-ai/knowledge-kit-v0.0.31..HEAD, each short hash exactly once.
- Mapping: fix->Fixed 10, feat->Added 5, refactor+build+docs+chore->Changed 7. Header [0.0.32] - 2026-10-05
  matches --version 0.0.32 and `date +%F`.
- Confidence: HIGH — coverage and mapping reconcile against `git log` for the range; no behaviour claim beyond
  a commit summary is made in this entry.
- The level itself is earned and checked: the sourced artifacts are CHANGELOG.md:1 (this section) and the range
  `@gobing-ai/knowledge-kit-v0.0.31..HEAD`, and the contract is enforced by
  .spur/rules/structure/verification-confidence-level.sh:1 (run it by hand for file/line findings).
-->

## [0.0.31] - 2026-10-04

### Fixed

- fix(daily): keep plan headings and URL colons out of spoken copy (5a8daa83)

### Changed

- test(safety): verify the judge confidence contract on the producer side (59b9f0b0)

<!--
Verification (2026-10-04, sp-dev-changelog): HIGH
- Coverage: 2 bullets = 2 commits in @gobing-ai/knowledge-kit-v0.0.30..HEAD, each short hash exactly once.
- Mapping: fix->Fixed 1, test->Changed 1, Added/Removed/Other 0. Header [0.0.31] - 2026-10-04 matches
  --version 0.0.31 and `date +%F`.
- Source citations for behaviour claims that go beyond a commit summary (checked against the tree, not memory):
  - the gate that rejected the run: plugins/kk/scripts/validate-voicescript.ts:130 (CONTENT_SCAFFOLD_LABEL_RE),
    thrown at :175-176 for a segment that opens with a scaffold label.
  - heading strip: plugins/generations/episode-plan-gen/src/index.ts:261 (SCAFFOLD_HEADING_RE), applied per line
    in cleanBody at :266-269.
  - URL scheme colon exception: plugins/generations/dailynews-gen/src/script-builder.ts:125.
  - regression coverage: apps/cli/tests/kk-daily-ai-voice-content-quality.test.ts:135 (plan-body heading check)
    and :186 (the real daily-script stage).
  - producer-side confidence checks: plugins/kk/tests/verdict-confidence.test.ts:343 and :385; the enum this
    asserts is declared in plugins/kk/skills/content-judge/SKILL.md:33, and the reference filter compared
    against the guards is plugins/kk/skills/content-judge/references/workflow-integration.md:40.
- Confidence: HIGH — coverage and mapping reconcile against git; every behaviour claim cites a checked-in
  path:line.
-->

## [0.0.30] - 2026-10-04

### Added

- feat(executor): overlap fan-out targets instead of dispatching them in series (eb0c6bd9)
- feat(xhs): shorten the automation window from 24h to 2h (ADR-025 amendment) (69811801)
- feat(safety): require HIGH/MEDIUM/LOW confidence in every judge-verdict gate (c261d781)
- feat(safety): verify HIGH/MEDIUM/LOW confidence level on the safety-judge verdict (31c4cc2e)
- feat(daily): standing 15-20 min episode-duration gate with per-driver voice rates (d4d79f2f)
- feat(article-gen): fixed episode title AI 乱炖 · YYYY-MM-DD (fdb25538)
- feat(qc): episode floor backfills importance-only rejects on thin news days (a690cc58)
- feat(kk): quarantine judge-blocked drafts so a blocked run cannot stale-replay (2fef4adb)
- feat(image-gen): honour declared preset canvas on capable providers and record delivered size (0182) (95138490)

### Fixed

- fix(daily): report publish-tail completeness so a skipped channel cannot hide (59f7df5f)
- fix(safety): fail itc-report when a PASS carries no valid confidence (ef06cfab)
- fix(safety): stamp a confidence level in the publish-prep test fixture (57f80049)
- fix(daily): keep workflow prompts under the ADR-115 cap and repair duration-gate fixtures (92472142)
- fix(daily): match prefixed doc ids in show-note exclusions (73311e6b)
- fix(cli): reap timeout grandchildren via process-group kill, not pgrep alone (7e08ef24)
- fix(daily): ban source-free degree words in article/script prompts (judge claims warn) (4860e9e2)
- fix(daily): filter boundary-excluded docs from article references and show notes (9acd5103)
- fix(daily): propagate boundary-excluded docs from plan to script gate (c250c377)

### Changed

- refactor(plugins): drop vendored sp scripts for the installed pinned verifier (0175) (53c498f7)
- test(safety): cover TS verdict readers in the confidence consumer scan (721ce476)
- test(safety): execute the real judge guards against the confidence contract (1468cab1)
- test(image-gen): verify PresetSource.confidence enum (high/medium/low) (31865d43)
- chore(merge): integrate 0175 vendored-script removal into main (ba3a2c81)
- docs(tasks): updat tasks after refinment (6a51da50)
- docs(wrap): 0182 wrap-up — doc-sync, learnings, metrics, feature status (c81118bf)

<!--
Verification (2026-10-04, sp-dev-changelog): HIGH
- Coverage: 25 bullets = 25 commits in @gobing-ai/knowledge-kit-v0.0.29..HEAD (24 non-merge + the 0175
  integration merge ba3a2c81), each short hash exactly once.
- Mapping: feat->Added 9, fix->Fixed 9, docs/test/refactor/chore(merge)->Changed 7, unrecognized->Other 0.
  Header [0.0.30] - 2026-10-04 matches --version 0.0.30 and `date +%F`.
- Source citations for behaviour claims that go beyond a commit summary (checked against the tree, not memory):
  - engine executes one node at a time (eb0c6bd9): docs/03_ARCHITECTURE.md:105; concurrency lives in
    apps/cli/src/fanout.ts:150 (`fanout()`), the same split ADR-019 made for fan-in.
  - ADR-025 window is 2 h (69811801): plugins/publishings/xhs-pub/src/automation-guard.ts:36
    (`CAP_WINDOW_MS = 2 * 60 * 60 * 1000`).
  - ADR-115 prompt cap (92472142): apps/cli/tests/kk-daily-ai-voice-workflow.test.ts:236-239 asserts the
    1000-char error tier for plan-translate/cover prompts.
  - 0175 installed-verifier migration (53c498f7, ba3a2c81): installed spur 0.3.99
    (/Users/robin/node_modules/@gobing-ai/spur/package.json), staged sp plugin 0.5.13
    (/Users/robin/.agents/scripts/sp/.superskill-stamp.json), repeatable check scripts/verify-sp-install.ts.
  - Remaining bullets cite their own diff as primary source; scopes spot-checked with `git show --stat`.
- Confidence: HIGH — coverage and mapping reconcile against git; every claim that asserts installed
  tool/library behaviour cites an installed path or a checked-in file, none rests on recollection.
-->

## [0.0.29] - 2026-10-02

### Added

- feat(kk): render daily XHS cards via composer with text-free prompts (F616 0181) (efa68094)
- feat(image-gen): deterministic Chromium text-card composer and text-free guard (F616 0180, 0181) (c810df18)
- feat(kk): gate every publishing run on a content-safety verdict (6800198d)
- feat(podcast-pub): add a footerNote option to show notes (0812ec02)
- feat(generations): disclose AI production in article and podcast output (46ae1e2d)
- feat(kk): reposition daily AI content as AI 乱炖 and harden publication review (23fa8950)

### Fixed

- fix(test): silence test console leaks; report image-gen E2E skips honestly (9affbe4e)
- fix(test): stop bun test discovery from matching gitignored vendors; raise per-test timeout (5185e072)
- fix(kk): match boundary keywords at word starts and judge dates by local day (0ce4633f)

### Changed

- chore: gitignore spur context freshness cache (1ea18396)
- chore(spur): ignore .spur/memory/runs; record F616 close-out learnings (f6b84d04)
- docs(tasks): record 0181 dogfood evidence; close feature F616 (dae079b6)
- docs(tasks): updat tasks after verification (2fe18b57)
- docs(tasks): record task 0189 verify verdict PARTIAL with re-anchored evidence (1e6b3c3d)
- docs(content-safety): harden injection stance and verify Apple Podcasts rules (0a13ac24)
- docs(tasks): updat tasks after refinment (3df3fde6)
- docs(tasks): updat tasks after refinment (be1aeda5)
- docs(tasks): updat tasks after refinment (f770e5ae)
- docs: add task 0189 to reposition daily AI content as AI乱炖 (3afb031f)
- docs: add E91 task batch 0183-0188 for browser publish channels (9b63a23a)
- docs: add feature E91 browser publish channels on ts-browser-automation (ef837f05)
- docs: add ADR-027 and browser-publish-channels design satellite (a1442ded)

<!--
Verification (2026-10-02, sp-dev-changelog): HIGH
- Coverage: 22 bullets = 22 commits in v0.0.28..HEAD, each short hash exactly once.
- Mapping: feat→Added 6, fix→Fixed 3, docs/chore→Changed 13, unrecognized→Other 0. Header version/date match --version 0.0.29.
- Source citations for API/library claims (verified against installed bun 1.3.14, not docs-from-memory):
  - `bun test --path-ignore-patterns` / `--timeout`: `bun test --help`, bun 1.3.14 (both flags present, exact wording matches usage in the test script).
  - `test.skipIf(condition): Test<T>`: node_modules/.bun/bun-types@1.3.14/node_modules/bun-types/test.d.ts:538 — installed types match the runtime version.
  - Chromium composer + text-free guard (c810df18): plugins/generations/image-gen/src/compose/card.ts:100 (`assertTextFreePrompt`), :145 (`cardHtml`, fixed-px safe-area typesetting); driver in src/compose/chromium.ts (same commit).
  - Content-safety verdict gate (6800198d): plugins/kk/scripts/kk-workflow-stages.ts:1578 reads `safety-judge_verdict.json`.
  - footerNote (0812ec02): plugins/publishings/podcast-pub/src/show-notes.ts:272,360; env wiring src/index.ts:142 (`PODCAST_PUB_FOOTER_NOTE`).
  - Remaining bullets cite their own diff as primary source; summary scope spot-checked against `git show --stat` (46ae1e2d, 0ce4633f, 23fa8950, efa68094).
- Confidence: HIGH — external-API claims verified against the installed toolchain; local behavioral claims cite file:line in the shipped source; no claim rests on unverified recollection.
-->

## [0.0.26] - 2026-09-29

### Added

- feat(wechatmp): wire WeChat MP draft target into the daily workflow (9958875a)
- feat(kk): best-practice defaults for daily-voice drivers (operator 09-29) (4adcf241)

### Changed

- refactor(wechatmp-pub): drive the WeChat MP console via ts-browser-automation (099110f5)
- refactor(kk): renumber daily-voice workspace stage dirs to unique tens (1b7bfdbd)

### Fixed

- fix(voice-gen): encode MP3 as CBR 64k instead of VBR q2 (855b1a9d)
- fix(kk): anchor the 标签 metadata-tail gate to the segment end (2c5fe9c7)

## [0.0.24] - 2026-09-28

### Added

- feat(kk-daily-ai-voice): add the xhs card target to the daily run (105b3d36)
- feat(xhs-pub): add a session preflight and 24h automation caps (4a13a5aa)
- feat(xhs-pub): migrate launcher to @gobing-ai/ts-browser-automation (0177) (35f045cd)
- feat(e61): apple podcasts compliance — mp3 default, apple-audio mime guard, channel checklist (4d6995bc)
- feat(image-gen): runtime provider fallback for image generation (16d985e3)
- feat(xhs-images): source-grounded XHS card-series skill with xhs-card/xhs-knowledge presets (E8 0168) (babcf9b5)
- feat(xhs-pub): publish ordered XHS card images as real draft or live post (a802b05c)
- feat(image-gen): validate illustration anchor plan pre-provider (974d24ae)
- feat(kk): render daily cover through pinned daily-news presets (0163) (e46a5596)
- feat(kk): wire script-write agent step into kk-daily-ai-voice (0162) (e059173a)
- feat(dailynews-gen): build VoiceScript from validated script plan (0161) (0b848fa7)
- feat(gemini-tts): GEMINI_TTS_STYLE pins one persona style across segments (b49997b1)

### Fixed

- fix(sp): accept failed-check terminal reason in verification gate (497ce4d9)
- fix(cli): resolve kk stage runner by entry identity (0178) (e75d4674)
- fix(xhs-pub): pin fake saved timestamp and add minute-boundary regression test (3535aca5)
- fix(xhs-pub): close browser context when page setup fails (daf913c6)
- fix(kk-workflow-stages): join the daily intro from the raw render, not mp3Path (bf3339fe)
- fix(xhs-pub): confirm a live publish from the console URL marker (0174 R5) (e1b3bdd8)
- fix(xhs-pub): confirm drafts only from a pre-entry baseline delta (0174 review P2) (462cd7b7)
- fix(xhs-pub): follow the live creator console — tab gate, hidden input, TipTap typing, CDP-located shadow submit (0174) (74ae6706)
- fix(rules): exempt type-only imports from shipped-script-isolation (690cd24f)
- fix(sp): keep vendored inline-run-setup node-builtin-only (5b438a48)
- fix(xhs-pub): address review P0/P1 — set-level thumbnail count, named post-open failure Results, T3 doc sync (7c7d51cb)
- fix(gemini-tts): fail loud on multi-hour quota retry-after; deadline network phases (a16fa30b)
- fix(docs): close F613 gherkin fence and link tasks 0161/0162 to the feature (ed1c862d)
- fix: en surfdash URLs drop the /en prefix (localePathPrefix contract) (1fd63a46)
- fix: strip SPUR_EXPECTED_DEFINITION_DIGEST at the nested-spur boundary (2aa2ea82)

### Changed

- test(cli): harden stage resolver fixtures and compiled assertions (d63005cb)
- test(e61): daily-intro regression net + disposition E61 re-verify residuals (a183ab06)
- test(xhs-pub): remove the scratch tree after the run (525d35c5)
- test(xhs-pub): editor appears at upload, and in-viewport selection fails loud without a viewport (0174 review advisories) (6543abe8)
- test(xhs-pub): pin the counter-path draft confirmation (0174 review P2) (7c28a89a)

### Other

- docs(corpus): resync stale feature task tables (d2979e01)
- docs(corpus): file the xhs target and its two follow-ups (a8a0ba57)
- chore(dogfood): track the dogfood report index (269fc639)
- docs(0178): correct the stage boundary and record evidence (8e781092)
- chore(tasks): refine 0178 cli stage resolver spec from backlog to todo (5dc9e8c0)
- docs(0177): record re-audit solution and scenario-keyed traceability (6e32c246)
- docs(tasks): add new tasks (22245f58)
- docs: drop stale launchPersistentBrowser from publish-harness surface (0177) (bfd93b0f)
- chore(project): upgrade dependencies (b1030cd1)
- docs(e9): register reusable browser sessions in the PRD, roadmap, and feature tree (2fb560e1)
- docs: wrap E61 — sync the design surfaces to the shipped state (1221f15f)
- docs(spur): add task 0175 to remove the vendored sp plugin scripts (19ea5a3b)
- docs(e9): plan reusable browser sessions for publish channels (ee23d2ef)
- docs(e8): close E8 after live verification of draft and public paths (180ec864)
- docs(features): E61 done — Apple Podcasts compliance met on the live feed (f9cb3a13)
- docs(podcast-pub): scope the §8.3 submit gate to reality and assert enclosures (632c85a2)
- docs(tasks): 0172 done — the 2026-09-25 episode is live with an MP3 enclosure (65ffd356)
- chore(features): E8 done — live draft and live publish verified against the creator console (ac1d834a)
- docs(xhs-pub): record the measured live publish reliability + richer submit diagnostics (d1eca262)
- chore(tasks): record 0174 done (live draft verified) and refresh 0167 evidence — R4/R6 MET, live publish still pending (8947ac7b)
- docs(features): sync D6 feature status and re-record 0166 testing anchors (7c3d0663)
- chore(tasks): file 0174 (xhs-pub live UI contract) and record 0167 live-attempt evidence (8ae07900)
- chore(merge): integrate E61 batch (0170/0171/0173) into main (a996bc4a)
- chore(tasks): record 0173 done and tick R5/AC2 (26e2e131)
- chore(merge): integrate E61 batch (0170/0171/0173) into main (6478c7a3)
- chore(features): E8 active -> verifying (implementation complete, R4-R6 live-path verification pending) (42248492)
- chore(tasks): durable verdict records — 0168 PASS, 0167 PARTIAL (live XHS path operator-owned) (2be7638c)
- docs(spur): wrap E8 doc-sync — ADR-024 accepted, xhs-pub script driver, E8 verification-state caveat (a818759a)
- docs(tasks): re-key 0165 testing rows to feature D6 scenario titles (8c94d154)
- docs(features): regenerate INDEX.md after the D6 merge (168e89b6)
- chore(merge): integrate main into sp/runall-d6-4440 for D6 landing (5644b58d)
- chore(sp): re-vendor sp pipeline scripts from installed plugin (e8b07e70)
- docs(corpus): rescope E61 task 0172 to the 2026-09-25 episode (f16df541)
- chore(sp): re-vendor wrapup step scripts — add route-reason + drift-probe for wrapup-pipeline v5 (f3d51034)
- chore(wrap): feature D6 done — wrap learnings + metrics (e454e713)
- docs(corpus): plan E61 Apple Podcasts feed compliance (bb1445b5)
- docs(corpus): mark D7 image-gen anchor validation done (70b47577)
- docs(context): runall-e8-5a30 learnings for 0168 (8f3cc438)
- chore(tasks): record 0168 done — paid dogfood evidence, review P3 disposition, verdict PASS (e466049a)
- chore(xhs-images): review P3 hardening — preview consistency disclosure, provider chain, resume glob (0dba7935)
- docs(spur): record 0167 wrap learnings (df65eb51)
- chore(spur): task 0167 done — verify PASS, review OK after fixes (9fed3b70)
- chore(xhs-pub): review P2 hardening — single-query findSelector loop, accurate plugin description (2b6d7553)
- docs(tasks): re-key 0169 testing AC to feature D7 scenario titles (b3b6eb33)
- docs(tasks): record 0169 wrap, D7 sync, and status normalization (08c1ac9e)
- docs: sync authority docs to shipped state (E7, kk stage, plugin tree) (cd8dee19)
- chore(corpus): record status transitions — K wayfinder done, 0164 backlog→todo (485e433c)
- docs(corpus): retune D6 dependency graph — drop 0165→0164, gate 0166 on 0169 (74a94acd)
- docs(corpus): plan feature D7 — image-gen pre-spend anchor validation (task 0169) (d0e80d6d)
- docs(corpus): refine feature D6 — image-gen runtime fallback (tasks 0164-0166) (e7130c3a)
- docs(corpus): plan feature E8 — XHS image-card authoring and publishing (ADR-024) (480eb625)
- docs(corpus): move image-gen runtime fallback under feature D6; remove cancelled duplicate S (0e93b583)
- docs(corpus): plan feature R — image-gen runtime fallback with error classification (tasks 0164-0166) (3ff6529c)
- docs(learnings): image generation routes through kk config, not harness tools (bfd11643)
- docs(wrap): bump 04_DESIGN frontmatter to 2.32.0 after 0163; append wrap learnings (7381fa1a)
- chore(task): record 0163 verification evidence, tick AC/plan boxes, scope dogfood as operator-owned post-merge (9847f2e6)
- docs(tasks): add new tasks (ab9c09ca)
- chore(project): add the generated mjs file into the ignore list (6710c064)
- chore(project): update config template (7ac2ca95)
- chore(sp): install feature-verification workflow, steps, and bundle (11605024)
- docs(memory): update memory (570eb893)
- docs(gemini-tts): record zh consent-pair 500; en-pair is the reliable renewal path (f95ec99c)
- docs(f613): plan daily voice script feature with fixed style contract (d44505ff)
- docs: dogfood report — kk-daily-ai-voice × gemini-tts full live run (2026-09-24) (fdbe0c92)

## [0.0.23] - 2026-09-24

### Added

- feat(gemini-tts): add Gemini TTS voice generator plugin over voice-gen (46ff24f8)
- feat(gemini-tts): add voice-create CLI helper and operator runbook (F612, 0159) (efd21501)
- feat(kk-daily): wire vdriver gemini to gemini-tts and sync docs (F612, 0160) (d7c0165e)

### Changed

- refactor(voice-gen): open pipeline for sibling-plugin reuse (3d05f728)
- test: close task-0158 verification gaps (voice-gen tag override, kk-core shipped-plugin manifest) (f31cb70a)

### Other

- docs(gemini-tts): add ADR-023 and F612 feature/task corpus (1a5bff81)
- docs(tasks): record 0158 pipeline evidence (Solution/Testing/Review, Plan closed, F612 active) (70d8d1bf)
- docs(tasks): updat tasks after verification (5b84e98a)
- docs(tasks): record 0159 R4 external blocker (Google voices.create 500) and AI Studio resolution path (f88cba3e)
- docs(gemini-tts): record 0159 verification results and AI Studio README fallback (344d50bd)
- docs(tasks): record 0159 operator run completion and mark done (F612) (036f8dc2)
- docs: wrapup sync for F612 (0158-0160) — ADR vdriver amendment, derived-doc drift fixes, learnings+metrics capture (85a7e5da)

## [0.0.22] - 2026-09-24

### Fixed

- fix(plugins): harden plugin secrets, XSS, path handling and request timeouts (927d0cc3)
- fix(packages): harden kk-core kind resolution, publish-harness fakes, builtin discovery (0155) (84525673)
- fix(apps): invoke alias identity, fan-out target dedupe, fan-in plugin roots, executor hardening (0157) (29bf6447)

### Other

- docs(tasks): add new tasks (14aa8ee6)
- chore(tasks): mark 0155 done (pipeline 451D27D7-36DD-437F-9130-6A329AEFD4E3) (f6a5d441)
- docs(tasks): updat tasks after verification (5b7fb513)
- chore(tasks): mark 0157 done (pipeline 6fec4165-C6D5-47D3-9AA5-0DE61BF02AF4) (fc6287cb)
- docs: sync surface docs for the 0157 wrap-up (90ec5394)
- docs(tasks): refresh 0156 review-finding verification evidence (d17acfcb)
- docs(tasks): refresh 0157 review-finding verification evidence (1d4cc1fe)

## [0.0.21] - 2026-09-23

### Fixed

- fix(kk): make kk-itc edit-in-place states executor-conformant (write-new then swap) (a77a6f04)
- fix(kk): fail fast on out-of-contract kk-itc judge verdicts (804ea64b)

### Changed

- docs(tasks): refresh F41 verification rows from forced re-audit (93da1528)
- test(cli): silence child output leaking into the test reporter (36374dc5)

## [0.0.20] - 2026-09-19

### Fixed

- fix: strip plan-doc 标签 metadata lines before spoken script assembly (cc219c8e)
- fix(omni-voice-gen): repetition battery is transcription-only with duration corroboration (11c2f8b3)
- fix(voice): reorder daily pipeline transitions; propagate QC dip position; shared QC parity vectors (a9058b82)
- fix(rules): sanction stage executor + voicebox fd-transport sites; add stage tests (ac7e744e)

### Other

- docs(tasks): update task status after refinement (24c2794a)
- docs(tasks): update task status after refinement (6c46e5c3)

## [0.0.19] - 2026-09-18

### Added

- feat(kk): add kk stage verb for the workflow stages runner (1eb6c8d6)
- feat(kk): compose daily work_dir from works_dir + run_date (8f3ab6f1)
- feat(voice-gen): auto-start the local Voicebox server (75e5b2ff)

### Changed

- refactor(kk): rewrite kk-daily-ai-voice workflow onto kk stage (ceba9eba)

### Fixed

- fix(kk): hand ARTICLE_BODY_FILE to plugin entry as an absolute path (2d7b6d92)
- fix(scheduler): resolve work_dir date before it becomes a workflow var (95bdc59f)
- fix(kk): satisfy strict null check on prevArgv1 capture in stage test (c86337e6)

### Other

- docs(kk): sync kk stage verb, work_dir anchor protocol, voicebox auto-start (eeeebdf9)

## [0.0.17] - 2026-09-16

### Added

- feat(kk): gate voicescript content and split long fact segments (5f0b40e3)
- feat(kk): fix daily-ai-voice content quality and QC gating defects (031e6537)
- feat(kk): add kk-daily-ai-voice profile to workflow-run command (3b2174e1)

### Fixed

- fix(kk): reconcile the daily-voice qc.passed gate with the warn-only policy (bdd7bb59)
- fix(omni-voice-gen): drop inverted duration ceiling that false-flagged in-range segments (f650fd9c)

### Other

- docs(tasks): update task status after verification (968ad23c)

## [0.0.18] - 2026-09-18

### Added

- feat: news funnel audit + per-segment speech pacing (kk-daily-ai-voice review 1/2) (fa91c101)
- feat: vdriver switch, intro music, surfdash patch stage (kk-daily-ai-voice review 2/2) (91ef8bc9)
- feat: corpus composition section in run report (blended source/category funnel) (a05a852b)
- feat(publish): merge E7 leftover wt-publish harvest (470ce94c)
- feat(publish): harvest leftover wt channels as E7 plugins (89a08cf3)

### Fixed

- fix: absolutize run-report plugin env paths (plugin cwd breaks relative workDir) (e861f952)
- fix(rules): allowlist voice-gen concat.ts ffmpeg spawn (a5356bc6)
- fix(podcast-pub,stages): canonical episode URLs; fail loud on missing required inputs (7c09b306)
- fix(rules): scope user-layer env-var-hygiene out of knowledge-kit; surfdash-pub stderr via echoError (3d184b6e)
- fix(kk-daily-ai-voice): ship 2026-09-16 prod-feedback fixes (b9dd0b64)
- fix(README): add apps/cli/README.md (e85bcc0b, 0798f509, f77843db)

### Changed

- docs(tasks): update task status after verification (20c9490b)
- docs(planning): add E7 remaining-wt-publish-harvest spec (78aed387)
- chore(project): upgrade dependencies (4de0ace5)
- chore(project): update the project memory (677bb0c3)

## [0.0.16] - 2026-09-16

### Fixed

- target the CLI package in bump-ver and guard version lockstep (816e8c62)

### Other

- chore(release): declare builder.bump-ver.aggregatePackage (cb2b20d8)
- chore(project): refresh the history report snapshot (aa0bd411)

## [0.0.15] - 2026-09-15

### Added

- per-step artifact naming, redo-by-delete, inline agent default (6a4e8705)
- wire robin-news as clone profile extracted from Voicebox (24b36a3a)
- default kk-daily-ai-voice to omni-voice-gen (ADR-020 amendment) (09b9c860)

### Fixed

- resolve show-notes article URL from the surfdash publish result (d727efcd)
- delegate kk-solo-podcast stages to an owned runner so ADR-115 validate exits 0 (c1fa6393)
- repair solo-podcast shell-action schema (0130) and refresh F8 table (446fa71e)
- chunk >30s audio for ASR verification (5b370dad)
- reject free-text emotion instructs, pin profiles to OmniVoice whitelist (23bcc0dd)

### Changed

- port kk-daily-ai-voice stages to the shared ADR-115 runner (53ce3e51)
- share one ADR-115 stage runner across the kk workflows (8a5ead69)
- move voicescript sidecar scripts out of workflows dir (01cb3665)

### Other

- docs(project): capture 0137 wrap learnings (ea83b210)
- docs(kk): sync podcast-pub show-notes surface in wrapup of 0137 (61eb97a1)
- docs(tasks): update task status after refinement (ae451abc)
- docs(kk): specify task 0137 with the show-notes defect evidence and fix design (ef28e070)
- chore(project): refresh the history report snapshot (171868f8)
- docs(tasks): add new tasks (530b5e54)
- chore(project): update memory (49053c90)
- chore(sp): refresh F8 task table after batch completion (ef35f1ae)
- docs(kk): sync F8 workflow-folder surfaces and tighten resolution tests (9167f500)
- docs(sp): reopen F8 for workflow-folder and workspace-default extension (fcf4fdab)
- chore(project): add .work folder as the default output folder (9bc97f3d)
- docs: note HF_HUB_OFFLINE workaround for hub revalidation hang (4fde9eac)
- docs(CHANGELOG.md): add change log (6bfcd09e)
- chore(gate): dedupe typecheck and add build to bun run gate (95cae5ed)
- chore(config): declare empty versionCarriers (built-ins cover marketplace staleness) (f8da5015)
- chore(config): declare builder.bump-ver release knobs (values = defaults) (3d213140)

## [0.0.14] - 2026-09-14

### Added

- add --emit-format/--job for opt-in format drafting from style extraction (afb70b91)
- workflow voice_generator var + docs sync (0126) (e4d6557f)
- pipeline orchestration, verify-retry, coverage gate (0125) (4074c617)
- audio concat, loudness dip, QC audit, MP3 (0124) (87473793)
- profile registry + OmniVoice backend adapter (0123) (bdf74ae1)
- VoiceScript parse/merge/validate port with warn-and-ignore (0122) (c418f3a8)
- kk-core audio Content schema + doc/rule sync (0121) (e0862f22)
- scaffold Python generator plugin with kk contract layer (0121) (f2bb7611)
- per-source breakdown (#news by ingest source + domain counts) in run report (fdcbef7b)
- commit+push post path after publish and verify the live URL (978ea6f7)
- per-segment progress, render budget, actionable health error (01a9fc00)
- timeline show notes and sequenced publish seam (69135e49)
- run-report generator plugin, step timing seam, run-report state (562b8166)
- stamp ai-news tag on generated content (e4e5261f)
- huggingface Inference adapter from wt-image-generate (K/0116) (7e1f186b)
- port all baoyu provider adapters to wire-speaking factories (K/0115) (ebd8c320)
- daily-ai-voice cover state re-cut to kk:image-authoring (N/0113) (68969534)

### Fixed

- raise EXCLUDE test timeout to 30s (default 5s flakes) (51e1f731)
- treat already-committed post as publish success (idempotent retry) (d0d7c605)
- scan both CLI streams so stdout-only 401s trigger the token hint (93d6b55f)
- route fs through bytes seam, echoError warning; gate exemptions for codex-cli/google CLI transports (901d60ea)
- cover contract follows elected provider ext (minimax jpg), sips-normalize to canonical png (8b6549c4)

### Other

- docs: wrapup F611 — ADR-020 Python-plugin decision, arch/design sync, learnings (ebe56fda)
- test: add profile registry tests (0123 followup) (ddbbec1b)
- test: stabilize pipeline-hop test infra (03627d1f)
- chore: rebuild vendored pipeline script bundles (f1744081)
- chore: vendor pipeline gate/precheck scripts from spur-new plugins/sp (3e32e642)
- docs: F611 refinement sync + covers declarations (0121-0126) (2e1b685c)
- chore: drop project executor overrides (native attestation) (69241cc4)
- docs: update task status after refinement (f70b5bc2)
- docs: add F611 plan - design, feature, task batch 0121-0126 (c58af589)
- chore: update history report (3025eed3)
- chore: ignore .spur/runs + voicebox local data; fix stale ARK-outage comment (b2a0a441)
- chore: point voicebox guard at the app data-dir (9a6fb584)
- chore: guard kk-daily-ai-voice job with voicebox health check (69123057)
- chore: update spur config (5d51a6bd)
- chore: update spur config (b00f059e)
- test: de-rot freshness fixture by using a relative publishedAt (74400364)
- docs: record verifyall verdicts, review tables, and feature ship status (7dafb518)
- docs: add feature-level BDD declaration for O acceptance criteria (verifyall shippable gate) (bd243d9c)
- docs: align task ACs with feature O scenarios for DD-09 coverage (b8300e09)
- docs: plan kk-daily-ai-voice run report, show-notes, surfdash publish (4a6d4079)
- chore: point latest history report at 2026-09-12 (d9a6885e)
- chore: split daily history import and analyze, add db maintenance (6997d860)
- docs: update task status after verification (9bd6b03f)
- test: bring all baoyu-wired providers to >=90% per-file line+function coverage (31d5b86e)
- chore: appease biome (literal key + unused param underscore) (0d1c8290)
- docs: record task 0116 verify PASS (huggingface adapter, 854/0) (5380117e)
- chore: record 0114 dogfood PASS + feature N verdict-keyed coverage (N done) (39373f46)
- docs: record task 0115 verify PASS (all baoyu adapters ported, 849/0) (6dfda03f)
- docs: feature K phase 2 — task 0115 port all baoyu adapters, 0116 wt huggingface backend (517110b6)
- docs: refine task 0114 to implement-ready (dogfood cover rerun design/plan/Q&A) (06b2956e)
- docs: idea-pipeline — feature N (daily-ai-voice cover × image-authoring), tasks 0113/0114 (beae269f)
- Revert "feat(omni-voice-gen): scaffold plugin per 0121 (out-of-band implement agent output)" (341f689e)

## [0.0.13] - 2026-09-10

### Added

- implement image-gen adapter hop (0107) (f3bc10c)
- port wt image skills to kk generator plugin (feature K) (40b461e)

### Fixed

- prune node_modules from staged plugin packaging (008272d)
- ship plugin packaging and execution contract repairs (0110) (5503d8c)
- move kk user roots to ~/.config/kk (aa6157c)
- resolve 0105 fidelity verdict to low after pixel-pair loss (a95ef4a)

### Other

- chore: record 0110 wrap learnings and retarget latest report (21f2063)
- chore: drop redundant 0110 I6 inline comment (91b20a0)
- chore: record task 0107 lifecycle and verify evidence (9fbbaf6)
- chore: register task 0107 (adapter-hop carry-forward), cancel stray 0108 duplicate (d703801)
- chore: record feature M (kk-user-config-roots) and task 0109 (cc538bd)
- test: cover seedream url/error/data-uri legs (fe45ec4)
- test: pin renderTemplate edge cases (fb549ce)
- test: deflake kk-fanin suite (e8ead01)
- docs: close out tasks 0111/0112 and make feature L shippable (398fd41)
- docs: tighten publish doc-list operation dispatch semantics (1cf592c)
- docs: close out task 0110 with change map and repo-root evidence (8b5b782)
- docs: register task 0110 and record executor boundary integrity design (b1fd3f7)
- docs: record 0107 re-verify PASS and 0104 deferral discharge (02b5dd2)
- docs: record 0105 regeneration; verdict pending operator eyeball (62073b5)
- docs: update task status after refinement (6da4389)
- docs: chart first task batch for wayfinder map K (0102-0106) (7e04149)
- docs: register kk-image-pipeline wayfinder map K (2a91421)

## [0.0.12] - 2026-09-08

### Added

- swap source to fresh AI-news RSS feed (fa12c12)
- detect and auto-regenerate loudness-dip segments (5534512)
- scaffold-locale and sync operations (55317d2)
- show-notes rendering and episode assembly ops (a6557cc)
- MECE annotate pass and quality-controller filter mode (8247a40)
- concurrent source runner mode for fan-in collection (9de5743)
- redesign workflow with concurrent collect, content-qc seam, plugin-owned publish (47fee69)
- episode plan step — score, dedup, translate, uniform show notes + episode covers (201ac21)
- de-STORM daily article, full-locale publishing, and show-notes fixes in daily-ai-voice (6435785)
- date-stamped caching, last30days gating, and publish fixes in daily-ai-voice (912213a)
- QC fidelity gate, robin-news default voice, Chinese article, QC publish gate (1ca9faf)
- F61 daily-news ingests, core-facts-gen, run resilience (d9adf9c)
- add podcast-pub publish plugin for microfeed (task 0085) (c6c5e8b)
- absorb avoid-ai-writing patterns into taste-unslop (e7f70a9)

### Fixed

- two-form publish IO contract for show-notes invocations (a0216a1)
- harden plan-translate JSON contract and add article plan.json self-heal (723a92b)
- gate episode plan against stale archives, feed floods, and non-news tags (fdf3905)
- plan-translate writes plan.json from content.json instead of impossible in-place edit (55fb37f)
- cover prompt authorizes procedural PIL fallback when no image backend (9f3ab23)
- fail loudly when plan extraction produces no plan.json (421d9ef)
- send Origin header on microfeed API requests (8a89a84)
- send sanitized HTML show notes, not markdown (861b163)
- harden daily-ai-voice publish seam and show-notes quality (80d0ba1)
- per-segment fidelity verification, regeneration, and length-scaled timeouts (b3766c2)
- anchor spawned agent cwd to project root, exclude .spur from bundled plugins (dcedbfd)
- podcast-pub delete sends Content-Type for Astro 7 checkOrigin (task 0087) (f9810be)

### Changed

- use FileSystem seam for fanin probes; document spawnPluginEntry (db82f0a)
- route plugin diagnostics through echoError seam (b91a615)
- compact L1 pipeline R/AC rows + add derived learnings (0092–0101) (3dd6205)
- close feature after strict gate PASS and full task chain (383a191)
- restructure workflow YAML around the new seams (ef56d49)
- update task status after verification (ae38a4f)
- verifyall F61 re-verify with citation and checklist repairs (c702946)
- F61 runall batch writes — tasks 0088-0091 done, design satellites + doc sync (research/prototype; map stays active) (d7a4d2d)
- add core-facts blend template & contract (F61 2.1 prototype) (d0069af)
- refine F61 wayfinder tickets 0088-0091 to implement-ready depth (3196e68)
- re-parent wayfinder map K -> F61, lock surfdash-only article platform (890a9c7)
- chart wayfinder map K for the daily AI news end-to-end pipeline (add62a8)
- E6 verifyall re-audit (0084-0086), close 0087, E6 done (b69777c)
- close 0086 — live smoke green (publish/get/feed verified); delete-op drift filed as 0087 (0a00194)
- close 0084 — microfeed live at podcast.salty.vip, API key wired (d69b772)
- record 0085 verify PASS + review evidence (173d656)
- author 0085 Solution change-map after implementation (6e345f6)
- E6 microfeed podcast publishing — feature, AC, design, tasks 0084-0086 (572a42b)

### Other

- untrack spur history analyze dumps (complete staged deletions) (ff76354)
- untrack spur history analyze dumps and ignore future ones (95a169db)
- sanction vendor-CLI boundary allowlist entries (3e6767b)
- checkpoint history-anatomy report (2026-09-08) (032238e)
- refresh history-anatomy report (2026-09-07) (9903b17)
- checkpoint history-anatomy report (2026-09-07) (0dad5f9)
- add new script entry load-history (7d8d30e)
- update the spur config file (8a1cd45)
- E6 verifyall + 0087 closeout learnings (record Review overwrite, provenance override, Astro 7 checkOrigin) (434facc)
- drop gitignore entry for in-tree schema copy — spur rejects non-rule JSON under .spur/rules (d178aeb)
- E6 0085 pipeline learnings (verdict contract, rule allowlists) (b7f75b9)
- allowlist podcast-pub transport boundary files (3fd41d0)
- clean .spur for spur 1.2 (bundled workflows/templates) (3965224)

---

## [0.0.10] - 2026-08-27

### Added

- add audio-authoring fat skill (solo mode, four operations) (434a01a)
- rewrite kk-solo-podcast onto kk:audio-authoring (c4ab400)
- close F7 map — e2e verify refined solo-podcast workflow (a20be22)
- land F7 audio-authoring wayfinder map with completed tasks 0075-0076 (65ced87)
- run workflows and sidecars from the kk package root — run-anywhere (F8/0080-0081) (7a81b07)
- support emotions, paralinguistic tags, post-processing effects, and multi-speaker discussions (voice-gen) (0b8a7eb)
- add automated audio quality control gate and repetition detection (voice-gen) (9a11f46)
- derive clean spoken host name from profile string (dailynews-gen) (c1f83b3)
- add demonstrative solo podcast talk style with personal understanding and date-partitioned workspace (dailynews-gen) (d10a699)
- add explain-things skill and tell-me command (F9) (d114a1e)
- add taste-unslop natural-voice editing skill (4ac420d)

### Fixed

- run-anywhere paths across all kk workflows (F8/0082) (e951921)
- format block YAML in dailynews-gen and add flow-style fallback in voice-gen (f86611d)

### Other

- close F8 feature as done with executable BDD acceptance scenarios (c7246f4)
- re-audit 0078/0079 verify PASS (--force, independent second pass) (75e35fc, 83474cd)
- refine audio-authoring extraction map and batch-create implement tickets 0077-0079 (e81f381)
- upgrade .spur/config.yaml to schema 1.2 (9a677a0)
- apply biome formatting and warning fixes across kk workflows (2d5a60c, 8094228, f34e16e)
- update task status after verification (c39b748)
- record F9/0083 session learnings (d168b09)

## [0.0.9] - 2026-08-22

### Added

- ship daily AI news voice workflow and plugins (661b101)
- add optional MP3 transcoding via ffmpeg (998fbfd)
- integrate manifest rewriting into publish helper (dab3273)
- rewrite catalog and workspace deps for publishing (4d7ec8f)

### Fixed

- resolve evaluator errors and eliminate global fetch mutation (b75d38e)

### Other

- document published dependencies manifest rewriting (27a075b)
- upgrade ts-libs to 0.4.39 (a4db2f9)

## [0.0.8] - 2026-08-20

### Added

- add kk-solo-podcast runner profile and standalone validator (7fd42b5)
- ship kk-solo-podcast workflow and VoiceScript validator (F5/0071) (9d39028)
- inject plugin config env from KK_CONFIG at spawn (1dc796d)
- implement Voicebox-backed podcast generator plugin (D5/0070) (0258f51)
- relocate product workflow SSOT and author kk-itc workflow (F4/0069) (e2f2c23)
- add itc-generating fat skill with distilled IT-writing references (F3/0068) (2495b4f)
- adopt ts-runtime file system seam and enforce plugin boundaries (a874d92)
- adopt shared logging and output foundation across workspaces (a4a2f09)
- digest-not-index report contract (C5/0063) (562b760)
- cache normalized full content per reference (C5/0062) (49b4956)
- ship EmDash CMS publish plugin (E5) (ee5675c)

### Fixed

- harden idea-pipeline decompose schema path and feature-check guard (d762349)
- normalize footnote-style citation ids (81e8082)

### Other

- document D5 voice-gen feature and sync authority docs (551d02f)
- register voice-gen plugin in lockfile, rules, and discovery tests (ab23385)
- plan ts-libs logging foundation (ADR-014/015, tasks 0065-0067) (1b54c84)
- add Layer-1 roles to idea-pipeline agent.run steps (2175a50)
- wrapup pipeline scribe roles + C5 learnings (e6a77cb)
- flip E5 ship status flags (f1463b8)
- flip C5 ship status across authority docs (62d204c)
- document evidence cache and digest contract in skill (C5/0064) (285929c)
- plan C5 evidence cache + report digest (ADR-013) (7983bd9)

## [0.0.7] - 2026-08-14

### Added

- ship daily-usable STORM research pipeline (C4) (719d659)

### Changed

- drop kk- prefix from plugin capability names (2d400fa)
- update plugin capability references to unprefixed names (c646b8e)
- point judge example and workflow-run tests at new names (9860d15)

### Other

- align capability references with unprefixed plugin names (6624626)
- mark C4 batch done (0056-0060, feature C4) (c625408)
- ignore nested .spur runtime state in plugins (20c9da0)

## [0.0.5] - 2026-08-14

### Added

- ship STORM topic-research workflow dry-run (C3) (046fdca)
- discover plugins across merged multi-root registry (6bbb67b)
- reshape kk into executor and plugin command nouns (f7a6c92)

### Fixed

- wire executor and plugin nouns and sync A21 docs (e670560)

### Other

- enhance docs/99_PROJECT_CONSTITUTION.md (676e85c)
- enhance docs/99_PROJECT_CONSTITUTION.md (009686b)
- plan multi-root plugin auto-discovery (B7, ADR-012) (3690aa3)
- exclude gitignored plugin staging tree from rules (e37dd4c)

## [0.0.1] - 2026-08-12

### Added

- add Doc, Content, and Result schemas and kind contracts (0f925f6)
- add plugin manifest schema and registry discovery by kind (eafd230)
- add knowledge-kit invoke subcommand and spur workflow template (fb4694d)
- complete feature C1 ingestion plugin design tasks (536d0c2)
- karakeep-local plugin + gate wiring (verify 0014 fix pass) (2977f52)
- add publish plugin specification and offline test harness (E2) (2195d14)
- add plugins list and doctor subcommands (B4) (fed9412)
- implement generator stand-in adapter plugin (D2) (dacf691)
- implement publish plugin with hardened failure modes (E3) (d8b19d0)
- harden plugin fail-loud semantics and close feature B verification (f7efcf5)
- add kk-judge LLM-as-judge skill and agent wrappers (f3314b9)
- wire kk-judge agent.run gate into example spur workflow (8e8cb27)
- reopen C/D/E as living kind parents; add done->active edge (4218d87)
- add kk fanin and kk fanout commands (df36762)
- harvest Zenn and Qiita channels under E2 transport (be35309)
- replace wt stand-in with owned STORM pipeline (4421af3)
- add kk-topic topic-core authoring skill (c1253c0)
- add kind-collection layout API and registry scan (98798fd)
- add capability collection manifest and READMEs (7dd8b4d)
- enforce ADR-009 plugin layout with a rule (bd85106)
- ship kk binary surface — program globals, register modules, npm bin (b74a107)

### Fixed

- restore spawn-boundary rule coverage and revert call-site evasion (eb82e36)
- shadow user-global spawn rule with project-scoped allowlist (055f6b8)
- drop schema-invalid description field from presets, sync 05 C1 status (3122d0a)
- harden failure semantics and error logging (d9fe540)
- tolerate prose-wrapped agent output; harden B5 acceptance (0026/0027) (662ba0b)
- sort discovered plugin dirs for deterministic order (ac1ffbd)

### Changed

- move product plugins under kind collections (b8b79de)
- comply with biome lint findings (ef36a5d)

### Other

- plan knowledge-kit plugin platform and feature tree (887b646)
- restructure feature tree to kind-aligned parents under A1 (30f10ab)
- level-2 enrichment for C2, D3, E2, B4 with task decomposition (ae0e130)
- level-2 enrichment for D2, E3, B5 + parent roll-ups C/D/E (52b04ae)
- record 0014 re-audit verdict (PASS) in Testing (d74433e)
- author generator plugin specification; verify 0016 and 0017 (e35938e)
- update line anchors to project-relative paths (0925ecb)
- record --force re-audit verdict (PASS) in Testing (7e992cd)
- restore 0925ecb project-relative anchors in Testing (4c7c6c8)
- refresh feature task table and index after 0017 done (7d761f2)
- sync 05 feature tree statuses (T4) (b7a7945)
- sync 05 feature tree statuses (T4) (6f79bea)
- sync 05 feature tree statuses (T4) (16bee69)
- realign project scope to ingest-create-publish platform under Feature J (270bbe1)
- sync authority and derived docs to three-kind taxonomy (e319c9c)
- resolve conflict-audit findings from find-conflict dogfood (115ea55)
- repurpose feature F as the kk plugin collection root (c2f1b1d)
- sync fan-in/fan-out surface after B6 ship (8ea1d40)
- rehome WT harvest D5 as F2 under kk plugin collection (c8119e8)
- add F2 batch task files (2edfd4e)
- record ADR-009 kind-collection plugin layout (8ac5765)
- add A2 kk product CLI surface design and ADR-010 (d157ece)
- add A2 CLI surface task batch (10ea2b3)
- refresh task tables — D4 0047 and F2 0048 done (3799ce6)
- project intialization (e5160bd)
- project intialization (52291af)
- project intialization (57c8f66)
- disable web-only accessible-button rule for CLI monorepo (3e50469)
- upgrade config to schema 1.1 (ADR-033 executor tiers + planning blocks) (4bcafe3)
- update spur config (4150e89)
- residual sweep — workflow vars, deferred markers, B roll-up, 05 sync, R-format (8326166)
- transition feature to done after acceptance (0026/0027) (41bf221)
- record B5 verifyall learnings (6d38c38)
- transition C2 to done; create B close-out (0028) and karakeep hardening (0029) (28bb9de)
- ignore spur memory checkpoints and wrapup metrics (7b02692)
- add B6 fan-in and fan-out task specs (aa3b4e0)
- add npm publish workflow and CLI publish config (b3446e6)
- record B6 batch learnings (2dc5ab6)
- update workspace globs and entry docs for kind collections (df46559)
- harden CI workflow (6b18b1f)
- skip lifecycle scripts in CI installs (3dcd539)
- silence expected warnings in negative-path tests (8e6a6a9)
