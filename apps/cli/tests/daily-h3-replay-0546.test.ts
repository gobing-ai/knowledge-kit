import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { replayDailyH3 } from './daily-h3-replay';

test.skipIf(process.platform !== 'darwin')(
    '0546: five installed offline editions resume without spend, stale art or publication',
    async () => {
        const { dir, summary } = await replayDailyH3();
        expect(summary.cases.map((row) => row.kind)).toEqual(['abstract', 'policy', 'research', 'market', 'product']);
        expect(summary.cases.at(-1)?.headline).toBe('OpenAI 放出 GPT-6.3 Astra');
        expect(summary.install.driftRefused).toBe(true);
        expect(summary.install.skills).toHaveLength(2);
        const font = 'plugins/generations/image-gen/assets/fonts/NotoSansSC-Regular.otf';
        const hashFont = (root: string) => Bun.SHA256.hash(readFileSync(join(dir, root, font)), 'hex');
        expect(hashFont('package')).toBe(hashFont('candidate'));
        expect(summary.repeatBlocked).toBe(true);
        expect(summary.rollout).toBe('hold');
        expect(summary.liveCalls).toBe(0);
        expect(summary.forbiddenCalls).toEqual([]);
        for (const row of summary.cases) {
            expect(row.initial.calls).toBe(4);
            expect(row.resume.calls).toBe(0);
            expect(row.resume.hashes).toEqual(row.initial.hashes);
            expect(row.resume.retries).toBe(0);
            expect(row.images.length).toBe(11);
            expect(row.images.every((image) => image.width > 0 && image.height > 0 && image.sha256.length === 64)).toBe(
                true,
            );
            expect(row.resume.packaged).toBe(row.kind !== 'abstract');
            expect(row.initial.withheldLeak).toBe(false);
            expect(row.resume.withheldLeak).toBe(false);
            expect(row.resume.coverAttached).toBe(row.kind !== 'research');
            expect(row.resume.layers.filter((layer) => layer.outcome === 'pending')).toHaveLength(
                ['research', 'abstract'].includes(row.kind) ? 1 : 0,
            );
            expect(
                row.initial.invoked.every(
                    (call) => call.route === 'h3-local' && call.model === 'h3' && call.actual === 'offline-double',
                ),
            ).toBe(true);
        }
        for (const sheet of summary.sheets) expect(readFileSync(join(dir, sheet)).length).toBeGreaterThan(1000);
        expect(existsSync(join(dir, 'report.json'))).toBe(true);
        expect(summary.elapsedMs).toBeLessThan(180000);
    },
    210000,
);
