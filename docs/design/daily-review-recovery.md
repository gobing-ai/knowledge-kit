# Daily news visual review and episode recovery

L6 · 2026-12-28 · Accepted design under ADR-074 and ADR-075. Tasks 0574–0582 are implemented in
this checkout; task 0583 records the pilot decision table, rollback guidance and executable gate
rehearsal. Paid cloud activation remains pending separate operator approval.
The [feature](../features/L6_daily-news-cloud-visual-review-and-podcast-artwork-recovery.md) owns scenarios R1–R12.
The [L5 contract](daily-h3-visual-review.md) remains the baseline for local decisions.

## Incident and boundaries

Three consecutive editions froze without ready cards. On 28 December the manually resumed run
also lacked its reviewer and withheld the cover. A completed recovery left the launch receipt
running. A later publish restored the article link alone. The episode has already been repaired.
Reproduce the sequence with synthetic inputs. Do not edit historical editions or resend other channels.

Keep VoxCPM and H3 on the Mac. Sequential local review preserves privacy but retains a third
model in the time budget. Cloud review with automatic local fallback increases pressure precisely
when retries are active. Prefer a remote adapter with durable pending work and explicit rollback.
A remote service adds cost, availability and disclosure risks. It cannot prevent every kernel panic.

## Review contract

1. Resolve explicit operator policy once in the shared launch and stage settings. Preserve the existing
   offline default and offline decisions. Match scheduled, interactive and recovery invocation with
   an empty shell environment. Record nonsecret model, policy revision, adapter readiness and source.
   A configured but unavailable reviewer must surface before rendering and leave recoverable evidence.
2. Start with [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite).
   Local code owns file reads, image decoding, expected dimensions, checksums and source bindings.
   Only submit approved image pixels stripped of metadata, required counts, authorized headline,
   compact factual excerpts, role, order and applicable checks. Treat text as data. Never forward
   local paths, raw inventories, URLs, credentials, full source documents or unrestricted deck context.
   No provider tools. Keep the credential in the existing secret mechanism and redact logs.
3. Reuse the executable JSON interface in plugins/kk/scripts/daily-visual-review.ts. Require named
   observations, reasons and valid normalized regions for every check. Bind the response locally to
   its request and recheck the bytes. Retain raw pseudo-text, count, mark and fidelity checks plus
   crop, overlap, typography and deck coherence checks. Missing evidence is pending. A genuine
   rejection retains the existing single visual correction limit. Transport retries never buy a render.
4. Key validated results by image bytes, editorial bindings, crop and ordered deck where relevant,
   checks, prompt, policy, model and adapter versions. Bind the current local digest on replay only
   after equivalence is proven. Persist attempt reservations before calls. Coalesce concurrent requests.
   Retry transient timeouts, 429s and server errors twice at most with bounded jitter and Retry-After
   within the shared deadline. Stop on auth, invalid output or budget exhaustion. Preserve unknown
   usage as unknown. Do not log payloads or silently load another model.

## Host and launch recovery

A shared host lease covers each heavy child until it exits, including alternate worktrees and direct
stage invocations. Reuse existing admission primitives after checking scope. Keep model residency
inside the lease, handle cancellation and process groups, bound waits and record owner identity,
start time and heartbeat. A PID alone cannot establish liveness after reboot. Use a consistent lock
order and avoid recursive acquisition. Spare lightweight work and remote waits from the lease.

Reconcile the scheduler receipt, Spur attempt, selection ownership, launch lock and immutable bundle.
For live or ambiguous ownership stop and report. For proven dead attempts preserve reservations and
completed hashes, resume only replay-safe unfinished steps under a linked attempt, and record the
terminal handoff before publish. Never clear a dirty tree, override digest drift or edit Spur DB rows.
A crash between send and settlement requires readback before any repeat. Keep kk responsible for
steps and Spur responsible for orchestration.

## Episode reconciliation

Freeze the expected cover, social image and ordered card count from enabled editorial intent before
filtering. Zero requested cards is valid. Preserve withheld reasons per asset. Keep the existing
delivery ledger separate from artwork status. Missing or rejected required art yields partial even
when audio succeeds. Unsafe text or audio stays blocked. Expose reason, next action, age and retry
state in CLI, reports and Board. Carry the same reviewer policy into a bounded recurring reconciliation
step with durable due times, deduplication and an exhausted state requiring operator action.

Bind a repair to the edition, original parent run, provider item ID, GUID, canonical URL and evidence
revision. Revalidate approved assets and safety on a new revision. Preserve the frozen original.
Read the current item and compare revision before writing under a per-item lease. Require provider
conditional writes where available and stop on unresolved conflicts. Reuse podcast-pub media upload,
card rendering and update logic. Verify all uploads before changing public content. Existing
patch-cards skips an existing region and tolerates failed uploads, so detect incomplete regions
explicitly and never infer success from that operation alone. Preserve audio attachments, title,
date, links, non-card notes, SEO and iTunes fields. Replace only the owned region and image fields.
Never create an episode or replay fan-out. Reconcile uncertain outcomes by reading before retrying.

Fetch the canonical public page and expected images with bounded cache-aware retries. Verify item
identity, episode-specific cover, social preview, one ordered card region and actual asset content.
Reject a default channel image, HTTP 200 error pages, missing bytes, duplicate cards and wrong order.
Persist the observed discrepancy and keep partial until verified. Never repeat a confirmed write
solely because an edge cache lags.

## Proof and rollout

Run `bun run test:heavy` for the integration tier. To repeat just this drill with the generated heavy-test configuration,
run `bun --config=.works/tmp/heavy-bunfig.toml test scripts/tests/daily-review-recovery.heavy.test.ts`.
Use a disposable checkout, store, real kk and Spur entry points, loopback model and podcast endpoints,
and a browser against the Board and public fixture. Deny external calls. Inject competing processes,
a dead launch, missing credentials, invalid review, throttling and a lost update response. Run twice.
Retain redacted event order, lease intervals, usage, hashes, item diffs, DOM checks and request counts
with task evidence. Expect one created episode, six ordered cards, zero duplicate sends and an
unchanged control item. Test zero cards separately. Run the full project gate on the integrated tree.
The drill writes `report.md`, `matrix.json`, events and browser screenshots under
`.works/test-artifacts/0582-daily-review-recovery/` by default. Set `KK_RECOVERY_DRILL_EVIDENCE_DIR`
to retain each run separately. The R12 pilot rehearsal also writes
`.spur/run/0583-pilot-rehearsal.md` and `.spur/run/0583-pilot-rehearsal.json`.

Use five cover views and twelve card checks as a workload, not a fixed quota. At the
[standard price](https://ai.google.dev/gemini-api/docs/pricing) checked 2026-12-28, 50–100k input
and 8–15k output tokens imply about USD 0.025–0.048 per day before retries. This is an estimate.
Measure billed usage, latency, memory pressure, swap and total runtime. Pilot gates are zero
critical false accepts on labeled defects, no lower acceptance of known-good examples than the offline
baseline, no overlapping local generation, no host memory alarm, completion inside the configured
workflow deadline and a USD 0.05 reference-day review target including retries. Set a separate
operator-approved hard ceiling before real calls. Missing measurements hold activation.
Use approved synthetic or cleared materials only. Roll back explicitly to offline mode under host
admission or leave reviews pending. Preserve evidence and outstanding repairs. No automatic rollout.

### Pilot decision table

The rehearsal in `scripts/tests/daily-review-recovery.heavy.test.ts` (R12 / task 0583) is synthetic:
it proves the gate and rollback mechanics but cannot establish real accuracy or cost. Operator-approved
measurement on the cleared labeled set (same bytes and bindings under `offline` and opt-in `gemini`
policies) and the seventeen-review reference workload (5 cover views + 12 card checks: 6 cards ×
raw/final) decides activation. Record model, policy revision, adapter revision, prompt revision,
latency, swap before/after and peak memory. Each row is a gate: a missing measurement or any failed
target yields **HOLD**.

| Gate | Measurement | Target | Missing / failed |
| --- | --- | --- | --- |
| Labeled evaluation set | Same cleared labeled layers evaluated under both `offline` and opt-in `gemini` policies | same labeled set and counts in both arms | HOLD |
| Critical accuracy | Cloud decisions on the labeled set that accept a labeled critical defect | zero critical false accepts and every labeled defect explicitly rejected (offline baseline also zero) | HOLD |
| Known-good acceptance | Cloud acceptance of labeled known-good layers against the offline baseline | cloud ≥ offline (no regression) | HOLD |
| Reference-day cost | Ledger settled charges plus the reserved bound for every unknown charge and every billed retry across the 17-review workload (5 cover views + 12 card checks) | at most USD 0.05 per reference day | HOLD |
| Local generation | VoxCPM and H3 heavy execution intervals on the shared host lease | no overlapping local generation | HOLD |
| Host memory | `kern.memorystatus_vm_pressure_level` where exposed, host swap used before/after, peak process-group RSS | pressure ≤ 1 (normal), swap growth ≤ 256 MiB, peak RSS ≤ 1 GiB; swap and peak recorded | HOLD |
| Elapsed time | Wall time of the reference review workload against the configured workflow deadline (`--timeout-ms`, default 13,500 s) | completion inside the deadline | HOLD |
| Recorded versions | Model, policy revision, adapter revision, prompt revision, latency, swap and peak memory | all recorded in retained evidence | HOLD |
| Operator approval (separate) | Paid calls, hard ceiling (`workflows.kk-news-generate.visual_review_limit_usd`), activation | explicit operator approval for each; never inferred from a rehearsal GO | not activated |
| Rollback | Explicit switch to `visual_review_mode: offline` under host admission or leave reviews pending | pending repairs, review evidence and the local generation policy preserved; zero remote calls | HOLD / no automatic rollout |

L5 compatibility: `offline` keeps the [L5 contract](daily-h3-visual-review.md) as the baseline for
local review decisions, review versions and resume; the cloud adapter is opt-in on the same request,
decision and ledger contract and does not alter offline artifacts.

### Explicit rollback

Switch `workflows.kk-news-generate.visual_review_mode` to `offline` (or leave pending reviews
pending) under host admission. A changed pinned policy revision is refused (exit 5) until the
operator writes `review-policy-approval.json` with `{"revision":"<offline revision>"}` in the run
directory. Rollback preserves `4-publish/artwork-status.json`, `4-publish/artwork-repair.json`, the
explicit enrollment queue, frozen bundle evidence, review receipts and `review-ledger.sqlite`, and
the 0577 local generation host lease policy; it makes zero remote calls and never auto-activates
paid review. `docs/04_DESIGN.md` mirrors the implemented config keys, CLI/report/Board surfaces and
rollback behavior. A `GO` only accepts the measured numbers; paid calls, the hard ceiling and
activation remain separate operator decisions.

## Implementation order

Spur run `kk-visual-20261228` completed planning. Readiness covers the plan only.
Tasks 0574 and 0577 can start independently. Task 0582 verifies their combined behavior before the pilot.

| Task | Feature scenarios | Prerequisites |
| --- | --- | --- |
| [0574 · Resolve daily reviewer policy across entry points](../tasks/0574_resolve-daily-reviewer-policy-across-entry-points.md) | R1 | None |
| [0575 · Add a privacy bounded Gemini visual reviewer](../tasks/0575_add-a-privacy-bounded-gemini-visual-reviewer.md) | R2, R3 | 0574 |
| [0576 · Bound cloud attempts and reuse verified decisions](../tasks/0576_bound-cloud-attempts-and-reuse-verified-decisions.md) | R4, R5 | 0575 |
| [0577 · Serialize local voice and image generation on each host](../tasks/0577_serialize-local-voice-and-image-generation-on-each-host.md) | R6 | None |
| [0578 · Reconcile interrupted news launches before publication](../tasks/0578_reconcile-interrupted-news-launches-before-publication.md) | R7 | 0574, 0577 |
| [0579 · Expose partial podcast artwork delivery in CLI and Board](../tasks/0579_expose-partial-podcast-artwork-delivery-in-cli-and-board.md) | R8 | 0576, 0578 |
| [0580 · Repair only the bound podcast episode after late review](../tasks/0580_repair-only-the-bound-podcast-episode-after-late-review.md) | R9 | 0579 |
| [0581 · Verify podcast artwork on the public episode page](../tasks/0581_verify-podcast-artwork-on-the-public-episode-page.md) | R10 | 0580 |
| [0582 · Exercise integrated daily recovery through real entry points](../tasks/0582_exercise-integrated-daily-recovery-through-real-entry-points.md) | R11 | 0581 |
| [0583 · Document and gate the cloud review pilot and rollback](../tasks/0583_document-and-gate-the-cloud-review-pilot-and-rollback.md) | R12 | 0582 |
