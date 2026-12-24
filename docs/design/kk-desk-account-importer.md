---
kind: design
title: External Social-Account Metrics and Post Importer for kk-desk
feature: G863
status: shipped — G863 (tasks 0503–0504)
date: 2026-12-06
adr: ADR-069
---

# External Social-Account Metrics & Post Importer for `kk-desk`

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - planned here but never added at that path: `apps/cli/src/desk/importers/bot-readback.ts`, `apps/cli/src/desk/importers/external-cli.ts`, `apps/cli/tests/desk-importers.test.ts`.

Additive pluggable account-importer extension over `kk-desk` (`G86`), governed by `docs/00_ADR.md` **ADR-069** and `docs/design/kk-desk-article-workbench.md`.

---

## 1. Pluggable Adapter Contract (`apps/cli/src/desk/importers/`)

```ts
export interface ImportedPost {
    externalId: string;
    platform: string;
    title: string;
    body: string;
    url?: string;
    publishedAt?: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
}

export interface DeskAccountImporter {
    id: string;
    label: string;
    platforms: readonly string[];
    probe(): Promise<{ available: boolean; reason?: string }>;
    fetchAccount(handle: string, opts?: { limit?: number }): Promise<{
        accountKey: string;
        displayName: string;
        posts: ImportedPost[];
    }>;
}
```

### Concrete Adapters
1. **`bot-readback` (`apps/cli/src/desk/importers/bot-readback.ts`):** First-party adapter reading published receipt metadata and supported `kk` browser-profile channel readbacks with zero external paid dependencies.
2. **`external-cli` (`apps/cli/src/desk/importers/external-cli.ts`):** Opt-in adapter for operator-installed CLIs (e.g., `monid`) configured via `desk.importers.external_cli.bin`. Invokes the binary strictly via no-shell `Bun.spawn([bin, ...args])` (never `sh -c`), validates JSON stdout with Zod, and returns `{ available: false, reason }` cleanly when unconfigured or absent.

---

## 2. Storage, Deduplication & Metric Separation (`desk.db`)

- **Additive table `accounts`:** `id`, `account_key` (UNIQUE), `adapter_id`, `platform`, `handle`, `display_name`, `last_synced_at`, `created_at`.
- **Deduplication:** Add optional `(platform, external_id)` unique partial index on `items` (`WHERE external_id IS NOT NULL`) and `external_id` + `source` (`'manual' | 'csv' | 'imported'`) on `metrics`. Re-syncing updates existing cumulative `source = 'imported'` metrics in place instead of inserting duplicate rows.
- **Metric aggregation (`apps/cli/src/desk/learn.ts`):** `computeInsights()` counts the latest cumulative `source = 'imported'` row per `(platform, external_id)` separately from additive `manual`/`csv` entries, preventing double-counting across refreshes.
- **Engagement-sorted style material:** `postsToStyleMaterial(posts, { maxChars: 6000 })` sorts imported posts by engagement (`views + likes * 5 + comments * 10 + shares * 15`) descending and feeds them directly into `apps/cli/src/desk/style-extract.ts` inside `<reference>` delimiters.

---

## 3. API, CLI & Voice & Insights UI

- **API (`/api/desk/accounts/*` in `apps/cli/src/board/desk.ts`):**
  - `GET /api/desk/accounts` — list connected accounts + adapter `probe()` status (Origin check).
  - `POST /api/desk/accounts/connect` — register & initial-sync an account (`board.actions.enabled` + Origin/Host/CSRF).
  - `POST /api/desk/accounts/refresh` — re-sync metrics/posts for an account (`board.actions.enabled` + Origin/Host/CSRF).
  - `POST /api/desk/accounts/extract-style` — extract custom `StyleCard` from engagement-sorted top posts (`board.actions.enabled` + Origin/Host/CSRF).
- **CLI parity (`apps/cli/src/commands/desk.ts`):**
  - `kk desk insights sync [--account <id>] [--adapter <id>] [--handle <h>] [--platform <p>] [--json]`
- **Voice & Insights UI (`apps/board/src/desk/voice-insights.tsx`):**
  - `Connect account` modal showing available adapters and probe status.
  - Connected-account cards with `Refresh metrics` and `Extract style from top posts` buttons (disabled cleanly when `actionsEnabled` is `false`).

---

## 4. Verification

- `apps/cli/tests/desk-importers.test.ts`: `external_id` dedupe across repeated syncs, cumulative-vs-manual metric separation, missing external CLI graceful degradation, mock no-shell external CLI argv test, engagement-sorted `postsToStyleMaterial`, `kk desk insights sync` CLI parity, and `/api/desk/accounts/*` CSRF/403 guards.
- Extend `apps/board/tests/desk-e2e.test.ts` with a fake importer fixture exercising `Connect account`, `Refresh metrics`, and `Extract style from top posts`.
