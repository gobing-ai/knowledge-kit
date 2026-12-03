import { MigrateOkfConflictError, type MigrateOkfReport, migrateVaultToOkf } from '@gobing-ai/kk-wiki';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/**
 * `kk wiki migrate-okf` (task 0491, ADR-067): the explicit, dry-run-first legacy migration.
 *
 * The verb only owns surface concerns — vault config resolution, exit codes and rendering. Planning
 * and the guarded write both live in `packages/kk-wiki/src/migrate-okf.ts`.
 */

/** Outcome of `kk wiki migrate-okf`. */
export interface WikiMigrateOkfOutcome {
    ok: boolean;
    code: 0 | 1;
    payload: MigrateOkfReport | { error: string; operationId?: string; conflicts?: string[] };
}

/** Options for `kk wiki migrate-okf [--apply] [--include-user-edited] [--vault <dir>] [--json]`. */
export interface WikiMigrateOkfOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    vault?: string;
    apply?: boolean;
    includeUserEdited?: boolean;
    json?: boolean;
    fileSystem?: FileSystem;
}

/** `kk wiki migrate-okf`: plan by default, write every planned change through one recovery operation with `--apply`. */
export async function runMigrateOkf(options: WikiMigrateOkfOptions): Promise<WikiMigrateOkfOutcome> {
    try {
        const config = await resolveVaultConfig({
            cwd: options.cwd,
            env: options.env,
            ...(options.vault !== undefined ? { overrides: { root: options.vault } } : {}),
        });
        const report = await migrateVaultToOkf({
            vaultRoot: config.root,
            contentDir: config.content,
            rawDir: config.raw,
            apply: options.apply === true,
            includeUserEdited: options.includeUserEdited === true,
            fileSystem: options.fileSystem,
        });
        return { ok: true, code: 0, payload: report };
    } catch (error) {
        if (error instanceof MigrateOkfConflictError) {
            return {
                ok: false,
                code: 1,
                payload: { error: error.message, operationId: error.operationId, conflicts: error.conflicts },
            };
        }
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** Print one migration outcome; the recover hint rides in the conflict message. */
export function printMigrateOkfOutcome(outcome: WikiMigrateOkfOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload;
    if ('error' in payload) {
        consoleOutput.error(`kk.wiki.migrate-okf: ${payload.error}`);
        return;
    }
    consoleOutput.write(
        `${payload.applied ? 'migrated' : 'planned'} ${payload.planned.length} pages` +
            ` (refused ${payload.refused.length}, warnings ${payload.warnings.length})`,
    );
}
