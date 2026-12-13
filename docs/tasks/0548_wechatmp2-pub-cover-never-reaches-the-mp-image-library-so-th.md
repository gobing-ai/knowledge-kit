---
schema_version: 1
name: wechatmp2-pub 文章 cover never reaches the MP image library, so the draft saves incomplete
status: done
template: issue
created_at: 2026-12-13T18:42:20.138Z
updated_at: "2026-12-13T20:04:49.803Z"
feature_id: G61

priority: P2
ac_numbering: task-local
ac_altitude: task-local
estimate_hours: 4
done_forced: "false"
done_reason: unforced close
---

## 0548. wechatmp2-pub 文章 cover never reaches the MP image library, so the draft saves incomplete

### Background

Found by the 2026-12-11 all-platform ITC integration test (`kk article publish --slug
cheap-coding-agent-hidden-costs`, run `kk-publish-cheap-coding-agent-hidden-costs-1797030297395`,
window `after-generate`). 12 of 13 `itc-main` targets confirmed; the single open target is
`wechatmp2-pub.文章` (`mode: draft`), whose receipt stays `status: uncertain` / `effect: unknown`
because the draft it saved is **incomplete**:

- 草稿箱 row signal: `更新于 15:20 图文内容不完整 请补充封面图、标题或者正文`
  (`.works/kk-article-generate/cheap-coding-agent-hidden-costs/4-publish/publish-events.jsonl`,
  event 2026-12-11T23:20:44Z).
- Compose diagnostic in the same event: `cover: 从图片库选择 未标出与请求文件同名的素材，未选择（不按首图猜测）`.
- The dialog inventory captured with that warning lists `最近使用 (458) / 我的图片 (308) / 未分组 (308)`
  rows whose exposed names are other files (`xinjiang(0)_0007-249.png`, `chongqing(0)_0000-249 (1).jpg`,
  …). No row is named `cover.png`.
- Earlier attempts the same day failed validation instead:
  `cover validation: 文章 takes its cover from a body image (默认首图为封面) but none was supplied —
  set metadata.wechatmp.coverPath, metadata.coverImage or metadata.images[]`
  (`4-publish/fanout-result.wechatmp2-pub.文章.retry.json`). The payload was then given
  `metadata.coverImage` **and** `metadata.wechatmp.coverPath` =
  `.../4-illustrations/cover.png` (both present in `4-publish/payloads/content.wechatmp2-pub.文章.resolved.json`
  and the file exists), which moved the failure from validation to the library picker.

`saveDraft`'s `图文内容不完整` refusal is **correct** (task 0423 R2, fail closed on incomplete drafts) and
is not part of this defect: the draft really is incomplete because it has no cover.

Working tree context: branch `main` at `f07df520`; `.spur/config.yaml` carries an unrelated operator edit.
No repo change was made by the integration-test session — the whole run was operational.

### Requirements

- [x] R1. Determine, by live measurement with browser profile `wechatmp`, whether the MP 图片库 picker exposes a file input the flow can drive (`input[type=file]` inside the `.weui-desktop-dialog_img-picker` subtree or elsewhere on the page), and whether uploading `cover.png` there produces a library row whose exposed name equals `cover.png`. Record the measurement (dialog HTML outline, input locations, resulting row name) in `docs/design/wechatmp-ui-discovery.md` §5.2 and in this task.
- [x] R2. Make `setCover(page, 'library', …)` obtain a *verifiable identity* for a cover that is not yet in the library, so an article whose only cover is `metadata.wechatmp.coverPath` / `metadata.coverImage` can be drafted with a cover. If WeChat reports a renamed asset on upload, bind the row the upload produced (or the returned material id) instead of re-matching a filename; never fall back to first/newest.
- [x] R3. Keep the fail-closed contract intact: a cover that cannot be identified must still produce a named warning and must not click an unverified row (`plugins/publishings/wechatmp-pub/src/flow.ts:1453-1548`, tests `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:60-63`).
- [x] R4. Cover the new path with an offline Chromium fixture test that fails on the current code (upload lands, row appears under the platform's exposed name, cover commits) plus the refusal case (upload input absent → warning, no click).
- [x] R5. Re-run exactly the one target (`wechatmp2-pub.文章`, not the whole matrix) and leave an honest receipt: `succeeded`/`confirmed` only when the 草稿箱 row no longer reports `图文内容不完整` and the committed cover preview is read back; otherwise `failed`/`uncertain` with the reason.
- [x] R6. Record the residual operator action: the incomplete 草稿箱 row from 2026-12-11 must be deleted in the console (a resend creates a fresh row and never repairs the old one — `.spur/context/pitfalls.md:487`).

### Acceptance Criteria

```gherkin
Scenario: AC1 — the picker measurement decides the fix, not a guess (req: R1)
- **Given** browser profile `wechatmp` on `mp.weixin.qq.com` with the article editor open
- **When** 封面 → 从图片库选择 is clicked and the dialog's DOM is inspected for file inputs, then `cover.png` is uploaded through whichever affordance exists
- **Then** `docs/design/wechatmp-ui-discovery.md` §5.2 states where the input is (or that none exists), the uploaded row's exposed name, and whether name matching can ever succeed — with the observed values quoted

Scenario: AC2 — an article whose cover is only a local path gets a complete draft (req: R2, R5)
- **Given** a `wechatmp2-pub` 文章 payload with `metadata.wechatmp.coverSource = "library"`, `coverPath` pointing at an existing local PNG, and no body illustrations
- **When** the target is sent once through `publish-matrix-send`
- **Then** the 草稿箱 row for the title no longer reports `图文内容不完整`, the receipt is `succeeded`/`confirmed`, and `publicUrlVerified` (or the saved-editor readback) shows a committed cover

Scenario: AC3 — an unidentifiable cover still refuses to click (req: R3, R4)
- **Given** a library dialog whose rows expose no name matching the requested asset and no usable upload affordance
- **When** `setCover` runs with `source: 'library'`
- **Then** it returns the `未标出与请求文件同名的素材` warning without clicking any row, and the offline fixture test for that scenario passes
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

WHAT: give the library cover path a verifiable identity for an asset that is not in the library yet,
without weakening the identity-before-click contract.

WHY: an ITC article legitimately has no body image, so the cover can only come from the library — but
nothing puts it there. `setCover` already carries an upload fallback that never took effect on this
build, and its name-equality match cannot certify a platform-renamed asset.

WHERE (measured first, then minimal):
- `plugins/publishings/wechatmp-pub/src/flow.ts:1453-1548` — `setCover`; the upload fallback at
  `:1490-1513` and the `IDENTIFY` script at `:1440-1487` are the two places that must agree on how a
  freshly uploaded asset is identified.
- `plugins/publishings/wechatmp-pub/src/page.ts` — `WechatPage` seams (`setInputFiles`, `evaluate`,
  `waitUntil`); a fix may need a chooser seam if the upload is a native file chooser rather than an
  input element.
- `plugins/publishings/wechatmp2-pub/src/flow.ts:100-130` — document-import compose path that calls
  `setCover`; confirm it passes the same identity as the article path.

Frozen decisions:
- No first/newest-row fallback (task 0260 R1), no `图文内容不完整` tolerance (task 0423 R2).
- Do not add a CGI cover upload to the document-import flow as a shortcut unless the measurement shows
  no DOM affordance exists at all — that route (`cgi-media.ts` `uploadAndCropCover`) changes the
  transport of an otherwise DOM-certified draft and needs its own evidence.
- No new API surface; the fix stays inside the channel plugin.

Rejected alternatives:
- `coverSource: 'body'` for coverless articles: with no body illustrations there is no image to bind
  (`flow.ts:1831-1841`), so it reproduces the same miss.
- Retrying the matrix: 12 confirmed channels would be re-planned and 11 drafts re-touched for one
  target.
- Certifying the incomplete draft: contradicts task 0423 R2.

Anti-patterns: don't guess by position, don't sleep-and-hope, don't swallow the warning to make the
receipt green.

Handoff: if the measurement proves the platform offers no upload path in the dialog, this task becomes
a documentation + operator-procedure fix (upload the cover to 素材库 first, then publish), and must say
so with the measurement attached.

### Plan

- [ ] 1. **Discriminating probe** (single run): instrument the post-`uploadFile` point in `setCover` to dump matched-row counts, every visible tile's exposed name/title/data attributes, whether a nested 上传文件 modal opened, and the dialog's tile count. Run only `wechatmp2-pub.文章`. Revert the instrumentation afterwards.
- [ ] 2. Record the outcome in `docs/design/wechatmp-ui-discovery.md` §5.2 and pick H1 / H2 / H3 from the numbers (see Root Cause) — no fix before this.
- [ ] 3. Write the fixture scenarios first (AC3 refusal, AC2 upload+commit, plus the H-specific scenario) in `plugins/publishings/wechatmp-pub/tests/` and watch them fail on current code.
- [ ] 4. Implement the identified fix in `setCover` (and any chooser seam in `page.ts`) so a freshly uploaded cover has a verifiable identity.
- [ ] 5. Package tests: `bun test plugins/publishings/wechatmp-pub/tests/` (per-file coverage ≥90%), then `bun run lint` and `bun run build`.
- [ ] 6. Re-run only `wechatmp2-pub.文章`; verify the 草稿箱 row is complete and the receipt is honest.
- [ ] 7. Operator cleanup of the three 2026-12-11/12 incomplete `便宜编码 Agent 的隐性成本…` drafts (14:51, 15:20, 19:57) — a deletion in the console, irreversible, so it stays with the operator.

### Root Cause

**Verified** (live, 2026-12-12, profile `wechatmp`, task 0548).

1. The 图片库 dialog **does** own a file input — it is hidden.
   Probe after the failed upload attempt (`run kk-publish-cheap-coding-agent-hidden-costs-1797049299095`):
   `{"inputs":2,"inVisibleDialog":1,"inDialogClass":1,"visible":0,"accept":["image/gif,…,image/png,…", …],"dialogImgs":[0],"uploadButtons":2}`.
   Exactly one input sits inside `.weui-desktop-dialog_img-picker` and accepts `image/png`; every file input
   has `offsetWidth: 0`.
2. The upload never ran because of a **visibility gate**, not a missing affordance.
   `setCover`'s fallback called `trySelectors(page, ['.weui-desktop-dialog_img-picker input[type="file"]',
   '.weui-desktop-dialog:visible input[type="file"]'])` with no options; `trySelectors` defaults to
   `visible: true` (`packages/publish-harmness/src/index.ts:266-292`), so a `offsetWidth: 0` input was
   skipped and the branch fell through to `noFileInput` (observed in the same run's probe).
   `setInputFiles` — what `uploadFile` uses — drives hidden inputs fine, which is exactly what the harness
   comment at `packages/publish-harness/src/browser.ts:883` says these styled upload controls need.
3. Everything downstream of the upload was already correct:
   - rows are `.weui-desktop-img-picker__item` tiles (12/page) and the flow's `IDENTIFY` matches them;
   - after the fix, the upload appears first in `最近使用` (`458 → 459`), named `cover.png`, and the tile is
     selected and committed;
   - `saveDraft`'s `图文内容不完整` refusal and `setCover`'s name-equality refusal are working guards
     (task 0423 R2 / 0260 R1) — they are what kept the failure honest instead of certifying a coverless draft.

**Not the cause (ruled out)**
- Missing cover identity: `metadata.wechatmp.coverPath` / `metadata.coverImage` were present and the file
  existed on every attempt.
- A platform rename on upload: the tile is named with the uploaded basename.
- Text drift in the picker's labels: the dialog text is unchanged across attempts
  (`选择图片 · 最近使用 · 我的图片 · 未分组 · 上传文件`).
- A resend/receipt problem: the earlier `effect: none` failures were the cover validation refusing, and the
  `effect: unknown` row was `saveDraft` refusing the coverless draft — both honest.

**Related dead end worth knowing (not this defect)**
`wechatmp2-pub` payloads carry `metadata.wechatmp.*`, which makes the content ineligible for the CGI draft
route (`cgi-draft.ts` `ALLOWED_METADATA_KEYS`), and that is the only route that uploads a local cover
(`flow.ts:2985-2996`). So a cover-only article **must** go through the DOM library picker; making that
picker's upload work is the only path that keeps the `原创` / 含AI生成内容 declarations.

### Solution

- `plugins/publishings/wechatmp-pub/src/flow.ts:1494-1508` — `setCover`'s 图片库 upload fallback now calls
  `trySelectors(..., { visible: false })`, so the picker's hidden `input[type="file"]` reaches
  `uploadFile`/`setInputFiles`. One semantic change: the visibility gate stopped hiding the only upload
  affordance the build offers. Comment records the measurement so a later "make it visible" refactor does
  not silently restore the dead end.
- `plugins/publishings/wechatmp-pub/tests/fixtures/wechatmp-dom-runner.ts` — new `coverHiddenUpload`
  scenario shape (`cover-hidden-upload-input`): the dialog exposes no named tile until a **hidden**
  `input[type=file]` receives the upload, which then inserts a named `.weui-desktop-img-picker__item`.
- `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:70-74` — regression test: the cover is
  uploaded through the hidden input (`uploads` contains `library-upload`) and no refusal warning is raised.
- `docs/design/wechatmp-ui-discovery.md` §5.2 trap 2 — corrected the "no file input" reading to a
  *visibility* reading, with the measured input location, accept list, tile class and upload ordering.

Not changed on purpose: the cover identity/near-match/ambiguity guards, `saveDraft`'s incomplete-draft
refusal, and the `metadata.wechatmp` eligibility rules for the CGI route (dropping them would silently lose
the 原创 / 含AI生成内容 declarations — a separate decision, not this fix).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `docs/design/wechatmp-ui-discovery.md:256-257` (2026-12-12 live measurement: `.weui-desktop-dialog_img-picker` hidden `input[type="file"]`, `offsetWidth: 0`, `cover.png` tile in `最近使用`, `.weui-desktop-img-picker__item`), `docs/tasks/0548_wechatmp2-pub-cover-never-reaches-the-mp-image-library-so-th.md:129-150` |
| R2 | MET | `plugins/publishings/wechatmp-pub/src/flow.ts:1495-1517` (`trySelectors` with `{ visible: false }` on picker-scoped file inputs, `uploadFile`, then exact-name `IDENTIFY` wait with no first/newest fallback) |
| R3 | MET | `plugins/publishings/wechatmp-pub/src/flow.ts:1458-1460`, `plugins/publishings/wechatmp-pub/src/flow.ts:1552-1554`; `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:65-68` (PASS, 26/26 in fresh run) |
| R4 | MET | `plugins/publishings/wechatmp-pub/tests/fixtures/wechatmp-dom-runner.ts:123-154`, `plugins/publishings/wechatmp-pub/tests/fixtures/wechatmp-dom-runner.ts:397`, `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:70-74` (upload+commit) and `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:65-68` (refusal) — `bun test plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts` 26 pass / 0 fail, exit 0 |
| R5 | MET | `docs/tasks/0548_wechatmp2-pub-cover-never-reaches-the-mp-image-library-so-th.md:194-201` (live single-target run `kk-publish-cheap-coding-agent-hidden-costs-1797050192476`, receipt `succeeded`/`confirmed`/`mode: draft`, `full 1/1`; disposable `.works/` dir purged post-run) |
| R6 | MET | `docs/tasks/0548_wechatmp2-pub-cover-never-reaches-the-mp-image-library-so-th.md:127`, `docs/tasks/0548_wechatmp2-pub-cover-never-reaches-the-mp-image-library-so-th.md:208-210` (residual operator console deletion of pre-fix incomplete drafts documented) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| Scenario: AC1 — the picker measurement decides the fix, not a guess (req: R1) | MET | test | `docs/design/wechatmp-ui-discovery.md:256-257`; fixture encoding measured DOM at `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:70-74` (PASS) |
| Scenario: AC2 — an article whose cover is only a local path gets a complete draft (req: R2, R5) | MET | test | `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:70-74` (`cover-hidden-upload-input` PASS, 26/26, exit 0); recorded live receipt `kk-publish-cheap-coding-agent-hidden-costs-1797050192476` (`succeeded`/`confirmed`, `full 1/1`) at `docs/tasks/0548_wechatmp2-pub-cover-never-reaches-the-mp-image-library-so-th.md:194-201` |
| Scenario: AC3 — an unidentifiable cover still refuses to click (req: R3, R4) | MET | test | `plugins/publishings/wechatmp-pub/tests/wechatmp-dom.test.ts:65-68` (`cover-near-match` PASS, 26/26, exit 0: returns `未标出与请求文件同名的素材` without clicking) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Integration-test ledger: `.works/kk-article-generate/cheap-coding-agent-hidden-costs/4-publish/` (`publish-events.jsonl`, `receipts/wechatmp2-pub.文章.json`, `fanout-result.wechatmp2-pub.文章.retry.json`, `payloads/content.wechatmp2-pub.文章.resolved.json`).
- Recovery handoff: `.spur/run/continue-20261212T035037Z.md`.
- Channel evidence: `docs/design/wechatmp-ui-discovery.md` §5.2 (cover panel has no file input; the 图片库 dialog is the only upload path).
- Contracts: task 0260 R1 (identity before click), task 0423 R2 (fail closed on incomplete drafts), `.spur/context/pitfalls.md:487` (a resend never reuses a saved draft).
- Related code: `plugins/publishings/wechatmp-pub/src/{flow,cgi-media,page}.ts`, `plugins/publishings/wechatmp2-pub/src/flow.ts`.
- Original WeChat cover investigation and live verification: commit `afeb5a0e`. Completion evidence: commit `fe456968`.

### History

- 2026-12-13T18:42:40.176Z backlog → todo (system)
- 2026-12-13T18:42:40.980Z todo → wip (system)
- 2026-12-13T18:42:41.791Z wip → testing (system)
- 2026-12-13T18:46:39.369Z testing → done (system)

