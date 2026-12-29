---
schema_version: 1
name: Add a privacy bounded Gemini visual reviewer
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.239Z
updated_at: "2026-12-29T03:48:22.242Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0574"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0575. Add a privacy bounded Gemini visual reviewer

### Background

Implements R2 — Cloud review transmits only approved artwork and essential context.
Implements R3 — Semantic decisions remain bound to local evidence.

plugins/kk/scripts/daily-visual-review.ts:65 validates evidence locally and :119 starts the executable. plugins/kk/scripts/daily-stages.ts:7051 builds a deck containing paths and hashes.

**Refine corrections (2026-12-28)**
- Forwarding the local JSON would disclose paths and source context. Build a separate outbound projection.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Adapt the existing JSON interface. Strip metadata and allowlist facts, disable tools, enforce dimensions and digest locally, validate regions and every raw, crop and deck observation.
- [x] R2. Given a reviewed input contract and a fixture with secrets, absolute paths, source URLs and private text, when the Gemini 3.1 Flash-Lite adapter builds a request, ensure only the bound image and allowlisted editorial facts and checks leave the host and disabled cloud mode makes zero remote calls.
- [x] R3. Given a raw image, its final crops and an ordered card deck, when responses include malformed regions, missing checks, explicit rejections or altered inputs, ensure only complete matching passes are accepted, explicit failures remain rejected and ambiguous evidence stays pending without changing the visual repair allowance.

Scope boundary. Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Cloud review transmits only approved artwork and essential context (req: R1; R2)
  Given a reviewed input contract and a fixture with secrets, absolute paths, source URLs and private text
  When the Gemini 3.1 Flash-Lite adapter builds a request
  Then only the bound image and allowlisted editorial facts and checks leave the host and disabled cloud mode makes zero remote calls

Scenario: AC2 — Semantic decisions remain bound to local evidence (req: R1; R3)
  Given a raw image, its final crops and an ordered card deck
  When responses include malformed regions, missing checks, explicit rejections or altered inputs
  Then only complete matching passes are accepted, explicit failures remain rejected and ambiguous evidence stays pending without changing the visual repair allowance
```

Verify with `bun test plugins/kk/tests/daily-visual-review.test.ts`. Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.

### Q&A

**Decision (2026-12-28)** Forwarding the local JSON would disclose paths and source context. Build a separate outbound projection. Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add plugins/kk/scripts/daily-gemini-review.ts as the executable adapter. Read the local v1 request from stdin and return a single decision on stdout. Check approved roots, decoded dimensions and hashes before and after. Re-encode pixels without metadata. Permit only role, order, checks, count and explicitly cleared headline and fact fragments. For coherence use only authorized, hash-verified ordered thumbnails. Fail pending on missing consent. Use Gemini 3.1 Flash-Lite structured output without tools. Reject extra or duplicate checks, invalid normalized regions, contradictory outcomes and stale bytes. Locally attach the original digest and version. Preserve human precedence, raw/final checks, explicit rejection and one visual correction.

Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R2, AC2 covers L6 R3. Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0574 policy selection and offline no-call behavior. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/kk/tests/daily-visual-review.test.ts` (extend existing tests or create missing fixtures). Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.
3. Implement R1 at the named boundaries and exercise R2 via AC1 and R3 via AC2. Preserve the scope limits above.
4. Run `bun test plugins/kk/tests/daily-visual-review.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Implements task 0575 (L6 R1–R3, AC1/AC2): a dependency-free Gemini 3.1 Flash-Lite executable adapter with a separate privacy-bounded outbound projection, local byte/dimension/hash checks, and fail-closed pending semantics.

| File:line | Change |
| --- | --- |
| `plugins/kk/scripts/daily-gemini-review.ts:15` | New executable adapter (Bun/Node builtins only) implementing the stdin/stdout v1 decision contract, with an injectable `runGeminiReview` wrapper and exported `reviewWithGemini`. |
| `plugins/kk/scripts/daily-gemini-review.ts:497` | `reviewWithGemini` reads the pinned `.review-policy.json` state (`KK_REVIEW_POLICY_STATE`), requires `gemini` mode/adapter, matching pinned revision, positive limit, model and `GOOGLE_API_KEY`/`GEMINI_API_KEY`; anything else fails closed pending before a call. |
| `plugins/kk/scripts/daily-gemini-review.ts:517` | Validates request shape, raw-vs-final check set (no extra/duplicate names), recomputed `inputDigest`, and approved-root paths before any outbound work. |
| `plugins/kk/scripts/daily-gemini-review.ts:228` | `boundImage` checks the image sits under the run root via realpath, matches `sha256`, decodes positive dimensions (and cover `rect` dimensions when present), and re-encodes PNG pixels, stripping metadata chunks (`:172`) before verifying dimensions again. |
| `plugins/kk/scripts/daily-gemini-review.ts:274` | `readDeck` requires an ordered deck for final card checks, verifies every entry's root, `sha256` and decode, and replaces it with re-encoded ordered thumbnails (max 256 px, never enlarged). |
| `plugins/kk/scripts/daily-gemini-review.ts:303` | `editorialProjection`/`outboundData` allowlist only role, order, checks, count and capped cleared headline/facts from known editorial fields; artwork prompts, paths, URLs, IDs, bindings and raw deck paths are never traversed. |
| `plugins/kk/scripts/daily-gemini-review.ts:555` | Outbound Gemini body is a fresh `generateContent` payload: static instruction + allowlisted JSON data + re-encoded bound image (+ ordered deck thumbnails), structured `responseSchema`/`responseMimeType`, no `tools` field. |
| `plugins/kk/scripts/daily-gemini-review.ts:577` | Single plain-HTTP attempt at `<GOOGLE_BASE_URL|default>/v1beta/models/<model>:generateContent` with `x-goog-api-key`; no tools, no retry loop, status-only redacted stderr logs, sanitized usage (`costUsd: 'unknown'`, unknown tokens as `null`). |
| `plugins/kk/scripts/daily-gemini-review.ts:614` | Re-checks bound and deck file hashes/dimensions after the call (`image-changed-during-review` pending), then validates reply outcome, per-check names/results/observations/normalized regions and outcome consistency; malformed/missing evidence stays pending, explicit failures `rejected`. |
| `plugins/kk/scripts/daily-gemini-review.ts:434` | `validateReply` rejects malformed rows, missing/extra/duplicate checks, invalid results/observations, invalid normalized regions and contradictory outcomes; accepted/rejected decisions locally attach original `inputDigest`, reviewer model and adapter version. |
| `plugins/kk/scripts/daily-visual-review.ts:254` | `evaluate` now receives the run `dir` and passes `KK_REVIEW_POLICY_STATE` to the spawned executable so the Gemini adapter can read the pinned 0574 state without importing workspace packages. |
| `plugins/kk/scripts/daily-visual-review.ts:302` | Pending adapter decisions carry their pending reason into the receipt (`missing-consent`, `invalid-region`, `image-changed-during-review`, etc.) while preserving human-decision precedence and the existing valid prior receipt short-circuit. |
| `plugins/kk/tests/daily-visual-review.test.ts:457` | Shared 0575 fixture/loopback helpers: sentinel secrets/URLs/private text, PNG metadata sentinel, ordered deck, external loopback server for synchronous `reviewArtwork` spawn, and in-process loopback for `reviewWithGemini` branches. |
| `plugins/kk/tests/daily-visual-review.test.ts:943` | AC1 loopback capture asserts zero path/URL/secret/private-text leakage in outbound bodies, metadata stripping, single bound image + ordered deck thumbnails, no tools, sanitized usage and no leakage in local receipts; offline/default/consent cases assert zero remote calls. |
| `plugins/kk/tests/daily-visual-review.test.ts:1065` | AC2 cover/card/inline receipts cover accepted, rejected and pending outcomes for malformed regions, missing/duplicate checks, stale image/deck/request bytes, unapproved roots, altered input during call, unchanged single correction marker and raw-vs-final checks. |
| `plugins/kk/tests/daily-visual-review.test.ts:1256` | In-process reply matrix exercises accepted/rejected/pending for every provider validation branch, HTTP 500 single attempt, transport unavailable, redacted logs, usage unknown fallback and `runGeminiReview` stdin/stdout errors. |
| `docs/04_DESIGN.md:3764` | Surface note: gemini mode executable may be `daily-gemini-review.ts`, outbound allowlist/metadata stripping, `GOOGLE_BASE_URL` override and pending semantics. |

Non-obvious rules:
- The outbound projection is built from a fresh allowlist object (`role`, `order`, `checks`, `count`, `headline`, `facts`) plus re-encoded image bytes; the local request JSON is never forwarded.
- Approved images must resolve (realpath) inside the run directory derived from `KK_REVIEW_POLICY_STATE`, and all source/deck hashes and dimensions are rechecked after the transport attempt.
- Final card `deck-coherence` requires a complete hash-verified ordered deck; absent, stale, unapproved or undecodable deck entries fail closed pending with no remote call.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/daily-gemini-review.ts:497, plugins/kk/scripts/daily-visual-review.ts:297, plugins/kk/scripts/daily-gemini-review.ts:175, plugins/kk/scripts/daily-gemini-review.ts:190, plugins/kk/scripts/daily-gemini-review.ts:228, plugins/kk/scripts/daily-gemini-review.ts:303, plugins/kk/scripts/daily-gemini-review.ts:333, plugins/kk/scripts/daily-gemini-review.ts:566, plugins/kk/scripts/daily-gemini-review.ts:274, plugins/kk/scripts/daily-gemini-review.ts:424, plugins/kk/scripts/daily-gemini-review.ts:434, plugins/kk/scripts/daily-gemini-review.ts:531, plugins/kk/tests/daily-visual-review.test.ts:943, plugins/kk/tests/daily-visual-review.test.ts:1256 |
| R2 | MET | plugins/kk/scripts/daily-gemini-review.ts:303, plugins/kk/scripts/daily-gemini-review.ts:333, plugins/kk/scripts/daily-gemini-review.ts:518, plugins/kk/scripts/daily-gemini-review.ts:505, plugins/kk/scripts/daily-gemini-review.ts:566, plugins/kk/scripts/daily-gemini-review.ts:577, plugins/kk/tests/daily-visual-review.test.ts:943, plugins/kk/tests/daily-visual-review.test.ts:1000, docs/04_DESIGN.md:3764, plugins/kk/config.example.yaml:31 |
| R3 | MET | plugins/kk/scripts/daily-gemini-review.ts:424, plugins/kk/scripts/daily-gemini-review.ts:434, plugins/kk/scripts/daily-gemini-review.ts:228, plugins/kk/scripts/daily-gemini-review.ts:274, plugins/kk/scripts/daily-gemini-review.ts:531, plugins/kk/scripts/daily-gemini-review.ts:614, plugins/kk/scripts/daily-visual-review.ts:254, plugins/kk/scripts/daily-visual-review.ts:302, plugins/kk/tests/daily-visual-review.test.ts:1065, plugins/kk/tests/daily-visual-review.test.ts:1112, plugins/kk/tests/daily-visual-review.test.ts:1147, plugins/kk/tests/daily-visual-review.test.ts:1218, plugins/kk/tests/daily-visual-review.test.ts:1256, plugins/kk/tests/daily-visual-review.test.ts:1444 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/review-policy.test.ts (PASS), bun scripts/lint-changed.ts .spur/rules/strict/runtime-boundaries.yaml apps/cli/src/commands/content-generate.ts apps/cli/src/commands/content-launch.ts apps/cli/src/launch.ts apps/cli/tests/content-launch.e2e.test.ts packages/kk-core/src/index.ts packages/kk-core/src/review-policy.ts packages/kk-core/tests/review-policy.test.ts plugins/kk/config.example.yaml plugins/kk/scripts/daily-gemini-review.ts plugins/kk/scripts/daily-visual-review.ts plugins/kk/tests/daily-visual-review.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/review-policy.test.ts (PASS), bun scripts/lint-changed.ts .spur/rules/strict/runtime-boundaries.yaml apps/cli/src/commands/content-generate.ts apps/cli/src/commands/content-launch.ts apps/cli/src/launch.ts apps/cli/tests/content-launch.e2e.test.ts packages/kk-core/src/index.ts packages/kk-core/src/review-policy.ts packages/kk-core/tests/review-policy.test.ts plugins/kk/config.example.yaml plugins/kk/scripts/daily-gemini-review.ts plugins/kk/scripts/daily-visual-review.ts plugins/kk/tests/daily-visual-review.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Independent review of 0575 (L6 R1–R3, AC1/AC2). No P0–P3 findings. `plugins/kk/scripts/daily-gemini-review.ts` is a builtins-only executable adapter behind the existing stdin/stdout v1 review contract; `evaluate` passes the pinned 0574 state path (`plugins/kk/scripts/daily-visual-review.ts:297`) so the installed plugin copy needs no workspace import. The outbound body is a fresh structured-output `generateContent` payload built from an allowlist (`role`, `order`, `checks`, `count`, capped `headline`/`facts`), the re-encoded bound pixels and, for final cards, hash-verified ordered 256 px PNG thumbnails: local paths, run-root paths, bindings, prompts, source URLs, IDs and the credential stay on the host, no provider `tools` field is sent, and there is exactly one transport attempt with sanitized usage (`costUsd: 'unknown'`). Request and reply validation fail closed: unapproved roots, stale request/image/deck bytes, missing consent, invalid check sets, malformed rows, extra/duplicate/missing checks, invalid normalized regions, malformed observations/reasons and contradictory outcomes stay `pending`; explicit failures stay `rejected` and preserve the single visual correction marker. A metadata probe confirmed re-encoded PNG bytes carry only `IHDR`/`IDAT`/`IEND` (no ancillary chunks survive). Verification re-run: `bun test plugins/kk/tests/daily-visual-review.test.ts` → 17 pass, 0 fail (454 expect calls); per-file coverage `daily-gemini-review.ts` 94.34% funcs / 96.17% lines and `daily-visual-review.ts` 94.44% / 97.47%. Manifest gate entries PASS (`gate:format-lint:changed`, `gate:rules:pre`, `gate:test:apps/cli`, `gate:test:packages/kk-core`). The light gate's `test-changed` does not map `plugins/kk` (not a workspace), so the new plugin test is owed to the integrated full gate. Residual P4 risks below.

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | — | none | — |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:303` | Headline/facts are forwarded verbatim (clip + whitespace-normalized) from cleared editorial fields; there is no content-level scrub, so a URL or absolute path written into cleared editorial copy would leave the host inside a fact. | Keep the cleared-copy contract; add URL/absolute-path rejection in the projection if the 0583 pilot wants defense in depth. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:497` | The approved image root is derived from `dirname(KK_REVIEW_POLICY_STATE)`. A direct invocation with a state path outside the run directory widens the approved root to that directory; the local `evaluate` always passes `<runDir>/.review-policy.json`. | Document the run-directory constraint on `KK_REVIEW_POLICY_STATE` or pin the root separately. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:228` | Non-crop layers (`raw`, `wide`, `social`, inline figures) only enforce positive integer dimensions and `<= 8192`; only cover `square`/`wechat` compare decoded dimensions with the crop `rect`. | Bind canonical cover/social dimensions when the context carries them in a follow-up if drift matters. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:17` | RAW/FINAL check lists and the `card-NN-raw` / `card-NN-final` / `figure-N-raw` grammar are duplicated from `plugins/kk/scripts/daily-visual-review.ts`; a future check-name change must update both or requests fail `invalid-checks` (pending, safe but silent). | Extract the shared constants into a sibling module or add a parity assertion. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:577` | JPEG layers (production `23-cover/<date>_07_cover_social.jpg`) are losslessly re-encoded as PNG, inflating the single request payload; token budget, retries and cost accounting belong to 0576/0583. | Measure payload size and billed usage at the 0576/0583 gates; re-encode to JPEG only if metadata-free JPEG output is verified. |
| P4 | `plugins/kk/scripts/daily-gemini-review.ts:614` | Post-call recheck covers the bound image and every deck file, but the local `evaluate`/`inspectArtwork` re-verifies only the bound layer bytes; a deck entry changing after the adapter's post-check would not be re-detected locally. | Narrow window only; 0576's deck-hash-keyed decision binding closes it. |
| P4 | `plugins/kk/tests/daily-visual-review.test.ts` | The light gate ran `gate:test:apps/cli` and `gate:test:packages/kk-core`; `scripts/test-changed.ts` does not map `plugins/kk` (not a workspace), so the new plugin test ran only in this review, not in the gate. | Owed to the integrated full gate (`bun run test` discovers `plugins/kk/**/*.test.ts`). |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T03:38:33.422Z todo → wip (system)
- 2026-12-29T03:48:20.897Z wip → testing (system)
- 2026-12-29T03:48:22.234Z testing → done (system)

