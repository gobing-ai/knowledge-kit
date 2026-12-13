/**
 * Lead-story `og:image` reference acquisition for `daily-cover` (task 0538).
 *
 * Node-builtins-only sibling of `daily-stages.ts`: runs synchronously via bounded `curl` calls so
 * the stage never stalls, never follows downgrades to HTTP, and leaves zero stray files on miss.
 * The caller gates invocation on an explicit `cover_ref_provider` setting — this module assumes
 * Plan B was requested and returns a typed hit/miss result without throwing.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    readFileSync,
    readSync,
    renameSync,
    statSync,
    unlinkSync,
} from 'node:fs';
import { join } from 'node:path';

export const COVER_REF_INSTRUCTION =
    'Use the reference image only for subject, composition and colour mood; re-render as an original editorial image; no text, logos, watermarks or faces; keep the upper-centre focal band and the empty dark lower third.';

const MAX_PAGE_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CURL_TIMEOUT_SEC = '5';
const CURL_MAX_REDIRS = '3';
const CURL_EXIT_FILESIZE = 63;

const SKIP_HOSTS = new Set(['news.google.com', 'youtube.com', 'youtu.be', 'news.ycombinator.com']);

const BASE_CURL_FLAGS = [
    '-fsSL',
    '--proto',
    '=https',
    '--proto-redir',
    '=https',
    '--max-redirs',
    CURL_MAX_REDIRS,
    '--max-time',
    CURL_TIMEOUT_SEC,
] as const;

export interface CurlResult {
    status: number | null;
    stdout: string;
    stderr: string;
}

export type CurlRunner = (args: string[]) => CurlResult;

export type LeadReferenceReason =
    | 'override'
    | 'cached'
    | 'hit'
    | 'disabled'
    | 'no-source'
    | 'non-https'
    | 'skip-host'
    | 'page-fetch'
    | 'no-og-image'
    | 'image-fetch'
    | 'content-type'
    | 'too-large'
    | 'stale-reference'
    | 'bad-magic'
    | 'write-failed';

export interface LeadReference {
    path: string | null;
    sha256?: string;
    url?: string;
    reason: LeadReferenceReason;
}

export interface AcquireLeadRefOptions {
    coverDir: string;
    runDate: string;
    sourceUri?: string;
    /** Presence activates source-bound cache and local file validation for planned scenes. */
    expectedDigest?: string;
    overrides?: string[];
    env?: NodeJS.ProcessEnv;
    curl?: CurlRunner;
}

function defaultCurl(args: string[]): CurlResult {
    const res = spawnSync('curl', args, { encoding: 'utf-8', maxBuffer: MAX_PAGE_BYTES + 65536 });
    return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function isFile(path: string): boolean {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

function safeUnlink(path: string): void {
    try {
        unlinkSync(path);
    } catch {
        // Ignore absent or already-removed scratch files.
    }
}

function isSkippedHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    for (const host of SKIP_HOSTS) {
        if (lower === host || lower.endsWith(`.${host}`)) return true;
    }
    return false;
}

function parseContentType(raw: string): 'jpg' | 'png' | null {
    const mime = raw.trim().split(';')[0]?.trim().toLowerCase() ?? '';
    if (mime === 'image/jpeg') return 'jpg';
    if (mime === 'image/png') return 'png';
    return null;
}

function sniffImageMagic(path: string): 'jpg' | 'png' | null {
    const header = Buffer.alloc(8);
    let bytesRead = 0;
    let fd: number | undefined;
    try {
        fd = openSync(path, 'r');
        bytesRead = readSync(fd, header, 0, 8, 0);
    } catch {
        return null;
    } finally {
        if (fd !== undefined) closeSync(fd);
    }
    if (bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'jpg';
    if (
        bytesRead >= 8 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47 &&
        header[4] === 0x0d &&
        header[5] === 0x0a &&
        header[6] === 0x1a &&
        header[7] === 0x0a
    ) {
        return 'png';
    }
    return null;
}

function miss(reason: LeadReferenceReason): LeadReference {
    console.error(`cover ref: miss (${reason})`);
    return { path: null, reason };
}

/** Extract the first HTTPS `og:image`, `og:image:secure_url`, or `twitter:image` URL from HTML. */
export function extractOgImageUrl(html: string, baseUrl: string): string | null {
    const patterns = [
        /<meta\b[^>]*\b(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*\bcontent=["']([^"']+)["']/gi,
        /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\b(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["']/gi,
    ];
    for (const pattern of patterns) {
        for (const match of html.matchAll(pattern)) {
            const raw = (match[1] ?? '').trim().replaceAll('&amp;', '&');
            if (!raw) continue;
            try {
                const resolved = new URL(raw, baseUrl);
                if (resolved.protocol === 'https:') return resolved.toString();
            } catch {
                // Skip malformed URL candidates.
            }
        }
    }
    return null;
}

/**
 * Bounded lead-story reference acquisition:
 *  1. `KK_COVER_DISABLE_OG_REF=1` → miss (`disabled`), no I/O.
 *  2. First existing operator override path → hit (`override`), no network I/O.
 *  3. Existing `<coverDir>/<runDate>_07_cover_source-ref.{jpg,png}` → hit (`cached`), no network I/O.
 *  4. HTTPS fetch of `sourceUri` (≤1 MB, ≤5 s, ≤3 HTTPS redirects, non-aggregator host) → extract
 *     HTTPS `og:image` → HTTPS fetch of image (≤5 MB, ≤5 s, ≤3 HTTPS redirects) → verify
 *     `image/jpeg|image/png` content-type AND matching magic bytes → atomic rename to
 *     `<runDate>_07_cover_source-ref.{jpg,png}`.
 *
 * Never throws: the caller invokes this outside its render try/catch, so a filesystem failure
 * after a validated download (ENOSPC, EACCES, EISDIR on rename) is a typed miss (`write-failed`)
 * that degrades to the pinned text-only render instead of costing the day its cover.
 */
export function acquireLeadReference(options: AcquireLeadRefOptions): LeadReference {
    try {
        const ref = acquireLeadReferenceUnguarded(options);
        if (options.expectedDigest === undefined || !ref.path) return ref;
        if (statSync(ref.path).size > MAX_IMAGE_BYTES) return miss('too-large');
        if (!sniffImageMagic(ref.path)) return miss('bad-magic');
        const sha256 = createHash('sha256').update(readFileSync(ref.path)).digest('hex');
        if (ref.reason === 'cached' && sha256 !== options.expectedDigest) return miss('stale-reference');
        return { ...ref, sha256 };
    } catch {
        safeUnlink(join(options.coverDir, `.${options.runDate}_07_cover_source-ref.tmp`));
        return miss('write-failed');
    }
}

function acquireLeadReferenceUnguarded(options: AcquireLeadRefOptions): LeadReference {
    const env = options.env ?? process.env;
    if (env.KK_COVER_DISABLE_OG_REF === '1') return miss('disabled');

    for (const candidate of options.overrides ?? []) {
        if (typeof candidate === 'string' && candidate.trim() !== '' && isFile(candidate.trim())) {
            const resolved = candidate.trim();
            console.error(`cover ref: override ${resolved}`);
            return { path: resolved, reason: 'override' };
        }
    }

    for (const ext of ['jpg', 'png'] as const) {
        const cached = join(options.coverDir, `${options.runDate}_07_cover_source-ref.${ext}`);
        if (isFile(cached)) {
            console.error(`cover ref: cached ${cached}`);
            return { path: cached, reason: 'cached' };
        }
    }

    const rawSource = (options.sourceUri ?? '').trim();
    if (rawSource === '') return miss('no-source');

    let sourceUrl: URL;
    try {
        sourceUrl = new URL(rawSource);
    } catch {
        return miss('non-https');
    }
    if (sourceUrl.protocol !== 'https:') return miss('non-https');
    if (isSkippedHost(sourceUrl.hostname)) return miss('skip-host');

    const curl = options.curl ?? defaultCurl;
    const page = curl([...BASE_CURL_FLAGS, '--max-filesize', String(MAX_PAGE_BYTES), sourceUrl.toString()]);
    if (page.status !== 0 || page.stdout.trim() === '') return miss('page-fetch');

    const ogUrl = extractOgImageUrl(page.stdout, sourceUrl.toString());
    if (ogUrl === null) return miss('no-og-image');

    if (!existsSync(options.coverDir)) mkdirSync(options.coverDir, { recursive: true });
    const tmpPath = join(options.coverDir, `.${options.runDate}_07_cover_source-ref.tmp`);
    safeUnlink(tmpPath);

    const img = curl([
        ...BASE_CURL_FLAGS,
        '--max-filesize',
        String(MAX_IMAGE_BYTES),
        '-w',
        '%{content_type}',
        '-o',
        tmpPath,
        ogUrl,
    ]);
    if (img.status === CURL_EXIT_FILESIZE) {
        safeUnlink(tmpPath);
        return miss('too-large');
    }
    if (img.status !== 0 || !isFile(tmpPath)) {
        safeUnlink(tmpPath);
        return miss('image-fetch');
    }

    const expectedExt = parseContentType(img.stdout);
    if (expectedExt === null) {
        safeUnlink(tmpPath);
        return miss('content-type');
    }

    const size = statSync(tmpPath).size;
    if (size === 0) {
        safeUnlink(tmpPath);
        return miss('bad-magic');
    }
    if (size > MAX_IMAGE_BYTES) {
        safeUnlink(tmpPath);
        return miss('too-large');
    }

    const sniffedExt = sniffImageMagic(tmpPath);
    if (sniffedExt === null || sniffedExt !== expectedExt) {
        safeUnlink(tmpPath);
        return miss('bad-magic');
    }

    const dest = join(options.coverDir, `${options.runDate}_07_cover_source-ref.${sniffedExt}`);
    renameSync(tmpPath, dest);
    console.error(`cover ref: hit ${ogUrl}`);
    return { path: dest, url: ogUrl, reason: 'hit' };
}
