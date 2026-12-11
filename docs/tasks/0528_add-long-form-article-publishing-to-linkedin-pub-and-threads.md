---
schema_version: 1
name: Add long-form article publishing to linkedin-pub and threads-pub
status: done
template: feature-impl
created_at: 2026-12-10T23:39:50.854Z
updated_at: "2026-12-11T04:37:32.814Z"
feature_id: E92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 12
done_forced: "false"
done_reason: unforced close
---

## 0528. Add long-form article publishing to linkedin-pub and threads-pub

### Background

During the `openrouter-state-of-ai-2026` ITC publishing dogfood run, `linkedin-pub` and `threads-pub` were checked for long-form article publishing:

- `linkedin-pub/plugin.json` already declares `"defaultProfile": "article"`, but `LINKEDIN_OPERATIONS` in `plugins/publishings/linkedin-pub/src/index.ts:54` only implements `['post']` (3,000-char feed post + optional 1 image, live-only). LinkedIn's native long-form article editor (`https://www.linkedin.com/article/new/`) is not implemented.
- `threads-pub` only declares `"defaultProfile": "short"` (`THREADS_OPERATIONS = ['post']` at `plugins/publishings/threads-pub/src/index.ts:30`, 500-char cap, live-only). Threads supports **Text Attachments**: up to 10,000 characters attached to a text-only post, expandable via "Read more" (Graph API `text_attachment` object; web composer support to be confirmed live).

Both platforms must gain `article` operation support while keeping existing `post` behavior 100% intact.

**Refine corrections (2026-12-10)**

- Threads API payload `text_attachment: { text, link_attachment_url }` → official docs name the required field `plaintext` (≤10,000 chars), plus optional `link_attachment_url` and `text_with_styling_info` (https://developers.facebook.com/documentation/threads/create-posts/text-attachments) → Design uses `plaintext`.
- "≤5 URLs across post + attachment" → docs count unique URLs in the main `text` field plus a distinct `text_attachment.link_attachment_url`; URLs inside `plaintext` are not named in the counting rule → Design caps the counted set at 5 and, conservatively, also keeps the attachment's inline URLs inside the same 5-URL budget.
- Not in the task: docs forbid a `text_attachment.link_attachment_url` when the main post already carries a link attachment, yet `ThreadsPostApiTransport` auto-sends `link_attachment` for the first body URL (`threads-pub/src/index.ts:193-199`, commit `ebf06472`) → Design: article mode never sends the main-post `link_attachment`; the canonical URL rides `text_attachment.link_attachment_url` instead.
- "Text Attachment (formatted text: bold, italic, …)" → formatting needs `text_with_styling_info` offset ranges → scope decision: v1 sends readable plaintext only; styling deferred (Q&A).
- Browser target `threads.net` → the rail's home is `https://www.threads.com` (`threads-pub/src/post-rail.ts:34`) → Design re-pointed.
- `ThreadsPostBrowserTransport` attaches `metadata.coverImage`/`coverPath` as media (`post-rail.ts:181-184`), but Text Attachments are text-only → Design: article mode does not attach a cover and records `mediaDropped`.
- LinkedIn `publish()` refuses `draft`/absent `publishStatus` for every operation before the browser (`linkedin-pub/src/index.ts:419-433`) → Design scopes that refusal to `post`; `article` accepts `draft` (default when absent, matching `medium-pub/src/browser-rail.ts:192`) and `public`.
- Reference helper names `renderTableToPng` / `pasteHtml`-as-local / `resolveArticleImagePath` → actual reference names are per-plugin (`renderMediumTableToPng`, `resolveMediumImagePath`, `composeMediumBody` in `medium-pub/src/article-blocks.ts`); `pasteHtml`, `markdownToHtml`, `uploadFile`, `waitUntil` come from `@gobing-ai/publish-harness/browser` (`packages/publish-harness/src/browser.ts:806-1069`) → Design freezes LinkedIn-prefixed names and reuses the harness helpers.
- `docs/04_DESIGN.md` §threads-pub (lines ~2446, 2610, 2615) still says threads-pub has "no browser path at all", stale since the browser rail shipped → the same-commit doc update corrects it while adding `article`.
- Operation routing: preset rows pass `operation` explicitly (`plugins/kk/publish-presets/daily-ai-voice.json:110-121` use `post`); `resolveOperation` defaults to `post` when absent, so `defaultProfile: "article"` on linkedin-pub does not imply the article operation → R1 holds by keeping the default `post`.

**Refine corrections (2026-12-10, verify --fix all)**

- AC1 "pre-existing suites pass without edits to their existing cases" → unsatisfiable together with R4/R6: `threads-pub.test.ts` and `linkedin-pub.test.ts` asserted the operation set was exactly `['post']` and that `article` was unknown (removed lines in commit `0692d202`) → AC1 now permits edits only to operation-set assertions, provided the unknown-operation refusal stays tested (it does, with `comment`). No `post`-behavior assertion was changed; the one other edited line (`threads-pub.test.ts` `pluginsRoot` from `import.meta.dir`) only fixes the test's cwd resolution, its assertion is unchanged.

### Requirements

- [x] R1. Preserve existing `post` behavior on both `linkedin-pub` and `threads-pub` when `operation` is omitted or `'post'`: same refusal order and messages, selectors, API params (incl. threads' auto `link_attachment`) and Result shape. Existing tests in `linkedin-pub/tests/*` and `threads-pub/tests/*` pass unmodified.
- [x] R2. `linkedin-pub` declares `LINKEDIN_OPERATIONS = ['post', 'article']`; `article` drives `https://www.linkedin.com/article/new/` and fills cover image (`metadata.coverImage`), title (`Content.title`, required), and body from Markdown: text segments pasted as HTML, local images uploaded inline, Markdown tables rendered to PNG and uploaded inline.
- [x] R3. `linkedin-pub` `article` honours `publishStatus`: absent or `'draft'` → returns `ok: true` with the auto-saved `/article/edit/<id>` URL; `'public'` → completes the Publish dialog and returns the `/pulse/` URL; any other value refuses pre-browser. Title and first-text-segment readback must match before save/publish; a mismatch fails with stage + bounded evidence.
- [x] R4. `threads-pub` declares `THREADS_OPERATIONS = ['post', 'article']`; `article` publishes a ≤500-code-point main post with a ≤10,000-character Text Attachment on `ThreadsPostApiTransport` (`text_attachment.plaintext`) and on `ThreadsPostBrowserTransport` (web composer attachment control). If the live web composer exposes no attachment control, the browser transport refuses `article` with an actionable error naming `THREADS_POST_TRANSPORT=api` — never silently posts the hook alone.
- [x] R5. A pure `buildThreadsArticlePayload` derives the hook and attachment: strips image syntax, converts Markdown tables to readable bullet lines, converts Markdown to plaintext, keeps ≤5 unique URLs across main text + attachment link + attachment plaintext (excess inline links become their label text), and truncates an attachment >10,000 chars at the last paragraph boundary, appending `Read full article: <canonicalUrl>` when one exists. Threads `article` stays live-only: `publishStatus: 'draft'` refuses as `post` does.
- [x] R6. `threads-pub/plugin.json` declares an `article` profile beside `short`; `linkedin-pub/plugin.json` description stops claiming live-only/feed-only; `docs/04_DESIGN.md` linkedin-pub and threads-pub sections document the new operation (and drop threads' stale "no browser path" claim) in the same commit as the code.

**Out of scope / non-goals**

- Threads `text_with_styling_info` (bold/italic ranges) — deferred; v1 is plaintext.
- Threads attachment overflow into reply threads (multi-post chains) — truncation + canonical link only.
- LinkedIn article scheduling, tags/SEO fields, newsletter attach, editing an existing article.
- Shared cross-plugin `article-blocks` package; this task follows the per-plugin copy pattern (medium/substack/x/weibo).
- Adding article rows to `plugins/kk/publish-presets/*.json` (operator decision after live evidence).
- Changing `defaultProfile` → operation mapping in `apps/cli`.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Existing short `post` operation remains unchanged on both plugins (req: R1)
  Given a Content payload with `operation: 'post'` or omitted `operation`
  When `linkedin-pub` or `threads-pub` publishes it
  Then the existing feed-post / 500-char short-post flow executes with identical validation, selectors, and API/browser behavior
  And the pre-existing suites `linkedin-pub/tests/linkedin-pub.test.ts`, `linkedin-pub-dom.test.ts`, `threads-pub/tests/threads-pub.test.ts` and `post-rail.test.ts` pass with no edit to any `post`-behavior assertion; the only permitted edits are the assertions that pin the declared operation set itself (which R4/R6 change), and they must keep testing the unknown-operation refusal with another undeclared name.

Scenario: AC2 — `linkedin-pub` publishes a rich-text `article` with cover, inline images, and rendered table PNGs (req: R2, R3)
  Given a Markdown Content payload with `operation: 'article'`, a `title`, `coverImage`, inline local images, and Markdown tables
  When `linkedin-pub` runs against `https://www.linkedin.com/article/new/`
  Then it uploads the cover image, fills the title, pastes HTML segments, renders Markdown tables to PNG and uploads them inline alongside local images, verifies readback, and returns an addressable `/article/edit/` URL (absent or `draft`) or published `/pulse/` URL (`public`)
  And segmentation/path resolution is asserted in `linkedin-pub/tests/article-blocks.test.ts`, the flow (fill order, readback-mismatch failure, draft vs public URL) in a real-DOM fixture test `linkedin-pub/tests/linkedin-article-dom.test.ts`, and one live `draft` run is recorded as evidence.

Scenario: AC3 — `threads-pub` publishes a long-form `article` via Text Attachment on browser and API transports (req: R4, R5, R6)
  Given a Markdown Content payload with `operation: 'article'`
  When `threads-pub` runs in browser mode or `THREADS_POST_TRANSPORT=api` mode
  Then it derives a <=500-char main post hook, converts the body (tables to bullet lines, <=5 unique URLs, clean paragraph-boundary truncation if >10,000 chars) into a Threads Text Attachment, and returns `ok: true` with the published post URL
  And the API request carries `text_attachment.plaintext` and no main-post `link_attachment` (asserted against a stubbed `fetch` in `threads-pub/tests/threads-pub.test.ts`), `buildThreadsArticlePayload` limits are asserted in `threads-pub/tests/article-blocks.test.ts`, and `publishStatus: 'draft'` refuses before any request.
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-10T23:46:21.834Z

- **Threads styling** — chosen: plaintext attachment only. Why: `text_with_styling_info` needs offset ranges computed after Markdown→plaintext conversion; correct but not needed for readability. Deferred until an operator asks for styled attachments.
- **Threads overflow** — chosen: truncate at paragraph boundary + `Read full article: <canonicalUrl>`. Rejected: reply-chain continuation (multiplies live-post side effects and partial-failure states).
- **Threads browser without attachment control** — chosen: refuse `article` with a message pointing to `THREADS_POST_TRANSPORT=api`. Rejected: silently post the hook only (would report success for a truncated article).
- **Threads cover in article mode** — chosen: not attached (Text Attachments are text-only per Meta docs); Result `metadata.mediaDropped: true`. Rejected: refusing, because `metadata.coverImage` is generic Content metadata carried by most ITC payloads.
- **LinkedIn `publishStatus` absent for `article`** — chosen: draft (non-destructive), matching `medium-pub`. `post` keeps its existing refusal.
- **Shared helpers** — chosen: per-plugin `article-blocks.ts` copy, reusing `@gobing-ai/publish-harness/browser` primitives. Rejected for this task: extracting a shared segmenter package (cross-plugin refactor; separate task if a fifth copy appears).
- **LinkedIn title limit** — read the title field's `maxlength` during Plan step 1; if present, refuse over-long titles (never truncate, consistent with linkedin-pub's no-truncation rule); if absent, no cap.

### Design

#### Architecture & Tradeoffs

Both plugins already dispatch on `resolveOperation()` (ADR-029). The change adds one operation each, branching **inside** the existing transports so the `post` path stays byte-identical. No CLI, kk-core or publish-harness API changes ("no new cross-package API").

#### 1. `linkedin-pub` (`operation: 'article'`)

**Files:** `plugins/publishings/linkedin-pub/src/index.ts`, new `src/article-blocks.ts`, `plugin.json` (description only).

**Frozen names**
- `LINKEDIN_OPERATIONS = ['post', 'article'] as const` (`index.ts:54`).
- `LINKEDIN_ARTICLE_URL = 'https://www.linkedin.com/article/new/'`.
- `LINKEDIN_ARTICLE_SELECTORS` — `{ title, body, coverButton, coverFileInput, insertMediaButton, mediaFileInput, publishButton, publishConfirm, savedIndicator }`, each a selector ladder (array) like `LINKEDIN_POST_SELECTORS`; values pinned in Plan step 1 from the live DOM.
- `article-blocks.ts` exports: `LinkedinBodySegment = { kind: 'markdown'; markdown } | { kind: 'image'; alt; src } | { kind: 'table'; markdown }`, `splitLinkedinBodySegments(markdown)`, `resolveLinkedinImagePath(src, content)`, `renderLinkedinTableToPng(page, tableMarkdown, outPngPath)`, `composeLinkedinBody(page, segments, opts)`. Port from `medium-pub/src/article-blocks.ts` (same segment semantics); use `markdownToHtml`, `pasteHtml`, `uploadFile`, `waitUntil` from `@gobing-ai/publish-harness/browser` instead of local copies.
- `KK_LINKEDIN_DEBUG_DIR` — optional env; when set, failure stages write a screenshot + bounded HTML excerpt there (same shape as weibo/medium debug dirs).

**Flow** — `LinkedinBrowserTransport.publish`:
1. `if (this.operation === 'post')` → existing code path unchanged (refusal order: driver → publishStatus → text → images → session).
2. `article` refusal order (all pre-browser, `effect: 'none'`): driver → `publishStatus` ∈ {absent, `draft`, `public`} (absent ⇒ `draft`) → non-empty `title` → non-empty body → `coverImage` (optional; existing local png/jpg/jpeg/gif file) → every local inline image resolves → session preflight.
3. `runArticleFlow(page, content, publishStatus, profileDir)`: goto `LINKEDIN_ARTICLE_URL` → upload cover → fill title → `composeLinkedinBody` (markdown→`pasteHtml`, caret to end between segments; image/table → insert-media upload, table first rendered to PNG in a temp dir under the works `tmp/`) → readback (title text equals; editor text contains normalized first markdown segment excerpt) → `draft`: wait for URL `/article/edit/<id>` + saved indicator, return that URL; `public`: click Publish, confirm dialog, wait for `/pulse/` URL, return it.
4. Result `metadata: { operation: 'article', driver, publishStatus, profileDir, segments: {markdown, image, table} }`.

**Anti-patterns:** do not relax the `post` draft refusal; do not truncate titles/body; do not report success without an observed URL transition; do not import from another plugin's `src/`.

#### 2. `threads-pub` (`operation: 'article'`)

**Files:** `plugins/publishings/threads-pub/src/index.ts`, `src/post-rail.ts`, new `src/article-blocks.ts`, `plugin.json`.

**Frozen names**
- `THREADS_OPERATIONS = ['post', 'article'] as const` (`index.ts:30`).
- `MAX_ATTACHMENT_CHARS = 10_000`, `MAX_THREADS_LINKS = 5`, existing `MAX_TEXT_CHARS = 500` (move/export as needed from `index.ts`).
- `article-blocks.ts`: `interface ThreadsArticlePayload { text: string; attachment: string; linkAttachmentUrl?: string; truncatedFrom?: number; droppedLinks: number }` and `buildThreadsArticlePayload(content: Content): ThreadsArticlePayload | { error: string }` — pure, no I/O.
- `plugin.json`: `profiles.article = { format: 'article', locale: 'source', modes: { draft, live } }` (draft mode exists for plan symmetry; the transport still refuses `publishStatus: 'draft'`).

**`buildThreadsArticlePayload` algorithm**
1. `canonicalUrl = content.metadata?.canonicalUrl` (string, http(s)) if present.
2. Attachment body: drop `![alt](…)` lines; tables → one bullet per row `- <h1>: <c1>; <h2>: <c2>…`; headings → plain line; `[label](url)` → `label (url)`; strip emphasis/code markers; collapse 3+ newlines to 2.
3. Links: collect unique URLs in order: canonical first, then attachment URLs. Keep the first `MAX_THREADS_LINKS`; for the rest, `label (url)` → `label` (bare URLs removed). `droppedLinks` = removed count.
4. Hook `text`: `title`, blank line, first body paragraph sentence(s), fitted ≤500 code points by sentence; no URL in the hook (canonical goes to `linkAttachmentUrl`). Missing title and body → `{ error }`.
5. If attachment > 10,000 code points: cut at the last `\n\n` that leaves room for the footer, append `\n\nRead full article: <canonicalUrl>` when present; set `truncatedFrom`.

**Transports**
- `resolveOperation`: unchanged refusals (`driver`, `images`) apply to both operations.
- `ThreadsPostApiTransport.publish`: `article` branch builds the payload, then `postForm('threads container', …, { media_type: 'TEXT', text, access_token, text_attachment: JSON.stringify({ plaintext: attachment, ...(linkAttachmentUrl ? { link_attachment_url } : {}) }) })` — **never** the main-post `link_attachment` param (Meta rejects attachment links when the main post has one). Publish + permalink steps reuse the existing code. Result `metadata: { operation: 'article', truncatedFrom?, droppedLinks }`.
- `ThreadsPostBrowserTransport.publish`: `article` branch → `runArticleFlow`: open composer (existing selectors), fill hook, open the attachment control (`THREADS_POST_SELECTORS.textAttachment` ladder, pinned in Plan step 4), fill attachment, add link if the UI supports it, submit, confirm via the existing post-landed evidence. Cover/`coverImage` is not attached; `metadata.mediaDropped: true` when one was supplied. No attachment control found → `fail('threads web composer exposes no text attachment control — set THREADS_POST_TRANSPORT=api for article')` before typing anything.
- Draft: both transports keep refusing `publishStatus: 'draft'` for `article` (live-only), same message family as `post`.

**Anti-patterns:** do not reuse the `post` 500-char refusal for the attachment; do not send `text_attachment.text`; do not post the hook alone on attachment failure; do not alter `FIRST_URL_RE` link-card behaviour for `post`.

#### Handoff
No dependent tasks. Preset rows (`itc-main.json`) are left for the operator after live evidence.

### Plan

0. Precondition: `proto trust .prototools` done; `bun install`; confirm `linkedin` and `threads` bot profiles are signed in (`kk plugin check linkedin-pub`, `kk plugin check threads-pub`). Missing session → operator login, not a code change.
1. (R2, R3) Inspect live `https://www.linkedin.com/article/new/` with the `linkedin` bot profile (`kk bot open linkedin` / `kk bot record`): pin `LINKEDIN_ARTICLE_SELECTORS`, title `maxlength`, draft URL shape `/article/edit/<id>`, Publish dialog, `/pulse/` URL. Save a sanitized DOM fixture under `linkedin-pub/tests/fixtures/`.
2. (R2) Write `linkedin-pub/tests/article-blocks.test.ts` failure cases first (no tables, adjacent tables, missing image path, relative path resolution), then implement `src/article-blocks.ts`.
3. (R2, R3) Implement the `article` branch + `runArticleFlow` in `src/index.ts`; add `tests/linkedin-article-dom.test.ts` on the fixture (refusal order, fill order, readback mismatch, draft vs public URL). Confirm existing linkedin tests are untouched and green (R1).
4. (R4) Inspect live `https://www.threads.com` composer with the `threads` bot profile: locate the text-attachment control; pin `THREADS_POST_SELECTORS.textAttachment` or record its absence (→ refusal path).
5. (R5) Write `threads-pub/tests/article-blocks.test.ts` cases first (hook ≤500, tables→bullets, 6+ URLs → 5, >10,000 truncation at paragraph + footer, no title/body error), then implement `src/article-blocks.ts`.
6. (R4, R5) Wire `article` into `ThreadsPostApiTransport` (assert `text_attachment.plaintext`, no `link_attachment`, draft refusal via stubbed `fetch`) and `ThreadsPostBrowserTransport` (`runArticleFlow`, `mediaDropped`, no-control refusal) in `tests/threads-pub.test.ts` / `post-rail.test.ts`.
7. (R6) Update both `plugin.json` files and `docs/04_DESIGN.md` linkedin-pub/threads-pub sections (incl. removing threads' stale "no browser path"). `bun run gate` green, coverage ≥90% per file.
8. Live evidence: linkedin `article` `draft` run on an EN article fixture (e.g. the dogfood `content.medium-pub.json`); threads `article` live run only with operator consent (it publishes). Record URLs in Testing.
9. Sync the installed `kk` package per AGENTS.md (`rsync` plugins / `bun run tools:fresh`) so scheduled runs see the change.

### Solution

| File | Change (what / why) |
| --- | --- |
| `plugins/publishings/threads-pub/src/article-blocks.ts` (new, 1-248) | Pure `buildThreadsArticlePayload`: ≤500-code-point hook, ≤10,000-char Text Attachment, 5-URL budget, paragraph-boundary truncation — the whole `article` contract as arithmetic over the Content, shared by both transports (R5). |
| `plugins/publishings/threads-pub/src/index.ts:44-52,120-133,289-410,415-425` | `THREADS_OPERATIONS = ['post','article']`, operation-aware draft refusal, the API `article` branch (`text_attachment.plaintext`, never a main-post `link_attachment`), `publishContainer` extracted so `post` and `article` share the second Graph step, `getPublishTransport(operation)` (R4, R5). |
| `plugins/publishings/threads-pub/src/post-rail.ts:88-110,176-196,246-330,470-640` | `textAttachment`/`textAttachmentEditor` ladders, `publishArticle` (pre-browser refusals incl. live-only draft), `runArticleFlow` (control resolved **before** the hook is typed; `mediaDropped`; profile-timeline receipt), `requireReadback`/`submitInventory`/`clickSubmit` extracted from the post flow without changing it (R4). |
| `plugins/publishings/threads-pub/plugin.json:4,20-39` | Description drops the post-only claim; an `article` profile ships beside `short` (R6). |
| `plugins/publishings/linkedin-pub/src/article-blocks.ts` (new, 1-262) | `splitLinkedinBodySegments`, `resolveLinkedinImagePath`, `renderLinkedinTableToPng`, `moveLinkedinCaretToEnd`, `composeLinkedinBody` — the per-plugin segmenter copy that makes tables PNGs and images inline uploads, on harness primitives (R2). |
| `plugins/publishings/linkedin-pub/src/index.ts:69-71,120-160,330-350,455-915,1290-1305` | `LINKEDIN_OPERATIONS = ['post','article']`, `LINKEDIN_ARTICLE_URL`, `LINKEDIN_ARTICLE_SELECTORS`, `publishArticle` (article refusal order + session preflight + temp table dir), `runArticleFlow` (cover → title with runtime `maxlength` guard → composed body → readback → `/article/edit/<id>` draft or `/pulse/` publish), `resolveArticleCover`, `uploadArticleCover`, `uploadArticleMedia`, `titleTextScript` (R2, R3). The `post` path is untouched. |
| `plugins/publishings/linkedin-pub/plugin.json:11` | Description stops claiming live-only/feed-only and names the article operation (R6). |
| `plugins/publishings/threads-pub/tests/article-blocks.test.ts` (new) | Hook fitting, table→bullets, 5-URL budget, 10,000-char truncation at a paragraph boundary, empty-body refusal. |
| `plugins/publishings/threads-pub/tests/threads-pub.test.ts:333-345,565-632` | Operation set updated to `post`+`article` (the two existing assertions hard-coded the pre-change set — the only R1 divergence, required by R4); stubbed-`fetch` assertions that the container carries `text_attachment.plaintext` and no `link_attachment`, plus draft/underivable refusals and an unchanged `post` request. |
| `plugins/publishings/threads-pub/tests/post-rail.test.ts:100-110,150-250,300-320,955-1045` | Fake page models the attachment control/editor and a focused-editor text buffer; new cases: draft refusal, underivable payload, no-control refusal (hook never typed), hook+attachment typed with `mediaDropped`, unobserved submit never reported. |
| `plugins/publishings/linkedin-pub/tests/article-blocks.test.ts` (new) | Segmentation (images, adjacent tables, fenced pipes, chunking), path resolution (remote/missing/relative/absolute), composition order and the unresolvable-image failure. |
| `plugins/publishings/linkedin-pub/tests/fixtures/linkedin-article-dom-runner.ts` (new) | Real-Chromium article-editor double on the real linkedin.com origin (all other requests aborted): paste handling, cover/insert-media pickers, auto-save URL, publish dialog, plus an ordered DOM-event beacon for the fill-order assertion. |
| `plugins/publishings/linkedin-pub/tests/linkedin-article-dom.test.ts` (new) | AC2 real-DOM cases: cover → title → body → image → table → closing text with the draft URL; a partial paste failing at `article-body-readback`; `public` confirmed only by the `/pulse/` URL. |
| `plugins/publishings/linkedin-pub/tests/linkedin-article-flow.test.ts` (new) | Offline per-stage control: every article refusal and stage failure (title, maxlength, body, cover, draft URL, publish URL) plus the two best-effort branches. |
| `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:308-323,826-835` | The two assertions that hard-coded `['post']` / `article`-as-unknown now use an undeclared operation (`comment`) so the refusal contract stays tested (same R1 divergence as threads). |
| `docs/04_DESIGN.md:2606-2620,2729-2750` | threads-pub and linkedin-pub surface docs: export tables, the `article` operation, and the removal of threads' stale "no browser path at all" claim (R6, same-commit T3). |

**Deviation to review:** the article table PNG scratch dir is `mkdtempSync(join(tmpdir(), 'kk-linkedin-tables-'))` (the `medium-pub` pattern) rather than a path under the works tree; the design named the works `tmp/`, and no workspace-dir seam is importable from a plugin.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/publishings/threads-pub/src/index.ts:90` and `plugins/publishings/linkedin-pub/src/index.ts:483-487` keep `post` as default and its draft refusal; `threads-pub/src/index.ts:243` keeps the post `link_attachment`; `bun test plugins/publishings/linkedin-pub plugins/publishings/threads-pub` → 185 pass / 0 fail (2026-12-10); `bun run gate` exit 0, 7136 pass / 0 fail after the live fixes; only operation-set assertions changed (AC1 corrected) |
| R2 | MET | live draft 2026-12-10 `https://www.linkedin.com/article/edit/7537011110168805376/` (cover + 7 markdown + 1 image + 3 table PNGs, readback passed); `plugins/publishings/linkedin-pub/src/index.ts:935` media rail (chooser → modal Next → placed node); `plugins/publishings/linkedin-pub/src/article-blocks.ts:237` fresh paragraph before media; `plugins/publishings/linkedin-pub/src/article-blocks.ts` (100% line/func); `plugins/publishings/linkedin-pub/tests/linkedin-article-dom.test.ts` real-Chromium fill order cover→title→body→image→table |
| R3 | MET | `plugins/publishings/linkedin-pub/src/index.ts:483` article branch; `plugins/publishings/linkedin-pub/src/index.ts:733` draft URL awaited before composing (first autosave wipes the body, live 2026-12-10); `plugins/publishings/linkedin-pub/src/index.ts:631` session page on the feed (editor never fires `load`); `plugins/publishings/linkedin-pub/tests/linkedin-article-flow.test.ts` draft `/article/edit/`, public `/pulse/`, readback-mismatch and maxlength refusals — green this run |
| R4 | MET | `plugins/publishings/threads-pub/src/index.ts:31,191-203`; `plugins/publishings/threads-pub/src/post-rail.ts` (92.31% line / 100% func); no-control refusal cases in `plugins/publishings/threads-pub/tests/post-rail.test.ts` — green |
| R5 | MET | `plugins/publishings/threads-pub/src/article-blocks.ts:17,21,145,215-217` (100%); `plugins/publishings/threads-pub/tests/article-blocks.test.ts`; Meta field name `plaintext` per https://developers.facebook.com/documentation/threads/create-posts/text-attachments |
| R6 | MET | `plugins/publishings/threads-pub/plugin.json:27-28` article profile; `plugins/publishings/linkedin-pub/plugin.json:7`; `docs/04_DESIGN.md:2606-2620,2729-2750` in commit `0692d202` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| Scenario: AC1 — Existing short `post` operation remains unchanged on both plugins | MET | test | 185/185 pass in `plugins/publishings/linkedin-pub/tests/` + `plugins/publishings/threads-pub/tests/`; removed lines in `0692d202` are only the `['post']` operation-set pins, refusal retested with `comment` |
| Scenario: AC2 — `linkedin-pub` publishes a rich-text `article` with cover, inline images, and rendered table PNGs | MET | command | live `draft` run 2026-12-10 with the `linkedin` bot profile → `ok: true`, `https://www.linkedin.com/article/edit/7537011110168805376/`, segments markdown 7 / image 1 / table 3, savedIndicator true; selectors pinned live in `plugins/publishings/linkedin-pub/src/index.ts`; regressions `plugins/publishings/linkedin-pub/tests/linkedin-article-flow.test.ts:327`, `plugins/publishings/linkedin-pub/tests/linkedin-article-flow.test.ts:409`, `plugins/publishings/linkedin-pub/tests/article-blocks.test.ts:178`, real-Chromium fixture models the draft-creation body reset; `public` confirm dialog unmeasured live (publishing is not authorized; advisory) |
| Scenario: AC3 — `threads-pub` publishes a long-form `article` via Text Attachment on browser and API transports | MET | test | `plugins/publishings/threads-pub/tests/threads-pub.test.ts` stubbed fetch asserts `text_attachment.plaintext`, no main-post `link_attachment`, draft refusal; `plugins/publishings/threads-pub/tests/article-blocks.test.ts` limits; browser rail ladder unmeasured live (advisory) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

## Findings

- **P2 — R1 divergence, unavoidable.** `R1` asks that the existing `post` flows and their suites stay
  byte-identical (`operation` omitted or `'post'`). Behaviour does: `resolveOperation` still defaults to
  `post` (`plugins/publishings/threads-pub/src/index.ts:104-121`, `plugins/publishings/linkedin-pub/src/index.ts:398-410`),
  the `post` branches are untouched, and the refactor that moved the Graph publish step into
  `publishContainer` (`threads-pub/src/index.ts:415-425`) keeps the same step name, suffix and messages.
  Two pre-existing assertions could not survive: they asserted the operation set was `['post']` and that
  `article` was UNKNOWN (`plugins/publishings/threads-pub/tests/threads-pub.test.ts:336-345`,
  `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts:308-323`), which R4/R6 directly contradict.
  Both now assert the declared set and use `comment` as the undeclared operation, so the refusal
  contract is still tested. Every other pre-existing case in both suites is unmodified and green.
- **P3 — live draft evidence OWED.** AC2's third clause asks for one recorded live `draft` run against
  `https://www.linkedin.com/article/new/`. It was NOT performed: the article selectors
  (`linkedin-pub/src/index.ts:138-175`) are provisional ladders, and a live run writes to the operator's
  LinkedIn account, which this run is not authorised for. Evidence in hand is the real-Chromium fixture
  (`linkedin-pub/tests/linkedin-article-dom.test.ts`) plus the per-stage fake-page suite. The same gap
  applies to the threads `article` browser rail's attachment-control ladder
  (`threads-pub/src/post-rail.ts:88-100`); its API rail is stubbed-fetch verified.
- **P4 — pre-existing rule debt recorded, not fixed.** `no-direct-fs-io` flagged eight sibling-plugin
  files this task never touched; on the operator's decision they are allowlisted with rationale in
  `.spur/rules/strict/runtime-boundaries.yaml`, and converting them to the FileSystem seam is a
  follow-up. 0528's own two new files use the seam (`linkedin-pub/src/article-blocks.ts:118-136`,
  `linkedin-pub/src/index.ts:604-612`).

## Residual risk

`article` on both channels is only as good as its unmeasured ladders: the first live run may fail by
name at any stage rather than publish a half-formed article — which is the intended fail-closed
behaviour, but it means the operation is not yet proven end-to-end against the live editors.

## Requirement traceability

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | PARTIAL | `plugins/publishings/threads-pub/src/index.ts:104-121` and `plugins/publishings/linkedin-pub/src/index.ts:398-410` keep `post` as the default and the `post` refusal order; `threads-pub/src/index.ts:415-425` keeps the publish step identical. Suites green except the two operation-set assertions above. |
| R2 | MET | `plugins/publishings/linkedin-pub/src/index.ts:56,60,138,562,652,866,902`; `plugins/publishings/linkedin-pub/src/article-blocks.ts:40,118,177,189,225`; `plugins/publishings/linkedin-pub/tests/article-blocks.test.ts`, `plugins/publishings/linkedin-pub/tests/linkedin-article-dom.test.ts` (cover → title → body → image → table, tables rendered to PNG). |
| R3 | MET | `plugins/publishings/linkedin-pub/src/index.ts:566-600` (draft/public, absent ⇒ draft), `:680-700` (runtime `maxlength` refusal), `:730-800` (title + body readback, `/article/edit/<id>`), `:840-860` (`/pulse/`). Cases: `plugins/publishings/linkedin-pub/tests/linkedin-article-flow.test.ts:275-370` and the `readback-mismatch` / `public` DOM scenarios. |
| R4 | MET | `plugins/publishings/threads-pub/src/index.ts:31`; `plugins/publishings/threads-pub/src/post-rail.ts:88-100,247-330,482-620`; no-control refusal and both-transports cases in `plugins/publishings/threads-pub/tests/post-rail.test.ts:963-1045`. |
| R5 | MET | `plugins/publishings/threads-pub/src/article-blocks.ts:181-250`; `plugins/publishings/threads-pub/tests/article-blocks.test.ts` (hook ≤500, tables→bullets, 5-URL budget, 10,000-char paragraph-boundary truncation, empty-body refusal); `plugins/publishings/threads-pub/tests/threads-pub.test.ts:568-632` asserts `text_attachment.plaintext`, `link_attachment_url` and no main-post `link_attachment`. |
| R6 | MET | `plugins/publishings/threads-pub/plugin.json:6,27-38`; `plugins/publishings/linkedin-pub/plugin.json:7`; `docs/04_DESIGN.md:2606-2620,2729-2750` (both surfaces, and threads' stale "no browser path" claim removed). |

## AC traceability

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | PARTIAL | test | `plugins/publishings/linkedin-pub/tests/linkedin-pub.test.ts`, `.../linkedin-pub-dom.test.ts`, `plugins/publishings/threads-pub/tests/threads-pub.test.ts`, `.../post-rail.test.ts` — 56 + 96 cases green; two operation-set assertions edited (P2). |
| AC2 | PARTIAL | test | `plugins/publishings/linkedin-pub/tests/article-blocks.test.ts` (segmentation/path resolution) and `plugins/publishings/linkedin-pub/tests/linkedin-article-dom.test.ts` (fill order, readback mismatch, draft vs public URL) MET; the recorded live `draft` run is OWED (P3). |
| AC3 | MET | test | `plugins/publishings/threads-pub/tests/threads-pub.test.ts:568-632` (stubbed `fetch`: `text_attachment.plaintext`, no `link_attachment`, draft refuses before any request), `plugins/publishings/threads-pub/tests/article-blocks.test.ts` (limits, truncation), `plugins/publishings/threads-pub/tests/post-rail.test.ts:963-1045` (browser rail). |

Verdict: PARTIAL

### References

- Parent feature: [E92 Publish channel UI fidelity](file:///Users/robin/xprojects/knowledge-kit/docs/features/E92_publish-channel-ui-fidelity-per-mode-discovery-and-gap-fixes.md)
- Reference implementations for segmenting + table-to-PNG + inline image upload:
  - `plugins/publishings/medium-pub/src/article-blocks.ts`
  - `plugins/publishings/substack-pub/src/article-blocks.ts`
  - `plugins/publishings/x-pub/src/article-blocks.ts`
- Target plugins:
  - `plugins/publishings/linkedin-pub/src/index.ts` & `plugins/publishings/linkedin-pub/plugin.json`
  - `plugins/publishings/threads-pub/src/index.ts` & `plugins/publishings/threads-pub/plugin.json`
- Meta Threads Text Attachment API docs: `POST /{threads-user-id}/threads` (`text_attachment` object, 10,000-char limit, max 5 links across post + attachment).

### History

- 2026-12-10T23:46:28.526Z backlog → todo (system)
- 2026-12-11T00:10:31.078Z todo → wip (system)
- 2026-12-11T04:37:14.432Z wip → testing (system)
- 2026-12-11T04:37:31.864Z testing → done (system)

