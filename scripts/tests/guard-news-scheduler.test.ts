/**
 * Task 0554 — failure-first contract for `scripts/guard-news-scheduler.ts`.
 *
 * Failure list written before the implementation. Each test is one way the guard could let the
 * kk news schedule stay silently dead (incident 2026-12-17: gateway replaced, project idle, the
 * 04:30 `kk news generate` tick never ran and nothing logged a thing).
 *
 *  F1  The guard follows a redirect (login/Board hop) and mistakes an HTML page for the project.
 *  F2  The gateway answers for a DIFFERENT project on the same prefix (registry drift) and passes.
 *  F3  A project that listens but cannot reach its database passes (the tick would still fail).
 *  F4  A stalled request hangs past the deadline; launchd stacks overlapping attempts.
 *  F5  A dead gateway (connection refused) passes or exits 0 — the exact silent state.
 *  F6  A failure log names no stage, timestamp or recovery step; the operator cannot act.
 *  F7  The guard does not revive a lazily-spawned project on its own (needs Board traffic).
 *      → guard-news-scheduler.heavy.test.ts (a real Spur gateway; heavy tier, task 0429 split).
 *  F8  The guard spawns the project itself (ownership leaves the gateway) or duplicates it.
 *      → guard-news-scheduler.heavy.test.ts.
 *  F9  Bad arguments exit 0 or print nothing.
 *  F10 The launchd companion template renders relative paths, no RunAtLoad, or an interval ≠ 60s.
 *  F11 The default prefix comes from the directory name: a worktree checkout (`knowledge-kit-dev-…`)
 *      probes a prefix that is not registered and reports a false failure.
 */

import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureMainAsync } from './capture-output';
import { assertDisposable, resolveSpurJs } from './guard-fixture';

const SCRIPT = join(import.meta.dir, '..', 'guard-news-scheduler.ts');
const CHECKOUT = realpathSync(join(import.meta.dir, '..', '..'));
const TEMPLATE = join(import.meta.dir, '..', 'launchd', 'ai.gobing.kk.news-guard.plist.in');
const mod = await import(SCRIPT);

const LOG_LINE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z kk-news-guard /;

interface Fake {
    origin: string;
    stop(): void;
}

/** A loopback stand-in for the gateway's project routes; each route answers from `handler()`. */
function fakeGateway(handler: (path: string) => Response | Promise<Response> | undefined): Fake {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(request) {
            const reply = handler(new URL(request.url).pathname);
            return reply ?? new Response('not found', { status: 404 });
        },
    });
    return { origin: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

/** A loopback port with nothing listening: the "gateway down" connection state. */
function refusedOrigin(): string {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('x') });
    const { port } = server;
    server.stop(true);
    return `http://127.0.0.1:${port}`;
}

async function runGuard(args: string[]) {
    return captureMainAsync(() => mod.main(args));
}

const ROOT = '/srv/knowledge-kit';
const projectOk = () => Response.json({ name: 'knowledge-kit', path: ROOT });
const readyOk = () => Response.json({ status: 'ok', db: 'connected' });

describe('guard-news-scheduler arguments', () => {
    it('F9: defaults target the real gateway and the checkout that ships the script', () => {
        const parsed = mod.parseArgs([]);
        expect(parsed).toEqual({
            origin: 'http://localhost:3070',
            root: CHECKOUT,
            prefix: '/knowledge-kit',
            deadlineMs: 20_000,
        });
    });

    it('F11: the default prefix is the registered project name (config name), not the directory name', () => {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'knowledge-kit-dev-runall-0554-XXXXXX')));
        try {
            mkdirSync(join(dir, '.spur'));
            writeFileSync(join(dir, '.spur', 'config.yaml'), '# comment\nname: Knowledge Kit!\n');
            expect(mod.parseArgs(['--root', dir]).prefix).toBe('/knowledge-kit');
            // No config name: Spur falls back to the (slugified) directory name.
            rmSync(join(dir, '.spur', 'config.yaml'));
            expect(mod.parseArgs(['--root', dir]).prefix).toBe(`/${dir.split('/').pop()?.toLowerCase()}`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('F9: accepts the internal test inputs (origin, root, prefix, deadline) and rejects anything else', () => {
        expect(
            mod.parseArgs([
                '--origin',
                'http://127.0.0.1:4000/',
                '--root',
                ROOT,
                '--prefix',
                '/kk',
                '--deadline-ms',
                '500',
            ]),
        ).toEqual({
            origin: 'http://127.0.0.1:4000',
            root: ROOT,
            prefix: '/kk',
            deadlineMs: 500,
        });
        for (const bad of [
            ['--origin', 'ftp://x'],
            ['--origin', 'localhost:3070'],
            ['--prefix', 'kk'],
            ['--deadline-ms', '0'],
            ['--deadline-ms', 'soon'],
            ['--root'],
            ['--json'],
            ['--origin=http://x'],
        ]) {
            const parsed = mod.parseArgs(bad);
            expect(
                typeof parsed === 'object' && 'error' in parsed ? parsed.error : `accepted ${bad.join(' ')}`,
            ).toBeString();
        }
    });

    it('F9: bad arguments exit 1 with a usage line and no probe', async () => {
        const run = await runGuard(['--deadline-ms', '0']);
        expect(run.code).toBe(1);
        expect(run.stderr).toContain('usage: bun scripts/guard-news-scheduler.ts');
        expect(run.stderr).toContain('--deadline-ms');
    });
});

describe('guard-news-scheduler visible failures (AC2)', () => {
    const cases: {
        name: string;
        path: string;
        reply: () => Response | Promise<Response> | undefined;
        stage: string;
        detail: string;
    }[] = [
        {
            name: 'a gateway ok flag cannot override the project identity',
            path: '/kk/api/project',
            reply: () => Response.json({ ok: true, path: '/srv/other' }),
            stage: 'project',
            detail: 'wrong project',
        },
        {
            name: 'a gateway ok flag cannot override an unavailable database',
            path: '/kk/api/health/ready',
            reply: () => Response.json({ ok: true, status: 'ok', db: 'unreachable' }),
            stage: 'ready',
            detail: 'db=unreachable',
        },
        {
            name: 'a JSON null body reports a stage failure with recovery instructions',
            path: '/kk/api/project',
            reply: () => Response.json(null),
            stage: 'project',
            detail: 'expected a JSON object',
        },
        {
            name: 'F1: a redirect is not followed',
            path: '/kk/api/project',
            reply: () => new Response(null, { status: 302, headers: { location: '/login' } }),
            stage: 'project',
            detail: 'redirect',
        },
        {
            name: 'F2: another project on the same prefix',
            path: '/kk/api/project',
            reply: () => Response.json({ name: 'kk', path: '/srv/other' }),
            stage: 'project',
            detail: 'wrong project',
        },
        {
            name: 'a non-JSON project body',
            path: '/kk/api/project',
            reply: () => new Response('<html>Board</html>', { status: 200 }),
            stage: 'project',
            detail: 'non-JSON',
        },
        {
            name: 'a gateway that could not start the project (502)',
            path: '/kk/api/project',
            reply: () => new Response('Gateway could not start project "kk": exit 1', { status: 502 }),
            stage: 'project',
            detail: 'Gateway could not start project',
        },
        {
            name: 'a non-JSON body from the ready endpoint',
            path: '/kk/api/health/ready',
            reply: () => new Response('<html>Board</html>', { status: 200 }),
            stage: 'ready',
            detail: 'non-JSON',
        },
        {
            name: 'F3: the project is up but its database is unavailable',
            path: '/kk/api/health/ready',
            reply: () => Response.json({ status: 'error', db: 'unreachable' }, { status: 503 }),
            stage: 'ready',
            detail: 'db=unreachable',
        },
        {
            name: 'the ready endpoint answers 200 without a connected database',
            path: '/kk/api/health/ready',
            reply: () => Response.json({ status: 'ok', db: 'migrating' }, { status: 200 }),
            stage: 'ready',
            detail: 'db=migrating',
        },
    ];
    for (const c of cases) {
        it(c.name, async () => {
            const fake = fakeGateway((path) =>
                path === c.path ? c.reply() : path === '/kk/api/project' ? projectOk() : readyOk(),
            );
            try {
                const run = await runGuard([
                    '--origin',
                    fake.origin,
                    '--root',
                    ROOT,
                    '--prefix',
                    '/kk',
                    '--deadline-ms',
                    '5000',
                ]);
                expect(run.code).toBe(1);
                const lines = run.stderr.trim().split('\n');
                // F6: every log line is timestamped and the failing stage is named.
                for (const line of lines) {
                    expect(line).toMatch(LOG_LINE);
                }
                expect(lines.some((l) => l.includes(` ${c.stage} FAILED `) && l.includes(c.detail))).toBeTrue();
                expect(lines.at(-1)).toContain('recovery:');
                expect(run.stdout).toBe('');
            } finally {
                fake.stop();
            }
        });
    }

    it('F4: a stalled gateway is cut off at the deadline and exits 1', async () => {
        const fake = fakeGateway(() => new Promise<Response>(() => {}));
        try {
            const run = await runGuard([
                '--origin',
                fake.origin,
                '--root',
                ROOT,
                '--prefix',
                '/kk',
                '--deadline-ms',
                '400',
            ]);
            expect(run.code).toBe(1);
            const cutoff = / project FAILED deadline exceeded after \((\d+)ms of 400ms deadline\)/.exec(run.stderr);
            const elapsedMs = Number(cutoff?.[1]);
            // A loaded host fires the timer late; the bound only has to rule out the 20 s default deadline.
            expect(elapsedMs).toBeGreaterThanOrEqual(390);
            expect(elapsedMs).toBeLessThan(10_000);
            expect(run.stderr).toContain('recovery:');
        } finally {
            fake.stop();
        }
    });

    it('F5: a dead gateway (connection refused) exits 1 from a real child process, naming the stage', async () => {
        const origin = refusedOrigin();
        const args = ['--origin', origin, '--root', ROOT, '--prefix', '/kk'];
        const run = await runGuard(args);
        expect(run.code).toBe(1);
        expect(run.stderr).toMatch(/ project FAILED connect .*ECONNREFUSED/);

        const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/ project FAILED connect .*ECONNREFUSED/);
        expect(result.stderr).toContain('recovery:');
        expect(result.stdout).toBe('');
    });

    it('a stall at the ready stage is cut off by the same shared deadline', async () => {
        const fake = fakeGateway((path) =>
            path === '/kk/api/project' ? projectOk() : new Promise<Response>(() => {}),
        );
        try {
            const run = await runGuard([
                '--origin',
                fake.origin,
                '--root',
                ROOT,
                '--prefix',
                '/kk',
                '--deadline-ms',
                '400',
            ]);
            expect(run.code).toBe(1);
            expect(run.stderr).toMatch(/ project ok /);
            expect(run.stderr).toMatch(/ ready FAILED deadline exceeded after \(4\d\dms of 400ms deadline\)/);
        } finally {
            fake.stop();
        }
    });

    it('F6: the recovery line names a project request through the gateway, never an explicit project start', async () => {
        const fake = fakeGateway((path) =>
            path === '/kk/api/project' ? Response.json({ name: 'kk', path: '/srv/other' }) : readyOk(),
        );
        try {
            const run = await runGuard(['--origin', fake.origin, '--root', ROOT, '--prefix', '/kk']);
            expect(run.code).toBe(1);
            const recovery = run.stderr.split('\n').find((l) => l.includes('recovery:')) ?? '';
            expect(recovery).toContain('bun scripts/guard-news-scheduler.ts');
            expect(recovery).not.toContain('spur projects start');
        } finally {
            fake.stop();
        }
    });
});

describe('guard-news-scheduler healthy probe', () => {
    it('exits 0 when the expected project answers and its database is ready, and repeats as a no-op', async () => {
        let projectHits = 0;
        const fake = fakeGateway((path) => {
            if (path === '/kk/api/project') {
                projectHits += 1;
                return projectOk();
            }
            return path === '/kk/api/health/ready' ? readyOk() : undefined;
        });
        try {
            for (let i = 0; i < 2; i += 1) {
                const run = await runGuard(['--origin', fake.origin, '--root', ROOT, '--prefix', '/kk']);
                expect(run.code).toBe(0);
                const lines = run.stderr.trim().split('\n');
                expect(lines).toHaveLength(2);
                expect(lines[0]).toMatch(/ project ok .*HTTP 200 path=\/srv\/knowledge-kit \(\d+ms\)/);
                expect(lines[1]).toMatch(/ ready ok .*HTTP 200 status=ok db=connected \(\d+ms\)/);
            }
            expect(projectHits).toBe(2);
        } finally {
            fake.stop();
        }
    });

    it('resolves the expected root through symlinks the way the registry does (/tmp → /private/tmp)', async () => {
        const linked = mkdtempSync(join(realpathSync(tmpdir()), 'kk-guard-link-'));
        try {
            const fake = fakeGateway((path) =>
                path === '/kk/api/project' ? Response.json({ name: 'kk', path: linked }) : readyOk(),
            );
            try {
                const run = await runGuard([
                    '--origin',
                    fake.origin,
                    '--root',
                    join(tmpdir(), linked.slice(realpathSync(tmpdir()).length + 1)),
                    '--prefix',
                    '/kk',
                ]);
                expect(run.code).toBe(0);
            } finally {
                fake.stop();
            }
        } finally {
            rmSync(linked, { recursive: true, force: true });
        }
    });
});

describe('guard-news-scheduler credential', () => {
    it('sends the machine-local token to a loopback gateway only, and stays bare without one', () => {
        const home = mkdtempSync(join(tmpdir(), 'kk-guard-auth-'));
        const saved = process.env.HOME;
        process.env.HOME = home;
        try {
            expect(mod.localAuth('http://127.0.0.1:3070/x')).toEqual({});
            mkdirSync(join(home, '.config', 'spur'), { recursive: true });
            writeFileSync(join(home, '.config', 'spur', 'local-token'), 'fixture-token-0123456789\n');
            const sent = { authorization: 'Bearer fixture-token-0123456789' };
            for (const host of ['localhost', '127.0.0.1', '[::1]']) {
                expect(mod.localAuth(`http://${host}:3070/x`)).toEqual(sent);
            }
            for (const host of ['192.168.1.9', 'localhost.evil.example', '127.0.0.1.evil.example']) {
                expect(mod.localAuth(`http://${host}:3070/x`)).toEqual({});
            }
        } finally {
            process.env.HOME = saved;
            rmSync(home, { recursive: true, force: true });
        }
    });
});

describe('isolated Spur fixture refuses production paths', () => {
    const home = realpathSync(process.env.HOME ?? '/nonexistent');
    it('refuses a layout under the real HOME, the real registry, and the production port', () => {
        expect(() => assertDisposable(`${home}/somewhere`, `${home}/somewhere/projects.json`, 4000)).toThrow(
            'real HOME',
        );
        expect(() => assertDisposable('/tmp/x', join(home, '.config', 'spur', 'projects.json'), 4000)).toThrow(
            'real registry',
        );
        expect(() => assertDisposable('/tmp/x', '/tmp/x/projects.json', 3070)).toThrow('production gateway port 3070');
        expect(() => assertDisposable('/tmp/x', '/tmp/x/projects.json', 4000)).not.toThrow();
    });

    it('resolves the installed spur.js from PATH', () => {
        expect(resolveSpurJs().endsWith('spur.js')).toBeTrue();
    });
});

describe('launchd companion (AC4 template)', () => {
    const rendered = readFileSync(TEMPLATE, 'utf8')
        .replaceAll('{{LABEL}}', 'ai.gobing.kk.news-guard')
        .replaceAll('{{BUN}}', '/Users/x/.bun/bin/bun')
        .replaceAll('{{SCRIPT}}', '/Users/x/xprojects/knowledge-kit/scripts/guard-news-scheduler.ts')
        .replaceAll('{{ROOT}}', '/Users/x/xprojects/knowledge-kit')
        .replaceAll('{{LOG}}', '/Users/x/Library/Logs/kk/news-guard.err.log');

    it('F10: runs at load, every 60 seconds, from the checkout, with a persistent stderr log', () => {
        expect(rendered).not.toContain('{{');
        expect(rendered).toMatch(/<key>Label<\/key>\s*<string>ai\.gobing\.kk\.news-guard<\/string>/);
        expect(rendered).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
        expect(rendered).toMatch(/<key>StartInterval<\/key>\s*<integer>60<\/integer>/);
        expect(rendered).toMatch(
            /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/Users\/x\/\.bun\/bin\/bun<\/string>\s*<string>\/Users\/x\/xprojects\/knowledge-kit\/scripts\/guard-news-scheduler\.ts<\/string>\s*<\/array>/,
        );
        expect(rendered).toMatch(
            /<key>WorkingDirectory<\/key>\s*<string>\/Users\/x\/xprojects\/knowledge-kit<\/string>/,
        );
        expect(rendered).toMatch(
            /<key>StandardErrorPath<\/key>\s*<string>\/Users\/x\/Library\/Logs\/kk\/news-guard\.err\.log<\/string>/,
        );
    });
});
