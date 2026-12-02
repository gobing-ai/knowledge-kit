import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWikiEvents, reduceWikiInputs, validateWikiProposal } from '@gobing-ai/kk-wiki';
import { chromium } from 'playwright';
import { runWikiNormalizeStage } from '../../../plugins/kk/scripts/wiki-normalize-stages';
import { createWikiBoardReader } from '../src/board/wiki';
import { createWikiBoardActions } from '../src/board/wiki-actions';

// Failure list: gateway prefix lost; unknown/missing capability permitted; upload progress faked;
// cancellation acknowledged; asynchronous proposal never appears; original lost; content applied before acceptance.
test('guarded browser file intake retains originals, polls review, reports progress and applies only on Accept', async () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-upload-browser-')));
    const root = join(scratch, 'vault');
    const contentDir = join(root, 'content');
    mkdirSync(contentDir, { recursive: true });
    const vaults = [{ id: 'main', name: 'Main', root, contentDir }];
    const build = await Bun.build({
        entrypoints: [join(import.meta.dir, '../../board/tests/fixtures/wiki-graph-host.tsx')],
        target: 'browser',
        format: 'esm',
        define: { 'process.env.NODE_ENV': '"production"' },
    });
    expect(build.success).toBe(true);
    const bundle = await (
        build.outputs[0] ??
        (() => {
            throw new Error('host bundle missing');
        })()
    ).text();
    let releaseProbe!: () => void;
    const probeReady = new Promise<void>((resolve) => {
        releaseProbe = resolve;
    });
    let origin = '';
    let launches = 0;
    let failLaunch = false;
    const reader = createWikiBoardReader({
        vaults,
        probeCapabilities: async () => {
            await probeReady;
            return {
                text: { available: true },
                pdf: { available: true },
                image: { available: true },
                audio: { available: false, reason: 'capability.unavailable: fixture has no audio model' },
            };
        },
    });
    const actions = createWikiBoardActions({
        vaults,
        allowActions: true,
        onLaunchDigest: async (inputId) => {
            launches += 1;
            if (failLaunch) throw new Error('fixture recognizer unavailable');
            await Bun.sleep(500);
            await runWikiNormalizeStage([root, inputId]);
            const record = reduceWikiInputs((await readWikiEvents(root)).events).get(inputId);
            if (!record?.latestSnapshotId) throw new Error('normalization snapshot missing');
            const snapshotId = record.latestSnapshotId;
            const normalized = JSON.parse(readFileSync(join(root, 'raw', 'file', `${snapshotId}.json`), 'utf8')) as {
                text: string;
            };
            const result = await validateWikiProposal({
                vaultRoot: root,
                contentDir,
                proposal: {
                    version: 1,
                    proposalId: `prop_${launches}`,
                    inputId,
                    snapshotId,
                    attemptId: `att_review${launches}`,
                    createdAt: new Date().toISOString(),
                    changes: [
                        {
                            path: normalized.text === 'retry source' ? 'concepts/retry.md' : 'concepts/upload.md',
                            preimageSha256: null,
                            content: `---\ntitle: Uploaded evidence\ntype: concept\nsources:\n  - raw/file/${snapshotId}.md\n---\n\n${normalized.text}`,
                            sourceLocators: [`raw/file/${snapshotId}.md#line=1-1`],
                        },
                    ],
                },
            });
            if (!result.valid) throw new Error(result.errors.join('; '));
        },
    });
    const prefix = '/p/i4';
    const apiRoot = `${prefix}/api/modules/kk-wiki`;
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === `${prefix}/board/wiki/`)
                return new Response(
                    '<style>pre{white-space:pre-wrap;max-height:250px;overflow:auto}body{font-family:system-ui}button{margin:4px}</style><div id="root"></div><script type="module" src="/host.js"></script>',
                    {
                        headers: { 'content-type': 'text/html' },
                    },
                );
            if (url.pathname === '/host.js')
                return new Response(bundle, { headers: { 'content-type': 'text/javascript' } });
            if (!url.pathname.startsWith(apiRoot)) return new Response('not found', { status: 404 });
            url.pathname = url.pathname.slice(apiRoot.length);
            const forwarded = new Request(url.href, {
                method: request.method,
                headers: request.headers,
                body: request.body,
                signal: request.signal,
            });
            return (
                (await actions.handleRequest(forwarded)) ??
                (await reader.handleRequest(forwarded)) ??
                new Response('not found', { status: 404 })
            );
        },
    });
    origin = `http://127.0.0.1:${server.port}`;
    const browser = await chromium.launch();
    const page = await browser.newPage();
    try {
        const artifactDir =
            process.env.KK_UPDATE_BOARD_EVIDENCE === '1'
                ? join(import.meta.dir, '../../board/tests/artifacts/wiki-upload')
                : join(scratch, 'evidence');
        mkdirSync(artifactDir, { recursive: true });
        await page.goto(`${origin}${prefix}/board/wiki/`);
        const source = Buffer.from(`${'a'.repeat(63)}中文 evidence\n${'source text '.repeat(70_000)}`);
        await page
            .getByLabel('File', { exact: true })
            .setInputFiles({ name: '证据.md', mimeType: 'text/markdown', buffer: source });
        expect(await page.getByRole('button', { name: 'Upload File', exact: true }).isDisabled()).toBe(true);
        releaseProbe();
        await page.getByText('text: ready', { exact: false }).waitFor();
        await page
            .getByLabel('File', { exact: true })
            .setInputFiles({ name: 'audio.wav', mimeType: 'audio/wav', buffer: Buffer.from('RIFF') });
        expect(await page.getByRole('button', { name: 'Upload File', exact: true }).isDisabled()).toBe(true);
        await page
            .getByLabel('File', { exact: true })
            .setInputFiles({ name: '证据.md', mimeType: 'text/markdown', buffer: source });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: 128 * 1024,
        });
        await page.evaluate(`(() => {
            const values = [];
            Reflect.set(window, 'uploadSamples', values);
            new MutationObserver(() => {
                const progress = document.querySelector('progress');
                if (progress) values.push(progress.value);
            }).observe(document.body, { subtree: true, attributes: true, childList: true });
        })()`);
        await page.getByRole('button', { name: 'Upload File', exact: true }).click();
        await page.getByRole('button', { name: 'Review proposal' }).waitFor({ timeout: 25_000 });
        const samples = await page.evaluate<number[]>("Reflect.get(window, 'uploadSamples')");
        expect(samples.some((value) => value > 0 && value < source.length)).toBe(true);
        expect(existsSync(join(contentDir, 'concepts/upload.md'))).toBe(false);
        const download = await page.getByRole('link', { name: 'Download original' }).getAttribute('href');
        const original = await fetch(
            new URL(
                download ??
                    (() => {
                        throw new Error('original link missing');
                    })(),
                origin,
            ),
        );
        expect(original.headers.get('x-content-type-options')).toBe('nosniff');
        expect(Buffer.from(await original.arrayBuffer())).toEqual(source);
        await page.getByRole('button', { name: 'Review proposal' }).click();
        await page.getByRole('region', { name: 'Proposal review' }).waitFor();
        expect(await page.getByRole('region', { name: 'Proposal review' }).textContent()).toContain('#line=1-1');
        expect(existsSync(join(contentDir, 'concepts/upload.md'))).toBe(false);
        await page
            .getByRole('region', { name: 'Proposal review' })
            .screenshot({ path: join(artifactDir, 'review.png') });
        await page.getByRole('button', { name: 'Accept', exact: true }).click();
        await page.getByText('completed', { exact: true }).waitFor();
        const applied = readFileSync(join(contentDir, 'concepts/upload.md'), 'utf8');
        expect(applied).toContain('中文 evidence');

        const captured = reduceWikiInputs((await readWikiEvents(root)).events);
        const countBefore = captured.size;
        await page
            .getByLabel('File', { exact: true })
            .setInputFiles({ name: 'cancel.txt', mimeType: 'text/plain', buffer: Buffer.alloc(2 * 1024 * 1024, 97) });
        await page.getByRole('button', { name: 'Upload File', exact: true }).click();
        await page.waitForFunction(
            "(() => { const p = document.querySelector('progress'); return p && p.value > 0 && p.value < p.max; })()",
        );
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        await page.getByText('Upload cancelled', { exact: false }).waitFor();
        await Bun.sleep(200);
        expect(reduceWikiInputs((await readWikiEvents(root)).events).size).toBe(countBefore);
        failLaunch = true;
        await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: -1,
        });
        await page
            .getByLabel('File', { exact: true })
            .setInputFiles({ name: 'retry.txt', mimeType: 'text/plain', buffer: Buffer.from('retry source') });
        await page.getByRole('button', { name: 'Upload File', exact: true }).click();
        const failed = page.locator('[data-input-id]').filter({ hasText: 'retry.txt' });
        await failed.getByText('launch.failed:', { exact: false }).waitFor({ timeout: 15_000 });
        failLaunch = false;
        await failed.getByRole('button', { name: 'Retry', exact: true }).click();
        await failed.getByRole('button', { name: 'Review proposal' }).waitFor({ timeout: 15_000 });
        writeFileSync(
            join(artifactDir, 'intake.json'),
            `${JSON.stringify(
                {
                    schema: 'kk.wiki-upload.evidence/v1',
                    originalSha256: createHash('sha256').update(source).digest('hex'),
                    bytes: source.length,
                    intermediateProgressObserved: samples.some((value) => value > 0 && value < source.length),
                    sourceLocatorsReviewed: true,
                    appliedOnlyAfterAccept: true,
                    cancellationAcknowledged: false,
                    failedLaunchRetried: true,
                    gatewayPrefix: prefix,
                },
                null,
                2,
            )}\n`,
        );
    } finally {
        releaseProbe();
        await browser.close();
        server.stop(true);
        rmSync(scratch, { recursive: true, force: true });
    }
}, 90_000);
