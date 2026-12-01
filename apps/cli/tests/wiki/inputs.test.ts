import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { printInputOutcome, runCapture, runInputShow, runInputsList } from '../../src/wiki/inputs';

const dirs: string[] = [];
function tempVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-cli-inputs-')));
    dirs.push(dir);
    mkdirSync(join(dir, 'content'), { recursive: true });
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('kk wiki capture / inputs / input (CLI)', () => {
    it('captures URL and text durably and queries history via inputs and input <id>', async () => {
        const vault = tempVault();
        const cap = await runCapture({
            cwd: vault,
            env: {},
            type: 'url',
            source: 'https://example.com/post?v=2',
            json: true,
        });
        expect(cap.code).toBe(0);
        const inputId = (cap.payload as { inputId: string }).inputId;

        const list = await runInputsList({ cwd: vault, env: {}, json: true });
        expect(list.code).toBe(0);
        expect((list.payload as { inputs: { inputId: string }[] }).inputs.map((i) => i.inputId)).toEqual([inputId]);

        const show = await runInputShow({ cwd: vault, env: {}, inputId, json: true });
        expect(show.code).toBe(0);

        const badType = await runCapture({ cwd: vault, env: {}, type: 'binary', source: 'x' });
        expect(badType.code).toBe(2);

        const stdinCap = await runCapture({
            cwd: vault,
            env: {},
            type: 'text',
            source: '-',
            readStdin: async () => 'from stdin',
        });
        expect(stdinCap.code).toBe(0);
        const missing = await runInputShow({ cwd: vault, env: {}, inputId: 'in_missing' });
        expect(missing.code).toBe(1);
        const emptyId = await runInputShow({ cwd: vault, env: {}, inputId: '' });
        expect(emptyId.code).toBe(2);

        // Cover printInputOutcome branches
        printInputOutcome(cap, true);
        printInputOutcome(cap, false);
        printInputOutcome(list, false);
        printInputOutcome(show, false);
        printInputOutcome(missing, false);

        // Cover invalid config error handling
        const { writeFileSync } = await import('node:fs');
        writeFileSync(join(vault, 'kk.config.json'), '{ bad');
        expect((await runCapture({ cwd: vault, env: {}, type: 'text', source: 'x' })).code).toBe(1);
        expect((await runInputsList({ cwd: vault, env: {} })).code).toBe(1);
        expect((await runInputShow({ cwd: vault, env: {}, inputId: 'in_1' })).code).toBe(1);
    });
});
