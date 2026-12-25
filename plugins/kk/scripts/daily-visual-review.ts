/** Local review only. A provider result, an OCR scan or process success cannot approve art. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { archiveReview, rejectedArtwork } from './daily-artwork-cache.ts';

const groups = { cover: '23-cover', cards: '25-xhs', inline: '22-article/illustrations' };
type Group = keyof typeof groups;
type Data = Record<string, unknown>;
export interface ReviewLayer {
    key: string;
    path: string;
    context: Data;
}
interface Inventory {
    version: 1;
    date: string;
    group: Group;
    layers: ReviewLayer[];
    bindings: Record<string, string>;
}
interface Report {
    group: Group;
    required: boolean;
    accepted: boolean;
    reason: string;
    files: Record<string, string>;
    paths: string[];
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

function evaluate(folder: string, inventory: Inventory, layer: ReviewLayer, reviewer: string) {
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
    };
    const inputDigest = sha(JSON.stringify(request));
    const payload = { ...request, inputDigest };
    put(`${prefix}.request.json`, payload);
    const receipt = `${prefix}.receipt.json`;
    const prior = load(receipt);
    const human = `${prefix}.decision.json`;
    let decision: Data | null = null;
    let reason = 'reviewer-unavailable';
    if (!request.sha256) reason = 'missing-image';
    else if (existsSync(human)) {
        decision = load(human);
        reason = 'invalid-or-stale-decision';
    } else if (valid(prior, inputDigest, checks)) return;
    else if (reviewer && isAbsolute(reviewer)) {
        const result = spawnSync(reviewer, [], {
            input: JSON.stringify(payload),
            encoding: 'utf8',
            // MLX 7B review takes ~90s warm, several minutes under load; the reviewer client also
            // reads this env for its socket timeout. Keep both well above the daemon's worst case.
            timeout: 600_000,
            killSignal: 'SIGKILL',
            maxBuffer: 65536,
            env: { ...process.env, KK_VISUAL_REVIEWER_CLIENT_TIMEOUT: '560' },
        });
        if (result.status === 0) {
            decision = parse(result.stdout);
            reason = 'ambiguous-or-malformed';
        }
    }
    const unchanged = bytes(path) === request.sha256;
    const acceptedResponse = valid(decision, inputDigest, checks) && unchanged;
    if (acceptedResponse && decision) archiveReview(dirname(folder), layer.context.artwork, payload, decision);
    if (!unchanged) reason = 'image-changed-during-review';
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
              }),
        inputDigest,
        sha256: request.sha256,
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
        const expected = sha(
            JSON.stringify({
                version: 1,
                date,
                group,
                key: layer.key,
                path: resolve(layer.path),
                sha256: digest,
                context: layer.context,
                checks,
                bindings: inventory.bindings,
            }),
        );
        const { inputDigest, ...submitted } = request ?? {};
        if (
            !digest ||
            inputDigest !== expected ||
            sha(JSON.stringify(submitted)) !== expected ||
            !valid(decision, expected, checks) ||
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

export function reviewArtwork(
    dir: string,
    date: string,
    group: Group,
    layers: ReviewLayer[],
    reviewer = process.env.KK_DAILY_VISUAL_REVIEWER ?? '',
) {
    const folder = root(dir, group);
    mkdirSync(folder, { recursive: true });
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
    };
    put(join(folder, 'inventory.json'), inventory);
    for (const layer of inventory.layers) evaluate(folder, inventory, layer, reviewer);
    const report = inspectArtwork(dir, date, group);
    put(join(folder, 'report.json'), report);
    if (layers.length && !report.accepted)
        console.error(`visual review: withholding ${group} (${report.reason}). Inspect ${folder}`);
    return report;
}

export function refreshReviews(dir: string, date: string, reviewer = process.env.KK_DAILY_VISUAL_REVIEWER ?? '') {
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
            reports.push(inspectArtwork(dir, date, group));
            continue;
        }
        if (inspectArtwork(dir, date, group).reason !== 'stale-evidence') {
            for (const layer of inventory.layers) evaluate(folder, inventory, layer, reviewer);
        }
        const report = inspectArtwork(dir, date, group);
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
