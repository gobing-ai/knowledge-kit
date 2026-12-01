import { isAbsolute, join } from 'node:path';
import { applyWikiProposal, validateWikiProposal, type WikiProposal } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/** Outcome of `kk wiki proposal validate|apply`. */
export interface WikiProposalOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** `kk wiki proposal validate <file> [--json]`. */
export async function runProposalValidate(options: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    file: string;
    json?: boolean;
}): Promise<WikiProposalOutcome> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const fs = createNodeFileSystem();
        const cwd = options.cwd ?? process.cwd();
        const fullFile = isAbsolute(options.file) ? options.file : join(cwd, options.file);
        const proposal = JSON.parse(await fs.readFile(fullFile)) as WikiProposal;
        const result = await validateWikiProposal({
            vaultRoot: config.root,
            contentDir: config.content,
            proposal,
            fileSystem: fs,
        });
        if (!result.valid) {
            return { ok: false, code: 1, payload: { ok: false, ...result, error: result.errors.join('; ') } };
        }
        return { ok: true, code: 0, payload: { ok: true, ...result } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** `kk wiki proposal apply <id> [--reject] [--json]`. */
export async function runProposalApply(options: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    proposalId: string;
    reject?: boolean;
    json?: boolean;
}): Promise<WikiProposalOutcome> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const result = await applyWikiProposal({
            vaultRoot: config.root,
            contentDir: config.content,
            proposalId: options.proposalId,
            reject: options.reject === true,
            fileSystem: createNodeFileSystem(),
        });
        if (result.status === 'conflicted') {
            return {
                ok: false,
                code: 1,
                payload: { ok: false, ...result, error: `proposal conflicted on ${result.conflicts.join(', ')}` },
            };
        }
        return { ok: true, code: 0, payload: { ok: true, ...result } };
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** Render one proposal validate/apply outcome. */
export function printProposalOutcome(outcome: WikiProposalOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as { error?: string; proposalId?: string; status?: string; valid?: boolean };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.proposal: ${payload.error}`);
        return;
    }
    if (payload.status !== undefined) {
        consoleOutput.write(`proposal ${payload.proposalId}: ${payload.status}`);
        return;
    }
    consoleOutput.write(`proposal ${payload.proposalId}: valid=${payload.valid}`);
}
