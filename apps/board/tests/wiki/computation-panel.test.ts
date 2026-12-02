import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WikiComputationRunSummary } from '../../src/contracts';
import { createBoardClient } from '../../src/shared/api';
import {
    formatExactComputedValue,
    parseComputationParams,
    type WikiComputationMetadata,
    WikiComputationView,
} from '../../src/wiki/computation-panel';

describe('WikiComputationView & BoardClient I5 routes (task 0488)', () => {
    test('formats exact >2^53 decimal values only when eligible & passing and validates params strictly', () => {
        expect(
            formatExactComputedValue({
                runId: 'run_1',
                historicalProof: 'pass',
                eligible: true,
                reasons: [],
                freshness: 'fresh',
                definitionReview: { status: 'stable', verified: false },
                admission: { active: true, approvalEpoch: 1 },
                computedValue: { value: '9007199254740993.25', scale: 2, unit: 'USD' },
            }),
        ).toBe('9007199254740993.25 USD');

        expect(
            formatExactComputedValue({
                runId: 'run_2',
                historicalProof: 'fail',
                eligible: false,
                reasons: ['result.mismatch'],
                freshness: 'unknown',
                definitionReview: { status: 'stable', verified: false },
                admission: { active: true, approvalEpoch: 1 },
                computedValue: { value: '99.99', scale: 2, unit: 'USD' },
            }),
        ).toBeNull();

        expect(parseComputationParams('{"region":"us"}')).toEqual({ region: 'us' });
        expect(() => parseComputationParams('[1,2]')).toThrow(/JSON object/);
        expect(() => parseComputationParams('null')).toThrow(/JSON object/);
    });

    test('renders separate definition review, admission, runs (eligible exact value vs withheld diagnostic), preview, and alerts', () => {
        const unsupportedMeta: WikiComputationMetadata = {
            definitionSha: 'a'.repeat(64),
            runtime: 'python-3',
            status: 'draft',
            supported: false,
            unsupportedReason: 'Unsupported runtime python-3',
            parameters: [],
            admission: { active: false, status: 'unadmitted' },
            definitionReview: { status: 'draft', recordedMetadataPresent: true, verified: false },
        };

        const emptyHtml = renderToStaticMarkup(
            createElement(WikiComputationView, {
                computation: unsupportedMeta,
                runs: [],
                loadingRuns: false,
                runsError: null,
                paramsJson: '{}',
                preview: null,
                actionMessage: null,
                actionError: null,
                busy: false,
            }),
        );
        expect(emptyHtml).toContain('Definition Review (advisory)');
        expect(emptyHtml).toContain('recorded metadata only (not execution proof)');
        expect(emptyHtml).toContain('Execution Admission');
        expect(emptyHtml).toContain('unadmitted');
        expect(emptyHtml).toContain('Unsupported computation definition (inert)');
        expect(emptyHtml).toContain('No computation runs recorded yet.');

        const admittedMeta: WikiComputationMetadata = {
            definitionSha: 'b'.repeat(64),
            runtime: 'kk-builtin-v1',
            status: 'stable',
            supported: true,
            parameters: [{ name: 'region', type: 'string', required: true }],
            admission: { active: true, status: 'active', admissionId: 'adm_1', approvalEpoch: 2 },
            definitionReview: { status: 'stable', recordedMetadataPresent: false, verified: false },
        };
        const runs: WikiComputationRunSummary[] = [
            {
                runId: 'run_pass',
                pagePath: 'metrics/big.md',
                parametersSha: 'c'.repeat(64),
                status: {
                    runId: 'run_pass',
                    historicalProof: 'pass',
                    eligible: true,
                    reasons: [],
                    freshness: 'fresh',
                    definitionReview: { status: 'stable', verified: false },
                    admission: { active: true, approvalEpoch: 2 },
                    computedValue: { value: '9007199254740993.25', scale: 2, unit: 'USD' },
                },
            },
            {
                runId: 'run_fail',
                pagePath: 'metrics/big.md',
                parametersSha: 'd'.repeat(64),
                status: {
                    runId: 'run_fail',
                    historicalProof: 'fail',
                    eligible: false,
                    reasons: ['result.mismatch', 'freshness.stale'],
                    freshness: 'stale',
                    definitionReview: { status: 'stable', verified: false },
                    admission: { active: true, approvalEpoch: 2 },
                },
            },
            {
                runId: 'run_unattested',
                pagePath: 'metrics/big.md',
                parametersSha: 'e'.repeat(64),
                status: {
                    runId: 'run_unattested',
                    historicalProof: 'unattested',
                    eligible: false,
                    reasons: [],
                    freshness: 'unknown',
                    definitionReview: { status: 'stable', verified: false },
                    admission: { active: true, approvalEpoch: 2 },
                },
            },
        ];

        const fullHtml = renderToStaticMarkup(
            createElement(WikiComputationView, {
                computation: admittedMeta,
                runs,
                loadingRuns: true,
                runsError: 'temporary read warning',
                paramsJson: '{"region":"us"}',
                preview: {
                    token: 'tok_1',
                    expiresAt: '2099-01-01T00:00:00Z',
                    action: 'run-and-check',
                    vaultId: 'v1',
                    pagePath: 'metrics/big.md',
                    definitionSha: 'b'.repeat(64),
                    approvalEpoch: 2,
                    planSha: 'f'.repeat(64),
                    implementationSha: '1'.repeat(64),
                },
                actionMessage: 'Preview ready',
                actionError: 'Previous error',
                busy: false,
                onParamsChange: () => {},
                onPreviewAdmit: () => {},
                onPreviewRevoke: () => {},
                onPreviewRun: () => {},
                onConfirm: () => {},
                onCancel: () => {},
            }),
        );
        expect(fullHtml).toContain('9007199254740993.25 USD');
        expect(fullHtml).toContain('result.mismatch, freshness.stale');
        expect(fullHtml).toContain('not attested');
        expect(fullHtml).toContain('Confirm run-and-check');
        expect(fullHtml).toContain('epoch 2');
        expect(fullHtml).toContain('Preview ready');
        expect(fullHtml).toContain('Previous error');
        expect(fullHtml).toContain('Loading computation runs…');
    });

    test('BoardClient I5 methods preserve gateway prefix and send X-KK-Action: 1 on preview/confirm', async () => {
        const seen: { url: string; method: string; actionHeader: string | null }[] = [];
        const client = createBoardClient({
            boardOrigin: 'http://127.0.0.1:4321',
            moduleId: 'kk-wiki',
            pathname: '/p/knowledge-kit/board/wiki',
            fetchImpl: async (input, init) => {
                const headers = new Headers(init?.headers);
                seen.push({
                    url: String(input),
                    method: init?.method ?? 'GET',
                    actionHeader: headers.get('x-kk-action'),
                });
                return new Response(
                    JSON.stringify({
                        vaultId: 'v1',
                        pagePath: 'metrics/big.md',
                        runs: [],
                        nextCursor: null,
                        token: 'tok_123',
                        ok: true,
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            },
        });

        await client.wikiComputationRuns('v1', 'metrics/big.md', 2);
        await client.wikiComputationRunDetail('v1', 'run_abc');
        await client.wikiComputationPreview('v1', { action: 'admit', pagePath: 'metrics/big.md' });
        await client.wikiComputationConfirm('v1', 'tok_123');

        expect(seen).toEqual([
            {
                url: 'http://127.0.0.1:4321/p/knowledge-kit/api/modules/kk-wiki/api/wiki/vaults/v1/computations/runs?path=metrics%2Fbig.md&cursor=2',
                method: 'GET',
                actionHeader: null,
            },
            {
                url: 'http://127.0.0.1:4321/p/knowledge-kit/api/modules/kk-wiki/api/wiki/vaults/v1/computation-runs/run_abc',
                method: 'GET',
                actionHeader: null,
            },
            {
                url: 'http://127.0.0.1:4321/p/knowledge-kit/api/modules/kk-wiki/api/wiki/vaults/v1/computations/actions/preview',
                method: 'POST',
                actionHeader: '1',
            },
            {
                url: 'http://127.0.0.1:4321/p/knowledge-kit/api/modules/kk-wiki/api/wiki/vaults/v1/computations/actions/confirm',
                method: 'POST',
                actionHeader: '1',
            },
        ]);
    });
});
