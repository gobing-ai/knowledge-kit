import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DeskStore, openDeskStore, openStore } from '@gobing-ai/kk-store';
import { createDeskBoardHandler, type DeskBoardOptions } from '../../../cli/src/board/desk';
import type { ProduceRunners } from '../../../cli/src/desk/produce';
import type { ReviseRunners } from '../../../cli/src/desk/revise';
import type { StyleRunners } from '../../../cli/src/desk/style-extract';

/**
 * The deterministic Media Desk fixture for the G86 acceptance suite (task 0498 R1).
 *
 * Nothing here reaches a model, an image provider or a network: the LLM/image/publish seams are fakes
 * whose answers are fixed, and the collect store is seeded through the real DAOs. Two handler modes
 * (`actionsEnabled` true/false) let the same fixture prove the action plane both ways.
 */

/** The fixture plan every fake plan runner returns. */
export const FIXTURE_PLAN = {
    title: '向量检索在团队里的工程实践',
    coverText: 'One seam, three stages',
    facts: ['SQL lives in the store package', 'WAL keeps readers unblocked', 'Undo is field-level'],
    outline: ['Why one seam', 'How undo works', 'What the operator sees'],
    cover: 'a clean desk with one lamp',
    images: [{ anchor: 'Why one seam', caption: 'One cable', prompt: 'a single cable into a wall' }],
};

/** The storyboard plan the fixture answers with when `storyboard: true`. */
export const FIXTURE_STORYBOARD = {
    ...FIXTURE_PLAN,
    mode: 'script-storyboard' as const,
    characters: 'One engineer, grey hoodie, same desk, same lamp',
    shots: [
        { no: 1, shot: 'Opening', visual: 'wide shot of the desk', voice: 'voice one', seconds: 3 },
        { no: 2, shot: 'Turn', visual: 'close on the lamp', voice: 'voice two', seconds: 4 },
    ],
};

/** A fake answer keyed by prompt keyword, so a test can prove which stage ran. */
export interface FakeCalls {
    plan: number;
    draft: string[];
    image: string[];
    revise: number;
    style: number;
    judge: string[];
}

/** The fakes the suite installs. */
export function fakeRunners(calls: FakeCalls, options: { storyboard?: boolean } = {}): {
    produce: ProduceRunners;
    revise: ReviseRunners;
    style: StyleRunners;
    judge: { judge(input: { skill: string; title: string; body: string }): Promise<{ skill: never; verdict: 'PASS'; findings: string[] }> };
} {
    return {
        produce: {
            plan: async () => {
                calls.plan += 1;
                return options.storyboard === true ? FIXTURE_STORYBOARD : FIXTURE_PLAN;
            },
            draft: async ({ section }) => {
                calls.draft.push(section);
                return `This section argues ${section.toLowerCase()} with one checkable claim.`;
            },
            image: async ({ prompt }) => {
                calls.image.push(prompt);
                // A 1×1 PNG is enough: the E2E proves the bytes travel, not the pixels.
                return Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) =>
                    c.charCodeAt(0),
                );
            },
        },
        revise: {
            revise: async ({ body, message }) => {
                calls.revise += 1;
                // A storyboard turn rewrites one shot prompt instead of the prose.
                if (message.toLowerCase().includes('shot')) {
                    return { patches: [], shotPrompts: [{ no: 2, prompt: 'the desk at dusk' }] };
                }
                const sentence = body.includes('How undo works')
                    ? '## How undo works'
                    : body.split('\n').find((line) => line.trim() !== '' && !line.startsWith('#')) ?? 'x';
                return { patches: [{ find: sentence, replace: `${sentence} (revised)` }] };
            },
        },
        style: {
            extract: async () => {
                calls.style += 1;
                return { name: 'Fixture Voice', tone: 'terse, evidence-first', directives: ['no preamble'] };
            },
        },
        judge: {
            judge: async ({ skill }) => {
                calls.judge.push(skill);
                return { skill: skill as never, verdict: 'PASS', findings: [] };
            },
        },
    };
}

/** One seeded collect item the Ideas drawer can pull. */
const COLLECT_DOC = {
    id: 'collect-doc-1',
    title: 'Vector search at small scale',
    body: 'A short note about vector search for small teams.',
    sourceUri: 'https://example.com/vector-search',
};

/** A fixture workspace: temp project, seeded collect store, opened desk store and a handler factory. */
export interface DeskFixture {
    projectPath: string;
    worksDir: string;
    configPath: string;
    store: DeskStore;
    calls: FakeCalls;
    /** The accounts a fixture importer reports (task 0504). */
    accountImporter: {
        id: 'bot-readback';
        label: string;
        platforms: string[];
        probe(): Promise<{ available: boolean; reason?: string }>;
        fetchAccount(handle: string): Promise<{ externalId: string; platform: string; title: string; body: string; views: number; likes: number; comments: number; shares: number }[]>;
    };
    /** Build a handler; `actionsEnabled` selects the action-plane posture. */
    handler(options?: Partial<DeskBoardOptions>): ReturnType<typeof createDeskBoardHandler>;
    cleanup(): void;
}

/**
 * Build the fixture.
 *
 * @param boardOrigin - the origin the handler answers for.
 */
export async function createDeskFixture(
    boardOrigin = 'http://127.0.0.1:4319',
    options: { storyboard?: boolean } = {},
): Promise<DeskFixture> {
    const projectPath = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-e2e-')));
    const worksDir = join(projectPath, '.works');
    mkdirSync(join(worksDir, 'kk-desk'), { recursive: true });

    // Seed the collect store through the real DAOs (never raw SQL).
    const collectPath = join(worksDir, 'kk.db');
    const collect = await openStore({ path: collectPath });
    await collect.items.upsertDocs('run-e2e', [COLLECT_DOC]);
    await collect.close();

    const store = await openDeskStore({ path: join(worksDir, 'kk-desk', 'desk.db') });
    const calls: FakeCalls = { plan: 0, draft: [], image: [], revise: 0, style: 0, judge: [] };
    const runners = fakeRunners(calls, options);
    const accountImporter: DeskFixture['accountImporter'] = {
        id: 'bot-readback',
        label: 'Fixture readback',
        platforms: ['xhs', 'medium'],
        probe: async () => ({ available: true }),
        fetchAccount: async (handle) => [
            {
                externalId: `${handle}-1`,
                platform: 'xhs',
                title: 'Top post',
                body: 'the best performing post body',
                views: 900,
                likes: 10,
                comments: 1,
                shares: 0,
            },
            {
                externalId: `${handle}-2`,
                platform: 'xhs',
                title: 'Second post',
                body: 'another post body',
                views: 100,
                likes: 1,
                comments: 0,
                shares: 0,
            },
        ],
    };

    return {
        projectPath,
        worksDir,
        configPath: join(projectPath, 'config.yaml'),
        store,
        calls,
        accountImporter,
        handler(options = {}) {
            return createDeskBoardHandler({
                projectPath,
                worksDir,
                ideasRoot: join(projectPath, 'ideas'),
                configPath: join(projectPath, 'config.yaml'),
                boardOrigin,
                allowActions: true,
                fs: options.fs,
                runners,
                accountImporter,
                ...options,
            });
        },
        async cleanup() {
            await store.close();
            rmSync(projectPath, { recursive: true, force: true, maxRetries: 3 });
        },
    };
}
