import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { type Content, ContentSchema, type Doc, DocListSchema, splitSentences } from '@gobing-ai/kk-core';
import { atomicWriteJson, createNodeFileSystem, readJsonFile } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';

/**
 * episode-plan-gen: plan the daily episode from the blended `Doc[]`. Annotate
 * every doc first (MECE `metadata.category` + four 0–5 `metadata.scores` QC
 * dimensions — deterministic, no LLM), then mechanically select: score each doc
 * (source weight + normalized relevance + log-scaled engagement), dedup by
 * normalized URL then by title bigram similarity, keep the top N, and flag
 * English items for the workflow's translation step. Output is a Content whose `metadata.docs` carries the
 * selected `Doc[]`; the workflow extracts that array for downstream steps.
 *
 * Env: `EPISODE_PLAN_MAX_ITEMS` (default 20), `EPISODE_PLAN_DATE` (YYYYMMDD or
 * ISO, else today UTC). `--mode filter` (0094) adds the quality-controller gate:
 * annotated `Doc[]` in, category-allowlist + inclusive per-dimension minimums
 * out — survivors to `--out`, rejection audit to `<out>.rejected.json`; env
 * `QC_CATEGORIES` (default 'ai-news,ai-industry'),
 * `QC_MIN_QUALITY/IMPORTANCE/URGENCY/IMPACT` (defaults 2/3/2/1 — 0099 recalibration);
 * invalid values exit 1 (fail loud, no clamping). `--mode label` (0209) is the
 * labelling contract for `kk store label`: every input doc annotated
 * (`metadata.category`, `metadata.scores`, `metadata.needs_model`), no cap, dedup or
 * filter, written to `--out` with no audit sidecar.
 */

/** Tunable scoring knobs (kept here so the shape is greppable, not config-filed). */
const SOURCE_BASE: Record<string, number> = {
    aihot: 30, // human-curated feed — outranks everything at equal evidence
    rss: 12, // horizon-ranked feed items
    hackernews: 10,
    youtube: 8,
    github: 6,
    reddit: 5,
    grounding: 5,
    polymarket: 4,
};
const DEFAULT_SOURCE_BASE = 5;
const TITLE_SIMILARITY_THRESHOLD = 0.6; // character-bigram Jaccard
// Minimum body length for any substance credit (task 0138 D2). Scoring runs on blend-time bodies:
// the 2026-09-16 aihot stubs are 234-255 EN chars, substantive items are >=348 — a headline-echo
// stub must not reach `qc_min_quality=2` on its sourceUri bonus alone.
// ponytail: re-calibrate with evidence if a source ships legitimate 256-347-char items.
const STUB_BODY_FLOOR = 300;
const FRESHNESS_DAYS = 7; // a daily episode drops items published before this window (dogfood 20260906: aihot served a 2020-2025 blog archive as "selected")
const PER_SOURCE_CAP = 5; // one feed can't flood the episode even when all its items score high
const NON_NEWS_TAGS = new Set(['geopolitics', 'military-conflict', 'war']); // horizon finance-news tags (dogfood 20260906: Iran oil tankers in an AI episode)

/**
 * MECE category taxonomy for the annotate pass (v1 — tune later). classifyCategory
 * resolves first match wins: (1) a metadata.tags hit in TAG_CATEGORY, (2) a source
 * in NON_AI_SOURCES (default-deny — skips the keyword scan), (3) keyword signals in
 * the title + first 200 chars of the body, (4) default `non-ai`.
 */
export type Category = 'ai-news' | 'ai-technical' | 'ai-research' | 'ai-industry' | 'non-ai';

/** The four QC dimensions written to `metadata.scores`; each an integer 0–5 (v1 rubric — tune later). */
export interface DimensionScores {
    quality: number;
    importance: number;
    urgency: number;
    impact: number;
}

/**
 * tag (lowercased) → category; checked before any source or keyword signal. The
 * generic-AI / major-lab entries are the 0099 expansion (0098 dogfood r7: items tagged
 * OpenAI/AI/LLM fell through to `non-ai` under the v1 map).
 */
const TAG_CATEGORY: Record<string, Category> = {
    'ai-news': 'ai-news',
    ai: 'ai-news',
    'artificial-intelligence': 'ai-news',
    'generative-ai': 'ai-news',
    genai: 'ai-news',
    llm: 'ai-news',
    llms: 'ai-news',
    openai: 'ai-news',
    anthropic: 'ai-news',
    deepmind: 'ai-news',
    'google-deepmind': 'ai-news',
    'meta-ai': 'ai-news',
    mistral: 'ai-news',
    xai: 'ai-news',
    'coding-agents': 'ai-news',
    'coding agent': 'ai-news',
    research: 'ai-research',
    alignment: 'ai-research',
    'research-paper': 'ai-research',
    paper: 'ai-research',
    tutorial: 'ai-technical',
    guide: 'ai-technical',
    geopolitics: 'non-ai',
    'military-conflict': 'non-ai',
    war: 'non-ai',
};

/** Sources whose items are by default not AI content — the keyword scan is skipped for them. */
const NON_AI_SOURCES = new Set(['polymarket']);

/**
 * Curated AI sources: after the junk-phrase deny, everything from them defaults to `ai-news`
 * even when the title carries no keyword signal (20260917 dogfood: aihot items with clean but
 * signal-free titles fell to `non-ai`). Junk still wins — the deny is checked first.
 */
const AI_DEFAULT_SOURCES = new Set(['aihot']);

/** Ingest junk phrases (error logs, template checklists) — deny before any AI default or signal. */
const JUNK_KEYWORDS = ['error:', 'http error', 'unable to download'];

/**
 * Title/body keyword signals, scanned in array order (technical → news → industry);
 * first hit wins (after the junk deny and the AI_DEFAULT_SOURCES fallback).
 */
const CATEGORY_KEYWORDS: ReadonlyArray<{ category: Category; words: string[] }> = [
    {
        // Technical vocabulary: APIs, tutorials, benchmarks, architecture, inference.
        category: 'ai-technical',
        words: ['api', 'tutorial', 'benchmark', 'architecture', 'sdk', 'cli', 'quantization', 'inference', 'fine-tun'],
    },
    {
        // Launch/release/announce verbs + product names + the generic "ai" token and CJK
        // equivalents + the vendor/lab tokens the 20260917 funnel showed dying uncategorized
        // (vllm/glm/deepseek/qwen/mistral, 华为/英伟达 chip stories).
        category: 'ai-news',
        words: [
            'launch',
            'release',
            'announce',
            'unveil',
            'debuts',
            'ships',
            '发布',
            '上线',
            '推出',
            '开源',
            'ai',
            '人工智能',
            '大模型',
            'sora',
            'gpt',
            'chatgpt',
            'claude',
            'gemini',
            'llama',
            'grok',
            'copilot',
            'openai',
            'anthropic',
            'deepseek',
            'qwen',
            'vllm',
            'glm',
            'mistral',
            'nvidia',
            '英伟达',
            'huawei',
            '华为',
        ],
    },
    {
        // Company/funding/policy signals.
        category: 'ai-industry',
        words: [
            'funding',
            'raises',
            'acquisition',
            'acquires',
            'ipo',
            'valuation',
            'policy',
            'regulation',
            'lawsuit',
            '融资',
            '收购',
            '法案',
            '监管',
        ],
    },
];

/** Source-tier base for the importance dimension (derived from SOURCE_BASE tiers: aihot → 4, rss/hackernews → 3, tail → 2). */
const IMPORTANCE_BASE: Record<string, number> = { aihot: 4, rss: 3, hackernews: 3 };
const DEFAULT_IMPORTANCE = 2;

export interface PlanOptions {
    maxItems: number;
    date?: string; // episode date (YYYY-MM-DD); freshness is judged against it, default today
    /** Per-source slot cap (default PER_SOURCE_CAP = 5). */
    perSourceCap?: number;
    /** When true, backfill unused `maxItems` slots from `cap`-ped items in score order if other sources cannot fill the plan. */
    backfillCapped?: boolean;
    /** Out-collector: when provided, receives one audit row per input doc (input order via rowsOf). */
    audit?: PlanAuditRow[];
}

/** Per-doc selection trail (20260917 funnel: why did only 2 of 57 survive?). Disposition is the
 * LAST pipeline stage that touched the doc: gate (rejected) → url-merge (lost a URL collision)
 * → title-merge (absorbed by title similarity) → cap (per-source cap) → topN (rank beyond max)
 * → selected. */
export interface PlanAuditRow {
    id: string;
    source: string;
    title: string;
    category: Category;
    scores: DimensionScores;
    planScore: number | null;
    disposition: 'gate' | 'url-merge' | 'title-merge' | 'cap' | 'topN' | 'selected';
}

/** Sibling plan-audit path: `<out>.json` → `<out>.audit.json`. */
export function planAuditOutPath(outputPath: string): string {
    return outputPath.endsWith('.json')
        ? `${outputPath.slice(0, -'.json'.length)}.audit.json`
        : `${outputPath}.audit.json`;
}

/** Best-effort publication timestamp from mixed source metadata (aihot: publishedAt/discoveredAt; horizon: date). */
function docTimestamp(doc: Doc): number | null {
    const meta = asRecord(doc.metadata);
    for (const key of ['publishedAt', 'discoveredAt']) {
        const value = meta[key];
        if (typeof value === 'string' && value.trim()) {
            const t = Date.parse(value);
            if (Number.isFinite(t)) return t;
        }
    }
    const date = meta.date;
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date.trim())) {
        return Date.parse(date.trim().slice(0, 10));
    }
    return null;
}

/** Freshness + non-news gates applied before scoring/dedup (archived or off-topic items never enter the pool). */
/**
 * Platform-safety gate (operator rule 2026-09-29): China domestic politics stories never enter
 * the plan. Keyword heuristic — high-precision markers + top-leader names only; widen after
 * reviewing false negatives in the audit trail rather than pre-emptively (overblocking kills
 * legitimate AI-industry coverage).
 */
const CHINA_POLITICS_RE = /习近平|李克强|李强|党中央|政治局|中南海|政府工作报告|国台办|外交部发言人|两会/;
function isChinaPolitics(doc: Doc): boolean {
    return CHINA_POLITICS_RE.test(`${doc.title ?? ''}\n${(doc.body ?? '').slice(0, 2000)}`);
}

function passesGates(doc: Doc, planDate: string): boolean {
    if (isChinaPolitics(doc)) return false;
    const meta = asRecord(doc.metadata);
    const tags = Array.isArray(meta.tags) ? meta.tags.filter((t): t is string => typeof t === 'string') : [];
    if (tags.some((tag) => NON_NEWS_TAGS.has(tag.toLowerCase()))) return false;
    const published = docTimestamp(doc);
    if (published === null) return true; // undated sources (hackernews/reddit last30days) are curated same-day by construction
    return published >= Date.parse(planDate) - FRESHNESS_DAYS * 86_400_000;
}

/**
 * Research-note section headings: the horizon/last30days note format labels its sections with a
 * bold corner-bracket heading (`**「社区讨论」** 评论区…`, `**「背景」**`, `**「背景：GCN 架构」**`,
 * `**「方案」**`, …). Spoken from a VoiceScript segment they read as scaffolding, and the content
 * gates reject a segment that opens with one (`voice-gen`'s `voicescript.ts`, the
 * `validate-voicescript.ts` sidecar) — which fails the whole unattended daily run at the `script`
 * state (2026-10-03 「背景」/「社区讨论」, 2026-10-04 「社区讨论」). The bold corner-bracket markup is
 * the discriminator: these note bodies never bold-quote conversational prose, so the label list
 * stays open-ended.
 */
const SCAFFOLD_HEADING_RE = /^\s*\*\*\s*[「『][^」』\n]{1,80}[」』]\s*\*\*\s*[：:]?(?:\s+|$)/;

/** Strip `⭐️ x.y/10` ratings, `### [title](url)` heading copies and `**「label」**` research-note
 *  section headings from a body. A heading ahead of prose keeps the prose; a heading alone on its
 *  line disappears with it. */
export function cleanBody(body: string): string {
    const kept: string[] = [];
    for (const line of body.split('\n')) {
        const stripped = line.replace(SCAFFOLD_HEADING_RE, '');
        if (stripped.trim() === '' && line.trim() !== '') continue; // the line held only a heading
        kept.push(stripped);
    }
    return kept
        .join('\n')
        .replace(/⭐️\s*[\d.]+\s*\/\s*10/g, '')
        .replace(/^#{1,6}\s*\[[^\]]*\]\([^)]*\)\s*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Campaign/click parameters that never carry content identity. Mirrors the store's
 * `canonicalUrl` rule (`packages/kk-store/src/canonical-url.ts`) so a Doc dedups the same way
 * before and after ingest.
 */
const TRACKING_PARAMS = new Set(['ref', 'ref_src', 'fbclid', 'gclid']);

function isTrackingParam(name: string): boolean {
    const lower = name.toLowerCase();
    return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}

/**
 * Canonical URL key: drop the fragment, tracking params, trailing slash and `www.`/`amp.` prefixes.
 *
 * The query is KEPT (minus tracking) because for a large share of sources it IS the identity:
 * `youtube.com/watch?v=<id>` and `news.ycombinator.com/item?id=<id>` carry no path at all. Dropping
 * it collapsed 60 distinct videos and every hackernews post into one key, so `planEpisode`'s URL
 * dedup merged them away — 2026-11-23: a 40-doc pool reached the plan as 15 docs, 25 `url-merge`.
 */
export function normalizeUrl(raw: string | undefined): string | null {
    if (!raw) return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    const host = url.hostname.replace(/^(www|amp)\./, '');
    const path = url.pathname.replace(/\/+$/, '');
    const kept = [...url.searchParams.entries()]
        .filter(([name]) => !isTrackingParam(name))
        .sort(([aName, aValue], [bName, bValue]) => aName.localeCompare(bName) || aValue.localeCompare(bValue));
    const search = kept.length === 0 ? '' : `?${new URLSearchParams(kept).toString()}`;
    return `${url.protocol}//${host}${path}${search}`;
}

/** ASCII ratio of a string; > 0.5 on the title marks an English item. */
function asciiRatio(text: string): number {
    const chars = [...text].filter((c) => !/\s/.test(c));
    if (chars.length === 0) return 0;
    return chars.filter((c) => c.charCodeAt(0) < 128).length / chars.length;
}

/** Character-bigram set for Jaccard similarity. */
function bigrams(text: string): Set<string> {
    const s = text.replace(/\s+/g, ' ').trim().toLowerCase();
    const out = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
}

export function titleSimilarity(a: string, b: string): number {
    const A = bigrams(a);
    const B = bigrams(b);
    if (A.size === 0 || B.size === 0) return 0;
    let inter = 0;
    for (const g of A) if (B.has(g)) inter++;
    return inter / (A.size + B.size - inter);
}

function asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function toNumber(value: unknown): number | undefined {
    const n = typeof value === 'string' ? Number.parseFloat(value) : typeof value === 'number' ? value : Number.NaN;
    return Number.isFinite(n) ? n : undefined;
}

/** Largest engagement number across mixed units (points/comments/stars/...); 0 when empty. */
function maxEngagement(engagement: Record<string, unknown>): number {
    let max = 0;
    for (const v of Object.values(engagement)) {
        const n = toNumber(v);
        if (n !== undefined && n > max) max = n;
    }
    return max;
}

/** Engagement magnitude → 0..10 via log10 scaling (mixed units across sources). */
function engagementScore(engagement: Record<string, unknown>): number {
    const max = maxEngagement(engagement);
    if (max <= 0) return 0;
    return Math.min(10, Math.log10(max));
}

/**
 * Latin keywords match on a whole-word boundary plus common inflections
 * (`launch` still hits `launches`/`launched`/`launching` and `fine-tun` hits
 * `fine-tuning`, but short keywords never prefix-over-match — `cli` does not
 * hit `client`); CJK keywords match as substrings.
 */
function matchesKeyword(haystack: string, word: string): boolean {
    if (word.charCodeAt(0) > 0x2e80) return haystack.includes(word);
    return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s|ed|d|ing)?\\b`, 'i').test(haystack);
}

/**
 * MECE category of a doc (v1 — tune later), first match wins: tag map →
 * non-AI source deny → junk-phrase deny → AI_DEFAULT_SOURCES fallback →
 * title + body-head keyword scan → `non-ai`. Deterministic, no LLM.
 */
export function classifyCategory(doc: Doc): Category {
    const meta = asRecord(doc.metadata);
    const tags = Array.isArray(meta.tags) ? meta.tags.filter((t): t is string => typeof t === 'string') : [];
    for (const tag of tags) {
        const hit = TAG_CATEGORY[tag.toLowerCase()];
        if (hit) return hit;
    }
    const source = typeof meta.source === 'string' ? meta.source : '';
    if (NON_AI_SOURCES.has(source)) return 'non-ai';
    const title = (doc.title ?? '').toLowerCase();
    const bodyHead = (doc.body ?? '').slice(0, 200).toLowerCase();
    if (JUNK_KEYWORDS.some((w) => matchesKeyword(title, w) || matchesKeyword(bodyHead, w))) return 'non-ai';
    if (AI_DEFAULT_SOURCES.has(source)) return 'ai-news';
    for (const { category, words } of CATEGORY_KEYWORDS) {
        if (words.some((w) => matchesKeyword(title, w) || matchesKeyword(bodyHead, w))) return category;
    }
    return 'non-ai';
}

/**
 * Four QC dimensions (v1 — tune later), integers 0–5. Purity contract: a pure
 * function of (doc, planDate) — `planDate` is REQUIRED and the caller passes the
 * resolved plan date (never the wall clock), so the same input always yields the
 * same output (R3 determinism). quality from body length + sourcedness,
 * importance from source tier + relevance, urgency from publication date vs
 * `planDate`, impact from engagement magnitude. Ranking still uses planScore;
 * these feed QC thresholds (0094 filter mode).
 */
export function scoreDimensions(doc: Doc, planDate: string): DimensionScores {
    const meta = asRecord(doc.metadata);
    // The floor short-circuits the sourcedness bonus: "quality 1 regardless of sourceUri" (R2).
    const bodyLen = (doc.body ?? '').length;
    let quality = bodyLen < STUB_BODY_FLOOR ? 1 : 1 + Math.min(4, Math.round(bodyLen / 1500));
    if (doc.sourceUri && bodyLen >= STUB_BODY_FLOOR) quality = Math.min(5, quality + 1);

    const source = typeof meta.source === 'string' ? meta.source : '';
    let importance = IMPORTANCE_BASE[source] ?? DEFAULT_IMPORTANCE;
    const relevance = toNumber(meta.relevance_score);
    if (relevance !== undefined && relevance >= 0.8) importance = Math.min(5, importance + 1);

    const published = docTimestamp(doc);
    let urgency = 3; // undated → curated same-day sources
    if (published !== null) {
        const dayMs = 86_400_000;
        const planDay = Math.floor(Date.parse(planDate) / dayMs);
        const ageDays = planDay - Math.floor(published / dayMs);
        urgency = ageDays <= 0 ? 5 : ageDays <= 2 ? 4 : ageDays <= 7 ? 3 : 1;
    }

    const max = maxEngagement(asRecord(meta.engagement));
    const impact = max > 1000 ? 5 : max > 100 ? 4 : max > 10 ? 3 : max > 1 ? 2 : 1;

    return { quality, importance, urgency, impact };
}

/**
 * Does the keyword heuristic want a model second opinion on this doc?
 *
 * True exactly when the deterministic scan proves an AI signal (an AI-mapped tag, a
 * curated AI source, or an AI keyword in the title/body head) but
 * {@link classifyCategory} still files the doc `non-ai` — a deny rule (non-AI tag, junk
 * phrase, non-AI source) outvoted the signal. Everything else is either confidently
 * categorized or confidently non-AI, so `kk store label` keeps its heuristic rows and
 * spends no model call (0209 R5).
 */
export function needsModelLabel(doc: Doc): boolean {
    return classifyCategory(doc) === 'non-ai' && hasAiSignal(doc);
}

/**
 * Any AI-side signal matches — the mirror of `classifyCategory`'s positive proof, so the
 * two never disagree about what counts as evidence. `CATEGORY_KEYWORDS` holds AI
 * categories only; the tag map and the curated-source set are filtered to non-`non-ai`.
 */
function hasAiSignal(doc: Doc): boolean {
    const meta = asRecord(doc.metadata);
    const tags = Array.isArray(meta.tags) ? meta.tags.filter((t): t is string => typeof t === 'string') : [];
    for (const tag of tags) {
        const hit = TAG_CATEGORY[tag.toLowerCase()];
        if (hit !== undefined && hit !== 'non-ai') return true;
    }
    const source = typeof meta.source === 'string' ? meta.source : '';
    if (AI_DEFAULT_SOURCES.has(source)) return true;
    const title = (doc.title ?? '').toLowerCase();
    const bodyHead = (doc.body ?? '').slice(0, 200).toLowerCase();
    return CATEGORY_KEYWORDS.some((row) =>
        row.words.some((w) => matchesKeyword(title, w) || matchesKeyword(bodyHead, w)),
    );
}

/** Composite 0..100-ish score; ordering matters more than absolute value. */
export function planScore(doc: Doc): number {
    const meta = asRecord(doc.metadata);
    const source = typeof meta.source === 'string' ? meta.source : '';
    let score = SOURCE_BASE[source] ?? DEFAULT_SOURCE_BASE;

    const relevance = toNumber(meta.relevance_score) ?? toNumber(meta.score);
    if (relevance !== undefined) {
        // horizon `score` is 0..10; last30days `relevance_score` is 0..1.
        score += relevance <= 1 ? relevance * 10 : Math.min(relevance * 10, 40) / 4;
    }
    const engagement = engagementScore(asRecord(meta.engagement));
    score += engagement * 1.5;
    return Math.round(score * 10) / 10;
}

/** Winner of a merge keeps a trace of what it absorbed (source + URL). */
interface MergedFrom {
    source: string;
    title: string;
    url: string | null;
}

interface ScoredDoc {
    doc: Doc;
    score: number;
    mergedFrom: MergedFrom[];
}

/** Full plan pipeline: clean → annotate (category + 4-dim QC scores) → gate (freshness/non-news) → score → URL-dedup → title-dedup → per-source cap → top N. */
export function planEpisode(docs: Doc[], options: PlanOptions): Doc[] {
    const planDate = options.date ?? new Date().toISOString().slice(0, 10);
    const rows = options.audit ? new Map<Doc, PlanAuditRow>() : null;
    // URL dedup happens on the original sourceUri (first occurrence wins ties,
    // resolved below by score after the map).
    const byUrl = new Map<string, ScoredDoc>();
    const scored: ScoredDoc[] = [];
    for (const doc of docs) {
        // Annotate before any gate — understanding precedes selection; annotate drops nothing.
        const cleaned: Doc = {
            ...doc,
            body: cleanBody(doc.body ?? ''),
            metadata: {
                ...asRecord(doc.metadata),
                category: classifyCategory(doc),
                scores: scoreDimensions(doc, planDate),
            },
        };
        const meta = asRecord(cleaned.metadata);
        // Keyed by the `cleaned` object — later stages hold cleaned docs. Map insertion order
        // == input order, so [...rows.values()] is the audit table layout.
        rows?.set(cleaned, {
            id: doc.id,
            source: sourceOf(doc),
            title: doc.title ?? '',
            category: meta.category as Category,
            scores: meta.scores as DimensionScores,
            planScore: null,
            disposition: 'gate',
        });
        if (!passesGates(cleaned, planDate)) continue;
        const score = planScore(cleaned);
        const row = rows?.get(cleaned);
        if (row) {
            row.planScore = score;
            row.disposition = 'topN'; // provisional: overwritten by every later stage
        }
        const record = { doc: cleaned, score, mergedFrom: [] as MergedFrom[] };
        const urlKey = normalizeUrl(doc.sourceUri);
        if (urlKey) {
            const existing = byUrl.get(urlKey);
            if (existing) {
                // Higher score wins; the loser is recorded in mergedFrom.
                const loser = record.score > existing.score ? existing : record;
                const winner = record.score > existing.score ? record : existing;
                winner.mergedFrom.push({
                    source: sourceOf(loser.doc),
                    title: loser.doc.title ?? '',
                    url: loser.doc.sourceUri ?? null,
                });
                const loserRow = rows?.get(loser.doc);
                if (loserRow) loserRow.disposition = 'url-merge';
                if (winner !== existing) {
                    existing.doc = winner.doc;
                    existing.score = winner.score;
                    existing.mergedFrom = winner.mergedFrom;
                }
                continue;
            }
            byUrl.set(urlKey, record);
        }
        scored.push(record);
    }

    // Title-similarity dedup across distinct URLs: keep the higher-scoring doc.
    const absorbed = new Set<ScoredDoc>();
    for (let i = 0; i < scored.length; i++) {
        for (let j = i + 1; j < scored.length; j++) {
            const a = scored[i];
            const b = scored[j];
            if (!a || !b || absorbed.has(a) || absorbed.has(b)) continue;
            const titleA = a.doc.title ?? '';
            const titleB = b.doc.title ?? '';
            if (!titleA || !titleB) continue;
            if (titleSimilarity(titleA, titleB) < TITLE_SIMILARITY_THRESHOLD) continue;
            const loser = a.score < b.score ? a : b;
            const winner = a.score < b.score ? b : a;
            winner.mergedFrom.push({
                source: sourceOf(loser.doc),
                title: loser.doc.title ?? '',
                url: loser.doc.sourceUri ?? null,
            });
            const loserRow = rows?.get(loser.doc);
            if (loserRow) loserRow.disposition = 'title-merge';
            absorbed.add(loser);
        }
    }

    const candidates = scored.filter((r) => !absorbed.has(r)).sort((a, b) => b.score - a.score);
    // Per-source cap, applied in score order: one feed's flood stops at perSourceCap.
    const perSourceCap = Math.max(1, options.perSourceCap ?? PER_SOURCE_CAP);
    const maxItems = Math.max(1, options.maxItems);
    const perSource = new Map<string, number>();
    const selected: ScoredDoc[] = [];
    const capped: ScoredDoc[] = [];
    for (const record of candidates) {
        const source = sourceOf(record.doc);
        const count = perSource.get(source) ?? 0;
        if (count >= perSourceCap) {
            capped.push(record);
            const row = rows?.get(record.doc);
            if (row) row.disposition = 'cap';
            continue;
        }
        perSource.set(source, count + 1);
        selected.push(record);
        const row = rows?.get(record.doc);
        if (row) row.disposition = 'selected';
        if (selected.length >= maxItems) break;
    }
    if (options.backfillCapped === true && selected.length < maxItems) {
        for (const record of capped) {
            selected.push(record);
            const row = rows?.get(record.doc);
            if (row) row.disposition = 'selected';
            if (selected.length >= maxItems) break;
        }
    }

    if (rows) options.audit?.push(...rows.values());
    return selected.map((r) => {
        const meta = asRecord(r.doc.metadata);
        const ascii = asciiRatio(r.doc.title ?? '');
        // Task 0118: 1–2-sentence briefing (first two 。！？-terminated sentences of the
        // cleaned body) + best-effort publish timestamp ride the plan metadata so the
        // podcast show-notes brief/timeline render stays deterministic, no LLM.
        const brief = splitSentences((r.doc.body ?? '').trim(), { cjkOnly: true })
            .slice(0, 2)
            .join('');
        const published = docTimestamp(r.doc);
        return {
            ...r.doc,
            metadata: {
                ...meta,
                planScore: r.score,
                ...(brief.length > 0 ? { brief } : {}),
                ...(published !== null ? { publishAt: new Date(published).toISOString() } : {}),
                ...(ascii > 0.5 ? { needsTranslation: true } : {}),
                ...(r.mergedFrom.length > 0 ? { mergedFrom: r.mergedFrom } : {}),
            },
        } satisfies Doc;
    });
}

function sourceOf(doc: Doc): string {
    const meta = asRecord(doc.metadata);
    return typeof meta.source === 'string' ? meta.source : 'unknown';
}

/** Human-readable plan markdown (the Content body; not consumed downstream). */
export function renderPlanMarkdown(docs: Doc[], date: string): string {
    const items = docs
        .map((doc, i) => {
            const meta = asRecord(doc.metadata);
            const parts = [
                `## ${i + 1}. ${doc.title ?? `条目 ${i + 1}`}`,
                `${meta.planScore !== undefined ? `planScore: ${String(meta.planScore)}\n` : ''}${doc.body ?? ''}`,
            ];
            return parts.join('\n\n');
        })
        .join('\n\n');
    return `# 每日 AI 播客选稿计划 — ${date}\n\n本期共 ${docs.length} 条（评分/去重/标记后精选）。\n\n${items}\n`;
}

/** Build the plan Content; `metadata.docs` is the contract with the workflow. */
export function docsToContent(docs: Doc[], date: string, audit?: PlanAuditRow[]): Content {
    const planned = planEpisode(docs, {
        maxItems: maxItemsFromEnv(),
        perSourceCap: perSourceCapFromEnv(),
        backfillCapped: backfillCappedFromEnv(),
        date,
        audit,
    });
    return planContent(planned, date);
}

/** Shared ContentSchema wrapper (plan + filter modes); `metadata.docs: []` stays a valid exit-0 Content. */
function planContent(docs: Doc[], date: string): Content {
    return ContentSchema.parse({
        title: `每日 AI 播客选稿计划 — ${date}`,
        body: renderPlanMarkdown(docs, date),
        format: 'markdown',
        metadata: {
            generator: 'kk:episode-plan',
            date,
            doc_count: docs.length,
            docs,
        },
    });
}

function maxItemsFromEnv(): number {
    const raw = process.env.EPISODE_PLAN_MAX_ITEMS;
    if (raw === undefined || raw.trim() === '') return 20;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 20;
}

function perSourceCapFromEnv(): number {
    const raw = process.env.EPISODE_PLAN_PER_SOURCE_CAP;
    if (raw === undefined || raw.trim() === '') return PER_SOURCE_CAP;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : PER_SOURCE_CAP;
}

function backfillCappedFromEnv(): boolean {
    return process.env.EPISODE_PLAN_BACKFILL_CAPPED === 'true';
}

/** Plan date shared by both modes: `EPISODE_PLAN_DATE` (YYYYMMDD or ISO) else today UTC. */
function resolvePlanDate(): string {
    const raw = process.env.EPISODE_PLAN_DATE ?? new Date().toISOString().slice(0, 10);
    return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : raw;
}

// ---------------------------------------------------------------------------
// Quality-controller filter mode (0094) — annotated Doc[] in, auditable
// kept/rejected split out (ADR-019 D3: QC is a visible, threshold-driven node).
// ---------------------------------------------------------------------------

/** Run modes: `plan` (default — the gated selection pipeline, unchanged), `filter` (the QC gate) or `label` (annotation only, 0209). */
export type GeneratorMode = 'plan' | 'filter' | 'label';

/** The closed MECE taxonomy (the values `classifyCategory` emits) — filter allowlists validate against it. */
const MECE_CATEGORIES: readonly Category[] = ['ai-news', 'ai-technical', 'ai-research', 'ai-industry', 'non-ai'];

/** The four QC dimensions, in reason-reporting order. */
const QC_DIMENSIONS = ['quality', 'importance', 'urgency', 'impact'] as const;
type QCDimension = (typeof QC_DIMENSIONS)[number];

/** Quality-controller filter configuration; every minimum is inclusive (score == min passes). */
export interface FilterConfig {
    /** Category allowlist — a doc survives only when `metadata.category` is one of these. */
    categories: Category[];
    minQuality: number;
    minImportance: number;
    minUrgency: number;
    minImpact: number;
    /** Episode floor: when fewer docs survive, importance-only rejects backfill up to this count. */
    minEpisodeItems: number;
    /** Optional spoken-duration character floor: backfill importance-only rejects until kept chars reach this. */
    minChars?: number;
}

/** A doc the filter dropped, with every failed check (`category:not-in-allowlist`, `quality:2<3`, …). */
export interface RejectedDoc {
    doc: Doc;
    reasons: string[];
}

/** Single source of filter defaults — standalone CLI and workflow stay in lockstep (no divergence). */
export const DEFAULT_FILTER_CONFIG: FilterConfig = {
    // 20260917 funnel: genuine AI stories died on `category:not-in-allowlist` while carrying
    // technical/research annotations — widen the default allowlist to the whole AI taxonomy;
    // `non-ai` stays excluded (that is the point of the gate). Moves in lockstep with the
    // workflow's qc_categories pin (kk-daily-ai-voice.yaml).
    categories: ['ai-news', 'ai-technical', 'ai-research', 'ai-industry'],
    // 0098 dogfood calibration (r7, owner-approved 0099): the shipped 3/3/2/2 rejected 20/20
    // live candidates — the two strongest ai-news items died solely on `impact:1<2`, and
    // discussion-tier last30days content scores quality 2. quality 3→2, impact 2→1
    // (importance/urgency unchanged). The workflow's QC_* pins (kk-daily-ai-voice.yaml)
    // move in lockstep — env wins over these defaults, so a half-move is silently wrong.
    minQuality: 2,
    minImportance: 3,
    minUrgency: 2,
    minImpact: 1,
    // 20261002 dogfood: a weak, policy-heavy day collapsed the episode to 2 spoken items
    // (~5 min audio) because importance (source-tier base) is the first dimension a tail-source
    // day fails. Backfill admits importance-only rejects — quality/urgency/impact/category
    // minimums stay hard — so a thin news day deepens instead of shipping a stub. Floor is 8,
    // not 6: the prompt-layer 选题边界 (script-write) drops policy items AFTER this gate (today
    // 2 of 5), so the floor compensates upstream to land ~4-6 spoken items on a thin day.
    minEpisodeItems: 8,
};

/** One QC_MIN_* threshold: an integer 0–5 or absent (→ fallback); anything else fails loud — never clamped. */
function parseFilterThreshold(raw: string | undefined, name: string, fallback: number): number {
    if (raw === undefined || raw.trim() === '') return fallback;
    const value = raw.trim();
    if (!/^\d+$/.test(value)) throw new Error(`${name}='${raw}' is not an integer in 0–5 (fail loud, no clamping)`);
    const parsed = Number.parseInt(value, 10);
    if (parsed < 0 || parsed > 5) throw new Error(`${name}=${parsed} is outside 0–5 (fail loud, no clamping)`);
    return parsed;
}

/** QC_MIN_EPISODE_ITEMS: a positive integer count or absent (→ fallback); anything else fails loud. */
function parseFloorCount(raw: string | undefined, name: string, fallback: number): number {
    if (raw === undefined || raw.trim() === '') return fallback;
    const value = raw.trim();
    if (!/^\d+$/.test(value)) throw new Error(`${name}='${raw}' is not a positive integer (fail loud, no clamping)`);
    const parsed = Number.parseInt(value, 10);
    if (parsed < 1)
        throw new Error(`${name}=${parsed} must be >= 1 (a 0 floor disables the gate — drop the env instead)`);
    return parsed;
}

/** QC_CATEGORIES: a comma list of MECE categories; unknown entries fail loud (no silent drops). */
function parseFilterCategories(raw: string | undefined): Category[] {
    if (raw === undefined || raw.trim() === '') return [...DEFAULT_FILTER_CONFIG.categories];
    const entries = raw.split(',').map((entry) => entry.trim());
    for (const entry of entries) {
        if (!MECE_CATEGORIES.includes(entry as Category)) {
            throw new Error(
                `QC_CATEGORIES entry '${entry}' is not a MECE category (valid: ${MECE_CATEGORIES.join(', ')})`,
            );
        }
    }
    return entries as Category[];
}

/** Filter env in one place: QC_CATEGORIES + QC_MIN_{QUALITY,IMPORTANCE,URGENCY,IMPACT}; defaults from DEFAULT_FILTER_CONFIG. */
export function filterConfigFromEnv(env: Record<string, string | undefined> = process.env): FilterConfig {
    return {
        categories: parseFilterCategories(env.QC_CATEGORIES),
        minQuality: parseFilterThreshold(env.QC_MIN_QUALITY, 'QC_MIN_QUALITY', DEFAULT_FILTER_CONFIG.minQuality),
        minImportance: parseFilterThreshold(
            env.QC_MIN_IMPORTANCE,
            'QC_MIN_IMPORTANCE',
            DEFAULT_FILTER_CONFIG.minImportance,
        ),
        minUrgency: parseFilterThreshold(env.QC_MIN_URGENCY, 'QC_MIN_URGENCY', DEFAULT_FILTER_CONFIG.minUrgency),
        minImpact: parseFilterThreshold(env.QC_MIN_IMPACT, 'QC_MIN_IMPACT', DEFAULT_FILTER_CONFIG.minImpact),
        minEpisodeItems: parseFloorCount(
            env.QC_MIN_EPISODE_ITEMS,
            'QC_MIN_EPISODE_ITEMS',
            DEFAULT_FILTER_CONFIG.minEpisodeItems,
        ),
        ...(env.QC_MIN_CHARS !== undefined && env.QC_MIN_CHARS.trim() !== ''
            ? { minChars: parseOptionalNonNegativeInt(env.QC_MIN_CHARS, 'QC_MIN_CHARS') }
            : {}),
    };
}

function parseOptionalNonNegativeInt(raw: string, name: string): number {
    const value = raw.trim();
    if (!/^\d+$/.test(value)) throw new Error(`${name}='${raw}' is not a non-negative integer`);
    return Number.parseInt(value, 10);
}

/** Read 0093's annotations off a filter input doc; fail loud naming the doc id — never silently pass unannotated docs. */
function requireAnnotation(doc: Doc): { category: Category; scores: Record<QCDimension, number> } {
    const meta = asRecord(doc.metadata);
    const category = meta.category;
    if (typeof category !== 'string' || !MECE_CATEGORIES.includes(category as Category)) {
        throw new Error(`doc '${doc.id}' has missing/invalid metadata.category — run the annotate pass first`);
    }
    const raw = asRecord(meta.scores);
    const scores = {} as Record<QCDimension, number>;
    for (const dim of QC_DIMENSIONS) {
        const value = raw[dim];
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 5) {
            throw new Error(`doc '${doc.id}' has missing/invalid metadata.scores.${dim} — run the annotate pass first`);
        }
        scores[dim] = value;
    }
    return { category: category as Category, scores };
}

/**
 * Quality-controller filter (0094): an annotated `Doc[]` in, a kept/rejected split out. A doc
 * survives iff `metadata.category` is in the allowlist AND every dimension score is ≥ its inclusive
 * minimum (score == min passes). Rejection reasons accumulate every failed check in a fixed order —
 * `category:not-in-allowlist`, then `quality:2<3` / `importance:…` / `urgency:…` / `impact:…`.
 * Pure: docs are consumed read-only (no re-annotation, no mutation, kept docs returned as-is);
 * a missing or invalid annotation throws naming the doc id (main() → exit 1).
 */
export function filterAnnotated(docs: Doc[], config: FilterConfig): { kept: Doc[]; rejected: RejectedDoc[] } {
    const kept: Doc[] = [];
    const rejected: RejectedDoc[] = [];
    const minimums: Record<QCDimension, number> = {
        quality: config.minQuality,
        importance: config.minImportance,
        urgency: config.minUrgency,
        impact: config.minImpact,
    };
    for (const doc of docs) {
        const { category, scores } = requireAnnotation(doc);
        const reasons: string[] = [];
        if (!config.categories.includes(category)) reasons.push('category:not-in-allowlist');
        for (const dim of QC_DIMENSIONS) {
            if (scores[dim] < minimums[dim]) reasons.push(`${dim}:${scores[dim]}<${minimums[dim]}`);
        }
        if (reasons.length > 0) rejected.push({ doc, reasons });
        else kept.push(doc);
    }
    return { kept, rejected };
}

function importanceOf(doc: Doc): number {
    const scores = asRecord(asRecord(doc.metadata).scores);
    return typeof scores.importance === 'number' ? scores.importance : 0;
}

function planScoreOf(doc: Doc): number {
    const value = asRecord(doc.metadata).planScore;
    return typeof value === 'number' ? value : 0;
}

/**
 * Episode floor (20261002): when the strict filter leaves fewer than `minEpisodeItems` docs,
 * backfill from rejects that failed ONLY the importance minimum — importance is the source-tier
 * base (tail sources carry 2), so on a thin day it is the softest dimension, while quality/
 * urgency/impact/category stay hard gates. Admission order: importance desc, planScore desc,
 * plan order. Admitted docs are stamped `metadata.backfilled: true` and leave the rejected
 * audit (they are spoken, not dropped). Pure: input docs are never mutated.
 */
function docChars(doc: Doc): number {
    return (doc.title ?? '').length + (doc.body ?? '').length;
}

export function backfillToFloor(
    kept: Doc[],
    rejected: RejectedDoc[],
    config: FilterConfig,
): { kept: Doc[]; rejected: RejectedDoc[]; admitted: Doc[] } {
    const minChars = config.minChars ?? 0;
    let currentChars = kept.reduce((sum, doc) => sum + docChars(doc), 0);
    if (kept.length >= config.minEpisodeItems && (minChars <= 0 || currentChars >= minChars)) {
        return { kept, rejected, admitted: [] };
    }
    const eligible = rejected
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.reasons.length > 0 && entry.reasons.every((r) => r.startsWith('importance:')));
    eligible.sort((a, b) => {
        const byImportance = importanceOf(b.entry.doc) - importanceOf(a.entry.doc);
        if (byImportance !== 0) return byImportance;
        const byPlanScore = planScoreOf(b.entry.doc) - planScoreOf(a.entry.doc);
        if (byPlanScore !== 0) return byPlanScore;
        return a.index - b.index;
    });
    const taken: Array<{ entry: RejectedDoc; index: number }> = [];
    for (const item of eligible) {
        const countMet = kept.length + taken.length >= config.minEpisodeItems;
        const charsMet = minChars <= 0 || currentChars >= minChars;
        if (countMet && charsMet) break;
        taken.push(item);
        currentChars += docChars(item.entry.doc);
    }
    const takenIds = new Set(taken.map(({ entry }) => entry.doc.id));
    const admitted = taken.map(({ entry }) => ({
        ...entry.doc,
        metadata: { ...asRecord(entry.doc.metadata), backfilled: true },
    }));
    return {
        kept: [...kept, ...admitted],
        rejected: rejected.filter((entry) => !takenIds.has(entry.doc.id)),
        admitted,
    };
}

/** Sibling rejected-audit path: `<out>.json` → `<out>.rejected.json` (candidates.json → candidates.rejected.json). */
export function rejectedOutPath(outputPath: string): string {
    return outputPath.endsWith('.json')
        ? `${outputPath.slice(0, -'.json'.length)}.rejected.json`
        : `${outputPath}.rejected.json`;
}

/** The plugin's single atomic write seam (plan Content and the rejected audit both ride it). */
async function atomicWrite(path: string, value: unknown): Promise<void> {
    const fs = createNodeFileSystem();
    const outDir = dirname(path);
    if (outDir && outDir !== '.') await fs.ensureDir(outDir);
    await atomicWriteJson(path, value, fs);
}

export async function processGeneratorIO(
    inputPath: string,
    outputPath: string,
    mode: GeneratorMode = 'plan',
): Promise<Content> {
    if (mode === 'filter') return processFilterIO(inputPath, outputPath);
    if (mode === 'label') return processLabelIO(inputPath, outputPath);
    return processPlanIO(inputPath, outputPath);
}

/**
 * Label mode (0209 R3): annotate EVERY input doc — `metadata.category` and
 * `metadata.scores` exactly as `planEpisode` writes them, plus `metadata.needs_model`
 * ({@link needsModelLabel}) — with no cap, dedup, category gate or top-N selection.
 *
 * `kk store label` reads `metadata.docs` back and writes one `labels` row per decision,
 * so this array IS the labelling contract; `planContent` is reused only as the Content
 * wrapper (no audit sidecar — nothing was selected or rejected).
 */
export function labelDocs(docs: Doc[], planDate: string): Doc[] {
    return docs.map((doc) => ({
        ...doc,
        metadata: {
            ...asRecord(doc.metadata),
            category: classifyCategory(doc),
            scores: scoreDimensions(doc, planDate),
            needs_model: needsModelLabel(doc),
        },
    }));
}

/** Label mode (0209): every input doc annotated, input order preserved → Content at `--out`. */
async function processLabelIO(inputPath: string, outputPath: string): Promise<Content> {
    const docs = DocListSchema.parse(await readJsonFile(inputPath));
    const planDate = resolvePlanDate();
    const content = planContent(labelDocs(docs, planDate), planDate);
    await atomicWrite(outputPath, content);
    return content;
}

/** Plan mode (default, behavior unchanged): blended `Doc[]` → gated/annotated plan Content + `<out>.audit.json` selection trail. */
async function processPlanIO(inputPath: string, outputPath: string): Promise<Content> {
    const docs = DocListSchema.parse(await readJsonFile(inputPath));
    const audit: PlanAuditRow[] = [];
    const content = docsToContent(docs, resolvePlanDate(), audit);
    await atomicWrite(outputPath, content);
    await atomicWrite(planAuditOutPath(outputPath), { date: resolvePlanDate(), total: docs.length, rows: audit });
    return content;
}

/**
 * Filter mode (0094): annotated `Doc[]` → QC-gated Content at `--out` plus the rejection audit at
 * `<out>.rejected.json` (`{ rejected, config, total }`, total = input doc count). Zero survivors is
 * a valid exit-0 outcome — the workflow routes `metadata.docs | length == 0` to done-no-content,
 * never a failure.
 */
async function processFilterIO(inputPath: string, outputPath: string): Promise<Content> {
    const config = filterConfigFromEnv();
    const docs = DocListSchema.parse(await readJsonFile(inputPath));
    const { kept, rejected } = filterAnnotated(docs, config);
    const filled = backfillToFloor(kept, rejected, config);
    if (filled.admitted.length > 0) {
        echoError(
            `episode floor backfill: admitted ${filled.admitted.length} importance-only reject(s) to reach ${config.minEpisodeItems} items (${filled.admitted.map((d) => d.id).join(', ')})`,
        );
    }
    const content = planContent(filled.kept, resolvePlanDate());
    await atomicWrite(outputPath, content);
    await atomicWrite(rejectedOutPath(outputPath), { rejected: filled.rejected, config, total: docs.length });
    return content;
}

export async function main(): Promise<number> {
    let values: { in?: string; out?: string; mode?: string };
    try {
        ({ values } = parseArgs({
            options: { in: { type: 'string' }, out: { type: 'string' }, mode: { type: 'string' } },
        }));
    } catch (err: unknown) {
        echoError(`episode-plan-gen failed: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
    }
    if (!values.in || !values.out) {
        echoError('episode-plan-gen failed: Missing required arguments: --in <docs.json> --out <content.json>');
        return 1;
    }
    // Mode precedence (0097 kk-seam wiring): explicit --mode flag > EPISODE_PLAN_MODE env > 'plan'.
    // The env rung exists because `kk executor run` spawns plugin entries with --in/--out only
    // (ADR-006, apps/cli/src/invoke.ts) and cannot forward extra CLI args.
    const mode = values.mode ?? process.env.EPISODE_PLAN_MODE ?? 'plan';
    if (mode !== 'plan' && mode !== 'filter' && mode !== 'label') {
        echoError(
            `episode-plan-gen failed: unknown mode '${mode}' (from --mode flag or EPISODE_PLAN_MODE env; valid: plan, filter, label)`,
        );
        return 1;
    }
    try {
        await processGeneratorIO(values.in, values.out, mode);
        return 0;
    } catch (err: unknown) {
        echoError(`episode-plan-gen failed: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
