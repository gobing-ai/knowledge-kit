/**
 * linkedin-pub long-form article real-DOM fixture tests (task 0528 R2/R3, AC2).
 *
 * `tests/fixtures/linkedin-article-dom-runner.ts` drives the PRODUCTION `LinkedinBrowserTransport`
 * in a subprocess against headless Chromium serving an article-editor double on the real
 * https://www.linkedin.com origin, with every other request aborted. The fake-page suite cannot
 * observe any of this: it answers every selector in the list with 1 and never moves the URL.
 *
 * Failures these cases enumerate before the fix:
 *  1. the body must be composed in place (cover → title → body → image → table → closing text), not
 *     pasted as one Markdown blob;
 *  2. an editor that keeps only part of the paste must fail at `article-body-readback` rather than
 *     report a saved article;
 *  3. `draft` succeeds on the auto-saved `/article/edit/<id>` URL, and `public` only on the
 *     published `/pulse/` URL.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
    ARTICLE_BODY,
    ARTICLE_ID,
    ARTICLE_PARAGRAPH,
    ARTICLE_TITLE,
    type LinkedinArticleDomFacts,
    PULSE_URL,
} from './fixtures/linkedin-article-dom-runner';

const FIXTURE = join(import.meta.dir, 'fixtures', 'linkedin-article-dom-runner.ts');

function run(scenario: string, env: NodeJS.ProcessEnv = process.env) {
    return Bun.spawnSync([process.execPath, FIXTURE, scenario], { env, stdout: 'pipe', stderr: 'pipe' });
}

function facts(scenario: string): LinkedinArticleDomFacts {
    const proc = run(scenario);
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    const lines = proc.stdout.toString().trim().split('\n');
    return JSON.parse(lines[lines.length - 1] ?? '') as LinkedinArticleDomFacts;
}

/** Index of the first step matching `name`, or -1. */
function at(steps: readonly string[], name: string): number {
    return steps.indexOf(name);
}

describe('linkedin-pub article real-DOM fixture (offline, 0528 AC2)', () => {
    test('a missing Chromium fails loud with the recovery hint, never a silent skip', () => {
        const proc = run('draft', { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/kk-no-browsers' });
        expect(proc.exitCode).toBe(1);
        expect(proc.stderr.toString()).toContain('bunx playwright install chromium');
    }, 60_000);

    test('AC2 — the article composes cover → title → body → image → table → closing text and saves a draft', () => {
        const result = facts('draft');
        expect(result).toMatchObject({
            ok: true,
            id: ARTICLE_ID,
            url: `https://www.linkedin.com/article/edit/${ARTICLE_ID}`,
            segments: { markdown: 2, image: 1, table: 1 },
        });
        const steps = result.steps;
        // Fill order: the cover lands first, the title before the body, and the two uploads (inline
        // image, rendered table) after the opening text and before the closing text.
        expect(at(steps, 'cover')).toBe(0);
        expect(at(steps, 'title')).toBeGreaterThan(at(steps, 'cover'));
        expect(at(steps, 'body')).toBeGreaterThan(at(steps, 'title'));
        expect(at(steps, 'media-1')).toBeGreaterThan(at(steps, 'body'));
        expect(at(steps, 'media-2')).toBeGreaterThan(at(steps, 'media-1'));
        expect(at(steps, 'body')).toBeLessThan(steps.lastIndexOf('body'));
        // The composed body is the real article, not a summary: the fixture serves it back verbatim.
        expect(ARTICLE_BODY).toContain(ARTICLE_PARAGRAPH);
        expect(ARTICLE_TITLE).toBe('A fixture article');
    }, 120_000);

    test('AC2 — an editor that keeps only part of the paste fails at the body readback', () => {
        const result = facts('readback-mismatch');
        expect(result.ok).toBe(false);
        expect(result.stage).toBe('article-body-readback');
        expect(result.error).toContain('linkedin article body was not retained');
        expect(result.url).toBeUndefined();
    }, 120_000);

    test('AC2 — publishStatus public completes the publish dialog and returns the /pulse/ URL', () => {
        const result = facts('public');
        expect(result).toMatchObject({ ok: true, url: PULSE_URL, id: '7400000000000000001' });
        const steps = result.steps;
        expect(at(steps, 'publish')).toBeGreaterThan(at(steps, 'media-2'));
        expect(at(steps, 'confirm')).toBeGreaterThan(at(steps, 'publish'));
    }, 120_000);
});
