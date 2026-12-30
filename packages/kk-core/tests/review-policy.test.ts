import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    DAILY_REVIEW_MODES,
    DEFAULT_GEMINI_REVIEW_MODEL,
    expandReviewPath,
    pinnedReviewPolicyConflict,
    REVIEW_POLICY_APPROVAL_FILE,
    REVIEW_POLICY_STATE_FILE,
    readPinnedReviewPolicyRevision,
    redactDailyReviewPolicy,
    resolveDailyReviewPolicy,
    reviewPolicyApprovalPath,
    reviewPolicyReapproved,
    writeDailyReviewPolicyState,
} from '../src/index';

function fixture() {
    const dir = mkdtempSync(join(tmpdir(), 'kk-review-policy-'));
    const executable = join(dir, 'reviewer');
    writeFileSync(executable, '#!/bin/sh\nexit 0\n');
    return { dir, executable };
}

describe('resolveDailyReviewPolicy', () => {
    test('defaults to offline human decisions without an executable', () => {
        const policy = resolveDailyReviewPolicy({ env: {} });
        expect(policy).toMatchObject({
            version: 1,
            mode: 'offline',
            adapter: 'offline-decision',
            executable: '',
            model: '',
            limitUsd: 0,
            source: 'default',
            ready: true,
            missing: [],
        });
        expect(policy.revision).toMatch(/^[0-9a-f]{16}$/);
        expect(DAILY_REVIEW_MODES).toEqual(['offline', 'gemini']);
    });

    test('explicit config executable wins over legacy env and validates absolute files', () => {
        const { executable } = fixture();
        const configured = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            visual_review_model: 'local-v1',
            visual_review_limit_usd: 0.05,
            env: { KK_DAILY_VISUAL_REVIEWER: '/legacy/reviewer' },
        });
        expect(configured).toMatchObject({
            mode: 'offline',
            adapter: 'offline-executable',
            executable,
            model: 'local-v1',
            limitUsd: 0.05,
            source: 'config',
            ready: true,
            missing: [],
        });
        const relative = resolveDailyReviewPolicy({
            visual_review_executable: 'reviewer',
            env: {},
        });
        expect(relative.ready).toBe(false);
        expect(relative.missing).toContain('visual_review_executable must be an absolute path');
        const missingFile = resolveDailyReviewPolicy({
            visual_review_executable: '/no/such/reviewer',
            env: {},
        });
        expect(missingFile.ready).toBe(false);
        expect(missingFile.missing).toContain('visual_review_executable does not exist');
    });

    test('legacy env applies to offline mode only and an explicit override carries its own source', () => {
        const { executable } = fixture();
        const legacy = resolveDailyReviewPolicy({
            env: { KK_DAILY_VISUAL_REVIEWER: executable },
        });
        expect(legacy).toMatchObject({
            mode: 'offline',
            adapter: 'offline-executable',
            executable,
            source: 'legacy-env',
            ready: true,
        });
        const explicit = resolveDailyReviewPolicy({
            explicit: true,
            visual_review_executable: executable,
            env: { KK_DAILY_VISUAL_REVIEWER: '/elsewhere' },
        });
        expect(explicit).toMatchObject({ source: 'explicit', executable, mode: 'offline' });
        const badLegacy = resolveDailyReviewPolicy({ env: { KK_DAILY_VISUAL_REVIEWER: 'relative/judge' } });
        expect(badLegacy.ready).toBe(false);
        expect(badLegacy.missing).toContain('visual_review_executable must be an absolute path');
        const negativeLimit = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_limit_usd: -1,
            env: {},
        });
        expect(negativeLimit.ready).toBe(false);
        expect(negativeLimit.missing).toContain('visual_review_limit_usd must be a non-negative number');
        const nonNumericLimit = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_limit_usd: '0.05',
            env: {},
        });
        expect(nonNumericLimit.ready).toBe(false);
    });

    test('gemini requires explicit mode, absolute executable, credential and positive limit', () => {
        const { executable } = fixture();
        const policy = resolveDailyReviewPolicy({
            visual_review_mode: 'gemini',
            visual_review_executable: executable,
            visual_review_limit_usd: 0.05,
            env: { GEMINI_API_KEY: 'secret-value' },
        });
        expect(policy).toMatchObject({
            mode: 'gemini',
            adapter: 'gemini',
            model: DEFAULT_GEMINI_REVIEW_MODEL,
            limitUsd: 0.05,
            source: 'config',
            ready: true,
            missing: [],
        });
        expect(
            resolveDailyReviewPolicy({
                visual_review_mode: 'gemini',
                visual_review_executable: executable,
                visual_review_model: 'gemini-custom',
                visual_review_limit_usd: 1,
                env: { GOOGLE_API_KEY: 'secret' },
            }),
        ).toMatchObject({ model: 'gemini-custom', ready: true });

        const noCredential = resolveDailyReviewPolicy({
            visual_review_mode: 'gemini',
            visual_review_executable: executable,
            visual_review_limit_usd: 0.05,
            env: { KK_DAILY_VISUAL_REVIEWER: '/legacy/reviewer' },
        });
        expect(noCredential.ready).toBe(false);
        expect(noCredential.missing.join(' ')).toContain('GOOGLE_API_KEY or GEMINI_API_KEY');
        expect(noCredential.executable).toBe(executable);

        for (const limit of [0, -2, '0.05']) {
            const invalid = resolveDailyReviewPolicy({
                visual_review_mode: 'gemini',
                visual_review_executable: executable,
                visual_review_limit_usd: limit,
                env: { GEMINI_API_KEY: 'k' },
            });
            expect(invalid.ready).toBe(false);
            expect(invalid.missing.join(' ')).toContain('visual_review_limit_usd');
        }
        const noExecutable = resolveDailyReviewPolicy({
            visual_review_mode: 'gemini',
            visual_review_limit_usd: 0.05,
            env: { GEMINI_API_KEY: 'k' },
        });
        expect(noExecutable.ready).toBe(false);
        expect(noExecutable.missing).toContain('visual_review_executable is required for gemini mode');
    });

    test('an API key alone never infers gemini consent and an invalid mode stays offline', () => {
        const keyOnly = resolveDailyReviewPolicy({ env: { GEMINI_API_KEY: 'secret', GOOGLE_API_KEY: 'secret' } });
        expect(keyOnly.mode).toBe('offline');
        expect(keyOnly.source).toBe('default');
        const invalidMode = resolveDailyReviewPolicy({
            visual_review_mode: 'cloud',
            env: { GEMINI_API_KEY: 'secret' },
        });
        expect(invalidMode.mode).toBe('offline');
        expect(invalidMode.ready).toBe(false);
        expect(invalidMode.missing).toContain("visual_review_mode must be 'offline' or 'gemini'");
    });

    test('revision tracks effective fields, ignores source, and redaction drops the executable path', () => {
        const { executable } = fixture();
        const configured = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            visual_review_model: 'm',
            visual_review_limit_usd: 0.1,
            env: {},
        });
        const legacy = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_model: 'm',
            visual_review_limit_usd: 0.1,
            env: { KK_DAILY_VISUAL_REVIEWER: executable },
        });
        expect(legacy.source).toBe('legacy-env');
        expect(legacy.revision).toBe(configured.revision);
        const changed = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            visual_review_model: 'm2',
            visual_review_limit_usd: 0.1,
            env: {},
        });
        expect(changed.revision).not.toBe(configured.revision);
        const receipt = redactDailyReviewPolicy(configured);
        expect('executable' in receipt).toBe(false);
        expect(receipt).toMatchObject({
            mode: 'offline',
            adapter: 'offline-executable',
            model: 'm',
            limitUsd: 0.1,
            source: 'config',
            ready: true,
            revision: configured.revision,
        });
        expect(redactDailyReviewPolicy(configured).missing).not.toBe(configured.missing);
    });

    test('expandReviewPath handles home-relative and plain config paths', () => {
        expect(expandReviewPath(' ~ ')).toContain('/');
        expect(expandReviewPath('~/bin/reviewer')).toEndWith('/bin/reviewer');
        expect(expandReviewPath('/abs/reviewer')).toBe('/abs/reviewer');
    });
});

describe('review policy pins', () => {
    test('state and schedule-receipt pins detect a changed revision until explicitly approved', () => {
        const { dir, executable } = fixture();
        const policy = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            env: {},
        });
        expect(readPinnedReviewPolicyRevision(dir)).toBeUndefined();
        expect(pinnedReviewPolicyConflict(dir, policy)).toBeUndefined();
        writeDailyReviewPolicyState(dir, policy);
        expect(readPinnedReviewPolicyRevision(dir)).toBe(policy.revision);
        expect(pinnedReviewPolicyConflict(dir, policy)).toBeUndefined();
        const changed = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            visual_review_model: 'changed',
            env: {},
        });
        expect(pinnedReviewPolicyConflict(dir, changed)).toBe(policy.revision);
        expect(reviewPolicyReapproved(dir, changed.revision)).toBe(false);
        writeFileSync(reviewPolicyApprovalPath(dir), JSON.stringify({ revision: changed.revision }));
        expect(reviewPolicyReapproved(dir, changed.revision)).toBe(true);
        expect(pinnedReviewPolicyConflict(dir, changed)).toBeUndefined();
        expect(reviewPolicyApprovalPath(dir)).toEndWith(REVIEW_POLICY_APPROVAL_FILE);
        expect(readFileSync(join(dir, REVIEW_POLICY_STATE_FILE), 'utf8')).toContain(policy.revision);
        writeFileSync(
            join(dir, 'schedule-receipt.json'),
            JSON.stringify({ reviewPolicy: { revision: 'receipt-revision' } }),
        );
        expect(readPinnedReviewPolicyRevision(dir)).toBe('receipt-revision');
        expect(pinnedReviewPolicyConflict(dir, policy)).toBe('receipt-revision');
        expect(pinnedReviewPolicyConflict(dir, changed)).toBeUndefined();
        writeFileSync(reviewPolicyApprovalPath(dir), 'not json');
        expect(reviewPolicyReapproved(dir, changed.revision)).toBe(false);
    });

    test('writing policy state skips a run directory that does not exist yet', () => {
        const { dir, executable } = fixture();
        const policy = resolveDailyReviewPolicy({
            visual_review_mode: 'offline',
            visual_review_executable: executable,
            env: {},
        });
        const missing = join(dir, 'not-created');
        expect(() => writeDailyReviewPolicyState(missing, policy)).not.toThrow();
        expect(existsSync(join(missing, REVIEW_POLICY_STATE_FILE))).toBe(false);
        expect(existsSync(missing)).toBe(false);
    });
});
