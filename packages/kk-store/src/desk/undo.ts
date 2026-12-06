/**
 * The kk-desk field-level 3-way merge rule (R8).
 *
 * A workbench edit is recorded as `(field, before, after)`. By the time the operator undoes it,
 * an asynchronous production (an image job, a draft completion) may have rewritten OTHER fields —
 * or the same one. Undo must restore the operator's text without clobbering that newer work, so the
 * merge is per field:
 *
 * - `current === after` — nobody touched it since the edit; restore `before`.
 * - `current !== after`  — someone else owns the field now; keep `current` (diverged, no-op).
 *
 * This is the whole reason undo is not a row snapshot restore: reverting a row would delete a
 * production result that landed after the edit.
 */

/** How many undo entries one item keeps before the oldest is pruned. */
export const DESK_UNDO_LIMIT = 30;

/** The outcome of one field revert. */
export interface FieldRevert {
    /** True when `before` replaced the current value. */
    reverted: boolean;
    /** The value to write when `reverted`; otherwise the value that was kept. */
    value: unknown;
    /** `restored` | `diverged` — `diverged` means a newer write owns the field. */
    reason: 'restored' | 'diverged';
}

/** Structural equality for JSON-shaped values (objects, arrays, primitives). */
export function jsonEqual(left: unknown, right: unknown): boolean {
    if (left === right) return true;
    if (typeof left !== typeof right || left === null || right === null) return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    if (Array.isArray(left) && Array.isArray(right)) {
        return left.length === right.length && left.every((value, index) => jsonEqual(value, right[index]));
    }
    if (typeof left !== 'object') return false;
    const leftKeys = Object.keys(left as Record<string, unknown>).sort();
    const rightKeys = Object.keys(right as Record<string, unknown>).sort();
    if (leftKeys.length !== rightKeys.length || !leftKeys.every((key, index) => key === rightKeys[index])) {
        return false;
    }
    return leftKeys.every((key) =>
        jsonEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
    );
}

/**
 * Apply the 3-way rule for one recorded field edit.
 *
 * @param before - the value the operator's edit replaced.
 * @param after - the value the operator's edit wrote.
 * @param current - the field's value right now.
 */
export function revertField(before: unknown, after: unknown, current: unknown): FieldRevert {
    if (!jsonEqual(current, after)) return { reverted: false, value: current, reason: 'diverged' };
    return { reverted: true, value: before, reason: 'restored' };
}
