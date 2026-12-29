---
schema_version: 1
name: Cap agent spending before a paid job starts
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.836Z
updated_at: "2026-12-29T07:13:45.019Z"
feature_id: B81
priority: P1
tags:
  - job
  - spend
  - config
estimate_hours: 6

dependencies: ["0578"]
---

## 0579. Cap agent spending before a paid job starts

### Background

Once agents can start generation jobs, nothing limits what they spend. Prices and spending are not recorded anywhere today.

Implements: R5 — A paid job over the spending cap is refused before it starts; R6 — A provider without a configured price is not treated as free.

Current code:
- Submit, where the refusal belongs: `apps/cli/src/job.ts:144`
- Migration list, whose last entry is `0006_desk_post_comments`: `packages/kk-store/src/migrations.ts:385`
- Job table used as the pattern: `packages/kk-store/src/schema/external-jobs.ts:58`
- Refusal to write to a store migrated by a newer `kk`: `packages/kk-store/src/migrations.ts:525`

Runs after the local slot task because both change submit and the supervisor. Rubric: E6 D2 L3 C1 R1 = 13 → separate task (own rollback boundary).

**Refine corrections (2026-12-28)**
- The newer-store refusal was cited at `migrations.ts:452` → it is thrown at `:525`.
- "Reserve in the same transaction as the cap check" → `adapter.batch` has no conditional logic → use one conditional `INSERT … SELECT … RETURNING`, which is atomic by itself.
- One price per provider → images are billed per image and speech by characters → two price maps.
- "Finished settles" assumed an actual cost → no provider returns one → images settle to the price of the provider that made them, voice keeps its estimate.
- One synthesis per voice job → a segment that fails verification is synthesized again, up to `VOICEBOX_MAX_VERIFY_ATTEMPTS` (default 2, `plugins/generations/voice-gen/src/index.ts:214`) → the estimate must include it.

### Requirements

- [ ] R1. `jobs.spend` in the config holds a 30-day USD cap and prices. A wrong type or a negative number exits 2, naming the key. A missing cap refuses every paid agent job.
- [ ] R2. An agent job's estimate is reserved in `kk.db` in the same statement as the cap check, before the job is elected. Two concurrent submits cannot both pass a cap that fits only one.
- [ ] R3. A job over the cap is refused with exit 2 and no provider call. The message names the estimate, the recorded spend and the cap.
- [ ] R4. A paid provider without a price is refused, naming the setting to add. A price of 0 must be written explicitly.
- [ ] R5. A finished job settles its reservation. A failed, crashed or cancelled job keeps it.
- [ ] R6. The refusal says that daily-run spending is not counted.

Out of scope: operator jobs, the daily run, Colab video (it keeps its own ledger), provider billing APIs, a spending report command.

### Acceptance Criteria

- [ ] AC1 — A paid job over the spending cap is refused before it starts (req: R1; R2; R3; R5; R6)
- [ ] AC2 — A provider without a configured price is not treated as free (req: R4)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` checks that the stub provider received no call after each refusal.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:13:44.243Z

- **Closed: which jobs count?** Only agent-mode jobs, as ADR-074 says.
- **Closed: what is free?** Local voice engines and `h3-local`, by the same rule as the local slot (0578). Agent video uses the local renderer and is free.
- **Closed: image fallbacks.** An agent image job needs a route with an explicit provider, and `fallback: true` is refused, because the providers it could reach are not known in advance. An explicit list reserves its most expensive provider, and each listed paid provider needs a price.
- **Closed: does a refusal use up the key?** No. Nothing is recorded, so the same key works once the cap allows it.
- **Closed: the window.** The last 30 days by `created_at`, not a calendar month.
- **Known gap:** `gemini-tts` also retries failed requests (`GEMINI_TTS_MAX_ATTEMPTS`). Whether failed requests are billed is unverified; the operator can raise the configured price to cover it.

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.3.

**Config** (example numbers, not real prices):

```yaml
jobs:
  spend:
    cap_usd_30d: 20
    image_usd: { minimax: 0.02 }             # per image
    voice_usd_per_1k_chars: { gemini: 0.05 }
```

**Store.** Migration `0007_job_spend` (`atomic: true`) and `packages/kk-store/src/dao/job-spend.ts`:

| Column | Type |
| --- | --- |
| `key` | TEXT PRIMARY KEY |
| `request_hash` | TEXT NOT NULL |
| `provider` | TEXT NOT NULL |
| `estimate_usd` | REAL NOT NULL |
| `settled_usd` | REAL NULL |
| `created_at` | same type as `external_jobs.created_at` |

- `reserve(row, capUsd, now)`: `INSERT … SELECT … WHERE (SELECT COALESCE(SUM(COALESCE(settled_usd, estimate_usd)), 0) FROM job_spend WHERE created_at > now - 30 days) + estimate <= cap ON CONFLICT(key) DO NOTHING RETURNING key`. When nothing returns, read the key: same hash → proceed (a retry); different hash → the existing "same key, different request" refusal; no row → over the cap.
- `settle(key, usd)` writes once, only while `settled_usd` is NULL.

**Estimate** (`apps/cli/src/job-spend.ts`):
- Image: the highest price among the provider and its explicit fallbacks × image count.
- Voice: price × characters ÷ 1000 × `VOICEBOX_MAX_VERIFY_ATTEMPTS` (default 2).
- Free jobs skip the reservation.

**Submit order (agent mode only).** Validate → resolve route or engine → price → `reserve` → elect → start. A crash between reserve and elect leaves a reservation that a retry with the same key reuses.

**Settle.** On success the supervisor sums prices by `Content.metadata.images[].provider`; voice settles to its estimate. If an image names a provider without a price, keep the estimate.

`submitJob` takes `agent?: boolean`. This task tests it by calling that function; the `--agent` flag arrives in 0580.

- **Rejected:** reading provider billing APIs; counting the daily run; a read-then-write cap check, which two processes can both pass.
- **Do not:** apply the cap to operator jobs, invent default prices, or release a reservation on failure.
- **Rollout:** an older installed `kk` refuses to write to a migrated store. Use a temporary store only until landing, and sync the installed scripts and bundle **before** the new code opens the live store, or the 04:30 run fails.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.spend`.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: over the cap, two concurrent submits, a missing cap, a missing price, an explicit 0, `fallback: true`, a failed job, a retry with the same key, and reuse of a refused key. The stub provider records calls, so each refusal proves none was made (R2–R6).
2. Add config validation with a check for each bad value (R1).
3. Add the migration and DAO, tested on a temporary store and on a copy of a store at `0006` (R2, R5).
4. Reserve in submit and settle in the supervisor (R2–R6).
5. Update the docs listed in Design. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and `apps/cli/tests/job*.test.ts`, then `bun run gate`.
6. At landing, sync the installed scripts and CLI bundle as AGENTS.md describes, first and before the next 04:30 run; then let the new code open the live store.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
