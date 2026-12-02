import { randomUUID } from 'node:crypto';
import {
    appendWikiEvent,
    applyWikiProposal,
    captureWikiFile,
    captureWikiInput,
    readWikiEvents,
    reduceWikiInputs,
    WIKI_FILE_MAX_BYTES,
    type WikiMediaKind,
} from '@gobing-ai/kk-wiki';
import { getLogger } from '@gobing-ai/ts-infra';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { WikiBoardVaultConfig } from './wiki';

/**
 * Native Spur Board wiki inbox action endpoints (feature I2 / task 0478 / ADR-063).
 *
 * Enforces server-configured vault allowlist, same-origin action gating, body size caps,
 * forbidden arbitrary path/command parameter rejection, and SSRF-safe HTTP(S) URL validation.
 */

export const MAX_INBOX_BODY_BYTES = 256 * 1024;
const FORBIDDEN_BODY_KEYS = new Set(['root', 'path', 'vaultPath', 'argv', 'command', 'bin', 'exec']);

/** Return true if a hostname or IP literal targets loopback, RFC1918 private, link-local, or ULA ranges. */
export function isPrivateOrLoopbackHost(host: string): boolean {
    const h = host
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, '');
    if (h === '' || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (ipv4 !== null) {
        const a = Number(ipv4[1]);
        const b = Number(ipv4[2]);
        if (a === 127 || a === 10 || a === 0) return true;
        if (a === 169 && b === 254) return true;
        if (a === 192 && b === 168) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
    }
    return false;
}

/** Validate an inbox capture URL against HTTP(S)-only and SSRF private-target policy (with DNS check). */
export async function validateInboxUrl(
    rawUrl: string,
    resolveDns?: (host: string) => Promise<string[]>,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        return { ok: false, error: 'invalid URL syntax' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: `unsupported URL scheme '${parsed.protocol}'; only http(s) allowed` };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
        return { ok: false, error: `blocked private or loopback target '${parsed.hostname}'` };
    }
    if (resolveDns !== undefined) {
        const ips = await resolveDns(parsed.hostname);
        for (const ip of ips) {
            if (isPrivateOrLoopbackHost(ip)) {
                return { ok: false, error: `blocked DNS resolution to private IP '${ip}'` };
            }
        }
    }
    return { ok: true, url: parsed.toString() };
}

function jsonRes(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    });
}

function isSameOriginAllowed(req: Request, allowedOrigins?: readonly string[]): boolean {
    const origin = req.headers.get('origin');
    if (origin === null) return true;
    const reqOrigin = new URL(req.url).origin;
    if (origin === reqOrigin) return true;
    return allowedOrigins?.includes(origin) === true;
}

function isExactOriginAllowed(req: Request, allowedOrigins?: readonly string[]): boolean {
    const origin = req.headers.get('origin');
    if (origin === null) return false;
    const reqOrigin = new URL(req.url).origin;
    if (origin === reqOrigin) return true;
    return allowedOrigins?.includes(origin) === true;
}

const VALID_UPLOAD_KINDS = new Set<WikiMediaKind>(['text', 'pdf', 'image', 'audio']);

function parseUploadHeaders(
    req: Request,
):
    | { ok: true; displayName: string; kind: WikiMediaKind; byteLength: number; sha256: string }
    | { ok: false; message: string } {
    const rawName = req.headers.get('x-kk-file-name');
    const rawKind = req.headers.get('x-kk-file-kind');
    const rawSize = req.headers.get('x-kk-file-size');
    const rawSha = req.headers.get('x-kk-file-sha256');
    if (!rawName || !rawKind || !rawSize || !rawSha) {
        return { ok: false, message: 'Missing required X-KK-File-* headers' };
    }
    if (!/^[\x20-\x7e]+$/.test(rawName)) {
        return { ok: false, message: 'X-KK-File-Name must be ASCII-only percent-encoded' };
    }
    let displayName: string;
    try {
        displayName = decodeURIComponent(rawName).trim();
    } catch {
        return { ok: false, message: 'Malformed X-KK-File-Name percent-encoding' };
    }
    if (
        displayName === '' ||
        Buffer.byteLength(displayName, 'utf8') > 255 ||
        displayName.includes('/') ||
        displayName.includes('\\') ||
        displayName.includes('\0')
    ) {
        return { ok: false, message: 'Invalid X-KK-File-Name' };
    }
    for (let i = 0; i < displayName.length; i += 1) {
        const c = displayName.charCodeAt(i);
        if (c < 0x20 || c === 0x7f) return { ok: false, message: 'Control characters forbidden in X-KK-File-Name' };
    }
    if (!VALID_UPLOAD_KINDS.has(rawKind as WikiMediaKind)) {
        return { ok: false, message: `Invalid X-KK-File-Kind '${rawKind}'` };
    }
    if (!/^\d+$/.test(rawSize)) {
        return { ok: false, message: 'X-KK-File-Size must be a positive integer' };
    }
    const byteLength = Number(rawSize);
    if (!Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > WIKI_FILE_MAX_BYTES) {
        return { ok: false, message: `X-KK-File-Size must be 1..${WIKI_FILE_MAX_BYTES}` };
    }
    if (!/^[0-9a-f]{64}$/i.test(rawSha)) {
        return { ok: false, message: 'X-KK-File-Sha256 must be 64 hex characters' };
    }
    return {
        ok: true,
        displayName,
        kind: rawKind as WikiMediaKind,
        byteLength,
        sha256: rawSha.toLowerCase(),
    };
}

/** Create the action-plane HTTP handler for `/api/wiki/vaults/:vaultId/inbox|inputs|proposals/...`. */
export function createWikiBoardActions(options: {
    vaults: readonly WikiBoardVaultConfig[];
    allowActions?: boolean;
    allowedOrigins?: readonly string[];
    resolveDns?: (host: string) => Promise<string[]>;
    onLaunchDigest?: (inputId: string, vaultId: string) => Promise<void> | void;
    fileSystem?: FileSystem;
}): { handleRequest(req: Request): Promise<Response | null> } {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const vaultMap = new Map(options.vaults.map((v) => [v.id, v]));
    const inFlightUploads = new Set<string>();
    function launchDigest(inputId: string, attemptId: string, vault: WikiBoardVaultConfig): void {
        if (!options.onLaunchDigest) return;
        void Promise.resolve()
            .then(() => options.onLaunchDigest?.(inputId, vault.id))
            .catch(async (error) => {
                await appendWikiEvent({
                    vaultRoot: vault.root,
                    owner: 'kk:board-launch',
                    fileSystem: fs,
                    event: {
                        inputId,
                        attemptId,
                        kind: 'failed',
                        data: {
                            error: `launch.failed: ${error instanceof Error ? error.message : String(error)}`,
                        },
                    },
                });
            })
            .catch((error) =>
                getLogger('kk.board.wiki').error('Wiki launch failure could not be journaled', {
                    inputId,
                    error: error instanceof Error ? error.message : String(error),
                }),
            );
    }

    return {
        async handleRequest(req: Request): Promise<Response | null> {
            const url = new URL(req.url);
            const path = url.pathname;
            if (!path.startsWith('/api/wiki/vaults/')) return null;
            if (req.method !== 'POST') return null;

            const fileUploadMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inbox\/files$/.exec(path);
            if (fileUploadMatch !== null) {
                if (options.allowActions !== true) {
                    return jsonRes({ code: 'wiki.action.disabled', message: 'Wiki inbox actions are disabled' }, 403);
                }
                if (!isExactOriginAllowed(req, options.allowedOrigins)) {
                    return jsonRes({ code: 'wiki.origin.forbidden', message: 'Exact Origin required for upload' }, 403);
                }
                if (req.headers.get('x-kk-action') !== '1') {
                    return jsonRes({ code: 'wiki.action.header', message: 'X-KK-Action: 1 header required' }, 403);
                }
                const vault = vaultMap.get(decodeURIComponent(fileUploadMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const parsedHeaders = parseUploadHeaders(req);
                if (!parsedHeaders.ok) {
                    return jsonRes({ code: 'wiki.upload.invalid', message: parsedHeaders.message }, 400);
                }
                if (inFlightUploads.has(vault.id)) {
                    return jsonRes({ code: 'wiki.upload.busy', message: 'Upload already in progress for vault' }, 409);
                }
                if (req.body === null) {
                    return jsonRes({ code: 'wiki.upload.invalid', message: 'Empty upload body' }, 400);
                }

                inFlightUploads.add(vault.id);
                try {
                    const deadline = AbortSignal.timeout(120_000);
                    const reader = req.body.getReader();
                    async function cancelReader(): Promise<void> {
                        try {
                            await reader.cancel();
                        } catch {
                            /* A failed stream is already unusable; preserve the original upload error. */
                        }
                    }
                    const cancel = () => {
                        void cancelReader();
                    };
                    req.signal.addEventListener('abort', cancel, { once: true });
                    deadline.addEventListener('abort', cancel, { once: true });
                    async function* streamBytes(): AsyncIterable<Uint8Array> {
                        try {
                            while (true) {
                                if (req.signal.aborted || deadline.aborted) {
                                    throw new DOMException('Upload aborted or timed out', 'AbortError');
                                }
                                const { done, value } = await reader.read();
                                if (req.signal.aborted || deadline.aborted) {
                                    throw new DOMException('Upload aborted or timed out', 'AbortError');
                                }
                                if (done) break;
                                if (value && value.byteLength > 0) yield value;
                            }
                        } finally {
                            req.signal.removeEventListener('abort', cancel);
                            deadline.removeEventListener('abort', cancel);
                            await cancelReader();
                            reader.releaseLock();
                        }
                    }

                    const cap = await captureWikiFile({
                        vaultRoot: vault.root,
                        bytes: streamBytes(),
                        displayName: parsedHeaders.displayName,
                        declared: {
                            kind: parsedHeaders.kind,
                            byteLength: parsedHeaders.byteLength,
                            sha256: parsedHeaders.sha256,
                        },
                        fileSystem: fs,
                    });

                    launchDigest(cap.inputId, cap.attemptId, vault);

                    return jsonRes(
                        {
                            inputId: cap.inputId,
                            captureId: cap.captureId,
                            attemptId: cap.attemptId,
                            status: cap.status,
                            duplicateOrigin: cap.duplicateOrigin,
                        },
                        202,
                    );
                } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    if (err instanceof DOMException && err.name === 'AbortError') {
                        return jsonRes({ code: 'wiki.upload.aborted', message: msg }, 408);
                    }
                    if (msg.includes('wiki.capture.oversize')) {
                        return jsonRes({ code: 'wiki.upload.too_large', message: msg }, 413);
                    }
                    if (msg.includes('wiki.capture.size_mismatch') || msg.includes('wiki.capture.hash_mismatch')) {
                        return jsonRes({ code: 'wiki.upload.mismatch', message: msg }, 422);
                    }
                    if (
                        msg.includes('wiki.capture.unsupported') ||
                        msg.includes('wiki.capture.invalid_utf8') ||
                        msg.includes('wiki.capture.kind_mismatch')
                    ) {
                        return jsonRes({ code: 'wiki.upload.unsupported', message: msg }, 415);
                    }
                    return jsonRes({ code: 'wiki.upload.invalid', message: msg }, 400);
                } finally {
                    inFlightUploads.delete(vault.id);
                }
            }

            if (options.allowActions === false) {
                return jsonRes({ code: 'wiki.action.disabled', message: 'Wiki inbox actions are disabled' }, 403);
            }
            if (!isSameOriginAllowed(req, options.allowedOrigins)) {
                return jsonRes({ code: 'wiki.origin.forbidden', message: 'Cross-origin action rejected' }, 403);
            }

            const rawBody = await req.text();
            if (Buffer.byteLength(rawBody, 'utf8') > MAX_INBOX_BODY_BYTES) {
                return jsonRes({ code: 'wiki.body.too_large', message: 'Request payload exceeds 256 KB limit' }, 413);
            }
            let body: Record<string, unknown> = {};
            if (rawBody.trim() !== '') {
                try {
                    const parsed = JSON.parse(rawBody) as unknown;
                    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                        return jsonRes({ code: 'wiki.body.invalid', message: 'JSON object body required' }, 400);
                    }
                    body = parsed as Record<string, unknown>;
                } catch {
                    return jsonRes({ code: 'wiki.body.invalid', message: 'Malformed JSON body' }, 400);
                }
            }
            for (const key of Object.keys(body)) {
                if (FORBIDDEN_BODY_KEYS.has(key)) {
                    return jsonRes(
                        { code: 'wiki.param.forbidden', message: `Forbidden parameter '${key}' rejected` },
                        400,
                    );
                }
            }

            // 1. POST /api/wiki/vaults/:vaultId/inbox/capture
            const captureMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inbox\/capture$/.exec(path);
            if (captureMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(captureMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const type = body.type;
                const source = body.source;
                if ((type !== 'url' && type !== 'text') || typeof source !== 'string' || source.trim() === '') {
                    return jsonRes(
                        { code: 'wiki.capture.invalid', message: 'type (url|text) and non-empty source required' },
                        400,
                    );
                }
                if (type === 'url') {
                    const check = await validateInboxUrl(source, options.resolveDns);
                    if (!check.ok) return jsonRes({ code: 'wiki.url.blocked', message: check.error }, 400);
                }
                const cap = await captureWikiInput({ vaultRoot: vault.root, type, source, fileSystem: fs });
                launchDigest(cap.inputId, cap.attemptId, vault);
                return jsonRes(
                    {
                        inputId: cap.inputId,
                        captureId: cap.captureId,
                        attemptId: cap.attemptId,
                        status: cap.status,
                        duplicateOrigin: cap.duplicateOrigin,
                    },
                    202,
                );
            }

            // 2. POST /api/wiki/vaults/:vaultId/inputs/:inputId/retry
            const retryMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inputs\/([^/]+)\/retry$/.exec(path);
            if (retryMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(retryMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const inputId = decodeURIComponent(retryMatch[2] ?? '');
                const { events } = await readWikiEvents(vault.root, fs);
                const record = reduceWikiInputs(events).get(inputId);
                if (record === undefined)
                    return jsonRes({ code: 'wiki.input.unknown', message: `Unknown input '${inputId}'` }, 404);
                const attemptId = `att_${randomUUID().slice(0, 12)}`;
                await appendWikiEvent({
                    vaultRoot: vault.root,
                    owner: 'kk:board-retry',
                    fileSystem: fs,
                    event: {
                        inputId,
                        attemptId,
                        ...(record.latestSnapshotId !== undefined ? { snapshotId: record.latestSnapshotId } : {}),
                        kind: 'queued',
                        data: { retry: true },
                    },
                });
                launchDigest(inputId, attemptId, vault);
                return jsonRes({ inputId, attemptId, status: 'queued' }, 202);
            }

            // 3. POST /api/wiki/vaults/:vaultId/proposals/:proposalId/review
            const reviewMatch = /^\/api\/wiki\/vaults\/([^/]+)\/proposals\/([^/]+)\/review$/.exec(path);
            if (reviewMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(reviewMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const proposalId = decodeURIComponent(reviewMatch[2] ?? '');
                const decision = body.decision;
                if (decision !== 'accept' && decision !== 'reject') {
                    return jsonRes(
                        { code: 'wiki.review.invalid', message: "decision must be 'accept' or 'reject'" },
                        400,
                    );
                }
                try {
                    const result = await applyWikiProposal({
                        vaultRoot: vault.root,
                        contentDir: vault.contentDir,
                        proposalId,
                        reject: decision === 'reject',
                        fileSystem: fs,
                    });
                    const status = result.status === 'conflicted' ? 409 : 200;
                    return jsonRes(result, status);
                } catch (error) {
                    return jsonRes(
                        {
                            code: 'wiki.proposal.error',
                            message: error instanceof Error ? error.message : String(error),
                        },
                        404,
                    );
                }
            }

            return jsonRes({ code: 'wiki.route.unknown', message: 'Unknown wiki action route' }, 404);
        },
    };
}
