---
schema_version: 1
name: Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs
status: done
template: feature-impl
created_at: 2026-11-28T08:44:08.023Z
updated_at: "2026-11-28T20:44:19.440Z"
feature_id: G211

dependencies: ["0460", "0461"]
priority: P2
estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0462. Thread profile context through fan-out dispatch, add multi-profile E2E, and sync docs

### Background

0460 supplies one keyed payload and receipt namespace per ITC target, and 0461 supplies the Surfdash fixed-locale profiles. In `apps/cli/src/publish-core.ts:552–616`, `sendRows` already runs one fan-out per row with its isolated payload, and `fanout.ts:418–450` forwards that Content file into the named plugin. The canonical article path uses ITC to build adaptation variants, freezes them in a bundle, then publishes through the matrix (ADR-053).

**Refine corrections (2026-11-28)**

- The original design left a possible new fan-out profile selector open. The current executor consumes the prepared payload by path and resolves the plugin by name, so the payload binding already threads locale and mode through the real dispatch path.
- The original test left fake transport placement unspecified. The generic fake skips Surfdash's locale code. Run the real plugin with a stub postsurfing subprocess and a local pre-spawn failure, then observe exactly one failed profile reattempt.
- The original docs plan omitted how the canonical matrix consumes a multi-locale preset. It keys by explicit `id` or operation and does not read manifest profile bindings. Provide an example that declares the existing row fields explicitly while preserving the default preset.

### Requirements

- [x] R1. Prove three same-plugin profiles reach real fan-out and the plugin as independent rows, with isolated locale/mode payloads, aggregate files and receipts. Preserve direct `kk executor fan-out --target <plugin>` compatibility.
- [x] R2. Exercise native materialize, send, reconcile and a bounded retry against three distinct locales. Show that only the failed effect-none profile is dispatched on retry and the successful receipts retain their bytes.
- [x] R3. Document the target keys, locale precedence and a multi-locale preset example in `docs/04_DESIGN.md` with the implementation. Validate that the same example produces the three adaptation variants through ITC and three distinct matrix rows from a frozen article bundle.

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

One example preset and one hermetic end-to-end proof close G211: three profiles of one plugin dispatch independently, and a single failed profile retries alone.

- `plugins/kk/publish-presets/itc-surfdash-locales.json` — the opt-in example: three `surfdash-pub` rows with `profile: article-<locale>`, `id: surfdash-pub.article-<locale>` (the native plan's own key), `variant: <locale>-article` and `metadata.locale`. `itc-main` is untouched, so the default article run keeps one `surfdash-pub` row.
- `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:132` — the end-to-end proof, no fake transport: `itc-materialize-plan` on the frozen `itc-options.json` snapshot writes one keyed row/payload per profile; the real adaptation files (`content.en-article.json`/`content.ja-article.json`) are written before send; one `itc-send-targets` call runs actual `runFanout` against the real `surfdash-pub` with a temporary `SURFDASH_ROOT`, a postsurfing stub and `SURFDASH_AUTO_PUSH=0`.
- `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:169` — a file left at the `ja` locale directory makes that row fail **before** its spawn (`effect: none`) while zh/en succeed; the assertion set covers the two-spawn first pass, the obstruction removal, and the `--retry` pass that spawns ja alone with byte-identical zh/en receipts.
- `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:215` — the close: each locale's own title/body lands in its own post (all refined by the stub), `fanout-result.surfdash-pub.article-ja.retry.json` exists, `itc-reconcile-receipts` and `itc-report-summary` settle with exactly the three keyed receipts and no `targetContractFailure`.
- `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:260` — the same shipped preset through native resolution: three keys `surfdash-pub.article-zh|ja|en`, variants `zh-article` (shares `content.json`, adapt false), `ja-article`/`en-article` (adapt true), each carrying its `metadata.locale`; `itc-main` still resolves a single `surfdash-pub` row.
- `apps/cli/tests/publish-matrix.test.ts:1783` — the canonical matrix reads the same rows from a frozen bundle: three distinct ids, profiles, variants, locale bindings and one isolated `4-publish/payloads/content.<id>.json` per row.
- `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:229` — repeatable evidence: the run writes `.works/test-artifacts/0462/summary.json` (plan keys, first-pass statuses, retry, spawn paths, report outcome) under the repo root.
- `docs/04_DESIGN.md` — "Multi-locale preset example (2026-11-28, task 0462)": the example's field contract, the keyed artifact names, why the source-locale variant shares `content.json`, the `effect: none` + single-row retry semantics, and the bundle requirement for a canonical matrix run.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1. Prove three same-plugin profiles reach real fan-out and the plugin as independent rows with isolated locale/mode payloads, aggregates and receipts; preserve direct `kk executor fan-out --target <plugin>` compatibility | MET | `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:132` runs `itc-materialize-plan` → plan rows `surfdash-pub.article-zh |
| R2. Exercise native materialize, send, reconcile and a bounded retry against three locales; only the failed `effect: none` profile is dispatched on retry and successful receipts keep their bytes | MET | `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:169` obstructs the `ja` locale directory so that row is refused before its spawn (`status: failed`, `effect: none`) while zh/en succeed and produce exactly two spawns; `:186-196` removes the obstruction, runs `itc-send-targets --retry`, observes the third spawn (ja only), and asserts the zh/en receipt bytes are unchanged; `:215` closes with `itc-reconcile-receipts` + `itc-report-summary` → outcome `done`, three keyed receipts, no `targetContractFailure`, and `fanout-result.surfdash-pub.article-ja.retry.json` present |
| R3. Document the target keys, locale precedence and a multi-locale preset example in `docs/04_DESIGN.md`, and validate the same example through both plan paths | MET | `docs/04_DESIGN.md` — "Multi-locale preset example (2026-11-28, task 0462)" (field contract, keyed artifact names, why the source-locale variant shares `content.json`, `effect: none` + single-row retry, bundle requirement for a canonical run). Native path: `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:260` (shipped preset resolves to the three keys and adaptation variants; `itc-main` still single-row). Matrix path: `apps/cli/tests/publish-matrix.test.ts:1783` (three distinct ids/profiles/variants/locale bindings, one isolated payload per id) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — three profiles dispatch independently through real fan-out | MET | test | `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:132` (plan + per-key payloads), `:198` (per-locale posts, refined) |
| R2 — bounded retry re-dispatches only the failed profile | MET | test | `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:186` (spawn ledger 2 → 3, ja last, zh/en receipts byte-identical) |
| R3 — preset example validated through both plan paths, docs synced | MET | test | `apps/cli/tests/itc-multi-profile-publish.e2e.test.ts:260`, `apps/cli/tests/publish-matrix.test.ts:1783`, `docs/04_DESIGN.md` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T08:45:34.443Z backlog → todo (system)
- 2026-11-28T20:43:05.717Z todo → wip (system)
- 2026-11-28T20:44:17.482Z wip → testing (system)
- 2026-11-28T20:44:19.431Z testing → done (system)

