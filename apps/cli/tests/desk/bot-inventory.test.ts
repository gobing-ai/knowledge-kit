/** G867 R2 — the CLI-backed bot inventory the Board catalog reads. */
import { describe, expect, it } from 'bun:test';
import { readBotInventory } from '../../src/desk/bot-inventory';

function runner(answer: { exitCode: number; stdout: string; stderr: string } | Error, calls: string[][] = []) {
    return {
        calls,
        executor: {
            run: async (input: { command: string; args: string[] }) => {
                calls.push([input.command, ...input.args]);
                if (answer instanceof Error) throw answer;
                return answer;
            },
        },
    };
}

describe('readBotInventory', () => {
    it('reads `kk bot list --json` and returns the inventory', async () => {
        const fake = runner({
            exitCode: 0,
            stdout: JSON.stringify({
                bots: [
                    {
                        name: 'xhs',
                        state: 'cached',
                        defaultUrl: null,
                        metadata: null,
                        lastLoginAt: null,
                        expiresAt: null,
                        identity: null,
                    },
                ],
            }),
            stderr: '',
        });
        const bots = await readBotInventory({ executor: fake.executor, bin: 'kk-test' });
        expect(bots.map((bot) => bot.name)).toEqual(['xhs']);
        expect(fake.calls[0]).toEqual(['kk-test', 'bot', 'list', '--json']);
    });

    it('degrades to an empty inventory on a refusal, bad JSON or a thrown spawn', async () => {
        expect(
            await readBotInventory({ executor: runner({ exitCode: 1, stdout: '', stderr: 'boom' }).executor }),
        ).toEqual([]);
        expect(
            await readBotInventory({ executor: runner({ exitCode: 0, stdout: 'not json', stderr: '' }).executor }),
        ).toEqual([]);
        expect(await readBotInventory({ executor: runner(new Error('ENOENT')).executor })).toEqual([]);
        // A payload without a `bots` array is empty rather than a throw.
        expect(
            await readBotInventory({ executor: runner({ exitCode: 0, stdout: '{"other":1}', stderr: '' }).executor }),
        ).toEqual([]);
    });
});
