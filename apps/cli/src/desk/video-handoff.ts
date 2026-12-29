import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { VideoRenderProviderName } from '@gobing-ai/kk-core';
import type { DeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { VideoBriefSchema, VideoRuntimeSchema } from '../../../../plugins/generations/video-gen/src/brief';
import { latestShots } from './storyboard';

/**
 * Storyboard-to-video handoff (0559 R1).
 *
 * `kk-video-generate` renders from an authored `brief.yaml`; a desk storyboard is not one. This
 * module is the bridge: it materializes a strictly `VideoBriefSchema`-valid brief (portable creative
 * inputs only) plus an optional sibling `runtime.yaml` when the operator named runtime settings, and
 * records the handoff as a `video-brief` production so the launch seam can find it later.
 */

/** A handoff refusal with an HTTP status the Board route can pass straight through. */
export class DeskVideoHandoffError extends Error {
    readonly code: string;
    readonly status: number;

    constructor(code: string, message: string, status: number) {
        super(message);
        this.name = 'DeskVideoHandoffError';
        this.code = code;
        this.status = status;
    }
}

/** The production kind recorded for a promoted video brief. */
export const VIDEO_BRIEF_PRODUCTION_KIND = 'video-brief';

/** Where a resolved works-root path landed: the real file, or why it was refused. */
export type WorksFileResolution = { ok: true; path: string } | { ok: false; reason: 'escape' | 'missing' };

function realPathOf(fs: FileSystem, path: string): string {
    if (fs.realPath === undefined) return path;
    try {
        return fs.realPath(path);
    } catch {
        return path;
    }
}

function inside(candidate: string, root: string): boolean {
    return candidate === root || candidate.startsWith(`${root}${sep}`);
}

/**
 * Resolve a caller-supplied path to an existing file confined to `worksDir`.
 *
 * Absolute paths and paths relative to the works root are accepted, as are desk-relative
 * `files/<item>/<name>` paths (what `POST /api/desk/upload` returns). A lexical traversal or a
 * symlink that lands outside the works root is `escape` (403); an absent file is `missing`.
 */
export async function resolveWorksFile(
    worksDir: string,
    requested: string,
    fs: FileSystem = createNodeFileSystem(),
): Promise<WorksFileResolution> {
    const root = resolve(worksDir);
    const realRoot = realPathOf(fs, root);
    const candidates = isAbsolute(requested)
        ? [resolve(requested)]
        : [resolve(root, requested), resolve(join(root, 'kk-desk'), requested)];
    for (const candidate of candidates) {
        if (!inside(candidate, root) && !inside(candidate, realRoot)) return { ok: false, reason: 'escape' };
        if (!(await fs.exists(candidate))) continue;
        const stat = await fs.stat(candidate);
        if (stat === null || !stat.isFile()) continue;
        const real = realPathOf(fs, candidate);
        if (!inside(real, realRoot) && !inside(real, root)) return { ok: false, reason: 'escape' };
        return { ok: true, path: candidate };
    }
    return { ok: false, reason: 'missing' };
}

/** The storyboard's `## Logline` section as a one-line brief description, when it has one. */
function extractLogline(body: string): string | undefined {
    const match = /^##\s+Logline\s*$/m.exec(body);
    if (match === null) return undefined;
    const rest = body.slice(match.index + match[0].length);
    const next = /^##\s/m.exec(rest);
    const section = (next === null ? rest : rest.slice(0, next.index)).trim();
    return section === '' ? undefined : section;
}

/** Ordered, brief-relative image paths for the shots whose rendered frame exists on disk. */
async function storyboardImagePaths(
    store: DeskStore,
    itemId: string,
    filesDir: string,
    briefDir: string,
    fs: FileSystem,
): Promise<string[]> {
    const itemDir = join(filesDir, itemId.replace(/[^A-Za-z0-9_-]/g, '_'));
    const paths: string[] = [];
    for (const shot of await latestShots(store, itemId)) {
        const src = shot.src;
        if (src === null || src === '' || src.includes('..') || src.includes('/') || src.includes('\\')) continue;
        const candidate = join(itemDir, src);
        if (!(await fs.exists(candidate))) continue;
        const stat = await fs.stat(candidate);
        if (stat === null || !stat.isFile()) continue;
        paths.push(relative(briefDir, candidate));
    }
    return paths;
}

/** Options for {@link promoteStoryboardToVideo}. */
export interface PromoteVideoOptions {
    store: DeskStore;
    itemId: string;
    worksDir: string;
    audioPath: string;
    format?: 'editorial' | 'avatar' | 'hybrid-pip';
    style?: 'neutral' | 'daily-ai' | 'salty-pilot';
    provider?: VideoRenderProviderName;
    allowEditorialFallback?: boolean;
    createVideoItem?: boolean;
    fs?: FileSystem;
    /** Item files dir override (tests); defaults to `<worksDir>/kk-desk/files`. */
    filesDir?: string;
}

/** What a promotion wrote and where the launch should target. */
export interface PromoteVideoResult {
    briefFile: string;
    runtimeFile: string | null;
    targetItemId: string;
}

/**
 * Promote a storyboard (or video) item into `<worksDir>/kk-video-generate/<slug>/brief.yaml`.
 *
 * Audio is required and realpath-jailed inside `worksDir`; editorial local render is the default,
 * and `runtime.yaml` is written only when the operator named a provider or the fallback policy.
 *
 * @throws {@link DeskVideoHandoffError} 404 unknown item, 400 not storyboard/video or audio missing,
 * 403 audio escapes the works root.
 */
export async function promoteStoryboardToVideo(options: PromoteVideoOptions): Promise<PromoteVideoResult> {
    const fs = options.fs ?? createNodeFileSystem();
    const { store } = options;
    const item = await store.getItem(options.itemId);
    if (item === null) throw new DeskVideoHandoffError('desk.item.unknown', `Unknown item '${options.itemId}'`, 404);
    if (item.outputType !== 'storyboard' && item.outputType !== 'video') {
        throw new DeskVideoHandoffError(
            'desk.video.item_invalid',
            'Only a storyboard or video item can be promoted to a video brief',
            400,
        );
    }
    const audio = await resolveWorksFile(options.worksDir, options.audioPath, fs);
    if (!audio.ok) {
        throw audio.reason === 'escape'
            ? new DeskVideoHandoffError('desk.video.audio_refused', 'Audio path escapes the works root', 403)
            : new DeskVideoHandoffError(
                  'desk.video.audio_required',
                  'A video brief needs an existing audio file inside the works root',
                  400,
              );
    }
    const format = options.format ?? 'editorial';
    const style = options.style ?? 'neutral';
    const slug = (item.slug === '' ? item.id : item.slug).replace(/[^A-Za-z0-9_-]/g, '_');
    const briefDir = join(options.worksDir, 'kk-video-generate', slug);
    const briefFile = join(briefDir, 'brief.yaml');
    const filesDir = options.filesDir ?? join(options.worksDir, 'kk-desk', 'files');
    const images = await storyboardImagePaths(store, item.id, filesDir, briefDir, fs);
    const description = extractLogline(item.body);
    const brief = VideoBriefSchema.safeParse({
        title: item.title.trim() === '' ? 'Untitled video' : item.title,
        audio: relative(briefDir, audio.path),
        ...(images.length === 0 ? {} : { images }),
        format,
        style,
        ...(description === undefined ? {} : { description }),
    });
    if (!brief.success) {
        throw new DeskVideoHandoffError(
            'desk.video.brief_invalid',
            `brief.yaml failed VideoBriefSchema: ${brief.error.issues[0]?.message ?? 'invalid'}`,
            400,
        );
    }
    await fs.ensureDir(briefDir);
    await fs.writeFile(briefFile, `${Bun.YAML.stringify(brief.data).trimEnd()}\n`);
    let runtimeFile: string | null = null;
    if (options.provider !== undefined || options.allowEditorialFallback !== undefined) {
        const runtime = VideoRuntimeSchema.parse({
            ...(options.provider === undefined ? {} : { provider: options.provider }),
            ...(options.allowEditorialFallback === undefined
                ? {}
                : { allowEditorialFallback: options.allowEditorialFallback }),
        });
        runtimeFile = join(briefDir, 'runtime.yaml');
        await fs.writeFile(runtimeFile, `${Bun.YAML.stringify(runtime).trimEnd()}\n`);
    }
    const title = item.title.trim() === '' ? 'Untitled video' : item.title;
    const target = options.createVideoItem === true ? await store.createItem({ title, outputType: 'video' }) : item;
    const production = await store.createProduction(target.id, VIDEO_BRIEF_PRODUCTION_KIND);
    await store.completeProduction(
        production.id,
        JSON.stringify({ briefFile, runtimeFile, format, style, shotCount: images.length }),
    );
    return { briefFile, runtimeFile, targetItemId: target.id };
}
