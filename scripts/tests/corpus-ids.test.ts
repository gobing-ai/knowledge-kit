import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..');

function duplicates(ids: string[]): string[] {
    return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
}

function fileIds(folder: string, pattern: RegExp): string[] {
    return readdirSync(join(root, folder)).flatMap((name) => pattern.exec(name)?.[1] ?? []);
}

// Two branches can each allocate the same next id, and git merges the differently named files without a conflict.
describe('corpus ids stay unique after a merge', () => {
    test('a repeated id is reported once', () => {
        expect(duplicates(['0574', '0575', '0574', '0574'])).toEqual(['0574']);
    });

    test('no two task files share a WBS number', () => {
        const ids = fileIds('docs/tasks', /^(\d{4})_.*\.md$/);
        expect(ids.length).toBeGreaterThan(0);
        expect(duplicates(ids)).toEqual([]);
    });

    test('no two feature files share a feature id', () => {
        const ids = fileIds('docs/features', /^([A-Z]\d*)_.*\.md$/);
        expect(ids.length).toBeGreaterThan(0);
        expect(duplicates(ids)).toEqual([]);
    });

    test('no two ADR headings share a number', () => {
        const adr = readFileSync(join(root, 'docs/00_ADR.md'), 'utf8');
        const ids = [...adr.matchAll(/^## (ADR-\d+)/gm)].map((match) => match[1] ?? '');
        expect(ids.length).toBeGreaterThan(0);
        expect(duplicates(ids)).toEqual([]);
    });
});
