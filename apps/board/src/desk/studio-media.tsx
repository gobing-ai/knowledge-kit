import type { DeskClient, DeskGenerateParams, DeskProductionRow } from './client';
import { type AvContinuePayload, type AvWorkflowRunRow, StudioAv } from './studio-av';
import type { DeskViewItem } from './view';

/**
 * The media body of Studio for `song`, `podcast` and `video` (G868 R6, upgraded 0559 R2).
 *
 * The A/V production studio (stepper, pre-launch parameters, contextual `answerText` HITL gate,
 * A/B take players + `checks.json` telemetry, `verification.json` probe) lives in `studio-av.tsx`;
 * this wrapper keeps the media format's entry point and drops the duplicate `ExternalJobsPanel`
 * (external Colab/GPU jobs render only in the Hub Needs Attention strip).
 */

/** What the media body needs from the panel. */
export interface StudioMediaProps {
    item: DeskViewItem;
    client: DeskClient;
    disabled: boolean;
    productions: readonly DeskProductionRow[];
    /** Every launched workflow run with the status the desk recorded. */
    workflowRuns: readonly AvWorkflowRunRow[];
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    /** The editable brief/lyrics/script draft (saved by the Studio header). */
    draftBody: string;
    onDraftBody: (body: string) => void;
    /** Resume a paused run with a confirm answer or free-text `answerText`. */
    onContinueRun: (runId: string, payload: AvContinuePayload) => Promise<void>;
    /** Launch the format's generation workflow through `client.generate(id, params)`. */
    onGenerate: (params: DeskGenerateParams | undefined) => Promise<void>;
}

/** The media body: the A/V production studio for `song`, `podcast` and `video`. */
export function StudioMedia(props: StudioMediaProps) {
    return (
        <StudioAv
            item={props.item}
            client={props.client}
            disabled={props.disabled}
            productions={props.productions}
            workflowRuns={props.workflowRuns}
            frameUrl={props.fileUrl}
            draftBody={props.draftBody}
            onDraftBody={props.onDraftBody}
            onGenerate={props.onGenerate}
            onContinueRun={props.onContinueRun}
        />
    );
}
