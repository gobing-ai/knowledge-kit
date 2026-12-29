/** Local review only. A provider result, an OCR scan or process success cannot approve art. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { archiveReview, rejectedArtwork } from './daily-artwork-cache.ts';
import { reviewDecisionKey } from './daily-review-ledger.ts';

const groups = { cover: '23-cover', cards: '25-xhs', inline: '22-article/illustrations' };
type Group = keyof typeof groups;
type Data = Record<string, unknown>;
export interface ReviewLayer {
    key: string;
    path: string;
    context: Data;
}
type PolicyMode = 'offline' | 'gemini';
type PolicySource = 'config' | 'legacy-env' | 'default' | 'explicit';
type PolicyAdapter = 'offline-decision' | 'offline-executable' | 'gemini';
interface ReviewPolicy {
    version: 1;
    mode: PolicyMode;
    adapter: PolicyAdapter;
    executable: string;
    model: string;
    limitUsd: number;
    source: PolicySource;
    ready: boolean;
    missing: string[];
    revision: string;
}
type PolicyReceipt = Omit<ReviewPolicy, 'executable'>;
const STATE_FILE = '.review-policy.json';
const APPROVAL_FILE = 'review-policy-approval.json';
const GEMINI_MODEL = 'gemini-3.1-flash-lite';
const UNKNOWN_REVIEW_USAGE = { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' };
interface Inventory {
    version: 1;
    date: string;
    group: Group;
    layers: ReviewLayer[];
    bindings: Record<string, string>;
    reviewPolicy?: PolicyReceipt;
}
interface Report {
    group: Group;
    required: boolean;
    accepted: boolean;
    reason: string;
    files: Record<string, string>;
    paths: string[];
    reviewPolicy?: PolicyReceipt;
}
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const bytes = (path: string) => {
    try {
        return sha(readFileSync(path));
    } catch {
        return '';
    }
};
const parse = (raw: string): Data | null => {
    try {
        const value = JSON.parse(raw);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
        return null;
    }
};
function load(path: string) {
    try {
        return parse(readFileSync(path, 'utf8'));
    } catch {
        return null;
    }
}
function put(path: string, data: unknown) {
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, path);
}
const root = (dir: string, group: Group) => resolve(dir, groups[group], 'review');
const rawChecks = ['pseudo-text', 'quantity', 'unintended-marks', 'source-fidelity'];
const finalChecks = ['clipping', 'overlap', 'readable-authorized-type', 'role', 'deck-coherence'];
const nonempty = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const existingFile = (path: string) => {
    try {
        return isAbsolute(path) && statSync(path).isFile();
    } catch {
        return false;
    }
};
const credentialAvailable = () => text(process.env.GOOGLE_API_KEY) !== '' || text(process.env.GEMINI_API_KEY) !== '';

function policyRevision(policy: Omit<ReviewPolicy, 'source' | 'ready' | 'missing' | 'revision'>): string {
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

function validatePolicy(policy: Omit<ReviewPolicy, 'version' | 'ready' | 'missing' | 'revision'>): ReviewPolicy {
    const missing: string[] = [];
    if (policy.executable !== '') {
        if (!isAbsolute(policy.executable)) missing.push('visual_review_executable must be an absolute path');
        else if (!existingFile(policy.executable)) missing.push('visual_review_executable does not exist');
    } else if (policy.mode === 'gemini') {
        missing.push('visual_review_executable is required for gemini mode');
    }
    if (policy.mode === 'gemini') {
        if (!(Number.isFinite(policy.limitUsd) && policy.limitUsd > 0))
            missing.push('visual_review_limit_usd must be a positive number for gemini mode');
        if (!credentialAvailable()) missing.push('google credential GOOGLE_API_KEY or GEMINI_API_KEY is required');
    } else if (!(Number.isFinite(policy.limitUsd) && policy.limitUsd >= 0)) {
        missing.push('visual_review_limit_usd must be a non-negative number');
    }
    const base = { version: 1 as const, ...policy };
    return {
        ...base,
        ready: missing.length === 0,
        missing,
        revision: policyRevision(base),
    };
}

function offlinePolicy(executable: string, source: PolicySource): ReviewPolicy {
    const path = executable.trim();
    return validatePolicy({
        mode: 'offline',
        adapter: path !== '' ? 'offline-executable' : 'offline-decision',
        executable: path,
        model: '',
        limitUsd: 0,
        source,
    });
}

function statePolicy(dir: string): ReviewPolicy | undefined {
    const state = load(join(dir, STATE_FILE));
    if (state === null) return undefined;
    const mode = state.mode === 'gemini' ? 'gemini' : state.mode === 'offline' ? 'offline' : undefined;
    if (mode === undefined) return undefined;
    const executable = text(state.executable);
    const model = text(state.model) || (mode === 'gemini' ? GEMINI_MODEL : '');
    const limitUsd = typeof state.limitUsd === 'number' && Number.isFinite(state.limitUsd) ? state.limitUsd : 0;
    const rawSource = state.source;
    const source: PolicySource =
        rawSource === 'legacy-env' || rawSource === 'default' || rawSource === 'explicit' ? rawSource : 'config';
    return validatePolicy({
        mode,
        adapter: mode === 'gemini' ? 'gemini' : executable !== '' ? 'offline-executable' : 'offline-decision',
        executable,
        model,
        limitUsd,
        source,
    });
}

function resolveReviewPolicy(dir: string, explicitReviewer?: string): ReviewPolicy {
    if (explicitReviewer !== undefined) return offlinePolicy(explicitReviewer, 'explicit');
    const state = statePolicy(dir);
    if (state !== undefined) return state;
    const legacy = text(process.env.KK_DAILY_VISUAL_REVIEWER);
    return offlinePolicy(legacy, legacy !== '' ? 'legacy-env' : 'default');
}

function redactPolicy(policy: ReviewPolicy): PolicyReceipt {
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

function approvalRevision(dir: string): string | undefined {
    const approval = load(join(dir, APPROVAL_FILE));
    return approval !== null && typeof approval.revision === 'string' ? approval.revision : undefined;
}

function runPinnedRevision(dir: string): string | undefined {
    const receipt = load(join(dir, 'schedule-receipt.json'));
    const policy = receipt !== null && typeof receipt.reviewPolicy === 'object' ? receipt.reviewPolicy : null;
    if (policy !== null && typeof (policy as Data).revision === 'string' && (policy as Data).revision !== '')
        return (policy as Data).revision as string;
    const state = load(join(dir, STATE_FILE));
    return state !== null && typeof state.revision === 'string' && state.revision !== '' ? state.revision : undefined;
}

function policyRefused(
    dir: string,
    inventoryRevision: string | undefined,
    policy: ReviewPolicy,
    explicit: boolean,
): boolean {
    if (explicit) return false;
    if (approvalRevision(dir) === policy.revision) return false;
    if (inventoryRevision !== undefined && inventoryRevision !== policy.revision) return true;
    const pinned = runPinnedRevision(dir);
    return pinned !== undefined && pinned !== policy.revision;
}

function refusedReport(dir: string, date: string, group: Group, receipt: PolicyReceipt): Report {
    return {
        ...inspectArtwork(dir, date, group),
        accepted: false,
        reason: 'policy-changed',
        files: {},
        paths: [],
        reviewPolicy: receipt,
    };
}

function valid(decision: Data | null, digest: string, checks: string[]) {
    if (!decision || decision.inputDigest !== digest || !nonempty(decision.reviewer) || !nonempty(decision.version))
        return false;
    const rows = decision.checks;
    if (!Array.isArray(rows) || rows.length !== checks.length) return false;
    for (const name of checks) {
        const row = rows.find((item) => item?.name === name);
        if (!row || !['pass', 'fail'].includes(row.result) || !nonempty(row.observed) || !nonempty(row.reason))
            return false;
        const r = row.region;
        if (
            !Array.isArray(r) ||
            r.length !== 4 ||
            !r.every(Number.isFinite) ||
            r[0] < 0 ||
            r[1] < 0 ||
            r[2] <= 0 ||
            r[3] <= 0 ||
            r[0] + r[2] > 1 ||
            r[1] + r[3] > 1
        )
            return false;
    }
    return decision.outcome === (rows.some((row) => row.result === 'fail') ? 'rejected' : 'accepted');
}

function evaluate(dir: string, folder: string, inventory: Inventory, layer: ReviewLayer, policy: ReviewPolicy) {
    const prefix = join(folder, layer.key);
    const checks = layer.key.endsWith('raw') ? rawChecks : finalChecks;
    const path = resolve(layer.path);
    const request = {
        version: 1,
        date: inventory.date,
        group: inventory.group,
        key: layer.key,
        path,
        sha256: bytes(path),
        context: layer.context,
        checks,
        bindings: inventory.bindings,
        reviewPolicy: inventory.reviewPolicy,
    };
    const decisionKey = reviewDecisionKey(request);
    const signed = { ...request, decisionKey };
    const inputDigest = sha(JSON.stringify(signed));
    const payload = { ...signed, inputDigest };
    put(`${prefix}.request.json`, payload);
    const receipt = `${prefix}.receipt.json`;
    const prior = load(receipt);
    const human = `${prefix}.decision.json`;
    const reviewer = policy.ready ? policy.executable : '';
    const receiptPolicy = inventory.reviewPolicy ?? redactPolicy(policy);
    let decision: Data | null = null;
    let reason = policy.ready ? 'reviewer-unavailable' : 'review-policy-not-ready';
    if (!request.sha256) reason = 'missing-image';
    else if (existsSync(human)) {
        decision = load(human);
        reason = 'invalid-or-stale-decision';
    } else if (valid(prior, inputDigest, checks) && prior?.decisionKey === decisionKey) return;
    else if (reviewer && isAbsolute(reviewer)) {
        const result = spawnSync(reviewer, [], {
            input: JSON.stringify(payload),
            encoding: 'utf8',
            // MLX 7B review takes ~90s warm, several minutes under load; the reviewer client also
            // reads this env for its socket timeout. Keep both well above the daemon's worst case.
            timeout: 600_000,
            killSignal: 'SIGKILL',
            maxBuffer: 65536,
            env: {
                ...process.env,
                KK_VISUAL_REVIEWER_CLIENT_TIMEOUT: '560',
                KK_REVIEW_POLICY_STATE: join(dir, STATE_FILE),
            },
        });
        if (result.status === 0) {
            decision = parse(result.stdout);
            const pendingReason = text(decision?.reason);
            reason = decision?.outcome === 'pending' && pendingReason !== '' ? pendingReason : 'ambiguous-or-malformed';
        }
    }
    const unchanged = bytes(path) === request.sha256;
    const acceptedResponse = valid(decision, inputDigest, checks) && unchanged;
    if (acceptedResponse && decision) archiveReview(dirname(folder), layer.context.artwork, payload, decision);
    if (!unchanged) reason = 'image-changed-during-review';
    const decisionUsage =
        decision !== null &&
        typeof decision.usage === 'object' &&
        decision.usage !== null &&
        !Array.isArray(decision.usage)
            ? decision.usage
            : undefined;
    put(receipt, {
        ...(acceptedResponse
            ? decision
            : {
                  outcome: 'pending',
                  reason,
                  reviewer: typeof decision?.reviewer === 'string' ? decision.reviewer : 'unavailable',
                  version: typeof decision?.version === 'string' ? decision.version : 'unknown',
                  checks:
                      decision?.inputDigest === inputDigest && Array.isArray(decision.checks) ? decision.checks : [],
                  ...(decisionUsage !== undefined
                      ? { usage: decisionUsage }
                      : policy.mode === 'gemini'
                        ? { usage: UNKNOWN_REVIEW_USAGE }
                        : {}),
              }),
        decisionKey,
        inputDigest,
        sha256: request.sha256,
        reviewPolicy: receiptPolicy,
    });
}

function complete(group: Group, layers: ReviewLayer[]) {
    if (
        layers.some(
            (layer) =>
                !layer ||
                typeof layer.key !== 'string' ||
                typeof layer.path !== 'string' ||
                !isAbsolute(layer.path) ||
                !layer.context,
        )
    )
        return false;
    const keys = new Set(layers.map((layer) => layer.key));
    if (!keys.size || keys.size !== layers.length) return false;
    if (group === 'cover')
        return keys.size === 5 && ['raw', 'wide', 'square', 'wechat', 'social'].every((key) => keys.has(key));
    if (group === 'inline') return layers.every((layer) => /^figure-\d+-raw$/.test(layer.key));
    return layers.every(
        (layer) =>
            /^card-\d{2}-(raw|final)$/.test(layer.key) &&
            keys.has(`${layer.key.slice(0, 8)}raw`) &&
            keys.has(`${layer.key.slice(0, 8)}final`),
    );
}

export function inspectArtwork(dir: string, date: string, group: Group): Report {
    const folder = root(dir, group);
    const path = join(folder, 'inventory.json');
    const inventory = load(path) as unknown as Inventory | null;
    const legacy = [load(join(dir, groups[group], 'content.json'))];
    if (group === 'cards') legacy.push(load(join(dir, groups[group], 'cards.json')));
    if (group === 'inline') legacy.push(load(join(dir, groups[group], 'figure-1.receipt.json')));
    const required = existsSync(path) || JSON.stringify(legacy).includes('"provider":"h3-local"');
    const report: Report = {
        group,
        required,
        accepted: !required,
        reason: required ? 'pending' : 'not-local',
        files: {},
        paths: [],
    };
    if (!required) return report;
    if (
        inventory?.version !== 1 ||
        inventory.date !== date ||
        inventory.group !== group ||
        !Array.isArray(inventory.layers) ||
        !inventory.bindings ||
        !complete(group, inventory.layers)
    )
        return report;
    const bindings = { ...inventory.bindings, [path]: bytes(path) };
    for (const [file, hash] of Object.entries(bindings)) {
        if (!hash || bytes(file) !== hash) return { ...report, reason: 'stale-evidence' };
        report.files[file] = hash;
    }
    for (const layer of inventory.layers) {
        if (rejectedArtwork(dirname(folder), layer.context.artwork))
            return {
                ...report,
                reason: `${layer.key}: rejected (${(layer.context.artwork as Data).attempt})`,
                paths: [],
            };
        const prefix = join(folder, layer.key);
        const request = load(`${prefix}.request.json`);
        const decision = load(`${prefix}.receipt.json`);
        const digest = bytes(layer.path);
        const checks = layer.key.endsWith('raw') ? rawChecks : finalChecks;
        const unsigned = {
            version: 1,
            date,
            group,
            key: layer.key,
            path: resolve(layer.path),
            sha256: digest,
            context: layer.context,
            checks,
            bindings: inventory.bindings,
            reviewPolicy: inventory.reviewPolicy,
        };
        const expectedKey = reviewDecisionKey(unsigned);
        const expected = sha(JSON.stringify({ ...unsigned, decisionKey: expectedKey }));
        const { inputDigest, ...submitted } = request ?? {};
        if (
            !digest ||
            inputDigest !== expected ||
            sha(JSON.stringify(submitted)) !== expected ||
            !valid(decision, expected, checks) ||
            decision?.decisionKey !== expectedKey ||
            decision?.outcome !== 'accepted'
        ) {
            report.reason = `${layer.key}: ${decision?.inputDigest !== expected ? 'stale-or-missing' : (decision?.outcome ?? 'pending')}`;
            return report;
        }
        for (const file of [layer.path, `${prefix}.request.json`, `${prefix}.receipt.json`])
            report.files[resolve(file)] = bytes(file);
        if (group === 'inline' || ['wide', 'social'].includes(layer.key) || layer.key.endsWith('-final'))
            report.paths.push(resolve(layer.path));
    }
    return { ...report, accepted: true, reason: 'accepted' };
}

export function reviewArtwork(dir: string, date: string, group: Group, layers: ReviewLayer[], reviewer?: string) {
    const explicit = reviewer !== undefined;
    const policy = resolveReviewPolicy(dir, reviewer);
    const receipt = redactPolicy(policy);
    const folder = root(dir, group);
    mkdirSync(folder, { recursive: true });
    const prior = load(join(folder, 'inventory.json'));
    const priorRevision =
        prior !== null && typeof prior.reviewPolicy === 'object' && prior.reviewPolicy !== null
            ? (prior.reviewPolicy as Data).revision
            : undefined;
    if (policyRefused(dir, typeof priorRevision === 'string' ? priorRevision : undefined, policy, explicit)) {
        const report = refusedReport(dir, date, group, receipt);
        put(join(folder, 'report.json'), report);
        console.error(
            `visual review: withholding ${group} (policy-changed). Explicit reapproval: ${join(dir, APPROVAL_FILE)}`,
        );
        return report;
    }
    const bindings: Record<string, string> = {};
    for (const rel of [
        `21-plan/${date}_03_plan_plan.json`,
        `23-cover/${date}_07_scenes.json`,
        group === 'cover'
            ? `23-cover/${date}_07_cover-brief.json`
            : group === 'cards'
              ? `25-xhs/${date}_18_xhs_plan.json`
              : '22-article/illustrations/plan.json',
    ]) {
        const path = resolve(dir, rel);
        if (existsSync(path)) bindings[path] = bytes(path);
    }
    const inventory: Inventory = {
        version: 1,
        date,
        group,
        layers: layers.map((layer) => ({ ...layer, path: resolve(layer.path) })),
        bindings,
        reviewPolicy: receipt,
    };
    put(join(folder, 'inventory.json'), inventory);
    for (const layer of inventory.layers) evaluate(dir, folder, inventory, layer, policy);
    const report = { ...inspectArtwork(dir, date, group), reviewPolicy: receipt };
    put(join(folder, 'report.json'), report);
    if (layers.length && !report.accepted)
        console.error(`visual review: withholding ${group} (${report.reason}). Inspect ${folder}`);
    return report;
}

export function refreshReviews(dir: string, date: string, reviewer?: string) {
    const explicit = reviewer !== undefined;
    const policy = resolveReviewPolicy(dir, reviewer);
    const receipt = redactPolicy(policy);
    const reports: Report[] = [];
    for (const group of Object.keys(groups) as Group[]) {
        const folder = root(dir, group);
        const inventory = load(join(folder, 'inventory.json')) as unknown as Inventory | null;
        if (!existsSync(join(folder, 'inventory.json'))) continue;
        if (
            inventory?.version !== 1 ||
            inventory.date !== date ||
            inventory.group !== group ||
            !Array.isArray(inventory.layers) ||
            !complete(group, inventory.layers) ||
            !inventory.bindings
        ) {
            reports.push({ ...inspectArtwork(dir, date, group), reviewPolicy: receipt });
            continue;
        }
        const inventoryRevision =
            typeof inventory.reviewPolicy?.revision === 'string' ? inventory.reviewPolicy.revision : undefined;
        if (policyRefused(dir, inventoryRevision, policy, explicit)) {
            const report = refusedReport(dir, date, group, receipt);
            put(join(folder, 'report.json'), report);
            reports.push(report);
            continue;
        }
        if (JSON.stringify(inventory.reviewPolicy) !== JSON.stringify(receipt)) {
            inventory.reviewPolicy = receipt;
            put(join(folder, 'inventory.json'), inventory);
        }
        if (inspectArtwork(dir, date, group).reason !== 'stale-evidence') {
            for (const layer of inventory.layers) evaluate(dir, folder, inventory, layer, policy);
        }
        const report = { ...inspectArtwork(dir, date, group), reviewPolicy: receipt };
        put(join(folder, 'report.json'), report);
        reports.push(report);
    }
    return reports;
}

if (import.meta.main) {
    const [dir = '', date = ''] = process.argv.slice(2);
    if (!dir || !/^\d{8}$/.test(date)) throw new Error('Usage: bun daily-visual-review.ts WORK_DIR YYYYMMDD');
    const reports = refreshReviews(dir, date);
    console.log(JSON.stringify(reports.map(({ group, accepted, reason }) => ({ group, accepted, reason }))));
    if (!reports.length || reports.some((report) => !report.accepted)) process.exitCode = 1;
}
