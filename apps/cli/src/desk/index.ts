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
    type ExportedFile,
    type ExportOptions,
    type ExportResult,
    exportHashesOf,
    exportProduction,
    figureNamesOf,
    sha256,
} from './export';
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
    EDIT_RATIO_LOWER,
    EDIT_RATIO_UPPER,
    editRatio,
    type ImportedMetric,
    importMetrics,
    LEARN_MIN_SAMPLES,
    learnRules,
    parseMetricsCsv,
    proposeRules,
} from './learn';
export {
    assembleArticle,
    type DeskImage,
    type DeskPlan,
    DeskPlanSchema,
    deskImageWriter,
    type ProduceOptions,
    type ProduceResult,
    type ProduceRunners,
    type ProduceStageOptions,
    produceArticle,
    produceDraft,
    producePlan,
    storedPlan,
} from './produce';
export {
    applyPatch,
    applyRevision,
    type ReviseOptions,
    type ReviseResult,
    type ReviseRunners,
    type RevisionPatch,
    type RevisionProposal,
} from './revise';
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
    composeVoicePrompt,
    extractStyleFromSamples,
    extractStyleFromUrl,
    resolveStyleCard,
    type StyleExtractOptions,
    type StyleRunners,
    VOICE_REFERENCE_MAX,
    type VoicePrompt,
} from './style-extract';
export {
    BUILTIN_STYLE_PRESETS,
    type DeskStyleCard,
    type DeskStyleLocale,
    styleCatalog,
} from './style-presets';
