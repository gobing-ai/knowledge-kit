/**
 * `kk desk` at the CLI level (task 0496 R3, ADR-069).
 *
 * Asserted through `main()` and the ts-utils output seam, never by calling verb bodies: the
 * requirement is about the registered surface, the `--json` document and the exit codes. Every verb
 * is pointed at a temp works dir, so no test touches the operator's real desk.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createProgram } from '../../src/cli';
import { main } from '../../src/main';
import { captureOutput } from '../capture';

const dirs: string[] = [];

function workspace(): { works: string; config: string; ideas: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-cli-')));
    dirs.push(dir);
    // `--desk-root` pins the durable ideas root: left unset it resolves to the operator's
    // `~/kk-desk/ideas`, so `sync` would adopt their real vault into this throwaway store.
    return { works: join(dir, '.works'), config: join(dir, 'config.yaml'), ideas: join(dir, 'ideas') };
}

afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
    const capture = captureOutput();
    try {
        const code = await main(['node', 'test', ...args]);
        return { code, out: capture.read(), err: capture.readErr() };
    } finally {
        capture.restore();
    }
}

describe('kk desk surface', () => {
    it('registers every documented subcommand', () => {
        const desk = createProgram().commands.find((command) => command.name() === 'desk');
        expect(desk).toBeDefined();
        const names = (desk?.commands ?? []).map((command) => command.name()).sort();
        for (const verb of [
            'capture',
            'export',
            'freeze',
            'insights',
            'list',
            'produce',
            'publish',
            'quality',
            'revise',
            'style',
        ]) {
            expect(names).toContain(verb);
        }
    });

    it('captures, lists and exports with --json, and exits non-zero on a guard failure', async () => {
        const { works, config, ideas } = workspace();
        const common = ['--works-dir', works, '--desk-root', ideas, '--config', config, '--json'];

        const captured = await run(['desk', 'capture', '--title', 'An idea', ...common]);
        expect(captured.code).toBe(0);
        const item = (JSON.parse(captured.out) as { item: { id: string; title: string; body: string } }).item;
        expect(item.title).toBe('An idea');
        // A captur without `--body` starts from its output type's template (0513 R1/R3).
        expect(item.body.startsWith('# An idea')).toBe(true);
        expect(item.body).toContain('## Thesis / Core Angle');

        // An `image` capture uses the image template and records the format.
        const image = (
            await run([
                'desk',
                'capture',
                '--title',
                'A cover',
                '--type',
                'image',
                '--ref',
                'https://example.com/a',
                ...common,
            ])
        ).out;
        const imageItem = JSON.parse(image).item as { id: string; outputType: string; body: string; refsJson: string };
        expect(imageItem.outputType).toBe('image');
        expect(imageItem.body).toContain('Job: free');
        expect(JSON.parse(imageItem.refsJson)).toEqual([{ kind: 'url', url: 'https://example.com/a' }]);

        const listed = await run(['desk', 'list', ...common]);
        expect(listed.code).toBe(0);
        expect((JSON.parse(listed.out) as { items: unknown[] }).items).toHaveLength(2);
        const filtered = JSON.parse((await run(['desk', 'list', '--type', 'image', ...common])).out) as {
            items: { id: string }[];
        };
        expect(filtered.items.map((row) => row.id)).toEqual([imageItem.id]);
        const byStatus = JSON.parse((await run(['desk', 'list', '--status', 'idea', ...common])).out) as {
            items: unknown[];
        };
        expect(byStatus.items).toHaveLength(2);

        // `--item <slug>` resolves: the id is the default slug.
        const viaSlug = await run(['desk', 'export', '--item', item.id, ...common]);
        expect(viaSlug.code, viaSlug.err).toBe(0);

        // An empty body is the guard: export refuses with exit 1 and names the reason.
        const empty = (await run(['desk', 'capture', '--title', 'Empty', '--body', '', ...common])).out;
        const emptyItem = JSON.parse(empty).item as { id: string };
        const refused = await run(['desk', 'export', '--item', emptyItem.id, ...common]);
        expect(refused.code).toBe(1);
        expect(refused.err).toContain('no article');

        // Freeze also refuses: there is nothing to freeze.
        const freeze = await run(['desk', 'freeze', '--item', emptyItem.id, ...common]);
        expect(freeze.code).toBe(1);

        // `sync` is idempotent against the durable Markdown the mutations wrote.
        const synced = JSON.parse((await run(['desk', 'sync', ...common])).out) as { scanned: number; pruned: number };
        expect(synced.scanned).toBe(3);
        expect(synced.pruned).toBe(0);

        // `delete` removes the item and its Markdown file.
        const deleted = await run(['desk', 'delete', '--item', imageItem.id, ...common]);
        expect(deleted.code, deleted.err).toBe(0);
        expect(JSON.parse((await run(['desk', 'list', ...common])).out).items).toHaveLength(2);
        const missing = await run(['desk', 'delete', '--item', imageItem.id, ...common]);
        expect(missing.code).toBe(1);
    });

    it('manages style cards and writing rules, and reports usage errors non-zero', async () => {
        const { works, config } = workspace();
        const common = ['--works-dir', works, '--config', config, '--json'];

        const added = await run([
            'desk',
            'style',
            'add',
            '--name',
            'Mine',
            '--tone',
            'dry',
            '--directive',
            'short sentences',
            ...common,
        ]);
        expect(added.code).toBe(0);
        const styles = (JSON.parse(added.out) as { styles: { id: string }[] }).styles;
        expect(styles.some((card) => card.id === 'custom-mine')).toBe(true);

        const listed = await run(['desk', 'style', 'list', ...common]);
        expect((JSON.parse(listed.out) as { styles: unknown[] }).styles.length).toBeGreaterThan(12);

        const rule = await run([
            'desk',
            'insights',
            'rule',
            '--id',
            'r1',
            '--text',
            'avoid em dashes',
            '--activate',
            ...common,
        ]);
        expect(rule.code).toBe(0);
        expect((JSON.parse(rule.out) as { rules: { active: boolean }[] }).rules[0]?.active).toBe(true);

        const learn = await run(['desk', 'insights', 'learn', ...common]);
        expect(learn.code).toBe(0);

        // A capture with neither --url nor --title is a usage failure.
        const usage = await run(['desk', 'capture', ...common]);
        expect(usage.code).toBe(1);
        expect(usage.err).toContain('--url or --title');
    });

    it('gates the cutover on readiness and previews a legacy migration without writing', async () => {
        const { works, config } = workspace();
        const project = dirname(works);
        const common = ['--works-dir', works, '--config', config, '--json'];

        // No acceptance evidence and no live corpus in the temp project: the gate must refuse.
        const readiness = await run(['desk', 'readiness', '--project', project, ...common]);
        expect(readiness.code).toBe(1);
        expect(readiness.err).toContain('cutover refused');

        // A legacy workspace: the dry run reports it and writes nothing.
        mkdirSync(join(works, 'kk-article-generate', 'legacy-one'), { recursive: true });
        writeFileSync(
            join(works, 'kk-article-generate', 'legacy-one', '3-draft-draft-article.md'),
            '# Legacy\n\nbody\n',
        );
        const dry = await run(['desk', 'migrate-itc', ...common]);
        expect(dry.code).toBe(0);
        expect((JSON.parse(dry.out) as { dryRun: boolean }).dryRun).toBe(true);
        const listed = await run(['desk', 'list', ...common]);
        expect((JSON.parse(listed.out) as { items: unknown[] }).items).toHaveLength(0);

        const applied = await run(['desk', 'migrate-itc', '--apply', ...common]);
        expect(applied.code).toBe(0);
        expect((JSON.parse(applied.out) as { imported: string[] }).imported).toEqual(['legacy-one']);
        const after = await run(['desk', 'list', ...common]);
        expect((JSON.parse(after.out) as { items: unknown[] }).items).toHaveLength(1);
    }, 30_000);

    it('syncs an account through the importer and reports unavailability as data', async () => {
        const { works, config } = workspace();
        const common = ['--works-dir', works, '--config', config, '--json'];
        const sync = await run(['desk', 'insights', 'sync', '--platform', 'xhs', '--handle', 'robin', ...common]);
        expect(sync.code).toBe(0);
        expect(JSON.parse(sync.out)).toMatchObject({ available: false, inserted: 0 });

        // The legacy alias resolves to the canonical id, and the readback source is named.
        const legacy = await run(['desk', 'insights', 'sync', '--platform', 'wechat', '--handle', 'robin', ...common]);
        expect(legacy.code).toBe(0);
        const legacyOut = JSON.parse(legacy.out) as { platform: string; available: boolean; reason: string };
        expect(legacyOut).toMatchObject({ platform: 'wechatmp', available: false });
        expect(legacyOut.reason).toContain('readback.json');
        const invalid = await run([
            'desk',
            'insights',
            'sync',
            '--platform',
            'Not An Id',
            '--handle',
            'robin',
            ...common,
        ]);
        expect(invalid.code).toBe(1);
        expect(invalid.err).toContain('kk.desk.platform.invalid');

        const badCli = await run([
            'desk',
            'insights',
            'sync',
            '--platform',
            'xhs',
            '--handle',
            'robin',
            '--importer',
            'external-cli',
            ...common,
        ]);
        expect(badCli.code).toBe(1);
        expect(badCli.err).toContain('--bin');

        const badShots = await run(['desk', 'produce', '--item', 'x', '--shots', '3', ...common]);
        expect(badShots.code).toBe(1);
        expect(badShots.err).toContain('--mode script-storyboard');
    });

    it('runs a batch Bot Fetch with --all and fails loud when targets are missing', async () => {
        const { works, config, ideas } = workspace();
        const common = ['--works-dir', works, '--desk-root', ideas, '--config', config, '--json'];

        const missing = await run(['desk', 'insights', 'sync', ...common]);
        expect(missing.code).toBe(1);
        expect(missing.err).toContain('--all');

        const mixed = await run(['desk', 'insights', 'sync', '--all', '--platform', 'xhs', ...common]);
        expect(mixed.code).toBe(1);

        const badAll = await run(['desk', 'insights', 'sync', '--all', '--importer', 'external-cli', ...common]);
        expect(badAll.code).toBe(1);
        expect(badAll.err).toContain('drop --all');

        const all = await run(['desk', 'insights', 'sync', '--all', ...common]);
        expect(all.code).toBe(0);
        const batch = JSON.parse(all.out) as {
            runId: string;
            status: string;
            results: unknown[];
            artifactDir: string;
        };
        expect(batch.status).toBe('succeeded');
        expect(batch.results).toEqual([]);
        expect(batch.runId.startsWith('readback-')).toBe(true);
        expect(batch.artifactDir.endsWith(join('kk-desk', 'readback-runs', batch.runId))).toBe(true);
        expect(existsSync(join(batch.artifactDir, 'run.json'))).toBe(true);
    });

    it('imports an insights CSV from stdin', async () => {
        const { works, config } = workspace();
        const csv = join(realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-csv-'))), 'm.csv');
        dirs.push(join(csv, '..'));
        await Bun.write(csv, 'platform,day,views,likes,comments,shares\nxhs,2026-12-06,10,1,0,0\n');
        const result = await run([
            'desk',
            'insights',
            'import',
            '--csv',
            csv,
            '--works-dir',
            works,
            '--config',
            config,
            '--json',
        ]);
        expect(result.code).toBe(0);
        expect((JSON.parse(result.out) as { imported: number }).imported).toBe(1);

        const blocked = await run([
            'desk',
            'capture',
            '--url',
            'http://127.0.0.1/secret',
            '--works-dir',
            works,
            '--config',
            config,
            '--json',
        ]);
        expect(blocked.code).toBe(1);
        expect(blocked.err).toContain('kk.desk.url.blocked');
    });
});
