/**
 * Daily news visual-review policy (`workflows.kk-news-generate.visual_review_*`).
 *
 * One typed resolution shared by the CLI launch and direct-generation ingresses. The review stage
 * script consumes the written state file (`REVIEW_POLICY_STATE_FILE`), so an installed plugin copy
 * needs no workspace-package resolution. Receipts carry only the redacted policy (`DailyReviewPolicyReceipt`).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

/** Supported visual-review mode: offline human decisions or gemini review. */
export type DailyReviewMode = 'offline' | 'gemini';
/** Origin of the resolved visual-review policy: config, legacy env, default, or explicit operator input. */
export type DailyReviewPolicySource = 'config' | 'legacy-env' | 'default' | 'explicit';
/** Concrete adapter selected by the effective policy. */
export type DailyReviewAdapter = 'offline-decision' | 'offline-executable' | 'gemini';

/** All valid `visual_review_mode` values. */
export const DAILY_REVIEW_MODES: readonly DailyReviewMode[] = ['offline', 'gemini'];
/** Default model used when gemini mode sets no explicit `visual_review_model`. */
export const DEFAULT_GEMINI_REVIEW_MODEL = 'gemini-3.1-flash-lite';
/** Run-level resolved effective policy; internal handoff, never a public receipt. */
export const REVIEW_POLICY_STATE_FILE = '.review-policy.json';
/** Operator marker for an explicit change from the pinned policy revision. */
export const REVIEW_POLICY_APPROVAL_FILE = 'review-policy-approval.json';

/** Raw config fields read from `workflows.kk-news-generate.visual_review_*`. */
export interface DailyReviewPolicyConfig {
    visual_review_mode?: unknown;
    visual_review_executable?: unknown;
    visual_review_model?: unknown;
    visual_review_limit_usd?: unknown;
}

/** Environment keys consulted for the legacy reviewer path and gemini credentials. */
export interface DailyReviewPolicyEnv {
    [key: string]: string | undefined;
    KK_DAILY_VISUAL_REVIEWER?: string | undefined;
    GOOGLE_API_KEY?: string | undefined;
    GEMINI_API_KEY?: string | undefined;
}

/** Policy resolution input: raw config fields plus explicit flag and env override. */
export interface ResolveDailyReviewPolicyInput extends DailyReviewPolicyConfig {
    /** Explicit operator argument or legacy reviewer executable (offline mode). */
    explicit?: boolean;
    env?: DailyReviewPolicyEnv;
}

/** Resolved effective visual-review policy with readiness, missing requirements and pinned revision. */
export interface DailyReviewPolicy {
    version: 1;
    mode: DailyReviewMode;
    adapter: DailyReviewAdapter;
    /** Absolute executable path ('' for offline human decisions). Nonsecret; omitted from receipts. */
    executable: string;
    model: string;
    limitUsd: number;
    source: DailyReviewPolicySource;
    ready: boolean;
    missing: string[];
    revision: string;
}

/** Redacted effective policy pinned in launch and review receipts. */
export type DailyReviewPolicyReceipt = Omit<DailyReviewPolicy, 'executable'>;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function executableFile(path: string): boolean {
    try {
        return isAbsolute(path) && statSync(path).isFile();
    } catch {
        return false;
    }
}

function revisionOf(policy: Omit<DailyReviewPolicy, 'revision' | 'ready' | 'missing' | 'source'>): string {
    return createHash('sha256')
        .update(
            JSON.stringify([
                policy.version,
                policy.mode,
                policy.adapter,
                policy.executable,
                policy.model,
                policy.limitUsd,
            ]),
        )
        .digest('hex')
        .slice(0, 16);
}

/** Resolve and validate the effective visual-review policy from config, env and explicit input. */
export function resolveDailyReviewPolicy(input: ResolveDailyReviewPolicyInput = {}): DailyReviewPolicy {
    const env = input.env ?? {};
    const missing: string[] = [];
    const rawMode = text(input.visual_review_mode);
    let mode: DailyReviewMode = 'offline';
    if (rawMode === 'gemini') mode = 'gemini';
    else if (rawMode !== '' && rawMode !== 'offline') {
        missing.push("visual_review_mode must be 'offline' or 'gemini'");
    }

    let executable = expandReviewPath(text(input.visual_review_executable));
    let source: DailyReviewPolicySource;
    if (input.explicit === true) {
        source = 'explicit';
    } else if (mode === 'gemini') {
        source = 'config';
    } else if (executable !== '') {
        source = 'config';
    } else {
        const legacy = expandReviewPath(text(env.KK_DAILY_VISUAL_REVIEWER));
        executable = legacy;
        source = legacy !== '' ? 'legacy-env' : 'default';
    }

    if (executable !== '') {
        if (!isAbsolute(executable)) missing.push('visual_review_executable must be an absolute path');
        else if (!executableFile(executable)) missing.push('visual_review_executable does not exist');
    } else if (mode === 'gemini') {
        missing.push('visual_review_executable is required for gemini mode');
    }

    let model = text(input.visual_review_model);
    if (mode === 'gemini' && model === '') model = DEFAULT_GEMINI_REVIEW_MODEL;

    const rawLimit = input.visual_review_limit_usd;
    const numericLimit = typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? rawLimit : undefined;
    let limitUsd = 0;
    if (mode === 'gemini') {
        if (numericLimit === undefined || numericLimit <= 0) {
            missing.push('visual_review_limit_usd must be a positive number for gemini mode');
        } else limitUsd = numericLimit;
    } else if (rawLimit === undefined || (numericLimit !== undefined && numericLimit >= 0)) {
        limitUsd = numericLimit ?? 0;
    } else {
        missing.push('visual_review_limit_usd must be a non-negative number');
    }

    if (mode === 'gemini') {
        const credential = text(env.GOOGLE_API_KEY) || text(env.GEMINI_API_KEY);
        if (credential === '') missing.push('google credential GOOGLE_API_KEY or GEMINI_API_KEY is required');
    }

    const adapter: DailyReviewAdapter =
        mode === 'gemini' ? 'gemini' : executable !== '' ? 'offline-executable' : 'offline-decision';
    const identity = { version: 1 as const, mode, adapter, executable, model, limitUsd };
    return {
        ...identity,
        source,
        ready: missing.length === 0,
        missing,
        revision: revisionOf(identity),
    };
}

/** Drop the executable path before a policy enters a receipt or report. */
export function redactDailyReviewPolicy(policy: DailyReviewPolicy): DailyReviewPolicyReceipt {
    return {
        version: policy.version,
        mode: policy.mode,
        adapter: policy.adapter,
        model: policy.model,
        limitUsd: policy.limitUsd,
        source: policy.source,
        ready: policy.ready,
        missing: [...policy.missing],
        revision: policy.revision,
    };
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readRecord(path: string): JsonObject | null {
    if (!existsSync(path)) return null;
    try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
        return isObject(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/**
 * Write the resolved effective policy for stages and direct recovery inside this run directory.
 *
 * A verb invoked against a run directory that does not exist yet (for example a check whose input
 * is missing) has no run to pin; skipping the write avoids ENOENT while every real run still
 * records its policy before stages execute.
 */
export function writeDailyReviewPolicyState(workDir: string, policy: DailyReviewPolicy): void {
    if (!existsSync(workDir)) return;
    writeFileSync(join(workDir, REVIEW_POLICY_STATE_FILE), `${JSON.stringify(policy, null, 2)}\n`);
}

/** Revision pinned by an existing launch receipt or direct-generation policy state. */
export function readPinnedReviewPolicyRevision(workDir: string): string | undefined {
    const receipt = readRecord(join(workDir, 'schedule-receipt.json'));
    const receiptPolicy = receipt !== null && isObject(receipt.reviewPolicy) ? receipt.reviewPolicy : null;
    if (receiptPolicy !== null && typeof receiptPolicy.revision === 'string' && receiptPolicy.revision !== '') {
        return receiptPolicy.revision;
    }
    const state = readRecord(join(workDir, REVIEW_POLICY_STATE_FILE));
    if (state !== null && typeof state.revision === 'string' && state.revision !== '') return state.revision;
    return undefined;
}

/** Explicit reapproval marker for a changed pinned policy revision. */
export function reviewPolicyReapproved(workDir: string, revision: string): boolean {
    const approval = readRecord(join(workDir, REVIEW_POLICY_APPROVAL_FILE));
    return approval !== null && approval.revision === revision;
}

/**
 * Pinned revision a run refuses to change without explicit reapproval, or undefined when the run
 * carries no pin, matches `policy.revision`, or the operator placed the approval marker.
 */
export function pinnedReviewPolicyConflict(
    workDir: string,
    policy: Pick<DailyReviewPolicy, 'revision'>,
): string | undefined {
    const pinned = readPinnedReviewPolicyRevision(workDir);
    if (pinned === undefined || pinned === policy.revision) return undefined;
    if (reviewPolicyReapproved(workDir, policy.revision)) return undefined;
    return pinned;
}

/** Approval marker path named in a refusal so the operator knows the explicit reapproval action. */
export function reviewPolicyApprovalPath(workDir: string): string {
    return join(workDir, REVIEW_POLICY_APPROVAL_FILE);
}

/** Home expansion for a config-supplied executable path (mirrors the CLI's config convention). */
export function expandReviewPath(value: string): string {
    const trimmed = value.trim();
    if (trimmed === '~') return homedir();
    if (trimmed.startsWith('~/')) return join(homedir(), trimmed.slice(2));
    return trimmed;
}
