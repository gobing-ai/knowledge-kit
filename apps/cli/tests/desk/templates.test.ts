import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    DESK_BUILTIN_TEMPLATES,
    DESK_IMAGE_MODES,
    DESK_OUTPUT_TYPES,
    deskTemplatesDir,
    isDeskOutputType,
    listDeskTemplates,
    pickDeskTemplate,
    renderDeskTemplate,
} from '../../src/desk/templates';
import { fs } from './helpers';

const dirs: string[] = [];

function tempProject(): { configPath: string; dir: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-tpl-')));
    dirs.push(dir);
    return { configPath: join(dir, 'config.yaml'), dir };
}

afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('desk output types and templates (0513 R1)', () => {
    it('ships one built-in template per output type and four image job modes', () => {
        expect([...DESK_OUTPUT_TYPES]).toEqual(['article', 'image', 'storyboard', 'song', 'podcast', 'video']);
        expect(DESK_BUILTIN_TEMPLATES.map((template) => template.outputType)).toEqual([...DESK_OUTPUT_TYPES]);
        expect([...DESK_IMAGE_MODES]).toEqual(['cover', 'illustration', 'cards', 'free']);
        expect(DESK_BUILTIN_TEMPLATES.every((template) => template.body.includes('{{title}}'))).toBe(true);
        expect(isDeskOutputType('image')).toBe(true);
        expect(isDeskOutputType('spreadsheet')).toBe(false);
    });

    it('renders the title, the image job and the date into the body', () => {
        const rendered = renderDeskTemplate(DESK_BUILTIN_TEMPLATES[1]?.body ?? '', {
            title: 'A cover',
            imageJob: 'cards',
            now: new Date(2026, 11, 7),
        });
        expect(rendered).toContain('# A cover');
        expect(rendered).toContain('Job: cards');
        expect(rendered).not.toContain('{{');
    });

    it('lets an operator override a type and ignores stray files', async () => {
        const { configPath } = tempProject();
        const dir = deskTemplatesDir(configPath);
        await fs.ensureDir(dir);
        writeFileSync(join(dir, 'image.md'), '# {{title}}\n\nCustom image skeleton\n');
        writeFileSync(join(dir, 'notes.md'), 'not a type\n');

        const templates = await listDeskTemplates(fs, configPath);
        expect(templates).toHaveLength(DESK_OUTPUT_TYPES.length);
        const image = templates.find((template) => template.outputType === 'image');
        expect(image?.builtin).toBe(false);
        expect(image?.body).toContain('Custom image skeleton');
        expect(templates.some((template) => template.id === 'notes')).toBe(false);
    });

    it('picks the named template, else the type default, and never leaks another type', () => {
        const templates = [...DESK_BUILTIN_TEMPLATES];
        expect(pickDeskTemplate(templates, 'article', 'image').outputType).toBe('article');
        expect(pickDeskTemplate(templates, 'song').id).toBe('song');
    });

    it('returns the built-ins when no override directory exists', async () => {
        const { configPath } = tempProject();
        const templates = await listDeskTemplates(fs, configPath);
        expect(templates.every((template) => template.builtin)).toBe(true);
    });
});
