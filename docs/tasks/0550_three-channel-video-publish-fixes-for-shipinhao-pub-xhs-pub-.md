---
schema_version: 1
name: Three-channel video publish fixes for shipinhao-pub, xhs-pub, and youtube-pub
status: todo
template: feature-impl
created_at: 2026-12-15T01:34:49.961Z
updated_at: "2026-12-15T04:04:48.782Z"
feature_id: D94
priority: P1
tags:
  - shipinhao-pub
  - xhs-pub
  - youtube-pub
  - D94

estimate_hours: 16
---

## 0550. Three-channel video publish fixes for shipinhao-pub, xhs-pub, and youtube-pub

### Background

D94 R6–R8 remain valid for the existing video Content contract (packages/kk-core/src/schemas.ts:122–141). The reported 2026-12-14 browser failures are reproduction leads. No live receipt or DOM capture is attached to the task.

**Refine corrections (2026-12-14)**
- XHS defaults to 上传图文. Select 上传视频 explicitly and adapt before validation for primary and follow-up inputs (xhs-pub/src/index.ts:141–150,300–313).
- The alleged 9:16 requirement is unconfirmed. shipinhao-pub/src/flow.ts:1700–1725 identifies a 3:4 slot and forbids silent omission. Preserve requested-cover verification.
- A fresh URL alone cannot prove a saved draft. Extend the existing freshness check at flow.ts:1445–1502 with draft manager readback.
- YouTube already resolves credentials before network access (youtube-client.ts:244–258). Add an independently callable offline check using that loader.

### Requirements

- [ ] R6: For an explicitly selected XHS video draft, adapt video-gen media and title before browser access without mutating the original Content.
- [ ] R7: For Shipinhao shortVideo drafts, normalize requested covers and require fresh persisted draft evidence before success.
- [ ] R8: Expose an offline YouTube private-upload configuration check with actionable, redacted failures.

Exclude live posting, new credential stores, changes to public submission, audio crop behavior and unrelated operations.

### Acceptance Criteria

- [ ] AC6 — R6: Xiaohongshu video bridge adapts video-gen Content cleanly (req: R6)
  Given a schema-valid generated MP4 and long Chinese title with emoji, when xhs-pub/tests/xhs-pub.test.ts prepares primary and follow-up drafts, then the validator and composer see the same path and intact title of at most 20 UTF-16 units. Missing media fails before a browser opens.
- [ ] AC7 — R7: Shipinhao shortVideo draft cover-attach and draft-receipt confirmation (req: R7)
  Given 1344×576 artwork and a create page without a receipt ID, when shipinhao-pub/tests/cover-crop.test.ts and tests/shipinhao-pub-dom.test.ts exercise upload and save, then the committed cover is verified and only one fresh matching manager entry succeeds. Stale, absent, duplicate or mismatched records fail without another save.
- [ ] AC8 — R8: YouTube Shorts OAuth2 preflight readiness and operator guidance (req: R8)
  Given isolated environment and home fixtures, when youtube-pub/tests/youtube-pub.test.ts invokes preflight, then complete environment or protected valid JSON succeeds and absent, malformed, incomplete or group-readable credentials fail with setup guidance. Assert zero HTTP requests and no secrets on either stream.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-15T04:04:46.117Z

Closed for D94. Require explicit XHS video selection, preserve native inputs and use the observed Shipinhao slot ratio. Manager confirmation is mandatory for shortVideo drafts. YouTube readiness covers local configuration only. Token validity remains an upload-time concern.

### Design

Work under plugins/publishings. Independent of 0549 because videoGenContentSchema already exists. Give 0551 the draft fields and preflight command. No WIP or parallel worktree overlap at audit.

- R6. Add adaptVideoGenDraft in xhs-pub/src/modes.ts. Resolve operation first with existing precedence. For 上传视频 drafts matching videoGenContentSchema, copy Content and metadata, fill missing video from videoPath and preserve explicit video. Trim title and take the longest whole grapheme prefix fitting XHS_NOTE_TITLE_MAX using Intl.Segmenter and JS length. Refuse empty results. Use the copy throughout both paths in src/index.ts including planVisit and composer. Keep native validation, default operation, status guards and original object intact.
- R7. In shipinhao-pub/src/flow.ts after resolveCoverPath, only for requested shortVideo drafts, reuse cover-crop.ts dimension parsing and injectable sips runner. Pass 3:4 through, otherwise center crop to 3k × 4k where k=floor(min(width/3,height/4)). Write a distinct temporary PNG, verify dimensions, clean up in finally and preserve the source. Reject unreadable or failed crops before attachment. Keep scoped file input, bounded confirm and changed-slot proof. Capture the failing dialog state in a sanitized fixture before attributing a timeout to ratio.
- R7. Use a separate same-context page for /platform/post/draftListManager. Snapshot stable IDs before save, refuse unreadable baseline, preserve create-page confirmation and poll manager within the existing receipt deadline. Require exactly one new ID with matching normalized title and description, reading saved detail for fields unavailable in list including requested cover/original state. Reuse existing result fields with observed evidence and close the page in finally. Require fixture-backed selectors. Missing evidence after click returns draft-receipt with unknown outcome. Never retry submission or accept toast, URL alone or stale match. Preserve public and other mode receipt paths.
- R8. Add standalone bun plugins/publishings/youtube-pub/src/index.ts --preflight before normal --in/--out handling. Reject mixed modes. Reuse loadYouTubeCredentials in credentials.ts unchanged, including complete environment precedence and fallback to a regular owner-only file. Print only readiness on success, otherwise return nonzero with sanitized reason, KK_YOUTUBE_CLIENT_ID, KK_YOUTUBE_CLIENT_SECRET, KK_YOUTUBE_REFRESH_TOKEN or ~/.config/kk/youtube-oauth.json with client_id, client_secret, refresh_token and chmod 600 guidance. Document in plugin README. No token refresh, payload read or upload. Preserve normal private default.

### Plan

- [ ] 0. Check Bun, sips or injected runner and sanitized manager/cover fixtures. Obtain missing selector evidence from an authorized read-only capture. Never infer live success from synthetic markup.
- [ ] 1. Establish failing AC6–8 fixtures before edits, including untouched native XHS, explicit media, cover omitted, bad crop, unchanged slot, stale manager and partial env fallback.
- [ ] 2. Implement R6 and exercise actual validation and composer input with a local MP4.
- [ ] 3. Implement R7 and run crop, DOM and shipinhao-pub.test.ts regressions, asserting bounded waits, cleanup and zero public clicks.
- [ ] 4. Implement R8 and check subprocess exit codes and redaction with synthetic credentials. Run bun run gate and pass sanitized fixtures and commands to 0551.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
