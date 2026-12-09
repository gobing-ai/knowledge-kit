import { basename, join } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { deskConfigDir } from './config';

/**
 * The six built-in `output_type` definitions and their Markdown templates (ADR-069 amendment).
 *
 * A template is the skeleton an idea starts from, not a schema: `desk_items.output_type` and
 * `template_id` store the choice, the Markdown body stores the text. Overrides live as
 * `<config dir>/desk/templates/<output_type>.md`, so an operator can restyle a type without a code
 * change, and an unknown file name can never invent a seventh type.
 */

/** The built-in output types (ADR-069 amendment: `image` is a first-class format). */
export const DESK_OUTPUT_TYPES = ['article', 'image', 'storyboard', 'song', 'podcast', 'video'] as const;
/** One built-in output type. */
export type DeskOutputType = (typeof DESK_OUTPUT_TYPES)[number];

/** The four `image` job branches the image generator understands. */
export const DESK_IMAGE_MODES = ['cover', 'illustration', 'cards', 'free'] as const;
/** One `image` job branch (cover / illustration / cards / free). */
export type DeskImageMode = (typeof DESK_IMAGE_MODES)[number];

/** One authoring template. */
export interface DeskTemplate {
    /** `<output_type>` for a built-in, `<name>` for an operator override. */
    id: string;
    outputType: DeskOutputType;
    name: string;
    builtin: boolean;
    /** Markdown body with `{{title}}`, `{{image_job}}`, `{{date}}` placeholders. */
    body: string;
}

/** Human labels for the UI/capture hints. */
export const DESK_OUTPUT_TYPE_LABELS: Record<DeskOutputType, string> = {
    article: '文章 / Article',
    image: '图片 / Image',
    storyboard: '分镜 / Storyboard',
    song: '歌曲 / Song',
    podcast: '播客 / Podcast',
    video: '视频 / Video',
};

/** True when `value` names a built-in output type. */
export function isDeskOutputType(value: unknown): value is DeskOutputType {
    return typeof value === 'string' && (DESK_OUTPUT_TYPES as readonly string[]).includes(value);
}

const BUILTIN_BODIES: Record<DeskOutputType, string> = {
    article: `# {{title}}

## Thesis / Core Angle

## Audience & Angle

## Outline

## Key Facts

## References

## Draft
`,
    image: `# {{title}}

## Visual Brief
Job: {{image_job}}

## Subject

## Composition & Palette

## Text Overlay

## Notes
`,
    storyboard: `# {{title}}

## Logline

## Characters & Setting

## Shots

| # | Shot | Visual | Voice | Seconds |
| - | ---- | ------ | ----- | ------- |

## Production Notes
`,
    song: `# {{title}}

## Brief

## Structure
[intro] [verse] [chorus] [bridge] [outro]

## Lyrics

## Sound & Instruments

## Refs
`,
    podcast: `# {{title}}

## Episode Brief

## Cold Open

## Segments
1.

## Questions

## Outro
`,
    video: `# {{title}}

## Concept

## Script

## Storyboard Beats

## Assets & B-roll

## Publish Notes
`,
};

/** The built-in templates, one per output type. */
export const DESK_BUILTIN_TEMPLATES: readonly DeskTemplate[] = DESK_OUTPUT_TYPES.map((outputType) => ({
    id: outputType,
    outputType,
    name: DESK_OUTPUT_TYPE_LABELS[outputType],
    builtin: true,
    body: BUILTIN_BODIES[outputType],
}));

/** Where operator template overrides live for a kk config file. */
export function deskTemplatesDir(configPath: string): string {
    return join(deskConfigDir(configPath), 'templates');
}

/**
 * List the templates available for a config: built-ins plus `<dir>/templates/<output_type>.md`.
 *
 * An override file whose name is not a built-in output type is ignored — a stray `notes.md` must not
 * create a format the store, the freeze path and the publish presets do not know.
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 */
export async function listDeskTemplates(fs: FileSystem, configPath: string): Promise<DeskTemplate[]> {
    const dir = deskTemplatesDir(configPath);
    const templates = [...DESK_BUILTIN_TEMPLATES];
    if (!(await fs.exists(dir))) return templates;
    for (const name of await fs.readDir(dir)) {
        if (!name.endsWith('.md')) continue;
        const outputType = name.slice(0, -'.md'.length);
        if (!isDeskOutputType(outputType)) continue;
        const body = await fs.readFile(join(dir, name));
        if (body.trim() === '') continue;
        const index = templates.findIndex((template) => template.outputType === outputType);
        templates[index] = {
            id: basename(name, '.md'),
            outputType,
            name: `${DESK_OUTPUT_TYPE_LABELS[outputType]} (override)`,
            builtin: false,
            body,
        };
    }
    return templates;
}

/**
 * Render one template body for a new item.
 *
 * @param body - the template body (a built-in or an override from {@link listDeskTemplates}).
 * @param values - placeholder values (`title`, `image_job`, `date`).
 */
export function renderDeskTemplate(
    body: string,
    values: { title?: string; imageJob?: DeskImageMode; now?: Date } = {},
): string {
    const now = values.now ?? new Date();
    const day = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`;
    return body
        .replaceAll('{{title}}', values.title?.trim() ? values.title.trim() : 'Untitled')
        .replaceAll('{{image_job}}', values.imageJob ?? 'free')
        .replaceAll('{{date}}', day);
}

/**
 * Resolve the template to render: the named one, else the operator's override, else the built-in.
 *
 * @param templates - the merged list from {@link listDeskTemplates}.
 * @param outputType - the item's format.
 * @param templateId - an explicit template id from the request, when given.
 */
export function pickDeskTemplate(
    templates: readonly DeskTemplate[],
    outputType: DeskOutputType,
    templateId?: string,
): DeskTemplate {
    if (templateId !== undefined) {
        const named = templates.find((template) => template.id === templateId && template.outputType === outputType);
        if (named !== undefined) return named;
    }
    return (
        templates.find((template) => template.outputType === outputType) ?? (DESK_BUILTIN_TEMPLATES[0] as DeskTemplate)
    );
}
