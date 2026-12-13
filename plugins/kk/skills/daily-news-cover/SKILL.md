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
3. **Typography** is deterministic. All headline rows use the same white, size and weight.
   Colour identifies the category badge. Keep model versions and names intact, including the
   suffix in `GPT-6.3 Astra`. Never add manual breaks or shorten the frozen text to fit.

## Invocation contract

| Mode | Input → output | Caller |
| --- | --- | --- |
| `scene` | the episode's selected lead (plan item `title` + `metadata.brief`) → the `cover` object inside the master script plan | `kk-news-generate` node `script-write` / `script-fix` |
| `brief` | the lead plan item → `{"subject": "…"}` at `23-cover/<run_date>_07_cover-brief.json` | legacy `kk-daily-ai-voice` / `kk-daily-ai-voice2` cover nodes |

The calling prompt supplies the paths. Write only the file it names, as one valid JSON value, and
never edit the input plan.

## Topic-adaptive theme & concrete news-visual selection

### Decide from the evidence before choosing a theme

1. Read the frozen headline and resolve its supporting IDs to the admitted lead. Read its title,
   brief and attributed claims. A supporting item outranks a more photogenic unrelated story.
   If support is missing, report the mismatch to editorial. Never substitute another story.
2. Identify **what changed for whom** and the **visible evidence** of that change. Compare two
   candidates privately. Prefer a sourced action on a specific object, then a sourced comparison,
   then a physical analogy preserving exactly the reported relation. Break ties by legibility in
   the square crop. A software launch gets its new task or changed constraint, never a chip proxy.
   Keep uncertain claims attributed in editorial copy. Avoid imagery implying independent proof.
3. Apply the swap test in the shared reference. Pick one theme for the event, using
   `references/layout-themes.json` for its badge and palette. The theme never supplies the subject.
   Use restrained emphasis for a claim, direct action for a confirmed event. The preset owns style.

| Theme | News trigger | Required visual evidence |
| --- | --- | --- |
| product | release | the newly possible task or changed limit |
| security | incident | the affected resource and failure |
| market | transaction | the actual transfer or measured direction |
| policy | ruling | the exact activity permitted or blocked |
| research | experiment | the tested input and observed output |
| news | other | a named object undergoing the reported change |

### Local H3 composition check

Prefer a single compact silhouette in the upper centre. Keep the action and its lowest edge
above the badge. Give the subject open space on both sides. If a measured ratio matters,
put the exact quantity in verified editorial copy. A generated stack can gain an extra layer.
For a release with verified audio and video changes, a filmstrip enclosing an audio waveform
can carry both facts. Inspect the actual square crop for overlap before accepting the result.

### Conditional examples

Use these only for the corresponding facts, respectively a release with audio and video support, exposed backups,
a chip division changing owners, a blocked shipment, robotic sorting by ripeness and a data centre
switch to water cooling. Never reuse an example based on its theme alone.

- `product` — `a compact loop of filmstrip enclosing an audio waveform high in the centre, wide open space on both sides, empty dark lower third`
- `security` — `backup cartridges sliding out of an open archive drawer past the edge of its enclosure, empty dark lower third`
- `market` — `a single tray of processors passing between two pairs of gloved hands, empty dark lower third`
- `policy` — `a shipment of wafer carriers stopped at a lowered freight barrier, empty dark lower third`
- `research` — `a gripper lifting one ripe tomato away from a cluster of unripe fruit on a conveyor, empty dark lower third`
- `news` — `paired coolant hoses being fitted to a server rack beside its removed fan assembly, empty dark lower third`

## Rules

1. Work only from the selected lead. An AI policy decision can be shown through its affected object.
2. Pick one pattern from `../news-editorial/references/daily-visual-composition.md`. Test the
   silhouette at thumbnail size. Both sides of a comparison must remain visible together.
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
  "sourceIds": ["…"],
  "visual": { "object": "…", "action": "…", "relation": "…", "change": "…" }
}
```

Use the editorial `visual.change` excerpt verbatim. Describe a visible object, its action and the
resulting relationship. Keep the reporter's uncertainty. Use the seven-day scene history under
`23-cover/<date>_07_scenes.json` to avoid recycled imagery. Reference material guides appearance
only. When unavailable, retain the sourced text scene. `headline` and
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

- `references/layout-themes.json`: declarative emblem, scrim, accent palette, category badges, and
  typography layout parameters read by `cover-compositor.ts`.
- `../news-editorial/references/daily-visual-composition.md`: the ten patterns, protected regions,
  nine worked examples, refusals.
- `../news-editorial/SKILL.md`: editorial ownership of the plan, the lead and the frozen headline.
- `plugins/kk/scripts/cover-compositor.ts`: the real crop, masthead, scrim, and headline geometry (`kk stage daily-cover`, `kk stage daily-cover-normalize`).
