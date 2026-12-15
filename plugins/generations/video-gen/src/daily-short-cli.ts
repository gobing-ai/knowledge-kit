import { extname, isAbsolute, join, resolve } from 'node:path';
import { type Doc, DocListSchema } from '@gobing-ai/kk-core';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { echo, echoError } from '@gobing-ai/ts-utils';
import { VideoBriefSchema, VideoRuntimeSchema } from './brief';
import { nodeFileSystem } from './fs';
import { probeAudioDuration } from './hook-slicer';
import { assertPresenterWindows, type PresenterWindow } from './layout';
import { cutsSidecarPath } from './musetalk-segments';
import { type RunProcess, runtimeRunProcess } from './process';
import { AVATAR_PROVIDERS, PORTRAIT_EXTENSIONS } from './request';

/**
 * Daily short-video 5-stage planner and voiceover synthesiser (D94 R2/R3, task 0549).
 *
 *   bun src/daily-short-cli.ts plan <dayDir> <YYYYMMDD> <mode> <outDir>
 *   bun src/daily-short-cli.ts synth <outDir>
 *
 * `plan` reads one day's `21-plan` documents and `24-script` curated items and writes
 * `short-plan.json` (lead, facts, source IDs, sourceUri, mode, bounds, target chars). The agent then
 * authors `voice.yaml` (zh, robin-news, sentence segments with explicit `gap_ms`, plus a
 * `source_review` block quoting the plan's lead and IDs). `synth` validates that script against the
 * plan and the format's character window, runs the real `voxcpm-tts` executor, and only when the
 * output is fresh, readable, in-window and `metadata.qc.passed === true` writes `brief.yaml` and the
 * WAV-adjacent `.cuts.json` sidecar. A failure stops for a rewrite; speech is never trimmed and the
 * episode audio in `30-audio/` is never reused.
 */

export const SHORT_MODES = ['editorial', 'hybrid-pip', 'avatar-stitched', 'avatar-single'] as const;
export type ShortMode = (typeof SHORT_MODES)[number];

export interface ShortModeBounds {
    minSec: number;
    maxSec: number;
    minChars: number;
    maxChars: number;
}

/** Format budgets (docs/design/daily-news-video-pipeline.md §2). */
export const SHORT_BOUNDS: Record<ShortMode, ShortModeBounds> = {
    editorial: { minSec: 35, maxSec: 45, minChars: 190, maxChars: 240 },
    'hybrid-pip': { minSec: 35, maxSec: 45, minChars: 190, maxChars: 240 },
    'avatar-stitched': { minSec: 35, maxSec: 45, minChars: 190, maxChars: 240 },
    'avatar-single': { minSec: 15, maxSec: 18, minChars: 85, maxChars: 100 },
};

/** Measured robin-news (`voxcpm-tts`) speech rate used by the budget formula. */
export const SHORT_SPEECH_RATE_CHARS_PER_SEC = 5.6;
export const SYNTH_TIMEOUT_MS = 1_800_000;
const DATE_PATTERN = /^\d{8}$/;
const PUNCTUATION_OR_SPACE = /[\s\p{P}]/u;

/** One grounded fact in the short plan. */
export interface ShortFact {
    id: string;
    title: string;
    body: string;
    lead: string;
    insight?: string;
    sourceUri?: string;
}

/** `short-plan.json`: what the planner selected and the budget the script must hit. */
export interface ShortPlan {
    mode: ShortMode;
    date: string;
    lead: string;
    ids: string[];
    facts: ShortFact[];
    sourceUri?: string;
    bounds: ShortModeBounds;
    targetChars: number;
    speechRateCharsPerSec: number;
}

/** `source_review` block the authored `voice.yaml` carries so the script traces back to the plan. */
export interface ShortSourceReview {
    lead: string;
    ids: string[];
}

/** Result of validating an authored `voice.yaml` against its plan. */
export interface ShortVoiceCheck {
    chars: number;
    targetChars: number;
    totalGapSec: number;
    segments: number;
}

/** The `media.json` an operator supplies in `<outDir>` for the brief's own media. */
export interface ShortMedia {
    images?: string[];
    portrait?: string;
    presenterWindows?: PresenterWindow[];
    style?: string;
}

/** Injection points for `synth` (tests replace the runner and the clock). */
export interface SynthDeps {
    fs?: FileSystem;
    runProcess?: RunProcess;
    now?: () => number;
}

export interface SynthResult {
    briefPath: string;
    wavPath: string;
    sidecarPath: string;
    durationSec: number;
    chars: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function nonEmpty(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function assertMode(mode: string): ShortMode {
    if (!(SHORT_MODES as readonly string[]).includes(mode)) {
        throw new Error(`video-gen short: unknown mode "${mode}" (modes: ${SHORT_MODES.join(', ')})`);
    }
    return mode as ShortMode;
}

/** The render format a short mode maps onto (`avatar-stitched` and `avatar-single` both render `avatar`). */
export function briefFormatFor(mode: ShortMode): 'editorial' | 'hybrid-pip' | 'avatar' {
    if (mode === 'editorial') return 'editorial';
    if (mode === 'hybrid-pip') return 'hybrid-pip';
    return 'avatar';
}

/** Count non-whitespace, non-punctuation Unicode code points across spoken copy. */
export function countSpokenChars(text: string): number {
    let count = 0;
    for (const point of text) {
        if (!PUNCTUATION_OR_SPACE.test(point)) count += 1;
    }
    return count;
}

/**
 * The character count the writer should aim at: `round((window midpoint − gaps) × 5.6)` clamped to
 * the format's inclusive range.
 */
export function targetCharsFor(mode: ShortMode, totalGapSec = 0): number {
    const bounds = SHORT_BOUNDS[mode];
    const midpoint = (bounds.minSec + bounds.maxSec) / 2;
    const aim = Math.round((midpoint - totalGapSec) * SHORT_SPEECH_RATE_CHARS_PER_SEC);
    return Math.min(bounds.maxChars, Math.max(bounds.minChars, aim));
}

async function readJsonFile(fs: FileSystem, path: string, label: string): Promise<unknown> {
    try {
        return JSON.parse(await fs.readFile(path)) as unknown;
    } catch {
        throw new Error(`video-gen short: ${label} ${path} is missing or unreadable`);
    }
}

async function assertReadableFile(fs: FileSystem, path: string, label: string): Promise<void> {
    const stat = await fs.stat(path);
    if (stat === null || !stat.isFile() || stat.size <= 0) {
        throw new Error(`video-gen short: ${label} ${path} is missing or unreadable`);
    }
}

interface PlanDoc {
    id: string;
    title: string;
    body: string;
    sourceUri?: string;
}

interface CuratedItem {
    id: string;
    lead: string;
    insight?: string;
}

function parsePlanDocs(raw: unknown): PlanDoc[] {
    const docsField = asRecord(asRecord(raw)?.metadata)?.docs;
    const list = Array.isArray(raw) ? raw : Array.isArray(docsField) ? (docsField as unknown[]) : null;
    if (list === null) {
        throw new Error('video-gen short: plan docs must be an array or carry metadata.docs');
    }
    const docs: PlanDoc[] = [];
    const seen = new Set<string>();
    for (const entry of list) {
        const doc = asRecord(entry);
        const id = nonEmpty(doc?.id);
        if (id === undefined) continue;
        if (seen.has(id)) throw new Error(`video-gen short: duplicate plan doc ID "${id}"`);
        seen.add(id);
        const sourceUri = nonEmpty(doc?.sourceUri);
        docs.push({
            id,
            title: nonEmpty(doc?.title) ?? '',
            body: nonEmpty(doc?.body) ?? '',
            ...(sourceUri === undefined ? {} : { sourceUri }),
        });
    }
    return docs;
}

function parseCuratedItems(raw: unknown): CuratedItem[] {
    const items = Array.isArray(asRecord(raw)?.items) ? (asRecord(raw)?.items as unknown[]) : [];
    const parsed: CuratedItem[] = [];
    const seen = new Set<string>();
    for (const entry of items) {
        const item = asRecord(entry);
        const id = nonEmpty(item?.id);
        if (id === undefined) continue;
        if (seen.has(id)) throw new Error(`video-gen short: duplicate curated item ID "${id}"`);
        seen.add(id);
        const lead = nonEmpty(item?.lead) ?? '';
        const insight = nonEmpty(item?.insight);
        parsed.push({ id, lead, ...(insight === undefined ? {} : { insight }) });
    }
    if (parsed.length === 0) {
        throw new Error('video-gen short: curated script plan carries no usable items');
    }
    return parsed;
}

/** Read the frozen episode identity when the day has one; a withheld identity refuses the plan. */
async function readAdmittedSupport(
    fs: FileSystem,
    dayDir: string,
    date: string,
): Promise<{ lead?: string; supportingSourceIds: string[] } | null> {
    const path = join(dayDir, '21-plan', `${date}_05_script_identity.json`);
    if (!(await fs.exists(path))) return null;
    const record = asRecord(await readJsonFile(fs, path, 'episode identity'));
    if (record === null) throw new Error(`video-gen short: episode identity ${path} is not an object`);
    const status = record.status;
    if (status !== 'frozen' || nonEmpty(record.title) === undefined || nonEmpty(record.headline) === undefined) {
        throw new Error(
            `video-gen short: episode identity ${path} is withheld (status "${String(status)}"); the short cannot use a withheld identity`,
        );
    }
    const ids = Array.isArray(record.supportingSourceIds)
        ? record.supportingSourceIds.map((id) => nonEmpty(id)).filter((id): id is string => id !== undefined)
        : [];
    if (new Set(ids).size !== ids.length) {
        throw new Error(`video-gen short: episode identity ${path} repeats a supporting source ID`);
    }
    return { lead: nonEmpty(record.headline), supportingSourceIds: ids };
}

/**
 * Build the short plan for one day and mode. IDs join trimmed and unique in curated
 * (`24-script` items) order; an admitted identity's `supportingSourceIds` restrict and order the
 * selection when present. Missing support, duplicate IDs and absent title/body/lead all fail.
 */
export async function resolveShortPlan(args: {
    dayDir: string;
    date: string;
    mode: string;
    fs?: FileSystem;
}): Promise<ShortPlan> {
    const fs = args.fs ?? nodeFileSystem;
    const mode = assertMode(args.mode);
    const date = args.date.trim();
    if (!DATE_PATTERN.test(date)) {
        throw new Error(`video-gen short: run date must be YYYYMMDD (got "${args.date}")`);
    }
    const dayDir = resolve(args.dayDir);
    const docsRaw = await readJsonFile(fs, join(dayDir, '21-plan', `${date}_03_plan_plan.json`), 'plan docs');
    const docs = parsePlanDocs(docsRaw);
    if (docs.length === 0) throw new Error('video-gen short: plan docs carry no usable entries');
    const items = parseCuratedItems(
        await readJsonFile(fs, join(dayDir, '24-script', `${date}_08_script-write_plan.json`), 'curated script plan'),
    );
    const docById = new Map(docs.map((doc) => [doc.id, doc]));
    const itemById = new Map(items.map((item) => [item.id, item]));
    const identity = await readAdmittedSupport(fs, dayDir, date);

    let selectedIds = items.map((item) => item.id);
    const supporting = identity?.supportingSourceIds ?? [];
    if (supporting.length > 0) {
        const missing = supporting.filter((id) => !itemById.has(id) || !docById.has(id));
        if (missing.length > 0) {
            throw new Error(`video-gen short: missing support for admitted source ID(s): ${missing.join(', ')}`);
        }
        selectedIds = selectedIds.filter((id) => supporting.includes(id));
        if (selectedIds.length === 0) {
            throw new Error('video-gen short: admitted supporting source IDs match no curated item');
        }
    }

    const facts: ShortFact[] = [];
    for (const id of selectedIds) {
        const doc = docById.get(id);
        const item = itemById.get(id);
        if (doc === undefined) {
            throw new Error(`video-gen short: missing support — curated item "${id}" has no plan doc`);
        }
        if (doc.title === '' || doc.body === '' || item?.lead === undefined || item.lead === '') {
            throw new Error(`video-gen short: source "${id}" is missing its title, body or lead`);
        }
        facts.push({
            id,
            title: doc.title,
            body: doc.body,
            lead: item.lead,
            ...(item.insight === undefined ? {} : { insight: item.insight }),
            ...(doc.sourceUri === undefined ? {} : { sourceUri: doc.sourceUri }),
        });
    }
    const first = facts[0] as ShortFact;
    const lead = identity?.lead ?? first.lead;
    const sourceUri = first.sourceUri;
    const bounds = SHORT_BOUNDS[mode];
    return {
        mode,
        date,
        lead,
        ids: facts.map((fact) => fact.id),
        facts,
        ...(sourceUri === undefined ? {} : { sourceUri }),
        bounds,
        targetChars: targetCharsFor(mode),
        speechRateCharsPerSec: SHORT_SPEECH_RATE_CHARS_PER_SEC,
    };
}

/** `plan <dayDir> <YYYYMMDD> <mode> <outDir>`: write `short-plan.json` for the author. */
export async function planShort(args: {
    dayDir: string;
    date: string;
    mode: string;
    outDir: string;
    fs?: FileSystem;
}): Promise<{ plan: ShortPlan; planPath: string }> {
    const fs = args.fs ?? nodeFileSystem;
    const plan = await resolveShortPlan({ dayDir: args.dayDir, date: args.date, mode: args.mode, fs });
    const outDir = resolve(args.outDir);
    await fs.ensureDir(outDir);
    const planPath = join(outDir, 'short-plan.json');
    await fs.writeFile(planPath, `${JSON.stringify(plan, null, 4)}\n`);
    return { plan, planPath };
}

/** Parse `short-plan.json` back; an incomplete file fails instead of validating against guesses. */
export function parseShortPlan(raw: unknown): ShortPlan {
    const record = asRecord(raw);
    if (record === null) throw new Error('video-gen short: short-plan.json is not an object');
    const mode = assertMode(String(record.mode));
    const lead = nonEmpty(record.lead);
    if (lead === undefined) throw new Error('video-gen short: short-plan.json carries no lead');
    const ids = Array.isArray(record.ids)
        ? record.ids.map((id) => nonEmpty(id)).filter((id): id is string => id !== undefined)
        : [];
    if (ids.length === 0 || ids.length !== (Array.isArray(record.ids) ? record.ids.length : 0)) {
        throw new Error('video-gen short: short-plan.json carries no usable source IDs');
    }
    const facts: ShortFact[] = [];
    for (const entry of Array.isArray(record.facts) ? record.facts : []) {
        const fact = asRecord(entry);
        const id = nonEmpty(fact?.id);
        const title = nonEmpty(fact?.title);
        const body = nonEmpty(fact?.body);
        const factLead = nonEmpty(fact?.lead);
        if (id === undefined || title === undefined || body === undefined || factLead === undefined) {
            throw new Error('video-gen short: short-plan.json fact is missing id/title/body/lead');
        }
        const insight = nonEmpty(fact?.insight);
        const sourceUri = nonEmpty(fact?.sourceUri);
        facts.push({
            id,
            title,
            body,
            lead: factLead,
            ...(insight === undefined ? {} : { insight }),
            ...(sourceUri === undefined ? {} : { sourceUri }),
        });
    }
    if (facts.length !== ids.length) {
        throw new Error('video-gen short: short-plan.json facts and IDs disagree');
    }
    const sourceUri = nonEmpty(record.sourceUri);
    const bounds = SHORT_BOUNDS[mode];
    const storedBounds = asRecord(record.bounds);
    if (
        storedBounds !== null &&
        (storedBounds.minSec !== bounds.minSec ||
            storedBounds.maxSec !== bounds.maxSec ||
            storedBounds.minChars !== bounds.minChars ||
            storedBounds.maxChars !== bounds.maxChars)
    ) {
        throw new Error(`video-gen short: short-plan.json bounds do not match mode "${mode}"`);
    }
    return {
        mode,
        date: nonEmpty(record.date) ?? '',
        lead,
        ids,
        facts,
        ...(sourceUri === undefined ? {} : { sourceUri }),
        bounds,
        targetChars: targetCharsFor(mode),
        speechRateCharsPerSec: SHORT_SPEECH_RATE_CHARS_PER_SEC,
    };
}

/**
 * Validate an authored `voice.yaml` against its plan: zh + robin-news profile, explicit `gap_ms`
 * per sentence, spoken-character count inside the inclusive format window, and a `source_review`
 * block whose lead and IDs match the plan exactly.
 */
export function validateShortVoice(plan: ShortPlan, voiceYamlText: string): ShortVoiceCheck {
    let parsed: unknown;
    try {
        parsed = Bun.YAML.parse(voiceYamlText);
    } catch {
        throw new Error('video-gen short: voice.yaml is not readable YAML');
    }
    const script = asRecord(parsed);
    if (script === null) throw new Error('video-gen short: voice.yaml must be a YAML mapping');
    if (script.language !== 'zh') {
        throw new Error(`video-gen short: voice.yaml language must be "zh" (got ${JSON.stringify(script.language)})`);
    }
    if (script.default_profile !== 'robin-news') {
        throw new Error(
            `video-gen short: voice.yaml default_profile must be "robin-news" (got ${JSON.stringify(script.default_profile)})`,
        );
    }
    const segments = Array.isArray(script.segments) ? script.segments : [];
    if (segments.length === 0) throw new Error('video-gen short: voice.yaml needs at least one sentence segment');
    const texts: string[] = [];
    let gapMs = 0;
    for (const [index, entry] of segments.entries()) {
        const segment = asRecord(entry);
        const text = nonEmpty(segment?.text);
        if (text === undefined) {
            throw new Error(`video-gen short: voice.yaml segment ${index} needs a non-empty text`);
        }
        if (typeof segment?.gap_ms !== 'number' || !Number.isFinite(segment.gap_ms) || segment.gap_ms < 0) {
            throw new Error(`video-gen short: voice.yaml segment ${index} needs an explicit non-negative gap_ms`);
        }
        texts.push(text);
        gapMs += segment.gap_ms;
    }
    const review = asRecord(script.source_review);
    if (review === null) {
        throw new Error('video-gen short: voice.yaml needs a source_review block quoting the plan lead and IDs');
    }
    const reviewLead = nonEmpty(review.lead);
    const reviewIds = Array.isArray(review.ids)
        ? review.ids.map((id) => nonEmpty(id)).filter((id): id is string => id !== undefined)
        : [];
    if (reviewLead !== plan.lead) {
        throw new Error(
            `video-gen short: source review lead does not match the plan (plan: ${JSON.stringify(plan.lead)}, review: ${JSON.stringify(reviewLead ?? null)})`,
        );
    }
    if (reviewIds.length !== plan.ids.length || reviewIds.some((id, index) => id !== plan.ids[index])) {
        throw new Error(
            `video-gen short: source review IDs [${reviewIds.join(', ')}] do not match the plan [${plan.ids.join(', ')}]`,
        );
    }
    const chars = countSpokenChars(texts.join(''));
    const bounds = SHORT_BOUNDS[plan.mode];
    if (chars < bounds.minChars || chars > bounds.maxChars) {
        throw new Error(
            `video-gen short: spoken copy is ${chars} chars; mode "${plan.mode}" needs ${bounds.minChars}–${bounds.maxChars} characters — rewrite the script inside the window`,
        );
    }
    const totalGapSec = gapMs / 1000;
    return {
        chars,
        targetChars: targetCharsFor(plan.mode, totalGapSec),
        totalGapSec,
        segments: segments.length,
    };
}

function asObject(value: unknown): Record<string, unknown> | null {
    return asRecord(value);
}

/**
 * Read `short-plan.json` and `voice.yaml` from `<outDir>`, validate the script, run the real
 * `voxcpm-tts` executor, and gate the brief on a fresh readable WAV inside the mode's duration
 * window with `metadata.qc.passed === true`.
 */
export async function synthShort(outDir: string, deps: SynthDeps = {}): Promise<SynthResult> {
    const fs = deps.fs ?? nodeFileSystem;
    const runProcess = deps.runProcess ?? runtimeRunProcess;
    const root = resolve(outDir);
    const planPath = join(root, 'short-plan.json');
    if (!(await fs.exists(planPath))) {
        throw new Error(`video-gen short: ${planPath} is missing — run "plan" first`);
    }
    const plan = parseShortPlan(JSON.parse(await fs.readFile(planPath)) as unknown);
    const voicePath = join(root, 'voice.yaml');
    if (!(await fs.exists(voicePath))) {
        throw new Error(`video-gen short: ${voicePath} is missing — author the VoiceScript YAML first`);
    }
    const voiceYaml = await fs.readFile(voicePath);
    const check = validateShortVoice(plan, voiceYaml);

    const docsPath = join(root, 'docs.json');
    const docs = DocListSchema.parse([buildShortVoiceDoc(plan, voiceYaml)]);
    await fs.writeFile(docsPath, `${JSON.stringify(docs, null, 4)}\n`);

    const voiceJsonPath = join(root, 'voice.json');
    // A retry replaces voice.wav in place. Withdraw its old approval before the executor starts.
    const briefPath = join(root, 'brief.yaml');
    if (await fs.exists(briefPath)) await fs.deleteFile(briefPath);
    const previousCuts = cutsSidecarPath(join(root, 'voice.wav'));
    if (await fs.exists(previousCuts)) await fs.deleteFile(previousCuts);
    // Fresh output only: a stale voice.json from an earlier attempt must never satisfy this run.
    if (await fs.exists(voiceJsonPath)) await fs.deleteFile(voiceJsonPath);
    const executor = await runProcess(
        ['kk', 'executor', 'run', 'voxcpm-tts', '--in', docsPath, '--out', voiceJsonPath],
        { timeoutMs: SYNTH_TIMEOUT_MS },
    );
    if (executor.code !== 0) {
        throw new Error(
            `video-gen short: voxcpm-tts executor failed (exit ${executor.code}): ${executor.stderr.trim() || 'no output'} — rewrite the script; never trim speech or reuse 30-audio`,
        );
    }
    if (!(await fs.exists(voiceJsonPath))) {
        throw new Error(`video-gen short: voxcpm-tts wrote no voice.json at ${voiceJsonPath}`);
    }
    let voice: Record<string, unknown>;
    try {
        voice = JSON.parse(await fs.readFile(voiceJsonPath)) as Record<string, unknown>;
    } catch {
        throw new Error(`video-gen short: voice.json at ${voiceJsonPath} is not readable JSON`);
    }
    const metadata = asObject(voice.metadata);
    const audioRaw = nonEmpty(metadata?.audioPath);
    if (audioRaw === undefined) {
        throw new Error('video-gen short: voxcpm-tts output carries no metadata.audioPath');
    }
    const wavPath = isAbsolute(audioRaw) ? audioRaw : resolve(root, audioRaw);
    await assertReadableFile(fs, wavPath, 'synthesized WAV');
    const qc = asObject(metadata?.qc);
    if (qc?.passed !== true) {
        throw new Error(
            `video-gen short: voxcpm-tts QC did not pass (metadata.qc.passed=${JSON.stringify(qc?.passed ?? null)}) — rewrite the script`,
        );
    }
    const durationSec = await probeAudioDuration(wavPath, runProcess);
    const { bounds } = plan;
    if (durationSec < bounds.minSec || durationSec > bounds.maxSec) {
        throw new Error(
            `video-gen short: synthesized WAV is ${durationSec.toFixed(2)}s; mode "${plan.mode}" needs ${bounds.minSec}–${bounds.maxSec}s — rewrite the script (do not trim the audio)`,
        );
    }

    const brief = await buildShortBrief({ root, plan, wavPath, durationSec, fs });
    const cuts = buildSegmentCuts(metadata?.segments, voiceYaml, plan.mode);
    const wavSha256 = Bun.SHA256.hash(await Bun.file(wavPath).bytes(), 'hex');
    const sidecarPath = cutsSidecarPath(wavPath);
    await fs.writeFile(
        sidecarPath,
        `${JSON.stringify({ version: 1, wavSha256, durationSec: Number(durationSec.toFixed(3)), cuts }, null, 4)}\n`,
    );

    await fs.writeFile(briefPath, Bun.YAML.stringify(brief));
    return { briefPath, wavPath, sidecarPath, durationSec, chars: check.chars };
}

/** The single `Doc` `voxcpm-tts` receives: the authored YAML as its body, plan provenance in metadata. */
export function buildShortVoiceDoc(plan: ShortPlan, voiceYaml: string): Doc {
    return {
        id: `daily-short-${plan.date}-${plan.mode}`,
        title: plan.lead,
        body: voiceYaml,
        ...(plan.sourceUri === undefined ? {} : { sourceUri: plan.sourceUri }),
        metadata: {
            generator: 'video-gen:daily-short',
            mode: plan.mode,
            sourceIds: plan.ids,
            lead: plan.lead,
            bounds: plan.bounds,
        },
    };
}

/**
 * Segment end times for the `.cuts.json` sidecar: cumulative `metadata.segments[].duration` plus
 * the authored `gap_ms` between sentences (the cut sits where the next sentence starts).
 */
export function buildSegmentCuts(segmentsRaw: unknown, voiceYamlText: string, label: string): number[] {
    const segments = Array.isArray(segmentsRaw) ? segmentsRaw : [];
    if (segments.length === 0) {
        throw new Error(`video-gen short: voxcpm-tts output (${label}) carries no metadata.segments`);
    }
    const parsed = asRecord(Bun.YAML.parse(voiceYamlText));
    const scriptSegments = Array.isArray(parsed?.segments) ? parsed.segments : [];
    const cuts: number[] = [];
    let cumulative = 0;
    for (let index = 0; index < segments.length - 1; index += 1) {
        const duration = asRecord(segments[index])?.duration;
        if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
            throw new Error(`video-gen short: metadata.segments[${index}] has no usable duration`);
        }
        const gapMs = asRecord(scriptSegments[index])?.gap_ms;
        const gapSec = typeof gapMs === 'number' && Number.isFinite(gapMs) && gapMs >= 0 ? gapMs / 1000 : 0;
        cumulative += duration + gapSec;
        cuts.push(Number(cumulative.toFixed(3)));
    }
    return cuts;
}

/** Validate operator-supplied media and runtime settings for the mode, then build `brief.yaml`. */
async function buildShortBrief(args: {
    root: string;
    plan: ShortPlan;
    wavPath: string;
    durationSec: number;
    fs: FileSystem;
}): Promise<Record<string, unknown>> {
    const { root, plan, wavPath, durationSec, fs } = args;
    const format = briefFormatFor(plan.mode);
    const mediaPath = join(root, 'media.json');
    const media = (await fs.exists(mediaPath))
        ? (asObject(JSON.parse(await fs.readFile(mediaPath)) as unknown) ?? {})
        : {};
    const resolvePath = (path: string): string => (isAbsolute(path) ? path : resolve(root, path));
    const images = Array.isArray(media.images)
        ? media.images.map((image) => (typeof image === 'string' ? resolvePath(image) : ''))
        : [];
    for (const image of images) {
        if (image === '') throw new Error('video-gen short: media.json images must be paths');
        await assertReadableFile(fs, image, 'brief image');
    }
    const portraitRaw = nonEmpty(media.portrait);
    const portrait = portraitRaw === undefined ? undefined : resolvePath(portraitRaw);

    if (format !== 'avatar' && images.length === 0) {
        throw new Error(
            `video-gen short: format "${format}" needs operator-supplied images — add "images" to ${mediaPath}`,
        );
    }
    if (format !== 'editorial') {
        if (portrait === undefined) {
            throw new Error(
                `video-gen short: format "${format}" needs an operator-supplied portrait — add "portrait" to ${mediaPath}`,
            );
        }
        await assertReadableFile(fs, portrait, 'brief portrait');
        if (!(PORTRAIT_EXTENSIONS as readonly string[]).includes(extname(portrait).toLowerCase())) {
            throw new Error(`video-gen short: brief portrait must be an image (${PORTRAIT_EXTENSIONS.join(', ')})`);
        }
    }
    let presenterWindows: PresenterWindow[] | undefined;
    if (format === 'hybrid-pip') {
        presenterWindows = Array.isArray(media.presenterWindows)
            ? media.presenterWindows.map((entry) => {
                  const window = asRecord(entry);
                  const startSec = window?.startSec;
                  const endSec = window?.endSec;
                  if (typeof startSec !== 'number' || typeof endSec !== 'number') {
                      throw new Error('video-gen short: media.json presenterWindows need numeric startSec/endSec');
                  }
                  return { startSec, endSec };
              })
            : undefined;
        if (presenterWindows === undefined || presenterWindows.length === 0) {
            throw new Error(`video-gen short: hybrid-pip needs bounded presenterWindows — add them to ${mediaPath}`);
        }
        assertPresenterWindows(presenterWindows, durationSec);
    }

    // Runtime (provider/GPU) is operator config, separate from the brief: require it before video-prepare.
    const runtimePath = join(root, 'runtime.yaml');
    if (!(await fs.exists(runtimePath))) {
        throw new Error(
            `video-gen short: ${runtimePath} is missing — write the separate runtime provider/GPU settings before video-prepare`,
        );
    }
    let runtimeRaw: unknown;
    try {
        runtimeRaw = Bun.YAML.parse(await fs.readFile(runtimePath));
    } catch {
        throw new Error(`video-gen short: runtime ${runtimePath} is not readable YAML`);
    }
    const runtime = VideoRuntimeSchema.safeParse(runtimeRaw);
    if (!runtime.success) {
        throw new Error(`video-gen short: runtime ${runtimePath} is invalid`);
    }
    const presenterMode = format !== 'editorial';
    if (presenterMode) {
        const provider = runtime.data.provider;
        if (provider === undefined || !(AVATAR_PROVIDERS as readonly string[]).includes(provider)) {
            throw new Error(
                `video-gen short: runtime ${runtimePath} needs a presenter provider (${AVATAR_PROVIDERS.join(', ')}) for format "${format}"`,
            );
        }
        if (runtime.data.colab?.gpu === undefined) {
            throw new Error(`video-gen short: runtime ${runtimePath} needs colab.gpu for provider "${provider}"`);
        }
    }

    const style = nonEmpty(media.style);
    const brief = {
        title: plan.lead,
        audio: wavPath,
        format,
        ...(images.length > 0 ? { images } : {}),
        ...(portrait === undefined ? {} : { portrait }),
        ...(presenterWindows === undefined ? {} : { presenterWindows }),
        ...(style === undefined ? {} : { style }),
    };
    const parsed = VideoBriefSchema.safeParse(brief);
    if (!parsed.success) {
        throw new Error(
            `video-gen short: composed brief is invalid: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ')}`,
        );
    }
    return brief;
}

/** CLI entry: `plan <dayDir> <YYYYMMDD> <mode> <outDir>` or `synth <outDir>`. */
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
    const [command, ...rest] = argv;
    try {
        if (command === 'plan') {
            const [dayDir = '', date = '', mode = '', outDir = ''] = rest;
            if (dayDir === '' || date === '' || mode === '' || outDir === '') {
                throw new Error('video-gen short: usage: plan <dayDir> <YYYYMMDD> <mode> <outDir>');
            }
            const result = await planShort({ dayDir, date, mode, outDir });
            echo(
                JSON.stringify({
                    planPath: result.planPath,
                    mode: result.plan.mode,
                    lead: result.plan.lead,
                    ids: result.plan.ids,
                    bounds: result.plan.bounds,
                    targetChars: result.plan.targetChars,
                }),
            );
            return 0;
        }
        if (command === 'synth') {
            const [outDir = ''] = rest;
            if (outDir === '') {
                throw new Error('video-gen short: usage: synth <outDir>');
            }
            const result = await synthShort(outDir);
            echo(
                JSON.stringify({
                    briefPath: result.briefPath,
                    wavPath: result.wavPath,
                    sidecarPath: result.sidecarPath,
                    durationSec: Number(result.durationSec.toFixed(3)),
                    chars: result.chars,
                }),
            );
            return 0;
        }
        throw new Error(`video-gen short: unknown command "${command ?? ''}" (plan|synth)`);
    } catch (error: unknown) {
        echoError(`video-gen short failed: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
