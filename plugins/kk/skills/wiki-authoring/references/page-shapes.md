# Page shapes

A page is `<frontmatter block>` then a body. The frontmatter uses `key: value` lines, block arrays
as `- item` lines and, for `sources`, one `id`/`uri` map per entry.

```markdown
---
title: Vector index
type: concept
tags:
  - retrieval
sources:
  - id: raw/html/a1
    uri: raw/html/a1.md
updated_at: 2026-11-10
---

# Vector index

One paragraph a reader can act on. Mention other pages by title — the CLI rewrites the first
occurrence of every existing title it sees in your text into a relative Markdown link
(`[Vector index](./vector-index.md)`); write links yourself in that form, not as `[[wikilinks]]`.

## Summary

Two to four sentences: what it is, why it matters, what it costs.

## Detail

Structured notes. Keep headings at `##` or deeper; `## AI Updates` and `## Summary` are reserved.
```

## Rules the lint enforces

| Rule | Consequence |
| --- | --- |
| `title` and `type` present | Missing either is `missing-frontmatter` / `invalid-frontmatter` |
| Slugs are title-derived | Two pages with the same title produce `duplicate-slug` |
| Links resolve | `[Unknown](./unknown-page.md)` is a `broken-link` |
| Links are relative Markdown | a `[[wikilink]]` is a `legacy-format` finding naming `kk wiki migrate-okf` |
| Pages are reachable | A page no other page links to is an `orphan` (`index.md`/`MAP.md` exempt) |

Tags are not linted: an untagged page is not a finding, so `--skip-tags` and a page you inherit from
an older vault both stay lint-clean. Author them through `synthesize --tag` (normalized slugs,
deduped, unioned on extend) and keep legacy spellings untouched unless you deliberately re-tag.

## What the skill must not produce

- Navigation prose ("In this article we will…"), task markers left for later, or empty headings.
- A page that duplicates an existing title; extend that page instead.
- `user_edited: true` on a page it authored — that flag belongs to the operator.
