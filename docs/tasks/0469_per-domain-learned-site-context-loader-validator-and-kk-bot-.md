---
schema_version: 1
name: Per-domain learned site context loader, validator, and kk bot context CLI
status: done
template: feature-impl
created_at: 2026-11-30T16:07:39.494Z
updated_at: "2026-11-30T17:04:07.249Z"
feature_id: A26
priority: P2
tags:
  - kk-bot
  - publish-harness
  - site-context
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0469. Per-domain learned site context loader, validator, and kk bot context CLI

### Background

Feature A26 scenarios R1.1, R2.1, and R3.1. Absorbs `ego-lite`'s per-domain learning manifest and path-contained `notes/*.md` lookup (`vendors/ego-lite/package/ego-browser/src/learning/`) into `@gobing-ai/publish-harness/bot-site-context` and exposes a browser-free `kk bot context <bot-or-url> [--json]` verb.

### Requirements

- [x] R1.1. Implement `SiteContextManifest` (`schemaVersion: 1`), `validateSiteContext()`, and `loadSiteContext()` in `packages/publish-harness/src/bot-site-context.ts` (exported as `@gobing-ai/publish-harness/bot-site-context`) with exact + `*.subdomain` matching and strict 2-segment `notes/*.md` path containment (no symlinks, no `..`, 64 KiB per-note cap).
- [x] R2.1. Resolve ADR-042 roots (`~/.config/kk/site-context/` + optional project-local `<cwd>/.kk/site-context/` overlay) with deterministic project-over-user precedence and empty success when roots are absent; never read from `.works/`.
- [x] R3.1. Register browser-free `kk bot context <bot-or-url> [--json]` in `apps/cli/src/commands/bot.ts` (resolving saved bot `defaultUrl`, direct http(s) URL, or bare hostname without importing Playwright) and update `docs/04_DESIGN.md` §1.12 in the same commit.

### Acceptance Criteria

- [x] AC1 — R1.1: Load and validate per-domain site context with strict path containment
- [x] AC2 — R2.1: Resolve ADR-042 config root with deterministic project-local overlay precedence
- [x] AC3 — R3.1: Query learned site context browser-free via kk bot context

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Chosen approach: browser-free `packages/publish-harness/src/bot-site-context.ts` using `bot-fs.ts` `lstat`/`realpath` containment and `@gobing-ai/ts-runtime` `FileSystem`; `apps/cli/src/commands/bot.ts` imports `./bot` (`readBotSavedMetadata`) and `@gobing-ai/publish-harness/bot-site-context` lazily without touching `./browser` or Playwright. Rejected alternative: executing dynamic JS site tools (`runNodeSiteTool` in `ego-lite`) — read-only declarative notes and recipe metadata avoid arbitrary code execution. Invariants: missing roots succeed empty; symlink/traversal paths fail validation; `kk bot context` never launches a browser.

### Plan

1. Add `./bot-site-context` subpath export to `packages/publish-harness/package.json`.
2. Implement `packages/publish-harness/src/bot-site-context.ts` (manifest parser, containment validator, domain matcher, multi-root loader).
3. Register `kk bot context <bot-or-url> [--json]` in `apps/cli/src/commands/bot.ts` and update `docs/04_DESIGN.md` §1.12.
4. Add unit tests in `packages/publish-harness/tests/bot-site-context.test.ts` and `apps/cli/tests/bot-adapter.test.ts` covering exact/wildcard matching, symlink/traversal rejection, overlay precedence, and browser-free CLI invocation.

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `packages/publish-harness/package.json` | 13 | New `./bot-site-context` subpath, so `kk bot context` (and a channel plugin) can read learned site context without importing the browser rails. |
| `packages/publish-harness/src/bot-site-context.ts` | 30-56 | The frozen vocabulary: schema version 1, the 64 KiB note cap, the root/dir/file names, and the host pattern. A "host" is a bare two-label name — a URL, port or path is refused rather than coerced (R1.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 58-76 | `defaultSiteContextRoots()` — the ADR-042 pair `<cwd>/.kk/site-context` and `<home>/.config/kk/site-context`, with `.works/` never a source (R2.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 78-110 | `SiteContextManifest` (`schemaVersion`, `domain`, `match?: 'exact'|'subdomains'`, `notes?`, `recipes?`) and `LoadedSiteContext` (`source`, `dir`, `manifest`, notes with byte counts). |
| `packages/publish-harness/src/bot-site-context.ts` | 115-133 | `normalizeSiteHost`, `isSiteContextHost`, `hostMatches` — lowercase/trailing-dot normalization, exact vs `*.domain` matching that cannot be fooled by `evilcreator.example.com` (R1.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 136-215 | `validateSiteContext()`: rebuilds the manifest from known keys only, and turns every malformed field into a `persistence` failure naming it. `validateNotePath` requires exactly `notes/<name>.md`, so a traversal is refused before any read (R1.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 216-252 | `readNotes`: `lstat` must say regular non-symlink file, `realpath` must stay inside the domain directory, and the note must fit the 64 KiB cap — each refusal names the file (R1.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 254-300 | `scanRoot`: a symlinked or non-directory root is refused, an absent root is empty, and a manifest whose `domain` disagrees with its directory is refused — a sheet may not claim another site (R1.1, R2.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 303-330 | `loadSiteContext()`: scans project then user, matches exact/subdomains, and picks deterministically by (source, exact-before-wildcard, longer domain, lexicographic); no match is `null` — an empty success (R2.1). |
| `packages/publish-harness/src/bot-site-context.ts` | 357-392 | `resolveSiteContextTarget()`: http(s) URL → `hostname` only (the query is never echoed), bare hostname as given, anything else → the saved bot's `defaultUrl` via `readBotMetadata`; a missing bot is `not-found` with `kk bot login <url> --save <name>` guidance. Browser-free: it imports `./bot` and `./bot-fs` only (R3.1). |
| `apps/cli/src/commands/bot.ts` | 40-56, 236-283, 621-627 | `kk bot context <bot-or-url> [--json]`: its own lazily-imported harness module (never `BotHarness`, whose loader pulls Playwright), text output `<host>\t<source>\t<domain>\t<n> notes` or `<host>\tnone`, JSON output `{host, bot?, context}` with `context: null` when uncovered, and the frozen exit mapping (usage → 2, else 1). Registered in the usage-mapping hook so a bad argument exits 2 (R3.1). |
| `docs/04_DESIGN.md` | 1363, 1493-1506 | §1.12 surface line and behaviour bullet — the roots, manifest shape, containment rule, matching/precedence and the empty-success contract — in the same change set (T3, R3.1). |
| `packages/publish-harness/tests/bot-site-context.test.ts` | 58-110 | Manifest validation: the full shape, unknown keys dropped, and every malformed field (schema, domain, match, notes shape/duplicates/traversal, non-string recipes); host normalization and matching (R1.1). |
| `packages/publish-harness/tests/bot-site-context.test.ts` | 112-226 | Loading on real directory trees: absent roots, notes with UTF-8 byte counts, project-over-user precedence, exact-before-subdomain and longer-domain ties, look-alike domain exclusion, invalid manifest / mismatched domain / symlinked root refusals, and traversal, missing-note, oversized-note and symlinked-note refusals (R1.1, R2.1). |
| `packages/publish-harness/tests/bot-site-context.test.ts` | 228-262 | `resolveSiteContextTarget`: URL (query never echoed), bare host, `localhost`, missing/legacy bot guidance, and the `ftp://` refusal (R3.1). |
| `apps/cli/tests/commands/bot.test.ts` | 233-262, 985-1063 | Registration surface (`context` verb, `--json` only, `<bot-or-url>` argument) and the browser-free end-to-end runs against a throwaway `HOME`: `<host>\tnone`, project-overlay notes via `--json`, saved-bot resolution, missing-bot exit 1 with login guidance, and usage exits (R3.1). |

Design decisions worth knowing: (1) the manifest's directory name *is* the domain, so a sheet cannot claim another site; (2) note paths are validated as two segments before any filesystem call, so traversal never reaches a read, and the read itself re-checks with `lstat` + `realpath` (no symlinks); (3) an invalid manifest fails the load instead of being skipped — its directory is a claim that this site has notes; (4) precedence is (project, exact) → (project, wildcard) → (user, exact) → (user, wildcard) then longer domain, which is the only reading that keeps "project over user" true while still preferring a specific sheet; (5) `kk bot context` uses a second lazy module precisely so it never imports Playwright.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1.1 — `SiteContextManifest` (`schemaVersion: 1`), `validateSiteContext()`, `loadSiteContext()` in `bot-site-context.ts` via the `./bot-site-context` subpath, with exact + `*.subdomain` matching and strict 2-segment `notes/*.md` containment (no symlinks, no `..`, 64 KiB per note) | MET | `packages/publish-harness/package.json:13` (subpath), `packages/publish-harness/src/bot-site-context.ts:78-110` (types), `:136-215` (`validateSiteContext` + `validateNotePath`), `:216-252` (`readNotes`: `lstat` non-symlink, `realpath` containment, 64 KiB cap), `:254-300` (`scanRoot`: symlinked/absent root, domain-vs-directory identity), `:115-133` (`hostMatches`). Tests: `packages/publish-harness/tests/bot-site-context.test.ts:58-110`, `:192-226` |
| R2.1 — ADR-042 roots (`~/.config/kk/site-context/` + optional project `<cwd>/.kk/site-context/` overlay), deterministic project-over-user precedence, empty success when absent, never `.works/` | MET | `packages/publish-harness/src/bot-site-context.ts:58-76` (`defaultSiteContextRoots`), `:303-330` (project-then-user scan with the rank order). Tests: `packages/publish-harness/tests/bot-site-context.test.ts:113-115` (absent roots → `null`), `:136-152` (project wins), `:154-171` (exact over wildcard, longer domain), `:222-226` (defaults never `.works`) |
| R3.1 — browser-free `kk bot context <bot-or-url> [--json]` resolving a saved bot `defaultUrl`, a direct http(s) URL, or a bare hostname, without importing Playwright; `docs/04_DESIGN.md` §1.12 in the same commit | MET | `apps/cli/src/commands/bot.ts:40-56` (separate lazy `bot-site-context` loader — never `BotHarness`, whose loader imports the browser rails), `:236-283` (action + frozen exit mapping), `:621-627` (registration, `--json` only, usage-mapping hook), `packages/publish-harness/src/bot-site-context.ts:357-392` (`resolveSiteContextTarget`). Tests: `apps/cli/tests/commands/bot.test.ts:985-1063` (throwaway `HOME`: `<host>\tnone`, project notes via `--json`, saved bot, missing bot exit 1, usage exits 2), `packages/publish-harness/tests/bot-site-context.test.ts:228-262`. Docs: `docs/04_DESIGN.md:1363`, `:1493-1506` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — load and validate per-domain site context with strict path containment | MET | test | `packages/publish-harness/tests/bot-site-context.test.ts:58-110` (validation), `:192-226` (traversal, missing, oversized, symlinked notes refused) |
| AC2 — resolve the ADR-042 config root with deterministic project-local overlay precedence | MET | test | `packages/publish-harness/tests/bot-site-context.test.ts:113-152`, `:222-226`; `spur task gate 0469 light` PASS |
| AC3 — query learned site context browser-free via `kk bot context` | MET | test | `apps/cli/tests/commands/bot.test.ts:985-1063` (real CLI child process with a throwaway `HOME`; no browser binary involved) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Functional + SECUA review over the 0469 change set (browser-free site-context module, CLI verb, docs, tests). Requirements R1.1, R2.1 and R3.1 are MET; acceptance criteria AC1–AC3 are MET. Full traceability tables: `.spur/run/45b9b2ee-075c-459f-a4c8-e84b6c897825-review-cert.md`.

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | P4 advisory | A note is fully read before the 64 KiB cap is applied (`shortcut:` comment). | Accepted: roots are operator-owned config, so the exposure is an accident, not an attack. |
| 2 | P4 advisory | `--json` prints full note bodies, so note text can reach a log the caller writes. | Accepted: it is the query's purpose; text mode prints counts only. |
| 3 | P4 advisory | Precedence ranks project-over-user before exact-over-wildcard, so a project wildcard sheet beats a user exact sheet. | Accepted as the literal reading of R2.1; documented in §1.12. |
| 4 | P4 advisory | `recipes` values are strings that are never executed. | Accepted: that is the Design's mitigation against arbitrary site code. |

Residual risk: notes are not verified against the live site, so a stale selector in `recipes` reaches the caller unmarked.

SECUA summary: no new dependency; every read is containment-checked and a manifest cannot claim another site's directory; the CLI verb imports neither `./browser` nor Playwright; a URL contributes only its hostname; every refusal names the file or the argument. `spur task gate 0469 light` PASS.

Verdict: PASS

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-11-30T17:03:42.566Z todo → wip (system)
- 2026-11-30T17:04:05.946Z wip → testing (system)
- 2026-11-30T17:04:07.238Z testing → done (system)

