---
schema_version: 1
name: Add per-locale profiles and metadata locale resolution to surfdash-pub
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:07.203Z
updated_at: "2026-11-28T20:11:09.494Z"
feature_id: G211

priority: P2
estimate_hours: 3
---

## 0461. Add per-locale profiles and metadata locale resolution to surfdash-pub

### Background

Surfdash currently declares one source-locale `article` profile and resolves `SURFDASH_LOCALE ?? 'zh'` in `preparePost` (`plugins/publishings/surfdash-pub/plugin.json`, `src/index.ts:1362–1377`). Both `prepare` and `publish` run through that function. Task 0409 shipped the digest's bundled translations and missing-locale refusal, which are regression coverage for this task.

**Refine corrections (2026-11-28)**

- The original design treated empty or non-string metadata as absent. Treat every supplied unsupported value as invalid, including empty string and null. Use env/default only when the field is absent.
- The initial spec did not distinguish one-profile article minting from bundled digest minting. Keep the 0409 digest route and its existing refusal intact. An explicit locale on a non-digest article writes just that locale so another row's file is independent.
- The existing URL builder serves English at `/posts/<slug>` and zh/ja at `/<locale>/posts/<slug>` (`src/index.ts:1495`). Test those canonical paths.

### Requirements

- [ ] R1. Expose `article-zh`, `article-ja` and `article-en` in `surfdash-pub` with the matching fixed locale and `metadata.locale` in both mode bindings. Keep `article` as the default source-locale profile and preserve each mode's `published` binding.
- [ ] R2. For non-digest Content handled by `preparePost`, use an explicitly supplied zh/en/ja locale to choose the single file to mint and its canonical URL. Fall back to `SURFDASH_LOCALE ?? 'zh'` when locale is absent. An invalid supplied locale returns an actionable `effect: none` result before writes or subprocess calls.
- [ ] R3. Keep the 0409 digest's bundled en/ja validation, sibling minting, zh entry point, and prepared-path operations compatible.

**Scope.** Surfdash profile declarations and Content-based preparation. Translation, site orchestration, URLs, and the prepared-path digest API retain their existing contracts. Verification uses a temporary checkout and a stub subprocess.

### Acceptance Criteria

- [ ] AC1 — R4 — surfdash-pub resolves locale from content metadata with env fallback (req: R1, R2, R3)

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-28T08:45:19.167Z backlog → todo (system)

