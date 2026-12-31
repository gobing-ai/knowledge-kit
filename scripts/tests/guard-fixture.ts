/**
 * Task 0554 — isolated Spur instance for the kk news scheduler guard tests and drill.
 *
 * Everything lives under one mkdtemp dir: HOME, the projects registry, the disposable project's
 * `.spur/spur.db`, and the gateway's stdout/stderr. Nothing points at the operator's real gateway
 * (port 3070) or registry; {@link assertDisposable} refuses any layout that would.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const GUARD_SCRIPT = join(import.meta.dir, '..', 'guard-news-scheduler.ts');
export const PRODUCTION_GATEWAY_PORT = 3070;

export interface SupervisedEntry {
    kind: string;
    id: string;
    pid: number;
    ownerPid: number;
    startedBy: string;
}

export interface GuardRun {
    code: number;
    stdout: string;
    stderr: string;
    elapsedMs: number;
}

export interface IsolatedSpur {
    /** mkdtemp root that holds every disposable path below. */
    readonly dir: string;
    readonly home: string;
    readonly registry: string;
    /** Disposable project root; its basename is also the gateway prefix. */
    readonly project: string;
    readonly label: string;
    readonly gatewayPort: number;
    readonly origin: string;
    readonly spurJs: string;
    /** Spawn the gateway detached and wait until its index answers. */
    startGateway(extraEnv?: Record<string, string>): Promise<void>;
    /** Kill the fixture gateway by pid (never by name — the real agent has the same command). */
    stopGateway(): void;
    /** Kill the supervised project server recorded in `.spur/run/supervised.json`. */
    stopProject(): void;
    gatewayPid(): number | undefined;
    /** Run the guard as a real child process, the way launchd does. */
    runGuard(extraArgs?: string[]): GuardRun;
    registryPorts(): { name: string; port: number }[];
    supervised(): SupervisedEntry[];
    dispose(): void;
}

/** Locate the installed spur.js: the PATH binary's realpath (the npm bin maps straight to spur.js). */
export function resolveSpurJs(): string {
    const bin = Bun.which('spur');
    const real = bin === null ? undefined : realpathSync(bin);
    if (real?.endsWith('spur.js')) {
        return real;
    }
    throw new Error('cannot resolve spur.js: `spur` is not on PATH or its bin is not spur.js');
}

/**
 * A disposable layout must not live under the operator's real HOME, share its registry file, or
 * bind the real gateway port (ai.gobing.spur.gateway, :3070).
 */
export function assertDisposable(dir: string, registry: string, gatewayPort: number): void {
    const realHome = realpathSync(process.env.HOME ?? '/nonexistent');
    if (dir.startsWith(`${realHome}/`)) {
        throw new Error(`refusing non-disposable layout under the real HOME: ${dir}`);
    }
    if (registry === join(realHome, '.config', 'spur', 'projects.json')) {
        throw new Error(`refusing the real registry: ${registry}`);
    }
    if (gatewayPort === PRODUCTION_GATEWAY_PORT) {
        throw new Error(`refusing to bind the production gateway port ${PRODUCTION_GATEWAY_PORT}`);
    }
}

function freePort(): number {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('probe') });
    // port 0 asks the kernel for a free port; the type's undefined only applies to unix sockets.
    const port = server.port ?? 0;
    server.stop(true);
    return port;
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

export async function createIsolatedSpur(label = `kk-guard-${Date.now().toString(36)}`): Promise<IsolatedSpur> {
    // tmpdir is realpath'd: macOS /tmp → /private/tmp, and spur persists the project's realpath.
    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'kk-guard-'));
    const home = join(dir, 'home');
    const project = join(dir, label);
    const registry = join(dir, 'projects.json');
    const spurJs = resolveSpurJs();
    const gatewayPort = freePort();
    assertDisposable(dir, registry, gatewayPort);
    mkdirSync(home);
    mkdirSync(join(project, '.spur'), { recursive: true });
    const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, SPUR_PROJECTS_FILE: registry };
    const added = spawnSync('spur', ['projects', 'add', project, '--no-logo', '--json'], { env, encoding: 'utf8' });
    if (added.status !== 0) {
        throw new Error(`spur projects add failed (${added.status}): ${added.stderr}${added.stdout}`);
    }
    writeFileSync(
        join(project, '.spur', 'config.yaml'),
        [
            '# Task 0554 disposable fixture: a harmless once-per-minute marker job.',
            'bootstrap:',
            '  scheduler:',
            '    jobs:',
            '      - name: marker',
            '        cron: "* * * * *"',
            '        timeoutMs: 60000',
            `        command: ${JSON.stringify(`sh -c 'date +%s >> ${join(dir, 'markers.log')}'`)}`,
            '',
        ].join('\n'),
    );
    const origin = `http://127.0.0.1:${gatewayPort}`;
    const pidFile = join(dir, 'gateway.pid');

    const instance: IsolatedSpur = {
        dir,
        home,
        registry,
        project,
        label,
        gatewayPort,
        origin,
        spurJs,
        async startGateway(extraEnv: Record<string, string> = {}) {
            if (instance.gatewayPid() !== undefined) {
                throw new Error('fixture gateway already running');
            }
            const err = Bun.file(join(dir, 'gateway.err.log'));
            const child = Bun.spawn(
                [
                    process.execPath,
                    spurJs,
                    'self',
                    'serve',
                    '--gateway',
                    '--port',
                    String(gatewayPort),
                    '--host',
                    '127.0.0.1',
                    '--no-open',
                ],
                {
                    cwd: dir,
                    // Only the disposable HOME/registry reach the child; SPUR_CLI_PATH makes the lazy
                    // project spawn deterministic and no operator env (tokens, proxies) leaks in.
                    env: { ...extraEnv, ...env, PATH: extraEnv.PATH ?? env.PATH, SPUR_CLI_PATH: spurJs },
                    stdin: 'ignore',
                    stdout: Bun.file(join(dir, 'gateway.out.log')),
                    stderr: err,
                },
            );
            writeFileSync(pidFile, String(child.pid));
            const deadline = Date.now() + 30_000;
            while (Date.now() < deadline) {
                if (child.exitCode !== null) {
                    throw new Error(`fixture gateway exited early (${child.exitCode}): ${await err.text()}`);
                }
                try {
                    if ((await fetch(`${origin}/`, { signal: AbortSignal.timeout(2000) })).ok) {
                        return;
                    }
                } catch {
                    // not listening yet
                }
                await Bun.sleep(250);
            }
            throw new Error(`fixture gateway did not listen on ${origin} within 30s: ${await err.text()}`);
        },
        stopGateway() {
            const pid = instance.gatewayPid();
            if (pid !== undefined) {
                process.kill(pid, 'SIGTERM');
            }
        },
        stopProject() {
            for (const entry of instance.supervised()) {
                if (entry.kind === 'project-server' && entry.id === project && alive(entry.pid)) {
                    process.kill(entry.pid, 'SIGTERM');
                }
            }
        },
        gatewayPid() {
            if (!existsSync(pidFile)) {
                return undefined;
            }
            const pid = Number(readFileSync(pidFile, 'utf8'));
            return alive(pid) ? pid : undefined;
        },
        runGuard(extraArgs = []) {
            const started = Date.now();
            const result = spawnSync(
                process.execPath,
                [GUARD_SCRIPT, '--origin', origin, '--root', project, '--prefix', `/${label}`, ...extraArgs],
                { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home } },
            );
            return {
                code: result.status ?? -1,
                stdout: result.stdout ?? '',
                stderr: result.stderr ?? '',
                elapsedMs: Date.now() - started,
            };
        },
        registryPorts() {
            const data = JSON.parse(readFileSync(registry, 'utf8')) as { projects: { name: string; port: number }[] };
            return data.projects.map((p) => ({ name: p.name, port: p.port }));
        },
        supervised() {
            const file = join(project, '.spur', 'run', 'supervised.json');
            return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SupervisedEntry[]) : [];
        },
        dispose() {
            instance.stopProject();
            instance.stopGateway();
            rmSync(dir, { recursive: true, force: true });
        },
    };
    return instance;
}
