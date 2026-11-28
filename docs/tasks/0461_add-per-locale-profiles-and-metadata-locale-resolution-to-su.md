---
schema_version: 1
name: Add per-locale profiles and metadata locale resolution to surfdash-pub
status: todo
template: feature-impl
created_at: 2026-11-28T08:44:07.203Z
updated_at: "2026-11-28T08:45:19.167Z"
feature_id: G211

---

## 0461. Add per-locale profiles and metadata locale resolution to surfdash-pub

### Background

Captured from the creation title: "Add per-locale profiles and metadata locale resolution to surfdash-pub".

### Requirements

- [ ] R1. Add `article-zh`, `article-ja`, and `article-en` profiles to `plugins/publishings/surfdash-pub/plugin.json` with fixed `locale` (`zh`, `ja`, `en`) and corresponding `metadata.locale` in both `draft` and `live` mode bindings, while keeping `article` as `defaultProfile`.
- [ ] R2. Update `plugins/publishings/surfdash-pub/src/index.ts` (around line 1373) to resolve locale from `content.metadata?.locale` first, falling back to `process.env.SURFDASH_LOCALE ?? 'zh'`, validating against `zh | en | ja` with an actionable error before writing any files.
- [ ] R3. Preserve the `0409` multi-locale digest (`metadata.surfdash.locales.{en,ja}`) minting behavior unchanged.

### Acceptance Criteria

- [ ] AC1 — R4 — surfdash-pub resolves locale from content metadata with env fallback (req: R1, R2, R3)

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

In `plugins/publishings/surfdash-pub/plugin.json`:
- Keep `defaultProfile: "article"` (`locale: "source"`).
- Add `article-zh`, `article-ja`, and `article-en` profiles (`format: "article"`, `locale: "zh"|"ja"|"en"`, `modes.draft.metadata: { published: false, locale }`, `modes.live.metadata: { published: true, locale }`).

In `plugins/publishings/surfdash-pub/src/index.ts`:
- Where `rawLocale` is resolved (line 1373), check `payload.content.metadata?.locale` first (if present and non-empty string); otherwise fall back to `process.env.SURFDASH_LOCALE ?? 'zh'`.
- Validate `rawLocale` against `zh | en | ja` and return `failNotSent(...)` on invalid values before touching the filesystem.
- Keep `0409` `metadata.surfdash.locales` digest minting untouched.

### Plan

- [ ] Add failing tests in `plugins/publishings/surfdash-pub/tests/` for `metadata.locale` precedence over `SURFDASH_LOCALE`, env fallback when absent, invalid `metadata.locale` rejection, and manifest profile validation for `article-zh`/`article-ja`/`article-en`.
- [ ] Update `plugins/publishings/surfdash-pub/plugin.json` and `plugins/publishings/surfdash-pub/src/index.ts`.
- [ ] Run `bun run lint` and `bun test plugins/publishings/surfdash-pub/tests/` to verify green.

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

