import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { appendWikiEvent, type PageRevisionRef, readWikiEvents, reduceWikiInputs } from './journal';
import { parseFrontmatter } from './page';
import { applyManagedWrites, type PlannedFileWrite, resolveSafeVaultPath, sha256Hex, vaultMetaDir } from './recovery';

/**
 * Reviewed, source-backed wiki proposals (ADR-063, docs/design/kk-wiki-workspace.md §§4-6).
 *
 * `wiki-authoring` proposes structured changes; `kk-wiki` validates paths, provenance, and
 * preimage hashes, stores the durable proposal under `.kk/wiki/proposals/<proposalId>.json`, and
 * applies only explicitly accepted proposals through `0471`'s guarded recovery seam with an
 * idempotent `(proposalDigest, preimages)` application key.
 */

/** One proposed canonical page create/update with required source locators. */
export interface WikiProposalChange {
    path: string;
    preimageSha256: string | null;
    content: string;
    sourceLocators: string[];
    summary?: string;
}

/** Structured proposal emitted by `wiki-authoring` or an external reviewable workflow. */
export interface WikiProposal {
    version: 1;
    proposalId: string;
    inputId: string;
    snapshotId: string;
    attemptId: string;
    createdAt: string;
    changes: WikiProposalChange[];
}

/** Per-file reviewable diff metadata returned by `validateWikiProposal`. */
export interface ProposalDiffEntry {
    path: string;
    action: 'create' | 'modify';
    preimageSha256: string | null;
    plannedSha256: string;
    sourceLocators: string[];
}

/** Result of `validateWikiProposal`. */
export interface ProposalValidationResult {
    valid: boolean;
    proposalId: string;
    proposalDigest: string;
    proposalKey: string;
    errors: string[];
    diffs: ProposalDiffEntry[];
}

/** Result of `applyWikiProposal`. */
export interface ProposalApplyResult {
    status: 'applied' | 'already-applied' | 'rejected' | 'conflicted';
    proposalId: string;
    proposalKey: string;
    operationId?: string;
    applied: string[];
    affectedPages: PageRevisionRef[];
    conflicts: string[];
}

/** Compute deterministic digest + idempotent application key binding proposal content and preimages. */
export function computeProposalKeys(proposal: WikiProposal): { proposalDigest: string; proposalKey: string } {
    const canonicalChanges = proposal.changes.map((c) => ({
        path: c.path,
        preimageSha256: c.preimageSha256,
        plannedSha256: sha256Hex(c.content),
        sourceLocators: [...c.sourceLocators].sort(),
    }));
    const proposalDigest = sha256Hex(
        JSON.stringify({
            inputId: proposal.inputId,
            snapshotId: proposal.snapshotId,
            changes: canonicalChanges,
        }),
    );
    const proposalKey = sha256Hex(
        JSON.stringify({
            proposalDigest,
            preimages: canonicalChanges.map((c) => [c.path, c.preimageSha256]),
        }),
    );
    return { proposalDigest, proposalKey };
}

function proposalsDir(vaultRoot: string): string {
    return join(vaultMetaDir(vaultRoot), 'proposals');
}

/** Validate a proposal against vault path containment, required provenance, and current preimages. */
export async function validateWikiProposal(options: {
    vaultRoot: string;
    contentDir: string;
    proposal: WikiProposal;
    persist?: boolean;
    fileSystem?: FileSystem;
}): Promise<ProposalValidationResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const { proposal } = options;
    const errors: string[] = [];
    const diffs: ProposalDiffEntry[] = [];

    if (proposal.version !== 1) errors.push('proposal.version must be 1');
    if (!proposal.proposalId?.trim()) errors.push('proposal.proposalId is required');
    if (!proposal.inputId?.trim()) errors.push('proposal.inputId is required');
    if (!proposal.snapshotId?.trim()) errors.push('proposal.snapshotId is required');
    if (!proposal.attemptId?.trim()) errors.push('proposal.attemptId is required');
    if (!Array.isArray(proposal.changes) || proposal.changes.length === 0) {
        errors.push('proposal.changes must contain at least one change');
    }

    for (const change of proposal.changes ?? []) {
        let fullPath: string;
        try {
            fullPath = resolveSafeVaultPath(options.contentDir, change.path, fs);
        } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
            continue;
        }
        if (!Array.isArray(change.sourceLocators) || change.sourceLocators.length === 0) {
            errors.push(`${change.path}: missing required sourceLocators`);
        }

        const exists = await fs.exists(fullPath);
        const existingContent = exists ? await fs.readFile(fullPath) : null;
        const actualPreimage = existingContent === null ? null : sha256Hex(existingContent);
        if (actualPreimage !== change.preimageSha256) {
            errors.push(
                `${change.path}: stale preimage (expected ${change.preimageSha256 ?? 'null'}, actual ${actualPreimage ?? 'null'})`,
            );
        }

        // Model output may never fabricate a human verification certification on a new/unverified page
        const proposedFm = parseFrontmatter(change.content);
        const existingFm = existingContent === null ? null : parseFrontmatter(existingContent);
        if (
            proposedFm.data.verified !== undefined &&
            JSON.stringify(proposedFm.data.verified) !== JSON.stringify(existingFm?.data.verified)
        ) {
            errors.push(`${change.path}: proposal cannot invent or alter human verification metadata`);
        }

        diffs.push({
            path: change.path,
            action: exists ? 'modify' : 'create',
            preimageSha256: change.preimageSha256,
            plannedSha256: sha256Hex(change.content),
            sourceLocators: [...(change.sourceLocators ?? [])],
        });
    }

    const { proposalDigest, proposalKey } = computeProposalKeys(proposal);
    const valid = errors.length === 0;

    if (valid && options.persist !== false) {
        const dir = proposalsDir(options.vaultRoot);
        await fs.ensureDir(dir);
        await fs.writeFile(join(dir, `${proposal.proposalId}.json`), `${JSON.stringify(proposal, null, 2)}\n`);
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:proposal-validate',
            fileSystem: fs,
            event: {
                inputId: proposal.inputId,
                snapshotId: proposal.snapshotId,
                attemptId: proposal.attemptId,
                kind: 'awaiting-review',
                data: { proposalId: proposal.proposalId, proposalDigest, proposalKey },
            },
        });
    }

    return { valid, proposalId: proposal.proposalId, proposalDigest, proposalKey, errors, diffs };
}

/** Apply an explicitly accepted proposal (idempotent by proposalKey) or record its rejection. */
export async function applyWikiProposal(options: {
    vaultRoot: string;
    contentDir: string;
    proposalId: string;
    reject?: boolean;
    fileSystem?: FileSystem;
}): Promise<ProposalApplyResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const file = join(proposalsDir(options.vaultRoot), `${options.proposalId}.json`);
    if (!(await fs.exists(file))) {
        throw new Error(`no validated proposal '${options.proposalId}' found`);
    }
    const proposal = JSON.parse(await fs.readFile(file)) as WikiProposal;
    const { proposalKey } = computeProposalKeys(proposal);

    if (options.reject === true) {
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:proposal-reject',
            fileSystem: fs,
            event: {
                inputId: proposal.inputId,
                snapshotId: proposal.snapshotId,
                attemptId: proposal.attemptId,
                kind: 'rejected',
                data: { proposalId: proposal.proposalId, proposalKey },
            },
        });
        return {
            status: 'rejected',
            proposalId: proposal.proposalId,
            proposalKey,
            applied: [],
            affectedPages: [],
            conflicts: [],
        };
    }

    const { events } = await readWikiEvents(options.vaultRoot, fs);
    const existing = reduceWikiInputs(events).get(proposal.inputId);
    if (existing?.appliedProposalKeys.includes(proposalKey) === true) {
        return {
            status: 'already-applied',
            proposalId: proposal.proposalId,
            proposalKey,
            applied: [],
            affectedPages: existing.affectedPages,
            conflicts: [],
        };
    }

    const writes: PlannedFileWrite[] = proposal.changes.map((c) => ({
        path: c.path,
        content: c.content,
        preimageSha256: c.preimageSha256,
    }));
    const outcome = await applyManagedWrites({
        vaultRoot: options.vaultRoot,
        contentDir: options.contentDir,
        kind: 'proposal',
        writes,
        fileSystem: fs,
    });

    if (outcome.status === 'conflicted') {
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:proposal-apply',
            fileSystem: fs,
            event: {
                inputId: proposal.inputId,
                snapshotId: proposal.snapshotId,
                attemptId: proposal.attemptId,
                operationId: outcome.operationId,
                kind: 'conflicted',
                data: { proposalId: proposal.proposalId, proposalKey, conflicts: outcome.conflicts.map((c) => c.path) },
            },
        });
        return {
            status: 'conflicted',
            proposalId: proposal.proposalId,
            proposalKey,
            operationId: outcome.operationId,
            applied: [],
            affectedPages: [],
            conflicts: outcome.conflicts.map((c) => c.path),
        };
    }

    const affectedPages: PageRevisionRef[] = proposal.changes.map((c) => ({
        path: c.path,
        sha256: sha256Hex(c.content),
    }));
    await appendWikiEvent({
        vaultRoot: options.vaultRoot,
        owner: 'kk:proposal-apply',
        fileSystem: fs,
        event: {
            inputId: proposal.inputId,
            snapshotId: proposal.snapshotId,
            attemptId: proposal.attemptId,
            operationId: outcome.operationId,
            kind: 'completed',
            data: { proposalId: proposal.proposalId, proposalKey, affectedPages },
        },
    });

    return {
        status: 'applied',
        proposalId: proposal.proposalId,
        proposalKey,
        operationId: outcome.operationId,
        applied: outcome.applied,
        affectedPages,
        conflicts: [],
    };
}
