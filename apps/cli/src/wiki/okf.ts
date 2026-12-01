import { isAbsolute, join } from 'node:path';
import { exportOkfBundle, importOkfBundle } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/** Outcome of `kk wiki import-okf` or `kk wiki export-okf`. */
export interface WikiOkfOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Options for `kk wiki import-okf <bundle> [--apply] [--json]`. */
export interface WikiImportOkfOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    bundle: string;
    apply?: boolean;
    json?: boolean;
}

/** Options for `kk wiki export-okf --target <dir> [--json]`. */
export interface WikiExportOkfOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    target: string;
    json?: boolean;
}

/** `kk wiki import-okf <bundle> [--apply] [--json]`. */
export async function runImportOkf(options: WikiImportOkfOptions): Promise<WikiOkfOutcome> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const cwd = options.cwd ?? process.cwd();
        const bundleDir = isAbsolute(options.bundle) ? options.bundle : join(cwd, options.bundle);
        const report = await importOkfBundle({
            bundleDir,
            vaultRoot: config.root,
            contentDir: config.content,
            apply: options.apply === true,
            fileSystem: createNodeFileSystem(),
        });
        return {
            ok: true,
            code: 0,
            payload: {
                ok: true,
                applied: report.applied,
                ...(report.operationId !== undefined ? { operationId: report.operationId } : {}),
                preserved: report.preserved,
                translated: report.translated,
                unsupported: report.unsupported,
                warnings: report.warnings,
                stagedCount: report.stagedWrites.length,
            },
        };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** `kk wiki export-okf --target <dir> [--json]`. */
export async function runExportOkf(options: WikiExportOkfOptions): Promise<WikiOkfOutcome> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const cwd = options.cwd ?? process.cwd();
        const targetDir = isAbsolute(options.target) ? options.target : join(cwd, options.target);
        const result = await exportOkfBundle({
            contentDir: config.content,
            targetDir,
            fileSystem: createNodeFileSystem(),
        });
        return { ok: true, code: 0, payload: { ok: true, target: targetDir, ...result } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** Print one OKF import/export outcome. */
export function printOkfOutcome(outcome: WikiOkfOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as {
        error?: string;
        translated?: string[];
        exported?: string[];
        applied?: boolean;
    };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.okf: ${payload.error}`);
        return;
    }
    if (payload.exported !== undefined) {
        consoleOutput.write(`exported ${payload.exported.length} files`);
        return;
    }
    consoleOutput.write(
        `${payload.applied === true ? 'imported' : 'staged'} ${(payload.translated ?? []).length} files`,
    );
}
