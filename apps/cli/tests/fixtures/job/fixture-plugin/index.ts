/**
 * Fixture generator for the 0464 heavy E2E (R8).
 *
 * It is a real plugin (discovered through `KK_PLUGIN_PATH`, shadowing the shipped `video-gen`) whose
 * only job is to drive the PRODUCTION `runColabJob` seam once end to end: real admission claim, real
 * ledger reserve/settle, real per-session store rows. The remote Colab boundary is the fake binary
 * named by `KK_COLAB_BIN`; nothing above it is mocked.
 *
 * Request (`--in`, Doc[]): `Doc[0].metadata` carries
 *   `{ gpu?, timeoutMs?, jobType?, maxMonthlyCcu? }`.
 * Output (`--out`): a `ContentSchema` object whose metadata binds the downloaded clip.
 */
import { dirname, join } from 'node:path';
import { type ColabJob, runColabJob } from '../../../../../../plugins/generations/video-gen/src/colab-runner';
import { createKkBudgetLock, LEDGER_FILE_NAME } from '../../../../../../plugins/generations/video-gen/src/ccu-ledger';
import { nodeFileSystem } from '../../../../../../plugins/generations/video-gen/src/fs';
import { runtimeRunProcess } from '../../../../../../plugins/generations/video-gen/src/process';

interface FixtureRequest {
    gpu?: 'T4' | 'L4' | 'A100';
    timeoutMs?: number;
    jobType?: ColabJob['jobType'];
    maxMonthlyCcu?: number;
}

interface RawDoc {
    metadata?: Record<string, unknown>;
}

function parseArgv(argv: string[]): { inPath: string; outPath: string } {
    let inPath = '';
    let outPath = '';
    for (let index = 0; index < argv.length; index += 1) {
        const token = argv[index];
        if (token === '--in') inPath = argv[index + 1] ?? '';
        if (token === '--out') outPath = argv[index + 1] ?? '';
    }
    if (inPath === '' || outPath === '') throw new Error('fixture video-gen: --in and --out are required');
    return { inPath, outPath };
}

/** The request rides in `Doc[0].metadata`, exactly as the real generator's envelope does. */
function readRequest(raw: unknown): FixtureRequest {
    const first = Array.isArray(raw) ? (raw[0] as RawDoc | undefined) : (raw as RawDoc | undefined);
    const metadata = first?.metadata ?? {};
    return metadata as FixtureRequest;
}

const { inPath, outPath } = parseArgv(process.argv.slice(2));
const request = readRequest(JSON.parse(await nodeFileSystem.readFile(inPath)));

const worksRoot = process.env.KK_WORKS_DIR ?? dirname(outPath);
const ledgerPath = join(worksRoot, LEDGER_FILE_NAME);
const outputDir = join(dirname(outPath), 'artifacts');
const anchor = join(dirname(outPath), 'input.txt');
await nodeFileSystem.ensureDir(outputDir);
await nodeFileSystem.writeFile(anchor, 'fixture input\n');

const job: ColabJob = {
    jobType: request.jobType ?? 'wan21-i2v',
    gpu: request.gpu ?? 'T4',
    // The fake Colab CLI ignores the uploaded worker script; the runner still requires one.
    script: anchor,
    inputPaths: [anchor],
    outputNames: ['clip-0.mp4'],
    remoteDir: '/content/kk-out',
    runDate: '20260101',
    timeoutMs: request.timeoutMs ?? 30_000,
};

const result = await runColabJob(job, {
    runProcess: runtimeRunProcess,
    fs: nodeFileSystem,
    ledgerPath,
    outputDir,
    worksRoot,
    budgetLock: createKkBudgetLock({
        runProcess: runtimeRunProcess,
        dbPath: join(worksRoot, 'kk.db'),
        ...(process.env.KK_BIN === undefined ? {} : { kkBin: process.env.KK_BIN }),
    }),
    jobId: process.env.KK_EXTERNAL_JOB_ID ?? null,
    ...(request.maxMonthlyCcu === undefined ? {} : { maxMonthlyCcu: request.maxMonthlyCcu }),
});

if (!result.ok) {
    process.stderr.write(`fixture video-gen: ${result.error ?? 'render failed'}\n`);
    process.exit(1);
}

const content = {
    title: 'fixture render',
    body: 'fixture body',
    format: 'video',
    metadata: {
        generator: 'kk:video-gen',
        videoPath: result.outputs[0],
        durationSec: result.durationSec,
        renderProvider: job.jobType,
        renderProvenance: result.provenance ?? {},
    },
};
await nodeFileSystem.ensureDir(dirname(outPath));
await nodeFileSystem.writeFile(outPath, `${JSON.stringify(content, null, 4)}\n`);
process.exit(0);
