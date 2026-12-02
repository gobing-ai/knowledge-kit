import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { COMPUTATION_RUNTIME, captureWikiInput, sha256Hex } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const BUILT_CLI = join(REPO_ROOT, 'apps/cli/dist/index.js');
const EVIDENCE_PATH = join(REPO_ROOT, 'docs/evidence/I5/0487/computation-attestation.json');

function runBuiltCli(args: string[], env: Record<string, string>) {
    const proc = Bun.spawnSync(['bun', BUILT_CLI, ...args], {
        cwd: REPO_ROOT,
        env: { ...process.env, ...env },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stdout: proc.stdout.toString('utf8').trim(),
        stderr: proc.stderr.toString('utf8').trim(),
    };
}

describe('built-CLI dogfood: kk wiki computation attest + status (0487)', () => {
    let vaultRoot: string;
    let contentDir: string;
    let rawDir: string;
    const fs = createNodeFileSystem();

    beforeEach(() => {
        vaultRoot = realpathSync(mkdtempSync(join(tmpdir(), 'kk-dogfood-0487-')));
        contentDir = join(vaultRoot, 'content');
        rawDir = join(vaultRoot, 'raw');
        mkdirSync(join(contentDir, 'metrics'), { recursive: true });
        mkdirSync(rawDir, { recursive: true });
    });

    afterEach(() => {
        rmSync(vaultRoot, { recursive: true, force: true });
    });

    test('executes, attests (PASS), detects tamper (FAIL), and records evidence', async () => {
        const cap = await captureWikiInput({
            vaultRoot,
            type: 'text',
            source: JSON.stringify({
                rows: [
                    { region: 'us', amount: '100.50' },
                    { region: 'eu', amount: '20.00' },
                    { region: 'us', amount: '49.50' },
                ],
            }),
            fileSystem: fs,
        });
        const pagePath = 'metrics/q4.md';
        const md = [
            '---',
            'title: Q4 US Revenue',
            'type: Attested Computation',
            `runtime: ${COMPUTATION_RUNTIME}`,
            'status: stable',
            'stale_after: 2099-01-01T00:00:00Z',
            'executor:',
            '  resource: kk:wiki/executor/builtin-v1',
            'attester:',
            '  resource: kk:wiki/attester/replay-v1',
            'sources:',
            '  - id: q4',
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
                    source: 'q4',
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
        await fs.writeFile(join(contentDir, pagePath), md);
        const paramsFile = join(vaultRoot, 'params.json');
        await fs.writeFile(paramsFile, '{"region":"us"}');

        const env = {
            KK_WIKI_ROOT: vaultRoot,
            KK_WIKI_RAW: rawDir,
            KK_WIKI_CONTENT: contentDir,
        };

        const admit = runBuiltCli(
            ['wiki', 'computation', 'admit', pagePath, '--expected-definition', sha256Hex(md), '--json'],
            env,
        );
        expect(admit.exitCode).toBe(0);

        const plan = runBuiltCli(['wiki', 'computation', 'plan', pagePath, '--params', paramsFile, '--json'], env);
        expect(plan.exitCode).toBe(0);
        const planJson = JSON.parse(plan.stdout) as { plan: { planSha: string } };

        const run = runBuiltCli(
            [
                'wiki',
                'computation',
                'run',
                pagePath,
                '--params',
                paramsFile,
                '--expected-plan',
                planJson.plan.planSha,
                '--json',
            ],
            env,
        );
        expect(run.exitCode).toBe(0);
        const runJson = JSON.parse(run.stdout) as { receipt: { runId: string; result: { value: string } } };
        const runId = runJson.receipt.runId;
        expect(runJson.receipt.result.value).toBe('150.00');

        const attestPass = runBuiltCli(['wiki', 'computation', 'attest', runId, '--json'], env);
        expect(attestPass.exitCode).toBe(0);
        const attestPassJson = JSON.parse(attestPass.stdout) as {
            ok: boolean;
            verdict: { pass: boolean; expectedResult: { value: string } };
        };
        expect(attestPassJson.ok).toBe(true);
        expect(attestPassJson.verdict.pass).toBe(true);
        expect(attestPassJson.verdict.expectedResult.value).toBe('150.00');

        const statusPass = runBuiltCli(['wiki', 'computation', 'status', runId, '--json'], env);
        expect(statusPass.exitCode).toBe(0);
        const statusPassJson = JSON.parse(statusPass.stdout) as {
            status: { historicalProof: string; eligible: boolean; freshness: string };
        };
        expect(statusPassJson.status.historicalProof).toBe('pass');
        expect(statusPassJson.status.eligible).toBe(true);
        expect(statusPassJson.status.freshness).toBe('fresh');

        // Tamper receipt and re-attest → FAIL with exit code 1
        const receiptPath = join(vaultRoot, '.kk', 'wiki', 'computations', 'runs', runId, 'receipt.json');
        const tampered = JSON.parse(await fs.readFile(receiptPath)) as Record<string, unknown>;
        tampered.result = { value: '999.99', scale: 2, unit: 'USD' };
        writeFileSync(receiptPath, JSON.stringify(tampered, null, 4), 'utf8');

        const attestFail = runBuiltCli(['wiki', 'computation', 'attest', runId, '--json'], env);
        expect(attestFail.exitCode).toBe(1);
        const attestFailJson = JSON.parse(attestFail.stdout) as {
            ok: boolean;
            verdict: { pass: boolean; reasons: string[] };
        };
        expect(attestFailJson.ok).toBe(false);
        expect(attestFailJson.verdict.pass).toBe(false);
        expect(attestFailJson.verdict.reasons).toContain('result.mismatch');

        const statusFail = runBuiltCli(['wiki', 'computation', 'status', runId, '--json'], env);
        expect(statusFail.exitCode).toBe(0);
        const statusFailJson = JSON.parse(statusFail.stdout) as {
            status: { historicalProof: string; eligible: boolean };
        };
        expect(statusFailJson.status.historicalProof).toBe('fail');
        expect(statusFailJson.status.eligible).toBe(false);

        const evidencePath =
            process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                ? EVIDENCE_PATH
                : join(vaultRoot, 'evidence', 'computation-attestation.json');
        mkdirSync(dirname(evidencePath), { recursive: true });
        writeFileSync(
            evidencePath,
            `${JSON.stringify(
                {
                    task: '0487',
                    feature: 'I5',
                    runtime: COMPUTATION_RUNTIME,
                    passVerdict: attestPassJson.verdict.pass,
                    passStatus: statusPassJson.status,
                    tamperExitCode: attestFail.exitCode,
                    tamperVerdict: attestFailJson.verdict.pass,
                    tamperReasons: attestFailJson.verdict.reasons,
                    tamperProofState: statusFailJson.status.historicalProof,
                },
                null,
                4,
            )}\n`,
            'utf8',
        );
    });
});
