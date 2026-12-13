/** Per-run H3 cache. The presentation index never names a reusable render. */
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Data = Record<string, unknown>;
interface Raw {
    path: string;
    sha256: string;
}
interface Identity {
    key: string;
    derived: string;
    attempt: 'original' | 'correction';
}
interface Render {
    raw: Raw;
    content: Data;
}
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const digest = (data: unknown) => hash(JSON.stringify(data));
const bytes = (path: string) => (existsSync(path) ? hash(readFileSync(path)) : '');
function json<T>(file: string): T | null {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
}
function put(file: string, record: unknown) {
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(record, null, 2));
    renameSync(tmp, file);
}
const base = (dir: string) => join(dir, 'art-cache');

// SQLite releases the writer lock on crash, without a PID expiry race. The
// separate on-disk reservation survives rollback and protects the paid action.
export function withArtLock(dir: string | undefined, work: () => void) {
    if (!dir) return work();
    mkdirSync(base(dir), { recursive: true });
    const db = new Database(join(base(dir), 'lease.sqlite'));
    try {
        db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
        work();
    } finally {
        db.close();
    }
}

export function artVersions(card: boolean) {
    const image = resolve(import.meta.dir, '../../generations/image-gen');
    const preset = join(image, 'presets');
    const config = card ? 'internal/daily-news-card.yaml' : 'formats/daily-news-podcast-cover.yaml';
    const recipe = join(preset, config);
    const format = Bun.YAML.parse(readFileSync(recipe, 'utf8'));
    const { compose, ...raw } = format;
    const fonts = card
        ? Object.values(compose.fonts as Record<string, string>).map((name) => bytes(join(image, 'assets/fonts', name)))
        : [];
    return {
        raw: digest([raw, bytes(join(preset, 'styles/quasi-news-podcast.yaml'))]),
        derived: digest([
            compose,
            fonts,
            bytes(join(import.meta.dir, 'cover-compositor.ts')),
            bytes(join(import.meta.dir, '../skills/daily-news-cover/references/layout-themes.json')),
            bytes(join(import.meta.dir, '../assets/xhxs-transparent.svg')) ||
                bytes(resolve(import.meta.dir, '../../../assets/general/xhxs-transparent.svg')),
            bytes(join(image, 'src/compose/card.ts')),
            bytes(join(image, 'src/compose/chromium.ts')),
            bytes(join(import.meta.dir, 'daily-visual-review.ts')),
            process.env.KK_DAILY_VISUAL_REVIEW_VERSION ?? '1',
            bytes(process.env.KK_DAILY_VISUAL_REVIEWER ?? ''),
        ]),
    };
}

const corrections: Record<string, string> = {
    'pseudo-text': 'Use smooth blank surfaces with no letter-like marks.',
    quantity: 'Show only the exact count in the scene. Separate every object and remove extra reflections.',
    'unintended-marks': 'Remove all symbols, watermarks and stray graphics.',
    'source-fidelity': 'Depict the stated objects and their specified action literally.',
    clipping: 'Reduce subject size and keep the full silhouette inside the central safe region.',
    overlap: 'Move the subject clear of the title and badge bands.',
    'readable-authorized-type': 'Keep the copy area plain and dark for the later overlay.',
    role: 'Restore the planned framing and action for this role.',
    'deck-coherence': 'Restore the shared indigo, cyan and amber editorial lighting.',
};
function validIdentity(value: unknown): value is Identity {
    const item = value as Identity;
    return (
        !!item &&
        /^[a-f0-9]{64}$/.test(item.key) &&
        /^[a-f0-9]{64}$/.test(item.derived) &&
        ['original', 'correction'].includes(item.attempt)
    );
}
export function rejectedArtwork(dir: string, identity: unknown) {
    return validIdentity(identity) && existsSync(join(base(dir), identity.key, identity.attempt, 'rejected.json'));
}
export function archiveReview(dir: string, identity: unknown, request: Data, decision: Data) {
    if (!validIdentity(identity)) return;
    const folder = join(base(dir), identity.key, identity.attempt);
    mkdirSync(folder, { recursive: true });
    const evidence = { request, decision };
    put(join(folder, `review-${digest(evidence)}.json`), evidence);
    if (decision.outcome !== 'rejected') return;
    const failed = (decision.checks as Data[]).find((row) => row.result === 'fail');
    const reason = String(failed?.name);
    const marker = join(folder, 'rejected.json');
    if (!existsSync(marker)) put(marker, { reason, evidence });
}

function loadRender(path: string, card: boolean, fresh = false): Render | null {
    const content = json<Data>(path);
    const artifact = (content?.metadata as { images?: { path: string; illustration?: Raw }[] })?.images?.[0];
    if (!content || !artifact?.path) return null;
    const rawPath = card ? artifact.illustration?.path : artifact.path;
    if (!rawPath) return null;
    const raw = { path: resolve(rawPath), sha256: bytes(rawPath) };
    const final = { path: resolve(artifact.path), sha256: bytes(artifact.path) };
    const proof = `${path}.digests`;
    const signature = digest([content, raw, final]);
    if (!raw.sha256 || !final.sha256 || (!fresh && existsSync(proof) && json<string>(proof) !== signature)) return null;
    // A complete, private output can outlive its interrupted parent process.
    if (fresh || !existsSync(proof)) put(proof, signature);
    return { raw, content };
}

interface ArtJob {
    dir: string;
    versions: ReturnType<typeof artVersions>;
    raw: Data;
    derived: Data;
    card: boolean;
    alias: string;
    onCorrection?: () => void;
    render: (out: string, correction: string, reuse?: Raw) => void;
}

export function renderArtwork(job: ArtJob) {
    const key = digest([job.raw, job.versions.raw]);
    const derived = digest([job.derived, job.versions.derived]);
    const folder = join(base(job.dir), key);
    const rejection = json<{ reason: string }>(join(folder, 'original/rejected.json'));
    if (rejection) job.onCorrection?.();
    const attempt = rejection ? 'correction' : 'original';
    const identity: Identity = { key, attempt, derived };
    const current = join(folder, attempt);
    mkdirSync(current, { recursive: true });
    const launch = join(current, 'launch.json');
    const out = join(current, 'render.json');
    const correction = rejection ? `Visual correction (${rejection.reason}): ${corrections[rejection.reason]}` : '';
    let reservation = json<Identity>(launch);
    let original = reservation ? loadRender(out, job.card) : null;
    if (!original) {
        if (reservation && rejection)
            throw new Error('visual correction already reserved; missing or changed output requires reconciliation');
        if (!reservation) writeFileSync(launch, JSON.stringify({ ...identity, correction }), { flag: 'wx' });
        else put(launch, identity);
        reservation = identity;
        job.render(out, correction);
        original = loadRender(out, job.card, true);
        if (!original) {
            // Preserve provider dry runs (no image) without endorsing a reusable asset.
            const empty = json<Data>(out);
            if (!empty || (empty.metadata as { images?: unknown[] })?.images?.length)
                throw new Error('missing or invalid local image response');
            put(job.alias, empty);
            return;
        }
    }
    let selected = original;
    if (job.card && reservation?.derived !== derived) {
        const target = join(current, `${derived}.json`);
        let updated = loadRender(target, true);
        if (!updated) {
            job.render(target, correction, original.raw);
            updated = loadRender(target, true, true);
        }
        if (!updated || updated.raw.sha256 !== original.raw.sha256)
            throw new Error('copy-only composition changed raw artwork');
        selected = updated;
    }
    put(job.alias, { ...selected.content, metadata: { ...(selected.content.metadata as Data), artwork: identity } });
}

// Cover normalization works from a preserved source. Keep the raw response and
// previously reviewed composites immutable even when a subsequent brief changes.
export function normalizedCover(
    dir: string,
    identity: unknown,
    raw: string,
    outputs: string[],
    derived: Data,
    compose: () => void,
) {
    if (!validIdentity(identity)) return compose();
    const original = loadRender(join(base(dir), identity.key, identity.attempt, 'render.json'), false);
    if (
        !original ||
        original.raw.sha256 !== bytes(raw) ||
        identity.derived !== digest([derived, artVersions(false).derived])
    )
        throw new Error('cover inputs changed; run daily-cover before normalization');
    const folder = join(base(dir), identity.key, identity.attempt, identity.derived);
    mkdirSync(folder, { recursive: true });
    const marker = join(folder, 'composite.json');
    const cache = outputs.map((_, i) => join(folder, String(i)));
    const signature = () => digest([bytes(raw), cache.map(bytes)]);
    if (json<string>(marker) === signature() && cache.every(existsSync)) {
        for (const [i, path] of cache.entries()) copyFileSync(path, outputs[i]);
        return;
    }
    compose();
    if (!outputs.every(existsSync)) return;
    for (const [i, path] of outputs.entries()) copyFileSync(path, cache[i]);
    put(marker, signature());
}
