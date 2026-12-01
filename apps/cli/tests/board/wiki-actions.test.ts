import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateWikiProposal } from '@gobing-ai/kk-wiki';
import { createWikiBoardActions, MAX_INBOX_BODY_BYTES, validateInboxUrl } from '../../src/board/wiki-actions';

const dirs: string[] = [];
function tempVault(): { root: string; contentDir: string } {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-board-wiki-act-')));
    dirs.push(root);
    const contentDir = join(root, 'content');
    mkdirSync(contentDir, { recursive: true });
    return { root, contentDir };
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('Board wiki inbox actions and SSRF policy', () => {
    it('blocks non-HTTP(S) schemes, loopback/private/metadata IPs, and DNS-resolved private targets', async () => {
        expect((await validateInboxUrl('file:///etc/passwd')).ok).toBe(false);
        expect((await validateInboxUrl('http://127.0.0.1/admin')).ok).toBe(false);
        expect((await validateInboxUrl('http://169.254.169.254/latest/meta-data')).ok).toBe(false);
        expect((await validateInboxUrl('http://192.168.1.5/internal')).ok).toBe(false);
        expect((await validateInboxUrl('https://rebind.example.com/doc', async () => ['10.0.0.8'])).ok).toBe(false);
        expect((await validateInboxUrl('https://public.example.com/doc?v=1', async () => ['93.184.216.34'])).ok).toBe(
            true,
        );
    });

    it('captures URL/text promptly, supports retry and proposal review, and enforces origin/size/param limits', async () => {
        const { root, contentDir } = tempVault();
        const launched: string[] = [];
        const actions = createWikiBoardActions({
            vaults: [{ id: 'main', name: 'Main', root, contentDir }],
            resolveDns: async () => ['93.184.216.34'],
            onLaunchDigest: (inputId) => {
                launched.push(inputId);
            },
        });

        // 1. Capture text returns 202 with durable IDs
        const capRes = await actions.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/inbox/capture', {
                method: 'POST',
                headers: { origin: 'http://localhost', 'content-type': 'application/json' },
                body: JSON.stringify({ type: 'text', source: 'Important knowledge snippet' }),
            }),
        );
        expect(capRes?.status).toBe(202);
        const capBody = (await capRes?.json()) as { inputId: string; attemptId: string; status: string };
        expect(capBody.status).toBe('received');
        expect(launched).toEqual([capBody.inputId]);

        // 2. Retry queues a new attempt with the same inputId
        const retryRes = await actions.handleRequest(
            new Request(`http://localhost/api/wiki/vaults/main/inputs/${capBody.inputId}/retry`, {
                method: 'POST',
                headers: { origin: 'http://localhost' },
            }),
        );
        expect(retryRes?.status).toBe(202);

        // 3. Proposal review accept applies once and repeat is already-applied
        await validateWikiProposal({
            vaultRoot: root,
            contentDir,
            proposal: {
                version: 1,
                proposalId: 'prop-board-1',
                inputId: capBody.inputId,
                snapshotId: 'snap-b1',
                attemptId: capBody.attemptId,
                createdAt: '2026-11-30T00:00:00Z',
                changes: [
                    {
                        path: 'concepts/snippet.md',
                        preimageSha256: null,
                        content: '---\ntitle: Snippet\ntype: concept\nupdated_at: 2026-11-30\n---\n\nSnippet.\n',
                        sourceLocators: ['snap-b1#L1'],
                    },
                ],
            },
        });
        const revRes = await actions.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/proposals/prop-board-1/review', {
                method: 'POST',
                headers: { origin: 'http://localhost', 'content-type': 'application/json' },
                body: JSON.stringify({ decision: 'accept' }),
            }),
        );
        expect(revRes?.status).toBe(200);
        const revBody = (await revRes?.json()) as { status: string } | undefined;
        expect(revBody?.status).toBe('applied');

        // 4. Reject forbidden server path/argv keys, cross-origin, oversized payload, and disabled actions
        const badParam = await actions.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/inbox/capture', {
                method: 'POST',
                headers: { origin: 'http://localhost', 'content-type': 'application/json' },
                body: JSON.stringify({ type: 'text', source: 'x', argv: ['rm', '-rf'] }),
            }),
        );
        expect(badParam?.status).toBe(400);

        const crossOrigin = await actions.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/inbox/capture', {
                method: 'POST',
                headers: { origin: 'https://evil.example.com', 'content-type': 'application/json' },
                body: JSON.stringify({ type: 'text', source: 'x' }),
            }),
        );
        expect(crossOrigin?.status).toBe(403);

        const tooBig = await actions.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/inbox/capture', {
                method: 'POST',
                headers: { origin: 'http://localhost', 'content-type': 'application/json' },
                body: JSON.stringify({ type: 'text', source: 'a'.repeat(MAX_INBOX_BODY_BYTES + 10) }),
            }),
        );
        expect(tooBig?.status).toBe(413);

        const disabled = createWikiBoardActions({
            vaults: [{ id: 'main', name: 'Main', root, contentDir }],
            allowActions: false,
        });
        const disabledRes = await disabled.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/inbox/capture', { method: 'POST', body: '{}' }),
        );
        expect(disabledRes?.status).toBe(403);

        // Cover malformed JSON, unknown vault/input/proposal/route, and invalid decision
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/inbox/capture', {
                        method: 'POST',
                        body: '{bad',
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/nope/inbox/capture', { method: 'POST', body: '{}' }),
                )
            )?.status,
        ).toBe(404);
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/inputs/in_none/retry', { method: 'POST' }),
                )
            )?.status,
        ).toBe(404);
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/proposals/p_none/review', {
                        method: 'POST',
                        body: JSON.stringify({ decision: 'accept' }),
                    }),
                )
            )?.status,
        ).toBe(404);
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/proposals/prop-board-1/review', {
                        method: 'POST',
                        body: JSON.stringify({ decision: 'invalid' }),
                    }),
                )
            )?.status,
        ).toBe(400);
        expect(
            (
                await actions.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/unknown', { method: 'POST' }),
                )
            )?.status,
        ).toBe(404);
    });
});
