/**
 * linkedin-pub article transport against a fake page (task 0528 R2/R3).
 *
 * The real-DOM twin lives in `linkedin-article-dom.test.ts`; this suite is the offline control that
 * makes every article stage reachable in-process: each refusal and each stage failure is one option
 * away, so a drifted selector or an unobserved URL transition can never pass as a published article.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { mermaidCachePath } from '@gobing-ai/publish-harness/mermaid-images';
import type { BrowserLauncher, ProfileLaunchRequest } from '@gobing-ai/ts-browser-automation';
import type { BrowserContext, Page } from 'playwright';
import {
    LINKEDIN_ARTICLE_SELECTORS,
    LINKEDIN_ARTICLE_URL,
    LINKEDIN_HOME_URL,
    LinkedinBrowserTransport,
} from '../src/index';

const TMP_DIR = join(process.cwd(), '.works', 'tmp', 'test-linkedin-article');
const COVER_PATH = join(TMP_DIR, 'cover.png');
const DRAFT_URL = 'https://www.linkedin.com/article/edit/7400000000000000123';
const PULSE_URL = 'https://www.linkedin.com/pulse/a-fixture-activity-7400000000000000001/';

interface ArticlePageOptions {
    missingTitle?: boolean;
    missingBody?: boolean;
    missingCoverButton?: boolean;
    missingPublishButton?: boolean;
    emptyTitleReadback?: boolean;
    emptyBodyReadback?: boolean;
    neverSaves?: boolean;
    neverPublishes?: boolean;
    titleMaxLength?: string;
    /** The title field's `maxlength` read rejects (the cap is best-effort, never fatal). */
    titleMaxlengthThrows?: boolean;
    /** The publish-dialog confirm click is intercepted (the URL transition is still the signal). */
    confirmClickThrows?: boolean;
    /** The media modal's Next is clicked but no placed node ever appears on the page. */
    mediaNeverPlaces?: boolean;
}

interface Handle {
    launcher: BrowserLauncher;
    requests: ProfileLaunchRequest[];
    calls: string[];
}

function makeArticlePage(options: ArticlePageOptions, calls: string[]): Page {
    let url = 'about:blank';
    let titleText = '';
    let bodyText = '';
    // The live media rail (2026-12-10): trigger → file chooser → modal preview → Next places the node.
    const placed = { cover: 0, inline: 0 };
    let pendingTarget: 'cover' | 'inline' | null = null;
    let chosenFile = false;
    // Live 2026-12-10: the title's first autosave creates the draft (`/article/new/` → `/article/edit/<id>`)
    // and re-initialises the body editor, so anything pasted before that lands is lost.
    let draftPending = false;

    const isTitle = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.title as readonly string[]).includes(selector);
    const isBody = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.body as readonly string[]).includes(selector);
    const isCoverButton = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.coverButton as readonly string[]).includes(selector);
    const isMediaButton = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.insertMediaButton as readonly string[]).includes(selector);
    const isPublishButton = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.publishButton as readonly string[]).includes(selector);
    const isConfirm = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.publishConfirm as readonly string[]).includes(selector);
    const isModalNext = (selector: string): boolean =>
        (LINKEDIN_ARTICLE_SELECTORS.mediaModalNext as readonly string[]).includes(selector);

    const maybeSave = (): void => {
        if (options.neverSaves === true || titleText === '' || url === DRAFT_URL) return;
        draftPending = true;
    };
    const createDraft = (): void => {
        if (!draftPending) return;
        draftPending = false;
        url = DRAFT_URL;
        bodyText = '';
    };

    const attached = (selector: string): number => {
        if (isTitle(selector)) return options.missingTitle === true ? 0 : 1;
        if (isBody(selector)) return options.missingBody === true ? 0 : 1;
        if (isCoverButton(selector)) return options.missingCoverButton === true ? 0 : 1;
        if (isMediaButton(selector)) return 1;
        if (isPublishButton(selector)) return options.missingPublishButton === true ? 0 : 1;
        if (isConfirm(selector)) return 1;
        if (isModalNext(selector)) return chosenFile ? 1 : 0;
        if (selector === LINKEDIN_ARTICLE_SELECTORS.coverPlaced) return placed.cover;
        if (selector === LINKEDIN_ARTICLE_SELECTORS.inlinePlaced) return placed.inline;
        return 1;
    };

    const leaf = (selector: string) => ({
        count: async () => attached(selector),
        isVisible: async () => attached(selector) > 0,
        getAttribute: async (name: string) => {
            if (name === 'maxlength' && options.titleMaxlengthThrows === true) throw new Error('title detached');
            return name === 'maxlength' ? (options.titleMaxLength ?? null) : null;
        },
        pressSequentially: async (text: string) => {
            calls.push(`type:${selector}`);
            if (isTitle(selector)) {
                titleText = text;
                maybeSave();
            }
        },
        fill: async (text: string) => {
            calls.push(`fill:${selector}`);
            if (isTitle(selector)) {
                titleText = text;
                maybeSave();
            }
        },
        click: async () => {
            calls.push(`click:${selector}`);
            if (isConfirm(selector)) {
                if (options.neverPublishes !== true) url = PULSE_URL;
                if (options.confirmClickThrows === true) throw new Error('confirm intercepted');
            }
            if (isPublishButton(selector)) calls.push('publish:attempt');
            if (isCoverButton(selector)) pendingTarget = 'cover';
            if (isMediaButton(selector)) pendingTarget = 'inline';
            if (isModalNext(selector) && pendingTarget !== null) {
                if (options.mediaNeverPlaces !== true) placed[pendingTarget] += 1;
                pendingTarget = null;
                chosenFile = false;
            }
        },
        evaluate: async () => bodyText,
    });

    const renderPage = {
        setViewportSize: async () => {},
        setContent: async () => {},
        locator: () => ({
            first: () => ({
                screenshot: async ({ path }: { path: string }) => {
                    await writeFile(path, 'png');
                },
            }),
        }),
        close: async () => {},
    };

    return {
        async goto(target: string) {
            calls.push(`goto:${target}`);
            url = target;
        },
        url: () => {
            createDraft();
            return url;
        },
        locator(selector: string) {
            const locator = {
                first: () => leaf(selector),
                last: () => leaf(selector),
                count: async () => attached(selector),
                filter: () => locator,
            };
            return locator;
        },
        context: () => ({ newPage: async () => renderPage }),
        keyboard: { press: async () => {} },
        async waitForEvent(event: string) {
            calls.push(`waitForEvent:${event}`);
            return {
                setFiles: async (path: string) => {
                    calls.push(`setFiles:${pendingTarget}:${path}`);
                    chosenFile = true;
                },
            };
        },
        async evaluate(expression: string) {
            calls.push(`evaluate:${expression.slice(0, 40)}`);
            if (expression.includes('kk-linkedin-title-text'))
                return options.emptyTitleReadback === true ? '' : titleText;
            // Both the article's own readback script and the harness's paste post-condition read the
            // editor's text; the marker is only on the former, so match on the read itself.
            if (expression.includes('textContent')) return options.emptyBodyReadback === true ? '' : bodyText;
            if (expression.includes("setData('text/plain'")) {
                // The harness's paste script: append the plain-text payload, like a real paste event.
                const payload = /setData\('text\/plain', ("(?:[^"\\]|\\.)*")\)/.exec(expression)?.[1];
                // A paste racing the draft's creation is discarded with the editor it landed in.
                if (draftPending) {
                    createDraft();
                    return true;
                }
                if (payload !== undefined) bodyText += JSON.parse(payload) as string;
                return true;
            }
            return '';
        },
    } as unknown as Page;
}

function makeLauncher(options: ArticlePageOptions = {}): Handle {
    const requests: ProfileLaunchRequest[] = [];
    const calls: string[] = [];
    const launcher: BrowserLauncher = {
        async launch(request) {
            requests.push(request);
            const page = makeArticlePage(options, calls);
            const context = {
                pages: () => [page],
                newPage: async () => page,
                cookies: async () => [],
                close: async () => {},
            };
            return context as unknown as BrowserContext;
        },
    };
    return { launcher, requests, calls };
}

function articleTransport(handle: Handle): LinkedinBrowserTransport {
    return new LinkedinBrowserTransport('article', 'script', { launcher: handle.launcher, stepTimeoutMs: 250 });
}

const content = (metadata: Record<string, unknown> = {}): Content => ({
    title: 'A fixture article',
    body: 'Opening paragraph.\n\n| Name | Value |\n| --- | --- |\n| alpha | 1 |',
    format: 'markdown',
    metadata: { source: join(TMP_DIR, 'content.json'), ...metadata },
});

beforeEach(async () => {
    await mkdir(TMP_DIR, { recursive: true });
    await writeFile(COVER_PATH, 'png');
});

afterEach(async () => {
    await rm(TMP_DIR, { recursive: true, force: true });
});

describe('linkedin-pub mermaid diagram preparation (0552)', () => {
    const SOURCE = 'graph TD\n  Li[领英] --> Media[媒体]';

    async function seedPng(): Promise<string> {
        const path = mermaidCachePath(SOURCE);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(
            path,
            Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
                Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
                Buffer.alloc(13),
                Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]),
                Buffer.alloc(4),
            ]),
        );
        return path;
    }

    test('a mermaid fence uploads its cached PNG through the article media rail and upload failure blocks success', async () => {
        const pngPath = await seedPng();
        try {
            const body = `图注 Caption 说明\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n\nClosing paragraph.`;
            const handle = makeLauncher();
            const result = await articleTransport(handle).publish({ content: { ...content(), body } });

            expect(result.ok).toBe(true);
            expect(result.metadata?.segments).toMatchObject({ image: 1 });
            expect(handle.calls).toContain(`setFiles:inline:${pngPath}`);
            // Input Content is untouched (R2).
            expect(body).toContain('```mermaid');

            const failing = makeLauncher({ mediaNeverPlaces: true });
            const failed = await articleTransport(failing).publish({ content: { ...content(), body } });
            expect(failed.ok).toBe(false);
            expect(failed.metadata?.stage).toBe('article-body');
        } finally {
            await rm(pngPath, { force: true });
        }
    });

    test('invalid Mermaid in the second block fails with channel and index before any browser opens', async () => {
        const handle = makeLauncher();
        const body = '```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\ngraph LR\n  C-->D\n';
        const result = await articleTransport(handle).publish({ content: { ...content(), body } });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('linkedin-pub mermaid diagram 2');
        expect(handle.requests).toEqual([]);
    });
});

describe('linkedin-pub article refusals before any browser opens (R2/R3)', () => {
    test('a missing title is refused by name', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({ content: { ...content(), title: '  ' } });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('requires a non-empty Content.title');
        expect(handle.requests).toEqual([]);
    });

    test('an empty body is refused by name', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({ content: { ...content(), body: ' ' } });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('requires non-empty Content.body');
        expect(handle.requests).toEqual([]);
    });

    test('an unknown publishStatus fails closed, while draft and public are accepted', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({
            content: content({ publishStatus: 'scheduled' }),
        });

        expect(result.ok).toBe(false);
        expect(result.error).toContain("unknown publishStatus 'scheduled'");
        expect(handle.requests).toEqual([]);
    });

    test('a coverImage that is not a local image file is refused', async () => {
        const handle = makeLauncher();
        const remote = await articleTransport(handle).publish({
            content: content({ coverImage: 'https://cdn.example.com/a.png' }),
        });
        expect(remote.ok).toBe(false);
        expect(remote.error).toContain('coverImage does not exist');

        const wrongType = await articleTransport(handle).publish({ content: content({ coverImage: 42 }) });
        expect(wrongType.ok).toBe(false);
        expect(wrongType.error).toContain('coverImage must be a local image path');

        const badExt = await articleTransport(handle).publish({
            content: content({ coverImage: join(TMP_DIR, 'cover.txt') }),
        });
        expect(badExt.ok).toBe(false);
        expect(badExt.error).toContain('coverImage must be one of');
        expect(handle.requests).toEqual([]);
    });

    test('an unresolvable inline image is refused before the browser opens', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({
            content: content({ source: join(TMP_DIR, 'content.json') }),
        });
        // The body's only image reference lives in the fixture below; add one to prove the refusal.
        const withImage = await articleTransport(handle).publish({
            content: {
                ...content({ source: join(TMP_DIR, 'content.json') }),
                body: 'Opening.\n\n![missing](absent.png)\n\nClosing.',
            },
        });
        expect(result.ok).toBe(true);
        expect(withImage.ok).toBe(false);
        expect(withImage.error).toContain('inline image is not a resolvable local file');
    });
});

describe('linkedin-pub article flow stages (R2/R3)', () => {
    test('a draft composes the body and reports the auto-saved /article/edit/ URL', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({ content: content() });
        expect(result.ok).toBe(true);
        expect(result.url).toBe(DRAFT_URL);
        expect(result.id).toBe('7400000000000000123');
        expect(result.metadata).toMatchObject({
            operation: 'article',
            publishStatus: 'draft',
            segments: { markdown: 1, table: 1 },
        });
        expect(handle.calls).toContain(`goto:${LINKEDIN_ARTICLE_URL}`);
    });

    test('the session page opens on the feed, not the editor, so the editor is never awaited on `load`', async () => {
        // Live 2026-12-10: `withProfilePage` navigates its `url` with the default `load` wait, which
        // linkedin.com/article/new/ never fires within 30s; the flow's own domcontentloaded goto owns it.
        const handle = makeLauncher();
        await articleTransport(handle).publish({ content: content() });
        const gotos = handle.calls.filter((call) => call.startsWith('goto:'));
        // preflight probe → session page → the flow's own editor navigation (exactly once).
        expect(gotos).toEqual([
            `goto:${LINKEDIN_HOME_URL}`,
            `goto:${LINKEDIN_HOME_URL}`,
            `goto:${LINKEDIN_ARTICLE_URL}`,
        ]);
    });

    test('public completes the publish dialog and reports the /pulse/ URL', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({
            content: content({ publishStatus: 'public', coverImage: COVER_PATH }),
        });

        expect(result.ok).toBe(true);
        expect(result.url).toBe(PULSE_URL);
        expect(result.id).toBe('7400000000000000001');
        expect(handle.calls).toContain('publish:attempt');
    });

    test('a missing title field fails at stage article-title', async () => {
        const result = await articleTransport(makeLauncher({ missingTitle: true })).publish({ content: content() });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-title');
        expect(result.error).toContain('title field not found');
    });

    test('a title over the field’s own maxlength is refused, never truncated', async () => {
        const result = await articleTransport(makeLauncher({ titleMaxLength: '5' })).publish({
            content: content(),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-title');
        expect(result.error).toContain('never truncates');
    });

    test('a missing body editor fails at stage article-body', async () => {
        const result = await articleTransport(makeLauncher({ missingBody: true })).publish({ content: content() });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-body');
    });

    test('a title the editor drops fails the readback', async () => {
        const result = await articleTransport(makeLauncher({ emptyTitleReadback: true })).publish({
            content: content(),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-title-readback');
    });

    test('a body the editor never accepts fails the composition, not the article', async () => {
        // The paste post-condition is the first gate; the readback stage behind it is covered by the
        // real-DOM `readback-mismatch` scenario, which keeps only part of the paste.
        const result = await articleTransport(makeLauncher({ emptyBodyReadback: true })).publish({
            content: content(),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-body');
        expect(result.error).toContain('body composition failed');
    });

    test('a supplied cover with no cover control refuses instead of publishing uncovered', async () => {
        const result = await articleTransport(makeLauncher({ missingCoverButton: true })).publish({
            content: content({ coverImage: COVER_PATH }),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-cover');
        expect(result.error).toContain('cover control not found');
    });

    test('the cover is chosen through the file chooser and placed only by the media modal Next', async () => {
        const handle = makeLauncher();
        const result = await articleTransport(handle).publish({ content: content({ coverImage: COVER_PATH }) });

        expect(result.ok).toBe(true);
        const chosen = handle.calls.indexOf(`setFiles:cover:${COVER_PATH}`);
        const next = handle.calls.indexOf(`click:${LINKEDIN_ARTICLE_SELECTORS.mediaModalNext[0]}`);
        expect(chosen).toBeGreaterThan(-1);
        expect(next).toBeGreaterThan(chosen);
        // The table segment rides the same rail through the insert-media trigger.
        expect(handle.calls.some((call) => call.startsWith('setFiles:inline:'))).toBe(true);
    });

    test('a cover whose modal Next never places it fails the cover stage', async () => {
        const result = await articleTransport(makeLauncher({ mediaNeverPlaces: true })).publish({
            content: content({ coverImage: COVER_PATH }),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-cover');
        expect(result.error).toContain('never rendered');
    });

    test('an inline image (rendered table) that never places fails body composition', async () => {
        const result = await articleTransport(makeLauncher({ mediaNeverPlaces: true })).publish({ content: content() });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-body');
        expect(result.error).toContain('never rendered');
    });

    test('a draft URL that never appears is not reported as saved', async () => {
        const result = await articleTransport(makeLauncher({ neverSaves: true })).publish({ content: content() });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-draft');
    });

    test('an unreadable title maxlength and an intercepted confirm are both non-fatal', async () => {
        const unreadable = await articleTransport(makeLauncher({ titleMaxlengthThrows: true })).publish({
            content: content(),
        });
        expect(unreadable.ok).toBe(true);
        expect(unreadable.url).toBe(DRAFT_URL);

        const intercepted = await articleTransport(makeLauncher({ confirmClickThrows: true })).publish({
            content: content({ publishStatus: 'public' }),
        });
        expect(intercepted.ok).toBe(true);
        expect(intercepted.url).toBe(PULSE_URL);
    });

    test('a missing Publish control fails before the click', async () => {
        const result = await articleTransport(makeLauncher({ missingPublishButton: true })).publish({
            content: content({ publishStatus: 'public' }),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-publish');
        expect(result.error).toContain('Publish button not found');
    });

    test('a publish whose /pulse/ URL never appears is not reported as published', async () => {
        const result = await articleTransport(makeLauncher({ neverPublishes: true })).publish({
            content: content({ publishStatus: 'public' }),
        });

        expect(result.ok).toBe(false);
        expect(result.metadata?.stage).toBe('article-publish');
        expect(result.error).toContain('publish not confirmed');
    });
});
