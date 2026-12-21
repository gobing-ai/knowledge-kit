import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWikiBoardReader, type WikiBoardVaultConfig } from '../../src/board/wiki';
import { createWikiBoardActions } from '../../src/board/wiki-actions';

const tempDirs: string[] = [];

function setupVault(): { vault: WikiBoardVaultConfig; dir: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-board-upload-')));
    tempDirs.push(dir);
    const root = join(dir, 'vault');
    const contentDir = join(root, 'content');
    mkdirSync(contentDir, { recursive: true });
    return { dir, vault: { id: 'main', name: 'Main Vault', root, contentDir } };
}

function sha256(buf: Uint8Array): string {
    return createHash('sha256').update(buf).digest('hex');
}

async function jsonOf<T>(res: Response | null): Promise<T> {
    expect(res).not.toBeNull();
    if (!res) throw new Error('Expected Response, got null');
    return (await res.json()) as T;
}

function makeUploadReq(
    vaultId: string,
    bytes: Uint8Array,
    headers: Record<string, string | undefined>,
    origin = 'http://127.0.0.1:4321',
): Request {
    const h = new Headers({
        'content-type': 'application/octet-stream',
        origin,
        'x-kk-action': '1',
        'x-kk-file-name': encodeURIComponent('note.md'),
        'x-kk-file-kind': 'text',
        'x-kk-file-size': String(bytes.byteLength),
        'x-kk-file-sha256': sha256(bytes),
    });
    for (const [k, v] of Object.entries(headers)) {
        if (v === undefined) h.delete(k);
        else h.set(k, v);
    }
    return new Request(`http://127.0.0.1:4321/api/wiki/vaults/${vaultId}/inbox/files`, {
        method: 'POST',
        headers: h,
        body: bytes,
    });
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

describe('wiki guarded file upload and capabilities (task 0485)', () => {
    test('file upload requires explicitly enabled actions before reading or launching', async () => {
        const { vault } = setupVault();
        for (const allowActions of [undefined, false]) {
            let launches = 0;
            const disabled = createWikiBoardActions({
                vaults: [vault],
                allowActions,
                onLaunchDigest: () => {
                    launches += 1;
                },
            });
            const response = await disabled.handleRequest(makeUploadReq('main', Buffer.from('private source'), {}));
            expect(response?.status).toBe(403);
            expect(launches).toBe(0);
            expect(existsSync(join(vault.root, '.kk/wiki/events.jsonl'))).toBe(false);
        }
    });
    test('aborting a stalled stream cancels its pending read and never acknowledges custody', async () => {
        const { vault } = setupVault();
        let launches = 0;
        let reads = 0;
        let cancelled = false;
        let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
        const abort = new AbortController();
        const bytes = Buffer.from('a valid complete file');
        const body = new ReadableStream<Uint8Array>(
            {
                start(controller) {
                    streamController = controller;
                },
                pull(controller) {
                    if (reads++ === 0) controller.enqueue(bytes.subarray(0, 2));
                    else setTimeout(() => abort.abort(), 0);
                },
                cancel() {
                    cancelled = true;
                },
            },
            { highWaterMark: 0 },
        );
        const actions = createWikiBoardActions({
            vaults: [vault],
            allowActions: true,
            onLaunchDigest: () => {
                launches += 1;
            },
        });
        const template = makeUploadReq('main', bytes, {});
        const pending = actions.handleRequest(
            new Request(template.url, {
                method: 'POST',
                headers: template.headers,
                body,
                signal: abort.signal,
            }),
        );
        try {
            const response = await Promise.race([pending, Bun.sleep(500).then(() => null)]);
            expect(response?.status).toBe(408);
            expect(cancelled).toBe(true);
            expect(launches).toBe(0);
            expect(existsSync(join(vault.root, '.kk', 'wiki', 'events.jsonl'))).toBe(false);
        } finally {
            try {
                streamController?.close();
            } catch {
                /* Already cancelled. */
            }
            await pending;
        }
    });

    test('GET capabilities returns per-kind status and budgets and caches probe', async () => {
        const { vault } = setupVault();
        let calls = 0;
        const reader = createWikiBoardReader({
            vaults: [vault],
            probeCapabilities: async () => {
                calls += 1;
                return {
                    text: { available: true },
                    pdf: { available: true },
                    image: { available: false, reason: 'capability.unavailable: tesseract' },
                    audio: { available: true },
                };
            },
        });

        const res1 = await reader.handleRequest(
            new Request('http://127.0.0.1:4321/api/wiki/vaults/main/inbox/capabilities'),
        );
        expect(res1?.status).toBe(200);
        const body1 = (await res1?.json()) as {
            kinds: Record<string, { available: boolean }>;
            budgets: { maxBytes: number; maxPages: number; maxMegapixels: number; maxAudioSec: number };
        };
        expect(body1.kinds.text?.available).toBe(true);
        expect(body1.kinds.image?.available).toBe(false);
        expect(body1.budgets.maxBytes).toBe(26214400);

        await reader.handleRequest(new Request('http://127.0.0.1:4321/api/wiki/vaults/main/inbox/capabilities'));
        expect(calls).toBe(1);
        const { appendWikiEvent } = await import('@gobing-ai/kk-wiki');
        await appendWikiEvent({
            vaultRoot: vault.root,
            event: {
                inputId: 'in_probe',
                kind: 'failed',
                data: { error: 'capability.unavailable: tesseract disappeared' },
            },
        });
        await reader.handleRequest(new Request('http://127.0.0.1:4321/api/wiki/vaults/main/inbox/capabilities'));
        expect(calls).toBe(2);
    });

    test('GET capabilities falls back to the stage probe when none is injected', async () => {
        const { vault } = setupVault();
        const reader = createWikiBoardReader({ vaults: [vault] });
        const res = await reader.handleRequest(
            new Request('http://127.0.0.1:4321/api/wiki/vaults/main/inbox/capabilities'),
        );
        expect(res?.status).toBe(200);
        const body = (await res?.json()) as { kinds: Record<string, { available: boolean }> };
        // Real probe or its fallback both answer every media kind.
        expect(Object.keys(body.kinds).sort()).toEqual(['audio', 'image', 'pdf', 'text']);
    });

    test('POST /inbox/files enforces guards, captures durable bytes, deduplicates, and serves attachment', async () => {
        const { vault } = setupVault();
        let launches = 0;
        const actions = createWikiBoardActions({
            vaults: [vault],
            allowActions: true,
            onLaunchDigest: async () => {
                launches += 1;
            },
        });
        const reader = createWikiBoardReader({ vaults: [vault] });

        const bytes = Buffer.from('# Guarded Upload\n\nBody.\n', 'utf8');

        // Missing Origin -> 403 wiki.origin.forbidden
        const noOriginReq = new Request('http://127.0.0.1:4321/api/wiki/vaults/main/inbox/files', {
            method: 'POST',
            headers: {
                'x-kk-action': '1',
                'x-kk-file-name': 'note.md',
                'x-kk-file-kind': 'text',
                'x-kk-file-size': String(bytes.byteLength),
                'x-kk-file-sha256': sha256(bytes),
            },
            body: bytes,
        });
        const noOriginRes = await actions.handleRequest(noOriginReq);
        expect(noOriginRes?.status).toBe(403);
        expect((await jsonOf<{ code: string }>(noOriginRes)).code).toBe('wiki.origin.forbidden');

        // Missing X-KK-Action -> 403 wiki.action.header
        const noActionRes = await actions.handleRequest(makeUploadReq('main', bytes, { 'x-kk-action': undefined }));
        expect(noActionRes?.status).toBe(403);
        expect((await jsonOf<{ code: string }>(noActionRes)).code).toBe('wiki.action.header');

        // Path traversal filename -> 400 wiki.upload.invalid
        const badNameRes = await actions.handleRequest(
            makeUploadReq('main', bytes, { 'x-kk-file-name': encodeURIComponent('../evil.md') }),
        );
        expect(badNameRes?.status).toBe(400);
        expect((await jsonOf<{ code: string }>(badNameRes)).code).toBe('wiki.upload.invalid');

        // Hash mismatch -> 422 wiki.upload.mismatch
        const badHashRes = await actions.handleRequest(
            makeUploadReq('main', bytes, { 'x-kk-file-sha256': '0'.repeat(64) }),
        );
        expect(badHashRes?.status).toBe(422);
        expect((await jsonOf<{ code: string }>(badHashRes)).code).toBe('wiki.upload.mismatch');

        // Signature mismatch (.pdf with text bytes) -> 415 wiki.upload.unsupported
        const badSigRes = await actions.handleRequest(
            makeUploadReq('main', bytes, { 'x-kk-file-name': 'fake.pdf', 'x-kk-file-kind': 'pdf' }),
        );
        expect(badSigRes?.status).toBe(415);
        expect((await jsonOf<{ code: string }>(badSigRes)).code).toBe('wiki.upload.unsupported');

        // No journal events should have been written by any refused request!
        expect(existsSync(join(vault.root, '.kk', 'wiki', 'events.jsonl'))).toBe(false);
        expect(launches).toBe(0);

        // Authorized upload -> 202
        const okRes = await actions.handleRequest(makeUploadReq('main', bytes, {}));
        expect(okRes?.status).toBe(202);
        const receipt = (await okRes?.json()) as {
            inputId: string;
            captureId: string;
            attemptId: string;
            status: string;
            duplicateOrigin: boolean;
        };
        expect(receipt.status).toBe('received');
        expect(receipt.duplicateOrigin).toBe(false);
        expect(
            readFileSync(join(vault.root, '.kk', 'wiki', 'inputs', receipt.inputId, receipt.captureId, 'original.bin')),
        ).toEqual(bytes);

        // Duplicate bytes -> same inputId, duplicateOrigin: true
        const dupRes = await actions.handleRequest(makeUploadReq('main', bytes, {}));
        expect(dupRes?.status).toBe(202);
        const dupReceipt = (await dupRes?.json()) as { inputId: string; duplicateOrigin: boolean };
        expect(dupReceipt.inputId).toBe(receipt.inputId);
        expect(dupReceipt.duplicateOrigin).toBe(true);

        // Original download -> attachment + nosniff
        const dlRes = await reader.handleRequest(
            new Request(
                `http://127.0.0.1:4321/api/wiki/vaults/main/inputs/${receipt.inputId}/captures/${receipt.captureId}/original`,
            ),
        );
        expect(dlRes?.status).toBe(200);
        expect(dlRes?.headers.get('content-disposition')).toContain('attachment;');
        expect(dlRes?.headers.get('x-content-type-options')).toBe('nosniff');
        expect(dlRes).not.toBeNull();
        if (dlRes) expect(Buffer.from(await dlRes.arrayBuffer())).toEqual(bytes);
    });

    test('records launch.failed event when onLaunchDigest rejects and allows retry', async () => {
        const { vault } = setupVault();
        let shouldFail = true;
        const actions = createWikiBoardActions({
            vaults: [vault],
            allowActions: true,
            onLaunchDigest: async () => {
                if (shouldFail) throw new Error('worker offline');
            },
        });
        const bytes = Buffer.from('# Launch Retry\n\nBody.\n', 'utf8');
        const res = await actions.handleRequest(makeUploadReq('main', bytes, {}));
        expect(res?.status).toBe(202);
        const { inputId } = await jsonOf<{ inputId: string }>(res);
        await new Promise((r) => setTimeout(r, 25));

        const lines = readFileSync(join(vault.root, '.kk', 'wiki', 'events.jsonl'), 'utf8')
            .trim()
            .split('\n');
        expect(lines.some((l) => l.includes('launch.failed: worker offline'))).toBe(true);

        shouldFail = false;
        const retryRes = await actions.handleRequest(
            new Request(`http://127.0.0.1:4321/api/wiki/vaults/main/inputs/${inputId}/retry`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
            }),
        );
        expect(retryRes?.status).toBe(202);
    });
});
