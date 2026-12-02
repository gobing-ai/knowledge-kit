import { describe, expect, test } from 'bun:test';
import {
    inferUploadKind,
    moduleApiRoot,
    sha256HexFile,
    uploadWikiFile,
    WIKI_UPLOAD_MAX_BYTES,
    WikiUploadError,
} from '../../src/wiki/upload';

describe('board wiki upload helper (task 0485)', () => {
    test('infers supported upload kinds and rejects unsupported extensions or oversize files', async () => {
        expect(inferUploadKind('notes.md')).toBe('text');
        expect(inferUploadKind('scan.pdf')).toBe('pdf');
        expect(inferUploadKind('photo.jpeg')).toBe('image');
        expect(inferUploadKind('clip.wav')).toBe('audio');
        expect(inferUploadKind('archive.zip')).toBeUndefined();
        expect(moduleApiRoot()).toBe('/api/modules/kk-wiki');

        const badFile = new File(['hello'], 'archive.zip', { type: 'application/zip' });
        await expect(uploadWikiFile('main', badFile)).rejects.toBeInstanceOf(WikiUploadError);

        const bigFile = new File([new Uint8Array(1)], 'huge.txt');
        Object.defineProperty(bigFile, 'size', { value: WIKI_UPLOAD_MAX_BYTES + 1 });
        await expect(uploadWikiFile('main', bigFile)).rejects.toThrow(/1\.\./);
    });

    test('hashes and uploads a file through the injected transport and surfaces failures', async () => {
        const file = new File(['hello wiki'], 'notes.md', { type: 'text/markdown' });
        const digest = await sha256HexFile(file);
        expect(digest).toMatch(/^[0-9a-f]{64}$/);

        const progress: [number, number][] = [];
        let capturedUrl = '';
        let capturedSha = '';
        const okTransport = (async (input: string | URL | Request, init?: RequestInit) => {
            capturedUrl = String(input);
            const headers = init?.headers as Record<string, string>;
            capturedSha = headers['X-KK-File-Sha256'] ?? '';
            return new Response(
                JSON.stringify({
                    inputId: 'in_1',
                    captureId: 'cap_1',
                    attemptId: 'att_1',
                    status: 'received',
                    duplicateOrigin: false,
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
        }) as unknown as typeof fetch;

        const receipt = await uploadWikiFile('main', file, {
            transport: okTransport,
            onProgress: (loaded, total) => progress.push([loaded, total]),
        });
        expect(receipt).toEqual({
            inputId: 'in_1',
            captureId: 'cap_1',
            attemptId: 'att_1',
            status: 'received',
            duplicateOrigin: false,
        });
        expect(capturedUrl).toBe('/api/modules/kk-wiki/api/wiki/vaults/main/inbox/files');
        expect(capturedSha).toBe(digest);
        expect(progress).toEqual([
            [0, file.size],
            [file.size, file.size],
        ]);

        const aborted = new AbortController();
        aborted.abort();
        await expect(uploadWikiFile('main', file, { signal: aborted.signal, transport: okTransport })).rejects.toThrow(
            /cancelled/,
        );

        const failTransport = (async () =>
            new Response(JSON.stringify({ code: 'wiki.upload.denied', message: 'denied' }), {
                status: 403,
            })) as unknown as typeof fetch;
        await expect(uploadWikiFile('main', file, { transport: failTransport })).rejects.toThrow(/denied/);

        const errTransport = (async () => {
            throw new DOMException('aborted', 'AbortError');
        }) as unknown as typeof fetch;
        await expect(uploadWikiFile('main', file, { transport: errTransport })).rejects.toThrow(/cancelled/);
    });
});
