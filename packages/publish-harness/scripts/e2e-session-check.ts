// E99 R1-R3 E2E: what a session check reports, and what it saves, when it lands on a real page.
// Real headless Chromium against a loopback site, throwaway profiles, no live account.
//
// How the check can fail, one case each:
//   signed-in      a live session is refused, or its rotated cookie never reaches the snapshot
//   login          a signed-out session is not named login-required
//   late-scan      an operator's scan during the check is reported as a kept-alive session
//   redirect       a live session that passes briefly through the login page is refused
//   blank          a page that proves nothing is called signed out (this would hold a publish)
//   save-fails     a failed snapshot save turns a live session into a refusal
//   no-profile     a channel with no login at all is reported as merely unconfirmed
//
// Usage: bun packages/publish-harness/scripts/e2e-session-check.ts [artifact.json]
// Exit 0 only when every case holds.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ChannelBrowserConfig, checkChannelSession } from '../src/browser';

const artifact = process.argv[2] ?? '.spur/run/e2e/E99-session-check.json';
const LATE_SCAN_MS = 14_000;
const html = (body: string, headers: Record<string, string> = {}) =>
    new Response(`<!doctype html><title>kk e2e</title>${body}`, {
        headers: { 'content-type': 'text/html', ...headers },
    });
const goHomeAfter = (ms: number) => `<p>scan to sign in</p><script>setTimeout(()=>{location='/home'},${ms})</script>`;

const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname === '/home')
            return html('<main id="console">console</main>', {
                'set-cookie': 'kk_session=rotated; Path=/; Max-Age=86400; HttpOnly',
            });
        if (pathname === '/login') return html('<p>scan to sign in</p>');
        if (pathname === '/login/late') return html(goHomeAfter(LATE_SCAN_MS));
        if (pathname === '/login/brief') return html(goHomeAfter(1_500));
        return html('');
    },
});

interface Case {
    name: string;
    path: string;
    timeoutMs: number;
    expect: { status: string; reason?: string; snapshot: 'none' | 'kept' | 'saved' };
    seedSnapshot?: boolean;
    failSave?: boolean;
    missingProfile?: boolean;
}

const OLD = JSON.stringify({ cookies: [], origins: [], marker: 'old' });
const cases: Case[] = [
    {
        name: 'signed-in',
        path: '/home',
        timeoutMs: 45_000,
        seedSnapshot: true,
        expect: { status: 'verified', snapshot: 'saved' },
    },
    {
        name: 'login',
        path: '/login',
        timeoutMs: 60_000,
        seedSnapshot: true,
        expect: { status: 'refused', reason: 'login-required', snapshot: 'kept' },
    },
    {
        name: 'late-scan',
        path: '/login/late',
        timeoutMs: 60_000,
        seedSnapshot: true,
        expect: { status: 'refused', reason: 'login-required', snapshot: 'kept' },
    },
    { name: 'redirect', path: '/login/brief', timeoutMs: 45_000, expect: { status: 'verified', snapshot: 'none' } },
    {
        name: 'blank',
        path: '/blank',
        timeoutMs: 12_000,
        seedSnapshot: true,
        expect: { status: 'refused', reason: 'unconfirmed', snapshot: 'kept' },
    },
    {
        name: 'save-fails',
        path: '/home',
        timeoutMs: 45_000,
        seedSnapshot: true,
        failSave: true,
        expect: { status: 'verified', snapshot: 'kept' },
    },
    {
        name: 'no-profile',
        path: '/home',
        timeoutMs: 45_000,
        missingProfile: true,
        expect: { status: 'refused', reason: 'login-required', snapshot: 'none' },
    },
];

async function run(item: Case) {
    const root = await mkdtemp(join(tmpdir(), 'kk-e2e-session-'));
    const profileDir = item.missingProfile ? join(root, 'absent') : root;
    const snapshot = join(profileDir, 'storage-state.json');
    if (item.seedSnapshot) await Bun.write(snapshot, OLD);
    const config: ChannelBrowserConfig = {
        channel: 'e2e',
        homeUrl: `http://127.0.0.1:${server.port}${item.path}`,
        isAuthenticated: async (page) => (await page.locator('#console').count()) > 0,
        ...(item.failSave
            ? {
                  sessionState: {
                      onAuthenticated: async () => {
                          throw new Error('disk full');
                      },
                  },
              }
            : {}),
    };
    const startedAt = Date.now();
    try {
        const result = (await checkChannelSession(config, {
            profileDir,
            headedFallback: false,
            timeoutMs: item.timeoutMs,
        })) as { status: string; reason?: string; detail: string };
        const file = Bun.file(snapshot);
        const text = (await file.exists()) ? await file.text() : undefined;
        const saved =
            text === undefined ? 'none' : text === OLD ? 'kept' : text.includes('rotated') ? 'saved' : 'corrupt';
        const actual = { status: result.status, reason: result.reason, snapshot: saved };
        const elapsedMs = Date.now() - startedAt;
        const pass =
            actual.status === item.expect.status &&
            actual.reason === item.expect.reason &&
            actual.snapshot === item.expect.snapshot &&
            elapsedMs <= item.timeoutMs;
        return {
            name: item.name,
            pass,
            elapsedMs,
            expected: item.expect,
            actual,
            detail: result.detail.replaceAll(root, '<profile>'),
        };
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}

const runs = await Promise.all(cases.map(run));
server.stop(true);
const result = { feature: 'E99', at: new Date().toISOString(), pass: runs.every((r) => r.pass), runs };
await Bun.write(artifact, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
process.exit(result.pass ? 0 : 1);
