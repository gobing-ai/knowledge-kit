import { createHash, randomBytes } from 'node:crypto';
import {
    closeSync,
    constants,
    fstatSync,
    lstatSync,
    mkdirSync,
    openSync,
    readdirSync,
    readSync,
    realpathSync,
    renameSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs';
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
import type { WorkflowLauncher } from '../desk/runs';

/** Directory name under `worksDir` holding Board and legacy STORM research attempts. */
export const RESEARCH_DIR_NAME = 'kk-storm-research';
/** Shipped workflow name launched for Online Research requests. */
export const RESEARCH_WORKFLOW_NAME = 'kk-storm-research';
/** Maximum number of history items returned per page. */
export const RESEARCH_PAGE_SIZE = 25;
/** Maximum byte size permitted for `request.json` and `topic.json` metadata files. */
export const MAX_METADATA_BYTES = 16 * 1024;
/** Maximum byte size permitted for `content.md` report files. */
export const MAX_REPORT_BYTES = 2 * 1024 * 1024;
/** Maximum byte size permitted for `docs.json` source bundles. */
export const MAX_DOCS_BYTES = 8 * 1024 * 1024;
/** Maximum byte size permitted for a `POST /api/research/requests` JSON body. */
export const MAX_REQUEST_BODY_BYTES = 8 * 1024;
/** Maximum Unicode code-point length permitted for a research question. */
export const MAX_QUESTION_CODEPOINTS = 500;
/** Maximum character length kept for each source excerpt. */
export const MAX_EXCERPT_CHARS = 300;

const CANONICAL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CANONICAL_UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BOARD_DIR_RE = /^board-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const VALID_STATUSES = new Set<ResearchStatus>(['queued', 'running', 'complete', 'failed', 'incomplete', 'unknown']);
const ALLOWED_LIST_PARAMS = new Set(['q', 'status', 'cursor']);
const FILE_URI_RE = /file:\/\/[^\s)"'<>]+/gi;
const UNSAFE_PATH_RE = /[`'"\\\r\n\0]|\$\(/;

function hasControlChar(text: string): boolean {
    for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp === undefined) continue;
        if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029) return true;
    }
    return false;
}
const STATUS_RESOLVE_CONCURRENCY = 4;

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
    /** Expected same-origin value for mutating `POST` requests. */
    boardOrigin?: string;
    /** Async workflow launcher for `POST /api/research/requests`. */
    launcher?: WorkflowLauncher;
    /** Hook for task 0592: resolve live Spur status/stage/error for a Board attempt. */
    resolveBoardStatus?: (
        summary: ResearchSummary,
        hasNonemptyReport: boolean,
    ) => Promise<{ status: ResearchStatus; stage: string | null; error: string | null }>;
}

/** Map a Spur run status and report availability to the Board {@link ResearchStatus}. */
export function mapSpurRunStatus(runStatus: string, hasNonemptyReport: boolean): ResearchStatus {
    const normalized = runStatus.trim().toLowerCase();
    if (normalized === 'pending' || normalized === 'queued') return 'queued';
    if (normalized === 'running') return 'running';
    if (normalized === 'failed' || normalized === 'cancelled') return 'failed';
    if (normalized === 'done' || normalized === 'completed') {
        return hasNonemptyReport ? 'complete' : 'incomplete';
    }
    return 'unknown';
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

function boardEntry(researchRoot: string, dirName: string, record: ResearchRequestRecord): EnumeratedEntry {
    const outputTopic = readTopicMode(researchRoot, [dirName, 'output', 'topic.json']);
    const mode = resolveBoardMode(record.mode, outputTopic.mode);
    return {
        id: dirName,
        dirName,
        dirPath: join(researchRoot, dirName),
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
            status: record.launchState === 'failed' ? 'failed' : 'unknown',
            ...(record.runId !== undefined ? { runId: record.runId } : {}),
        },
    };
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

            entries.push(boardEntry(researchRoot, dirName, record));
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

function writeAtomicFile(targetPath: string, content: string): void {
    const tmpPath = `${targetPath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
    try {
        writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
        renameSync(tmpPath, targetPath);
    } catch (err) {
        try {
            unlinkSync(tmpPath);
        } catch {
            // ignore cleanup errors
        }
        throw err;
    }
}

async function readBoundedBody(
    request: Request,
    maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
    const body = request.body;
    if (body === null) return { ok: true, text: '' };
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value !== undefined) {
                total += value.byteLength;
                if (total > maxBytes) {
                    await reader.cancel();
                    return { ok: false };
                }
                chunks.push(value);
            }
        }
    } finally {
        reader.releaseLock();
    }
    return { ok: true, text: Buffer.concat(chunks, total).toString('utf8') };
}

function validatePostPayload(
    raw: unknown,
): { ok: true; requestId: string; question: string } | { ok: false; message: string } {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        return { ok: false, message: 'Request body must be a JSON object.' };
    }
    const obj = raw as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length !== 2 || !Object.hasOwn(obj, 'requestId') || !Object.hasOwn(obj, 'question')) {
        return { ok: false, message: 'Request body must contain exactly requestId and question.' };
    }
    const requestId = obj.requestId;
    const questionRaw = obj.question;
    if (typeof requestId !== 'string' || !CANONICAL_UUID_V4_RE.test(requestId)) {
        return { ok: false, message: 'requestId must be a canonical lowercase UUID v4.' };
    }
    if (typeof questionRaw !== 'string') {
        return { ok: false, message: 'question must be a string.' };
    }
    const trimmed = questionRaw.trim();
    const codePoints = [...trimmed].length;
    if (codePoints < 1 || codePoints > MAX_QUESTION_CODEPOINTS) {
        return { ok: false, message: `question must be 1-${MAX_QUESTION_CODEPOINTS} characters.` };
    }
    if (hasControlChar(trimmed)) {
        return { ok: false, message: 'question must be a single line without control characters.' };
    }
    return { ok: true, requestId, question: trimmed };
}

function isSafeConfiguredPath(p: string): boolean {
    return p !== '' && !UNSAFE_PATH_RE.test(p);
}

function hasNoSymlinkAncestor(targetPath: string): boolean {
    try {
        const st = lstatSync(targetPath);
        return !st.isSymbolicLink() && st.isDirectory();
    } catch (err) {
        return (err as { code?: string }).code === 'ENOENT';
    }
}

async function resolveSummariesWithBound(
    entries: EnumeratedEntry[],
    researchRoot: string,
    resolver: ResearchBoardOptions['resolveBoardStatus'],
): Promise<ResearchSummary[]> {
    const out: ResearchSummary[] = new Array(entries.length);
    let nextIdx = 0;

    async function worker(): Promise<void> {
        while (true) {
            const i = nextIdx;
            nextIdx += 1;
            if (i >= entries.length) return;
            const entry = entries[i] as EnumeratedEntry;
            if (entry.origin !== 'board' || resolver === undefined) {
                out[i] = entry.summary;
                continue;
            }
            if (entry.requestRecord?.launchState === 'failed') {
                out[i] = { ...entry.summary, status: 'failed' };
                continue;
            }
            if (!entry.summary.runId || entry.requestRecord?.launchState !== 'accepted') {
                out[i] = { ...entry.summary, status: 'unknown' };
                continue;
            }
            const reportStat = safeStatRegularFile(researchRoot, [entry.dirName, 'output', 'content.md']);
            const hasNonemptyReport = reportStat.ok && reportStat.size > 0;
            const resolved = await resolver(entry.summary, hasNonemptyReport);
            out[i] = { ...entry.summary, status: resolved.status };
        }
    }

    const workers = Array.from({ length: Math.min(STATUS_RESOLVE_CONCURRENCY, Math.max(1, entries.length)) }, () =>
        worker(),
    );
    await Promise.all(workers);
    return out;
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
        const summaries = await resolveSummariesWithBound(entries, researchRoot, options.resolveBoardStatus);
        const filtered = summaries.filter((item) => {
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

    async function handlePost(request: Request): Promise<Response> {
        const expectedOrigin = options.boardOrigin ?? new URL(request.url).origin;
        const origin = request.headers.get('origin');
        if (origin === null || origin !== expectedOrigin) {
            return jsonResponse(
                { code: 'research.origin.refused', message: 'Explicit matching Origin required.' },
                403,
            );
        }
        if (!(await options.actionsEnabled())) {
            return jsonResponse({ code: 'research.actions.disabled', message: 'Board actions are disabled.' }, 403);
        }
        const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
        if (contentType.split(';', 1)[0]?.trim() !== 'application/json') {
            return jsonResponse(
                { code: 'research.content_type.invalid', message: 'Content-Type must be application/json.' },
                415,
            );
        }

        const bodyRead = await readBoundedBody(request, MAX_REQUEST_BODY_BYTES);
        if (!bodyRead.ok) {
            return jsonResponse({ code: 'research.body.oversized', message: 'Request body exceeds 8 KiB.' }, 413);
        }
        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(bodyRead.text);
        } catch {
            return jsonResponse({ code: 'research.body.invalid', message: 'Malformed JSON body.' }, 400);
        }
        const validated = validatePostPayload(parsedJson);
        if (!validated.ok) {
            return jsonResponse({ code: 'research.body.invalid', message: validated.message }, 400);
        }

        const { requestId, question } = validated;
        const attemptDirName = `board-${requestId}`;
        const attemptDir = join(researchRoot, attemptDirName);
        const requestPath = join(attemptDir, 'request.json');
        const questionPath = join(attemptDir, 'question.md');
        const outputDir = join(attemptDir, 'output');

        if (
            !isSafeConfiguredPath(options.worksDir) ||
            !isSafeConfiguredPath(researchRoot) ||
            !isSafeConfiguredPath(attemptDir) ||
            !hasNoSymlinkAncestor(options.worksDir) ||
            !hasNoSymlinkAncestor(researchRoot)
        ) {
            return jsonResponse(
                { code: 'research.path.unsafe', message: 'Configured works directory is unsafe for research launch.' },
                400,
            );
        }

        if (options.launcher === undefined) {
            return jsonResponse(
                { code: 'research.launcher.unavailable', message: 'Workflow launcher unavailable.' },
                503,
            );
        }

        mkdirSync(researchRoot, { recursive: true });
        try {
            mkdirSync(attemptDir, { recursive: false });
        } catch (err) {
            const code = (err as { code?: string }).code;
            if (code !== 'EEXIST') {
                return jsonResponse(
                    { code: 'research.storage.failed', message: 'Could not reserve attempt directory.' },
                    500,
                );
            }
            const existingRead = safeReadFile(researchRoot, [attemptDirName, 'request.json'], MAX_METADATA_BYTES);
            if (!existingRead.ok) {
                return jsonResponse(
                    {
                        code: 'research.conflict.busy',
                        message: 'Request key is currently initializing; retry shortly.',
                    },
                    409,
                );
            }
            const existingObj = parseJsonObject(existingRead.text);
            const existing = existingObj === null ? null : validateRequestRecord(existingObj, requestId);
            if (existing === null) {
                return jsonResponse(
                    { code: 'research.conflict.incomplete', message: 'Existing reservation is incomplete.' },
                    409,
                );
            }
            if (existing.question !== question) {
                return jsonResponse(
                    {
                        code: 'research.conflict.mismatch',
                        message: 'Request key was already used with a different question.',
                    },
                    409,
                );
            }
            if (existing.launchState === 'reserving') {
                return jsonResponse(
                    { code: 'research.conflict.busy', message: 'Request key is currently launching; retry shortly.' },
                    409,
                );
            }
            const entry = boardEntry(researchRoot, attemptDirName, existing);
            const [summary] = await resolveSummariesWithBound([entry], researchRoot, options.resolveBoardStatus);
            return jsonResponse(summary, 200);
        }

        const createdAt = new Date().toISOString();
        const reservingRecord: ResearchRequestRecord = {
            requestId,
            question,
            createdAt,
            mode: 'live',
            launchState: 'reserving',
        };
        try {
            writeAtomicFile(requestPath, JSON.stringify(reservingRecord));
            writeAtomicFile(questionPath, `# ${question}\n`);
            mkdirSync(outputDir, { recursive: true });
        } catch {
            return jsonResponse(
                { code: 'research.storage.failed', message: 'Could not initialize research attempt.' },
                500,
            );
        }

        let finalRecord: ResearchRequestRecord;
        let status: ResearchStatus;
        try {
            const launched = await options.launcher.launch({
                workflow: RESEARCH_WORKFLOW_NAME,
                vars: {
                    work_dir: outputDir,
                    input_file: questionPath,
                    topic: '',
                    maxResults: '8',
                },
            });
            const runId = launched.runId.trim();
            if (runId === '') {
                finalRecord = { ...reservingRecord, launchState: 'unknown' };
                status = 'unknown';
            } else {
                finalRecord = { ...reservingRecord, launchState: 'accepted', runId };
                status = 'queued';
            }
        } catch {
            finalRecord = { ...reservingRecord, launchState: 'unknown' };
            status = 'unknown';
        }

        try {
            writeAtomicFile(requestPath, JSON.stringify(finalRecord));
        } catch {
            finalRecord = { ...reservingRecord, launchState: 'unknown' };
            status = 'unknown';
        }

        const summary: ResearchSummary = {
            id: attemptDirName,
            question: finalRecord.question,
            createdAt: finalRecord.createdAt,
            origin: 'board',
            mode: finalRecord.mode,
            status,
            ...(finalRecord.runId !== undefined ? { runId: finalRecord.runId } : {}),
        };
        return jsonResponse(summary, 202);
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

        const warnings: string[] = [];
        if (report?.trim()) warnings.push('Generated from one search. Check sources before use.');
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
            if (entry.requestRecord?.launchState === 'failed') {
                status = 'failed';
            } else if (!entry.summary.runId || entry.requestRecord?.launchState !== 'accepted') {
                status = 'unknown';
            } else {
                const resolved = await options.resolveBoardStatus(
                    entry.summary,
                    reportRead.ok && reportRead.text.trim() !== '',
                );
                status = resolved.status;
                stage = resolved.stage;
                error = resolved.error;
            }
        }

        if (status === 'unknown' && entry.origin === 'board') {
            warnings.unshift(
                'This request may still be running. Refresh before starting another run to avoid duplicate cost.',
            );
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
            if (request.method === 'POST') return handlePost(request);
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
