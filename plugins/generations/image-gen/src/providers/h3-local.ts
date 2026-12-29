import { Database } from 'bun:sqlite';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { access, constants, mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import {
    LocalGenerationLeaseError,
    type LocalGenerationLeaseGrant,
    withLocalGenerationLease,
} from '@gobing-ai/kk-core';
import { readBytes } from '../bytes';
import type { ImageProvider, ImageRequest, ImageResult, ProviderFactory, ProviderOptions } from './types';

/**
 * no-direct-fs-io / no-direct-process-spawn exemption is recorded as per-file
 * exclusions in .spur/rules/strict/runtime-boundaries.yaml: this provider's transport
 * IS spawning the local `h3gen.sh` wrapper and staging one temp output file for it
 * (same vendor-CLI-boundary class as codex-cli).
 */

/**
 * h3-local adapter (task 0379, feature K2) — Robin's local Apple Silicon MLX image runtime,
 * reached through its `h3gen.sh` wrapper. Never auto-selected: a 6-minute-per-image local
 * render must be an explicit operator choice, and the wrapper's readiness (venv, 49 GB of
 * weights, a mounted external volume) cannot be expressed as env presence.
 *
 * Why a subprocess and not an import: the runtime is a Python venv (`../gitops/apps/h3-image-mlx`),
 * so shelling out to its documented wrapper is the whole integration. `h3gen.sh` forwards every
 * unknown flag to `h3-image-mlx generate`, resolves a relative `--output` against the caller's
 * cwd, and echoes the written path.
 */

const DEFAULT_MODEL = 'h3';

/** H3 accepts multiples of 32 within 256–4096 (h3-image-mlx README). */
const H3_DIM_MIN = 256;
const H3_DIM_MAX = 4096;
const H3_DIM_STEP = 32;

/**
 * Default timeout is the measured worst case, not a guess: a cold 1024² text-to-image render is
 * ~6–7 min and a two-reference edit measured 27 min 46 s (h3gen.sh README table). Anything
 * tighter would kill paid-for work; `H3_LOCAL_TIMEOUT_MS` overrides per machine.
 */
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

/** The canvas an aspect-only request lands on: 1024 on the short side, snapped and clamped. */
function snapDim(value: number): number {
    const snapped = Math.round(value / H3_DIM_STEP) * H3_DIM_STEP;
    return Math.min(H3_DIM_MAX, Math.max(H3_DIM_MIN, snapped));
}

/** True when both dimensions are canvases H3 can actually render. */
export function h3ExactSize(width: number, height: number): boolean {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
    const legal = (value: number): boolean =>
        Number.isInteger(value) && value % H3_DIM_STEP === 0 && value >= H3_DIM_MIN && value <= H3_DIM_MAX;
    return legal(width) && legal(height);
}

/**
 * Translate an aspect-only request ("3:4", "21:9") into a legal H3 canvas. Returns null when the
 * ratio is missing or unparseable, so the caller can fall back to a square instead of guessing.
 */
export function h3Canvas(aspectRatio: string | undefined): { width: number; height: number } | null {
    const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspectRatio?.trim() ?? '');
    if (match === null) return null;
    const ratioWidth = Number(match[1]);
    const ratioHeight = Number(match[2]);
    if (!(ratioWidth > 0) || !(ratioHeight > 0)) return null;
    const height = snapDim(1024);
    return { width: snapDim((1024 * ratioWidth) / ratioHeight), height };
}

interface SpawnResult {
    stdout: string;
    stderr: string;
    code: number;
    timedOut: boolean;
}

async function executable(path: string, label: string): Promise<void> {
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw new Error(`h3-local ${label} missing. Check H3_IMAGE_MLX_BIN and H3_VENV.`);
    await access(path, constants.X_OK).catch(() => {
        throw new Error(`h3-local ${label} needs execute permission.`);
    });
}

async function checkStorage(dir: string): Promise<void> {
    const probe = resolve(dir, `.kk-h3-${randomBytes(8).toString('hex')}`);
    try {
        await writeFile(probe, 'probe', { flag: 'wx' });
        await rm(probe);
    } catch {
        throw new Error('h3-local needs writable staging and output directories. Check permissions and free space.');
    }
    const volume = await statfs(dir);
    if (volume.bavail * volume.bsize < 64 * 1024 * 1024)
        throw new Error('h3-local needs at least 64 MiB free on staging and output volumes.');
}

// Mirror h3gen.sh's two path overrides without sourcing shell code or exporting
// any other setting from the operator's adjacent file.
async function checkH3(wrapper: string, readEnv: (key: string) => string): Promise<void> {
    await executable(wrapper, 'wrapper');
    const root = dirname(resolve(wrapper));
    const config = await readFile(resolve(root, '.env'), 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw new Error('h3-local cannot read wrapper settings. Check .env permissions.');
    });
    const location = (key: string, fallback: string) =>
        readEnv(key) ||
        config
            .split('\n')
            .find((line) => line.startsWith(`${key}=`))
            ?.slice(key.length + 1) ||
        resolve(root, fallback);
    await executable(resolve(location('H3_VENV', '.venv'), 'bin/h3-image-mlx'), 'runtime');
    const models = location('H3_MODELS_DIR', 'models');
    const readable = async (path: string) => {
        await access(path, constants.R_OK);
        const info = await stat(path);
        if (!info.isFile() || !info.size) throw new Error('empty model');
    };
    await readable(resolve(models, 'tokenizer.json')).catch(() => {
        throw new Error('h3-local model mount unavailable. Mount H3_MODELS_DIR with readable tokenizer.json.');
    });
    for (const component of ['diffusion_models', 'text_encoders', 'vae']) {
        const path = resolve(models, component);
        try {
            const weights = (await readdir(path)).filter((file) => file.endsWith('.safetensors'));
            if (!weights.length) throw new Error('empty model directory');
            for (const file of weights) await readable(resolve(path, file));
        } catch {
            throw new Error(`h3-local needs readable ${component} weights. Check the model mount.`);
        }
    }
}

// The OS releases the SQLite writer when the caller crashes. The detached
// process group may outlive it briefly. Never signal a reused PGID or admit
// a replacement until the kernel confirms the previous group is gone.
function groupActive(marker: string): boolean {
    try {
        const group = Number(readFileSync(marker, 'utf8'));
        if (!Number.isSafeInteger(group) || group <= 1) return false;
        process.kill(-group, 0);
        return true;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ESRCH') return false;
        // macOS may deny the probe while a group is exiting. Only ESRCH confirms it is gone.
        if (code === 'EPERM') return true;
        throw error;
    }
}

// The spawned child is our own group leader; prove the group exited before releasing the host lease.
async function waitForGroupExit(pgid: number, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        try {
            process.kill(-pgid, 0);
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'ESRCH' || code === 'ENOENT') return true;
            if (code !== 'EPERM') throw error;
        }
        if (Date.now() >= deadline) return false;
        await Bun.sleep(25);
    }
}

async function withGpu<T>(dir: string, queueMs: number, render: (marker: string) => Promise<T>): Promise<T> {
    const db = new Database(resolve(dir, 'gpu.sqlite'), { create: true });
    const marker = resolve(dir, 'active.pgid');
    try {
        db.exec('PRAGMA busy_timeout = 0');
        const deadline = performance.now() + queueMs;
        for (;;) {
            try {
                db.exec('BEGIN IMMEDIATE');
                if (!groupActive(marker)) break;
                db.exec('ROLLBACK');
            } catch (error) {
                if (!(error instanceof Error && 'code' in error && error.code === 'SQLITE_BUSY')) throw error;
            }
            const left = deadline - performance.now();
            if (left <= 0)
                throw new Error(
                    `h3-local GPU queue timed out after ${queueMs}ms. Retry when the active render finishes.`,
                );
            await Bun.sleep(Math.min(100, left));
        }
        const result = await render(marker);
        if (!groupActive(marker)) await rm(marker, { force: true });
        return result;
    } finally {
        db.close();
    }
}

// Start only after the caller has recorded our group under its SQLite lease.
// The control pipe closes even on SIGKILL. Bash's $$ in the watcher subshell
// is the group leader's PID. All wrapper arguments stay positional.
const H3_GUARD = `
read -r start || exit 1
exec 3<&0
( read -r stop <&3 || kill -KILL -- "-$$" ) &
watcher=$!
"$@" </dev/null 3<&-
status=$?
kill "$watcher" 2>/dev/null
wait "$watcher" 2>/dev/null
exit "$status"
`;

function spawnWrapper(
    command: string,
    args: string[],
    timeoutMs: number,
    marker: string,
    grant: LocalGenerationLeaseGrant,
): Promise<SpawnResult> {
    return new Promise((resolveSpawn, rejectSpawn) => {
        // Detached: a timeout must kill the wrapper AND the python runtime it spawned, or a
        // timed-out render keeps burning the GPU after the caller has moved on.
        const child = spawn('/bin/bash', ['-c', H3_GUARD, 'h3-guard', command, ...args], {
            stdio: 'pipe',
            detached: true,
        });
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let cancelled = false;
        let settled = false;
        const killGroup = () => {
            try {
                if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
            } catch {
                // The group is already gone (ESRCH) — nothing left to kill.
            }
        };
        const cancel = () => {
            cancelled = true;
            killGroup();
        };
        process.once('SIGTERM', cancel);
        process.once('SIGINT', cancel);
        const timer = setTimeout(() => {
            timedOut = true;
            killGroup();
        }, timeoutMs);
        const cleanup = () => {
            clearTimeout(timer);
            process.off('SIGTERM', cancel);
            process.off('SIGINT', cancel);
        };
        const settle = async (outcome: { result?: SpawnResult; error?: Error }) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (child.pid !== undefined) await waitForGroupExit(child.pid, 5000);
            if (outcome.error !== undefined) rejectSpawn(outcome.error);
            else if (outcome.result !== undefined) resolveSpawn(outcome.result);
        };
        child.stdout?.on('data', (chunk: Buffer) => {
            stdout += chunk.toString('utf8');
        });
        child.stderr?.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
        });
        child.on('error', (error) => {
            void settle({ error });
        });
        child.on('close', (code) => {
            if (cancelled) {
                void settle({ error: new Error('h3-local render cancelled') });
                return;
            }
            void settle({ result: { stdout, stderr, code: code ?? 1, timedOut } });
        });
        if (child.pid !== undefined) {
            try {
                writeFileSync(marker, String(child.pid));
            } catch (error) {
                child.stdin.end();
                void settle({ error: error instanceof Error ? error : new Error(String(error)) });
                return;
            }
        }
        const start = async () => {
            if (settled || child.pid === undefined) return;
            try {
                await grant.attachGroup(child.pid);
            } catch (error) {
                killGroup();
                child.stdin.end();
                void settle({ error: error instanceof Error ? error : new Error(String(error)) });
                return;
            }
            if (settled) return;
            try {
                child.stdin.write('start\n');
            } catch (error) {
                killGroup();
                child.stdin.end();
                void settle({ error: error instanceof Error ? error : new Error(String(error)) });
            }
        };
        void start();
    });
}

/** Keep thrown messages short but diagnostic: the tail is what a fallback reader needs. */
function stderrTail(text: string): string {
    const trimmed = text.trim();
    if (trimmed === '') return '';
    return `; ${trimmed.slice(-800)}`;
}

function positiveInt(value: string): number | null {
    if (value === '') return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : null;
}

export const createH3Local: ProviderFactory = (options?: ProviderOptions): ImageProvider => {
    const env = options?.env ?? process.env;
    const readEnv = (key: string): string => env[key] ?? '';
    const timeoutMs = options?.timeoutMs ?? positiveInt(readEnv('H3_LOCAL_TIMEOUT_MS')) ?? DEFAULT_TIMEOUT_MS;

    return {
        name: 'h3-local',
        defaultModel: () => DEFAULT_MODEL,
        // Env presence only: probing the venv, the weights or the external volume here would turn
        // a synchronous selection into a multi-second filesystem stall on every run.
        isAvailable: () => readEnv('H3_IMAGE_MLX_BIN') !== '',
        supportsReferenceImages: () => true,
        exactSize: (_model: string, width: number, height: number): boolean => h3ExactSize(width, height),
        validate(req: ImageRequest): void {
            if ((req.n ?? 1) > 1) {
                throw new Error('h3-local provider supports only n=1 (the wrapper renders one image per call).');
            }
        },
        async generate(req: ImageRequest): Promise<ImageResult> {
            const wrapper = readEnv('H3_IMAGE_MLX_BIN');
            if (wrapper === '') {
                throw new Error(
                    'h3-local provider requires H3_IMAGE_MLX_BIN pointing at an executable h3gen.sh (or set the provider explicitly with IMAGE_GEN_PROVIDER).',
                );
            }

            await checkH3(wrapper, readEnv);
            const canvas =
                req.width !== undefined && req.height !== undefined && h3ExactSize(req.width, req.height)
                    ? { width: req.width, height: req.height }
                    : (h3Canvas(req.aspectRatio) ?? { width: 1024, height: 1024 });

            const sessionDir = resolve(tmpdir(), 'kk-image-gen-h3-local');
            await mkdir(sessionDir, { recursive: true });
            await checkStorage(sessionDir);
            if (req.outputDir) await checkStorage(req.outputDir);
            const tmpOutput = resolve(sessionDir, `out-${randomBytes(8).toString('hex')}.png`);

            const args: string[] = [
                '--prompt',
                req.prompt,
                '--output',
                tmpOutput,
                '--width',
                String(canvas.width),
                '--height',
                String(canvas.height),
            ];
            for (const ref of req.referenceImages ?? []) {
                args.push('--reference', resolve(ref));
            }

            const queueMs = positiveInt(readEnv('H3_LOCAL_QUEUE_MS')) ?? 120_000;
            try {
                let spawnResult: SpawnResult;
                try {
                    spawnResult = await withLocalGenerationLease({ env, waitMs: queueMs, label: 'h3-local' }, (grant) =>
                        withGpu(sessionDir, queueMs, (marker) => spawnWrapper(wrapper, args, timeoutMs, marker, grant)),
                    );
                } catch (error) {
                    if (error instanceof LocalGenerationLeaseError && error.reason === 'contention') {
                        throw new LocalGenerationLeaseError(
                            error.reason,
                            `h3-local GPU queue timed out after ${queueMs}ms (${error.message})`,
                            { leasePath: error.leasePath, waitedMs: error.waitedMs, ownerPid: error.ownerPid },
                        );
                    }
                    throw error;
                }
                if (spawnResult.timedOut) {
                    throw new Error(
                        `h3-local wrapper timed out after ${timeoutMs}ms (${canvas.width}x${canvas.height})${stderrTail(spawnResult.stderr)}`,
                    );
                }
                if (spawnResult.code !== 0) {
                    throw new Error(
                        `h3-local wrapper exited with code ${spawnResult.code}${stderrTail(spawnResult.stderr)}`,
                    );
                }
                const bytes = await readBytes(tmpOutput).catch(() => null);
                if (bytes === null) {
                    throw new Error(
                        `h3-local wrapper wrote no output at ${tmpOutput}${stderrTail(spawnResult.stderr)}`,
                    );
                }
                return { bytes, extension: 'png', provider: 'h3-local', model: req.model };
            } finally {
                await rm(tmpOutput, { force: true }).catch(() => undefined);
            }
        },
    };
};
