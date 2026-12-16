---
schema_version: 1
name: Render Mermaid diagram blocks to images for publish channels that drop them
status: todo
template: feature-impl
created_at: 2026-12-16T05:51:50.242Z
updated_at: "2026-12-16T06:16:41.852Z"
feature_id: E92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 16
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

- [ ] R1. The targeted article paths replace fenced Mermaid diagrams with PNG image references before body segmentation, HTML conversion, document import or Surfdash post materialization. All other operations continue through their existing paths.
- [ ] R2. Publish preparation preserves the input Content and the Markdown outside the replaced fences, including captions, images, tables, ordinary code fences and document order.
- [ ] R3. Empty, unterminated, invalid or unrenderable Mermaid blocks fail the target with its channel and one-based diagram index before any article content is sent. Failure to attach or host a generated PNG prevents a successful draft or publish result.
- [ ] R4. Identical diagram source reuses a PNG within one article and across retries while the local cache entry remains available. Every diagram occurrence goes through the existing channel image rail and appears in the article.
- [ ] R5. Zenn, Qiita and unlisted operations keep existing behavior. Document the targeted operations and cache lifetime in the publish channel design. Out of scope are a runtime switch, automatic capability detection, and remote upload deduplication across drafts or accounts.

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

- [ ] R1–R5: Obtain dependency authorization and select the exact pinned Mermaid release. Verify Bun 1.4.3 and lockfile Playwright 1.55.0/Chromium, then prove the browser asset loads from a staged plugin outside the checkout with no network. Preserve the existing direct source invocation path.
- [ ] R1–R4: Before coding, add a real Chromium fixture test in `packages/publish-harness/tests/mermaid-images.e2e.test.ts`. Drive PNG output, exact Markdown retention, repeat/retry reuse, invalid and missing fences, ordinary fences, renderer timeout and cache recovery.
- [ ] R1–R5: Implement shared preparation and add it at the tabled seams. Extend existing channel tests to drive normal publish entry points with recording media/editor clients, checking that an actual generated image is passed to the adapter and blocks completion on upload failure. Use `surfdash-pub/tests/locales.test.ts` with a temporary post tree and fake Microfeed transport to assert locale URLs, no external spawn on preparation failure, and refined-post preservation.
- [ ] R1–R5: Run the fixture through the staged payloads, retain inputs and result assertions as a repeatable test, update `docs/04_DESIGN.md` with the target matrix and cache semantics, and run the repository gate. Exercise an X mixed body with the eventual 0553 readback when both changes are available.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- E92 and ADR-027 in `docs/00_ADR.md`. Target list: `plugins/kk/publish-presets/itc-main.json`.
- Table screenshot patterns: `plugins/publishings/wechatmp-pub/src/flow.ts` (`renderMarkdownTablesToPng`) and `plugins/publishings/linkedin-pub/src/article-blocks.ts` (`renderLinkedinTableToPng`).
- Distinct attachment paths: `wechatmp2-pub/src/resources.ts`, `infoq-pub/src/index.ts`, `juejin-pub/src/index.ts`, and `surfdash-pub/src/{index,media-upload}.ts` under `plugins/publishings/`. Related integration: 0553.

### History

- 2026-12-16T06:16:41.852Z backlog → todo (system)

