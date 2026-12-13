# Daily H3 visual review

L5 extends the daily typography and scene rules from task 0539 under ADR-070.
Local rendering is opt-in. Scheduled activation requires separate rollout approval.

## Existing local settings

Use the commented block in `plugins/kk/config.example.yaml` under the existing workflows mapping.
The empty fallback string omits the fallback field. The literal string `false` can be interpreted
as a provider name. Clear any reference provider override. Check that the image-gen plugin has
an executable H3_IMAGE_MLX_BIN and mounted weights. Preserve existing unrelated settings.
An explicit local cover pin also routes opted-in inline figures and cover reference attempts to
H3. Pin XHS separately for local cards. Each local pin suppresses inherited fallback settings.
Restore the previous workflow block for rollback.

## Evidence and scope

On 2026-12-12 the local cover took 287 s. The one-to-three token scene appeared to show four
layers and lost both edges in a square crop. A 273 s filmstrip and waveform scene held together
but touched the badge. A 319 s card showed pseudo-lettering. The 768 × 1024 raw card became a
1080 × 1440 composite. Rehearsal artifacts are local under `.works/tmp/test-0539-h3/` and
`centered/`. Use synthetic equivalents in CI. A cover plus six serial cards projects to about
37 minutes before retries. Measure the real scheduler budget before proposing a schedule change.

## Data flow and ownership

1. Resolve the same effective provider in news CLI, installed stage execution and optional inline
   dispatch. Explicit local mode excludes cloud reference routes and fallback. Preflight checks the
   wrapper, runtime, actual model mount, writable staging, space and available execution window.
   Serialize MLX work. Keep non-news paths and explicit operator choices intact.
2. Editorial owns admitted IDs, facts, uncertainty and frozen wording. Derive a per-run scene record
   for each role with source ID, claim, action, object, relation, optional allowed reference digest
   and framing. Check prior available daily plans locally. A missing archive is a cold start.
   Treat copied art as appearance guidance only. Never fetch extra images without permission.
3. Share palette, materials, light and type tokens, with separate format instructions. Use deep
   indigo, cyan and amber edges, tactile surfaces, white Chinese type and a small show emblem.
   Remove white/pastel card modifiers only on the daily path. Keep text and branding deterministic.
   Measure actual transformed focus boxes against the badge, headline and crop masks. Recover by
   repositioning when possible. Render the card panel edge to edge with its own text safe area.
4. Review raw image and final crops separately. Geometry checks measure visible content. A local
   visual reviewer checks semantics, exact counts, invented text and similarity against sources.
   Record observed evidence and region. Missing or ambiguous review means pending. Operators can
   inspect the evidence. No unapproved remote judge or implicit dependency installation.
5. Keep atomic per-image records in the run directory. Hash admitted evidence, scene, reference,
   model, style, preset and framing separately from copy, font, badge, crop and review versions.
   Index alone cannot identify an artifact. A copy change can reuse approved raw art. A scene
   change invalidates raw and derived outputs. Publish only matching accepted artifacts, including
   on resume and when stale manifests exist. Preserve optional channel failure semantics.
6. Persist the visual retry reservation before invoking a corrected render. Serialize competing
   resumes. One visual retry per original input across restarts. Track transport and overflow
   retries separately and bound total wall time. Interrupted or unknown outcomes need reconciliation.
   Preserve the last accepted version for audit without substituting it for current rejected art.

## Replay and release

Use product, policy, research, market and abstract fixtures. Include a case with two adjacent days
on one topic. Run the installed candidate from a clean directory. Capture wide, square, social and
portrait contact sheets, plan and artifact digests, provider attempts, timing, review verdicts and
cost-free resume logs. Reuse the same work directory for the second pass of each isolated case.
Reject false quantities, clipped or obscured action, invented lettering, duplicate scenes and
unreviewed packaging. Report human assessment separately from automated checks. No publishing,
cron changes or default activation during planning or replay. P2 longitudinal analytics is deferred.

## Implementation order

[Feature L5](../features/L5_local-h3-daily-news-artwork-and-visual-review.md) contains the seven
acceptance scenarios. The original 39-hour estimate excludes live GPU replay.

| Task | Depends on | Hours | Deliverable |
| --- | --- | ---: | --- |
| 0540 | 0539 baseline | 5 | Local routing for the cover, cards, reference attempts and optional figures |
| 0541 | 0540 | 5 | MLX readiness, serial admission and time budget |
| 0542 | 0539 baseline | 6 | Shared brand tokens, daily dark card layout and crop geometry |
| 0543 | 0539 baseline | 6 | Per-story evidence, reference handling and cross-day repetition checks |
| 0544 | 0542, 0543 | 6 | Review raw and composed images and exclude unaccepted outputs |
| 0545 | 0540, 0544 | 6 | Selective reuse, interruption recovery and one visual retry |
| 0546 | 0541, 0545 | 5 | Installed historical replay and rollout recommendation |

Run the routing and readiness cases together. Check reference attempts against the local
provider pin. Keep generic decks as a control for changes to the internal daily recipe.

The current installation may differ from the checkout. Verify the packaged skill root and
stage bundle before replay. A fresh result requires a clean test run directory. Never overwrite
the original edition. To test resume, rerun against that test directory with the same inputs.

## Local review and release (0544)

The daily H3 stages create a `review/` directory under `23-cover`, `25-xhs` and, if enabled,
`22-article/illustrations`. Inspect `inventory.json` and each `*.request.json`. The request gives the
absolute image path, SHA-256, date, context, required checks, source file hashes and an
`inputDigest`. Open the image at full size. Consult the source material in the bindings and
the full ordered deck for coherence. Inspect the protected headline as one reading unit.

- For raw art, inspect pseudo-text, quantities, stray marks and fidelity to the source.
  Count visible objects, including partial objects and shadows that look like separate layers.
- For the wide, square, WeChat and social views and composed cards, inspect clipping, overlap,
  authorized type and readability, role and coherence. Confirm that type matches the brief,
  especially decimals, model names and units. Never pass a check you cannot assess.

### Offline decisions

Place a sibling `<key>.decision.json` next to each `<key>.request.json`. Copy the exact
`inputDigest`, provide a nonempty `reviewer` and `version` (both strings), an `outcome`, and a
`checks` array with one entry per requested name. A single check might read

```json
{"name":"quantity","result":"fail","observed":"Four slabs are visible","region":[0.3,0.2,0.4,0.6],"reason":"The story says threefold"}
```

The region is normalized top-left x, y, width and height. Mark `accepted` only when every
check passes. Mark `rejected` if any check fails. Leave unavailable or unclear evidence
`pending`. Mismatched, missing and ambiguous responses stay pending. The local decision takes
precedence, including when stale. Reinspect the new request before replacing a stale decision.

For unattended review, set `KK_DAILY_VISUAL_REVIEWER` to an absolute executable path on the
local machine. The executable takes one request as JSON on stdin, reads the referenced image
bytes and sources, and emits one decision object as JSON on stdout (64 KiB limit, 60 s timeout).
Use a trusted offline tool. The adapter does not sandbox the executable. No visual model ships
with this command. Neither OCR nor a successful render establishes approval.

```sh
bun plugins/kk/scripts/daily-visual-review.ts "$WORK_DIR" "$YYYYMMDD"
```

This replays decisions against the current inventory. A nonzero exit means at least one group
still needs attention or no inventory exists. Inspect each `report.json` and `*.receipt.json`.
Refresh changed source plans by rerunning their render stages first. For an approved deck,
rerun `kk news generate-cards --work-dir "$WORK_DIR"` with the same run options to assemble
the card manifests. Rebuild variants with `kk news generate-bundle --stage variants --work-dir
"$WORK_DIR"` and the normal run options, then follow the usual safety and freeze stages.
An unapproved group is withheld. Text, audio and independently reviewed groups can continue.
If bound bytes change after variants are built, freeze fails and requires rebuilding variants.

## Resuming local artwork (0545)

Rerun the affected daily render stage with the same working directory and date. Run
`daily-cover` before `daily-cover-normalize` after changing the brief. The normalize stage
refuses a mismatched input. Use `kk news generate-cards --work-dir "$WORK_DIR"` with the
original options for the deck. Neither operation publishes.

Each of `23-cover` and `25-xhs` has an independent `art-cache/`. A short SQLite writer
lease serializes local stage invocations and releases on process death. If the 5 s lock
wait expires, wait for the active stage to finish before resuming. The stage reconstructs
the ordered manifests from the current plan. Old unkeyed files never establish reuse.
Removing a card drops it from that set. Reordering reuses scene pixels and checks the
revised deck. A new source or reference digest requires new raw art. Copy changes and
review version changes use existing raw bytes and rerun composition and review.

Inspect `art-cache/<scene digest>/{original,correction}/` for the launch reservation,
provider output, file hashes and digest-addressed review evidence. The first rejection
records a failed check. The next render reserves its reason-specific correction in
`correction/launch.json` before the provider starts. The prompt comes from a fixed
instruction for the failed check. Rewriting the prompt or changing card order cannot
create another reservation. A valid completed response can be recovered after interruption.
If only the reservation remains, verify the original provider output and recover its
complete response from that same attempt if available. Otherwise keep the group withheld.
Never clear a reservation to force another render. A second rejection remains withheld
even if a later deck places the scene elsewhere. Normal provider transport handling and
deterministic layout refusals have separate budgets. Only current, accepted files can
enter the variants and freeze checks described above.

## Offline replay and rollout assessment (0546)

**Hold scheduled activation.** The packaged candidate passed the offline routing, layout,
review, omission and reuse checks. The five editions still need fresh local H3 generation
and independent visual decisions for complete decks. A synthetic acceptance control cannot
establish scene fidelity, counts, type quality or GPU budget.

From the checkout root on macOS with Bun, sips and the project's installed Playwright Chromium,
run the following commands. They rebuild the local candidate and create a new isolated run.

```sh
bun test apps/cli/tests/daily-h3-replay-0546.test.ts
ls -td .works/tmp/test-0546/replay-* | head -1
```

The test builds the CLI and plugins into a private candidate directory, packs and extracts
the candidate, and verifies the packaged Chinese font against the staged copy. It links the
existing dependency tree and runs a
news launch dry run from an empty directory, verifies that the shipped skills resolve there
and proves a mismatched scripts directory is refused. A local stub answers the executor probe.
The test invokes the packaged editorial, cover, normalization, card and variant stages directly.
The image plugin and Chromium compositor run with geometric fixture bytes in place of H3.
The synthetic reviewer checks the fixture hashes and injects pending controls. It never grades
the saved real samples. The replay does not run the publishing workflow or change an installation.

Read `report.json` for per-case source ordinals, normalized plan hashes, route and actual provider,
packaged skill and tarball hashes, elapsed milliseconds, render calls, retry counts, dimensions,
image hashes and decisions. Compare `covers.png` and `cards.png` with `saved-h3.png` separately.
Each case uses one redacted item from the archived script plan. The original episode cover may
feature a different lead story. Original cards missing at the corresponding ordinal are marked
unavailable. Missing local archives or H3 evidence never become synthetic historical images.

| Edition | Fixture and source ordinal | Control outcome |
| --- | --- | --- |
| 20261208 | Abstract financial uncertainty, 11 | Pending raw detail withheld the deck. Cover, audio and article remained. |
| 20261209 | Usage policy, 6 | Cover and three cards admitted by fixture checks. |
| 20261210 | Research encoder, 7 | Pending square withheld the cover. The cards remained. |
| 20261211 | Market decline, 4 | Cover and three cards admitted by fixture checks. |
| 20261212 | Product release, 1 | The white title keeps GPT-6.3 Astra together. |

The comparison run took 26.2 s, including package extraction and contact sheets. Each edition
used four fixture calls initially and zero on resume. All 55 image hashes matched on replay.
The repeated December 12 scene was blocked in the adjacent-day control. There were no live
provider or publication calls. In the local archive the first three selected stories lacked
matching card renders. December 11 and 12 had direct card comparisons.

The original December 12 cover broke after GPT-6 and reduced the remainder to blue text.
The new square and wide controls keep GPT-6.3 Astra intact. A first research preview orphaned
the final 器. The compositor now fits 五类信号共用编码器 on one line and preserves explicit
line breaks. The older white card panel and the new dark card show the change in contrast.
The saved local samples show a stronger audio and film motif than the earlier generic laptop.
The original apparent fourth layer and pseudo-lettering remain failed examples. Reframing the
bubble clears the badge in the saved comparison. These observations do not certify other dates,
the unseen remainder of the product deck or market and policy imagery.
