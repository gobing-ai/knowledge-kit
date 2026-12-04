---
kind: design
tags: [contract, I2, cli, web]
related: [I2, I3, I4, I5]
status: accepted
version: 1.0.0
created_at: 2026-11-30
updated_at: 2026-12-01
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# Wiki workspace: provenance, interoperability and recoverable digestion

## 1. Context and decision

I1's twelve CLI verbs are implemented. I2 is planned, not shipped. The dated audit and alternatives
are in [the research record](../plans/2026-11-30-kk-wiki-evolution-brainstorm.md); it reproduced
metadata loss, guarded inbound rewrites, snapshot rewrites, missing Markdown edges, empty Chinese
identities, compile/lint disagreement and unsafe evidence-retention candidates. ADR-063 extends the
model-free vault boundary without moving model calls into the library or introducing a graph server.

Choose a vault-local journal and explicit OKF adapters over either a separate kk-store catalog
(duplicates source ownership and couples the portable vault to a global database) or a full graph
framework (adds runtimes and migration before measuring a need). The journal provides recovery and
history; Markdown remains canonical knowledge and is usable without the Board.

## 2. Ownership and durable layout

| Owner | Responsibility |
| --- | --- |
| `packages/kk-wiki` | Parse/validate/render documents, resolve graph, provenance mappings, journal reducer, guarded write planning, recovery and GC retention; no store/provider/browser/executor imports |
| `apps/cli/src/wiki` and command registration | Resolve vault, validate CLI input, call deterministic package, return typed outcomes and nonzero actionable failures |
| `plugins/kk/skills/wiki-authoring` | Read bounded context and author source-backed structured proposals; never directly edit canonical pages |
| New `kk-wiki-digest` Spur workflow | Capture, normalize, obtain proposal, validate, wait for review, apply, compile/lint and resume; orchestration only |
| Existing Board adapters and new wiki module | Constrain vault access, render safe content, show inputs/proposals/status; invoke the same CLI/workflow launch contracts |

Vault layout extends existing `kk.config.json`, `raw/` and `content/` with `.kk/wiki/` holding
`events.jsonl`, a per-vault write lock and durable `operations/<operationId>/` recovery manifests.
Workflows may keep disposable scratch in their configured works directory, but the journal,
preimages, accepted proposals and recovery material necessary to explain/recover an unfinished
write stay with the vault. A completed operation keeps its `manifest.json` (status, targets and the
planned/expected hashes) and drops its preimage payloads — they exist only so recovery can replay an
interrupted write, and retaining them would leave a copy of every written page in the vault after
every run (pruned by `applyManagedWrites`/`recoverOperation`). `.kk/` is vault-local runtime state:
a vault repository ignores it the way it ignores `raw/`. `.spur/` remains harness evidence, never
product state. `content/log.md` is a rebuildable human-readable event projection, excludes private
transient prompts and is not a second mutable ledger. No full source bodies or credentials are
copied into events.

Capture persists an immutable vault-local `.kk/wiki/inputs/<inputId>/<captureId>` payload before
returning `received`, including pasted text or a URL descriptor. Capture response `snapshotId` is
absent until normalization produces the actual immutable raw snapshot. Journal events reference
the durable payload; ephemeral works files can never be the only copy of a received input.

## 3. Document compatibility

Use installed Bun YAML parsing, as already used in `packages/kk-store/src/profile.ts:176`; add no
dependency. Preserve extension values semantically through every modifying verb. Read legacy flat
metadata and `sources: string[]` without a forced migration. Reject malformed YAML with path/line
diagnostics before any write; parse errors cannot be ignored just because required fields pass.

Separate document kind (`page`, `index`, `map`, `log`, `reference`) from existing KK page classes.
Existing `concept|entity|source|index` and ASCII paths keep their meanings. Valid OKF input need not
carry KK's legacy `updated_at`; the adapter does not invent a meaningful content date. An OKF adapter preserves
an unknown external `type` instead of forcing it through the closed legacy enum or rewriting it to
a guessed class. All page writers, merge, link, lint, query/context, publish, GC and authoring
callers consume the same normalized document/source representation.

OKF's [inspected specification](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/62432a095456147ee71e70ac6e4dc0d2dea3ac30/okf/SPEC.md)
is the interoperability reference, not a runtime dependency. Explicit `import-okf`/`export-okf`
adapters map structured sources, stable footnote keys, generation/verification and lifecycle
metadata, reserved documents and Markdown links. Compatibility reports name preserved, translated
and unsupported data. Unknown fields/types and dangling references are retained; local diagnostics
do not make an otherwise readable bundle inaccessible. Preserve computation descriptors inertly.
Never grant verification or run code because imported metadata claims a trusted actor.

For identity, preserve existing ASCII slugs and resolve Unicode titles to nonempty stable paths,
detecting collisions before mutation. Resolve links by canonical vault-relative path, then aliases
and legacy title/slug. Support relative and bundle-root Markdown paths, anchors and redirects;
detect redirect cycles. Legacy `[[wikilinks]]` create no edge and are reported per line as
`legacy-format` until `kk wiki migrate-okf` rewrites them. External URLs are not internal edges. Code fences and
inline code do not create links. Build directed outgoing edges and backlinks from one resolver.

## 4. Inputs, provenance and lifecycle

Minimal durable records (signatures, not separate databases):

```ts
interface WikiEvent {
    version: 1;
    eventId: string;
    at: string;
    inputId: string;
    snapshotId?: string;
    attemptId?: string;
    operationId?: string;
    kind: string;
    data: Record<string, unknown>;
}
interface PageRevisionRef { path: string; sha256: string; }
interface SourceRef { id: string; resource: string; snapshotId?: string; locator?: string; }
```

`inputId` identifies the canonical origin (URL normalization must not discard meaningful query
parameters); `snapshotId` identifies origin + normalized bytes; `attemptId` identifies processing
under a specific proposal/generator version. Same snapshot does not mean a changed generator may
never be rerun: explicit reprocessing records a new attempt and review. The application key binds
accepted proposal digest and preimages, so retry does not append its material again.

Input status is reduced from events: `received`, `normalizing`, `queued`, `proposing`,
`awaiting-review`, `applying`, `completed`, `failed`, `rejected`, `conflicted`. Receipt means durable
capture, not completed digestion. Changed source content creates a new snapshot and identifies
dependent page revisions for review. Preserve old evidence, explicit supersession and unresolved
contradictions; semantic conflict judgments remain agent/reviewer work, not deterministic lint.

Record source locators on claims and source references on page revisions. Keep source modification,
capture, meaningful page modification, verification and attempt timestamps distinct. Unverified,
expired, deprecated and changed-since-verification states are advisory signals visible to readers
and context consumers. No parser or lint success is a human verification event. Private source
contents remain subject to the existing explicit publish projection; no automatic publishing.

Bind effective verification to the revision hash; retain older verification events as history and
show needs-reverification after a material change. Compile, no-op reruns and log projection do not
refresh factual age or meaningful generation time.

## 5. Write safety and recovery

Acquire an exclusive vault lock for journal append and canonical apply; identify owner and operation,
refuse competing writers, and require a liveness check before stale-lock recovery. Read paths must
recognize an incomplete apply manifest and refuse a falsely consistent completed view. Journal
append uses a complete single record plus durability sync before reporting accepted input; reducer
tolerates only an incomplete trailing record and reports all other corruption.

Before any canonical mutation, validate the whole proposal and record operation ID, target paths,
expected preimage hashes, planned result hashes and durable recovery material. Recheck preimages
under the lock. Resolve and root-check real paths, including symlinks. Write temporary files beside
targets, flush and atomically replace each file; multi-file replacement is not claimed atomic.
Persist progress and finalize the journal only after every planned result is present. On restart,
resume from the manifest when bytes match preimage/result; foreign changes stop as a conflict and
retain recoverable material. Never silently roll back a later human edit. Delete recovery material
only under explicit retention policy after successful finalization.

`user_edited` applies to every affected page, including inbound-link rewrites. Protected existing
body bytes remain intact; append a bounded AI update, leave a redirect resolving the original link,
or refuse the operation when that cannot preserve semantics. Snapshot recapture preserves original
bytes and first capture time. GC resolves ID/path/structured source forms and retains pending,
proposed, referenced and recovery-owned snapshots; an invalid/incomplete index blocks deletion.
Dry run remains default; explicit apply is still required.

Existing `ingest`, `summarize`, `synthesize`, `merge`, `link --fix` and `compile` write paths adopt
the same lock, operation manifest and journal seam; old routes cannot bypass recovery or history.
Preserve their existing output envelopes and positional arguments, adding fields only additively.

## 6. Planned CLI and workflow surfaces

All additions below are planned. Existing twelve verbs retain their positional/flag contracts.

| Planned command | Contract |
| --- | --- |
| `kk wiki capture <source|-> --type <url|text> --json` | Durable inbox capture, returns input/snapshot/attempt identifiers and status; no model call |
| `kk wiki inputs [--json]` / `kk wiki input <id> --json` | Project journal history, attempts, errors, source revisions and affected pages |
| `kk wiki import-okf <bundle> --json` | Validate/stage explicit import and report compatibility; canonical mutation uses reviewed apply |
| `kk wiki export-okf --target <dir> --json` | Non-destructive external projection, standard links and reserved-document conventions |
| `kk wiki proposal validate <file> --json` | Reject malformed paths, missing provenance and stale preimages; returns reviewable diff |
| `kk wiki proposal apply <id> --json` / `recover <operationId> --json` | Apply an explicitly accepted proposal or reconcile an interrupted write under the same recovery contract |

CLI verbs perform bounded steps. The workflow launch is `spur workflow run kk-wiki-digest.yaml`
with validated `vault`/`inputId` parameters; launch/retry follow existing Board action-plane
patterns (`apps/cli/src/board/action-plane.ts`, `actions.ts`). The state machine obtains authored
proposals from `wiki-authoring`, never a provider import in `kk-wiki`. It pauses for explicit
proposal review; this feature does not add mutation tools to MCP (ADR-062).

## 7. Planned Board reader and inbox

Register one native `kk-wiki` module and build it with existing `scripts/build-board.ts` machinery.
Use `apps/board/src/shared/api.ts` gateway-aware fetch and the existing CLI Board adapter, without
another web server or frontend runtime. Reader endpoints expose vault metadata, paginated pages,
bounded search/context, one page, backlinks, source locators and input/proposal history. Action
endpoints accept URL/text capture and explicit review/retry requests, returning identifiers promptly
while the workflow runs outside the request. Responses use bounded typed DTOs and action availability.

The browser selects a server-configured vault identifier; it cannot submit arbitrary root paths,
local file paths, executable names or argv. Constrain all reads to the configured root after symlink
resolution. URL capture accepts HTTP(S) under an explicit network policy: reject private/loopback/
link-local targets, revalidate DNS and every redirect, cap redirects/size/time, and expose a clear
error rather than following unrestricted URLs. Reuse existing validated network-policy helpers
where applicable. Same-origin request/action controls remain enforced server-side.

Render Markdown as inert content through an existing safe renderer if suitable; otherwise escape
HTML and disallow executable URL schemes. Source text, SVG/HTML attachments and imported frontmatter
cannot become scripts. Show title, outline, page text, links/backlinks, provenance, freshness,
revision history, conflicts and unverified state. Inbox shows accepted ID, progress, proposal diff,
accept/reject, failed stage/retry and resulting page links. Include keyboard focus, loading, empty,
missing-page and unavailable-action states. Read-only Quartz export and Obsidian remain supported;
no WYSIWYG editor or graph canvas belongs in this increment.

**Shipped surface (I2 0477/0478).** `createBoardHandler` (`apps/cli/src/board/reader.ts`) mounts the
wiki reader and inbox under the module API (`/api/modules/kk-wiki/api/wiki/...`) after the Board
origin guard. The vault list is the project's resolved `kk.config.json` vault (id `default`), or empty
when no content directory exists; inbox writes require `board.actions.enabled` like every other Board
action.

| Method | Route (module-relative) | Answer |
| --- | --- | --- |
| GET | `/api/wiki/vaults` | configured vault ids/names |
| GET | `/api/wiki/vaults/:id/pages?q=` | page summaries (bounded search) |
| GET | `/api/wiki/vaults/:id/page?path=` | inert HTML, outline, links, backlinks, sources, trust, revision hash |
| GET | `/api/wiki/vaults/:id/inputs` | reduced input/attempt/proposal history |
| GET | `/api/wiki/vaults/:id/proposals/:proposalId` | stored proposal re-validated read-only: diffs, errors, planned content |
| POST | `/api/wiki/vaults/:id/inbox/capture` | `{type, source}` → 202 `{inputId, captureId, attemptId, status}` |
| POST | `/api/wiki/vaults/:id/inputs/:inputId/retry` | 202 new attempt on the same `inputId` |
| POST | `/api/wiki/vaults/:id/proposals/:proposalId/review` | `{decision}` → applied / already-applied / rejected / 409 conflicted |

Capture records the durable input only; it does not launch `kk-wiki-digest`, whose
`validate_proposal` node needs an authored `proposal_file` that no automated I2 stage produces.

## 8. Retrieval, validation and rollout

Repair Unicode tokenization and identity first; combine bounded lexical seeds with linked neighbors,
deduplicate revisions and cap context bytes/pages. Prefer explicit metadata and cite source locators.
A fixed bilingual evaluation corpus covers factual lookup, two-hop context, corrected sources,
conflicts, stale verification and questions with no answer. Compare baseline vs bounded expansion
using evidence recall/citation correctness, latency and context size; record model cost only when
observable. Publish results with failing examples, no unsupported absolute SOTA claim.

Each task begins with failing behavior cases and uses temporary-vault CLI/workflow E2E fixtures;
UI tasks add browser checks and screenshots. Recovery checks inject failure after each replacement
and concurrent preimage modification. OKF checks assert semantic round-trip, tolerant reads and no
embedded execution. Final implementation owes `bun run lint`, `bun run test`, `bun run build` and
the rule gate. Planning records no runtime verify PASS. No production vault, scheduler, installed
package, treasury deployment or external publish changes during this idea pipeline.

Delivery sequence: metadata/navigation → guarded recovery → evidence retention → bilingual graph →
OKF adapter → ledger → reviewed digest → reader → inbox → retrieval evaluation. I3/I4/I5 remain
separate backlog features for advanced graph retrieval/canvas, multimodal intake and computation.
