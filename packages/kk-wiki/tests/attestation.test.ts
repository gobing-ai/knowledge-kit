import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { attestComputationRun, getComputationRunStatus, listPageComputationRuns } from '../src/attestation';
import { COMPUTATION_RUNTIME } from '../src/computation-contract';
import { admitComputation, planComputation, revokeComputation, runComputation } from '../src/computation-evidence';
import { applyGc, planGc } from '../src/gc';
import { buildVaultIndex } from '../src/graph';
import { captureWikiInput } from '../src/journal';
import { writeRawSnapshot } from '../src/raw';
import { sha256Hex } from '../src/recovery';

const IMPL_SHA = sha256Hex(`attest-test:${COMPUTATION_RUNTIME}`);

const DATASET_JSON = JSON.stringify({
    rows: [
        { region: 'us', amount: '10.25' },
        { region: 'eu', amount: '5.00' },
        { region: 'us', amount: '2.50' },
    ],
});

function buildComputationMarkdown(
    inputId: string,
    opts?: { op?: 'sum' | 'count'; status?: string; staleAfter?: string },
): string {
    const op = opts?.op ?? 'sum';
    const program =
        op === 'sum'
            ? {
                  operation: 'sum',
                  source: 'ledger',
                  field: 'amount',
                  scale: 2,
                  unit: 'USD',
                  where: { field: 'region', parameter: 'region' },
              }
            : {
                  operation: 'count',
                  source: 'ledger',
                  where: { field: 'region', parameter: 'region' },
              };
    return [
        '---',
        'title: Revenue Sum',
        'type: Attested Computation',
        `runtime: ${COMPUTATION_RUNTIME}`,
        `status: ${opts?.status ?? 'stable'}`,
        ...(opts?.staleAfter ? [`stale_after: ${opts.staleAfter}`] : []),
        'executor:',
        '  resource: kk:wiki/executor/builtin-v1',
        'attester:',
        '  resource: kk:wiki/attester/replay-v1',
        'sources:',
        '  - id: ledger',
        `    uri: kk://wiki/inputs/${inputId}`,
        'parameters:',
        '  - name: region',
        '    type: string',
        '---',
        '',
        '# Computation',
        '',
        '```json',
        JSON.stringify(program, null, 2),
        '```',
        '',
    ].join('\n');
}

describe('wiki computation attestation, status, listing, and GC retention', () => {
    let root: string;
    let contentDir: string;
    let rawDir: string;
    const fs = createNodeFileSystem();

    beforeEach(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-attest-')));
        contentDir = join(root, 'content');
        rawDir = join(root, 'raw');
        mkdirSync(join(contentDir, 'metrics'), { recursive: true });
        mkdirSync(rawDir, { recursive: true });
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    async function setupExecutedRun(opts?: {
        op?: 'sum' | 'count';
        params?: string;
        status?: string;
        staleAfter?: string;
    }) {
        const cap = await captureWikiInput({
            vaultRoot: root,
            type: 'text',
            source: DATASET_JSON,
            fileSystem: fs,
        });
        const pagePath = 'metrics/rev.md';
        const md = buildComputationMarkdown(cap.inputId, opts);
        await fs.writeFile(join(contentDir, pagePath), md);
        const defSha = sha256Hex(md);
        await admitComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            expectedDefinitionSha: defSha,
            fileSystem: fs,
        });
        const params = opts?.params ?? '{"region":"us"}';
        const plan = await planComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: params,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        const exec = await runComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: params,
            expectedPlanSha: plan.planSha,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        return { cap, pagePath, defSha, plan, exec };
    }

    test('attests sum and count runs independently and reports pass/eligible/fresh status', async () => {
        const { exec } = await setupExecutedRun({ op: 'sum', staleAfter: '2099-01-01T00:00:00Z' });
        const att = await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(att.verdict.pass).toBe(true);
        expect(att.verdict.reasons).toEqual([]);
        expect(att.verdict.expectedResult).toEqual({ value: '12.75', scale: 2, unit: 'USD' });

        const status = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(status.historicalProof).toBe('pass');
        expect(status.eligible).toBe(true);
        expect(status.freshness).toBe('fresh');
        expect(status.admission.active).toBe(true);
        expect(status.computedValue).toEqual({ value: '12.75', scale: 2, unit: 'USD' });

        const countSetup = await setupExecutedRun({ op: 'count' });
        const countAtt = await attestComputationRun({
            vaultRoot: root,
            runId: countSetup.exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(countAtt.verdict.pass).toBe(true);
        expect(countAtt.verdict.expectedResult).toEqual({ value: '2', scale: 0, unit: 'rows' });
    });

    test('detects tampered receipt result and masks earlier PASS with latest FAIL', async () => {
        const { exec } = await setupExecutedRun();
        const first = await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(first.verdict.pass).toBe(true);

        const receiptPath = join(root, '.kk', 'wiki', 'computations', 'runs', exec.receipt.runId, 'receipt.json');
        const tampered = JSON.parse(await fs.readFile(receiptPath)) as Record<string, unknown>;
        tampered.result = { value: '99.99', scale: 2, unit: 'USD' };
        writeFileSync(receiptPath, JSON.stringify(tampered, null, 4), 'utf8');

        const second = await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(second.verdict.pass).toBe(false);
        expect(second.verdict.reasons).toContain('registration.receipt_sha_mismatch');
        expect(second.verdict.reasons).toContain('result.mismatch');

        const status = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(status.historicalProof).toBe('fail');
        expect(status.eligible).toBe(false);
    });

    test('reports revoked admission, page drift, stale freshness, runtime mismatch, and paginated listing', async () => {
        const { pagePath, exec } = await setupExecutedRun({ staleAfter: '2020-01-01T00:00:00Z' });
        await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });

        // Stale freshness + different implementationSha
        const staleStatus = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: sha256Hex('other-impl'),
            fileSystem: fs,
        });
        expect(staleStatus.freshness).toBe('stale');
        expect(staleStatus.eligible).toBe(false);
        expect(staleStatus.reasons).toContain('freshness.stale');
        expect(staleStatus.reasons).toContain('implementation.mismatch');

        // Revocation
        await revokeComputation({ vaultRoot: root, pagePath, fileSystem: fs });
        const revokedStatus = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(revokedStatus.admission.active).toBe(false);
        expect(revokedStatus.eligible).toBe(false);

        // Page drift
        const edited = `${await fs.readFile(join(contentDir, pagePath))}\nNote: drifted.\n`;
        await fs.writeFile(join(contentDir, pagePath), edited);
        const driftedStatus = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(driftedStatus.reasons).toContain('definition.changed');

        // Re-admit and execute two more runs to verify pagination
        await admitComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            expectedDefinitionSha: sha256Hex(edited),
            fileSystem: fs,
        });
        const plan2 = await planComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: '{"region":"us"}',
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        await runComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: '{"region":"us"}',
            expectedPlanSha: plan2.planSha,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        const plan3 = await planComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: '{"region":"eu"}',
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        const run3 = await runComputation({
            vaultRoot: root,
            contentDir,
            pagePath,
            rawParamsJson: '{"region":"eu"}',
            expectedPlanSha: plan3.planSha,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });

        const pageList = await listPageComputationRuns({
            vaultRoot: root,
            contentDir,
            pagePath,
            implementationSha: IMPL_SHA,
            limit: 2,
            fileSystem: fs,
        });
        expect(pageList.runs.length).toBe(2);
        expect(pageList.runs[0]?.runId).toBe(run3.receipt.runId);
        expect(pageList.nextCursor).toBe(2);

        const pageList2 = await listPageComputationRuns({
            vaultRoot: root,
            contentDir,
            pagePath,
            implementationSha: IMPL_SHA,
            cursor: pageList.nextCursor ?? undefined,
            limit: 2,
            fileSystem: fs,
        });
        expect(pageList2.runs.length).toBe(1);
        expect(pageList2.nextCursor).toBeNull();
    });

    test('fails attestation when captured source payload is mutated', async () => {
        const { cap, exec } = await setupExecutedRun();
        const capturePath = join(root, '.kk', 'wiki', 'inputs', cap.inputId, cap.captureId);
        writeFileSync(
            capturePath,
            JSON.stringify({
                payload: JSON.stringify({ rows: [{ region: 'us', amount: '999.00' }] }),
            }),
            'utf8',
        );

        const att = await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(att.verdict.pass).toBe(false);
        expect(att.verdict.reasons.some((r) => r.startsWith('source.'))).toBe(true);
    });

    test('fails closed on tampered verdict file in status check', async () => {
        const { exec } = await setupExecutedRun();
        const att = await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        const vPath = join(
            root,
            '.kk',
            'wiki',
            'computations',
            'runs',
            exec.receipt.runId,
            'verdicts',
            `${att.verdict.verdictId}.json`,
        );
        writeFileSync(vPath, '{"tampered":true}', 'utf8');

        const status = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(status.historicalProof).toBe('invalid');
        expect(status.eligible).toBe(false);
    });

    test('marks a run ineligible only when its own input is recaptured (same-input-only supersession)', async () => {
        const { exec } = await setupExecutedRun({ staleAfter: '2099-01-01T00:00:00Z' });
        await attestComputationRun({
            vaultRoot: root,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        const statusOf = () =>
            getComputationRunStatus({
                vaultRoot: root,
                contentDir,
                runId: exec.receipt.runId,
                implementationSha: IMPL_SHA,
                fileSystem: fs,
            });

        // A capture of a different input never supersedes this run's source.
        await captureWikiInput({ vaultRoot: root, type: 'text', source: '{"rows":[]}', fileSystem: fs });
        expect((await statusOf()).eligible).toBe(true);

        // Recapturing the same text yields the same inputId with a newer captureId.
        await captureWikiInput({ vaultRoot: root, type: 'text', source: DATASET_JSON, fileSystem: fs });
        const superseded = await statusOf();
        expect(superseded.historicalProof).toBe('pass');
        expect(superseded.eligible).toBe(false);
        expect(superseded.reasons).toContain('source.superseded');
        expect(superseded.computedValue).toBeUndefined();
    });

    test('refuses to attest a run interrupted before registration (fail-closed persistence)', async () => {
        const { exec } = await setupExecutedRun();
        const runDir = join(root, '.kk', 'wiki', 'computations', 'runs', exec.receipt.runId);
        rmSync(join(runDir, 'registration.json'));
        await expect(
            attestComputationRun({
                vaultRoot: root,
                runId: exec.receipt.runId,
                implementationSha: IMPL_SHA,
                fileSystem: fs,
            }),
        ).rejects.toThrow(/no complete registered receipt/);
        const status = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: exec.receipt.runId,
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(status.eligible).toBe(false);
    });

    test('rejects invalid runId and reports invalid status for missing run directory', async () => {
        await expect(
            attestComputationRun({
                vaultRoot: root,
                runId: '../escape',
                implementationSha: IMPL_SHA,
                fileSystem: fs,
            }),
        ).rejects.toThrow(/Invalid runId/);

        await expect(
            attestComputationRun({
                vaultRoot: root,
                runId: 'run_doesnotexist',
                implementationSha: IMPL_SHA,
                fileSystem: fs,
            }),
        ).rejects.toThrow(/no complete registered receipt/);

        const missingStatus = await getComputationRunStatus({
            vaultRoot: root,
            contentDir,
            runId: 'run_doesnotexist',
            implementationSha: IMPL_SHA,
            fileSystem: fs,
        });
        expect(missingStatus.historicalProof).toBe('invalid');
        expect(missingStatus.eligible).toBe(false);
    });

    test('GC fails closed on corrupt computation manifests and retains referenced snapshots', async () => {
        const { pagePath, exec } = await setupExecutedRun();
        await fs.deleteFile(join(contentDir, pagePath));
        const snap = await writeRawSnapshot({
            dir: rawDir,
            type: 'url',
            sourceUri: 'https://example.test/extra.md',
            title: 'Extra',
            body: 'hello',
            ingestedAt: '2026-12-01T00:00:00Z',
        });
        const index = await buildVaultIndex(contentDir, fs);
        const cleanPlan = await planGc(index, { rawDir, vaultRoot: root, fileSystem: fs });
        expect(cleanPlan.blockedReason).toBeUndefined();
        expect(cleanPlan.delete.some((p) => p.includes(snap.id))).toBe(true);

        // Corrupt run receipt → GC refuses destructive deletion
        const receiptPath = join(root, '.kk', 'wiki', 'computations', 'runs', exec.receipt.runId, 'receipt.json');
        writeFileSync(receiptPath, '{corrupt json', 'utf8');
        const blockedPlan = await planGc(index, { rawDir, vaultRoot: root, fileSystem: fs });
        expect(blockedPlan.blockedReason).toContain('corrupt or unreadable');
        await expect(applyGc(blockedPlan, fs)).rejects.toThrow(/corrupt or unreadable/);
    });
});
