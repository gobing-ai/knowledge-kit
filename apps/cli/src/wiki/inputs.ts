import { constants as fsConstants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { captureWikiFile, captureWikiInput, readWikiEvents, reduceWikiInputs } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/** Outcome of `kk wiki capture`, `kk wiki inputs`, or `kk wiki input <id>`. */
export interface WikiInputOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Options for `kk wiki capture <source|-> --type <url|text> [--json]`. */
export interface WikiCaptureOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    source: string;
    type: string;
    json?: boolean;
    readStdin?: () => Promise<string>;
}

/** Options for `kk wiki inputs` / `kk wiki input <id>`. */
export interface WikiHistoryOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    inputId?: string;
    json?: boolean;
}

async function readSourceText(options: WikiCaptureOptions): Promise<string> {
    if (options.source !== '-') return options.source;
    if (options.readStdin !== undefined) return options.readStdin();
    const chunks: Uint8Array[] = [];
    for await (const chunk of Bun.stdin.stream()) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
}

async function captureLocalFile(vaultRoot: string, filePath: string, cwd: string): Promise<unknown> {
    const absPath = resolve(cwd, filePath);
    const pre = await lstat(absPath);
    if (pre.isSymbolicLink() || !pre.isFile()) {
        throw new Error(`wiki.capture.invalid_file: '${filePath}' must be a regular non-symlink file`);
    }
    const handle = await open(absPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
        async function* readChunks(): AsyncIterable<Uint8Array> {
            const buf = Buffer.allocUnsafe(64 * 1024);
            while (true) {
                const { bytesRead } = await handle.read(buf, 0, buf.length, null);
                if (bytesRead === 0) break;
                yield buf.subarray(0, bytesRead);
            }
            const post = await handle.stat();
            if (post.size !== pre.size || Math.trunc(post.mtimeMs) !== Math.trunc(pre.mtimeMs)) {
                throw new Error(`wiki.capture.mutated: '${filePath}' changed during read`);
            }
        }
        return await captureWikiFile({
            vaultRoot,
            bytes: readChunks(),
            displayName: basename(absPath),
            declared: { byteLength: pre.size },
            fileSystem: createNodeFileSystem(),
        });
    } finally {
        await handle.close();
    }
}

/** `kk wiki capture <source|-> --type <url|text|file> [--json]`. */
export async function runCapture(options: WikiCaptureOptions): Promise<WikiInputOutcome> {
    if (options.type !== 'url' && options.type !== 'text' && options.type !== 'file') {
        return {
            ok: false,
            code: 2,
            payload: { error: `unsupported capture type '${options.type}'; use url, text, or file` },
        };
    }
    if (options.type === 'file' && options.source === '-') {
        return {
            ok: false,
            code: 2,
            payload: { error: 'binary stdin (-) is not supported for --type file; pass a local file path' },
        };
    }
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        if (options.type === 'file') {
            const result = await captureLocalFile(config.root, options.source, options.cwd ?? process.cwd());
            return { ok: true, code: 0, payload: { ok: true, ...(result as Record<string, unknown>) } };
        }
        const source = await readSourceText(options);
        const result = await captureWikiInput({
            vaultRoot: config.root,
            type: options.type,
            source,
            fileSystem: createNodeFileSystem(),
        });
        return { ok: true, code: 0, payload: { ok: true, ...result } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** `kk wiki inputs [--json]`. */
export async function runInputsList(options: WikiHistoryOptions = {}): Promise<WikiInputOutcome> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const { events, warnings } = await readWikiEvents(config.root, createNodeFileSystem());
        const records = [...reduceWikiInputs(events).values()];
        return { ok: true, code: 0, payload: { ok: true, inputs: records, warnings } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** `kk wiki input <id> [--json]`. */
export async function runInputShow(options: WikiHistoryOptions): Promise<WikiInputOutcome> {
    const id = (options.inputId ?? '').trim();
    if (id === '') return { ok: false, code: 2, payload: { error: 'input requires an <id>' } };
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const { events, warnings } = await readWikiEvents(config.root, createNodeFileSystem());
        const record = reduceWikiInputs(events).get(id);
        if (record === undefined) {
            return { ok: false, code: 1, payload: { error: `no wiki input '${id}'` } };
        }
        return { ok: true, code: 0, payload: { ok: true, input: record, warnings } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** Print one capture/history outcome. */
export function printInputOutcome(outcome: WikiInputOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as {
        error?: string;
        inputId?: string;
        status?: string;
        inputs?: { inputId: string; status: string }[];
        input?: { inputId: string; status: string };
    };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.input: ${payload.error}`);
        return;
    }
    if (payload.inputs !== undefined) {
        for (const item of payload.inputs) consoleOutput.write(`${item.inputId} ${item.status}`);
        return;
    }
    if (payload.input !== undefined) {
        consoleOutput.write(`${payload.input.inputId} ${payload.input.status}`);
        return;
    }
    consoleOutput.write(`captured ${payload.inputId} (${payload.status})`);
}
