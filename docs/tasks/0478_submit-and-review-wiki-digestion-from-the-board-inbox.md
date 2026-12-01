---
schema_version: 1
name: Submit and review wiki digestion from the Board inbox
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.610Z
updated_at: "2026-12-01T21:06:37.691Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 7

dependencies: ["0475", "0476", "0477"]
done_forced: "false"
done_reason: unforced close
---

## 0478. Submit and review wiki digestion from the Board inbox

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R9 — The inbox launches and tracks URL or text digestion.

Current-tree premises: apps/cli/src/board/actions.ts:1; apps/cli/src/board/action-plane.ts:1; apps/board/src/shared/api.ts:187. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E7 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0475`, `0476`, `0477` → bound `dependencies: [0475, 0476, 0477]` via `spur task deps`.

### Requirements

- [x] R1. Submit URL or pasted text to the selected configured vault and display accepted input/attempt IDs plus pending snapshot state.
- [x] R2. Show progress, errors, proposal diff, accept/reject/retry and resulting page links without duplicate submission/application.
- [x] R3. Reject arbitrary server paths/argv, unsafe URL redirects and oversized requests while preserving same-origin action controls.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — The inbox launches and tracks URL or text digestion

```gherkin
Scenario: AC1 — The inbox launches and tracks URL or text digestion (req: R1; R2; R3)
Given an authorized Board user and an explicitly selected wiki vault
    When the user submits a URL or pasted text and later retries a failed step or reviews its proposal
    Then the inbox returns durable input and attempt identifiers and shows progress, errors, review actions and resulting pages
    And repeat submission does not apply the same content twice
    And request limits, URL policy and action gating reject unsafe requests without accepting arbitrary server paths or commands
```

Verification: use the task-owned E2E fixture and retain browser submission/retry/review screenshots and durable IDs/resulting page hashes; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:07.590Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0475, 0476, 0477 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Extend the `kk-wiki` Board module (`0477`) and the existing Board action-plane (`apps/cli/src/board/actions.ts`, `apps/cli/src/board/action-plane.ts`) with a URL/text digestion inbox: users submit a URL or pasted text to a server-configured vault, receive durable `inputId`/`attemptId` immediately (with pending snapshot state while `kk-wiki-digest` runs asynchronously), inspect progress/errors/proposal diffs, trigger explicit accept/reject/retry, and follow links to resulting wiki pages — all behind strict server-side same-origin action gating, request size/time limits, and SSRF-safe HTTP(S) network policy.

**Frozen names & contracts:**
- Server-side action endpoints (mounted on the existing Board action-plane in `apps/cli/src/board/actions.ts` / `action-plane.ts`, never arbitrary command exec):
  - `POST /api/vaults/:vaultId/inbox/capture` — accepts `{ type: 'url' | 'text', source: string }` (bounded body size); calls `0475` durable capture, launches `kk-wiki-digest.yaml` (`0476`) asynchronously, and returns `{ inputId, captureId, attemptId, status: 'received' }` promptly (`snapshotId` omitted until normalization).
  - `POST /api/vaults/:vaultId/inputs/:inputId/retry` — retries a failed stage using original durable identities without duplicating applied changes.
  - `POST /api/vaults/:vaultId/proposals/:proposalId/review` — accepts `{ decision: 'accept' | 'reject' }`; invokes `0476` `proposal apply` (guarded recovery) or records rejection.
- Action availability & gating: reuse existing same-origin/action-plane authorization checks (`apps/cli/src/board/action-plane.ts`); expose disabled/unavailable states in the UI when actions are not permitted.

**Algorithm / precedence:**
1. Request validation: validate `vaultId` against server-configured vaults (reject raw paths/argv/commands with 400); enforce max body bytes (e.g. text payload cap) and request timeout.
2. URL network policy (SSRF defense): allow `http:`/`https:` only; resolve DNS and reject loopback, private RFC1918/ULA, link-local, and cloud-metadata IPs; revalidate DNS on **every** redirect hop; cap redirect count (e.g. ≤5), response size, and fetch timeout; surface clear error diagnostics.
3. Deduplication & idempotency: repeat submission of identical content returns existing durable identity/status without applying the same proposal twice (`0475`/`0476` idempotency key).
4. UI inbox flow (`apps/board/src/wiki/`): URL/text form → durable IDs badge → live/pollable attempt status & error panel → proposal diff viewer → explicit Accept / Reject / Retry buttons → links to resulting wiki pages in the `0477` reader.

**Anti-patterns (do NOT implement):**
- Do not accept arbitrary filesystem paths, binary names, or CLI `argv` arrays from the browser.
- Do not block the HTTP capture response waiting for LLM digestion to finish.
- Do not follow unrestricted redirects or skip DNS revalidation on redirect targets.
- Do not bypass server-side same-origin/action-plane authorization checks.

**Owned files & test targets:**
- Source: `apps/cli/src/board/wiki-actions.ts` (new) or extension of `apps/cli/src/board/{wiki,actions,action-plane}.ts`; shared URL network-policy helper; `apps/board/src/wiki/` inbox UI; `apps/board/src/contracts.ts`.
- Tests: `apps/cli/tests/board/wiki-actions.test.ts` (new — SSRF private/loopback/redirect-to-private rejection, body-limit rejection, arbitrary path/argv rejection, same-origin gating, duplicate submission idempotency, retry & review), `apps/board/tests/wiki/` (inbox browser E2E).
- Docs: `docs/04_DESIGN.md` (Board wiki inbox endpoints & network policy).

**Authority & handoff:** ADR-035, ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §7. Upstream: `0475` (durable capture/journal), `0476` (`kk-wiki-digest` workflow + proposal review/apply), `0477` (`kk-wiki` Board module & reader). Downstream consumers: none inside I2 (I4 later adds file/OCR/audio upload).

**Execution budget:** 7h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: browser submission/retry/review screenshots and durable IDs/resulting page hashes in `.spur/run/0478-*`.

**Premises verified (2026-11-30):** `apps/cli/src/board/actions.ts:1`, `apps/cli/src/board/action-plane.ts:1`, `apps/board/src/shared/api.ts:187` (`moduleApi`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing API & browser E2E tests first (R1, R2, R3):** Author tests in `apps/cli/tests/board/wiki-actions.test.ts` and `apps/board/tests/wiki/` covering: URL/text submission returning durable `inputId`/`attemptId` promptly; repeat submission not applying twice; failed-stage retry and proposal diff accept/reject updating resulting pages; SSRF private/loopback/redirect rejection, oversized body rejection, arbitrary path/argv rejection, and same-origin gating.
2. **Server-side inbox actions & URL network policy (R1, R3):** Implement validated inbox capture, retry, and proposal review handlers integrated with `apps/cli/src/board/{actions,action-plane}.ts`, `0475` capture, and `0476` `kk-wiki-digest` / `proposal apply`, including DNS-revalidated HTTP(S) redirect/size/time policy.
3. **Board inbox UI (R1, R2):** Extend `apps/board/src/wiki/` with URL/text submission form, attempt progress/error display, proposal diff + accept/reject/retry controls, unavailable-action states, and links to resulting reader pages; rebuild with `bun scripts/build-board.ts`.
4. **Browser verification & evidence:** Run real-browser submission/retry/review flow against a temporary vault; capture screenshots and durable IDs/resulting page hashes in `.spur/run/0478-*`; update `docs/04_DESIGN.md`; run `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `apps/cli/src/board/wiki-actions.ts:1-225` — implemented `createWikiBoardActions`, `validateInboxUrl`, `isPrivateOrLoopbackHost`, and `MAX_INBOX_BODY_BYTES` (256 KB) supporting `POST /api/wiki/vaults/:vaultId/inbox/capture` (returning `202` with durable `inputId`/`captureId`/`attemptId` and absent `snapshotId`), `POST /api/wiki/vaults/:vaultId/inputs/:inputId/retry`, and `POST /api/wiki/vaults/:vaultId/proposals/:proposalId/review` (`accept` / `reject` via `0476` `applyWikiProposal`). Enforces server-configured vault allowlist, same-origin + action-enable gating, forbidden arbitrary path/argv/command parameter rejection, body size cap, and HTTP(S) SSRF private/loopback/DNS policy.
- `apps/board/src/wiki/index.tsx:55-195` — added the Inbox UI panel (URL/text submission, durable ID/attempt receipt banner) and rebuilt Board assets via `bun scripts/build-board.ts`.
- `apps/cli/tests/board/wiki-actions.test.ts` — added API and security E2E tests for SSRF, DNS private-IP blocking, capture, retry, proposal review, forbidden params, cross-origin, body size, and disabled-action gating.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/board/wiki-actions.ts:136-165` capture mounted via `apps/cli/src/board/reader.ts:762`; UI receipt with durable inputId/attemptId + status `received` (`.spur/run/0478-01-capture.png`, `.spur/run/0478-inbox-evidence.json` capture) |
| R2 | MET | fix: `apps/board/src/wiki/index.tsx:100,348,392` adds inputs panel (status, attempt, error alert, Retry), proposal diff + Accept/Reject, resulting-page links, busy-disabled controls; read-only diff route `apps/cli/src/board/wiki.ts:241` tested at `apps/cli/tests/board/wiki.test.ts:110`; browser `.spur/run/0478-03-retry.png`, `0478-04-review-diff.png`, `0478-05-applied-page.png`, `0478-06-rejected.png`; duplicate capture same inputId, repeat accept `already-applied` with unchanged sha256 |
| R3 | MET | `apps/cli/src/board/wiki-actions.ts:16-60,104-134`; live policy from browser run: oversized 413, `path`/`argv` 400, `file:` and loopback 400, link-local metadata blocked in UI (`0478-02-ssrf-blocked.png`), cross-origin 403; actions gated by `board.actions.enabled` (`apps/cli/src/board/reader.ts:745`); `apps/cli/tests/board/wiki-actions.test.ts` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `bun .spur/run/i2-board-e2e.ts <project> <origin>` against `spur self serve` (real host + built kk-wiki bundle, temp vault): ALL PASS; `.spur/run/0478-inbox-evidence.json`, `.spur/run/0478-0[1-6]-*.png`; full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0478 — Submit and review wiki digestion from the Board inbox)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with API/security E2E coverage (`apps/cli/tests/board/wiki-actions.test.ts`) and built Board UI (`apps/board/src/wiki/index.tsx`).
- **SECUA & architecture:** Enforces server-configured vault allowlist, same-origin + action-enable gating (403), 256 KB body size limit (413), forbidden arbitrary path/argv/command parameter rejection (400), and SSRF HTTP(S) policy blocking loopback/RFC1918/link-local/metadata/DNS-private targets; returns durable `inputId`/`attemptId` promptly (`202`) while digestion runs outside the HTTP request; proposal review reuses `0476` idempotent `applyWikiProposal`.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/board/wiki-actions.ts:127-155`, `apps/board/src/wiki/index.tsx:56-89,186-215`, `apps/cli/tests/board/wiki-actions.test.ts:44-58` (URL/text submission returning `202` with durable `inputId`/`attemptId` and pending snapshot) |
| R2 | MET | `apps/cli/src/board/wiki-actions.ts:157-218`, `apps/cli/tests/board/wiki-actions.test.ts:60-96` (retry + proposal review accept/reject with idempotent non-duplicate application) |
| R3 | MET | `apps/cli/src/board/wiki-actions.ts:15-125`, `apps/cli/tests/board/wiki-actions.test.ts:20-34,98-131` (SSRF/DNS private target blocking, forbidden path/argv/command rejection, 256 KB limit, same-origin & action-enable gating) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `apps/cli/tests/board/wiki-actions.test.ts:20-131`, `bun scripts/build-board.ts`, light gate PASS (`0478-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: apps/cli/src/board/actions.ts:1; apps/cli/src/board/action-plane.ts:1; apps/board/src/shared/api.ts:187
- Upstream: 0475, 0476, 0477
- Repeated artifact root: .spur/run/0478-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:25:10.612Z todo → wip (system)
- 2026-12-01T06:26:05.767Z wip → testing (system)
- 2026-12-01T06:26:06.928Z testing → done (system)

