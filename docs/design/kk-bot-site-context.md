---
name: Per-domain learned site context for kk bot
kind: design
status: superseded
feature_id: A26
created_at: 2026-11-30
updated_at: 2026-11-30
---

# Per-domain learned site context for kk bot

> **Superseded (2026-11-30) — do not implement from this file.** This is the pre-implementation draft;
> the shipped manifest and CLI are `docs/04_DESIGN.md` §1.12 (the `kk bot context` bullet) with the
> root decision in ADR-042's 2026-11-30 amendment. The draft's schema does **not** match the tree: a
> domain directory holds `site.json` shaped `{schemaVersion: 1, domain, match?: 'exact'|'subdomains',
> notes?: string[], recipes?: Record<string, string>}` (no `id`/`name`/`domains[]` array), the loader
> returns `{host, source, dir, manifest, notes}` rather than `{exists, domain, entries}`, and an
> uncovered host is an empty success (`context: null` under `--json`).

Design for feature **A26**, absorbing the per-domain learning manifest and path-contained note model from `vendors/ego-lite/package/ego-browser/src/learning/` (`check-domain-learning.ts`, `index.ts`, `validate-learning-format.ts`) into `@gobing-ai/publish-harness` without dynamic JS execution.

## 1. Storage Roots & Precedence (ADR-042)

- **User config root (default):** `~/.config/kk/site-context/<site-id>/` (durable config/preset data alongside `image-presets/` and `voices/`, never in `.works/`).
- **Project-local overlay (optional):** `<cwd>/.kk/site-context/<site-id>/` (or explicit `roots[]` injected in tests/options).
- **Precedence:** project-local overlay beats user config root when both declare the same `site-id`; missing roots are treated as empty (no error). Symlinked roots or site directories are refused (`lstat` + `realpath` containment, reusing `bot-fs.ts`).

## 2. Manifest Schema & Loader (`packages/publish-harness/src/bot-site-context.ts`)

- Export subpath `@gobing-ai/publish-harness/bot-site-context` in `packages/publish-harness/package.json`. Browser-free (no Playwright import).
- **Schema (`schemaVersion: 1`):**
  ```ts
  export interface SiteContextRecipe {
      description: string;
      kind: 'plan' | 'rail' | 'selector-hint';
      path?: string;
      selector?: string;
      args?: Record<string, { type: string; required: boolean; description: string }>;
  }
  export interface SiteContextManifest {
      schemaVersion: 1;
      id: string; // /^[a-z0-9][a-z0-9_-]{0,63}$/
      name: string;
      domains: string[]; // exact hostname or "*.example.com"
      notes: string[]; // relative "notes/<file>.md"
      recipes?: Record<string, SiteContextRecipe>;
  }
  ```
- **Containment & validation (`validateSiteContext(siteDir)`):**
  - Rejects `id` mismatch with directory name, non-array or invalid `domains`, any note path not matching exact 2-segment `notes/<file>.md` (no `..`, no symlinks, no absolute paths), missing note files, or corrupt JSON.
- **Lookup (`loadSiteContext(urlOrDomain, options?)`):**
  - Extracts lowercase hostname via `URL` (or bare hostname), matches exact domain or `*.suffix` (label-boundary safe), loads all valid note contents (bounded per-note byte cap, e.g., 64 KiB) and recipe metadata, returning `{ exists, domain, entries: SiteContextMatch[] }`.

## 3. CLI Surface (`kk bot context <bot-or-url> [--json]`)

- Registered in `apps/cli/src/commands/bot.ts` (browser-free lazy import of `@gobing-ai/publish-harness/bot-site-context` + `readBotSavedMetadata` from `./bot`, never loading Playwright).
- Target resolution: if `<bot-or-url>` parses as `http(s)://...`, use its hostname directly; else if it is a safe bot name with saved `bot.json` `defaultUrl`, resolve that `defaultUrl`; else treat bare hostname (`a.b`) as domain; unknown bot with no dot fails with `BotError('not-found', ...)`.
- Output: `--json` prints `{ exists, domain, entries }`; default prints concise human summary (site id, domains, note filenames, recipe keys) or `none` (exit 0 when no match).
- Update `docs/04_DESIGN.md` §1.12 in the same commit (T3).
