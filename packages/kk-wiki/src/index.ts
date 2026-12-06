export {
    attestComputationRun,
    type ComputationRunSummary,
    getComputationRunStatus,
    listPageComputationRuns,
} from './attestation';
export {
    type CompiledVault,
    compileIndex,
    compileMap,
    lintCompiledMap,
    needsWrite,
    type RenderedIndexMarkers,
    renderIndexMarkers,
} from './compile';
export {
    buildComputationPlan,
    evaluateComputationProgram,
    parseSourceInputUri,
    type ResolvedSourceDataset,
    resolveCapturedSource,
    validateComputationParameters,
} from './computation';
export {
    assertValidFieldName,
    type CapturedSourceBinding,
    COMPUTATION_ATTESTER_RESOURCE,
    COMPUTATION_BUDGET_MS,
    COMPUTATION_DEF_MAX_BYTES,
    COMPUTATION_ENVELOPE_MAX_BYTES,
    COMPUTATION_EXECUTOR_RESOURCE,
    COMPUTATION_MAX_DIGITS,
    COMPUTATION_MAX_FIELDS,
    COMPUTATION_MAX_ROWS,
    COMPUTATION_MAX_VALUE_CHARS,
    COMPUTATION_PARAMS_MAX_BYTES,
    COMPUTATION_RECEIPT_MAX_BYTES,
    COMPUTATION_RUNTIME,
    COMPUTATION_SOURCE_MAX_BYTES,
    COMPUTATION_TYPE,
    ComputationError,
    type ComputationParameterDecl,
    type ComputationPlanV1,
    type ComputationProgram,
    type ComputationReceiptV1,
    type ComputationResultValue,
    type ComputationSourceDecl,
    type ComputationStatusV1,
    type ComputationVerdictV1,
    type ComputationWhereClause,
    canonicalComputationJson,
    formatScaledDecimal,
    type ParsedComputationDefinition,
    parseCanonicalInteger,
    parseScaledDecimal,
    readComputationDefinition,
} from './computation-contract';
export {
    admissionFilePath,
    admissionKey,
    admitComputation,
    type ComputationAdmissionRecord,
    type ComputationRunRegistration,
    computationsDir,
    planComputation,
    readAdmission,
    readPageMarkdown,
    readVaultId,
    revokeComputation,
    runComputation,
    runDirPath,
} from './computation-evidence';
export { type ComputationIo, type ComputationLockHandle, defaultComputationIo } from './computation-io';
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
    runWikiFileNormalization,
    type SourceLocator,
    validateFileNormalization,
    WIKI_FILE_MAX_BYTES,
    WIKI_TEXT_MAX_BYTES,
    type WikiMediaFormat,
    type WikiMediaKind,
    writeFileNormalization,
} from './file-capture';
export type { FindingCode, FindingRecord } from './findings';
export {
    applyGc,
    type GcPlan,
    listRawSnapshotPaths,
    planGc,
    snapshotTokenMap,
    snapshotTokens,
} from './gc';
export {
    buildVaultIndex,
    extractLinks,
    findLegacyWikilinks,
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
export {
    findMentions,
    fixLinks,
    formatRelativeMdLink,
    LinkFixConflictError,
    type LinkFixResult,
    linkTitlesInText,
    type Mention,
} from './link';
export { type LintOptions, lintExitCode, lintPages } from './lint';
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
    MigrateOkfConflictError,
    type MigrateOkfOptions,
    type MigrateOkfReport,
    type MigratePagePlan,
    migrateVaultToOkf,
} from './migrate-okf';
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
    extractSourceTokens,
    FrontmatterError,
    isSnapshotClaim,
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
    type WikiSourceRef,
    WikiSourceRefSchema,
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
export { type SynthesizeInput, type SynthesizeResult, SynthesizeTargetError, synthesizePage } from './synthesize';
export { normalizeTag, normalizeTags, TagTokenError, unionTags } from './tag';
export {
    applyWrite,
    applyWriteToPage,
    type GuardDecision,
    guardHeading,
    type WriteMode,
    type WriteResult,
} from './write';
