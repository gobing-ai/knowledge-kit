---
name: kk wiki vault
doc: design/kk-wiki
owns: "SHAPES — kk wiki verb signatures, vault frontmatter schema, config keys, publish projection"
authority: derived
version: 1.0.0
created_at: 2026-11-10
updated_at: 2026-12-24
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
status: implemented — the twelve I1 verbs shipped (0355 ingest, 0356 link/lint, 0357 summarize/synthesize, 0358 merge/compile/gc, 0359 publish/sync/query/context)
---

# kk wiki vault — design satellite

> Accepted design for feature **I1** (`docs/features/I1_kk-wiki-vault-cli.md`). Shapes here are the
> contract tasks implement against; once the verbs ship, `docs/04_DESIGN.md` §1 transcribes them
> from the code registrations and this satellite keeps only the vault-specific shapes.

## 1. Package boundary

| Item | Value |
| --- | --- |
| Package | `packages/kk-wiki` — `@gobing-ai/kk-wiki` |
| Responsibility | Deterministic vault mechanics only: page model, frontmatter schema, Markdown-link graph, link/lint, merge + redirect, index/MAP compile, gc, raw snapshot writer, Quartz publish projection, `user_edited` guard |
| May depend on | `@gobing-ai/ts-runtime`, `zod`, `node:fs` / `node:path` |
| Must not depend on | the executor seam, browser automation, `@gobing-ai/kk-store`, any LLM/provider client |
| CLI home | `apps/cli/src/commands/wiki.ts` registers the noun; one module per verb under `apps/cli/src/wiki/` |

The deletion test: without this package the CLI would grow graph, frontmatter and projection code
inside `apps/cli`, which is where the invariants in `docs/03_ARCHITECTURE.md` §Module boundaries
forbid shared logic from living.

## 2. Verb surface

This table covers the twelve I1 verbs. Later verbs (`tag`, `recover`, `*-okf`, `capture`, `inputs`,
`input`, `proposal-*`, `computation`) are listed in `docs/04_DESIGN.md` §1.

Every verb is stateless, reads `kk.config.json` + environment for defaults, accepts `--json`, and
exits `0` on success / `1` on a handled failure / `2` on a usage error.

| Verb | Signature | Deterministic behavior | Model-bearing? |
| --- | --- | --- | --- |
| `ingest` | `kk wiki ingest <source\|-> [--type=url\|pdf\|html\|rss] [--out <dir>] [--json]` | Writes `raw/<type>/<id>.md` with frontmatter; unknown extension without `--type` exits 2 naming the type; html/pdf/url go through the markitdown runner and exit 1 naming it when absent (**shipped, 0355**) | no |
| `summarize` | `kk wiki summarize <page> --from <-\|file> [--json]` | Renders the supplied summary text into the page's `## Summary` section and links every mentioned title (**shipped, 0357**) | text is authored by the `kk:wiki-authoring` skill and passed on stdin |
| `synthesize` | `kk wiki synthesize <topic\|page> --from <-\|file> [--type <pageType>] [--section <heading>] [--source <id>]… [--json]` | Creates a page when absent, extends in place when present; applies the `user_edited` guard (**shipped, 0357**). Each `--source` is unioned into frontmatter `sources[]` after it resolves against the raw snapshot tokens lint's `dead-source` check uses; an unresolved id exits 2 before any write | text authored by the skill |
| `merge` | `kk wiki merge <source> <target> [--json]` | Unions bodies + frontmatter `sources`, records the source slug in `merged_from`, writes a `redirect_to` stub, rewrites inbound links; refuses a `user_edited` source (**shipped, 0358**) | no |
| `compile` | `kk wiki compile [--json]` | Regenerates `content/index.md` and `content/MAP.md`; idempotent byte-for-byte (**shipped, 0358**). An existing `index.md` whose frontmatter says `type: index` is operator-authored: compile leaves it untouched and reports it in `skipped` | no |
| `link` | `kk wiki link [--fix] [--json]` | Reports unlinked mentions of existing page titles; `--fix` rewrites them to relative Markdown links `[Surface](path)`; a `user_edited` page is reported in `refused` and never written. Matching skips fences, inline code, wikilinks, Markdown links/images (label and destination), autolinks and bare URLs, in `--fix` and in the write verbs' title linking (**shipped, 0356**) | no |
| `lint` | `kk wiki lint [--json]` | Reports broken links, orphan pages, missing/invalid frontmatter, `sources[]` entries matching no raw snapshot (`dead-source`); nonzero when findings exist (**shipped, 0356**) | no |
| `gc` | `kk wiki gc [--yes] [--json]` | Reclaims unreferenced `raw/<type>/` snapshots and `raw/tmp/**`, skips every `wiki.mirrors` tree, prints the plan unless `--yes`; `--yes` refuses (exit 1, nothing deleted) while any page's `sources[]` entry matches no snapshot (**shipped, 0358**) | no |
| `sync` | `kk wiki sync <remote> [--dry-run] [--json]` | Resolves `wiki.remotes.<name>` into an argv (`{content}`/`{remote}` substituted) and names an undeclared remote (**shipped, 0359**) | no (transport lives in the remote's own CLI, e.g. rclone) |
| `publish` | `kk wiki publish --target <dir> [--json]` | Projects `content/` into `<dir>/content/` one-to-one with relative Markdown links intact; refuses a target inside `content/` (**shipped, 0359**) | no |
| `query` | `kk wiki query <prompt> [--limit <n>] [--json]` | Ranks pages (title 3 / tag 2 / body 1, slug tie-break) and prints paths + excerpts; the answer is composed by the skill (**shipped, 0359**) | no |
| `context` | `kk wiki context <topic> [--depth <n>] [--json]` | Emits one Markdown block: the topic page plus its graph neighbours, each introduced by its vault-relative path (**shipped, 0359**) | no |

`summarize`, `synthesize` and `query` are the only verbs a model feeds; the CLI itself performs no
network or provider call (R21).

## 3. Vault layout and frontmatter

```text
<vault>/
├── kk.config.json          # wiki root, remotes, defaults
├── raw/<type>/<id>.md      # layer 1 — write-once snapshots, never edited by the model
└── content/                # layer 2 — the Obsidian vault root = Quartz content root
    ├── index.md
    ├── MAP.md
    ├── concepts/<slug>.md
    └── entities/<slug>.md
```

Page frontmatter (zod schema in `kk-wiki`; `lint` reports every violation with `path:line`):

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | string | yes | Display title; the page slug — and so every link label — resolves from it |
| `type` | string (open) | yes | Folder class and index grouping; `concept \| entity \| source \| index` plus any external class |
| `tags` | string[] | no | Free tags; `MAP.md` groups by them |
| `sources` | `{id, uri, snapshotId?, locator?}[]` | no | Structured refs to the raw snapshots this page was built from — never page slugs |
| `merged_from` | string[] | no | Slugs of pages merged into this one (`merge` records them here, not in `sources`) |
| `updated_at` | string | no | Date of the last content write; the write verbs set it, hand-authored pages may omit it |
| `user_edited` | boolean | no | `true` engages the append-only guard |
| `redirect_to` | string | no | Set on the stub `merge` leaves behind; names the surviving page |

Slug = lowercased title with non-alphanumerics collapsed to `-`. A duplicate slug across
`concepts/` and `entities/` is a `lint` error.

## 4. The `user_edited` guard

1. Any write verb that targets a page with `user_edited: true` appends under
   `## AI Updates (<YYYY-MM-DD>)` and leaves every byte above that heading untouched.
2. The heading is created once per day; a second write on the same day appends to the existing
   section.
3. `merge` on a guarded source page refuses and reports the guard decision instead of rewriting it.
4. The guard is a package function every write path calls — never a prompt instruction.

## 5. Config keys (`kk.config.json`)

```json
{
  "wiki": {
    "root": ".",
    "raw": "raw",
    "content": "content",
    "defaultType": "html",
    "remotes": {
      "r2": { "command": "rclone sync {content} {remote}", "remote": "r2:treasury/raw" }
    }
  }
}
```

Precedence: explicit flag → `KK_WIKI_*` environment variable → config file → built-in default.
Credentials come from the environment only; no verb ever writes a credential into the vault.

## 6. Publish projection

`kk wiki publish --target <dir>` writes `<dir>/content/…` mirroring `content/…` one-to-one, with:
relative Markdown links left intact (Quartz resolves them), attachment paths rewritten to
vault-relative, and
`index.md`/`MAP.md` treated as ordinary pages. Quartz itself stays an upstream dependency of the
consuming repository — this project neither vendors nor patches it.

## 7. Consumer: the treasury vault (live)

`~/xprojects/treasury` is a separate repository: `quartz.config.ts` / `quartz.layout.ts`,
`content/{concepts,entities}`, `raw/` synced from the R2 bucket that Karakeep mirrors, a cron loop
(`ingest → synthesize → link --fix → lint → git push`), and a Cloudflare Pages build
(`npx quartz build` → `public`). Its GitHub Actions workflows (`wiki-nightly.yml`, `wiki-digest.yml`)
install a pinned `@gobing-ai/knowledge-kit` release, so a surface change here reaches it only when
that pin moves.
