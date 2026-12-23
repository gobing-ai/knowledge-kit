# x article-composer UI discovery (task 0204) — second pass, measured 2026-10-06; re-verified 2026-10-07 (task 0194)

## Status: MEASURED — login + draft-save signal proven

**Mode coverage.** `X_OPERATIONS` declares `article` and `post`. The article composer was measured in
October. The November 16 and 20 operator measurements added the browser post composer contract below.
The API v2 post transport remains available through `X_POST_TRANSPORT=api`.

- Profile created at `~/.config/kk/browser-profiles/x` (X_PROFILE_DIR / KK_BROWSER_PROFILE_DIR override);
  operator login completed 2026-10-06 (account 咸话咸说@tangmian).
- Evidence artifacts (`.spur/run/discovery/`): `x-login3.json`, `x-walk2.json`, `x-walk3.json`;
  scripts `login-x3.ts`, `walk-x2.ts`, `walk-x3.ts`.

## Login requirements (measured)

- **Vanilla automation Chromium is refused by Google OAuth**: the operator hit 「This browser or app may not be
  secure」 on every OAuth path. A stealth launch succeeds: `--disable-blink-features=AutomationControlled`,
  `ignoreDefaultArgs: ['--enable-automation']`, plus an init script returning `undefined` for `navigator.webdriver`.
  X's own **Email or username → password** flow is the most reliable path; OAuth works under the stealth launch.
- Login entry: `https://x.com/i/flow/login` (also `/i/jf/onboarding/web?...mode=login` when bounced from a deep link).

## Measured composer contract

| Control | Measured | Recorded candidate → verdict |
| --- | --- | --- |
| Entry URL | `https://x.com/compose/articles` is now an **Articles dashboard** (Articles/Drafts/Published tabs, "Your drafts live here") — not the composer | deep link → **drifted**, still usable as the hub |
| Write entry | `a` with text **Write** in the hub → SPA route to **`/compose/articles/edit/<id>`**; draft row created server-side on entry | `ARTICLE_EDIT_RE /\/compose\/articles\/edit\/(\d+)/` → **still matches** (id `2107589269258919936` measured) |
| Title | `textarea[placeholder="Add a title"]` (TEXTAREA, not INPUT); on a fresh draft it is **not mounted** — the display div `[data-testid="twitter-article-title"]` shows `(Needs title)` and mounts the textarea on click (two-step) | re-measured 2026-10-07 (0194): two-step confirmed; implemented in `runArticleFlow` |
| Body | `div[contenteditable="true"]` composer + rich-text toolbar (bold/italic/strikethrough/blockquote/ul/ol/link/emoji, Body, Insert); candidate `.DraftEditor-editorContainer [contenteditable="true"]` verified with `pasteHtml` (Draft.js) 2026-10-07 | toolbar measured; body host is a div composer |
| Autosave | **`Last saved just now`** status next to the `Draft` chip; no manual save button | autosave signal |
| Draft signal | edit URL id + reload persistence (`x-walk3.json`: title/body read back identical) | **proven** |
| Live/publish | `Publish` button + `Preview` in the editor header — **located, never clicked** | article publish affordance recorded |
| Cover | The add-photos picker (`"Add photos or video"`) **swallows a programmatically set file**; set `[data-testid="fileInput"]` directly — X opens its own **"Edit media" crop dialog** and the image renders only after **Apply** (media-edit confirm, not a publish control) | measured 2026-10-07 (0194): picker click removed from the flow; attachment is asserted via a rendered non-avatar `img[src*="twimg"]` |

**2026-12-22 (0553).** The `pasteHtml` body measurement above is historical. X `article` body insertion now uses a clipboard write plus paste keystroke in block-safe Markdown chunks, with cumulative rendered-HTML readback after every paste and before draft/Publish acceptance; the offline composer fixture (`plugins/publishings/x-pub/tests/article-composer.e2e.test.ts`) is the current test rail. See `04_DESIGN.md` §`x-pub` `article`.

## Draft-save signal (R3) — proven end to end

Typed title + body on the edit URL → `Last saved just now` → hard reload read back identical content
(`x-walk3.json`). Test draft `2107589269258919936` (「E92 walk 21:50」) remains in Drafts as the artifact.

## Safety

The October article walk performed login, navigation, draft fill/save and reload only. `Publish` was
located and **never clicked**. The post operation was outside that walk.

## Post composer contract (2026-11-16 and 2026-11-20)

The operator-driven measurements recorded in `plugins/publishings/x-pub/src/post-rail.ts` establish
the entry from `https://x.com/home` via `[data-testid="SideNav_NewTweet_Button"]` into `/compose/post`.
Direct navigation to the composer redirects to the timeline. The full-page composer uses
`[data-testid="tweetTextarea_0"]`, with real key events required to enable Post. Media uses
`button[aria-label="Add photos or video"]` and `input[data-testid="fileInput"]`. Submit controls are
`[data-testid="tweetButton"]` on the composer page and `[data-testid="tweetButtonInline"]` on the
timeline. The transport requires a new status receipt or the platform's sent signal.

Post is live-only. The transport refuses an explicit draft request before opening the browser.
No draft-save signal exists for this operation. The offline `tests/post-rail.test.ts` suite verifies
the refusal and receipt handling. The November measurements are historical evidence of the live rail.
