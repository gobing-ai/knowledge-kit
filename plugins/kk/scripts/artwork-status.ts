/**
 * Artwork-delivery snapshot for the bundle-variants stage (task 0579, ADR-075).
 *
 * Freezes the enabled cover, social image and ordered card intent from the plan BEFORE filtering,
 * plus each requested asset's acceptance, bytes hash and withheld reason. The stage records this
 * snapshot in `30-variants/artwork.json`; the freeze binds it to the frozen bundle and writes the
 * separate `4-publish/artwork-status.json` record. Node/Bun builtins only — no `@gobing-ai/*`, so
 * the stage script stays runnable from the installed package.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Artwork group keys the delivery status tracks. */
export type ArtworkGroup = 'cover' | 'social' | 'cards';

/** One requested asset in the frozen intent, accepted or withheld with its reason. */
export interface ArtworkSnapshotAsset {
    group: ArtworkGroup;
    key: string;
    path: string;
    accepted: boolean;
    sha256?: string;
    reason?: string;
}

/** Frozen original episode identity shape stored beside the assets. */
export interface ArtworkSnapshotIdentity {
    runDate: string;
    episodeIdentity: Record<string, unknown> | null;
}

/** Snapshot written into `30-variants/artwork.json` for the freeze to bind. */
export interface ArtworkSnapshot {
    runDate: string;
    reviewerRevision: string | null;
    deliveryIdentity: ArtworkSnapshotIdentity | null;
    intent: { cover: boolean; social: boolean; cards: string[] };
    assets: ArtworkSnapshotAsset[];
}

/** Failure-first input for capturing one edition's requested artwork. */
export interface SnapshotArtworkInput {
    workDir: string;
    runDate: string;
    cardsEnabled: boolean;
    coverEnabled: boolean;
    coverRequired: boolean;
    coverReport: { required: boolean; accepted: boolean; reason: string };
    cardReport: { required: boolean; accepted: boolean; reason: string };
    accepted: { cover: boolean; social: boolean; cards: boolean };
}

type Data = Record<string, unknown>;

function readJsonObject(path: string): Data | null {
    if (!existsSync(path)) return null;
    try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'));
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Data) : null;
    } catch {
        return null;
    }
}

function nonempty(value: unknown): string | null {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function paddedIndex(raw: unknown, fallback: number): string {
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '';
    if (/^\d+$/.test(text)) return text.padStart(2, '0');
    return String(fallback).padStart(2, '0');
}

function sha256(path: string): string | undefined {
    try {
        return createHash('sha256').update(readFileSync(path)).digest('hex');
    } catch {
        return undefined;
    }
}

function relativePath(workDir: string, path: string): string {
    const rel = relative(resolve(workDir), resolve(workDir, path)).split(sep).join('/');
    return rel === '' ? '.' : rel;
}

/** Ordered card intent keys (`card-01` …) read from the actual plan before filtering. */
export function readCardIntent(workDir: string, runDate: string, cardsEnabled: boolean): string[] {
    if (!cardsEnabled) return [];
    const plan = readJsonObject(join(workDir, '25-xhs', `${runDate}_18_xhs_plan.json`));
    if (plan !== null && Array.isArray(plan.cards)) {
        return plan.cards.map((_, index) => `card-${String(index + 1).padStart(2, '0')}`);
    }
    const manifest = readJsonObject(join(workDir, '25-xhs', 'cards.json'));
    if (manifest !== null && Array.isArray(manifest.cards)) {
        return manifest.cards.map((entry, index) => {
            const card = entry !== null && typeof entry === 'object' ? (entry as Data) : {};
            return `card-${paddedIndex(card.index, index + 1)}`;
        });
    }
    return [];
}

/**
 * Snapshot enabled artwork intent and per-asset acceptance/reasons for one edition.
 *
 * Intent is read from the plan files (`cover-brief.json`, `_18_xhs_plan.json` / `cards.json`), never
 * from the filtered variants, so a withheld group keeps its expectation. Zero requested cards is a
 * valid intent and contributes no card assets.
 */
export function snapshotArtwork(input: SnapshotArtworkInput): ArtworkSnapshot {
    const { workDir, runDate, cardsEnabled, coverEnabled } = input;
    const coverDir = join(workDir, '23-cover');
    const coverPng = join(coverDir, `${runDate}_07_cover_cover.png`);
    const socialJpg = join(coverDir, `${runDate}_07_cover_social.jpg`);
    const brief = readJsonObject(join(coverDir, `${runDate}_07_cover-brief.json`));
    const master = readJsonObject(join(workDir, '24-script', `${runDate}_08_script-write_plan.json`));
    const masterCover = master?.cover;
    const coverPlanned =
        coverEnabled &&
        (brief !== null ||
            existsSync(coverPng) ||
            existsSync(socialJpg) ||
            input.coverRequired ||
            (typeof masterCover === 'string' && masterCover.trim() !== '') ||
            (masterCover !== null && typeof masterCover === 'object'));
    const cards = readCardIntent(workDir, runDate, cardsEnabled);
    const intent = { cover: coverPlanned, social: coverPlanned, cards };

    const assets: ArtworkSnapshotAsset[] = [];
    if (intent.cover) {
        const exists = existsSync(coverPng);
        const accepted = input.accepted.cover && exists;
        const hash = sha256(coverPng);
        assets.push({
            group: 'cover',
            key: 'cover',
            path: relativePath(workDir, coverPng),
            accepted,
            ...(hash === undefined ? {} : { sha256: hash }),
            ...(accepted ? {} : { reason: exists ? input.coverReport.reason || 'pending' : 'not-rendered' }),
        });
    }
    if (intent.social) {
        const exists = existsSync(socialJpg);
        const accepted = input.accepted.social && exists;
        const hash = sha256(socialJpg);
        assets.push({
            group: 'social',
            key: 'social',
            path: relativePath(workDir, socialJpg),
            accepted,
            ...(hash === undefined ? {} : { sha256: hash }),
            ...(accepted ? {} : { reason: exists ? input.coverReport.reason || 'pending' : 'not-rendered' }),
        });
    }
    if (intent.cards.length > 0) {
        const manifest = readJsonObject(join(workDir, '25-xhs', 'cards.json'));
        const entries = manifest !== null && Array.isArray(manifest.cards) ? manifest.cards : [];
        for (const [position, key] of intent.cards.entries()) {
            const index = key.replace(/^card-/, '');
            const matchIndex = entries.findIndex((candidate) => {
                if (candidate === null || typeof candidate !== 'object') return false;
                const card = candidate as Data;
                return paddedIndex(card.index, position + 1) === index;
            });
            const entry =
                matchIndex >= 0 && entries[matchIndex] !== null && typeof entries[matchIndex] === 'object'
                    ? (entries[matchIndex] as Data)
                    : undefined;
            const rawPath = nonempty(entry?.imagePath);
            const cardPath =
                rawPath === null
                    ? join(workDir, '25-xhs', 'cards', `${key}`)
                    : isAbsolute(rawPath)
                      ? rawPath
                      : resolve(workDir, rawPath);
            const exists = existsSync(cardPath);
            const accepted = input.accepted.cards && exists;
            const hash = sha256(cardPath);
            assets.push({
                group: 'cards',
                key,
                path: relativePath(workDir, cardPath),
                accepted,
                ...(hash === undefined ? {} : { sha256: hash }),
                ...(accepted ? {} : { reason: exists ? input.cardReport.reason || 'pending' : 'not-rendered' }),
            });
        }
    }

    const policy = readJsonObject(join(workDir, '.review-policy.json'));
    let reviewerRevision = nonempty(policy?.revision);
    if (reviewerRevision === null) {
        for (const folder of ['23-cover', '25-xhs', '22-article/illustrations']) {
            const inventory = readJsonObject(join(workDir, folder, 'review', 'inventory.json'));
            const reviewPolicy = inventory?.reviewPolicy;
            if (reviewPolicy !== null && typeof reviewPolicy === 'object') {
                reviewerRevision = nonempty((reviewPolicy as Data).revision);
            }
            if (reviewerRevision !== null) break;
        }
    }
    const rawIdentity = readJsonObject(join(workDir, '21-plan', `${runDate}_05_script_identity.json`));

    return {
        runDate,
        reviewerRevision,
        deliveryIdentity: rawIdentity === null ? null : { runDate, episodeIdentity: rawIdentity },
        intent,
        assets,
    };
}
