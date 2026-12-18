/**
 * Task 0554 — no-replay / launchd drill for the kk news scheduler guard (AC3 + AC4 transcript).
 *
 * Run from the checkout (≈4 min, macOS for the launchd leg) and keep the stdout:
 *
 *   bun scripts/tests/guard-news-scheduler.drill.ts | tee .spur/run/0554-guard.log
 *
 * Phases, all inside one isolated Spur instance (disposable HOME, registry, db, ports, label):
 *   A  gateway up → guard revives the project (P1) → P1's first marker tick lands (baseline)
 *   B  gateway AND project stopped across a minute boundary (the 2026-12-17 silent state)
 *   C  new gateway → the rendered launchd companion (RunAtLoad) alone revives the project (P2)
 *   D  repeat probes before P2's first tick change nothing; through that tick exactly one marker
 *      and one queue row appear — none in the down window, none duplicated
 *   E  bootout + teardown leave no agent and no fixture process
 */

import { Database } from 'bun:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createIsolatedSpur, GUARD_SCRIPT, type IsolatedSpur } from './guard-fixture';

const TEMPLATE = join(import.meta.dir, '..', 'launchd', 'ai.gobing.kk.news-guard.plist.in');
const uid = spawnSync('id', ['-u'], { encoding: 'utf8' }).stdout.trim();
const iso = () => new Date().toISOString();
let failures = 0;

function say(phase: string, key: string, value: unknown, redact: string): void {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    console.log(`${iso()} [${phase}] ${key}=${text.replaceAll(redact, '<fixture>')}`);
}

function check(phase: string, key: string, ok: boolean, detail: unknown, redact: string): void {
    if (!ok) {
        failures += 1;
    }
    say(phase, ok ? `PASS ${key}` : `FAIL ${key}`, detail, redact);
}

function markers(spur: IsolatedSpur): number[] {
    const file = join(spur.dir, 'markers.log');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : [];
}

interface Row {
    status: string;
    createdAtMs: number;
}

// queue_jobs.created_at is an epoch in ms (seconds if a spur version ever writes that instead).
function queue(spur: IsolatedSpur): Row[] {
    const db = join(spur.project, '.spur', 'spur.db');
    if (!existsSync(db)) {
        return [];
    }
    const sqlite = new Database(db, { readonly: true });
    try {
        return sqlite
            .query<{ status: string; created_at: number }, []>(
                "SELECT status, created_at FROM queue_jobs WHERE type = 'scheduler.custom' ORDER BY created_at",
            )
            .all()
            .map((row) => ({
                status: row.status,
                createdAtMs: row.created_at < 1e12 ? row.created_at * 1000 : row.created_at,
            }));
    } finally {
        sqlite.close();
    }
}

async function waitFor(
    phase: string,
    what: string,
    probe: () => number,
    before: number,
    capMs: number,
    redact: string,
): Promise<number> {
    const deadline = Date.now() + capMs;
    while (Date.now() < deadline) {
        const now = probe();
        if (now > before) {
            say(phase, `waited ${what}`, `${now} after ${capMs - (deadline - Date.now())}ms`, redact);
            return now;
        }
        await Bun.sleep(1000);
    }
    check(phase, `${what} within ${capMs}ms`, false, probe(), redact);
    return probe();
}

function launchctl(...args: string[]) {
    return spawnSync('launchctl', args, { encoding: 'utf8' });
}

function render(spur: IsolatedSpur, label: string, log: string): string {
    // Drill-only: point the companion at the fixture origin so it can never reach the real gateway.
    const args = ['--origin', spur.origin, '--root', spur.project, '--prefix', `/${spur.label}`]
        .map((a) => `\t\t<string>${a}</string>`)
        .join('\n');
    return readFileSync(TEMPLATE, 'utf8')
        .replace('<string>{{SCRIPT}}</string>', `<string>{{SCRIPT}}</string>\n${args}`)
        .replaceAll('{{LABEL}}', label)
        .replaceAll('{{BUN}}', process.execPath)
        .replaceAll('{{SCRIPT}}', GUARD_SCRIPT)
        .replaceAll('{{ROOT}}', spur.project)
        .replaceAll('{{LOG}}', log);
}

const spur = await createIsolatedSpur();
const redact = spur.dir;
const domain = `gui/${uid}`;
const label = `ai.gobing.kk.news-guard.drill-${Date.now().toString(36)}`;
say('A', 'fixture', { dir: spur.dir, label: spur.label, origin: spur.origin, spurJs: spur.spurJs }, redact);
let agentLoaded = false;

try {
    // ---- A: baseline — the guard revives P1 and P1's first tick lands
    await spur.startGateway();
    const g1 = spur.gatewayPid();
    say('A', 'gateway G1 pid', g1, redact);
    const first = spur.runGuard();
    check('A', 'guard revives P1', first.code === 0, first.stderr.trim().split('\n'), redact);
    const p1 = spur.supervised()[0];
    say('A', 'P1', p1, redact);
    await waitFor('A', 'P1 first tick', () => markers(spur).length, 0, 90_000, redact);
    check(
        'A',
        'one baseline marker',
        markers(spur).length === 1 && queue(spur).length === 1,
        { markers: markers(spur), queue: queue(spur) },
        redact,
    );

    // ---- B: the incident — gateway AND project gone for one whole P1 period (60s) after its first tick
    const firstTickMs = markers(spur)[0] * 1000;
    const downFrom = Date.now();
    spur.stopProject();
    spur.stopGateway();
    const sleepMs = firstTickMs + 65_000 - Date.now();
    say('B', 'stopped gateway+project; sleeping past the tick P1 would have run', `${sleepMs}ms`, redact);
    await Bun.sleep(Math.max(0, sleepMs));
    const downTo = Date.now();
    check(
        'B',
        'nothing ran while down',
        markers(spur).length === 1 && queue(spur).length === 1,
        { markers: markers(spur), queue: queue(spur) },
        redact,
    );

    // ---- C: recovery through the launchd companion alone (RunAtLoad)
    await spur.startGateway();
    const g2 = spur.gatewayPid();
    say('C', 'gateway G2 pid', g2, redact);
    const log = join(spur.dir, 'news-guard.err.log');
    const plist = join(spur.dir, `${label}.plist`);
    writeFileSync(plist, render(spur, label, log));
    const lint = spawnSync('plutil', ['-lint', plist], { encoding: 'utf8' });
    check('C', 'plutil -lint', lint.status === 0, `${lint.stdout.trim()} ${lint.stderr.trim()}`, redact);
    if (process.platform === 'darwin' && lint.status === 0) {
        const boot = launchctl('bootstrap', domain, plist);
        agentLoaded = boot.status === 0;
        check(
            'C',
            `launchctl bootstrap ${domain}/${label}`,
            agentLoaded,
            `${boot.stdout}${boot.stderr}`.trim(),
            redact,
        );
    } else {
        say('C', 'launchd leg', 'unavailable (non-darwin or lint failed); running the guard by hand instead', redact);
        spur.runGuard();
    }
    const revivedAt = Date.now();
    // SIGTERM leaves P1's entry behind in supervised.json; only an entry owned by G2 proves the revival.
    const underG2 = () => spur.supervised().filter((entry) => entry.ownerPid === g2).length;
    await waitFor('C', 'P2 supervised entry owned by G2', underG2, 0, 80_000, redact);
    const p2 = spur.supervised().find((entry) => entry.ownerPid === g2);
    if (p2 === undefined) {
        throw new Error('P2 never appeared under G2');
    }
    check(
        'C',
        'one listening supervised project under G2',
        spur.supervised().length === 1 && p2?.startedBy === 'gateway' && p2.pid !== p1.pid,
        spur.supervised(),
        redact,
    );
    check('C', 'within 80s', Date.now() - revivedAt < 80_000, `${Date.now() - revivedAt}ms`, redact);
    if (agentLoaded) {
        // RunAtLoad is the run that revived P2; wait for it to finish before reading its exit code.
        const lastExit = () =>
            Number(/last exit code = (\d+)/.exec(launchctl('print', `${domain}/${label}`).stdout)?.[1] ?? -1);
        const exit = await waitFor('C', 'launchd first run exit', lastExit, -1, 20_000, redact);
        check('C', 'launchd last exit code', exit === 0, exit, redact);
    }

    // ---- D: repeat probes before P2's first tick; exactly one marker + one queue row after it
    const again = spur.runGuard();
    check(
        'D',
        'hand repeat probe is a no-op',
        again.code === 0 && spur.supervised().length === 1 && spur.supervised()[0].pid === p2.pid,
        again.stderr.trim().split('\n').at(-1),
        redact,
    );
    await waitFor('D', 'P2 first tick', () => markers(spur).length, 1, 90_000, redact);
    await Bun.sleep(5_000);
    const allMarkers = markers(spur).map((m) => m * 1000);
    const rows = queue(spur);
    const afterRevival = allMarkers.filter((m) => m >= revivedAt);
    const inDownWindow = (ms: number) => ms >= downFrom && ms <= downTo;
    check(
        'D',
        'no marker in the down window',
        !allMarkers.some(inDownWindow),
        { downWindow: [downFrom, downTo], markers: allMarkers },
        redact,
    );
    check(
        'D',
        'no queue row in the down window (no catch-up)',
        !rows.some((r) => inDownWindow(r.createdAtMs)),
        rows,
        redact,
    );
    check(
        'D',
        'exactly one marker after revival (one future execution)',
        afterRevival.length === 1,
        afterRevival,
        redact,
    );
    check(
        'D',
        'exactly one completed scheduler row after revival',
        rows.filter((r) => r.createdAtMs >= revivedAt && r.status === 'completed').length === 1,
        rows,
        redact,
    );
    check(
        'D',
        'still one supervised project',
        spur.supervised().length === 1 && spur.supervised()[0].pid === p2.pid,
        spur.supervised(),
        redact,
    );
    check(
        'D',
        'registry lists one live port',
        spur.registryPorts().length === 1 && spur.registryPorts()[0].port > 0,
        spur.registryPorts(),
        redact,
    );
    const logLines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
    say('D', 'companion log lines', logLines.length, redact);
    check('D', 'companion log has no failure', !logLines.some((l) => l.includes('FAILED')), logLines.at(-1), redact);
} finally {
    // ---- E: teardown
    if (agentLoaded) {
        const out = launchctl('bootout', `${domain}/${label}`);
        check('E', `launchctl bootout ${label}`, out.status === 0, `${out.stdout}${out.stderr}`.trim(), redact);
        check('E', 'agent gone', launchctl('print', `${domain}/${label}`).status !== 0, '', redact);
    }
    const pids = [spur.gatewayPid(), ...spur.supervised().map((e) => e.pid)].filter(
        (p): p is number => p !== undefined,
    );
    spur.dispose();
    await Bun.sleep(1500);
    const left = pids.filter((pid) => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    });
    check('E', 'no fixture process left', left.length === 0, { checked: pids, left }, redact);
}

console.log(`${iso()} drill ${failures === 0 ? 'PASS' : 'FAIL'} (${failures} failed check(s))`);
process.exitCode = failures === 0 ? 0 : 1;
