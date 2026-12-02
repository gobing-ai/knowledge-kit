import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { NormalizeStageError, type WikiNormalizeManifest } from './wiki-normalize-stages';

export const WIKI_DOC_MAX_PAGES = 25;
export const WIKI_IMAGE_MAX_PIXELS = 20_000_000;
export const WIKI_NORM_TEXT_MAX_BYTES = 2 * 1024 * 1024;
export const WIKI_PAGE_TIMEOUT_MS = 60_000;
export const WIKI_JOB_DEADLINE_MS = 900_000;

export type DocumentSourceLocator =
    | { type: 'line'; startLine: number; endLine: number }
    | { type: 'page'; page: number }
    | {
          type: 'box';
          page: number;
          x: number;
          y: number;
          width: number;
          height: number;
          imageWidth: number;
          imageHeight: number;
      };

export interface DocumentNormalizationResult {
    version: 1;
    inputId: string;
    captureId: string;
    originalSha256: string;
    mediaKind: 'text' | 'pdf' | 'image';
    normalizer: { name: string; version: string; parametersHash: string };
    text: string;
    segments: { text: string; locator: DocumentSourceLocator; confidence?: number }[];
    warnings: string[];
    bounds?: { pages?: number };
}

export interface ProcessRunResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    timedOut: boolean;
}

export type ProcessRunner = (cmd: string, args: string[], timeoutMs: number) => Promise<ProcessRunResult>;

export function runProcessDefault(cmd: string, args: string[], timeoutMs: number): Promise<ProcessRunResult> {
    return new Promise((resolve) => {
        const child = spawn(cmd, args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let timedOut = false;

        child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
        child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

        const timer = setTimeout(() => {
            timedOut = true;
            if (child.pid !== undefined) {
                try {
                    process.kill(-child.pid, 'SIGKILL');
                } catch {
                    try {
                        child.kill('SIGKILL');
                    } catch {
                        // Ignore already-exited process.
                    }
                }
            }
        }, timeoutMs);

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({ exitCode: 127, stdout: '', stderr: err.message, timedOut });
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({
                exitCode: code ?? 1,
                stdout: Buffer.concat(stdoutChunks).toString('utf8'),
                stderr: Buffer.concat(stderrChunks).toString('utf8'),
                timedOut,
            });
        });
    });
}

function sha256(input: string): string {
    return createHash('sha256').update(input).digest('hex');
}

export function findExecutableOnPath(name: string, pathEnv = process.env.PATH ?? ''): string | undefined {
    for (const dir of pathEnv.split(delimiter)) {
        if (!dir) continue;
        const candidate = join(dir, name);
        try {
            accessSync(candidate, constants.X_OK);
            return candidate;
        } catch {
            // Try next PATH entry.
        }
    }
    return undefined;
}

export interface DocumentCapabilities {
    pdfinfo: string;
    pdftotext: string;
    pdftoppm: string;
    tesseract: string;
    versionString: string;
}

export async function probeDocumentCapabilities(
    runner: ProcessRunner = runProcessDefault,
    pathEnv = process.env.PATH ?? '',
): Promise<DocumentCapabilities> {
    const pdfinfo = findExecutableOnPath('pdfinfo', pathEnv);
    if (!pdfinfo) throw new NormalizeStageError('capability.unavailable', 'pdfinfo');
    const pdftotext = findExecutableOnPath('pdftotext', pathEnv);
    if (!pdftotext) throw new NormalizeStageError('capability.unavailable', 'pdftotext');
    const pdftoppm = findExecutableOnPath('pdftoppm', pathEnv);
    if (!pdftoppm) throw new NormalizeStageError('capability.unavailable', 'pdftoppm');
    const tesseract = findExecutableOnPath('tesseract', pathEnv);
    if (!tesseract) throw new NormalizeStageError('capability.unavailable', 'tesseract');

    const langsRes = await runner(tesseract, ['--list-langs'], WIKI_PAGE_TIMEOUT_MS);
    if (langsRes.timedOut) throw new NormalizeStageError('deadline', 'tesseract --list-langs timed out');
    if (langsRes.exitCode !== 0) {
        throw new NormalizeStageError('capability.unavailable', 'tesseract --list-langs failed');
    }
    const langs = new Set(
        langsRes.stdout
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l !== '' && !l.startsWith('List of available languages')),
    );
    for (const req of ['eng', 'chi_sim']) {
        if (!langs.has(req)) {
            throw new NormalizeStageError('capability.unavailable', `tesseract lang ${req}`);
        }
    }

    const [pdfVerRes, tessVerRes] = await Promise.all([
        runner(pdftotext, ['-v'], 5000),
        runner(tesseract, ['--version'], 5000),
    ]);
    const pdfVer = (pdfVerRes.stderr || pdfVerRes.stdout).split('\n')[0]?.trim() ?? 'pdftotext';
    const tessVer = (tessVerRes.stdout || tessVerRes.stderr).split('\n')[0]?.trim() ?? 'tesseract';

    return {
        pdfinfo,
        pdftotext,
        pdftoppm,
        tesseract,
        versionString: `${pdfVer}; ${tessVer}`,
    };
}

export function probeImageDimensions(filePath: string, format: string): { width: number; height: number } {
    const buf = readFileSync(filePath);
    if (format === 'png') {
        if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
            throw new NormalizeStageError('media.invalid', 'invalid PNG signature');
        }
        if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
            throw new NormalizeStageError('media.invalid', 'missing PNG IHDR chunk');
        }
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        if (width <= 0 || height <= 0) throw new NormalizeStageError('media.invalid', 'invalid PNG dimensions');
        if (width * height > WIKI_IMAGE_MAX_PIXELS) {
            throw new NormalizeStageError('budget.exceeded', `image ${width}x${height} exceeds 20 MP`);
        }
        return { width, height };
    }

    if (format === 'jpeg') {
        if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
            throw new NormalizeStageError('media.invalid', 'invalid JPEG signature');
        }
        let offset = 2;
        while (offset + 4 < buf.length) {
            if (buf[offset] !== 0xff) {
                offset += 1;
                continue;
            }
            const marker = buf[offset + 1] ?? 0;
            if (marker === 0xd8 || marker === 0xd9 || marker === 0x00) {
                offset += 2;
                continue;
            }
            if (offset + 4 > buf.length) break;
            const segLen = buf.readUInt16BE(offset + 2);
            if (segLen < 2) break;
            const isSof =
                (marker >= 0xc0 && marker <= 0xc3) ||
                (marker >= 0xc5 && marker <= 0xc7) ||
                (marker >= 0xc9 && marker <= 0xcb) ||
                (marker >= 0xcd && marker <= 0xcf);
            if (isSof && offset + 9 <= buf.length) {
                const height = buf.readUInt16BE(offset + 5);
                const width = buf.readUInt16BE(offset + 7);
                if (width <= 0 || height <= 0) {
                    throw new NormalizeStageError('media.invalid', 'invalid JPEG dimensions');
                }
                if (width * height > WIKI_IMAGE_MAX_PIXELS) {
                    throw new NormalizeStageError('budget.exceeded', `image ${width}x${height} exceeds 20 MP`);
                }
                return { width, height };
            }
            offset += 2 + segLen;
        }
        throw new NormalizeStageError('media.invalid', 'missing JPEG SOF dimensions');
    }

    throw new NormalizeStageError('media.invalid', `unsupported image format '${format}'`);
}

function assertTextBudget(text: string): void {
    if (text.trim() === '') {
        throw new NormalizeStageError('recognition.empty', 'empty normalized text');
    }
    if (Buffer.byteLength(text, 'utf8') > WIKI_NORM_TEXT_MAX_BYTES) {
        throw new NormalizeStageError('budget.exceeded', `normalized text exceeds ${WIKI_NORM_TEXT_MAX_BYTES} bytes`);
    }
}

export function normalizeText(ctx: {
    manifest: WikiNormalizeManifest;
    originalPath: string;
}): DocumentNormalizationResult {
    const rawBytes = readFileSync(ctx.originalPath);
    let decoded: string;
    try {
        decoded = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
    } catch {
        throw new NormalizeStageError('media.invalid', 'invalid UTF-8 text');
    }
    assertTextBudget(decoded);

    const lines = decoded.replace(/\r\n/g, '\n').split('\n');
    const segments: { text: string; locator: DocumentSourceLocator }[] = [];
    let paraLines: string[] = [];
    let paraStart = 1;

    const flush = (endLine: number) => {
        const text = paraLines.join('\n').trim();
        if (text !== '') {
            segments.push({ text, locator: { type: 'line', startLine: paraStart, endLine } });
        }
        paraLines = [];
    };

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (line.trim() === '') {
            if (paraLines.length > 0) flush(i);
            paraStart = i + 2;
        } else {
            if (paraLines.length === 0) paraStart = i + 1;
            paraLines.push(line);
        }
    }
    if (paraLines.length > 0) flush(lines.length);
    if (segments.length === 0) {
        throw new NormalizeStageError('recognition.empty', 'no non-empty text segments');
    }

    const fullText = segments.map((s) => s.text).join('\n\n');
    assertTextBudget(fullText);

    return {
        version: 1,
        inputId: ctx.manifest.inputId,
        captureId: ctx.manifest.captureId,
        originalSha256: ctx.manifest.sha256,
        mediaKind: 'text',
        normalizer: {
            name: 'kk-wiki-text',
            version: '1.0.0',
            parametersHash: sha256('utf8-paragraph-lines-v1'),
        },
        text: fullText,
        segments,
        warnings: [],
    };
}

interface TsvWord {
    block: string;
    par: string;
    line: string;
    left: number;
    top: number;
    width: number;
    height: number;
    conf: number;
    text: string;
}

export function parseTesseractTsv(
    tsv: string,
    page: number,
    imageWidth: number,
    imageHeight: number,
): { text: string; locator: DocumentSourceLocator; confidence?: number }[] {
    const rows = tsv.split('\n');
    const groups = new Map<string, TsvWord[]>();

    for (let i = 1; i < rows.length; i += 1) {
        const row = rows[i]?.trimEnd();
        if (!row) continue;
        const cols = row.split('\t');
        if (cols.length < 12) continue;
        if (cols[0] !== '5') continue;
        const conf = Number(cols[10]);
        const text = (cols[11] ?? '').trim();
        if (!Number.isFinite(conf) || conf < 0 || text === '') continue;

        const left = Math.max(0, Math.min(imageWidth, Number(cols[6])));
        const top = Math.max(0, Math.min(imageHeight, Number(cols[7])));
        const width = Math.max(1, Math.min(imageWidth - left, Number(cols[8])));
        const height = Math.max(1, Math.min(imageHeight - top, Number(cols[9])));
        if (![left, top, width, height].every(Number.isFinite)) continue;

        const key = `${cols[2]}:${cols[3]}:${cols[4]}`;
        const list = groups.get(key) ?? [];
        list.push({
            block: cols[2] ?? '0',
            par: cols[3] ?? '0',
            line: cols[4] ?? '0',
            left,
            top,
            width,
            height,
            conf,
            text,
        });
        groups.set(key, list);
    }

    const segments: { text: string; locator: DocumentSourceLocator; confidence?: number }[] = [];
    for (const words of groups.values()) {
        const minX = Math.min(...words.map((w) => w.left));
        const minY = Math.min(...words.map((w) => w.top));
        const maxX = Math.max(...words.map((w) => w.left + w.width));
        const maxY = Math.max(...words.map((w) => w.top + w.height));
        const meanConf = words.reduce((acc, w) => acc + w.conf, 0) / words.length;
        segments.push({
            text: words.map((w) => w.text).join(' '),
            locator: {
                type: 'box',
                page,
                x: minX,
                y: minY,
                width: Math.max(1, maxX - minX),
                height: Math.max(1, maxY - minY),
                imageWidth,
                imageHeight,
            },
            confidence: Math.round(meanConf * 100) / 100,
        });
    }
    return segments;
}

async function runOcrOnPng(
    tesseract: string,
    pngPath: string,
    page: number,
    imageWidth: number,
    imageHeight: number,
    runner: ProcessRunner,
): Promise<{ text: string; locator: DocumentSourceLocator; confidence?: number }[]> {
    const res = await runner(
        tesseract,
        [pngPath, 'stdout', '-l', 'eng+chi_sim', '--psm', '3', 'tsv'],
        WIKI_PAGE_TIMEOUT_MS,
    );
    if (res.timedOut) throw new NormalizeStageError('deadline', `tesseract page ${page} timed out`);
    if (res.exitCode !== 0) {
        throw new NormalizeStageError('media.invalid', `tesseract failed on page ${page}: ${res.stderr.trim()}`);
    }
    const segs = parseTesseractTsv(res.stdout, page, imageWidth, imageHeight);
    if (segs.length === 0) {
        throw new NormalizeStageError('recognition.empty', `no OCR words recognized on page ${page}`);
    }
    return segs;
}

export async function normalizePdf(
    ctx: { manifest: WikiNormalizeManifest; originalPath: string },
    deps: { runner?: ProcessRunner; pathEnv?: string } = {},
): Promise<DocumentNormalizationResult> {
    const runner = deps.runner ?? runProcessDefault;
    const caps = await probeDocumentCapabilities(runner, deps.pathEnv);
    const jobStart = Date.now();

    const infoRes = await runner(caps.pdfinfo, [ctx.originalPath], WIKI_PAGE_TIMEOUT_MS);
    if (infoRes.timedOut) throw new NormalizeStageError('deadline', 'pdfinfo timed out');
    if (infoRes.exitCode !== 0) {
        throw new NormalizeStageError('media.invalid', `pdfinfo failed: ${infoRes.stderr.trim()}`);
    }

    const encryptedMatch = /^Encrypted:\s*(.+)$/m.exec(infoRes.stdout);
    if (encryptedMatch?.[1]?.trim().toLowerCase().startsWith('yes')) {
        throw new NormalizeStageError('media.invalid', 'encrypted PDF is not supported');
    }
    const pagesMatch = /^Pages:\s*(\d+)/m.exec(infoRes.stdout);
    const pages = pagesMatch ? Number.parseInt(pagesMatch[1] ?? '', 10) : Number.NaN;
    if (!Number.isFinite(pages) || pages < 1) {
        throw new NormalizeStageError('media.invalid', 'could not parse PDF page count');
    }
    if (pages > WIKI_DOC_MAX_PAGES) {
        throw new NormalizeStageError('budget.exceeded', `PDF has ${pages} pages (max ${WIKI_DOC_MAX_PAGES})`);
    }

    const workDir = join(tmpdir(), `kk-wiki-norm-${ctx.manifest.captureId}`);
    mkdirSync(workDir, { recursive: true });
    const segments: { text: string; locator: DocumentSourceLocator; confidence?: number }[] = [];
    const warnings: string[] = [];
    let usedOcr = false;

    try {
        for (let p = 1; p <= pages; p += 1) {
            if (Date.now() - jobStart > WIKI_JOB_DEADLINE_MS) {
                throw new NormalizeStageError('deadline', 'normalization job exceeded 900s deadline');
            }
            const txtRes = await runner(
                caps.pdftotext,
                ['-f', String(p), '-l', String(p), '-layout', '-enc', 'UTF-8', ctx.originalPath, '-'],
                WIKI_PAGE_TIMEOUT_MS,
            );
            if (txtRes.timedOut) throw new NormalizeStageError('deadline', `pdftotext page ${p} timed out`);
            if (txtRes.exitCode !== 0) {
                throw new NormalizeStageError('media.invalid', `pdftotext failed on page ${p}`);
            }

            if (txtRes.stdout.trim() !== '') {
                segments.push({ text: txtRes.stdout.trim(), locator: { type: 'page', page: p } });
                continue;
            }

            // ponytail: OCR only text-empty pages; OCR inline images on text pages when required
            usedOcr = true;
            const prefix = join(workDir, `page-${p}`);
            const ppmRes = await runner(
                caps.pdftoppm,
                ['-f', String(p), '-l', String(p), '-r', '200', '-scale-to', '2048', '-png', ctx.originalPath, prefix],
                WIKI_PAGE_TIMEOUT_MS,
            );
            if (ppmRes.timedOut) throw new NormalizeStageError('deadline', `pdftoppm page ${p} timed out`);
            if (ppmRes.exitCode !== 0) {
                throw new NormalizeStageError('media.invalid', `pdftoppm failed on page ${p}`);
            }
            const pngName = readdirSync(workDir).find((f) => f.startsWith(`page-${p}`) && f.endsWith('.png'));
            if (!pngName) {
                throw new NormalizeStageError('media.invalid', `pdftoppm produced no PNG for page ${p}`);
            }
            const pngPath = join(workDir, pngName);
            const dims = probeImageDimensions(pngPath, 'png');
            const ocrSegs = await runOcrOnPng(caps.tesseract, pngPath, p, dims.width, dims.height, runner);
            segments.push(...ocrSegs);
        }
    } finally {
        if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
    }

    if (usedOcr) warnings.push('ocr-only-empty-pages');
    const coveredPages = new Set(segments.map((s) => (s.locator.type === 'line' ? 0 : s.locator.page)));
    if (coveredPages.size !== pages) {
        throw new NormalizeStageError('recognition.empty', `expected ${pages} pages, got ${coveredPages.size}`);
    }

    const fullText = segments.map((s) => s.text).join('\n\n');
    assertTextBudget(fullText);

    return {
        version: 1,
        inputId: ctx.manifest.inputId,
        captureId: ctx.manifest.captureId,
        originalSha256: ctx.manifest.sha256,
        mediaKind: 'pdf',
        normalizer: {
            name: 'poppler+tesseract',
            version: caps.versionString,
            parametersHash: sha256('pdf-r200-scale2048-eng+chi_sim-psm3'),
        },
        text: fullText,
        segments,
        warnings,
        bounds: { pages },
    };
}

export async function normalizeImage(
    ctx: { manifest: WikiNormalizeManifest; originalPath: string },
    deps: { runner?: ProcessRunner; pathEnv?: string } = {},
): Promise<DocumentNormalizationResult> {
    const runner = deps.runner ?? runProcessDefault;
    const dims = probeImageDimensions(ctx.originalPath, ctx.manifest.format);
    const caps = await probeDocumentCapabilities(runner, deps.pathEnv);
    const segments = await runOcrOnPng(caps.tesseract, ctx.originalPath, 1, dims.width, dims.height, runner);
    const fullText = segments.map((s) => s.text).join('\n\n');
    assertTextBudget(fullText);

    return {
        version: 1,
        inputId: ctx.manifest.inputId,
        captureId: ctx.manifest.captureId,
        originalSha256: ctx.manifest.sha256,
        mediaKind: 'image',
        normalizer: {
            name: 'tesseract',
            version: caps.versionString,
            parametersHash: sha256('image-eng+chi_sim-psm3'),
        },
        text: fullText,
        segments,
        warnings: [],
        bounds: { pages: 1 },
    };
}
