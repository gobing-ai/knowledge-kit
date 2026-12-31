import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type {
    Availability,
    ResearchDetail,
    ResearchMode,
    ResearchPage,
    ResearchSource,
    ResearchStatus,
    ResearchSummary,
} from '@gobing-ai/kk-board/contracts';
import { DocSchema } from '@gobing-ai/kk-core';

/** Directory name under `worksDir` holding Board and legacy STORM research attempts. */
export const RESEARCH_DIR_NAME = 'kk-storm-research';
/** Maximum number of history items returned per page. */
export const RESEARCH_PAGE_SIZE = 25;
/** Maximum byte size permitted for `request.json` and `topic.json` metadata files. */
export const MAX_METADATA_BYTES = 16 * 1024;
/** Maximum byte size permitted for `content.md` report files. */
export const MAX_REPORT_BYTES = 2 * 1024 * 1024;
/** Maximum byte size permitted for `docs.json` source bundles. */
export const MAX_DOCS_BYTES = 8 * 1024 * 1024;
/** Maximum character length kept for each source excerpt. */
export const MAX_EXCERPT_CHARS = 300;

const CANONICAL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BOARD_DIR_RE = /^board-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const VALID_STATUSES = new Set<ResearchStatus>(['queued', 'running', 'complete', 'failed', 'incomplete', 'unknown']);
const ALLOWED_LIST_PARAMS = new Set(['q', 'status', 'cursor']);
const FILE_URI_RE = /file:\/\/[^\s)"'<>]+/gi;

const O_NOFOLLOW_FLAG = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;

/** Validated Board attempt envelope stored in `board-<uuid>/request.json`. */
export interface ResearchRequestRecord {
    requestId: string;
    question: string;
    createdAt: string;
    mode: ResearchMode;
    launchState: string;
    runId?: string;
}

/** Configuration for {@link createResearchHandler}. */
export interface ResearchBoardOptions {
    worksDir: string;
    actionsEnabled: () => Promise<boolean>;
    /** Hook for task 0592: resolve live Spur status/stage/error for a Board attempt. */
    resolveBoardStatus?: (
        summary: ResearchSummary,
        hasNonemptyReport: boolean,
    ) => Promise<{ status: ResearchStatus; stage: string | null; error: string | null }>;
}

type SafeReadResult =
    | { ok: true; text: string; bytes: number; mtimeIso: string }
    | { ok: false; reason: 'missing' | 'symlink' | 'not-regular' | 'oversized' | 'io-error'; bytes?: number };

interface EnumeratedEntry {
    id: string;
    dirName: string;
    dirPath: string;
    origin: 'board' | 'legacy';
    summary: ResearchSummary;
    requestRecord?: ResearchRequestRecord;
    reportPath: string;
    docsPath: string;
    topicPath: string;
}

function jsonResponse(body: unknown, status: number): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    });
}

function legacyIdFor(dirName: string): string {
    return `legacy-${createHash('sha256').update(dirName).digest('hex')}`;
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
    const rel = relative(rootReal, candidateReal);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..'));
}

function verifyNoSymlinkChain(
    rootDir: string,
    relParts: string[],
):
    | { ok: true; realRoot: string; target: string }
    | { ok: false; reason: 'missing' | 'symlink' | 'not-regular' | 'io-error' } {
    let realRoot: string;
    try {
        const rootStat = lstatSync(rootDir);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return { ok: false, reason: 'symlink' };
        realRoot = realpathSync(rootDir);
    } catch (err) {
        const code = (err as { code?: string }).code;
        return { ok: false, reason: code === 'ENOENT' ? 'missing' : 'io-error' };
    }

    let current = rootDir;
    for (let i = 0; i < relParts.length; i++) {
        const part = relParts[i];
        if (
            !part ||
            part === '.' ||
            part === '..' ||
            part.includes('/') ||
            part.includes('\\') ||
            part.includes('\0')
        ) {
            return { ok: false, reason: 'not-regular' };
        }
        current = join(current, part);
        try {
            const st = lstatSync(current);
            if (st.isSymbolicLink()) return { ok: false, reason: 'symlink' };
            const isLast = i === relParts.length - 1;
            if (!isLast && !st.isDirectory()) return { ok: false, reason: 'not-regular' };
            if (isLast && !st.isFile()) return { ok: false, reason: 'not-regular' };
        } catch (err) {
            const code = (err as { code?: string }).code;
            return { ok: false, reason: code === 'ENOENT' ? 'missing' : 'io-error' };
        }
    }

    try {
        const realTarget = realpathSync(current);
        if (!isWithinRoot(realRoot, realTarget)) return { ok: false, reason: 'symlink' };
        return { ok: true, realRoot, target: current };
    } catch (err) {
        const code = (err as { code?: string }).code;
        return { ok: false, reason: code === 'ENOENT' ? 'missing' : 'io-error' };
    }
}

function safeReadFile(rootDir: string, relParts: string[], maxBytes: number): SafeReadResult {
    const checked = verifyNoSymlinkChain(rootDir, relParts);
    if (!checked.ok) return checked;

    let fd: number | null = null;
    try {
        fd = openSync(checked.target, constants.O_RDONLY | O_NOFOLLOW_FLAG);
        const before = fstatSync(fd);
        if (!before.isFile()) return { ok: false, reason: 'not-regular' };
        if (before.size > maxBytes) return { ok: false, reason: 'oversized', bytes: before.size };

        const buffer = Buffer.allocUnsafe(before.size + 1);
        let offset = 0;
        while (offset < buffer.length) {
            const read = readSync(fd, buffer, offset, buffer.length - offset, null);
            if (read === 0) break;
            offset += read;
        }
        if (offset > maxBytes) return { ok: false, reason: 'oversized', bytes: offset };

        const after = fstatSync(fd);
        if (!after.isFile() || after.size !== before.size || after.ino !== before.ino || after.dev !== before.dev) {
            return { ok: false, reason: 'io-error' };
        }
        const postChain = verifyNoSymlinkChain(rootDir, relParts);
        if (!postChain.ok) return postChain;

        const slice = buffer.subarray(0, offset);
        return {
            ok: true,
            text: slice.toString('utf8'),
            bytes: offset,
            mtimeIso: after.mtime.toISOString(),
        };
    } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'ENOENT') return { ok: false, reason: 'missing' };
        if (code === 'ELOOP') return { ok: false, reason: 'symlink' };
        return { ok: false, reason: 'io-error' };
    } finally {
        if (fd !== null) {
            try {
                closeSync(fd);
            } catch {
                // ignore close errors on read-only fd
            }
        }
    }
}

function safeStatRegularFile(
    rootDir: string,
    relParts: string[],
):
    | { ok: true; size: number; mtimeIso: string }
    | { ok: false; reason: 'missing' | 'symlink' | 'not-regular' | 'io-error' } {
    const checked = verifyNoSymlinkChain(rootDir, relParts);
    if (!checked.ok) return checked;
    try {
        const st = lstatSync(checked.target);
        if (st.isSymbolicLink()) return { ok: false, reason: 'symlink' };
        if (!st.isFile()) return { ok: false, reason: 'not-regular' };
        return { ok: true, size: st.size, mtimeIso: st.mtime.toISOString() };
    } catch (err) {
        const code = (err as { code?: string }).code;
        return { ok: false, reason: code === 'ENOENT' ? 'missing' : 'io-error' };
    }
}

function parseJsonObject(text: string): Record<string, unknown> | null {
    try {
        const parsed: unknown = JSON.parse(text);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
}

function parseIsoTimestamp(raw: unknown): string | null {
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toISOString();
}

function parseMode(raw: unknown): ResearchMode | null {
    if (raw === 'live' || raw === 'fixture' || raw === 'unknown') return raw;
    return null;
}

function validateRequestRecord(obj: Record<string, unknown>, dirUuid: string): ResearchRequestRecord | null {
    const requestId = obj.requestId;
    const question = obj.question;
    const createdAt = parseIsoTimestamp(obj.createdAt);
    const mode = parseMode(obj.mode);
    const launchState = obj.launchState;
    const runId = obj.runId;

    if (typeof requestId !== 'string' || !CANONICAL_UUID_RE.test(requestId) || requestId !== dirUuid) return null;
    if (typeof question !== 'string' || question.trim() === '') return null;
    if (createdAt === null || mode === null) return null;
    if (typeof launchState !== 'string' || launchState.trim() === '') return null;
    if (runId !== undefined && (typeof runId !== 'string' || runId.trim() === '')) return null;

    return {
        requestId,
        question: question.trim(),
        createdAt,
        mode,
        launchState,
        ...(typeof runId === 'string' ? { runId } : {}),
    };
}

function redactFileUris(text: string): string {
    return text.replace(FILE_URI_RE, '[local input]');
}

function validateWebUrl(raw: string | undefined): { url: string | null; host: string | null; isFile: boolean } {
    if (raw === undefined || raw.trim() === '') return { url: null, host: null, isFile: false };
    const trimmed = raw.trim();
    if (/^file:/i.test(trimmed)) return { url: null, host: null, isFile: true };
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { url: null, host: null, isFile: false };
        }
        if (parsed.username !== '' || parsed.password !== '') {
            return { url: null, host: null, isFile: false };
        }
        return { url: parsed.toString(), host: parsed.host, isFile: false };
    } catch {
        return { url: null, host: null, isFile: false };
    }
}

function readTopicMode(
    rootDir: string,
    relParts: string[],
): { mode: ResearchMode | null; topic?: string; mtimeIso?: string } {
    const read = safeReadFile(rootDir, relParts, MAX_METADATA_BYTES);
    if (!read.ok) return { mode: null };
    const obj = parseJsonObject(read.text);
    if (obj === null) return { mode: null };
    const topic = typeof obj.topic === 'string' && obj.topic.trim() !== '' ? obj.topic.trim() : undefined;
    let mode: ResearchMode | null = null;
    if (obj.fixture === true) mode = 'fixture';
    else if (obj.fixture === false) mode = 'live';
    return { mode, topic, mtimeIso: read.mtimeIso };
}

function resolveBoardMode(recordMode: ResearchMode, outputTopicMode: ResearchMode | null): ResearchMode {
    // Output topic.json fixture: true always wins over initial reservation metadata.
    if (outputTopicMode === 'fixture') return 'fixture';
    if (recordMode === 'fixture' || recordMode === 'live') return recordMode;
    if (outputTopicMode === 'live') return 'live';
    return 'unknown';
}

function enumerateEntries(researchRoot: string): EnumeratedEntry[] {
    let dirNames: string[];
    try {
        const rootStat = lstatSync(researchRoot);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return [];
        dirNames = readdirSync(researchRoot);
    } catch {
        return [];
    }

    const entries: EnumeratedEntry[] = [];
    for (const dirName of dirNames) {
        if (!dirName || dirName === '.' || dirName === '..' || dirName.includes('\0')) continue;
        const dirPath = join(researchRoot, dirName);
        try {
            const st = lstatSync(dirPath);
            if (st.isSymbolicLink() || !st.isDirectory()) continue;
        } catch {
            continue;
        }

        const boardMatch = BOARD_DIR_RE.exec(dirName);
        if (boardMatch !== null) {
            const dirUuid = boardMatch[1] as string;
            const reqRead = safeReadFile(researchRoot, [dirName, 'request.json'], MAX_METADATA_BYTES);
            if (!reqRead.ok) continue;
            const reqObj = parseJsonObject(reqRead.text);
            if (reqObj === null) continue;
            const record = validateRequestRecord(reqObj, dirUuid);
            if (record === null) continue;

            const outputTopic = readTopicMode(researchRoot, [dirName, 'output', 'topic.json']);
            const mode = resolveBoardMode(record.mode, outputTopic.mode);
            entries.push({
                id: dirName,
                dirName,
                dirPath,
                origin: 'board',
                requestRecord: record,
                reportPath: 'output/content.md',
                docsPath: 'output/docs.json',
                topicPath: 'output/topic.json',
                summary: {
                    id: dirName,
                    question: record.question,
                    createdAt: record.createdAt,
                    origin: 'board',
                    mode,
                    status: 'unknown',
                    ...(record.runId !== undefined ? { runId: record.runId } : {}),
                },
            });
            continue;
        }

        // Legacy topic directory: requires valid topic.json with string topic.
        const topicRead = readTopicMode(researchRoot, [dirName, 'topic.json']);
        if (topicRead.topic === undefined || topicRead.mtimeIso === undefined) continue;

        const reportStat = safeStatRegularFile(researchRoot, [dirName, 'content.md']);
        const hasNonemptyReport = reportStat.ok && reportStat.size > 0;
        const createdAt = reportStat.ok ? reportStat.mtimeIso : topicRead.mtimeIso;
        const id = legacyIdFor(dirName);
        entries.push({
            id,
            dirName,
            dirPath,
            origin: 'legacy',
            reportPath: 'content.md',
            docsPath: 'docs.json',
            topicPath: 'topic.json',
            summary: {
                id,
                question: topicRead.topic,
                createdAt,
                createdAtEstimated: true,
                origin: 'legacy',
                mode: topicRead.mode ?? 'unknown',
                status: hasNonemptyReport ? 'complete' : 'incomplete',
            },
        });
    }

    entries.sort((a, b) => {
        if (a.summary.createdAt !== b.summary.createdAt) {
            return a.summary.createdAt < b.summary.createdAt ? 1 : -1;
        }
        if (a.summary.id !== b.summary.id) {
            return a.summary.id < b.summary.id ? 1 : -1;
        }
        return 0;
    });
    return entries;
}

interface CursorPayload {
    createdAt: string;
    id: string;
}

function encodeCursor(item: ResearchSummary): string {
    const payload: CursorPayload = { createdAt: item.createdAt, id: item.id };
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): CursorPayload | null {
    if (raw === '' || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
    try {
        const json = Buffer.from(raw, 'base64url').toString('utf8');
        const parsed = parseJsonObject(json);
        if (parsed === null) return null;
        if (typeof parsed.createdAt !== 'string' || typeof parsed.id !== 'string' || parsed.id === '') return null;
        const createdAt = parseIsoTimestamp(parsed.createdAt);
        if (createdAt === null) return null;
        return { createdAt, id: parsed.id };
    } catch {
        return null;
    }
}

function isStrictlyAfterCursor(item: ResearchSummary, cursor: CursorPayload): boolean {
    if (item.createdAt !== cursor.createdAt) return item.createdAt < cursor.createdAt;
    return item.id < cursor.id;
}

function projectSources(
    researchRoot: string,
    relParts: string[],
): { sources: ResearchSource[]; webSourceCount: number; localSourceCount: number; warnings: string[] } {
    const warnings: string[] = [];
    const read = safeReadFile(researchRoot, relParts, MAX_DOCS_BYTES);
    if (!read.ok) {
        if (read.reason === 'oversized') {
            warnings.push('Sources file exceeds the 8 MiB size limit and was omitted.');
        } else if (read.reason === 'symlink') {
            warnings.push('Sources file was rejected because it uses a symlink.');
        } else if (read.reason === 'not-regular' || read.reason === 'io-error') {
            warnings.push('Sources file could not be read safely.');
        }
        return { sources: [], webSourceCount: 0, localSourceCount: 0, warnings };
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(read.text);
    } catch {
        warnings.push('Sources file contains malformed JSON.');
        return { sources: [], webSourceCount: 0, localSourceCount: 0, warnings };
    }
    if (!Array.isArray(parsed)) {
        warnings.push('Sources file must contain a JSON array.');
        return { sources: [], webSourceCount: 0, localSourceCount: 0, warnings };
    }

    const sources: ResearchSource[] = [];
    let webSourceCount = 0;
    let localSourceCount = 0;
    let invalidCount = 0;

    for (const rawDoc of parsed) {
        const result = DocSchema.safeParse(rawDoc);
        if (!result.success) {
            invalidCount += 1;
            continue;
        }
        const doc = result.data;
        const checkedUrl = validateWebUrl(doc.sourceUri);
        const isLocal = checkedUrl.isFile;
        if (isLocal) localSourceCount += 1;
        else webSourceCount += 1;

        const safeTitle = isLocal
            ? 'Your question'
            : doc.title !== undefined && doc.title.trim() !== ''
              ? redactFileUris(doc.title.trim())
              : null;
        const excerpt = redactFileUris(doc.body.slice(0, MAX_EXCERPT_CHARS));

        sources.push({
            id: doc.id,
            title: safeTitle,
            excerpt,
            url: checkedUrl.url,
            host: checkedUrl.host,
            isLocal,
        });
    }

    if (invalidCount > 0) {
        warnings.push(`${invalidCount} malformed source ${invalidCount === 1 ? 'entry was' : 'entries were'} skipped.`);
    }
    return { sources, webSourceCount, localSourceCount, warnings };
}

function mapReportAvailability(read: SafeReadResult): Availability {
    if (read.ok) return read.text.trim() === '' ? 'missing' : 'available';
    if (read.reason === 'oversized') return 'oversized';
    if (read.reason === 'missing') return 'missing';
    return 'invalid';
}

/** Create the `/api/research` request handler backed by `options.worksDir`. */
export function createResearchHandler(options: ResearchBoardOptions): {
    handleRequest: (request: Request) => Promise<Response | null>;
} {
    const researchRoot = join(options.worksDir, RESEARCH_DIR_NAME);

    async function handleList(url: URL): Promise<Response> {
        for (const key of url.searchParams.keys()) {
            if (!ALLOWED_LIST_PARAMS.has(key)) {
                return jsonResponse(
                    { code: 'research.query.invalid', message: `Unknown query parameter '${key}'.` },
                    400,
                );
            }
        }
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        const statusParam = url.searchParams.get('status');
        let statusFilter: ResearchStatus | null = null;
        if (statusParam !== null && statusParam !== '') {
            if (!VALID_STATUSES.has(statusParam as ResearchStatus)) {
                return jsonResponse(
                    { code: 'research.query.invalid', message: `Invalid status filter '${statusParam}'.` },
                    400,
                );
            }
            statusFilter = statusParam as ResearchStatus;
        }
        const cursorParam = url.searchParams.get('cursor');
        let cursor: CursorPayload | null = null;
        if (cursorParam !== null && cursorParam !== '') {
            cursor = decodeCursor(cursorParam);
            if (cursor === null) {
                return jsonResponse({ code: 'research.query.invalid', message: 'Malformed cursor.' }, 400);
            }
        }

        const actionsEnabled = await options.actionsEnabled();
        const entries = enumerateEntries(researchRoot);
        const filtered = entries
            .map((e) => e.summary)
            .filter((item) => {
                if (q !== '' && !item.question.toLowerCase().includes(q)) return false;
                if (statusFilter !== null && item.status !== statusFilter) return false;
                return true;
            });

        const afterCursor = cursor === null ? filtered : filtered.filter((item) => isStrictlyAfterCursor(item, cursor));
        const pageItems = afterCursor.slice(0, RESEARCH_PAGE_SIZE);
        const nextCursor =
            afterCursor.length > RESEARCH_PAGE_SIZE && pageItems.length > 0
                ? encodeCursor(pageItems[pageItems.length - 1] as ResearchSummary)
                : null;

        const body: ResearchPage = {
            items: pageItems,
            nextCursor,
            actionsEnabled,
        };
        return jsonResponse(body, 200);
    }

    async function handleDetail(rawId: string): Promise<Response> {
        let id: string;
        try {
            id = decodeURIComponent(rawId);
        } catch {
            return jsonResponse({ code: 'research.id.invalid', message: 'Malformed research ID.' }, 400);
        }
        if (id === '' || id.includes('/') || id.includes('\\') || id.includes('\0')) {
            return jsonResponse({ code: 'research.not_found', message: 'Research request not found.' }, 404);
        }

        const entry = enumerateEntries(researchRoot).find((item) => item.id === id);
        if (entry === undefined) {
            return jsonResponse({ code: 'research.not_found', message: 'Research request not found.' }, 404);
        }

        const reportRelParts = entry.reportPath.split('/');
        const docsRelParts = entry.docsPath.split('/');
        const reportRead = safeReadFile(researchRoot, [entry.dirName, ...reportRelParts], MAX_REPORT_BYTES);
        const reportAvailability = mapReportAvailability(reportRead);
        const report = reportRead.ok ? reportRead.text : null;

        const warnings: string[] = ['Generated from one search. Check sources before use.'];
        if (entry.summary.createdAtEstimated === true) {
            warnings.push('Date is estimated from legacy file modification time.');
        }
        if (!reportRead.ok) {
            if (reportRead.reason === 'oversized') {
                warnings.push('Report exceeds the 2 MiB size limit and was omitted.');
            } else if (reportRead.reason === 'symlink') {
                warnings.push('Report was rejected because it uses a symlink.');
            } else if (reportRead.reason === 'missing') {
                warnings.push('Report file is missing.');
            } else {
                warnings.push('Report file could not be read safely.');
            }
        }

        const docs = projectSources(researchRoot, [entry.dirName, ...docsRelParts]);
        warnings.push(...docs.warnings);

        let status: ResearchStatus = entry.summary.status;
        let stage: string | null = null;
        let error: string | null = null;

        if (entry.origin === 'board' && options.resolveBoardStatus !== undefined) {
            const resolved = await options.resolveBoardStatus(
                entry.summary,
                reportRead.ok && reportRead.text.trim() !== '',
            );
            status = resolved.status;
            stage = resolved.stage;
            error = resolved.error;
        }

        const detail: ResearchDetail = {
            ...entry.summary,
            status,
            report,
            reportAvailability,
            sources: docs.sources,
            webSourceCount: docs.webSourceCount,
            localSourceCount: docs.localSourceCount,
            warnings,
            stage,
            error,
        };
        return jsonResponse(detail, 200);
    }

    async function handleRequest(request: Request): Promise<Response | null> {
        const url = new URL(request.url);
        if (url.pathname === '/api/research/requests') {
            if (request.method === 'GET' || request.method === 'HEAD') return handleList(url);
            return jsonResponse({ code: 'research.method.refused', message: 'Method not allowed.' }, 405);
        }
        const detailMatch = /^\/api\/research\/requests\/([^/]+)$/.exec(url.pathname);
        if (detailMatch !== null) {
            if (request.method === 'GET' || request.method === 'HEAD') return handleDetail(detailMatch[1] ?? '');
            return jsonResponse({ code: 'research.method.refused', message: 'Method not allowed.' }, 405);
        }
        if (url.pathname === '/api/research' || url.pathname.startsWith('/api/research/')) {
            return jsonResponse({ code: 'research.route.unknown', message: 'Unknown research route.' }, 404);
        }
        return null;
    }

    return { handleRequest };
}
