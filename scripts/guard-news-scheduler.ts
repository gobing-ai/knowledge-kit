/**
 * kk news scheduler guard — one-shot liveness probe that revives the lazily-spawned project server.
 *
 * WHY (task 0554, incident 2026-12-17): the Spur gateway spawns `spur self serve` for a registered
 * project on the first request through its prefix, and nothing in the `kk news generate` schedule
 * makes such a request. After the gateway is replaced (login, upgrade, crash) the project stays
 * idle, the 04:30 tick has no scheduler to run on, and nothing logs a failure. This script is that
 * first request: launchd runs it every 60s (`scripts/launchd/ai.gobing.kk.news-guard.plist.in`),
 * the gateway keeps ownership of the revived server, and every failed check exits 1 with the stage
 * and the recovery step in the persistent stderr log.
 *
 * Checks, under one shared deadline:
 *   project  GET <origin><prefix>/api/project      → 200, no redirect, body.path === realpath(root)
 *   ready    GET <origin><prefix>/api/health/ready  → 200, { status: "ok", db: "connected" }
 *
 * `--origin`, `--root`, `--prefix` and `--deadline-ms` are internal test inputs (scripts/tests);
 * launchd runs the defaults. Recovery is a project request through the gateway (re-run this
 * script) — never `spur projects start`, which would take ownership away from the gateway.
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEFAULT_ORIGIN = 'http://localhost:3070';
export const DEFAULT_DEADLINE_MS = 20_000;

const CHECKOUT = resolve(import.meta.dir, '..');
const FLAGS = ['--origin', '--root', '--prefix', '--deadline-ms'] as const;

// Spur routes a registered project at `entry.prefix ?? /<slug(config name)>` (resolveProjectPrefix) — the
// project's own name, not its directory: a worktree checkout must still probe `/knowledge-kit`.
function defaultPrefix(root: string): string {
    const config = join(root, '.spur', 'config.yaml');
    const match = existsSync(config)
        ? /^name:[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|([^#\n]*?))[ \t]*(?:#.*)?$/m.exec(readFileSync(config, 'utf8'))
        : null;
    const name = match?.[1] ?? match?.[2] ?? (match?.[3]?.trim() || undefined);
    const slug = (name ?? root.split('/').pop() ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `/${slug || 'project'}`;
}
const GATEWAY_AGENT = 'ai.gobing.spur.gateway';

export interface GuardOptions {
    origin: string;
    root: string;
    prefix: string;
    deadlineMs: number;
}

export type GuardStage = 'project' | 'ready';

export interface GuardResult {
    ok: boolean;
    stage: GuardStage;
    detail: string;
}

export function parseArgs(argv: string[]): GuardOptions | { error: string } {
    const values: Partial<Record<(typeof FLAGS)[number], string>> = {};
    for (let i = 0; i < argv.length; i += 2) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (!FLAGS.find((f) => f === flag) || value === undefined) {
            return { error: `unknown or incomplete flag: ${flag ?? ''}` };
        }
        values[flag as (typeof FLAGS)[number]] = value;
    }
    const root = values['--root'] === undefined ? CHECKOUT : resolve(values['--root']);
    const origin = (values['--origin'] ?? DEFAULT_ORIGIN).replace(/\/+$/, '');
    if (!/^http:\/\/[^\s/]+$/.test(origin)) {
        return { error: `--origin must be http://host[:port] without a path, got ${origin}` };
    }
    const prefix = values['--prefix'] ?? defaultPrefix(root);
    if (!/^\/[^\s/]+$/.test(prefix)) {
        return { error: `--prefix must be exactly one path segment, got ${prefix}` };
    }
    const deadlineMs = Number(values['--deadline-ms'] ?? DEFAULT_DEADLINE_MS);
    if (!Number.isInteger(deadlineMs) || deadlineMs <= 0) {
        return { error: `--deadline-ms must be a positive integer, got ${values['--deadline-ms']}` };
    }
    return { origin, root, prefix, deadlineMs };
}

function usage(): string {
    return `usage: bun scripts/guard-news-scheduler.ts [--origin http://host:port] [--root <checkout>] [--prefix /<name>] [--deadline-ms <n>]`;
}

// The registry stores the project's realpath (/tmp → /private/tmp on macOS); compare like for like.
function expectedPath(root: string): string {
    return existsSync(root) ? realpathSync(root) : resolve(root);
}

function firstLine(text: string): string {
    return text.trim().split('\n')[0].slice(0, 200);
}

function errorCode(error: unknown): string {
    return String((error as { code?: unknown }).code ?? (error as Error).message);
}

interface Reply {
    status: number;
    location: string | null;
    body: string;
}

// Spur refuses uncredentialed local `/api/*` calls (`server.auth.localApi: require`); its machine-local
// token goes to a loopback gateway only. Without one the call stays bare and a 401 is reported as such.
export function localAuth(url: string): Record<string, string> {
    const file = join(process.env.HOME ?? '', '.config', 'spur', 'local-token');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || !existsSync(file)) return {};
    return { authorization: `Bearer ${readFileSync(file, 'utf8').trim()}` };
}

async function get(url: string, signal: AbortSignal): Promise<Reply> {
    const headers = { accept: 'application/json', ...localAuth(url) };
    const res = await fetch(url, { redirect: 'manual', signal, headers });
    return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}

export async function runGuard(options: GuardOptions, log: (line: string) => void = () => {}): Promise<GuardResult> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('deadline')), options.deadlineMs);
    const { origin, prefix, root, deadlineMs } = options;
    const base = `${origin}${prefix}`;
    const expected = expectedPath(root);
    const stamp = () => new Date().toISOString();
    const elapsed = () => `${Date.now() - started}ms`;
    const failed = (stage: GuardStage, detail: string): GuardResult => {
        log(
            `${stamp()} kk-news-guard ${stage} FAILED ${detail} (${elapsed()} of ${deadlineMs}ms deadline) gateway=${base} project=${expected}`,
        );
        // A project request through the gateway is the only recovery that keeps gateway ownership.
        log(
            `${stamp()} kk-news-guard recovery: re-run "bun scripts/guard-news-scheduler.ts"; if the gateway itself is down, ` +
                `launchctl print gui/$(id -u)/${GATEWAY_AGENT} (it is RunAtLoad+KeepAlive)`,
        );
        return { ok: false, stage, detail };
    };
    const request = async (stage: GuardStage, path: string): Promise<Reply | GuardResult> => {
        try {
            return await get(`${base}${path}`, controller.signal);
        } catch (error) {
            return failed(stage, controller.signal.aborted ? 'deadline exceeded after' : `connect ${errorCode(error)}`);
        }
    };
    type Body = { path?: unknown; status?: unknown; db?: unknown };
    const isResult = (value: Reply | Body | GuardResult): value is GuardResult => 'ok' in value;
    const json = (stage: GuardStage, reply: Reply): Body | GuardResult => {
        try {
            const parsed: unknown = JSON.parse(reply.body);
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return failed(stage, 'expected a JSON object');
            }
            // Keep the gateway's own "ok" field out of the internal GuardResult discriminator.
            const { path, status, db } = parsed as Body;
            return { path, status, db };
        } catch {
            return failed(stage, `non-JSON body from ${reply.status === 200 ? 'a 200' : `HTTP ${reply.status}`}`);
        }
    };

    try {
        const project = await request('project', '/api/project');
        if (isResult(project)) {
            return project;
        }
        if (project.status >= 300 && project.status < 400) {
            return failed('project', `redirect HTTP ${project.status} to ${project.location ?? '?'}`);
        }
        if (project.status !== 200) {
            return failed('project', `HTTP ${project.status} ${firstLine(project.body)}`);
        }
        const body = json('project', project);
        if (isResult(body)) {
            return body;
        }
        if (body.path !== expected) {
            return failed('project', `wrong project path=${String(body.path)} expected=${expected}`);
        }
        log(`${stamp()} kk-news-guard project ok ${base}/api/project HTTP 200 path=${expected} (${elapsed()})`);

        const ready = await request('ready', '/api/health/ready');
        if (isResult(ready)) {
            return ready;
        }
        const health = json('ready', ready);
        if (isResult(health)) {
            return health;
        }
        if (ready.status !== 200 || health.status !== 'ok' || health.db !== 'connected') {
            return failed('ready', `HTTP ${ready.status} status=${String(health.status)} db=${String(health.db)}`);
        }
        log(
            `${stamp()} kk-news-guard ready ok ${base}/api/health/ready HTTP 200 status=ok db=connected (${elapsed()})`,
        );
        return { ok: true, stage: 'ready', detail: '' };
    } finally {
        clearTimeout(timer);
    }
}

export async function main(
    argv: string[],
    err: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Promise<number> {
    const parsed = parseArgs(argv);
    if ('error' in parsed) {
        err(`kk-news-guard: ${parsed.error}`);
        err(usage());
        return 1;
    }
    const result = await runGuard(parsed, err);
    return result.ok ? 0 : 1;
}

if (import.meta.main) {
    process.exitCode = await main(process.argv.slice(2));
}
