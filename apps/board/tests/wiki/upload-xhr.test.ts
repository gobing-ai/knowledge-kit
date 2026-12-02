import { expect, test } from 'bun:test';
import { uploadWikiFile } from '../../src/wiki/upload';

test('browser upload uses byte progress, cancellation and typed XHR failures', async () => {
    // Failure cases: synthetic endpoint-only progress, lost abort during hashing, network/timeout,
    // malformed JSON, and server refusals losing their machine-readable error.
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
    let mode = 'ok';
    let abort: AbortController;
    const requests: FakeRequest[] = [];
    class FakeRequest extends EventTarget {
        upload = new EventTarget();
        status = 202;
        timeout = 0;
        responseText = JSON.stringify({ inputId: 'in_1', captureId: 'cap_1', attemptId: 'att_1', status: 'received' });
        headers = new Map<string, string>();
        method = '';
        url = '';
        constructor() {
            super();
            requests.push(this);
        }
        open(method: string, url: string) {
            this.method = method;
            this.url = url;
        }
        setRequestHeader(name: string, value: string) {
            this.headers.set(name, value);
        }
        abort() {
            this.dispatchEvent(new Event('abort'));
        }
        send(body: unknown) {
            expect(body).toBeInstanceOf(File);
            if (mode === 'abort') {
                abort.abort();
                return;
            }
            if (mode === 'error' || mode === 'timeout') {
                this.dispatchEvent(new Event(mode));
                return;
            }
            for (const loaded of [2, 7, 10]) {
                this.upload.dispatchEvent(
                    Object.assign(new Event('progress'), { lengthComputable: true, loaded, total: 10 }),
                );
            }
            if (mode === 'invalid') this.responseText = 'not JSON';
            if (mode === 'denied') {
                this.status = 403;
                this.responseText = JSON.stringify({ code: 'wiki.upload.denied', message: 'refused' });
            }
            this.dispatchEvent(new Event('load'));
        }
    }
    Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, value: FakeRequest });
    try {
        const progress: number[] = [];
        const file = new File(['abcdefghij'], '中文.md');
        const receipt = await uploadWikiFile('main', file, { onProgress: (loaded) => progress.push(loaded) });
        expect(receipt.inputId).toBe('in_1');
        expect(progress).toContain(2);
        expect(progress).toContain(7);
        expect(requests[0]?.method).toBe('POST');
        expect(requests[0]?.url).toBe('/api/modules/kk-wiki/api/wiki/vaults/main/inbox/files');
        expect(requests[0]?.headers.get('X-KK-File-Name')).toBe(encodeURIComponent('中文.md'));
        expect(requests[0]?.headers.get('X-KK-File-Sha256')).toMatch(/^[a-f0-9]{64}$/);
        for (const failure of ['error', 'timeout', 'invalid', 'denied', 'abort']) {
            mode = failure;
            abort = new AbortController();
            await expect(uploadWikiFile('main', file, { signal: abort.signal })).rejects.toMatchObject({
                code:
                    failure === 'abort'
                        ? 'wiki.upload.aborted'
                        : failure === 'denied'
                          ? 'wiki.upload.denied'
                          : failure === 'timeout'
                            ? 'wiki.upload.deadline'
                            : failure === 'invalid'
                              ? 'wiki.upload.failed'
                              : 'wiki.upload.network',
            });
        }
        const hashingAbort = new AbortController();
        const duringHash = new File(['abcdefghij'], 'note.txt');
        Object.defineProperty(duringHash, 'arrayBuffer', {
            value: async () => {
                hashingAbort.abort();
                return new TextEncoder().encode('abcdefghij').buffer;
            },
        });
        const count = requests.length;
        await expect(uploadWikiFile('main', duringHash, { signal: hashingAbort.signal })).rejects.toMatchObject({
            code: 'wiki.upload.aborted',
        });
        expect(requests.length).toBe(count);
    } finally {
        if (previous) Object.defineProperty(globalThis, 'XMLHttpRequest', previous);
        else Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
    }
});
