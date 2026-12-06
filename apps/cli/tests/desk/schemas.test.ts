import { describe, expect, it } from 'bun:test';
import {
    DeskCaptureUrlSchema,
    DeskItemPatchSchema,
    DeskOpSchema,
    DeskUndoSchema,
    MAX_DESK_BODY_BYTES,
} from '../../src/desk/schemas';

describe('kk-desk mutation whitelist', () => {
    it('accepts the documented ops and rejects everything else', () => {
        expect(DeskOpSchema.safeParse({ op: 'item.create', title: 't' }).success).toBe(true);
        expect(
            DeskOpSchema.safeParse({ op: 'item.update', id: 'x', patch: { status: 'ready', tags: ['a'] } }).success,
        ).toBe(true);
        expect(DeskOpSchema.safeParse({ op: 'item.archive' }).success).toBe(false);
    });

    it('rejects an unknown key instead of ignoring it', () => {
        // A silently dropped key would let a caller believe a field was written when it was not.
        expect(DeskItemPatchSchema.safeParse({ title: 't', path: '/etc/passwd' }).success).toBe(false);
        expect(DeskUndoSchema.safeParse({ id: 'x', extra: 1 }).success).toBe(false);
        expect(DeskCaptureUrlSchema.safeParse({ url: 'https://e.test', body: 'x' }).success).toBe(false);
    });

    it('enforces value domains', () => {
        expect(DeskItemPatchSchema.safeParse({ status: 'nonsense' }).success).toBe(false);
        expect(DeskUndoSchema.safeParse({ id: 'x', seq: 0 }).success).toBe(false);
        expect(DeskUndoSchema.safeParse({ id: '' }).success).toBe(false);
    });

    it('caps the body budget at half a megabyte', () => {
        expect(MAX_DESK_BODY_BYTES).toBe(512 * 1024);
    });
});
