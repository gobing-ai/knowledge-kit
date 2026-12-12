---
name: daily-news-cover
description: >-
  Use the daily-news-cover skill to design and author the daily AI news episode cover — "write
  today's cover scene", "author the cover brief", "fix the cover subject", "update cover layout or
  themes", "why did the cover miss the story". Centralizes the editorial cover design system:
  topic-adaptive theme/category selection, scene composition, crop-safe geometry, and declarative
  layout tokens in references/layout-themes.json. Modes: scene | brief.
requires: [cli:kk, local-fs]
---

# daily-news-cover — editorial news cover design system

## Purpose

One episode, one authoritative news cover. This skill is the **single source of truth** for the
daily AI news cover's visual system:

1. **Art direction & scene authoring** (`scene` / `brief` modes): turns the episode's selected lead
   into a concrete, text-free visual scene in the **upper-center band** (`y 15%..55%`), leaving the
   bottom editorial zone clean for typography.
2. **Topic-adaptive news styling** (`references/layout-themes.json`): maps the lead story's
   nature to a deterministic editorial theme (`product`, `security`, `market`, `policy`, `research`,
   `news`) and Chinese category badge (`产品动态`, `安全警报`, `资本市场`, `行业政策`, `技术研究`,
   `AI 快讯`), which `plugins/kk/scripts/cover-compositor.ts` reads at render time.
3. **Crop-safe editorial chrome** (`plugins/kk/scripts/cover-compositor.ts`): composites the top
   masthead (`每日AI乱炖` + `EP.<YYMMDD>`), bottom dark scrim, category pill, accent bar, and
   high-contrast headline **strictly inside the 1:1 / 2.35:1 safe intersection** (`x 416..928` of
   `1344 × 576`), plus the `1200 × 630` social OG card.

## Invocation contract

| Mode | Input → output | Caller |
| --- | --- | --- |
| `scene` | the episode's selected lead (plan item `title` + `metadata.brief`) → the `cover` object inside the master script plan | `kk-news-generate` node `script-write` / `script-fix` |
| `brief` | the lead plan item → `{"subject": "…"}` at `23-cover/<run_date>_07_cover-brief.json` | legacy `kk-daily-ai-voice` / `kk-daily-ai-voice2` cover nodes |

The calling prompt supplies the paths. Write only the file it names, as one valid JSON value, and
never edit the input plan.

## Topic-adaptive theme & concrete news-visual selection

Pick the single `theme` (and optional `category` override) from `references/layout-themes.json` that
matches the lead story, and author a **concrete, news-specific visual scene** — never a generic
abstract wallpaper or dark-desk still life:

| Theme | Default `category` | Use when the lead story is | Concrete news-visual direction for `scene` |
| --- | --- | --- | --- |
| `product` | `产品动态` | Model/product/app/hardware launch or major upgrade | Show the concrete product/interface silhouette (tablet workspace with glowing structured note cards & neural threads, robot arm, hardware chassis) + subtle brand-signature color glow |
| `security` | `安全警报` | Vulnerability, exploit, data leak, prompt injection, outage | Cracked steel padlock, severed network cable, red warning beacon over server blades |
| `market` | `资本市场` | Stock selloff, funding round, M&A, valuation, capex | Dark trading-floor display showing steep red downward candlestick chart (no readable numbers) + silicon wafer |
| `policy` | `行业政策` | Regulation, lawsuit, export control, government order | Neoclassical courthouse/capitol facade with searchlights, sealed legal dossier, or shipping crates |
| `research` | `技术研究` | Benchmark, alignment study, paper, open-source architecture | Cleanroom optical bench, neural-signal sensor array, or split A/B hardware rig |
| `news` | `AI 快讯` | General industry news that does not fit the five above | Concrete physical object directly named in the lead story |

Worked scenes, one per theme — the shape to copy, not text to reuse (each obeys Rule 5 and the
shared reference's **Refusals**):

- `product` — `a tablet workspace on a dark desk showing glowing unlabeled note cards linked by thin light threads, a soft brand colour glow behind it, focal subject upper centre, empty dark lower third`
- `security` — `a cracked steel padlock hanging from a severed network cable in front of dark server blades, one red warning beacon above, focal subject upper centre, empty dark lower third`
- `market` — `a dark trading floor wall display showing a steep red downward candlestick chart with no numbers or labels, empty desks in shadow, focal subject upper centre, empty dark lower third`
- `policy` — `the stone steps of a neoclassical courthouse at night, searchlights crossing an unmarked facade, a sealed legal dossier on the top step, focal subject upper centre, empty dark lower third`
- `research` — `a split hardware test rig on a dark optical bench, the left board dim and the right board brightly lit, thin cables between them, focal subject upper centre, empty dark lower third`
- `news` — `a new unmarked server hall at dusk beside a cooling tower venting white steam, wet tarmac reflecting cold light, focal subject upper centre, empty dark lower third`

## Rules

1. **Pick the lead, once.** Use the episode's selected lead — the item whose `sourceIds` the frozen
   headline rests on. When the lead's mainline is a political figure, an armed conflict or a non-AI
   event, take the first in-scope item instead; an AI-subject public-policy story is in scope.
2. **Concrete news subject over abstract metaphor.** Always depict the specific news event's
   tangible subject (an app workspace, a crashing stock chart screen, a cracked padlock on a server,
   a courthouse facade), not generic glass prisms or empty dark desks. Pick one pattern from
   `../news-editorial/references/daily-visual-composition.md` and never stack two.
3. **Place the subject in the upper-center band for the crop.** Focal subject in `y 15%..55%`,
   centered inside `x 384..960` so it survives the 1:1 feed crop; avoid placing bright white screens
   or glare in the lower half (`y > 55%`), which stays dark and uncluttered for the composited news
   headline, category badge, and scrim.
4. **Ground every noun in the sources.** No product, benchmark, number, place or person the plan item
   does not name. A thin story gets a smaller, simpler object — never an invented one.
5. **Scene only.** English, ≤240 characters, objects/settings/metaphor only. No text, letters,
   numbers, logos, flags, or recognizable people; no style, colour, lighting or composition
   instruction that conflicts with `quasi-news-podcast`. A screen or chart with no legible text or
   numerals, and one generic brand-colour cue that is not a logo, are allowed.
6. **Never touch the frozen identity.** `headline` and `sourceIds` come from editorial and stay
   byte-identical; a scene or theme edit is never a reason to re-freeze the title.

## Mode: scene

Return the plan's `cover` field, keeping whatever the editorial layer already froze:

```json
{
  "scene": "…",
  "headline": "…",
  "theme": "product",
  "category": "产品动态",
  "sourceIds": ["…"]
}
```

`scene`, `theme`, and `category` are the visual fields this skill authors. `headline` and
`sourceIds` are copied through unchanged when present.

## Mode: brief

Write the legacy-compatible subject brief:

```json
{ "subject": "…", "theme": "product", "category": "产品动态" }
```

## Rejections

Return the scene again (or nothing, for a legacy brief) instead of spending a render when the draft
carries lettering, a logo, a flag, a recognizable person, a subject in the bottom headline zone, an
unnamed product, or more than 240 characters. The shared reference's **Refusals** section is the
binding list.

## References

- `references/layout-themes.json`: declarative masthead, scrim, accent palette, category badges, and
  typography layout parameters read by `cover-compositor.ts`.
- `../news-editorial/references/daily-visual-composition.md`: the ten patterns, protected regions,
  nine worked examples, refusals.
- `../news-editorial/SKILL.md`: editorial ownership of the plan, the lead and the frozen headline.
- `plugins/kk/scripts/cover-compositor.ts`: the real crop, masthead, scrim, and headline geometry (`kk stage daily-cover`, `kk stage daily-cover-normalize`).
