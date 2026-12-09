import type { DeskStore } from '@gobing-ai/kk-store';
import type { DeskImageRequest } from './produce';

/**
 * Scoped Studio revision for kk-desk (ADR-069 R7 / task 0495 R2).
 *
 * A chat turn never returns a whole rewritten article: it returns surgical `{find, replace}` patches
 * against passages the operator pointed at (a highlighted quote narrows the scope). That is what
 * makes the edit reviewable, undoable field-by-field, and cheap to re-apply — and it is why a
 * revision can trigger regeneration of ONLY the images whose prompts actually changed.
 */

/** One surgical edit: an exact substring to replace. */
export interface RevisionPatch {
    find: string;
    replace: string;
}

/** One shot whose prompt the revision changed (storyboard mode, task 0501 R3). */
export interface ShotPromptChange {
    no: number;
    prompt: string;
}

/** What the revision runner returns for one chat turn. */
export interface RevisionProposal {
    patches: RevisionPatch[];
    /** Storyboard shot prompts this turn rewrote; only these frames are re-rendered. */
    shotPrompts?: ShotPromptChange[];
    /** Optional plan-level updates; absent means "unchanged". */
    title?: string;
    coverText?: string;
    /** New prompts, keyed by image anchor, for images the revision makes stale. */
    imagePrompts?: Record<string, string>;
}

/** The model seam (injected in tests). */
export interface ReviseRunners {
    revise(input: { body: string; message: string; quote?: string }): Promise<RevisionProposal>;
    image?(input: DeskImageRequest): Promise<Uint8Array>;
}

/** Options for {@link applyRevision}. */
export interface ReviseOptions {
    itemId: string;
    message: string;
    /** The passage the operator highlighted; the runner must confine its patches to it. */
    quote?: string;
    runners: ReviseRunners;
    /** Called for each image whose prompt changed, so the caller can persist the new bytes. */
    saveImage?: (itemId: string, image: { filename: string; bytes: Uint8Array }) => Promise<void>;
    /**
     * Re-render the storyboard shots whose prompt changed, against the production's locked
     * characters sheet. Omitted means "no storyboard wiring" and the change is recorded only.
     */
    renderShots?: (input: { itemId: string; changes: readonly ShotPromptChange[] }) => Promise<number[]>;
}

/** The outcome of one revision. */
export interface ReviseResult {
    patches: RevisionPatch[];
    /** True when at least one patch applied; false when every patch was refused. */
    applied: boolean;
    /** Image anchors whose prompts changed and were regenerated. */
    regen: string[];
    /** Storyboard shot numbers whose prompt changed and were re-rendered. */
    renderedShots: number[];
    /** The item body after the revision. */
    body: string;
}

/** Refuse a patch that cannot apply exactly once — an ambiguous anchor would edit the wrong place. */
export function applyPatch(
    body: string,
    patch: RevisionPatch,
): { ok: true; body: string } | { ok: false; reason: string } {
    const first = body.indexOf(patch.find);
    if (first < 0) return { ok: false, reason: `find text not present: ${patch.find.slice(0, 60)}` };
    if (body.indexOf(patch.find, first + 1) >= 0) {
        return { ok: false, reason: `find text is ambiguous (appears more than once): ${patch.find.slice(0, 60)}` };
    }
    return { ok: true, body: `${body.slice(0, first)}${patch.replace}${body.slice(first + patch.find.length)}` };
}

/** Parse the cover blob produced by `produce.ts`; a malformed blob is treated as empty. */
/** One stored figure: the anchor is the outline heading it illustrates, `prompt` its art direction. */
interface StoredFigure {
    anchor: string;
    caption: string;
    filename: string;
    prompt?: string;
}

function readCover(raw: string | null): {
    cover: string;
    coverText: string;
    coverFilename: string | null;
    images: StoredFigure[];
} {
    if (raw === null) return { cover: '', coverText: '', coverFilename: null, images: [] };
    try {
        const parsed = JSON.parse(raw) as {
            cover?: unknown;
            coverText?: unknown;
            coverFilename?: unknown;
            images?: unknown;
        };
        const images = Array.isArray(parsed.images)
            ? parsed.images.filter(
                  (image): image is StoredFigure =>
                      typeof image === 'object' &&
                      image !== null &&
                      typeof (image as { anchor?: unknown }).anchor === 'string' &&
                      typeof (image as { filename?: unknown }).filename === 'string',
              )
            : [];
        return {
            cover: typeof parsed.cover === 'string' ? parsed.cover : '',
            coverText: typeof parsed.coverText === 'string' ? parsed.coverText : '',
            coverFilename: typeof parsed.coverFilename === 'string' ? parsed.coverFilename : null,
            images,
        };
    } catch {
        return { cover: '', coverText: '', coverFilename: null, images: [] };
    }
}

/**
 * Apply one chat turn as surgical patches.
 *
 * Patches apply in order and atomically: if a patch is not found, or is ambiguous, the whole turn is
 * refused and the item is untouched (a half-applied revision is worse than none). A successful turn
 * records ONE undo entry for the body, so `revert` restores the pre-revision text even though
 * several patches ran. Only images whose prompt actually changed are regenerated.
 *
 * @param store - the desk store.
 * @param options - item, message, quote and runners.
 */
export async function applyRevision(store: DeskStore, options: ReviseOptions): Promise<ReviseResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.revise: unknown item '${options.itemId}'`);

    const proposal = await options.runners.revise({
        body: item.body,
        message: options.message,
        ...(options.quote === undefined ? {} : { quote: options.quote }),
    });

    let body = item.body;
    const applied: RevisionPatch[] = [];
    for (const patch of proposal.patches) {
        const result = applyPatch(body, patch);
        if (!result.ok) {
            await store.appendChat({
                itemId: options.itemId,
                role: 'assistant',
                body: `revision refused — ${result.reason}`,
                patchJson: JSON.stringify(proposal),
            });
            return { patches: [], applied: false, regen: [], renderedShots: [], body: item.body };
        }
        body = result.body;
        applied.push(patch);
    }

    const cover = readCover(item.coverJson);
    const regen: string[] = [];
    const images = [...cover.images];
    for (const [anchor, prompt] of Object.entries(proposal.imagePrompts ?? {})) {
        const index = images.findIndex((image) => image.anchor === anchor);
        if (index < 0) continue;
        const filename = images[index]?.filename ?? `figure-${index + 1}.png`;
        if (options.runners.image !== undefined) {
            const bytes = await options.runners.image({ prompt, filename, job: 'illustration' });
            await options.saveImage?.(options.itemId, { filename, bytes });
        }
        // The new prompt is the art direction that produced the new bytes: dropping it would make
        // the next revision regenerate the figure from a stale description (0511 R2).
        images[index] = { ...(images[index] as StoredFigure), anchor, prompt };
        regen.push(anchor);
    }

    const renderedShots =
        proposal.shotPrompts === undefined || proposal.shotPrompts.length === 0 || options.renderShots === undefined
            ? []
            : await options.renderShots({ itemId: options.itemId, changes: proposal.shotPrompts });

    const patch: Record<string, unknown> = {};
    if (body !== item.body) patch.body = body;
    if (proposal.title !== undefined) patch.title = proposal.title;
    if (regen.length > 0 || proposal.coverText !== undefined) {
        patch.coverJson = JSON.stringify({
            cover: cover.cover,
            coverText: proposal.coverText ?? cover.coverText,
            coverFilename: cover.coverFilename,
            images,
        });
    }
    if (Object.keys(patch).length > 0) await store.updateItem(options.itemId, patch, { recordUndo: true });
    const didApply = applied.length > 0 || renderedShots.length > 0 || regen.length > 0;
    await store.appendChat({
        itemId: options.itemId,
        role: 'assistant',
        body: didApply ? `applied ${applied.length + renderedShots.length + regen.length} edit(s)` : 'no edit applied',
        patchJson: JSON.stringify(proposal),
    });

    return { patches: applied, applied: didApply, regen, renderedShots, body };
}
