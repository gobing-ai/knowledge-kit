# Channel handoffs — XHS, Shipinhao, YouTube Shorts

Three safe handoffs from the verified video-gen `content.json` (`<root>/content.json` from
`walkthrough.md`). Every handoff ends at a verified, reviewable payload; **require explicit operator
approval before any remote action** (a browser publish run or a YouTube upload). Never retry an
uncertain save.

The JSON examples encode the colon in the generator ID as `\u003a` so agent installers preserve it.
After parsing, the ID must match the original generator field in `content.json`.

The channel payloads below are the tested 0550 interfaces: the xhs adapter (`adaptVideoGenDraft`),
the shipinhao shortVideo draft rails (3:4 cover normalization + same-context draft manager
confirmation), and the youtube-pub `--preflight`. All three can be reviewed and fixture-tested
offline before the operator approves a live run.

## 1. Xiaohongshu — `上传视频`, `/platform/post/publish`, draft

Operation resolution is `options.operation ?? metadata.operation` (default `上传图文`); a draft has
`metadata.publishStatus: "draft"` (absent also defaults draft; `public` publishes live and needs
approval). For a video-gen Content whose resolved operation is `上传视频`, the adapter copies the
Content and metadata, fills `metadata.video` from `metadata.videoPath` only when `metadata.video` is
absent (an explicit `video` is preserved), trims `title` to the longest whole-grapheme prefix within
20 UTF-16 units (`Intl.Segmenter`, so an emoji is never split), and refuses an empty result. The
original Content object is never mutated. XHS has no cover rail — the adapter consumes only the
video path.

Reviewable payload from the 0551 replay (`video@xhs-pub.content.json`):

```json
{
    "title": "今天最受关注的消息，是开源大模型第一次在",
    "body": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
    "format": "video",
    "metadata": {
        "generator": "kk\u003avideo-gen",
        "videoPath": "<root>/video.mp4",
        "width": 1080,
        "height": 1920,
        "fps": 30,
        "durationSec": 40.992313,
        "visualMode": "editorial",
        "renderProvider": "local-ken-burns",
        "operation": "上传视频",
        "publishStatus": "draft",
        "video": "<root>/video.mp4"
    }
}
```

The raw video-gen Content plus `metadata.operation: "上传视频"` and `metadata.publishStatus:
"draft"` reaches the same adapted copy (primary and `metadata.followUps` both go through the
adapter). Pre-browser validity: absolute existing video path with a supported video extension; a
missing/unreadable media path refuses **before any browser opens** and names `video validation`.
The daily automation guard caps console visits at one headed publish cycle plus one session check per
2 h, so publish deliberately at most once a day and prefer the draft; never schedule it.
Offline session check: `bun plugins/publishings/xhs-pub/src/profile-check.ts check` (exit 0 = no known
refusal; `kk bot login xhs` is the headed one-time login).

Remote invoke (only after operator approval):

```bash
kk executor run xhs-pub --in <payload.json> --out <result.json>
```

Offline fixture proof run in the 0551 replay:

```bash
bun test plugins/publishings/xhs-pub/tests/xhs-pub.test.ts --test-name-pattern "0550 R6"
# 4 pass, 0 fail — adapter copy, title prefix, explicit video preserved, original untouched,
# missing media refuses before openPage, primary + follow-up composer both see the adapted copy.
```

## 2. Shipinhao — `shortVideo` draft, fresh manager proof

Operation defaults to `shortVideo`; `metadata.publishStatus: "draft"` (or absent) saves through
`保存草稿`. The payload carries `metadata.videoPath` plus the optional requested `metadata.coverPath`
(and optional `metadata.tags`, `metadata.original: true` for the 声明原创 declaration).
A requested `shortVideo` **draft** cover is normalized before the browser opens, after every
pre-browser refusal: an exact 3:4 image passes through, otherwise it is centre-cropped to
`3k × 4k` where `k = floor(min(width/3, height/4))` into a distinct temporary PNG that is deleted in
`finally` — the source artwork is never modified. An unreadable or failed crop refuses before launch
and leaks nothing. For the replay's 1080×1920 (9:16) cover, `k = 360` → 1080×1440.

Reviewable payload from the 0551 replay (`video@shipinhao-pub.content.json`):

```json
{
    "title": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
    "body": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
    "format": "video",
    "metadata": {
        "generator": "kk\u003avideo-gen",
        "videoPath": "<root>/video.mp4",
        "coverPath": "<WORK>/out-editorial/cover.png",
        "width": 1080,
        "height": 1920,
        "fps": 30,
        "durationSec": 40.992313,
        "visualMode": "editorial",
        "renderProvider": "local-ken-burns",
        "publishStatus": "draft"
    }
}
```

A `shortVideo` draft success is not inferred from the create page or a toast: the flow snapshots the
same-context draft manager (`/platform/post/draftListManager`) baseline stable ids **before** the
save click (an unreadable baseline refuses before the click), then requires exactly **one** fresh
matching manager entry and reads its saved detail for the normalized title, description, and the
requested cover/original state. Absent, stale, duplicate, mismatched or cover-missing evidence is a
typed `draft-receipt` failure with an unknown outcome and **no second save**. Never retry the save
on that failure — inspect the draft manager and report.

Offline session check: `bun plugins/publishings/shipinhao-pub/src/profile-check.ts check`; login is
`bun plugins/publishings/shipinhao-pub/src/profile-check.ts login`. The draft-manager selectors are
fixture-backed by sanitized manager/detail snapshots (no live capture was attached to 0550).

Remote invoke (only after operator approval):

```bash
kk executor run shipinhao-pub --in <payload.json> --out <result.json>
```

Offline fixture proof run in the 0551 replay:

```bash
bun test plugins/publishings/shipinhao-pub/tests/shipinhao-pub-dom.test.ts
# 16 pass, 0 fail — 1344×576 cover → 3:4 commit, create page without receipt id, matching manager
# entry, and stale / absent / duplicate / mismatched / cover-missing / unreadable-baseline failures
# with no second save; manager/detail selectors remain fixture-backed.
bun test plugins/publishings/shipinhao-pub/tests/cover-crop.test.ts
# 12 pass, 0 fail — 1344×576 → 432×576, 3:4 pass-through, 9:16 k formula, distinct temp PNG,
# source preserved, unreadable/failed/wrong-size errors.
bun test plugins/publishings/shipinhao-pub/tests/shipinhao-pub.test.ts --test-name-pattern "3:4|crop"
# 3 pass, 0 fail — crop refusal before browser launch, finally cleanup, no temp crop on post-crop
# validation refusal.
```

## 3. YouTube Shorts — `--preflight`, then private upload

Run the offline readiness check before requesting approval or building an upload payload:

```bash
bun plugins/publishings/youtube-pub/src/index.ts --preflight
```

It reuses the upload client's credentials loader (complete `KK_YOUTUBE_CLIENT_ID`,
`KK_YOUTUBE_CLIENT_SECRET`, `KK_YOUTUBE_REFRESH_TOKEN` environment wins over an owner-only file
`~/.config/kk/youtube-oauth.json` with mode `600` holding `client_id`, `client_secret`,
`refresh_token`), makes zero HTTP requests, triggers no token refresh and prints no secrets.
Observed in the 0551 replay with an isolated `HOME`:

- absent configuration → exit 1, redacted guidance:
  `youtube-pub preflight failed: youtube-pub needs OAuth2 credentials: set KK_YOUTUBE_CLIENT_ID, KK_YOUTUBE_CLIENT_SECRET, KK_YOUTUBE_REFRESH_TOKEN or place ~/.config/kk/youtube-oauth.json (mode 0600) — set KK_YOUTUBE_CLIENT_ID, KK_YOUTUBE_CLIENT_SECRET, KK_YOUTUBE_REFRESH_TOKEN or write ~/.config/kk/youtube-oauth.json with client_id, client_secret, refresh_token and run: chmod 600 ~/.config/kk/youtube-oauth.json`
- synthetic credentials file at mode `600` → exit 0,
  `youtube-pub preflight ready: OAuth2 credentials configured`
- the same file at mode `644` → exit 1, refusal naming `is mode 644; it must be 600` plus the same
  `chmod 600` guidance
- `--preflight --in a.json --out b.json` → exit 1,
  `Invalid arguments: --preflight cannot be combined with --in/--out`

The handoff payload (`video@youtube-pub.content.json`) is the video-gen Content **unchanged** — no
`options` block is added by the daily variants, and the client's private-first default applies
(`options.privacyStatus` accepts `private`, `unlisted` or `public`). Other values fail validation.
`metadata.privacyStatus` cannot override the private default. The Content must be
`videoGenContentSchema`-valid: `format: "video"`, `metadata.videoPath` pointing at a readable MP4,
`height > width`, `durationSec <= 180`. Upload is a single remote action per run (one `videos.insert`
costs 1600 quota units); a 403 `quotaExceeded` is reported as-is and never retried.

Remote invoke (only after explicit operator approval; default private):

```bash
kk executor run youtube-pub --in <payload.json> --out <result.json>
```

Offline fixture proof run in the 0551 replay:

```bash
bun test plugins/publishings/youtube-pub/tests/youtube-pub.test.ts
# 26 pass, 0 fail — fake-fetch token refresh and resumable upload with privacyStatus private by
# default, explicit public/unlisted override, refused unknown values, metadata override ignored,
# quota 403 not retried, no secrets in Result/messages, offline preflight contract.
```
