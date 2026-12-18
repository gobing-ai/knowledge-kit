
## 2026-12-17 — fast tier flakes content-publish.e2e (0364) while a test restages apps/cli/plugins

- **Symptom:** G87 feature `--verify` failed 3 runs in a row on a different 0364 case each time: `kk news publish-report` exit 5 (`checkout diverges from installed kk`) or `publish preset 'daily-ai-voice' not found in …/apps/cli/plugins/kk/publish-presets/`; the file alone passes 9/0.
- **Root cause:** `bundlePlugins()` did `rm -rf apps/cli/plugins` then a multi-second copy + `Bun.build`. Fast-tier `apps/cli/tests/package.test.ts` (real `prepack`) and `scripts/tests/board-package.test.ts` (`bun pm pack` → prepack) run it against the live tree while parallel e2e files read that tree.
- **Fix:** stage into `<target>.staging-<pid>` and swap in with back-to-back renames; a failed restage keeps the previous tree (`scripts/bundle-plugins.ts` `swapIn`). Regression: `scripts/bundle-plugins.test.ts` "restages over an existing tree without a window…" and "keeps the previous tree…" (both red on the rm-then-copy code).
