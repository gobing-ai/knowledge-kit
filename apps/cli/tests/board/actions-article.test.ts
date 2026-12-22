/**
 * G88/0564 — the article-family action kinds and `news-publish-check` (feature R6, R7, R9, R13).
 *
 * Failure list written before the code (each is a refusal, not a fallback):
 * 1. a slug outside `^[a-z0-9]+(?:-[a-z0-9]+)*$` (traversal, spaces, upper case, too long) is refused;
 * 2. a `workDir` that is relative, not named for its slug, or not under `kk-article-generate` is refused;
 * 3. a `dayDir` for `news-publish-check` that does not end with its day is refused;
 * 4. a brief that is absolute, climbs with `..`, is not `.md`, or carries shell text is refused;
 * 5. an edit artifact outside `draft|draft-ja|draft-zh` and a non-hex base sha are refused;
 * 6. a key the kind does not allowlist is refused (no `workDir` smuggled into publish);
 * 7. a live publish is live unless `dummy=true`; retry is always live; the rest never are;
 * 8. live article kinds lock on `ops-console:article-<slug>` and confirm against the slug.
 */

import { describe, expect, it } from 'bun:test';
import type { DailyActionLine } from '@gobing-ai/kk-board/contracts';
import { createActionPlane, scopeOf } from '../../src/board/action-plane';
import { ActionParamError, articleDraftRelative, recipeOf, resolveArgv } from '../../src/board/actions';

const WORK = '/works/kk-article-generate/a2ui-intro';

function refusal(kind: Parameters<typeof resolveArgv>[0], params: Record<string, string>): string {
    try {
        resolveArgv(kind, params);
    } catch (error) {
        expect(error).toBeInstanceOf(ActionParamError);
        return (error as ActionParamError).param;
    }
    throw new Error(`expected ${kind} to be refused`);
}

describe('article kinds — the frozen argv table', () => {
    it('news-publish-check probes one window of one day', () => {
        const resolved = resolveArgv('news-publish-check', {
            day: '20261221',
            dayDir: '/works/kk-news-generate/20261221',
            window: 'after-generate',
        });
        expect(resolved).toEqual({
            argv: [
                'kk',
                'news',
                'publish-check',
                '--work-dir',
                '/works/kk-news-generate/20261221',
                '--window',
                'after-generate',
            ],
            live: false,
        });
    });

    it('article-new seeds a run from a project-relative brief', () => {
        expect(resolveArgv('article-new', { slug: 'a2ui-intro', from: 'docs/briefs/a2ui.md' })).toEqual({
            argv: ['kk', 'article', 'new', '--slug', 'a2ui-intro', '--from', 'docs/briefs/a2ui.md'],
            live: false,
        });
    });

    it('article-generate resumes a run headless with a dry-run preview', () => {
        expect(resolveArgv('article-generate', { slug: 'a2ui-intro' })).toEqual({
            argv: ['kk', 'article', 'generate', '--slug', 'a2ui-intro', '--auto'],
            dryRunArgv: ['kk', 'article', 'generate', '--slug', 'a2ui-intro', '--auto', '--dry-run'],
            live: false,
        });
    });

    it('article-publish is live unless dummy', () => {
        const live = resolveArgv('article-publish', { slug: 'a2ui-intro', window: 'after-generate' });
        expect(live.argv).toEqual(['kk', 'article', 'publish', '--slug', 'a2ui-intro', '--window', 'after-generate']);
        expect(live.dryRunArgv).toEqual([...live.argv, '--dry-run']);
        expect(live.live).toBe(true);
        const dummy = resolveArgv('article-publish', { slug: 'a2ui-intro', window: 'after-generate', dummy: 'true' });
        expect(dummy.argv.at(-1)).toBe('--dummy');
        expect(dummy.live).toBe(false);
    });

    it('article-publish-retry retries the failed rows, optionally narrowed to channels', () => {
        const resolved = resolveArgv('article-publish-retry', {
            slug: 'a2ui-intro',
            window: 'after-generate',
            channels: 'medium-pub,qiita-pub',
        });
        expect(resolved.argv).toEqual([
            'kk',
            'article',
            'publish',
            '--slug',
            'a2ui-intro',
            '--window',
            'after-generate',
            '--retry',
            '--channels',
            'medium-pub,qiita-pub',
        ]);
        expect(resolved.live).toBe(true);
    });

    it('article-publish-check probes the slug work dir', () => {
        expect(
            resolveArgv('article-publish-check', { slug: 'a2ui-intro', workDir: WORK, window: 'after-generate' }).argv,
        ).toEqual(['kk', 'article', 'publish-check', '--work-dir', WORK, '--window', 'after-generate']);
    });

    it('article-edit binds the body to stdin against a base sha; article-revert restores the backup', () => {
        const sha = 'a'.repeat(64);
        const edit = resolveArgv('article-edit', { slug: 'a2ui-intro', artifact: 'draft-ja', baseSha: sha });
        expect(edit).toEqual({
            argv: [
                'kk',
                'article',
                'edit',
                '--slug',
                'a2ui-intro',
                '--artifact',
                'draft-ja',
                '--from-file',
                '-',
                '--base-sha',
                sha,
            ],
            live: false,
            bodyBound: true,
            stdinBody: true,
        });
        expect(resolveArgv('article-revert', { slug: 'a2ui-intro', artifact: 'draft' })).toEqual({
            argv: ['kk', 'article', 'edit', '--slug', 'a2ui-intro', '--artifact', 'draft', '--revert'],
            live: false,
            bodyBound: true,
        });
    });

    it('maps each draft to its run-relative file', () => {
        expect(articleDraftRelative('draft')).toBe('3-draft-draft-article.md');
        expect(articleDraftRelative('draft-ja')).toBe('3-draft-draft-article.ja.md');
        expect(articleDraftRelative('draft-zh')).toBe('3-draft-draft-article.zh.md');
    });
});

describe('article kinds — refusals', () => {
    it('refuses a slug that is not a lowercase slug', () => {
        expect(refusal('article-generate', { slug: '../etc' })).toBe('slug');
        expect(refusal('article-generate', { slug: 'A2UI' })).toBe('slug');
        expect(refusal('article-generate', { slug: 'a b' })).toBe('slug');
        expect(refusal('article-generate', { slug: '-lead' })).toBe('slug');
        expect(refusal('article-generate', { slug: 'a'.repeat(97) })).toBe('slug');
    });

    it('refuses a work dir that escapes its slug', () => {
        const base = { slug: 'a2ui-intro', window: 'after-generate' };
        expect(refusal('article-publish-check', { ...base, workDir: 'kk-article-generate/a2ui-intro' })).toBe(
            'workDir',
        );
        expect(refusal('article-publish-check', { ...base, workDir: '/works/kk-article-generate/other' })).toBe(
            'workDir',
        );
        expect(refusal('article-publish-check', { ...base, workDir: '/works/kk-news-generate/a2ui-intro' })).toBe(
            'workDir',
        );
    });

    it('refuses a news dayDir that does not end with its day', () => {
        expect(
            refusal('news-publish-check', { day: '20261221', dayDir: '/works/20261220', window: 'after-generate' }),
        ).toBe('dayDir');
    });

    it('refuses a brief outside the project or not Markdown', () => {
        expect(refusal('article-new', { slug: 'x', from: '/etc/passwd.md' })).toBe('from');
        expect(refusal('article-new', { slug: 'x', from: '../outside/brief.md' })).toBe('from');
        expect(refusal('article-new', { slug: 'x', from: 'docs/../../brief.md' })).toBe('from');
        expect(refusal('article-new', { slug: 'x', from: 'docs/brief.txt' })).toBe('from');
        expect(refusal('article-new', { slug: 'x', from: 'docs/$(id).md' })).toBe('from');
    });

    it('refuses an unknown draft and a non-hex sha', () => {
        expect(refusal('article-edit', { slug: 'x', artifact: 'script', baseSha: 'a'.repeat(64) })).toBe('artifact');
        expect(refusal('article-edit', { slug: 'x', artifact: 'draft', baseSha: 'xyz' })).toBe('baseSha');
    });

    it('refuses a key the kind does not allowlist', () => {
        expect(refusal('article-publish', { slug: 'x', window: 'after-generate', workDir: WORK })).toBe('workDir');
        expect(refusal('article-generate', { slug: 'x', day: '20261221' })).toBe('day');
    });

    it('recipeOf returns null for an unresolvable article recipe', () => {
        expect(recipeOf('article-generate', 'resume', { slug: 'Bad Slug' })).toBeNull();
    });
});

describe('article kinds — lock scope and confirmation subject', () => {
    it('locks an article kind on its slug and confirms against the slug', () => {
        expect(scopeOf('article-publish', { slug: 'a2ui-intro', window: 'after-generate' })).toEqual({
            day: null,
            slug: 'a2ui-intro',
            lock: 'ops-console:article-a2ui-intro',
            subject: 'a2ui-intro',
        });
    });

    it('keeps the day scope for news kinds', () => {
        expect(scopeOf('news-publish-check', { day: '20261221' })).toEqual({
            day: '20261221',
            lock: 'ops-console:20261221',
            subject: '20261221',
        });
    });
});

describe('article kinds — through the plane', () => {
    const ORIGIN = 'http://127.0.0.1:4340';
    function plane() {
        const audit: DailyActionLine[] = [];
        const locks: string[] = [];
        const spawned: string[][] = [];
        let counter = 0;
        const handle = createActionPlane({
            enabled: () => true,
            now: () => 1_700_000_000_000,
            randomHex: () => `token-${++counter}`,
            boardOrigin: ORIGIN,
            acquireLock: async (name) => {
                locks.push(name);
                return { release: async () => undefined };
            },
            audit: async (line) => void audit.push(line),
            preview: async () => 'dry run',
            spawn: (argv) => {
                spawned.push(argv);
                return { exit: Promise.resolve(0), stdout: () => '{}' };
            },
        }).handle;
        const post = (kind: string, body: Record<string, unknown>) =>
            handle({ kind, origin: ORIGIN, host: '127.0.0.1:4340', actionHeader: '1', body });
        return { post, audit, locks, spawned };
    }

    it('confirms a live article publish against the slug, never the day', async () => {
        const p = plane();
        const params = { slug: 'a2ui-intro', window: 'after-generate' };
        const preview = await p.post('article-publish', { params });
        expect(preview.status).toBe(200);
        const token = preview.body.token as string;
        const refused = await p.post('article-publish', { params, token, typedConfirm: '20261221' });
        expect(refused.body.code).toBe('actions.confirm.missing');
        expect(p.spawned).toEqual([]);
        const launched = await p.post('article-publish', { params, token, typedConfirm: 'a2ui-intro' });
        expect(launched.status).toBe(202);
        expect(p.locks).toEqual(['ops-console:article-a2ui-intro']);
        expect(p.audit.every((line) => line.slug === 'a2ui-intro' && line.day === null)).toBe(true);
    });

    it('refuses an article kind with a traversal slug before any lock or spawn', async () => {
        const p = plane();
        const refused = await p.post('article-generate', { params: { slug: '../../etc' } });
        expect(refused.body.code).toBe('actions.params.invalid');
        expect(p.locks).toEqual([]);
        expect(p.spawned).toEqual([]);
    });
});
