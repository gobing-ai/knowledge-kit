import { Badge, type BadgeVariant, Button, Card, CardBody } from '@gobing-ai/spur/board/ui';
import { useEffect, useState } from 'react';
import type { DeskClient, DeskGenerateParams, DeskProductionRow, DeskRunDetail } from './client';
import {
    type AvParamField,
    type AvStepRunInfo,
    type AvWorkflowStep,
    audioAssetPaths,
    buildHitlPrompt,
    type MusicChecks,
    mapStepStates,
    paramFieldsForFormat,
    parseMusicChecks,
    parseVideoBriefProduction,
    parseVideoVerification,
    pausedStepOf,
    type VideoVerification,
    verificationSummaryLine,
    workflowStepsForFormat,
} from './studio-av-view';
import { StudioStoryboard, type StudioStoryboardProps } from './studio-storyboard';
import { type DeskViewItem, mediaFileOf, mediaKindOf } from './view';

/**
 * The A/V Production Studio shell (0559 R2/R3): `song`, `podcast`, `video` and `storyboard`.
 *
 * Format-adaptive rail (live workflow stepper, pre-launch parameter form, editable brief/lyrics/
 * script) beside the stage (contextual HITL decision card posting `answerText`/`answer`, A/B take
 * players with `checks.json` LUFS telemetry for `kk-music`, outline/script feedback for
 * `kk-solo-podcast`, `verification.json` H.264/AAC probe for `kk-video-generate`, and `Inspect run`
 * deep links instead of a duplicate `ExternalJobsPanel`).
 */

/** The continue payload the contextual gate submits (`DeskRunContinueSchema`). */
export interface AvContinuePayload {
    answer?: 'yes' | 'no' | 'cancel';
    answerText?: string;
}

/** One launched run row as `GET /api/desk/items/:id` projects it. */
export interface AvWorkflowRunRow {
    runId: string;
    kind: string;
    status: string;
}

/** Storyboard seams the panel supplies when the open item is a storyboard. */
export type AvStoryboardExtras = Omit<
    StudioStoryboardProps,
    'frameUrl' | 'body' | 'onBody' | 'client' | 'productions' | 'verification'
>;

/** What the A/V studio shell needs from the panel. */
export interface StudioAvProps {
    item: DeskViewItem;
    client: DeskClient;
    disabled: boolean;
    productions: readonly DeskProductionRow[];
    workflowRuns: readonly AvWorkflowRunRow[];
    /** Gateway-prefixed URL for an item file (frames, audio, video). */
    frameUrl: (filename: string) => string;
    /** The editable brief/lyrics/script (or storyboard Markdown) draft. */
    draftBody: string;
    onDraftBody: (body: string) => void;
    /** Launch the format's workflow through `client.generate(id, params)`. */
    onGenerate: (params: DeskGenerateParams | undefined) => Promise<void>;
    /** Resume a paused run through `client.continueRun(runId, payload)`. */
    onContinueRun: (runId: string, payload: AvContinuePayload) => Promise<void>;
    /** Storyboard-only seams (logline/characters editing, shot deck, promote-to-video). */
    storyboard?: AvStoryboardExtras;
}

const STEP_VARIANT_CLASS: Record<string, string> = {
    done: 'step-success is-done',
    active: 'step-primary is-active',
    paused: 'step-warning is-paused',
    failed: 'step-error is-failed',
    skipped: 'is-skipped',
    pending: 'is-pending',
};

function runStatusDotClass(status: string): string {
    if (status === 'succeeded' || status === 'done') return 'kk-desk-status-success';
    if (status === 'paused' || status === 'waiting') return 'kk-desk-status-warning';
    if (status === 'failed' || status === 'error') return 'kk-desk-status-error';
    if (status === 'running' || status === 'active') return 'kk-desk-status-primary';
    return 'kk-desk-status-muted';
}

function checkBadgeVariant(result: 'pass' | 'warn' | 'fail' | 'unknown'): BadgeVariant {
    if (result === 'pass') return 'success';
    if (result === 'warn') return 'warning';
    if (result === 'fail') return 'error';
    return 'neutral';
}

/** The live state-machine stepper card for the format's workflow steps, with the active run header. */
export function AvStepper(props: {
    steps: readonly AvWorkflowStep[];
    run: AvStepRunInfo | null;
    runId?: string | null;
    runStatus?: string;
}) {
    const rows = mapStepStates(props.steps, props.run);
    if (rows.length === 0) return null;
    const hasRun = props.runId !== undefined && props.runId !== null && props.runId !== '';
    return (
        <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
            <CardBody>
                <div className="kk-desk-section-head kk-desk-av-stepper-head">
                    <div className="kk-desk-av-title-group">
                        <h3>Live workflow steps</h3>
                        <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                            {props.steps.length} steps
                        </Badge>
                    </div>
                    {hasRun ? (
                        <div className="kk-desk-av-runmeta">
                            <span
                                className={`status ${runStatusDotClass(props.runStatus ?? 'queued')}`}
                                aria-hidden="true"
                            />
                            <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                {props.runId} · {props.runStatus ?? 'queued'}
                            </Badge>
                            <a
                                className="btn btn-outline btn-xs kk-desk-av-inspect"
                                data-testid="av-inspect-run"
                                href={`#tab=inspector&run=${encodeURIComponent(props.runId ?? '')}`}
                            >
                                Inspect run ↗
                            </a>
                        </div>
                    ) : null}
                </div>
                <ol
                    className="steps steps-horizontal kk-desk-av-steps"
                    data-testid="av-stepper"
                    aria-label="Workflow steps"
                >
                    {rows.map((row) => (
                        <li
                            key={row.step.id}
                            className={`step kk-desk-av-step ${STEP_VARIANT_CLASS[row.state] ?? 'is-pending'}`}
                            data-step={row.step.id}
                            data-state={row.state}
                            aria-current={row.state === 'paused' || row.state === 'active' ? 'step' : undefined}
                        >
                            <span>{row.step.label}</span>
                        </li>
                    ))}
                </ol>
            </CardBody>
        </Card>
    );
}

/** Build the strict `DeskGenerateParams` body from the form's raw field values. */
function paramsFromValues(
    fields: readonly AvParamField[],
    values: Record<string, string | boolean>,
): DeskGenerateParams {
    const params: DeskGenerateParams = {};
    for (const field of fields) {
        const value = values[field.id];
        if (value === undefined) continue;
        if (field.kind === 'checkbox') {
            if (value === true) params.dryRun = true;
            continue;
        }
        if (typeof value !== 'string' || value.trim() === '') continue;
        if (field.kind === 'number') {
            const parsed = Number(value);
            if (!Number.isFinite(parsed)) continue;
            if (field.id === 'directions') params.directions = Math.trunc(parsed);
            if (field.id === 'targetDurationMin') params.targetDurationMin = Math.trunc(parsed);
            continue;
        }
        if (field.id === 'format') params.format = value.trim();
        if (field.id === 'theme') params.theme = value.trim();
        if (field.id === 'deliveryProfile') params.deliveryProfile = value.trim();
        if (field.id === 'voiceProfile') params.voiceProfile = value.trim();
        if (field.id === 'language' && (value === 'zh-CN' || value === 'en' || value === 'ja')) {
            params.language = value;
        }
        if (field.id === 'briefFile') params.briefFile = value.trim();
        if (field.id === 'runtimeFile') params.runtimeFile = value.trim();
    }
    return params;
}

/** The pre-launch parameter form: one control per field the format's workflow accepts. */
export function AvParamsForm(props: {
    outputType: string;
    disabled: boolean;
    busy: boolean;
    onGenerate: (params: DeskGenerateParams | undefined) => Promise<void>;
}) {
    const fields = paramFieldsForFormat(props.outputType);
    const [values, setValues] = useState<Record<string, string | boolean>>({});
    const launch = async (): Promise<void> => {
        const params = paramsFromValues(fields, values);
        await props.onGenerate(Object.keys(params).length === 0 ? undefined : params);
    };
    return (
        <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
            <CardBody>
                <div className="kk-desk-section-head">
                    <h3>Launch parameters</h3>
                    <Badge variant="primary" size="xs" className="badge-soft font-mono">
                        {props.outputType}
                    </Badge>
                </div>
                {fields.length === 0 ? null : (
                    <div className="kk-desk-av-fields">
                        {fields.map((field) => {
                            const value = values[field.id];
                            const onChange = (next: string | boolean): void =>
                                setValues((prior) => ({ ...prior, [field.id]: next }));
                            if (field.kind === 'checkbox') {
                                return (
                                    <label key={field.id} className="kk-desk-av-check">
                                        <input
                                            type="checkbox"
                                            className="checkbox checkbox-xs checkbox-primary"
                                            aria-label={field.label}
                                            data-testid={`av-param-${field.id}`}
                                            checked={value === true}
                                            disabled={props.disabled || props.busy}
                                            onChange={(event) => onChange(event.target.checked)}
                                        />
                                        <span>{field.label}</span>
                                    </label>
                                );
                            }
                            if (field.kind === 'select') {
                                return (
                                    <label key={field.id} className="kk-desk-av-field">
                                        <span>{field.label}</span>
                                        <select
                                            className="select select-sm w-full"
                                            aria-label={field.label}
                                            data-testid={`av-param-${field.id}`}
                                            value={typeof value === 'string' ? value : ''}
                                            disabled={props.disabled || props.busy}
                                            onChange={(event) => onChange(event.target.value)}
                                        >
                                            <option value="">default</option>
                                            {(field.options ?? []).map((option) => (
                                                <option key={option} value={option}>
                                                    {option}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                );
                            }
                            return (
                                <label key={field.id} className="kk-desk-av-field">
                                    <span>{field.label}</span>
                                    <input
                                        className="input input-sm w-full"
                                        type={field.kind === 'number' ? 'number' : 'text'}
                                        aria-label={field.label}
                                        data-testid={`av-param-${field.id}`}
                                        value={typeof value === 'string' ? value : ''}
                                        {...(field.min === undefined ? {} : { min: field.min })}
                                        {...(field.max === undefined ? {} : { max: field.max })}
                                        disabled={props.disabled || props.busy}
                                        onChange={(event) => onChange(event.target.value)}
                                    />
                                </label>
                            );
                        })}
                    </div>
                )}
                <Button
                    variant="primary"
                    size="sm"
                    className="w-full"
                    loading={props.busy}
                    data-testid="av-generate"
                    disabled={props.disabled || props.busy}
                    onClick={() => void launch()}
                >
                    {props.busy ? 'Launching…' : 'Launch new run'}
                </Button>
            </CardBody>
        </Card>
    );
}

/** The contextual operator gate: radio choices and/or feedback submitted as `answerText` or `answer`. */
export function AvDecisionCard(props: {
    outputType: string;
    pausedStep: string;
    runId: string;
    disabled: boolean;
    busy: boolean;
    onContinueRun: (runId: string, payload: AvContinuePayload) => Promise<void>;
}) {
    const prompt = buildHitlPrompt(props.outputType, props.pausedStep);
    const [choice, setChoice] = useState<string>(prompt.choices[0]?.value ?? '');
    const [feedback, setFeedback] = useState('');
    const [localBusy, setLocalBusy] = useState(false);
    // Keep the default choice synced when `pausedStep` resolves after mount (avoids empty selection).
    const activeChoice = prompt.choices.some((option) => option.value === choice)
        ? choice
        : (prompt.choices[0]?.value ?? '');
    const busy = props.disabled || props.busy || localBusy;
    const needsText = prompt.submitAs === 'answerText' && prompt.choices.length === 0;
    const ready = !needsText || feedback.trim() !== '';
    const submit = async (payload: AvContinuePayload): Promise<void> => {
        setLocalBusy(true);
        try {
            await props.onContinueRun(props.runId, payload);
        } finally {
            setLocalBusy(false);
        }
    };
    const decide = async (): Promise<void> => {
        if (prompt.submitAs === 'answer') {
            const answer = activeChoice === 'no' ? 'no' : 'yes';
            await submit({
                answer,
                ...(prompt.allowFeedback && feedback.trim() !== '' ? { answerText: feedback.trim() } : {}),
            });
            return;
        }
        const text = prompt.choices.length > 0 ? activeChoice : feedback.trim();
        await submit({ answerText: text });
    };
    return (
        <section
            className="card card-border bg-base-100 shadow-sm kk-desk-av-card kk-desk-av-decision"
            data-testid="av-decision-card"
            aria-label="Operator decision"
        >
            <div className="card-body">
                <div className="kk-desk-section-head">
                    <div className="kk-desk-av-title-group">
                        <span className="status kk-desk-status-warning" aria-hidden="true" />
                        <h3>{prompt.title}</h3>
                    </div>
                    <Badge variant="warning" size="xs" className="badge-soft font-mono">
                        HITL_REQUIRED
                    </Badge>
                </div>
                <p className="kk-desk-hint">{prompt.description}</p>
                {prompt.choices.length === 0 ? null : (
                    <fieldset className="kk-desk-av-choices" aria-label={prompt.title}>
                        {prompt.choices.map((option) => (
                            <label key={option.value} className="kk-desk-av-choice">
                                <input
                                    type="radio"
                                    className="radio radio-xs radio-primary"
                                    name={`hitl-${props.runId}`}
                                    value={option.value}
                                    data-testid={`av-hitl-choice-${option.value}`}
                                    checked={activeChoice === option.value}
                                    disabled={busy}
                                    onChange={() => setChoice(option.value)}
                                />
                                <span>{option.label}</span>
                            </label>
                        ))}
                    </fieldset>
                )}
                {prompt.allowFeedback || needsText ? (
                    <label className="kk-desk-av-field">
                        <span>{needsText ? 'Revision feedback' : 'Feedback (optional)'}</span>
                        <textarea
                            className="textarea textarea-sm w-full"
                            rows={2}
                            aria-label="Gate feedback"
                            data-testid="av-hitl-feedback"
                            value={feedback}
                            disabled={busy}
                            onChange={(event) => setFeedback(event.target.value)}
                        />
                    </label>
                ) : null}
                <div className="kk-desk-actions">
                    <Button
                        variant="primary"
                        size="sm"
                        loading={localBusy}
                        data-testid="av-hitl-submit"
                        disabled={busy || !ready}
                        onClick={() => void decide()}
                    >
                        {prompt.kind === 'take-select'
                            ? `Approve & resume with Take ${activeChoice}`
                            : prompt.kind === 'outline-select'
                              ? `Approve Option ${activeChoice.toUpperCase()}`
                              : prompt.kind === 'script-review'
                                ? activeChoice === 'no'
                                    ? 'Request revision'
                                    : 'Approve & continue'
                                : prompt.kind === 'script-feedback'
                                  ? 'Send feedback'
                                  : 'Confirm & continue'}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        data-testid="av-hitl-cancel"
                        disabled={busy}
                        onClick={() => void submit({ answer: 'cancel' })}
                    >
                        Cancel run
                    </Button>
                </div>
            </div>
        </section>
    );
}

/** The latest rendered audio/video player with the run's transcript caption track. */
function AvPlayer(props: {
    item: DeskViewItem;
    files: readonly string[];
    transcript: string | null;
    frameUrl: (file: string) => string;
}) {
    const latest = props.files[0];
    if (latest === undefined) {
        return (
            <p className="kk-desk-hint">
                Nothing rendered yet. Launch the {props.item.outputType ?? 'media'} workflow to produce it.
            </p>
        );
    }
    const captionSrc =
        props.transcript === null ? 'data:text/vtt;charset=utf-8,WEBVTT%0A' : props.frameUrl(props.transcript);
    if (mediaKindOf(props.item) === 'video') {
        return (
            <video className="kk-desk-av-player" controls src={props.frameUrl(latest)} aria-label="Rendered video">
                <track kind="captions" src="data:text/vtt;charset=utf-8,WEBVTT%0A" srcLang="en" label="none" />
                <track kind="captions" src={captionSrc} srcLang="en" label="Transcript" default />
            </video>
        );
    }
    return (
        <audio className="kk-desk-av-player" controls src={props.frameUrl(latest)} aria-label="Rendered audio">
            <track kind="captions" src="data:text/vtt;charset=utf-8,WEBVTT%0A" srcLang="en" label="none" />
            <track kind="captions" src={captionSrc} srcLang="en" label="Transcript" />
        </audio>
    );
}

/** One take's telemetry: loudness, peak, duration, rows and judge verdicts from `checks.json`. */
function MusicChecksCard(props: { take: string; checks: MusicChecks }) {
    const { checks } = props;
    return (
        <div className="kk-desk-av-checks" data-testid={`av-checks-${props.take}`}>
            <div className="kk-desk-section-head">
                <h4>checks.json · Take {props.take}</h4>
                <div className="kk-desk-av-badges">
                    {checks.lufs === null ? null : (
                        <Badge variant="info" size="xs" className="badge-soft font-mono">
                            {checks.lufs} LUFS
                        </Badge>
                    )}
                    {checks.peakDbfs === null ? null : (
                        <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                            {checks.peakDbfs} dBFS peak
                        </Badge>
                    )}
                    {checks.durationSec === null ? null : (
                        <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                            {checks.durationSec}s
                        </Badge>
                    )}
                </div>
            </div>
            {checks.rows.length === 0 && checks.verdicts.length === 0 ? (
                <p className="kk-desk-hint">No checks recorded for this take yet.</p>
            ) : (
                <div className="kk-desk-av-table-wrap">
                    <table className="table table-xs kk-desk-av-table" aria-label={`Take ${props.take} checks`}>
                        <thead>
                            <tr>
                                <th scope="col">Check</th>
                                <th scope="col">Measured</th>
                                <th scope="col">Result</th>
                            </tr>
                        </thead>
                        <tbody>
                            {checks.rows.map((row) => (
                                <tr key={row.id}>
                                    <td className="font-mono">{row.id}</td>
                                    <td className="font-mono">{row.measured === null ? '—' : String(row.measured)}</td>
                                    <td>
                                        <Badge
                                            variant={checkBadgeVariant(row.result)}
                                            size="xs"
                                            className="badge-soft font-mono"
                                        >
                                            {row.result.toUpperCase()}
                                        </Badge>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {checks.verdicts.length === 0 ? null : (
                <ul className="kk-desk-av-verdicts" aria-label="Judge verdicts">
                    {checks.verdicts.map((verdict) => (
                        <li key={`${verdict.take}:${verdict.verdict}`}>
                            <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                Take {verdict.take} · {verdict.verdict}
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/** The `kk-music` stage: A/B take players beside the per-take `checks.json` telemetry. */
function MusicStage(props: {
    audioFiles: readonly string[];
    checksArtifacts: readonly { path: string; content: string }[];
    frameUrl: (file: string) => string;
}) {
    const takes: (string | null)[] = [props.audioFiles[0] ?? null, props.audioFiles[1] ?? null];
    const labels = ['01', '02'] as const;
    const parsed = props.checksArtifacts.map((entry) => parseMusicChecks(entry.content));
    return (
        <section
            className="card card-border bg-base-100 shadow-sm kk-desk-av-card"
            data-testid="av-music-stage"
            aria-label="Takes and checks"
        >
            <div className="card-body">
                <div className="kk-desk-section-head">
                    <h3>Take comparison &amp; music checks</h3>
                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                        checks.json
                    </Badge>
                </div>
                <div className="kk-desk-av-takes">
                    {labels.map((label, index) => {
                        const file = takes[index] ?? null;
                        const checks = parsed[index];
                        if (file === null && checks === undefined) return null;
                        return (
                            <div key={label} className="kk-desk-av-take" data-testid={`av-take-${label}`}>
                                <div className="kk-desk-section-head">
                                    <h4>Take {label}</h4>
                                    {file === null ? null : (
                                        <Badge variant="ghost" size="xs" className="font-mono">
                                            {file}
                                        </Badge>
                                    )}
                                </div>
                                {file === null ? (
                                    <p className="kk-desk-hint">No audio file recorded for this take yet.</p>
                                ) : (
                                    <div className="kk-desk-av-player-wrap">
                                        <audio
                                            controls
                                            src={props.frameUrl(file)}
                                            aria-label={`Take ${label} audio`}
                                            className="kk-desk-av-player"
                                        >
                                            <track
                                                kind="captions"
                                                src="data:text/vtt;charset=utf-8,WEBVTT%0A"
                                                srcLang="en"
                                                label="none"
                                            />
                                        </audio>
                                    </div>
                                )}
                                {checks === undefined ? null : <MusicChecksCard take={label} checks={checks} />}
                            </div>
                        );
                    })}
                </div>
                {takes.every((file) => file === null) && parsed.length === 0 ? (
                    <p className="kk-desk-hint">
                        Takes and their checks.json appear here once `kk-music` renders them.
                    </p>
                ) : null}
            </div>
        </section>
    );
}

/** The `kk-video-generate` stage: `verification.json` probe plus the MP4 preview. */
function VideoStage(props: { verification: VideoVerification }) {
    const { verification } = props;
    const rows: { label: string; value: string; pass: boolean }[] = [
        { label: 'Video codec', value: verification.codec ?? '—', pass: verification.checks.videoH264 },
        { label: 'Audio codec', value: verification.audioCodec ?? '—', pass: verification.checks.audioAac },
        {
            label: 'Geometry',
            value:
                verification.width === null || verification.height === null
                    ? '—'
                    : `${verification.width}×${verification.height}`,
            pass: verification.checks.geometry,
        },
        {
            label: 'FPS',
            value: verification.fps === null ? '—' : String(verification.fps),
            pass: verification.checks.fps,
        },
        {
            label: 'Duration',
            value:
                verification.durationSec === null
                    ? '—'
                    : `${verification.durationSec.toFixed(2)}s${
                          verification.contentDurationSec === null
                              ? ''
                              : ` (content ${verification.contentDurationSec.toFixed(2)}s)`
                      }`,
            pass: verification.checks.duration,
        },
    ];
    return (
        <section
            className="card card-border bg-base-100 shadow-sm kk-desk-av-card"
            data-testid="av-video-stage"
            aria-label="Video verification"
        >
            <div className="card-body">
                <div className="kk-desk-section-head">
                    <div className="kk-desk-av-title-group">
                        <h3>MP4 verification probe</h3>
                        {verification.available ? (
                            <span
                                className={`status ${verification.passed ? 'kk-desk-status-success' : 'kk-desk-status-error'}`}
                                aria-hidden="true"
                            />
                        ) : null}
                    </div>
                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                        verification.json
                    </Badge>
                </div>
                <div
                    className={`alert alert-soft kk-desk-av-summary ${verification.passed ? 'kk-desk-alert-success' : 'kk-desk-alert-info'}`}
                    data-testid="av-verification-summary"
                >
                    <span>{verificationSummaryLine(verification)}</span>
                </div>
                {verification.available ? (
                    <div className="kk-desk-av-table-wrap">
                        <table
                            className="table table-xs kk-desk-av-table"
                            aria-label="verification.json"
                            data-testid="av-verification"
                        >
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.label}>
                                        <th scope="row">{row.label}</th>
                                        <td className="font-mono">{row.value}</td>
                                        <td>
                                            <Badge
                                                variant={row.pass ? 'success' : 'error'}
                                                size="xs"
                                                className="badge-soft font-mono"
                                            >
                                                {row.pass ? 'PASS' : 'FAIL'}
                                            </Badge>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="kk-desk-hint">No verification.json yet — it is written after the render verifies.</p>
                )}
            </div>
        </section>
    );
}

/**
 * The A/V Production Studio body.
 *
 * Owns the one run-detail read for the latest launched run (stepper state, paused gate and
 * `checks.json`/`verification.json` artifacts) through the existing `DeskClient`.
 */
export function StudioAv(props: StudioAvProps) {
    const outputType = props.item.outputType ?? 'article';
    const steps = workflowStepsForFormat(outputType);
    const runProductions = props.productions.filter(
        (row): row is DeskProductionRow & { workflowRunId: string } =>
            row.workflowRunId != null && row.workflowRunId !== '',
    );
    const latestRun = runProductions[0];
    const runId = latestRun?.workflowRunId ?? null;
    const runStatus =
        runId === null
            ? 'idle'
            : (props.workflowRuns.find((row) => row.runId === runId)?.status ?? latestRun?.status ?? 'queued');
    const [runDetail, setRunDetail] = useState<DeskRunDetail | null>(null);
    const [checksArtifacts, setChecksArtifacts] = useState<readonly { path: string; content: string }[]>([]);
    const [verificationContent, setVerificationContent] = useState<string | null>(null);
    const [epoch, setEpoch] = useState(0);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (runId === null) {
            setRunDetail(null);
            setChecksArtifacts([]);
            setVerificationContent(null);
            return;
        }
        const currentRunId = runId;
        // The epoch bump after a continue/generate re-reads the run detail.
        const requestEpoch = epoch;
        let cancelled = false;
        const load = async (): Promise<void> => {
            try {
                const detail = await props.client.runArtifacts(currentRunId);
                if (cancelled || requestEpoch !== epoch) return;
                setRunDetail(detail);
                const available = detail.artifacts.filter((artifact) => artifact.availability === 'available');
                const checksPaths = available
                    .map((artifact) => artifact.path)
                    .filter((path) => path.endsWith('checks.json'))
                    .sort();
                const verificationPath =
                    available.map((artifact) => artifact.path).find((path) => path.endsWith('verification.json')) ??
                    null;
                const checks: { path: string; content: string }[] = [];
                for (const path of checksPaths) {
                    const file = await props.client.runArtifactFile(currentRunId, path);
                    if (file.content !== undefined) checks.push({ path, content: file.content });
                }
                let verification: string | null = null;
                if (verificationPath !== null) {
                    const file = await props.client.runArtifactFile(currentRunId, verificationPath);
                    if (file.content !== undefined) verification = file.content;
                }
                if (cancelled || requestEpoch !== epoch) return;
                setChecksArtifacts(checks);
                setVerificationContent(verification);
            } catch {
                if (!cancelled) {
                    setRunDetail(null);
                    setChecksArtifacts([]);
                    setVerificationContent(null);
                }
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, [props.client, runId, epoch]);

    const generate = async (params: DeskGenerateParams | undefined): Promise<void> => {
        setBusy(true);
        try {
            await props.onGenerate(params);
            setEpoch((prior) => prior + 1);
        } finally {
            setBusy(false);
        }
    };

    const continueRun = async (id: string, payload: AvContinuePayload): Promise<void> => {
        setBusy(true);
        try {
            await props.onContinueRun(id, payload);
            setEpoch((prior) => prior + 1);
        } finally {
            setBusy(false);
        }
    };

    const pausedStep = pausedStepOf(runDetail?.timeline, runDetail?.run.failedStep);
    const paused =
        runId !== null &&
        (runStatus === 'paused' || (runDetail?.timeline.some((row) => row.status === 'paused') ?? false));
    const stepRun: AvStepRunInfo | null =
        runId === null
            ? null
            : {
                  status: runStatus,
                  ...(pausedStep === '' ? {} : { activeStep: pausedStep }),
                  ...(runDetail === null ? {} : { timeline: runDetail.timeline }),
              };
    const verification = parseVideoVerification(verificationContent);

    if (outputType === 'storyboard' && props.storyboard !== undefined) {
        return (
            <div className="kk-desk-av kk-desk-av-storyboard" data-testid="av-studio">
                <StudioStoryboard
                    {...props.storyboard}
                    frameUrl={props.frameUrl}
                    body={props.draftBody}
                    onBody={props.onDraftBody}
                    client={props.client}
                    productions={props.productions}
                    audioAssets={audioAssetPaths(props.productions, props.item.id)}
                    verification={verification}
                />
            </div>
        );
    }

    const mediaFiles = props.productions
        .map((row) => mediaFileOf(row.outputJson))
        .filter((file): file is string => file !== null);
    const transcript = mediaFiles.find((file) => file.endsWith('.vtt')) ?? null;
    const playbackFiles = [...new Set(mediaFiles.filter((file) => !file.endsWith('.vtt')))];
    const latestBrief = props.productions
        .filter((row) => row.kind === 'video-brief')
        .map((row) => parseVideoBriefProduction(row.outputJson))
        .find((brief): brief is NonNullable<typeof brief> => brief !== null);
    const outlineOptions = (runDetail?.artifacts ?? [])
        .map((artifact) => /outline-option-([abc])\.md$/.exec(artifact.path)?.[1])
        .filter((option): option is string => option !== undefined);

    const briefWords = props.draftBody.split(/\s+/).filter((word) => word !== '').length;

    return (
        <div className="kk-desk-av" data-testid="av-studio">
            <aside className="kk-desk-av-rail" aria-label="A/V production rail">
                <AvParamsForm outputType={outputType} disabled={props.disabled} busy={busy} onGenerate={generate} />
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
                    <CardBody>
                        <div className="kk-desk-section-head">
                            <h3>
                                {outputType === 'song'
                                    ? 'Brief & lyrics'
                                    : outputType === 'podcast'
                                      ? 'Brief & script'
                                      : 'Brief'}
                            </h3>
                            <Badge variant="neutral" size="xs" className="badge-soft">
                                autosaved on Save
                            </Badge>
                        </div>
                        <textarea
                            className="textarea textarea-sm w-full kk-desk-editor font-mono"
                            rows={10}
                            aria-label="Brief, lyrics or script"
                            data-testid="av-brief-editor"
                            value={props.draftBody}
                            disabled={props.disabled}
                            onChange={(event) => props.onDraftBody(event.target.value)}
                        />
                        <div className="kk-desk-av-brief-foot font-mono">
                            {briefWords} words · {props.draftBody.length} chars
                        </div>
                    </CardBody>
                </Card>
            </aside>

            <section className="kk-desk-av-stage" aria-label="A/V stage">
                <AvStepper steps={steps} run={stepRun} runId={runId} runStatus={runStatus} />
                {paused && runId !== null ? (
                    <AvDecisionCard
                        outputType={outputType}
                        pausedStep={pausedStep}
                        runId={runId}
                        disabled={props.disabled}
                        busy={busy}
                        onContinueRun={continueRun}
                    />
                ) : null}
                {outputType === 'song' ? (
                    <MusicStage
                        audioFiles={playbackFiles}
                        checksArtifacts={checksArtifacts}
                        frameUrl={props.frameUrl}
                    />
                ) : null}
                {outputType === 'podcast' ? (
                    <section
                        className="card card-border bg-base-100 shadow-sm kk-desk-av-card"
                        data-testid="av-podcast-stage"
                        aria-label="Podcast review"
                    >
                        <div className="card-body">
                            <div className="kk-desk-section-head">
                                <h3>Podcast outline &amp; script</h3>
                                <Badge variant="info" size="xs" className="badge-soft font-mono">
                                    kk-solo-podcast
                                </Badge>
                            </div>
                            <p className="kk-desk-hint">
                                Review the outline options and script in the run artifacts, then answer the gate above
                                (outline a/b/c or script approval with optional revision feedback).
                            </p>
                            {outlineOptions.length === 0 ? null : (
                                <ul className="kk-desk-av-outlines" aria-label="Outline options">
                                    {outlineOptions.map((option) => (
                                        <li key={option}>
                                            <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                                outline-option-{option}.md
                                            </Badge>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </section>
                ) : null}
                {outputType === 'video' ? (
                    <>
                        <VideoStage verification={verification} />
                        {latestBrief === undefined ? null : (
                            <section
                                className="card card-border bg-base-100 shadow-sm kk-desk-av-card"
                                data-testid="av-video-brief"
                                aria-label="Video brief"
                            >
                                <div className="card-body">
                                    <div className="kk-desk-section-head">
                                        <h3>Authored brief.yaml</h3>
                                        <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                            {latestBrief.format} · {latestBrief.style}
                                        </Badge>
                                    </div>
                                    <p className="kk-desk-hint font-mono">
                                        {latestBrief.briefFile} · {latestBrief.shotCount} shot(s)
                                        {latestBrief.runtimeFile === null
                                            ? ' · local editorial'
                                            : ` · ${latestBrief.runtimeFile}`}
                                    </p>
                                </div>
                            </section>
                        )}
                    </>
                ) : null}
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
                    <CardBody>
                        <div className="kk-desk-section-head">
                            <h3>{outputType === 'video' ? 'MP4 preview' : 'Audio preview'}</h3>
                            {playbackFiles.length > 0 ? (
                                <Badge variant="success" size="xs" className="badge-soft font-mono">
                                    {playbackFiles.length} file(s)
                                </Badge>
                            ) : null}
                        </div>
                        {playbackFiles.length === 0 ? (
                            <AvPlayer
                                item={props.item}
                                files={playbackFiles}
                                transcript={transcript}
                                frameUrl={props.frameUrl}
                            />
                        ) : (
                            <div className="kk-desk-av-player-wrap">
                                <AvPlayer
                                    item={props.item}
                                    files={playbackFiles}
                                    transcript={transcript}
                                    frameUrl={props.frameUrl}
                                />
                            </div>
                        )}
                    </CardBody>
                </Card>
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
                    <CardBody>
                        <div className="kk-desk-section-head">
                            <h3>Launched runs</h3>
                            <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                {runProductions.length}
                            </Badge>
                        </div>
                        {runProductions.length === 0 ? (
                            <p className="kk-desk-hint">This item has no launched run yet.</p>
                        ) : (
                            <ul className="kk-desk-av-runs">
                                {runProductions.map((row) => {
                                    const status =
                                        props.workflowRuns.find((run) => run.runId === row.workflowRunId)?.status ??
                                        row.status;
                                    return (
                                        <li key={`${row.kind}:${row.workflowRunId}`}>
                                            <span
                                                className={`status ${runStatusDotClass(status)}`}
                                                aria-hidden="true"
                                            />
                                            <code className="kk-desk-av-run-id">{row.workflowRunId}</code>
                                            <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                                {row.kind} · {status}
                                            </Badge>
                                            <a
                                                className="btn btn-ghost btn-xs kk-desk-av-run-link"
                                                href={`#tab=inspector&run=${encodeURIComponent(row.workflowRunId)}`}
                                            >
                                                Inspect ↗
                                            </a>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </CardBody>
                </Card>
            </section>
        </div>
    );
}
