import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPublishMatrix, planPublishMatrix, sendPublishMatrix } from '../src/publish-matrix';
import { captureOutput } from './capture';

/**
 * E99 R4–R6 (task 0569): a channel the window check found signed out is held, not sent.
 *
 * Real plan → check → send → automatic retry over real plugin processes. Each fixture plugin logs
 * every start, so "no browser was opened" is asserted as "no process was started". Failure modes
 * covered: the first pass sends anyway, the automatic retry sends anyway, a login does not release
 * the row, a sibling channel is held too, an unconfirmed or missing check holds a healthy row, and
 * a rerun turns an already delivered row into a conflict.
 */

const WINDOW = 'after-generate';
const HELD = 'hold-login-pub';
const PLAIN = 'hold-plain-pub';

let root: string;
let workDir: string;
let savedPluginPath: string | undefined;

/** `session.<plugin>` holds the verdict its next check prints: `ok`, `login-required`, `unconfirmed`. */
function setSession(plugin: string, verdict: string): void {
    writeFileSync(join(root, `session.${plugin}`), verdict);
}

function writePlugin(name: string): void {
    const dir = join(root, 'plugins', 'publishings', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        join(dir, 'plugin.json'),
        JSON.stringify({
            name,
            version: '0.0.0',
            description: 'session hold fixture',
            kind: 'publish',
            entry: './entry.ts',
            check: './check.ts',
            browserSession: { profileName: `${name}-bot`, homeUrl: 'https://login.example.test/' },
        }),
    );
    writeFileSync(
        join(dir, 'check.ts'),
        `import { readFileSync } from 'node:fs';
const verdict = readFileSync(${JSON.stringify(join(root, `session.${name}`))}, 'utf-8');
if (verdict === 'ok') { console.log(JSON.stringify({ status: 'verified' })); process.exit(0); }
console.log(JSON.stringify({ status: 'refused', detail: 'fixture refusal', reason: verdict }));
process.exit(1);
`,
    );
    writeFileSync(
        join(dir, 'entry.ts'),
        `import { appendFileSync, writeFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(join(root, 'starts.log'))}, ${JSON.stringify(`${name}\n`)});
writeFileSync(Bun.argv[Bun.argv.indexOf('--out') + 1], JSON.stringify({ ok: true, target: ${JSON.stringify(name)}, url: ${JSON.stringify(`https://example.test/${name}`)} }));
`,
    );
    setSession(name, 'ok');
}

function starts(): string[] {
    const log = join(root, 'starts.log');
    return existsSync(log) ? readFileSync(log, 'utf-8').trim().split('\n') : [];
}

function receipt(plugin: string): Record<string, unknown> {
    return JSON.parse(readFileSync(join(workDir, `4-publish/receipts/${plugin}.post.json`), 'utf-8'));
}

async function quiet(step: () => Promise<number>): Promise<void> {
    const out = captureOutput();
    try {
        expect(await step()).toBe(0);
    } finally {
        out.restore();
    }
}

const check = () => quiet(() => checkPublishMatrix([workDir, '--window', WINDOW]));
const send = (...flags: string[]) => quiet(() => sendPublishMatrix([workDir, '--window', WINDOW, ...flags]));

/** The `check → send → send-retry` nodes of `kk-publish.yaml`; `kk news publish --retry` runs them too. */
async function publishWindow(): Promise<void> {
    await check();
    await send();
    await send('--retry');
}

beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-session-hold-')));
    workDir = join(root, 'work');
    mkdirSync(join(workDir, 'variants'), { recursive: true });
    mkdirSync(join(root, '.kk', 'publish-presets'), { recursive: true });
    writePlugin(HELD);
    writePlugin(PLAIN);
    savedPluginPath = process.env.KK_PLUGIN_PATH;
    process.env.KK_PLUGIN_PATH = join(root, 'plugins');

    const article = `${JSON.stringify({ title: 't', format: 'markdown', body: '正文' })}\n`;
    writeFileSync(join(workDir, 'variants/article.json'), article);
    writeFileSync(
        join(workDir, 'bundle.json'),
        JSON.stringify({
            schemaVersion: 1,
            runId: 'gen-run-1',
            runDate: '2026-12-22',
            episode: { title: '每日AI乱炖' },
            variants: {
                article: {
                    path: 'variants/article.json',
                    sha256: createHash('sha256').update(article).digest('hex'),
                },
            },
        }),
    );
    writeFileSync(
        join(root, '.kk/publish-presets/daily-ai-voice.json'),
        JSON.stringify({
            schemaVersion: 1,
            name: 'daily-ai-voice',
            targets: [HELD, PLAIN].map((plugin) => ({
                plugin,
                operation: 'post',
                variant: 'article',
                tier: 2,
                mode: 'draft',
            })),
        }),
    );
    await quiet(() =>
        planPublishMatrix(
            [workDir, '--bundle', join(workDir, 'bundle.json'), '--preset', 'daily-ai-voice', '--window', WINDOW],
            { projectRoot: root },
        ),
    );
});

afterEach(() => {
    if (savedPluginPath === undefined) delete process.env.KK_PLUGIN_PATH;
    else process.env.KK_PLUGIN_PATH = savedPluginPath;
    rmSync(root, { recursive: true, force: true });
});

describe('publish session hold (E99 R4–R6)', () => {
    it('holds a login-required row without starting its plugin, then sends it after a login and a retry', async () => {
        setSession(HELD, 'login-required');
        await publishWindow();

        expect(starts()).toEqual([PLAIN]);
        expect(receipt(HELD)).toMatchObject({ status: 'failed', effect: 'none' });
        expect(receipt(HELD).error).toContain(`kk bot login https://login.example.test/ --save ${HELD}-bot`);
        expect(receipt(HELD).error).toContain(`--window ${WINDOW} --retry`);
        expect(receipt(PLAIN)).toMatchObject({ status: 'succeeded' });

        setSession(HELD, 'ok');
        await publishWindow();
        expect(starts()).toEqual([PLAIN, HELD]);
        expect(receipt(HELD)).toMatchObject({ status: 'succeeded' });
    });

    it('still sends a row whose check was unconfirmed', async () => {
        setSession(HELD, 'unconfirmed');
        await publishWindow();
        expect(starts().sort()).toEqual([HELD, PLAIN].sort());
    });

    it('never holds on a missing or unreadable check file', async () => {
        await send();
        expect(starts().sort()).toEqual([HELD, PLAIN].sort());

        rmSync(join(workDir, '4-publish/receipts'), { recursive: true });
        rmSync(join(workDir, '4-publish/dispatch-ledger.json'), { force: true });
        rmSync(join(root, 'starts.log'));
        writeFileSync(join(workDir, `4-publish/check.${WINDOW}.json`), '{not json');
        await send();
        expect(receipt(HELD).error ?? '').not.toContain('kk bot login');
        expect(receipt(HELD)).toMatchObject({ status: 'succeeded' });
    });

    it('leaves an already delivered row alone when the session dies before a rerun', async () => {
        await publishWindow();
        const delivered = receipt(HELD);
        setSession(HELD, 'login-required');
        await publishWindow();
        expect(receipt(HELD)).toEqual(delivered);
        expect(starts()).toHaveLength(2);
    });
});
