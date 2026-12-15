/**
 * 1:1 audio cover for the 音频 rail (2026-11-26, operator decision).
 *
 * The daily bundle ships one landscape cover (1344×576) and the 音频 form requires a square 封面:
 * it opens its own crop dialog, and that dialog is what refused every backfill with 「请上传封面」
 * (measured 2026-11-26 on 20261121: the upload settled, the dialog confirmed, the form still said
 * the cover was missing). Cropping here removes the dialog from the critical path: the widest square
 * that fits is cut from the CENTER of the existing artwork — never stretched, never upscaled.
 *
 * `sips` is the repo's image tool (see `plugins/kk/scripts/cover-compositor.ts`, ADR-046) and is
 * macOS-only; a host without it returns an error and the caller keeps the old dialog path, so a
 * Linux CI run degrades instead of failing.
 *
 * shortcut: PNG/JPEG only and no content-aware framing — a cover whose headline sits at the edges
 * loses it to the centre cut; authoring a square audio cover in the bundle is the upgrade.
 */
import { basename, dirname, extname, join } from 'node:path';
import { NodeSyncProcessExecutor } from '@gobing-ai/ts-runtime';

/** One `sips` invocation, injectable so the crop maths is testable without the binary. */
export type SipsRun = (args: string[]) => { status: number | null; stdout?: string; stderr?: string };

const defaultRun: SipsRun = (args) => {
    const result = new NodeSyncProcessExecutor().runSync({ command: 'sips', args });
    return { status: result.exitCode, stdout: result.stdout, stderr: result.stderr };
};

/** Reads `pixelWidth`/`pixelHeight` out of `sips -g` output; `undefined` when either is missing. */
export function parseSipsDims(output: string): { width: number; height: number } | undefined {
    const width = /pixelWidth:\s*(\d+)/.exec(output)?.[1];
    const height = /pixelHeight:\s*(\d+)/.exec(output)?.[1];
    if (width === undefined || height === undefined) return undefined;
    const parsed = { width: Number(width), height: Number(height) };
    return parsed.width > 0 && parsed.height > 0 ? parsed : undefined;
}

/** Output beside the source (the run directory is disposable): `cover.png` → `cover-1x1.png`. */
export function squareCoverPath(sourcePath: string): string {
    const dot = sourcePath.lastIndexOf('.');
    const stem = dot <= 0 ? sourcePath : sourcePath.slice(0, dot);
    return join(dirname(sourcePath), `${stem.split('/').pop()}-1x1.png`);
}

/**
 * Distinct temporary output path for the 3:4 portrait crop (the run directory is disposable; the
 * caller removes the file in `finally` and the source artwork is never touched).
 */
export function portrait3x4Path(sourcePath: string, suffix = ''): string {
    const stem = basename(sourcePath, extname(sourcePath));
    return join(dirname(sourcePath), `.kk-${stem}${suffix}-3x4-tmp.png`);
}

/**
 * 0550 R7: the shortVideo cover slot is 3:4 (个人主页卡片, flow.ts:1700-1725), while the daily
 * bundle's artwork is 1344×576. Pass a 3:4 cover through unchanged; otherwise centre-crop to
 * 3k × 4k where k = floor(min(width/3, height/4)) — never upscaled — write a distinct temporary PNG
 * and verify its dimensions before attachment. Any unreadable, failed or wrongly-sized crop is an
 * error, never a silent skip.
 */
export function centerPortrait3x4Cover(
    sourcePath: string,
    run: SipsRun = defaultRun,
    allocateOutput: (source: string) => string = portrait3x4Path,
): { path: string; temporary: boolean } | { error: string } {
    const probe = run(['-g', 'pixelWidth', '-g', 'pixelHeight', sourcePath]);
    if (probe.status !== 0) return { error: `sips could not read ${sourcePath}: ${probe.stderr ?? ''}`.trim() };
    const dims = parseSipsDims(probe.stdout ?? '');
    if (dims === undefined) return { error: `sips reported no pixel dimensions for ${sourcePath}` };
    if (dims.width * 4 === dims.height * 3) return { path: sourcePath, temporary: false };
    const k = Math.floor(Math.min(dims.width / 3, dims.height / 4));
    if (k < 1) {
        return { error: `cover ${dims.width}x${dims.height} is too small to centre-crop to 3:4 without upscaling` };
    }
    const out = allocateOutput(sourcePath);
    const crop = run(['-c', String(4 * k), String(3 * k), sourcePath, '--out', out]);
    if (crop.status !== 0) return { error: `sips 3:4 centre crop failed: ${crop.stderr ?? ''}`.trim() };
    const verify = run(['-g', 'pixelWidth', '-g', 'pixelHeight', out]);
    if (verify.status !== 0)
        return { error: `sips could not verify cropped cover ${out}: ${verify.stderr ?? ''}`.trim() };
    const cropped = parseSipsDims(verify.stdout ?? '');
    if (cropped === undefined || cropped.width !== 3 * k || cropped.height !== 4 * k) {
        return {
            error: `cropped cover ${out} is ${cropped ? `${cropped.width}x${cropped.height}` : 'unreadable'}, expected ${3 * k}x${4 * k}`,
        };
    }
    return { path: out, temporary: true };
}

/**
 * Centred square crop of `sourcePath`. Returns the cropped file, or an `error` the caller treats as
 * "keep the original" (an already-square cover needs no crop and returns the source unchanged).
 */
export function centerSquareCover(sourcePath: string, run: SipsRun = defaultRun): { path: string } | { error: string } {
    const probe = run(['-g', 'pixelWidth', '-g', 'pixelHeight', sourcePath]);
    if (probe.status !== 0) return { error: `sips could not read ${sourcePath}: ${probe.stderr ?? ''}`.trim() };
    const dims = parseSipsDims(probe.stdout ?? '');
    if (dims === undefined) return { error: `sips reported no pixel dimensions for ${sourcePath}` };
    const side = Math.min(dims.width, dims.height);
    if (dims.width === side && dims.height === side) return { path: sourcePath };
    const out = squareCoverPath(sourcePath);
    // `-c <height> <width>` crops to the centre, which is the widest square that fits.
    const crop = run(['-c', String(side), String(side), sourcePath, '--out', out]);
    if (crop.status !== 0) return { error: `sips centre crop failed: ${crop.stderr ?? ''}`.trim() };
    return { path: out };
}
