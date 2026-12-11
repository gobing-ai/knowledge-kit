---
name: article
description: Generate, publish, check, or fix an IT article run via kk article (kk-article-generate + kk-publish).
argument-hint: "<generate|publish|check|fix> [--slug <slug>|--work-dir <dir>] [--from <brief.md>] [--preset <name>] [--window after-generate|cn-peak|overseas-rss] [--channels <a,b>] [--live-channels <a,b>] [--live-confirm] [--dummy] [--retry] [--auto] [--dry-run]"
requires: [cli:kk, cli:spur, local-fs]
---

# article

Thin operator command for the IT article lifecycle (`kk article ...`). Parse the first token of
`$ARGUMENTS` as `ACTION` (`generate | publish | check | fix`; default `check` if omitted), and forward
relevant flags to `kk article`.

## 1. Resolve the run directory

- Accept `--work-dir <dir>` or `--slug <slug>` (resolves `<works_dir>/kk-article-generate/<slug>`).
- If neither is supplied for `check | fix | publish`, list recent runs under `<works_dir>/kk-article-generate/` and pick the latest (or ask if ambiguous).

## 2. Dispatch by `ACTION`

### `generate`

1. If `--from <brief.md>` is passed (or no `request.json` exists yet), initialize the run with `kk article new --slug <slug> --from <brief.md>` (add `--preset` / `--auto` if supplied).
2. Launch `kk article generate --work-dir <dir>` (forwarding `--auto`, `--agent`, `--dry-run`, etc.).
3. Wait/monitor until `4-publish/bundle.json` is frozen or report any HITL pause (`outline-select`, `outline-review`, `draft-review`).

### `publish`

1. Run `bun run tools:fresh` first; if the checkout diverges from the global `kk` install, warn or sync `plugins/kk/{scripts,workflows,publish-presets}` before launching.
2. Launch `kk article publish --work-dir <dir>` (default `--window after-generate`; forward `--preset`, `--channels`, `--live-channels`, `--live-confirm`, `--dummy`, `--retry`, `--dry-run`).
3. Read `<work-dir>/5-report/publish-<window>.md` (or `4-publish/receipts/*.json`) and render a consolidated Markdown table of `Channel | Locale | Mode/Status | URL/Draft | Notes`.

### `check`

1. Run `kk article status --work-dir <dir>` and inspect:
   - `<work-dir>/4-publish/check.<window>.json`
   - `<work-dir>/4-publish/outcome.<window>.json`
   - `<work-dir>/4-publish/receipts/*.json`
   - `<work-dir>/5-report/publish-<window>.md`
2. For any failed or `uncertain` target, check `spur workflow trace --json` (if a run ID is recorded) and `kk bot list` / `kk plugin check <plugin>`.
3. Output one concise status table showing what succeeded, what failed (`effect: none` vs `effect: unknown`), and the exact next action.

### `fix`

1. Run the `check` diagnosis first.
2. Apply the matching recovery path:
   - **Expired browser session:** print the exact `kk bot login --save <channel> <url>` command and wait for the operator to sign in.
   - **Stale global `kk` install / bundle (exit 5):** sync `plugins/kk/{scripts,workflows,publish-presets}` or `plugins/publishings/<plugin>/` and re-run `bun scripts/bundle-plugins.ts`.
   - **Retryable failure (`effect: none`):** run `kk article publish --work-dir <dir> --window <window> --retry`. Never auto-resend `effect: unknown` live sends without explicit confirmation.
   - **Plugin/selector bug:** inspect `plugins/publishings/<plugin>/src/`, fix the root cause, run its tests + `bun run lint`, sync to global `kk`, and re-verify on the failing channel.
3. Re-run `check` and report the updated table.
