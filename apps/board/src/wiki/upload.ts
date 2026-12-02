import { boardBasePath } from '../shared/api';

/** Resolve the gateway-aware API root URL for the native `kk-wiki` Board module. */
export function moduleApiRoot(): string {
    if (typeof window === 'undefined') return '/api/modules/kk-wiki';
    const base = boardBasePath(window.location.pathname);
    return `${window.location.origin}${base}/api/modules/kk-wiki`;
}

/** Maximum accepted file upload size in bytes (25 MiB). */
export const WIKI_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

/** Supported wiki inbox file upload media kinds. */
export type WikiUploadKind = 'text' | 'pdf' | 'image' | 'audio';

/** Structured error thrown when a wiki file upload fails validation, transport, or server checks. */
export class WikiUploadError extends Error {
    readonly code: string;
    readonly status: number;

    constructor(code: string, message: string, status = 0) {
        super(message);
        this.code = code;
        this.status = status;
    }
}

/** Receipt returned by the wiki inbox upload endpoint after capturing a file. */
export interface WikiUploadReceipt {
    inputId: string;
    captureId: string;
    attemptId: string;
    status: string;
    duplicateOrigin: boolean;
}

/** Infer the supported wiki upload media kind from a filename extension. */
export function inferUploadKind(filename: string): WikiUploadKind | undefined {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text';
    if (lower.endsWith('.pdf')) return 'pdf';
    if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image';
    if (lower.endsWith('.wav') || lower.endsWith('.mp3')) return 'audio';
    return undefined;
}

/** Compute the lowercase hexadecimal SHA-256 digest of a browser `File`. */
export async function sha256HexFile(file: File): Promise<string> {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Validate, hash, and POST a file to a vault's wiki inbox upload endpoint. */
export async function uploadWikiFile(
    vaultId: string,
    file: File,
    options: {
        onProgress?: (loaded: number, total: number) => void;
        signal?: AbortSignal;
        transport?: typeof fetch;
    } = {},
): Promise<WikiUploadReceipt> {
    if (file.size < 1 || file.size > WIKI_UPLOAD_MAX_BYTES) {
        throw new WikiUploadError('wiki.upload.too_large', `File must be 1..${WIKI_UPLOAD_MAX_BYTES} bytes`);
    }
    const kind = inferUploadKind(file.name);
    if (kind === undefined) {
        throw new WikiUploadError('wiki.upload.unsupported', `Unsupported file extension '${file.name}'`);
    }
    if (options.signal?.aborted) {
        throw new WikiUploadError('wiki.upload.aborted', 'Upload cancelled');
    }

    const sha256 = await sha256HexFile(file);
    if (options.signal?.aborted) throw new WikiUploadError('wiki.upload.aborted', 'Upload cancelled');
    const url = `${moduleApiRoot()}/api/wiki/vaults/${encodeURIComponent(vaultId)}/inbox/files`;
    options.onProgress?.(0, file.size);

    let res: Response;
    try {
        const headers = {
            'Content-Type': 'application/octet-stream',
            'X-KK-Action': '1',
            'X-KK-File-Name': encodeURIComponent(file.name),
            'X-KK-File-Kind': kind,
            'X-KK-File-Size': String(file.size),
            'X-KK-File-Sha256': sha256,
        };
        res = options.transport
            ? await options.transport(url, {
                  method: 'POST',
                  signal: options.signal,
                  headers,
                  body: file,
              })
            : await new Promise<Response>((resolve, reject) => {
                  const xhr = new XMLHttpRequest();
                  const cancel = () => xhr.abort();
                  const finish = (error?: WikiUploadError) => {
                      options.signal?.removeEventListener('abort', cancel);
                      if (error) reject(error);
                      else resolve(new Response(xhr.responseText || null, { status: xhr.status }));
                  };
                  xhr.open('POST', url);
                  xhr.timeout = 120_000;
                  for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
                  xhr.upload.addEventListener('progress', (event) => {
                      if (event.lengthComputable) options.onProgress?.(event.loaded, event.total);
                  });
                  xhr.addEventListener('load', () => finish());
                  xhr.addEventListener('error', () =>
                      finish(new WikiUploadError('wiki.upload.network', 'Upload connection failed')),
                  );
                  xhr.addEventListener('timeout', () =>
                      finish(new WikiUploadError('wiki.upload.deadline', 'Upload timed out')),
                  );
                  xhr.addEventListener('abort', () =>
                      finish(new WikiUploadError('wiki.upload.aborted', 'Upload cancelled')),
                  );
                  options.signal?.addEventListener('abort', cancel, { once: true });
                  xhr.send(file);
              });
    } catch (err) {
        if (err instanceof WikiUploadError) throw err;
        if (err instanceof DOMException && err.name === 'AbortError') {
            throw new WikiUploadError('wiki.upload.aborted', 'Upload cancelled', 0);
        }
        throw new WikiUploadError('wiki.upload.network', err instanceof Error ? err.message : String(err), 0);
    }

    let body: { code?: string; message?: string } & Partial<WikiUploadReceipt> = {};
    try {
        body = (await res.json()) as typeof body;
    } catch {
        // Non-JSON response.
    }
    if (res.ok && body.inputId && body.captureId && body.attemptId) {
        options.onProgress?.(file.size, file.size);
        return {
            inputId: body.inputId,
            captureId: body.captureId,
            attemptId: body.attemptId,
            status: body.status ?? 'received',
            duplicateOrigin: body.duplicateOrigin === true,
        };
    }
    throw new WikiUploadError(
        body.code ?? 'wiki.upload.failed',
        body.message ?? `Upload failed (${res.status})`,
        res.status,
    );
}
