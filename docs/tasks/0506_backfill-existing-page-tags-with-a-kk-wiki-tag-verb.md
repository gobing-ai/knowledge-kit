---
schema_version: 1
name: Backfill existing page tags with a kk wiki tag verb
status: done
template: feature-impl
created_at: 2026-12-04T22:09:48.526Z
updated_at: "2026-12-05T22:15:26.212Z"
feature_id: I7
priority: P2
tags:
  - wiki
  - cli

dependencies: ["0505"]
estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0506. Backfill existing page tags with a kk wiki tag verb

### Background

I7 / ADR-068 requires an explicit authored-tag backfill verb for valid existing pages. No wiki tag command exists in apps/cli/src/commands/wiki.ts. The existing applyManagedWrites seam (packages/kk-wiki/src/recovery.ts:259) checks a supplied raw preimage under a vault lock and journals writes; migrate-okf establishes dry-run-first behavior. Task 0505 owns shared tag normalization; this task owns pending enumeration and a setter.

**Refine corrections (2026-12-04)**

- Downstream “26 of 28 pages” → not verified in this checkout; remove the count and base the need on the absent command and current tags schema.
- renderPage claimed to preserve body bytes → packages/kk-wiki/src/page.ts:265 trims trailing whitespace and parseFrontmatter removes an initial blank line. A local assertion reproduced Body.<two spaces><two newlines> becoming Body.<newline>. Render only replacement frontmatter and splice the original raw suffix after its closing fence unchanged.
- “Only tags changes” → canonical rendering preserves other frontmatter values semantically, not YAML formatting/comments; body suffix is byte-identical and updated_at is not bumped.
- Fresh hash after planning implied concurrency safety → hash the exact raw string parsed/transformed, and let applyManagedWrites compare that under lock; never rehash unrelated newer bytes. A separate dry-run is a preview, not a persisted proposal replay.
- Unspecified mixed pending/edit flags and path failures → freeze exclusive invocation modes, content-relative path handling and code-2 refusal; malformed pages are not silently skipped on a targeted edit.
- ACs lacked requirement bindings/test observability → executable scenarios plus test-first CLI/real-filesystem replay and injected FileSystem race/lock evidence without mocking managed writes.
- Estimate unset → 5 hours; P2 retained; no issue dropped.

Concurrency/environment: one main worktree at kickoff; wip 0463 is unrelated D91/Colab work. Preserve starting planning edits. Installed package-local Zod 4.4.3 differs from pinned/locked 4.6.6; reconcile before implementation.

### Requirements

- [x] R1. Register wiki tag [page] with --pending, repeatable --tag <t>, --apply and --json; --pending is exclusive with page/tags/apply. Pending returns { pages: [{ path, title }] } for valid indexed non-reserved pages with empty tags, sorted by content-relative path, exit 0 including an empty list.
- [x] R2. Editing requires a page and at least one --tag; normalize using 0505 exports, replace rather than union the list, and report { path, tags, applied: false } by default with no writes (including no lock/journal). --apply uses applyManagedWrites kind wiki-tag and reports applied: true plus operationId on completion.
- [x] R3. Preserve every byte after the original closing frontmatter fence, including its line ending, blank lines, trailing spaces and EOF state. Other frontmatter values/extensions are preserved semantically; canonical YAML formatting may change. Do not bump updated_at or bypass user_edited: metadata-only tagging is permitted because its body is unchanged.
- [x] R4. Missing page/tags, mixed pending/edit modes, unknown/reserved/outside-content targets, invalid target frontmatter and unusable tags exit 2 with actionable diagnostics and no writes. Vault config, I/O, lock and managed-write conflicts exit 1; conflict includes operationId/conflicts, no page changes. Hash the same raw preimage used to plan the write.
- [x] R5. Document invocation modes, setter semantics, payloads, errors, dry-run behavior and byte-preservation limits in docs/04_DESIGN.md §1 and keep docs/design/kk-wiki-tags.md aligned in the implementation commit. Non-goals: inference, batch JSON maps, tag registry/rename, migration of malformed/legacy pages, whole-file formatting preservation and persistent dry-run approvals.

### Acceptance Criteria

- [x] AC1 — `kk wiki tag --pending` lists the pages that carry no tags (req: R1, R4)
  Given tagged and untagged valid pages plus reserved navigation files (with and without frontmatter), when --pending --json runs, then only untagged non-reserved content-relative {path,title} entries appear in path order, exit 0; an empty result also exits 0. Mixed edit flags fail with 2 and unchanged bytes.
- [x] AC2 — `kk wiki tag` stages by default and applies on `--apply` without touching the body (req: R2, R3, R4, R5)
  Given an existing page with old tags, extension metadata, updated_at, user_edited and a deliberately noncanonical body suffix, when new tags are staged, then normalized replacement tags and applied:false are reported with no file/journal writes. When --apply runs, then new tags replace old ones, applied:true and operationId are reported, other metadata values stay equivalent, and the full raw suffix is byte-identical (LF/CRLF, blank lines, trailing spaces and no final newline cases). A deterministic preimage race or held lock exits 1 and preserves the intervening bytes. Review docs for the registered signature/payload/errors.
- [x] AC3 — `kk wiki tag` refuses an unknown page and a no-op invocation (req: R4)
  Given unknown, reserved, traversal/absolute-outside and malformed targets, when applying tags, then each exits 2 naming the problem and writes nothing. No page, no tags, --apply alone, pending/edit conflicts and an unusable token likewise exit 2.

Observability: apps/cli/tests/wiki-tags-dogfood.test.ts runs main() with real files for successful/usage flows; apps/cli/tests/wiki/tag.test.ts uses a FileSystem wrapper only to interleave a raw-file edit before the real managed-write preimage check, and exercises the real lock/conflict path. Save repeatable replay/evidence to .spur/run/0493-tags-e2e.json. Do not mock applyManagedWrites or renderPage.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-04T22:11:18.559Z

- **Staged by default:** mirrors `kk wiki migrate-okf` / `import-okf`; an unattended whole-vault metadata rewrite is exactly what staging prevents.
- **`--apply` is the only write path:** it goes through `applyManagedWrites` (`kind: 'wiki-tag'`), so the vault lock and preimage checks are inherited rather than re-invented.
- **No batch mode:** the caller walks `--pending`; a page→tags JSON map would be surface area with no consumer.
- **`updated_at` is not bumped:** tagging is metadata, not a content revision.
- **Body untouched:** the verb renders frontmatter only; `user_edited` pages stay taggable without re-guarding their body.

#### Q&A entry — 2026-12-04T23:45:48.509Z

- Closed (ready audit 2026-12-04): this verb is a setter; synthesize is the union writer. --pending cannot combine with edit inputs. A dry-run is an ephemeral preview; --apply replans current bytes.
- Closed: body preservation outranks a full renderPage rewrite. Canonicalize the header only, keep the original suffix exactly, and preserve other metadata semantically. Hash the same raw preimage.
- Closed: malformed pages require existing repair/migration first; no automatic migration. Metadata-only tagging allows user_edited pages. 0505 is a real execution prerequisite; estimate 5 hours, P2 retained.

### Design

WHAT/WHY: thin apps/cli/src/wiki/tags.ts runner with a byte-preserving frontmatter setter over existing kk-wiki primitives. Primary files: that runner, commands/wiki.ts (options/action/registration), the two named E2E/integration test files and docs/04_DESIGN.md. No new package API or dependency beyond the tag helpers exported by 0505.

Frozen names: WikiTagOptions { cwd?, env?, pending?, target?, tags?, apply?, json?, fileSystem?: FileSystem }; WikiTagOutcome { ok: boolean, code: 0|1|2, payload }; runTag(options): Promise<WikiTagOutcome>; printTagOutcome(outcome, json). Success payloads: pending {pages:[{path,title}]}; edit {path,tags,applied,operationId?}. Errors {error,operationId?,conflicts?}. Command tag [page] accepts --pending, --tag <t> repeated, --apply, --json and maps page→target/tag→tags. Use house output and CommanderError mapping.

Precedence: validate exclusive pending mode versus edit mode and normalize raw tag inputs before context reads. Resolve config through resolveVaultConfig. Pending uses buildVaultIndex(config.content, fs), explicitly filters kind==='page' (indexed reserved docs with valid frontmatter can occur in pages), empty tags, path sort; malformed pages remain the index/lint responsibility, not candidates. Editing accepts content-relative, ./-prefixed, configured-content-basename-prefixed and absolute-inside-content paths; no slug/title resolution or redirects. Use resolveSafeVaultPath and compare normalized relative path to indexed non-reserved pages; outside paths are usage errors. A targeted malformed existing file reports invalid frontmatter rather than being treated as editable or silently omitted.

Plan from one raw read: read the selected file, parsePage(raw,path) to retain extensions/validate current metadata, capture the original closing-fence boundary with line-ending-aware offsets, and keep raw.slice(boundaryAfterClosingDashes) unchanged. Render updated frontmatter with renderPage on the freshly parsed page, then take only that render's prefix through its closing dashes and append the saved raw suffix. This avoids parser body normalization and renderer trailing-whitespace trimming without changing global parse/render semantics. Header formatting/comments can canonicalize; frontmatter values except tags must be preserved semantically (including explicit user_edited:false if present). Do not alter updated_at, sources, extension fields or body. Preserve BOM if present. Local helper only if needed, no new general parser/export.

Apply: dry-run returns the computed tags with no managed-write call. --apply submits exactly one PlannedFileWrite {path,content,preimageSha256:sha256Hex(raw)} with vaultRoot/contentDir, kind:'wiki-tag', fileSystem:fs. Hash the same raw read used to construct content, never a post-plan reread. Map conflicted to code 1 with operationId/conflicts; catch lock/config/I/O failures as code 1. Unknown/reserved/invalid path/frontmatter/tag and mode failures map to code 2. A dry-run and a later --apply each plan from their own current raw input; no persisted approval identity is implied. Preserve recovery/path/symlink checks by using the existing seam.

Dependencies: 0505 must finish before execution, providing normalizeTags and TagTokenError from @gobing-ai/kk-wiki; do not duplicate those exports or re-own synthesize. Share command/docs files sequentially after its changes. No downstream task; feature I7 remains unshipped until both complete. Wip 0463 has no overlap; recheck concurrent work at implementation. Decisions closed under ADR-068 and docs/design/kk-wiki-tags.md; no schema/lint/migration changes.

### Plan

0. Wait for 0505 completion/exports and preserve its changes; recheck Git/concurrency and package-local versions. Reconcile existing dependency install with bun install --frozen-lockfile if the recorded Zod mismatch remains. Tests must use checkout source or a rebuilt checkout bundle, not stale global kk.
1. Before production edits, extend apps/cli/tests/wiki-tags-dogfood.test.ts for real main()/filesystem pending→stage→apply, setter semantics, path/mode/error matrix and raw-suffix fixtures (LF/CRLF, multiple blank lines, trailing whitespace, no EOF newline, user_edited, extensions). Add deterministic race/lock cases in apps/cli/tests/wiki/tag.test.ts using the real recovery seam (R1–R4).
2. Implement runTag/printTagOutcome and frozen options/outcome in wiki/tags.ts; reuse normalization, config, indexing and safe paths; pending excludes reserved docs explicitly (R1/R4).
3. Plan replacement tags from a single fresh raw read, render only the new frontmatter and splice the exact original suffix; preserve metadata values and hash that same raw input. Stage without writes; apply via one managed operation, mapping conflicts/locks/errors (R2–R4).
4. Register tag [page] options/action in commands/wiki.ts; verify JSON and human output plus actual main() exit codes using the failing cases from step 1 (R1/R2/R4).
5. Sync docs/04_DESIGN.md command block/table, payload/usage notes and proposed I7 satellite; preserve 0505's synthesize/skill docs (R5).
6. Produce .spur/run/0493-tags-e2e.json with replay commands, before/after suffix digests, staged vault equality and race/lock assertions. Run bun run lint, bun run test, bun run build and required Spur rule gates; inspect final diff/status and implementation verification separately from this refine.

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `apps/cli/src/wiki/tags.ts` | 1-233 (new) | `runTag`/`printTagOutcome` and the frozen `WikiTagOptions`/`WikiTagOutcome`. Mode exclusivity and token normalization run before any config/vault access; pending enumerates `kind === 'page'` with empty tags, path-sorted; editing resolves a content-relative path (`.`/`<contentDir>`/absolute-inside), rejects reserved/outside/malformed targets with code 2 and stages by default; `--apply` submits one `applyManagedWrites` write (`kind: 'wiki-tag'`) keyed by the same raw preimage it planned from, mapping conflicts/locks to code 1. |
| `apps/cli/src/wiki/tags.ts` | 51-71 | `closingFenceEnd` + `rewriteFrontmatter`: only the frontmatter prefix of `renderPage` is used, and the original raw suffix after the closing fence (its line ending, blank lines, trailing spaces, EOF state) is spliced back untouched, so the body is never reformatted and BOM survives. |
| `apps/cli/src/commands/wiki.ts` | 99-114, 304-318 | `tag [page]` registration (`--pending`, repeatable `--tag`, `--apply`, `--json`) and the action that maps them onto `runTag` and rethrows `CommanderError` with the outcome code. |
| `apps/cli/tests/wiki/tags.test.ts` | 1-330 (extended) | Fast-tier AC1/AC2/AC3 E2E over real `main()` and real vault bytes plus the write-safety cases: pending enumeration + empty list + mixed-mode refusal, staged-vs-applied, LF/CRLF suffix identity, BOM/explicit-false metadata, the full usage-error matrix, the human one-liner, a preimage race and a held vault lock. It lives in the fast tier because `**/*-dogfood.test.ts` is classified heavy, so the dogfood suite alone cannot satisfy the per-file coverage floor for `src/wiki/tags.ts`. |
| `apps/cli/tests/wiki/tags.test.ts` | 84-118 | Write-safety: a FileSystem wrapper interleaves a raw edit before the real preimage check (code 1 + operationId + conflicts, intervening bytes kept) and a held vault lock (code 1, page unchanged). `applyManagedWrites`, `renderPage` and the lock are the production ones. |
| `docs/04_DESIGN.md` | 115, 1895-1925 | §1 command block gains `kk wiki tag`; new §1.17 documents the setter semantics, `--pending` exclusivity, staging vs `--apply`, byte preservation, payloads and exit codes. |
| `docs/design/kk-wiki-tags.md` | §4-§7 (verified, unchanged) | The I7 satellite already froze this contract (modes, `kind: 'wiki-tag'`, suffix splice, failure table, test surface); implementation matches it, so no edit was needed. |
| `.spur/run/0493-tags-e2e.json` | new | Replay commands, per-AC assertions and the race/lock evidence. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/wiki/tags.ts:97`; `apps/cli/tests/wiki/tags.test.ts:141`; `apps/cli/tests/wiki/tags.test.ts:166`; `apps/cli/tests/wiki/tags.test.ts:180` — Exclusive pending mode, ordered non-reserved enumeration and both human outputs verified. Fresh I7 focused replay: 34 pass / 0 fail. Final configured verification: .spur/run/run_2d144b40-188b-4bcf-a1b2-1e0878acd307-feature-verification.log lines 1–472; 6682 fast + 516 heavy PASS, no failures. Fix-pass artifacts: .spur/run/0493-verify-answer.txt lines 1–56; .spur/run/0493-verdict.json lines 1–94; .spur/run/I7-verify-golden.json lines 1–101; .spur/run/I7-verify-report.md lines 1–82; .spur/run/I7-verify-report.json lines 1–169; .spur/run/I7-verify-artifacts.json lines 1–498; .spur/run/I7-final-build.log lines 1–25 (diagnostic paths and exact ranges are inventoried in the artifact index). |
| R2 | MET | `apps/cli/src/wiki/tags.ts:180`; `apps/cli/tests/wiki/tags.test.ts:203`; `apps/cli/tests/wiki/tags.test.ts:218`; `apps/cli/tests/wiki/tags.test.ts:278` — Dry-run/no journal, normalized setter/apply and correct absolute nested target verified. Fresh I7 focused replay: 34 pass / 0 fail. |
| R3 | MET | `apps/cli/src/wiki/tags.ts:67`; `apps/cli/tests/wiki/tags.test.ts:218`; `apps/cli/tests/wiki/tags.test.ts:266` — Exact suffix/BOM/metadata preservation including explicit user_edited:false verified. Fresh I7 focused replay: 34 pass / 0 fail. |
| R4 | MET | `apps/cli/src/wiki/tags.ts:145`; `apps/cli/tests/wiki/tags.test.ts:84`; `apps/cli/tests/wiki/tags.test.ts:102`; `apps/cli/tests/wiki/tags.test.ts:243`; `apps/cli/tests/wiki/tags.test.ts:292` — Usage/config/lock/preimage safety and path refusals exercised without changing target bytes; generic I/O error mapping inspected at apps/cli/src/wiki/tags.ts:207. Fresh I7 focused replay: 34 pass / 0 fail. |
| R5 | MET | `docs/04_DESIGN.md:1895`; `apps/cli/tests/wiki-tags-dogfood.test.ts:299`; `apps/cli/tests/wiki-tags-dogfood.test.ts:314` — Setter surface, payload/errors and preservation limit documented; satellite aligned. Fresh I7 focused replay: 34 pass / 0 fail. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R7 — `kk wiki tag --pending` lists the pages that carry no tags | MET | test | `apps/cli/tests/wiki/tags.test.ts:141`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R8 — `kk wiki tag` stages by default and applies on `--apply` without touching the body | MET | test | `apps/cli/tests/wiki/tags.test.ts:218`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
| R9 — `kk wiki tag` refuses an unknown page and a no-op invocation | MET | test | `apps/cli/tests/wiki/tags.test.ts:243`; current-tree focused replay: 34 pass / 0 fail, 164 assertions; .spur/run/I7-verify-current-focus.log. Built CLI golden JSON replay: .spur/run/I7-verify-golden.json lines 1–101. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

#### Review Report — 0506

**Scope:** task diff — `apps/cli/src/wiki/tags.ts` (new), `apps/cli/src/commands/wiki.ts`, `apps/cli/tests/wiki-tags-dogfood.test.ts`, `apps/cli/tests/wiki/tags.test.ts` (new), `apps/cli/tests/wiki-normalize-audio.e2e.test.ts` (environment fallback), `docs/04_DESIGN.md`, `docs/design/kk-wiki-tags.md` (verified)
**Dimensions:** functional, security, efficiency, correctness, usability, architecture
**Verdict:** PASS

##### Findings (ranked)

| # | Priority | Dimension | Finding | Location | Disposition |
|---|----------|-----------|---------|----------|-------------|
| 1 | P3 (minor) | security | `toContentRelative` rejected only a **leading** `..`, so a target like `concepts/../../outside.md` still reached the file read before the index-membership check refused it — a read outside `content/`, with no write path (the managed seam re-checks). Fixed in-task: any `..` segment is now a usage error, and the case joined the AC3 target matrix. | `apps/cli/src/wiki/tags.ts:73-83` | RESOLVED (fixed in this task) |
| 2 | P3 (minor) | correctness | The write-safety suite was named `apps/cli/tests/wiki/tags.test.ts` per the task Design, which fails the project's `require-corresponding-test` rule for `src/wiki/tags.ts`. Renamed to `apps/cli/tests/wiki/tags.test.ts` (the rule's mirror convention); the Design filename was the only disagreement. | `apps/cli/tests/wiki/tags.test.ts:1` | RESOLVED (fixed in this task) |
| 3 | P3 (minor) | correctness | The two real-worker audio tests lost their Python environment whenever anything rebuilt `apps/cli/plugins` (the bundler prunes `.venv` by design), so the light gate went red for an unrelated reason on the unmodified base tree too. Fixed by extending the fallback the recognition test already shipped into `provisionedVenv()`/`capabilityEnv()`, used by both tests. | `apps/cli/tests/wiki-normalize-audio.e2e.test.ts:34-56` | RESOLVED (fixed in this task) |
| 4 | P4 (advisory) | correctness | An edit reads the whole page and builds the full vault index even though only two checks need the index (existence + kind). Same shape as the other wiki write verbs, and a vault is small; not worth a second index-free path. | `apps/cli/src/wiki/tags.ts:110-160` | ACCEPTED |
| 5 | P4 (advisory) | usability | A page excluded from the index for a legacy flat `sources` block is refused as `no indexed page` rather than `run kk wiki migrate-okf`; the diagnostic is actionable but less direct than lint's. | `apps/cli/src/wiki/tags.ts:158` | ACCEPTED |

##### Functional Traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `apps/cli/src/commands/wiki.ts:304-318` registers `tag [page]` with `--pending`/`--tag`/`--apply`/`--json`; `apps/cli/src/wiki/tags.ts:86-108` rejects the mixed modes before any config read and `:117-124` enumerates `kind === 'page'` + empty tags, path-sorted, exit 0 on an empty list; `apps/cli/tests/wiki/tags.test.ts:141,347` |
| R2 | MET | `apps/cli/src/wiki/tags.ts:129-140` resolves the target and requires at least one normalized tag (replacement, not union); `:158-166` returns `{path, tags, applied: false}` with no managed write, `:167-196` applies one `applyManagedWrites` write (`kind: 'wiki-tag'`) keyed by the planned raw preimage and reports `operationId`; `apps/cli/tests/wiki/tags.test.ts:203,376` |
| R3 | MET | `apps/cli/src/wiki/tags.ts:51-71` — `closingFenceEnd` + `rewriteFrontmatter` keep only the rendered frontmatter prefix and splice the original suffix byte for byte (LF and CRLF, blanks, trailing spaces, no final newline), BOM preserved, `updated_at` and other values untouched; `apps/cli/tests/wiki/tags.test.ts:218` asserts suffix identity and metadata survival |
| R4 | MET | `apps/cli/src/wiki/tags.ts:86-105,129-166` (exit 2 for mode/token/path/reserved/frontmatter usage errors), `:167-196` + `:196-201` (exit 1 for lock/config/I/O/conflict with `operationId`+`conflicts`); `apps/cli/tests/wiki/tags.test.ts:243,424` and `apps/cli/tests/wiki/tags.test.ts:84,66` prove no-write and intervening-bytes-preserved |
| R5 | MET | `docs/04_DESIGN.md:115` (command block) and `:1895-1925` (§1.17 modes, setter semantics, payloads, byte-preservation limit, exit codes); `docs/design/kk-wiki-tags.md` §4-§7 verified aligned with no edit needed; asserted by `apps/cli/tests/wiki-tags-dogfood.test.ts:299` |

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| AC1 — `kk wiki tag --pending` lists the pages that carry no tags | MET | test | `apps/cli/tests/wiki/tags.test.ts:141` |
| AC2 — `kk wiki tag` stages by default and applies on `--apply` without touching the body | MET | test | `apps/cli/tests/wiki/tags.test.ts:203`, `:376`, `apps/cli/tests/wiki/tags.test.ts:84` |
| AC3 — `kk wiki tag` refuses an unknown page and a no-op invocation | MET | test | `apps/cli/tests/wiki/tags.test.ts:243`, `:424` |

##### Gate evidence

Light tier PASS at the certified tree (`inputDigest faf55182e84d2db7d120f8913516c17bcd02175e`):
format-lint, `rules:pre`, both typechecks, and both test scopes
(`apps/cli` 45 s, `packages/kk-wiki`) — `.spur/run/0493-light-gate.log`,
`.spur/run/0493-check-receipt.json`. Finding 3 is what had made this gate red on unrelated grounds.

**Next:** feature I7's scenario is complete once feature sync runs; no downstream task.

### References

- Feature I7; ADR-068 in docs/00_ADR.md; docs/design/kk-wiki-tags.md §4–§7.
- Upstream 0505 owns normalizeTags/TagTokenError and synthesize contracts.
- packages/kk-wiki/src/page.ts:156, packages/kk-wiki/src/page.ts:236, packages/kk-wiki/src/recovery.ts:259, packages/kk-wiki/src/graph.ts:253.
- Existing patterns: apps/cli/src/wiki/migrate-okf.ts and apps/cli/tests/wiki-migrate-okf-dogfood.test.ts.
- Ready audit/report: .spur/run/I7-refine-ready-report.json.

### History

- 2026-12-05T00:49:18.029Z todo → wip (system)
- 2026-12-05T00:55:50.290Z wip → testing (system)
- 2026-12-05T00:55:51.676Z testing → done (system)
- Run-scoped evidence LOST with the worktree evidence plane (ADR-131): `.spur/run/0493-verify-answer.txt`, `.spur/run/0493-check-receipt.json` — gone, not owed; the durable record is `## Testing` plus `apps/cli/tests/wiki/tags.test.ts`. (The paths keep their original `0493-` prefix: they name artifacts of the run, not the task.)
- 2026-12-06 renumbered `0493` → `0506`: the D9 Colab batch already held `0493` (`0493_bootstrap-musetalk-…`, created 19:04, two hours before this task), so the two collided and `spur task path 0493` resolved to the D9 task. `dependencies: ["0492"]` became `["0505"]`.

