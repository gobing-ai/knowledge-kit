import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureWikiInput, readWikiEvents, reduceWikiInputs } from '../src/journal';
import { applyWikiProposal, validateWikiProposal, type WikiProposal } from '../src/proposal';

const dirs: string[] = [];
function tempVault(): { vaultRoot: string; contentDir: string } {
    const vaultRoot = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-proposal-')));
    dirs.push(vaultRoot);
    const contentDir = join(vaultRoot, 'content');
    mkdirSync(contentDir, { recursive: true });
    return { vaultRoot, contentDir };
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('reviewed resumable wiki proposals', () => {
    it('rejects escaping paths, missing provenance, and fabricated human verification', async () => {
        const { vaultRoot, contentDir } = tempVault();
        const bad: WikiProposal = {
            version: 1,
            proposalId: 'prop-bad',
            inputId: 'in_1',
            snapshotId: 'snap_1',
            attemptId: 'att_1',
            createdAt: '2026-11-30T00:00:00Z',
            changes: [
                {
                    path: '../escape.md',
                    preimageSha256: null,
                    content: 'x',
                    sourceLocators: ['s1'],
                },
                {
                    path: 'concepts/unproven.md',
                    preimageSha256: null,
                    content:
                        '---\ntitle: X\ntype: concept\nupdated_at: 2026-11-30\nverified:\n  by: model\n---\n\nbody\n',
                    sourceLocators: [],
                },
            ],
        };
        const res = await validateWikiProposal({ vaultRoot, contentDir, proposal: bad });
        expect(res.valid).toBe(false);
        expect(res.errors.some((e) => e.includes('escapes vault root'))).toBe(true);
        expect(res.errors.some((e) => e.includes('sourceLocators'))).toBe(true);
        expect(res.errors.some((e) => e.includes('verification'))).toBe(true);
    });

    it('rejects without mutating content, applies accepted proposal once, and is idempotent on retry', async () => {
        const { vaultRoot, contentDir } = tempVault();
        const cap = await captureWikiInput({ vaultRoot, type: 'text', source: 'Fact A' });
        const pageContent =
            '---\ntitle: Fact A\ntype: concept\nupdated_at: 2026-11-30\nsources:\n  - snap_a\n---\n\nFact A.\n';

        const prop1: WikiProposal = {
            version: 1,
            proposalId: 'prop-rej',
            inputId: cap.inputId,
            snapshotId: 'snap_a',
            attemptId: cap.attemptId,
            createdAt: '2026-11-30T00:00:00Z',
            changes: [
                {
                    path: 'concepts/fact-a.md',
                    preimageSha256: null,
                    content: pageContent,
                    sourceLocators: ['snap_a#L1'],
                },
            ],
        };
        expect((await validateWikiProposal({ vaultRoot, contentDir, proposal: prop1 })).valid).toBe(true);

        // Reject mutates nothing
        const rejected = await applyWikiProposal({ vaultRoot, contentDir, proposalId: 'prop-rej', reject: true });
        expect(rejected.status).toBe('rejected');
        expect(existsSync(join(contentDir, 'concepts/fact-a.md'))).toBe(false);

        // Accept applies once via guarded recovery seam
        const prop2: WikiProposal = { ...prop1, proposalId: 'prop-acc' };
        expect((await validateWikiProposal({ vaultRoot, contentDir, proposal: prop2 })).valid).toBe(true);
        const applied = await applyWikiProposal({ vaultRoot, contentDir, proposalId: 'prop-acc' });
        expect(applied.status).toBe('applied');
        expect(applied.operationId).toBeDefined();
        expect(readFileSync(join(contentDir, 'concepts/fact-a.md'), 'utf8')).toBe(pageContent);

        // Retry with same proposalKey is idempotent (no duplicate append)
        const retry = await applyWikiProposal({ vaultRoot, contentDir, proposalId: 'prop-acc' });
        expect(retry.status).toBe('already-applied');
        expect(readFileSync(join(contentDir, 'concepts/fact-a.md'), 'utf8')).toBe(pageContent);

        const reduced = reduceWikiInputs((await readWikiEvents(vaultRoot)).events).get(cap.inputId);
        expect(reduced?.status).toBe('completed');
        expect(reduced?.affectedPages).toHaveLength(1);

        // Missing proposal throws
        await expect(applyWikiProposal({ vaultRoot, contentDir, proposalId: 'does-not-exist' })).rejects.toThrow(
            /no validated proposal/,
        );

        // Conflicted preimage records conflict without overwriting
        const propConflict: WikiProposal = {
            ...prop1,
            proposalId: 'prop-conflict',
            changes: [
                {
                    path: 'concepts/fact-b.md',
                    preimageSha256: null,
                    content: '---\ntitle: Fact B\ntype: concept\nupdated_at: 2026-11-30\n---\n\nB.\n',
                    sourceLocators: ['snap_b#L1'],
                },
            ],
        };
        expect((await validateWikiProposal({ vaultRoot, contentDir, proposal: propConflict })).valid).toBe(true);
        // External write before apply causes conflict
        const { writeFileSync } = await import('node:fs');
        writeFileSync(join(contentDir, 'concepts/fact-b.md'), 'human-created\n');
        const conflictRes = await applyWikiProposal({ vaultRoot, contentDir, proposalId: 'prop-conflict' });
        expect(conflictRes.status).toBe('conflicted');
    });
});
