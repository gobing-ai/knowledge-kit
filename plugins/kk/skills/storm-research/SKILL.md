---
name: storm-research
description: >-
  Research a question or Markdown brief into an evidence-grounded STORM report with
  auditable sources. Use for "research X", "compare the evidence for X and Y", or
  "produce a research report". Review coverage, contradictions, and citation support.
  Not for simple fact lookups, article drafting, quality judging, or publishing.
version: 0.2.0
requires: [cli:kk, local-fs]
---

# storm-research — STORM daily research (topic sentence XOR markdown file → content.md)

## Purpose

Turn one research topic (a sentence) or one markdown source file into a **grounded STORM
`Content` report** plus a `content.md` sidecar by composing the `web-search` ingestion plugin,
the `content-gen` generator, and the `render-md` helper. The machine is the 0059 workflow
(`prepare → ingest → generate → render → done|failed`); this skill owns the **craft** — framing
the query, deciding when to re-run ingest, and verifying the report against the evidence.

Research is **not** authoring. `topic` owns `init → outline → draft` from an approved
outline; this skill owns evidence gathering. **Do not merge this into `topic`.**

## When to use / not to use

Use when:

- A user asks to research a topic: "research X", "produce a research report on X", "run today's
  STORM research", "what does the evidence say about X".
- A user supplies a markdown source (brief, notes, outline) that should ground the report —
  pass it with `--in <file>`.

Do **not** use for:

- Authoring an article from a topic with no research need — that is `topic`.
- Quality gating / judging generated content — that is `content-judge`.
- Publishing, platform adaptation, or illustration — out of C4 scope.
- Anything requiring a raw `kk executor run` chain when the workflow already composes it.
- A simple factual lookup — answer with a checked source; a four-stage report is unnecessary.

## Research method

Read [research-method.md](references/research-method.md) before planning and again when
reviewing the report. It supplies the evidence and stopping rules; the workflow remains
`prepare → ingest → generate → render`, with **one search query per run**, corpus-only
generation, and no automatic query expansion or judge gate.

1. Define the question, intended decision, time window/as-of date, and relevant version or
   jurisdiction. Use available context; clarify only ambiguity that changes the answer.
2. For a broad comparison, identify 2–4 distinct evidence needs (mechanisms, measurements,
   alternatives, failure modes/counterevidence). These are review tracks, not extra workflow
   states. Keep a narrow question as one track. Use the user's budget; otherwise start with
   `maxResults=8` and allow at most one gap-driven follow-up pass before reporting gaps.
3. Prefer primary material and inspect source bodies. User notes define intent but are not
   automatically authoritative evidence. Never treat snippets, model summaries, fixture data,
   or multiple copies of one announcement as independent confirmation.
4. After generation, audit material claims against `docs.json` and available cached references.
   A valid citation ID proves identity only. Preserve units, dates, conditions, disagreement,
   and uncertainty; distinguish observations from inference. Missing text is not negative evidence.
5. If a decisive gap remains, follow the reference's bounded follow-up procedure. Do not
   silently add external claims to `content.md` or fabricate Doc IDs. If the budget or tools
   are exhausted, deliver verified findings and explicitly name what remains unresolved.

Use [sixteen-rules.md](references/sixteen-rules.md) when designing a consequential comparison
or auditing a disputed conclusion. Look up the rules relevant to the question and evidence gap.

For maintenance only, read [review.md](references/review.md) for the comparison, primary
research sources, retained limitations, and evaluation cases. Do not load it for routine runs.

## Invocation contract

Same arguments as `/workflow-run` (the thin command delegates here for craft):

```
[workflow-name] <topic | --in <file>> [--dir <path>] [--fixture] [--force]
```

| Token | Meaning | Default |
| --- | --- | --- |
| `workflow-name` | this skill owns the `kk-storm-research` profile; other profiles route through `/workflow-run` | `kk-storm-research` |
| `<topic>` | a **specific research question** (better-report a — prefer a question over a noun phrase) | required unless `--in` |
| `--in <file>` | markdown file mode (XOR with `<topic>`) | — |
| `--fixture` | force `fixture: "true"` (offline stub ingest) | config default (`false` for real runs) |
| `--dir <path>` | explicit workspace override | `$works_dir/kk-storm-research/<topic-id>` |
| `--force` | explicitly refresh the user workflow override from the resolved source; does not refresh source caches | off |

**XOR rule:** exactly one of `<topic>` / `--in <file>` must be set. Both set or both empty →
fail loud, no writes. `--in` and a bare topic token are mutually exclusive.

The operator invocation is `/workflow-run kk-storm-research "<question>"` or
`/workflow-run kk-storm-research --in <file>`. Use the installed skill/command name exposed
by the host (prefixes vary); do not assume a `Skill()` API or a named research/browser agent.
The run procedure lives in [workflow-run](../../commands/workflow-run.md): resolve config,
workflow YAML and workspace, bind vars, then run through Spur. On hosts without slash
commands, read that procedure and use the available CLIs; check live help before execution.

## How to run

1. **Frame the query** (better-report a): prefer a specific question over a noun phrase.
   "What are the known failure modes of vector databases at 1B rows?" beats "vector databases".
   A question constrains the search and the report; a noun phrase invites scope creep.
2. **Choose input**: topic sentence, or a markdown file via `--in` (XOR). File mode derives the
   query from the first ATX H1 (`/^#\s+(.+)$/m`), else the basename without extension.
3. **`work_dir` is the resolved topic directory** `$works_dir/kk-storm-research/<topic-id>`, computed by the
   invoker (the command or the operator) via the 0056 `topicId()` algorithm — never by the
   workflow. `prepare` only `mkdir` + materializes files into `${vars.work_dir}`.
4. **Pick fixture vs live** (see below). Default is live (`fixture: "false"`); pass
   `fixture: "true"` for offline ingestion checks. Generation still requires an agent;
   use the workflow's dry-run facility when no stage actions should execute.
5. **Run** the workflow and collect the outputs: `content.md` (report sidecar), `content.json`
   (machine contract), `docs.json` (evidence). Read the report against the evidence before
   presenting it (better-report d). A workflow terminal `done` only proves the steps completed;
   it does not certify factual accuracy, adequate coverage, or fresh evidence.

## topicId algorithm (0056, frozen)

`topicId(raw: string)` — computed by the **invoker**, never by the workflow YAML:

1. `normalized` = trim, collapse whitespace, lowercase.
2. `slug` = replace `[^a-z0-9]+` with `-`, squeeze dashes, trim dashes, slice to **48 chars**,
   trim dashes again. If empty → `topic`.
3. `hash` = `sha256(normalized).digest('hex').slice(0, 8)`.
4. Return `slug + '-' + hash`.

- Sentence mode: `raw` = the topic string. File mode: `raw` = first ATX H1 else basename
  without extension.
- Same `raw` → same id → same workspace. **Last write wins**; do not fail on an existing
  works dir (re-running a topic is legal — no `--force` needed).
- If `raw` derives empty (no H1 and an empty basename, e.g. a file named `.md`) → fail loud.

## Works layout (0056, frozen; ADR-013 adds `references/`)

Per-topic workspace at `$works_dir/kk-storm-research/<topic-id>/`:

| File | Written by | Contents |
| --- | --- | --- |
| `topic.json` | prepare | ingest `--in` (`topic`, `maxResults`, `fixture`) |
| `input.md` | prepare (file mode only) | verbatim copy of the operator file |
| `local-doc.json` | prepare (file mode only) | one `Doc` object (id = `sha256('file://'+absPath).hex.slice(0,16)`, rank `-1`, position `0`); generate prepends it to `docs.json` |
| `docs.json` | ingest | `web-search` output `Doc[]` |
| `content.json` | generate | STORM `Content` (machine contract) |
| `content.md` | render | markdown sidecar report |
| `references/<doc-id>.md` | ingest (live path only, when scrape succeeds) | cached normalized source content; existing cache reused; scrape failure keeps search text in `docs.json` and warns, so this file may be absent (ADR-013) |

Contrast: `topic`'s authoring workspace is `./<kebab-case(topic)>` with `brief.md` /
`2-outline/` / `3-draft-draft-article.md` and explicitly excludes research. C4 works live under `$works_dir`,
at the resolved `works_dir` (compiled default `<cwd>/.works`, ADR-042).

## Live vs fixture

| Mode | `fixture` | Behavior | Requires |
| --- | --- | --- | --- |
| Live | `"false"` (default) | `web-search` calls the Firecrawl search API (`POST https://api.firecrawl.dev/v2/search`, `scrapeOptions.formats: ["markdown"]`), maps `data.web[]` to `Doc[]` | `FIRECRAWL_API_KEY` env var; unset → the ingest exits 1 ("FIRECRAWL_API_KEY is unset") |
| Fixture | `"true"` | `web-search` emits canned `Doc[]` (stable `sha256(sourceUri)` ids); no network, no key | none — offline/dry-run/CI |

- `FIRECRAWL_API_KEY` is **env-only** — never a config key, never a workflow var, never in the
  report.
- Real daily research defaults to live. **`fixture: true` is not research** (better-report b) —
  the canned docs are for machine checks, not for evidence a reader should trust.
- Fixture only replaces ingestion; `content-gen` still invokes agents. It is not an offline
  end-to-end model stub. A workflow dry run checks orchestration without executing research.

## Fail-loud table (0056 rows the agent must execute)

| Condition | Behavior | Recovery |
| --- | --- | --- |
| Both `<topic>` and `--in` set, or neither | exit 1, stderr states the XOR rule; no writes | pass exactly one of `topic` / `--in` |
| `--in` file unreadable (missing / I/O) | exit 1, stderr names the path | fix the path / permissions |
| Derived query / topic-id empty (no H1 and empty basename) | exit 1, stderr shows the derived value | add an H1 or give the file a real name |
| Resolved YAML is the user override while an installed copy differs | run proceeds with the override (no drift warning) | compare with the shipped YAML; `--force` explicitly replaces the override from the resolved source |
| Workflow YAML cannot be resolved from any install source | exit 1, stderr lists the roots searched (user override, `KK_WORKFLOWS_SOURCE`, bun/npm global installs, kk package root, `plugins/kk/workflows`) | reinstall the package / set `KK_WORKFLOWS_SOURCE` |
| Existing config unreadable, unparseable, or invalid types | exit 1, stderr names the key + expected vs actual type | repair the named path/key; preserve other settings |
| Missing config at `KK_CONFIG` | **not a failure** — create-on-first-run with compiled defaults; an existing file is never overwritten | — |
| `markitdown` missing from `PATH` (live mode) | ingest exit 1, stderr `web-search failed: markitdown is not on PATH`; probed before any network call, so no `docs.json` write | install markitdown / put it on `PATH`, re-run ingest |

Every failure names the exact path and the exact next command. Never silently skip, never
auto-replace, never hash topic-id in the YAML.

## Better-report practices (R1)

1. **(a) Prefer a specific question over a noun phrase.** A question ("How does X behave under
   Y?") pins the search and the report's thesis; a noun ("X") leaves scope open.
2. **(b) Do not treat `fixture: true` as research.** Fixture output is canned — fine for
   pipeline checks, never a source of claims to present to a reader.
3. **(c) Re-run ingest only when the query or sources must change.** If the question is
   unchanged and the sources are the same, **reuse `docs.json`** — do not re-fetch. Only a new
   query, new sources, or stale evidence justifies a fresh ingest. Ingest reuses URL-keyed
   cached bodies without revalidation: a new `scraped_at` is not proof of fresh page content.
   Use a fresh `--dir` for time-sensitive rechecks, preserving previous evidence.
4. **(d) Read `content.md` citations against `docs.json` ids.** Every citation in the report
   must resolve to a Doc id present in `docs.json`; verify the claim against that Doc's body
   before trusting it. A citation to a missing id is a defect — fix the report, not the id list.
5. **Cap `maxResults` before widening.** Start at the default (`8`); only widen when the first
   pass demonstrably misses coverage. More results is not better grounding — it is more noise.
6. **Prefer primary sources in the markdown input file.** When a source file is supplied via
   `--in`, favor the primary material in it (first-party specs, owned notes, authoritative
   extracts) as the spine of the report; web results fill gaps, not the reverse.
7. **Digest, don't index.** References are evidence, not the deliverable: the report synthesizes
   findings across the supplied documents, compares them, and states conclusions — it never
   lists sources one per line. The render drops the `## Outline` replay (ADR-013 D7); the
   references tail plus `references/<doc-id>.md` files are the audit trail behind each cite id.

## Deliver and verify

- Lead with a short answer, key findings with nearby citations, and an Unresolved section
  when evidence is missing or contradictory. Match the user's language and requested depth.
- Print the resolved `work_dir`, `content.md`, and `content.json`; state live/fixture mode,
  evidence scope/as-of date, fallback or cache limitations, and unverified claims.
- Read both final artifacts. If correcting the report, edit `content.json` as the source of
  truth and re-render `content.md` using the shipped render stage; preserve schema, IDs,
  and references. Never repair only the sidecar. Resolve stage commands via live help.
- Do not present an empty-corpus Notice or fixture report as a researched conclusion. On a
  failed run report the failed state and recovery; existing sidecars may belong to an older run.
- Do not run concurrent writers in the same topic directory. Reusing a directory across file
  and sentence modes can retain `local-doc.json`; choose a fresh `--dir` rather than silently
  importing unrelated material. A full workflow rerun also re-ingests; it is not cache-only resume.

## Invariants

- The invoker computes `topicId` and passes `work_dir` resolved; the workflow never hashes.
- XOR input always — exactly one of `topic` / `input_file`.
- Never promise a judge gate or query expansion in this skill (C4 scope: neither exists).
- No new `kk` first-layer noun (ADR-011) — this skill runs through the workflow, not through a
  `kk` CLI verb.
- `FIRECRAWL_API_KEY` stays env-only.
- Works layout file names are frozen (0056) — do not rename or add sidecars in this skill.
  ADR-013 exception: the ingest live path writes `references/<doc-id>.md` per cached source.
