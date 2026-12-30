import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { liveOptions, runEveningCheck } from '../session-evening-check';

/**
 * E99 R7–R9 (task 0570): each channel is visited at its own cadence, and one evening notification
 * names the logins that will not last until the 04:30 run.
 *
 * Failure modes covered: shipinhao idles past its limit overnight; a refresh job notifies as well;
 * jike (no profile) is scheduled; a login that dies overnight goes unlisted; a healthy evening still
 * notifies; the estimated `expiresAt` decides; a missing or corrupt bot.json reads as healthy; a
 * fresh login after a failed refresh is still listed; a broken notifier hides the result; the live
 * wiring drops the refresh exit code, calls the wrong verb, or treats a failed osascript as sent.
 */

const CHECKOUT = resolve(import.meta.dir, '../..');

interface Job {
    name: string;
    cron: string;
    command: string;
}

function sessionJobs(): Map<string, Job> {
    const config = Bun.YAML.parse(readFileSync(join(CHECKOUT, '.spur/config.yaml'), 'utf-8')) as {
        bootstrap: { scheduler: { jobs: Job[] } };
    };
    const jobs = config.bootstrap.scheduler.jobs.filter((job) => job.name.startsWith('kk-session-'));
    return new Map(jobs.map((job) => [job.name, job]));
}

/** Minutes of the day a daily `m h * * *` cron fires; the session jobs use only single, step and list hours. */
function firesAt(cron: string): number[] {
    const [minute = '', hours = '', ...rest] = cron.split(' ');
    expect(rest).toEqual(['*', '*', '*']);
    const step = /^\*\/(\d+)$/.exec(hours)?.[1];
    const list =
        step === undefined
            ? hours.split(',').map(Number)
            : Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => hour % Number(step) === 0);
    return list.map((hour) => hour * 60 + Number(minute));
}

describe('session refresh schedule (E99 R7)', () => {
    it('visits shipinhao at most 4 h apart, day and night', () => {
        const job = sessionJobs().get('kk-session-shipinhao');
        const fires = firesAt(job?.cron ?? '');
        expect(fires).toContain(15);
        expect(fires).toContain(4 * 60 + 15);
        const gaps = fires.map((at, i) => (fires[i + 1] ?? (fires[0] ?? 0) + 24 * 60) - at);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(4 * 60);
        expect(job?.command).toContain('kk bot refresh shipinhao');
    });

    it('keeps weibo, threads and linkedin at 04:15 and 16:15 and leaves jike out', () => {
        const jobs = sessionJobs();
        const job = jobs.get('kk-session-refresh');
        expect(firesAt(job?.cron ?? '')).toEqual([4 * 60 + 15, 16 * 60 + 15]);
        for (const bot of ['weibo', 'threads', 'linkedin']) expect(job?.command).toContain(bot);
        expect([...jobs.values()].map((entry) => entry.command).join(' ')).not.toContain('jike');
    });

    it('leaves the only notification to the 21:00 evening check', () => {
        const jobs = sessionJobs();
        const evening = jobs.get('kk-session-evening');
        expect(firesAt(evening?.cron ?? '')).toEqual([21 * 60]);
        expect(evening?.command).toContain('scripts/session-evening-check.ts');
        expect([...jobs.values()].map((entry) => entry.command).join(' ')).not.toContain('osascript');
    });
});

describe('session evening check (E99 R8–R9)', () => {
    const NOW = new Date(2026, 11, 24, 21, 0, 0);
    let root: string;
    let notified: string[];
    let printed: string[];

    const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

    function saveBot(name: string, facts: Record<string, string>): void {
        mkdirSync(join(root, name), { recursive: true });
        writeFileSync(join(root, name, 'bot.json'), JSON.stringify({ schemaVersion: 1, ...facts }));
    }

    function run(refresh = true, notify = async (text: string) => void notified.push(text)): Promise<number> {
        return runEveningCheck({
            now: NOW,
            profileRoot: root,
            refresh: async (bot) => {
                expect(bot).toBe('shipinhao');
                return refresh;
            },
            notify,
            print: (line) => void printed.push(line),
        });
    }

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'kk-evening-'));
        notified = [];
        printed = [];
        // 52 h old now, 59.5 h at 04:30: still under the 60 h limit.
        saveBot('wechatmp', { lastLoginAt: hoursAgo(52), lastRefreshedAt: hoursAgo(5) });
        for (const bot of ['weibo', 'threads', 'linkedin']) {
            // An estimate already in the past must not matter.
            saveBot(bot, { lastLoginAt: hoursAgo(300), lastRefreshedAt: hoursAgo(4.7), expiresAt: hoursAgo(100) });
        }
    });

    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('stays silent and exits 0 when every login lasts until the morning run', async () => {
        expect(await run()).toBe(0);
        expect(notified).toEqual([]);
        expect(printed).toEqual([]);
    });

    it('sends one notification and prints a login command for each login that will not last', async () => {
        saveBot('wechatmp', { lastLoginAt: hoursAgo(53), lastRefreshedAt: hoursAgo(1) });
        saveBot('linkedin', { lastLoginAt: hoursAgo(300), lastRefreshedAt: hoursAgo(13), expiresAt: hoursAgo(-900) });
        expect(await run(false)).toBe(1);
        expect(notified).toHaveLength(1);
        expect(notified[0]).toContain('shipinhao, wechatmp, linkedin');
        expect(printed).toEqual([
            'kk bot login https://channels.weixin.qq.com/platform --save shipinhao --plugin shipinhao-pub',
            'kk bot login https://mp.weixin.qq.com/ --save wechatmp --plugin wechatmp-pub',
            'kk bot login https://www.linkedin.com/feed/ --save linkedin --plugin linkedin-pub',
        ]);
    });

    it('lists a channel whose session facts are missing or corrupt', async () => {
        saveBot('wechatmp', { lastRefreshedAt: hoursAgo(1) });
        rmSync(join(root, 'weibo'), { recursive: true });
        writeFileSync(join(root, 'threads', 'bot.json'), '{not json');
        expect(await run()).toBe(1);
        expect(notified[0]).toContain('wechatmp, weibo, threads');
    });

    it('accepts a login made after the last failed refresh', async () => {
        saveBot('weibo', { lastLoginAt: hoursAgo(1), lastRefreshedAt: hoursAgo(20) });
        expect(await run()).toBe(0);
    });

    it('still prints the commands and exits 1 when the notification fails', async () => {
        const broken = async () => {
            throw new Error('no notification centre');
        };
        const stderr = spyOn(process.stderr, 'write').mockImplementation(() => true);
        try {
            expect(await run(false, broken)).toBe(1);
            expect(stderr.mock.calls.map(([text]) => String(text))).toEqual([
                'session-evening-check: notification failed: no notification centre\n',
            ]);
        } finally {
            stderr.mockRestore();
        }
        expect(printed).toHaveLength(1);
    });

    // The live wiring, against stub `kk` and `osascript` binaries that log their arguments.
    for (const { title, kk, osascript, code, notices } of [
        { title: 'a passing refresh stays silent', kk: 0, osascript: 0, code: 0, notices: 0 },
        { title: 'a failing refresh notifies once', kk: 1, osascript: 0, code: 1, notices: 1 },
        { title: 'a failing osascript still lists the login', kk: 1, osascript: 1, code: 1, notices: 1 },
    ]) {
        it(`runs the real commands: ${title}`, async () => {
            const log = join(root, 'calls.log');
            const bin = join(root, 'bin');
            mkdirSync(bin);
            for (const [name, exit] of Object.entries({ kk, osascript })) {
                writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\nexit ${exit}\n`, {
                    mode: 0o755,
                });
            }
            const savedPath = process.env.PATH;
            const stdout = spyOn(process.stdout, 'write').mockImplementation(() => true);
            const stderr = spyOn(process.stderr, 'write').mockImplementation(() => true);
            try {
                process.env.PATH = `${bin}${delimiter}${savedPath}`;
                expect(await runEveningCheck({ ...liveOptions(), now: NOW, profileRoot: root })).toBe(code);
                expect(stdout.mock.calls.map(([text]) => String(text).split(' ', 3).join(' '))).toEqual(
                    Array.from({ length: code }, () => 'kk bot login'),
                );
                expect(stderr.mock.calls.map(([text]) => String(text))).toEqual(
                    osascript === 0 ? [] : ['session-evening-check: notification failed: osascript failed\n'],
                );
            } finally {
                stdout.mockRestore();
                stderr.mockRestore();
                process.env.PATH = savedPath;
            }
            const calls = readFileSync(log, 'utf-8').trim().split('\n');
            expect(calls[0]).toStartWith('kk bot refresh shipinhao --timeout ');
            expect(calls.slice(1)).toHaveLength(notices);
            if (notices > 0)
                expect(calls[1]).toContain('osascript -e display notification "Log in before 04:30: shipinhao"');
        });
    }
});
