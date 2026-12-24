/**
 * Evening session check — one notification naming the channel logins that will not last until 04:30.
 *
 * WHY (E99, design `docs/design/kk-session-durability.md` §4): an expired login used to surface at the
 * unattended morning publish, when nobody is awake to scan a QR code. The Spur job
 * `kk-session-evening` runs this at 21:00; the refresh jobs themselves never notify.
 *
 * Exit 0 and silent when every login lasts; otherwise one macOS notification, one login command per
 * channel on stdout, and exit 1. Reads only the two dates in `bot.json`, never session values and
 * never `expiresAt` (linkedin's estimate passed eight days before its last good refresh).
 *
 * Usage: bun scripts/session-evening-check.ts
 */

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const HOUR_MS = 3_600_000;
/** wechatmp logins were seen dying after 3.3–3.6 days whatever the visits; ask before that. */
const WECHATMP_LOGIN_MS = 60 * HOUR_MS;
/** The 16:15 refresh is under 5 h old at 21:00, so anything past 12 h means it failed. */
const REFRESH_MS = 12 * HOUR_MS;
const REFRESH_TIMEOUT_MS = 240_000;

export interface EveningCheckOptions {
    now: Date;
    profileRoot: string;
    /** Live re-verification of one bot; `true` when its session still works. */
    refresh: (bot: string) => Promise<boolean>;
    notify: (text: string) => Promise<void>;
    print: (line: string) => void;
}

/** Epoch ms of one `bot.json` date; 0 (always stale) when the file or the date is missing or invalid. */
function sessionDate(profileRoot: string, bot: string, key: 'lastLoginAt' | 'lastRefreshedAt'): number {
    try {
        return Date.parse(JSON.parse(readFileSync(join(profileRoot, bot, 'bot.json'), 'utf-8'))[key]) || 0;
    } catch {
        return 0;
    }
}

function nextMorningRun(now: Date): number {
    const run = new Date(now);
    run.setHours(4, 30, 0, 0);
    if (run <= now) run.setDate(run.getDate() + 1);
    return run.getTime();
}

function loginCommand(bot: string): string {
    const manifest = resolve(import.meta.dir, `../plugins/publishings/${bot}-pub/plugin.json`);
    const { browserSession } = JSON.parse(readFileSync(manifest, 'utf-8')) as {
        browserSession: { homeUrl: string; profileName: string };
    };
    return `kk bot login ${browserSession.homeUrl} --save ${browserSession.profileName} --plugin ${bot}-pub`;
}

export async function runEveningCheck(options: EveningCheckOptions): Promise<number> {
    const { now, profileRoot } = options;
    const expiring: string[] = [];
    if (!(await options.refresh('shipinhao'))) expiring.push('shipinhao');
    if (nextMorningRun(now) - sessionDate(profileRoot, 'wechatmp', 'lastLoginAt') > WECHATMP_LOGIN_MS) {
        expiring.push('wechatmp');
    }
    for (const bot of ['weibo', 'threads', 'linkedin']) {
        // A login after a failed refresh verified the session just as well.
        const verified = Math.max(
            sessionDate(profileRoot, bot, 'lastRefreshedAt'),
            sessionDate(profileRoot, bot, 'lastLoginAt'),
        );
        if (now.getTime() - verified > REFRESH_MS) expiring.push(bot);
    }
    if (expiring.length === 0) return 0;

    for (const bot of expiring) options.print(loginCommand(bot));
    try {
        await options.notify(`Log in before 04:30: ${expiring.join(', ')}`);
    } catch (error) {
        process.stderr.write(`session-evening-check: notification failed: ${(error as Error).message}\n`);
    }
    return 1;
}

async function run(command: string[]): Promise<boolean> {
    // stdout is this script's list of login commands; the child's own output belongs in the job log.
    // `env` is explicit so the command resolves on the current PATH.
    return (await Bun.spawn(command, { env: process.env, stdout: Bun.stderr, stderr: 'inherit' }).exited) === 0;
}

/** The options the 21:00 job runs with: the real clock, profiles, `kk` and macOS notification. */
export function liveOptions(): EveningCheckOptions {
    return {
        now: new Date(),
        profileRoot: join(homedir(), '.config', 'kk', 'browser-profiles'),
        refresh: (bot) => run(['kk', 'bot', 'refresh', bot, '--timeout', String(REFRESH_TIMEOUT_MS)]),
        notify: async (text) => {
            const script = `display notification ${JSON.stringify(text)} with title "kk logins"`;
            if (!(await run(['osascript', '-e', script]))) throw new Error('osascript failed');
        },
        print: (line) => void process.stdout.write(`${line}\n`),
    };
}

if (import.meta.main) process.exitCode = await runEveningCheck(liveOptions());
