---
name: daily-news-illustrations
description: >-
  Use the daily-news-illustrations skill to author the artwork direction a daily AI news episode's
  Xiaohongshu card series renders from — "write the card scenes", "author the XHS card art", "why did
  card 3 miss the story". Owns the per-card `subject` scene only, composed against the shipped
  composition reference; never owns card copy, order, roles, the plan shape or the renderer.
  Modes: card | inline.
requires: [cli:kk, local-fs]
---

# daily-news-illustrations — the card series' artwork direction

## Purpose

One ordered card series, one scene per card. This skill turns the episode's card plan into the
text-free English scenes the pinned `daily-news-card` format renders, so every card in a day reads as one
series while still illustrating its own story. Everything deterministic stays in code and is **out of
scope**: `copy`, `points`, `role`, `layout`, card order, `title`/`body`, `sourcePoint`, `itemId`
(`news-editorial` mode `write`, `plugins/kk/scripts/daily-stages.ts` `dailyEditorialRender`), the
format/style/provider/model pins, the Chinese compositor, the published manifest and the resume path
(`kk stage daily-xhs-render`).

The composition knowledge is shared, not restated here: read
`../news-editorial/references/daily-visual-composition.md` first. It owns the ten patterns, the
protected regions and the nine worked examples. Daily card art has its own geometry and storytelling rules below. The general
`xhs-images` skill is for independent decks. Do not run it during the daily workflow.

## Invocation contract

`card` mode: the ordered plan plus the selected items → one `subject` string per card.

| Caller | Input | Output |
| --- | --- | --- |
| `kk-news-generate` `script-write` / `script-fix` (canonical master plan) | `items[].card` (`copy`, `points`) + the matching plan `Doc` | only `items[].card.subject` |
| `kk-daily-ai-voice` / `kk-daily-ai-voice2` `xhs-write` (legacy card plan) | `cards[]` (`role`, `copy`, `points`, `sourcePoint`) + the plan `Doc[]` | only `cards[].subject` |
| manual standalone work | the same `{title, body, cards}` plan | the same `subject` fields, then `kk news generate-cards --work-dir <dir>` |

Write only the field the caller names. The caller's plan shape, keys, order and guards stay
byte-identical.

## Rules

1. **Map the series before drafting.** Read each item beside its own copy, points and source.
   Privately map each to one change, its affected object and a visible consequence. Use an
   explanatory sequence for mechanisms, paired states for comparisons and one observed moment for
   reports. Preserve source order. Never turn an interview prediction into a witnessed event.
2. **Use one visual relation per card.** Select a row below. Keep the same material or object
   across related cards only when supported. Vary the action and view. The first card establishes
   visual vocabulary, never evidence for another item. The pinned style keeps the palette stable.
3. **Compose for the actual crop.** The 1080 × 1440 source fills a 1080 × 880 panel with
   `object-fit: cover`. At that aspect the top and bottom 280 px disappear. Put the entire
   action in the middle half vertically, including both ends of a comparison. Copy is typeset
   below it. Never request a dark lower third, blank copy band, embedded caption or panel grid.
4. **Keep derived roles derived.** The cover and closing share the lead fallback. The stage gives
   the opener a sparse hero view and the closer a detail view. Author only content subjects for
   the master plan. Do not duplicate cards to hit a count.
5. **Audit the deck.** Apply the shared swap test to each neighboring pair and to the lead.
   If two pictures would be interchangeable, change the weaker one using its own points.
   Check English, ≤240 characters, no lettering, logos, digits, flags, faces or style commands.
   Keep prompt analysis out of JSON.

| Evidence | Visual relation | Example scene, only when supported |
| --- | --- | --- |
| A tool removes recording noise | input to output | `a microphone feeding a jagged audio ribbon through a mesh that catches the stray spikes` |
| The same workload needs fewer machines | matched comparison | `identical trays of parts leaving a long row of machines and a shorter row side by side` |
| An export licence delays delivery | action and obstacle | `a wafer carrier halted at a closed customs inspection hatch` |
| An interview raises uncertainty about automated hiring | physical analogy | `an opaque sorting chute separating identical blank applicant folders into separate trays` |

### Match the episode cover

Carry the lead object or material into the opener and give each content card its own action.
Use a single compact silhouette and a visible interaction. Reserve the closing shot for a detail
of the result. Leave palette, lighting, type and branding to the renderer. A separate card panel
needs its own framing even when the cover and card share an object.

Prefer physical forms over mock interfaces, empty labels, stacked windows or decorative panels.
For an audio and video story, integrate the waveform into the filmstrip rather than scattering
separate panels. Inspect every corner for pseudo-lettering, including the edge above the copy.
Flag invented symbols and incorrect quantities even when the headline is correct.

Read each entry in `23-cover/<date>_07_scenes.json` against its admitted source. Preserve its
`change` excerpt and attribution. The opener can reprise the lead and the close can isolate a
detail of its outcome. Two content cards cannot share the same interaction. For a repeated topic,
choose a new relation or document the changed source and most recent match in `visual.followUpOf`.

### Review and repair

Check the actual cropped artwork, copy completeness and sequence against the saved plan and
`25-xhs/cards/card-NN.prompt.txt`. Flag ambiguous counts, accidental writing, clipped actions,
repeated shots or unsupported details by card index. Correct the source subject first. Existing
artifacts are reused on resume, so verify changes in a fresh work directory before replacing a
prior run. Never claim a provider render passed from a prompt check alone.

## Mode: inline

Author `22-article/illustrations/plan.json` for the reviewed daily article (task 0426 — opt-in via
`kk news generate --inline-illustrations`, default off):

```json
{
  "version": 1,
  "figures": [
    { "anchor": "<a whole paragraph, verbatim>", "sourceId": "<admitted plan item id>",
      "concept": "English, text-free scene", "caption": "≤30 Chinese chars", "altText": "≤40 Chinese chars" }
  ]
}
```

1. **One or two figures, no more.** A figure earns its place only when it explains something the
   paragraph does not say in words — a mechanism, a comparison, a flow. Two is the ceiling.
2. **Anchor = a whole prose paragraph, copied verbatim.** Never a heading, a quotation, a list item,
   a line inside a fenced code block, an existing image, or a sentence inside a longer paragraph:
   the stage refuses every one of those, and it refuses two figures on the same paragraph.
3. **Body order.** Figure 1's paragraph comes before figure 2's; the stage enforces it.
4. **`sourceId` must be an admitted plan item** — the same id the paragraph's story carries. A
   figure anchored to an unadmitted claim is refused before any spend.
5. **Caption and alt text are editorial**, in Chinese: the caption is what the reader sees under the
   figure (≤30 chars), the alt text is what a screen reader announces (≤40 chars). Never restate the
   paragraph; say what the figure shows.
6. **Concept is the scene**, English, ≤240 characters, text-free — the same contract as `card` and
   `scene`, composed per the shared reference.

The stage — not you — decides whether any of this may render: it re-checks the drafts' content-safety
stamp and the WeChat article target before the first provider call, then renders or resumes one
`job: illustration` request per figure.

## Mode: card

For a standalone plan edit only `subject`. For the master plan keep the existing `items[].card` nesting. Standalone fragment:

```json
{ "cards": [ { "role": "cover", "subject": "…" }, { "role": "content", "subject": "…" } ] }
```

`copy`, `points`, `layout`, `role`, `sourcePoint`, `itemId`, `title` and `body` are copied through
unchanged. A card whose `copy`/`points` are missing is the caller's defect, not yours to repair: leave
its `subject` empty and say so, so `daily-xhs-render` refuses the plan with its own named error rather
than rendering an unsourced scene.

## Rejections

Return the scene again instead of spending a render when the draft carries lettering, a logo, a flag,
a recognizable person, a style instruction, a scene copied from another card, an unnamed product, or
more than 240 characters. The shared reference's **Refusals** section is the binding list.

## References

- `../news-editorial/references/daily-visual-composition.md`: patterns, protected regions, worked
  examples, refusals.
- `../news-editorial/SKILL.md`: ownership of `cards.title/body`, `items[].card.copy/points` and the
  plan shape.
- `../daily-news-cover/SKILL.md`: the episode cover scene (0424), which the cover card reuses.
- `plugins/kk/scripts/daily-stages.ts`: `dailyEditorialRender` (card plan + fallback derivation) and
  `dailyXhsRender` (per-card render, cached-artifact reuse, manifest).
