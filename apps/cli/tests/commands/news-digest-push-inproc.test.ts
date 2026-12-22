/**
 * `kk news digest --push` and `kk news new` refusals driven IN PROCESS (the e2e suites spawn the CLI,
 * which the per-file coverage instrument cannot see). `news-digest-push.test.ts` owns `pushDigest`
 * itself; this file owns the command wrapper around it.
 *
 * Failure list:
 * 1. a dry-run push sends nothing, writes no receipt, and still reports the host it would send to;
 * 2. an unknown `--trigger` is refused (exit 2) before anything is read or sent;
 * 3. a push with notify disabled (the shipped default) is refused with exit 2 and says so on stderr;
 * 4. a push for a day with no directory exits 1 and names the looked-up path;
 * 5. an unreadable config is refused (exit 2) by both `digest` and `new`, never defaulted;
 * 6. `kk news new --run-date` refuses a date that is not a real calendar day.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureOutput } from '../capture';

const DAY = '20261125';
const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-digest-inproc-')));
const works = join(root, 'works');
const dayDir = join(works, 'kk-news-generate', DAY);
mkdirSync(join(dayDir, '4-safety-variants'), { recursive: true });
writeFileSync(
    join(dayDir, 'schedule-receipt.json'),
    JSON.stringify({ schemaVersion: 1, runId: 'run-1', status: 'done' }),
);

const hook = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('ok') });
afterAll(() => hook.stop(true));

function config(name: string, notify: string): string {
    const file = join(root, `${name}.yaml`);
    writeFileSync(file, [`works_dir: ${works}`, 'store:', `  db_path: ${join(root, 'kk.db')}`, notify, ''].join('\n'));
    return file;
}
const ENABLED = config('enabled', 'notify:\n  digest:\n    enabled: true\n    min_status: unknown');
const DISABLED = config('disabled', '');

async function kk(configFile: string, args: string[]): Promise<{ code: number; out: string; err: string }> {
    const captured = captureOutput();
    // Applied and restored per call: a file-level assignment leaks into every suite sharing this process.
    const saved = { config: process.env.KK_CONFIG, url: process.env.KK_DIGEST_WEBHOOK_URL };
    process.env.KK_CONFIG = configFile;
    process.env.KK_DIGEST_WEBHOOK_URL = `http://127.0.0.1:${hook.port}/hook`;
    const { main } = await import('../../src/main');
    try {
        const code = await main(['node', 'kk', ...args]);
        return { code, out: captured.read(), err: captured.readErr() };
    } finally {
        captured.restore();
        for (const [key, value] of [
            ['KK_CONFIG', saved.config],
            ['KK_DIGEST_WEBHOOK_URL', saved.url],
        ] as const) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

describe('kk news digest --push (in process)', () => {
    it('a dry run prints the body and the host, and writes no receipt', async () => {
        const result = await kk(ENABLED, ['news', 'digest', '--run-date', DAY, '--push', '--dry-run']);
        expect(result.code).toBe(0);
        expect(result.out).toContain(`# Daily AI Voice — ${DAY}`);
        expect(result.out).toContain(`dry run — host=127.0.0.1:${hook.port} (nothing sent)`);
        expect(existsSync(join(dayDir, 'notify-receipt.generate.json'))).toBe(false);
    });

    it('refuses an unknown trigger before sending', async () => {
        const result = await kk(ENABLED, ['news', 'digest', '--run-date', DAY, '--push', '--trigger', 'noon']);
        expect(result.code).toBe(2);
        expect(result.err).toContain('--trigger must be one of');
    });

    it('refuses a push while notify is disabled, saying so on stderr', async () => {
        const result = await kk(DISABLED, ['news', 'digest', '--run-date', DAY, '--push']);
        expect(result.code).toBe(2);
        expect(result.err).toContain('kk.news.digest.push:');
        expect(result.err).toContain('digest push refused');
    });

    it('exits 1 for a day with no directory and names the looked-up path', async () => {
        const result = await kk(ENABLED, ['news', 'digest', '--run-date', '20261101', '--push']);
        expect(result.code).toBe(1);
        expect(result.err).toContain(join(works, 'kk-news-generate', '20261101'));
    });
});

describe('config and date refusals (in process)', () => {
    const broken = join(root, 'broken.yaml');
    writeFileSync(broken, 'works_dir: [unterminated\n');

    it('refuses an unreadable config for digest and new', async () => {
        const digest = await kk(broken, ['news', 'digest', '--run-date', DAY]);
        expect(digest.code).toBe(2);
        expect(digest.err).toContain('cannot read config');
        const created = await kk(broken, ['news', 'new', '--topic', 'x']);
        expect(created.code).toBe(2);
        expect(created.err).toContain('cannot read config');
    });

    it('refuses a run date that is not a real calendar day', async () => {
        const result = await kk(ENABLED, ['news', 'new', '--topic', 'x', '--run-date', '20261340']);
        expect(result.code).toBe(2);
        expect(result.err).toContain('--run-date must be a real calendar date');
    });
});
