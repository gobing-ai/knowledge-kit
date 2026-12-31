import { lookup } from 'node:dns/promises';
import { basename } from 'node:path';
import type {
    BoardDiagnostic,
    RunCapture,
    RunConfig,
    RunResults,
    StoreChannelsQuery,
    WorkflowName,
} from '@gobing-ai/kk-board/contracts';
import { ITEM_DECISION_IDS } from '@gobing-ai/kk-store';
import type { BoardModuleApiHandler } from '@gobing-ai/spur/board';
import { createNodeFileSystem, type FileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { deskRunnersFromAgent, spurAgentRunner } from '../desk/agent';
import { createWorkflowPublishLauncher } from '../desk/publish';
import { createSpurWorkflowLauncher, type WorkflowLauncher } from '../desk/runs';
import { resolveKkConfigPath } from '../invoke';
import { resolveVaultConfig } from '../wiki/config';
import { resolveWorksDir } from '../works-dir';
import { type ActionPlane, actionsEnabledFromConfig, defaultActionPlane } from './action-plane';
import { SLUG_PATTERN } from './actions';
import { articleArtifact, listArticleRuns, projectArticleRun } from './article';
import { captureRecordPath, markerPath, readCaptureRecord, readOwnerMarker } from './capture';
import {
    type ArtifactObservation,
    isTerminalStatus,
    MAX_PREVIEW_BYTES,
    observeRelative,
    projectCollectResults,
    type RunDetailSummary,
    safeRealPath,
} from './collect';
import {
    type CollectStoreItemsQuery,
    type CollectStoreSelectionsQuery,
    storeChannels,
    storeItems,
    storeOverview,
    storeRun,
    storeSelections,
} from './collect-store';
import { dagProducerState, projectDailyResults, sanitizeFunnelArtifact } from './daily-voice';
import { dayArtifact, isDayKey, isEditableArtifact, listDays, MAX_DAY_RANGE, projectDay } from './day';
import { createDeskBoardHandler, type DeskBoardHandler } from './desk';
import {
    type ArtifactSpec,
    allowlistedKeys,
    artifactById,
    artifactsFor,
    expandPattern,
    type MarkerState,
    type ProducerState,
    resolveAvailability,
    WORKFLOW_NAMES,
    workflowFamily,
} from './manifest';
import { projectNewsResults } from './news';
import { createResearchHandler, mapSpurRunStatus, RESEARCH_WORKFLOW_NAME } from './research';
import { createWikiBoardReader, type WikiBoardVaultConfig } from './wiki';
import { createWikiBoardActions } from './wiki-actions';
import { createWikiBoardComputations } from './wiki-computations';

export { MAX_PREVIEW_BYTES };

/** Minimal fetch signature, injectable for tests. */
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

/**
 * Parse one `Range: bytes=…` header against a known size.
 *
 * @returns `null` when there is no range, `'unsatisfiable'` for 416, else the inclusive slice.
 */
export function parseByteRange(
    header: string | null,
    size: number,
): { start: number; end: number } | 'unsatisfiable' | null {
    if (header === null || header === '') return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (match === null) return 'unsatisfiable';
    const [, rawStart, rawEnd] = match;
    if (rawStart === '' && rawEnd === '') return 'unsatisfiable';
    if (rawStart === '') {
        const suffix = Number(rawEnd);
        if (suffix <= 0) return 'unsatisfiable';
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(rawStart);
    const end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
    if (start >= size || end < start) return 'unsatisfiable';
    return { start, end };
}

/** One JSON HTTP answer. */
interface BoardResponse {
    status: number;
    body: unknown;
}

/** A run's identity is proven only by the Board's own `/api/project` and `/api/runs/<id>` answers. */
type Authorization =
    | { ok: true; record: RunCapture; detail: RunDetailSummary; diagnostics: BoardDiagnostic[] }
    | { ok: false; response: BoardResponse };

/** The capture-free half of {@link Authorization}: project ownership plus the run's own Board detail. */
type RunAuthorization =
    | { ok: true; detail: RunDetailSummary; diagnostics: BoardDiagnostic[] }
    | { ok: false; response: BoardResponse };

function stringField(value: unknown, key: string): string | null {
    if (typeof value !== 'object' || value === null) return null;
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' && field !== '' ? field : null;
}

/** Read a detail/action field defensively from the versioned Board payload. */
function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

/**
 * The producer state a state-machine progress payload records for one `actionKey`, resolved
 * across EVERY visit: `success` when any recorded attempt passed, `pending` while a retry is
 * running and none has passed, else `failure` (a same-run retry never hides its own success).
 */
export function producerStateFrom(progress: unknown, actionKey: string | undefined, node: string): ProducerState {
    if (actionKey === undefined) return 'unknown';
    const root = asRecord(progress);
    const states = root === null ? undefined : root.states;
    if (!Array.isArray(states)) return 'unknown';
    let matched = false;
    let running = false;
    for (const state of states) {
        const actions = asRecord(state)?.actions;
        if (!Array.isArray(actions)) continue;
        for (const action of actions) {
            const record = asRecord(action);
            if (record === null) continue;
            const key = stringField(record, 'actionKey') ?? stringField(record, 'id');
            if (key !== actionKey) continue;
            matched = true;
            const status = (stringField(record, 'status') ?? '').toLowerCase();
            if (status === 'passed') return 'success';
            if (status === 'pending' || status === 'running') running = true;
        }
    }
    void node;
    if (!matched) return 'unknown';
    return running ? 'pending' : 'failure';
}

/** The MIME type for an allowlisted artifact: a declared mime wins, the kind is the fallback. */
export function mimeFor(kind: ArtifactSpec['kind'], declared?: string): string {
    if (declared !== undefined && declared !== '') return declared;
    switch (kind) {
        case 'json':
            return 'application/json';
        case 'image':
            return 'image/png';
        case 'audio':
            return 'audio/mpeg';
        case 'text':
            return 'text/plain';
    }
}

/** What the routing body needs: no socket, no port — the mount decides those. */
export interface BoardRoutingOptions {
    /** Pin the Board origin; omitted, each request's own origin is the Board. */
    boardOrigin?: string;
    projectPath?: string;
    /**
     * The works root the Daily / IT Content consoles read; omitted, `<projectPath>/.works`. The Spur
     * entry passes the configured one (`KK_WORKS_DIR` > `works_dir`), the root every `kk` run and the
     * Desk shell use, so a Board served from another cwd still sees the runs.
     */
    worksDir?: string;
    fs?: FileSystem;
    fetchImpl?: FetchLike;
    actionPlane?: (deps: { projectPath: string; fs: FileSystem; boardOrigin: string }) => Promise<ActionPlane>;
    /** Wiki vaults the `kk-wiki` module may select; omitted, the project's resolved vault (or none). */
    wikiVaults?: readonly WikiBoardVaultConfig[];
    /** Optional override launcher for Online Research tests (defaults to `createSpurWorkflowLauncher`). */
    researchLauncher?: WorkflowLauncher;
    /** Optional override for Online Research `actionsEnabled` in tests. */
    researchActionsEnabled?: boolean;
}

/** Who the reader calls the Board as: its own origin plus the request's own Spur credential. */
interface BoardCaller {
    origin: string;
    credentials: Record<string, string>;
}

/** Spur refuses uncredentialed `/api/*` calls, so the reader's callbacks reuse the caller's credential. */
function callerCredentials(request: Request): Record<string, string> {
    const credentials: Record<string, string> = {};
    for (const name of ['authorization', 'cookie']) {
        const value = request.headers.get(name);
        if (value !== null) credentials[name] = value;
    }
    return credentials;
}

/** Build the module-relative Web Fetch handler mounted by Spur. */
export function createBoardHandler(options: BoardRoutingOptions = {}): {
    fetch: (request: Request) => Promise<Response>;
} {
    const fs = options.fs ?? createNodeFileSystem();
    const doFetch: FetchLike = options.fetchImpl ?? fetch;
    // Canonical, because Spur's `/api/project` path is compared canonically: a symlinked root would
    // otherwise be refused as a foreign project.
    const givenPath = options.projectPath ?? process.cwd();
    const projectPath = safeRealPath(fs, givenPath) ?? givenPath;
    async function boardGet(path: string, caller: BoardCaller): Promise<{ status: number; body: unknown } | null> {
        try {
            const response = await doFetch(`${caller.origin}${path}`, {
                headers: { ...caller.credentials, accept: 'application/json' },
                redirect: 'manual',
            });
            if (!response.ok) return { status: response.status, body: null };
            return { status: response.status, body: await response.json() };
        } catch {
            return null;
        }
    }

    async function authorize(workflow: WorkflowName, runId: string, caller: BoardCaller): Promise<Authorization> {
        const record = await readCaptureRecord(fs, projectPath, runId);
        if (record === null) {
            // §9: a record that exists but does not parse is malformed stored evidence (422),
            // never "no captured run" (404).
            const present = await fs.exists(captureRecordPath(projectPath, runId));
            return {
                ok: false,
                response: present
                    ? {
                          status: 422,
                          body: { code: 'board.capture.invalid', message: `Captured run '${runId}' is malformed.` },
                      }
                    : {
                          status: 404,
                          body: { code: 'board.capture.missing', message: `No captured run '${runId}'.` },
                      },
            };
        }
        if (record.workflow !== workflow) {
            return {
                ok: false,
                response: {
                    status: 404,
                    body: { code: 'board.capture.missing', message: `No captured run '${runId}'.` },
                },
            };
        }
        const authorized = await authorizeRun(workflow, runId, caller);
        if (!authorized.ok) return authorized;
        return { ok: true, record, detail: authorized.detail, diagnostics: authorized.diagnostics };
    }

    /**
     * The project + Spur run-detail half of {@link authorize}, WITHOUT a capture record: the Collect
     * store views serve runs that predate capture (design §3). Every refusal code is the shipped one.
     */
    async function authorizeRun(
        workflow: WorkflowName | typeof RESEARCH_WORKFLOW_NAME,
        runId: string,
        caller: BoardCaller,
    ): Promise<RunAuthorization> {
        const project = await boardGet('/api/project', caller);
        if (project === null) {
            return {
                ok: false,
                response: {
                    status: 503,
                    body: { code: 'board.authority.unavailable', message: 'Board project API unavailable.' },
                },
            };
        }
        const boardPath = stringField(project.body, 'path');
        const canonicalBoardPath = boardPath === null ? null : safeRealPath(fs, boardPath);
        if (canonicalBoardPath === null || canonicalBoardPath !== projectPath) {
            return {
                ok: false,
                response: {
                    status: 403,
                    body: {
                        code: 'board.project.mismatch',
                        message: 'The Board project does not own this run record.',
                    },
                },
            };
        }
        const detail = await boardGet(`/api/runs/${encodeURIComponent(runId)}`, caller);
        if (detail === null) {
            return {
                ok: false,
                response: {
                    status: 503,
                    body: { code: 'board.authority.unavailable', message: 'Board run API unavailable.' },
                },
            };
        }
        const run = asRecord(asRecord(detail.body)?.run);
        const detailId = run === null ? null : stringField(run, 'id');
        const detailWorkflow = run === null ? null : stringField(run, 'workflowName');
        if (run === null || detailId !== runId || detailWorkflow !== workflow) {
            return {
                ok: false,
                response: { status: 404, body: { code: 'board.run.unknown', message: `Board has no run '${runId}'.` } },
            };
        }
        return {
            ok: true,
            detail: {
                id: runId,
                workflowName: workflow,
                status: stringField(run, 'status') ?? 'unknown',
                startedAt: stringField(run, 'startedAt'),
                completedAt: stringField(run, 'completedAt'),
            },
            diagnostics: [],
        };
    }

    /** The workspace marker's relation to the selected run. */
    async function markerState(record: RunCapture): Promise<MarkerState> {
        const marker = await readOwnerMarker(fs, record.workspacePath);
        if (marker === null) {
            // §9: a marker that exists but does not parse is malformed evidence (`invalid`),
            // never simply `unverified`.
            return (await fs.exists(markerPath(record.workspacePath))) ? 'invalid' : 'absent';
        }
        return marker.runId === record.runId &&
            marker.projectPath === record.projectPath &&
            marker.workflow === record.workflow
            ? 'owned'
            : 'foreign';
    }

    /**
     * Read one artifact from its fixed manifest pattern (§9): canonical containment, a fresh
     * symlink re-resolution before the read, and a post-read stat that discards a file whose size
     * changed while it was being read. Ownership is re-verified by the callers before serialising.
     */
    async function observe(record: RunCapture, spec: ArtifactSpec): Promise<ArtifactObservation> {
        const relative = expandPattern(spec.pattern, record.stamp);
        return observeRelative(fs, record.workspacePath, relative, spec.kind);
    }

    /**
     * Producer evidence for every manifest artifact, read once per request.
     *
     * A state machine's producers come from the progress projection's recorded `actionKey`s. A DAG
     * (`kk-daily-ai-voice2`) has no state projection: its producers come from the run-detail action
     * rows keyed by node (§9 orphan-row fallback), and those rows are returned so the daily
     * projection can render node attempts and retry siblings.
     */
    async function producerEvidence(
        runId: string,
        specs: readonly ArtifactSpec[],
        caller: BoardCaller,
    ): Promise<{
        states: Map<string, ProducerState>;
        diagnostics: BoardDiagnostic[];
        actions: unknown[];
        progress: unknown;
    }> {
        const states = new Map<string, ProducerState>();
        const actions: unknown[] = [];
        let progress: unknown = null;
        const stateSpecs = specs.filter((spec) => spec.producerActionKey !== undefined);
        if (stateSpecs.length > 0) {
            const response = await boardGet(`/api/runs/${encodeURIComponent(runId)}/progress`, caller);
            if (response === null || response.status !== 200) {
                return {
                    states,
                    actions,
                    progress,
                    diagnostics: [
                        {
                            code: 'board.progress.unavailable',
                            message: 'Recorded producer evidence is unavailable; artifacts stay unverified.',
                        },
                    ],
                };
            }
            progress = response.body;
            for (const spec of stateSpecs) {
                states.set(
                    spec.producerActionKey ?? spec.producerNode,
                    producerStateFrom(response.body, spec.producerActionKey, spec.producerNode),
                );
            }
        }
        const nodeSpecs = specs.filter((spec) => spec.producerActionKey === undefined);
        if (nodeSpecs.length > 0) {
            const detail = await boardGet(`/api/runs/${encodeURIComponent(runId)}`, caller);
            const list = detail === null ? undefined : asRecord(detail.body)?.actions;
            if (Array.isArray(list)) actions.push(...list);
            for (const spec of nodeSpecs) states.set(spec.producerNode, dagProducerState(actions, spec.producerNode));
        }
        return { states, diagnostics: [], actions, progress };
    }

    /**
     * Producer evidence for one spec: recorded action keys come from the state projection; DAG
     * producers resolve across the spec's own fallback chain (task 0391 — the news workflow's
     * loud fallbacks write the SAME fixed file, so whichever node recorded success owns it).
     */
    function producerStateFor(
        evidence: { states: Map<string, ProducerState>; actions: unknown[] },
        spec: ArtifactSpec,
    ): ProducerState {
        if (spec.producerActionKey !== undefined) return evidence.states.get(spec.producerActionKey) ?? 'unknown';
        return dagProducerState(evidence.actions, spec.producerNode, spec.producerFallbackNodes);
    }

    async function resultsFor(workflow: WorkflowName, runId: string, caller: BoardCaller): Promise<BoardResponse> {
        const authorized = await authorize(workflow, runId, caller);
        if (!authorized.ok) return authorized.response;
        const { record, detail } = authorized;
        const baseSpecs = artifactsFor(workflow);
        const family = workflowFamily(workflow);
        // G861 (task 0500): the `kk-itc` projector is retired with the module, so an article run now
        // renders through the generic manifest projection — the same fixed-artifact discipline, no
        // plan-derived target list. The manifest itself stays: `kk-article-generate` is still a live
        // workflow and `collect.ts` resolves its artifact specs through the same family.
        const allSpecs = [...baseSpecs];
        const evidence = await producerEvidence(runId, allSpecs, caller);
        const observations = new Map<string, ArtifactObservation>();
        for (const spec of allSpecs) {
            observations.set(spec.id, await observe(record, spec));
        }
        // §9: ownership is re-verified AFTER the bounded reads, so a workspace that changed owner
        // mid-read discards the observations instead of serving the successor's bytes.
        const marker = await markerState(record);
        const projection = {
            record,
            detail,
            marker,
            diagnostics: [...authorized.diagnostics, ...evidence.diagnostics],
            producerOf: (spec: ArtifactSpec) => producerStateFor(evidence, spec),
            observationOf: (spec: ArtifactSpec) => observations.get(spec.id),
        };
        // The DAG projection also consumes the run-detail action rows (node attempts + retries).
        let results: RunResults;
        if (workflow === 'kk-news-generate') {
            // The current news DAG owns its projection (task 0391): the same fixed-artifact
            // discipline, plus generation progress and per-window publish evidence read from the
            // recorded workspace — always through the shared containment reader, never a path
            // derived from plan/receipt content beyond a validated receipt id.
            results = await projectNewsResults({
                ...projection,
                actions: evidence.actions,
                readWorkspaceFile: (relative, kind) => observeRelative(fs, record.workspacePath, relative, kind),
            });
        } else if (family === 'kk-daily-ai-voice2') {
            results = projectDailyResults({ ...projection, actions: evidence.actions });
        } else {
            results = projectCollectResults(projection);
        }
        return { status: 200, body: results };
    }

    async function configFor(workflow: WorkflowName, runId: string, caller: BoardCaller): Promise<BoardResponse> {
        const authorized = await authorize(workflow, runId, caller);
        if (!authorized.ok) return authorized.response;
        const { record, detail } = authorized;
        void detail;
        const diagnostics: BoardDiagnostic[] = [...authorized.diagnostics];
        const config: RunConfig = {
            schemaVersion: 1,
            workflow,
            runId,
            capturedAt: record.capturedAt,
            settings: record.settings,
            unavailableKeys: allowlistedKeys(workflow).filter((key) => !(key in record.settings)),
            ...(record.definitionDigest === undefined ? {} : { definitionDigest: record.definitionDigest }),
            diagnostics,
        };
        return { status: 200, body: config };
    }

    /**
     * The evidence envelope for one run (task 0391, read by the deliverables UI): authorization is
     * the Spur run identity + project ownership (a capture record is NOT required), so attempts
     * launched before capture binding still answer — with authorized Spur state only and an
     * explicit uncaptured diagnostic explaining that fixed artifacts are unknown, never invented.
     * Captured runs answer the full projection by reusing `resultsFor` verbatim.
     */
    async function evidenceFor(workflow: WorkflowName, runId: string, caller: BoardCaller): Promise<BoardResponse> {
        const authorizedRun = await authorizeRun(workflow, runId, caller);
        if (!authorizedRun.ok) return authorizedRun.response;
        const { detail } = authorizedRun;
        const run = {
            id: detail.id,
            status: detail.status,
            startedAt: detail.startedAt ?? null,
            completedAt: detail.completedAt ?? null,
        };
        const record = await readCaptureRecord(fs, projectPath, runId);
        if (record === null) {
            // §9: a record that exists but does not parse is malformed stored evidence (422),
            // never "no captured run" — mirror `authorize`'s distinction.
            const present = await fs.exists(captureRecordPath(projectPath, runId));
            if (present) {
                return {
                    status: 422,
                    body: { code: 'board.capture.invalid', message: `Captured run '${runId}' is malformed.` },
                };
            }
            return {
                status: 200,
                body: {
                    schemaVersion: 1,
                    workflow,
                    runId,
                    capture: null,
                    run,
                    results: null,
                    diagnostics: [
                        ...authorizedRun.diagnostics,
                        {
                            code: 'board.evidence.uncaptured',
                            message: `Run '${runId}' has no Board capture record; only Spur-authorized run state is available and fixed artifacts stay unknown.`,
                        },
                    ],
                },
            };
        }
        const results = await resultsFor(workflow, runId, caller);
        if (results.status !== 200) return results;
        return {
            status: 200,
            body: {
                schemaVersion: 1,
                workflow,
                runId,
                capture: {
                    capturedAt: record.capturedAt,
                    stamp: record.stamp,
                    settings: record.settings,
                    ...(record.definitionDigest === undefined ? {} : { definitionDigest: record.definitionDigest }),
                },
                run,
                results: results.body,
                diagnostics: [...authorizedRun.diagnostics],
            },
        };
    }

    async function artifactFor(
        workflow: WorkflowName,
        runId: string,
        artifactId: string,
        rangeHeader: string | null,
        caller: BoardCaller,
    ): Promise<BoardResponse> {
        const spec = artifactById(workflow, artifactId);
        if (spec === undefined) {
            return {
                status: 404,
                body: { code: 'board.artifact.unknown', message: `Unknown artifact '${artifactId}'.` },
            };
        }
        const authorized = await authorize(workflow, runId, caller);
        if (!authorized.ok) return authorized.response;
        const { record, detail } = authorized;
        const evidence = await producerEvidence(runId, artifactsFor(workflow), caller);
        const markerBefore = await markerState(record);
        const observed = await observe(record, spec);
        const availability = resolveAvailability(
            markerBefore,
            producerStateFor(evidence, spec),
            observed.state,
            isTerminalStatus(detail.status),
        );
        if (availability !== 'available') {
            if (availability === 'invalid') {
                return {
                    status: 422,
                    body: { code: 'board.artifact.invalid', message: `Artifact '${artifactId}' is malformed.` },
                };
            }
            return {
                status: 404,
                body: { code: 'board.artifact.unavailable', message: `Artifact '${artifactId}' is not available.` },
            };
        }
        const size = observed.bytes ?? 0;
        const range = parseByteRange(rangeHeader, size);
        if (range === 'unsatisfiable') {
            return {
                status: 416,
                body: { code: 'board.artifact.range', message: 'Requested range is not satisfiable.' },
            };
        }
        // §9 / 0252 P2: the bytes are read HERE, before the ownership re-check below, so a marker
        // swap during the fetch discards them. A ranged media request reads only its slice — the whole
        // file is never loaded for a preview. Text is already read inside `observe`.
        const content = await artifactContent(spec.kind, observed, range, size);
        // §9: re-verify ownership AFTER the bounded read, immediately before serialising. A marker
        // written mid-read discards the observation instead of serving the superseded run's bytes.
        if ((await markerState(record)) !== markerBefore) {
            return {
                status: 404,
                body: {
                    code: 'board.artifact.owner-changed',
                    message: `Artifact '${artifactId}' ownership changed during the read.`,
                },
            };
        }
        // G82/0320: the daily funnel JSON ids serve a sanitized projection (counts and bounded
        // rule/reason strings), never the scraped doc bodies the raw artifacts carry.
        const sanitized = sanitizeFunnelArtifact(workflow, artifactId, observed.text);
        if (sanitized !== null) {
            return {
                status: 200,
                body: { schemaVersion: 1, artifact: artifactId, projection: sanitized },
            };
        }
        return {
            status: range === null ? 200 : 206,
            body: {
                __binary: true,
                mime: mimeFor(spec.kind, spec.mime),
                text: content,
                bytes: size,
                range,
            },
        };
    }

    /**
     * The three Collect store views (G81): read-only projections of `.works/kk.db`. With the day
     * routes below they are the ONLY routes that take query parameters, and only the ones their
     * design declares.
     */
    async function storeOverviewFor(runIds: readonly string[]): Promise<BoardResponse> {
        return { status: 200, body: await storeOverview({ projectPath, fs }, runIds) };
    }

    async function storeRunFor(runId: string): Promise<BoardResponse> {
        return { status: 200, body: await storeRun({ projectPath, fs }, runId) };
    }

    async function storeItemsFor(runId: string, query: CollectStoreItemsQuery): Promise<BoardResponse> {
        const items = await storeItems({ projectPath, fs }, runId, query);
        // A source outside the store's own values is a bad request, never an empty page (§3).
        if (items === null) {
            return {
                status: 400,
                body: { code: 'board.query.invalid', message: "`source` is not one of this store's item sources." },
            };
        }
        return { status: 200, body: items };
    }

    async function storeSelectionsFor(query: CollectStoreSelectionsQuery): Promise<BoardResponse> {
        return { status: 200, body: await storeSelections({ projectPath, fs }, query) };
    }

    async function storeChannelsFor(query: StoreChannelsQuery): Promise<BoardResponse> {
        return { status: 200, body: await storeChannels({ projectPath, fs }, query) };
    }

    /**
     * The action plane's configured switch, read once.
     *
     * The digest carries it so the console can render recipes-only with a reason when launches are
     * off (G83 §6): reading it here keeps the UI's answer and the plane's own refusal derived from
     * the same `board.actions.enabled`.
     */
    const actionsEnabled = actionsEnabledFromConfig(fs);

    const worksDir = options.worksDir;

    /** The day digest (G83): one file-backed projection, no Board call. */
    async function dayFor(day: string): Promise<BoardResponse> {
        const digest = await projectDay({ projectPath, worksDir, fs, actionsEnabled: await actionsEnabled }, day);
        if ('notFound' in digest) {
            return {
                status: 404,
                body: {
                    code: 'board.day.not-found',
                    message: `No kk-news-generate day directory exists at '${digest.lookedUp}'.`,
                },
            };
        }
        return { status: 200, body: digest };
    }

    /**
     * One draft of a day, for the Generation tab's editor (G84/0445).
     *
     * Read-only: the write is `POST /api/actions/edit-artifact`, which launches `kk news edit`. The
     * document carries the sha and both argv recipes computed server-side, so the editor never
     * derives a digest or assembles a command.
     */
    async function dayArtifactFor(day: string, artifact: string): Promise<BoardResponse> {
        if (!isEditableArtifact(artifact)) {
            return {
                status: 400,
                body: {
                    code: 'board.day.artifact.unknown',
                    message: `An editable artifact is one of article|script, got '${artifact}'.`,
                },
            };
        }
        const document = await dayArtifact(
            { projectPath, worksDir, fs, actionsEnabled: await actionsEnabled },
            day,
            artifact,
        );
        if ('notFound' in document) {
            return {
                status: 404,
                body: {
                    code: 'board.day.not-found',
                    message: `No kk-news-generate day directory exists at '${document.lookedUp}'.`,
                },
            };
        }
        return { status: 200, body: document };
    }

    /**
     * The IT Content routes (G88/0563): one file-backed projection per content folder. Refusals name
     * the parameter and never echo the value.
     */
    async function articleFor(slug: string, artifact?: string): Promise<BoardResponse> {
        if (!SLUG_PATTERN.test(slug)) {
            return {
                status: 400,
                body: { code: 'board.article.slug.invalid', message: 'slug must be a lowercase slug.' },
            };
        }
        const ctx = { projectPath, worksDir, fs, actionsEnabled: await actionsEnabled };
        const answer =
            artifact === undefined ? await projectArticleRun(ctx, slug) : await articleArtifact(ctx, slug, artifact);
        if (answer === null) {
            return {
                status: 400,
                body: {
                    code: 'board.article.artifact.unknown',
                    message: 'artifact is not an allowlisted artifact id.',
                },
            };
        }
        if ('notFound' in answer) {
            return {
                status: 404,
                body: {
                    code: 'board.article.not-found',
                    message: `No kk-article-generate run exists at '${answer.lookedUp}'.`,
                },
            };
        }
        return { status: 200, body: answer };
    }

    /** The bounded day list (G83): History reads this, one projection per day. */
    async function daysFor(query: { from: string; until: string }): Promise<BoardResponse> {
        return {
            status: 200,
            body: await listDays(
                { projectPath, worksDir, fs, actionsEnabled: await actionsEnabled },
                query.from,
                query.until,
            ),
        };
    }

    /**
     * The guarded action plane (G83/0442). Off by default: the config switch decides, and every
     * refusal is audited before anything is launched.
     */
    const planes = new Map<string, Promise<ActionPlane>>();
    const planeFor = (origin: string): Promise<ActionPlane> => {
        const existing = planes.get(origin);
        if (existing !== undefined) return existing;
        const created =
            options.actionPlane === undefined
                ? defaultActionPlane({ projectPath, fs, boardOrigin: origin })
                : options.actionPlane({ projectPath, fs, boardOrigin: origin });
        planes.set(origin, created);
        return created;
    };

    /** POST `/api/actions/<kind>` — the reader's only write route. */
    async function actionFor(request: Request, selfOrigin: string): Promise<Response> {
        const kind = decodeURIComponent(/^\/api\/actions\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1] ?? '');
        let body: unknown = null;
        try {
            body = await request.json();
        } catch {
            body = null;
        }
        const handler = await planeFor(selfOrigin);
        const answer = await handler.handle({
            kind,
            origin: request.headers.get('origin'),
            host: request.headers.get('host'),
            actionHeader: request.headers.get('x-kk-action'),
            body,
        });
        return Response.json(answer.body, { status: answer.status });
    }

    // The `kk-wiki` module (I2 0477/0478): vaults are server-resolved, never browser paths, and inbox
    // writes stay behind the same `board.actions.enabled` switch as every other Board action.
    let wikiHandlers: Promise<{
        reader: ReturnType<typeof createWikiBoardReader>;
        actions: ReturnType<typeof createWikiBoardActions>;
        computations: ReturnType<typeof createWikiBoardComputations>;
    }> | null = null;
    const wikiFor = (selfOrigin: string) => {
        wikiHandlers ??= (async () => {
            const vaults = options.wikiVaults ?? (await projectWikiVaults(projectPath, fs));
            const allowActions = await actionsEnabledFromConfig(fs);
            return {
                reader: createWikiBoardReader({ vaults, fileSystem: fs }),
                computations: createWikiBoardComputations({
                    vaults,
                    allowActions,
                    boardOrigin: selfOrigin,
                    fileSystem: fs,
                }),
                actions: createWikiBoardActions({
                    vaults,
                    fileSystem: fs,
                    allowActions,
                    resolveDns: resolveHostAddresses,
                    onLaunchDigest: async (inputId, vaultId) => {
                        const vault = vaults.find((v) => v.id === vaultId);
                        if (!vault) return;
                        const res = await new NodeProcessExecutor().run({
                            command: 'kk',
                            args: ['stage', 'run', 'wiki-normalize', vault.root, inputId],
                            timeout: 900_000,
                        });
                        if (res.exitCode !== 0) {
                            throw new Error(res.stderr.trim() || `wiki-normalize exited ${res.exitCode}`);
                        }
                    },
                }),
            };
        })();
        return wikiHandlers;
    };

    // The `kk-desk` module (ADR-069): a parallel route family that shares this reader's Origin guard
    // and the `board.actions.enabled` switch. Legacy `kk-itc` (`board/itc.ts`) was retired here (G861);
    // separately gated cutover (G861).
    let deskHandler: Promise<DeskBoardHandler> | null = null;
    const deskFor = (selfOrigin: string) => {
        deskHandler ??= (async () => {
            const allowActions = await actionsEnabledFromConfig(fs);
            // The real seams (0511 R1): without them every `/api/desk/*` mutation answered
            // 503 `desk.runner.unavailable`, so the live Board could never produce, revise, judge or
            // publish. Tests still inject their own fakes through `DeskBoardOptions`.
            const runners = deskRunnersFromAgent(spurAgentRunner());
            return createDeskBoardHandler({
                projectPath,
                worksDir: resolveWorksDir(),
                configPath: resolveKkConfigPath(),
                boardOrigin: selfOrigin,
                allowActions,
                fs,
                resolveDns: resolveHostAddresses,
                runners: {
                    produce: runners.produce,
                    revise: runners.revise,
                    style: runners.style,
                    judge: runners.judge,
                    adapt: runners.adapt,
                },
                publishLauncher: createWorkflowPublishLauncher(),
                generationLauncher: createSpurWorkflowLauncher(),
            });
        })();
        return deskHandler;
    };

    const handle = async (request: Request): Promise<Response> => {
        const url = new URL(request.url);
        const selfOrigin = options.boardOrigin ?? url.origin;
        const caller: BoardCaller = { origin: selfOrigin, credentials: callerCredentials(request) };
        const origin = request.headers.get('origin');
        if (origin !== null && origin !== selfOrigin) {
            return jsonResponse({ code: 'board.origin.refused', message: 'Origin is not the Board origin.' }, 403);
        }
        if (url.pathname === '/api/research' || url.pathname.startsWith('/api/research/')) {
            const research = createResearchHandler({
                worksDir: options.worksDir ?? resolveWorksDir(),
                boardOrigin: selfOrigin,
                actionsEnabled: async () =>
                    options.researchActionsEnabled !== undefined
                        ? options.researchActionsEnabled
                        : await actionsEnabled,
                launcher: options.researchLauncher ?? createSpurWorkflowLauncher(),
                resolveBoardStatus: async (summary, hasNonemptyReport) => {
                    if (!summary.runId) return { status: 'unknown', stage: null, error: null };
                    const authorized = await authorizeRun(RESEARCH_WORKFLOW_NAME, summary.runId, caller);
                    if (!authorized.ok) return { status: 'unknown', stage: null, error: null };
                    const mapped = mapSpurRunStatus(authorized.detail.status, hasNonemptyReport);
                    return {
                        status: mapped,
                        stage: null,
                        error: mapped === 'failed' ? 'Research workflow failed.' : null,
                    };
                },
            });
            const answer = await research.handleRequest(request);
            if (answer !== null) return answer;
        }
        if (url.pathname === '/api/desk' || url.pathname.startsWith('/api/desk/')) {
            const desk = await deskFor(selfOrigin);
            const answer = await desk.handleRequest(request);
            if (answer !== null) return answer;
        }
        if (url.pathname.startsWith('/api/wiki/')) {
            const wiki = await wikiFor(selfOrigin);
            const answer =
                (await wiki.computations.handleRequest(request)) ??
                (await wiki.actions.handleRequest(request)) ??
                (await wiki.reader.handleRequest(request));
            if (answer !== null) return answer;
        }
        if (pathIsAction(request)) {
            if (request.method === 'OPTIONS')
                return new Response(null, { status: 204, headers: { allow: 'POST, OPTIONS' } });
            if (request.method === 'POST') return actionFor(request, selfOrigin);
            return jsonResponse(
                { code: 'board.method.refused', message: 'The action plane answers POST and OPTIONS only.' },
                405,
            );
        }
        if (request.method === 'OPTIONS')
            return new Response(null, { status: 204, headers: { allow: 'GET, HEAD, OPTIONS' } });
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return jsonResponse({ code: 'board.method.refused', message: 'Only GET/HEAD/OPTIONS.' }, 405);
        }
        const path = url.pathname;
        if (path === '/api/health') {
            return jsonResponse({ schemaVersion: 1, projectPath }, 200);
        }
        const articleMatch = /^\/api\/articles(?:\/([^/]+)(?:\/artifacts\/([^/]+))?)?$/.exec(path);
        if (articleMatch !== null) {
            const refused = parseQuery(url.searchParams);
            if (refused !== null) return jsonResponse(refused.body, refused.status);
            if (articleMatch[1] === undefined) {
                return jsonResponse(
                    await listArticleRuns({ projectPath, worksDir, fs, actionsEnabled: await actionsEnabled }),
                    200,
                );
            }
            const decode = (raw: string) => {
                try {
                    return decodeURIComponent(raw);
                } catch {
                    return '';
                }
            };
            const artifact = articleMatch[2] === undefined ? undefined : decode(articleMatch[2]);
            const response = await articleFor(decode(articleMatch[1]), artifact);
            return jsonResponse(response.body, response.status);
        }
        // The day digest routes (G83 task 0439) are matched before the no-query-parameter
        // gate: like the store views they declare their own parameters.
        const dayArtifactMatch = /^\/api\/days\/([^/]+)\/artifacts\/([^/]+)$/.exec(path);
        if (dayArtifactMatch !== null) {
            const day = decodeURIComponent(dayArtifactMatch[1] ?? '');
            const artifact = decodeURIComponent(dayArtifactMatch[2] ?? '');
            if (!isDayKey(day)) {
                return jsonResponse({ code: 'board.day.invalid', message: 'A day is a YYYYMMDD key.' }, 400);
            }
            const refused = parseQuery(url.searchParams);
            if (refused !== null) return jsonResponse(refused.body, refused.status);
            const response = await dayArtifactFor(day, artifact);
            return jsonResponse(response.body, response.status);
        }
        const dayMatch = /^\/api\/days\/([^/]+)$/.exec(path);
        if (path === '/api/days' || dayMatch !== null) {
            if (dayMatch !== null) {
                const day = decodeURIComponent(dayMatch[1] ?? '');
                if (!isDayKey(day)) {
                    return jsonResponse({ code: 'board.day.invalid', message: 'A day is a YYYYMMDD key.' }, 400);
                }
                const refused = parseQuery(url.searchParams);
                if (refused !== null) return jsonResponse(refused.body, refused.status);
                const response = await dayFor(day);
                return jsonResponse(response.body, response.status);
            }
            const query = parseDaysQuery(url.searchParams);
            if ('response' in query) return jsonResponse(query.response.body, query.response.status);
            const response = await daysFor(query.query);
            return jsonResponse(response.body, response.status);
        }
        const overviewMatch = /^\/api\/workflows\/([^/]+)\/store\/overview$/.exec(path);
        const selectionsMatch = /^\/api\/workflows\/([^/]+)\/store\/selections$/.exec(path);
        const channelsMatch = /^\/api\/workflows\/([^/]+)\/store\/channels$/.exec(path);
        const storeItemsMatch = /^\/api\/workflows\/([^/]+)\/store\/items$/.exec(path);
        const runStoreSelectionsMatch = /^\/api\/workflows\/([^/]+)\/runs\/([^/]+)\/store\/selections$/.exec(path);
        const runStoreMatch = /^\/api\/workflows\/([^/]+)\/runs\/([^/]+)\/store$/.exec(path);
        const runStoreItemsMatch = /^\/api\/workflows\/([^/]+)\/runs\/([^/]+)\/store\/items$/.exec(path);
        const storeMatch =
            overviewMatch ??
            selectionsMatch ??
            channelsMatch ??
            storeItemsMatch ??
            runStoreSelectionsMatch ??
            runStoreMatch ??
            runStoreItemsMatch;
        if (storeMatch !== null) {
            const storeRaw = storeMatch[1] ?? '';
            // Store views exist for kk-collect only: another workflow is an unknown route, not
            // a bad identity (§3).
            if (decodeURIComponent(storeRaw) !== STORE_WORKFLOW) {
                return jsonResponse({ code: 'board.route.unknown', message: 'Unknown reader route.' }, 404);
            }
            if (overviewMatch !== null) {
                const runs = parseRunsQuery(url.searchParams);
                if ('response' in runs) return jsonResponse(runs.response.body, runs.response.status);
                const response = await storeOverviewFor(runs.runIds);
                return jsonResponse(response.body, response.status);
            }
            if (selectionsMatch !== null) {
                const query = parseSelectionsQuery(url.searchParams);
                if ('response' in query) return jsonResponse(query.response.body, query.response.status);
                const response = await storeSelectionsFor(query.query);
                return jsonResponse(response.body, response.status);
            }
            if (channelsMatch !== null) {
                const query = parseChannelsQuery(url.searchParams);
                if ('response' in query) return jsonResponse(query.response.body, query.response.status);
                const response = await storeChannelsFor(query.query);
                return jsonResponse(response.body, response.status);
            }
            if (storeItemsMatch !== null) {
                const query = parseItemsQuery(url.searchParams);
                if ('response' in query) return jsonResponse(query.response.body, query.response.status);
                const response = await storeItemsFor('', query.query);
                return jsonResponse(response.body, response.status);
            }
            if (runStoreSelectionsMatch !== null) {
                const identified = identify(storeRaw, runStoreSelectionsMatch[2] ?? '');
                if ('response' in identified) return jsonResponse(identified.response.body, identified.response.status);
                const query = parseSelectionsQuery(url.searchParams);
                if ('response' in query) return jsonResponse(query.response.body, query.response.status);
                const authorized = await authorizeRun(identified.workflow, identified.runId, caller);
                if (!authorized.ok) return jsonResponse(authorized.response.body, authorized.response.status);
                const response = await storeSelectionsFor({ ...query.query, runId: identified.runId });
                return jsonResponse(response.body, response.status);
            }
            if (runStoreMatch !== null) {
                // §3 declares "Query: none" here: this route refuses every parameter, exactly
                // like the shipped ones (review 0307 P3).
                const refused = parseQuery(url.searchParams);
                if (refused !== null) return jsonResponse(refused.body, refused.status);
            }
            const identified = identify(storeRaw, storeMatch[2] ?? '');
            if ('response' in identified) return jsonResponse(identified.response.body, identified.response.status);
            const query = runStoreItemsMatch === null ? null : parseItemsQuery(url.searchParams);
            if (query !== null && 'response' in query) return jsonResponse(query.response.body, query.response.status);
            const authorized = await authorizeRun(identified.workflow, identified.runId, caller);
            if (!authorized.ok) return jsonResponse(authorized.response.body, authorized.response.status);
            const response =
                query === null
                    ? await storeRunFor(identified.runId)
                    : await storeItemsFor(identified.runId, query.query);
            return jsonResponse(response.body, response.status);
        }
        const match = /^\/api\/workflows\/([^/]+)\/runs\/([^/]+)\/(results|config|evidence)$/.exec(path);
        const artifactMatch = /^\/api\/workflows\/([^/]+)\/runs\/([^/]+)\/artifacts\/([^/]+)$/.exec(path);
        // Query parsing moved AFTER matching: only the store routes declare parameters, every
        // shipped route keeps refusing them (§3 / R8).
        const query = parseQuery(url.searchParams);
        if (query !== null) return jsonResponse(query.body, query.status);
        if (match !== null) {
            const [, workflow, runId, verb] = match;
            const identified = identify(workflow ?? '', runId ?? '');
            if ('response' in identified) return jsonResponse(identified.response.body, identified.response.status);
            const response =
                verb === 'results'
                    ? await resultsFor(identified.workflow, identified.runId, caller)
                    : verb === 'config'
                      ? await configFor(identified.workflow, identified.runId, caller)
                      : await evidenceFor(identified.workflow, identified.runId, caller);
            return jsonResponse(response.body, response.status);
        }
        if (artifactMatch !== null) {
            const [, workflow, runId, artifactId] = artifactMatch;
            const identified = identify(workflow ?? '', runId ?? '');
            if ('response' in identified) return jsonResponse(identified.response.body, identified.response.status);
            const response = await artifactFor(
                identified.workflow,
                identified.runId,
                decodeURIComponent(artifactId ?? ''),
                request.headers.get('range'),
                caller,
            );
            return artifactResponse(response);
        }
        return jsonResponse({ code: 'board.route.unknown', message: 'Unknown reader route.' }, 404);
    };

    return { fetch: handle };
}

/** The project's one configured vault as a Board selection; no usable vault is an empty list. */
export async function projectWikiVaults(projectPath: string, fs: FileSystem): Promise<WikiBoardVaultConfig[]> {
    try {
        const config = await resolveVaultConfig({ cwd: projectPath, fileSystem: fs });
        return [
            { id: 'default', name: basename(config.root) || 'wiki', root: config.root, contentDir: config.content },
        ];
    } catch {
        return [];
    }
}

/** DNS answers for the inbox SSRF check; an unresolvable host yields none (the fetch fails later). */
async function resolveHostAddresses(host: string): Promise<string[]> {
    try {
        return (await lookup(host, { all: true })).map((entry) => entry.address);
    } catch {
        return [];
    }
}

const handlers = new Map<string, ReturnType<typeof createBoardHandler>>();

export default {
    fetch: (request, { projectPath }) => {
        let handler = handlers.get(projectPath);
        if (handler === undefined) {
            handler = createBoardHandler({ projectPath, worksDir: resolveWorksDir() });
            handlers.set(projectPath, handler);
        }
        return handler.fetch(request);
    },
} satisfies BoardModuleApiHandler;

/** The one workflow whose store views this reader serves (design §3). */
const STORE_WORKFLOW: WorkflowName = 'kk-collect';

/** The reader's run-id rule: one safe segment (never a path). */
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** `?runs=` accepts at most this many ids per request (design §3). */
export const MAX_OVERVIEW_RUNS = 25;

/** The label-value domain the `decision`+`value` filter accepts. */
const LABEL_VALUE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/** The `selection` filter's domain (`none` = the item has no selection row). */
const SELECTION_FILTERS = ['selected', 'published', 'dropped', 'none'] as const;

/** The `page`/`source`/… keys `…/store/items` declares; anything else is a bad request. */
const ITEMS_QUERY_KEYS = new Set(['page', 'source', 'seen', 'decision', 'value', 'selection', 'search']);

/** The query keys `…/store/selections` declares. */
const SELECTIONS_QUERY_KEYS = new Set(['page', 'runId', 'topic', 'status', 'search']);

/** The query keys `…/store/channels` declares (0319). */
const CHANNELS_QUERY_KEYS = new Set(['from', 'until', 'page']);

/** A bounded 400 for a malformed store query: the offending value is never echoed. */
function invalidQuery(message: string): BoardResponse {
    return { status: 400, body: { code: 'board.query.invalid', message } };
}

/**
 * `?runs=<id>,…` for the overview route: 1–25 safe run ids, deduplicated. The ids only select
 * rows — they are never proof of anything (no Spur call, no Board call).
 */
export function parseRunsQuery(params: URLSearchParams): { runIds: string[] } | { response: BoardResponse } {
    for (const key of params.keys()) {
        if (key !== 'runs') return { response: invalidQuery('This route accepts only a `runs` parameter.') };
    }
    const raw = params.get('runs');
    if (raw === null || raw === '') return { response: invalidQuery('`runs` is required.') };
    const ids = raw.split(',');
    if (ids.length > MAX_OVERVIEW_RUNS) {
        return { response: invalidQuery(`At most ${MAX_OVERVIEW_RUNS} run ids are accepted.`) };
    }
    for (const id of ids) {
        if (!RUN_ID_PATTERN.test(id))
            return { response: invalidQuery('`runs` must be a comma-separated run id list.') };
    }
    return { runIds: [...new Set(ids)] };
}

/**
 * `?from=&until=` for `/api/days`: both required `YYYYMMDD` keys, `from <= until`, and a range of at
 * most {@link MAX_DAY_RANGE} days.
 */
export function parseDaysQuery(
    params: URLSearchParams,
): { query: { from: string; until: string } } | { response: BoardResponse } {
    for (const key of params.keys()) {
        if (key !== 'from' && key !== 'until') {
            return { response: invalidQuery('This route accepts only `from` and `until`.') };
        }
    }
    const from = params.get('from') ?? '';
    const until = params.get('until') ?? '';
    if (!isDayKey(from) || !isDayKey(until)) {
        return { response: invalidQuery('`from` and `until` are required YYYYMMDD keys.') };
    }
    if (from > until) return { response: invalidQuery('`from` must not be after `until`.') };
    const asDate = (day: string): number =>
        Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T00:00:00Z`);
    const span = (asDate(until) - asDate(from)) / 86_400_000 + 1;
    if (!Number.isFinite(span) || span > MAX_DAY_RANGE) {
        return { response: invalidQuery(`At most ${MAX_DAY_RANGE} days are accepted.`) };
    }
    return { query: { from, until } };
}

/**
 * The `…/store/items` query: syntactically validated here, with `source` checked against the
 * store's own values downstream (that domain is data, not syntax).
 */
export function parseItemsQuery(
    params: URLSearchParams,
): { query: CollectStoreItemsQuery } | { response: BoardResponse } {
    for (const key of params.keys()) {
        if (!ITEMS_QUERY_KEYS.has(key)) return { response: invalidQuery('Unknown query parameter.') };
    }
    const rawPage = params.get('page');
    const page = rawPage === null ? 1 : Number(rawPage);
    if (rawPage !== null && (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page) || page < 1)) {
        return { response: invalidQuery('`page` must be an integer of at least 1.') };
    }
    const source = params.get('source');
    if (source !== null && (source === '' || source.length > 128)) {
        return { response: invalidQuery('`source` must be a short non-empty value.') };
    }
    const seen = params.get('seen');
    if (seen !== null && seen !== 'new' && seen !== 'reseen') {
        return { response: invalidQuery('`seen` must be `new` or `reseen`.') };
    }
    const decision = params.get('decision');
    if (decision !== null && !(ITEM_DECISION_IDS as readonly string[]).includes(decision)) {
        return { response: invalidQuery('`decision` is not a known decision id.') };
    }
    const value = params.get('value');
    // A decision without its value (or the reverse) would filter on a half-known label: refuse.
    if ((decision === null) !== (value === null)) {
        return { response: invalidQuery('`decision` and `value` are accepted together or not at all.') };
    }
    if (value !== null && !LABEL_VALUE_PATTERN.test(value)) {
        return { response: invalidQuery('`value` must match [A-Za-z0-9._-]{1,64}.') };
    }
    const selection = params.get('selection');
    if (selection !== null && !(SELECTION_FILTERS as readonly string[]).includes(selection)) {
        return { response: invalidQuery('`selection` must be selected, published, dropped or none.') };
    }
    const search = params.get('search');
    return {
        query: {
            page,
            ...(source === null ? {} : { source }),
            ...(seen === null ? {} : { seen }),
            ...(decision === null ? {} : { decision }),
            ...(value === null ? {} : { value }),
            ...(selection === null ? {} : { selection: selection as (typeof SELECTION_FILTERS)[number] }),
            ...(search === null ? {} : { search }),
        },
    };
}

/**
 * The `…/store/selections` query: syntactically validated.
 */
export function parseSelectionsQuery(
    params: URLSearchParams,
): { query: CollectStoreSelectionsQuery } | { response: BoardResponse } {
    for (const key of params.keys()) {
        if (!SELECTIONS_QUERY_KEYS.has(key)) return { response: invalidQuery('Unknown query parameter.') };
    }
    const rawPage = params.get('page');
    const page = rawPage === null ? 1 : Number(rawPage);
    if (rawPage !== null && (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page) || page < 1)) {
        return { response: invalidQuery('`page` must be an integer of at least 1.') };
    }
    const runId = params.get('runId');
    if (runId !== null && runId !== '' && !RUN_ID_PATTERN.test(runId)) {
        return { response: invalidQuery('`runId` must be a single safe segment.') };
    }
    const topic = params.get('topic');
    if (topic !== null && (topic === '' || topic.length > 128)) {
        return { response: invalidQuery('`topic` must be a short non-empty value.') };
    }
    const status = params.get('status');
    if (status !== null && status !== 'selected' && status !== 'published' && status !== 'dropped') {
        return { response: invalidQuery('`status` must be selected, published or dropped.') };
    }
    const search = params.get('search');
    return {
        query: {
            page,
            ...(runId ? { runId } : {}),
            ...(topic ? { topic } : {}),
            ...(status ? { status: status as 'selected' | 'published' | 'dropped' } : {}),
            ...(search ? { search } : {}),
        },
    };
}

/**
 * The `…/store/channels` query (0319): `from`/`until` are required nonnegative safe-integer epoch
 * milliseconds with `from < until`; `page` is a positive safe integer (default 1). Duplicates and
 * extra keys are refused, exactly like every other store route.
 */
export function parseChannelsQuery(
    params: URLSearchParams,
): { query: StoreChannelsQuery } | { response: BoardResponse } {
    for (const key of params.keys()) {
        if (!CHANNELS_QUERY_KEYS.has(key)) return { response: invalidQuery('Unknown query parameter.') };
    }
    for (const key of CHANNELS_QUERY_KEYS) {
        if (params.getAll(key).length > 1) return { response: invalidQuery('Duplicate query parameter.') };
    }
    const rawFrom = params.get('from');
    const rawUntil = params.get('until');
    if (rawFrom === null || rawUntil === null) {
        return { response: invalidQuery('`from` and `until` are required.') };
    }
    const fromMs = parseEpochMs(rawFrom);
    const untilMs = parseEpochMs(rawUntil);
    if (fromMs === null || untilMs === null) {
        return { response: invalidQuery('`from` and `until` must be nonnegative integer epoch milliseconds.') };
    }
    if (fromMs >= untilMs) return { response: invalidQuery('`from` must be less than `until`.') };
    const rawPage = params.get('page');
    const page = rawPage === null ? 1 : Number(rawPage);
    if (rawPage !== null && (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page) || page < 1)) {
        return { response: invalidQuery('`page` must be an integer of at least 1.') };
    }
    return { query: { fromMs, untilMs, page } };
}

/** A nonnegative safe-integer epoch-millisecond value, or `null` when it is not one. */
function parseEpochMs(raw: string): number | null {
    if (!/^\d+$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Reject unknown query parameters: a reader route takes none (§9). */
function parseQuery(params: URLSearchParams): BoardResponse | null {
    if (params.size === 0) return null;
    return {
        status: 400,
        body: { code: 'board.query.invalid', message: 'This reader route accepts no query parameters.' },
    };
}

/** True when the request targets the action plane (`/api/actions/<kind>`). */
function pathIsAction(request: Request): boolean {
    return /^\/api\/actions\/[^/]+$/.test(new URL(request.url).pathname);
}

/** Validate the workflow/run path identity before any filesystem or Board work. */
function identify(
    rawWorkflow: string,
    rawRunId: string,
): { workflow: WorkflowName; runId: string } | { response: BoardResponse } {
    const workflow = decodeURIComponent(rawWorkflow);
    const runId = decodeURIComponent(rawRunId);
    if (!WORKFLOW_NAMES.includes(workflow as WorkflowName)) {
        return {
            response: {
                status: 400,
                body: { code: 'board.workflow.unknown', message: `Unknown workflow '${workflow}'.` },
            },
        };
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(runId) || runId === '.' || runId === '..') {
        return {
            response: {
                status: 400,
                body: { code: 'board.run.invalid', message: 'Run id must be a single safe segment.' },
            },
        };
    }
    return { workflow: workflow as WorkflowName, runId };
}

function jsonResponse(body: unknown, status: number): Response {
    return Response.json(body, { status });
}

/**
 * The bytes to serve for one artifact: decoded text for a text/json preview, a REAL byte slice
 * for image/audio media (never `String(bytes)`). `Content-Range`/`Content-Length` are then
 * computed from these bytes, so a media response never promises bytes it does not send.
 */
export async function artifactContent(
    kind: ArtifactSpec['kind'],
    observed: ArtifactObservation,
    range: { start: number; end: number } | null,
    size: number,
): Promise<string | Uint8Array> {
    if (kind === 'text' || kind === 'json') {
        const text = observed.text ?? '';
        if (range === null) return text;
        const path = observed.path;
        // No file to cut (an in-memory observation): fall back to the character slice rather than
        // failing — a real observation always carries its path, and `observe` only fills `text` for a
        // file it read.
        if (path === undefined) return text.slice(range.start, range.end + 1);
        // `Content-Range` is BYTE-based, so a ranged text preview is cut from the raw bytes and then
        // decoded: slicing the JS string would cut by UTF-16 code unit and disagree with the header
        // for multi-byte content (the shipped core-facts markdown is CJK).
        return new TextDecoder().decode(
            new Uint8Array(
                await Bun.file(path)
                    .slice(range.start, range.end + 1)
                    .arrayBuffer(),
            ),
        );
    }
    const start = range?.start ?? 0;
    const end = (range?.end ?? size - 1) + 1;
    return new Uint8Array(
        await Bun.file(observed.path ?? '')
            .slice(start, end)
            .arrayBuffer(),
    );
}

/** An artifact answer: JSON diagnostics stay JSON, content goes out with its MIME and attachment name. */
export function artifactResponse(response: { status: number; body: unknown }): Response {
    const body = asRecord(response.body);
    if (response.status !== 200 && response.status !== 206) {
        return jsonResponse(response.body, response.status);
    }
    if (body === null || body.__binary !== true) {
        return jsonResponse(response.body, response.status);
    }
    const headers: Record<string, string> = {
        'content-type': String(body.mime),
        'content-disposition': 'attachment',
    };
    const range = asRecord(body.range);
    if (range !== null) {
        headers['content-range'] = `bytes ${range.start}-${range.end}/${body.bytes}`;
    }
    const payload = body.text;
    if (payload instanceof Uint8Array) {
        headers['content-length'] = String(payload.byteLength);
        return new Response(payload, { status: response.status, headers });
    }
    return new Response(String(payload), { status: response.status, headers });
}
