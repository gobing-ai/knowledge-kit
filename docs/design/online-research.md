# Online Research for Spur Board

G51 · implemented · ADR-077 · 2026-12-31

## 1. What the operator sees

Start with a question and return to a report. A project library makes it possible to ask
“Which storage engines support resumable imports?” again next month and check what changed.
A Desk tab would hide independent research under authoring. A chat transcript would leave
report identity and source review dependent on individual agents.

```text
Online Research                                      [New research]
Search questions…             All statuses ▾
History                       | Which storage engines support resumable imports?
Today   11:08  Running        | 12 Nov · 09:20   Complete · Live    [Run again]
12 Nov  09:20  Complete    ◀  | Report   Sources (6)
08 Nov  14:10  Failed         | Generated from one search. Check sources before use.
                              | Findings …
```

New research opens one labelled question field, a live-search cost and data disclosure
(the question goes to configured search and model providers), Submit and Cancel. Keep the
draft on rejection. Disable Submit while awaiting acknowledgement. Focus the accepted item
and announce state changes. Empty history offers the same action. Disabled actions leave
history readable with a reason. On narrow screens show list then detail with Back preserving
query, selection and scroll. Keep selection stable as newer items arrive.

Show the actual stage when available, elapsed time and last update. Report shows read-only
Markdown, Sources shows ordered title, host, link and excerpt. Resolve citation IDs only
when the output identifies a matching document. Label unmatched references and missing
evidence explicitly. Never equate retrieved sources with support for a claim. A user can
check the primary source and rerun a narrower question. No automatic audit, multi-query
agent loop, uploads, approval state, report editor or publish action in this release.
The distinction follows plugins/kk/skills/storm-research/SKILL.md:44–62.

## 2. Module and API

Build apps/board/src/research/index.tsx with shared Board CSS via scripts/build-board.ts:43.
Register kk-research as Online Research in bootstrap.modules alongside Collect and Media Desk
(.spur/config.yaml:22–43), pointing at dist/board/research and the shared api.js. Use the
project prefix supplied by the host and the existing module client convention. Delegate
/api/research inside apps/cli/src/board/reader.ts after its origin guard (lines 877–890).
Keep the workflow-specific projection in board/research.ts. No Spur core or plugin changes.

All routes below are relative to {projectPrefix}/api/modules/kk-research/api/research.

| Request | Response |
| --- | --- |
| GET /requests?q=&status=&cursor= | 25 summaries and next cursor, question substring case-insensitive, newest first by timestamp then ID |
| GET /requests/{id} | Summary plus stage, safe error, report text or availability reason, projected sources and evidence warnings |
| POST /requests | JSON question and requestId only. Return 202 with summary, 200 for an existing identical request, 409 for key reuse with different text |

Summary fields are id, question, createdAt (UTC), origin (Board or legacy), mode
(live, fixture or unknown), status and optional runId. Limit JSON to 8 KiB and a trimmed
single-line question to 1–500 characters. Reject control characters, unknown keys and
noncanonical UUIDs. Require same-origin JSON writes and board.actions.enabled. Reject
before I/O with 400, 403, 413 or 415. Return 404 for unknown IDs. Never return raw stderr,
absolute paths, tokens or full workflow variables. No client selection of plugins or fixture mode.

## 3. Submission, identity and recovery

1. Generate a UUID for one submit intent in the browser. Retain the key across transport
   retries. Run again and Retry prefill a new editable draft and use a fresh key on submit.
2. Under the configured works_dir/kk-storm-research, exclusively create board-{uuid}/.
   Write request.json atomically with question, timestamp and launch state. Only the creator
   may dispatch. A concurrent caller seeing a reservation before metadata is readable gets
   a retryable conflict. Never overwrite an existing directory, including a legacy collision.
3. Write question.md with the question as its H1 outside output/. Use the existing
   createSpurWorkflowLauncher (apps/cli/src/desk/runs.ts:78) with kk-storm-research,
   input_file pointing to question.md, work_dir to output/, topic empty and maxResults 8.
   This keeps question text out of shell interpolation. Verify path quoting with spaces
   and reject unsupported configured paths before launch. File mode adds a local document
   (plugins/kk/scripts/kk-workflow-stages.ts:429–446). Exclude it from web evidence counts,
   render its citation as “Your question” and suppress local URIs. Keep the frozen STORM
   output layout intact. No writes to legacy directories.
4. Persist the returned nonempty run ID atomically. Spur owns queued, running and terminal
   state. Reuse Board run reads with the exact ID and workflow. Refresh active selections
   using shared polling and backoff, stop on terminal state or unmount. Never launch on GET.
   A confirmed refusal shows Failed and Retry. Timeout, lost acknowledgement, missing ID or
   unavailable Spur shows Unknown with Refresh and a duplicate-cost warning. Never replay
   automatically. A crash between submission and acknowledgement can leave an unlinked run.
5. Only mark a Board attempt Complete after Spur success and a readable nonempty report.
   Missing output after success is Incomplete. Preserve failed attempts and safe diagnostics.
   Allow inspecting surviving artifacts with their actual status. Fixture labels persist.

## 4. History and trust boundaries

Scan immediate children only. Board envelopes use request.json and output/. Legacy topics
use topic.json and content.md directly, with report mtime labelled as an estimate and
unknown mode when necessary. Show the latest surviving snapshot per legacy topic. Earlier
overwrites cannot be recovered. No arbitrary --dir imports. Use opaque legacy IDs derived
from directory names and resolve by lookup in the enumerated set. Ignore unrelated files.
Bound parallel metadata reads, filter before pagination and load report and docs.json only
on selection. Defer an index until measured list latency warrants maintaining one.

Read only allowlisted regular files below the resolved root. Reject symlink components,
traversal, oversized and malformed artifacts independently. Cap metadata at 16 KiB, report
at 2 MiB and docs at 8 MiB. Return an explicit per-item limitation on overflow. Parse using
existing content contracts where applicable. Render inert text or safe Markdown with HTML
and remote images disabled. Only absolute HTTP(S) links without credentials may open, with
noopener and noreferrer. Never fetch sources server-side on review. Search results are
untrusted. Retention follows works cleanup, so deletion of a workspace removes its history.
The tradeoff for avoiding a second database is linear discovery and no archival guarantee.

## 5. Implementation and integrated acceptance

| Order | Slice | Proof |
| --- | --- | --- |
| 1 | History and detail projections, GET routes | R1–R3 legacy, corrupt, escaping and well-formed fixtures |
| 2 | Guarded launch, reservation and status join | R4–R6 concurrent replay, rejection, failure and restart |
| 3 | Native UI, registration, packaging and end-to-end proof | R7–R8 plus the full R1–R6 journey on the integrated tree |

The gateway test lives in apps/board/tests/installed-board.test.ts:2656. Run
`bun test apps/board/tests/installed-board.test.ts` after building. Use its isolated installed
project, temporary works root, real Spur server, project gateway prefix and Chromium. Bind
fixture ingestion AND a deterministic content-gen test double in the isolated installation
only. Fixture ingestion alone still calls an agent (storm-research/SKILL.md:159–162).
Block external egress and use no credentials. Exercise the shipped workflow and real reader.

Seed one legacy report and one broken sibling. Submit a question containing quotes and
Unicode, replay its key concurrently, reload mid-run, open Sources, then rerun and compare
both reports. Force a failure and retry. Assert distinct run IDs, unchanged first bytes,
one launch per key, no remote image requests, correct fixture labels and working sibling
modules. Exercise keyboard-only navigation and a narrow viewport. Retain a sanitized
request/status trace, report digests and screenshots in the owning task's Testing evidence.
Run the repository gate before delivery. Disable registration to roll back without deleting data.
