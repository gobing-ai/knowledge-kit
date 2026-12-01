import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    appendWikiEvent,
    captureWikiInput,
    deriveInputId,
    journalPath,
    readWikiEvents,
    reduceWikiInputs,
    renderLogProjection,
} from '../src/journal';

const dirs: string[] = [];
function tempVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-journal-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('vault-local input journal', () => {
    it('preserves meaningful URL query parameters when deriving inputId', () => {
        const a = deriveInputId('url', 'https://example.com/item?id=1#top');
        const b = deriveInputId('url', 'https://example.com/item?id=2#top');
        const c = deriveInputId('url', 'https://EXAMPLE.COM/item?id=1#bottom');
        expect(a.inputId).not.toBe(b.inputId);
        expect(a.inputId).toBe(c.inputId);
    });

    it('persists durable payload before received without copying private body into events.jsonl and rebuilds status after restart', async () => {
        const vaultRoot = tempVault();
        const secretBody = 'PRIVATE_BODY_DO_NOT_LEAK_INTO_JOURNAL';
        const cap = await captureWikiInput({ vaultRoot, type: 'text', source: secretBody });
        expect(cap.status).toBe('received');
        expect('snapshotId' in cap).toBe(false);
        expect(readFileSync(cap.payloadPath, 'utf8')).toContain(secretBody);
        expect(readFileSync(journalPath(vaultRoot), 'utf8')).not.toContain(secretBody);

        // Simulate processing, failure, retry, completion, and later changed source revision
        await appendWikiEvent({
            vaultRoot,
            event: {
                inputId: cap.inputId,
                attemptId: cap.attemptId,
                snapshotId: 'snap1',
                kind: 'failed',
                data: { error: 'timeout' },
            },
        });
        await appendWikiEvent({
            vaultRoot,
            event: {
                inputId: cap.inputId,
                attemptId: 'att_retry',
                snapshotId: 'snap1',
                operationId: 'op1',
                kind: 'completed',
                data: {
                    proposalKey: 'pk-1',
                    affectedPages: [{ path: 'concepts/a.md', sha256: 'abc123' }],
                },
            },
        });
        await appendWikiEvent({
            vaultRoot,
            event: {
                inputId: cap.inputId,
                attemptId: 'att_rev2',
                snapshotId: 'snap2',
                kind: 'awaiting-review',
                data: {},
            },
        });

        const { events } = await readWikiEvents(vaultRoot);
        const reduced = reduceWikiInputs(events).get(cap.inputId);
        expect(reduced?.status).toBe('awaiting-review');
        expect(reduced?.snapshotIds).toEqual(['snap1', 'snap2']);
        expect(reduced?.attempts).toHaveLength(3);
        expect(reduced?.affectedPages).toEqual([{ path: 'concepts/a.md', sha256: 'abc123' }]);
        expect(reduced?.appliedProposalKeys).toEqual(['pk-1']);
        expect(reduced?.staleReviewFlagged).toBe(true);

        const cap2 = await captureWikiInput({ vaultRoot, type: 'url', source: 'https://example.com/second' });
        expect(cap2.status).toBe('received');
        const logMd = renderLogProjection([...reduceWikiInputs((await readWikiEvents(vaultRoot)).events).values()]);
        expect(logMd).toContain(cap.inputId);
        expect(logMd).toContain('[stale-source-review]');
        expect(logMd).not.toContain(secretBody);
    });

    it('tolerates an incomplete trailing line but rejects mid-file corruption', async () => {
        const vaultRoot = tempVault();
        expect((await readWikiEvents(vaultRoot)).events).toEqual([]);
        await captureWikiInput({ vaultRoot, type: 'url', source: 'https://example.com/a' });
        const path = journalPath(vaultRoot);
        const valid = readFileSync(path, 'utf8');

        writeFileSync(path, `${valid}{"version":1,"truncated`);
        const partial = await readWikiEvents(vaultRoot);
        expect(partial.events).toHaveLength(1);
        expect(partial.warnings).toHaveLength(1);

        writeFileSync(path, `{"corrupt": true\n${valid}`);
        await expect(readWikiEvents(vaultRoot)).rejects.toThrow(/corrupt journal record/);
    });
});
