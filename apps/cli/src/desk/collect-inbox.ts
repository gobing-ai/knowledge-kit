import { storeItems } from '../board/collect-store';

/**
 * The kk-desk idea supply from `kk-collect` (ADR-069 R3, `GET /api/desk/collect-inbox`).
 *
 * READ-ONLY by construction: `storeItems` opens `.works/kk.db` with `migrate: false` behind a
 * `stat` guard, so this projection can never create or upgrade the collect store. An unavailable
 * store yields `available: false` plus the shape's empty list — never an empty inbox that reads as
 * "the collector found nothing".
 */

/** One collected item the workbench can promote into a desk idea. */
export interface CollectInboxItem {
    id: string;
    title: string;
    source: string;
    canonicalUrl: string | null;
    /** Effective decision labels (`decision_id → value`) under the operator's label policy. */
    labels: Record<string, string>;
}

/** The inbox projection. */
export interface CollectInbox {
    available: boolean;
    /** Present only when the projection failed (a Board diagnostic line). */
    diagnostic?: string;
    items: CollectInboxItem[];
}

/** Options for {@link readCollectInbox}. */
export interface CollectInboxOptions {
    /** Canonical project root — the directory that owns `.works/kk.db`. */
    projectPath: string;
    /** kk operator config path; defaults to the resolved one inside `storeItems`. */
    configPath?: string;
    limit?: number;
}

/**
 * Read the newest collected items for the desk inbox.
 *
 * @param options - project root and page size.
 */
export async function readCollectInbox(options: CollectInboxOptions): Promise<CollectInbox> {
    const limit = options.limit ?? 25;
    const page = await storeItems(
        {
            projectPath: options.projectPath,
            ...(options.configPath === undefined ? {} : { configPath: options.configPath }),
        },
        'all',
        { page: 1 },
    );
    // `storeItems` answers `null` only for a filter value the store does not know; this projection
    // sends no filter, so a null here is an unavailable store, not an empty inbox.
    if (page === null || page.availability !== 'available') {
        const diagnostic = page?.diagnostics[0]?.message;
        return diagnostic === undefined ? { available: false, items: [] } : { available: false, diagnostic, items: [] };
    }
    return {
        available: true,
        items: page.items.slice(0, limit).map((item) => ({
            id: item.id,
            title: item.title,
            source: item.source,
            canonicalUrl: item.url,
            labels: item.labels,
        })),
    };
}
