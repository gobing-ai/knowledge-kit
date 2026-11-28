---
schema_version: 1
name: Add per-locale profiles and metadata locale resolution to surfdash-pub
status: done
template: feature-impl
created_at: 2026-11-28T08:44:07.203Z
updated_at: "2026-11-28T20:34:10.601Z"
feature_id: G211

priority: P2
estimate_hours: 3
done_forced: "false"
done_reason: unforced close
---

## 0461. Add per-locale profiles and metadata locale resolution to surfdash-pub

### Background

Surfdash currently declares one source-locale `article` profile and resolves `SURFDASH_LOCALE ?? 'zh'` in `preparePost` (`plugins/publishings/surfdash-pub/plugin.json`, `src/index.ts:1362–1377`). Both `prepare` and `publish` run through that function. Task 0409 shipped the digest's bundled translations and missing-locale refusal, which are regression coverage for this task.

**Refine corrections (2026-11-28)**

- The original design treated empty or non-string metadata as absent. Treat every supplied unsupported value as invalid, including empty string and null. Use env/default only when the field is absent.
- The initial spec did not distinguish one-profile article minting from bundled digest minting. Keep the 0409 digest route and its existing refusal intact. An explicit locale on a non-digest article writes just that locale so another row's file is independent.
- The existing URL builder serves English at `/posts/<slug>` and zh/ja at `/<locale>/posts/<slug>` (`src/index.ts:1495`). Test those canonical paths.

### Requirements

- [x] R1. Expose `article-zh`, `article-ja` and `article-en` in `surfdash-pub` with the matching fixed locale and `metadata.locale` in both mode bindings. Keep `article` as the default source-locale profile and preserve each mode's `published` binding.
- [x] R2. For non-digest Content handled by `preparePost`, use an explicitly supplied zh/en/ja locale to choose the single file to mint and its canonical URL. Fall back to `SURFDASH_LOCALE ?? 'zh'` when locale is absent. An invalid supplied locale returns an actionable `effect: none` result before writes or subprocess calls.
- [x] R3. Keep the 0409 digest's bundled en/ja validation, sibling minting, zh entry point, and prepared-path operations compatible.

**Scope.** Surfdash profile declarations and Content-based preparation. Translation, site orchestration, URLs, and the prepared-path digest API retain their existing contracts. Verification uses a temporary checkout and a stub subprocess.

### Acceptance Criteria

- [x] AC1 — R4 — surfdash-pub resolves locale from content metadata with env fallback (req: R1, R2, R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-28T20:11:07.685Z

- **Closed — locale source.** An explicit locale controls a regular article's destination. The digest continues to use the established 0409 bundled locale path.
- **Closed — missing versus invalid.** Absent metadata uses the environment/default. An explicitly supplied blank, null or unsupported value fails validation.

### Design

**Manifest.** In `plugins/publishings/surfdash-pub/plugin.json`, preserve `defaultProfile: "article"`. Declare the three fixed-locale profiles with `format: "article"` and use `{ "published": false, "locale": "<locale>" }` in draft metadata and the corresponding `true` in live metadata.

**Resolution.** In `plugins/publishings/surfdash-pub/src/index.ts`, use the existing `isDigestContent` discriminator and `failNotSent` path. For non-digests, test explicit `content.metadata.locale` for exact membership before any mutation and identify the input field in failures. Only undefined enters the existing env/default path, whose diagnostic identifies `SURFDASH_LOCALE`. Reuse the selected locale for the existing contained post path, `mintLocalePost`, and URL builder. Continue using the existing env/default and bundled locale branch for digests. Preserve sibling-draft behavior for callers without explicit locale. A non-digest with explicit locale leaves the other locale directories untouched even when the Content also contains a Surfdash locale map. Keep the refined-file guard and treat English as a root URL.

Document the Surfdash profile declarations and locale precedence in `docs/04_DESIGN.md` with this change. 0462 links them from the preset example.

**Handoff.** 0409 provides the digest contract and test fixture. 0460 applies the declared mode metadata when preparing isolated payloads. 0462 drives the real plugin through fan-out with a hermetic postsurfing stub.

### Plan

- [ ] R1/R2 — Add failing coverage in `plugins/publishings/surfdash-pub/tests/locales.test.ts` for manifest validation with `parsePluginManifest`, both mode bindings, explicit ja against env zh, absence with env and zh default, English root URL, invalid empty/non-string/unsupported values, and one targeted file with a sibling map present. Exercise `PostsurfingFileCliTransport` using its `prepare` operation for file/URL and untouched sibling assertions.
- [ ] R1/R2 — Add the fixed profiles and implement locale precedence in the shared `preparePost` path.
- [ ] R3 — Run the existing 0409 complete and missing-set tests and prepared publish regressions, then `bun run lint`. Confirm the digest still passes one zh path to the stub for the complete set and refuses an incomplete set before spawn.

### Solution

Locale is now selected by the Content, and the plugin declares one profile per destination locale.

- `plugins/publishings/surfdash-pub/plugin.json:16-51` — `article-zh`/`article-ja`/`article-en` declared beside the source-locale `article` default, each with its fixed `locale` and `{published:false, locale}` in draft / `{published:true, locale}` in live. `article` stays `defaultProfile` and keeps its existing bindings.
- `plugins/publishings/surfdash-pub/src/index.ts:1300` — `SUPPORTED_LOCALES` names the site's three locales once, primary first.
- `plugins/publishings/surfdash-pub/src/index.ts:1378-1404` — locale precedence in the shared `preparePost`. A supplied `content.metadata.locale` must be exactly `zh|en|ja`, validated before any mutation; `explicitLocale` is true only for a **non-digest**, and only then does it select the destination. Everything else (an absent locale, and every digest) keeps the `SURFDASH_LOCALE ?? 'zh'` primary, whose diagnostic names that env var. A malformed value returns `failNotSent` naming `metadata.locale` with `effect: none`.
- `plugins/publishings/surfdash-pub/src/index.ts:1493-1496` — sibling minting is skipped when an explicit locale selected a single file, so one row's prepare never writes the other locale directories even when the same Content also carries `metadata.surfdash.locales`. Digests and the env/default path keep the 0409 bundled-sibling contract unchanged (full-set validation at `:1451`, single zh spawn, canonical URL at `:1508`).
- `plugins/publishings/surfdash-pub/tests/locales.test.ts:198-290` — manifest validation through `parsePluginManifest` (both mode bindings, default profile preserved), explicit `ja` beating a `zh` env, English as a root URL, absent locale falling back to env then `zh`, invalid/blank/non-string values refused before any write, and a targeted file with a sibling map present leaving the other locales untouched.
- `plugins/publishings/surfdash-pub/tests/locales.test.ts:289` — a digest keeps the environment-owned zh primary and still mints the bundled en/ja set when `metadata.locale` is present (0409 R3 compatibility).
- `docs/04_DESIGN.md` — "Per-locale profiles and locale precedence (2026-11-28, task 0461)" above the 0409 locale-set contract.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1. Expose `article-zh`/`article-ja`/`article-en` with their fixed locale and `metadata.locale` in both mode bindings; keep `article` as the source-locale default profile with its `published` binding | MET | `plugins/publishings/surfdash-pub/plugin.json:16-51`; test `plugins/publishings/surfdash-pub/tests/locales.test.ts:198` asserts the parsed manifest (`parsePluginManifest`), both bindings and the preserved default |
| R2. For non-digest Content, an explicit zh/en/ja locale picks the single file and its canonical URL; absent locale falls back to `SURFDASH_LOCALE ?? 'zh'`; an invalid supplied locale returns an actionable `effect: none` result before writes or spawns | MET | `plugins/publishings/surfdash-pub/src/index.ts:1378-1404` (validation, then `explicitLocale` gating), `:1493-1496` (siblings skipped), `:1508` (canonical URL). Tests: `locales.test.ts:214` (ja beats env zh, one file), `:229` (English root URL), `:238` (env then `zh` fallback), `:253` (blank/`fr`/`3`/`null` refused, `effect: none`, nothing written), `:271` (sibling map present, other locales untouched) |
| R3. Keep the 0409 digest contract: bundled en/ja validation, sibling minting, zh entry point, prepared-path operations | MET | Digest branch untouched (`plugins/publishings/surfdash-pub/src/index.ts:1451` full-set refusal, `:1493` sibling minting for digests, single zh spawn); `locales.test.ts:289` pins that a digest keeps the environment-owned zh primary and mints the bundled set even when `metadata.locale` is present; the pre-existing 0409 suite (`locales.test.ts:74,104,120,134,150`) still passes |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — surfdash-pub resolves locale from content metadata with env fallback (feature R4) | MET | test | `plugins/publishings/surfdash-pub/tests/locales.test.ts:214` (metadata wins over env), `:238` (env then `zh` when absent), `:253` (unsupported value refused before writing), plus the digest-compatibility case at `:289` |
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

- 2026-11-28T08:45:19.167Z backlog → todo (system)
- 2026-11-28T20:32:11.830Z todo → wip (system)
- 2026-11-28T20:34:08.593Z wip → testing (system)
- 2026-11-28T20:34:10.593Z testing → done (system)

