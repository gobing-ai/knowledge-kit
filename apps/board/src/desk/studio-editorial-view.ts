/**
 * Editorial & Visual Studio view models (G87, task 0558).
 *
 * Pure projections over an item's Markdown body and production rows: Document Outline, sanitized
 * preview blocks, the three Quality & Safety judge cards, locale variant tabs, the four-branch image
 * job body and the lifecycle stepper step. Kit-free on purpose — a type-only import from the HTTP
 * client, no React, no `@gobing-ai/spur/board/ui` — so the Bun suite covers every branch without a
 * browser and the JSX stays thin.
 */

import type { DeskProductionRow } from './client';

/** The production row fields these view models read (any `DeskProductionRow` satisfies it). */
export type EditorialProductionRow = Pick<DeskProductionRow, 'kind' | 'status' | 'outputJson'> & {
    /** Epoch ms the row was written, when the item detail row carries it. */
    createdAt?: number;
};

// ── Document Outline ────────────────────────────────────────────────────────────────────────────

/** One `##` / `###` heading of the left rail's Document Outline. */
export interface OutlineHeading {
    level: 2 | 3;
    /** Heading text without its leading hashes. */
    text: string;
    /** 1-based line number in the article body. */
    line: number;
    /** The `produce/regen` `anchor` when this heading's section carries a figure, else null. */
    figureAnchor: string | null;
}

const FENCE_LINE = /^\s*(```|~~~)/;
const HEADING_LINE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FIGURE_COMMENT = /^<!--\s*kk-figure:(.+?)\s*-->$/;
const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const HR_LINE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const LIST_MARKER = /^\s*([-*+]|\d+[.)])\s+(.*)$/;

function openFence(line: string): string | null {
    const match = FENCE_LINE.exec(line);
    return match === null ? null : (match[1] ?? '```');
}

/**
 * Extract the `##` / `###` headings of an article body with their line numbers.
 *
 * A section's `figureAnchor` is the heading text when the section holds an image line
 * (`![caption](figure-1.png)`) — the anchor `produce/regen` keys on — or an explicit
 * `<!-- kk-figure:anchor -->` comment, which wins when both appear. Fenced code is skipped, so a
 * `###` example inside a code block is never an outline entry.
 *
 * @param body - the article Markdown.
 */
export function extractMarkdownOutline(body: string): OutlineHeading[] {
    const headings: OutlineHeading[] = [];
    const lines = body.split('\n');
    let fence: string | null = null;
    let current: OutlineHeading | null = null;

    for (const [index, line] of lines.entries()) {
        const trimmed = line.trim();
        if (fence !== null) {
            if (trimmed.startsWith(fence)) fence = null;
            continue;
        }
        const opened = openFence(line);
        if (opened !== null) {
            fence = opened;
            continue;
        }
        const heading = HEADING_LINE.exec(line);
        if (heading !== null) {
            const level = (heading[1] ?? '').length;
            if (level === 2 || level === 3) {
                current = { level, text: (heading[2] ?? '').trim(), line: index + 1, figureAnchor: null };
                headings.push(current);
            }
            continue;
        }
        if (current === null) continue;
        const comment = FIGURE_COMMENT.exec(trimmed);
        if (comment !== null) {
            current.figureAnchor = (comment[1] ?? '').trim();
        } else if (current.figureAnchor === null && IMAGE_LINE.test(trimmed)) {
            current.figureAnchor = current.text;
        }
    }
    return headings;
}

// ── Sanitized Markdown preview ──────────────────────────────────────────────────────────────────

/** One preview block. Every text field is plain text the JSX renders as a React child, never HTML. */
export type MarkdownBlock =
    | { kind: 'heading'; level: number; text: string; line: number }
    | { kind: 'paragraph'; text: string; line: number }
    | { kind: 'list'; ordered: boolean; items: string[]; line: number }
    | { kind: 'code'; lang: string; text: string; line: number }
    | { kind: 'blockquote'; text: string; line: number }
    | { kind: 'hr'; line: number }
    | { kind: 'figure'; anchor: string | null; alt: string | null; src: string | null; line: number };

function isBlockBoundary(line: string): boolean {
    const trimmed = line.trim();
    return (
        trimmed === '' ||
        FENCE_LINE.test(line) ||
        HEADING_LINE.test(line) ||
        FIGURE_COMMENT.test(trimmed) ||
        IMAGE_LINE.test(trimmed) ||
        HR_LINE.test(line) ||
        trimmed.startsWith('>') ||
        LIST_MARKER.test(line)
    );
}

/**
 * Parse an article body into sanitized preview blocks.
 *
 * Covers ATX headings, paragraphs, ordered/unordered lists, fenced code (an unclosed fence runs to
 * the end of the body), blockquotes, `<!-- kk-figure:anchor -->` anchors and `![alt](src)` image
 * lines. Raw HTML is never interpreted: `<script>…</script>` is paragraph text like any other.
 *
 * @param body - the article Markdown.
 */
export function parseMarkdownBlocks(body: string): MarkdownBlock[] {
    const blocks: MarkdownBlock[] = [];
    const lines = body.split('\n');
    let index = 0;

    while (index < lines.length) {
        const line = lines[index] ?? '';
        const trimmed = line.trim();
        if (trimmed === '') {
            index += 1;
            continue;
        }

        const fence = openFence(line);
        if (fence !== null) {
            const start = index + 1;
            const lang = trimmed.slice(fence.length).trim();
            const code: string[] = [];
            index += 1;
            while (index < lines.length && !(lines[index] ?? '').trim().startsWith(fence)) {
                code.push(lines[index] ?? '');
                index += 1;
            }
            index += 1;
            blocks.push({ kind: 'code', lang, text: code.join('\n'), line: start });
            continue;
        }

        const heading = HEADING_LINE.exec(line);
        if (heading !== null) {
            blocks.push({
                kind: 'heading',
                level: (heading[1] ?? '').length,
                text: (heading[2] ?? '').trim(),
                line: index + 1,
            });
            index += 1;
            continue;
        }

        const comment = FIGURE_COMMENT.exec(trimmed);
        if (comment !== null) {
            blocks.push({ kind: 'figure', anchor: (comment[1] ?? '').trim(), alt: null, src: null, line: index + 1 });
            index += 1;
            continue;
        }

        const image = IMAGE_LINE.exec(trimmed);
        if (image !== null) {
            blocks.push({
                kind: 'figure',
                anchor: null,
                alt: image[1] ?? '',
                src: (image[2] ?? '').trim(),
                line: index + 1,
            });
            index += 1;
            continue;
        }

        if (HR_LINE.test(line)) {
            blocks.push({ kind: 'hr', line: index + 1 });
            index += 1;
            continue;
        }

        if (trimmed.startsWith('>')) {
            const start = index + 1;
            const quote: string[] = [];
            while (index < lines.length && (lines[index] ?? '').trim().startsWith('>')) {
                quote.push((lines[index] ?? '').replace(/^\s*>\s?/, ''));
                index += 1;
            }
            blocks.push({ kind: 'blockquote', text: quote.join('\n').trim(), line: start });
            continue;
        }

        const marker = LIST_MARKER.exec(line);
        if (marker !== null) {
            const ordered = /^\d/.test(marker[1] ?? '');
            const start = index + 1;
            const items: string[] = [];
            while (index < lines.length) {
                const candidate = lines[index] ?? '';
                const item = LIST_MARKER.exec(candidate);
                if (item !== null) {
                    if (/^\d/.test(item[1] ?? '') !== ordered) break;
                    items.push((item[2] ?? '').trim());
                    index += 1;
                    continue;
                }
                if (candidate.trim() === '') break;
                if (/^\s/.test(candidate) && items.length > 0) {
                    items[items.length - 1] = `${items[items.length - 1]} ${candidate.trim()}`;
                    index += 1;
                    continue;
                }
                break;
            }
            blocks.push({ kind: 'list', ordered, items, line: start });
            continue;
        }

        const start = index + 1;
        const paragraph: string[] = [];
        while (index < lines.length && !isBlockBoundary(lines[index] ?? '')) {
            paragraph.push((lines[index] ?? '').trim());
            index += 1;
        }
        blocks.push({ kind: 'paragraph', text: paragraph.join(' '), line: start });
    }
    return blocks;
}

// ── Quality & Safety judge cards ────────────────────────────────────────────────────────────────

/** The three shipped judges, in display order (mirrors `DEFAULT_JUDGES` in the CLI). */
export const QUALITY_JUDGES = ['taste-unslop', 'content-judge', 'content-safety'] as const;

/** One shipped judge id, without its `kk:` prefix. */
export type QualityJudge = (typeof QUALITY_JUDGES)[number];

/** A judge verdict; `UNKNOWN` when that judge has no recorded verdict. */
export type QualityVerdict = 'PASS' | 'FAIL' | 'NEEDS_REVISION' | 'UNKNOWN';

/** One Quality & Safety card in the right inspector. */
export interface QualityJudgeCard {
    judge: QualityJudge;
    /** The skill id operators see (`kk:<judge>`). */
    skill: string;
    verdict: QualityVerdict;
    /** True only for a `PASS`. */
    passed: boolean;
    findings: string[];
    /** Epoch ms of the quality production row, when the row carried one. */
    runAt?: number;
}

const KNOWN_VERDICTS: readonly QualityVerdict[] = ['PASS', 'FAIL', 'NEEDS_REVISION'];

interface JudgeReading {
    verdict: QualityVerdict;
    findings: string[];
}

function judgeOf(raw: unknown): QualityJudge | null {
    if (typeof raw !== 'string') return null;
    const bare = raw.startsWith('kk:') ? raw.slice(3) : raw;
    return (QUALITY_JUDGES as readonly string[]).includes(bare) ? (bare as QualityJudge) : null;
}

/** Read one quality production's `{ verdicts: [{skill, verdict, findings}] }`; null when unreadable. */
function readQualityOutput(raw: string | null): Map<QualityJudge, JudgeReading> | null {
    if (raw === null) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }
    if (typeof parsed !== 'object' || parsed === null) return null;
    const verdicts = (parsed as { verdicts?: unknown }).verdicts;
    if (!Array.isArray(verdicts)) return null;
    const readings = new Map<QualityJudge, JudgeReading>();
    for (const entry of verdicts) {
        if (typeof entry !== 'object' || entry === null) continue;
        const judge = judgeOf((entry as { skill?: unknown }).skill);
        if (judge === null) continue;
        const rawVerdict = (entry as { verdict?: unknown }).verdict;
        const verdict =
            typeof rawVerdict === 'string' && (KNOWN_VERDICTS as readonly string[]).includes(rawVerdict)
                ? (rawVerdict as QualityVerdict)
                : 'UNKNOWN';
        const rawFindings = (entry as { findings?: unknown }).findings;
        const findings = Array.isArray(rawFindings)
            ? rawFindings.filter((finding): finding is string => typeof finding === 'string')
            : [];
        readings.set(judge, { verdict, findings });
    }
    return readings.size === 0 ? null : readings;
}

/**
 * Project the latest `kind === 'quality'` production onto the three judge cards.
 *
 * A missing judge, a pending row, malformed JSON or an unknown verdict all read as `UNKNOWN` with
 * `passed: false` — never a throw and never a silent pass.
 *
 * @param productions - the item's production rows, newest first (the item detail order).
 */
export function parseQualityVerdicts(productions: readonly EditorialProductionRow[]): QualityJudgeCard[] {
    const latest = productions.find((row) => row.kind === 'quality');
    const readings = latest === undefined ? null : readQualityOutput(latest.outputJson);
    return QUALITY_JUDGES.map((judge) => {
        const reading = readings?.get(judge);
        const card: QualityJudgeCard = {
            judge,
            skill: `kk:${judge}`,
            verdict: reading?.verdict ?? 'UNKNOWN',
            passed: reading?.verdict === 'PASS',
            findings: reading?.findings ?? [],
        };
        if (latest?.createdAt !== undefined) card.runAt = latest.createdAt;
        return card;
    });
}

// ── Locale variant tabs ─────────────────────────────────────────────────────────────────────────

/** The frozen locale variants the freeze stage can write. */
export const LOCALE_CODES = ['zh', 'ja', 'en'] as const;

/** One frozen locale code. */
export type LocaleCode = (typeof LOCALE_CODES)[number];

/** One tab in the Article Workbench locale strip. */
export interface LocaleVariantTab {
    /** `'source'` or a locale code. */
    id: 'source' | LocaleCode;
    /** `Source` | `ZH` | `JA` | `EN`. */
    label: string;
    /** True for the original article, which is always present. */
    source: boolean;
    /** True when a frozen variant exists for this tab. */
    frozen: boolean;
    /** SHA-256 recorded in the freeze bundle, when present. */
    sha256?: string;
}

const VARIANT_KEY = /^(article|(source|zh|ja|en)-article)$/;

/**
 * Build the locale strip: `Source` plus one tab per frozen `zh` / `ja` / `en` variant.
 *
 * Variants come from the newest completed `freeze` production's `variants` digest map
 * (`4-publish/bundle.json` → `source-article` / `zh-article` / …) and, optionally, from a file
 * listing whose basenames carry those keys (`variants/zh-article.json`).
 *
 * @param productions - the item's production rows, newest first.
 * @param files - optional item file names or paths that may hold variant files.
 */
export function detectLocaleVariants(
    productions: readonly EditorialProductionRow[],
    files: readonly string[] = [],
): LocaleVariantTab[] {
    const frozen = new Map<string, string | undefined>();
    const freeze = productions.find((row) => row.kind === 'freeze' && row.status === 'done');
    if (freeze?.outputJson != null) {
        try {
            const parsed: unknown = JSON.parse(freeze.outputJson);
            const variants = (parsed as { variants?: unknown } | null)?.variants;
            if (typeof variants === 'object' && variants !== null) {
                for (const [key, digest] of Object.entries(variants as Record<string, unknown>)) {
                    if (VARIANT_KEY.test(key)) frozen.set(key, typeof digest === 'string' ? digest : undefined);
                }
            }
        } catch {
            /* malformed freeze output reads as no frozen variants */
        }
    }
    for (const file of files) {
        const base = file.split('/').pop() ?? '';
        const key = base.endsWith('.json') ? base.slice(0, -5) : base;
        if (VARIANT_KEY.test(key) && !frozen.has(key)) frozen.set(key, undefined);
    }

    // `freeze.ts` writes the source variant as `article`; `source-article` is an older spelling kept readable.
    const sourceKey = frozen.has('article') ? 'article' : frozen.has('source-article') ? 'source-article' : null;
    const sourceDigest = sourceKey === null ? undefined : frozen.get(sourceKey);
    const tabs: LocaleVariantTab[] = [
        {
            id: 'source',
            label: 'Source',
            source: true,
            frozen: sourceKey !== null,
            ...(sourceDigest === undefined ? {} : { sha256: sourceDigest }),
        },
    ];
    for (const locale of LOCALE_CODES) {
        const key = `${locale}-article`;
        if (!frozen.has(key)) continue;
        const digest = frozen.get(key);
        tabs.push({
            id: locale,
            label: locale.toUpperCase(),
            source: false,
            frozen: true,
            ...(digest === undefined ? {} : { sha256: digest }),
        });
    }
    return tabs;
}

// ── Cover projection ───────────────────────────────────────────────────────────────────────────

/** One figure anchored to an H2 heading (`coverJson.images[]`). */
export interface DeskCoverImage {
    anchor: string;
    caption: string;
    filename: string;
    prompt?: string;
}

/** The editable cover fields `coverJson` carries (0558 R3). */
export interface DeskCover {
    /** The stored cover prompt (`coverJson.cover`). */
    prompt: string;
    /** The overlay headline (`coverJson.coverText`). */
    coverText: string;
    /** The rendered cover file (`coverJson.coverFilename`), when one was written. */
    filename: string | null;
    images: DeskCoverImage[];
}

/**
 * Read the `{ cover, coverText, coverFilename, images[] }` blob `produce.ts` writes.
 *
 * Malformed or absent JSON reads as an empty cover — never a throw, never a half-parsed image row.
 *
 * @param coverJson - the item's `coverJson` column.
 */
export function parseDeskCover(coverJson: string | null): DeskCover {
    const empty: DeskCover = { prompt: '', coverText: '', filename: null, images: [] };
    if (coverJson === null || coverJson === '') return empty;
    let parsed: unknown;
    try {
        parsed = JSON.parse(coverJson);
    } catch {
        return empty;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return empty;
    const record = parsed as { cover?: unknown; coverText?: unknown; coverFilename?: unknown; images?: unknown };
    const images = Array.isArray(record.images)
        ? record.images.filter(
              (image): image is DeskCoverImage =>
                  typeof image === 'object' &&
                  image !== null &&
                  typeof (image as { anchor?: unknown }).anchor === 'string' &&
                  typeof (image as { filename?: unknown }).filename === 'string',
          )
        : [];
    return {
        prompt: typeof record.cover === 'string' ? record.cover : '',
        coverText: typeof record.coverText === 'string' ? record.coverText : '',
        filename: typeof record.coverFilename === 'string' && record.coverFilename !== '' ? record.coverFilename : null,
        images: images.map((image) => ({
            anchor: image.anchor,
            caption: typeof image.caption === 'string' ? image.caption : '',
            filename: image.filename,
            ...(typeof image.prompt === 'string' ? { prompt: image.prompt } : {}),
        })),
    };
}

/**
 * Merge the operator's cover headline/prompt edits into the stored `coverJson` object, keeping every
 * other field (images, format, style, coverFilename) the projection reads.
 */
export function mergeCoverEdits(
    coverJson: string | null,
    edits: { coverText: string; coverPrompt: string },
): Record<string, unknown> {
    let base: Record<string, unknown> = {};
    if (coverJson !== null && coverJson !== '') {
        try {
            const parsed: unknown = JSON.parse(coverJson);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                base = parsed as Record<string, unknown>;
            }
        } catch {
            /* a malformed cover blob reads as empty, like parseDeskCover */
        }
    }
    return { ...base, cover: edits.coverPrompt, coverText: edits.coverText };
}

// ── Image & XHS Cards Studio job body ───────────────────────────────────────────────────────────

/** The four `DeskImageJobSchema` branches. */
export const IMAGE_JOB_KINDS = ['cover', 'illustration', 'cards', 'free'] as const;

/** One image job branch. */
export type ImageJobKind = (typeof IMAGE_JOB_KINDS)[number];

/** Largest `count` `DeskImageJobSchema` accepts. */
export const MAX_IMAGE_COUNT = 4;

/** The image studio form as the operator filled it in. */
export interface ImageStudioForm {
    kind: ImageJobKind;
    prompt?: string;
    format?: string;
    style?: string;
    count?: number;
}

/** The `imageJob` object `POST /api/desk/produce` accepts. */
export interface ImageJobPayload {
    kind: ImageJobKind;
    prompt?: string;
    format?: string;
    style?: string;
    count?: number;
}

/** The body `POST /api/desk/produce` receives for one image job. */
export interface ImageJobRequest {
    mode: 'image';
    imageJob: ImageJobPayload;
}

/**
 * Build the `POST /api/desk/produce` body for one image job.
 *
 * Blank prompt/format/style are omitted so the schema's own defaults apply, and `count` is rounded
 * and clamped to `1..4` (a non-finite count is treated as unset).
 *
 * @param form - the branch, prompt and preset picks.
 */
export function buildImageJobRequest(form: ImageStudioForm): ImageJobRequest {
    const imageJob: ImageJobPayload = { kind: form.kind };
    const prompt = form.prompt?.trim() ?? '';
    if (prompt !== '') imageJob.prompt = prompt;
    const format = form.format?.trim() ?? '';
    if (format !== '') imageJob.format = format;
    const style = form.style?.trim() ?? '';
    if (style !== '') imageJob.style = style;
    if (form.count !== undefined && Number.isFinite(form.count)) {
        imageJob.count = Math.min(MAX_IMAGE_COUNT, Math.max(1, Math.round(form.count)));
    }
    return { mode: 'image', imageJob };
}

/** One rendered image file and the job that produced it, when the production recorded one. */
export interface GalleryAsset {
    filename: string;
    /** The recorded `imageJob` of the production that rendered this file. */
    job?: ImageJobPayload;
}

const IMAGE_FILE = /\.(png|jpe?g|webp)$/i;

/** The validated `imageJob` a production's outputJson recorded, or undefined when absent/invalid. */
function imageJobPayloadOf(raw: unknown): ImageJobPayload | undefined {
    if (typeof raw !== 'object' || raw === null) return undefined;
    const record = raw as { kind?: unknown; prompt?: unknown; format?: unknown; style?: unknown; count?: unknown };
    if (typeof record.kind !== 'string' || !(IMAGE_JOB_KINDS as readonly string[]).includes(record.kind)) {
        return undefined;
    }
    const job: ImageJobPayload = { kind: record.kind as ImageJobKind };
    if (typeof record.prompt === 'string' && record.prompt.trim() !== '') job.prompt = record.prompt;
    if (typeof record.format === 'string' && record.format.trim() !== '') job.format = record.format;
    if (typeof record.style === 'string' && record.style.trim() !== '') job.style = record.style;
    if (typeof record.count === 'number' && Number.isFinite(record.count)) {
        job.count = Math.min(MAX_IMAGE_COUNT, Math.max(1, Math.round(record.count)));
    }
    return job;
}

/**
 * Every image file the item's productions rendered, in production order, paired with the job its
 * production recorded — image rows write `{ job, images:[filename…] }` and article rows
 * `{ plan, images }`, which `mediaFileOf` cannot read.
 */
export function imageGalleryOf(productions: readonly EditorialProductionRow[]): GalleryAsset[] {
    const seen = new Set<string>();
    const assets: GalleryAsset[] = [];
    for (const row of productions) {
        if (row.outputJson === null || row.outputJson === '') continue;
        let parsed: unknown;
        try {
            parsed = JSON.parse(row.outputJson);
        } catch {
            continue;
        }
        if (typeof parsed !== 'object' || parsed === null) continue;
        const images = (parsed as { images?: unknown }).images;
        if (!Array.isArray(images)) continue;
        const job = imageJobPayloadOf((parsed as { job?: unknown }).job);
        for (const entry of images) {
            const filename = typeof entry === 'string' ? entry : null;
            if (filename === null || !IMAGE_FILE.test(filename) || seen.has(filename)) continue;
            seen.add(filename);
            assets.push({ filename, ...(job === undefined ? {} : { job }) });
        }
    }
    return assets;
}

// ── Lifecycle stepper ───────────────────────────────────────────────────────────────────────────

/** The six stepper labels, in order. */
export const LIFECYCLE_STEPS = ['Idea', 'Plan', 'Draft', 'Quality', 'Freeze', 'Publish'] as const;

/** One stepper position: 0 Idea → 5 Publish. */
export type LifecycleStep = 0 | 1 | 2 | 3 | 4 | 5;

/** The item fields the stepper reads (any `DeskViewItem` satisfies it). */
export interface LifecycleItem {
    stage: string | null;
    status: string;
    publishedAt?: string | null;
}

const DRAFTED_STAGES: readonly string[] = ['drafting', 'review', 'ready'];
const DRAFT_KINDS: readonly string[] = ['draft', 'image', 'storyboard'];

/**
 * The stepper position an item has reached.
 *
 * The furthest recorded production wins (`publish` > `freeze` > `quality` > `draft`), with the
 * item's own fields filling the gaps: a published status/date is step 5, a stage past `idea` means
 * prose exists (step 2), and a completed `plan` production is step 1.
 *
 * @param item - the item's stage/status/publishedAt.
 * @param productions - the item's production rows.
 */
export function computeLifecycleStep(
    item: LifecycleItem,
    productions: readonly Pick<EditorialProductionRow, 'kind' | 'status'>[],
): LifecycleStep {
    if (item.status === 'published' || item.stage === 'published' || (item.publishedAt ?? '') !== '') return 5;
    const done = new Set(productions.filter((row) => row.status === 'done').map((row) => row.kind));
    if (done.has('publish')) return 5;
    if (done.has('freeze')) return 4;
    if (done.has('quality')) return 3;
    if (DRAFT_KINDS.some((kind) => done.has(kind)) || DRAFTED_STAGES.includes(item.stage ?? '')) return 2;
    if (done.has('plan')) return 1;
    return 0;
}

// ── Inline Markdown tokens (zero HTML strings) ────────────────────────────────────────────────────

/** One inline token the sanitized Markdown preview renders as React children. */
export type InlineToken =
    | { kind: 'text'; text: string }
    | { kind: 'code'; text: string }
    | { kind: 'strong'; text: string }
    | { kind: 'em'; text: string }
    | { kind: 'del'; text: string }
    | { kind: 'link'; label: string; href: string };

const INLINE_PATTERN =
    /(`([^`]+)`)|(\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<>()]+)|(\*\*([^*]+)\*\*)|(~~([^~]+)~~)|(\*([^*]+)\*)/g;

/**
 * Tokenize inline Markdown for safe React rendering (`Features`-style inline code, links, bold,
 * strike, and italics). Only `http://` and `https://` URLs become links — any other scheme
 * (such as `javascript:`) stays literal plain text.
 *
 * @param text - one line or block of plain text.
 */
export function parseInlineMarkdown(text: string): InlineToken[] {
    if (text === '') return [];
    const tokens: InlineToken[] = [];
    let cursor = 0;

    for (const match of text.matchAll(INLINE_PATTERN)) {
        const index = match.index ?? 0;
        if (index > cursor) {
            tokens.push({ kind: 'text', text: text.slice(cursor, index) });
        }
        const [full, codeWrap, codeText, linkWrap, linkLabel, linkHref, bareUrl, boldWrap, boldText, delWrap, delText] =
            match;
        if (codeWrap !== undefined) {
            tokens.push({ kind: 'code', text: codeText ?? '' });
        } else if (linkWrap !== undefined) {
            tokens.push({ kind: 'link', label: linkLabel ?? '', href: linkHref ?? '' });
        } else if (bareUrl !== undefined) {
            tokens.push({ kind: 'link', label: bareUrl, href: bareUrl });
        } else if (boldWrap !== undefined) {
            tokens.push({ kind: 'strong', text: boldText ?? '' });
        } else if (delWrap !== undefined) {
            tokens.push({ kind: 'del', text: delText ?? '' });
        } else {
            tokens.push({ kind: 'em', text: match[12] ?? '' });
        }
        cursor = index + full.length;
    }

    if (cursor < text.length) {
        tokens.push({ kind: 'text', text: text.slice(cursor) });
    }
    return tokens;
}
