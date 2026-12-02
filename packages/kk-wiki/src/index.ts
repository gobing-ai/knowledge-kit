export { type CompiledVault, compileIndex, needsWrite } from './compile';
export { type PackedContext, packContext } from './context';
export {
    type EvalCaseResult,
    type EvalCategory,
    type EvalStrategySummary,
    evaluateBilingualRetrieval,
    type RetrievalEvalQuery,
    type RetrievalEvalReport,
} from './eval';
export {
    captureWikiFile,
    captureWikiLocalFile,
    detectMediaKind,
    type FileCaptureManifest,
    type FileNormalization,
    type FileNormalizationSegment,
    locatorString,
    type SourceLocator,
    validateFileNormalization,
    WIKI_FILE_MAX_BYTES,
    WIKI_TEXT_MAX_BYTES,
    type WikiMediaFormat,
    type WikiMediaKind,
    writeFileNormalization,
} from './file-capture';
export type { FindingCode, FindingRecord } from './findings';
export { applyGc, type GcPlan, planGc } from './gc';
export {
    buildVaultIndex,
    extractLinks,
    type LinkRef,
    type ReservedDocument,
    resolveLink,
    scanLines,
    type VaultIndex,
    type VaultPageEntry,
} from './graph';
export {
    appendWikiEvent,
    type CaptureInputResult,
    captureWikiInput,
    deriveInputId,
    type InputAttemptRecord,
    type InputRecord,
    type InputStatus,
    journalPath,
    type PageRevisionRef,
    type ReadJournalResult,
    readWikiEvents,
    reduceWikiInputs,
    renderLogProjection,
    type WikiEvent,
} from './journal';
export { findMentions, fixLinks, type LinkFixResult, linkTitlesInText, type Mention } from './link';
export { lintExitCode, lintPages } from './lint';
export {
    createMarkitdownRunner,
    type MarkitdownRunner,
    type MarkitdownRunnerOptions,
    MissingNormalizerError,
    type NormalizerInput,
    type NormalizerKind,
} from './markitdown';
export { type MergeResult, mergePages } from './merge';
export {
    buildGraphNeighborhood,
    GRAPH_NEIGHBORHOOD_MAX_EDGES,
    GRAPH_NEIGHBORHOOD_MAX_NODES,
    type GraphNeighborhood,
    type GraphNeighborhoodDiagnostic,
    type GraphNeighborhoodEdge,
    type GraphNeighborhoodNode,
} from './neighborhood';
export {
    exportOkfBundle,
    importOkfBundle,
    type OkfCompatibilityReport,
    type OkfExportResult,
    type SourceRef,
} from './okf';
export {
    classifyDocumentKind,
    type DocumentKind,
    extractExtensions,
    FrontmatterError,
    type PageFrontmatter,
    PageFrontmatterSchema,
    type PageType,
    PageTypeSchema,
    type ParsedFrontmatter,
    parseFrontmatter,
    parsePage,
    renderPage,
    resolveSlug,
    type VaultPage,
} from './page';
export {
    applyWikiProposal,
    computeProposalKeys,
    type ProposalApplyResult,
    type ProposalDiffEntry,
    type ProposalValidationResult,
    validateWikiProposal,
    type WikiProposal,
    type WikiProposalChange,
} from './proposal';
export { type PublishResult, publishVault } from './publish';
export { type QueryHit, rankPages, tokenizeQuery } from './query';
export {
    deriveTitle,
    RAW_SOURCE_TYPES,
    type RawSnapshot,
    type RawSourceType,
    rawSnapshotId,
    readRawSnapshot,
    renderRawSnapshot,
    type WriteRawSnapshotInput,
    writeRawSnapshot,
} from './raw';
export {
    type ApplyOperationResult,
    acquireVaultLock,
    applyManagedWrites,
    listIncompleteOperations,
    type OperationConflict,
    type OperationManifest,
    type OperationTarget,
    type PlannedFileWrite,
    recoverOperation,
    resolveSafeVaultPath,
    sha256Hex,
    VaultLockError,
    type VaultLockHandle,
    VaultPathEscapeError,
    vaultMetaDir,
} from './recovery';
export { SUMMARY_HEADING, type SummarizeResult, summarizePage } from './summarize';
export { type ResolvedRemote, resolveRemote, UnknownRemoteError } from './sync';
export { type SynthesizeInput, type SynthesizeResult, synthesizePage } from './synthesize';
export {
    applyWrite,
    applyWriteToPage,
    type GuardDecision,
    guardHeading,
    type WriteMode,
    type WriteResult,
} from './write';
