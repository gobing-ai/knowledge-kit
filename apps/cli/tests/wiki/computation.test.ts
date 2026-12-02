import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { COMPUTATION_RUNTIME, captureWikiInput, sha256Hex } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    printComputationOutcome,
    runComputationAdmit,
    runComputationAttest,
    runComputationExec,
    runComputationPlan,
    runComputationRevoke,
    runComputationStatus,
} from '../../src/wiki/computation';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const BUILT_CLI = join(REPO_ROOT, 'apps/cli/dist/index.js');
const tempDirs: string[] = [];

afterEach(() => {
    while (tempDirs.length > 0) {
        const d = tempDirs.pop();
        if (d) rmSync(d, { recursive: true, force: true });
    }
});

describe('cli wiki computation adapter (0486 + 0487)', () => {
    test('refuses source TS entry for execution and attestation', async () => {
        const execOutcome = await runComputationExec({
            page: 'comp.md',
            params: 'params.json',
            expectedPlan: '0'.repeat(64),
            cliEntryPath: '/repo/apps/cli/src/index.ts',
        });
        expect(execOutcome.ok).toBe(false);
        expect(execOutcome.code).toBe(1);
        expect((execOutcome.payload as { code: string }).code).toBe('computation.entry.source_refused');

        const attestOutcome = await runComputationAttest({
            runId: 'run_abc123',
            cliEntryPath: '/repo/apps/cli/src/index.ts',
        });
        expect(attestOutcome.ok).toBe(false);
        expect(attestOutcome.code).toBe(1);
        expect((attestOutcome.payload as { code: string }).code).toBe('computation.entry.source_refused');
    });

    test('drives plan, admit, run, attest, status, revoke, error paths, and printComputationOutcome', async () => {
        const fs = createNodeFileSystem();
        const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-cli-comp-')));
        tempDirs.push(root);
        const contentDir = join(root, 'content');
        const rawDir = join(root, 'raw');
        mkdirSync(join(contentDir, 'm'), { recursive: true });
        mkdirSync(rawDir, { recursive: true });

        const cap = await captureWikiInput({
            vaultRoot: root,
            type: 'text',
            source: JSON.stringify({ rows: [{ k: 'a', v: '1.50' }] }),
            fileSystem: fs,
        });
        const page = 'm/p.md';
        const md = [
            '---',
            'title: P',
            'type: Attested Computation',
            `runtime: ${COMPUTATION_RUNTIME}`,
            'status: stable',
            'executor:',
            '  resource: kk:wiki/executor/builtin-v1',
            'attester:',
            '  resource: kk:wiki/attester/replay-v1',
            'sources:',
            '  - id: s',
            `    uri: kk://wiki/inputs/${cap.inputId}`,
            'parameters:',
            '  - name: k',
            '    type: string',
            '---',
            '',
            '# Computation',
            '',
            '```json',
            JSON.stringify({ operation: 'sum', source: 's', field: 'v', scale: 2, unit: 'USD' }),
            '```',
            '',
        ].join('\n');
        writeFileSync(join(contentDir, page), md, 'utf8');
        const paramsPath = join(root, 'params.json');
        writeFileSync(paramsPath, '{"k":"a"}', 'utf8');

        const env = { KK_WIKI_ROOT: root, KK_WIKI_RAW: rawDir, KK_WIKI_CONTENT: contentDir };

        // Missing params file error
        const missingParams = await runComputationPlan({ page, params: 'missing.json', cwd: root, env });
        expect(missingParams.ok).toBe(false);
        expect(missingParams.code).toBe(2);

        // Oversized params file error
        const bigParams = join(root, 'big.json');
        writeFileSync(bigParams, 'x'.repeat(5000), 'utf8');
        const tooBig = await runComputationPlan({ page, params: bigParams, cwd: root, env });
        expect(tooBig.ok).toBe(false);
        expect(tooBig.code).toBe(2);

        const admit = await runComputationAdmit({
            page,
            expectedDefinition: sha256Hex(md),
            cwd: root,
            env,
        });
        expect(admit.ok).toBe(true);

        const plan = await runComputationPlan({
            page,
            params: paramsPath,
            cwd: root,
            env,
            cliEntryPath: BUILT_CLI,
        });
        expect(plan.ok).toBe(true);
        const planSha = (plan.payload as { plan: { planSha: string } }).plan.planSha;

        const exec = await runComputationExec({
            page,
            params: paramsPath,
            expectedPlan: planSha,
            cwd: root,
            env,
            cliEntryPath: BUILT_CLI,
        });
        expect(exec.ok).toBe(true);
        const runId = (exec.payload as { receipt: { runId: string } }).receipt.runId;

        const attest = await runComputationAttest({
            runId,
            cwd: root,
            env,
            cliEntryPath: BUILT_CLI,
        });
        expect(attest.ok).toBe(true);
        expect(attest.code).toBe(0);

        const status = await runComputationStatus({
            runId,
            cwd: root,
            env,
            cliEntryPath: BUILT_CLI,
        });
        expect(status.ok).toBe(true);

        const revoke = await runComputationRevoke({ page, cwd: root, env });
        expect(revoke.ok).toBe(true);

        // Config error path (missing vault config)
        const noVault = await runComputationStatus({
            runId,
            cwd: tmpdir(),
            env: {},
        });
        expect(noVault.ok).toBe(false);

        // Print helper branches
        printComputationOutcome(status, true);
        printComputationOutcome(status, false);
        printComputationOutcome(missingParams, false);
    });
});
