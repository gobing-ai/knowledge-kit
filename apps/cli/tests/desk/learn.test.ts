import { afterAll, describe, expect, it } from 'bun:test';
import { readDeskConfig } from '../../src/desk/config';
import { editRatio, importMetrics, learnRules, parseMetricsCsv, proposeRules } from '../../src/desk/learn';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

const CSV = `platform,day,views,likes,comments,shares,item_id
xhs,2026-12-06,1200,30,4,2,item-a
medium,2026-12-06,90,3,0,0,
`;

describe('parseMetricsCsv', () => {
    it('parses the documented header in any column order', () => {
        const rows = parseMetricsCsv('day,platform,shares,comments,likes,views\n2026-12-06,xhs,2,4,30,1200\n');
        expect(rows).toEqual([{ platform: 'xhs', day: '2026-12-06', views: 1200, likes: 30, comments: 4, shares: 2 }]);
    });

    it('keeps item_id when the column exists and omits it when blank', () => {
        const rows = parseMetricsCsv(CSV);
        expect(rows[0]?.itemId).toBe('item-a');
        expect(rows[1]?.itemId).toBeUndefined();
    });

    it('fails loud on a missing column, a bad number and a bad day', () => {
        expect(() => parseMetricsCsv('platform,day\nxhs,2026-12-06\n')).toThrow(/missing 'views'/);
        expect(() => parseMetricsCsv('platform,day,views,likes,comments,shares\nxhs,2026-12-06,lots,0,0,0\n')).toThrow(
            /non-numeric 'views'/,
        );
        expect(() => parseMetricsCsv('platform,day,views,likes,comments,shares\nxhs,06-12-2026,1,0,0,0\n')).toThrow(
            /YYYY-MM-DD/,
        );
        expect(() => parseMetricsCsv('platform,day,views,likes,comments,shares\n')).toThrow(/header row/);
    });
});

describe('importMetrics', () => {
    it('upserts idempotently through the store', async () => {
        const env = await openEnv();
        const rows = parseMetricsCsv(CSV);
        expect(await importMetrics(env.store, rows)).toEqual({ imported: 2 });
        await importMetrics(env.store, parseMetricsCsv(CSV.replace('1200', '1500')));
        const metrics = await env.store.listMetrics();
        expect(metrics).toHaveLength(2);
        expect(metrics.find((row) => row.platform === 'xhs')?.views).toBe(1500);
        expect(metrics.find((row) => row.platform === 'xhs')?.source).toBe('import');
    });
});

describe('editRatio / proposeRules', () => {
    it('measures the human length against the AI baseline', () => {
        expect(editRatio('abcd', 'ab')).toBe(0.5);
        expect(editRatio('', 'anything')).toBe(1);
    });

    it('proposes a shortening rule when the human consistently cuts', () => {
        const items = [0, 1, 2].map((index) => ({
            id: `i${index}`,
            aiBody: 'x'.repeat(100),
            body: 'x'.repeat(60),
        }));
        const rules = proposeRules(items);
        expect(rules[0]?.id).toBe('learn-shorten');
        expect(rules[0]?.active).toBe(false);
        expect(rules[0]?.text).toContain('40% shorter');
    });

    it('proposes an expansion rule when the human consistently adds', () => {
        const items = [0, 1, 2].map((index) => ({ id: `i${index}`, aiBody: 'x'.repeat(100), body: 'x'.repeat(140) }));
        expect(proposeRules(items)[0]?.id).toBe('learn-expand');
    });

    it('proposes nothing from too few samples or a matching ratio', () => {
        expect(proposeRules([{ id: 'a', aiBody: 'x'.repeat(100), body: 'x'.repeat(50) }])).toEqual([]);
        const matched = [0, 1, 2].map((index) => ({ id: `i${index}`, aiBody: 'x'.repeat(100), body: 'x'.repeat(100) }));
        expect(proposeRules(matched)).toEqual([]);
    });

    it('proposes the platform shape from imported views', () => {
        const rules = proposeRules([], parseMetricsCsv(CSV));
        expect(rules.find((rule) => rule.id === 'learn-platform-xhs')?.text).toContain('xhs');
    });
});

describe('learnRules', () => {
    it('persists proposals as inactive rules and keeps an existing active flag', async () => {
        const env = await openEnv();
        for (const index of [0, 1, 2]) {
            const item = await env.store.createItem({ title: `t${index}`, body: 'x'.repeat(60) });
            await env.store.updateItem(item.id, { aiBody: 'x'.repeat(100) }, { recordUndo: false });
        }
        await importMetrics(env.store, parseMetricsCsv(CSV));

        const first = await learnRules(env.store, fs, env.configPath);
        expect(first.proposed.map((rule) => rule.id).sort()).toEqual(['learn-platform-xhs', 'learn-shorten']);
        const stored = await readDeskConfig(fs, env.configPath);
        expect(stored.rules.every((rule) => rule.active === false)).toBe(true);

        const second = await learnRules(env.store, fs, env.configPath);
        expect(second.stored).toHaveLength(2);
    });
});
