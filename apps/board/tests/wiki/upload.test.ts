import { describe, expect, test } from 'bun:test';
import { inferUploadKind, uploadWikiFile, WIKI_UPLOAD_MAX_BYTES, WikiUploadError } from '../../src/wiki/upload';

describe('board wiki upload helper (task 0485)', () => {
    test('infers supported upload kinds and rejects unsupported extensions or oversize files', async () => {
        expect(inferUploadKind('notes.md')).toBe('text');
        expect(inferUploadKind('scan.pdf')).toBe('pdf');
        expect(inferUploadKind('photo.jpeg')).toBe('image');
        expect(inferUploadKind('clip.wav')).toBe('audio');
        expect(inferUploadKind('archive.zip')).toBeUndefined();

        const badFile = new File(['hello'], 'archive.zip', { type: 'application/zip' });
        await expect(uploadWikiFile('main', badFile)).rejects.toBeInstanceOf(WikiUploadError);

        const bigFile = new File([new Uint8Array(1)], 'huge.txt');
        Object.defineProperty(bigFile, 'size', { value: WIKI_UPLOAD_MAX_BYTES + 1 });
        await expect(uploadWikiFile('main', bigFile)).rejects.toThrow(/1\.\./);
    });
});
