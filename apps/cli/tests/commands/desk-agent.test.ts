/**
 * `kk desk` model-bearing verbs against a STUBBED agent (task 0496 R3).
 *
 * The verbs shell `spur agent run <skill> --prompt …`; this suite points `--agent-bin` at a tiny
 * script that answers the documented JSON contracts, so the whole CLI path — prompt composition,
 * JSON extraction, engine call, store write, `--json` envelope — runs for real without a provider.
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../src/main';
import { captureOutput } from '../capture';

const dirs: string[] = [];

function workspace(): { dir: string; works: string; config: string; bin: string; png: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-agent-')));
    dirs.push(dir);
    const png = join(dir, 'figure.png');
    writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));
    const bin = join(dir, 'fake-spur');
    writeFileSync(
        bin,
        `#!/usr/bin/env bun
const args = process.argv.slice(2);
if (args[0] === 'workflow') {
    console.log(JSON.stringify({ runId: 'wf-run-1', status: 'launched' }));
    process.exit(0);
}
const prompt = args[args.indexOf('--prompt') + 1] ?? '';
const answer = prompt.includes('Produce ONE article plan')
    ? { title: 'Stub title', coverText: 'cover', facts: ['a', 'b', 'c'], outline: ['One', 'Two', 'Three'], cover: 'lamp', images: [{ anchor: 'One', caption: 'cap', prompt: 'a cable' }] }
    : prompt.includes('Draft the section')
      ? \`Body of \${(prompt.match(/Draft the section "([^"]+)"/) ?? [])[1] ?? '?'} — a single claim.\`
      : prompt.includes('Revise the article surgically')
        ? { patches: [{ find: 'Body of One — a single claim.', replace: 'Body of One — a checked claim.' }] }
        : prompt.includes('Extract a reusable style card')
          ? { name: 'Stub Voice', tone: 'dry', directives: ['no preamble'] }
          : prompt.includes('Translate this article')
            ? { title: 'Stub title', body: 'Translated body' }
            : prompt.includes('Judge this article')
              ? { verdict: 'PASS', findings: [] }
              : prompt.includes('Render one figure')
                ? { path: ${JSON.stringify(png)} }
                : { ok: true };
console.log(JSON.stringify(answer));
`,
    );
    chmodSync(bin, 0o755);
    return { dir, works: join(dir, '.works'), config: join(dir, 'config.yaml'), bin, png };
}

// Images bypass the agent: the desk shells `kk executor run image-gen` (agent.ts
// `runImageGenExecutor`). A stub `kk` first on PATH answers its frozen `--out` envelope, so the suite
// never reaches a real (paid, quota-bound) image provider.
const originalPath = process.env.PATH;
beforeAll(() => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-image-')));
    dirs.push(dir);
    const png = join(dir, 'figure.png');
    writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));
    const kk = join(dir, 'kk');
    writeFileSync(
        kk,
        `#!/usr/bin/env bun
const args = process.argv.slice(2);
await Bun.write(args[args.indexOf('--out') + 1], JSON.stringify({ metadata: { images: [{ path: ${JSON.stringify(png)} }] } }));
`,
    );
    chmodSync(kk, 0o755);
    process.env.PATH = `${dir}:${originalPath ?? ''}`;
});

afterAll(() => {
    process.env.PATH = originalPath;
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

describe('kk desk with a stubbed agent', () => {
    it('captures, produces (plan then draft), revises, gates, freezes, publishes and exports', async () => {
        const { works, config, bin } = workspace();
        const common = ['--works-dir', works, '--config', config, '--json'];
        // `--agent-bin` is declared only by the model-bearing verbs.
        const agent = ['--agent-bin', bin];

        const captured = await run(['desk', 'capture', '--title', 'Agent item', ...common]);
        expect(captured.code).toBe(0);
        const item = (JSON.parse(captured.out) as { item: { id: string } }).item;

        const planned = await run(['desk', 'produce', '--item', item.id, '--stage', 'plan', ...common, ...agent]);
        expect(planned.code).toBe(0);
        expect((JSON.parse(planned.out) as { plan: { title: string } }).plan.title).toBe('Stub title');

        const drafted = await run(['desk', 'produce', '--item', item.id, '--stage', 'draft', ...common, ...agent]);
        expect(drafted.code, drafted.err).toBe(0);
        expect((JSON.parse(drafted.out) as { images: unknown[] }).images).toHaveLength(1);

        const revised = await run(['desk', 'revise', '--item', item.id, '--message', 'tighten', ...common, ...agent]);
        expect(revised.code).toBe(0);
        expect(JSON.parse(revised.out), revised.err).toMatchObject({ applied: true });

        const style = await run(['desk', 'style', 'extract', '--sample', 'my prose', ...common, ...agent]);
        expect(style.code).toBe(0);

        const quality = await run(['desk', 'quality', '--item', item.id, ...common, ...agent]);
        expect(quality.code).toBe(0);
        expect((JSON.parse(quality.out) as { status: string }).status).toBe('pass');

        const frozen = await run(['desk', 'freeze', '--item', item.id, '--locale', 'en', ...common, ...agent]);
        expect(frozen.code).toBe(0);
        expect(Object.keys((JSON.parse(frozen.out) as { variants: Record<string, string> }).variants)).toContain(
            'en-article',
        );

        const published = await run(['desk', 'publish', '--item', item.id, ...common, ...agent]);
        expect(published.code).toBe(0);
        expect((JSON.parse(published.out) as { runId: string }).runId).toBe('wf-run-1');

        const exported = await run(['desk', 'export', '--item', item.id, ...common]);
        expect(exported.code).toBe(0);

        // An unknown style card is a refusal, not a silent default.
        const badStyle = await run(['desk', 'produce', '--item', item.id, '--style', 'nope', ...common, ...agent]);
        expect(badStyle.code).toBe(1);
        expect(badStyle.err).toContain('unknown style card');
    }, 60_000);

    it('refuses a bad stage and a publish without a frozen bundle', async () => {
        const { works, config, bin } = workspace();
        const common = ['--works-dir', works, '--config', config, '--json'];
        const captured = await run(['desk', 'capture', '--title', 'No bundle', ...common]);
        const item = (JSON.parse(captured.out) as { item: { id: string } }).item;

        const badStage = await run([
            'desk',
            'produce',
            '--item',
            item.id,
            '--stage',
            'nope',
            ...common,
            '--agent-bin',
            bin,
        ]);
        expect(badStage.code).toBe(1);

        const publish = await run(['desk', 'publish', '--item', item.id, ...common, '--agent-bin', bin]);
        expect(publish.code).toBe(1);
        expect(publish.err).toContain('no frozen bundle');
    }, 30_000);
});
