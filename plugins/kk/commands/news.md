---
name: news
description: Generate, publish, check, or fix a Daily AI Voice News run via kk news (kk-news-generate + kk-publish).
argument-hint: "<generate|publish|check> [--run-date <YYYYMMDD>|--work-dir <dir>] [--window after-generate|cn-peak|overseas-rss] [--channels <a,b>] [--live-channels <a,b>] [--live-confirm] [--dummy] [--retry] [--fix] [--unattended] [--dry-run]"
requires: [cli:kk, cli:spur, local-fs]
---

# news

Thin operator command for the Daily AI Voice News lifecycle (`kk news ...`). Parse the first token of
`$ARGUMENTS` as `ACTION` (`generate | publish | check`; default `check` if omitted), and forward
relevant flags to `kk news`.

## 1. Resolve the run directory

- Accept `--work-dir <dir>` or `--run-date <YYYYMMDD>` (resolves `<works_dir>/kk-news-generate/<YYYYMMDD>`).
- If neither is supplied, default to today's `YYYYMMDD` (or the latest run directory under `<works_dir>/kk-news-generate/`).

## 2. Dispatch by `ACTION`

### `generate`

1. Run `bun run tools:fresh` first; if `plugins/kk/{scripts,workflows}` diverge from the global `kk` install, sync them so `kk news generate` preflight passes.
2. Launch `kk news generate` (forwarding `--run-date`, `--work-dir`, `--unattended`, `--dry-run`).
3. Summarize the run result from `<work-dir>/report.md` (or `kk news status --work-dir <dir>`).

### `publish`

1. Launch `kk news publish` (forwarding `--run-date`, `--work-dir`, `--window`, `--channels`, `--live-channels`, `--live-confirm`, `--dummy`, `--retry`, `--unattended`, `--dry-run`).
2. Read `<work-dir>/5-report/publish-<window>.md` (or `4-publish/receipts/*.json`) and render a consolidated Markdown table of `Channel | Mode/Status | URL/Draft | Notes`.
3. If any target failed and `--fix` is set, run the `--fix` recovery procedure below and re-check.

### `check`

1. Run `kk news status --work-dir <dir>` and inspect:
   - `<work-dir>/4-publish/rss-gate.json` and `4-publish/incident.json` (if an overseas window missed)
   - `<work-dir>/4-publish/check.<window>.json` and `outcome.<window>.json`
   - `<work-dir>/4-publish/receipts/*.json`
   - `<work-dir>/5-report/publish-<window>.md`
2. If generation or publish failed, run `spur workflow trace --json` for the active run ID and `kk bot list` for any failed browser channel.
3. Output one concise status table showing generation/window health, delivered URLs, failures (`effect: none` vs `effect: unknown`), and the exact next action.
4. If `--fix` is set and issues are found, run the `--fix` recovery procedure below and re-run `check`.

## 3. `--fix` recovery (when `--fix` is passed with `check` or `publish`)

1. Apply the matching recovery path for each diagnosed failure:
   - **Expired browser session:** print `kk bot login --save <channel> <url>` and wait for the operator to sign in.
   - **Stale global `kk` install (exit 5):** sync `plugins/kk/{scripts,workflows}` (or `apps/cli/dist/index.js` after `bun run build`) to the global `kk` package.
   - **Retryable publish failure (`effect: none`):** run `kk news publish --work-dir <dir> --window <window> --retry`. Never auto-resend `effect: unknown` live sends without explicit confirmation.
   - **Content/artifact issue before publish:** inspect/fix via `kk news digest` or `kk news edit` rather than hand-patching generated outputs.
   - **Plugin/stage bug:** fix the root cause in `plugins/publishings/<plugin>/` or `plugins/kk/scripts/`, run tests + `bun run lint`, sync to global `kk`, and re-verify.
2. Re-run `check` and report the updated table.
