import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import {
    COMPUTATION_PARAMS_MAX_BYTES,
    ComputationError,
    type ComputationReceiptV1,
    getComputationRunStatus,
    listPageComputationRuns,
    planComputation,
    readAdmission,
    readComputationDefinition,
    readPageMarkdown,
    resolveSafeVaultPath,
    runDirPath,
    VaultPathEscapeError,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { resolveImplementationSha } from '../wiki/computation';
import type { WikiBoardVaultConfig } from './wiki';

/**
 * Native Spur Board attested computation read + guarded preview/confirm action endpoints
 * (feature I5 / task 0488 / ADR-065 §8.6).
 */

export const COMPUTATION_TOKEN_TTL_MS = 5 * 60 * 1000;
/** COMPUTATION_ACTION_MAX_BODY_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_ACTION_MAX_BODY_BYTES = 8 * 1024;

/** ComputationActionKind (ADR-065 wiki attested computation). */
export type ComputationActionKind = 'admit' | 'revoke' | 'run-and-check';

const VALID_ACTIONS = new Set<ComputationActionKind>(['admit', 'revoke', 'run-and-check']);
const ALLOWED_PREVIEW_KEYS = new Set(['action', 'pagePath', 'params']);
const ALLOWED_CONFIRM_KEYS = new Set(['token']);
const RUN_ID_RE = /^run_[0-9a-zA-Z-]+$/;

interface PendingComputationToken {
    token: string;
    vaultId: string;
    pagePath: string;
    action: ComputationActionKind;
    definitionSha: string;
    approvalEpoch: number;
    planSha?: string;
    parametersSha?: string;
    rawParamsJson?: string;
    implementationSha: string;
    cliEntryPath: string;
    expiresAtMs: number;
}

/** ComputationCliSpawnResult (ADR-065 wiki attested computation). */
export interface ComputationCliSpawnResult {
    exitCode: number;
    stdout: string;
    stderr: string;
}

/** ComputationCliRunner (ADR-065 wiki attested computation). */
export type ComputationCliRunner = (input: {
    cliEntryPath: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
}) => Promise<ComputationCliSpawnResult>;

function jsonRes(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    });
}

function defaultCliEntryPath(): string {
    const argv1 = process.argv[1] ?? '';
    if (argv1.endsWith('/dist/index.js') || argv1.endsWith('\\dist\\index.js')) return argv1;
    return resolve(dirname(import.meta.path), '../../dist/index.js');
}

async function defaultRunCli(input: {
    cliEntryPath: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
}): Promise<ComputationCliSpawnResult> {
    const res = await new NodeProcessExecutor().run({
        command: process.execPath,
        args: [input.cliEntryPath, ...input.args],
        cwd: input.cwd,
        env: { ...process.env, ...input.env } as Record<string, string>,
        timeout: 60_000,
    });
    return { exitCode: res.exitCode ?? 1, stdout: res.stdout, stderr: res.stderr };
}

function checkActionGuards(req: Request, options: { allowActions: boolean; boardOrigin?: string }): Response | null {
    if (!options.allowActions) {
        return jsonRes({ code: 'wiki.actions.disabled', message: 'Board actions are disabled.' }, 403);
    }
    const url = new URL(req.url);
    const expectedOrigin = options.boardOrigin ?? url.origin;
    const origin = req.headers.get('origin');
    if (origin === null || origin !== expectedOrigin) {
        return jsonRes({ code: 'board.origin.refused', message: 'Exact Board Origin header is required.' }, 403);
    }
    const host = req.headers.get('host');
    const expectedHost = new URL(expectedOrigin).host;
    if (host === null || host.toLowerCase() !== expectedHost.toLowerCase()) {
        return jsonRes({ code: 'board.host.refused', message: 'Host header does not match Board host.' }, 403);
    }
    if (req.headers.get('x-kk-action') !== '1') {
        return jsonRes({ code: 'board.action_header.missing', message: 'Header X-KK-Action: 1 is required.' }, 403);
    }
    return null;
}

async function readBoundedJsonObject(
    req: Request,
    allowedKeys: ReadonlySet<string>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
    const text = await req.text();
    if (Buffer.byteLength(text, 'utf8') > COMPUTATION_ACTION_MAX_BODY_BYTES) {
        return {
            ok: false,
            response: jsonRes({ code: 'computation.body.too_large', message: 'Request body exceeds 8 KiB.' }, 413),
        };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {
            ok: false,
            response: jsonRes({ code: 'computation.body.invalid', message: 'Invalid JSON body.' }, 400),
        };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return {
            ok: false,
            response: jsonRes({ code: 'computation.body.invalid', message: 'Body must be a JSON object.' }, 400),
        };
    }
    const record = parsed as Record<string, unknown>;
    for (const key of Object.keys(record)) {
        if (!allowedKeys.has(key)) {
            return {
                ok: false,
                response: jsonRes(
                    { code: 'computation.body.unexpected_key', message: `Unexpected field '${key}'.` },
                    400,
                ),
            };
        }
    }
    return { ok: true, data: record };
}

function parseJsonStdout(stdout: string): unknown {
    const trimmed = stdout.trim();
    if (trimmed === '') return null;
    try {
        return JSON.parse(trimmed) as unknown;
    } catch {
        return { raw: trimmed };
    }
}

/** createWikiBoardComputations (ADR-065 wiki attested computation). */
export function createWikiBoardComputations(options: {
    vaults: readonly WikiBoardVaultConfig[];
    allowActions: boolean;
    boardOrigin?: string;
    cliEntryPath?: string;
    fileSystem?: FileSystem;
    runCli?: ComputationCliRunner;
    now?: () => number;
}): {
    handleRequest(req: Request): Promise<Response | null>;
} {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const runCli = options.runCli ?? defaultRunCli;
    const now = options.now ?? (() => Date.now());
    const vaultMap = new Map(options.vaults.map((v) => [v.id, v]));
    const tokens = new Map<string, PendingComputationToken>();
    const consumedTokens = new Set<string>();

    const resolveEntry = (): string => options.cliEntryPath ?? defaultCliEntryPath();

    return {
        async handleRequest(req: Request): Promise<Response | null> {
            const url = new URL(req.url);
            const path = url.pathname;

            // 1. GET /api/wiki/vaults/:vaultId/computations/runs?path=...&cursor=...
            const runsMatch = /^\/api\/wiki\/vaults\/([^/]+)\/computations\/runs$/.exec(path);
            if (runsMatch !== null) {
                if (req.method !== 'GET') return jsonRes({ code: 'wiki.method', message: 'Method not allowed' }, 405);
                const vault = vaultMap.get(decodeURIComponent(runsMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const relPath = (url.searchParams.get('path') ?? '').trim();
                if (relPath === '') {
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Missing path query parameter' }, 400);
                }
                try {
                    resolveSafeVaultPath(vault.contentDir, relPath, fs);
                } catch (err) {
                    if (err instanceof VaultPathEscapeError) {
                        return jsonRes({ code: 'wiki.path.forbidden', message: err.message }, 403);
                    }
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Invalid page path' }, 400);
                }
                const cursorRaw = url.searchParams.get('cursor');
                const cursor = cursorRaw !== null && /^\d+$/.test(cursorRaw) ? Number(cursorRaw) : undefined;
                const implementationSha = await resolveImplementationSha({
                    requireBuiltEntry: false,
                    cliEntryPath: resolveEntry(),
                    fileSystem: fs,
                });
                const listed = await listPageComputationRuns({
                    vaultRoot: vault.root,
                    contentDir: vault.contentDir,
                    pagePath: relPath,
                    implementationSha,
                    cursor,
                    fileSystem: fs,
                });
                return jsonRes({
                    vaultId: vault.id,
                    pagePath: relPath,
                    runs: listed.runs,
                    nextCursor: listed.nextCursor,
                });
            }

            // 2. GET /api/wiki/vaults/:vaultId/computation-runs/:runId
            const runDetailMatch = /^\/api\/wiki\/vaults\/([^/]+)\/computation-runs\/([^/]+)$/.exec(path);
            if (runDetailMatch !== null) {
                if (req.method !== 'GET') return jsonRes({ code: 'wiki.method', message: 'Method not allowed' }, 405);
                const vault = vaultMap.get(decodeURIComponent(runDetailMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const runId = decodeURIComponent(runDetailMatch[2] ?? '');
                if (!RUN_ID_RE.test(runId)) {
                    return jsonRes({ code: 'computation.run.invalid_id', message: `Invalid runId '${runId}'` }, 400);
                }
                const dir = runDirPath(vault.root, runId);
                const receiptPath = join(dir, 'receipt.json');
                if (!(await fs.exists(receiptPath))) {
                    return jsonRes({ code: 'computation.run.not_found', message: `Run '${runId}' not found` }, 404);
                }
                const implementationSha = await resolveImplementationSha({
                    requireBuiltEntry: false,
                    cliEntryPath: resolveEntry(),
                    fileSystem: fs,
                });
                const status = await getComputationRunStatus({
                    vaultRoot: vault.root,
                    contentDir: vault.contentDir,
                    runId,
                    implementationSha,
                    fileSystem: fs,
                });
                let receipt: ComputationReceiptV1 | null = null;
                try {
                    receipt = JSON.parse(await fs.readFile(receiptPath)) as ComputationReceiptV1;
                } catch {
                    receipt = null;
                }
                return jsonRes({
                    vaultId: vault.id,
                    runId,
                    status,
                    receipt,
                });
            }

            // 3. POST /api/wiki/vaults/:vaultId/computations/actions/preview
            const previewMatch = /^\/api\/wiki\/vaults\/([^/]+)\/computations\/actions\/preview$/.exec(path);
            if (previewMatch !== null) {
                if (req.method !== 'POST') return jsonRes({ code: 'wiki.method', message: 'Method not allowed' }, 405);
                const guardFailure = checkActionGuards(req, {
                    allowActions: options.allowActions,
                    boardOrigin: options.boardOrigin,
                });
                if (guardFailure !== null) return guardFailure;

                const vault = vaultMap.get(decodeURIComponent(previewMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);

                const bodyRes = await readBoundedJsonObject(req, ALLOWED_PREVIEW_KEYS);
                if (!bodyRes.ok) return bodyRes.response;

                const action = bodyRes.data.action;
                const pagePath = bodyRes.data.pagePath;
                if (typeof action !== 'string' || !VALID_ACTIONS.has(action as ComputationActionKind)) {
                    return jsonRes({ code: 'computation.action.invalid', message: 'Unsupported action.' }, 400);
                }
                if (typeof pagePath !== 'string' || pagePath.trim() === '') {
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Missing pagePath.' }, 400);
                }

                try {
                    resolveSafeVaultPath(vault.contentDir, pagePath, fs);
                } catch (err) {
                    if (err instanceof VaultPathEscapeError) {
                        return jsonRes({ code: 'wiki.path.forbidden', message: err.message }, 403);
                    }
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Invalid pagePath.' }, 400);
                }

                const cliEntryPath = resolveEntry();
                let implementationSha: string;
                try {
                    implementationSha = await resolveImplementationSha({
                        requireBuiltEntry: true,
                        cliEntryPath,
                        fileSystem: fs,
                    });
                } catch (err) {
                    return jsonRes(
                        {
                            code: err instanceof ComputationError ? err.code : 'computation.entry.source_refused',
                            message: err instanceof Error ? err.message : String(err),
                        },
                        500,
                    );
                }

                try {
                    const md = await readPageMarkdown(vault.contentDir, pagePath, fs);
                    const def = readComputationDefinition(md, pagePath);
                    const admission = await readAdmission(vault.root, pagePath, fs);
                    const approvalEpoch = admission?.approvalEpoch ?? 0;

                    let planSha: string | undefined;
                    let parametersSha: string | undefined;
                    let rawParamsJson: string | undefined;

                    if (action === 'run-and-check') {
                        const paramsObj = bodyRes.data.params ?? {};
                        if (typeof paramsObj !== 'object' || paramsObj === null || Array.isArray(paramsObj)) {
                            return jsonRes(
                                { code: 'computation.params.invalid', message: 'params must be a JSON object.' },
                                400,
                            );
                        }
                        rawParamsJson = JSON.stringify(paramsObj);
                        if (Buffer.byteLength(rawParamsJson, 'utf8') > COMPUTATION_PARAMS_MAX_BYTES) {
                            return jsonRes(
                                { code: 'computation.params.too_large', message: 'params exceed 4 KiB.' },
                                400,
                            );
                        }
                        const plan = await planComputation({
                            vaultRoot: vault.root,
                            contentDir: vault.contentDir,
                            pagePath,
                            rawParamsJson,
                            implementationSha,
                            fileSystem: fs,
                        });
                        planSha = plan.planSha;
                        parametersSha = plan.parametersSha;
                    }

                    const token = `tok_${randomUUID().replace(/-/g, '')}`;
                    const expiresAtMs = now() + COMPUTATION_TOKEN_TTL_MS;
                    tokens.set(token, {
                        token,
                        vaultId: vault.id,
                        pagePath,
                        action: action as ComputationActionKind,
                        definitionSha: def.definitionSha,
                        approvalEpoch,
                        planSha,
                        parametersSha,
                        rawParamsJson,
                        implementationSha,
                        cliEntryPath,
                        expiresAtMs,
                    });

                    return jsonRes({
                        token,
                        expiresAt: new Date(expiresAtMs).toISOString(),
                        action,
                        vaultId: vault.id,
                        pagePath,
                        definitionSha: def.definitionSha,
                        approvalEpoch,
                        ...(planSha !== undefined ? { planSha } : {}),
                        ...(parametersSha !== undefined ? { parametersSha } : {}),
                        implementationSha,
                    });
                } catch (err) {
                    const code = err instanceof ComputationError ? err.code : 'computation.preview.failed';
                    return jsonRes({ code, message: err instanceof Error ? err.message : String(err) }, 422);
                }
            }

            // 4. POST /api/wiki/vaults/:vaultId/computations/actions/confirm
            const confirmMatch = /^\/api\/wiki\/vaults\/([^/]+)\/computations\/actions\/confirm$/.exec(path);
            if (confirmMatch !== null) {
                if (req.method !== 'POST') return jsonRes({ code: 'wiki.method', message: 'Method not allowed' }, 405);
                const guardFailure = checkActionGuards(req, {
                    allowActions: options.allowActions,
                    boardOrigin: options.boardOrigin,
                });
                if (guardFailure !== null) return guardFailure;

                const vault = vaultMap.get(decodeURIComponent(confirmMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);

                const bodyRes = await readBoundedJsonObject(req, ALLOWED_CONFIRM_KEYS);
                if (!bodyRes.ok) return bodyRes.response;

                const tokenId = bodyRes.data.token;
                if (typeof tokenId !== 'string' || tokenId.trim() === '') {
                    return jsonRes({ code: 'computation.token.invalid', message: 'Missing token.' }, 400);
                }

                if (consumedTokens.has(tokenId)) {
                    return jsonRes(
                        { code: 'computation.token.replayed', message: 'Token has already been consumed.' },
                        409,
                    );
                }

                const pending = tokens.get(tokenId);
                if (pending === undefined) {
                    return jsonRes({ code: 'computation.token.invalid', message: 'Unknown or invalid token.' }, 404);
                }

                // Atomic single-use consumption BEFORE any validation/execution
                tokens.delete(tokenId);
                consumedTokens.add(tokenId);

                if (now() > pending.expiresAtMs) {
                    return jsonRes({ code: 'computation.token.expired', message: 'Action token has expired.' }, 410);
                }
                if (pending.vaultId !== vault.id) {
                    return jsonRes(
                        { code: 'computation.token.vault_mismatch', message: 'Token belongs to a different vault.' },
                        409,
                    );
                }

                // Re-verify built CLI bundle identity
                let currentImplSha: string;
                try {
                    currentImplSha = await resolveImplementationSha({
                        requireBuiltEntry: true,
                        cliEntryPath: pending.cliEntryPath,
                        fileSystem: fs,
                    });
                } catch (err) {
                    return jsonRes(
                        {
                            code: 'computation.runtime.changed',
                            message: err instanceof Error ? err.message : String(err),
                        },
                        409,
                    );
                }
                if (currentImplSha !== pending.implementationSha) {
                    return jsonRes(
                        {
                            code: 'computation.runtime.changed',
                            message: 'CLI bundle digest changed since preview; re-preview required.',
                        },
                        409,
                    );
                }

                // Re-verify page definition and admission epoch have not drifted
                try {
                    const md = await readPageMarkdown(vault.contentDir, pending.pagePath, fs);
                    const def = readComputationDefinition(md, pending.pagePath);
                    const admission = await readAdmission(vault.root, pending.pagePath, fs);
                    const currentEpoch = admission?.approvalEpoch ?? 0;
                    if (def.definitionSha !== pending.definitionSha || currentEpoch !== pending.approvalEpoch) {
                        return jsonRes(
                            {
                                code: 'computation.plan.stale',
                                message: 'Definition or admission changed since preview; re-preview required.',
                            },
                            409,
                        );
                    }
                } catch (err) {
                    return jsonRes(
                        {
                            code: 'computation.plan.stale',
                            message: err instanceof Error ? err.message : String(err),
                        },
                        409,
                    );
                }

                const cliEnv: Record<string, string> = {
                    KK_WIKI_ROOT: vault.root,
                    KK_WIKI_RAW: join(vault.root, 'raw'),
                    KK_WIKI_CONTENT: vault.contentDir,
                };

                if (pending.action === 'admit') {
                    const out = await runCli({
                        cliEntryPath: pending.cliEntryPath,
                        args: [
                            'wiki',
                            'computation',
                            'admit',
                            pending.pagePath,
                            '--expected-definition',
                            pending.definitionSha,
                            '--json',
                        ],
                        cwd: vault.root,
                        env: cliEnv,
                    });
                    const parsed = parseJsonStdout(out.stdout);
                    if (out.exitCode !== 0) {
                        return jsonRes({ ok: false, action: 'admit', result: parsed, stderr: out.stderr }, 422);
                    }
                    return jsonRes({
                        ok: true,
                        action: 'admit',
                        vaultId: vault.id,
                        pagePath: pending.pagePath,
                        result: parsed,
                    });
                }

                if (pending.action === 'revoke') {
                    const out = await runCli({
                        cliEntryPath: pending.cliEntryPath,
                        args: ['wiki', 'computation', 'revoke', pending.pagePath, '--json'],
                        cwd: vault.root,
                        env: cliEnv,
                    });
                    const parsed = parseJsonStdout(out.stdout);
                    if (out.exitCode !== 0) {
                        return jsonRes({ ok: false, action: 'revoke', result: parsed, stderr: out.stderr }, 422);
                    }
                    return jsonRes({
                        ok: true,
                        action: 'revoke',
                        vaultId: vault.id,
                        pagePath: pending.pagePath,
                        result: parsed,
                    });
                }

                // run-and-check: write server-owned temp params file, execute run, then attest returned runId
                const tmpDir = join(vault.root, '.kk', 'wiki', 'computations', 'tmp');
                const paramsFile = join(tmpDir, `${pending.token}.params.json`);
                await fs.writeFile(paramsFile, pending.rawParamsJson ?? '{}');
                try {
                    const runOut = await runCli({
                        cliEntryPath: pending.cliEntryPath,
                        args: [
                            'wiki',
                            'computation',
                            'run',
                            pending.pagePath,
                            '--params',
                            paramsFile,
                            '--expected-plan',
                            pending.planSha ?? '',
                            '--json',
                        ],
                        cwd: vault.root,
                        env: cliEnv,
                    });
                    const runParsed = parseJsonStdout(runOut.stdout) as {
                        receipt?: { runId?: string };
                    } | null;
                    if (runOut.exitCode !== 0 || !runParsed?.receipt?.runId) {
                        return jsonRes(
                            {
                                ok: false,
                                action: 'run-and-check',
                                stage: 'run',
                                result: runParsed,
                                stderr: runOut.stderr,
                            },
                            422,
                        );
                    }
                    const runId = runParsed.receipt.runId;
                    const attestOut = await runCli({
                        cliEntryPath: pending.cliEntryPath,
                        args: ['wiki', 'computation', 'attest', runId, '--json'],
                        cwd: vault.root,
                        env: cliEnv,
                    });
                    const attestParsed = parseJsonStdout(attestOut.stdout);
                    const status = await getComputationRunStatus({
                        vaultRoot: vault.root,
                        contentDir: vault.contentDir,
                        runId,
                        implementationSha: currentImplSha,
                        fileSystem: fs,
                    });
                    return jsonRes({
                        ok: attestOut.exitCode === 0,
                        action: 'run-and-check',
                        vaultId: vault.id,
                        pagePath: pending.pagePath,
                        runId,
                        run: runParsed,
                        attestation: attestParsed,
                        status,
                    });
                } finally {
                    if (await fs.exists(paramsFile)) {
                        await fs.deleteFile(paramsFile);
                    }
                }
            }

            return null;
        },
    };
}
