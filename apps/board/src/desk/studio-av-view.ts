/**
 * A/V Production Studio view models (0559 R2).
 *
 * Kit-free on purpose: `studio-av.tsx` imports `@gobing-ai/spur/board/ui` (a host module `bun test`
 * cannot resolve at runtime), so every rule the Studio applies — workflow steps and their states,
 * `checks.json` / `verification.json` telemetry, HITL decision prompts and pre-launch parameter
 * fields — lives here as a pure function the unit tests assert directly.
 */

import { mediaFileOf } from './view';

/** The formats the A/V Studio adapts (non-article output types). */
export type AvFormat = 'song' | 'podcast' | 'storyboard' | 'video';

/** One step of the format's live workflow state machine. */
export interface AvWorkflowStep {
    id: string;
    label: string;
}

/** Step lists per A/V workflow (Design §3, 0559). `storyboard` renders in-process and has none. */
export const AV_WORKFLOW_STEPS: Record<Exclude<AvFormat, 'storyboard'>, readonly AvWorkflowStep[]> = {
    song: [
        { id: 'brief', label: 'Brief' },
        { id: 'directions', label: 'Directions' },
        { id: 'lyrics', label: 'Lyrics' },
        { id: 'render', label: 'Render' },
        { id: 'qa', label: 'QA' },
        { id: 'select', label: 'Select' },
        { id: 'deliver', label: 'Deliver' },
    ],
    podcast: [
        { id: 'brief', label: 'Brief' },
        { id: 'outline', label: 'Outline' },
        { id: 'script', label: 'Script' },
        { id: 'tts', label: 'TTS' },
        { id: 'master', label: 'Master' },
    ],
    video: [
        { id: 'brief', label: 'Brief' },
        { id: 'prepare', label: 'Prepare' },
        { id: 'render', label: 'Render' },
        { id: 'verify', label: 'Verify' },
    ],
};

/** The workflow steps for an item's output type (empty for non-workflow formats). */
export function workflowStepsForFormat(outputType: string): AvWorkflowStep[] {
    if (outputType === 'song' || outputType === 'podcast' || outputType === 'video') {
        return AV_WORKFLOW_STEPS[outputType].map((step) => ({ ...step }));
    }
    return [];
}

/** Where a stepper cell sits, derived from a run's status and step timing. */
export type AvStepState = 'done' | 'active' | 'paused' | 'failed' | 'pending' | 'skipped';

/** One stepper cell. */
export interface AvStepProgress {
    step: AvWorkflowStep;
    state: AvStepState;
}

/** What the stepper knows about the run (Run Inspector summary + waterfall rows). */
export interface AvStepRunInfo {
    status: string;
    /** Step id the run paused or failed on, when the caller knows it. */
    activeStep?: string;
    /** Waterfall rows (`DeskRunStep[]` fits structurally). */
    timeline?: readonly { id: string; status: string }[];
}

/** Map the timeline row status to a stepper state. */
function stepStateOfStatus(status: string): AvStepState {
    if (status === 'succeeded') return 'done';
    if (status === 'running') return 'active';
    if (status === 'paused') return 'paused';
    if (status === 'failed') return 'failed';
    if (status === 'skipped') return 'skipped';
    return 'pending';
}

/** State for a step the timeline did not report, from the run status and active step index. */
function stepStateFromRun(run: AvStepRunInfo, stepIndex: number, activeIndex: number): AvStepState {
    if (activeIndex >= 0) {
        if (stepIndex < activeIndex) return 'done';
        if (stepIndex > activeIndex) return 'pending';
        if (run.status === 'paused') return 'paused';
        if (run.status === 'failed') return 'failed';
        if (run.status === 'running') return 'active';
        return 'done';
    }
    if (run.status === 'succeeded') return 'done';
    if (run.status === 'failed') return 'failed';
    if (run.status === 'running') return stepIndex === 0 ? 'active' : 'pending';
    return 'pending';
}

/**
 * Map every workflow step to its live state.
 *
 * A waterfall row for the step wins; otherwise the run's `activeStep` (or a paused/failed step timing
 * row) marks the cursor and earlier steps read as done. No run means every step is pending.
 */
export function mapStepStates(
    steps: readonly AvWorkflowStep[],
    run: AvStepRunInfo | null | undefined,
): AvStepProgress[] {
    if (run === null || run === undefined) {
        return steps.map((step) => ({ step, state: 'pending' as const }));
    }
    const timeline = run.timeline ?? [];
    const locate = (id: string | undefined): number => {
        if (id === undefined || id === '') return -1;
        const lower = id.toLowerCase();
        const exact = steps.findIndex((step) => step.id.toLowerCase() === lower || step.label.toLowerCase() === lower);
        if (exact >= 0) return exact;
        // Workflow state ids are finer-grained (`outline-select`, `script-review`): match by prefix
        // of the step's id or name so a paused gate still lights its stepper cell.
        return steps.findIndex(
            (step) => lower.startsWith(step.id.toLowerCase()) || lower.includes(step.label.toLowerCase()),
        );
    };
    const activeRow = timeline.find(
        (row) => row.status === 'paused' || row.status === 'running' || row.status === 'failed',
    );
    const activeIndex = Math.max(locate(run.activeStep), activeRow === undefined ? -1 : locate(activeRow.id));
    return steps.map((step, index) => {
        const row = timeline.find((candidate) => locate(candidate.id) === index);
        return {
            step,
            state: row === undefined ? stepStateFromRun(run, index, activeIndex) : stepStateOfStatus(row.status),
        };
    });
}

/** One display row from a music take's `checks.json`. */
export interface MusicCheckRow {
    id: string;
    measured: number | string | null;
    result: 'pass' | 'warn' | 'fail' | 'unknown';
}

/** A per-take judge verdict (`01` / `02`). */
export interface MusicTakeVerdict {
    take: string;
    verdict: string;
}

/** What the music telemetry card reads from one `checks.json` body. */
export interface MusicChecks {
    /** Integrated loudness (`delivery.integrated_loudness`), LUFS. */
    lufs: number | null;
    /** True peak (`delivery.true_peak`), dBFS. */
    peakDbfs: number | null;
    /** Duration check measurement, seconds. */
    durationSec: number | null;
    /** Take 01/02 judge verdicts, when the bundle carries them. */
    verdicts: MusicTakeVerdict[];
    /** Every recorded check row, in file order. */
    rows: MusicCheckRow[];
}

/** An empty telemetry result (absent or malformed `checks.json`). */
const EMPTY_MUSIC_CHECKS: MusicChecks = {
    lufs: null,
    peakDbfs: null,
    durationSec: null,
    verdicts: [],
    rows: [],
};

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function numeric(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return null;
}

function resultOf(value: unknown): MusicCheckRow['result'] {
    return value === 'pass' || value === 'warn' || value === 'fail' ? value : 'unknown';
}

/** Read a number measurement off the first row whose id matches a predicate. */
function measurementOf(rows: readonly MusicCheckRow[], predicate: (id: string) => boolean): number | null {
    for (const row of rows) {
        if (!predicate(row.id.toLowerCase())) continue;
        const value = numeric(row.measured);
        if (value !== null) return value;
    }
    return null;
}

/**
 * Parse one take's `checks.json` into loudness, peak, duration, rows and judge verdicts.
 *
 * Accepts the real row array, or an object wrapping it (`{ checks | rows, takes }`). A malformed or
 * empty body yields the empty result instead of throwing, so the card degrades to "no checks yet".
 */
export function parseMusicChecks(json: string | null | undefined): MusicChecks {
    if (json === null || json === undefined || json.trim() === '') return EMPTY_MUSIC_CHECKS;
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        return EMPTY_MUSIC_CHECKS;
    }
    const record = asRecord(parsed);
    const rawRows = Array.isArray(parsed)
        ? parsed
        : Array.isArray(record?.checks)
          ? (record.checks as unknown[])
          : Array.isArray(record?.rows)
            ? (record.rows as unknown[])
            : [];
    const rows: MusicCheckRow[] = [];
    for (const entry of rawRows) {
        const row = asRecord(entry);
        if (row === null || typeof row.id !== 'string' || row.id === '') continue;
        const measured =
            typeof row.measured === 'number' || typeof row.measured === 'string' || row.measured === null
                ? row.measured
                : null;
        rows.push({ id: row.id, measured, result: resultOf(row.result) });
    }
    const verdicts: MusicTakeVerdict[] = [];
    for (const entry of Array.isArray(record?.takes) ? record.takes : []) {
        const take = asRecord(entry);
        if (take === null) continue;
        const id = take.take ?? take.brief ?? take.id;
        const verdict = take.verdict ?? take.judge;
        if ((typeof id === 'string' || typeof id === 'number') && typeof verdict === 'string' && verdict !== '') {
            verdicts.push({ take: String(id).padStart(2, '0').slice(0, 2), verdict });
        }
    }
    for (const row of rows) {
        if (!row.id.toLowerCase().includes('judge')) continue;
        if (typeof row.measured !== 'string' || row.measured === '') continue;
        const take = /\d{2}/.exec(row.id)?.[0] ?? 'selected';
        verdicts.push({ take, verdict: row.measured });
    }
    return {
        lufs: measurementOf(rows, (id) => id.includes('integrated_loudness') || id.includes('lufs')),
        peakDbfs: measurementOf(rows, (id) => id.includes('true_peak') || id.includes('peak')),
        durationSec: measurementOf(rows, (id) => id.includes('duration')),
        verdicts,
        rows,
    };
}

/** H.264 9:16 @30fps target `video-verify` enforces (`plugins/kk/scripts/video-stages.ts`). */
export const VIDEO_VERIFY_WIDTH = 1080;
/** Frame height of the verified 9:16 H.264 target. */
export const VIDEO_VERIFY_HEIGHT = 1920;
/** Target frame rate of the verified H.264 render. */
export const VIDEO_VERIFY_FPS = 30;
/** Allowed frame-rate deviation when checking `verification.json`. */
export const VIDEO_VERIFY_FPS_TOLERANCE = 0.5;
/** Allowed duration deviation (seconds) when checking `verification.json`. */
export const VIDEO_VERIFY_DURATION_TOLERANCE_SEC = 0.25;

/** The `verification.json` probe the Video Studio renders. */
export interface VideoVerification {
    /** False when no receipt was supplied or it could not be parsed. */
    available: boolean;
    codec: string | null;
    audioCodec: string | null;
    width: number | null;
    height: number | null;
    fps: number | null;
    durationSec: number | null;
    contentDurationSec: number | null;
    toleranceSec: number | null;
    status: string | null;
    checks: {
        videoH264: boolean;
        audioAac: boolean;
        geometry: boolean;
        fps: boolean;
        duration: boolean;
    };
    passed: boolean;
}

const NO_VERIFICATION: VideoVerification = {
    available: false,
    codec: null,
    audioCodec: null,
    width: null,
    height: null,
    fps: null,
    durationSec: null,
    contentDurationSec: null,
    toleranceSec: null,
    status: null,
    checks: { videoH264: false, audioAac: false, geometry: false, fps: false, duration: false },
    passed: false,
};

function stringOrNull(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Parse `verification.json` (`video-verification/v1`) into codec/geometry/fps/duration facts and
 * per-check pass flags. Malformed or absent input returns `available: false` without throwing.
 */
export function parseVideoVerification(json: string | null | undefined): VideoVerification {
    if (json === null || json === undefined || json.trim() === '') return NO_VERIFICATION;
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        return NO_VERIFICATION;
    }
    const record = asRecord(parsed);
    const video = asRecord(record?.video);
    if (record === null || video === null) return NO_VERIFICATION;
    const codec = stringOrNull(video.codec);
    const audioCodec = stringOrNull(video.audioCodec);
    const width = numeric(video.width);
    const height = numeric(video.height);
    const fps = numeric(video.fps);
    const durationSec = numeric(video.durationSec);
    const contentDurationSec = numeric(record.contentDurationSec);
    const toleranceSec = numeric(record.toleranceSec) ?? VIDEO_VERIFY_DURATION_TOLERANCE_SEC;
    const status = stringOrNull(record.status);
    const checks = {
        videoH264: codec === 'h264',
        audioAac: audioCodec === 'aac',
        geometry: width === VIDEO_VERIFY_WIDTH && height === VIDEO_VERIFY_HEIGHT,
        fps: fps !== null && Math.abs(fps - VIDEO_VERIFY_FPS) <= VIDEO_VERIFY_FPS_TOLERANCE,
        duration:
            durationSec !== null &&
            (contentDurationSec === null || Math.abs(durationSec - contentDurationSec) <= toleranceSec),
    };
    const passed = status === 'PASS' && Object.values(checks).every(Boolean);
    return {
        available: true,
        codec,
        audioCodec,
        width,
        height,
        fps,
        durationSec,
        contentDurationSec,
        toleranceSec,
        status,
        checks,
        passed,
    };
}

/** One-line probe summary for the verification card header. */
export function verificationSummaryLine(verification: VideoVerification): string {
    if (!verification.available) return 'No verification.json yet';
    const parts: string[] = [];
    if (verification.codec !== null) {
        parts.push(verification.codec === 'h264' ? 'H.264' : verification.codec);
    }
    if (verification.width !== null && verification.height !== null) {
        parts.push(`${verification.width}×${verification.height}`);
    }
    if (verification.fps !== null) parts.push(`@${Number(verification.fps.toFixed(2))}fps`);
    if (verification.audioCodec !== null) {
        parts.push(verification.audioCodec === 'aac' ? 'AAC' : verification.audioCodec);
    }
    if (verification.durationSec !== null) parts.push(`${verification.durationSec.toFixed(2)}s`);
    const verdict = verification.passed ? 'PASS' : 'FAIL';
    return `${parts.join(' · ')} — ${verdict}`;
}

/** A pre-launch parameter field the format's config form renders. */
export type AvParamFieldId =
    | 'format'
    | 'theme'
    | 'directions'
    | 'deliveryProfile'
    | 'dryRun'
    | 'voiceProfile'
    | 'language'
    | 'targetDurationMin'
    | 'briefFile'
    | 'runtimeFile';

/** One pre-launch parameter control (maps 1:1 to `POST /api/desk/generate` `params`). */
export interface AvParamField {
    id: AvParamFieldId;
    label: string;
    kind: 'text' | 'number' | 'select' | 'checkbox';
    options?: readonly string[];
    min?: number;
    max?: number;
}

const SONG_PARAM_FIELDS: readonly AvParamField[] = [
    { id: 'format', label: 'Format', kind: 'text' },
    { id: 'theme', label: 'Theme Preset', kind: 'text' },
    { id: 'directions', label: 'Directions (Takes)', kind: 'number', min: 1, max: 6 },
    {
        id: 'deliveryProfile',
        label: 'Delivery Profile',
        kind: 'select',
        options: ['streaming', 'podcast', 'broadcast'],
    },
    { id: 'dryRun', label: 'Dry-Run / Cost Guard', kind: 'checkbox' },
];

const PODCAST_PARAM_FIELDS: readonly AvParamField[] = [
    { id: 'voiceProfile', label: 'Voice Profile', kind: 'text' },
    { id: 'language', label: 'Language', kind: 'select', options: ['zh-CN', 'en', 'ja'] },
    { id: 'targetDurationMin', label: 'Target Duration (min)', kind: 'number', min: 1, max: 90 },
];

const VIDEO_PARAM_FIELDS: readonly AvParamField[] = [
    { id: 'briefFile', label: 'Brief File', kind: 'text' },
    { id: 'runtimeFile', label: 'Runtime File', kind: 'text' },
];

/** Pre-launch parameter fields for a format (empty for formats that launch in-process). */
export function paramFieldsForFormat(outputType: string): AvParamField[] {
    if (outputType === 'song') return SONG_PARAM_FIELDS.map((field) => ({ ...field }));
    if (outputType === 'podcast') return PODCAST_PARAM_FIELDS.map((field) => ({ ...field }));
    if (outputType === 'video') return VIDEO_PARAM_FIELDS.map((field) => ({ ...field }));
    return [];
}

/** What kind of control a paused gate needs. */
export type HitlPromptKind = 'take-select' | 'outline-select' | 'script-review' | 'script-feedback' | 'confirm';

/** One choice a contextual gate offers. */
export interface HitlChoice {
    value: string;
    label: string;
}

/** The contextual decision card for a paused workflow gate. */
export interface HitlPrompt {
    kind: HitlPromptKind;
    title: string;
    description: string;
    /** Pick-one choices; empty for a plain confirmation or free-text gate. */
    choices: HitlChoice[];
    /** Which continue payload field carries a choice (`answerText` for input gates, `answer` for confirm). */
    submitAs: 'answer' | 'answerText';
    /** True when the card also offers free-text feedback (submitted as `answerText`). */
    allowFeedback: boolean;
}

const TAKE_CHOICES: readonly HitlChoice[] = [
    { value: '01', label: 'Take 01' },
    { value: '02', label: 'Take 02' },
];

const OUTLINE_CHOICES: readonly HitlChoice[] = [
    { value: 'a', label: 'Option A' },
    { value: 'b', label: 'Option B' },
    { value: 'c', label: 'Option C' },
];

const SCRIPT_CHOICES: readonly HitlChoice[] = [
    { value: 'yes', label: 'Approve' },
    { value: 'no', label: 'Revise' },
];

/**
 * Build the contextual HITL decision card for a paused step.
 *
 * `select` → Take 01/02 radio (`answerText`); outline gate → `a`/`b`/`c` (`answerText`); script gate →
 * Approve/Revise (`answer`) with optional revision feedback (`answerText`); script-revise → free-text
 * feedback (`answerText`); anything else keeps the plain yes/no confirm gate.
 */
export function buildHitlPrompt(outputType: string, pausedStep: string): HitlPrompt {
    const step = pausedStep.trim().toLowerCase();
    if (outputType === 'song' && step === 'select') {
        return {
            kind: 'take-select',
            title: 'Select Take to Deliver',
            description: 'Compare the explored takes, then send the chosen brief number as answerText.',
            choices: TAKE_CHOICES.map((choice) => ({ ...choice })),
            submitAs: 'answerText',
            allowFeedback: false,
        };
    }
    if (outputType === 'podcast' && (step === 'outline-gate' || step === 'outline-select')) {
        return {
            kind: 'outline-select',
            title: 'Select Podcast Outline',
            description: 'Pick outline option a, b or c and send it as answerText to commit the approved outline.',
            choices: OUTLINE_CHOICES.map((choice) => ({ ...choice })),
            submitAs: 'answerText',
            allowFeedback: false,
        };
    }
    if (outputType === 'podcast' && (step === 'script-gate' || step === 'script-review')) {
        return {
            kind: 'script-review',
            title: 'Review VoiceScript',
            description: 'Approve the script for voice generation, or request a revision with feedback.',
            choices: SCRIPT_CHOICES.map((choice) => ({ ...choice })),
            submitAs: 'answer',
            allowFeedback: true,
        };
    }
    if (outputType === 'podcast' && step === 'script-revise') {
        return {
            kind: 'script-feedback',
            title: 'Script Revision Feedback',
            description: 'Describe the revisions for the VoiceScript; the workflow revises up to three rounds.',
            choices: [],
            submitAs: 'answerText',
            allowFeedback: true,
        };
    }
    const where = pausedStep.trim() === '' ? 'the workflow' : `step '${pausedStep.trim()}'`;
    return {
        kind: 'confirm',
        title: 'Confirm Workflow Gate',
        description: `Workflow paused at ${where} — confirm to continue.`,
        choices: [],
        submitAs: 'answer',
        allowFeedback: false,
    };
}

/** The storyboard item-body section headings the Studio edits (0559 R3). */
export const STORYBOARD_LOGLINE_HEADING = 'Logline';
/** The body heading of the locked character/palette sheet section. */
export const STORYBOARD_CHARACTERS_HEADING = 'Characters & Setting';

/** The single-line `## <heading>` matcher source: spaces/tabs only, never a newline. */
function storyboardHeadingSource(heading: string): string {
    return `^##[ \\t]+${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*$`;
}

/** Read one `## <heading>` section of the storyboard body (`''` when absent), keeping typed whitespace. */
export function storyboardSection(body: string, heading: string): string {
    const match = new RegExp(storyboardHeadingSource(heading), 'mi').exec(body);
    if (match === null) return '';
    const rest = body.slice(match.index + match[0].length);
    const next = /^##\s/m.exec(rest);
    // `setStoryboardSection` writes `## H\n<value>` at EOF or `## H\n<value>\n\n## Next`; drop only that
    // structural newline and blank separator, so a space/newline the operator typed at the end survives.
    let content = rest.slice(0, next === null ? rest.length : next.index);
    if (content.startsWith('\n')) content = content.slice(1);
    if (next !== null && content.endsWith('\n\n')) content = content.slice(0, -2);
    return content;
}

/** True when the body already carries a `## <heading>` section, even when its content is empty. */
export function hasStoryboardSection(body: string, heading: string): boolean {
    return new RegExp(storyboardHeadingSource(heading), 'mi').test(body);
}

/** Replace (or append, when absent) one `## <heading>` section, leaving the rest of the body untouched. */
export function setStoryboardSection(body: string, heading: string, value: string): string {
    const headingLine = `## ${heading}`;
    const lines = body.split('\n');
    // Same single-line heading pattern as the reader, so a `##  Logline` heading is replaced in place
    // instead of appending a duplicate.
    const headingPattern = new RegExp(storyboardHeadingSource(heading), 'i');
    const index = lines.findIndex((line) => headingPattern.test(line));
    if (index < 0) {
        const prefix = body.trimEnd();
        return `${prefix === '' ? '' : `${prefix}\n\n`}${headingLine}\n${value}`;
    }
    let end = lines.length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        if (/^##\s/.test(lines[cursor] ?? '')) {
            end = cursor;
            break;
        }
    }
    const before = lines.slice(0, index + 1).join('\n');
    const after = lines.slice(end).join('\n');
    // The value is written verbatim (no trim/collapse) so the controlled textareas round-trip exactly.
    return `${before}\n${value}${after === '' ? '' : `\n\n${after}`}`;
}

/** The recorded `video-brief` promotion output (0559 R1). */
export interface VideoBriefProduction {
    briefFile: string;
    runtimeFile: string | null;
    format: string;
    style: string;
    shotCount: number;
}

/** Parse one production's `outputJson` as a `video-brief` payload, or `null` when it is not one. */
export function parseVideoBriefProduction(outputJson: string | null | undefined): VideoBriefProduction | null {
    if (outputJson === null || outputJson === undefined || outputJson === '') return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(outputJson);
    } catch {
        return null;
    }
    const record = asRecord(parsed);
    if (record === null || typeof record.briefFile !== 'string' || record.briefFile === '') return null;
    return {
        briefFile: record.briefFile,
        runtimeFile: typeof record.runtimeFile === 'string' && record.runtimeFile !== '' ? record.runtimeFile : null,
        format: typeof record.format === 'string' ? record.format : 'editorial',
        style: typeof record.style === 'string' ? record.style : 'neutral',
        shotCount: numeric(record.shotCount) ?? 0,
    };
}

/** The step id a run is paused (or failed) on, from Run Inspector timeline rows. */
/** The audio extensions the promote-to-video selector offers. */
const AUDIO_FILE = /\.(mp3|m4a|wav|ogg|aac|flac|opus)$/i;

/**
 * The desk-relative `files/<item>/<name>` paths of the item's rendered audio assets, in production
 * order — the values `POST /api/desk/storyboard/promote-video` resolves inside the works root.
 */
export function audioAssetPaths(productions: readonly { outputJson: string | null }[], itemId: string): string[] {
    const dir = itemId.replace(/[^A-Za-z0-9_-]/g, '_');
    const seen = new Set<string>();
    const paths: string[] = [];
    for (const row of productions) {
        const file = mediaFileOf(row.outputJson);
        if (file === null || !AUDIO_FILE.test(file)) continue;
        const path = `files/${dir}/${file}`;
        if (seen.has(path)) continue;
        seen.add(path);
        paths.push(path);
    }
    return paths;
}

/** The step id a run is paused on (else the failed step, else the fallback), or `''` when unknown. */
export function pausedStepOf(
    timeline: readonly { id: string; status: string }[] | undefined,
    failedStep?: string,
): string {
    const paused = (timeline ?? []).find((row) => row.status === 'paused');
    if (paused !== undefined) return paused.id;
    const failed = (timeline ?? []).find((row) => row.status === 'failed');
    if (failed !== undefined) return failed.id;
    return failedStep ?? '';
}
