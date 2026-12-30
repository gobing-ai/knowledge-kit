import { createHash } from 'node:crypto';
import { join, relative, resolve, sep } from 'node:path';
import type { ArtworkStatusEvidence } from '@gobing-ai/kk-board/contracts';
import { discoverAllPlugins, type PluginRecord } from '@gobing-ai/kk-core';
import { type DeskItemPatch, type DeskStore, openDeskStore } from '@gobing-ai/kk-store';
import type { BotInventoryEntry } from '@gobing-ai/publish-harness/browser';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { ZodType } from 'zod';
import { readArtworkStatus } from '../artwork-status';
import { readBotInventory } from '../desk/bot-inventory';
import {
    type ChannelProbeCache,
    collectChannelReadiness,
    collectPublishPresets,
    createChannelProbeCache,
    discoverPlatformIds,
    type PublishPresetRow,
} from '../desk/channels';
import { readCollectInbox } from '../desk/collect-inbox';
import {
    type DeskReadbackSources,
    readDeskConfig,
    readDeskReadback,
    resolveDeskReadback,
    writeDeskReadback,
    writeDeskRules,
    writeDeskStyles,
} from '../desk/config';
import { exportProduction } from '../desk/export';
import { type AdaptRunner, freezeDeskArticle } from '../desk/freeze';
import { harvestPublicUrl } from '../desk/harvest';
import {
    botReadbackImporter,
    type DeskAccountImporter,
    externalCliImporter,
    postsToStyleMaterial,
    syncAccount,
} from '../desk/importers';
import { importMetrics, learnRules, parseMetricsCsv } from '../desk/learn';
import { withDeskIdeaPersistence } from '../desk/markdown-store';
import { collectPresets } from '../desk/presets';
import type { ProduceRunners } from '../desk/produce';
import { COVER_FILENAME, deskImageWriter, produceArticle, produceImageItem } from '../desk/produce';
import { type PublishLauncher, publishDeskArticle } from '../desk/publish';
import { type QualityRunners, runQualityGates } from '../desk/quality';
import { probeDeskReadback, ReadbackSyncError, syncDeskReadback } from '../desk/readback-sync';
import type { ReviseRunners } from '../desk/revise';
import { applyRevision } from '../desk/revise';
import { resolveDeskIdeasRoot, safeArticleDir } from '../desk/roots';
import {
    classifyRetrySafety,
    type DeskRetrySafety,
    type DeskRunCategory,
    type DeskRunFilter,
    DeskRunInspectorError,
    type DeskRunStatus,
    inspectDeskRun,
    listDeskRuns,
    type RetryFetch,
    type RetryPublish,
    type RunInspectorDeps,
    readRunArtifact,
} from '../desk/run-inspector';
import {
    createSpurWorkflowRunner,
    launchDeskGeneration,
    type WorkflowLauncher,
    type WorkflowRunner,
} from '../desk/runs';
import {
    DeskAccountConnectSchema,
    DeskAccountExtractStyleSchema,
    DeskAccountRefreshSchema,
    DeskCaptureUrlSchema,
    DeskExportSchema,
    DeskFreezeSchema,
    DeskGenerateSchema,
    DeskInsightsImportSchema,
    DeskInsightsSyncSchema,
    DeskOpSchema,
    DeskProduceCancelSchema,
    DeskProduceSchema,
    DeskPromoteVideoSchema,
    DeskPublishSchema,
    DeskQualitySchema,
    DeskReadbackUpdateSchema,
    DeskRegenSchema,
    DeskReviseSchema,
    DeskRunContinueSchema,
    DeskRunRetrySchema,
    DeskStyleExtractSchema,
    DeskUndoSchema,
    DeskUploadSchema,
    MAX_DESK_BODY_BYTES,
} from '../desk/schemas';
import { latestCharacters, latestShots, renderStoryboard } from '../desk/storyboard';
import {
    composeVoicePrompt,
    extractStyleFromSamples,
    extractStyleFromUrl,
    resolveStyleCard,
    type StyleRunners,
} from '../desk/style-extract';
import { listDeskTemplates, pickDeskTemplate, renderDeskTemplate } from '../desk/templates';
import { DeskVideoHandoffError, promoteStoryboardToVideo } from '../desk/video-handoff';
import { resolvePackageRoot } from '../package-root';
import { ReceiptSchema } from '../publish-core';
import { BundleSchema, resolveBundlePath } from '../publish-matrix';

/**
 * Native Spur Board backend for `kk-desk` ("Media Desk", ADR-069 R11/R12).
 *
 * A PARALLEL route family: `/api/desk/*` is mounted beside `/api/wiki/*` in `reader.ts` and shares
 * that reader's Origin guard and `board.actions.enabled` switch. Nothing here touches the legacy
 * `IT Content` projection (`board/itc.ts`) — swarm cutover is a separate, gated task (G861).
 *
 * The action plane fails CLOSED. A POST reaches a handler only when all of these hold:
 * `board.actions.enabled` is true, the Origin (when present) is this Board's origin, `Host` and
 * `Origin` agree, and `X-KK-Action: 1` is set. Every body is then parsed by a strict Zod schema and
 * capped in size, so no unknown key can reach the store.
 */

/** A desk request handler: `null` means "not my route" so the reader can keep matching. */
export interface DeskBoardHandler {
    handleRequest(request: Request): Promise<Response | null>;
}

/** Where the desk handler reads and writes, plus its injectable seams. */
export interface DeskBoardOptions {
    /** Canonical project root (owns `<projectPath>/.works`). */
    projectPath: string;
    /** The resolved works root — `kk.db` sits here; `files/` and `articles/` live under `kk-desk/`. */
    worksDir: string;
    /** The resolved kk config file; durable style/rule cards live beside it (ADR-042). */
    configPath: string;
    /** The Board's own origin; requests from another origin are refused. */
    boardOrigin?: string;
    /** `board.actions.enabled` — false makes every mutation fail closed with 403. */
    allowActions: boolean;
    fs?: FileSystem;
    /** DNS resolver for the SSRF guard (the reader passes `resolveHostAddresses`). */
    resolveDns?: (host: string) => Promise<string[]>;
    /** fetch seam for URL harvesting; tests inject one. */
    fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
    /** Store opener seam; defaults to `openDeskStore` over `<worksDir>/kk.db` (folding a legacy `kk-desk/desk.db` in). */
    openStore?: (path: string) => Promise<DeskStore>;
    /**
     * Durable `desk-idea/v1` ideas root. Omitted, it resolves from `--desk-root` > `KK_DESK_ROOT` >
     * config `desk.root` > `~/kk-desk/ideas`; tests pass a temp dir so they never touch the
     * operator's own vault.
     */
    ideasRoot?: string;
    /**
     * Model and image seams for production, revision and style extraction. Absent means the route
     * answers 503 `desk.runner.unavailable` — the authoring workflow owns the real runners, and a
     * backend that invented its own would bypass the workflow contract (ADR-053).
     */
    runners?: {
        produce?: ProduceRunners;
        revise?: ReviseRunners;
        style?: StyleRunners;
        judge?: QualityRunners;
        adapt?: AdaptRunner;
    };
    /** The publish launcher; absent means `/api/desk/publish` answers 503. */
    publishLauncher?: PublishLauncher;
    /** The async generation launcher; absent means `/api/desk/generate` answers 503. */
    generationLauncher?: WorkflowLauncher;
    /**
     * The HITL resume seam (`POST /api/desk/runs/:runId/continue`). Defaults to
     * `spur workflow continue`; tests inject a fake so no child process runs.
     */
    workflowRunner?: WorkflowRunner;
    /** Safe publish retry seam (`POST /api/desk/runs/:runId/retry`); defaults to `publishLauncher`. */
    retryPublish?: RetryPublish;
    /** Safe bot-fetch retry seam (`POST /api/desk/runs/:runId/retry`); absent answers 503. */
    retryFetch?: RetryFetch;
    /** First-party account importer; defaults to the bot-readback adapter. */
    accountImporter?: DeskAccountImporter;
    /**
     * Named-browser-bot inventory for `GET /api/desk/channels`; defaults to the shipped
     * `listBots()`. Tests inject an inventory so no profile root is touched.
     */
    listBots?: () => Promise<readonly BotInventoryEntry[]>;
    /** Plugin readiness probe seam behind the channel catalog; defaults to `probePlugin`. */
    pluginCheck?: (plugin: PluginRecord) => Promise<{ ok: boolean; detail?: string }>;
    /** Probe cache TTL for the channel catalog; defaults to {@link CHANNEL_PROBE_TTL_MS}. */
    channelProbeTtlMs?: number;
    /** Home directory the preset catalog reads user overlays from; defaults to `$HOME`. */
    homeDir?: string;
    /** The opt-in external CLI, used only for accounts registered with `external-cli`. */
    externalCliBin?: string;
    externalCliArgs?: readonly string[];
}

/**
 * Decode one URL path segment.
 *
 * `decodeURIComponent` throws on a malformed escape, which would surface as an unhandled handler
 * rejection on an unauthenticated path; a `null` here becomes a 400 instead.
 */
function decodeSegment(raw: string): string | null {
    try {
        return decodeURIComponent(raw);
    } catch {
        return null;
    }
}

/**
 * How long a channel readiness probe stays usable (G867 R2).
 *
 * Studio reads the catalog on every visit, and a plugin `check` probe spawns a child process (some
 * drive a browser), so an uncached read would make the tab wait on every poll. Thirty seconds is
 * short enough that a fresh `kk bot login` shows up almost immediately, and the explicit refresh
 * route bypasses the cache anyway.
 */
export const CHANNEL_PROBE_TTL_MS = 30_000;

/** How many recent Bot Fetch runs `GET /api/desk/readback` projects for the Collectors panel. */
const RECENT_READBACK_RUNS = 10;

/** A named bot must be a single path segment: never a traversal, never an absolute path. */
const BOT_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/** The desk workbench's on-disk layout under the works root (ADR-042: disposable). */
export interface DeskPaths {
    root: string;
    /** The shared store (`<works>/kk.db`), not a desk-private file (ADR-069 amendment). */
    db: string;
    /** The pre-merge `<works>/kk-desk/desk.db`, folded in on first open. */
    legacyDb: string;
    files: string;
    articles: string;
    /** Isolated human-readable exports (never inside a frozen `articles/<slug>/` workspace). */
    exports: string;
}

/**
 * Resolve the desk workbench layout for a works root.
 *
 * @param worksDir - the resolved works root.
 */
export function deskPaths(worksDir: string): DeskPaths {
    const root = join(worksDir, 'kk-desk');
    return {
        root,
        db: join(worksDir, 'kk.db'),
        legacyDb: join(root, 'desk.db'),
        files: join(root, 'files'),
        articles: join(root, 'articles'),
        exports: join(root, 'exports'),
    };
}

function json(body: unknown, status = 200): Response {
    return Response.json(body, { status });
}

function refusal(code: string, message: string, status: number): Response {
    return json({ code, message }, status);
}

/** `http(s)` non-loopback URL, or undefined — the only kind safe to render as a receipt link. */
function safeReceiptUrl(raw: string | undefined): string | undefined {
    if (raw === undefined) return undefined;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]') {
            return undefined;
        }
        return raw;
    } catch {
        return undefined;
    }
}

/** One `4-publish/receipts/*.json` row on `GET /api/desk/items/:id`. */
export interface DeskReceiptSummary {
    key: string;
    target: string;
    plugin: string;
    profile: string;
    mode: 'draft' | 'live';
    status: 'succeeded' | 'failed' | 'uncertain';
    effect: 'none' | 'confirmed' | 'unknown';
    attemptId: string;
    publicUrlVerified: boolean;
    url?: string;
    error?: string;
    finishedAt?: string;
}

/** Frozen-bundle status and delivery receipts attached to `GET /api/desk/items/:id` (0560 R1b). */
export interface DeskPublishSummary {
    bundle: {
        exists: boolean;
        path?: string;
        sha256?: string;
        safetyStatus?: 'pass' | 'escalate' | 'exclude';
        variants: string[];
    };
    receipts: DeskReceiptSummary[];
    /** Artwork delivery status (task 0579); `unknown` when the legacy record is absent. */
    artwork: ArtworkStatusEvidence;
}

/** Read the frozen bundle (`4-publish/bundle.json`) and its validated delivery receipts. */
async function collectPublishSummary(fs: FileSystem, workDir: string): Promise<DeskPublishSummary> {
    const bundlePath = await resolveBundlePath(fs, workDir);
    const bundle: DeskPublishSummary['bundle'] = { exists: false, variants: [] };
    if (await fs.exists(bundlePath)) {
        bundle.exists = true;
        bundle.path = relative(workDir, bundlePath);
        try {
            const text = await fs.readFile(bundlePath);
            bundle.sha256 = createHash('sha256').update(text).digest('hex');
            const parsed = BundleSchema.safeParse(JSON.parse(text));
            if (parsed.success) {
                if (parsed.data.safety !== undefined) bundle.safetyStatus = parsed.data.safety.status;
                bundle.variants = Object.keys(parsed.data.variants);
            }
        } catch {
            // An unreadable bundle still reports its existence; details stay absent rather than throw.
        }
    }
    return { bundle, receipts: await readPublishReceipts(fs, workDir), artwork: await readArtworkStatus(fs, workDir) };
}

/** Every schema-valid `4-publish/receipts/*.json`, projected for the Publish Center receipts table. */
async function readPublishReceipts(fs: FileSystem, workDir: string): Promise<DeskReceiptSummary[]> {
    const dir = join(workDir, '4-publish', 'receipts');
    if (!(await fs.exists(dir))) return [];
    const names = (await fs.readDir(dir)).filter((name) => name.toLowerCase().endsWith('.json')).sort();
    const rows: DeskReceiptSummary[] = [];
    for (const name of names) {
        try {
            const parsed = ReceiptSchema.safeParse(JSON.parse(await fs.readFile(join(dir, name))));
            if (!parsed.success) continue;
            const receipt = parsed.data;
            const url = safeReceiptUrl(receipt.url);
            rows.push({
                key: name.slice(0, -'.json'.length),
                target: receipt.target ?? receipt.plugin,
                plugin: receipt.plugin,
                profile: receipt.profile,
                mode: receipt.mode,
                status: receipt.status,
                effect: receipt.effect,
                attemptId: receipt.attemptId,
                publicUrlVerified: receipt.publicUrlVerified === true,
                ...(url === undefined ? {} : { url }),
                ...(receipt.error === undefined ? {} : { error: receipt.error }),
                ...(receipt.finishedAt === undefined ? {} : { finishedAt: receipt.finishedAt }),
            });
        } catch {
            // Skip an unreadable receipt file; ReceiptSchema is the authority.
        }
    }
    return rows;
}

/** A file name safe to place under `files/<item>/`: no separators, no leading dot, no traversal. */
function safeFileName(name: string): string {
    const base = name.split('/').pop() ?? name;
    const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    return cleaned === '' ? 'upload.bin' : cleaned.slice(0, 120);
}

/**
 * Why a declared upload kind and the bytes disagree, or `null` when they agree (0511 R3).
 *
 * The operator declares `image`/`audio`/`text`; the bytes decide. Without this a `.png` upload could
 * be an HTML page served back through the jail with a spoofable content type, and a "text" note could
 * carry NULs that truncate every later read.
 */
function uploadBytesMismatch(kind: 'image' | 'audio' | 'text', bytes: Uint8Array): string | null {
    const startsWith = (...signature: number[]): boolean =>
        bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte);
    const ascii = (offset: number, text: string): boolean =>
        bytes.length >= offset + text.length &&
        [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
    if (kind === 'image') {
        const png = startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
        const jpeg = startsWith(0xff, 0xd8, 0xff);
        const gif = ascii(0, 'GIF87a') || ascii(0, 'GIF89a');
        const webp = ascii(0, 'RIFF') && ascii(8, 'WEBP');
        return png || jpeg || gif || webp ? null : 'kk.desk.upload.invalid: upload is not a PNG/JPEG/GIF/WebP image';
    }
    if (kind === 'audio') {
        const id3 = ascii(0, 'ID3');
        const mp3 = startsWith(0xff) && bytes.length > 1 && ((bytes[1] as number) & 0xe0) === 0xe0;
        const wav = ascii(0, 'RIFF') && ascii(8, 'WAVE');
        const ogg = ascii(0, 'OggS');
        const m4a = ascii(4, 'ftyp');
        return id3 || mp3 || wav || ogg || m4a
            ? null
            : 'kk.desk.upload.invalid: upload is not an MP3/WAV/Ogg/M4A audio file';
    }
    if (bytes.includes(0)) return 'kk.desk.upload.invalid: text upload contains NUL bytes';
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return 'kk.desk.upload.invalid: text upload is not valid UTF-8';
    }
    return null;
}

/**
 * Build the kk-desk Board handler.
 *
 * @param options - roots, security switches and test seams.
 */
export function createDeskBoardHandler(options: DeskBoardOptions): DeskBoardHandler {
    const fs = options.fs ?? createNodeFileSystem();
    /** The first-party importer, collecting through the operator's `desk/readback.json` (G867 R3). */
    const accountImporter = (): DeskAccountImporter =>
        options.accountImporter ?? botReadbackImporter({ loadSources: () => readDeskReadback(fs, options.configPath) });
    const paths = deskPaths(options.worksDir);
    /** The Run Inspector's read model over the same fs, store and allowlisted roots. */
    function runInspector(desk: DeskStore): RunInspectorDeps {
        return { fs, store: desk, worksDir: options.worksDir, projectPath: options.projectPath };
    }
    const ideasRoot =
        options.ideasRoot ?? resolveDeskIdeasRoot({ configPath: options.configPath, worksDir: options.worksDir });
    const openStore =
        options.openStore ??
        ((path: string) => openDeskStore({ path, legacyDeskDbPath: deskPaths(options.worksDir).legacyDb }));
    let storePromise: Promise<DeskStore> | null = null;

    async function store(): Promise<DeskStore> {
        if (storePromise === null) {
            storePromise = (async () => {
                await fs.ensureDir(paths.files);
                await fs.ensureDir(paths.articles);
                return withDeskIdeaPersistence(await openStore(paths.db), { ideasRoot, fs });
            })();
        }
        return storePromise;
    }

    /**
     * Drop the cached connection after a SQLite I/O error. A `kk.db` replaced under it (a restore, a
     * move away and back) fails every later statement until reopened (`SQLITE_IOERR_VNODE` on macOS).
     */
    async function dropStoreOn(error: unknown): Promise<boolean> {
        const code = (error as { code?: unknown } | null)?.code;
        if (typeof code !== 'string' || !code.startsWith('SQLITE_IOERR') || storePromise === null) return false;
        const stale = storePromise;
        storePromise = null;
        await (await stale).close().catch(() => undefined);
        return true;
    }

    /** Canonical path when the seam exposes `realPath` (symlinks resolved); the input otherwise. */
    function realPathOf(path: string): string {
        if (fs.realPath === undefined) return path;
        try {
            return fs.realPath(path);
        } catch {
            return path;
        }
    }

    /**
     * Resolve a request path against the desk jail. `escape` and `missing` are distinct on purpose:
     * a traversal attempt is a refusal (403), an absent file is a 404 — collapsing them would tell
     * the caller which of the two happened only by accident.
     */
    async function jailed(
        relative: string,
    ): Promise<{ ok: true; target: string } | { ok: false; reason: 'escape' | 'missing' }> {
        const candidate = resolve(paths.root, relative);
        const real = realPathOf(candidate);
        const roots = [resolve(paths.files), resolve(paths.articles)].map(realPathOf);
        const allowed = roots.some((root) => real === root || real.startsWith(`${root}${sep}`));
        if (!allowed) return { ok: false, reason: 'escape' };
        if (!(await fs.exists(real))) return { ok: false, reason: 'missing' };
        const stat = await fs.stat(real);
        if (stat === null || !stat.isFile()) return { ok: false, reason: 'missing' };
        return { ok: true, target: real };
    }

    function sameOrigin(request: Request, selfOrigin: string): boolean {
        const origin = request.headers.get('origin');
        if (origin !== null && origin !== selfOrigin) return false;
        const host = request.headers.get('host');
        if (origin !== null && host !== null) {
            try {
                if (new URL(origin).host !== host) return false;
            } catch {
                return false;
            }
        }
        return true;
    }

    // One probe cache per handler: Studio reads the catalog repeatedly, and a plugin `check` probe
    // spawns a child process (G867 R2).
    const channelProbes: ChannelProbeCache = createChannelProbeCache({
        ttlMs: options.channelProbeTtlMs ?? CHANNEL_PROBE_TTL_MS,
    });

    /** The manifest-driven channel catalog: every publish plugin plus `manual`, with readiness. */
    async function channelCatalog(): Promise<{
        schemaVersion: 1;
        platforms: string[];
        channels: Awaited<ReturnType<typeof collectChannelReadiness>>;
        presets: PublishPresetRow[];
    }> {
        const { plugins } = discoverAllPlugins();
        const packageRoot = await resolvePackageRoot(fs);
        const [channels, presets] = await Promise.all([
            collectChannelReadiness({
                plugins,
                listBots: options.listBots ?? readBotInventory,
                ...(options.pluginCheck === undefined ? {} : { pluginCheck: options.pluginCheck }),
                cache: channelProbes,
            }),
            collectPublishPresets(fs, options.projectPath, packageRoot),
        ]);
        return { schemaVersion: 1, platforms: discoverPlatformIds(plugins), channels, presets };
    }

    async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
        // Refuse an oversized payload from its declared length before buffering it — the post-read
        // check stays as the authority because `content-length` is absent on a chunked body.
        const declared = Number(request.headers.get('content-length') ?? '0');
        if (Number.isFinite(declared) && declared > MAX_DESK_BODY_BYTES) {
            return refusal('desk.body.too_large', 'Request payload exceeds the desk body limit', 413);
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > MAX_DESK_BODY_BYTES) {
            return refusal('desk.body.too_large', 'Request payload exceeds the desk body limit', 413);
        }
        if (raw.trim() === '') return {};
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return refusal('desk.body.invalid', 'Malformed JSON body', 400);
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            return refusal('desk.body.invalid', 'JSON object body required', 400);
        }
        return parsed as Record<string, unknown>;
    }

    function parse<T>(schema: ZodType<T>, body: unknown): T | Response {
        const result = schema.safeParse(body);
        if (result.success) return result.data;
        const issue = result.error.issues[0];
        const where = issue?.path.join('.') ?? '';
        return refusal(
            'desk.body.rejected',
            where === '' ? (issue?.message ?? 'body rejected') : `${where}: ${issue?.message ?? 'rejected'}`,
            400,
        );
    }

    function patchOf(input: {
        title?: string;
        body?: string;
        status?: DeskItemPatch['status'];
        stage?: string | null;
        tags?: string[];
        cover?: Record<string, unknown> | null;
        voiceCardId?: string | null;
        outputType?: DeskItemPatch['outputType'];
        templateId?: string | null;
        refs?: Record<string, unknown>[];
        targetChannels?: string[];
        scheduledAt?: string | null;
        publishedAt?: string | null;
    }): DeskItemPatch {
        const patch: DeskItemPatch = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.body !== undefined) patch.body = input.body;
        if (input.status !== undefined) patch.status = input.status;
        if (input.stage !== undefined) patch.stage = input.stage;
        if (input.tags !== undefined) patch.tagsJson = JSON.stringify(input.tags);
        if (input.cover !== undefined) patch.coverJson = input.cover === null ? null : JSON.stringify(input.cover);
        if (input.voiceCardId !== undefined) patch.voiceCardId = input.voiceCardId;
        if (input.outputType !== undefined) patch.outputType = input.outputType;
        if (input.templateId !== undefined) patch.templateId = input.templateId;
        if (input.refs !== undefined) patch.refsJson = JSON.stringify(input.refs);
        if (input.targetChannels !== undefined) patch.targetChannelsJson = JSON.stringify(input.targetChannels);
        if (input.scheduledAt !== undefined) patch.scheduledAt = input.scheduledAt;
        if (input.publishedAt !== undefined) patch.publishedAt = input.publishedAt;
        return patch;
    }

    /** Read `readback.json`, reporting a malformed file as data instead of failing the GET route. */
    async function safeReadSources(): Promise<{ sources: DeskReadbackSources; configError?: string }> {
        try {
            return { sources: await readDeskReadback(fs, options.configPath) };
        } catch (error) {
            return { sources: {}, configError: error instanceof Error ? error.message : String(error) };
        }
    }

    async function readOnly(request: Request, path: string): Promise<Response | null> {
        if (path === '/api/desk/state') {
            const desk = await store();
            const config = await readDeskConfig(fs, options.configPath);
            return json({
                schemaVersion: 1,
                actionsEnabled: options.allowActions,
                items: await desk.listItems(),
                styles: config.styles,
                rules: config.rules,
                metrics: await desk.listMetrics(),
            });
        }
        if (path === '/api/desk/items') return json({ items: await (await store()).listItems() });
        const itemMatch = /^\/api\/desk\/items\/([^/]+)$/.exec(path);
        if (itemMatch !== null) {
            const id = decodeSegment(itemMatch[1] ?? '');
            if (id === null) return refusal('desk.path.invalid', 'Malformed item id', 400);
            const desk = await store();
            const item = await desk.getItem(id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${id}'`, 404);
            const productions = await desk.listProductions(id);
            const workDir = safeArticleDir(paths.articles, item.slug === '' ? item.id : item.slug);
            return json({
                item,
                chat: await desk.listChat(id),
                productions,
                publishSummary: await collectPublishSummary(fs, workDir),
                // The async handoff's read half (G866 R4): every launched run with the status the desk
                // itself recorded, so the item detail never blocks the HTTP handler on a Spur call.
                workflowRuns: productions
                    .filter((production) => production.workflowRunId !== null)
                    .map((production) => ({
                        runId: production.workflowRunId as string,
                        kind: production.kind,
                        status: production.status,
                    })),
                undo: await desk.listUndo(id),
            });
        }
        if (path === '/api/desk/templates') {
            const templates = await listDeskTemplates(fs, options.configPath);
            return json({
                templates: templates.map(({ id, outputType, name, builtin }) => ({ id, outputType, name, builtin })),
            });
        }
        if (path === '/api/desk/collect-inbox') {
            return json(await readCollectInbox({ projectPath: options.projectPath, configPath: options.configPath }));
        }
        if (path === '/api/desk/insights') return json({ metrics: await (await store()).listMetrics() });
        if (path === '/api/desk/accounts') {
            const desk = await store();
            return json({ accounts: await desk.listAccounts(), posts: await desk.listAccountPosts() });
        }
        if (path === '/api/desk/readback') {
            const desk = await store();
            const read = await safeReadSources();
            const bots = await (options.listBots ?? readBotInventory)();
            const recentRuns = await listDeskRuns(runInspector(desk), {
                category: 'fetch',
                limit: RECENT_READBACK_RUNS,
            });
            return json({
                sources: read.sources,
                bots,
                accounts: await desk.listAccounts(),
                recentRuns,
                ...(read.configError === undefined ? {} : { configError: read.configError }),
            });
        }
        if (path === '/api/desk/channels') return json(await channelCatalog());
        if (path === '/api/desk/presets') {
            // Read-only projection: directory names only, no plugin import, no provider call (G868 R5).
            const packageRoot = await resolvePackageRoot();
            const catalog = await collectPresets({
                packageRoot,
                home: options.homeDir ?? process.env.HOME ?? '',
                fs,
            });
            return json({ schemaVersion: 1, ...catalog });
        }
        if (path.startsWith('/api/desk/files/')) {
            const relative = decodeURIComponent(path.slice('/api/desk/files/'.length));
            if (relative === '' || relative.includes('..')) {
                return refusal('desk.file.refused', 'Invalid media path', 400);
            }
            // `files/<item>/<name>` is the documented URL; an `articles/...` prefix serves the
            // frozen/exported workspace through the same realpath jail (0511 R3).
            const resolved = await jailed(relative.startsWith('articles/') ? relative : join('files', relative));
            if (!resolved.ok) {
                return resolved.reason === 'escape'
                    ? refusal('desk.file.refused', 'Media path escapes the desk root', 403)
                    : refusal('desk.file.missing', 'No such desk media file', 404);
            }
            const bytes = await Bun.file(resolved.target).arrayBuffer();
            return new Response(bytes, {
                status: 200,
                headers: {
                    'content-type': contentTypeOf(resolved.target),
                    'cache-control': 'no-store',
                    'content-security-policy': "default-src 'none'; sandbox",
                    'x-content-type-options': 'nosniff',
                },
            });
        }
        if (path === '/api/desk/runs') {
            const filter = parseRunFilter(new URL(request.url).searchParams);
            if (filter instanceof Response) return filter;
            return json({ runs: await listDeskRuns(runInspector(await store()), filter) });
        }
        const artifactsMatch = /^\/api\/desk\/runs\/([^/]+)\/artifacts$/.exec(path);
        if (artifactsMatch !== null) {
            const runId = decodeSegment(artifactsMatch[1] ?? '');
            if (runId === null) return refusal('desk.path.invalid', 'Malformed run id', 400);
            const file = new URL(request.url).searchParams.get('file');
            const deps = runInspector(await store());
            try {
                return json(
                    file === null ? await inspectDeskRun(deps, runId) : await readRunArtifact(deps, runId, file),
                );
            } catch (error) {
                if (error instanceof DeskRunInspectorError) return refusal(error.code, error.message, error.status);
                throw error;
            }
        }
        return null;
    }

    /** Resolve the importer an account-connect request names from server config only, never HTTP bin/args. */
    function importerFor(request: { importer: 'bot-readback' | 'external-cli' }): DeskAccountImporter | null {
        if (request.importer === 'bot-readback') return accountImporter();
        if (
            options.externalCliBin === undefined ||
            options.externalCliBin.trim() === '' ||
            options.externalCliArgs === undefined ||
            options.externalCliArgs.length === 0
        ) {
            return null;
        }
        return externalCliImporter({ bin: options.externalCliBin, args: options.externalCliArgs });
    }

    /** Attachment, so `noUnusedParameters` never forces the handler off the request shape. */
    function contentTypeOf(path: string): string {
        const ext = path.toLowerCase().split('.').pop() ?? '';
        const known: Record<string, string> = {
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            webp: 'image/webp',
            gif: 'image/gif',
            svg: 'image/svg+xml',
            mp3: 'audio/mpeg',
            wav: 'audio/wav',
            m4a: 'audio/mp4',
            md: 'text/markdown; charset=utf-8',
            txt: 'text/plain; charset=utf-8',
            json: 'application/json; charset=utf-8',
        };
        return known[ext] ?? 'application/octet-stream';
    }

    async function writeAction(request: Request, path: string): Promise<Response> {
        if (!options.allowActions) {
            return refusal('desk.action.disabled', 'Desk actions are disabled (board.actions.enabled is false)', 403);
        }
        const body = await readBody(request);
        if (body instanceof Response) return body;

        if (path === '/api/desk/ops') {
            const op = parse(DeskOpSchema, body);
            if (op instanceof Response) return op;
            const desk = await store();
            switch (op.op) {
                case 'item.create': {
                    const outputType = op.outputType ?? 'article';
                    // A new item starts from its format's template unless the caller supplied a body:
                    // the six output types must land with the structure their producers expect (0513).
                    let body = op.body;
                    if (body === undefined) {
                        const templates = await listDeskTemplates(fs, options.configPath);
                        const template = pickDeskTemplate(templates, outputType, op.templateId);
                        body = renderDeskTemplate(template.body, { title: op.title });
                    }
                    const item = await desk.createItem({
                        ...(op.title === undefined ? {} : { title: op.title }),
                        ...(body === undefined ? {} : { body }),
                        ...(op.tags === undefined ? {} : { tagsJson: JSON.stringify(op.tags) }),
                        ...(op.slug === undefined ? {} : { slug: op.slug }),
                        outputType,
                        ...(op.templateId === undefined ? {} : { templateId: op.templateId }),
                        ...(op.refs === undefined ? {} : { refsJson: JSON.stringify(op.refs) }),
                        ...(op.targetChannels === undefined
                            ? {}
                            : { targetChannelsJson: JSON.stringify(op.targetChannels) }),
                        ...(op.scheduledAt === undefined ? {} : { scheduledAt: op.scheduledAt }),
                    });
                    return json({ item }, 201);
                }
                case 'item.delete': {
                    const deleted = await desk.deleteItem(op.id);
                    if (!deleted) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    return json({ deleted: true, id: op.id });
                }
                case 'item.update': {
                    const item = await desk.updateItem(op.id, patchOf(op.patch));
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    return json({ item });
                }
                case 'item.chat': {
                    const item = await desk.getItem(op.id);
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    const turn = await desk.appendChat({
                        itemId: op.id,
                        role: 'user',
                        body: op.quote === undefined ? op.message : `${op.message}\n\n> ${op.quote}`,
                    });
                    return json({ turn }, 201);
                }
                case 'production.start': {
                    const item = await desk.getItem(op.id);
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    return json({ production: await desk.createProduction(op.id, op.kind) }, 202);
                }
                case 'metric.upsert': {
                    const metric = await desk.upsertMetric({
                        ...(op.itemId === undefined ? {} : { itemId: op.itemId }),
                        platform: op.platform,
                        day: op.day,
                        ...(op.views === undefined ? {} : { views: op.views }),
                        ...(op.likes === undefined ? {} : { likes: op.likes }),
                        ...(op.comments === undefined ? {} : { comments: op.comments }),
                        ...(op.shares === undefined ? {} : { shares: op.shares }),
                    });
                    return json({ metric }, 201);
                }
                case 'rule.upsert': {
                    // The durable half of the desk config owns rules; the panel never writes files.
                    const current = await readDeskConfig(fs, options.configPath);
                    const id = op.id ?? `rule-${Date.now().toString(36)}`;
                    const next = current.rules.some((rule) => rule.id === id)
                        ? current.rules.map((rule) =>
                              rule.id === id ? { id, text: op.text, active: op.active } : rule,
                          )
                        : [...current.rules, { id, text: op.text, active: op.active }];
                    await writeDeskRules(fs, options.configPath, next);
                    return json({ rules: next });
                }
                case 'rule.delete': {
                    const current = await readDeskConfig(fs, options.configPath);
                    if (!current.rules.some((rule) => rule.id === op.id)) {
                        return refusal('desk.rule.unknown', `Unknown rule '${op.id}'`, 400);
                    }
                    const next = current.rules.filter((rule) => rule.id !== op.id);
                    await writeDeskRules(fs, options.configPath, next);
                    return json({ rules: next });
                }
                case 'style.upsert': {
                    const current = await readDeskConfig(fs, options.configPath);
                    // Only OPERATOR cards are writable: a shipped preset lives in code and a config
                    // entry that shadowed it would silently win on the next read.
                    const shadowed = current.styles.find((card) => card.builtin && card.id === op.id);
                    if (op.id !== undefined && shadowed !== undefined) {
                        return refusal(
                            'desk.style.builtin',
                            'A shipped style preset cannot be edited — create a card',
                            400,
                        );
                    }
                    const id = op.id ?? `card-${Date.now().toString(36)}`;
                    const card = {
                        id,
                        name: op.name,
                        locale: op.locale,
                        tone: op.tone,
                        directives: [...op.directives],
                        // Operator cards are never `builtin`; the flag is what keeps a shipped preset
                        // immutable and marks this one editable on the next read.
                        builtin: false,
                    };
                    const userCards = current.styles.filter((entry) => !entry.builtin);
                    const next = userCards.some((entry) => entry.id === id)
                        ? userCards.map((entry) => (entry.id === id ? card : entry))
                        : [...userCards, card];
                    await writeDeskStyles(fs, options.configPath, next);
                    const catalog = await readDeskConfig(fs, options.configPath);
                    return json({ styles: catalog.styles });
                }
                case 'style.delete': {
                    const current = await readDeskConfig(fs, options.configPath);
                    const card = current.styles.find((entry) => entry.id === op.id);
                    if (card === undefined) return refusal('desk.style.unknown', `Unknown style card '${op.id}'`, 400);
                    if (card.builtin) {
                        return refusal('desk.style.builtin', 'A shipped style preset cannot be deleted', 400);
                    }
                    const next = current.styles.filter((entry) => !entry.builtin && entry.id !== op.id);
                    await writeDeskStyles(fs, options.configPath, next);
                    const catalog = await readDeskConfig(fs, options.configPath);
                    return json({ styles: catalog.styles });
                }
            }
        }

        if (path === '/api/desk/undo') {
            const request2 = parse(DeskUndoSchema, body);
            if (request2 instanceof Response) return request2;
            const result = await (await store()).revert(
                request2.id,
                request2.seq === undefined ? undefined : request2.seq,
            );
            if (result.reason === 'missing') return refusal('desk.undo.missing', 'No matching undo entry', 404);
            return json({ reverted: result.reverted, reason: result.reason });
        }

        if (path === '/api/desk/capture-url') {
            const capture = parse(DeskCaptureUrlSchema, body);
            if (capture instanceof Response) return capture;
            let harvested: Awaited<ReturnType<typeof harvestPublicUrl>>;
            try {
                harvested = await harvestPublicUrl(capture.url, {
                    ...(options.resolveDns === undefined ? {} : { resolveDns: options.resolveDns }),
                    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
                });
            } catch (error) {
                return refusal('desk.url.refused', error instanceof Error ? error.message : String(error), 400);
            }
            const desk = await store();
            const outputType = capture.outputType ?? 'article';
            const item = await desk.createItem({
                title: capture.title ?? firstLine(harvested.text) ?? harvested.url,
                body: harvested.text,
                outputType,
                ...(capture.templateId === undefined ? {} : { templateId: capture.templateId }),
            });
            return json(
                { item, harvest: { url: harvested.url, bytes: harvested.bytes, truncated: harvested.truncated } },
                201,
            );
        }

        if (path === '/api/desk/upload') {
            const upload = parse(DeskUploadSchema, body);
            if (upload instanceof Response) return upload;
            const desk = await store();
            const item = await desk.getItem(upload.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${upload.id}'`, 404);
            const bytes = Buffer.from(upload.dataBase64, 'base64');
            if (bytes.byteLength > MAX_DESK_BODY_BYTES) {
                return refusal('desk.upload.too_large', 'Upload exceeds the desk size limit', 413);
            }
            const mismatch = uploadBytesMismatch(upload.kind, bytes);
            if (mismatch !== null) return refusal('desk.upload.invalid', mismatch, 400);
            const dirName = item.id.replace(/[^A-Za-z0-9_-]/g, '_');
            const itemDir = join(paths.files, dirName);
            await fs.ensureDir(itemDir);
            const fileName = safeFileName(upload.name);
            const target = join(itemDir, fileName);
            // The FileSystem seam is text-only, so binary bytes go through Bun's file handle.
            await Bun.file(target).write(bytes);
            return json({ path: `files/${dirName}/${fileName}`, bytes: bytes.byteLength }, 201);
        }

        if (path === '/api/desk/produce') {
            const request = parse(DeskProduceSchema, body);
            if (request instanceof Response) return request;
            const runners = options.runners?.produce;
            if (runners === undefined)
                return refusal('desk.runner.unavailable', 'No production runner is configured', 503);
            const desk = await store();
            const item = await desk.getItem(request.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${request.id}'`, 404);
            const config = await readDeskConfig(fs, options.configPath);
            const card =
                request.styleId === undefined
                    ? undefined
                    : await resolveStyleCard(fs, options.configPath, request.styleId);
            const voice =
                card === undefined
                    ? composeVoicePrompt(
                          {
                              id: 'none',
                              name: 'No style card',
                              locale: 'zh-CN',
                              tone: '',
                              directives: [],
                              builtin: false,
                          },
                          config.rules,
                          request.reference,
                      )
                    : composeVoicePrompt(card, config.rules, request.reference);
            const wantsImage = request.mode === 'image' || (request.mode === undefined && item.outputType === 'image');
            if (wantsImage) {
                try {
                    const result = await produceImageItem(desk, {
                        itemId: request.id,
                        runners,
                        ...(request.imageJob === undefined ? {} : { imageJob: request.imageJob }),
                        saveImage: deskImageWriter(paths.files, fs),
                    });
                    return json({ productionId: result.productionId, mode: 'image', images: result.images });
                } catch (error) {
                    return refusal('desk.produce.failed', error instanceof Error ? error.message : String(error), 400);
                }
            }
            const modeHint =
                request.mode === 'script-storyboard'
                    ? `\n\nProduction mode: script-storyboard${request.shots === undefined ? '' : ` (${request.shots} shots)`}.`
                    : '';
            try {
                const result = await produceArticle(desk, {
                    itemId: request.id,
                    voice: `${voice.prompt}${modeHint}`.trim(),
                    runners,
                    ...(request.concurrency === undefined ? {} : { concurrency: request.concurrency }),
                    saveImage: deskImageWriter(paths.files, fs),
                });
                return json({
                    productionId: result.productionId,
                    mode: result.mode,
                    plan: result.plan,
                    images: result.images,
                });
            } catch (error) {
                return refusal('desk.produce.failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/produce/cancel') {
            const request = parse(DeskProduceCancelSchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            const item = await desk.getItem(request.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${request.id}'`, 404);
            const active = (await desk.listProductions(request.id)).filter(
                (prod) => prod.status === 'queued' || prod.status === 'running',
            );
            for (const prod of active) {
                await desk.completeProduction(prod.id, JSON.stringify({ cancelled: true }));
            }
            return json({ cancelled: active.length, ids: active.map((prod) => prod.id) });
        }

        if (path === '/api/desk/produce/regen') {
            const request = parse(DeskRegenSchema, body);
            if (request instanceof Response) return request;
            const runners = options.runners?.produce;
            if (runners === undefined) return refusal('desk.runner.unavailable', 'No image runner is configured', 503);
            const desk = await store();
            const item = await desk.getItem(request.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${request.id}'`, 404);

            // Storyboard: one shot re-renders against the production's locked characters sheet, so a
            // revised frame still belongs to the same film (task 0501 R3).
            if (request.target === 'shot') {
                if (request.index === undefined) {
                    return refusal('desk.regen.invalid', 'target shot needs `index`', 400);
                }
                const shots = await latestShots(desk, request.id);
                const shot = shots.find((row) => row.no === request.index);
                if (shot === undefined) {
                    return refusal('desk.shot.unknown', `No shot ${request.index} on this item`, 404);
                }
                const characters = await latestCharacters(desk, request.id);
                const rendered = await renderStoryboard(desk, {
                    itemId: request.id,
                    characters,
                    shots: [
                        {
                            no: shot.no,
                            shot: shot.shot,
                            visual: shot.visual,
                            voice: shot.voice,
                            seconds: shot.seconds,
                            prompt: shot.prompt,
                        },
                    ],
                    runner: { image: (input) => runners.image(input) },
                    saveImage: deskImageWriter(paths.files, fs),
                    only: [shot.no],
                });
                return json({ regenerated: shot.src, index: shot.no, rendered: rendered.rendered }, 202);
            }

            // Per-asset regen (0558): re-render ONE named rendered asset in place with the job its
            // producing production recorded, so a card series or figure strip never rewrites its first file.
            if (request.target === 'asset') {
                const filename = request.filename ?? '';
                if (filename === '' || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
                    return refusal('desk.regen.invalid', 'target asset needs a plain `filename`', 400);
                }
                const recorded = recordedImageJob(await desk.listProductions(request.id), filename);
                if (recorded === null) {
                    return refusal('desk.image.unknown', `No recorded asset '${filename}'`, 404);
                }
                const prompt = request.prompt ?? (recorded.prompt === undefined ? item.title : recorded.prompt);
                if (prompt.trim() === '') {
                    return refusal('desk.regen.invalid', 'target asset needs a prompt or a non-empty title', 400);
                }
                const kind = recorded.kind ?? 'illustration';
                const format = request.format ?? recorded.format;
                const style = request.style ?? recorded.style;
                let bytes: Uint8Array;
                try {
                    bytes = await runners.image({
                        prompt,
                        filename,
                        // A `cards` card renders through the illustration job (image-gen has no card branch).
                        job: kind === 'cards' ? 'illustration' : kind,
                        ...(format === undefined ? {} : { format }),
                        ...(style === undefined ? {} : { style }),
                    });
                } catch (error) {
                    return refusal('desk.produce.failed', error instanceof Error ? error.message : String(error), 400);
                }
                await deskImageWriter(paths.files, fs)(request.id, { filename, bytes });
                const production = await desk.createProduction(request.id, 'image', 'image');
                await desk.completeProduction(
                    production.id,
                    JSON.stringify({
                        job: {
                            kind,
                            prompt,
                            ...(format === undefined ? {} : { format }),
                            ...(style === undefined ? {} : { style }),
                        },
                        images: [filename],
                    }),
                );
                return json({ regenerated: filename, target: 'asset', prompt }, 202);
            }

            // Cover regen (0558 R3): one fresh cover image at the cover writer's own filename, prompted
            // by the request override, else the item's stored cover prompt, else its title. Presets come
            // from the request, else the recorded cover job, else the stored coverJson, so a re-render
            // from Image Studio never drops the picked format/style (review #1b P3).
            if (request.target === 'cover') {
                const stored = parseCover(item.coverJson).cover.trim();
                const prompt = request.prompt ?? (stored === '' ? item.title : stored);
                if (prompt.trim() === '') {
                    return refusal('desk.regen.invalid', 'target cover needs a prompt or a non-empty title', 400);
                }
                const existing = parseCoverRecord(item.coverJson);
                const recorded = recordedImageJob(await desk.listProductions(request.id), COVER_FILENAME);
                const format =
                    request.format ??
                    recorded?.format ??
                    (typeof existing.format === 'string' && existing.format !== '' ? existing.format : undefined);
                const style =
                    request.style ??
                    recorded?.style ??
                    (typeof existing.style === 'string' && existing.style !== '' ? existing.style : undefined);
                let bytes: Uint8Array;
                try {
                    bytes = await runners.image({
                        prompt,
                        filename: COVER_FILENAME,
                        job: 'cover',
                        ...(format === undefined ? {} : { format }),
                        ...(style === undefined ? {} : { style }),
                    });
                } catch (error) {
                    return refusal('desk.produce.failed', error instanceof Error ? error.message : String(error), 400);
                }
                await deskImageWriter(paths.files, fs)(request.id, { filename: COVER_FILENAME, bytes });
                // 0558: a regenerated cover must be visible to the compositor and auditable, so persist
                // the prompt + filename on coverJson and record the `cover` production row.
                const production = await desk.createProduction(request.id, 'cover');
                await desk.updateItem(
                    request.id,
                    {
                        coverJson: JSON.stringify({
                            ...existing,
                            cover: prompt,
                            coverFilename: COVER_FILENAME,
                            ...(format === undefined ? {} : { format }),
                            ...(style === undefined ? {} : { style }),
                        }),
                    },
                    { recordUndo: false },
                );
                await desk.completeProduction(
                    production.id,
                    JSON.stringify({
                        job: {
                            kind: 'cover',
                            prompt,
                            ...(format === undefined ? {} : { format }),
                            ...(style === undefined ? {} : { style }),
                        },
                        images: [COVER_FILENAME],
                    }),
                );
                return json({ regenerated: COVER_FILENAME, target: 'cover', prompt }, 202);
            }

            if (request.anchor === undefined) {
                return refusal('desk.regen.invalid', 'target figure needs `anchor`', 400);
            }
            const cover = parseCover(item.coverJson);
            const index = cover.images.findIndex((image) => image.anchor === request.anchor);
            if (index < 0) return refusal('desk.image.unknown', `No figure anchored to '${request.anchor}'`, 404);
            const figure = cover.images[index] as {
                anchor: string;
                caption: string;
                filename: string;
                prompt?: string;
            };
            const bytes = await runners.image({ prompt: figure.prompt ?? figure.caption, filename: figure.filename });
            await deskImageWriter(paths.files, fs)(request.id, { filename: figure.filename, bytes });
            return json({ regenerated: figure.filename, anchor: figure.anchor }, 202);
        }

        if (path === '/api/desk/revise') {
            const request = parse(DeskReviseSchema, body);
            if (request instanceof Response) return request;
            const runners = options.runners?.revise;
            if (runners === undefined)
                return refusal('desk.runner.unavailable', 'No revision runner is configured', 503);
            const desk = await store();
            const item = await desk.getItem(request.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${request.id}'`, 404);
            try {
                const result = await applyRevision(desk, {
                    itemId: request.id,
                    message: request.message,
                    ...(request.quote === undefined ? {} : { quote: request.quote }),
                    runners,
                    saveImage: deskImageWriter(paths.files, fs),
                    renderShots: async ({ itemId, changes }) => {
                        // One image seam: a revision may only carry the text runner, so fall back to
                        // the production runner's image before declaring "no renderer".
                        const image = runners.image ?? options.runners?.produce?.image;
                        if (image === undefined) return [];
                        const render = image;
                        const shots = await latestShots(desk, itemId);
                        const characters = await latestCharacters(desk, itemId);
                        if (characters === '' || shots.length === 0) return [];
                        const wanted = new Set(changes.map((change) => change.no));
                        const next = shots
                            .filter((shot) => wanted.has(shot.no))
                            .map((shot) => ({
                                no: shot.no,
                                shot: shot.shot,
                                visual: shot.visual,
                                voice: shot.voice,
                                seconds: shot.seconds,
                                prompt: changes.find((change) => change.no === shot.no)?.prompt ?? shot.prompt,
                            }));
                        if (next.length === 0) return [];
                        const rendered = await renderStoryboard(desk, {
                            itemId,
                            characters,
                            shots: next,
                            runner: { image: (input) => render(input) },
                            saveImage: deskImageWriter(paths.files, fs),
                            only: next.map((shot) => shot.no),
                        });
                        return rendered.rendered;
                    },
                });
                return json(result);
            } catch (error) {
                return refusal('desk.revise.failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/export') {
            const request = parse(DeskExportSchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            const item = await desk.getItem(request.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${request.id}'`, 404);
            const outDir = safeArticleDir(paths.exports, item.slug === '' ? request.id : item.slug);
            const figuresDir = join(paths.files, request.id.replace(/[^A-Za-z0-9_-]/g, '_'));
            try {
                const result = await exportProduction(desk, { itemId: request.id, outDir, figuresDir, fs });
                return json({ outDir: result.outDir, files: result.files, backedUp: result.backedUp });
            } catch (error) {
                return refusal('desk.export.refused', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/style/extract') {
            const request = parse(DeskStyleExtractSchema, body);
            if (request instanceof Response) return request;
            // A request that cannot describe an extraction is refused on its own merits, before the
            // runner question: 400 tells the caller what to fix, 503 would only say "try later".
            if (request.url === undefined && request.samples === undefined) {
                return refusal('desk.style.invalid', 'Supply either a url or samples', 400);
            }
            const runners = options.runners?.style;
            if (runners === undefined) return refusal('desk.runner.unavailable', 'No style runner is configured', 503);
            try {
                const card =
                    request.url !== undefined
                        ? await extractStyleFromUrl(request.url, {
                              fs,
                              configPath: options.configPath,
                              runners,
                              ...(request.locale === undefined ? {} : { locale: request.locale }),
                              ...(options.resolveDns === undefined ? {} : { resolveDns: options.resolveDns }),
                              ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
                          })
                        : await extractStyleFromSamples(request.samples ?? [], {
                              fs,
                              configPath: options.configPath,
                              runners,
                              ...(request.locale === undefined ? {} : { locale: request.locale }),
                          });
                return json({ card }, 201);
            } catch (error) {
                return refusal('desk.style.failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/accounts/connect') {
            const request = parse(DeskAccountConnectSchema, body);
            if (request instanceof Response) return request;
            const importer = importerFor(request);
            if (importer === null) {
                return refusal(
                    'desk.importer.unconfigured',
                    'external-cli importer is not configured on the server',
                    400,
                );
            }
            const desk = await store();
            const account = await desk.upsertAccount({
                platform: request.platform,
                handle: request.handle,
                importer: importer.id,
            });
            const probe = await importer.probe(request.platform);
            return json(
                { account, available: probe.available, ...(probe.reason ? { reason: probe.reason } : {}) },
                201,
            );
        }

        if (path === '/api/desk/accounts/refresh') {
            const request = parse(DeskAccountRefreshSchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            const accounts = await desk.listAccounts();
            const account = accounts.find((row) => row.id === request.accountId);
            if (account === undefined) return refusal('desk.account.unknown', 'Unknown account', 404);
            const isExternal = account.importer === 'external-cli' || account.importer.startsWith('external-cli:');
            const importer = isExternal
                ? externalCliImporter({ bin: options.externalCliBin ?? '', args: options.externalCliArgs ?? [] })
                : accountImporter();
            try {
                const result = await syncAccount(desk, {
                    importer,
                    platform: account.platform,
                    handle: account.handle,
                });
                return json(result, result.available ? 200 : 202);
            } catch (error) {
                return refusal('desk.account.sync_failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/accounts/extract-style') {
            const request = parse(DeskAccountExtractStyleSchema, body);
            if (request instanceof Response) return request;
            const runners = options.runners?.style;
            if (runners === undefined) return refusal('desk.runner.unavailable', 'No style runner is configured', 503);
            const desk = await store();
            const account = (await desk.listAccounts()).find((row) => row.id === request.accountId);
            if (account === undefined) return refusal('desk.account.unknown', 'Unknown account', 404);
            const material = await postsToStyleMaterial(desk, request.accountId, request.limit ?? 5);
            if (material.samples.length === 0) {
                return refusal('desk.account.empty', 'No imported posts with a body to learn from', 409);
            }
            try {
                const card = await extractStyleFromSamples(material.samples, {
                    fs,
                    configPath: options.configPath,
                    runners,
                });
                return json({ card, samples: material.samples.length }, 201);
            } catch (error) {
                return refusal('desk.style.failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/insights/import') {
            const request = parse(DeskInsightsImportSchema, body);
            if (request instanceof Response) return request;
            let metrics: ReturnType<typeof parseMetricsCsv>;
            try {
                metrics = parseMetricsCsv(request.csv);
            } catch (error) {
                return refusal('desk.metrics.invalid', error instanceof Error ? error.message : String(error), 400);
            }
            const result = await importMetrics(await store(), metrics);
            return json(result, 201);
        }

        if (path === '/api/desk/readback') {
            const request = parse(DeskReadbackUpdateSchema, body);
            if (request instanceof Response) return request;
            const candidate: DeskReadbackSources = {
                ...(request.botProfiles === undefined ? {} : { botProfiles: request.botProfiles }),
                ...(request.plans === undefined ? {} : { plans: request.plans }),
                ...(request.endpoints === undefined ? {} : { endpoints: request.endpoints }),
                ...(request.cadence === undefined ? {} : { cadence: request.cadence }),
            };
            let sources: DeskReadbackSources;
            const probeOnly = request.probeOnly === true;
            try {
                // Test Probe validates the candidate only; a save persists it and then probes the saved map.
                sources = probeOnly
                    ? resolveDeskReadback(options.configPath, candidate)
                    : await writeDeskReadback(fs, options.configPath, candidate);
            } catch (error) {
                return refusal('desk.readback.invalid', error instanceof Error ? error.message : String(error), 400);
            }
            const probe = await probeDeskReadback({
                importer: botReadbackImporter({
                    ...sources,
                    ...(options.listBots === undefined ? {} : { listBots: options.listBots }),
                }),
                ...(request.platform === undefined ? {} : { platform: request.platform }),
            });
            return json(probeOnly ? { saved: false, probe } : { saved: true, sources, probe });
        }

        if (path === '/api/desk/insights/sync') {
            const request = parse(DeskInsightsSyncSchema, body);
            if (request instanceof Response) return request;
            try {
                const result = await syncDeskReadback({
                    store: await store(),
                    worksDir: options.worksDir,
                    fs,
                    importer: accountImporter(),
                    ...(request.all === undefined ? {} : { all: request.all }),
                    ...(request.platform === undefined ? {} : { platform: request.platform }),
                    ...(request.handle === undefined ? {} : { handle: request.handle }),
                });
                return json(result);
            } catch (error) {
                if (error instanceof ReadbackSyncError) return refusal(error.code, error.message, 400);
                return refusal(
                    'desk.readback.sync_failed',
                    error instanceof Error ? error.message : String(error),
                    400,
                );
            }
        }

        if (path === '/api/desk/quality') {
            const request = parse(DeskQualitySchema, body);
            if (request instanceof Response) return request;
            const judge = options.runners?.judge;
            if (judge === undefined) return refusal('desk.runner.unavailable', 'No judge runner is configured', 503);
            try {
                return json(await runQualityGates(await store(), { itemId: request.id, runners: judge }));
            } catch (error) {
                return refusal('desk.quality.failed', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/freeze') {
            const request = parse(DeskFreezeSchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            try {
                const result = await freezeDeskArticle(desk, {
                    itemId: request.id,
                    articlesDir: paths.articles,
                    fs,
                    ...(request.locales === undefined ? {} : { locales: request.locales }),
                    ...(options.runners?.adapt === undefined ? {} : { adapt: options.runners.adapt }),
                });
                return json(result, 201);
            } catch (error) {
                return refusal('desk.freeze.refused', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/publish') {
            const request = parse(DeskPublishSchema, body);
            if (request instanceof Response) return request;
            const launcher = options.publishLauncher;
            if (launcher === undefined)
                return refusal('desk.runner.unavailable', 'No publish launcher is configured', 503);
            try {
                const result = await publishDeskArticle(await store(), {
                    itemId: request.id,
                    articlesDir: paths.articles,
                    fs,
                    launcher,
                    ...(request.preset === undefined ? {} : { preset: request.preset }),
                    ...(request.channels === undefined ? {} : { channels: request.channels }),
                    ...(request.mode === undefined ? {} : { mode: request.mode }),
                    ...(request.live === undefined ? {} : { live: request.live }),
                });
                return json(result, 202);
            } catch (error) {
                return refusal('desk.publish.refused', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/storyboard/promote-video') {
            const request = parse(DeskPromoteVideoSchema, body);
            if (request instanceof Response) return request;
            try {
                const result = await promoteStoryboardToVideo({
                    store: await store(),
                    itemId: request.id,
                    worksDir: options.worksDir,
                    audioPath: request.audioPath,
                    format: request.format,
                    style: request.style,
                    ...(request.provider === undefined ? {} : { provider: request.provider }),
                    ...(request.allowEditorialFallback === undefined
                        ? {}
                        : { allowEditorialFallback: request.allowEditorialFallback }),
                    createVideoItem: request.createVideoItem,
                    fs,
                });
                return json(result, 201);
            } catch (error) {
                if (error instanceof DeskVideoHandoffError) return refusal(error.code, error.message, error.status);
                throw error;
            }
        }

        if (path === '/api/desk/generate') {
            const request = parse(DeskGenerateSchema, body);
            if (request instanceof Response) return request;
            const launcher = options.generationLauncher;
            if (launcher === undefined)
                return refusal('desk.runner.unavailable', 'No generation launcher is configured', 503);
            try {
                const result = await launchDeskGeneration(await store(), {
                    itemId: request.id,
                    worksDir: options.worksDir,
                    launcher,
                    ...(request.params === undefined ? {} : { params: request.params }),
                });
                return json(result, 202);
            } catch (error) {
                return refusal('desk.generate.refused', error instanceof Error ? error.message : String(error), 400);
            }
        }

        if (path === '/api/desk/insights/learn') {
            const result = await learnRules(await store(), fs, options.configPath);
            return json(result);
        }

        const botMatch = /^\/api\/desk\/bots\/([^/]+)\/refresh$/.exec(path);
        if (botMatch !== null) {
            const name = decodeSegment(botMatch[1] ?? '');
            if (name === null) return refusal('desk.path.invalid', 'Malformed bot name', 400);
            if (!BOT_NAME.test(name) || name.includes('..')) {
                return refusal('desk.bot.invalid', 'A bot name is one plain path segment', 400);
            }
            const catalog = await channelCatalog();
            const bound = catalog.channels.filter((row) => row.bot?.name === name);
            const first = bound[0];
            if (first === undefined) return refusal('desk.bot.unknown', `No channel binds bot '${name}'`, 404);
            // Drop the cached verdict for every plugin that binds this profile, then re-probe just
            // those, so the operator sees the result of the `kk bot login` they just ran.
            for (const row of bound) await channelProbes.invalidate(row.plugin);
            const refreshed = await channelCatalog();
            const row = refreshed.channels.find((candidate) => candidate.plugin === first.plugin);
            return json(row ?? first);
        }

        const runMatch = /^\/api\/desk\/runs\/([^/]+)\/continue$/.exec(path);
        if (runMatch !== null) {
            const runId = decodeSegment(runMatch[1] ?? '');
            if (runId === null) return refusal('desk.path.invalid', 'Malformed run id', 400);
            const request = parse(DeskRunContinueSchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            // Only a run this desk launched can be resumed here: an arbitrary run id would let the
            // Board drive another project's workflow.
            const production = await desk.findProductionByRunId(runId);
            if (production === null) return refusal('desk.run.unknown', `No tracked run '${runId}'`, 404);
            const runner = options.workflowRunner ?? createSpurWorkflowRunner();
            try {
                return json(
                    await runner.continue({
                        runId,
                        ...(request.answer === undefined ? {} : { answer: request.answer }),
                        ...(request.answerText === undefined ? {} : { answerText: request.answerText }),
                    }),
                );
            } catch (error) {
                return refusal('desk.run.continue_failed', error instanceof Error ? error.message : String(error), 502);
            }
        }

        const retryMatch = /^\/api\/desk\/runs\/([^/]+)\/retry$/.exec(path);
        if (retryMatch !== null) {
            const runId = decodeSegment(retryMatch[1] ?? '');
            if (runId === null) return refusal('desk.path.invalid', 'Malformed run id', 400);
            const request = parse(DeskRunRetrySchema, body);
            if (request instanceof Response) return request;
            const desk = await store();
            const deps = runInspector(desk);
            let safety: DeskRetrySafety;
            try {
                safety = await classifyRetrySafety(deps, runId, request.target);
            } catch (error) {
                if (error instanceof DeskRunInspectorError) return refusal(error.code, error.message, error.status);
                throw error;
            }
            if (!safety.safe) {
                const status =
                    safety.code === 'desk.run.unknown' ? 404 : safety.code === 'desk.artifact.outside_root' ? 403 : 409;
                return refusal(safety.code, safety.reason, status);
            }
            if (safety.category === 'fetch') {
                const seam = options.retryFetch;
                if (seam === undefined) {
                    return refusal('desk.runner.unavailable', 'No fetch retry seam is configured', 503);
                }
                try {
                    const dispatch = await seam({ runId, workDir: safety.workDir });
                    return json(
                        { runId: dispatch.runId, category: 'fetch', attempts: [{ target: 'fetch', ...dispatch }] },
                        202,
                    );
                } catch (error) {
                    return refusal(
                        'desk.run.retry_failed',
                        error instanceof Error ? error.message : String(error),
                        502,
                    );
                }
            }
            const seam = options.retryPublish ?? defaultRetryPublish(desk, options.publishLauncher);
            if (seam === undefined) {
                return refusal('desk.runner.unavailable', 'No publish retry seam is configured', 503);
            }
            try {
                const attempts: { target: string; runId: string; status: string }[] = [];
                for (const target of safety.targets) {
                    const dispatch = await seam({
                        runId,
                        workDir: safety.workDir,
                        target: target.target,
                        mode: target.mode,
                    });
                    attempts.push({ target: target.target, ...dispatch });
                }
                return json({ runId, category: 'publish', attempts }, 202);
            } catch (error) {
                return refusal('desk.run.retry_failed', error instanceof Error ? error.message : String(error), 502);
            }
        }

        return refusal('desk.route.unknown', 'Unknown desk action route', 404);
    }

    return {
        async handleRequest(request: Request): Promise<Response | null> {
            const url = new URL(request.url);
            const path = url.pathname;
            if (path !== '/api/desk' && !path.startsWith('/api/desk/')) return null;
            const selfOrigin = options.boardOrigin ?? url.origin;

            if (request.method === 'OPTIONS') {
                return new Response(null, { status: 204, headers: { allow: 'GET, HEAD, POST, OPTIONS' } });
            }
            if (!sameOrigin(request, selfOrigin)) {
                return refusal('desk.origin.forbidden', 'Cross-origin request rejected', 403);
            }

            if (request.method === 'GET' || request.method === 'HEAD') {
                try {
                    return await readOnly(request, path);
                } catch (error) {
                    // Reads are idempotent, so one retry on a fresh connection is safe.
                    if (await dropStoreOn(error)) return readOnly(request, path);
                    throw error;
                }
            }
            if (request.method !== 'POST') {
                return refusal('desk.method.refused', 'The desk action plane answers GET/HEAD/POST/OPTIONS only', 405);
            }
            if (request.headers.get('x-kk-action') !== '1') {
                return refusal('desk.csrf.refused', 'Missing X-KK-Action header', 403);
            }
            try {
                return await writeAction(request, path);
            } catch (error) {
                // A write is never replayed; the next request opens a fresh connection.
                await dropStoreOn(error);
                throw error;
            }
        },
    };
}

/** Accepted `GET /api/desk/runs` filter domains. */
const RUN_CATEGORIES: readonly DeskRunCategory[] = ['generation', 'publish', 'fetch'];
const RUN_STATUSES: readonly DeskRunStatus[] = ['running', 'paused', 'failed', 'succeeded'];

/** Parse `GET /api/desk/runs` query parameters; any out-of-domain value is a 400. */
function parseRunFilter(params: URLSearchParams): DeskRunFilter | Response {
    const filter: DeskRunFilter = {};
    const category = params.get('category');
    if (category !== null && category !== '') {
        const matched = RUN_CATEGORIES.find((candidate) => candidate === category);
        if (matched === undefined) {
            return refusal('desk.runs.filter_invalid', `category must be one of ${RUN_CATEGORIES.join(', ')}`, 400);
        }
        filter.category = matched;
    }
    const status = params.get('status');
    if (status !== null && status !== '') {
        const matched = RUN_STATUSES.find((candidate) => candidate === status);
        if (matched === undefined) {
            return refusal('desk.runs.filter_invalid', `status must be one of ${RUN_STATUSES.join(', ')}`, 400);
        }
        filter.status = matched;
    }
    const itemId = params.get('itemId');
    if (itemId !== null && itemId !== '') filter.itemId = itemId;
    const limit = params.get('limit');
    if (limit !== null && limit !== '') {
        const parsed = Number(limit);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
            return refusal('desk.runs.filter_invalid', 'limit must be an integer between 1 and 100', 400);
        }
        filter.limit = parsed;
    }
    return filter;
}

/**
 * The production publish-retry seam: re-launch `kk-publish` over the same bundle constrained to the
 * one retryable target's channel, so a retry can never resend a target that already sent.
 */
function defaultRetryPublish(desk: DeskStore, launcher: PublishLauncher | undefined): RetryPublish | undefined {
    if (launcher === undefined) return undefined;
    return async (input) => {
        const production = await desk.findProductionByRunId(input.runId);
        const item = production === null ? null : await desk.getItem(production.itemId);
        const image = item?.outputType === 'image';
        return launcher.launch({
            workDir: input.workDir,
            noun: image ? 'image' : 'article',
            preset: image ? 'desk-image' : 'desk-article',
            channels: input.target,
            dummy: input.mode === 'live' ? '' : '--dummy',
        });
    };
}

/** The recorded image job of the production that rendered `filename`, or null when none lists it. */
function recordedImageJob(
    productions: readonly { outputJson: string | null }[],
    filename: string,
): {
    kind?: 'cover' | 'illustration' | 'cards' | 'free';
    prompt?: string;
    format?: string;
    style?: string;
} | null {
    for (const row of productions) {
        if (row.outputJson === null || row.outputJson === '') continue;
        try {
            const parsed = JSON.parse(row.outputJson) as { images?: unknown; job?: unknown };
            if (!Array.isArray(parsed.images) || !parsed.images.includes(filename)) continue;
            const raw = parsed.job;
            if (typeof raw !== 'object' || raw === null) return {};
            const job = raw as { kind?: unknown; prompt?: unknown; format?: unknown; style?: unknown };
            return {
                ...(job.kind === 'cover' || job.kind === 'illustration' || job.kind === 'cards' || job.kind === 'free'
                    ? { kind: job.kind }
                    : {}),
                ...(typeof job.prompt === 'string' && job.prompt.trim() !== '' ? { prompt: job.prompt } : {}),
                ...(typeof job.format === 'string' && job.format.trim() !== '' ? { format: job.format } : {}),
                ...(typeof job.style === 'string' && job.style.trim() !== '' ? { style: job.style } : {}),
            };
        } catch {
            /* a malformed production carries no asset it owns */
        }
    }
    return null;
}

/** The raw coverJson object so a partial cover update keeps every other field it carried. */
function parseCoverRecord(raw: string | null): Record<string, unknown> {
    if (raw === null || raw === '') return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

/** Read the `{ cover, images[] }` blob `produce.ts` writes; malformed reads as empty. */
function parseCover(raw: string | null): {
    cover: string;
    images: { anchor: string; caption: string; filename: string; prompt?: string }[];
} {
    if (raw === null) return { cover: '', images: [] };
    try {
        const parsed = JSON.parse(raw) as { cover?: unknown; images?: unknown };
        const images = Array.isArray(parsed.images)
            ? parsed.images.filter(
                  (image): image is { anchor: string; caption: string; filename: string; prompt?: string } =>
                      typeof image === 'object' &&
                      image !== null &&
                      typeof (image as { anchor?: unknown }).anchor === 'string' &&
                      typeof (image as { filename?: unknown }).filename === 'string',
              )
            : [];
        return { cover: typeof parsed.cover === 'string' ? parsed.cover : '', images };
    } catch {
        return { cover: '', images: [] };
    }
}

/** The first non-empty line of harvested text, trimmed to 500 characters. */
function firstLine(text: string): string | null {
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed !== '') return trimmed.slice(0, 500);
    }
    return null;
}
