import { describe, expect, test } from 'bun:test';

describe('mermaid-browser-entry', () => {
    test('installs the pinned mermaid browser API on globalThis', async () => {
        await import('../src/mermaid-browser-entry');
        const host = globalThis as unknown as {
            mermaid?: { initialize?: unknown; parse?: unknown; render?: unknown };
        };
        expect(typeof host.mermaid?.initialize).toBe('function');
        expect(typeof host.mermaid?.parse).toBe('function');
        expect(typeof host.mermaid?.render).toBe('function');
    });
});
