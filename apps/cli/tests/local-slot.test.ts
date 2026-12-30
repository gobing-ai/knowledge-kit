/**
 * B81 / 0588 — the local-model slot helpers (failure paths first):
 * 1. a voice engine marked `local: false` (gemini) or a video-gen job never needs the slot;
 * 2. an image job is local only for an h3-local provider, an explicit fallback list naming it, or
 *    IMAGE_GEN_PROVIDER=h3-local when no provider is named (`fallback: true` never counts);
 * 3. a bad jobs.protected_start throws naming the setting;
 * 4. mayStart refuses inside the 10-minute quiet window and when the deadline crosses the next start.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import {
    LOCAL_SLOT,
    LOCAL_SLOT_TTL_MS,
    localSlotDir,
    localSlotJobKind,
    localSlotStorePath,
    mayStart,
    needsLocalSlot,
    PROTECTED_QUIET_MS,
    protectedStart,
    renewDailySlot,
    SLOT_POLL_MS,
    takeDailySlot,
    voiceEngineNeedsSlot,
} from '../src/local-slot';

describe('local-slot helpers (0588)', () => {
    it('holds the design constants', () => {
        expect(LOCAL_SLOT).toBe('local-model');
        expect(LOCAL_SLOT_TTL_MS).toBe(60_000);
        expect(PROTECTED_QUIET_MS).toBe(600_000);
        expect(SLOT_POLL_MS).toBe(5_000);
    });

    it('needsLocalSlot follows the voice engine, image provider/fallback and env rules', () => {
        expect(needsLocalSlot('video-gen', null, undefined, {})).toBe(false);
        expect(needsLocalSlot('voice', 'gemini', undefined, {})).toBe(false);
        expect(needsLocalSlot('voice', 'omnivoice', undefined, {})).toBe(true);
        expect(needsLocalSlot('voice', 'voicebox', undefined, {})).toBe(true);
        expect(needsLocalSlot('image', 'cover', { provider: 'h3-local' }, {})).toBe(true);
        expect(needsLocalSlot('image', 'cover', { provider: 'minimax', fallback: ['google', 'h3-local'] }, {})).toBe(
            true,
        );
        expect(needsLocalSlot('image', 'cover', { provider: 'minimax', fallback: true }, {})).toBe(false);
        expect(needsLocalSlot('image', 'cover', { provider: 'minimax' }, {})).toBe(false);
        expect(needsLocalSlot('image', 'cover', {}, { IMAGE_GEN_PROVIDER: 'h3-local' })).toBe(true);
        // A named provider beats the env fallback.
        expect(needsLocalSlot('image', 'cover', { provider: 'minimax' }, { IMAGE_GEN_PROVIDER: 'h3-local' })).toBe(
            false,
        );
    });

    it('protectedStart defaults to 04:30 and refuses a bad jobs.protected_start', () => {
        expect(protectedStart({})).toEqual({ hour: 4, minute: 30 });
        expect(protectedStart({ jobs: { protected_start: '04:45' } })).toEqual({ hour: 4, minute: 45 });
        expect(() => protectedStart({ jobs: { protected_start: '4:45' } })).toThrow(/jobs\.protected_start/);
        expect(() => protectedStart({ jobs: { protected_start: '24:00' } })).toThrow(/jobs\.protected_start/);
        expect(() => protectedStart({ jobs: { protected_start: '04:60' } })).toThrow(/jobs\.protected_start/);
        expect(() => protectedStart({ jobs: { protected_start: 430 } })).toThrow(/jobs\.protected_start/);
    });

    it('mayStart respects the quiet window and the next protected start', () => {
        const start = { hour: 4, minute: 30 };
        const at = (h: number, m: number) => new Date(2026, 11, 29, h, m, 0, 0).getTime();
        const twoHours = 7_200_000;
        // 02:30 + 2 h ends exactly at 04:30 → allowed; one minute later does not fit.
        expect(mayStart(at(2, 30), twoHours, start)).toBe(true);
        expect(mayStart(at(2, 31), twoHours, start)).toBe(false);
        // Inside the 10-minute quiet window after 04:30 → refused; after it, before the next 04:30 tomorrow.
        expect(mayStart(at(4, 30), twoHours, start)).toBe(false);
        expect(mayStart(at(4, 39), twoHours, start)).toBe(false);
        expect(mayStart(at(4, 40), twoHours, start)).toBe(true);
        expect(mayStart(at(20, 0), twoHours, start)).toBe(true);
        expect(mayStart(at(23, 0), twoHours, start)).toBe(true);
        expect(mayStart(at(23, 0), 6 * 3_600_000, start)).toBe(false);
    });

    it('resolves the slot store from the configured absolute works_dir or the fallback', () => {
        expect(localSlotDir({ works_dir: '/tmp/abs-works' }, '/fallback')).toBe('/tmp/abs-works');
        expect(localSlotDir({ works_dir: 'relative/works' }, '/fallback')).toBe('/fallback');
        expect(localSlotDir({}, '/fallback')).toBe('/fallback');
        expect(localSlotStorePath({ works_dir: '/tmp/abs-works' }, '/fallback')).toBe('/tmp/abs-works/kk.db');
        expect(localSlotJobKind('voice-123')).toBe('voice');
        expect(localSlotJobKind('image-123')).toBe('image');
        expect(localSlotJobKind('vg-123')).toBeUndefined();
        expect(localSlotJobKind('daily:20261113')).toBeUndefined();
    });
});

describe('takeDailySlot (0588 R4)', () => {
    const dirs: string[] = [];
    afterAll(() => {
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    });

    it('takes, renews and releases the slot, cancels a job holder, and warns on a failing store', async () => {
        const works = mkdtempSync(join(tmpdir(), 'kk-daily-slot-'));
        dirs.push(works);
        expect(voiceEngineNeedsSlot('gemini')).toBe(false);
        expect(voiceEngineNeedsSlot('omnivoice')).toBe(true);

        const store = await openStore({ path: join(works, 'kk.db') });
        // A live job holder row: takeDailySlot cancels it, releases its claim and acquires.
        await store.externalJobs.elect({
            key: 'agent:holder',
            jobId: 'voice-holder',
            kind: 'voice',
            requestPath: join(works, 'req.json'),
            requestHash: 'sha256:h',
            outputPath: join(works, 'out.json'),
            worksRoot: works,
            supervisorToken: 'tok',
            deadlineAt: Date.now() + 60_000,
            now: Date.now(),
        });
        await store.locks.acquire(LOCAL_SLOT, 'voice-holder', LOCAL_SLOT_TTL_MS, Date.now());
        const warnings: string[] = [];
        const handle = await takeDailySlot({
            config: { works_dir: works },
            worksDir: works,
            owner: 'daily:run-1',
            warn: (message) => warnings.push(message),
        });
        expect(handle, warnings.join(' | ')).not.toBeNull();
        expect(await renewDailySlot(store, 'daily:run-1', () => Date.now())).toBe(true);
        expect((await store.locks.current(LOCAL_SLOT))?.ownerRun).toBe('daily:run-1');
        const holder = await store.externalJobs.findByJobId('voice-holder');
        expect(holder?.state).toBe('failed');
        await handle?.release();
        expect(await store.locks.current(LOCAL_SLOT)).toBeUndefined();

        // A daily holder left in place: a second attempt keeps trying then warns and returns null.
        await store.locks.acquire(LOCAL_SLOT, 'daily:other', LOCAL_SLOT_TTL_MS, Date.now());
        const blockedWarnings: string[] = [];
        const blocked = await takeDailySlot({
            config: { works_dir: works },
            worksDir: works,
            owner: 'daily:run-2',
            warn: (message) => blockedWarnings.push(message),
        });
        expect(blocked).toBeNull();
        expect(blockedWarnings.join(' ')).toContain('could not be taken');
        await store.locks.release(LOCAL_SLOT, 'daily:other');
        await store.close();

        // A failing store only warns.
        const broken: string[] = [];
        expect(
            await takeDailySlot({
                config: { works_dir: '/dev/null/not-a-dir' },
                worksDir: works,
                owner: 'daily:run-3',
                warn: (message) => broken.push(message),
            }),
        ).toBeNull();
        expect(broken.join(' ')).toContain('unavailable');
    });
});
