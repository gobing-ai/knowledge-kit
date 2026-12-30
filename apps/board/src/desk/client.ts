import type { VideoRenderProviderName } from '@gobing-ai/kk-core/video-providers';
import type { ArtworkStatusEvidence } from '../contracts';
import { boardBasePath } from '../shared/api';

/**
 * The Media Desk module's HTTP boundary (ADR-069 R4 / task 0497 R4).
 *
 * Every `/api/desk/*` request goes through here: the gateway prefix is derived once from
 * `location.pathname`, mutations carry the `X-KK-Action` header the action plane requires, and a
 * 403 is reported as `disabled` so the UI can switch every mutating control off instead of letting
 * an operator click into refusals.
 */

/** The desk state payload the UI renders (`GET /api/desk/state`). */
export interface DeskState {
    schemaVersion: 1;
    actionsEnabled?: boolean;
    items: {
        id: string;
        slug: string;
        title: string;
        body: string;
        status: string;
        stage: string | null;
        tagsJson: string;
        coverJson: string | null;
        /** The production's own output payload (the store column is `output_json`). */
        outputJson?: string | null;
        /** The chosen format and its `desk-idea/v1` references (0514). */
        outputType?: string;
        refsJson?: string;
        updatedAt: number;
        createdAt: number;
    }[];
    styles: { id: string; name: string; locale: string; tone: string; directives: string[]; builtin: boolean }[];
    rules: { id: string; text: string; active: boolean }[];
    metrics: { itemId: string; platform: string; day: string; views: number; likes: number; source?: string }[];
}

/** The outcome of one mutation. */
export type DeskMutation<T> = { ok: true; body: T } | { ok: false; code: string; message: string };

/** A desk client bound to one Board origin and gateway prefix. */
export interface DeskClient {
    state(): Promise<DeskState>;
    /** POST one `ops` mutation. */
    op<T>(payload: Record<string, unknown>): Promise<DeskMutation<T>>;
    /** POST to any other action route (`undo`, `produce`, `revise`, `export`, `freeze`, `publish`, …). */
    post<T>(path: string, payload: Record<string, unknown>): Promise<DeskMutation<T>>;
    /**
     * Resume a paused Spur workflow run this desk launched (`POST /api/desk/runs/:runId/continue`).
     *
     * `answer` drives a `hitl.confirm` gate; `answerText` drives an input gate — one of them is
     * required, and the server validates the payload before it forwards anything to Spur.
     */
    continueRun(
        runId: string,
        payload: { answer?: 'yes' | 'no' | 'cancel'; answerText?: string },
    ): Promise<DeskMutation<{ runId: string; status: string }>>;
    /** GET the collect inbox the Ideas view's drawer lists. */
    collectInbox(): Promise<{
        available: boolean;
        /** Present only when the projection failed (a Board diagnostic line). */
        diagnostic?: string;
        items: { id: string; title: string; source: string; canonicalUrl: string | null }[];
    }>;
    /** GET one item's full detail (productions, chat, undo). */
    item(id: string): Promise<{
        item: DeskState['items'][number];
        productions?: DeskProductionRow[];
        /** Every launched workflow run with the status the desk recorded (G867 R4). */
        workflowRuns?: { runId: string; kind: string; status: string }[];
        /** Frozen bundle + delivery receipts (G87 R1, 0560); absent on a pre-0560 server. */
        publishSummary?: DeskPublishSummary;
        /** The item's Studio chat turns (`desk_chat_messages`, oldest first). */
        chat: readonly DeskChatMessage[];
        /** The item's recorded field edits (`desk_undo_entries`, newest first — `ORDER BY seq DESC`). */
        undo: readonly DeskUndoEntry[];
    }>;
    /** POST `produce/regen`: re-render the cover, one asset (`filename`), one figure (`anchor`) or one shot (`index`). */
    regen(payload: DeskRegenPayload): Promise<DeskMutation<DeskRegenResult>>;
    /** POST `generate`: launch the format's long-running workflow with optional pre-launch params (0559 R1). */
    generate(id: string, params?: DeskGenerateParams): Promise<DeskMutation<DeskGenerateResult>>;
    /** POST `storyboard/promote-video`: materialize a `kk-video-generate` brief.yaml (0559 R1). */
    promoteStoryboardToVideo(payload: DeskPromoteVideoPayload): Promise<DeskMutation<DeskPromoteVideoResult>>;
    /** The Board's run-detail URL for a recorded run id — where a publish receipt links (G867 R4). */
    runUrl(runId: string): string;
    /** GET the manifest-driven channel catalog with bot readiness (G867 R2) and publish presets (0560). */
    channels(): Promise<{
        schemaVersion: number;
        platforms: string[];
        channels: DeskChannelRow[];
        presets?: DeskPublishPresetRow[];
    }>;
    /** POST `publish`: launch `kk-publish.yaml` over the frozen bundle (G87 R1). */
    publish(payload: DeskPublishPayload): Promise<DeskMutation<DeskPublishResult>>;
    /** GET the read-only preset catalog for the Styles tab (G868 R5). */
    presets(): Promise<DeskPresetCatalog>;
    /** GET the capture templates (`GET /api/desk/templates`) the Quick Capture hint names (0556 R3). */
    templates(): Promise<{ templates: DeskTemplateRow[] }>;
    /** Re-probe one bound bot and return its fresh readiness row (G867 R2). */
    refreshBot(name: string): Promise<DeskMutation<DeskChannelRow>>;
    /** GET registered external social accounts and synced posts. */
    accounts(): Promise<{
        accounts: { id: string; platform: string; handle: string; importer: string; updatedAt: number }[];
        posts: DeskAccountPostRow[];
    }>;
    /** GET `readback.json` sources, the named-bot inventory, accounts and recent Bot Fetch runs (0561 R2). */
    readback(): Promise<DeskReadbackState>;
    /** POST `readback`: save sources, or probe candidate sources without saving (`probeOnly`). */
    updateReadback(payload: DeskReadbackUpdatePayload): Promise<DeskMutation<DeskReadbackUpdateResult>>;
    /** POST `insights/sync`: run one account or every connected account into a Bot Fetch run (0561 R2). */
    syncInsights(payload: DeskInsightsSyncPayload): Promise<DeskMutation<DeskInsightsSyncResult>>;
    /** GET the indexed Generation, Publish and Bot Fetch runs (G87 R1). */
    runs(filter?: DeskRunFilterQuery): Promise<{ runs: DeskRunSummary[] }>;
    /** GET one run's waterfall, artifact listing, diagnostics and retry verdict (G87 R1/R2). */
    runArtifacts(runId: string): Promise<DeskRunDetail>;
    /** GET one `workDir`-relative artifact body, capped and jailed server-side (G87 R2). */
    runArtifactFile(runId: string, file: string): Promise<DeskArtifactContent>;
    /** POST a bounded retry for a safe target (publish `effect: none` receipt or bot fetch, G87 R3). */
    retryRun(runId: string, target?: string): Promise<DeskMutation<DeskRetryResponse>>;
}

/**
 * One row of `GET /api/desk/channels` (G867 R2).
 *
 * `platform` is the canonical, manifest-derived id; `bot` is the named browser profile the plugin
 * binds, and `loggedIn` is `null` when the inventory carries no session facts (never a claim of a
 * live login).
 */
export interface DeskChannelRow {
    platform: string;
    plugin: string;
    defaultProfile: string;
    profiles: string[];
    bot: { name: string; exists: boolean; loggedIn: boolean | null; checkedAt: string } | null;
    readiness: { status: 'ready' | 'needs-login' | 'unavailable' | 'unknown'; reason?: string };
}

/** One target row of `GET /api/desk/channels` `presets` (G87 R1a, 0560). */
export interface DeskPresetTargetRow {
    /** Target id used by `--channels` and the receipt `target` field. */
    id: string;
    plugin: string;
    profile: string | null;
    variant: string | null;
    tier: number;
    mode: 'off' | 'dummy' | 'draft' | 'live';
    required: boolean;
    transport: 'fanout' | 'browser';
}

/** One shipped publish preset projected from `plugins/kk/publish-presets/*.json` (G87 R1a, 0560). */
export interface DeskPublishPresetRow {
    name: string;
    digest: string;
    targets: DeskPresetTargetRow[];
}

/** One `4-publish/receipts/*.json` row on `GET /api/desk/items/:id` (G87 R1b, 0560). */
export interface DeskPublishReceiptSummary {
    key: string;
    target: string;
    plugin: string;
    profile: string;
    mode: 'draft' | 'live';
    status: 'succeeded' | 'failed' | 'uncertain';
    effect: 'none' | 'confirmed' | 'unknown';
    attemptId: string;
    publicUrlVerified: boolean;
    /** Present only when the persisted URL is `http(s)` and non-loopback. */
    url?: string;
    error?: string;
    finishedAt?: string;
}

/** Frozen-bundle status and delivery receipts on `GET /api/desk/items/:id` (G87 R1b, 0560). */
export interface DeskPublishSummary {
    bundle: {
        exists: boolean;
        /** workDir-relative bundle path (`4-publish/bundle.json`). */
        path?: string;
        sha256?: string;
        safetyStatus?: 'pass' | 'escalate' | 'exclude';
        variants: string[];
    };
    receipts: DeskPublishReceiptSummary[];
    /** Artwork delivery status (task 0579); `unknown` when the legacy record is absent. */
    artwork?: ArtworkStatusEvidence;
}

/** Body of `POST /api/desk/publish` (G87 R1c, 0560). */
export interface DeskPublishPayload {
    id: string;
    preset?: string;
    channels?: string;
    mode?: 'dummy' | 'draft' | 'live';
    /** Legacy spelling kept for older callers; an explicit `mode` wins when both are sent. */
    live?: boolean;
}

/** 202 answer of `POST /api/desk/publish`. */
export interface DeskPublishResult {
    workDir: string;
    bundlePath: string;
    runId: string;
    status: string;
    mode: 'dummy' | 'draft' | 'live';
    dummy: boolean;
}

/** One production row as the item detail returns it. */
export interface DeskProductionRow {
    kind: string;
    status: string;
    shotsJson: string | null;
    /** The locked character/setting sheet the storyboard production rendered with. */
    characters?: string | null;
    outputJson: string | null;
    /** Spur workflow run the production launched, when it was launched asynchronously. */
    workflowRunId?: string | null;
}

/** One chat turn in the item's Studio thread (`desk_chat_messages`). */
export interface DeskChatMessage {
    id: string;
    itemId: string;
    role: string;
    body: string;
    patchJson: string | null;
    createdAt: number;
}

/** One recorded field edit in the item's undo log (`desk_undo_entries`). */
export interface DeskUndoEntry {
    seq: number;
    itemId: string;
    field: string;
    beforeJson: string | null;
    afterJson: string;
    createdAt: number;
}

/** One `POST /api/desk/produce/regen` body (0558 R3). */
export interface DeskRegenPayload {
    id: string;
    target?: 'figure' | 'shot' | 'cover' | 'asset';
    /** The figure anchor (`target: 'figure'`). */
    anchor?: string;
    /** The shot number (`target: 'shot'`). */
    index?: number;
    /** The rendered asset filename (`target: 'asset'`). */
    filename?: string;
    /** Override prompt for a regenerated cover or asset (`target: 'cover' | 'asset'`). */
    prompt?: string;
    /** Preset overrides for a regenerated cover or asset (`target: 'cover' | 'asset'`). */
    format?: string;
    style?: string;
}

/** What `produce/regen` answers 202 with, per target. */
export type DeskRegenResult =
    | { regenerated: string; target: 'cover'; prompt: string }
    | { regenerated: string; target: 'asset'; prompt: string }
    | { regenerated: string; anchor: string }
    | { regenerated: string; index: number; rendered: number };

/** Strict per-format pre-launch parameters for `POST /api/desk/generate` (0559 R1). */
export interface DeskGenerateParams {
    format?: string;
    theme?: string;
    directions?: number;
    deliveryProfile?: string;
    dryRun?: boolean;
    voiceProfile?: string;
    language?: 'zh-CN' | 'en' | 'ja';
    targetDurationMin?: number;
    briefFile?: string;
    runtimeFile?: string;
}

/** What `POST /api/desk/generate` answers 202 with. */
export interface DeskGenerateResult {
    productionId: string;
    workflow: string;
    runId: string;
    status: string;
}

/** Body of `POST /api/desk/storyboard/promote-video` (0559 R1). */
export interface DeskPromoteVideoPayload {
    id: string;
    /** Existing audio file inside `worksDir` (absolute, works-relative or `files/<item>/<name>`). */
    audioPath: string;
    format?: 'editorial' | 'avatar' | 'hybrid-pip';
    style?: 'neutral' | 'daily-ai' | 'salty-pilot';
    provider?: VideoRenderProviderName;
    allowEditorialFallback?: boolean;
    createVideoItem?: boolean;
}

/** What `POST /api/desk/storyboard/promote-video` answers 201 with. */
export interface DeskPromoteVideoResult {
    briefFile: string;
    runtimeFile: string | null;
    targetItemId: string;
}

/** One browsable preset: name, where it came from, and the file that holds it. */
export interface DeskPresetEntry {
    name: string;
    source: 'shipped' | 'user';
    file: string;
}

/** The four preset families `GET /api/desk/presets` answers with. */
export interface DeskPresetCatalog {
    schemaVersion: number;
    image: DeskPresetEntry[];
    voice: DeskPresetEntry[];
    music: DeskPresetEntry[];
    video: DeskPresetEntry[];
}

/** One capture template as `GET /api/desk/templates` lists it. */
export interface DeskTemplateRow {
    id: string;
    outputType: string;
    name: string;
    builtin: boolean;
}

/** Run families the Run Inspector indexes (mirrors `apps/cli/src/desk/run-inspector.ts`). */
export type DeskRunCategory = 'generation' | 'publish' | 'fetch';

/** Run-level status shown on the Run History row. */
export type DeskRunStatus = 'running' | 'paused' | 'failed' | 'succeeded';

/** One step's status in the node execution waterfall. */
export type DeskStepStatus = 'succeeded' | 'failed' | 'paused' | 'skipped' | 'running';

/** Classified artifact kind (drives the viewer tab). */
export type DeskArtifactKind = 'json' | 'markdown' | 'yaml' | 'log' | 'text';

/** One row of the Run History sidebar. */
export interface DeskRunSummary {
    runId: string;
    category: DeskRunCategory;
    workflow: string;
    status: DeskRunStatus;
    itemId?: string;
    itemTitle?: string;
    workDir?: string;
    failedStep?: string;
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number;
    /** The platforms a bot-fetch run collected (`run.json`), for per-collector attribution. */
    platforms?: string[];
}

/** One node execution waterfall row. */
export interface DeskRunStep {
    id: string;
    status: DeskStepStatus;
    durationMs?: number;
    startedAt?: string;
    finishedAt?: string;
    error?: string;
    artifacts: readonly string[];
}

/** One artifact listing row (`availability: 'missing'` is explicit, never synthesized). */
export interface DeskArtifactEntry {
    /** `workDir`-relative POSIX path. */
    path: string;
    kind: DeskArtifactKind;
    availability: 'available' | 'missing';
    sizeBytes?: number;
    stepId?: string;
}

/** One artifact body: the capped text plus parsed JSON only when the whole body was read. */
export interface DeskArtifactContent {
    path: string;
    availability: 'available' | 'missing';
    sizeBytes: number;
    truncated: boolean;
    content?: string;
    parsedJson?: unknown;
}

/** One deterministic diagnostic banner row. */
export interface DeskRunDiagnostic {
    code: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    stepId?: string;
}

/** One publish target that passed the `ReceiptSchema` retry gate. */
export interface DeskRetryTarget {
    target: string;
    receiptPath: string;
    plugin: string;
    profile: string;
    mode: 'draft' | 'live';
}

/** Retry verdict for a run: `safe` carries the targets; otherwise a refusal code. */
export type DeskRetrySafety =
    | { safe: true; category: DeskRunCategory; workDir: string; targets: DeskRetryTarget[] }
    | { safe: false; code: string; reason: string };

/** Full Run Inspector detail for one run (`GET /api/desk/runs/:runId/artifacts`). */
export interface DeskRunDetail {
    run: DeskRunSummary;
    workDir?: string;
    timeline: DeskRunStep[];
    artifacts: DeskArtifactEntry[];
    diagnostics: DeskRunDiagnostic[];
    retry: DeskRetrySafety;
}

/** Query filters for `GET /api/desk/runs`. */
export interface DeskRunFilterQuery {
    category?: DeskRunCategory;
    status?: DeskRunStatus;
    itemId?: string;
    limit?: number;
}

/** One retry attempt the route dispatched (`POST /api/desk/runs/:runId/retry`). */
export interface DeskRetryAttempt {
    target: string;
    runId: string;
    status: string;
}

/** Body of a successful retry dispatch. */
export interface DeskRetryResponse {
    runId: string;
    category: DeskRunCategory;
    attempts: DeskRetryAttempt[];
}

/**
 * One imported post row (`desk_account_posts`), as `GET /api/desk/accounts` returns it (0561 R1).
 * `comments` is the cumulative integer count; `commentsJson` is the JSON array of captured reader
 * comments (`ImportedComment[]`) — the Captured Audience Feedback list parses it defensively.
 */
export interface DeskAccountPostRow {
    id: string;
    accountId: string;
    platform: string;
    externalId: string;
    title: string;
    body: string;
    url: string | null;
    publishedAt: string | null;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    commentsJson: string;
    createdAt: number;
}

/** Where the first-party importer collects each platform's posts from (`readback.json`, 0561 R2). */
export interface DeskReadbackSources {
    botProfiles?: Record<string, string>;
    plans?: Record<string, string>;
    endpoints?: Record<string, string>;
    /** Per-platform schedule cadence the operator expects (e.g. `daily 09:00`). */
    cadence?: Record<string, string>;
}

/** One named-bot profile row from `GET /api/desk/readback` (a subset of the CLI inventory entry). */
export interface DeskBotProfileRow {
    name: string;
    state?: string;
    expiresAt?: string | null;
    lastLoginAt?: string | null;
    identity?: string | null;
}

/** `GET /api/desk/readback` answer (0561 R2). */
export interface DeskReadbackState {
    /** The resolved `readback.json` projection: canonical keys, relative plans anchored server-side. */
    sources: DeskReadbackSources;
    /** The named-bot inventory (`kk bot list`); empty when none is cached. */
    bots: DeskBotProfileRow[];
    accounts: { id: string; platform: string; handle: string; importer: string; updatedAt: number }[];
    /** Recent Bot Fetch runs (`category: 'fetch'`), newest first. */
    recentRuns: DeskRunSummary[];
    /** Present only when `readback.json` is malformed — the GET still answers 200. */
    configError?: string;
}

/** Body of `POST /api/desk/readback` (0561 R2). */
export interface DeskReadbackUpdatePayload {
    botProfiles?: Record<string, string>;
    plans?: Record<string, string>;
    endpoints?: Record<string, string>;
    cadence?: Record<string, string>;
    /** Answer the probe against the candidate sources without writing `readback.json`. */
    probeOnly?: boolean;
    /** Narrow the probe to one platform; omitted probes every configured platform. */
    platform?: string;
}

/** One platform's Test Probe verdict (`probe: { available, reason? }`). */
export interface DeskReadbackProbe {
    available: boolean;
    reason?: string;
}

/** Answer of `POST /api/desk/readback`: a saved write carries the anchored sources; a probe writes nothing. */
export type DeskReadbackUpdateResult =
    | { saved: true; sources: DeskReadbackSources; probe: DeskReadbackProbe }
    | { saved: false; probe: DeskReadbackProbe };

/** One account synced inside a Bot Fetch run (`POST /api/desk/insights/sync`, 0561 R2). */
export interface DeskReadbackAccountResult {
    platform: string;
    handle: string;
    importer: string;
    available: boolean;
    inserted: number;
    updated: number;
    posts: number;
    reason?: string;
    /** True when the fetch threw (a real failure, not just an unconfigured probe miss). */
    error?: true;
    /** The waterfall step id (`fetch:<platform>:<handle>`). */
    step: string;
    /** `runDir`-relative raw artifact filename. */
    artifact: string;
    startedAt: string;
    endedAt: string;
    durationMs: number;
}

/** Body of `POST /api/desk/insights/sync` (0561 R2). */
export interface DeskInsightsSyncPayload {
    all?: boolean;
    platform?: string;
    handle?: string;
}

/** Answer of `POST /api/desk/insights/sync`. */
export interface DeskInsightsSyncResult {
    runId: string;
    status: 'succeeded' | 'failed';
    results: DeskReadbackAccountResult[];
    /** Absolute `<worksDir>/kk-desk/readback-runs/<runId>`. */
    artifactDir: string;
}

/** Options for {@link createDeskClient}. */
export interface DeskClientOptions {
    /** Board origin, e.g. `http://127.0.0.1:4310`. */
    boardOrigin: string;
    /** The current pathname (the gateway prefix is derived from it). */
    pathname?: string;
    /**
     * The module id the host mounts this contribution at (default `kk-desk`). The Board forwards
     * `/api/modules/<id>/*` to the module's own API with its prefix stripped, so a request must go
     * through the MODULE route — calling `/api/desk/*` on the bare origin is a 404 (found by the
     * Chromium mount suite, task 0498).
     */
    moduleId?: string;
    /** fetch seam for tests. */
    fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

/**
 * Build the desk client.
 *
 * @param options - origin, pathname and the fetch seam.
 */
export function createDeskClient(options: DeskClientOptions): DeskClient {
    const board = options.boardOrigin.replace(/\/$/, '') + boardBasePath(options.pathname ?? '');
    const base = `${board}/api/modules/${encodeURIComponent(options.moduleId ?? 'kk-desk')}`;
    // The bare `fetch` reference (never a call) is the module's sanctioned seam default: the call
    // site goes through `doFetch`, so `no-direct-fetch` keeps HTTP behind an injectable seam.
    const doFetch: (input: string, init?: RequestInit) => Promise<Response> = options.fetchImpl ?? fetch;

    async function readJson<T>(response: Response): Promise<DeskMutation<T>> {
        if (response.ok) return { ok: true, body: (await response.json()) as T };
        let code = `http.${response.status}`;
        let message = `request failed (${response.status})`;
        try {
            const parsed = (await response.json()) as { code?: string; message?: string };
            code = parsed.code ?? code;
            message = parsed.message ?? message;
        } catch {
            /* keep the status-derived message */
        }
        return { ok: false, code, message };
    }

    return {
        runUrl: (runId) => `${board}/api/runs/${encodeURIComponent(runId)}`,
        async state() {
            const response = await doFetch(`${base}/api/desk/state`, { headers: { accept: 'application/json' } });
            if (!response.ok) throw new Error(`desk state failed (${response.status})`);
            return (await response.json()) as DeskState;
        },
        async op<T>(payload: Record<string, unknown>) {
            return readJson<T>(
                await doFetch(`${base}/api/desk/ops`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async post<T>(path: string, payload: Record<string, unknown>) {
            return readJson<T>(
                await doFetch(`${base}/api/desk/${path}`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async regen(payload) {
            return readJson<DeskRegenResult>(
                await doFetch(`${base}/api/desk/produce/regen`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async generate(id, params) {
            return readJson<DeskGenerateResult>(
                await doFetch(`${base}/api/desk/generate`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(params === undefined ? { id } : { id, params }),
                }),
            );
        },
        async promoteStoryboardToVideo(payload) {
            return readJson<DeskPromoteVideoResult>(
                await doFetch(`${base}/api/desk/storyboard/promote-video`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async continueRun(runId, payload) {
            return readJson<{ runId: string; status: string }>(
                await doFetch(`${base}/api/desk/runs/${encodeURIComponent(runId)}/continue`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async presets() {
            const response = await doFetch(`${base}/api/desk/presets`, { headers: { accept: 'application/json' } });
            if (!response.ok) throw new Error(`desk presets failed (${response.status})`);
            return (await response.json()) as DeskPresetCatalog;
        },
        async templates() {
            const response = await doFetch(`${base}/api/desk/templates`, { headers: { accept: 'application/json' } });
            if (!response.ok) throw new Error(`desk templates failed (${response.status})`);
            return (await response.json()) as { templates: DeskTemplateRow[] };
        },
        async channels() {
            const response = await doFetch(`${base}/api/desk/channels`, { headers: { accept: 'application/json' } });
            if (!response.ok) throw new Error(`desk channels failed (${response.status})`);
            return (await response.json()) as {
                schemaVersion: number;
                platforms: string[];
                channels: DeskChannelRow[];
                presets?: DeskPublishPresetRow[];
            };
        },
        async publish(payload) {
            return readJson<DeskPublishResult>(
                await doFetch(`${base}/api/desk/publish`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async refreshBot(name) {
            return readJson<DeskChannelRow>(
                await doFetch(`${base}/api/desk/bots/${encodeURIComponent(name)}/refresh`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: '{}',
                }),
            );
        },
        async collectInbox() {
            const response = await doFetch(`${base}/api/desk/collect-inbox`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk inbox failed (${response.status})`);
            return (await response.json()) as {
                available: boolean;
                diagnostic?: string;
                items: { id: string; title: string; source: string; canonicalUrl: string | null }[];
            };
        },
        async item(id: string) {
            const response = await doFetch(`${base}/api/desk/items/${encodeURIComponent(id)}`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk item failed (${response.status})`);
            return (await response.json()) as {
                item: DeskState['items'][number];
                productions?: DeskProductionRow[];
                workflowRuns?: { runId: string; kind: string; status: string }[];
                publishSummary?: DeskPublishSummary;
                chat: readonly DeskChatMessage[];
                undo: readonly DeskUndoEntry[];
            };
        },
        async accounts() {
            const response = await doFetch(`${base}/api/desk/accounts`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk accounts failed (${response.status})`);
            return (await response.json()) as {
                accounts: {
                    id: string;
                    platform: string;
                    handle: string;
                    importer: string;
                    /** When the account row was last refreshed (the store column is `updated_at`). */
                    updatedAt: number;
                }[];
                posts: DeskAccountPostRow[];
            };
        },
        async readback() {
            const response = await doFetch(`${base}/api/desk/readback`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk readback failed (${response.status})`);
            return (await response.json()) as DeskReadbackState;
        },
        async updateReadback(payload) {
            return readJson<DeskReadbackUpdateResult>(
                await doFetch(`${base}/api/desk/readback`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async syncInsights(payload) {
            return readJson<DeskInsightsSyncResult>(
                await doFetch(`${base}/api/desk/insights/sync`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(payload),
                }),
            );
        },
        async runs(filter = {}) {
            const params = new URLSearchParams();
            if (filter.category !== undefined) params.set('category', filter.category);
            if (filter.status !== undefined) params.set('status', filter.status);
            if (filter.itemId !== undefined) params.set('itemId', filter.itemId);
            if (filter.limit !== undefined) params.set('limit', String(filter.limit));
            const query = params.toString();
            const response = await doFetch(`${base}/api/desk/runs${query === '' ? '' : `?${query}`}`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk runs failed (${response.status})`);
            return (await response.json()) as { runs: DeskRunSummary[] };
        },
        async runArtifacts(runId) {
            const response = await doFetch(`${base}/api/desk/runs/${encodeURIComponent(runId)}/artifacts`, {
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`desk run artifacts failed (${response.status})`);
            return (await response.json()) as DeskRunDetail;
        },
        async runArtifactFile(runId, file) {
            const response = await doFetch(
                `${base}/api/desk/runs/${encodeURIComponent(runId)}/artifacts?file=${encodeURIComponent(file)}`,
                { headers: { accept: 'application/json' } },
            );
            if (!response.ok) throw new Error(`desk run artifact failed (${response.status})`);
            return (await response.json()) as DeskArtifactContent;
        },
        async retryRun(runId, target) {
            return readJson<DeskRetryResponse>(
                await doFetch(`${base}/api/desk/runs/${encodeURIComponent(runId)}/retry`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', 'x-kk-action': '1' },
                    body: JSON.stringify(target === undefined ? {} : { target }),
                }),
            );
        },
    };
}
