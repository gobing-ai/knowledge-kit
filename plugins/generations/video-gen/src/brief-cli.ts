import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { echo, echoError } from '@gobing-ai/ts-utils';
import { resolveVideoBrief } from './brief';
import { nodeFileSystem } from './fs';

/**
 * `bun <video-gen>/src/brief-cli.ts --brief <brief.yaml> --run-dir <dir> [--runtime-file <yaml>]`
 *
 * The stage-facing half of 0455's resolver: it turns an authored brief into (a) the `Doc[]` request
 * the executor consumes and (b) a stdout summary the workflow records. Kept separate from
 * `src/index.ts` because the plugin entry is a generator that takes a *request*, not a brief — the
 * resolution belongs to the standalone workflow (0457), not to the generator contract.
 *
 * Paths are argv, never interpolated into a shell string, and a failure exits nonzero with one
 * actionable line so a workflow state stops instead of rendering something nobody asked for.
 */
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
    const { values } = parseArgs({
        args: argv,
        options: {
            brief: { type: 'string' },
            'run-dir': { type: 'string' },
            'runtime-file': { type: 'string' },
            out: { type: 'string' },
        },
    });
    try {
        if (values.brief === undefined || values.brief === '') {
            throw new Error('video-gen brief: missing --brief <brief.yaml>');
        }
        if (values.out === undefined || values.out === '') {
            throw new Error('video-gen brief: missing --out <request.json>');
        }
        const resolved = await resolveVideoBrief(values.brief, {
            fs: nodeFileSystem,
            ...(values['run-dir'] === undefined || values['run-dir'] === '' ? {} : { outputDir: values['run-dir'] }),
            ...(values['runtime-file'] === undefined || values['runtime-file'] === ''
                ? {}
                : { runtimeFile: values['runtime-file'] }),
        });
        await nodeFileSystem.ensureDir(dirname(values.out));
        await nodeFileSystem.writeFile(values.out, `${JSON.stringify(resolved.input, null, 4)}\n`);
        // The output seam, not raw stdout (no-raw-stdout-stderr).
        echo(
            JSON.stringify({
                format: resolved.format,
                style: resolved.style,
                visualMode: resolved.request.visualMode,
                provider: resolved.request.provider ?? 'local-ken-burns',
                durationTargetSec: resolved.request.durationTargetSec,
                outputDir: resolved.request.outputDir,
                sources: resolved.sources,
            }),
        );
        return 0;
    } catch (error: unknown) {
        echoError(`video-gen brief failed: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
