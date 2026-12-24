/**
 * G88/0566 — the IT Content adapter (`fromArticleDigest`) and the new-run form rule.
 *
 * Failure list first:
 * 1. a run with no launch receipt / no step timing renders as clear or `0/0` instead of unknown,
 *    or a missing run id still draws a trace link;
 * 2. a failed publish target is hidden behind a clean status word;
 * 3. an unfrozen bundle (no draft yet) offers an artifact that cannot be opened;
 * 4. a non-draft artifact (judge verdict, plan, report) is offered for editing, or a locale draft is not;
 * 5. a missing judge verdict reads as a pass;
 * 6. a check record with a failed plugin reads as clean, or a missing check reads as `0/0`;
 * 7. the server's routine recipes are dropped or duplicated;
 * 8. the new-run form accepts a slug or brief path the server will refuse (or rejects a valid one).
 */
import { describe, expect, it } from 'bun:test';
import type { ArticleRunDigest } from '../../src/contracts';
import { briefFormError, fromArticleDigest, traceHref } from '../../src/desk/console-view';

function article(overrides: Partial<ArticleRunDigest> = {}): ArticleRunDigest {
    return {
        schemaVersion: 1,
        slug: 'bun-workspaces',
        title: 'Bun workspaces in practice',
        locale: 'en',
        tags: [],
        runId: 'kk-article-generate-bun-workspaces-1',
        status: { progress: { stages: 3, completed: 3, current: null, state: 'settled', elapsedMs: 90_000 } },
        timeline: [
            { step: 'draft', startedAt: '2026-12-20T12:00:00Z', endedAt: '2026-12-20T12:01:00Z', durationMs: 60_000 },
        ],
        artifacts: [
            { id: 'brief', stage: 'brief', path: '1-brief/brief.md', state: 'present', bytes: 10 },
            { id: 'draft', stage: 'draft', path: '3-draft/article.md', state: 'present', bytes: 100 },
            { id: 'draft-ja', stage: 'draft', path: '3-draft-draft-article.ja.md', state: 'present', bytes: 90 },
            { id: 'verdict', stage: 'judge', path: '.itc-verdict.json', state: 'present', bytes: 40 },
            { id: 'plan.after-generate', stage: 'publish', path: '4-publish/plan.json', state: 'absent', bytes: null },
        ],
        judge: { verdict: 'PASS', confidence: 'high', rubric: 'itc', score: 8.5, summary: null },
        windows: [
            {
                window: 'after-generate',
                recordedStatus: 'full',
                provenance: { dateMatch: null, bundleMatch: true, parentMatch: null, digestMatch: true },
                targets: [
                    {
                        id: 'wechat',
                        tier: 1,
                        mode: 'draft',
                        target: null,
                        status: 'succeeded',
                        effect: 'confirmed',
                        url: null,
                        guid: null,
                        finishedAt: null,
                        error: null,
                        evidence: { plan: '4-publish/plan.json', receipt: null },
                    },
                ],
                checks: [
                    { plugin: 'wechat', ok: true },
                    { plugin: 'x', ok: true },
                ],
            },
        ],
        reports: [],
        actions: { enabled: true, lines: [] },
        recipes: [
            {
                kind: 'article-generate',
                label: 'generate (resume) the run',
                params: { slug: 'bun-workspaces' },
                argv: ['kk', 'article', 'generate', '--slug', 'bun-workspaces', '--auto'],
                live: false,
            },
        ],
        sources: {},
        diagnostics: [],
        ...overrides,
    };
}

describe('fromArticleDigest (0566 R1)', () => {
    it('keys the console by slug and renders the recorded status summary', () => {
        const model = fromArticleDigest(article());
        expect(model.family).toBe('itc');
        expect(model.key).toBe('bun-workspaces');
        expect(model.title).toBe('Bun workspaces in practice');
        expect(model.status.word).toBe('all clear');
        expect(model.running).toBe(false);
        expect(model.facts.find((fact) => fact.label === 'progress')?.value).toBe('3/3');
        expect(model.timeline).toHaveLength(1);
        expect(traceHref(model.runId)).toBe('#tab=inspector&run=kk-article-generate-bun-workspaces-1');
    });

    it('treats a run with no receipt and no timing as unknown, never clear (F1)', () => {
        const model = fromArticleDigest(
            article({ runId: null, title: null, status: {}, timeline: [], judge: null, windows: [] }),
        );
        expect(model.status.word).toBe('unknown');
        expect(model.title).toBe('bun-workspaces');
        expect(model.facts).toEqual([{ label: 'progress', value: 'unknown', tone: 'warn' }]);
        expect(traceHref(model.runId)).toBeNull();
    });

    it('reports a running run as running and keeps refreshing it', () => {
        const model = fromArticleDigest(
            article({ status: { progress: { stages: 1, current: 'draft', state: 'running', elapsedMs: 1_000 } } }),
        );
        expect(model.running).toBe(true);
        expect(model.status.word).toBe('running');
    });

    it('surfaces a failed publish target as failed (F2)', () => {
        const base = article();
        const window = base.windows[0];
        const target = window?.targets[0];
        if (window === undefined || target === undefined) throw new Error('fixture');
        const model = fromArticleDigest(
            article({
                windows: [{ ...window, recordedStatus: 'partial', targets: [{ ...target, status: 'failed' }] }],
            }),
        );
        expect(model.status.word).toBe('failed');
        expect(model.windows[0]).toMatchObject({ window: 'after-generate', launch: 'partial', tone: 'warn' });
    });

    it('needs attention when the judge did not pass or a diagnostic was raised', () => {
        expect(
            fromArticleDigest(
                article({
                    judge: { verdict: 'NEEDS_REVISION', confidence: 'low', rubric: null, score: 5, summary: null },
                }),
            ).status.word,
        ).toBe('needs attention');
        expect(
            fromArticleDigest(article({ diagnostics: [{ code: 'board.article.unreadable', message: 'x' }] })).status
                .word,
        ).toBe('needs attention');
    });

    it('offers only present artifacts, and only the draft as editable (F3, F4)', () => {
        const model = fromArticleDigest(article());
        expect(model.artifacts).toEqual([
            { id: 'brief', label: 'brief · brief', editable: false },
            { id: 'draft', label: 'draft · draft', editable: true },
            { id: 'draft-ja', label: 'draft · draft-ja', editable: true },
            { id: 'verdict', label: 'judge · verdict', editable: false },
        ]);
        const unfrozen = fromArticleDigest(
            article({
                artifacts: [{ id: 'draft', stage: 'draft', path: '3-draft/article.md', state: 'absent', bytes: null }],
            }),
        );
        expect(unfrozen.artifacts).toEqual([]);
    });

    it('states a missing judge verdict as unknown, never pass (F5)', () => {
        expect(fromArticleDigest(article()).gates).toEqual([
            { label: 'judge', value: 'PASS (high, 8.5)', tone: 'success' },
        ]);
        expect(fromArticleDigest(article({ judge: null })).gates).toEqual([
            { label: 'judge', value: 'unknown (no verdict)', tone: 'neutral' },
        ]);
    });

    it('summarises the pre-flight check per window (F6)', () => {
        const base = article();
        const window = base.windows[0];
        if (window === undefined) throw new Error('fixture');
        expect(fromArticleDigest(base).windows[0]?.recorded).toBe('check 2/2 ok');
        const failing = fromArticleDigest(
            article({
                windows: [
                    {
                        ...window,
                        checks: [
                            { plugin: 'wechat', ok: false },
                            { plugin: 'x', ok: null },
                        ],
                    },
                ],
            }),
        );
        expect(failing.windows[0]?.recorded).toBe('check 0/2 ok');
        expect(
            fromArticleDigest(article({ windows: [{ ...window, recordedStatus: null, checks: null }] })).windows[0],
        ).toMatchObject({ launch: 'not-run', recorded: 'no check recorded', tone: 'neutral' });
    });

    it('keeps the server recipes once each and withholds launches when the plane is off (F7)', () => {
        const base = article();
        const recipe = base.recipes[0];
        if (recipe === undefined) throw new Error('fixture');
        const model = fromArticleDigest(article({ recipes: [recipe, recipe], actions: { enabled: false, lines: [] } }));
        expect(model.recipes).toEqual([recipe]);
        expect(model.actionsEnabled).toBe(false);
    });
});

describe('briefFormError (0566 R2, F8)', () => {
    it('accepts a lowercase slug and a project-relative .md brief', () => {
        expect(briefFormError('bun-workspaces', 'briefs/bun.md')).toBeNull();
    });

    it('names the field the server would refuse', () => {
        expect(briefFormError('Bun Workspaces', 'briefs/bun.md')).toContain('slug');
        expect(briefFormError('', 'briefs/bun.md')).toContain('slug');
        expect(briefFormError('bun', '')).toContain('brief');
        expect(briefFormError('bun', '/etc/brief.md')).toContain('brief');
        expect(briefFormError('bun', '../outside.md')).toContain('brief');
        expect(briefFormError('bun', 'briefs/bun.txt')).toContain('brief');
    });
});
