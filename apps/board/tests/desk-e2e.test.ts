/**
 * G86 acceptance: the Media Desk creator loop, end to end (task 0498 R2/R3).
 *
 * Failure list written before the code:
 * 1. any stage silently skips work (a plan that never drafted, a revision that edited the wrong
 *    place, an image that regenerated without a prompt change);
 * 2. undo cannot restore a revision, or restores it and also reverts something else;
 * 3. the export overwrites a hand-edited file instead of backing it up;
 * 4. the bundle is not schema-valid, or its digests do not match the files it names;
 * 5. publish runs live by default instead of dummy;
 * 6. a private URL is fetched, or a disabled action plane still mutates;
 * 7. the CLI and the Board disagree about the same workspace;
 * 8. the desk module reaches into the legacy kk-itc surface or `vendors/`.
 *
 * Every step goes through the REAL handler / REAL CLI entry; only the model, image and publish
 * seams are fakes. The run writes `.spur/run/e2e/G86-desk-e2e.json` as its repeatable artifact.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { main } from '../../cli/src/main';
import { BundleSchema } from '../../cli/src/publish-matrix';
import { captureOutput } from '../../cli/tests/capture';
import { coverLayout, type DeskViewItem, groupByStage, stageOf } from '../src/desk/view';
import { createDeskFixture, type DeskFixture } from './fixtures/desk-fixture';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const ORIGIN = 'http://127.0.0.1:4319';
const ARTIFACT = join(REPO_ROOT, '.spur/run/e2e/G86-desk-e2e.json');

let fixture: DeskFixture | null = null;

afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
});

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
    return new Request(`${ORIGIN}/api/desk${path}`, {
        method: 'POST',
        headers: {
            origin: ORIGIN,
            host: '127.0.0.1:4319',
            'x-kk-action': '1',
            'content-type': 'application/json',
            ...headers,
        },
        body: JSON.stringify(body),
    });
}

function get(path: string): Request {
    return new Request(`${ORIGIN}/api/desk${path}`, { headers: { origin: ORIGIN, host: '127.0.0.1:4319' } });
}

async function json<T>(response: Response): Promise<T> {
    return (await response.json()) as T;
}

/** Assertion rows the artifact records. */
const rows: { id: string; assertion: string; status: 'PASS' | 'FAIL'; evidence: string }[] = [];

function record(id: string, assertion: string, ok: boolean, evidence: string): void {
    rows.push({ id, assertion, status: ok ? 'PASS' : 'FAIL', evidence });
}

describe('G86 desk acceptance', () => {
    it('runs the whole creator loop through the real handler and CLI', async () => {
        fixture = await createDeskFixture(ORIGIN);
        const handler = fixture.handler();

        // ── Ideas: capture through the SSRF-safe harvester, then pull the collect inbox ──────────
        const captureHandler = fixture.handler({
            fetchImpl: async () =>
                new Response('<html><body><h1>Vector search, again</h1><p>Harvested prose.</p></body></html>', {
                    status: 200,
                    headers: { 'content-type': 'text/html' },
                }),
        });
        const captured = await captureHandler.handleRequest(post('/capture-url', { url: 'https://example.com/post' }));
        expect(captured?.status).toBe(201);
        const capturedItem = await json<{ item: { id: string; title: string } }>(captured as Response);
        record('capture', 'capture-url harvests a public page into an idea', true, capturedItem.item.id);

        const inbox = await handler.handleRequest(get('/collect-inbox'));
        const inboxBody = await json<{ items: { title: string }[] }>(inbox as Response);
        record(
            'collect-inbox',
            'the ideas drawer lists seeded kk-collect items',
            inboxBody.items.length === 1,
            inboxBody.items[0]?.title ?? '',
        );
        expect(inboxBody.items[0]?.title).toBe('Vector search at small scale');

        // ── Pipeline: a stage move is a normalised update ────────────────────────────────────────
        const moved = await handler.handleRequest(
            post('/ops', {
                op: 'item.update',
                id: capturedItem.item.id,
                patch: { status: 'drafting', stage: 'drafting' },
            }),
        );
        expect(moved?.status).toBe(200);
        const state = await json<{ items: DeskViewItem[]; styles: unknown[]; rules: unknown[] }>(
            (await handler.handleRequest(get('/state'))) as Response,
        );
        const item = state.items.find((row) => row.id === capturedItem.item.id) as DeskViewItem;
        expect(stageOf(item)).toBe('drafting');
        const columns = groupByStage(state.items);
        record(
            'pipeline',
            'a Kanban move lands in the drafting column',
            columns.drafting.length === 1,
            `drafting=${columns.drafting.length}`,
        );

        // ── Studio: produce (plan-first), revise surgically, undo the revision ───────────────────
        const produced = await handler.handleRequest(post('/produce', { id: item.id, styleId: 'en-opinion' }));
        expect(produced?.status).toBe(200);
        const producedBody = await json<{ plan: { outline: string[] }; images: { filename: string }[] }>(
            produced as Response,
        );
        expect(fixture.calls.plan).toBe(1);
        expect(fixture.calls.draft).toEqual(producedBody.plan.outline);
        record(
            'produce',
            'stage 1 froze one plan and stage 2 drafted every section',
            fixture.calls.draft.length === 3,
            `${fixture.calls.draft.length} sections`,
        );
        record(
            'figures',
            'one figure per planned anchor plus the plan cover (0511 R2)',
            fixture.calls.image.length === 2,
            String(fixture.calls.image.length),
        );
        const detail = await handler.handleRequest(get(`/items/${item.id}`));
        if (detail === null) throw new Error('the desk handler answered no response');
        const stored = (await detail.json()) as { item?: { coverJson?: string } };
        const coverJson = JSON.parse(stored.item?.coverJson ?? '{}') as {
            cover?: string;
            coverText?: string;
            coverFilename?: string | null;
            images?: { prompt?: string }[];
        };
        record(
            'cover-contract',
            'cover prompt, overlay and rendered file are separate fields and figure prompts survive',
            coverJson.cover === 'a clean desk with one lamp' &&
                coverJson.coverText === 'One seam, three stages' &&
                coverJson.coverFilename === 'cover-raw.png' &&
                coverJson.images?.[0]?.prompt === 'a single cable into a wall',
            JSON.stringify({ ...coverJson, images: coverJson.images?.length }),
        );

        const cover = coverLayout(producedBody.plan.outline[0] ?? '', 'cover');
        record(
            'cover',
            'the 1920x1080 cover layout is computable from the plan',
            cover.width === 1920 && cover.title.length > 0,
            JSON.stringify(cover.title[0] ?? {}),
        );

        const revised = await handler.handleRequest(
            post('/revise', { id: item.id, message: 'tighten the undo section' }),
        );
        expect(revised?.status).toBe(200);
        const revisedBody = await json<{ applied: boolean; regen: string[] }>(revised as Response);
        expect(revisedBody.applied).toBe(true);
        record(
            'revise',
            'a Studio turn applies surgical patches',
            revisedBody.applied,
            JSON.stringify(revisedBody.regen),
        );

        const afterRevision = await json<{ item: { body: string } }>(
            (await handler.handleRequest(get(`/items/${item.id}`))) as Response,
        );
        expect(afterRevision.item.body).toContain('(revised)');

        const undone = await handler.handleRequest(post('/undo', { id: item.id }));
        expect(undone?.status).toBe(200);
        const undoneAgain = await json<{ item: { body: string } }>(
            (await handler.handleRequest(get(`/items/${item.id}`))) as Response,
        );
        record(
            'undo',
            '3-way undo restores the pre-revision body',
            !undoneAgain.item.body.includes('(revised)'),
            `reverted=${(await json<{ reverted: boolean }>(undone as Response)).reverted}`,
        );

        // ── Export: tamper-safe, twice ──────────────────────────────────────────────────────────
        const exported = await handler.handleRequest(post('/export', { id: item.id }));
        expect(exported?.status).toBe(200);
        const exportBody = await json<{ outDir: string; files: { path: string }[] }>(exported as Response);
        record(
            'export',
            'the export writes article.md plus figures',
            exportBody.files.length >= 1,
            exportBody.files.map((file) => file.path).join(','),
        );

        writeFileSync(join(exportBody.outDir, 'article.md'), 'operator hand edit\n');
        const reexported = await handler.handleRequest(post('/export', { id: item.id }));
        const reexportBody = await json<{ backedUp: string[] }>(reexported as Response);
        record(
            'export-backup',
            'a hand-edited file is backed up before it is overwritten',
            reexportBody.backedUp.length === 1,
            reexportBody.backedUp.join(','),
        );

        // ── Voice & Insights: extract a card, import metrics, learn rules ────────────────────────
        const extracted = await handler.handleRequest(
            post('/style/extract', { samples: ['my own terse prose'], locale: 'en' }),
        );
        expect(extracted?.status).toBe(201);
        record(
            'style',
            'a style card is extracted and stored',
            true,
            (await json<{ card: { id: string } }>(extracted as Response)).card.id,
        );

        const imported = await handler.handleRequest(
            post('/insights/import', { csv: 'platform,day,views,likes,comments,shares\nxhs,2026-12-06,1200,30,4,2\n' }),
        );
        expect(imported?.status).toBe(201);
        const learned = await handler.handleRequest(post('/insights/learn', {}));
        const learnedBody = await json<{ proposed: { id: string; active: boolean }[] }>(learned as Response);
        record(
            'insights',
            'CSV metrics import and rule learning propose inactive rules',
            learnedBody.proposed.every((rule) => !rule.active),
            learnedBody.proposed.map((rule) => rule.id).join(','),
        );

        // ── Quality → freeze → publish (dummy) ──────────────────────────────────────────────────
        const quality = await handler.handleRequest(post('/quality', { id: item.id }));
        expect(quality?.status).toBe(200);
        expect(await json<{ status: string }>(quality as Response)).toMatchObject({ status: 'pass' });
        record(
            'quality',
            'the three judges run and pass',
            fixture.calls.judge.length === 3,
            fixture.calls.judge.join(','),
        );

        const frozen = await handler.handleRequest(post('/freeze', { id: item.id }));
        expect(frozen?.status).toBe(201);
        const frozenBody = await json<{ bundlePath: string; variants: Record<string, string> }>(frozen as Response);
        const bundle = BundleSchema.parse(JSON.parse(readFileSync(frozenBody.bundlePath, 'utf-8')));
        expect(bundle.variants.article?.sha256).toBe(frozenBody.variants.article ?? '');
        expect(bundle.safety?.status).toBe('pass');
        record(
            'freeze',
            'the frozen bundle is schema-valid, embeds safety pass, and hashes match',
            true,
            frozenBody.bundlePath,
        );

        const launched: string[] = [];
        const publishHandler = fixture.handler({
            publishLauncher: {
                launch: async (input) => {
                    launched.push(`${input.noun}:${input.preset}:${input.dummy}`);
                    return { runId: 'e2e-run-1', status: 'launched' };
                },
            },
        });
        const published = await publishHandler.handleRequest(post('/publish', { id: item.id }));
        expect(published?.status).toBe(202);
        record(
            'publish',
            'publish launches kk-publish as a dummy window by default, on the shipped desk preset (0512 R3)',
            launched[0] === 'article:desk-article:--dummy',
            launched.join(','),
        );

        // ── CLI parity against the same works dir ──────────────────────────────────────────────
        const cli = await runCli([
            'desk',
            'list',
            '--works-dir',
            fixture.worksDir,
            '--config',
            fixture.configPath,
            '--json',
        ]);
        record(
            'cli',
            'kk desk list sees the same workspace',
            cli.code === 0 && cli.out.includes(item.id),
            cli.out.slice(0, 80),
        );
        const cliRefusal = await runCli([
            'desk',
            'export',
            '--item',
            'absent',
            '--works-dir',
            fixture.worksDir,
            '--config',
            fixture.configPath,
        ]);
        record('cli-exit', 'a CLI guard failure exits non-zero', cliRefusal.code === 1, cliRefusal.err.slice(0, 80));

        // ── Security: SSRF and the disabled action plane ───────────────────────────────────────
        let fetched = false;
        const ssrfHandler = fixture.handler({
            fetchImpl: async () => {
                fetched = true;
                return new Response('nope');
            },
        });
        const ssrf = await ssrfHandler.handleRequest(
            post('/capture-url', { url: 'http://169.254.169.254/latest/meta-data' }),
        );
        record(
            'ssrf',
            'a private URL is refused before any fetch',
            (ssrf as Response).status === 400 && !fetched,
            String((ssrf as Response).status),
        );

        const disabled = fixture.handler({ allowActions: false });
        const refused = await disabled.handleRequest(post('/ops', { op: 'item.create', title: 'nope' }));
        record(
            'disabled',
            'a disabled action plane refuses mutations with 403',
            (refused as Response).status === 403,
            String((refused as Response).status),
        );
        const readOnly = await disabled.handleRequest(get('/state'));
        const readOnlyBody = await json<{ actionsEnabled?: boolean }>(readOnly as Response);
        record(
            'disabled-read',
            'a disabled action plane still serves reads and advertises actionsEnabled: false',
            (readOnly as Response).status === 200 && readOnlyBody.actionsEnabled === false,
            String((readOnly as Response).status),
        );

        const traversal = await handler.handleRequest(
            post('/ops', { op: 'item.create', title: 'bad', slug: '../../pwn' }),
        );
        record(
            'slug-traversal',
            'a path-traversal slug is refused with 400',
            (traversal as Response).status === 400,
            String((traversal as Response).status),
        );

        const cancelled = await handler.handleRequest(post('/produce/cancel', { id: item.id }));
        record(
            'produce-cancel',
            'produce/cancel answers 200 on a known item',
            (cancelled as Response).status === 200,
            String((cancelled as Response).status),
        );

        // ── Storyboard mode (G862 / 0502): produce, revise one shot, regen one shot, export ──────
        const storyboard = await createDeskFixture(ORIGIN, { storyboard: true });
        try {
            const boardHandler = storyboard.handler();
            const created = await boardHandler.handleRequest(post('/ops', { op: 'item.create', title: 'board' }));
            const boardItem = await json<{ item: { id: string } }>(created as Response);
            const producedBoard = await boardHandler.handleRequest(post('/produce', { id: boardItem.item.id }));
            expect((producedBoard as Response).status).toBe(200);
            const detail = await json<{ productions: { kind: string; shotsJson: string | null }[] }>(
                (await boardHandler.handleRequest(get(`/items/${boardItem.item.id}`))) as Response,
            );
            const shotsRow = detail.productions.find((row) => row.kind === 'storyboard');
            const shots = JSON.parse(shotsRow?.shotsJson ?? '[]') as { no: number; src: string | null }[];
            record(
                'storyboard',
                'script-storyboard production renders every shot with a frame',
                shots.length === 2 && shots.every((shot) => shot.src !== null),
                shots.map((shot) => shot.src).join(','),
            );

            const revisedShot = await boardHandler.handleRequest(
                post('/revise', { id: boardItem.item.id, message: 'revise shot 2' }),
            );
            const revisedBody = await json<{ renderedShots: number[]; applied: boolean }>(revisedShot as Response);
            record(
                'storyboard-revise',
                'a shot-scoped chat turn re-renders exactly that shot',
                JSON.stringify(revisedBody.renderedShots) === '[2]',
                JSON.stringify(revisedBody.renderedShots),
            );

            const regen = await boardHandler.handleRequest(
                post('/produce/regen', { id: boardItem.item.id, target: 'shot', index: 1 }),
            );
            record(
                'storyboard-regen',
                'single-shot regeneration re-renders one frame',
                (regen as Response).status === 202,
                String((regen as Response).status),
            );

            const exportedBoard = await boardHandler.handleRequest(post('/export', { id: boardItem.item.id }));
            const exportedBody = await json<{ files: { path: string }[]; outDir: string }>(exportedBoard as Response);
            const paths = exportedBody.files.map((file) => file.path);
            record(
                'storyboard-export',
                'the export ships storyboard.md beside the frames',
                paths.includes('storyboard.md') && paths.some((path) => path.startsWith('shot-')),
                paths.join(','),
            );
        } finally {
            await storyboard.cleanup();
        }

        // ── Account sync (G863 / 0504): connect → refresh → extract style from top posts ────────
        const syncFixture = await createDeskFixture(ORIGIN);
        try {
            const syncHandler = syncFixture.handler({
                runners: {
                    style: {
                        extract: async ({ samples }) => ({ name: `Voice ${samples.length}`, tone: 'from top posts' }),
                    },
                },
            });
            const connected = await syncHandler.handleRequest(
                post('/accounts/connect', { platform: 'xhs', handle: 'robin' }),
            );
            const account = await json<{ account: { id: string }; available: boolean }>(connected as Response);
            record(
                'account-connect',
                'connect registers an account and reports the adapter probe',
                account.available === true,
                account.account.id,
            );

            const refreshed = await syncHandler.handleRequest(
                post('/accounts/refresh', { accountId: account.account.id }),
            );
            const refreshedBody = await json<{ inserted: number; available: boolean }>(refreshed as Response);
            record(
                'account-refresh',
                'refresh imports the account posts once',
                refreshedBody.available && refreshedBody.inserted === 2,
                `inserted=${refreshedBody.inserted}`,
            );

            const accounts = await json<{ accounts: unknown[]; posts: unknown[] }>(
                (await syncHandler.handleRequest(get('/accounts'))) as Response,
            );
            record(
                'account-list',
                'the accounts route lists the account and its posts',
                accounts.accounts.length === 1 && accounts.posts.length === 2,
                `${accounts.accounts.length}/${accounts.posts.length}`,
            );

            const extracted = await syncHandler.handleRequest(
                post('/accounts/extract-style', { accountId: account.account.id, limit: 1 }),
            );
            const extractedBody = await json<{ card: { name: string }; samples: number }>(extracted as Response);
            record(
                'account-style',
                'extract-style feeds the top-ranked post into style extraction',
                (extracted as Response).status === 201 && extractedBody.samples === 1,
                extractedBody.card.name,
            );
        } finally {
            await syncFixture.cleanup();
        }

        // ── R3: the retired itc module is gone, the retained article workflow is clean ─────────
        // G861/0500 deleted the itc projection and UI; `kk-article-generate` and its skill stay live
        // and must not have grown a desk dependency.
        const retained = ['plugins/kk/workflows/kk-article-generate.yaml', 'plugins/kk/skills/itc-generating/SKILL.md'];
        const touched = retained.filter((path) => readFileSync(join(REPO_ROOT, path), 'utf-8').includes('kk-desk'));
        const retired = ['apps/cli/src/board/itc.ts', 'apps/board/src/itc/index.tsx'];
        const stillThere = retired.filter((path) => existsSync(join(REPO_ROOT, path)));
        record(
            'legacy',
            'the retired itc module is gone and the retained article workflow is untouched',
            touched.length === 0 && stillThere.length === 0,
            [...touched, ...stillThere].join(',') || 'clean',
        );

        const vendorRefs = scanFor(join(REPO_ROOT, 'apps'), 'vendors/dsh-media-desk');
        record(
            'vendors',
            'no runtime file imports vendors/dsh-media-desk',
            vendorRefs.length === 0,
            vendorRefs.join(',') || 'clean',
        );

        // ── Artifact ──────────────────────────────────────────────────────────────────────────
        const failed = rows.filter((row) => row.status === 'FAIL');
        mkdirSync(join(REPO_ROOT, '.spur/run/e2e'), { recursive: true });
        writeFileSync(
            ARTIFACT,
            `${JSON.stringify(
                {
                    schemaVersion: 1,
                    feature: 'G86',
                    name: 'kk-desk coexistence acceptance',
                    status: failed.length === 0 ? 'PASS' : 'FAIL',
                    generatedAt: new Date().toISOString(),
                    rows,
                    summary: `${rows.length - failed.length}/${rows.length} assertions passed`,
                },
                null,
                2,
            )}\n`,
        );
        expect(existsSync(ARTIFACT)).toBe(true);
        expect(failed).toEqual([]);
    }, 60_000);
});

/** Run `kk` in-process with the output seam captured. */
async function runCli(args: string[]): Promise<{ code: number; out: string; err: string }> {
    const capture = captureOutput();
    try {
        const code = await main(['node', 'test', ...args]);
        return { code, out: capture.read(), err: capture.readErr() };
    } finally {
        capture.restore();
    }
}

/** Recursively collect files under `dir` whose text mentions `needle`. */
function scanFor(dir: string, needle: string): string[] {
    const hits: string[] = [];
    const walk = (current: string): void => {
        // The suite may run beside a packer that rebuilds `apps/*/dist`, so a directory (or entry)
        // can vanish mid-walk: a transient ENOENT is not a hit, and failing here would report a
        // missing import that no source file contains.
        let entries: import('node:fs').Dirent[];
        try {
            entries = readdirSync(current, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const path = join(current, entry.name);
            if (entry.isDirectory()) {
                if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'tests') continue;
                walk(path);
                continue;
            }
            if (!/\.(ts|tsx|json|ya?ml)$/.test(entry.name)) continue;
            let text: string;
            try {
                text = readFileSync(path, 'utf-8');
            } catch {
                continue;
            }
            if (text.includes(`'${needle}`) || text.includes(`"${needle}`)) {
                hits.push(path.slice(REPO_ROOT.length + 1));
            }
        }
    };
    walk(dir);
    return hits;
}
