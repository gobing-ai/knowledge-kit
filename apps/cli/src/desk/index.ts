/**
 * The kk-desk CLI-side seam (ADR-069): durable config, SSRF-safe harvesting, the collect inbox, the
 * mutation whitelist. Persistence itself lives in `@gobing-ai/kk-store` (ADR-030 confines SQL and
 * the ts-db adapter to the store package), so this barrel never imports a database driver.
 */
export {
    type CollectInbox,
    type CollectInboxItem,
    type CollectInboxOptions,
    readCollectInbox,
} from './collect-inbox';
export {
    type DeskConfig,
    type DeskConfigPaths,
    type DeskWritingRule,
    deskConfigDir,
    deskConfigPaths,
    readDeskConfig,
    upsertDeskRule,
    writeDeskRules,
    writeDeskStyles,
} from './config';
export {
    assertPublicUrl,
    DESK_HARVEST_MAX_BYTES,
    DESK_HARVEST_MAX_REDIRECTS,
    DESK_HARVEST_TIMEOUT_MS,
    type HarvestDeps,
    type HarvestResult,
    harvestPublicUrl,
    htmlToText,
} from './harvest';
export {
    DESK_ITEM_STATUSES,
    DESK_PRODUCTION_KINDS,
    DeskCaptureUrlSchema,
    DeskItemPatchSchema,
    type DeskOp,
    DeskOpSchema,
    DeskUndoSchema,
    DeskUploadSchema,
    MAX_DESK_BODY_BYTES,
} from './schemas';
export {
    BUILTIN_STYLE_PRESETS,
    type DeskStyleCard,
    type DeskStyleLocale,
    styleCatalog,
} from './style-presets';
