import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    defaultSiteContextRoots,
    hostMatches,
    isSiteContextHost,
    loadSiteContext,
    MAX_NOTE_BYTES,
    normalizeSiteHost,
    resolveSiteContextTarget,
    SITE_CONTEXT_SCHEMA_VERSION,
    validateSiteContext,
} from '../src/bot-site-context';

/**
 * Per-domain learned site context (0469, A26). Everything here is deterministic filesystem work, so
 * the tests build real directory trees under a temp root: containment, precedence and the note cap
 * are exactly the behaviours a fake would stop proving.
 */

let root = '';
let userRoot = '';
let projectRoot = '';

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'kk-site-context-'));
    userRoot = join(root, 'user', 'site-context');
    projectRoot = join(root, 'project', '.kk', 'site-context');
    mkdirSync(userRoot, { recursive: true });
});
afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

/** Write `<base>/<domain>/site.json` (+ optional notes) and return the domain directory. */
function seed(
    base: string,
    domain: string,
    manifest: Record<string, unknown>,
    notes: Record<string, string> = {},
): string {
    const dir = join(base, domain);
    mkdirSync(join(dir, 'notes'), { recursive: true });
    writeFileSync(
        join(dir, 'site.json'),
        JSON.stringify({ schemaVersion: SITE_CONTEXT_SCHEMA_VERSION, domain, ...manifest }),
    );
    for (const [name, text] of Object.entries(notes)) {
        writeFileSync(join(dir, 'notes', name), text);
    }
    return dir;
}

const roots = () => ({ user: userRoot, project: projectRoot });

describe('manifest validation (0469 R1.1)', () => {
    test('accepts a full manifest and rebuilds it without unknown keys', () => {
        const manifest = validateSiteContext({
            schemaVersion: 1,
            domain: 'creator.example.com',
            match: 'subdomains',
            notes: ['notes/login.md', 'notes/compose.md'],
            recipes: { compose: '[data-testid="compose"]' },
            extra: 'dropped',
        });
        expect(manifest).toEqual({
            schemaVersion: 1,
            domain: 'creator.example.com',
            match: 'subdomains',
            notes: ['notes/login.md', 'notes/compose.md'],
            recipes: { compose: '[data-testid="compose"]' },
        });
    });

    test('every malformed field is a persistence failure naming the field', () => {
        const cases: Array<[Record<string, unknown>, string]> = [
            [{ schemaVersion: 2, domain: 'a.example.com' }, 'unsupported schemaVersion'],
            [{ schemaVersion: 1, domain: 'not a host' }, 'domain must be a bare hostname'],
            [{ schemaVersion: 1, domain: 'a.example.com', match: 'fuzzy' }, 'match must be "exact" or "subdomains"'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: 'notes/a.md' }, 'notes must be an array'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: ['notes/a.md', 'notes/a.md'] }, 'duplicate'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: ['../secrets.md'] }, 'notes/<name>.md'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: ['notes/deep/a.md'] }, 'notes/<name>.md'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: ['notes/a.txt'] }, 'notes/<name>.md'],
            [{ schemaVersion: 1, domain: 'a.example.com', notes: ['a.md'] }, 'notes/<name>.md'],
            [{ schemaVersion: 1, domain: 'a.example.com', recipes: { a: 1 } }, 'recipes.a must be a string'],
        ];
        for (const [raw, message] of cases) {
            expect(() => validateSiteContext(raw)).toThrow(message);
        }
        expect(() => validateSiteContext('nope')).toThrow('expected a JSON object');
    });

    test('hosts normalize and match exactly or by subdomain only', () => {
        expect(normalizeSiteHost(' Creator.Example.COM. ')).toBe('creator.example.com');
        expect(isSiteContextHost('localhost')).toBe(true);
        expect(isSiteContextHost('creator.example.com')).toBe(true);
        for (const bad of ['https://x.com', 'x', 'x.com/path', 'x.com:443', '']) {
            expect(isSiteContextHost(bad)).toBe(false);
        }
        expect(() => normalizeSiteHost('not a host')).toThrow('bare hostname');

        expect(hostMatches('creator.example.com', 'creator.example.com', 'exact')).toBe(true);
        expect(hostMatches('m.creator.example.com', 'creator.example.com', 'exact')).toBe(false);
        expect(hostMatches('m.creator.example.com', 'creator.example.com', 'subdomains')).toBe(true);
        expect(hostMatches('evilcreator.example.com', 'creator.example.com', 'subdomains')).toBe(false);
    });
});

describe('loadSiteContext (0469 R1.1/R2.1)', () => {
    test('an absent root is an empty success, never an error', async () => {
        expect(await loadSiteContext('creator.example.com', { roots: roots() })).toBeNull();
        expect(
            await loadSiteContext('creator.example.com', {
                roots: { user: join(root, 'nope'), project: join(root, 'nada') },
            }),
        ).toBeNull();
    });

    test('loads the manifest and its notes for an exact host', async () => {
        seed(userRoot, 'creator.example.com', { notes: ['notes/login.md'] }, { 'login.md': '# Sign in\nclick 保存' });

        const loaded = await loadSiteContext('creator.example.com', { roots: roots() });

        expect(loaded?.source).toBe('user');
        expect(loaded?.manifest.domain).toBe('creator.example.com');
        expect(loaded?.notes.map((note) => [note.path, note.text])).toEqual([
            ['notes/login.md', '# Sign in\nclick 保存'],
        ]);
        // Byte count is UTF-8 bytes, not character count.
        expect(loaded?.notes[0]?.bytes).toBe(Buffer.byteLength('# Sign in\nclick 保存', 'utf8'));
    });

    test('the project overlay wins over the user root, and is chosen by host match', async () => {
        seed(userRoot, 'creator.example.com', { notes: ['notes/user.md'] }, { 'user.md': 'user sheet' });
        seed(projectRoot, 'creator.example.com', { notes: ['notes/project.md'] }, { 'project.md': 'project sheet' });

        const loaded = await loadSiteContext('creator.example.com', { roots: roots() });
        expect(loaded?.source).toBe('project');
        expect(loaded?.notes[0]?.text).toBe('project sheet');
    });

    test('within one root an exact domain beats a subdomain sheet, then the longer domain wins', async () => {
        seed(userRoot, 'example.com', { match: 'subdomains', notes: [] });
        seed(userRoot, 'creator.example.com', { notes: [] });
        expect((await loadSiteContext('creator.example.com', { roots: roots() }))?.manifest.domain).toBe(
            'creator.example.com',
        );

        const other = mkdtempSync(join(tmpdir(), 'kk-site-context-'));
        try {
            const user = join(other, 'user');
            seed(user, 'example.com', { match: 'subdomains' });
            seed(user, 'sub.example.com', { match: 'subdomains' });
            // `m.sub.example.com` matches both; the longer (more specific) domain wins.
            expect(
                (await loadSiteContext('m.sub.example.com', { roots: { user, project: join(other, 'p') } }))?.manifest
                    .domain,
            ).toBe('sub.example.com');
        } finally {
            rmSync(other, { recursive: true, force: true });
        }
    });

    test('a subdomain sheet covers deeper hosts but not a look-alike domain', async () => {
        seed(userRoot, 'example.com', { match: 'subdomains' });
        expect((await loadSiteContext('creator.example.com', { roots: roots() }))?.manifest.domain).toBe('example.com');
        expect(await loadSiteContext('creator.example.com.evil.test', { roots: roots() })).toBeNull();
    });

    test('an invalid manifest, a domain/directory mismatch or a symlinked root fails closed', async () => {
        const dir = join(userRoot, 'broken.example.com');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'site.json'), '{ not json');
        await expect(loadSiteContext('broken.example.com', { roots: roots() })).rejects.toThrow('not valid JSON');

        rmSync(dir, { recursive: true, force: true });
        seed(userRoot, 'claimed.example.com', { domain: 'other.example.com' });
        await expect(loadSiteContext('claimed.example.com', { roots: roots() })).rejects.toThrow(
            'does not match its directory',
        );

        const linked = join(root, 'linked-root');
        symlinkSync(userRoot, linked);
        await expect(
            loadSiteContext('claimed.example.com', { roots: { user: linked, project: join(root, 'p') } }),
        ).rejects.toThrow('must be a real directory');
    });

    test('note containment refuses traversal, symlinks, oversized and missing notes', async () => {
        const cases: Array<[Record<string, unknown>, Record<string, string> | undefined, string]> = [
            // A traversal is refused when the path is validated, i.e. before any read happens.
            [{ notes: ['notes/../secret.md'] }, {}, 'notes/<name>.md'],
            [{ notes: ['notes/missing.md'] }, {}, 'regular file'],
            [{ notes: ['notes/big.md'] }, { 'big.md': 'x'.repeat(MAX_NOTE_BYTES + 1) }, 'exceeds'],
        ];
        for (const [index, [manifest, notes, message]] of cases.entries()) {
            // One root per case: an invalid sibling directory fails the whole scan, by design.
            const scoped = join(root, `case-root-${index}`);
            const domain = `case${index}.example.com`;
            seed(scoped, domain, manifest, notes ?? {});
            await expect(
                loadSiteContext(domain, { roots: { user: scoped, project: join(scoped, 'none') } }),
            ).rejects.toThrow(message);
        }

        // A symlinked note is refused even when it points at a file inside the domain directory.
        seed(userRoot, 'link.example.com', { notes: ['notes/real.md'] }, { 'real.md': 'ok' });
        const dir = join(userRoot, 'link.example.com');
        writeFileSync(join(dir, 'notes', 'target.md'), 'secret');
        rmSync(join(dir, 'notes', 'real.md'));
        symlinkSync(join(dir, 'notes', 'target.md'), join(dir, 'notes', 'real.md'));
        await expect(loadSiteContext('link.example.com', { roots: roots() })).rejects.toThrow('not a symlink');
    });

    test('symlinked manifests cannot read outside the context root', async () => {
        const dir = seed(userRoot, 'example.com', {});
        const outside = join(root, 'outside.json');
        writeFileSync(outside, JSON.stringify({ schemaVersion: 1, domain: 'example.com' }));
        rmSync(join(dir, 'site.json'));
        symlinkSync(outside, join(dir, 'site.json'));
        await expect(loadSiteContext('example.com', { roots: roots() })).rejects.toThrow('not a symlink');
    });

    test('symlinked notes directories are refused even inside the domain', async () => {
        const dir = seed(userRoot, 'example.com', { notes: ['notes/a.md'] });
        const target = join(dir, 'actual-notes');
        mkdirSync(target);
        writeFileSync(join(target, 'a.md'), 'must not follow');
        rmSync(join(dir, 'notes'), { recursive: true });
        symlinkSync(target, join(dir, 'notes'));
        await expect(loadSiteContext('example.com', { roots: roots() })).rejects.toThrow('not a symlink');
    });

    test('default roots are the ADR-042 pair and never `.works`', () => {
        const defaults = defaultSiteContextRoots({ home: '/home/op', cwd: '/work/repo' });
        expect(defaults).toEqual({
            user: '/home/op/.config/kk/site-context',
            project: '/work/repo/.kk/site-context',
        });
        expect(JSON.stringify(defaults)).not.toContain('.works');
    });
});

describe('resolveSiteContextTarget (0469 R3.1)', () => {
    test('a URL contributes only its host, a bare hostname is used as given', async () => {
        expect(await resolveSiteContextTarget('https://creator.example.com/path?token=SEKRET')).toEqual({
            host: 'creator.example.com',
            url: 'https://creator.example.com/path',
        });
        expect(await resolveSiteContextTarget('creator.example.com')).toEqual({ host: 'creator.example.com' });
        expect(await resolveSiteContextTarget('localhost')).toEqual({ host: 'localhost' });
        await expect(resolveSiteContextTarget('ftp://x.example.com')).rejects.toThrow('must be http(s)');
        await expect(resolveSiteContextTarget('  ')).rejects.toThrow('expected a bot name');
    });

    test('a bot name resolves through its saved defaultUrl, and a missing bot says how to make one', async () => {
        const profileRoot = join(root, 'profiles');
        mkdirSync(join(profileRoot, 'alice'), { recursive: true });
        writeFileSync(
            join(profileRoot, 'alice', 'bot.json'),
            JSON.stringify({
                schemaVersion: 1,
                defaultUrl: 'https://creator.example.com/home',
                authenticationEvidence: 'operator-confirmed',
            }),
        );

        expect(await resolveSiteContextTarget('alice', { root: profileRoot })).toEqual({
            host: 'creator.example.com',
            bot: 'alice',
            url: 'https://creator.example.com/home',
        });

        await expect(resolveSiteContextTarget('ghost', { root: profileRoot })).rejects.toThrow(
            'kk bot login <url> --save ghost',
        );

        mkdirSync(join(profileRoot, 'legacy'), { recursive: true });
        await expect(resolveSiteContextTarget('legacy', { root: profileRoot })).rejects.toThrow(
            'has no saved default page',
        );
    });
});
