/**
 * LinkedIn feed image-step measurement (task 0572 R5/R6).
 *
 * Drives the production feed-post flow through the image step on a signed-in profile with the fixed
 * measurement text and returns at the image step's own outcome — Post is never clicked. Probes are
 * recorded before, during and at the end of the upload.
 *
 * Usage:
 *   bun plugins/publishings/linkedin-pub/scripts/measure-media.ts --profile <dir> --image <file> --out <file>
 *
 * Exit codes: 0 when an `end` sample was recorded, 1 when the image step ended without one, 2 on
 * invalid arguments (checked before any browser opens). The transport's launcher owns the profile
 * lease — this script adds none and is never called by a schedule, workflow or test on a real profile.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { LinkedinBrowserTransport, type LinkedinMediaSample } from '../src/index';

const MEASURE_TEXT = 'kk image step measurement';
const USAGE =
    'usage: bun plugins/publishings/linkedin-pub/scripts/measure-media.ts --profile <dir> --image <file> --out <file>';

/** Parses the three required measurement arguments; any misuse is a usage error. */
export function parseMeasureArgs(argv: string[]): { profile: string; image: string; out: string } | { error: string } {
    try {
        const { values } = parseArgs({
            args: argv,
            options: {
                profile: { type: 'string' },
                image: { type: 'string' },
                out: { type: 'string' },
            },
            strict: true,
        });
        if (!values.profile || !values.image || !values.out) {
            return { error: 'missing required --profile, --image or --out argument' };
        }
        return { profile: values.profile, image: values.image, out: values.out };
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
}

/** Runs one measurement pass and writes the sanitized result JSON with mode 0600. */
export async function runMeasureMedia(argv: string[]): Promise<number> {
    const parsed = parseMeasureArgs(argv);
    if ('error' in parsed) {
        console.error(`${parsed.error}\n${USAGE}`);
        return 2;
    }
    const samples: LinkedinMediaSample[] = [];
    const transport = new LinkedinBrowserTransport('post', 'script', {
        measureMedia: (sample) => {
            samples.push(sample);
        },
    });
    const result = await transport.publish({
        content: { body: MEASURE_TEXT, format: 'markdown', metadata: { publishStatus: 'public' } },
        options: { profileDir: parsed.profile, images: [parsed.image] },
    });
    const metadata = (result.metadata ?? {}) as Record<string, unknown>;
    const payload = {
        schemaVersion: 1,
        stage: typeof metadata.stage === 'string' ? metadata.stage : null,
        error: result.error ?? null,
        samples,
    };
    mkdirSync(dirname(parsed.out), { recursive: true });
    writeFileSync(parsed.out, JSON.stringify(payload, null, 2), { mode: 0o600 });
    chmodSync(parsed.out, 0o600);
    return samples.some((sample) => sample.phase === 'end') ? 0 : 1;
}

if (import.meta.main) {
    process.exitCode = await runMeasureMedia(Bun.argv.slice(2));
}
