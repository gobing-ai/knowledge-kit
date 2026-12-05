import { resolveSlug } from './page';

/**
 * Authored wiki tags (feature I7, ADR-068, task 0492).
 *
 * Tags use the same slug rule as page paths (`resolveSlug`), so a tag and the page it would name
 * agree on what a lowercase Unicode slug is. Nothing here infers tags from text: the agent authors
 * them, `kk` only normalizes, validates and unions.
 */

/** Thrown when an authored tag normalizes to nothing (e.g. `#`, `---`); names the raw token. */
export class TagTokenError extends Error {
    constructor(readonly token: string) {
        super(`tag token '${token}' normalizes to an empty tag`);
        this.name = 'TagTokenError';
    }
}

/** Normalize one authored tag: trim, strip leading `#`, apply the slug rule, reject an empty result. */
export function normalizeTag(raw: string): string {
    const token = raw.trim().replace(/^#+/, '');
    const tag = resolveSlug(token);
    if (tag === '') throw new TagTokenError(raw);
    return tag;
}

/** Normalize a list of authored tags, keeping first-seen order and dropping repeats. */
export function normalizeTags(raw: string[]): string[] {
    const out: string[] = [];
    for (const tag of raw.map(normalizeTag)) {
        if (!out.includes(tag)) out.push(tag);
    }
    return out;
}

/** Union existing and authored tags: existing order first, authored additions appended once. */
export function unionTags(existing: string[], added: string[]): string[] {
    return normalizeTags([...existing, ...added]);
}
