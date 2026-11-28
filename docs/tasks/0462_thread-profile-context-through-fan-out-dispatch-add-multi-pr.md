---
schema_version: 1
name: Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:08.023Z
updated_at: "2026-11-28T20:11:18.085Z"
feature_id: G211

dependencies: ["0460", "0461"]
priority: P2
estimate_hours: 5
---

## 0462. Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs

### Background

0460 supplies one keyed payload and receipt namespace per ITC target, and 0461 supplies the Surfdash fixed-locale profiles. In `apps/cli/src/publish-core.ts:552–616`, `sendRows` already runs one fan-out per row with its isolated payload, and `fanout.ts:418–450` forwards that Content file into the named plugin. The canonical article path uses ITC to build adaptation variants, freezes them in a bundle, then publishes through the matrix (ADR-053).

**Refine corrections (2026-11-28)**

- The original design left a possible new fan-out profile selector open. The current executor consumes the prepared payload by path and resolves the plugin by name, so the payload binding already threads locale and mode through the real dispatch path.
- The original test left fake transport placement unspecified. The generic fake skips Surfdash's locale code. Run the real plugin with a stub postsurfing subprocess and a local pre-spawn failure, then observe exactly one failed profile reattempt.
- The original docs plan omitted how the canonical matrix consumes a multi-locale preset. It keys by explicit `id` or operation and does not read manifest profile bindings. Provide an example that declares the existing row fields explicitly while preserving the default preset.

### Requirements

- [ ] R1. Prove three same-plugin profiles reach real fan-out and the plugin as independent rows, with isolated locale/mode payloads, aggregate files and receipts. Preserve direct `kk executor fan-out --target <plugin>` compatibility.
- [ ] R2. Exercise native materialize, send, reconcile and a bounded retry against three distinct locales. Show that only the failed effect-none profile is dispatched on retry and the successful receipts retain their bytes.
- [ ] R3. Document the target keys, locale precedence and a multi-locale preset example in `docs/04_DESIGN.md` with the implementation. Validate that the same example produces the three adaptation variants through ITC and three distinct matrix rows from a frozen article bundle.

**Scope.** Existing stages and preset fields. The shipped `itc-main` preset, news/digest rows, workflow topology, executor API and shared resend policy retain their existing contracts. Verification is hermetic.

### Acceptance Criteria

- [ ] AC1 — R5 — Multi-profile fan-out dispatches each profile independently and reconciles all receipts (req: R1, R2, R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T20:11:16.138Z

- **Closed — profile transport.** Isolated Content metadata carries the binding through the existing dispatcher. Plugin selection stays plugin-based.
- **Closed — example placement.** Show an opt-in preset that works through both plan paths. The matrix uses its existing explicit fields and the normal article preset keeps its single Surfdash row.

### Design

**Dispatch contract.** Use 0460's `SendRow.key` for identity, `SendRow.plugin` for the existing `--target` selector, and `SendRow.payloadPath` for the 0461 profile metadata. Use `--retry` on the ITC send stage as shipped. `sendRows` reattempts a row from its own failed effect-none receipt; the test creates exactly one eligible failure. The normal aggregate is `fanout-result.<key>.json`, a retry writes `fanout-result.<key>.retry.json`, and both passes use `receipts/<key>.json`. The key belongs to the plan/receipt and the aggregate's result entry still identifies the executable plugin. No new API in `publish-core.ts` or `fanout.ts`.

**Hermetic end-to-end proof.** In `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts`, seed a temporary work directory with the frozen `itc-options.json` snapshot and a zh draft. Run the real materialize stage. Add real en/ja variant fixtures before send. Use actual `runFanout` and `surfdash-pub` with a temporary `SURFDASH_ROOT`, a `POSTSURFING_BIN` stub that records the received post path and marks the file refined per the existing Surfdash fixture, and `SURFDASH_AUTO_PUSH=0`. Keep the generic fake transport disabled because it bypasses minting. Put a file at the ja locale directory path before send so the real write fails before spawn and yields `effect: none`. Remove the fixture obstruction and retry. Assert zh/en/ja title and body at their respective post paths, first-pass and retry evidence, one ja spawn on retry, byte-identical zh/en receipts, and successful reconcile/report with exactly three keyed receipts. Use a non-digest fixture and restore environment after the run.

**Preset handoff.** Use a fixture/example named `itc-surfdash-locales` with three `surfdash-pub` rows. Each row has matching `profile: article-<locale>`, `id: surfdash-pub.article-<locale>`, `variant: <locale>-article` and `metadata: { "locale": "<locale>" }`. ITC uses the manifest profile and matrix uses the explicit id, variant and metadata. Assert the matrix preserves all three identifiers and locale bindings using the existing plan entry point and fixture style in `apps/cli/tests/publish-matrix.test.ts`. Keep the example opt-in; a canonical matrix run still needs a bundle carrying the adapted variants.

**Prerequisites.** 0460 owns native planning/keyed receipts and 0461 owns locale resolution. Use both shipped seams. Keep the 0321 shared core and 0409 digest behavior as regression baselines.

### Plan

- [ ] R1/R2 — Add the E2E test first using the native stages, real fan-out and plugin with the local postsurfing stub. Validate the successful path, first-pass ja failure, and bounded retry with the artifact and invocation assertions above.
- [ ] R3 — Validate the opt-in fixture through native preset resolution/adaptation planning and through the canonical matrix plan against a frozen article bundle. Add the example and locale/error/filename details to `docs/04_DESIGN.md` in the implementation change.
- [ ] R1–R3 — Run the E2E, existing fan-out, matrix and 0409 locale suites, then the repo gate. Record the repeatable invocation and sampled artifact paths in the implementation's Testing evidence.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T08:45:34.443Z backlog → todo (system)

