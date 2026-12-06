import { join, resolve, sep } from 'node:path';
import { type DeskItemPatch, type DeskStore, openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { ZodType } from 'zod';
import { readCollectInbox } from '../desk/collect-inbox';
import { readDeskConfig } from '../desk/config';
import { harvestPublicUrl } from '../desk/harvest';
import {
    DeskCaptureUrlSchema,
    DeskOpSchema,
    DeskUndoSchema,
    DeskUploadSchema,
    MAX_DESK_BODY_BYTES,
} from '../desk/schemas';

/**
 * Native Spur Board backend for `kk-desk` ("Media Desk", ADR-069 R11/R12).
 *
 * A PARALLEL route family: `/api/desk/*` is mounted beside `/api/wiki/*` in `reader.ts` and shares
 * that reader's Origin guard and `board.actions.enabled` switch. Nothing here touches the legacy
 * `IT Content` projection (`board/itc.ts`) — swarm cutover is a separate, gated task (G861).
 *
 * The action plane fails CLOSED. A POST reaches a handler only when all of these hold:
 * `board.actions.enabled` is true, the Origin (when present) is this Board's origin, `Host` and
 * `Origin` agree, and `X-KK-Action: 1` is set. Every body is then parsed by a strict Zod schema and
 * capped in size, so no unknown key can reach the store.
 */

/** A desk request handler: `null` means "not my route" so the reader can keep matching. */
export interface DeskBoardHandler {
    handleRequest(request: Request): Promise<Response | null>;
}

/** Where the desk handler reads and writes, plus its injectable seams. */
export interface DeskBoardOptions {
    /** Canonical project root (owns `<projectPath>/.works`). */
    projectPath: string;
    /** The resolved works root — `desk.db`, `files/` and `articles/` live under `kk-desk/`. */
    worksDir: string;
    /** The resolved kk config file; durable style/rule cards live beside it (ADR-042). */
    configPath: string;
    /** The Board's own origin; requests from another origin are refused. */
    boardOrigin?: string;
    /** `board.actions.enabled` — false makes every mutation fail closed with 403. */
    allowActions: boolean;
    fs?: FileSystem;
    /** DNS resolver for the SSRF guard (the reader passes `resolveHostAddresses`). */
    resolveDns?: (host: string) => Promise<string[]>;
    /** fetch seam for URL harvesting; tests inject one. */
    fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
    /** Store opener seam; defaults to `openDeskStore` over `<worksDir>/kk-desk/desk.db`. */
    openStore?: (path: string) => Promise<DeskStore>;
}

/** The desk workbench's on-disk layout under the works root (ADR-042: disposable). */
export interface DeskPaths {
    root: string;
    db: string;
    files: string;
    articles: string;
}

/**
 * Resolve the desk workbench layout for a works root.
 *
 * @param worksDir - the resolved works root.
 */
export function deskPaths(worksDir: string): DeskPaths {
    const root = join(worksDir, 'kk-desk');
    return { root, db: join(root, 'desk.db'), files: join(root, 'files'), articles: join(root, 'articles') };
}

function json(body: unknown, status = 200): Response {
    return Response.json(body, { status });
}

function refusal(code: string, message: string, status: number): Response {
    return json({ code, message }, status);
}

/** A file name safe to place under `files/<item>/`: no separators, no leading dot, no traversal. */
function safeFileName(name: string): string {
    const base = name.split('/').pop() ?? name;
    const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    return cleaned === '' ? 'upload.bin' : cleaned.slice(0, 120);
}

/**
 * Build the kk-desk Board handler.
 *
 * @param options - roots, security switches and test seams.
 */
export function createDeskBoardHandler(options: DeskBoardOptions): DeskBoardHandler {
    const fs = options.fs ?? createNodeFileSystem();
    const paths = deskPaths(options.worksDir);
    const openStore = options.openStore ?? ((path: string) => openDeskStore({ path }));
    let storePromise: Promise<DeskStore> | null = null;

    async function store(): Promise<DeskStore> {
        if (storePromise === null) {
            storePromise = (async () => {
                await fs.ensureDir(paths.files);
                await fs.ensureDir(paths.articles);
                return openStore(paths.db);
            })();
        }
        return storePromise;
    }

    /** Canonical path when the seam exposes `realPath` (symlinks resolved); the input otherwise. */
    function realPathOf(path: string): string {
        if (fs.realPath === undefined) return path;
        try {
            return fs.realPath(path);
        } catch {
            return path;
        }
    }

    /**
     * Resolve a request path against the desk jail. `escape` and `missing` are distinct on purpose:
     * a traversal attempt is a refusal (403), an absent file is a 404 — collapsing them would tell
     * the caller which of the two happened only by accident.
     */
    async function jailed(
        relative: string,
    ): Promise<{ ok: true; target: string } | { ok: false; reason: 'escape' | 'missing' }> {
        const candidate = resolve(paths.root, relative);
        const real = realPathOf(candidate);
        const roots = [resolve(paths.files), resolve(paths.articles)].map(realPathOf);
        const allowed = roots.some((root) => real === root || real.startsWith(`${root}${sep}`));
        if (!allowed) return { ok: false, reason: 'escape' };
        if (!(await fs.exists(real))) return { ok: false, reason: 'missing' };
        const stat = await fs.stat(real);
        if (stat === null || !stat.isFile()) return { ok: false, reason: 'missing' };
        return { ok: true, target: real };
    }

    function sameOrigin(request: Request, selfOrigin: string): boolean {
        const origin = request.headers.get('origin');
        if (origin !== null && origin !== selfOrigin) return false;
        const host = request.headers.get('host');
        if (origin !== null && host !== null) {
            try {
                if (new URL(origin).host !== host) return false;
            } catch {
                return false;
            }
        }
        return true;
    }

    async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
        // Refuse an oversized payload from its declared length before buffering it — the post-read
        // check stays as the authority because `content-length` is absent on a chunked body.
        const declared = Number(request.headers.get('content-length') ?? '0');
        if (Number.isFinite(declared) && declared > MAX_DESK_BODY_BYTES) {
            return refusal('desk.body.too_large', 'Request payload exceeds the desk body limit', 413);
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > MAX_DESK_BODY_BYTES) {
            return refusal('desk.body.too_large', 'Request payload exceeds the desk body limit', 413);
        }
        if (raw.trim() === '') return {};
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return refusal('desk.body.invalid', 'Malformed JSON body', 400);
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            return refusal('desk.body.invalid', 'JSON object body required', 400);
        }
        return parsed as Record<string, unknown>;
    }

    function parse<T>(schema: ZodType<T>, body: unknown): T | Response {
        const result = schema.safeParse(body);
        if (result.success) return result.data;
        const issue = result.error.issues[0];
        const where = issue?.path.join('.') ?? '';
        return refusal(
            'desk.body.rejected',
            where === '' ? (issue?.message ?? 'body rejected') : `${where}: ${issue?.message ?? 'rejected'}`,
            400,
        );
    }

    function patchOf(input: {
        title?: string;
        body?: string;
        status?: DeskItemPatch['status'];
        stage?: string | null;
        tags?: string[];
        cover?: Record<string, unknown> | null;
        voiceCardId?: string | null;
    }): DeskItemPatch {
        const patch: DeskItemPatch = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.body !== undefined) patch.body = input.body;
        if (input.status !== undefined) patch.status = input.status;
        if (input.stage !== undefined) patch.stage = input.stage;
        if (input.tags !== undefined) patch.tagsJson = JSON.stringify(input.tags);
        if (input.cover !== undefined) patch.coverJson = input.cover === null ? null : JSON.stringify(input.cover);
        if (input.voiceCardId !== undefined) patch.voiceCardId = input.voiceCardId;
        return patch;
    }

    async function readOnly(request: Request, path: string): Promise<Response | null> {
        if (path === '/api/desk/state') {
            const desk = await store();
            const config = await readDeskConfig(fs, options.configPath);
            return json({
                schemaVersion: 1,
                items: await desk.listItems(),
                styles: config.styles,
                rules: config.rules,
                metrics: await desk.listMetrics(),
            });
        }
        if (path === '/api/desk/items') return json({ items: await (await store()).listItems() });
        const itemMatch = /^\/api\/desk\/items\/([^/]+)$/.exec(path);
        if (itemMatch !== null) {
            const id = decodeURIComponent(itemMatch[1] ?? '');
            const desk = await store();
            const item = await desk.getItem(id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${id}'`, 404);
            return json({
                item,
                chat: await desk.listChat(id),
                productions: await desk.listProductions(id),
                undo: await desk.listUndo(id),
            });
        }
        if (path === '/api/desk/collect-inbox') {
            return json(await readCollectInbox({ projectPath: options.projectPath, configPath: options.configPath }));
        }
        if (path === '/api/desk/insights') return json({ metrics: await (await store()).listMetrics() });
        if (path.startsWith('/api/desk/files/')) {
            const relative = decodeURIComponent(path.slice('/api/desk/files/'.length));
            if (relative === '' || relative.includes('..')) {
                return refusal('desk.file.refused', 'Invalid media path', 400);
            }
            const resolved = await jailed(join('files', relative));
            if (!resolved.ok) {
                return resolved.reason === 'escape'
                    ? refusal('desk.file.refused', 'Media path escapes the desk root', 403)
                    : refusal('desk.file.missing', 'No such desk media file', 404);
            }
            const bytes = await Bun.file(resolved.target).arrayBuffer();
            return new Response(bytes, {
                status: 200,
                headers: { 'content-type': contentTypeOf(resolved.target), 'cache-control': 'no-store' },
            });
        }
        void request;
        return null;
    }

    /** Attachment, so `noUnusedParameters` never forces the handler off the request shape. */
    function contentTypeOf(path: string): string {
        const ext = path.toLowerCase().split('.').pop() ?? '';
        const known: Record<string, string> = {
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            webp: 'image/webp',
            gif: 'image/gif',
            svg: 'image/svg+xml',
            mp3: 'audio/mpeg',
            wav: 'audio/wav',
            m4a: 'audio/mp4',
            md: 'text/markdown; charset=utf-8',
            txt: 'text/plain; charset=utf-8',
            json: 'application/json; charset=utf-8',
        };
        return known[ext] ?? 'application/octet-stream';
    }

    async function writeAction(request: Request, path: string): Promise<Response> {
        if (!options.allowActions) {
            return refusal('desk.action.disabled', 'Desk actions are disabled (board.actions.enabled is false)', 403);
        }
        const body = await readBody(request);
        if (body instanceof Response) return body;

        if (path === '/api/desk/ops') {
            const op = parse(DeskOpSchema, body);
            if (op instanceof Response) return op;
            const desk = await store();
            switch (op.op) {
                case 'item.create': {
                    const item = await desk.createItem({
                        ...(op.title === undefined ? {} : { title: op.title }),
                        ...(op.body === undefined ? {} : { body: op.body }),
                        ...(op.tags === undefined ? {} : { tagsJson: JSON.stringify(op.tags) }),
                        ...(op.slug === undefined ? {} : { slug: op.slug }),
                    });
                    return json({ item }, 201);
                }
                case 'item.update': {
                    const item = await desk.updateItem(op.id, patchOf(op.patch));
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    return json({ item });
                }
                case 'item.chat': {
                    const item = await desk.getItem(op.id);
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    const turn = await desk.appendChat({
                        itemId: op.id,
                        role: 'user',
                        body: op.quote === undefined ? op.message : `${op.message}\n\n> ${op.quote}`,
                    });
                    return json({ turn }, 201);
                }
                case 'production.start': {
                    const item = await desk.getItem(op.id);
                    if (item === null) return refusal('desk.item.unknown', `Unknown item '${op.id}'`, 404);
                    return json({ production: await desk.createProduction(op.id, op.kind) }, 202);
                }
                case 'metric.upsert': {
                    const metric = await desk.upsertMetric({
                        ...(op.itemId === undefined ? {} : { itemId: op.itemId }),
                        platform: op.platform,
                        day: op.day,
                        ...(op.views === undefined ? {} : { views: op.views }),
                        ...(op.likes === undefined ? {} : { likes: op.likes }),
                        ...(op.comments === undefined ? {} : { comments: op.comments }),
                        ...(op.shares === undefined ? {} : { shares: op.shares }),
                    });
                    return json({ metric }, 201);
                }
            }
        }

        if (path === '/api/desk/undo') {
            const request2 = parse(DeskUndoSchema, body);
            if (request2 instanceof Response) return request2;
            const result = await (await store()).revert(
                request2.id,
                request2.seq === undefined ? undefined : request2.seq,
            );
            if (result.reason === 'missing') return refusal('desk.undo.missing', 'No matching undo entry', 404);
            return json({ reverted: result.reverted, reason: result.reason });
        }

        if (path === '/api/desk/capture-url') {
            const capture = parse(DeskCaptureUrlSchema, body);
            if (capture instanceof Response) return capture;
            let harvested: Awaited<ReturnType<typeof harvestPublicUrl>>;
            try {
                harvested = await harvestPublicUrl(capture.url, {
                    ...(options.resolveDns === undefined ? {} : { resolveDns: options.resolveDns }),
                    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
                });
            } catch (error) {
                return refusal('desk.url.refused', error instanceof Error ? error.message : String(error), 400);
            }
            const desk = await store();
            const item = await desk.createItem({
                title: capture.title ?? firstLine(harvested.text) ?? harvested.url,
                body: harvested.text,
            });
            return json(
                { item, harvest: { url: harvested.url, bytes: harvested.bytes, truncated: harvested.truncated } },
                201,
            );
        }

        if (path === '/api/desk/upload') {
            const upload = parse(DeskUploadSchema, body);
            if (upload instanceof Response) return upload;
            const desk = await store();
            const item = await desk.getItem(upload.id);
            if (item === null) return refusal('desk.item.unknown', `Unknown item '${upload.id}'`, 404);
            const bytes = Buffer.from(upload.dataBase64, 'base64');
            if (bytes.byteLength > MAX_DESK_BODY_BYTES) {
                return refusal('desk.upload.too_large', 'Upload exceeds the desk size limit', 413);
            }
            const itemDir = join(paths.files, item.id.replace(/[^A-Za-z0-9_-]/g, '_'));
            await fs.ensureDir(itemDir);
            const target = join(itemDir, safeFileName(upload.name));
            // The FileSystem seam is text-only, so binary bytes go through Bun's file handle.
            await Bun.file(target).write(bytes);
            return json({ path: `files/${item.id}/${safeFileName(upload.name)}`, bytes: bytes.byteLength }, 201);
        }

        return refusal('desk.route.unknown', 'Unknown desk action route', 404);
    }

    return {
        async handleRequest(request: Request): Promise<Response | null> {
            const url = new URL(request.url);
            const path = url.pathname;
            if (path !== '/api/desk' && !path.startsWith('/api/desk/')) return null;
            const selfOrigin = options.boardOrigin ?? url.origin;

            if (request.method === 'OPTIONS') {
                return new Response(null, { status: 204, headers: { allow: 'GET, HEAD, POST, OPTIONS' } });
            }
            if (!sameOrigin(request, selfOrigin)) {
                return refusal('desk.origin.forbidden', 'Cross-origin request rejected', 403);
            }

            if (request.method === 'GET' || request.method === 'HEAD') {
                return readOnly(request, path);
            }
            if (request.method !== 'POST') {
                return refusal('desk.method.refused', 'The desk action plane answers GET/HEAD/POST/OPTIONS only', 405);
            }
            if (request.headers.get('x-kk-action') !== '1') {
                return refusal('desk.csrf.refused', 'Missing X-KK-Action header', 403);
            }
            return writeAction(request, path);
        },
    };
}

/** The first non-empty line of harvested text, trimmed to 500 characters. */
function firstLine(text: string): string | null {
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed !== '') return trimmed.slice(0, 500);
    }
    return null;
}
