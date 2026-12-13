---
schema_version: 1
name: "shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty"
status: backlog
template: issue
created_at: 2026-12-13T06:04:41.460Z
updated_at: "2026-12-13T07:42:37.575Z"

---

## 0547. shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty

### Background

Captured from the creation title: "shipinhao audio cover never commits: the 编辑音频封面 确认 path closes the dialog and leaves the tile empty".

### Requirements

Measured 2026-12-12 on kk-news-generate run 20261212 (receipts/shipinhao-pub.audio.json, four live attempts): after attachAudioCover reports cropReady/cropped/cleared success the 音频 form still refuses 发表音频 with 「请上传封面」. Evidence: div.cover-wrap returns to its empty state (div.cover-svg-wrap with the audio-wave icon; no preview slot, no img) and the session issues NO cover-upload request at all. A raw setInputFiles probe shows the dialog renders canvas.cr-image (imgs=0, cropper-wrap opacity 1), and clicking its footer 确认 (the only button:text-is(确认) in weui-desktop-dialog__ft) closes the dialog with the same empty result — so this is not the CROP_IMAGE selector and not audio-processing timing (reproduced with no audio attached). Needed: one headed recon with the operator watching (attach a cover by hand, press 确认, record what the tile and the network log show), then re-measure the flow. Current state: row failed/effect unknown, episode already published on surfdash, podcast, wechatmp draft, jike, weibo, threads and linkedin.

### Acceptance Criteria

<!-- Number items AC1, AC2, … (never R<n> — that is the Requirements namespace). Preferred: `Scenario: AC1 — <concrete outcome> (req: R1)` blocks with Given/When/Then, declaring both `ac_altitude: task-local` and `ac_numbering: task-local` for task-local regression criteria (altitude skips only the feature-subset check; numbering makes `(req: R<n>)` count toward requirement coverage). Parsed checkbox rows `- [ ] AC1 — <title>` are supported but never bind requirements — only `Scenario:` titles read `(req: R<n>)`. Bare `- AC1` bullets are legacy unparsed records, not a traceability bypass. Requirements use `- [ ] R1. <text>`, checked at close. Use a regression scenario proving the bug is fixed. -->

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

<!-- Fix approach and tradeoffs. Keep this short unless the issue changes architecture. -->

### Plan

<!-- Ordered debugging/fix checklist. Fill before moving to todo/wip. -->

### Root Cause

<!-- Verified underlying cause with file:line evidence. Fill once reproduced/isolated. -->

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

Investigated live on 2026-12-12 (five console visits, one headed probe per hypothesis). What is ruled out:

- **The readiness selector is not the fault.** `cropReady`, `cropped` and `cleared` all report success, so the crop dialog does mount, its `<img>` is found, and 确认 closes it.
- **Not the cover file.** 576×576 PNG (398 KB, inside the console's 1:1 / jpg-png / ≤8 MB hint) and the 1344×1344 crop both fail identically.
- **Not the audio.** Reproduced with no audio attached at all, so processing state is irrelevant.
- **Not the click mechanics.** An independent probe did `setInputFiles` on the hidden `div.cover-wrap input[type=file]`, waited 4 s, then clicked the dialog footer's only `button:text-is("确认")` — dialog closed, `div.cover-wrap` returned to its EMPTY state (`div.cover-svg-wrap`, audio-wave icon), and **no cover-upload request was issued at all**.

So the console's own 编辑音频封面 → 确认 path commits nothing for this profile, and the 音频 form then refuses `发表音频` with 「请上传封面」. Two more constraints observed afterwards: the profile's site session also expired within ~3 h of a verified login (`headed shipinhao readiness refused within 158000ms`), so any live retest needs a fresh `profile-check.ts login` first.

Next session, in order:
1. `bun plugins/publishings/shipinhao-pub/src/profile-check.ts login`, then open the console by hand and attach a cover manually. Record (a) whether the tile shows a preview after 确认, (b) the network entry for the cover upload, (c) the tile's DOM when it works. That single observation separates "the widget needs a real user gesture" from "the account/site now rejects this upload".
2. Re-measure `attachAudioCover` against that recording; the retry ladder is already at its ceiling (vendor 60 s commit budget + one re-attach), so the fix is evidence-driven, not another retry.
3. Keep the row `uncertain` until a fresh 音频管理 row carries the title. The episode itself is live on surfing.salty.vip (zh/en/ja), the podcast feed, the WeChat draft, Jike, Weibo, Threads and LinkedIn.

### Testing

<!-- Filled during verification: regression command(s), outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History
