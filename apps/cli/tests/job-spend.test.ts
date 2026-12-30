/**
 * B81 / 0589 — agent-mode spend config, pricing and settlement:
 * 1. jobs.spend wrong types / negative numbers are exit 2 naming the key;
 * 2. a paid provider without a price or a missing cap is refused, naming what to add, and every
 *    spend refusal says daily-run spending is not counted;
 * 3. free jobs (local voice, h3-local image, video-gen) skip pricing/cap; an image fallback:true or
 *    missing provider is refused; the estimate uses the highest explicit fallback price × count;
 * 4. voice estimates chars/1000 × price × verify attempts; settlement: voice to its estimate,
 *    image to the sum of priced providers, an unpriced provider keeps the estimate.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { JobUsageError } from '../src/job';
import { overCapError, parseSpendConfig, priceAgentJob, requestImageGen, settleSucceededJob } from '../src/job-spend';

const dirs: string[] = [];
function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'kk-spend-cli-'));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function refusal(fn: () => unknown): JobUsageError {
    try {
        fn();
    } catch (error) {
        if (error instanceof JobUsageError) return error;
        throw error;
    }
    throw new Error('expected a JobUsageError');
}

describe('job-spend (0589)', () => {
    it('validates jobs.spend types and negative numbers naming the key', () => {
        expect(parseSpendConfig({})).toEqual({ imageUsd: {}, voiceUsdPer1kChars: {} });
        const valid = parseSpendConfig({
            jobs: {
                spend: {
                    cap_usd_30d: 20,
                    image_usd: { minimax: 0.02 },
                    voice_usd_per_1k_chars: { gemini: 0 },
                },
            },
        });
        expect(valid).toEqual({ capUsd30d: 20, imageUsd: { minimax: 0.02 }, voiceUsdPer1kChars: { gemini: 0 } });
        expect(refusal(() => parseSpendConfig({ jobs: { spend: [] } })).message).toContain('jobs.spend');
        expect(refusal(() => parseSpendConfig({ jobs: { spend: { cap_usd_30d: -1 } } })).message).toContain(
            'jobs.spend.cap_usd_30d',
        );
        expect(refusal(() => parseSpendConfig({ jobs: { spend: { cap_usd_30d: '20' } } })).message).toContain(
            'jobs.spend.cap_usd_30d',
        );
        expect(
            refusal(() => parseSpendConfig({ jobs: { spend: { image_usd: { minimax: -0.1 } } } })).message,
        ).toContain('jobs.spend.image_usd.minimax');
        expect(
            refusal(() => parseSpendConfig({ jobs: { spend: { voice_usd_per_1k_chars: { gemini: 'x' } } } })).message,
        ).toContain('jobs.spend.voice_usd_per_1k_chars.gemini');
        // Every refusal says daily-run spending is not counted.
        expect(refusal(() => parseSpendConfig({ jobs: { spend: { cap_usd_30d: -1 } } })).message).toContain(
            'daily-run spending is not counted',
        );
    });

    it('prices paid jobs, refuses missing prices/cap and skips free jobs', () => {
        const docs = [{ id: 'd', body: 'x'.repeat(400), metadata: {} }];
        const config = {
            jobs: {
                spend: {
                    cap_usd_30d: 1,
                    image_usd: { minimax: 0.02, google: 0.05 },
                    voice_usd_per_1k_chars: { gemini: 0.05 },
                },
            },
        };
        const voice = priceAgentJob({ kind: 'voice', target: 'gemini', parsedRequest: docs, config, env: {} });
        expect(voice).toMatchObject({ free: false, provider: 'gemini', capUsd30d: 1 });
        // Default 2 verify retries = up to 3 syntheses of the same text.
        expect(voice.free === false ? voice.estimateUsd : 0).toBeCloseTo(0.06, 10);
        const single = priceAgentJob({
            kind: 'voice',
            target: 'gemini',
            parsedRequest: docs,
            config,
            env: { VOICEBOX_MAX_VERIFY_ATTEMPTS: '0' },
        });
        expect(single.free === false ? single.estimateUsd : 0).toBeCloseTo(0.02, 10);
        // The setting counts retries after the first synthesis.
        const repeated = priceAgentJob({
            kind: 'voice',
            target: 'gemini',
            parsedRequest: docs,
            config,
            env: { VOICEBOX_MAX_VERIFY_ATTEMPTS: '3' },
        });
        expect(repeated).toMatchObject({ free: false, provider: 'gemini' });
        expect(repeated.free === false ? repeated.estimateUsd : 0).toBeCloseTo(0.08, 10);

        // Free: local voice engines, video-gen, h3-local image.
        expect(priceAgentJob({ kind: 'voice', target: 'omnivoice', parsedRequest: docs, config, env: {} })).toEqual({
            free: true,
        });
        expect(priceAgentJob({ kind: 'video-gen', target: null, parsedRequest: docs, config: {}, env: {} })).toEqual({
            free: true,
        });
        const imageH3 = [{ id: 'd', body: 'p', metadata: { imageGen: { provider: 'h3-local' } } }];
        expect(priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: imageH3, config, env: {} })).toEqual({
            free: true,
        });

        // A paid provider with an h3-local fallback is still paid; the local fallback itself costs nothing.
        const paidThenLocal = [
            { id: 'd', body: 'p', metadata: { imageGen: { provider: 'minimax', fallback: ['h3-local'] } } },
        ];
        expect(
            priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: paidThenLocal, config, env: {} }),
        ).toMatchObject({ free: false, provider: 'minimax', estimateUsd: 0.02 });

        // Missing price names the setting to add.
        expect(
            refusal(() =>
                priceAgentJob({
                    kind: 'voice',
                    target: 'gemini',
                    parsedRequest: docs,
                    config: { jobs: { spend: { cap_usd_30d: 1, voice_usd_per_1k_chars: {} } } },
                    env: {},
                }),
            ).message,
        ).toContain('jobs.spend.voice_usd_per_1k_chars.gemini');
        // A price of 0 must be written explicitly (undefined is not free).
        expect(
            priceAgentJob({
                kind: 'voice',
                target: 'gemini',
                parsedRequest: docs,
                config: { jobs: { spend: { cap_usd_30d: 1, voice_usd_per_1k_chars: { gemini: 0 } } } },
                env: {},
            }),
        ).toMatchObject({ free: false, estimateUsd: 0 });
        // Missing cap refuses every paid agent job.
        expect(
            refusal(() =>
                priceAgentJob({
                    kind: 'voice',
                    target: 'gemini',
                    parsedRequest: docs,
                    config: { jobs: { spend: { voice_usd_per_1k_chars: { gemini: 0.05 } } } },
                    env: {},
                }),
            ).message,
        ).toContain('jobs.spend.cap_usd_30d');

        // Image: highest explicit fallback price × count; fallback:true and no provider are refused.
        const image = [
            {
                id: 'd',
                body: 'p',
                metadata: {
                    imageGen: { provider: 'minimax', fallback: ['google'], count: 2 },
                },
            },
        ];
        expect(requestImageGen(image)).toEqual({ provider: 'minimax', fallback: ['google'], count: 2 });
        expect(priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: image, config, env: {} })).toEqual({
            free: false,
            provider: 'google',
            estimateUsd: 0.05 * 2,
            capUsd30d: 1,
        });
        const trueFallback = [{ id: 'd', body: 'p', metadata: { imageGen: { provider: 'minimax', fallback: true } } }];
        expect(
            refusal(() =>
                priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: trueFallback, config, env: {} }),
            ).message,
        ).toContain('fallback: true');
        const noProvider = [{ id: 'd', body: 'p', metadata: { imageGen: {} } }];
        expect(
            refusal(() => priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: noProvider, config, env: {} }))
                .message,
        ).toContain('explicit provider');
        const missingImagePrice = [
            { id: 'd', body: 'p', metadata: { imageGen: { provider: 'openai', fallback: ['google'] } } },
        ];
        expect(
            refusal(() =>
                priceAgentJob({ kind: 'image', target: 'cover', parsedRequest: missingImagePrice, config, env: {} }),
            ).message,
        ).toContain('jobs.spend.image_usd.openai');
        // Every pricing refusal states the daily-run exclusion.
        for (const fn of [
            () =>
                priceAgentJob({
                    kind: 'voice',
                    target: 'gemini',
                    parsedRequest: docs,
                    config: { jobs: { spend: { cap_usd_30d: 1, voice_usd_per_1k_chars: {} } } },
                    env: {},
                }),
            () =>
                priceAgentJob({
                    kind: 'image',
                    target: 'cover',
                    parsedRequest: trueFallback,
                    config,
                    env: {},
                }),
        ]) {
            expect(refusal(fn).message).toContain('daily-run spending is not counted');
        }
    });

    it('formats the over-cap refusal with estimate, recorded spend, cap and the daily-run note', () => {
        const error = overCapError(0.06, 0.08, 0.1);
        expect(error).toBeInstanceOf(JobUsageError);
        expect(error.message).toContain('$0.0600');
        expect(error.message).toContain('$0.0800');
        expect(error.message).toContain('$0.10');
        expect(error.message).toContain('daily-run spending is not counted');
    });

    it('settles a finished job: voice to its estimate, image to priced providers, unpriced keeps estimate', async () => {
        const fs = createNodeFileSystem();
        const dir = tempDir();
        const store = await openStore({ path: join(dir, 'kk.db') });
        try {
            const now = Date.now();
            const cfg = {
                jobs: {
                    spend: {
                        cap_usd_30d: 10,
                        image_usd: { minimax: 0.02, google: 0.05 },
                    },
                },
            };
            await store.jobSpend.reserve(
                { key: 'v1', requestHash: 'hv', provider: 'gemini', estimateUsd: 0.04 },
                10,
                now,
            );
            await settleSucceededJob({ store, key: 'v1', kind: 'voice', outputPath: '', fs, config: cfg });
            expect((await store.jobSpend.findByKey('v1'))?.settledUsd).toBe(0.04);

            const imageOut = join(dir, 'image-content.json');
            await fs.writeFile(
                imageOut,
                JSON.stringify({ metadata: { images: [{ provider: 'minimax' }, { provider: 'google' }] } }),
            );
            await store.jobSpend.reserve(
                { key: 'i1', requestHash: 'hi', provider: 'google', estimateUsd: 0.2 },
                10,
                now,
            );
            await settleSucceededJob({ store, key: 'i1', kind: 'image', outputPath: imageOut, fs, config: cfg });
            expect((await store.jobSpend.findByKey('i1'))?.settledUsd).toBeCloseTo(0.07, 10);

            // An image naming a provider without a price keeps its estimate (settled_usd stays NULL).
            await fs.writeFile(imageOut, JSON.stringify({ metadata: { images: [{ provider: 'unpriced' }] } }));
            await store.jobSpend.reserve(
                { key: 'i2', requestHash: 'h2', provider: 'unpriced', estimateUsd: 0.3 },
                10,
                now,
            );
            await settleSucceededJob({ store, key: 'i2', kind: 'image', outputPath: imageOut, fs, config: cfg });
            expect((await store.jobSpend.findByKey('i2'))?.settledUsd).toBeNull();
        } finally {
            await store.close();
        }
    });
});
