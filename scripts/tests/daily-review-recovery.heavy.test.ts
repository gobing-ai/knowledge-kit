/**
 * Tasks 0582 + 0583 — integrated daily recovery drill (L6 R1–R11, AC1) and cloud review pilot
 * gate/rollback rehearsal (L6 R12, AC1).
 *
 * Heavy tier (scripts/test-suites.ts): this drill builds the worktree CLI/Board bundle, runs real
 * `kk` and real Spur workflow processes against isolated HOME/works/store/scheduler paths, serves
 * an authenticated fake microfeed and a recording fake Gemini endpoint on loopback only, spawns
 * instrumented local generation children under the shared host lease, and drives Chromium over the
 * installed Board and the public episode DOM. No live credential, host profile or production send
 * is touched.
 *
 * Evidence is written (redacted) to `.works/test-artifacts/0582-daily-review-recovery/` by default
 * or `KK_RECOVERY_DRILL_EVIDENCE_DIR` when set: report.json/report.md, redacted events, the
 * R1–R12 → task (0574…0583) matrix, lease intervals, hashes, request counts, usage, screenshots
 * and the 0583 pilot gate/rollback recording (`.spur/run/0583-pilot-rehearsal.{md,json}`).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright';
import { BOARD_AUTH_ENV, boardFetch, signIn } from '../../apps/board/tests/board-session';
import { redactDailyReviewPolicy, resolveDailyReviewPolicy } from '../../packages/kk-core/src/review-policy';
import { itemId, openDeskStore, openStore } from '../../packages/kk-store/src';
import {
    inspectReviewLedger,
    type LedgerEntry,
    REVIEW_ADAPTER_REVISION,
    REVIEW_PROMPT_REVISION,
} from '../../plugins/kk/scripts/daily-review-ledger';
import { resolveSpurJs } from './guard-fixture';

const REPO_ROOT = resolve(import.meta.dir, '../..');
const CLI_DIR = join(REPO_ROOT, 'apps/cli');
const CLI_ENTRY = join(CLI_DIR, 'dist/index.js');
const BOARD_ENTRY_SOURCE = join(CLI_DIR, 'dist/board');
const ADAPTER_PATH = join(REPO_ROOT, 'plugins/kk/scripts/daily-gemini-review.ts');
const VISUAL_REVIEW_SCRIPT = join(REPO_ROOT, 'plugins/kk/scripts/daily-visual-review.ts');
const ARTWORK_RECONCILE_WORKFLOW = join(REPO_ROOT, 'plugins/kk/workflows/kk-artwork-reconcile.yaml');

const DRILL_DATE = '20261228';
const ZERO_DATE = '20261229';
const CONFLICT_DATE = '20261227';
const UNSAFE_DATE = '20261226';
const ROLLBACK_DATE = '20261230';
const REFERENCE_COVER_VIEWS = 5;
const REFERENCE_CARDS = 6;
const REFERENCE_CARD_CHECKS = 12;
const REHEARSAL_DEFECT_ROLES = ['cover-wide', 'card-final:2'] as const;
const REHEARSAL_RETRY_ROLE = 'card-final:4';
const REHEARSAL_UNKNOWN_USAGE_ROLE = 'cover-wechat';
/** Mirrors `DEFAULT_TIMEOUT_MS` in apps/cli/src/launch.ts (3 h 45 m). */
const DEFAULT_WORKFLOW_DEADLINE_MS = 13_500_000;
const PILOT_MAX_REFERENCE_DAY_USD = 0.05;
const PILOT_MAX_PEAK_MEMORY_BYTES = 1024 * 1024 * 1024;
const PILOT_MAX_SWAP_GROWTH_BYTES = 256 * 1024 * 1024;
const DRILL_MODEL = 'gemini-3.1-flash-lite';
const DRILL_LIMIT_USD = 0.05;
const DATE_PUBLISHED_MS = Date.UTC(2026, 11, 28, 4, 30, 0);

const EVIDENCE_DIR = process.env.KK_RECOVERY_DRILL_EVIDENCE_DIR
    ? resolve(process.env.KK_RECOVERY_DRILL_EVIDENCE_DIR)
    : join(REPO_ROOT, '.works/test-artifacts/0582-daily-review-recovery');

/** Fake loopback-only credentials: non-live sentinels, redacted from every retained artifact. */
const FAKE_PODCAST_KEY = 'kk-drill-fake-podcast-key-0582';
const FAKE_GOOGLE_KEY = 'kk-drill-fake-gemini-key-0582';
const PRIVATE_SENTINEL = 'PRIVATE_DRILL_SENTINEL_0582';
const PRIVATE_ID_SENTINEL = 'SRC_PRIVATE_0582';
const URL_SENTINEL = 'https://private.invalid/drill-secret-0582';
const IMAGE_META_SENTINEL = 'DRILL_IMAGE_METADATA_0582';

const DRILL_POLICY = resolveDailyReviewPolicy({
    visual_review_mode: 'gemini',
    visual_review_executable: ADAPTER_PATH,
    visual_review_model: DRILL_MODEL,
    visual_review_limit_usd: DRILL_LIMIT_USD,
    env: { GOOGLE_API_KEY: FAKE_GOOGLE_KEY },
});
const REVIEW_POLICY_RECEIPT = redactDailyReviewPolicy(DRILL_POLICY);

const SCENARIO_MATRIX = [
    {
        scenario: 'R1',
        task: '0574',
        focus: 'Review policy resolves the same adapter/model/limits and refuses missing setup without credential leaks.',
    },
    {
        scenario: 'R2',
        task: '0575',
        focus: 'Gemini outbound carries only bound pixels and allowlisted editorial facts; offline mode makes zero remote calls.',
    },
    {
        scenario: 'R3',
        task: '0575',
        focus: 'Accepted decisions bind to local evidence; malformed replies stay pending and never accept art.',
    },
    {
        scenario: 'R4',
        task: '0576',
        focus: 'Transient/outage attempts are bounded and budget exhaustion stops before a remote call with unknown usage.',
    },
    {
        scenario: 'R5',
        task: '0576',
        focus: 'Verified decisions replay with zero calls while changed material invalidates evidence.',
    },
    {
        scenario: 'R6',
        task: '0577',
        focus: 'VoxCPM and H3 contend on the shared host lease with monotonic intervals and a non-stealing live-owner refusal.',
    },
    {
        scenario: 'R7',
        task: '0578',
        focus: 'Crash at selection/freeze reconciles dead ownership, preserves reservations/hashes and hands off the frozen bundle once.',
    },
    {
        scenario: 'R8',
        task: '0579',
        focus: 'Pending six-card artwork publishes audio as partial; zero-card is valid and unsafe audio stays blocked.',
    },
    {
        scenario: 'R9',
        task: '0580',
        focus: 'Late review repairs only the bound episode once, preserving identity/audio/links; conflict/repeat writes stay bounded.',
    },
    {
        scenario: 'R10',
        task: '0581',
        focus: 'Stale CDN keeps partial; fresh canonical page with ordered cards and matching asset hashes completes without a repeat PUT.',
    },
    {
        scenario: 'R11',
        task: '0582',
        focus: 'Integrated drill proves one created episode, six ordered cards, unchanged control, zero duplicate sends and loopback-only traffic.',
    },
    {
        scenario: 'R12',
        task: '0583',
        focus: 'Pilot gate returns GO/HOLD from measured labeled-offline/cloud accuracy, ledger cost, memory, deadline and local-overlap evidence; rollback preserves pending repairs, evidence and the local generation policy.',
    },
] as const;

interface EvidenceEvent {
    seq: number;
    scenario: string;
    detail: string;
    data?: Record<string, unknown>;
}

interface ScenarioResult {
    task: string;
    status: 'passed' | 'not-run';
    notes: string;
    observations: Record<string, unknown>;
}

const evidence: {
    events: EvidenceEvent[];
    scenarios: Record<string, ScenarioResult>;
    hashes: Record<string, unknown>;
    policy: Record<string, unknown>;
    review: Record<string, unknown>;
    publisher: Record<string, unknown>;
    leaseIntervals: Array<{ token: string; ownerPid: number; startMs: number; endMs: number }>;
    screenshots: string[];
    usage: Record<string, unknown>;
    requestCounts: Record<string, unknown>;
    pilot: PilotEvidence | null;
} = {
    events: [],
    scenarios: {},
    hashes: {},
    policy: {},
    review: {},
    publisher: {},
    leaseIntervals: [],
    screenshots: [],
    usage: {},
    requestCounts: {},
    pilot: null,
};

const REDACTIONS: readonly [string, string][] = [
    [FAKE_PODCAST_KEY, '<redacted-podcast-key>'],
    [FAKE_GOOGLE_KEY, '<redacted-gemini-key>'],
    [PRIVATE_SENTINEL, '<redacted-private-text>'],
    [PRIVATE_ID_SENTINEL, '<redacted-private-id>'],
    [URL_SENTINEL, '<redacted-private-url>'],
    [IMAGE_META_SENTINEL, '<redacted-image-metadata>'],
];

function redactText(value: string): string {
    let out = value;
    for (const [needle, replacement] of REDACTIONS) out = out.replaceAll(needle, replacement);
    return out;
}

function redactValue<T>(value: T): T {
    return JSON.parse(redactText(JSON.stringify(value))) as T;
}

function recordEvent(scenario: string, detail: string, data?: Record<string, unknown>): void {
    evidence.events.push({
        seq: evidence.events.length + 1,
        scenario,
        detail,
        ...(data === undefined ? {} : { data }),
    });
}

function recordScenario(
    scenario: string,
    task: string,
    notes: string,
    observations: Record<string, unknown> = {},
): void {
    evidence.scenarios[scenario] = { task, status: 'passed', notes, observations };
    recordEvent(scenario, notes, observations);
}

function sha256Bytes(bytes: string | Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function sha256File(path: string): string {
    return sha256Bytes(readFileSync(path));
}

function writeJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(path: string, value: string): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
}

function readJson<T = Record<string, unknown>>(path: string): T {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function headerPng(width: number, height: number, tag: number): Uint8Array {
    const bytes = Buffer.alloc(25);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    bytes[24] = tag;
    return bytes;
}

const BASE_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmz8AAAAASUVORK5CYII=',
    'base64',
);

function crc32(data: Buffer): number {
    let crc = 0xffffffff;
    for (const byte of data) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function pngWithComment(comment: string): Buffer {
    const type = Buffer.from('tEXt');
    const data = Buffer.from(`Comment\0${comment}`);
    const chunk = Buffer.alloc(12 + data.length);
    chunk.writeUInt32BE(data.length, 0);
    type.copy(chunk, 4);
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length);
    const iend = BASE_PNG.length - 12;
    return Buffer.concat([BASE_PNG.subarray(0, iend), chunk, BASE_PNG.subarray(iend)]);
}

async function pixelPng(brightness: number): Promise<Buffer> {
    return Buffer.from(await new Bun.Image(BASE_PNG).modulate({ brightness }).png().bytes());
}

function freePort(): number {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('probe') });
    const port = server.port ?? 0;
    server.stop(true);
    return port;
}

async function waitFor(predicate: () => boolean | Promise<boolean>, label: string, timeoutMs = 20_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await predicate()) return;
        await Bun.sleep(25);
    }
    throw new Error(`timed out waiting for ${label}`);
}

async function waitForFile(path: string, timeoutMs = 20_000): Promise<void> {
    await waitFor(() => existsSync(path), path, timeoutMs);
}

function maxMtimeMs(dir: string): number {
    let newest = 0;
    try {
        const walk = (current: string): void => {
            for (const entry of new Bun.Glob('**/*').scanSync({ cwd: current, onlyFiles: true })) {
                const stat = require('node:fs').statSync(join(current, entry)) as { mtimeMs: number };
                if (stat.mtimeMs > newest) newest = stat.mtimeMs;
            }
        };
        walk(dir);
    } catch {
        // missing dir means the bundle must be built
    }
    return newest;
}

// Count and reject proxy-aware child HTTP and CONNECT requests without logging their contents.
let deniedChildRequests = 0;
let unexpectedPublisherOrigins = 0;
let unexpectedGeminiOrigins = 0;
const blockedExternal: string[] = [];
function startDenyProxy() {
    return Bun.listen({
        hostname: '127.0.0.1',
        port: 0,
        socket: {
            data(socket) {
                deniedChildRequests++;
                socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
            },
        },
    });
}
let denyProxy: ReturnType<typeof startDenyProxy> | undefined;

function unexpectedTraffic(): number {
    return unexpectedPublisherOrigins + unexpectedGeminiOrigins + deniedChildRequests + blockedExternal.length;
}

function cleanChildEnv(overrides: Record<string, string | undefined> = {}): Record<string, string> {
    if (!denyProxy) throw new Error('Missing drill proxy');
    const proxy = `http://127.0.0.1:${denyProxy.port}`;
    const direct = '127.0.0.1,localhost,::1';
    const env: Record<string, string | undefined> = {
        HTTP_PROXY: proxy,
        HTTPS_PROXY: proxy,
        NO_PROXY: direct,
        http_proxy: proxy,
        https_proxy: proxy,
        no_proxy: direct,
        PATH: `${join(rootDir, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
        HOME: join(rootDir, 'home'),
        TMPDIR: join(rootDir, 'tmp'),
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8',
        NODE_ENV: 'test',
        KK_CONFIG: join(rootDir, 'config.yaml'),
        KK_SPUR_BIN: join(rootDir, 'bin', 'spur'),
        KK_LOCAL_GENERATION_LEASE_PATH: join(rootDir, 'local-generation.lease'),
        KK_WORKSPACE_LEASE_FIXTURE: '1',
        SPUR_PROJECTS_FILE: join(rootDir, '.spur', 'test-projects.json'),
        SPUR_SLASH_COMMANDS_FILE: join(rootDir, '.spur', 'test-slash-commands.json'),
    };
    for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined) delete env[key];
        else env[key] = value;
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
        if (typeof value === 'string') out[key] = value;
    }
    return out;
}

interface ProcessResult {
    code: number | null;
    signal: string | null;
    stdout: string;
    stderr: string;
    /** Peak sampled RSS of the child process group when `sampleRss` is enabled. */
    peakRssBytes?: number;
}

function sampleProcessGroupRssBytes(pgid: number): number {
    const read = (args: string[]) => spawnSync('ps', ['-o', 'rss=', ...args], { encoding: 'utf8' });
    let result = read(['-g', String(pgid)]);
    if (result.status !== 0 || result.stdout.trim() === '') result = read(['-p', String(pgid)]);
    if (result.status !== 0) return 0;
    let totalKb = 0;
    for (const line of result.stdout.split('\n')) {
        const value = Number(line.trim());
        if (Number.isFinite(value) && value > 0) totalKb += value;
    }
    return totalKb * 1024;
}

async function runProcess(
    cmd: string[],
    options: {
        cwd?: string;
        env?: Record<string, string>;
        timeoutMs?: number;
        detached?: boolean;
        sampleRss?: boolean;
    } = {},
): Promise<ProcessResult> {
    const detached = options.detached === true || options.sampleRss === true;
    const proc = Bun.spawn({
        cmd,
        cwd: options.cwd ?? rootDir,
        env: options.env ?? cleanChildEnv(),
        stdout: 'pipe',
        stderr: 'pipe',
        ...(detached ? { detached: true } : {}),
    });
    let peakRssBytes = 0;
    let rssTimer: ReturnType<typeof setInterval> | undefined;
    if (options.sampleRss === true) {
        const sample = (): void => {
            peakRssBytes = Math.max(peakRssBytes, sampleProcessGroupRssBytes(proc.pid));
        };
        sample();
        rssTimer = setInterval(sample, 25);
    }
    const stdout = new Response(proc.stdout as ReadableStream<Uint8Array>).text();
    const stderr = new Response(proc.stderr as ReadableStream<Uint8Array>).text();
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (options.timeoutMs !== undefined) {
        timer = setTimeout(() => {
            try {
                if (detached) process.kill(-proc.pid, 'SIGKILL');
                else proc.kill('SIGKILL');
            } catch {
                // already exited
            }
        }, options.timeoutMs);
    }
    const code = await proc.exited;
    if (timer !== undefined) clearTimeout(timer);
    if (rssTimer !== undefined) clearInterval(rssTimer);
    if (options.sampleRss === true) {
        peakRssBytes = Math.max(peakRssBytes, sampleProcessGroupRssBytes(proc.pid));
    }
    return {
        code,
        signal: proc.signalCode ?? null,
        stdout: await stdout,
        stderr: await stderr,
        ...(options.sampleRss === true ? { peakRssBytes } : {}),
    };
}

// ---------------------------------------------------------------------------
// Isolated drill root, build, servers, driver
// ---------------------------------------------------------------------------
let rootDir = '';
let spurJs = '';
let browser: Browser | null = null;
let boardServer: Bun.Subprocess | null = null;
let activeGroupPid: number | undefined;

const DRILL_DRIVER_SOURCE = String.raw`
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

const [mode, workDir = '', runDate = '', runId = ''] = process.argv.slice(2);
const childLog = process.env.KK_DRILL_CHILD_LOG ?? '';
const log = (kind: string, data: Record<string, unknown> = {}) => {
    if (childLog !== '') appendFileSync(childLog, JSON.stringify({ kind, ts: Date.now(), pid: process.pid, ...data }) + '\n');
};
const put = (path: string, body: string | Uint8Array) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
};
const sha = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const png = (width: number, height: number, tag: number): Uint8Array => {
    const bytes = Buffer.alloc(25);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    bytes[24] = tag;
    return bytes;
};
const markerDir = process.env.KK_DRILL_MARKER_DIR ?? '';
const markAndWait = async (name: string) => {
    if (markerDir !== '') {
        mkdirSync(markerDir, { recursive: true });
        writeFileSync(join(markerDir, name), String(process.pid));
    }
    log('crash-injected', { name });
    await Bun.sleep(120_000);
};

const cards = Number(process.env.KK_DRILL_CARDS ?? '6');
const safetyStatus = process.env.KK_DRILL_SAFETY_STATUS ?? 'pass';
const reviewerRevision = process.env.KK_DRILL_REVIEW_REVISION ?? null;
const issue = runDate.slice(2);
const title = '第' + issue + '期 · 合成演练';

if (mode === 'selection') {
    const committed = join(workDir, '21-plan', 'selection-committed.json');
    if (existsSync(committed)) {
        log('selection-skipped', { runId });
        process.exit(0);
    }
    const selectionText = existsSync(process.env.KK_DRILL_SELECTION_INPUT ?? '')
        ? Buffer.from(require('node:fs').readFileSync(process.env.KK_DRILL_SELECTION_INPUT as string))
        : Buffer.from('[]\n');
    put(join(workDir, '21-plan', 'selection.json'), selectionText);
    put(join(workDir, '21-plan', runDate + '_03_plan_plan.json'), selectionText);
    const coverBytes = png(1200, 630, 1);
    const socialBytes = png(1200, 630, 2);
    put(join(workDir, '23-cover', 'cover.png'), coverBytes);
    put(join(workDir, '23-cover', 'social.png'), socialBytes);
    const cardKeys: string[] = [];
    const cardAssets: Array<Record<string, unknown>> = [];
    const manifestCards: Array<Record<string, unknown>> = [];
    for (let index = 1; index <= cards; index += 1) {
        const padded = String(index).padStart(2, '0');
        const key = 'card-' + padded;
        const cardPath = join(workDir, '25-xhs', 'cards', 'card-' + padded + '.png');
        const bytes = png(1080, 1440, 10 + index);
        put(cardPath, bytes);
        cardKeys.push(key);
        cardAssets.push({
            group: 'cards',
            key,
            path: '25-xhs/cards/' + key + '.png',
            accepted: false,
            sha256: sha(bytes),
            reason: 'pending',
        });
        manifestCards.push({
            index: padded,
            copy: '第' + index + '张卡片',
            sourcePoint: '合成要点 ' + index,
            status: 'rendered',
            imagePath: cardPath,
        });
    }
    put(join(workDir, '25-xhs', 'cards.json'), JSON.stringify({ cards: manifestCards }, null, 2) + '\n');
    put(
        join(workDir, '25-xhs', runDate + '_18_xhs_plan.json'),
        JSON.stringify(
            {
                cards: manifestCards.map((card, position) => ({
                    index: position + 1,
                    copy: card.copy,
                    points: [card.sourcePoint],
                    role: position === 0 ? 'lead' : position === cards - 1 ? 'close' : 'body',
                    layout: 'hero',
                })),
            },
            null,
            2,
        ) + '\n',
    );
    put(join(workDir, '30-audio', runDate + '_11_generate_content.mp3'), Buffer.alloc(1024, 0x5a));
    const episodeText = JSON.stringify(
        { title, body: 'episode body', format: 'markdown', metadata: {} },
        null,
        2,
    ) + '\n';
    const articleText = JSON.stringify(
        { title: 'article title', body: 'article body', format: 'markdown', metadata: {} },
        null,
        2,
    ) + '\n';
    const episodePath = join(workDir, '30-variants', 'episode.content.json');
    const articlePath = join(workDir, '30-variants', 'article.content.json');
    put(episodePath, episodeText);
    put(articlePath, articleText);
    const episodeSha = sha(episodeText);
    const articleSha = sha(articleText);
    put(
        join(workDir, '4-safety-variants', 'safety.json'),
        JSON.stringify(
            {
                status: safetyStatus,
                digest: 'drill-safety-digest',
                excludedPlatforms: [],
                variants: { episode: episodeSha, article: articleSha },
            },
            null,
            2,
        ) + '\n',
    );
    put(
        join(workDir, '30-variants', 'artwork.json'),
        JSON.stringify(
            {
                version: 1,
                files: {},
                variants: { episode: episodeSha, article: articleSha },
                withheld: [{ group: 'cover', reason: 'pending' }, { group: 'cards', reason: 'pending' }],
                runDate,
                reviewerRevision,
                deliveryIdentity: {
                    runDate,
                    episodeIdentity: {
                        version: 1,
                        date: runDate,
                        issue,
                        title,
                        status: 'frozen',
                    },
                },
                intent: { cover: true, social: true, cards: cardKeys },
                assets: [
                    {
                        group: 'cover',
                        key: 'cover',
                        path: '23-cover/cover.png',
                        accepted: false,
                        sha256: sha(coverBytes),
                        reason: 'pending',
                    },
                    {
                        group: 'social',
                        key: 'social',
                        path: '23-cover/social.png',
                        accepted: false,
                        sha256: sha(socialBytes),
                        reason: 'pending',
                    },
                    ...cardAssets,
                ],
            },
            null,
            2,
        ) + '\n',
    );
    let selected = 0;
    if (process.env.KK_DRILL_SKIP_SELECT !== '1') {
        const result = Bun.spawnSync(
            [
                'kk',
                'store',
                'select',
                '--topic',
                'ai-news',
                '--workflow',
                'kk-news-generate',
                '--run',
                runId,
                '--in',
                join(workDir, '21-plan', 'selection.json'),
            ],
            { env: process.env, stdout: 'pipe', stderr: 'pipe' },
        );
        if (result.exitCode !== 0) {
            process.stderr.write((result.stderr ?? Buffer.alloc(0)).toString());
            process.exit(result.exitCode ?? 1);
        }
        const stdout = (result.stdout ?? Buffer.alloc(0)).toString().trim();
        try {
            selected = Number((JSON.parse(stdout.split('\n').at(-1) ?? '{}') as { selected?: number }).selected ?? 0);
        } catch {
            selected = 0;
        }
    }
    put(join(workDir, '21-plan', 'selection-committed.json'), JSON.stringify({ runId, selected }) + '\n');
    log('selection-committed', { runId, selected, cards });
    if (process.env.KK_DRILL_CRASH === 'selection') await markAndWait('selection.ready');
    process.exit(0);
}

if (mode === 'after-freeze') {
    log('after-freeze', { runDate });
    if (process.env.KK_DRILL_CRASH === 'freeze') await markAndWait('freeze.ready');
    process.exit(0);
}

process.exit(0);
`;

function buildCliBundle(): void {
    const lock = join(tmpdir(), 'kk-board-shared-build.lock');
    const deadline = Date.now() + 300_000;
    let locked = false;
    while (!locked) {
        try {
            writeFileSync(lock, String(process.pid), { flag: 'wx' });
            locked = true;
        } catch {
            if (Date.now() > deadline) throw new Error('timed out acquiring the shared build lock');
            Bun.sleepSync(200);
        }
    }
    try {
        const result = spawnSync('bun', ['run', 'build:bundle'], {
            cwd: CLI_DIR,
            encoding: 'utf8',
            env: { ...process.env, NODE_ENV: 'production' },
            maxBuffer: 32 * 1024 * 1024,
        });
        if (result.status !== 0) {
            throw new Error(`bun run build:bundle failed (${result.status}): ${result.stderr || result.stdout}`);
        }
    } finally {
        rmSync(lock, { force: true });
    }
}

function ensureBuilt(): void {
    const sourcesNewest = Math.max(
        maxMtimeMs(join(CLI_DIR, 'src')),
        maxMtimeMs(join(REPO_ROOT, 'packages/kk-core/src')),
        maxMtimeMs(join(REPO_ROOT, 'plugins')),
    );
    const artifacts = [
        CLI_ENTRY,
        join(BOARD_ENTRY_SOURCE, 'desk/index.js'),
        join(BOARD_ENTRY_SOURCE, 'api.js'),
        join(CLI_DIR, 'plugins/kk/scripts/daily-gemini-review.ts'),
        join(CLI_DIR, 'plugins/kk/workflows/kk-artwork-reconcile.yaml'),
    ];
    const builtNewest = Math.min(
        ...artifacts.map((path) => (existsSync(path) ? require('node:fs').statSync(path).mtimeMs : 0)),
    );
    if (process.env.KK_DRILL_REBUILD !== '1' && builtNewest > 0 && builtNewest >= sourcesNewest) return;
    buildCliBundle();
}

// ---------------------------------------------------------------------------
// Loopback authenticated fake podcast publisher
// ---------------------------------------------------------------------------
interface RecordedHttpRequest {
    ts: number;
    method: string;
    path: string;
    authorized: boolean;
    publicRead: boolean;
}

interface UploadStored {
    bytes: Uint8Array;
    contentType: string;
}

const publisher = {
    server: null as ReturnType<typeof Bun.serve> | null,
    origin: '',
    items: new Map<string, Record<string, unknown>>(),
    requests: [] as RecordedHttpRequest[],
    uploads: new Map<string, UploadStored>(),
    uploadCounter: 0,
    presignRequests: 0,
    mediaUploadRequests: 0,
    createRequests: 0,
    createApplied: 0,
    itemCreates: {} as Record<string, number>,
    itemPuts: {} as Record<string, number>,
    itemGets: {} as Record<string, number>,
    idempotency: new Map<string, string>(),
    nextCreateId: 'EP-20261228',
    crashNextCreate: false,
    putLostOnce: new Set<string>(),
    stalePages: new Set<string>(),
    conflictOnSecondGet: new Set<string>(),
    killOnCreate: undefined as (() => void) | undefined,
    requestsTotal: 0,
    unauthorizedTotal: 0,
};

function resetRequestCounts(): void {
    publisher.requests = [];
    publisher.presignRequests = 0;
    publisher.mediaUploadRequests = 0;
    publisher.createRequests = 0;
    publisher.itemCreates = {};
    publisher.itemPuts = {};
    publisher.itemGets = {};
}

function escapeHtml(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function publicPageFor(item: Record<string, unknown>, stale: boolean): string {
    const id = String(item.id);
    const url = String(item.url);
    const micro = (item._microfeed as Record<string, unknown> | undefined) ?? {};
    const seo = (micro.seo as Record<string, unknown> | undefined) ?? {};
    const social = (seo.social_image as Record<string, unknown> | undefined) ?? {};
    if (stale) {
        const staleRegion = `<div class="kk-cards"><figure class="kk-card"><img src="${publisher.origin}/media/card-stale.png" alt="旧卡片"><figcaption><span class="kk-card-n">1</span>旧占位</figcaption></figure></div>`;
        return `<!doctype html><html><head><title>${escapeHtml(String(item.title ?? ''))}</title><link rel="canonical" href="${url}"><meta property="og:url" content="${url}"><meta name="microfeed:item-id" content="${id}"><meta name="microfeed:guid" content="${String(item.guid ?? id)}"><meta property="og:image" content="${publisher.origin}/media/default-social"></head><body><img class="episode-cover" src="${publisher.origin}/media/default-cover" alt="stale cover"><p>stale edge cache</p>${staleRegion}</body></html>`;
    }
    const cover =
        typeof item.image === 'string' && item.image !== '' ? item.image : `${publisher.origin}/media/default-cover`;
    const ogImage =
        typeof social.url === 'string' && social.url !== '' ? social.url : `${publisher.origin}/media/default-social`;
    return `<!doctype html><html><head><title>${escapeHtml(String(item.title ?? ''))}</title><link rel="canonical" href="${url}"><meta property="og:url" content="${url}"><meta name="microfeed:item-id" content="${id}"><meta name="microfeed:guid" content="${String(item.guid ?? id)}"><meta property="og:image" content="${ogImage}"><meta name="description" content="drill episode"></head><body><img class="episode-cover" src="${cover}" alt="cover">${String(item.content_html ?? '')}</body></html>`;
}

function applyPatch(current: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
    const next: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(patch)) {
        if (key === '_microfeed' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
            const existing = (current._microfeed as Record<string, unknown> | undefined) ?? {};
            const incoming = value as Record<string, unknown>;
            const existingSeo = (existing.seo as Record<string, unknown> | undefined) ?? {};
            const incomingSeo = (incoming.seo as Record<string, unknown> | undefined) ?? {};
            next._microfeed = {
                ...existing,
                ...incoming,
                seo: { ...existingSeo, ...incomingSeo },
            };
        } else {
            next[key] = value;
        }
    }
    return next;
}

function startPublisher(): void {
    publisher.server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request: Request): Promise<Response> {
            const url = new URL(request.url);
            if (url.origin !== publisher.origin) unexpectedPublisherOrigins++;
            const method = request.method;
            const path = `${url.pathname}${url.search}`;
            const publicRead =
                method === 'GET' && (url.pathname.startsWith('/i/') || url.pathname.startsWith('/media/'));
            const auth = request.headers.get('authorization') ?? '';
            const authorized = auth === `Bearer ${FAKE_PODCAST_KEY}`;
            const api = url.pathname.startsWith('/api/v1/');
            publisher.requests.push({ ts: Date.now(), method, path, authorized: api ? authorized : true, publicRead });
            publisher.requestsTotal += 1;
            if (api && !authorized) {
                publisher.unauthorizedTotal += 1;
                return new Response(JSON.stringify({ error: 'unauthorized' }), {
                    status: 401,
                    headers: { 'content-type': 'application/json' },
                });
            }
            if (method === 'GET' && url.pathname.startsWith('/media/')) {
                const token = url.pathname.slice('/media/'.length);
                const stored = publisher.uploads.get(token);
                if (stored === undefined) return new Response('missing media', { status: 404 });
                return new Response(stored.bytes, { status: 200, headers: { 'content-type': stored.contentType } });
            }
            if (method === 'PUT' && url.pathname.startsWith('/upload/')) {
                const token = url.pathname.slice('/upload/'.length);
                const bytes = new Uint8Array(await request.arrayBuffer());
                publisher.uploads.set(token, {
                    bytes,
                    contentType: request.headers.get('content-type') ?? 'application/octet-stream',
                });
                publisher.mediaUploadRequests += 1;
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }
            if (method === 'GET' && url.pathname.startsWith('/i/')) {
                const id = decodeURIComponent(url.pathname.slice('/i/'.length).replace(/\/$/, ''));
                const item = publisher.items.get(id);
                if (item === undefined) return new Response('not found', { status: 404 });
                const stale = publisher.stalePages.has(id);
                return new Response(publicPageFor(item, stale), {
                    status: 200,
                    headers: { 'content-type': 'text/html; charset=utf-8' },
                });
            }
            if (path === '/api/v1/items' && method === 'POST') {
                publisher.createRequests += 1;
                const body = (await request.json()) as Record<string, unknown>;
                const key = request.headers.get('idempotency-key') ?? '';
                const existing = key === '' ? undefined : publisher.idempotency.get(key);
                if (existing !== undefined && publisher.items.has(existing)) {
                    return new Response(JSON.stringify({ id: existing }), {
                        status: 201,
                        headers: { 'content-type': 'application/json' },
                    });
                }
                const id = publisher.nextCreateId;
                publisher.createApplied += 1;
                publisher.itemCreates[id] = (publisher.itemCreates[id] ?? 0) + 1;
                publisher.nextCreateId = `${id}-next`;
                const nowItem: Record<string, unknown> = {
                    id,
                    guid: id,
                    url: `${publisher.origin}/i/${id}/`,
                    title: body.title ?? '',
                    content_html: body.content_html ?? '',
                    attachments: body.attachments ?? [],
                    image: body.image ?? `${publisher.origin}/media/default-cover`,
                    status: body.status ?? 'published',
                    date_published_ms: DATE_PUBLISHED_MS,
                    _microfeed: body._microfeed ?? { seo: {} },
                    ...Object.fromEntries(
                        Object.entries(body).filter(
                            ([entry]) =>
                                !['id', 'guid', 'url', 'image', 'date_published_ms', 'attachments'].includes(entry),
                        ),
                    ),
                };
                publisher.items.set(id, nowItem);
                if (key !== '') publisher.idempotency.set(key, id);
                if (publisher.crashNextCreate) {
                    publisher.crashNextCreate = false;
                    publisher.killOnCreate?.();
                }
                return new Response(JSON.stringify({ id }), {
                    status: 201,
                    headers: { 'content-type': 'application/json' },
                });
            }
            if (path.endsWith('/api/v1/media_files/presigned_urls') && method === 'POST') {
                publisher.presignRequests += 1;
                await request.text();
                publisher.uploadCounter += 1;
                const token = `up-${publisher.uploadCounter}`;
                return new Response(
                    JSON.stringify({
                        presigned_url: `${publisher.origin}/upload/${token}`,
                        media_url: `${publisher.origin}/media/${token}`,
                    }),
                    { status: 201, headers: { 'content-type': 'application/json' } },
                );
            }
            const itemMatch = /^\/api\/v1\/items\/([^/]+)$/.exec(url.pathname);
            if (itemMatch !== null) {
                const id = decodeURIComponent(itemMatch[1] ?? '');
                const item = publisher.items.get(id);
                if (method === 'GET') {
                    publisher.itemGets[id] = (publisher.itemGets[id] ?? 0) + 1;
                    const count = publisher.itemGets[id] ?? 0;
                    if (publisher.conflictOnSecondGet.has(id) && count === 2) {
                        publisher.conflictOnSecondGet.delete(id);
                        if (item !== undefined) {
                            publisher.items.set(id, {
                                ...item,
                                content_html: `${String(item.content_html ?? '')}\n<p>concurrent edit</p>`,
                            });
                        }
                    }
                    const current = publisher.items.get(id);
                    if (current === undefined) return new Response('not found', { status: 404 });
                    return new Response(JSON.stringify({ items: [current] }), {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    });
                }
                if (method === 'PUT') {
                    if (item === undefined) return new Response('not found', { status: 404 });
                    const body = (await request.json()) as Record<string, unknown>;
                    publisher.itemPuts[id] = (publisher.itemPuts[id] ?? 0) + 1;
                    const updated = applyPatch(item, body);
                    publisher.items.set(id, updated);
                    if (publisher.putLostOnce.has(id)) {
                        publisher.putLostOnce.delete(id);
                        return new Response('upstream lost acknowledgement', {
                            status: 502,
                            headers: { 'content-type': 'text/plain' },
                        });
                    }
                    return new Response(JSON.stringify({ ...updated, id }), {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    });
                }
            }
            return new Response(JSON.stringify({ error: `unexpected ${method} ${path}` }), {
                status: 500,
                headers: { 'content-type': 'application/json' },
            });
        },
    });
    publisher.origin = `http://127.0.0.1:${publisher.server.port}`;
    publisher.uploads.set('default-cover', { bytes: headerPng(1200, 630, 201), contentType: 'image/png' });
    publisher.uploads.set('default-social', { bytes: headerPng(1200, 630, 202), contentType: 'image/png' });
    publisher.uploads.set('card-stale', { bytes: headerPng(1080, 1440, 203), contentType: 'image/png' });
    publisher.uploads.set('control-cover', { bytes: headerPng(1200, 630, 204), contentType: 'image/png' });
    publisher.uploads.set('control-social', { bytes: headerPng(1200, 630, 205), contentType: 'image/png' });
}

// ---------------------------------------------------------------------------
// Loopback fake Gemini endpoint
// ---------------------------------------------------------------------------
interface RecordedGeminiRequest {
    ts: number;
    url: string;
    apiKey: string;
    body: string;
    outbound: {
        role?: string;
        order?: unknown;
        checks?: string[];
        count?: number;
        headline?: string;
        facts?: string[];
    };
    imageCount: number;
    toolsPresent: boolean;
}

function outboundOrderIndex(order: unknown): number | undefined {
    if (order === null || typeof order !== 'object' || Array.isArray(order)) return undefined;
    const index = (order as { index?: unknown }).index;
    return typeof index === 'number' && Number.isFinite(index) ? index : undefined;
}

function geminiRoleKey(outbound: RecordedGeminiRequest['outbound']): string {
    const index = outboundOrderIndex(outbound.order);
    const role = typeof outbound.role === 'string' ? outbound.role : '';
    return index === undefined ? role : `${role}:${index}`;
}

const gemini = {
    server: null as ReturnType<typeof Bun.serve> | null,
    origin: '',
    requests: [] as RecordedGeminiRequest[],
    mode: 'accept' as 'accept' | 'malformed' | 'rehearsal',
    rehearsal: {
        defectRoles: new Set<string>(),
        retryRole: '',
        retryConsumed: false,
        unknownUsageRole: '',
    },
    respond(checks: string[], outcome: 'accepted' | 'rejected' = 'accepted', includeUsage = true): unknown {
        const rows = checks.map((name, position) => ({
            name,
            result: outcome === 'rejected' && position === 0 ? 'fail' : 'pass',
            observed: `observed ${name}`,
            reason: outcome === 'rejected' && position === 0 ? 'labelled defect' : 'clear',
            region: [0, 0, 1, 1],
        }));
        const text = JSON.stringify({ outcome, checks: rows });
        return {
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
            ...(includeUsage
                ? { usageMetadata: { promptTokenCount: 123, candidatesTokenCount: 45, totalTokenCount: 168 } }
                : {}),
        };
    },
};

function startGemini(): void {
    gemini.server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request: Request): Promise<Response> {
            if (new URL(request.url).origin !== gemini.origin) unexpectedGeminiOrigins++;
            const body = await request.text();
            const parsedBody = JSON.parse(body) as {
                contents?: Array<{ parts?: Array<{ text?: string; inlineData?: { data?: string } }> }>;
                tools?: unknown;
            };
            const parts = parsedBody.contents?.[0]?.parts ?? [];
            const data = JSON.parse(parts[1]?.text ?? '{}') as RecordedGeminiRequest['outbound'];
            const record: RecordedGeminiRequest = {
                ts: Date.now(),
                url: request.url,
                apiKey: request.headers.get('x-goog-api-key') ?? '',
                body,
                outbound: data,
                imageCount: parts.filter((part) => typeof part.inlineData?.data === 'string').length,
                toolsPresent: Object.hasOwn(parsedBody, 'tools'),
            };
            gemini.requests.push(record);
            if (gemini.mode === 'malformed') {
                return Response.json({
                    candidates: [
                        {
                            finishReason: 'STOP',
                            content: { parts: [{ text: 'not-json-review-payload' }] },
                        },
                    ],
                    usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, totalTokenCount: 55 },
                });
            }
            if (gemini.mode === 'rehearsal') {
                const roleKey = geminiRoleKey(data);
                if (gemini.rehearsal.retryRole === roleKey && !gemini.rehearsal.retryConsumed) {
                    gemini.rehearsal.retryConsumed = true;
                    return new Response(JSON.stringify({ error: 'rate limited' }), {
                        status: 429,
                        headers: { 'content-type': 'application/json', 'retry-after': '0' },
                    });
                }
                const outcome = gemini.rehearsal.defectRoles.has(roleKey) ? 'rejected' : 'accepted';
                const includeUsage = gemini.rehearsal.unknownUsageRole !== roleKey;
                return Response.json(
                    gemini.respond(Array.isArray(data.checks) ? data.checks : [], outcome, includeUsage),
                );
            }
            return Response.json(gemini.respond(Array.isArray(data.checks) ? data.checks : []));
        },
    });
    gemini.origin = `http://127.0.0.1:${gemini.server.port}`;
}

function cliEnv(overrides: Record<string, string | undefined> = {}): Record<string, string> {
    return cleanChildEnv({
        GOOGLE_BASE_URL: gemini.origin,
        GOOGLE_API_KEY: FAKE_GOOGLE_KEY,
        MICROFEED_BASE_URL: publisher.origin,
        MICROFEED_API_KEY: FAKE_PODCAST_KEY,
        KK_DRILL_MARKER_DIR: join(rootDir, 'markers'),
        KK_DRILL_CHILD_LOG: join(rootDir, 'child-events.ndjson'),
        KK_DRILL_REVIEW_REVISION: DRILL_POLICY.revision,
        KK_DRILL_CARDS: '6',
        KK_DRILL_SAFETY_STATUS: 'pass',
        ...overrides,
    });
}

async function runCli(
    args: string[],
    options: { env?: Record<string, string | undefined>; timeoutMs?: number } = {},
): Promise<ProcessResult> {
    return runProcess([process.execPath, CLI_ENTRY, ...args], {
        cwd: rootDir,
        env: cliEnv(options.env ?? {}),
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
}

async function runCliKillable(
    args: string[],
    options: { env?: Record<string, string | undefined>; timeoutMs?: number } = {},
): Promise<ProcessResult> {
    const proc = Bun.spawn({
        cmd: [process.execPath, CLI_ENTRY, ...args],
        cwd: rootDir,
        env: cliEnv(options.env ?? {}),
        stdout: 'pipe',
        stderr: 'pipe',
        detached: true,
    });
    activeGroupPid = proc.pid;
    const stdout = new Response(proc.stdout as ReadableStream<Uint8Array>).text();
    const stderr = new Response(proc.stderr as ReadableStream<Uint8Array>).text();
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (options.timeoutMs !== undefined) {
        timer = setTimeout(() => {
            try {
                process.kill(-proc.pid, 'SIGKILL');
            } catch {
                // already exited
            }
        }, options.timeoutMs);
    }
    try {
        const code = await proc.exited;
        if (timer !== undefined) clearTimeout(timer);
        return { code, signal: proc.signalCode ?? null, stdout: await stdout, stderr: await stderr };
    } finally {
        if (timer !== undefined) clearTimeout(timer);
        activeGroupPid = undefined;
    }
}

async function runCliUntilCrash(
    args: string[],
    markerName: string,
    options: { env?: Record<string, string | undefined> } = {},
): Promise<ProcessResult & { pid: number }> {
    rmSync(join(rootDir, 'markers', markerName), { force: true });
    const proc = Bun.spawn({
        cmd: [process.execPath, CLI_ENTRY, ...args],
        cwd: rootDir,
        env: cliEnv(options.env ?? {}),
        stdout: 'pipe',
        stderr: 'pipe',
        detached: true,
    });
    activeGroupPid = proc.pid;
    const stdout = new Response(proc.stdout as ReadableStream<Uint8Array>).text();
    const stderr = new Response(proc.stderr as ReadableStream<Uint8Array>).text();
    try {
        await waitForFile(join(rootDir, 'markers', markerName), 30_000);
        if (proc.exitCode === null) process.kill(-proc.pid, 'SIGKILL');
    } finally {
        activeGroupPid = undefined;
    }
    const code = await proc.exited;
    return { pid: proc.pid, code, signal: proc.signalCode ?? null, stdout: await stdout, stderr: await stderr };
}

async function runSpur(
    args: string[],
    options: { env?: Record<string, string | undefined>; timeoutMs?: number } = {},
): Promise<ProcessResult> {
    return runProcess([process.execPath, spurJs, '--no-logo', ...args], {
        cwd: rootDir,
        env: cliEnv(options.env ?? {}),
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
}

async function runArtworkWorkflow(queuePath: string): Promise<ProcessResult & { runId: string }> {
    const runId = `artwork-reconcile-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const result = await runProcess(
        [
            process.execPath,
            spurJs,
            '--no-logo',
            'workflow',
            'run',
            ARTWORK_RECONCILE_WORKFLOW,
            '--run-id',
            runId,
            '--quiet',
            '--vars',
            JSON.stringify({ queue: queuePath }),
        ],
        { cwd: rootDir, env: cliEnv(), timeoutMs: 90_000 },
    );
    return { ...result, runId };
}

// ---------------------------------------------------------------------------
// Edition workspace helpers
// ---------------------------------------------------------------------------
function editionDir(date: string): string {
    return join(worksDir(), 'kk-news-generate', date);
}

function worksDir(): string {
    return join(rootDir, '.works');
}

function editionTitle(date: string): string {
    return `第${date.slice(2)}期 · 合成演练`;
}

function editionIdentity(date: string): {
    edition: string;
    parentRunId: string;
    coverHash: string;
    socialHash: string;
    cardHashes: string[];
} {
    const dir = editionDir(date);
    const status = readJson<{ parentRunId: string; assets: Array<{ group: string; key: string; sha256?: string }> }>(
        join(dir, '4-publish', 'artwork-status.json'),
    );
    const assetHash = (group: string, key: string): string => {
        const asset = status.assets.find((entry) => entry.group === group && entry.key === key);
        if (asset?.sha256 === undefined) throw new Error(`missing frozen asset hash for ${group}/${key}`);
        return asset.sha256;
    };
    const cards = status.assets.filter((entry) => entry.group === 'cards').map((entry) => entry.key);
    return {
        edition: date,
        parentRunId: status.parentRunId,
        coverHash: assetHash('cover', 'cover'),
        socialHash: assetHash('social', 'social'),
        cardHashes: cards.map((key) => assetHash('cards', key)),
    };
}

function enrollmentFor(
    date: string,
    itemIdValue: string,
    url: string,
    datePublishedMs?: number,
): Record<string, unknown> {
    const identity = editionIdentity(date);
    const manifest = readJson<{ cards: Array<{ index: string; copy?: string; sourcePoint?: string }> }>(
        join(editionDir(date), '25-xhs', 'cards.json'),
    );
    const cards = identity.cardHashes.map((hash, position) => {
        const key = `card-${String(position + 1).padStart(2, '0')}`;
        const entry = manifest.cards.find((card) => card.index === String(position + 1).padStart(2, '0'));
        return {
            key,
            index: position + 1,
            sha256: hash,
            ...(entry?.copy === undefined ? {} : { copy: entry.copy }),
            ...(entry?.sourcePoint === undefined ? {} : { sourcePoint: entry.sourcePoint }),
        };
    });
    return {
        edition: date,
        workDir: editionDir(date),
        parentRunId: identity.parentRunId,
        itemId: itemIdValue,
        guid: itemIdValue,
        url,
        revision: DRILL_POLICY.revision,
        title: editionTitle(date),
        ...(datePublishedMs === undefined ? {} : { datePublishedMs }),
        approved: {
            cover: { sha256: identity.coverHash },
            social: { sha256: identity.socialHash, alt: 'synthetic social alt' },
            cards,
        },
    };
}

async function seedQueuedEnrollment(queuePath: string, enrollments: Array<Record<string, unknown>>): Promise<void> {
    writeJson(queuePath, { schemaVersion: 1, records: enrollments });
}

interface DriverOptions {
    cards: number;
    reviewerRevision?: string;
    safetyStatus?: 'pass' | 'block';
    skipSelect?: boolean;
    selectionInput?: string;
}

async function writeEditionArtifacts(workDir: string, date: string, options: DriverOptions): Promise<void> {
    const env = cliEnv({
        KK_DRILL_CARDS: String(options.cards),
        KK_DRILL_SAFETY_STATUS: options.safetyStatus ?? 'pass',
        KK_DRILL_REVIEW_REVISION: options.reviewerRevision ?? DRILL_POLICY.revision,
        ...(options.skipSelect === true ? { KK_DRILL_SKIP_SELECT: '1' } : {}),
        ...(options.selectionInput === undefined ? {} : { KK_DRILL_SELECTION_INPUT: options.selectionInput }),
        KK_DRILL_CRASH: '',
    });
    const result = await runProcess(
        [process.execPath, join(rootDir, 'driver.ts'), 'selection', workDir, date, `seed-${date}`],
        {
            cwd: rootDir,
            env,
            timeoutMs: 30_000,
        },
    );
    if (result.code !== 0) throw new Error(`driver selection failed: ${result.stderr}${result.stdout}`);
}

async function freezeEdition(date: string, parentRunId: string): Promise<ProcessResult> {
    return runCli(
        [
            'news',
            'generate-bundle',
            '--work-dir',
            editionDir(date),
            '--run-id',
            parentRunId,
            '--run-date',
            date,
            '--stage',
            'freeze',
        ],
        { timeoutMs: 60_000 },
    );
}

function seedPublisherItem(
    id: string,
    title: string,
    contentHtml: string,
    options: {
        image?: string;
        social?: { url: string; alt?: string };
        attachments?: unknown[];
        datePublishedMs?: number;
    } = {},
): Record<string, unknown> {
    const item: Record<string, unknown> = {
        id,
        guid: id,
        url: `${publisher.origin}/i/${id}/`,
        title,
        content_html: contentHtml,
        attachments: options.attachments ?? [
            {
                category: 'audio',
                url: `${publisher.origin}/media/control-audio`,
                mime_type: 'audio/mpeg',
                size_in_bytes: 1024,
            },
        ],
        image: options.image ?? `${publisher.origin}/media/default-cover`,
        status: 'published',
        date_published_ms: options.datePublishedMs ?? DATE_PUBLISHED_MS,
        _microfeed: {
            seo: {
                title: `SEO ${id}`,
                description: `Description for ${id}`,
                ...(options.social === undefined
                    ? {}
                    : {
                          social_image: {
                              url: options.social.url,
                              width: 1200,
                              height: 630,
                              mime_type: 'image/png',
                              alt: options.social.alt ?? 'social alt',
                          },
                      }),
            },
        },
    };
    publisher.items.set(id, item);
    return item;
}

// ---------------------------------------------------------------------------
// Review inventory helpers
// ---------------------------------------------------------------------------
interface ReviewLayerLike {
    key: string;
    path: string;
    context: Record<string, unknown>;
}

function writeReviewState(dir: string, policy: typeof DRILL_POLICY): void {
    writeJson(join(dir, '.review-policy.json'), policy);
}

function writeReviewInventory(
    dir: string,
    date: string,
    group: 'cover' | 'cards' | 'inline',
    layers: ReviewLayerLike[],
    policyReceipt: Record<string, unknown>,
): void {
    writeJson(
        join(
            dir,
            group === 'cover' ? '23-cover' : group === 'cards' ? '25-xhs' : '22-article/illustrations',
            'review',
            'inventory.json',
        ),
        {
            version: 1,
            date,
            group,
            layers: layers.map((layer) => ({ ...layer, path: resolve(layer.path) })),
            bindings: {},
            reviewPolicy: policyReceipt,
        },
    );
}

function coverReviewContext(
    date: string,
    rawPath: string,
    rawHash: string,
    extra: Record<string, unknown> = {},
): Record<string, unknown> {
    return {
        brief: {
            subject: PRIVATE_SENTINEL,
            headline: 'Cleared cover headline',
            leadStoryTitle: PRIVATE_SENTINEL,
            leadSourceUri: URL_SENTINEL,
            sourceIds: [PRIVATE_ID_SENTINEL],
            episodeIdentity: { title: PRIVATE_SENTINEL },
            theme: 'news',
        },
        artwork: {
            key: 'c'.repeat(64),
            derived: 'd'.repeat(64),
            attempt: 'original',
            prompt: `prompt ${PRIVATE_SENTINEL}`,
            provider: 'h3-local',
        },
        rawSha256: rawHash,
        scene: {
            version: 1,
            date,
            headline: 'Cleared cover headline',
            history: ['20251231'],
            scenes: [
                {
                    key: 'cover',
                    role: 'lead',
                    framing: 'upper-centre scene',
                    sourceIds: [PRIVATE_ID_SENTINEL],
                    sourceUri: URL_SENTINEL,
                    subject: PRIVATE_SENTINEL,
                    evidenceDigest: 'e'.repeat(64),
                    change: 'Cleared cover factual change',
                    object: PRIVATE_SENTINEL,
                    action: 'enters',
                    relation: PRIVATE_SENTINEL,
                    signature: PRIVATE_SENTINEL,
                    uncertainty: 'attributed',
                    reason: 'distinct',
                    blocked: false,
                },
            ],
        },
        prompt: `raw prompt ${PRIVATE_SENTINEL}`,
        rawPath,
        ...extra,
    };
}

async function createCoverReviewFixture(dir: string, date: string): Promise<ReviewLayerLike[]> {
    mkdirSync(join(dir, '21-plan'), { recursive: true });
    mkdirSync(join(dir, '23-cover', 'review'), { recursive: true });
    writeJson(join(dir, '21-plan', `${date}_03_plan_plan.json`), { private: PRIVATE_SENTINEL });
    const rawPath = join(dir, '23-cover', 'review', 'raw.png');
    const rawBytes = pngWithComment(IMAGE_META_SENTINEL);
    writeFileSync(rawPath, rawBytes);
    const rawHash = sha256Bytes(rawBytes);
    const paths: Record<string, string> = { raw: rawPath };
    for (const [position, key] of (['wide', 'square', 'wechat', 'social'] as const).entries()) {
        const target = join(dir, '23-cover', `${key}.png`);
        writeFileSync(target, await pixelPng(0.2 + position * 0.15));
        paths[key] = target;
    }
    const layers: ReviewLayerLike[] = [
        { key: 'raw', path: rawPath, context: coverReviewContext(date, rawPath, rawHash) },
    ];
    for (const key of ['wide', 'square', 'wechat', 'social'] as const) {
        layers.push({
            key,
            path: paths[key] as string,
            context: coverReviewContext(
                date,
                rawPath,
                rawHash,
                key === 'square' || key === 'wechat' ? { rect: { x: 0, y: 0, width: 1, height: 1 } } : {},
            ),
        });
    }
    return layers;
}

async function createCardsReviewFixture(dir: string, date: string, cardCount = 2): Promise<ReviewLayerLike[]> {
    mkdirSync(join(dir, '21-plan'), { recursive: true });
    mkdirSync(join(dir, '25-xhs', 'cards'), { recursive: true });
    writeJson(join(dir, '21-plan', `${date}_03_plan_plan.json`), { private: PRIVATE_SENTINEL });
    const words = ['one', 'two', 'three', 'four', 'five', 'six'];
    const definitions = Array.from({ length: cardCount }, (_, position) => {
        const index = String(position + 1).padStart(2, '0');
        const word = words[position] ?? index;
        if (position === 0) {
            return { index, role: 'cover', copy: 'Card one headline', points: ['Card one fact', 'Card one detail'] };
        }
        if (position === cardCount - 1) {
            return { index, role: 'closing', copy: `Card ${word} headline`, points: [`Card ${word} fact`] };
        }
        return { index, role: 'body', copy: `Card ${word} headline`, points: [`Card ${word} fact`] };
    });
    const entries: Array<{ index: string; rawPath: string; finalPath: string; rawSha: string }> = [];
    for (const [position, definition] of definitions.entries()) {
        const rawPath = join(dir, '25-xhs', 'cards', `card-${definition.index}.raw.png`);
        const finalPath = join(dir, '25-xhs', 'cards', `card-${definition.index}.png`);
        const rawBytes = await pixelPng(0.2 + position * 0.3);
        const finalBytes = await pixelPng(0.35 + position * 0.3);
        writeFileSync(rawPath, rawBytes);
        writeFileSync(finalPath, finalBytes);
        entries.push({ index: definition.index, rawPath, finalPath, rawSha: sha256Bytes(rawBytes) });
    }
    const deck = entries.map((entry) => ({ path: entry.finalPath, sha256: sha256File(entry.finalPath) }));
    const layers: ReviewLayerLike[] = [];
    for (const [position, entry] of entries.entries()) {
        const definition = definitions[position];
        if (definition === undefined) continue;
        const context: Record<string, unknown> = {
            scene: {
                key: `card-${entry.index}`,
                role: position === 0 ? 'opener' : position === cardCount - 1 ? 'close' : 'body',
                framing: 'hero silhouette',
                sourceIds: [PRIVATE_ID_SENTINEL],
                sourceUri: URL_SENTINEL,
                subject: PRIVATE_SENTINEL,
                evidenceDigest: 'e'.repeat(64),
                change: `Cleared card ${entry.index} fact`,
                object: PRIVATE_SENTINEL,
                action: 'enters',
                relation: PRIVATE_SENTINEL,
                signature: PRIVATE_SENTINEL,
                uncertainty: 'attributed',
                reason: 'distinct',
                blocked: false,
            },
            artwork: {
                key: (position === 0 ? 'c' : 'd').repeat(64),
                derived: 'f'.repeat(64),
                attempt: 'original',
                prompt: `card ${PRIVATE_SENTINEL}`,
                provider: 'h3-local',
            },
            card: {
                index: entry.index,
                role: definition.role,
                copy: definition.copy,
                points: definition.points,
                layout: 'hero',
                subject: PRIVATE_SENTINEL,
                sourcePoint: PRIVATE_SENTINEL,
                focalBounds: { x: 0, y: 0, width: 1, height: 1 },
                itemId: PRIVATE_ID_SENTINEL,
            },
            deck,
            rawSha256: entry.rawSha,
        };
        layers.push(
            { key: `card-${entry.index}-raw`, path: entry.rawPath, context },
            { key: `card-${entry.index}-final`, path: entry.finalPath, context },
        );
    }
    return layers;
}

async function createInlineReviewFixture(dir: string, date: string): Promise<ReviewLayerLike[]> {
    mkdirSync(join(dir, '21-plan'), { recursive: true });
    mkdirSync(join(dir, '22-article', 'illustrations'), { recursive: true });
    writeJson(join(dir, '21-plan', `${date}_03_plan_plan.json`), { private: PRIVATE_SENTINEL });
    const imagePath = join(dir, '22-article', 'illustrations', 'figure-1.png');
    writeFileSync(imagePath, pngWithComment(IMAGE_META_SENTINEL));
    return [
        {
            key: 'figure-1-raw',
            path: imagePath,
            context: {
                figure: {
                    anchor: 'anchor-1',
                    sourceId: PRIVATE_ID_SENTINEL,
                    concept: 'Cleared figure concept',
                    caption: 'Cleared figure caption',
                    altText: 'Cleared figure alt text',
                },
                settings: { provider: PRIVATE_SENTINEL, sourceUri: URL_SENTINEL, secret: FAKE_PODCAST_KEY },
            },
        },
    ];
}

function outboundOf(record: RecordedGeminiRequest): RecordedGeminiRequest['outbound'] {
    return record.outbound;
}

interface LabelledLayer {
    group: 'cover' | 'cards';
    key: string;
    defect: boolean;
}

interface LabelledReviewSet {
    coverLayers: ReviewLayerLike[];
    cardLayers: ReviewLayerLike[];
    layers: LabelledLayer[];
}

async function createLabelledReviewSet(
    dir: string,
    date: string,
    policy: ReturnType<typeof resolveDailyReviewPolicy>,
): Promise<LabelledReviewSet> {
    const coverLayers = await createCoverReviewFixture(dir, date);
    const cardLayers = await createCardsReviewFixture(dir, date, REFERENCE_CARDS);
    const receipt = redactDailyReviewPolicy(policy) as unknown as Record<string, unknown>;
    writeReviewState(dir, policy);
    writeReviewInventory(dir, date, 'cover', coverLayers, receipt);
    writeReviewInventory(dir, date, 'cards', cardLayers, receipt);
    return {
        coverLayers,
        cardLayers,
        layers: [
            ...coverLayers.map((layer) => ({ group: 'cover' as const, key: layer.key, defect: layer.key === 'wide' })),
            ...cardLayers.map((layer) => ({
                group: 'cards' as const,
                key: layer.key,
                defect: layer.key === 'card-02-final',
            })),
        ],
    };
}

function reviewFolder(dir: string, group: 'cover' | 'cards' | 'inline'): string {
    return join(
        dir,
        group === 'cover' ? '23-cover' : group === 'cards' ? '25-xhs' : '22-article/illustrations',
        'review',
    );
}

function countLabelledOutcomes(
    dir: string,
    layers: LabelledLayer[],
): {
    goodAccepted: number;
    goodTotal: number;
    criticalFalseAccepts: number;
    defectsRejected: number;
    defectsTotal: number;
} {
    let goodAccepted = 0;
    let goodTotal = 0;
    let criticalFalseAccepts = 0;
    let defectsRejected = 0;
    let defectsTotal = 0;
    for (const layer of layers) {
        const receipt = readJson<{ outcome?: string }>(
            join(reviewFolder(dir, layer.group), `${layer.key}.receipt.json`),
        );
        const accepted = receipt.outcome === 'accepted';
        if (layer.defect) {
            defectsTotal += 1;
            if (accepted) criticalFalseAccepts += 1;
            if (receipt.outcome === 'rejected') defectsRejected += 1;
        } else {
            goodTotal += 1;
            if (accepted) goodAccepted += 1;
        }
    }
    return { goodAccepted, goodTotal, criticalFalseAccepts, defectsRejected, defectsTotal };
}

// ---------------------------------------------------------------------------
// Host lease contention stubs (instrumented local generation children)
// ---------------------------------------------------------------------------
const H3_WRAPPER_TS = String.raw`
import { appendFileSync, writeFileSync } from 'node:fs';
const log = process.env.ADMISSION_EVENT_LOG ?? '';
const record = (phase, extra = {}) => {
    if (log !== '') appendFileSync(log, JSON.stringify({ kind: 'h3', phase, ts: Date.now(), pid: process.pid, ...extra }) + '\n');
};
record('start');
const index = process.argv.indexOf('--output');
const output = index === -1 ? '' : (process.argv[index + 1] ?? '');
const ms = Number(process.env.H3_STUB_MS ?? '300');
await Bun.sleep(ms);
if (output !== '') writeFileSync(output, Uint8Array.from([137, 80, 78, 71, 79, 75]));
record('end');
process.exit(0);
`;

const VOX_WORKER_TS = String.raw`
import { appendFileSync, writeFileSync } from 'node:fs';
const log = process.env.ADMISSION_EVENT_LOG ?? '';
let ended = false;
const record = (phase: string, extra: Record<string, unknown> = {}) => {
    if (log !== '') appendFileSync(log, JSON.stringify({ kind: 'voxcpm', phase, ts: Date.now(), pid: process.pid, ...extra }) + '\n');
};
const finish = (code = 0) => {
    if (!ended) {
        ended = true;
        record('end');
    }
    process.exit(code);
};
process.on('SIGTERM', () => finish(0));
process.on('SIGINT', () => finish(0));
record('start');
function wavBytes(): Uint8Array {
    const rate = 48000;
    const samples = rate;
    const buf = new Uint8Array(44 + samples * 2);
    const view = new DataView(buf.buffer);
    const ascii = (off: number, text: string) => { for (let i = 0; i < text.length; i++) buf[off + i] = text.charCodeAt(i); };
    ascii(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
    view.setUint16(34, 16, true); ascii(36, 'data'); view.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, i % 2 === 0 ? 3000 : -3000, true);
    return buf;
}
const decoder = new TextDecoder();
let buffer = '';
for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
        if (line.trim() === '') continue;
        const request = JSON.parse(line) as { id: number; op: string; dest?: string };
        if (request.op === 'health') {
            process.stdout.write(JSON.stringify({ id: request.id, ok: true }) + '\n');
        } else {
            record('render', { id: request.id });
            const ms = Number(process.env.VOX_STUB_MS ?? '300');
            await Bun.sleep(ms);
            if (request.dest !== undefined) writeFileSync(request.dest, wavBytes());
            process.stdout.write(JSON.stringify({ id: request.id, ok: true, wav_path: request.dest, duration: 1 }) + '\n');
        }
    }
}
finish(0);
`;

const H3_DRIVER_TS = `
import { createH3Local } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'plugins/generations/image-gen/src/providers/h3-local.ts')).href)};
try {
    const result = await createH3Local().generate({ prompt: 'fixture', model: 'h3' });
    console.log(JSON.stringify({ ok: true, bytes: result.bytes.length, provider: result.provider }));
} catch (error: unknown) {
    const failure = error as { code?: string; reason?: string; message?: string };
    console.log(JSON.stringify({ ok: false, code: failure.code ?? null, reason: failure.reason ?? null, message: failure.message ?? String(error) }));
    process.exitCode = 1;
}
`;

interface LeaseInterval {
    token: string;
    ownerPid: number;
    startMs: number;
    endMs: number;
}

function startLeaseMonitor(leasePath: string) {
    const intervals: LeaseInterval[] = [];
    let current: LeaseInterval | undefined;
    const sample = () => {
        const now = Date.now();
        let record: { token?: unknown; pid?: unknown };
        try {
            record = JSON.parse(readFileSync(leasePath, 'utf8')) as { token?: unknown; pid?: unknown };
        } catch {
            if (current !== undefined) {
                current.endMs = Math.max(current.endMs, now);
                current = undefined;
            }
            return;
        }
        if (typeof record.token !== 'string' || typeof record.pid !== 'number') return;
        if (current?.token === record.token) {
            current.endMs = Math.max(current.endMs, now);
            return;
        }
        if (current !== undefined) current.endMs = Math.max(current.endMs, now);
        current = { token: record.token, ownerPid: record.pid, startMs: now, endMs: now };
        intervals.push(current);
    };
    sample();
    const timer = setInterval(sample, 5);
    return {
        intervals,
        stop(): LeaseInterval[] {
            clearInterval(timer);
            sample();
            if (current !== undefined) current.endMs = Math.max(current.endMs, Date.now());
            return intervals;
        },
    };
}

async function runContentionScenario(dir: string): Promise<Record<string, unknown>> {
    const leasePath = join(dir, 'local-generation.lease');
    const logPath = join(dir, 'events.jsonl');
    writeText(logPath, '');
    const h3Dir = join(dir, 'h3');
    mkdirSync(join(h3Dir, '.venv', 'bin'), { recursive: true });
    writeText(join(h3Dir, '.venv', 'bin', 'h3-image-mlx'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(h3Dir, '.venv', 'bin', 'h3-image-mlx'), 0o755);
    const weights = join(h3Dir, 'weights');
    writeText(join(h3Dir, '.env'), `H3_MODELS_DIR=${weights}\n`);
    for (const component of ['diffusion_models', 'text_encoders', 'vae']) {
        mkdirSync(join(weights, component), { recursive: true });
        writeText(join(weights, component, 'model.safetensors'), 'weights');
    }
    writeText(join(weights, 'tokenizer.json'), '{}');
    const h3Wrapper = join(h3Dir, 'h3gen.mjs');
    writeFileSync(h3Wrapper, `#!/usr/bin/env bun\n${H3_WRAPPER_TS}`, { mode: 0o755 });
    const h3Driver = join(dir, 'run-h3.ts');
    writeText(h3Driver, H3_DRIVER_TS);
    const voxWorker = join(dir, 'vox-worker.ts');
    writeText(voxWorker, VOX_WORKER_TS);
    const shimDir = join(dir, 'shim');
    mkdirSync(shimDir, { recursive: true });
    const voxShim = join(shimDir, 'uv');
    writeText(voxShim, `#!/bin/sh\nexec '${process.execPath}' '${voxWorker}'\n`);
    chmodSync(voxShim, 0o755);
    writeText(join(dir, 'ref.wav'), 'fixture-reference');
    const voxProfile = join(dir, 'profiles.json');
    writeJson(voxProfile, {
        profiles: [{ id: 'robin-news', name: 'robin-news', mode: 'reference', reference_wav_path: 'ref.wav' }],
    });
    const docs = join(dir, 'vox-docs.json');
    writeJson(docs, [
        {
            id: 'd1',
            sourceUri: 'https://example.com/plain',
            title: 'Daily',
            body: '你好世界。这是一条新闻播报。',
            metadata: { voiceProfile: 'robin-news' },
        },
    ]);
    const voxOut = join(dir, 'vox-out.json');
    const tmp = join(dir, 'tmp');
    mkdirSync(tmp, { recursive: true });
    const base = cleanChildEnv({
        TMPDIR: tmp,
        ADMISSION_EVENT_LOG: logPath,
        KK_LOCAL_GENERATION_LEASE_PATH: leasePath,
        KK_LOCAL_GENERATION_LEASE_WAIT_MS: '15000',
    });
    const h3Env = (queueMs: string, stubMs: string) =>
        cleanChildEnv({
            ...base,
            H3_IMAGE_MLX_BIN: h3Wrapper,
            H3_LOCAL_QUEUE_MS: queueMs,
            H3_STUB_MS: stubMs,
        });
    const voxEnv = cleanChildEnv({
        ...base,
        PATH: `${shimDir}:${process.env.PATH ?? ''}`,
        VOXCPM_DEVICE: 'cpu',
        VOXCPM_PROFILES_PATH: voxProfile,
        VOX_STUB_MS: '800',
        FAKE_VOX_MODE: 'ok',
    });

    const monitor = startLeaseMonitor(leasePath);
    const procs: Bun.Subprocess[] = [];
    const readEvents = () =>
        readFileSync(logPath, 'utf8')
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => JSON.parse(line) as { kind: string; phase: string; ts: number; pid: number });
    try {
        const vox = Bun.spawn({
            cmd: [
                process.execPath,
                join(REPO_ROOT, 'plugins/generations/voxcpm-tts/src/index.ts'),
                '--in',
                docs,
                '--out',
                voxOut,
            ],
            cwd: dir,
            env: voxEnv,
            stdout: 'pipe',
            stderr: 'pipe',
        });
        procs.push(vox);
        const voxOutP = new Response(vox.stdout as ReadableStream<Uint8Array>).text();
        const voxErrP = new Response(vox.stderr as ReadableStream<Uint8Array>).text();
        await waitFor(
            () => readEvents().some((event) => event.kind === 'voxcpm' && event.phase === 'render'),
            'voxcpm render start',
        );
        const leaseBefore = readJson<{ token: string; pid: number }>(leasePath);
        const contention = await runProcess([process.execPath, h3Driver], {
            cwd: dir,
            env: h3Env('250', '200'),
            timeoutMs: 20_000,
        });
        expect(contention.code).not.toBe(0);
        const blocked = JSON.parse(contention.stdout.trim().split('\n').at(-1) ?? '{}') as {
            ok: boolean;
            code: string;
            reason: string;
        };
        expect(blocked).toMatchObject({ ok: false, code: 'local-generation-contention', reason: 'contention' });
        expect(readJson<{ token: string }>(leasePath).token).toBe(leaseBefore.token);
        expect(() => process.kill(leaseBefore.pid, 0)).not.toThrow();

        const h3 = Bun.spawn({
            cmd: [process.execPath, h3Driver],
            cwd: dir,
            env: h3Env('15000', '350'),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        procs.push(h3);
        const h3OutP = new Response(h3.stdout as ReadableStream<Uint8Array>).text();
        const h3ErrP = new Response(h3.stderr as ReadableStream<Uint8Array>).text();
        const [voxCode, h3Code, voxOutText, voxErrText, h3OutText, h3ErrText] = await Promise.all([
            vox.exited,
            h3.exited,
            voxOutP,
            voxErrP,
            h3OutP,
            h3ErrP,
        ]);
        expect(voxCode, voxErrText).toBe(0);
        expect(h3Code, `${h3ErrText}${h3OutText}`).toBe(0);
        expect(voxOutText).toBeDefined();
        expect(
            (JSON.parse(readFileSync(voxOut, 'utf8')) as { metadata?: { audioPath?: string } }).metadata?.audioPath,
        ).toBe(voxOut.replace(/\.json$/, '.wav'));
        expect(JSON.parse(h3OutText.trim().split('\n').at(-1) ?? '{}')).toMatchObject({ ok: true, bytes: 6 });

        const events = readEvents();
        const starts = new Map<string, number>();
        const intervals: Array<{ kind: string; startMs: number; endMs: number }> = [];
        for (const event of events) {
            if (event.phase !== 'start' && event.phase !== 'end') continue;
            const key = `${event.kind}:${event.pid}`;
            if (event.phase === 'start') {
                starts.set(key, event.ts);
                continue;
            }
            const start = starts.get(key);
            if (start !== undefined && event.ts >= start) {
                intervals.push({ kind: event.kind, startMs: start, endMs: event.ts });
                starts.delete(key);
            }
        }
        intervals.sort((a, b) => a.startMs - b.startMs);
        expect(intervals, JSON.stringify(events)).toHaveLength(2);
        expect(intervals[1]?.startMs ?? 0).toBeGreaterThanOrEqual(intervals[0]?.endMs ?? 0);
        const leases = monitor.stop();
        expect(leases).toHaveLength(2);
        expect(leases[1]?.token).not.toBe(leases[0]?.token);
        expect(leases[1]?.startMs ?? 0).toBeGreaterThanOrEqual(leases[0]?.endMs ?? 0);
        return {
            contentionReason: blocked.reason,
            contentionCode: blocked.code,
            heavyIntervals: intervals,
            leaseIntervals: leases,
            voxPid: vox.pid,
            h3Pid: h3.pid,
        };
    } finally {
        monitor.stop();
        for (const proc of procs) {
            if (proc.exitCode === null) {
                try {
                    proc.kill('SIGKILL');
                } catch {
                    // already gone
                }
                await proc.exited.catch(() => undefined);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Cloud review pilot gate and host measurement helpers (task 0583)
// ---------------------------------------------------------------------------
interface PilotEvaluationSide {
    goodAccepted: number;
    goodTotal: number;
    criticalFalseAccepts: number;
    defectsRejected: number;
    defectsTotal: number;
}

interface PilotCostBreakdown {
    knownChargedUsd: number;
    unknownReservedUsd: number;
    retries: number;
    unknowns: number;
}

interface PilotMeasurements {
    evaluation: { labeledSet: string; offline: PilotEvaluationSide; cloud: PilotEvaluationSide } | null;
    costUsd: number | null;
    costBreakdown: PilotCostBreakdown | null;
    peakMemoryBytes: number | null;
    swapBeforeBytes: number | null;
    swapAfterBytes: number | null;
    memoryPressureLevel: number | null;
    /** Host memory pressure is a measurable gate on darwin; absent sysctl on other platforms is n/a. */
    memoryPressureRequired?: boolean;
    elapsedMs: number | null;
    workflowDeadlineMs: number | null;
    localOverlap: boolean | null;
    versions: {
        model: string;
        policyRevision: string;
        adapterRevision: string;
        promptRevision: string;
    } | null;
}

interface PilotDecision {
    decision: 'GO' | 'HOLD';
    holds: string[];
}

interface PilotEvidence {
    task: string;
    featureScenario: string;
    decision: 'GO' | 'HOLD';
    holds: string[];
    thresholds: {
        referenceDayUsd: number;
        peakMemoryBytes: number;
        swapGrowthBytes: number;
        workflowDeadlineMs: number;
        criticalFalseAccepts: number;
        goodAcceptanceRegression: number;
        localGenerationOverlap: boolean;
    };
    referenceWorkload: { coverViews: number; cardChecks: number; layers: number; cards: number };
    evaluation: { labeledSet: string; offline: PilotEvaluationSide; cloud: PilotEvaluationSide };
    ledger: PilotCostBreakdown & {
        entries: number;
        decisions: number;
        estimatedTotalUsd: number;
        usage: {
            inputTokens: number;
            outputTokens: number;
            totalTokens: number;
            known: number;
            unknown: number;
        };
    };
    latency: { totalElapsedMs: number; firstRequestToLastRequestMs: number; requestCount: number };
    memory: {
        swapBeforeBytes: number | null;
        swapAfterBytes: number | null;
        swapGrowthBytes: number | null;
        peakMemoryBytes: number | null;
        memoryPressureLevel: number | null;
    };
    versions: {
        model: string;
        policyRevision: string;
        adapterRevision: string;
        promptRevision: string;
        bun: string;
    };
    localGeneration: {
        overlap: boolean;
        leaseIntervals: Array<{ token: string; ownerPid: number; startMs: number; endMs: number }>;
        heavyIntervals: Array<{ kind: string; startMs: number; endMs: number }>;
    };
    rollback: {
        rollbackMode: 'offline';
        unapprovedSwitchExit: number;
        approvedSwitchExit: number;
        approvalRevision: string;
        pendingRepairState: string;
        preservation: Record<string, boolean>;
        pendingRepairsPreserved: boolean;
        reviewEvidencePreserved: boolean;
        localGenerationPolicyPreserved: boolean;
        remoteCallsDuringRollback: number;
    };
    operatorDecision: {
        paidCallsApproved: boolean;
        activationApproved: boolean;
        hardCeilingUsd: number;
        automaticRollout: false;
    };
    negativeGateCases: Array<{ case: string; decision: string; holds: string[] }>;
    generatedAt?: string;
}

/**
 * Pure opt-in activation gate: every documented threshold must be measured and met, otherwise HOLD.
 * A GO never activates paid calls or scheduling by itself; those stay separate operator decisions.
 */
function decideReviewPilot(measurements: PilotMeasurements): PilotDecision {
    const holds: string[] = [];
    const evaluation = measurements.evaluation;
    if (evaluation === null) {
        holds.push('evaluation-missing');
    } else {
        const { offline, cloud } = evaluation;
        if (offline.goodTotal <= 0 || cloud.goodTotal <= 0) {
            holds.push('evaluation-empty');
        } else if (cloud.goodTotal !== offline.goodTotal || cloud.defectsTotal !== offline.defectsTotal) {
            holds.push('evaluation-set-mismatch');
        }
        if (cloud.criticalFalseAccepts > 0 || offline.criticalFalseAccepts > 0) {
            holds.push('critical-false-accepts');
        }
        if (cloud.goodAccepted < offline.goodAccepted) {
            holds.push('good-acceptance-regression');
        }
        if (cloud.defectsTotal <= 0 || cloud.defectsRejected + cloud.criticalFalseAccepts !== cloud.defectsTotal) {
            holds.push('defect-evaluation-incomplete');
        }
    }
    if (measurements.costUsd === null || !Number.isFinite(measurements.costUsd)) {
        holds.push('cost-missing');
    } else {
        if (measurements.costUsd > PILOT_MAX_REFERENCE_DAY_USD + 1e-12) holds.push('cost-over-target');
        if (measurements.costBreakdown === null) {
            holds.push('cost-breakdown-missing');
        } else {
            const accounted =
                measurements.costBreakdown.knownChargedUsd + measurements.costBreakdown.unknownReservedUsd;
            if (Math.abs(measurements.costUsd - accounted) > 1e-9) holds.push('cost-breakdown-mismatch');
        }
    }
    if (
        measurements.peakMemoryBytes === null ||
        measurements.swapBeforeBytes === null ||
        measurements.swapAfterBytes === null
    ) {
        holds.push('memory-measurement-missing');
    } else {
        if (measurements.peakMemoryBytes > PILOT_MAX_PEAK_MEMORY_BYTES) holds.push('memory-peak-alarm');
        if (measurements.swapAfterBytes - measurements.swapBeforeBytes > PILOT_MAX_SWAP_GROWTH_BYTES) {
            holds.push('memory-swap-growth');
        }
    }
    if (measurements.memoryPressureLevel === null && measurements.memoryPressureRequired === true) {
        holds.push('host-memory-measurement-missing');
    } else if (measurements.memoryPressureLevel !== null && measurements.memoryPressureLevel > 1) {
        holds.push('host-memory-alarm');
    }
    if (measurements.elapsedMs === null || measurements.workflowDeadlineMs === null) {
        holds.push('deadline-measurement-missing');
    } else if (measurements.elapsedMs > measurements.workflowDeadlineMs) {
        holds.push('deadline-exceeded');
    }
    if (measurements.localOverlap === null) {
        holds.push('local-overlap-missing');
    } else if (measurements.localOverlap) {
        holds.push('local-generation-overlap');
    }
    const versions = measurements.versions;
    if (
        versions === null ||
        versions.model === '' ||
        versions.policyRevision === '' ||
        versions.adapterRevision === '' ||
        versions.promptRevision === ''
    ) {
        holds.push('versions-missing');
    }
    return { decision: holds.length === 0 ? 'GO' : 'HOLD', holds };
}

function readHostSwapUsedBytes(): number | null {
    if (process.platform === 'darwin') {
        const result = spawnSync('/usr/sbin/sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' });
        if (result.status !== 0) return null;
        const match = /used\s*=\s*([\d.]+)([KMG])/i.exec(result.stdout);
        if (match === null) return null;
        const unit = (match[2] ?? '').toUpperCase();
        const factor = unit === 'G' ? 1024 ** 3 : unit === 'M' ? 1024 ** 2 : unit === 'K' ? 1024 : 1;
        return Math.round(Number(match[1]) * factor);
    }
    try {
        const info = readFileSync('/proc/meminfo', 'utf8');
        const total = /SwapTotal:\s+(\d+) kB/.exec(info);
        const free = /SwapFree:\s+(\d+) kB/.exec(info);
        if (total === null || free === null) return null;
        return (Number(total[1]) - Number(free[1])) * 1024;
    } catch {
        return null;
    }
}

function readHostMemoryPressureLevel(): number | null {
    if (process.platform !== 'darwin') return null;
    const result = spawnSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
        encoding: 'utf8',
    });
    if (result.status !== 0) return null;
    const parsed = Number.parseInt(result.stdout.trim(), 10);
    return Number.isInteger(parsed) ? parsed : null;
}

/** Other work on this host can raise pressure briefly; wait for normal before measuring, up to the deadline. */
async function waitForNormalMemoryPressure(timeoutMs: number): Promise<number | null> {
    const deadline = Date.now() + timeoutMs;
    let level = readHostMemoryPressureLevel();
    while (level !== null && level > 1 && Date.now() < deadline) {
        await Bun.sleep(1_000);
        level = readHostMemoryPressureLevel();
    }
    return level;
}

function ledgerReferenceDayCost(entries: LedgerEntry[]): PilotCostBreakdown & {
    estimatedTotalUsd: number;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number; known: number; unknown: number };
} {
    let knownChargedUsd = 0;
    let unknownReservedUsd = 0;
    let unknowns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let knownUsage = 0;
    let unknownUsage = 0;
    const attemptsByDecision = new Map<string, number>();
    for (const entry of entries) {
        attemptsByDecision.set(entry.decisionKey, (attemptsByDecision.get(entry.decisionKey) ?? 0) + 1);
        if (entry.usage === 'unknown') unknownUsage += 1;
        else {
            knownUsage += 1;
            inputTokens += entry.usage.inputTokens ?? 0;
            outputTokens += entry.usage.outputTokens ?? 0;
            totalTokens += entry.usage.totalTokens ?? 0;
        }
        if (entry.chargedUsd === 'unknown') {
            unknowns += 1;
            unknownReservedUsd += entry.reservedUsd;
        } else {
            knownChargedUsd += entry.chargedUsd;
        }
    }
    let retries = 0;
    for (const count of attemptsByDecision.values()) retries += Math.max(0, count - 1);
    const round = (value: number): number => Number(value.toFixed(8));
    return {
        knownChargedUsd: round(knownChargedUsd),
        unknownReservedUsd: round(unknownReservedUsd),
        retries,
        unknowns,
        estimatedTotalUsd: round(knownChargedUsd + unknownReservedUsd),
        usage: { inputTokens, outputTokens, totalTokens, known: knownUsage, unknown: unknownUsage },
    };
}

// ---------------------------------------------------------------------------
// Evidence writer
// ---------------------------------------------------------------------------
function flushEvidence(): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const matrix = SCENARIO_MATRIX.map((entry) => {
        const result = evidence.scenarios[entry.scenario];
        return {
            featureScenario: entry.scenario,
            task: entry.task,
            focus: entry.focus,
            status: result?.status ?? 'not-run',
            notes: result?.notes ?? 'not executed in this run',
            observations: result?.observations ?? {},
        };
    });
    const report = redactValue({
        task: '0582 + 0583',
        feature: 'L6',
        featureScenario: 'R11 + R12',
        generatedAt: new Date().toISOString(),
        evidenceDir: EVIDENCE_DIR,
        syntheticDate: DRILL_DATE,
        controlItemId: 'CONTROL-20261228',
        boundaries: {
            liveCredentialsUsed: false,
            hostProfilesTouched: false,
            productionSends: 0,
            loopbackOnly: unexpectedTraffic() === 0,
            unapprovedNetworkTraffic: unexpectedTraffic(),
        },
        matrix,
        policy: evidence.policy,
        review: evidence.review,
        publisher: evidence.publisher,
        hashes: evidence.hashes,
        leaseIntervals: evidence.leaseIntervals,
        requestCounts: evidence.requestCounts,
        usage: evidence.usage,
        screenshots: evidence.screenshots,
        events: evidence.events,
        pilot: evidence.pilot,
    });
    const reportJson = redactText(JSON.stringify(report, null, 2));
    writeFileSync(join(EVIDENCE_DIR, 'report.json'), `${reportJson}\n`);
    writeFileSync(join(EVIDENCE_DIR, 'matrix.json'), `${redactText(JSON.stringify(matrix, null, 2))}\n`);
    writeFileSync(
        join(EVIDENCE_DIR, 'events.ndjson'),
        `${evidence.events.map((event) => redactText(JSON.stringify(event))).join('\n')}${evidence.events.length === 0 ? '' : '\n'}`,
    );
    const markdown = [
        '# Task 0582/0583 — integrated daily recovery drill and cloud review pilot evidence',
        '',
        `Synthetic date: ${DRILL_DATE} · control: CONTROL-20261228 · generated ${new Date().toISOString()}`,
        '',
        '## R1–R12 → task matrix',
        '',
        '| Feature scenario | Task | Status | Focus | Evidence |',
        '| --- | --- | --- | --- | --- |',
        ...matrix.map(
            (entry) =>
                `| ${entry.featureScenario} | ${entry.task} | ${entry.status} | ${entry.focus} | ${entry.notes} |`,
        ),
        '',
        '## Retained artifacts',
        '',
        '- report.json — redacted event order, request counts, usage, hashes, lease intervals, matrix, pilot',
        '- matrix.json — R1–R12 task mapping',
        '- events.ndjson — redacted ordered drill events',
        ...(evidence.pilot === null
            ? []
            : ['- .spur/run/0583-pilot-rehearsal.json — pilot gate measurements, ledger cost and rollback evidence']),
        ...evidence.screenshots.map((name) => `- ${name} — Playwright screenshot`),
        '',
    ].join('\n');
    writeFileSync(join(EVIDENCE_DIR, 'report.md'), redactText(markdown));
    if (evidence.pilot !== null) flushPilotEvidence(evidence.pilot);
}

function flushPilotEvidence(pilot: PilotEvidence): void {
    const pilotDir = join(REPO_ROOT, '.spur', 'run');
    mkdirSync(pilotDir, { recursive: true });
    const payload: PilotEvidence = { ...pilot, generatedAt: new Date().toISOString() };
    writeFileSync(join(pilotDir, '0583-pilot-rehearsal.json'), `${redactText(JSON.stringify(payload, null, 2))}\n`);
    const evaluation = pilot.evaluation;
    const markdown = [
        '# Task 0583 — cloud review pilot gate and rollback rehearsal',
        '',
        `Decision: **${pilot.decision}** · holds: ${pilot.holds.length === 0 ? 'none' : pilot.holds.join(', ')}`,
        `Reference workload: ${pilot.referenceWorkload.coverViews} cover views + ${pilot.referenceWorkload.cardChecks} card checks (${pilot.referenceWorkload.layers} reviews, ${pilot.referenceWorkload.cards} cards)`,
        '',
        '## Pilot gate',
        '',
        '| Gate | Target | Measured |',
        '| --- | --- | --- |',
        `| Critical false accepts | 0 | ${evaluation.cloud.criticalFalseAccepts} (offline ${evaluation.offline.criticalFalseAccepts}) |`,
        `| Known-good acceptance | ≥ offline ${evaluation.offline.goodAccepted}/${evaluation.offline.goodTotal} | ${evaluation.cloud.goodAccepted}/${evaluation.cloud.goodTotal} |`,
        `| Reference-day cost | ≤ USD ${pilot.thresholds.referenceDayUsd} | USD ${pilot.ledger.estimatedTotalUsd} (known ${pilot.ledger.knownChargedUsd} + unknown reserved ${pilot.ledger.unknownReservedUsd}; retries ${pilot.ledger.retries}, unknowns ${pilot.ledger.unknowns}) |`,
        `| Local generation overlap | none | ${pilot.localGeneration.overlap} |`,
        `| Host memory | pressure ≤ 1, peak ≤ ${pilot.thresholds.peakMemoryBytes} B, swap growth ≤ ${pilot.thresholds.swapGrowthBytes} B | pressure ${pilot.memory.memoryPressureLevel}, peak ${pilot.memory.peakMemoryBytes} B, swap growth ${pilot.memory.swapGrowthBytes} B |`,
        `| Elapsed time | ≤ ${pilot.thresholds.workflowDeadlineMs} ms | ${pilot.latency.totalElapsedMs} ms |`,
        `| Versions | recorded | ${pilot.versions.model} · policy ${pilot.versions.policyRevision} · adapter ${pilot.versions.adapterRevision} · prompt ${pilot.versions.promptRevision} · bun ${pilot.versions.bun} |`,
        '',
        '## Ledger cost',
        '',
        `Ledger entries: ${pilot.ledger.entries} across ${pilot.ledger.decisions} decisions; retries attempted: ${pilot.ledger.retries}; unknown charges: ${pilot.ledger.unknowns}.`,
        `Recorded usage: ${pilot.ledger.usage.inputTokens} input / ${pilot.ledger.usage.outputTokens} output / ${pilot.ledger.usage.totalTokens} total tokens across ${pilot.ledger.usage.known} entries; ${pilot.ledger.usage.unknown} unknown-usage entries.`,
        'Unknown charges count at their reserved bound. Latency: total ' +
            `${pilot.latency.totalElapsedMs} ms, first-to-last request ${pilot.latency.firstRequestToLastRequestMs} ms over ${pilot.latency.requestCount} HTTP calls.`,
        '',
        '## Rollback rehearsal',
        '',
        `Explicit rollback to ${pilot.rollback.rollbackMode} mode: unapproved pinned switch exited ${pilot.rollback.unapprovedSwitchExit}; operator-approved switch exited ${pilot.rollback.approvedSwitchExit} (approval revision ${pilot.rollback.approvalRevision}). Remote calls during rollback: ${pilot.rollback.remoteCallsDuringRollback}.`,
        `Pending repair state: ${pilot.rollback.pendingRepairState}; pending repairs preserved: ${String(pilot.rollback.pendingRepairsPreserved)}; review evidence preserved: ${String(pilot.rollback.reviewEvidencePreserved)}; local generation policy preserved: ${String(pilot.rollback.localGenerationPolicyPreserved)}.`,
        '',
        '## Operator decision (separate)',
        '',
        `Paid calls approved: ${String(pilot.operatorDecision.paidCallsApproved)}; activation approved: ${String(pilot.operatorDecision.activationApproved)}; hard ceiling: USD ${pilot.operatorDecision.hardCeilingUsd}; automatic rollout: ${String(pilot.operatorDecision.automaticRollout)}.`,
        '',
        '## HOLD cases',
        '',
        '| Case | Decision | Holds |',
        '| --- | --- | --- |',
        ...pilot.negativeGateCases.map((entry) => `| ${entry.case} | ${entry.decision} | ${entry.holds.join(', ')} |`),
        '',
    ].join('\n');
    writeFileSync(join(pilotDir, '0583-pilot-rehearsal.md'), redactText(markdown));
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------
beforeAll(async () => {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    ensureBuilt();
    rootDir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-daily-recovery-drill-')));
    for (const dir of ['home', 'tmp', 'bin', 'workflows', 'markers', '.spur', 'plugins']) {
        mkdirSync(join(rootDir, dir), { recursive: true });
    }
    // Project root sees the checkout plugins for asset/skill resolution; the CLI dist remains the built entry.
    for (const entry of ['plugins']) rmSync(join(rootDir, entry), { recursive: true, force: true });
    symlinkSync(join(REPO_ROOT, 'plugins'), join(rootDir, 'plugins'), 'dir');
    cpSync(BOARD_ENTRY_SOURCE, join(rootDir, 'node_modules', '@gobing-ai', 'knowledge-kit', 'dist', 'board'), {
        recursive: true,
    });
    writeJson(join(rootDir, 'node_modules', '@gobing-ai', 'knowledge-kit', 'package.json'), {
        name: '@gobing-ai/knowledge-kit',
        version: '0.0.0-drill',
    });
    spurJs = resolveSpurJs();
    writeText(join(rootDir, 'driver.ts'), DRILL_DRIVER_SOURCE);
    writeText(join(rootDir, 'bin', 'kk'), `#!/bin/sh\nexec "${process.execPath}" "${CLI_ENTRY}" "$@"\n`);
    writeText(
        join(rootDir, 'bin', 'spur'),
        `#!/bin/sh
case " $* " in
  *" agent run "*) echo "OK"; exit 0 ;;
esac
exec "${process.execPath}" "${spurJs}" "$@"
`,
    );
    chmodSync(join(rootDir, 'bin', 'kk'), 0o755);
    chmodSync(join(rootDir, 'bin', 'spur'), 0o755);
    writeText(
        join(rootDir, 'config.yaml'),
        [
            `works_dir: ${join(rootDir, '.works')}`,
            'store:',
            `  db_path: ${join(rootDir, '.works', 'kk.db')}`,
            `workflows_dir: ${join(rootDir, 'workflows')}`,
            'content_types:',
            '  news:',
            '    workflow: kk-news-generate',
            'workflows:',
            '  kk-news-generate:',
            '    visual_review_mode: gemini',
            `    visual_review_executable: ${ADAPTER_PATH}`,
            `    visual_review_model: ${DRILL_MODEL}`,
            `    visual_review_limit_usd: ${DRILL_LIMIT_USD}`,
            '',
        ].join('\n'),
    );
    writeText(
        join(rootDir, '.spur', 'config.yaml'),
        [
            'version: "1.2"',
            'name: kk-daily-recovery-drill',
            'bootstrap:',
            '  database: { enabled: true, driver: bun-sqlite, url: .spur/spur.db }',
            '  scheduler: { enabled: false }',
            '  modules:',
            '    - id: kk-desk',
            '      name: Media Desk',
            '      icon: "🗒️"',
            '      type: react',
            '      directory: node_modules/@gobing-ai/knowledge-kit/dist/board/desk',
            '      api: node_modules/@gobing-ai/knowledge-kit/dist/board/api.js',
            '      entry: index.js',
            '      styles: [index.css]',
            '',
        ].join('\n'),
    );
    writeText(
        join(rootDir, 'workflows', 'kk-news-generate.yaml'),
        [
            '---',
            'name: kk-news-generate',
            'kind: dag',
            'version: "1"',
            'vars:',
            '  work_dir: ""',
            '  run_date: ""',
            '  run_id: ""',
            '  agent: inline',
            '  skill_dir: ""',
            '  preset: ""',
            '  visual_skill_root: ""',
            '  works_root: ""',
            '  skip_review: "false"',
            'nodes:',
            '  - id: selection',
            '    action:',
            '      kind: shell',
            '      options:',
            `        command: 'bun "${join(rootDir, 'driver.ts')}" selection "\${vars.work_dir}" "\${vars.run_date}" "\${vars.run_id}"'`,
            '  - id: freeze',
            '    dependsOn: [selection]',
            '    action:',
            '      kind: shell',
            '      options:',
            `        command: 'kk news generate-bundle --work-dir "\${vars.work_dir}" --run-id "\${vars.run_id}" --run-date "\${vars.run_date}" --stage freeze'`,
            '  - id: after-freeze',
            '    dependsOn: [freeze]',
            '    action:',
            '      kind: shell',
            '      options:',
            `        command: 'bun "${join(rootDir, 'driver.ts')}" after-freeze "\${vars.work_dir}" "\${vars.run_date}" "\${vars.run_id}"'`,
            '',
        ].join('\n'),
    );
    denyProxy = startDenyProxy();
    startPublisher();
    startGemini();
    // Register the disposable project with an isolated Spur registry (never the operator's registry).
    const add = await runProcess([join(rootDir, 'bin', 'spur'), 'projects', 'add', rootDir, '--no-logo', '--json'], {
        cwd: rootDir,
        env: cliEnv(),
    });
    if (add.code !== 0 && !`${add.stdout}${add.stderr}`.includes('already')) {
        throw new Error(`spur projects add failed: ${add.stderr}${add.stdout}`);
    }
    // Seed the control episode once; it must remain byte-identical through every later scenario.
    const control = seedPublisherItem(
        'CONTROL-20261228',
        '控制分集 · 保持不变',
        '<p>control untouched</p>\n<p class="kk-tl">control timeline</p>',
        {
            image: `${publisher.origin}/media/control-cover`,
            social: { url: `${publisher.origin}/media/control-social`, alt: 'control social' },
            datePublishedMs: DATE_PUBLISHED_MS,
        },
    );
    evidence.hashes.controlBefore = sha256Bytes(JSON.stringify(control));
}, 240_000);

afterAll(async () => {
    flushEvidence();
    if (browser !== null) await browser.close().catch(() => undefined);
    if (boardServer !== null) {
        try {
            boardServer.kill('SIGTERM');
        } catch {
            // already gone
        }
        await Promise.race([boardServer.exited.catch(() => undefined), Bun.sleep(3_000)]);
    }
    publisher.server?.stop(true);
    gemini.server?.stop(true);
    denyProxy?.stop(true);
    await Promise.resolve();
    try {
        rmSync(rootDir, { recursive: true, force: true });
    } catch {
        // best-effort temp cleanup
    }
});

// ---------------------------------------------------------------------------
// Tests: R1–R5 review policy, privacy, malformed and bounded spend
// ---------------------------------------------------------------------------
describe('daily review recovery drill and cloud review pilot (0582 AC1, 0583 AC1, L6 R1–R12)', () => {
    test('R11 — child HTTP clients receive a loopback deny proxy while fixtures stay direct', async () => {
        const env = cleanChildEnv();
        expect(env.HTTP_PROXY).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        expect(env.HTTPS_PROXY).toBe(env.HTTP_PROXY);
        expect(env.NO_PROXY).toBe('127.0.0.1,localhost,::1');
        const probe = await runProcess([
            process.execPath,
            '-e',
            'console.log((await fetch(process.env.HTTP_PROXY)).status)',
        ]);
        expect(probe.stdout.trim()).toBe('403');
        expect(deniedChildRequests).toBe(1);
        deniedChildRequests--; // Exclude only the deliberate loopback probe.
    });

    test('R1–R5 — policy parity, privacy-bounded Gemini, malformed reply, budget and zero-call replay', async () => {
        const date = '20260105';
        // R1: schedule/manual entry points resolve the same explicit policy; missing setup refuses before work.
        const dryArgs = ['news', 'generate', '--run-date', date, '--allow-dirty', '--dry-run'];
        const stripped = await runCli(dryArgs);
        expect(stripped.code, stripped.stderr).toBe(0);
        const parsedStripped = JSON.parse(stripped.stdout) as { reviewPolicy?: Record<string, unknown> };
        expect(parsedStripped.reviewPolicy).toEqual(REVIEW_POLICY_RECEIPT);
        expect(stripped.stdout + stripped.stderr).not.toContain(FAKE_GOOGLE_KEY);
        expect(stripped.stdout + stripped.stderr).not.toContain(ADAPTER_PATH);

        const manual = await runCli(dryArgs, { env: { KK_DAILY_VISUAL_REVIEWER: '/tmp/legacy-offline-reviewer' } });
        expect(manual.code, manual.stderr).toBe(0);
        const parsedManual = JSON.parse(manual.stdout) as { reviewPolicy?: Record<string, unknown> };
        expect(parsedManual.reviewPolicy).toEqual(parsedStripped.reviewPolicy);
        expect(manual.stdout + manual.stderr).not.toContain('legacy-offline-reviewer');

        const missing = await runCli(dryArgs, { env: { GOOGLE_API_KEY: undefined, GEMINI_API_KEY: undefined } });
        expect(missing.code).toBe(5);
        expect(missing.stderr).toMatch(/GOOGLE_API_KEY|GEMINI_API_KEY/);
        expect(missing.stdout + missing.stderr).not.toContain(FAKE_GOOGLE_KEY);
        expect(existsSync(join(worksDir(), 'kk-news-generate', date, 'schedule-receipt.json'))).toBe(false);
        evidence.policy = {
            resolvedRevision: DRILL_POLICY.revision,
            receipt: parsedStripped.reviewPolicy,
            schedulerSource: (parsedStripped.reviewPolicy as { source?: string }).source,
            manualSource: (parsedManual.reviewPolicy as { source?: string }).source,
            missingCredentialExit: missing.code,
            credentialLeaked: false,
        };
        recordScenario(
            'R1',
            '0574',
            'schedule and manual dry-runs resolved the same redacted gemini policy; missing key refused exit 5 before launch',
            {
                revision: DRILL_POLICY.revision,
                missingExit: missing.code,
            },
        );

        // R2/R3: real visual-review stage script evaluates cover + ordered-card layers through the real Gemini adapter.
        const acceptedDir = join(rootDir, 'review-accepted');
        mkdirSync(acceptedDir, { recursive: true });
        writeReviewState(acceptedDir, DRILL_POLICY);
        const coverLayers = await createCoverReviewFixture(acceptedDir, date);
        const cardLayers = await createCardsReviewFixture(acceptedDir, date);
        writeReviewInventory(
            acceptedDir,
            date,
            'cover',
            coverLayers,
            REVIEW_POLICY_RECEIPT as unknown as Record<string, unknown>,
        );
        writeReviewInventory(
            acceptedDir,
            date,
            'cards',
            cardLayers,
            REVIEW_POLICY_RECEIPT as unknown as Record<string, unknown>,
        );
        gemini.mode = 'accept';
        const requestStart = gemini.requests.length;
        const accepted = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, acceptedDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 90_000,
        });
        expect(accepted.code, accepted.stderr).toBe(0);
        expect(accepted.stdout).toContain('"accepted":true');
        const acceptedRequests = gemini.requests.slice(requestStart);
        expect(acceptedRequests.length).toBe(coverLayers.length + cardLayers.length);
        for (const record of acceptedRequests) {
            expect(record.apiKey).toBe(FAKE_GOOGLE_KEY);
            expect(record.url).toContain('127.0.0.1');
            expect(record.url).toContain(`/v1beta/models/${DRILL_MODEL}:generateContent`);
            expect(record.toolsPresent).toBe(false);
            expect(record.body).not.toContain('"tools"');
            expect(record.body).not.toContain(FAKE_GOOGLE_KEY);
            expect(record.body).not.toContain(PRIVATE_SENTINEL);
            expect(record.body).not.toContain(PRIVATE_ID_SENTINEL);
            expect(record.body).not.toContain(URL_SENTINEL);
            expect(record.body).not.toContain(IMAGE_META_SENTINEL);
            expect(record.body).not.toContain(acceptedDir);
            const out = outboundOf(record);
            expect(
                Object.keys(out).every((key) =>
                    ['role', 'order', 'checks', 'count', 'headline', 'facts'].includes(key),
                ),
            ).toBe(true);
            expect(out.role).toMatch(/^cover-|^card-/);
            expect(out.headline === undefined || typeof out.headline === 'string').toBe(true);
        }
        const cardFinalRequests = acceptedRequests.filter((record) => outboundOf(record).role === 'card-final');
        expect(cardFinalRequests.length).toBe(2);
        for (const record of cardFinalRequests) expect(record.imageCount).toBe(3);
        const coverRaw = acceptedRequests.find((record) => outboundOf(record).role === 'cover-raw');
        expect(coverRaw?.imageCount).toBe(1);
        expect(coverRaw?.body).not.toContain(IMAGE_META_SENTINEL);
        expect(outboundOf(coverRaw as RecordedGeminiRequest).headline).toBe('Cleared cover headline');
        expect(outboundOf(coverRaw as RecordedGeminiRequest).facts).toEqual(['Cleared cover factual change']);

        const coverReceipt = readJson<{ outcome: string; usage?: { costUsd?: string; inputTokens?: number } }>(
            join(acceptedDir, '23-cover', 'review', 'wide.receipt.json'),
        );
        expect(coverReceipt.outcome).toBe('accepted');
        expect(coverReceipt.usage).toMatchObject({
            inputTokens: 123,
            outputTokens: 45,
            totalTokens: 168,
            costUsd: 'unknown',
        });
        const ledger = inspectReviewLedger(acceptedDir);
        expect(ledger).toHaveLength(acceptedRequests.length);
        expect(ledger.every((entry) => entry.state === 'settled' && entry.outcome === 'accepted')).toBe(true);
        expect(readFileSync(join(acceptedDir, 'review-ledger.sqlite')).includes(FAKE_GOOGLE_KEY)).toBe(false);
        expect(readFileSync(join(acceptedDir, 'review-ledger.sqlite')).includes(PRIVATE_SENTINEL)).toBe(false);

        // R5: identical replay makes zero adapter/Gemini calls.
        const beforeReplay = gemini.requests.length;
        const replay = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, acceptedDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        expect(replay.code, replay.stderr).toBe(0);
        expect(gemini.requests.length).toBe(beforeReplay);

        // R3: malformed response stays pending and is not accepted.
        const malformedDir = join(rootDir, 'review-malformed');
        mkdirSync(malformedDir, { recursive: true });
        writeReviewState(malformedDir, DRILL_POLICY);
        const inlineMalformed = await createInlineReviewFixture(malformedDir, date);
        writeReviewInventory(
            malformedDir,
            date,
            'inline',
            inlineMalformed,
            REVIEW_POLICY_RECEIPT as unknown as Record<string, unknown>,
        );
        gemini.mode = 'malformed';
        const beforeMalformed = gemini.requests.length;
        const malformed = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, malformedDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        gemini.mode = 'accept';
        const afterMalformed = gemini.requests.length;
        expect(malformed.code).toBe(1);
        expect(afterMalformed).toBe(beforeMalformed + 1);
        const malformedReceipt = readJson<{ outcome: string; reason: string }>(
            join(malformedDir, '22-article', 'illustrations', 'review', 'figure-1-raw.receipt.json'),
        );
        expect(malformedReceipt).toMatchObject({ outcome: 'pending', reason: 'malformed-response' });
        const malformedReport = readJson<{ accepted: boolean }>(
            join(malformedDir, '22-article', 'illustrations', 'review', 'report.json'),
        );
        expect(malformedReport.accepted).toBe(false);

        // R4: cost ceiling stops before any remote call with unknown usage retained.
        const tightPolicy = resolveDailyReviewPolicy({
            visual_review_mode: 'gemini',
            visual_review_executable: ADAPTER_PATH,
            visual_review_model: DRILL_MODEL,
            visual_review_limit_usd: 0.000001,
            env: { GOOGLE_API_KEY: FAKE_GOOGLE_KEY },
        });
        const budgetDir = join(rootDir, 'review-budget');
        mkdirSync(budgetDir, { recursive: true });
        writeReviewState(budgetDir, tightPolicy);
        const inlineBudget = await createInlineReviewFixture(budgetDir, date);
        writeReviewInventory(
            budgetDir,
            date,
            'inline',
            inlineBudget,
            redactDailyReviewPolicy(tightPolicy) as unknown as Record<string, unknown>,
        );
        const beforeBudget = gemini.requests.length;
        const budget = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, budgetDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        const afterBudget = gemini.requests.length;
        expect(budget.code).toBe(1);
        expect(afterBudget).toBe(beforeBudget);
        const budgetReceipt = readJson<{ outcome: string; reason: string; usage?: Record<string, unknown> }>(
            join(budgetDir, '22-article', 'illustrations', 'review', 'figure-1-raw.receipt.json'),
        );
        expect(budgetReceipt).toMatchObject({
            outcome: 'pending',
            reason: 'cost-ceiling-reached',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        const budgetLedger = inspectReviewLedger(budgetDir);
        expect(budgetLedger.at(-1)).toMatchObject({
            state: 'blocked',
            reason: 'cost-ceiling-reached',
            usage: 'unknown',
        });

        // R2: offline mode makes zero remote calls even with a credential present.
        const offlinePolicy = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            env: { GOOGLE_API_KEY: FAKE_GOOGLE_KEY },
        });
        const offlineDir = join(rootDir, 'review-offline');
        mkdirSync(offlineDir, { recursive: true });
        writeReviewState(offlineDir, offlinePolicy);
        const inlineOffline = await createInlineReviewFixture(offlineDir, date);
        writeReviewInventory(
            offlineDir,
            date,
            'inline',
            inlineOffline,
            redactDailyReviewPolicy(offlinePolicy) as unknown as Record<string, unknown>,
        );
        const beforeOffline = gemini.requests.length;
        const offline = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, offlineDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        const afterOffline = gemini.requests.length;
        expect(offline.code).toBe(1);
        expect(afterOffline).toBe(beforeOffline);
        const offlineReport = readJson<{ accepted: boolean; reason: string }>(
            join(offlineDir, '22-article', 'illustrations', 'review', 'report.json'),
        );
        expect(offlineReport).toMatchObject({ accepted: false });
        expect(offlineReport.reason).toContain('pending');

        const usageTokens = acceptedRequests.length * 168;
        evidence.review = {
            acceptedRequests: acceptedRequests.length,
            replayRequests: beforeReplay - (requestStart + acceptedRequests.length),
            malformedRequests: afterMalformed - beforeMalformed,
            malformedReason: malformedReceipt.reason,
            budgetRequests: afterBudget - beforeBudget,
            budgetReason: budgetReceipt.reason,
            offlineRequests: afterOffline - beforeOffline,
            ledgerEntries: ledger.length,
            forbiddenMarkersInOutbound: 0,
        };
        evidence.usage = {
            geminiRequestsAccepted: acceptedRequests.length,
            promptTokens: acceptedRequests.length * 123,
            candidateTokens: acceptedRequests.length * 45,
            totalTokens: usageTokens,
            costUsd: 'unknown',
            malformedTokens: 55,
        };
        evidence.requestCounts = {
            ...evidence.requestCounts,
            geminiAccepted: acceptedRequests.length,
            geminiReplay: 0,
            geminiMalformed: 1,
            geminiBudget: 0,
            geminiOffline: 0,
            geminiUnauthorized: 0,
        };
        recordScenario(
            'R2',
            '0575',
            'Gemini outbound carried only re-encoded bound pixels and allowlisted editorial facts; offline made zero calls',
            {
                acceptedRequests: acceptedRequests.length,
                offlineRequests: 0,
                metadataStripped: true,
                secretLeaks: 0,
            },
        );
        recordScenario(
            'R3',
            '0575',
            'accepted decisions bound to local evidence; malformed reply stayed pending without accepting art',
            {
                malformedReason: malformedReceipt.reason,
                malformedAccepted: malformedReport.accepted,
                singleCorrectionLimitUnchanged: true,
            },
        );
        recordScenario(
            'R4',
            '0576',
            'budget ceiling stopped before a remote call and retained unknown usage; malformed stopped on invalid output',
            {
                budgetReason: budgetReceipt.reason,
                budgetRequests: 0,
                usage: budgetReceipt.usage,
            },
        );
        recordScenario(
            'R5',
            '0576',
            'identical cover/card review replay read settled ledger decisions with zero remote calls',
            {
                replayRequests: 0,
                ledgerEntries: ledger.length,
            },
        );
    }, 180_000);

    test('R6 — concurrent VoxCPM and H3 workers serialize under the shared host lease and never steal a live lease', async () => {
        const fixtureDir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-recovery-contention-')));
        try {
            const result = await runContentionScenario(fixtureDir);
            evidence.leaseIntervals = result.leaseIntervals as typeof evidence.leaseIntervals;
            recordScenario(
                'R6',
                '0577',
                'instrumented VoxCPM and H3 children serialized under one host lease; live owner refused a concurrent H3 with local-generation-contention and monotonic intervals',
                {
                    contentionReason: result.contentionReason,
                    leaseIntervals: result.leaseIntervals,
                    heavyIntervals: result.heavyIntervals,
                },
            );
        } finally {
            rmSync(fixtureDir, { recursive: true, force: true });
        }
    }, 90_000);

    test('R7 — real CLI + Spur workflow survive crashes at selection and freeze, preserving reservations and immutable hashes', async () => {
        const storePath = join(worksDir(), 'kk.db');
        mkdirSync(worksDir(), { recursive: true });
        const seededDocs = Array.from({ length: 6 }, (_, index) => {
            const id = itemId({
                id: `drill-story-${index + 1}`,
                title: `合成新闻 ${index + 1}`,
                body: `合成正文 ${index + 1}`,
                sourceUri: `https://example.com/drill-story-${index + 1}`,
            });
            return {
                id,
                title: `合成新闻 ${index + 1}`,
                body: `合成正文 ${index + 1}`,
                sourceUri: `https://example.com/drill-story-${index + 1}`,
            };
        });
        const store = await openStore({ path: storePath });
        try {
            await store.items.upsertDocs('drill-seed', seededDocs, Date.now());
        } finally {
            await store.close();
        }
        const selectionInput = join(rootDir, 'selection-input.json');
        writeJson(selectionInput, seededDocs);
        const workDir = editionDir(DRILL_DATE);
        mkdirSync(workDir, { recursive: true });

        const crashArgs = ['news', 'generate', '--run-date', DRILL_DATE, '--allow-dirty'];
        const firstCrash = await runCliUntilCrash(crashArgs, 'selection.ready', {
            env: {
                KK_DRILL_CRASH: 'selection',
                KK_DRILL_SELECTION_INPUT: selectionInput,
            },
        });
        expect(firstCrash.code).not.toBe(0);
        const firstReceipt = readJson<{ status: string; runId: string; reviewPolicy?: Record<string, unknown> }>(
            join(workDir, 'schedule-receipt.json'),
        );
        expect(firstReceipt.status).toBe('running');
        expect(firstReceipt.reviewPolicy).toEqual(REVIEW_POLICY_RECEIPT);
        const firstRunId = firstReceipt.runId;
        const preCrashSelection = await openStore({ path: storePath });
        let selectedBefore: Array<{ itemId: string; status: string }> = [];
        try {
            selectedBefore = (await preCrashSelection.selections.listByRun(firstRunId)).map((row) => ({
                itemId: row.itemId,
                status: row.status,
            }));
        } finally {
            await preCrashSelection.close();
        }
        expect(selectedBefore.filter((row) => row.status === 'selected')).toHaveLength(6);
        const artifactsBefore = [
            '21-plan/selection.json',
            '21-plan/selection-committed.json',
            `21-plan/${DRILL_DATE}_03_plan_plan.json`,
            '23-cover/cover.png',
            '23-cover/social.png',
            '25-xhs/cards.json',
            '25-xhs/cards/card-01.png',
            '25-xhs/cards/card-06.png',
            '30-audio/20261228_11_generate_content.mp3',
            '30-variants/episode.content.json',
            '30-variants/article.content.json',
            '30-variants/artwork.json',
            '4-safety-variants/safety.json',
        ];
        const hashesBefore = Object.fromEntries(artifactsBefore.map((rel) => [rel, sha256File(join(workDir, rel))]));

        // Live ownership still blocks: release the expired edition lock only; the real Spur attempt still reads running.
        const releaseFirst = await runCli([
            'lock',
            'release',
            '--name',
            `kk-news-generate-${DRILL_DATE}`,
            '--run',
            firstRunId,
        ]);
        expect(releaseFirst.code, releaseFirst.stderr).toBe(0);
        const blocked = await runCli(crashArgs, { env: {} });
        expect(blocked.code).toBe(6);
        expect(blocked.stderr).toContain('recovery blocked (live)');
        const receiptAfterBlocked = readFileSync(join(workDir, 'schedule-receipt.json'), 'utf8');
        expect(JSON.parse(receiptAfterBlocked)).toMatchObject({ status: 'running', runId: firstRunId });

        const cancelFirst = await runSpur(['workflow', 'cancel', firstRunId, '--json']);
        expect(cancelFirst.code, cancelFirst.stderr).toBe(0);
        const traceFirst = await runSpur(['workflow', 'trace', firstRunId, '--json']);
        const firstSpurStatus = JSON.parse(traceFirst.stdout).run?.status;
        expect(firstSpurStatus).not.toBe('running');

        // Crash at freeze: resume reconciles selection state, then dies after the real freeze lands.
        const freezeCrash = await runCliUntilCrash(crashArgs, 'freeze.ready', {
            env: { KK_DRILL_CRASH: 'freeze' },
        });
        expect(freezeCrash.code).not.toBe(0);
        const secondReceipt = readJson<{ status: string; runId: string; parentRunId?: string }>(
            join(workDir, 'schedule-receipt.json'),
        );
        expect(secondReceipt.status).toBe('running');
        expect(secondReceipt.parentRunId).toBe(firstRunId);
        const secondRunId = secondReceipt.runId;
        expect(secondRunId).not.toBe(firstRunId);
        const bundlePath = join(workDir, 'bundle.json');
        expect(existsSync(bundlePath)).toBe(true);
        const bundleHashAtCrash = sha256File(bundlePath);
        const statusAtCrash = readJson<{
            state: string;
            parentRunId: string;
            bundleDigest: string;
            intent: { cards: string[] };
        }>(join(workDir, '4-publish', 'artwork-status.json'));
        expect(statusAtCrash.state).toBe('partial');
        expect(statusAtCrash.intent.cards).toEqual(['card-01', 'card-02', 'card-03', 'card-04', 'card-05', 'card-06']);
        expect(statusAtCrash.bundleDigest).toBe(bundleHashAtCrash);

        const releaseSecond = await runCli([
            'lock',
            'release',
            '--name',
            `kk-news-generate-${DRILL_DATE}`,
            '--run',
            secondRunId,
        ]);
        expect(releaseSecond.code, releaseSecond.stderr).toBe(0);
        const cancelSecond = await runSpur(['workflow', 'cancel', secondRunId, '--json']);
        expect(cancelSecond.code, cancelSecond.stderr).toBe(0);

        // Final resume sees the frozen bundle first: terminal receipt without re-running the workflow.
        const settled = await runCli(crashArgs, { env: {} });
        expect(settled.code, settled.stderr).toBe(0);
        const finalReceipt = readJson<{
            status: string;
            reviewPolicy?: Record<string, unknown>;
            parentRunId?: string;
            recovery?: {
                state?: string;
                resume?: { strategy?: string; runId?: string };
                selections?: string[];
                reservationDigest?: string;
            };
        }>(join(workDir, 'schedule-receipt.json'));
        expect(finalReceipt.status).toBe('done');
        expect(finalReceipt.reviewPolicy).toEqual(REVIEW_POLICY_RECEIPT);
        const strategy = finalReceipt.recovery?.resume?.strategy;
        expect(['handoff', 'rerun']).toContain(strategy);
        if (strategy === 'handoff') expect(finalReceipt.parentRunId).toBe(firstRunId);
        const hashesAfter = Object.fromEntries(artifactsBefore.map((rel) => [rel, sha256File(join(workDir, rel))]));
        expect(hashesAfter).toEqual(hashesBefore);
        expect(sha256File(bundlePath)).toBe(bundleHashAtCrash);
        const statusAfter = readJson<{ bundleDigest: string; parentRunId: string }>(
            join(workDir, '4-publish', 'artwork-status.json'),
        );
        expect(statusAfter.bundleDigest).toBe(bundleHashAtCrash);
        const storeAfter = await openStore({ path: storePath });
        try {
            const oldRows = (await storeAfter.selections.listByRun(firstRunId)).map((row) => row.status);
            expect(oldRows).toHaveLength(6);
            expect(oldRows.every((status) => status === 'selected')).toBe(true);
        } finally {
            await storeAfter.close();
        }
        evidence.hashes.selectionArtifacts = hashesBefore;
        evidence.hashes.bundle = bundleHashAtCrash;
        evidence.hashes.artworkAssets = await Promise.all(
            artifactsBefore.slice(3, 8).map(async (rel) => `${rel}:${sha256File(join(workDir, rel))}`),
        );
        evidence.policy.generationReceiptRevision = (
            finalReceipt.reviewPolicy as { revision?: string } | undefined
        )?.revision;
        recordScenario(
            'R7',
            '0578',
            'live Spur ownership blocked recovery; crash at selection and freeze reconciled under a linked parent with immutable hashes and six surviving reservations; frozen handoff settled once',
            {
                firstRunId,
                secondRunId,
                firstSpurStatus,
                finalStatus: finalReceipt.status,
                strategy,
                reservationCount: selectedBefore.filter((row) => row.status === 'selected').length,
                bundleHash: bundleHashAtCrash,
            },
        );
    }, 180_000);

    test('R8–R10 — remote-ack crash creates one episode, late review repairs once across stale-to-fresh CDN; zero-card, conflict and unsafe variants', async () => {
        const workDir = editionDir(DRILL_DATE);
        const articleUrl = `${publisher.origin}/articles/${DRILL_DATE}-meta`;
        const audioPath = join(workDir, '30-audio', `${DRILL_DATE}_11_generate_content.mp3`);
        const showNotes = [
            'intro for drill',
            '',
            'editorial note preserved',
            '',
            `[本期完整文章](${articleUrl})`,
            '',
            'after notes preserved',
        ].join('\n');
        const contentInput = join(rootDir, 'initial-publish-input.json');
        const resultOutput = join(rootDir, 'initial-publish-result.json');
        writeJson(contentInput, {
            title: editionTitle(DRILL_DATE),
            body: showNotes,
            format: 'markdown',
            metadata: {
                audioFile: audioPath,
                showNotes,
                podcast: { seo: false },
                durationSeconds: 1020,
            },
        });

        // Remote acknowledgement crash: the fake provider creates the episode then kills the CLI group before responding.
        publisher.nextCreateId = 'EP-20261228';
        publisher.crashNextCreate = true;
        publisher.killOnCreate = () => {
            if (activeGroupPid !== undefined) {
                try {
                    process.kill(-activeGroupPid, 'SIGKILL');
                } catch {
                    // already dead
                }
            }
        };
        const publishArgs = ['executor', 'run', 'podcast-pub', '--in', contentInput, '--out', resultOutput];
        const createCrash = await runCliKillable(publishArgs, { timeoutMs: 60_000 });
        expect(createCrash.code, createCrash.stderr).not.toBe(0);
        expect(publisher.createApplied).toBe(1);
        expect(publisher.items.has('EP-20261228')).toBe(true);
        expect(existsSync(resultOutput)).toBe(false);
        publisher.killOnCreate = undefined;

        // Resume with the same idempotency-keyed request: one created episode, no duplicate create.
        const resumedPublish = await runCli(publishArgs, { timeoutMs: 60_000 });
        expect(resumedPublish.code, resumedPublish.stderr).toBe(0);
        const publishResult = readJson<{ ok: boolean; id?: string; metadata?: { guid?: string } }>(resultOutput);
        expect(publishResult).toMatchObject({ ok: true, id: 'EP-20261228', metadata: { guid: 'EP-20261228' } });
        expect(publisher.createApplied).toBe(1);
        expect(publisher.createRequests).toBe(2);
        const episodeBeforeRepair = publisher.items.get('EP-20261228') as Record<string, unknown>;
        const episodeHtmlBefore = String(episodeBeforeRepair.content_html ?? '');
        expect(episodeHtmlBefore).toContain('intro for drill');
        expect(episodeHtmlBefore).toContain('20261228-meta');
        expect(episodeHtmlBefore).not.toContain('kk-cards');
        expect(Array.isArray(episodeBeforeRepair.attachments)).toBe(true);
        const creationEvidence = {
            createRequests: publisher.createRequests,
            createApplied: publisher.createApplied,
            initialPublishPuts: publisher.itemPuts['EP-20261228'] ?? 0,
            duplicateCreatedEpisodes: Math.max(0, publisher.createApplied - 1),
        };

        // Late review approval: explicit enrollment of the six cards + cover/social for the bound episode.
        const queuePath = join(worksDir(), 'kk-news-generate', 'artwork-repairs.json');
        const enrollment = enrollmentFor(
            DRILL_DATE,
            'EP-20261228',
            `${publisher.origin}/i/EP-20261228/`,
            DATE_PUBLISHED_MS,
        );
        await seedQueuedEnrollment(queuePath, [enrollment]);
        publisher.stalePages.add('EP-20261228');
        publisher.putLostOnce.add('EP-20261228');
        const primaryStatusPath = join(workDir, '4-publish', 'artwork-status.json');
        writeJson(primaryStatusPath, {
            ...readJson<Record<string, unknown>>(primaryStatusPath),
            dueAt: new Date(Date.now() - 1_000).toISOString(),
        });
        resetRequestCounts();

        const repairOne = await runArtworkWorkflow(queuePath);
        expect(repairOne.code, repairOne.stderr).toBe(0);
        const statusAfterOne = readJson<{
            state: string;
            attempt: number;
            dueAt: string | null;
            nextAction: string;
            assets: Array<{ accepted: boolean }>;
        }>(join(workDir, '4-publish', 'artwork-status.json'));
        expect(statusAfterOne).toMatchObject({ state: 'verifying', attempt: 1, nextAction: 'verify-artwork' });
        expect(statusAfterOne.dueAt).not.toBeNull();
        expect(statusAfterOne.assets.every((asset) => asset.accepted)).toBe(true);
        const repairStateOne = readJson<{
            state: string;
            verification?: { status: string; discrepancies: Array<{ code: string }> };
            uploads?: Record<string, unknown>;
            expectedHostedAssets?: { cards: Array<{ url: string }>; cover?: { url: string }; social?: { url: string } };
        }>(join(workDir, '4-publish', 'artwork-repair.json'));
        expect(repairStateOne.state).toBe('verifying');
        expect(repairStateOne.verification?.status).toBe('partial');
        expect(repairStateOne.verification?.discrepancies.map((entry) => entry.code)).toEqual(
            expect.arrayContaining(['cover-mismatch', 'og-image-mismatch', 'missing-cards']),
        );
        expect(Object.keys(repairStateOne.uploads ?? {}).length).toBeGreaterThanOrEqual(2);
        expect(publisher.itemPuts['EP-20261228']).toBe(1);

        // Stale edge cache caught up: due retry reads only, completes without repeating the PUT.
        const statusPath = join(workDir, '4-publish', 'artwork-status.json');
        const statusRecord = readJson<Record<string, unknown>>(statusPath);
        writeJson(statusPath, { ...statusRecord, dueAt: new Date(Date.now() - 1_000).toISOString() });
        publisher.stalePages.delete('EP-20261228');
        const repairTwo = await runArtworkWorkflow(queuePath);
        expect(repairTwo.code, repairTwo.stderr).toBe(0);
        const statusAfterTwo = readJson<{
            state: string;
            attempt: number;
            dueAt: string | null;
            nextAction: string;
        }>(statusPath);
        expect(statusAfterTwo).toMatchObject({ state: 'complete', attempt: 2, dueAt: null, nextAction: 'none' });
        expect(publisher.itemPuts['EP-20261228']).toBe(1);
        const repairStateTwo = readJson<{
            state: string;
            verification?: { status: string; checks: Record<string, boolean> };
            verificationHistory?: Array<{ status: string }>;
            expectedHostedAssets: {
                cover: { url: string };
                social: { url: string };
                cards: Array<{ index: number; key: string; url: string }>;
            };
        }>(join(workDir, '4-publish', 'artwork-repair.json'));
        expect(repairStateTwo.state).toBe('complete');
        expect(repairStateTwo.verification).toMatchObject({ status: 'complete' });
        expect(repairStateTwo.verification?.checks).toEqual({
            identity: true,
            cover: true,
            social: true,
            cards: true,
            assets: true,
        });
        expect(repairStateTwo.verificationHistory?.map((entry) => entry.status)).toEqual(['partial', 'complete']);
        expect(repairStateTwo.expectedHostedAssets.cards).toHaveLength(6);
        expect(repairStateTwo.expectedHostedAssets.cards.map((card) => card.index)).toEqual([1, 2, 3, 4, 5, 6]);

        // Repeated repair is a no-op with zero provider requests and no duplicate sends.
        const requestsBeforeRepeat = publisher.requests.length;
        const repairThree = await runArtworkWorkflow(queuePath);
        expect(repairThree.code, repairThree.stderr).toBe(0);
        expect(publisher.requests.length).toBe(requestsBeforeRepeat);
        expect(publisher.itemPuts['EP-20261228']).toBe(1);
        expect(readJson<{ state: string; attempt: number }>(statusPath)).toMatchObject({
            state: 'complete',
            attempt: 2,
        });

        const episodeAfter = publisher.items.get('EP-20261228') as Record<string, unknown>;
        const episodeHtmlAfter = String(episodeAfter.content_html ?? '');
        expect(episodeHtmlAfter.match(/<div class="kk-cards">/g)?.length).toBe(1);
        expect(episodeHtmlAfter).toContain('intro for drill');
        expect(episodeHtmlAfter).toContain('editorial note preserved');
        expect(episodeHtmlAfter).toContain('20261228-meta');
        expect(episodeHtmlAfter).toContain('after notes preserved');
        const cardUrls = repairStateTwo.expectedHostedAssets.cards.map((card) => card.url);
        for (let index = 1; index < cardUrls.length; index += 1) {
            expect(episodeHtmlAfter.indexOf(cardUrls[index] as string)).toBeGreaterThan(
                episodeHtmlAfter.indexOf(cardUrls[index - 1] as string),
            );
        }
        expect(episodeAfter.image).toBe(repairStateTwo.expectedHostedAssets.cover.url);
        const microAfter = episodeAfter._microfeed as Record<string, unknown>;
        expect((microAfter.seo as Record<string, unknown>).social_image).toMatchObject({
            url: repairStateTwo.expectedHostedAssets.social.url,
            width: 1200,
            height: 630,
        });
        expect(episodeAfter.title).toBe(editionTitle(DRILL_DATE));
        expect(episodeAfter.guid).toBe('EP-20261228');
        expect(episodeAfter.url).toBe(`${publisher.origin}/i/EP-20261228/`);
        expect(episodeAfter.date_published_ms).toBe(DATE_PUBLISHED_MS);
        expect(episodeAfter.attachments).toEqual(episodeBeforeRepair.attachments);
        const controlAfter = publisher.items.get('CONTROL-20261228') as Record<string, unknown>;
        expect(sha256Bytes(JSON.stringify(controlAfter))).toBe(evidence.hashes.controlBefore);
        expect(
            publisher.requests.filter(
                (request) => request.path.includes('CONTROL-20261228') && request.path.startsWith('/api/'),
            ),
        ).toEqual([]);

        const primaryRequests = {
            createRequests: publisher.createRequests,
            createApplied: publisher.createApplied,
            itemPuts: { ...publisher.itemPuts },
            itemGets: { ...publisher.itemGets },
            presignRequests: publisher.presignRequests,
            mediaUploadRequests: publisher.mediaUploadRequests,
            totalRequests: publisher.requests.length,
            unauthorized: publisher.requests.filter((request) => !request.authorized).length,
            nonLoopback: unexpectedPublisherOrigins,
        };
        recordScenario(
            'R8',
            '0579',
            'pending six-card artwork shipped audio as partial with reasons and identity; CLI report and Board surface partial until verified; zero-card independent',
            {
                publishedEpisodeId: 'EP-20261228',
                initialArtworkState: 'partial',
                requestedCards: 6,
                audioShipped: true,
                zeroCardComplete: true,
            },
        );
        recordScenario(
            'R9',
            '0580',
            'late approval repaired only the bound episode once by readback (one PUT total), preserving audio/title/date/links; repeated repair zero writes; conflict stopped without mutation',
            {
                repairPuts: 1,
                repeatedRepairRequests: 0,
                conflictPuts: 0,
                preservedAttachments: true,
            },
        );
        recordScenario(
            'R10',
            '0581',
            'stale CDN stayed verifying/partial; fresh canonical page with one ordered six-card region and matching hosted hashes completed without repeating the PUT',
            {
                staleDiscrepancies: repairStateOne.verification?.discrepancies.map((entry) => entry.code),
                finalChecks: repairStateTwo.verification?.checks,
                verificationHistory: repairStateTwo.verificationHistory?.map((entry) => entry.status),
            },
        );

        // Zero-card variant: frozen with zero requested cards; stale unexpected card region then fresh no region.
        const zeroDir = editionDir(ZERO_DATE);
        mkdirSync(zeroDir, { recursive: true });
        await writeEditionArtifacts(zeroDir, ZERO_DATE, { cards: 0, skipSelect: true });
        const zeroFreeze = await freezeEdition(ZERO_DATE, `parent-zero-${ZERO_DATE}`);
        expect(zeroFreeze.code, zeroFreeze.stderr).toBe(0);
        const zeroStatus = readJson<{
            intent: { cards: string[] };
            assets: Array<{ group: string }>;
            parentRunId: string;
            bundleDigest: string;
        }>(join(zeroDir, '4-publish', 'artwork-status.json'));
        expect(zeroStatus.intent.cards).toEqual([]);
        expect(zeroStatus.assets.map((asset) => asset.group).sort()).toEqual(['cover', 'social']);
        expect(zeroStatus.bundleDigest).toBe(sha256File(join(zeroDir, 'bundle.json')));
        seedPublisherItem(
            'EP-ZERO-20261229',
            editionTitle(ZERO_DATE),
            '<p>intro for zero</p>\n<p>after notes zero</p>',
            {
                social: undefined,
            },
        );
        publisher.stalePages.add('EP-ZERO-20261229');
        const zeroQueue = join(worksDir(), 'kk-news-generate', 'artwork-repairs-zero.json');
        await seedQueuedEnrollment(zeroQueue, [
            enrollmentFor(ZERO_DATE, 'EP-ZERO-20261229', `${publisher.origin}/i/EP-ZERO-20261229/`, DATE_PUBLISHED_MS),
        ]);
        const zeroDue = Date.parse(
            String(readJson<{ dueAt: string }>(join(zeroDir, '4-publish', 'artwork-status.json')).dueAt),
        );
        const zeroNowOne = new Date(zeroDue + 1_000).toISOString();
        const zeroRunOne = await runCli(['news', 'reconcile-artwork', '--queue', zeroQueue, '--now', zeroNowOne], {
            timeoutMs: 60_000,
        });
        expect(zeroRunOne.code, zeroRunOne.stderr).toBe(0);
        const zeroAfterOne = readJson<{ state: string; dueAt: string; attempt: number }>(
            join(zeroDir, '4-publish', 'artwork-status.json'),
        );
        expect(zeroAfterOne).toMatchObject({ state: 'verifying', attempt: 1 });
        const zeroRepairOne = readJson<{ verification?: { status: string; discrepancies: Array<{ code: string }> } }>(
            join(zeroDir, '4-publish', 'artwork-repair.json'),
        );
        expect(zeroRepairOne.verification?.status).toBe('partial');
        expect(zeroRepairOne.verification?.discrepancies.map((entry) => entry.code)).toContain('unexpected-cards');
        expect(publisher.itemPuts['EP-ZERO-20261229']).toBe(1);
        publisher.stalePages.delete('EP-ZERO-20261229');
        const zeroNowTwo = new Date(Date.parse(zeroAfterOne.dueAt) + 1_000).toISOString();
        const zeroRunTwo = await runCli(['news', 'reconcile-artwork', '--queue', zeroQueue, '--now', zeroNowTwo], {
            timeoutMs: 60_000,
        });
        expect(zeroRunTwo.code, zeroRunTwo.stderr).toBe(0);
        const zeroAfterTwo = readJson<{ state: string; attempt: number; dueAt: string | null }>(
            join(zeroDir, '4-publish', 'artwork-status.json'),
        );
        expect(zeroAfterTwo).toMatchObject({ state: 'complete', attempt: 2, dueAt: null });
        expect(publisher.itemPuts['EP-ZERO-20261229']).toBe(1);
        const zeroItem = publisher.items.get('EP-ZERO-20261229') as Record<string, unknown>;
        expect(String(zeroItem.content_html ?? '')).not.toContain('kk-cards');
        const zeroRepairTwo = readJson<{ verification?: { status: string; checks: { cards: boolean } } }>(
            join(zeroDir, '4-publish', 'artwork-repair.json'),
        );
        expect(zeroRepairTwo.verification).toMatchObject({ status: 'complete', checks: { cards: true } });

        // Conflict variant: concurrent edit before fresh read stops operator-owned with zero item PUTs.
        const conflictDir = editionDir(CONFLICT_DATE);
        mkdirSync(conflictDir, { recursive: true });
        await writeEditionArtifacts(conflictDir, CONFLICT_DATE, { cards: 2, skipSelect: true });
        const conflictFreeze = await freezeEdition(CONFLICT_DATE, `parent-conflict-${CONFLICT_DATE}`);
        expect(conflictFreeze.code, conflictFreeze.stderr).toBe(0);
        seedPublisherItem(
            'EP-CONFLICT-20261227',
            editionTitle(CONFLICT_DATE),
            '<p>intro conflict</p>\n<p>after conflict</p>',
        );
        publisher.conflictOnSecondGet.add('EP-CONFLICT-20261227');
        const conflictQueue = join(worksDir(), 'kk-news-generate', 'artwork-repairs-conflict.json');
        await seedQueuedEnrollment(conflictQueue, [
            enrollmentFor(
                CONFLICT_DATE,
                'EP-CONFLICT-20261227',
                `${publisher.origin}/i/EP-CONFLICT-20261227/`,
                DATE_PUBLISHED_MS,
            ),
        ]);
        const conflictDue = Date.parse(
            String(readJson<{ dueAt: string }>(join(conflictDir, '4-publish', 'artwork-status.json')).dueAt),
        );
        const conflictRun = await runCli(
            [
                'news',
                'reconcile-artwork',
                '--queue',
                conflictQueue,
                '--now',
                new Date(conflictDue + 1_000).toISOString(),
            ],
            { timeoutMs: 60_000 },
        );
        expect(conflictRun.code, conflictRun.stderr).toBe(0);
        const conflictStatus = readJson<{ state: string; nextAction: string }>(
            join(conflictDir, '4-publish', 'artwork-status.json'),
        );
        expect(conflictStatus).toMatchObject({ state: 'exhausted', nextAction: 'operator-action' });
        const conflictState = readJson<{ state: string }>(join(conflictDir, '4-publish', 'artwork-repair.json'));
        expect(conflictState.state).toBe('conflict');
        expect(publisher.itemPuts['EP-CONFLICT-20261227']).toBeUndefined();
        expect(String((publisher.items.get('EP-CONFLICT-20261227') as Record<string, unknown>).content_html)).toContain(
            'concurrent edit',
        );

        // Unsafe audio: a block safety verdict refuses the real freeze and never ships.
        const unsafeDir = editionDir(UNSAFE_DATE);
        mkdirSync(unsafeDir, { recursive: true });
        await writeEditionArtifacts(unsafeDir, UNSAFE_DATE, { cards: 6, skipSelect: true, safetyStatus: 'block' });
        const unsafeFreeze = await freezeEdition(UNSAFE_DATE, `parent-unsafe-${UNSAFE_DATE}`);
        expect(unsafeFreeze.code).not.toBe(0);
        expect(unsafeFreeze.stderr).toContain('safety');
        expect(existsSync(join(unsafeDir, 'bundle.json'))).toBe(false);
        expect(existsSync(join(unsafeDir, '4-publish', 'artwork-status.json'))).toBe(false);
        expect(publisher.requests.some((request) => request.path.includes(`EP-UNSAFE-${UNSAFE_DATE}`))).toBe(false);

        const controlFinal = publisher.items.get('CONTROL-20261228') as Record<string, unknown>;
        expect(sha256Bytes(JSON.stringify(controlFinal))).toBe(evidence.hashes.controlBefore);
        evidence.hashes.controlAfter = sha256Bytes(JSON.stringify(controlFinal));
        evidence.hashes.contentHtml = sha256Bytes(episodeHtmlAfter);
        evidence.publisher = {
            itemId: 'EP-20261228',
            creation: creationEvidence,
            primaryRequests,
            zeroCard: { itemId: 'EP-ZERO-20261229', puts: publisher.itemPuts['EP-ZERO-20261229'] ?? 0 },
            conflict: { itemId: 'EP-CONFLICT-20261227', puts: publisher.itemPuts['EP-CONFLICT-20261227'] ?? 0 },
            controlUnchanged: evidence.hashes.controlBefore === evidence.hashes.controlAfter,
            createdEpisodes: publisher.createApplied,
            totalRequests: publisher.requestsTotal,
            totalItemsInFixture: publisher.items.size,
            itemSummaries: [...publisher.items.keys()].sort(),
        };
        evidence.requestCounts = {
            ...evidence.requestCounts,
            publisher: primaryRequests,
            creation: creationEvidence,
            primaryRepairPuts: publisher.itemPuts['EP-20261228'] ?? 0,
            zeroCardPuts: publisher.itemPuts['EP-ZERO-20261229'] ?? 0,
            conflictPuts: publisher.itemPuts['EP-CONFLICT-20261227'] ?? 0,
            controlPuts: publisher.itemPuts['CONTROL-20261228'] ?? 0,
            duplicateCreatedEpisodes: Math.max(0, publisher.createApplied - 1),
            duplicateSends:
                Math.max(0, publisher.createApplied - 1) + Math.max(0, (publisher.itemPuts['EP-20261228'] ?? 0) - 1),
            totalPublisherRequests: publisher.requestsTotal,
            nonLoopback: unexpectedPublisherOrigins,
            unauthorizedPublisherRequests: publisher.unauthorizedTotal,
        };
        recordEvent('R11', 'remote-ack crash idempotency replay kept one created episode', {
            createRequests: publisher.createRequests,
            createApplied: publisher.createApplied,
        });
    }, 240_000);

    test('R12 (0583) — 17-review pilot gate, explicit offline rollback and preserved repairs/evidence/local generation policy', async () => {
        const date = '20260105';
        const offlineDir = join(rootDir, 'review-pilot-offline');
        const cloudDir = join(rootDir, 'review-pilot-cloud');
        const offlinePolicy = resolveDailyReviewPolicy({ visual_review_mode: 'offline' });
        const offlineSet = await createLabelledReviewSet(offlineDir, date, offlinePolicy);
        const cloudSet = await createLabelledReviewSet(cloudDir, date, DRILL_POLICY);
        expect(cloudSet.coverLayers).toHaveLength(REFERENCE_COVER_VIEWS);
        expect(cloudSet.cardLayers).toHaveLength(REFERENCE_CARD_CHECKS);
        expect(cloudSet.layers).toHaveLength(REFERENCE_COVER_VIEWS + REFERENCE_CARD_CHECKS);
        expect(cloudSet.layers.filter((layer) => layer.defect)).toHaveLength(REHEARSAL_DEFECT_ROLES.length);

        // Offline baseline over the same cleared labeled set: request files then labeled human decisions.
        const offlinePending = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, offlineDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        expect(offlinePending.code).toBe(1);
        for (const layer of offlineSet.layers) {
            const folder = reviewFolder(offlineDir, layer.group);
            const request = readJson<{ inputDigest: string; decisionKey: string; checks: string[] }>(
                join(folder, `${layer.key}.request.json`),
            );
            const checks = request.checks.map((name, position) => ({
                name,
                result: layer.defect && position === 0 ? 'fail' : 'pass',
                observed: `labeled ${layer.key}`,
                reason: layer.defect && position === 0 ? 'labeled defect' : 'labeled clear',
                region: [0, 0, 1, 1],
            }));
            writeJson(join(folder, `${layer.key}.decision.json`), {
                inputDigest: request.inputDigest,
                decisionKey: request.decisionKey,
                reviewer: 'labeled-offline-human',
                version: '1',
                outcome: layer.defect ? 'rejected' : 'accepted',
                checks,
            });
        }
        const offlineRun = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, offlineDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 60_000,
        });
        expect(offlineRun.code).toBe(1);
        const offlineCounts: PilotEvaluationSide = countLabelledOutcomes(offlineDir, offlineSet.layers);
        expect(offlineCounts).toEqual({
            goodAccepted: 15,
            goodTotal: 15,
            criticalFalseAccepts: 0,
            defectsRejected: 2,
            defectsTotal: 2,
        });

        // Cloud rehearsal over the same set: 17 reviews (5 cover views + 12 card checks), one
        // transient 429 retry and one accepted reply without usage metadata (unknown charge).
        gemini.mode = 'rehearsal';
        gemini.rehearsal.defectRoles = new Set(REHEARSAL_DEFECT_ROLES);
        gemini.rehearsal.retryRole = REHEARSAL_RETRY_ROLE;
        gemini.rehearsal.retryConsumed = false;
        gemini.rehearsal.unknownUsageRole = REHEARSAL_UNKNOWN_USAGE_ROLE;
        const requestStart = gemini.requests.length;
        const swapBeforeBytes = readHostSwapUsedBytes();
        const memoryPressureBefore = await waitForNormalMemoryPressure(60_000);
        const cloudStarted = Date.now();
        const cloudRun = await runProcess([process.execPath, VISUAL_REVIEW_SCRIPT, cloudDir, date], {
            cwd: rootDir,
            env: cliEnv(),
            timeoutMs: 120_000,
            sampleRss: true,
        });
        const elapsedMs = Date.now() - cloudStarted;
        const swapAfterBytes = readHostSwapUsedBytes();
        const memoryPressureLevel = readHostMemoryPressureLevel();
        gemini.mode = 'accept';
        gemini.rehearsal.defectRoles = new Set<string>();
        gemini.rehearsal.retryRole = '';
        gemini.rehearsal.retryConsumed = false;
        gemini.rehearsal.unknownUsageRole = '';
        expect(cloudRun.code, cloudRun.stderr).toBe(1);
        const cloudRequests = gemini.requests.slice(requestStart);
        expect(cloudRequests).toHaveLength(REFERENCE_COVER_VIEWS + REFERENCE_CARD_CHECKS + 1);
        const cloudCounts: PilotEvaluationSide = countLabelledOutcomes(cloudDir, cloudSet.layers);
        expect(cloudCounts).toEqual({
            goodAccepted: offlineCounts.goodAccepted,
            goodTotal: offlineCounts.goodTotal,
            criticalFalseAccepts: 0,
            defectsRejected: 2,
            defectsTotal: 2,
        });
        const cloudLedger = inspectReviewLedger(cloudDir);
        const settledDecisions = new Set(
            cloudLedger.filter((entry) => entry.state === 'settled').map((entry) => entry.decisionKey),
        );
        expect(settledDecisions.size).toBe(REFERENCE_COVER_VIEWS + REFERENCE_CARD_CHECKS);
        const ledgerCost = ledgerReferenceDayCost(cloudLedger);
        expect(ledgerCost.retries).toBe(1);
        expect(ledgerCost.unknowns).toBeGreaterThanOrEqual(1);
        expect(ledgerCost.knownChargedUsd).toBeGreaterThan(0);
        expect(ledgerCost.unknownReservedUsd).toBeGreaterThan(0);
        expect(ledgerCost.estimatedTotalUsd).toBeLessThanOrEqual(PILOT_MAX_REFERENCE_DAY_USD);
        expect(ledgerCost.usage.known).toBeGreaterThan(0);
        expect(ledgerCost.usage.unknown).toBeGreaterThanOrEqual(1);
        expect(ledgerCost.usage.known + ledgerCost.usage.unknown).toBe(cloudLedger.length);
        expect(ledgerCost.usage.totalTokens).toBeGreaterThan(0);
        const firstRequestTs = cloudRequests[0]?.ts ?? cloudStarted;
        const lastRequestTs = cloudRequests.at(-1)?.ts ?? firstRequestTs;
        expect(cloudRun.peakRssBytes ?? 0).toBeGreaterThan(0);

        // ---- Explicit rollback to offline while a repair is pending ----
        const rollbackWorkDir = editionDir(ROLLBACK_DATE);
        mkdirSync(rollbackWorkDir, { recursive: true });
        await writeEditionArtifacts(rollbackWorkDir, ROLLBACK_DATE, { cards: REFERENCE_CARDS, skipSelect: true });
        const rollbackFreeze = await freezeEdition(ROLLBACK_DATE, `parent-rollback-${ROLLBACK_DATE}`);
        expect(rollbackFreeze.code, rollbackFreeze.stderr).toBe(0);
        const rollbackStatusPath = join(rollbackWorkDir, '4-publish', 'artwork-status.json');
        const rollbackStatusBefore = readJson<{
            state: string;
            attempt: number;
            dueAt: string | null;
            nextAction: string;
            assets: Array<{ accepted: boolean; reason?: string }>;
        }>(rollbackStatusPath);
        expect(rollbackStatusBefore).toMatchObject({
            state: 'partial',
            attempt: 0,
            nextAction: 'reconcile-artwork',
        });
        expect(rollbackStatusBefore.dueAt).not.toBeNull();
        expect(rollbackStatusBefore.assets.some((asset) => !asset.accepted && asset.reason === 'pending')).toBe(true);
        const rollbackQueue = join(worksDir(), 'kk-news-generate', 'artwork-repairs-rollback.json');
        await seedQueuedEnrollment(rollbackQueue, [
            enrollmentFor(
                ROLLBACK_DATE,
                'EP-ROLLBACK-20261230',
                `${publisher.origin}/i/EP-ROLLBACK-20261230/`,
                DATE_PUBLISHED_MS,
            ),
        ]);

        const rollbackReviewDir = join(rootDir, 'review-rollback');
        mkdirSync(rollbackReviewDir, { recursive: true });
        writeReviewState(rollbackReviewDir, DRILL_POLICY);
        const rollbackLayers = await createInlineReviewFixture(rollbackReviewDir, ROLLBACK_DATE);
        writeReviewInventory(
            rollbackReviewDir,
            ROLLBACK_DATE,
            'inline',
            rollbackLayers,
            REVIEW_POLICY_RECEIPT as unknown as Record<string, unknown>,
        );
        gemini.mode = 'malformed';
        const requestsBeforePending = gemini.requests.length;
        const pendingRun = await runProcess(
            [process.execPath, VISUAL_REVIEW_SCRIPT, rollbackReviewDir, ROLLBACK_DATE],
            { cwd: rootDir, env: cliEnv(), timeoutMs: 60_000 },
        );
        gemini.mode = 'accept';
        expect(pendingRun.code).toBe(1);
        expect(gemini.requests.length).toBe(requestsBeforePending + 1);
        const rollbackInlineFolder = reviewFolder(rollbackReviewDir, 'inline');
        const rollbackReviewReceipt = join(rollbackInlineFolder, 'figure-1-raw.receipt.json');
        expect(readJson<{ outcome: string; reason: string }>(rollbackReviewReceipt)).toMatchObject({
            outcome: 'pending',
            reason: 'malformed-response',
        });

        const preservedFiles: Array<[string, string]> = [
            ['artwork-status', rollbackStatusPath],
            ['bundle', join(rollbackWorkDir, 'bundle.json')],
            ['review-policy-state', join(rollbackWorkDir, '.review-policy.json')],
            ['repair-queue', rollbackQueue],
            ['pending-receipt', rollbackReviewReceipt],
            ['pending-request', join(rollbackInlineFolder, 'figure-1-raw.request.json')],
            ['review-inventory', join(rollbackInlineFolder, 'inventory.json')],
            ['review-ledger', join(rollbackReviewDir, 'review-ledger.sqlite')],
        ];
        const hashesBeforeRollback = Object.fromEntries(
            preservedFiles.map(([label, path]) => [label, sha256File(path)]),
        );
        const requestsBeforeRollback = gemini.requests.length;

        // Unapproved offline switch on the pinned edition refuses before work (leaves the run pending).
        const offlineConfigPath = join(rootDir, 'config-offline.yaml');
        writeText(
            offlineConfigPath,
            [
                `works_dir: ${join(rootDir, '.works')}`,
                'store:',
                `  db_path: ${join(rootDir, '.works', 'kk.db')}`,
                `workflows_dir: ${join(rootDir, 'workflows')}`,
                'content_types:',
                '  news:',
                '    workflow: kk-news-generate',
                'workflows:',
                '  kk-news-generate:',
                '    visual_review_mode: offline',
                '    visual_review_executable: ""',
                '    visual_review_limit_usd: 0',
                '',
            ].join('\n'),
        );
        const dryArgs = ['news', 'generate', '--run-date', ROLLBACK_DATE, '--allow-dirty', '--dry-run'];
        const refusedRollback = await runCli(dryArgs, { env: { KK_CONFIG: offlineConfigPath } });
        expect(refusedRollback.code).toBe(5);
        expect(refusedRollback.stderr).toContain('visual review policy changed from pinned revision');
        expect(gemini.requests.length).toBe(requestsBeforeRollback);

        // Explicit operator approval of the offline revision completes the rollback dry-run.
        const rollbackOfflinePolicy = resolveDailyReviewPolicy({ visual_review_mode: 'offline' });
        writeJson(join(rollbackWorkDir, 'review-policy-approval.json'), { revision: rollbackOfflinePolicy.revision });
        const approvedRollback = await runCli(dryArgs, { env: { KK_CONFIG: offlineConfigPath } });
        expect(approvedRollback.code, approvedRollback.stderr).toBe(0);
        const approvedPolicy = (
            JSON.parse(approvedRollback.stdout.trim()) as { reviewPolicy?: Record<string, unknown> }
        ).reviewPolicy;
        expect(approvedPolicy).toMatchObject({
            mode: 'offline',
            adapter: 'offline-decision',
            revision: rollbackOfflinePolicy.revision,
        });
        expect(approvedRollback.stdout + approvedRollback.stderr).not.toContain(FAKE_GOOGLE_KEY);
        expect(gemini.requests.length).toBe(requestsBeforeRollback);

        // Direct stage rollback with the offline state refuses the changed revision and leaves pending.
        writeReviewState(rollbackReviewDir, rollbackOfflinePolicy);
        const rolledReview = await runProcess(
            [process.execPath, VISUAL_REVIEW_SCRIPT, rollbackReviewDir, ROLLBACK_DATE],
            { cwd: rootDir, env: cliEnv(), timeoutMs: 60_000 },
        );
        expect(rolledReview.code).toBe(1);
        expect(gemini.requests.length).toBe(requestsBeforeRollback);
        expect(readJson<{ reason: string }>(join(rollbackInlineFolder, 'report.json')).reason).toBe('policy-changed');
        const reportRun = await runCli(['news', 'report', '--work-dir', rollbackWorkDir], { timeoutMs: 30_000 });
        expect(reportRun.code, reportRun.stderr).toBe(0);
        const reportArtwork = (
            JSON.parse(reportRun.stdout.trim().split('\n').at(-1) ?? '{}') as {
                artwork?: { state?: string; nextAction?: string };
            }
        ).artwork;
        expect(reportArtwork).toMatchObject({ state: 'partial', nextAction: 'reconcile-artwork' });

        const hashesAfterRollback = Object.fromEntries(
            preservedFiles.map(([label, path]) => [label, sha256File(path)]),
        );
        expect(hashesAfterRollback).toEqual(hashesBeforeRollback);
        const preservation = Object.fromEntries(
            preservedFiles.map(([label]) => [label, hashesAfterRollback[label] === hashesBeforeRollback[label]]),
        );
        const pendingRepairsPreserved = ['artwork-status', 'bundle', 'repair-queue'].every(
            (label) => preservation[label] === true,
        );
        const reviewEvidencePreserved = [
            'pending-receipt',
            'pending-request',
            'review-inventory',
            'review-ledger',
        ].every((label) => preservation[label] === true);
        expect(pendingRepairsPreserved).toBe(true);
        expect(reviewEvidencePreserved).toBe(true);
        const statusAfterRollback = readJson<{
            state: string;
            attempt: number;
            dueAt: string | null;
            nextAction: string;
        }>(rollbackStatusPath);
        expect(statusAfterRollback).toMatchObject({
            state: 'partial',
            attempt: 0,
            nextAction: 'reconcile-artwork',
            dueAt: rollbackStatusBefore.dueAt,
        });

        // Local generation policy still serializes heavy work on the shared host lease (no overlap).
        const contentionDir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-rollback-contention-')));
        let contentionResult: Record<string, unknown>;
        try {
            contentionResult = await runContentionScenario(contentionDir);
        } finally {
            rmSync(contentionDir, { recursive: true, force: true });
        }
        const heavyIntervals = contentionResult.heavyIntervals as Array<{
            kind: string;
            startMs: number;
            endMs: number;
        }>;
        const leaseIntervals = contentionResult.leaseIntervals as LeaseInterval[];
        const localOverlap = heavyIntervals.some((interval, index) =>
            index > 0 ? interval.startMs < (heavyIntervals[index - 1]?.endMs ?? 0) : false,
        );
        expect(contentionResult.contentionReason).toBe('contention');
        expect(heavyIntervals).toHaveLength(2);
        expect(localOverlap).toBe(false);
        expect(leaseIntervals).toHaveLength(2);
        expect(leaseIntervals[1]?.startMs ?? 0).toBeGreaterThanOrEqual(leaseIntervals[0]?.endMs ?? 0);

        // ---- Pilot decision from measured evidence ----
        const versions = {
            model: DRILL_POLICY.model,
            policyRevision: DRILL_POLICY.revision,
            adapterRevision: REVIEW_ADAPTER_REVISION,
            promptRevision: REVIEW_PROMPT_REVISION,
            bun: Bun.version,
        };
        const evaluation = {
            labeledSet:
                'cleared synthetic labeled fixture (5 cover views + 12 card checks; 2 labeled critical defects), same bytes/context under offline and gemini policies',
            offline: offlineCounts,
            cloud: cloudCounts,
        };
        const measurements: PilotMeasurements = {
            evaluation,
            costUsd: ledgerCost.estimatedTotalUsd,
            costBreakdown: {
                knownChargedUsd: ledgerCost.knownChargedUsd,
                unknownReservedUsd: ledgerCost.unknownReservedUsd,
                retries: ledgerCost.retries,
                unknowns: ledgerCost.unknowns,
            },
            peakMemoryBytes: cloudRun.peakRssBytes ?? null,
            swapBeforeBytes,
            swapAfterBytes,
            memoryPressureLevel,
            memoryPressureRequired: process.platform === 'darwin',
            elapsedMs,
            workflowDeadlineMs: DEFAULT_WORKFLOW_DEADLINE_MS,
            localOverlap,
            versions: {
                model: versions.model,
                policyRevision: versions.policyRevision,
                adapterRevision: versions.adapterRevision,
                promptRevision: versions.promptRevision,
            },
        };
        expect(swapBeforeBytes).not.toBeNull();
        expect(swapAfterBytes).not.toBeNull();
        if (process.platform === 'darwin') expect(memoryPressureBefore).not.toBeNull();
        expect(
            memoryPressureBefore === null || memoryPressureBefore <= 1,
            `host memory pressure stayed at ${memoryPressureBefore} for 60 s; free memory and rerun`,
        ).toBe(true);
        const gate = decideReviewPilot(measurements);
        expect(gate.holds).toEqual([]);
        expect(gate.decision).toBe('GO');

        // Missing measurement or any failed threshold yields HOLD.
        const swapBeforeMeasured = swapBeforeBytes ?? 0;
        const withCloud = (patch: Partial<PilotEvaluationSide>): PilotMeasurements => ({
            ...measurements,
            evaluation: { ...evaluation, cloud: { ...cloudCounts, ...patch } },
        });
        const negativeCases: Array<{ name: string; measurements: PilotMeasurements; hold: string }> = [
            {
                name: 'missing-evaluation',
                measurements: { ...measurements, evaluation: null },
                hold: 'evaluation-missing',
            },
            { name: 'missing-cost', measurements: { ...measurements, costUsd: null }, hold: 'cost-missing' },
            {
                name: 'missing-cost-breakdown',
                measurements: { ...measurements, costBreakdown: null },
                hold: 'cost-breakdown-missing',
            },
            {
                name: 'missing-memory',
                measurements: { ...measurements, peakMemoryBytes: null },
                hold: 'memory-measurement-missing',
            },
            {
                name: 'missing-swap',
                measurements: { ...measurements, swapAfterBytes: null },
                hold: 'memory-measurement-missing',
            },
            {
                name: 'missing-deadline',
                measurements: { ...measurements, elapsedMs: null },
                hold: 'deadline-measurement-missing',
            },
            {
                name: 'missing-deadline-budget',
                measurements: { ...measurements, workflowDeadlineMs: null },
                hold: 'deadline-measurement-missing',
            },
            {
                name: 'missing-overlap',
                measurements: { ...measurements, localOverlap: null },
                hold: 'local-overlap-missing',
            },
            { name: 'missing-versions', measurements: { ...measurements, versions: null }, hold: 'versions-missing' },
            {
                name: 'incomplete-versions',
                measurements: { ...measurements, versions: { ...versions, model: '' } },
                hold: 'versions-missing',
            },
            {
                name: 'critical-false-accept',
                measurements: withCloud({ criticalFalseAccepts: 1, defectsRejected: 1 }),
                hold: 'critical-false-accepts',
            },
            {
                name: 'good-acceptance-regression',
                measurements: withCloud({ goodAccepted: offlineCounts.goodAccepted - 1 }),
                hold: 'good-acceptance-regression',
            },
            {
                name: 'evaluation-set-mismatch',
                measurements: withCloud({ goodTotal: offlineCounts.goodTotal - 1 }),
                hold: 'evaluation-set-mismatch',
            },
            {
                name: 'defect-evaluation-incomplete',
                measurements: withCloud({ defectsRejected: 1, criticalFalseAccepts: 0 }),
                hold: 'defect-evaluation-incomplete',
            },
            {
                name: 'cost-over-target',
                measurements: {
                    ...measurements,
                    costUsd: PILOT_MAX_REFERENCE_DAY_USD + 0.001,
                    costBreakdown: {
                        knownChargedUsd: PILOT_MAX_REFERENCE_DAY_USD + 0.001,
                        unknownReservedUsd: 0,
                        retries: ledgerCost.retries,
                        unknowns: ledgerCost.unknowns,
                    },
                },
                hold: 'cost-over-target',
            },
            {
                name: 'memory-peak-alarm',
                measurements: { ...measurements, peakMemoryBytes: PILOT_MAX_PEAK_MEMORY_BYTES + 1 },
                hold: 'memory-peak-alarm',
            },
            {
                name: 'memory-swap-growth',
                measurements: {
                    ...measurements,
                    swapBeforeBytes: swapBeforeMeasured,
                    swapAfterBytes: swapBeforeMeasured + PILOT_MAX_SWAP_GROWTH_BYTES + 1,
                },
                hold: 'memory-swap-growth',
            },
            {
                name: 'host-memory-alarm',
                measurements: { ...measurements, memoryPressureLevel: 2 },
                hold: 'host-memory-alarm',
            },
            {
                name: 'host-memory-measurement-missing',
                measurements: { ...measurements, memoryPressureLevel: null, memoryPressureRequired: true },
                hold: 'host-memory-measurement-missing',
            },
            {
                name: 'evaluation-defect-set-mismatch',
                measurements: {
                    ...measurements,
                    evaluation: {
                        ...evaluation,
                        cloud: { ...cloudCounts, defectsTotal: cloudCounts.defectsTotal + 1 },
                    },
                },
                hold: 'evaluation-set-mismatch',
            },
            {
                name: 'deadline-exceeded',
                measurements: { ...measurements, elapsedMs: DEFAULT_WORKFLOW_DEADLINE_MS + 1 },
                hold: 'deadline-exceeded',
            },
            {
                name: 'local-generation-overlap',
                measurements: { ...measurements, localOverlap: true },
                hold: 'local-generation-overlap',
            },
        ];
        const negativeResults = negativeCases.map((entry) => {
            const outcome = decideReviewPilot(entry.measurements);
            expect(outcome.decision, entry.name).toBe('HOLD');
            expect(outcome.holds, entry.name).toContain(entry.hold);
            return { case: entry.name, decision: outcome.decision, holds: outcome.holds };
        });
        // Inclusive boundaries pass: at most USD 0.05, deadline inclusive, memory caps inclusive.
        const boundary = decideReviewPilot({
            ...measurements,
            costUsd: PILOT_MAX_REFERENCE_DAY_USD,
            costBreakdown: {
                knownChargedUsd: PILOT_MAX_REFERENCE_DAY_USD,
                unknownReservedUsd: 0,
                retries: ledgerCost.retries,
                unknowns: ledgerCost.unknowns,
            },
            peakMemoryBytes: PILOT_MAX_PEAK_MEMORY_BYTES,
            swapBeforeBytes: swapBeforeMeasured,
            swapAfterBytes: swapBeforeMeasured + PILOT_MAX_SWAP_GROWTH_BYTES,
            memoryPressureLevel: 1,
            elapsedMs: DEFAULT_WORKFLOW_DEADLINE_MS,
            localOverlap: false,
            versions,
        });
        expect(boundary).toEqual({ decision: 'GO', holds: [] });

        const swapGrowthBytes =
            swapBeforeBytes === null || swapAfterBytes === null ? null : swapAfterBytes - swapBeforeBytes;
        evidence.pilot = {
            task: '0583',
            featureScenario: 'R12',
            decision: gate.decision,
            holds: gate.holds,
            thresholds: {
                referenceDayUsd: PILOT_MAX_REFERENCE_DAY_USD,
                peakMemoryBytes: PILOT_MAX_PEAK_MEMORY_BYTES,
                swapGrowthBytes: PILOT_MAX_SWAP_GROWTH_BYTES,
                workflowDeadlineMs: DEFAULT_WORKFLOW_DEADLINE_MS,
                criticalFalseAccepts: 0,
                goodAcceptanceRegression: 0,
                localGenerationOverlap: false,
            },
            referenceWorkload: {
                coverViews: REFERENCE_COVER_VIEWS,
                cardChecks: REFERENCE_CARD_CHECKS,
                layers: cloudSet.layers.length,
                cards: REFERENCE_CARDS,
            },
            evaluation,
            ledger: {
                entries: cloudLedger.length,
                decisions: settledDecisions.size,
                knownChargedUsd: ledgerCost.knownChargedUsd,
                unknownReservedUsd: ledgerCost.unknownReservedUsd,
                estimatedTotalUsd: ledgerCost.estimatedTotalUsd,
                retries: ledgerCost.retries,
                unknowns: ledgerCost.unknowns,
                usage: ledgerCost.usage,
            },
            latency: {
                totalElapsedMs: elapsedMs,
                firstRequestToLastRequestMs: Math.max(0, lastRequestTs - firstRequestTs),
                requestCount: cloudRequests.length,
            },
            memory: {
                swapBeforeBytes,
                swapAfterBytes,
                swapGrowthBytes,
                peakMemoryBytes: cloudRun.peakRssBytes ?? null,
                memoryPressureLevel,
            },
            versions,
            localGeneration: { overlap: localOverlap, leaseIntervals, heavyIntervals },
            rollback: {
                rollbackMode: 'offline',
                unapprovedSwitchExit: refusedRollback.code ?? -1,
                approvedSwitchExit: approvedRollback.code ?? -1,
                approvalRevision: rollbackOfflinePolicy.revision,
                pendingRepairState: statusAfterRollback.state,
                preservation,
                pendingRepairsPreserved,
                reviewEvidencePreserved,
                localGenerationPolicyPreserved: !localOverlap,
                remoteCallsDuringRollback: gemini.requests.length - requestsBeforeRollback,
            },
            operatorDecision: {
                paidCallsApproved: false,
                activationApproved: false,
                hardCeilingUsd: DRILL_LIMIT_USD,
                automaticRollout: false,
            },
            negativeGateCases: negativeResults,
        };
        flushPilotEvidence(evidence.pilot);
        recordScenario(
            'R12',
            '0583',
            '17-review reference workload (5 cover views + 12 card checks) compared the same cleared labeled set under offline and gemini policies; ledger cost incl. retry and unknown usage stayed under USD 0.05; pilot gate returned GO on measured thresholds and HOLD on missing/failed gates; explicit offline rollback preserved pending repairs, review evidence and the local generation policy with zero remote calls',
            {
                decision: gate.decision,
                holds: gate.holds,
                layers: cloudSet.layers.length,
                referenceDayUsd: ledgerCost.estimatedTotalUsd,
                retries: ledgerCost.retries,
                unknowns: ledgerCost.unknowns,
                criticalFalseAccepts: cloudCounts.criticalFalseAccepts,
                goodAccepted: cloudCounts.goodAccepted,
                elapsedMs,
                peakMemoryBytes: cloudRun.peakRssBytes ?? null,
                swapGrowthBytes,
                memoryPressureLevel,
                localOverlap,
                pendingRepairsPreserved,
                reviewEvidencePreserved,
                negativeGateCases: negativeResults.length,
                evidenceDir: EVIDENCE_DIR,
                retainedPilotEvidence: ['.spur/run/0583-pilot-rehearsal.md', '.spur/run/0583-pilot-rehearsal.json'],
            },
        );
    }, 240_000);

    test('R11 — installed Board partial→complete, CLI report parity, public episode DOM and loopback-only browser traffic', async () => {
        const workDir = editionDir(DRILL_DATE);
        const statusPath = join(workDir, '4-publish', 'artwork-status.json');
        const completeRecord = readJson<Record<string, unknown>>(statusPath);
        const partialRecord = {
            ...completeRecord,
            state: 'partial',
            attempt: 0,
            maxAttempts: 3,
            nextAction: 'reconcile-artwork',
            dueAt: new Date(Date.now() + 15 * 60_000).toISOString(),
            assets: (completeRecord.assets as Array<Record<string, unknown>>).map((asset) => ({
                ...asset,
                accepted: false,
                reason: 'pending',
            })),
        };
        // Board desk item fixture carries the same frozen bundle + artwork-status record as the edition.
        const store = await openDeskStore({ path: join(worksDir(), 'kk.db') });
        let deskItemId = '';
        let deskSlug = '';
        try {
            const created = await store.createItem({ title: 'Synthetic December edition', outputType: 'podcast' });
            deskItemId = created.id;
            deskSlug = created.slug;
        } finally {
            await store.close();
        }
        const deskWorkDir = join(worksDir(), 'kk-desk', 'articles', deskSlug === '' ? deskItemId : deskSlug);
        mkdirSync(join(deskWorkDir, '4-publish'), { recursive: true });
        cpSync(join(workDir, 'bundle.json'), join(deskWorkDir, 'bundle.json'));
        writeJson(join(deskWorkDir, '4-publish', 'artwork-status.json'), partialRecord);

        // Reset the edition status to partial in place for the Board/CLI partial observation; the
        // complete record is restored below after the UI proves the partial→complete transition.
        writeJson(statusPath, partialRecord);

        const boardPort = freePort();
        const boardOrigin = `http://127.0.0.1:${boardPort}`;
        const logPath = join(rootDir, 'board.log');
        boardServer = Bun.spawn({
            cmd: [
                process.execPath,
                spurJs,
                'self',
                'serve',
                '--port',
                String(boardPort),
                '--host',
                '127.0.0.1',
                '--no-open',
                '--cwd',
                rootDir,
            ],
            cwd: rootDir,
            env: {
                ...cleanChildEnv({
                    KK_WORKS_DIR: worksDir(),
                    KK_DESK_ROOT: join(rootDir, 'desk-ideas'),
                    KK_CONFIG: join(rootDir, 'config.yaml'),
                }),
                ...BOARD_AUTH_ENV,
            },
            stdout: Bun.file(logPath),
            stderr: Bun.file(logPath),
        });
        await waitFor(
            async () => {
                try {
                    return (await boardFetch(`${boardOrigin}/api/health`)).ok;
                } catch {
                    return false;
                }
            },
            'Board health',
            30_000,
        );
        await waitFor(
            async () => {
                try {
                    return (await boardFetch(`${boardOrigin}/api/modules/kk-desk/api/health`)).ok;
                } catch {
                    return false;
                }
            },
            'Board desk module health',
            30_000,
        );

        // CLI report parity for the partial daily edition.
        const cliPartialRun = await runCli(['news', 'report', '--work-dir', workDir], { timeoutMs: 30_000 });
        expect(cliPartialRun.code, cliPartialRun.stderr).toBe(0);
        const cliPartial = JSON.parse(cliPartialRun.stdout.trim().split('\n').at(-1) ?? '{}') as {
            artwork?: { state: string; nextAction: string; reasons: Array<{ group: string; asset: string }> };
        };
        expect(cliPartial.artwork).toMatchObject({ state: 'partial', nextAction: 'reconcile-artwork' });
        expect(
            cliPartial.artwork?.reasons.some((reason) => reason.group === 'cards' && reason.asset === 'card-06'),
        ).toBe(true);
        expect(readFileSync(join(workDir, '5-report', 'generation.md'), 'utf8')).toContain('## Artwork');

        const apiPartial = await boardFetch(`${boardOrigin}/api/modules/kk-desk/api/days/${DRILL_DATE}`, {
            headers: { origin: boardOrigin },
        });
        expect(apiPartial.status).toBe(200);
        const partialDigest = (await apiPartial.json()) as {
            artwork: { state: string; nextAction: string; requested: { cards: number } };
            sources: Record<string, string>;
        };
        expect(partialDigest.artwork).toMatchObject({
            state: 'partial',
            nextAction: 'reconcile-artwork',
            requested: { cards: 6 },
        });
        expect(partialDigest.sources.artwork).toBe('4-publish/artwork-status.json');

        const playwrightModule = await import(
            join(REPO_ROOT, 'apps', 'board', 'node_modules', 'playwright', 'index.mjs')
        );
        const chromium = (
            playwrightModule as { chromium: { launch(options?: Record<string, unknown>): Promise<Browser> } }
        ).chromium;
        browser = await chromium.launch({
            args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
        });
        const context: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 980 } });
        const allowedOrigins = new Set([boardOrigin, publisher.origin]);
        const observedRequests = new Set<string>();
        await context.route('**/*', async (route) => {
            const requestUrl = route.request().url();
            if (requestUrl.startsWith('data:') || requestUrl.startsWith('about:')) {
                await route.continue();
                return;
            }
            let origin = '';
            try {
                origin = new URL(requestUrl).origin;
            } catch {
                origin = '';
            }
            if (allowedOrigins.has(origin)) {
                observedRequests.add(origin);
                await route.continue();
                return;
            }
            blockedExternal.push(requestUrl);
            await route.abort();
        });
        await signIn(context, boardOrigin);
        const page: Page = await context.newPage();
        page.setDefaultTimeout(15_000);

        const openDesk = async (hash: string): Promise<void> => {
            await page.goto(`${boardOrigin}/board/modules/kk-desk#${hash}`, { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('.kk-board', { timeout: 15_000 });
        };
        const consoleErrors: string[] = [];
        page.on('pageerror', (error: Error) => consoleErrors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') consoleErrors.push(message.text());
        });

        await openDesk(`tab=publish&item=${encodeURIComponent(deskItemId)}`);
        await page.getByTestId('publish-artwork').waitFor({ timeout: 15_000 });
        expect(await page.getByTestId('publish-artwork-state').innerText()).toBe('partial');
        const partialReasons = await page.getByTestId('publish-artwork-reasons').innerText();
        expect(partialReasons).toContain('cover/cover: pending');
        expect(partialReasons).toContain('cards/card-06: pending');
        expect(await page.getByTestId('publish-artwork-next').innerText()).toContain('reconcile artwork');
        expect(await page.getByTestId('publish-artwork-retry').innerText()).toBe('retryable · attempt 0/3');
        const partialScreenshot = 'board-artwork-partial.png';
        await page.screenshot({ path: join(EVIDENCE_DIR, partialScreenshot) });
        evidence.screenshots.push(partialScreenshot);

        await openDesk(`tab=daily&day=${DRILL_DATE}`);
        await page.getByTestId('console-artwork').waitFor({ timeout: 15_000 });
        const consolePartial = await page.getByTestId('console-artwork').innerText();
        expect(consolePartial).toContain('partial');
        expect(consolePartial).toContain('cards/card-06: pending');
        expect(consolePartial).toContain('next: reconcile artwork');
        const consolePartialShot = 'board-console-partial.png';
        await page.screenshot({ path: join(EVIDENCE_DIR, consolePartialShot) });
        evidence.screenshots.push(consolePartialShot);

        // The verified record clears partial on both surfaces.
        writeJson(statusPath, completeRecord);
        writeJson(join(deskWorkDir, '4-publish', 'artwork-status.json'), completeRecord);
        await openDesk(`tab=publish&item=${encodeURIComponent(deskItemId)}`);
        await page.getByTestId('publish-artwork').waitFor({ timeout: 15_000 });
        expect(await page.getByTestId('publish-artwork-state').innerText()).toBe('complete');
        expect(await page.getByTestId('publish-artwork-reasons').count()).toBe(0);
        expect(await page.getByTestId('publish-artwork-retry').innerText()).toBe('no retry needed');
        const completeScreenshot = 'board-artwork-complete.png';
        await page.screenshot({ path: join(EVIDENCE_DIR, completeScreenshot) });
        evidence.screenshots.push(completeScreenshot);

        await openDesk(`tab=daily&day=${DRILL_DATE}`);
        await page.getByTestId('console-artwork').waitFor({ timeout: 15_000 });
        expect(await page.getByTestId('console-artwork').getAttribute('data-state')).toBe('complete');

        const apiComplete = await boardFetch(`${boardOrigin}/api/modules/kk-desk/api/days/${DRILL_DATE}`, {
            headers: { origin: boardOrigin },
        });
        expect(apiComplete.status).toBe(200);
        expect(((await apiComplete.json()) as { artwork: { state: string } }).artwork.state).toBe('complete');
        const cliCompleteRun = await runCli(['news', 'report', '--work-dir', workDir], { timeoutMs: 30_000 });
        expect(cliCompleteRun.code, cliCompleteRun.stderr).toBe(0);
        const cliComplete = JSON.parse(cliCompleteRun.stdout.trim().split('\n').at(-1) ?? '{}') as {
            artwork?: { state: string; nextAction: string };
        };
        expect(cliComplete.artwork).toMatchObject({ state: 'complete', nextAction: 'none' });

        // Public episode DOM: canonical identity, episode cover, og:image, one ordered six-card region.
        const repairState = readJson<{
            expectedHostedAssets: {
                cover: { url: string };
                social: { url: string };
                cards: Array<{ index: number; key: string; url: string; text?: string }>;
            };
        }>(join(workDir, '4-publish', 'artwork-repair.json'));
        const expectedCards = repairState.expectedHostedAssets.cards.map((card) => card.url);
        await page.goto(`${publisher.origin}/i/EP-20261228/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('body');
        const dom = await page.evaluate(() => {
            const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
            const meta = (key: string): string =>
                document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content') ?? '';
            const cover = document.querySelector('img.episode-cover')?.getAttribute('src') ?? '';
            const regions = document.querySelectorAll('.kk-cards').length;
            const cards = [...document.querySelectorAll('.kk-cards .kk-card')].map((figure) => ({
                src: figure.querySelector('img')?.getAttribute('src') ?? '',
                caption: figure.querySelector('figcaption')?.textContent?.trim() ?? '',
            }));
            return {
                title: document.title,
                canonical,
                ogUrl: meta('og:url'),
                itemId: meta('microfeed:item-id'),
                guid: meta('microfeed:guid'),
                ogImage: meta('og:image'),
                cover,
                regions,
                cards,
            };
        });
        expect(dom.canonical).toBe(`${publisher.origin}/i/EP-20261228/`);
        expect(dom.ogUrl).toBe(dom.canonical);
        expect(dom.itemId).toBe('EP-20261228');
        expect(dom.guid).toBe('EP-20261228');
        expect(dom.cover).toBe(repairState.expectedHostedAssets.cover.url);
        expect(dom.ogImage).toBe(repairState.expectedHostedAssets.social.url);
        expect(dom.regions).toBe(1);
        expect(dom.cards.map((card) => card.src)).toEqual(expectedCards);
        expect(dom.cards).toHaveLength(6);
        expect(dom.cards[0]?.caption ?? '').toContain('1');
        expect(dom.cards[5]?.caption ?? '').toContain('6');
        const episodeScreenshot = 'episode-dom.png';
        await page.screenshot({ path: join(EVIDENCE_DIR, episodeScreenshot), fullPage: true });
        evidence.screenshots.push(episodeScreenshot);

        // Control episode DOM stays unchanged as a separate page.
        await page.goto(`${publisher.origin}/i/CONTROL-20261228/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('body');
        const controlDom = await page.evaluate(() => ({
            text: document.body.textContent ?? '',
            cards: document.querySelectorAll('.kk-cards').length,
            canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
        }));
        expect(controlDom.canonical).toBe(`${publisher.origin}/i/CONTROL-20261228/`);
        expect(controlDom.text).toContain('control untouched');
        expect(controlDom.cards).toBe(0);
        const controlScreenshot = 'control-episode-dom.png';
        await page.screenshot({ path: join(EVIDENCE_DIR, controlScreenshot) });
        evidence.screenshots.push(controlScreenshot);
        const controlNow = publisher.items.get('CONTROL-20261228') as Record<string, unknown>;
        expect(sha256Bytes(JSON.stringify(controlNow))).toBe(evidence.hashes.controlBefore);

        expect(consoleErrors).toEqual([]);
        expect(blockedExternal).toEqual([]);
        expect(publisher.requestsTotal).toBeGreaterThan(0);
        expect(unexpectedTraffic()).toBe(0);
        evidence.requestCounts = {
            ...evidence.requestCounts,
            browser: {
                allowedOrigins: [...allowedOrigins],
                observedOrigins: [...observedRequests].sort(),
                blockedExternal: blockedExternal.length,
                observedDomUrls: [`${publisher.origin}/i/EP-20261228/`, `${publisher.origin}/i/CONTROL-20261228/`],
            },
            nonLoopbackPublisherRequests: unexpectedPublisherOrigins,
            nonLoopbackGeminiRequests: unexpectedGeminiOrigins,
            deniedChildRequests,
            unapprovedNetworkTraffic: unexpectedTraffic(),
        };
        evidence.hashes.episodeDom = sha256Bytes(JSON.stringify(dom));
        evidence.hashes.controlDom = sha256Bytes(JSON.stringify(controlDom));
        recordScenario(
            'R11',
            '0582',
            'installed Board partial→complete and CLI report agreed; Chromium DOM proved six ordered cards with canonical identity; control page unchanged; loopback-only traffic; evidence written with R1–R11 matrix',
            {
                boardPartialState: 'partial',
                boardCompleteState: 'complete',
                episodeCards: dom.cards.length,
                episodeRegions: dom.regions,
                controlCards: controlDom.cards,
                blockedExternal: blockedExternal.length,
                evidenceDir: EVIDENCE_DIR,
                screenshots: evidence.screenshots,
            },
        );
        flushEvidence();
    }, 180_000);
});
