import { describe, expect, it } from 'bun:test';
import { normalizeTag, normalizeTags, TagTokenError, unionTags } from '../src/tag';

/** Feature I7 / ADR-068 (task 0505 R1): the authored-tag normalizer 0506 backfills through. */

describe('normalizeTag', () => {
    it('trims, strips leading hashes and applies the page slug rule', () => {
        expect(normalizeTag('  #Agent Skills ')).toBe('agent-skills');
        expect(normalizeTag('agent_skills')).toBe('agent-skills');
        expect(normalizeTag('评测')).toBe('评测');
    });

    it('names the raw token when it normalizes to nothing', () => {
        expect(() => normalizeTag('#')).toThrow(TagTokenError);
        expect(() => normalizeTag('---')).toThrow("tag token '---' normalizes to an empty tag");
    });
});

describe('normalizeTags', () => {
    it('keeps first-seen order and collapses duplicates', () => {
        expect(normalizeTags(['#Agent Skills', 'agent_skills', 'Agent  Skills', '评测'])).toEqual([
            'agent-skills',
            '评测',
        ]);
    });

    it('returns an empty list for no authored tags', () => {
        expect(normalizeTags([])).toEqual([]);
    });
});

describe('unionTags', () => {
    it('appends only the tags the page does not already carry', () => {
        expect(unionTags(['retrieval', 'ann'], ['ANN', 'hnsw'])).toEqual(['retrieval', 'ann', 'hnsw']);
    });

    it('is idempotent on a repeated union', () => {
        const once = unionTags(['retrieval'], ['hnsw']);
        expect(unionTags(once, ['hnsw'])).toEqual(once);
    });
});
