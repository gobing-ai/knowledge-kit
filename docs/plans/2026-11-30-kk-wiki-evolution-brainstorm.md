---
kind: plan
tags: [brainstorm, wiki, okf, research]
needs_design: true
run_id: 4f87f2c9-71b6-4bd4-a608-d6d7898b62b5
created_at: 2026-11-30
status: proposed
---

# kk wiki evolution: evidence first, then a usable workspace

## Overview

Recommendation: retain the Markdown vault and deterministic package, repair integrity gaps, add
an OKF interoperability boundary and provenance, then deliver a recoverable digestion flow and
a Board reader/inbox. The important product outcome is a source becoming traceable, maintained
knowledge that Robin can find and inspect. A graph visualization alone does not establish that.
This is a planning deliverable; no product implementation or deployment is authorized by its completion.

## Evidence and research method

Reviewed the operator's [article](https://medium.com/@paul-hackenberger/delete-everything-keep-the-graph-llm-wiki-and-okf-531e2f10848b)
and followed its primary references on 2026-11-30. The article is useful orientation, but it also
promotes its author's Mycelium Mind project; its claims are hypotheses to check, not a specification.
The control graph and knowledge graph serve different purposes: preserve Spur orchestration and
the vault's content graph. Reject interpreting the title as permission to discard source evidence.

Primary sources checked:

| Source | Observation | Decision for KK (engineering judgment) |
| --- | --- | --- |
| [Karpathy's LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) | Persistent pages accumulate knowledge through ingestion, querying and maintenance; raw material, index and operation log have separate roles. | Keep the three-layer arrangement; add source-to-page traceability and an operation history. Do not automatically save every answer as a fact. |
| [OKF specification](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/62432a095456147ee71e70ac6e4dc0d2dea3ac30/okf/SPEC.md) | Version 0.2: extensible YAML/Markdown; open concept types; structured sources and keyed claim footnotes; generated/verified metadata; lifecycle and freshness; standard Markdown edges. Optional metadata and dangling links must be tolerated. Reserved index/log documents have different conventions. Attested Computation describes deterministic checking; OKF itself executes nothing. | Add explicit import/export and metadata preservation, with a compatibility report. Legacy KK pages remain valid. Never infer human verification from successful parsing, or execute embedded computations. |
| [Mycelium Mind repository](https://github.com/pkcpkc/mycelium-mind) | Describes staged source summarization, entity compilation, configurable collections and reviewable versioned outputs. The README also illustrates wikilinks and older timestamp conventions. | Borrow staged proposals and review; do not treat another implementation's OKF label as a conformance test. No wholesale framework replacement. |
| [Obsidian backlinks](https://obsidian.md/help/plugins/backlinks) and [internal links](https://obsidian.md/help/link-notes) | Navigation includes outgoing links and the reverse references back to a page. | Reader needs usable page navigation and backlinks before a full graph canvas. |
| [Microsoft DRIFT](https://raw.githubusercontent.com/microsoft/graphrag/main/docs/query/drift_search.md) | Combines local and global graph search, including community context and iterative exploration. | Treat as an optional retrieval experiment after establishing a reproducible KK baseline. |
| [HippoRAG 2 paper](https://arxiv.org/abs/2502.14802) | Uses passage integration, LLM-assisted retrieval and Personalized PageRank for associative retrieval; reported results are benchmark-specific. | Graph expansion can help multi-hop questions; it does not justify replacing simple retrieval without a KK evaluation. |
| [LightRAG](https://github.com/HKUDS/LightRAG) | Documents incremental updates and source-aware deletion with reconstruction of affected graph material. | Record which page revisions depend on each snapshot; flag affected pages after source updates instead of reprocessing the entire vault. |
| [Graphiti](https://github.com/getzep/graphiti) | Tracks changing facts with temporal validity, provenance, incremental updates and hybrid retrieval. | Preserve superseded evidence and distinguish content time, source time, verification time and processing time. Full bitemporal fact storage is beyond this increment. |
| [GraphRAG-Bench, revised February 2026](https://arxiv.org/abs/2506.05690) | Evaluates task-dependent graph retrieval benefits, including cases where conventional RAG performs better. | There is no evidenced universal best technique for KK. Gate complexity on factual, multi-hop, temporal and unanswerable queries, latency and cost. |

The inspected OKF revision was resolved through GitHub's commits API for `okf/SPEC.md`:
`62432a095456147ee71e70ac6e4dc0d2dea3ac30`, commit date 2026-08-21. This is a dated research snapshot,
not a new pinned product dependency. No exhaustive claim about all 2026 research is made.

## Existing implementation audit

Good foundations: `packages/kk-wiki` owns model-free mechanics, the CLI exposes twelve verbs,
raw snapshot IDs incorporate origin and content, pages support a manual-edit marker, and publish
projects a Quartz-compatible tree. ADR-047/048 define the intended separation. Keep it.

| Priority | Finding and local evidence | Consequence / planned repair |
| --- | --- | --- |
| P0 | `packages/kk-wiki/src/page.ts:77` parses only flat values; `:128` ignores parser errors if schema validation succeeds; `:147` renders only known fields. | Nested provenance may be silently dropped. Use the existing Bun YAML facility, validate the shape, retain unknown metadata semantically, and block malformed writes. |
| P0 | `packages/kk-wiki/src/merge.ts:51` rewrites inbound bodies directly, including manually guarded pages; `apps/cli/src/wiki/maintenance.ts:56` persists multi-page changes sequentially. | Existing guard promises are not universal. Guard every affected page; recover or refuse partial multi-file operations. |
| P0 | `packages/kk-wiki/src/synthesize.ts:53` creates empty sources; `apps/cli/src/wiki/write-verbs.ts:77` accepts authored text without source metadata; `packages/kk-wiki/src/gc.ts:30` keeps only IDs/absolute paths referenced by loaded pages. | Synthesized evidence can be untraceable and pending raw inputs are GC candidates. Explicit provenance, pending-input retention and fail-closed GC on invalid indexes are prerequisites. |
| P1 | `packages/kk-wiki/src/raw.ts:64` rewrites the same ID with a fresh ingestion time. | Claimed write-once/idempotent snapshot semantics do not hold across timestamps. Preserve first snapshot bytes; log repeat attempts separately. |
| P1 | `packages/kk-wiki/src/compile.ts:38` emits bare index/MAP Markdown; `packages/kk-wiki/src/graph.ts:142` requires page frontmatter for every Markdown file. | Compile produces files lint then reports as malformed. Classify reserved navigation/log files separately. |
| P1 | `packages/kk-wiki/src/graph.ts:87` extracts wikilinks only and resolves title slugs; `packages/kk-wiki/src/page.ts:168` strips non-ASCII characters. | Standard Markdown edges, path targets, anchors, redirects and Chinese identities need explicit coverage. Add resolution without breaking existing ASCII paths. |
| P1 | `packages/kk-wiki/src/query.ts:18` tokenizes ASCII only and uses substring weights; `plugins/kk/skills/wiki-authoring/SKILL.md:17` provides a prose handoff, not a durable digest job. | Chinese queries return no terms; digestion cannot report which input produced which revisions or safely resume. Add bounded multilingual retrieval and a real staged operation. |
| P2 | `.spur/config.yaml:21` registers Collect/Daily Voice/ITC modules; there is no wiki module or wiki workflow under `plugins/kk/workflows`. | Build a thin reader/inbox on existing Board and workflow adapters, rather than another application. |

The reusable diagnostic `.spur/run/4f87f2c9-71b6-4bd4-a608-d6d7898b62b5-wiki-audit.ts` demonstrated
nine observations and saved JSON: metadata loss, invisible Markdown edges, empty Chinese slug,
guarded inbound rewrite, Chinese search failure, snapshot rewrite, pending snapshots eligible for GC,
vault-relative source references not retaining their snapshots, and compiled-index lint conflict.
These assertions confirm defects in today's behavior; they are not passing acceptance tests for fixes.
Fixture data is synthetic and stays under `.spur/run/`; no real vault was modified.
The existing focused suite ran 98 passing tests, zero failures; exit 1 came from the repository's
per-file coverage gate on the partial selection. Full lint/test/build remains owed at implementation.

## Evaluate Robin's proposals

| Proposal | Judgment | Smallest useful scope |
| --- | --- | --- |
| Input ledger/log | Yes; highest product priority after integrity fixes. | Durable input identity, content hash, immutable snapshot reference, attempts, status, source revision, affected page revisions, errors and retry. Distinguish received from successfully digested. Human-readable `log.md` is a projection of events, not a second source of truth. |
| Wiki page UI | Yes; prioritize reading and verification. | Search, rendered page, headings, wikilinks/Markdown links, backlinks, source evidence, freshness/trust, history and empty/error states. Keep Obsidian and Quartz usable; no WYSIWYG editor required. |
| Input page triggering digestion | Yes, after the digest contract works through the CLI. | One inbox for URL or pasted text and explicit vault selection, showing accepted input/job ID immediately. Show progress, failed steps, proposal diff, affected pages, review/apply and retry. Reuse existing conversion for files; defer drag/drop and new OCR/audio engines. |
| OKF adoption | Yes, incrementally. | Make interoperability explicit; compatibility round-trip fixtures are the proof. Do not label a wikilink vault as fully compliant because its field names look similar. |
| Large interactive graph | Lower priority. | Start with a bounded neighborhood and backlinks. A graph canvas is a later backlog feature if navigation evidence warrants it. |
| Replace the storage layer with a graph database | No present justification. | Keep canonical Markdown; any retrieval index must be disposable and rebuildable. Evaluate graph/vector backends later, against measured needs. |

## Approaches

1. **Repair and document CLI only.** Lowest delivery cost and fixes safety gaps, but leaves Robin's
   everyday source intake and wiki reading fragmented. Suitable as a first milestone, insufficient
   as the whole requested improvement.
2. **Evolve the existing vault into a traceable workspace — recommended.** Integrity, OKF adapter,
   ledger, recoverable digestion, reader/inbox, measured retrieval. Reuses the existing package,
   native Board, authoring skill and Spur state machine. Main cost is defining recovery and review
   contracts across files and jobs; order the tasks so UI consumes proven backend behavior.
3. **Adopt a complete graph-memory stack.** Graphiti/LightRAG/Mycelium provide useful design
   references, but replacement adds runtime/storage/operation costs and does not itself repair
   KK's write guards or provenance. No benchmark or current scale evidence supports this now.

## Design Summary

Preserve ADR-048's deterministic wiki library and existing commands. Introduce an additive internal
document model that reads legacy frontmatter as well as structured metadata, preserves extensions,
and distinguishes pages from reserved navigation/log documents. OKF import/export is an explicit
adapter with path/link and source mappings, never an implicit destructive migration. Unknown concept
types and dangling references remain consumable, while local policy can emit actionable warnings.

Canonical knowledge remains `raw/` plus `content/`. Keep durable input/attempt events next to the
vault, separate from ephemeral workflow scratch; a minimal locked JSONL journal is sufficient unless
inspection of existing concurrency primitives shows a stronger existing house pattern. Derive input
status and `content/log.md` from this journal. Do not put durable provenance in disposable works
directories or introduce a kk-store dependency into the wiki library. Records distinguish source
identity, snapshot identity, attempt ID and page revision; repeated input is visible without duplicate
page append. Interrupted jobs recover without silently reapplying committed text.

The digestion workflow is `capture → normalize/snapshot → context → agent proposal → validate →
review/apply → compile/lint → complete`. Spur owns transitions, the skill supplies prose, KK owns
validation and writes. Model output is data, never a shell command or a grant of permission.
Stage proposals and record preimage hashes; apply under a per-vault lock with a durable recovery
manifest and atomic per-file replacements. Concurrent human changes cause a conflict, not overwrite.
Unverified, stale, superseded and conflicting claims remain distinguishable. Only accepted content
revisions enter the graph; deterministic lint cannot certify semantic truth or human review.

The Board module reads through a constrained wiki adapter. Reader and inbox share explicit vault
selection and use existing gateway-aware API helpers. Safe Markdown rendering, root-contained paths,
URL/protocol validation, request limits and action gating belong at the API boundary. The initial
inbox supports URL/text only; a browser must never supply an arbitrary server filesystem path or argv.
Launch and retry use the same CLI/workflow contracts. The read-only static-site projection remains
separate from the internal operations UI; no deployment or treasury mutation occurs in this plan.

Retrieval first repairs Unicode identity/tokenization and adds bounded link/backlink context, source
citation locators and progressive disclosure. A fixed bilingual evaluation set covers direct lookup,
multi-hop, newer-source correction, conflicting evidence and abstention. Record retrieval evidence,
latency, bytes/tokens and model costs where available. Embeddings, PageRank and community summaries
are experiments until they improve that baseline; never claim universal state of the art.

## Phasing and acceptance evidence

1. Integrity: legacy fixtures survive; metadata does not disappear; guards and raw retention hold;
   compile followed by lint works. Repeatable temporary-vault CLI evidence.
2. Interoperability and ledger: external/legacy round-trips, source footnotes, durable input attempts,
   retries and human-readable history. Compatibility report plus replay artifact.
3. Digestion: proposal validation, stale-preimage conflict, injected failure/recovery, no duplicate
   application, references and guarded content preserved. Temporary-vault workflow transcript and diff.
4. Reader/inbox: browser checks for navigation, evidence, keyboard access, submission, completion,
   failure/retry and no double-submit. Screenshots plus machine-readable job IDs and resulting paths.
5. Retrieval quality: fixed bilingual questions, deterministic baseline and bounded graph-context
   comparison, with cost/latency evidence and known failure cases retained.

Follow-up backlog: graph canvas/large-scale retrieval experiments; richer file/OCR/audio intake;
attested-computation execution. Preserve computation metadata now, execute nothing from imported pages.
These are follow-ups, not promises hidden inside the first implementation batch.

## Self-review and auto decision

The recommendation includes all explicit asks, distinguishes shipped behavior from proposed design,
names observed defects and deferred work, and keeps source material as evidence. No feature migration,
dependency installation, production action, source deletion or publish is part of planning.
`needs_design: true` because document schemas, recovery, CLI and Board boundaries change.
Spec review: PASS (no unresolved placeholders, contradictory ownership or undocumented deferrals).
The operator's `--auto` authorizes taking the recommended planning route.

## Repository validation during planning

Runtime code was unchanged. `bun run lint` passed (Biome and workspace typechecks), and
`bun run build` passed. `bun run test` completed with 6,422 passes and four failures across 380
files (exit 1): the store lock-holder readiness assertion, installed/check-out stage fixture timeout,
content-publish workflow timeout, and fan-out publisher timeout assertion. No assertions, coverage
thresholds or test selection were changed to hide them. Logs are retained under
`.spur/run/4f87f2c9-71b6-4bd4-a608-d6d7898b62b5-{lint,build,tests}.log`.
These baseline failures remain separate from the wiki audit and from structural planning gates.
The repository pre-check passed all 60 rules and post-check passed all three rules. `git diff --check`
was clean; only planning corpus/documentation changes are intended.
