import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCapture } from '../../src/wiki/inputs';
import { printProposalOutcome, runProposalApply, runProposalValidate } from '../../src/wiki/proposal';

const dirs: string[] = [];
function tempVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-cli-proposal-')));
    dirs.push(dir);
    mkdirSync(join(dir, 'content'), { recursive: true });
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('kk wiki proposal validate / apply (CLI)', () => {
    it('validates a proposal file and applies it through the CLI handlers', async () => {
        const vault = tempVault();
        const cap = await runCapture({ cwd: vault, env: {}, type: 'text', source: 'Source note', json: true });
        const inputId = (cap.payload as { inputId: string }).inputId;
        const attemptId = (cap.payload as { attemptId: string }).attemptId;

        const propFile = join(vault, 'prop.json');
        writeFileSync(
            propFile,
            JSON.stringify({
                version: 1,
                proposalId: 'prop-cli-1',
                inputId,
                snapshotId: 'snap-cli-1',
                attemptId,
                createdAt: '2026-11-30T00:00:00Z',
                changes: [
                    {
                        path: 'concepts/note.md',
                        preimageSha256: null,
                        content: '---\ntitle: Note\ntype: concept\nupdated_at: 2026-11-30\n---\n\nBody.\n',
                        sourceLocators: ['snap-cli-1#L1'],
                    },
                ],
            }),
        );

        const validated = await runProposalValidate({ cwd: vault, env: {}, file: propFile, json: true });
        expect(validated.code).toBe(0);
        const applied = await runProposalApply({ cwd: vault, env: {}, proposalId: 'prop-cli-1', json: true });
        expect(applied.code).toBe(0);

        const missing = await runProposalApply({ cwd: vault, env: {}, proposalId: 'prop-none' });
        expect(missing.code).toBe(1);
        const badFile = await runProposalValidate({ cwd: vault, env: {}, file: join(vault, 'missing.json') });
        expect(badFile.code).toBe(1);

        printProposalOutcome(validated, true);
        printProposalOutcome(validated, false);
        printProposalOutcome(applied, false);
        printProposalOutcome(missing, false);
    });
});
