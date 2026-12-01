import { randomUUID } from 'node:crypto';
import {
    appendWikiEvent,
    applyWikiProposal,
    captureWikiInput,
    readWikiEvents,
    reduceWikiInputs,
} from '@gobing-ai/kk-wiki';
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

    return {
        async handleRequest(req: Request): Promise<Response | null> {
            const url = new URL(req.url);
            const path = url.pathname;
            if (!path.startsWith('/api/wiki/vaults/')) return null;
            if (req.method !== 'POST') return null;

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
                if (options.onLaunchDigest !== undefined) {
                    void Promise.resolve(options.onLaunchDigest(cap.inputId, vault.id));
                }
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
                if (options.onLaunchDigest !== undefined) {
                    void Promise.resolve(options.onLaunchDigest(inputId, vault.id));
                }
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
