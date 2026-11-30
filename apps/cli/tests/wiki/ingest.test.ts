import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MissingNormalizerError } from '@gobing-ai/kk-wiki';
import { detectSourceType, readStdin, runIngest } from '../../src/wiki/ingest';

/** Feature I1 R2/R3/R5 (task 0355): the ingest engine behind `kk wiki ingest`. */

const dirs: string[] = [];
function tempVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-ingest-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('detectSourceType', () => {
    it('maps extensions and http(s) schemes, and refuses everything else', () => {
        expect(detectSourceType('a.html')).toBe('html');
        expect(detectSourceType('a.HTM')).toBe('html');
        expect(detectSourceType('a.pdf')).toBe('pdf');
        expect(detectSourceType('https://example.com/a')).toBe('url');
        expect(detectSourceType('a.bin')).toBeUndefined();
        expect(detectSourceType('-')).toBeUndefined();
    });
});

describe('readStdin', () => {
    it('joins every chunk of the supplied stream', async () => {
        async function* chunks(): AsyncIterable<Uint8Array> {
            yield new TextEncoder().encode('# Part one\n');
            yield new TextEncoder().encode('body\n');
        }
        expect(await readStdin(chunks())).toBe('# Part one\nbody\n');
    });
});

describe('runIngest', () => {
    it('reads stdin when the source is -', async () => {
        const vault = tempVault();
        const outcome = await runIngest(
            { source: '-', type: 'rss' },
            { cwd: vault, env: {}, readStdin: async () => '# Piped\n' },
        );
        expect(outcome.ok).toBe(true);
        if (outcome.ok) {
            expect(outcome.payload.path).toContain(join(vault, 'raw', 'rss'));
            expect(readFileSync(outcome.payload.path, 'utf8')).toContain('source_uri: stdin');
        }
    });

    it('exits 2 when stdin is used without --type', async () => {
        const outcome = await runIngest({ source: '-' }, { cwd: tempVault(), env: {} });
        expect(outcome).toMatchObject({ ok: false, code: 2 });
    });

    it('routes html through the injected normaliser', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'a.html'), '<h1>Raw html</h1>');
        const outcome = await runIngest(
            { source: 'a.html' },
            { cwd: vault, env: {}, markitdown: async () => '# Converted html\n' },
        );
        expect(outcome.ok).toBe(true);
        if (outcome.ok) {
            expect(outcome.payload.type).toBe('html');
            expect(readFileSync(outcome.payload.path, 'utf8')).toContain('# Converted html');
        }
    });

    it('exits 1 naming the missing normaliser instead of writing an empty snapshot', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'a.pdf'), '%PDF');
        const outcome = await runIngest(
            { source: 'a.pdf' },
            {
                cwd: vault,
                env: {},
                markitdown: async () => {
                    throw new MissingNormalizerError('markitdown');
                },
            },
        );
        expect(outcome).toMatchObject({ ok: false, code: 1 });
        if (!outcome.ok) expect(outcome.payload.error).toContain('missing normaliser');
    });

    it('exits 1 for a read failure on a declared source', async () => {
        const outcome = await runIngest({ source: 'missing.md', type: 'rss' }, { cwd: tempVault(), env: {} });
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.payload.error).toContain('ingest failed');
    });

    it('exits 2 naming the unsupported --type', async () => {
        const outcome = await runIngest({ source: 'a.html', type: 'doc' }, { cwd: tempVault(), env: {} });
        expect(outcome).toMatchObject({ ok: false, code: 2 });
        if (!outcome.ok) expect(outcome.payload.error).toContain("unsupported --type 'doc'");
    });

    it('exits 1 with the config error message for a malformed kk.config.json', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'kk.config.json'), '{"wiki": {"bogus": true}}');
        const outcome = await runIngest({ source: 'a.html', type: 'html' }, { cwd: vault, env: {} });
        expect(outcome).toMatchObject({ ok: false, code: 1 });
        if (!outcome.ok) expect(outcome.payload.error).toContain('unsupported key wiki.bogus');
    });

    it('passes an http(s) URL through unchanged to the normaliser instead of joining it onto cwd', async () => {
        const vault = tempVault();
        const url = 'https://example.com/some-article';
        const seen: unknown[] = [];
        const outcome = await runIngest(
            { source: url },
            {
                cwd: vault,
                env: {},
                markitdown: async (input) => {
                    seen.push(input);
                    return '# Converted page\n';
                },
            },
        );
        expect(outcome.ok).toBe(true);
        expect(seen).toEqual([{ kind: 'url', target: url, body: undefined }]);
        if (outcome.ok) {
            expect(outcome.payload.type).toBe('url');
            const snapshot = readFileSync(outcome.payload.path, 'utf8');
            expect(snapshot).toContain('source_uri: "https://example.com/some-article"');
            expect(snapshot).toContain('# Converted page');
        }
    });

    it('keeps the URL untouched when --type url is given explicitly', async () => {
        const url = 'https://example.com/typed';
        const seen: unknown[] = [];
        const outcome = await runIngest(
            { source: url, type: 'url' },
            {
                cwd: tempVault(),
                env: {},
                markitdown: async (input) => {
                    seen.push(input);
                    return '# Typed\n';
                },
            },
        );
        expect(outcome.ok).toBe(true);
        expect(seen).toEqual([{ kind: 'url', target: url, body: undefined }]);
        if (outcome.ok) {
            expect(outcome.payload.type).toBe('url');
            expect(readFileSync(outcome.payload.path, 'utf8')).toContain('source_uri: "https://example.com/typed"');
        }
    });

    it('treats an http(s) source as url even when --type html names a local-body kind', async () => {
        const url = 'https://example.com/page.html';
        const seen: unknown[] = [];
        const outcome = await runIngest(
            { source: url, type: 'html' },
            {
                cwd: tempVault(),
                env: {},
                markitdown: async (input) => {
                    seen.push(input);
                    return '# Page\n';
                },
            },
        );
        expect(outcome.ok).toBe(true);
        // No local body is read for a URL — the normaliser receives the URL itself.
        expect(seen).toEqual([{ kind: 'url', target: url, body: undefined }]);
        if (outcome.ok) expect(outcome.payload.type).toBe('url');
    });
});
