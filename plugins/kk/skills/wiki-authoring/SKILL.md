---
name: wiki-authoring
version: 0.2.1
requires: [cli:kk, local-fs]
description: This skill should be used when a personal Markdown vault needs authored page text — "summarize this source into the vault", "synthesize a concept page for X", "extend the page about Y", "backfill tags across the vault", "propose wiki changes for this captured input", or when a kk wiki pipeline step needs agent-written prose. Supplies text to `kk wiki summarize|synthesize` and tags to `kk wiki tag --pending|--vocabulary|--from`, or a reviewable proposal to `kk wiki proposal-validate`; the CLI owns placement, the guard and the graph.
---

# wiki-authoring — author vault pages through the CLI

The vault at `content/` is plain Markdown that a human edits and Quartz publishes. This skill writes
prose; `kk wiki` does everything else. Never edit a page file directly.

## Contract

1. Read what exists first: `kk wiki context "<topic>"` (or `kk wiki query "<prompt>"`) to see the
   pages and neighbours already in the vault.
2. Compose the text: dense, factual, no navigation chatter. One page per concept or entity, and each
   paragraph should stand alone because a later `compile` copies it into the index.
3. Hand the text to the CLI on stdin — never write the file yourself:

   ```bash
   kk wiki synthesize "<Topic>" --from - --json <<'TEXT'
   <authored markdown>
   TEXT
   ```

   Use `--type entity` for a tool, project or framework page, `--type hub` (or `moc`) for a domain
   hub/MOC page (`hubs/<slug>.md`), or any open page type; the default is `concept`.
   Pass `--source <id>` (repeatable) for every raw snapshot the text came from — the id or path
   `kk wiki ingest` printed. It lands as a structured `sources[]` entry (`id` + `uri`), keeps
   `kk wiki gc` from deleting the snapshot, and an id that matches no snapshot under `raw/` fails
   with exit 2 before any write.
   Use `kk wiki summarize <page> --from -` to place a summary into an existing page.
   Tag every page you create or meaningfully extend: pass `--tag <tag>` (repeatable, 3–6 tags is
   the house convention) and you own the choice — nothing infers tags from the prose. Tokens are
   normalized to slugs (`#Agent Skills`, `agent_skills`, `Agent Skills` → `agent-skills`; Unicode is
   kept), repeats collapse, and an extend unions them after the tags already on the page. Omit the
   flag when the page should keep its tags as they are; `--skip-tags` is the explicit opt-out that
   writes none (or leaves the existing ones verbatim) and is never combined with `--tag`.
4. Wire mentions: `kk wiki link --fix`. It rewrites the first prose mention of each page title into
   a relative Markdown link (`[Surface](./path.md)`) and
   never touches URLs, Markdown links, autolinks, inline code or fences; `user_edited` pages are
   reported under `refused` and left byte-identical.
5. Verify: `kk wiki lint` exits 0.

## The guard (never work around it)

- A page whose frontmatter carries `user_edited: true` is **never** replaced. Your text lands under
  `## AI Updates (<YYYY-MM-DD>)`, and the CLI reports `guard: appended`.
- Never pass a "replace anyway" intent, never rewrite the file with an editor tool, and never strip
  `user_edited`.
- `MAP.md` is compiled — never author it; run `kk wiki compile`. `index.md` is compiled too, unless
  it is a hand-written page with `type: index`: compile then leaves it alone (reported as `skipped`),
  or refreshes only `<!-- kk:index:<kind> --> ... <!-- kk:index:end -->` blocks (`stats`, `hubs`,
  `recent`, `top-linked`, `by-type`) if present.

## Frontmatter you may rely on

`title`, `type` (open string — `concept`, `entity`, `source`, `index` and any external class such as
`governance-rule` are all accepted), `tags[]` (authored through `--tag`, never guessed; a successful
`--json` write echoes the persisted `tags` and `tagsSkipped`), `sources[]` (structured `{id, uri}` entries),
`updated_at?`, `user_edited?`, `redirect_to?`, `merged_from[]`. Compiled `MAP.md` lists each page with
its `(tags: …)`, and `kk wiki query` scores a tag hit above body text, so a tag is a routing signal,
not decoration. Bodies link pages with relative Markdown links; `[[wikilinks]]` are legacy and
reported by lint.

## Modes

| Mode | Command | Use |
| --- | --- | --- |
| `synthesize` (new) | `kk wiki synthesize "<Topic>" --from - --tag <t> --tag <t>` | A concept or entity the vault does not have |
| `synthesize` (extend) | `kk wiki synthesize <page-path> --from - --tag <t>` | New material for an existing page |
| `synthesize` (keep tags) | `kk wiki synthesize <page-path> --from - --skip-tags` | Placement only; the page's tags stay as they are |
| `tag` (one page) | `kk wiki tag <page-path> --tag <t> --tag <t> --apply` | An existing page that carries no tags, or wrong ones |
| `tag` (census) | `kk wiki tag --vocabulary --json` | Before naming a new tag: reuse the shelf instead of adding a synonym |
| `tag` (backfill) | `kk wiki tag --pending --json` → `kk wiki tag --from tags.json --apply` | Several pages at once, written as one operation |
| `summarize` | `kk wiki summarize <page-path> --from -` | A raw asset's summary placed into its page |

| `proposal` | `kk wiki proposal-validate <file>` | Reviewable, source-backed changes for a captured input |

## Backfilling tags across a vault

You still choose every tag (`kk wiki tag` never infers one). The loop exists so that a vault-wide
backfill stays one authoring pass instead of 26 hand-typed commands:

```bash
kk wiki tag --pending --json        # { pages: [{ path, title }] } — the pages that carry none
kk wiki tag --vocabulary --json     # { vocabulary: [{ tag, pages }] } — what already exists, most-used first
kk wiki tag --from tags.json --apply  # [{ path, tags }] or { pages: [...] }; `-` reads stdin
```

Draft 3–6 lowercase slug tags per page against the census, then hand the whole mapping to `--from`:
it normalizes like `--tag`, validates every entry before writing (unknown, reserved, escaping,
repeated or untaggable pages exit 2 with nothing written) and writes one managed operation with
all-or-nothing preimage checks. Run `kk wiki compile` afterwards — `MAP.md` lists each page's tags and
`kk wiki lint` reports it as `stale-compiled` until the routing table matches. A pipeline that must
never ship an untagged page (a scheduled loop whose agent can forget `--tag`) gates on
`kk wiki lint --strict-tags`, which turns every untagged page into a finding.

## Proposal flow (reviewed changes)

Use it when a human (or a review gate) must approve the change before it touches `content/`.

1. Capture: `kk wiki capture <url|text|file|-> --type <url|text|file> --json` → an `inputId`.
   `kk wiki input <inputId> --json` shows its `snapshotId` (after normalization) and `attemptId`.
2. Write a proposal JSON file — every change carries the **full** page text, not a diff:

   ```json
   {
     "version": 1,
     "proposalId": "prop_<short-id>",
     "inputId": "in_…", "snapshotId": "…", "attemptId": "att_…",
     "createdAt": "<ISO-8601>",
     "changes": [{
       "path": "concepts/vector-index.md",
       "preimageSha256": "<sha256 of the current file, or null for a new page>",
       "content": "---\ntitle: …\n---\n\n<full page>",
       "sourceLocators": ["<snapshot id / locator the text rests on>"],
       "summary": "one line for the reviewer"
     }]
   }
   ```

   `sourceLocators` is required and non-empty per change; `preimageSha256` must match the file on
   disk or the change is stale. Never set or alter `verified` metadata — validation rejects it.
   Do not propose a replacement for a `user_edited: true` page; use `synthesize` (it appends).
3. `kk wiki proposal-validate <file> --json` — checks paths, provenance and preimages, writes nothing
   to `content/`, and stores the proposal. Fix every reported error and re-validate.
4. After review: `kk wiki proposal-apply <proposalId>` applies it through guarded recovery
   (idempotent), or `--reject` records the rejection. Applying is the reviewer's call, not yours.

See [references/page-shapes.md](references/page-shapes.md) for the shapes a page must satisfy.
