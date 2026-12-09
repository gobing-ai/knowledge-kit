import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { ContentSchema } from '@gobing-ai/kk-core';
import type { DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { BundleSchema, resolveBundlePath } from '../publish-matrix';
import { bodyDigest, bundleSafetyFor, type QualityOutcome } from './quality';
import { safeArticleDir } from './roots';

/**
 * Immutable bundle freeze for kk-desk (ADR-069 R10 / task 0496 R2).
 *
 * A frozen article is the SAME contract every other content noun publishes: `4-publish/bundle.json`
 * with per-variant `{path, sha256}`, resolved by `kk-publish.yaml` (ADR-053). kk-desk therefore ships
 * no transport of its own — it writes one variant file per locale, hashes it, and hands the bundle
 * over. "Immutable" is the digest: a variant edited after the freeze no longer matches its sha256,
 * and the publish matrix refuses it.
 */

/** The adaptation seam (`kk:article-adapt`): one locale-specific rewrite of the article. */
export interface AdaptRunner {
    adapt(input: { title: string; body: string; locale: string }): Promise<{ title: string; body: string }>;
}

/** Options for {@link freezeDeskArticle}. */
export interface FreezeOptions {
    itemId: string;
    /** The article directory root (`<works_dir>/kk-desk/articles`). */
    articlesDir: string;
    fs: FileSystem;
    /** Locales to adapt into; omit to ship the source article alone. */
    locales?: readonly string[];
    adapt?: AdaptRunner;
    /** Quality outcome to carry as safety evidence; omit for a bundle with no safety block. */
    quality?: Pick<QualityOutcome, 'status' | 'verdicts'>;
    /** Clock seam for the run date (`YYYYMMDD`); tests pin it. */
    now?: () => Date;
}

/** What a freeze leaves on disk and on the production row. */
export interface FreezeResult {
    /** Absolute path of the frozen bundle. */
    bundlePath: string;
    /** The article directory holding the bundle and its variants. */
    workDir: string;
    runId: string;
    /** `variant key → sha256`, as recorded in the bundle. */
    variants: Record<string, string>;
    productionId: string;
}

/** `YYYYMMDD` in the machine's local zone (the publish matrix's run-date shape). */
function runDateOf(now: Date): string {
    const year = now.getFullYear();
    const month = `${now.getMonth() + 1}`.padStart(2, '0');
    const day = `${now.getDate()}`.padStart(2, '0');
    return `${year}${month}${day}`;
}

/**
 * Freeze one desk article into a schema-valid bundle.
 *
 * @param store - the desk store.
 * @param options - item, article directory, seams and the optional safety evidence.
 * @throws when the item is unknown, has no article, or the assembled bundle fails its schema.
 */
export async function freezeDeskArticle(store: DeskStore, options: FreezeOptions): Promise<FreezeResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.freeze: unknown item '${options.itemId}'`);
    if (item.body.trim() === '') throw new Error('kk.desk.freeze: the item has no article to freeze');
    // Resolve stored quality evidence when the caller did not inject one explicitly:
    // a blocked/failed quality verdict on the current draft refuses freeze, and a fresh PASS
    // embeds its `safety` block into 4-publish/bundle.json automatically.
    let effectiveQuality = options.quality;
    if (effectiveQuality === undefined) {
        const currentDigest = bodyDigest(item.body);
        const latestQuality = (await store.listProductions(options.itemId)).find(
            (prod) => prod.kind === 'quality' && prod.status === 'done' && prod.outputJson !== null,
        );
        if (latestQuality?.outputJson !== null && latestQuality?.outputJson !== undefined) {
            try {
                const stored = JSON.parse(latestQuality.outputJson) as Partial<QualityOutcome> & {
                    digest?: string;
                };
                if (
                    stored.status !== undefined &&
                    Array.isArray(stored.verdicts) &&
                    (stored.digest === undefined || stored.digest === currentDigest)
                ) {
                    effectiveQuality = {
                        status: stored.status,
                        verdicts: stored.verdicts,
                    };
                }
            } catch {
                // Ignore malformed historical quality rows.
            }
        }
    }
    if (effectiveQuality !== undefined && effectiveQuality.status !== 'pass') {
        throw new Error('kk.desk.freeze: the quality gates did not pass — a blocked article cannot freeze');
    }

    const { fs } = options;
    const runId = item.id;
    const workDir = safeArticleDir(options.articlesDir, item.slug === '' ? item.id : item.slug);
    await fs.ensureDir(workDir);

    const bundlePath = await resolveBundlePath(fs, workDir);
    // Variant paths are resolved against the bundle's own directory by the publish matrix, so the
    // files live in `4-publish/variants/` beside `bundle.json` — a `workDir`-relative path would
    // resolve one level too high (0512 R1).
    const variantDir = join(dirname(bundlePath), 'variants');
    await fs.ensureDir(variantDir);
    const variants: Record<string, { path: string; sha256: string }> = {};

    /** One variant file: a ContentSchema JSON payload, hashed exactly as written. */
    const writeVariant = async (
        key: string,
        content: { title: string; body: string; metadata: Record<string, unknown> },
    ): Promise<void> => {
        const parsed = ContentSchema.safeParse({
            title: content.title,
            body: content.body,
            // `image` items freeze as an image payload: the card composer splices `metadata.images`,
            // and the markdown body stays as the operator-facing caption (0513 consumes this).
            format: item.outputType === 'image' ? 'image' : 'markdown',
            metadata: content.metadata,
        });
        if (!parsed.success) {
            throw new Error(`kk.desk.freeze: variant '${key}' is not valid Content: ${parsed.error.message}`);
        }
        const text = `${JSON.stringify(parsed.data, null, 2)}\n`;
        const relative = join('variants', `${key}.json`);
        await fs.writeFile(join(variantDir, `${key}.json`), text);
        variants[key] = { path: relative, sha256: createHash('sha256').update(text).digest('hex') };
    };

    if (item.outputType === 'image') {
        const cover = (() => {
            try {
                return JSON.parse(item.coverJson ?? '{}') as { coverFilename?: string | null; coverText?: string };
            } catch {
                return {};
            }
        })();
        await writeVariant('cards', {
            title: item.title,
            body: item.body,
            metadata: {
                slug: item.slug === '' ? item.id : item.slug,
                itemId: item.id,
                ...(cover.coverFilename === undefined || cover.coverFilename === null
                    ? {}
                    : { images: [cover.coverFilename] }),
                ...(cover.coverText === undefined ? {} : { coverText: cover.coverText }),
            },
        });
    } else {
        await writeVariant('article', {
            title: item.title,
            body: item.body,
            metadata: { slug: item.slug === '' ? item.id : item.slug, itemId: item.id, locale: 'source' },
        });
        for (const locale of options.locales ?? []) {
            if (options.adapt === undefined)
                throw new Error('kk.desk.freeze: a locale was requested without an adapt runner');
            const adapted = await options.adapt.adapt({ title: item.title, body: item.body, locale });
            const body = adapted.body.startsWith('# ') ? adapted.body : `# ${adapted.title}\n\n${adapted.body}\n`;
            await writeVariant(`${locale}-article`, {
                title: adapted.title,
                body,
                metadata: { slug: item.slug === '' ? item.id : item.slug, itemId: item.id, locale },
            });
        }
    }

    const digestByKey: Record<string, string> = {};
    for (const [key, variant] of Object.entries(variants)) digestByKey[key] = variant.sha256;
    const parsed = BundleSchema.safeParse({
        schemaVersion: 1,
        runId,
        runDate: runDateOf((options.now ?? (() => new Date()))()),
        contentType: item.outputType,
        title: item.title,
        parentRunId: runId,
        runs: [runId],
        variants,
        ...(effectiveQuality === undefined ? {} : { safety: bundleSafetyFor(effectiveQuality, digestByKey) }),
    });
    if (!parsed.success) {
        throw new Error(`kk.desk.freeze: the article bundle is invalid: ${parsed.error.message}`);
    }
    await fs.ensureDir(dirname(bundlePath));
    await fs.writeFile(bundlePath, `${JSON.stringify(parsed.data, null, 2)}\n`);

    const production = await store.createProduction(options.itemId, 'freeze');
    await store.completeProduction(
        production.id,
        JSON.stringify({ bundlePath, workDir, variants: digestByKey, bodyDigest: bodyDigest(item.body) }),
    );
    return { bundlePath, workDir, runId, variants: digestByKey, productionId: production.id };
}
