---
title: Wiki page tags — authored `--tag`, `--skip-tags`, and backfill
feature: I7
adr: ADR-068
status: implemented
tags: [wiki, cli, design]
---

# Wiki page tags (I7, ADR-068)

`tags` is already a first-class vault frontmatter key: the schema accepts it
(`packages/kk-wiki/src/page.ts:90`), `kk wiki compile` annotates type-grouped `MAP.md` entries with it
(`packages/kk-wiki/src/compile.ts:55-60`), `kk wiki query` scores with it
(`packages/kk-wiki/src/query.ts:42`), and a downstream vault renders it through Quartz
`note-properties` / `tag-list` / `tag-page`. Nothing ever wrote it: `synthesizePage` hard-codes
`tags: []` on create (`packages/kk-wiki/src/synthesize.ts:98`) and no verb touches the field
afterwards. This design gives the field one writer, one normaliser and one backfill path, and keeps
kk out of the business of inventing tags.

## 1. Ownership split

| Owner | Owns |
| --- | --- |
| `kk-wiki-authoring` skill (agent) | *Which* tags describe a page — a judgement about its subject, made where the prose is made |
| `@gobing-ai/kk-wiki` | Normalisation, dedupe, union, ordering and the write — deterministic, no model, no heuristic extraction |
| `apps/cli/src/wiki/tags.ts` | The `kk wiki tag` verb surface (pending list, stage, apply) |
| Downstream vault (Quartz/Obsidian) | Rendering tags into pages; kk guarantees only the frontmatter contract |

Deriving tags from page content inside kk is out of scope: mixed Chinese/English prose has no
deterministic segmenter in this repo's dependency set, and a keyphrase heuristic would emit unstable
tags that a tag *page* makes permanently visible. The authoring agent already reads the vault and
composes the page; the tag list is one more thing it states, and kk keeps the namespace clean.

## 2. Tag normalisation (single rule)

One exported function, `normalizeTag(raw: string): string`, and one list-level
`normalizeTags(raw: string[]): string[]`:

1. Trim, then strip leading `#` characters (`#agent-skills` → `agent-skills`).
2. Apply the existing page-slug rule `resolveSlug` (`packages/kk-wiki/src/page.ts:270`): NFKC,
   lowercase, every run of non-letter/non-digit characters collapses to `-`, leading/trailing `-`
   removed. Unicode letters and digits survive, so `评测` is a valid tag and `Agent Skills`,
   `agent_skills` and `  Agent Skills  ` all normalise to `agent-skills`.
3. An empty result (`#`, `--`, `!!`) is an unusable token: the call fails with exit 2 naming the raw
   token and the file is not touched.
4. Dedupe by normalised value, first occurrence wins, order preserved.

Consequences, accepted deliberately: nested tags (`a/b`) flatten to `a-b`, because a flat namespace
is what Quartz `tag-page` and `MAP.md` grouping both index; and no cap is imposed — the cap is a
policy question, and the skill states "3–6 tags" as a convention instead of pretending kk can judge
a seventh tag as wrong.

`resolveSlug` is reused rather than re-implemented: tags and page paths must agree on what a
lowercase unicode slug is, and two rules would drift.

## 3. Write path: `kk wiki synthesize`

```
kk wiki synthesize <topic|page> --from <-|file> [--type <pageType>] [--section <heading>]
                   [--source <id>]… [--tag <t>]… [--skip-tags] [--json]
```

| Case | Behaviour |
| --- | --- |
| create, `--tag` given | `tags:` = `normalizeTags(--tag…)` in argv order |
| create, no tag flags | `tags: []` (unchanged from today) |
| create, `--skip-tags` | `tags: []`; payload reports `tagsSkipped: true` |
| extend, `--tag` given | `unionTags(existing, normalizeTags(--tag…))` — existing normalised, new appended after it, first-seen order kept |
| extend, `--skip-tags` | existing tag values/order untouched; payload reports `tagsSkipped: true`; normal synthesize source/date/body updates still occur |
| extend, no tag flags | frontmatter tags untouched (today's behaviour) |
| `--skip-tags` **and** `--tag` | usage error, exit 2, naming both flags; nothing written |

`--skip-tags` exists because the suppression decision belongs to the caller, not to the flag
absence: a pipeline prompt that always passes tags can be told once to stop, and a contradictory
invocation (suppress *and* supply) fails loudly instead of silently preferring one side.

The successful `synthesize --json` payload gains `tags` (the written list) and `tagsSkipped`
(true only for explicit `--skip-tags`). `summarize` has no tag input and its payload is unchanged.

`SynthesizeInput` gains `tags?: string[]`, and `SynthesizeResult` gains `tags: string[]`; the guard,
section placement and body rendering retain their existing behavior. Synthesizing still appends
authored material through the `user_edited` guard; it does not promise body byte identity. On extend,
omitted or empty `tags` preserve existing values verbatim; only a nonempty authored list triggers
normalization and union. Repeated calls are tag-list idempotent, not whole-page idempotent.

## 4. Backfill: `kk wiki tag`

```
kk wiki tag --pending [--json]
kk wiki tag --vocabulary [--json]
kk wiki tag --from <file|-> [--apply] [--json]
kk wiki tag <page-path> --tag <t>… [--apply] [--json]
```

| Invocation | Behaviour |
| --- | --- |
| `--pending` | `{ pages: [{ path, title }] }` — every valid indexed page whose `tags` is empty (an operator-authored `index.md` included); exit 0 even when the list is long |
| `--vocabulary` | `{ vocabulary: [{ tag, pages }], pages }` — tag census, page count descending then tag; the reuse list an author reads before inventing a synonym |
| `--from <file>` (no `--apply`) | Stages the whole mapping: `{ pages: [{ path, tags }], applied: false }`, writes nothing |
| `--from <file> --apply` | One `applyManagedWrites` operation for every entry: one lock, one journal, all-or-nothing preimage checks |
| `<page> --tag …` (no `--apply`) | Stages: renders the new frontmatter, reports `{ path, tags, applied: false }`, writes nothing |
| `<page> --tag … --apply` | Writes through `applyManagedWrites` (`kind: 'wiki-tag'`): vault lock, preimage check, recovery journal, `applied: true` |
| `<page>` with no `--tag` / `--apply` with no `--tag` / unknown page path | Usage error, exit 2 |
| `--from` with a repeated page (any spelling), an empty tag list or an unusable token | Usage error, exit 2, nothing written |

Dry-run by default matches the house pattern already shipped by `kk wiki migrate-okf` and
`kk wiki import-okf`: a metadata rewrite of existing files is staged first and applied on an explicit
flag. The write replaces the tag list (it is the setter for a page), renders through `renderPage`
so canonical key order and unknown extension fields behave exactly as they do on every other write,
but uses only the rendered frontmatter prefix through its closing fence. It appends the original raw
suffix after the original closing fence without parsing or re-rendering it: line endings, blank lines,
trailing whitespace and EOF state all survive. Preserve BOM and other frontmatter values semantically,
including explicit `user_edited: false`; YAML layout/comments may change. Do not bump `updated_at`.
`--pending` is the enumerator a backfill run walks; kk never
decides which pages deserve which tags. `--from` batches those decisions without moving them: the
mapping states path → tags and the CLI only normalizes and writes, so a 26-page backfill costs one
operation instead of 26.

`--pending` is exclusive with a page, `--tag`, `--from` and `--apply`; `--vocabulary` is exclusive with
every other mode. `--pending` filters valid indexed entries to `kind` `page` or `index` and empty tags,
sorts by content-relative path and exits 0 for an empty list. Reserved files can appear in the index's
`pages` when they have valid frontmatter, so an explicit kind filter is required: an operator-authored
`index.md` (`type: index`) is a page with tags of its own, while `MAP.md` and `log.md` are never
taggable and a compiled `index.md` is refused by name ("compiled entry point"). Targeted edits accept
content-relative, `./`-prefixed, configured-content-basename-prefixed and absolute-inside-content
paths, without slug/redirect resolution. Missing, reserved, outside-content and malformed target pages
are usage errors (exit 2).

## 5. Surfaces stay coherent

- `kk wiki lint` gains **no** finding for missing tags by default. The downstream loop runs `lint`
  before its nightly `git commit`, so an always-on rule would block every night until all legacy pages
  were backfilled; tagging stays a chosen operation. `--strict-tags` opts in when a caller wants the
  opposite guarantee (the treasury loop does, because a scheduled agent can forget `--tag`), and what
  it reports (2026-12-05) is a `stale-compiled` finding when `MAP.md` no longer matches the page set —
  the routing table lists every page's tags, so it goes stale the moment a tag changes — plus a
  `tagCoverage` count in the `--json` payload and a `tags: <tagged>/<pages> pages tagged` human line.
  Coverage is measured always, enforced only on request.
- `kk wiki compile` groups by `page.frontmatter.tags` and emits `(tags: a, b)`; it also accepts
  `--dry-run` so the MAP refresh a backfill implies can be previewed.
- `kk wiki query` already scores tag hits; no change.
- `docs/04_DESIGN.md` §1 lists `--tag`, `--skip-tags`, `--pending`, `--vocabulary`, `--from` and
  `kk wiki tag`; the `kk-wiki-authoring` skill's contract states the tag expectation for every page it
  authors, and its Modes table now routes the backfill (`--pending` → `--vocabulary` → `--from`) so a
  downstream pipeline that defers to the skill produces tags with no downstream repo edit.

## 6. Failure and concurrency

| Failure | Behaviour |
| --- | --- |
| Unusable tag token | exit 2 naming the raw token, no write |
| `--tag` + `--skip-tags` | exit 2, no write |
| `kk wiki tag` on an unknown path | exit 2 naming the path |
| Staged preimage differs from disk at apply time | `conflicted`, no partial vault (existing `applyManagedWrites` contract) |
| Vault lock held by a concurrent operation | existing lock error, no write |

Hash the exact raw string parsed and transformed for the replacement, then submit that preimage
to `applyManagedWrites`. Never hash a later reread while submitting content planned from older bytes.
A dry-run stores no proposal or lock/journal; a later `--apply` independently plans from current bytes.
Configuration, I/O, lock and managed-write conflicts exit 1; usage and invalid-tag/frontmatter errors
exit 2. Applied edit JSON adds `operationId`; conflicts report `operationId` and `conflicts`.

## 7. Test surface

Write failing E2E cases before production code in `apps/cli/tests/wiki-tags-dogfood.test.ts`:
real `main()` dispatch and filesystem, normalization/CJK/NFKC, dedupe, unusable tokens,
create/extend/skip/omission, JSON, staged-vs-applied bytes, raw suffix identity, pending enumeration,
compile tag annotations, tag-aware query and lint staying green. Follow the existing
`apps/cli/tests/wiki/write-verbs.test.ts` pattern. Exercise real managed-write conflicts and locks in
`packages/kk-wiki/tests/tag.test.ts`; inject only a FileSystem race, not a mocked recovery seam.
Store repeatable replay evidence in `.spur/run/0492-tags-e2e.json` and `.spur/run/0493-tags-e2e.json`.

Implementation precondition (ready audit 2026-12-04): the checkout resolves Zod 4.4.3 while the
package manifest and `bun.lock` specify 4.6.6. Reconcile existing dependencies with
`bun install --frozen-lockfile` before implementation verification; do not change the dependency set.
Task 0505 owns synthesize/helpers/skill; 0506 consumes its exports and owns the backfill setter.

## 8. Non-goals

Tag renames or merges, a tag registry/description store, nested tags, a tag browser in kk or the
Board, derived/keyphrase tags, and any lint gate on tag presence or count.
