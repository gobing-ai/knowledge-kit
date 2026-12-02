import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureWikiInput, readComputationDefinition } from '@gobing-ai/kk-wiki';
import {
    printComputationOutcome,
    runComputationAdmit,
    runComputationExec,
    runComputationPlan,
    runComputationRevoke,
} from '../src/wiki/computation';

const tempDirs: string[] = [];

function setupWorkspace(): { cwd: string; vault: string; contentDir: string } {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'kk-cli-comp-dogfood-')));
    tempDirs.push(cwd);
    const vault = join(cwd, 'vault');
    const contentDir = join(vault, 'content');
    mkdirSync(contentDir, { recursive: true });
    writeFileSync(join(cwd, 'kk.config.json'), JSON.stringify({ wiki: { root: vault } }));
    return { cwd, vault, contentDir };
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const d = tempDirs.pop();
        if (d) rmSync(d, { recursive: true, force: true });
    }
});

describe('wiki computation execution built-CLI dogfood (task 0486)', () => {
    test('refuses source TS entry and executes exact sum 0.10+0.20=0.30 through built dist/index.js', async () => {
        const { cwd, vault, contentDir } = setupWorkspace();
        const cap = await captureWikiInput({
            vaultRoot: vault,
            type: 'text',
            source: JSON.stringify({
                rows: [
                    { region: 'us', amount: '0.10' },
                    { region: 'us', amount: '0.20' },
                    { region: 'eu', amount: '5.00' },
                ],
            }),
        });

        const pageMd = [
            '---',
            'title: US Revenue Sum',
            'type: Attested Computation',
            'runtime: kk-builtin-v1',
            'status: stable',
            'executor:',
            '  resource: kk:wiki/executor/builtin-v1',
            'attester:',
            '  resource: kk:wiki/attester/replay-v1',
            'sources:',
            '  - id: sales',
            `    uri: kk://wiki/inputs/${cap.inputId}`,
            'parameters:',
            '  - name: region',
            '    type: string',
            '---',
            '',
            '# Computation',
            '',
            '```json',
            JSON.stringify(
                {
                    operation: 'sum',
                    source: 'sales',
                    field: 'amount',
                    scale: 2,
                    unit: 'USD',
                    where: { field: 'region', parameter: 'region' },
                },
                null,
                2,
            ),
            '```',
            '',
        ].join('\n');
        writeFileSync(join(contentDir, 'us-sum.md'), pageMd, 'utf8');
        const paramsPath = join(cwd, 'params.json');
        writeFileSync(paramsPath, JSON.stringify({ region: 'us' }), 'utf8');

        // Source-mode refusal check
        const srcRefuse = await runComputationExec({
            cwd,
            page: 'us-sum.md',
            params: paramsPath,
            expectedPlan: '0'.repeat(64),
            cliEntryPath: join(import.meta.dir, '..', 'src', 'index.ts'),
        });
        expect(srcRefuse.ok).toBe(false);
        expect(srcRefuse.code).toBe(1);

        const cliBin = join(import.meta.dir, '..', 'dist', 'index.js');
        const def = readComputationDefinition(pageMd, 'us-sum.md');

        const planProc = Bun.spawnSync(
            ['bun', cliBin, 'wiki', 'computation', 'plan', 'us-sum.md', '--params', paramsPath, '--json'],
            { cwd, stdout: 'pipe', stderr: 'pipe' },
        );
        if (planProc.exitCode !== 0) {
            throw new Error(
                `plan failed (${planProc.exitCode}): ${new TextDecoder().decode(planProc.stdout)} ${new TextDecoder().decode(planProc.stderr)}`,
            );
        }
        const planJson = JSON.parse(new TextDecoder().decode(planProc.stdout)) as {
            plan: { planSha: string; vaultId: string | null };
        };
        expect(planJson.plan.vaultId).toBeNull();

        const admitProc = Bun.spawnSync(
            [
                'bun',
                cliBin,
                'wiki',
                'computation',
                'admit',
                'us-sum.md',
                '--expected-definition',
                def.definitionSha,
                '--json',
            ],
            { cwd, stdout: 'pipe', stderr: 'pipe' },
        );
        expect(admitProc.exitCode).toBe(0);

        const runProc = Bun.spawnSync(
            [
                'bun',
                cliBin,
                'wiki',
                'computation',
                'run',
                'us-sum.md',
                '--params',
                paramsPath,
                '--expected-plan',
                planJson.plan.planSha,
                '--json',
            ],
            { cwd, stdout: 'pipe', stderr: 'pipe' },
        );
        expect(runProc.exitCode).toBe(0);
        const runJson = JSON.parse(new TextDecoder().decode(runProc.stdout)) as {
            receipt: { state: string; result: { value: string; scale: number; unit: string }; runId: string };
            receiptSha: string;
        };
        expect(runJson.receipt.state).toBe('executed-unattested');
        expect(runJson.receipt.result).toEqual({ value: '0.30', scale: 2, unit: 'USD' });
        expect(readFileSync(join(contentDir, 'us-sum.md'), 'utf8')).toBe(pageMd);

        const evidenceDir =
            process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                ? join(import.meta.dir, '..', '..', '..', 'docs', 'evidence', 'I5', '0486')
                : join(cwd, 'evidence');
        mkdirSync(evidenceDir, { recursive: true });
        writeFileSync(
            join(evidenceDir, 'computation-execution.json'),
            `${JSON.stringify({ planSha: planJson.plan.planSha, receiptSha: runJson.receiptSha, receipt: runJson.receipt }, null, 4)}\n`,
        );
        // In-process CLI handler coverage: plan -> admit -> run -> revoke
        const planInProc = await runComputationPlan({
            cwd,
            page: 'us-sum.md',
            params: paramsPath,
            cliEntryPath: cliBin,
        });
        expect(planInProc.ok).toBe(true);
        const admitInProc = await runComputationAdmit({
            cwd,
            page: 'us-sum.md',
            expectedDefinition: def.definitionSha,
        });
        expect(admitInProc.ok).toBe(true);
        const execInProc = await runComputationExec({
            cwd,
            page: 'us-sum.md',
            params: paramsPath,
            expectedPlan: planJson.plan.planSha,
            cliEntryPath: cliBin,
        });
        expect(execInProc.ok).toBe(true);
        const revInProc = await runComputationRevoke({ cwd, page: 'us-sum.md' });
        expect(revInProc.ok).toBe(true);
        const missingParams = await runComputationPlan({
            cwd,
            page: 'us-sum.md',
            params: join(cwd, 'missing-params.json'),
            cliEntryPath: cliBin,
        });
        expect(missingParams.ok).toBe(false);
        expect(missingParams.code).toBe(2);
        printComputationOutcome(execInProc, true);
        printComputationOutcome(planInProc, false);
        printComputationOutcome(srcRefuse, false);
    });
});
