import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { COMPUTATION_RUNTIME, captureWikiInput, sha256Hex } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { createWikiBoardReader } from '../../src/board/wiki';
import { createWikiBoardComputations } from '../../src/board/wiki-computations';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const BUILT_CLI = join(REPO_ROOT, 'apps/cli/dist/index.js');
const EVIDENCE_PATH = join(REPO_ROOT, 'docs/evidence/I5/0488/computation-reader-flow.json');

const ORIGIN = 'http://127.0.0.1:4321';
const HOST = '127.0.0.1:4321';

function actionHeaders(overrides?: Record<string, string | null>): Record<string, string> {
    const base: Record<string, string | null> = {
        'content-type': 'application/json',
        origin: ORIGIN,
        host: HOST,
        'x-kk-action': '1',
        ...overrides,
    };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(base)) {
        if (v !== null) out[k] = v;
    }
    return out;
}

describe('board wiki computations read + guarded preview/confirm (task 0488)', () => {
    let vault1Root: string;
    let vault2Root: string;
    let fixtureCli: string;
    let vault1Content: string;
    let vault2Content: string;
    const fs = createNodeFileSystem();

    beforeEach(() => {
        vault1Root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-board-comp-v1-')));
        vault2Root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-board-comp-v2-')));
        // Packaging tests rebuild the shared bundle; attest one private snapshot throughout this flow.
        fixtureCli = join(vault1Root, 'cli/dist/index.js');
        mkdirSync(dirname(fixtureCli), { recursive: true });
        copyFileSync(BUILT_CLI, fixtureCli);
        copyFileSync(join(REPO_ROOT, 'apps/cli/package.json'), join(vault1Root, 'cli/package.json'));
        vault1Content = join(vault1Root, 'content');
        vault2Content = join(vault2Root, 'content');
        mkdirSync(join(vault1Content, 'metrics'), { recursive: true });
        mkdirSync(join(vault1Root, 'raw'), { recursive: true });
        mkdirSync(join(vault2Content, 'metrics'), { recursive: true });
        mkdirSync(join(vault2Root, 'raw'), { recursive: true });
    });

    afterEach(() => {
        rmSync(vault1Root, { recursive: true, force: true });
        rmSync(vault2Root, { recursive: true, force: true });
    });

    async function setupVaultComputation(root: string, contentDir: string, bigAmount: string) {
        const cap = await captureWikiInput({
            vaultRoot: root,
            type: 'text',
            source: JSON.stringify({
                rows: [
                    { region: 'us', amount: bigAmount },
                    { region: 'us', amount: '0.25' },
                    { region: 'eu', amount: '1.00' },
                ],
            }),
            fileSystem: fs,
        });
        const pagePath = 'metrics/big.md';
        const md = [
            '---',
            'title: Big Exact Total',
            'type: Attested Computation',
            `runtime: ${COMPUTATION_RUNTIME}`,
            'status: stable',
            'stale_after: 2099-01-01T00:00:00Z',
            'verified: 2026-12-01',
            'executor:',
            '  resource: kk:wiki/executor/builtin-v1',
            'attester:',
            '  resource: kk:wiki/attester/replay-v1',
            'sources:',
            '  - id: ledger',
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
                    source: 'ledger',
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
        writeFileSync(join(contentDir, pagePath), md, 'utf8');
        return { cap, pagePath, md, defSha: sha256Hex(md) };
    }

    test('projects Attested Computation in list/detail, enforces all guards, and executes built-CLI admit/run-and-check/revoke with >2^53 precision', async () => {
        // 9007199254740993.00 exceeds Number.MAX_SAFE_INTEGER (2^53 - 1 = 9007199254740991)
        const v1 = await setupVaultComputation(vault1Root, vault1Content, '9007199254740993.00');
        const v2 = await setupVaultComputation(vault2Root, vault2Content, '50.00');
        const vaults = [
            { id: 'v1', name: 'Vault 1', root: vault1Root, contentDir: vault1Content },
            { id: 'v2', name: 'Vault 2', root: vault2Root, contentDir: vault2Content },
        ];

        // 1. Contained list + detail projection (zero execution on read)
        const reader = createWikiBoardReader({ vaults, fileSystem: fs });
        const listRes = await reader.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/pages`));
        expect(listRes?.status).toBe(200);
        const listJson = (await listRes?.json()) as { items: { path: string; type?: string }[] };
        expect(listJson.items.some((i) => i.path === v1.pagePath && i.type === 'Attested Computation')).toBe(true);

        const searchRes = await reader.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/pages?q=Big`));
        expect(searchRes?.status).toBe(200);
        const searchJson = (await searchRes?.json()) as { items: { path: string }[] };
        expect(searchJson.items.some((i) => i.path === v1.pagePath)).toBe(true);

        // Unsupported external-runtime computation page projects as inert supported=false
        const unsupportedPath = 'metrics/py.md';
        writeFileSync(
            join(vault1Content, unsupportedPath),
            '---\ntitle: Python Script\ntype: Attested Computation\nruntime: python-3\nstatus: draft\n---\n\n# Computation\n\n```python\nprint(1)\n```\n',
            'utf8',
        );
        const unsupportedDetail = await reader.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/page?path=${encodeURIComponent(unsupportedPath)}`),
        );
        expect(unsupportedDetail?.status).toBe(200);
        const unsupportedJson = (await unsupportedDetail?.json()) as { computation: { supported: boolean } };
        expect(unsupportedJson.computation.supported).toBe(false);

        const listTwoRes = await reader.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/pages`));
        expect(listTwoRes?.status).toBe(200);
        const listTwoJson = (await listTwoRes?.json()) as { items: { path: string }[] };
        expect(listTwoJson.items.length).toBeGreaterThanOrEqual(2);

        const detailRes = await reader.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/page?path=${encodeURIComponent(v1.pagePath)}`),
        );
        expect(detailRes?.status).toBe(200);
        const detailJson = (await detailRes?.json()) as {
            trust: { verified: boolean; advisory: string };
            computation: {
                definitionSha: string;
                admission: { active: boolean; status: string };
                definitionReview: { recordedMetadataPresent: boolean; verified: boolean };
            };
        };
        expect(detailJson.trust.verified).toBe(false);
        expect(detailJson.trust.advisory).toBe('recorded-metadata-only');
        expect(detailJson.computation.definitionSha).toBe(v1.defSha);
        expect(detailJson.computation.admission.active).toBe(false);
        expect(detailJson.computation.definitionReview.recordedMetadataPresent).toBe(true);
        expect(detailJson.computation.definitionReview.verified).toBe(false);

        // 2. Guard refusals trigger zero CLI launches
        let cliCalls = 0;
        const disabledHandler = createWikiBoardComputations({
            vaults,
            allowActions: false,
            boardOrigin: ORIGIN,
            cliEntryPath: fixtureCli,
            fileSystem: fs,
            runCli: async () => {
                cliCalls += 1;
                return { exitCode: 0, stdout: '{}', stderr: '' };
            },
        });
        const disabledRes = await disabledHandler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        expect(disabledRes?.status).toBe(403);
        expect(cliCalls).toBe(0);

        let fakeNow = 1_700_000_000_000;
        const handler = createWikiBoardComputations({
            vaults,
            allowActions: true,
            boardOrigin: ORIGIN,
            cliEntryPath: fixtureCli,
            fileSystem: fs,
            now: () => fakeNow,
        });

        // Missing Origin, wrong Host, missing X-KK-Action, unexpected body key
        const noOrigin = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders({ origin: null }),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        expect(noOrigin?.status).toBe(403);

        const badHost = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders({ host: 'evil.example:4321' }),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        expect(badHost?.status).toBe(403);

        const noHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders({ 'x-kk-action': null }),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        expect(noHeader?.status).toBe(403);

        const extraKey = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath, argv: ['--hack'] }),
            }),
        );
        expect(extraKey?.status).toBe(400);

        // 3. Preview + Confirm Admit on v1 (real built CLI)
        const prevAdmitRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        expect(prevAdmitRes?.status).toBe(200);
        const prevAdmit = (await prevAdmitRes?.json()) as { token: string; definitionSha: string };
        expect(prevAdmit.definitionSha).toBe(v1.defSha);

        // Wrong-vault confirm attempt consumes token and returns 409
        const prevWrongVaultRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        const prevWrongVault = (await prevWrongVaultRes?.json()) as { token: string };
        const wrongVaultConfirm = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v2/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevWrongVault.token }),
            }),
        );
        expect(wrongVaultConfirm?.status).toBe(409);

        // Confirm Admit on v1
        const confAdmitRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevAdmit.token }),
            }),
        );
        expect(confAdmitRes?.status).toBe(200);

        // Replay of consumed token → 409
        const replayRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevAdmit.token }),
            }),
        );
        expect(replayRes?.status).toBe(409);

        // 4. Preview + Confirm Run-and-Check on v1 → exact decimal > 2^53: 9007199254740993.25 USD
        const prevRunRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'run-and-check', pagePath: v1.pagePath, params: { region: 'us' } }),
            }),
        );
        expect(prevRunRes?.status).toBe(200);
        const prevRun = (await prevRunRes?.json()) as { token: string; planSha: string };
        expect(prevRun.planSha.length).toBe(64);

        const confRunRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevRun.token }),
            }),
        );
        expect(confRunRes?.status).toBe(200);
        const confRun = (await confRunRes?.json()) as {
            ok: boolean;
            runId: string;
            status: {
                historicalProof: string;
                eligible: boolean;
                computedValue?: { value: string; scale: number; unit: string };
            };
        };
        expect(confRun).toMatchObject({ ok: true });
        expect(confRun.status.historicalProof).toBe('pass');
        expect(confRun.status.eligible).toBe(true);
        expect(confRun.status.computedValue).toEqual({
            value: '9007199254740993.25',
            scale: 2,
            unit: 'USD',
        });

        // 5. Read routes: list runs + run detail
        const runsListRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/runs?path=${encodeURIComponent(v1.pagePath)}`),
        );
        expect(runsListRes?.status).toBe(200);
        const runsList = (await runsListRes?.json()) as { runs: { runId: string }[] };
        expect(runsList.runs.length).toBe(1);
        expect(runsList.runs[0]?.runId).toBe(confRun.runId);

        const runDetailRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computation-runs/${encodeURIComponent(confRun.runId)}`),
        );
        expect(runDetailRes?.status).toBe(200);
        const runDetail = (await runDetailRes?.json()) as {
            status: { computedValue?: { value: string } };
            receipt: { runId: string };
        };
        expect(runDetail.status.computedValue?.value).toBe('9007199254740993.25');
        expect(runDetail.receipt.runId).toBe(confRun.runId);

        // Vault 2 remains isolated (0 runs)
        const v2RunsRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v2/computations/runs?path=${encodeURIComponent(v2.pagePath)}`),
        );
        const v2Runs = (await v2RunsRes?.json()) as { runs: unknown[] };
        expect(v2Runs.runs.length).toBe(0);

        // 6. Expired token → 410
        const prevExpRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'revoke', pagePath: v1.pagePath }),
            }),
        );
        const prevExp = (await prevExpRes?.json()) as { token: string };
        fakeNow += 6 * 60 * 1000;
        const expConfirm = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevExp.token }),
            }),
        );
        expect(expConfirm?.status).toBe(410);

        // 7. Preview + Confirm Revoke → run status becomes ineligible & withholds computedValue
        const prevRevokeRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'revoke', pagePath: v1.pagePath }),
            }),
        );
        const prevRevoke = (await prevRevokeRes?.json()) as { token: string };
        const confRevokeRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: prevRevoke.token }),
            }),
        );
        expect(confRevokeRes?.status).toBe(200);

        const afterRevokeDetail = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computation-runs/${encodeURIComponent(confRun.runId)}`),
        );
        const afterRevoke = (await afterRevokeDetail?.json()) as {
            status: { eligible: boolean; computedValue?: unknown };
        };
        expect(afterRevoke.status.eligible).toBe(false);
        expect(afterRevoke.status.computedValue).toBeUndefined();

        // Canonical page hash unchanged throughout all operations
        expect(sha256Hex(await fs.readFile(join(vault1Content, v1.pagePath)))).toBe(v1.defSha);

        const evidencePath =
            process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                ? EVIDENCE_PATH
                : join(vault1Root, 'evidence', 'computation-reader-flow.json');
        mkdirSync(dirname(evidencePath), { recursive: true });
        writeFileSync(
            evidencePath,
            `${JSON.stringify(
                {
                    task: '0488',
                    feature: 'I5',
                    vaultsChecked: ['v1', 'v2'],
                    definitionShaUnchanged: true,
                    exactLargeDecimalValue: confRun.status.computedValue?.value,
                    runId: confRun.runId,
                    deniedChecks: {
                        disabledStatus: disabledRes?.status,
                        missingOriginStatus: noOrigin?.status,
                        wrongHostStatus: badHost?.status,
                        missingActionHeaderStatus: noHeader?.status,
                        unexpectedKeyStatus: extraKey?.status,
                        wrongVaultStatus: wrongVaultConfirm?.status,
                        replayedTokenStatus: replayRes?.status,
                        expiredTokenStatus: expConfirm?.status,
                    },
                    afterRevokeWithheld: afterRevoke.status.computedValue === undefined,
                },
                null,
                4,
            )}\n`,
            'utf8',
        );
    });

    test('rejects invalid methods, unknown vaults/runs, bad bodies, path escapes, stale definitions, runtime drift, and CLI failures', async () => {
        const v1 = await setupVaultComputation(vault1Root, vault1Content, '10.00');
        const vaults = [{ id: 'v1', name: 'Vault 1', root: vault1Root, contentDir: vault1Content }];

        // Fake built bundle we can mutate between preview and confirm to test runtime.changed
        const fakeBundleDir = join(vault1Root, 'dist');
        mkdirSync(fakeBundleDir, { recursive: true });
        const fakeBundle = join(fakeBundleDir, 'index.js');
        writeFileSync(fakeBundle, '// bundle v1', 'utf8');

        let cliExitCode = 1;
        let cliStdout = 'not-json';
        const handler = createWikiBoardComputations({
            vaults,
            allowActions: true,
            boardOrigin: ORIGIN,
            cliEntryPath: fakeBundle,
            fileSystem: fs,
            runCli: async () => ({ exitCode: cliExitCode, stdout: cliStdout, stderr: 'cli failed' }),
        });

        // Unmatched route returns null
        expect(await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults`))).toBeNull();

        // Method mismatches (405)
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/runs`, { method: 'POST' }),
                )
            )?.status,
        ).toBe(405);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computation-runs/run_1`, { method: 'POST' }),
                )
            )?.status,
        ).toBe(405);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, { method: 'GET' }),
                )
            )?.status,
        ).toBe(405);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, { method: 'GET' }),
                )
            )?.status,
        ).toBe(405);

        // Unknown vaults & missing/invalid query params & runIds
        expect(
            (await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/unknown/computations/runs?path=a.md`)))
                ?.status,
        ).toBe(404);
        expect(
            (await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/runs`)))?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/runs?path=../escape.md`),
                )
            )?.status,
        ).toBe(403);
        expect(
            (await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/unknown/computation-runs/run_1`)))
                ?.status,
        ).toBe(404);
        expect(
            (await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/computation-runs/bad!id`)))?.status,
        ).toBe(400);
        expect(
            (await handler.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/computation-runs/run_missing`)))
                ?.status,
        ).toBe(404);

        // Body validation errors (413, 400)
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: 'x'.repeat(9000),
                    }),
                )
            )?.status,
        ).toBe(413);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: '{bad',
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: '[]',
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ action: 'hack', pagePath: v1.pagePath }),
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ action: 'admit', pagePath: '' }),
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ action: 'admit', pagePath: '../escape.md' }),
                    }),
                )
            )?.status,
        ).toBe(403);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ action: 'run-and-check', pagePath: v1.pagePath, params: [] }),
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({
                            action: 'run-and-check',
                            pagePath: v1.pagePath,
                            params: { region: 'a'.repeat(5000) },
                        }),
                    }),
                )
            )?.status,
        ).toBe(400);

        // Source-entry refusal on preview (500)
        const srcHandler = createWikiBoardComputations({
            vaults,
            allowActions: true,
            boardOrigin: ORIGIN,
            cliEntryPath: '/repo/apps/cli/src/index.ts',
            fileSystem: fs,
        });
        expect(
            (
                await srcHandler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
                    }),
                )
            )?.status,
        ).toBe(500);

        // Confirm unknown / missing token
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ token: '' }),
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await handler.handleRequest(
                    new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                        method: 'POST',
                        headers: actionHeaders(),
                        body: JSON.stringify({ token: 'tok_unknown' }),
                    }),
                )
            )?.status,
        ).toBe(404);

        // CLI failure (422) on admit, revoke, and run-and-check
        for (const action of ['admit', 'revoke', 'run-and-check'] as const) {
            const pRes = await handler.handleRequest(
                new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                    method: 'POST',
                    headers: actionHeaders(),
                    body: JSON.stringify({
                        action,
                        pagePath: v1.pagePath,
                        ...(action === 'run-and-check' ? { params: { region: 'us' } } : {}),
                    }),
                }),
            );
            const pJson = (await pRes?.json()) as { token: string };
            const cRes = await handler.handleRequest(
                new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                    method: 'POST',
                    headers: actionHeaders(),
                    body: JSON.stringify({ token: pJson.token }),
                }),
            );
            expect(cRes?.status).toBe(422);
        }

        // Stale definition after preview (409)
        const pStaleRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        const pStale = (await pStaleRes?.json()) as { token: string };
        writeFileSync(join(vault1Content, v1.pagePath), `${v1.md}\nEdited after preview.\n`, 'utf8');
        const cStaleRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: pStale.token }),
            }),
        );
        expect(cStaleRes?.status).toBe(409);

        // Changed CLI bundle after preview (409)
        const pRuntimeRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/preview`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ action: 'admit', pagePath: v1.pagePath }),
            }),
        );
        const pRuntime = (await pRuntimeRes?.json()) as { token: string };
        writeFileSync(fakeBundle, '// bundle v2 mutated', 'utf8');
        const cRuntimeRes = await handler.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/computations/actions/confirm`, {
                method: 'POST',
                headers: actionHeaders(),
                body: JSON.stringify({ token: pRuntime.token }),
            }),
        );
        expect(cRuntimeRes?.status).toBe(409);
        cliExitCode = 0;
        cliStdout = '';
    });

    // 0489 AC1: computation pages are ordinary indexed pages — no side-car content scan in the reader.
    test('lists and opens a computation page from the vault index with backlinks and the panel intact', async () => {
        const v = await setupVaultComputation(vault1Root, vault1Content, '10.00');
        writeFileSync(
            join(vault1Content, 'metrics/summary.md'),
            '---\ntitle: Metrics Summary\ntype: concept\n---\n\nSee [Big Exact Total](./big.md).\n',
            'utf8',
        );
        const reader = createWikiBoardReader({
            vaults: [{ id: 'v1', name: 'Vault 1', root: vault1Root, contentDir: vault1Content }],
            fileSystem: fs,
        });

        const listRes = await reader.handleRequest(new Request(`${ORIGIN}/api/wiki/vaults/v1/pages`));
        const listJson = (await listRes?.json()) as {
            items: { path: string; slug?: string; title?: string; type?: string; updatedAt?: string }[];
        };
        expect(listJson.items).toContainEqual({
            path: v.pagePath,
            slug: 'big-exact-total',
            title: 'Big Exact Total',
            type: 'Attested Computation',
            updatedAt: '',
        });

        const detailRes = await reader.handleRequest(
            new Request(`${ORIGIN}/api/wiki/vaults/v1/page?path=${encodeURIComponent(v.pagePath)}`),
        );
        expect(detailRes?.status).toBe(200);
        const detail = (await detailRes?.json()) as {
            backlinks: string[];
            outgoingLinks: { resolvedPath: string | null }[];
            sources: string[];
            computation: { definitionSha: string; supported: boolean };
        };
        expect(detail.backlinks).toEqual(['metrics/summary.md']);
        expect(detail.outgoingLinks).toEqual([]);
        expect(detail.sources).toEqual([`kk://wiki/inputs/${v.cap.inputId}`]);
        expect(detail.computation.definitionSha).toBe(v.defSha);
        expect(detail.computation.supported).toBe(true);

        expect(readFileSync(join(import.meta.dir, '../../src/board/wiki.ts'), 'utf8')).not.toContain(
            'scanComputationPages',
        );
    });
});
