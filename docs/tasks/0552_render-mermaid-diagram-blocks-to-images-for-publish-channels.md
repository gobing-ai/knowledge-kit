---
schema_version: 1
name: Render Mermaid diagram blocks to images for publish channels that drop them
status: done
template: feature-impl
created_at: 2026-12-16T05:51:50.242Z
updated_at: "2026-12-24T00:40:39.640Z"
feature_id: E92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 16
done_forced: "false"
done_reason: unforced close
---

## 0552. Render Mermaid diagram blocks to images for publish channels that drop them

### Background

E92's article paths already handle local images, but the publish entries have no Mermaid-to-PNG transform. Plain Markdown can reach a channel unchanged, or as a code block after HTML rendering. The ITC article targets are listed in `plugins/kk/publish-presets/itc-main.json`. Existing throwaway browser pages for table cards provide the screenshot pattern in `plugins/publishings/{wechatmp,linkedin,medium,substack}-pub`.

**Refine corrections (2026-12-15)**

- The manifests and `bun.lock` do not provide Mermaid. Choose a pinned, locally bundled Mermaid browser renderer; adding the dependency requires operator authorization during implementation. Neither Playwright alone nor table HTML can parse Mermaid.
- Image insertion differs by channel. The six browser composer rails, WeChat document import, and the InfoQ/Juejin URL rewrite paths can consume local images. Surfdash's existing upload rail hosts its cover through Microfeed and needs explicit diagram URL rewriting before post materialization.
- The local PNG cache can be reused on retry. DOM media pickers do not expose a common durable attachment receipt. Remove the cross-retry remote upload deduplication promise and the unused native-channel switch. Keep Zenn and Qiita on their existing Markdown paths without asserting live render support.
- No JEPA source or run evidence was located in the checkout's works and run directories. Use a checked-in multilingual fixture with three diagrams, captions, a table and an ordinary image. Record live channel rendering as unverified.

### Requirements

- [x] R1. The targeted article paths replace fenced Mermaid diagrams with PNG image references before body segmentation, HTML conversion, document import or Surfdash post materialization. All other operations continue through their existing paths.
- [x] R2. Publish preparation preserves the input Content and the Markdown outside the replaced fences, including captions, images, tables, ordinary code fences and document order.
- [x] R3. Empty, unterminated, invalid or unrenderable Mermaid blocks fail the target with its channel and one-based diagram index before any article content is sent. Failure to attach or host a generated PNG prevents a successful draft or publish result.
- [x] R4. Identical diagram source reuses a PNG within one article and across retries while the local cache entry remains available. Every diagram occurrence goes through the existing channel image rail and appears in the article.
- [x] R5. Zenn, Qiita and unlisted operations keep existing behavior. Document the targeted operations and cache lifetime in the publish channel design. Out of scope are a runtime switch, automatic capability detection, and remote upload deduplication across drafts or accounts.

### Acceptance Criteria

```gherkin
Scenario: AC1 — a mermaid block becomes an uploaded PNG for an article channel (req: R1, R5)
Given the multilingual article fixture and each targeted article operation
When the real preparation path runs with local browser rendering and recording transport collaborators
Then each diagram is carried by the channel's existing image rail and the submitted body contains no Mermaid fence
And Zenn, Qiita and a non-article operation invoke no diagram renderer

Scenario: AC2 — diagram render errors are loud and never silent (req: R3)
Given the second diagram is empty, unclosed, invalid or fails rendering
When article preparation runs
Then the target fails with its channel and diagram index 2 before body submission
And an upload failure for a valid rendered diagram prevents draft or publish success

Scenario: AC3 — captions, caching and upload reuse (req: R2, R4)
Given two occurrences of the same diagram with distinct captions and a retry using the same local cache
When preparation runs twice and the target composes the resulting article
Then the renderer produces one PNG and both occurrences remain in order
And both captions and all other source text remain byte-exact
And the input Content is unchanged
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-16T06:16:39.647Z

- Chosen policy: a fixed article-operation integration list. Zenn and Qiita preserve their Markdown, so no additional configuration is needed.
- Chosen cache scope: local render artifact only. Each editor still establishes its own attachment and existing success evidence.
- Renderer choice: pinned Mermaid in the current Bun and Playwright stack. The implementer obtains dependency approval before changing manifests or lockfile. Remote browsing and third-party render services are outside this design.

### Design

**Shared seam.** Own the transform in `packages/publish-harness/src/mermaid-images.ts`, exported at `@gobing-ai/publish-harness/mermaid-images`. Its `prepareMermaidImages(markdown, { channel })` returns Markdown and an ordered list of generated image occurrences with one-based indices and absolute PNG paths. Ordinary bodies take a no-render fast path. Each adapter uses a local Content copy and keeps its original transport contract. Scan source spans for standalone backtick and tilde fences with matching delimiter and length, interpreting only the `mermaid` info token. Keep surrounding bytes and the closing line's original newline. Ignore Mermaid-looking lines inside other fenced blocks. Reject an unclosed Mermaid opener.

**Render and cache.** Bundle a local Mermaid browser asset from a pinned `mermaid` dependency during the repository build, and include it through the product plugin staging in `scripts/bundle-plugins.ts`. Resolve the bundled asset without reliance on checkout paths or global installs. Use the already pinned Playwright Chromium in an isolated, ephemeral context without channel credentials or network access. Pass source as browser data with strict Mermaid settings and disable source-controlled configuration that can override them. Use a fixed light theme and device scale, and capture the rendered diagram container after a bounded wait. Close resources on success and failure. Cache successful PNGs in the OS temporary directory under `kk-mermaid-v1`, keyed by SHA-256 over exact diagram source and renderer identity/settings. Use a private directory and atomically publish a complete PNG from a unique temporary file. Treat missing or invalid artifacts as cache misses. Cache lifetime is temporary-directory retention. Never log source, serve cache paths remotely, or share browser sessions across channels.

**Adapters and failure boundary.**

| Targets | Insertion seam |
| --- | --- |
| `wechatmp-pub` and `wechatmp2-pub` article (`文章`) | Before table rendering or `uploadResourcesOneByOne` and document import, respectively. Use the existing body-image paths. |
| `linkedin-pub`, `medium-pub`, `substack-pub`, `x-pub`, and `weibo-pub` article | Before each article block splitter. Insert PNGs through native inline media, preserving each image occurrence. |
| `infoq-pub` and `juejin-pub` article | Before existing inline image URL rewriting. For generated images, require upload to replace the local reference. Ordinary image warning behavior stays as documented. |
| `surfdash-pub` `prepare` and `publish` | Use existing Microfeed image upload in `src/media-upload.ts` to host PNGs, then write returned HTTPS URLs through `mintLocalePost` for each minted locale. Prepare all diagrams before mutating that locale's Markdown. Honor refined posts and prepared-file identity checks. Never pass local scratch paths to postsurfing. |

Render all diagrams for the submitted article before its body is sent. On attachment failure use the channel's existing error and effect conventions, with generated diagram index added. X receives a normal image segment followed by its caption. 0553 verifies the body as composed and requires no Mermaid-specific X code. Refine found no hard dependency between the two tasks.

### Plan

- [x] R1–R5: Obtain dependency authorization and select the exact pinned Mermaid release. Verify Bun 1.4.3 and lockfile Playwright 1.55.0/Chromium, then prove the browser asset loads from a staged plugin outside the checkout with no network. Preserve the existing direct source invocation path.
- [x] R1–R4: Before coding, add a real Chromium fixture test in `packages/publish-harness/tests/mermaid-images.e2e.test.ts`. Drive PNG output, exact Markdown retention, repeat/retry reuse, invalid and missing fences, ordinary fences, renderer timeout and cache recovery.
- [x] R1–R5: Implement shared preparation and add it at the tabled seams. Extend existing channel tests to drive normal publish entry points with recording media/editor clients, checking that an actual generated image is passed to the adapter and blocks completion on upload failure. Use `surfdash-pub/tests/locales.test.ts` with a temporary post tree and fake Microfeed transport to assert locale URLs, no external spawn on preparation failure, and refined-post preservation.
- [ ] R1–R5: Run the fixture through the staged payloads, retain inputs and result assertions as a repeatable test, update `docs/04_DESIGN.md` with the target matrix and cache semantics, and run the repository gate. Exercise an X mixed body with the eventual 0553 readback when both changes are available.

### Solution

Goal: replace fenced Mermaid diagrams with cached PNGs through each targeted article channel's existing image rail (R1–R5). Non-goals: runtime switch, capability detection, cross-draft/account remote-upload deduplication, and Mermaid rendering on Zenn/Qiita or unlisted operations.

- `packages/publish-harness/src/mermaid-images.ts:1-399` — shared seam exported at `@gobing-ai/publish-harness/mermaid-images`. `prepareMermaidImages` (`prepareMermaidImages` at line 353) scans standalone backtick/tilde fences (`scanMermaidFences` line 125: matching delimiter/length, only the `mermaid` info token, skipping other fences), takes a byte-exact no-render fast path for ordinary bodies, rejects empty/unterminated blocks, renders through an isolated offline Playwright Chromium context (`renderMermaidWithChromium` line 273) with `mermaid@13.0.0` using `securityLevel: 'strict'`, fixed light `default` theme, DSF 2, 1200×900 viewport and `secure` keys, writes the PNG atomically from a unique temp file into OS tmp `kk-mermaid-v1/` (0700) keyed by SHA-256 over exact source + renderer identity/settings, treats invalid/truncated PNGs as misses (`isValidMermaidPng` line 195), bounds rendering by timeout, closes browser resources in `finally`, and throws errors carrying channel + one-based diagram index without logging diagram source.
- `packages/publish-harness/src/mermaid-browser-entry.ts:1-3` — pinned `mermaid` browser entry exposing `globalThis.mermaid`.
- `packages/publish-harness/package.json:7-30` — adds `./mermaid-images` export and pins `mermaid` `13.0.0`; `bun.lock` updated by `bun install`.
- `scripts/bundle-plugins.ts:21-63` and `scripts/bundle-plugins.ts:215-220` — bundles the Mermaid browser IIFE once per staging run and writes `dist/mermaid.browser.js` beside each targeted publish plugin's staged entry so an installed plugin resolves the asset without checkout paths or network; source invocation builds the same asset into `packages/publish-harness/dist/` in `packages/publish-harness/src/mermaid-images.ts:235-265`.
- `plugins/publishings/wechatmp-pub/src/flow.ts:1794-1801` — prepares diagrams before table rendering in the DOM `文章` flow (and the inline-figure branch uploads generated PNGs through the same image rail, `plugins/publishings/wechatmp-pub/src/flow.ts:1819-1862`); `plugins/publishings/wechatmp-pub/src/flow.ts:3100-3111` prepares before CGI media preparation and feeds generated PNGs through `localImages`; `markdownToWechatHtml` at `plugins/publishings/wechatmp-pub/src/flow.ts:3407-3425` accepts `allowLocalImages` so the CGI HTML carries the generated local PNG for `prepareArticleMedia` migration.
- `plugins/publishings/wechatmp2-pub/src/flow.ts:87-103` — prepares diagrams before `uploadResourcesOneByOne` and `文档导入`, using a local Content copy so the input Content is unchanged.
- `plugins/publishings/linkedin-pub/src/index.ts:611-626`, `plugins/publishings/medium-pub/src/browser-rail.ts:166-175`, `plugins/publishings/substack-pub/src/index.ts:202-211`, `plugins/publishings/x-pub/src/index.ts:313-322`, `plugins/publishings/weibo-pub/src/index.ts:451-463` — prepare before each article splitter/preflight (failure returns the channel's existing fail result with no browser/profile work and no content sent); generated PNGs enter existing markdown image segments and ride each native media picker/rail.
- `plugins/publishings/infoq-pub/src/index.ts:391-403` and `plugins/publishings/juejin-pub/src/index.ts:368-380` — prepare before inline-image upload; `uploadBodyImages` (`plugins/publishings/infoq-pub/src/index.ts:290-352`, `plugins/publishings/juejin-pub/src/index.ts:238-300`) now takes the generated path→diagram-index map and throws (with diagram index) on missing/upload failure/no-URL/unreplaced local path, while ordinary-image warning behavior stays unchanged.
- `plugins/publishings/surfdash-pub/src/index.ts:1392-1668` — prepares and hosts diagrams through the existing Microfeed uploader before mutating any locale Markdown, rewrites every minted locale to HTTPS URLs, skips refined posts byte-exact, returns effect `none` on preparation/hosting failure before any write or postsurfing spawn, and leaves prepared-file identity checks unchanged; injectable `SurfdashPublishDeps` at `plugins/publishings/surfdash-pub/src/index.ts:94-99`.
- `docs/04_DESIGN.md:2697` and `docs/04_DESIGN.md:2754-2812` — publish-channel design updated with the target matrix, renderer/asset resolution, cache lifetime/semantics and unchanged/unverified operations.

Tests added/extended (see Testing for run results): `packages/publish-harness/tests/mermaid-images.e2e.test.ts`, `packages/publish-harness/tests/mermaid-images.test.ts`, `packages/publish-harness/tests/mermaid-browser-entry.test.ts`, `packages/publish-harness/tests/fixtures/mermaid-article.md`; `scripts/bundle-plugins.test.ts:460`; and the channel suites `infoq-pub`, `juejin-pub`, `linkedin-pub` article flow, `medium-pub`, `substack-pub`, `x-pub`, `weibo-pub`, `wechatmp2-pub`, `wechatmp-pub` (CGI + DOM), `surfdash-pub` locales, plus verbatim-Markdown assertions in `zenn-pub` and `qiita-pub` and a non-article X post pass-through assertion.

Plan status: steps 1–3 completed (pinned Mermaid verified with real Chromium, fixture e2e added, seams wired and channel tests extended). Step 4 is partially deferred: `docs/04_DESIGN.md` and a repeatable fixture test are done, while the full repository gate is owned by the pipeline's gate state (only scoped checks were run in implement) and the X mixed-body readback with 0553 is unavailable until 0553 lands.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| R2 | MET | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| R3 | MET | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| R4 | MET | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| R5 | MET | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/mermaid-browser-entry.test.ts tests/mermaid-images.e2e.test.ts tests/mermaid-images.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/infoq-pub tests/infoq-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/juejin-pub tests/juejin-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/linkedin-pub tests/linkedin-article-flow.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/medium-pub tests/medium-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/qiita-pub tests/qiita-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/substack-pub tests/substack-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/surfdash-pub tests/locales.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-cgi-draft.test.ts tests/wechatmp-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/wechatmp2-pub tests/wechatmp2-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/weibo-pub tests/weibo-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/x-pub tests/x-pub.test.ts (PASS), bun scripts/test-changed.ts plugins/publishings/zenn-pub tests/zenn-pub.test.ts (PASS), cd packages/publish-harness && bun run typecheck (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Review run 6848870f-4d0f-4760-a3e7-685cedffab6d, focus all — second pass after the review-lane repair. Evidence: attempt-bound manifest `.spur/run/6848870f-4d0f-4760-a3e7-685cedffab6d-review-evidence.json` — LOST with the task worktree (ADR-131 run-scoped scratch, not owed). At the time: light tier, treeDigest 0f92506113ff4bada5de56792e04db2e98949361; every gate row PASS.

Requirement rows: R1 MET, R2 MET, R3 MET, R4 MET, R5 MET. AC rows: AC1 MET, AC2 MET, AC3 MET.

The prior P2 gap (wechatmp-pub DOM 文章 inline-figures branch dropping generated Mermaid PNGs) is fixed: the branch now uploads local body images through the existing image rail, rewrites their sources to the assigned CDN URLs, and stamps each pinned figure with data-kk-figure plus caption on the rendered HTML; a new illustrated-article case in `plugins/publishings/wechatmp-pub/tests/wechatmp-pub.test.ts` covers it.

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| F1 | P3 (minor) | `markdownToWechatHtml(..., { allowLocalImages: true })` on the CGI path admits any non-scheme-blocked local image path, with `cgi-media.ts` `assertPublicHttpSource` as the remaining gate; deliberate for the generated PNG but wider than generated-only. | plugins/publishings/wechatmp-pub/src/flow.ts:3127, plugins/publishings/wechatmp-pub/src/cgi-media.ts:94 |
| F2 | P3 (minor) | `scripts/bundle-plugins.test.ts:460` (staged Mermaid asset test) is outside the light gate's changed-path test scope; proof is scoped-only. | scripts/bundle-plugins.test.ts:460 |
| F3 | P3 (minor) | The six browser article adapters prepare Mermaid diagrams before the ADR-025 read-only session preflight, so a bad profile launches Chromium (and writes cache state) before the fast refusal. | plugins/publishings/infoq-pub/src/index.ts:395 vs :404, plugins/publishings/juejin-pub/src/index.ts:372 vs :381, plugins/publishings/x-pub/src/index.ts:316 vs :327, plugins/publishings/substack-pub/src/index.ts:205 vs :216 |
| F4 | P4 (advisory) | On a render timeout the temp PNG may linger until cleanup and the `rename` return is not checked. | packages/publish-harness/src/mermaid-images.ts:381, :386 |
| F5 | P4 (advisory) | Pinned `mermaid@13.0.0` dependency and bundled browser asset are new manifest/lockfile surface; live channel rendering remains unverified as the task states. | packages/publish-harness/package.json:26, docs/04_DESIGN.md:2754 |

Residual risk: live channel media pickers/hosting unverified against real sites; the deferred full repository gate stays owed at batch integration; X mixed-body readback with 0553 not yet exercised.

Disposition: Verdict PASS — all requirements and ACs MET with manifest-backed gate evidence; remaining findings are P3/P4 nonblocking follow-ups.

### References

- E92 and ADR-027 in `docs/00_ADR.md`. Target list: `plugins/kk/publish-presets/itc-main.json`.
- Table screenshot patterns: `plugins/publishings/wechatmp-pub/src/flow.ts` (`renderMarkdownTablesToPng`) and `plugins/publishings/linkedin-pub/src/article-blocks.ts` (`renderLinkedinTableToPng`).
- Distinct attachment paths: `wechatmp2-pub/src/resources.ts`, `infoq-pub/src/index.ts`, `juejin-pub/src/index.ts`, and `surfdash-pub/src/{index,media-upload}.ts` under `plugins/publishings/`. Related integration: 0553.

### History

- 2026-12-16T06:16:41.852Z backlog → todo (system)
- 2026-12-22T18:31:37.013Z todo → wip (system)
- 2026-12-22T18:55:17.973Z wip → testing (system)
- 2026-12-22T18:55:18.708Z testing → done (system)

