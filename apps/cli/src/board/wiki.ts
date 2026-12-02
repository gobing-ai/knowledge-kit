import { join, relative } from 'node:path';
import {
    buildGraphNeighborhood,
    buildVaultIndex,
    COMPUTATION_TYPE,
    type FileCaptureManifest,
    parseFrontmatter,
    rankPages,
    readAdmission,
    readComputationDefinition,
    readWikiEvents,
    reduceWikiInputs,
    resolveLink,
    resolveSafeVaultPath,
    sha256Hex,
    VaultPathEscapeError,
    validateWikiProposal,
    vaultMetaDir,
    WIKI_FILE_MAX_BYTES,
    type WikiProposal,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';

/**
 * Native Spur Board wiki reader adapter (feature I2 / task 0477 / ADR-063).
 *
 * Exposes read-only endpoints constrained to server-configured vault IDs with strict symlink/
 * realpath containment and inert HTML escaping. Never accepts arbitrary filesystem paths.
 */

/** Server-configured vault entry selectable by ID from the Board UI. */
export interface WikiBoardVaultConfig {
    id: string;
    name: string;
    root: string;
    contentDir: string;
}

/** Heading outline item for page navigation. */
export interface WikiOutlineItem {
    level: number;
    text: string;
    id: string;
}

/** Advisory trust/freshness projection (never claims human verification when absent). */
export interface WikiTrustProjection {
    verified: boolean;
    advisory: string;
    updatedAt: string;
    staleSource: boolean;
}

const UNSAFE_SCHEME = /^\s*(javascript|vbscript|data)\s*:/i;

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeHref(href: string): string {
    const trimmed = href.trim();
    if (UNSAFE_SCHEME.test(trimmed)) return '#blocked-unsafe-url';
    return escapeHtml(trimmed);
}

/** Render Markdown to inert HTML: escapes raw HTML and neutralizes executable URL schemes. */
export function renderSafeInertHtml(markdown: string): string {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const out: string[] = [];
    let inFence = false;

    for (const raw of lines) {
        if (/^\s*```/.test(raw)) {
            out.push(inFence ? '</code></pre>' : '<pre><code>');
            inFence = !inFence;
            continue;
        }
        if (inFence) {
            out.push(`${escapeHtml(raw)}\n`);
            continue;
        }
        const heading = /^(#{1,6})\s+(.+)$/.exec(raw);
        if (heading !== null) {
            const level = heading[1]?.length ?? 1;
            out.push(`<h${level}>${escapeHtml(heading[2] ?? '')}</h${level}>`);
            continue;
        }
        if (raw.trim() === '') continue;
        const inline = escapeHtml(raw).replace(
            /\[([^\]]+)\]\(([^)]+)\)/g,
            (_m, label: string, href: string) =>
                `<a href="${sanitizeHref(href)}" rel="noopener noreferrer">${label}</a>`,
        );
        out.push(`<p>${inline}</p>`);
    }
    if (inFence) out.push('</code></pre>');
    return out.join('\n');
}

/** Extract heading outline entries from a Markdown body. */
export function extractOutline(markdown: string): WikiOutlineItem[] {
    const items: WikiOutlineItem[] = [];
    let inFence = false;
    for (const line of markdown.split('\n')) {
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            continue;
        }
        if (inFence) continue;
        const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
        if (match === null) continue;
        const text = match[2] ?? '';
        items.push({
            level: match[1]?.length ?? 1,
            text,
            id: text
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, '-')
                .replace(/^-+|-+$/g, ''),
        });
    }
    return items;
}

function jsonRes(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    });
}

/** Per-media-kind local normalizer availability returned by the wiki capabilities probe. */
export type WikiCapabilitiesMap = Record<'text' | 'pdf' | 'image' | 'audio', { available: boolean; reason?: string }>;

const PROBE_FAILED_CAPS: WikiCapabilitiesMap = {
    text: { available: false, reason: 'probe.failed' },
    pdf: { available: false, reason: 'probe.failed' },
    image: { available: false, reason: 'probe.failed' },
    audio: { available: false, reason: 'probe.failed' },
};

const CAPABILITIES_BUDGETS = {
    maxBytes: WIKI_FILE_MAX_BYTES,
    maxPages: 25,
    maxMegapixels: 20,
    maxAudioSec: 300,
};

async function defaultProbeCapabilities(): Promise<WikiCapabilitiesMap> {
    try {
        const res = await new NodeProcessExecutor().run({
            command: 'kk',
            args: ['stage', 'run', 'wiki-normalize-probe'],
            timeout: 10_000,
        });
        if (res.exitCode !== 0) return PROBE_FAILED_CAPS;
        const parsed = JSON.parse(res.stdout.trim()) as Partial<WikiCapabilitiesMap>;
        if (!parsed.text || !parsed.pdf || !parsed.image || !parsed.audio) return PROBE_FAILED_CAPS;
        return parsed as WikiCapabilitiesMap;
    } catch {
        return PROBE_FAILED_CAPS;
    }
}

async function scanComputationPages(
    contentDir: string,
    fs: FileSystem,
    existingPaths: ReadonlySet<string>,
): Promise<{ path: string; slug: string; title: string; type: string; updatedAt: string }[]> {
    const out: { path: string; slug: string; title: string; type: string; updatedAt: string }[] = [];
    const walk = async (dir: string): Promise<void> => {
        if (!(await fs.exists(dir))) return;
        for (const name of await fs.readDir(dir)) {
            if (name.startsWith('.')) continue;
            const full = join(dir, name);
            const st = await fs.stat(full);
            if (st?.isDirectory()) {
                await walk(full);
            } else if (name.endsWith('.md')) {
                const rel = relative(contentDir, full).replace(/\\/g, '/');
                if (existingPaths.has(rel)) continue;
                try {
                    const parsed = parseFrontmatter(await fs.readFile(full));
                    if (parsed.data.type !== COMPUTATION_TYPE) continue;
                    const title = typeof parsed.data.title === 'string' ? parsed.data.title : rel.replace(/\.md$/, '');
                    const updatedAt =
                        typeof parsed.data.updated_at === 'string'
                            ? parsed.data.updated_at
                            : typeof parsed.data.updated === 'string'
                              ? parsed.data.updated
                              : '';
                    out.push({
                        path: rel,
                        slug: rel.replace(/\.md$/, ''),
                        title,
                        type: COMPUTATION_TYPE,
                        updatedAt,
                    });
                } catch {
                    // Ignore unreadable/malformed files in list projection
                }
            }
        }
    };
    await walk(contentDir);
    out.sort((a, b) => a.path.localeCompare(b.path));
    return out;
}

/** Create the read-only HTTP handler for `/api/wiki/...` Board reader routes. */
export function createWikiBoardReader(options: {
    vaults: readonly WikiBoardVaultConfig[];
    fileSystem?: FileSystem;
    probeCapabilities?: () => Promise<WikiCapabilitiesMap>;
}): {
    handleRequest(req: Request): Promise<Response | null>;
    invalidateCapabilitiesCache(): void;
} {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const vaultMap = new Map(options.vaults.map((v) => [v.id, v]));
    let cachedCaps: { at: number; value: WikiCapabilitiesMap; failureEventId?: string } | null = null;

    return {
        invalidateCapabilitiesCache() {
            cachedCaps = null;
        },
        async handleRequest(req: Request): Promise<Response | null> {
            const url = new URL(req.url);
            const path = url.pathname;
            if (!path.startsWith('/api/wiki/')) return null;
            if (req.method !== 'GET') return jsonRes({ code: 'wiki.method', message: 'Method not allowed' }, 405);

            if (path === '/api/wiki/vaults') {
                return jsonRes({
                    vaults: options.vaults.map((v) => ({ id: v.id, name: v.name })),
                });
            }

            const pagesMatch = /^\/api\/wiki\/vaults\/([^/]+)\/pages$/.exec(path);
            if (pagesMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(pagesMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const index = await buildVaultIndex(vault.contentDir, fs);
                const q = (url.searchParams.get('q') ?? '').trim();
                const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? '50') || 50, 1), 200);
                const offset = Math.max(Number(url.searchParams.get('cursor') ?? '0') || 0, 0);

                const existingPaths = new Set(index.pages.map((p) => p.path));
                const compPages = await scanComputationPages(vault.contentDir, fs, existingPaths);

                const allItems =
                    q !== ''
                        ? [
                              ...rankPages(index, q, { limit: offset + limit + 1 }).map((hit) => ({
                                  path: hit.path,
                                  slug: index.byPath?.get(hit.path)?.slug ?? hit.path,
                                  title: hit.title,
                                  score: hit.score,
                              })),
                              ...compPages
                                  .filter(
                                      (c) =>
                                          c.title.toLowerCase().includes(q.toLowerCase()) ||
                                          c.path.toLowerCase().includes(q.toLowerCase()),
                                  )
                                  .map((c) => ({
                                      path: c.path,
                                      slug: c.slug,
                                      title: c.title,
                                      type: c.type,
                                      updatedAt: c.updatedAt,
                                  })),
                          ]
                        : [
                              ...index.pages.map((p) => ({
                                  path: p.path,
                                  slug: p.slug,
                                  title: p.frontmatter.title,
                                  type: p.frontmatter.type,
                                  updatedAt: p.frontmatter.updated_at,
                              })),
                              ...compPages,
                          ].sort((a, b) => a.path.localeCompare(b.path));
                const slice = allItems.slice(offset, offset + limit);
                const nextCursor = offset + limit < allItems.length ? String(offset + limit) : null;
                return jsonRes({ vaultId: vault.id, total: allItems.length, items: slice, nextCursor });
            }

            const pageDetailMatch = /^\/api\/wiki\/vaults\/([^/]+)\/page$/.exec(path);
            if (pageDetailMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(pageDetailMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const relPath = (url.searchParams.get('path') ?? '').trim();
                let safeFull: string;
                try {
                    safeFull = resolveSafeVaultPath(vault.contentDir, relPath, fs);
                } catch (error) {
                    if (error instanceof VaultPathEscapeError) {
                        return jsonRes({ code: 'wiki.path.forbidden', message: error.message }, 403);
                    }
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Invalid page path' }, 400);
                }
                if (!(await fs.exists(safeFull))) {
                    return jsonRes({ code: 'wiki.page.not_found', message: `Page '${relPath}' not found` }, 404);
                }

                const index = await buildVaultIndex(vault.contentDir, fs);
                const page = index.pages.find((p) => p.path === relPath);
                const rawBytes = await fs.readFile(safeFull);
                if (page === undefined) {
                    const parsed = parseFrontmatter(rawBytes);
                    if (parsed.data.type !== COMPUTATION_TYPE) {
                        return jsonRes(
                            { code: 'wiki.page.invalid', message: `Page '${relPath}' failed validation` },
                            422,
                        );
                    }
                    const defSha = sha256Hex(rawBytes);
                    const admission = await readAdmission(vault.root, relPath, fs);
                    let supported = true;
                    let unsupportedReason: string | undefined;
                    let parameterSchema: { name: string; type: string; required: boolean }[] = [];
                    let sourceUris: string[] = [];
                    let defStatus = typeof parsed.data.status === 'string' ? parsed.data.status : 'draft';
                    let staleAfter = typeof parsed.data.stale_after === 'string' ? parsed.data.stale_after : undefined;
                    try {
                        const def = readComputationDefinition(rawBytes, relPath);
                        parameterSchema = def.parameterSchema;
                        sourceUris = def.sources.map((s) => s.uri);
                        defStatus = def.status;
                        staleAfter = def.staleAfter;
                    } catch (err) {
                        supported = false;
                        unsupportedReason = err instanceof Error ? err.message : String(err);
                    }
                    const recordedVerified = parsed.data.verified !== undefined;
                    const updatedAt =
                        typeof parsed.data.updated_at === 'string'
                            ? parsed.data.updated_at
                            : typeof parsed.data.updated === 'string'
                              ? parsed.data.updated
                              : '';
                    return jsonRes({
                        vaultId: vault.id,
                        path: relPath,
                        slug: relPath.replace(/\.md$/, ''),
                        title: typeof parsed.data.title === 'string' ? parsed.data.title : relPath.replace(/\.md$/, ''),
                        type: COMPUTATION_TYPE,
                        tags: Array.isArray(parsed.data.tags) ? parsed.data.tags.map(String) : [],
                        sources: sourceUris,
                        safeHtml: renderSafeInertHtml(parsed.body),
                        outline: extractOutline(parsed.body),
                        outgoingLinks: [],
                        backlinks: index.backlinks?.get(relPath) ?? [],
                        trust: {
                            verified: false,
                            advisory: recordedVerified ? 'recorded-metadata-only' : 'unverified',
                            updatedAt,
                            staleSource: false,
                        },
                        revisionSha256: defSha,
                        computation: {
                            definitionSha: defSha,
                            runtime: typeof parsed.data.runtime === 'string' ? parsed.data.runtime : 'unknown',
                            status: defStatus,
                            ...(staleAfter !== undefined ? { staleAfter } : {}),
                            supported,
                            ...(unsupportedReason !== undefined ? { unsupportedReason } : {}),
                            parameters: parameterSchema,
                            admission: {
                                active:
                                    admission !== null &&
                                    admission.status === 'active' &&
                                    admission.definitionSha === defSha,
                                status: admission?.status ?? 'unadmitted',
                                ...(admission
                                    ? { admissionId: admission.admissionId, approvalEpoch: admission.approvalEpoch }
                                    : {}),
                            },
                            definitionReview: {
                                status: defStatus,
                                recordedMetadataPresent: recordedVerified,
                                verified: false,
                            },
                        },
                    });
                }
                const outgoingLinks = page.links.map((link) => {
                    const target = resolveLink(index, link, page.path);
                    return { target: link.target, surface: link.surface, resolvedPath: target?.path ?? null };
                });
                const verifiedMeta = page.extensions?.verified;
                const trust: WikiTrustProjection = {
                    verified: verifiedMeta !== undefined,
                    advisory: verifiedMeta !== undefined ? 'verified-recorded' : 'unverified',
                    updatedAt: page.frontmatter.updated_at,
                    staleSource: false,
                };
                return jsonRes({
                    vaultId: vault.id,
                    path: page.path,
                    slug: page.slug,
                    title: page.frontmatter.title,
                    type: page.frontmatter.type,
                    tags: page.frontmatter.tags,
                    sources: page.frontmatter.sources,
                    safeHtml: renderSafeInertHtml(page.body),
                    outline: extractOutline(page.body),
                    outgoingLinks,
                    backlinks: index.backlinks?.get(page.path) ?? [],
                    trust,
                    revisionSha256: sha256Hex(rawBytes),
                });
            }

            // 0480 R1/R3: a bounded, read-only neighborhood projection. Same vault allowlist, same
            // containment and the same typed error vocabulary as the page route; the library never
            // touches the vault, so this route cannot modify a byte.
            const graphMatch = /^\/api\/wiki\/vaults\/([^/]+)\/graph$/.exec(path);
            if (graphMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(graphMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const depthParam = url.searchParams.get('depth');
                if (depthParam !== null && depthParam !== '0' && depthParam !== '1' && depthParam !== '2') {
                    return jsonRes(
                        { code: 'wiki.graph.depth', message: `depth must be 0, 1 or 2 (got '${depthParam}')` },
                        400,
                    );
                }
                const relPath = (url.searchParams.get('path') ?? '').trim();
                let safeFull: string;
                try {
                    safeFull = resolveSafeVaultPath(vault.contentDir, relPath, fs);
                } catch (error) {
                    if (error instanceof VaultPathEscapeError) {
                        return jsonRes({ code: 'wiki.path.forbidden', message: error.message }, 403);
                    }
                    return jsonRes({ code: 'wiki.path.invalid', message: 'Invalid page path' }, 400);
                }
                if (!(await fs.exists(safeFull))) {
                    return jsonRes({ code: 'wiki.page.not_found', message: `Page '${relPath}' not found` }, 404);
                }
                const index = await buildVaultIndex(vault.contentDir, fs);
                const neighborhood = buildGraphNeighborhood(index, relPath, {
                    depth: depthParam === null ? 1 : Number(depthParam),
                });
                if (neighborhood === undefined) {
                    return jsonRes({ code: 'wiki.page.invalid', message: `Page '${relPath}' failed validation` }, 422);
                }
                return jsonRes({ vaultId: vault.id, ...neighborhood });
            }

            const capsMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inbox\/capabilities$/.exec(path);
            if (capsMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(capsMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const now = Date.now();
                const failureEventId = (await readWikiEvents(vault.root, fs)).events.findLast(
                    (event) => event.kind === 'failed' && String(event.data.error).includes('capability.unavailable'),
                )?.eventId;
                if (
                    cachedCaps === null ||
                    now - cachedCaps.at > 60_000 ||
                    cachedCaps.failureEventId !== failureEventId
                ) {
                    const value = await (options.probeCapabilities ?? defaultProbeCapabilities)();
                    cachedCaps = { at: now, value, failureEventId };
                }
                return jsonRes({ vaultId: vault.id, kinds: cachedCaps.value, budgets: CAPABILITIES_BUDGETS });
            }

            const origMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inputs\/([^/]+)\/captures\/([^/]+)\/original$/.exec(path);
            if (origMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(origMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const inputId = origMatch[2] ?? '';
                const captureId = origMatch[3] ?? '';
                if (!/^in_[0-9a-z]+$/.test(inputId) || !/^cap_[0-9a-z-]+$/.test(captureId)) {
                    return jsonRes({ code: 'wiki.capture.invalid', message: 'Invalid input or capture ID' }, 400);
                }
                const capDir = join(vaultMetaDir(vault.root), 'inputs', inputId, captureId);
                const manifestPath = join(capDir, 'manifest.json');
                const binPath = join(capDir, 'original.bin');
                if (!(await fs.exists(manifestPath)) || !(await fs.exists(binPath))) {
                    return jsonRes({ code: 'wiki.capture.not_found', message: 'Capture original not found' }, 404);
                }
                const manifest = JSON.parse(await fs.readFile(manifestPath)) as FileCaptureManifest;
                const encodedName = encodeURIComponent(manifest.displayName);
                const bytes = await Bun.file(binPath).arrayBuffer();
                return new Response(bytes, {
                    status: 200,
                    headers: {
                        'content-type': 'application/octet-stream',
                        'content-disposition': `attachment; filename*=UTF-8''${encodedName}`,
                        'x-content-type-options': 'nosniff',
                    },
                });
            }

            const inputsMatch = /^\/api\/wiki\/vaults\/([^/]+)\/inputs$/.exec(path);
            if (inputsMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(inputsMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const { events, warnings } = await readWikiEvents(vault.root, fs);
                return jsonRes({ vaultId: vault.id, inputs: [...reduceWikiInputs(events).values()], warnings });
            }

            // Read-only review view: the stored proposal re-validated against the live vault (no persist),
            // so the diff shows current preimages and any stale/invalid change before accept/reject.
            const proposalMatch = /^\/api\/wiki\/vaults\/([^/]+)\/proposals\/([A-Za-z0-9._-]+)$/.exec(path);
            if (proposalMatch !== null) {
                const vault = vaultMap.get(decodeURIComponent(proposalMatch[1] ?? ''));
                if (vault === undefined) return jsonRes({ code: 'wiki.vault.unknown', message: 'Unknown vault' }, 404);
                const proposalId = proposalMatch[2] ?? '';
                const file = join(vaultMetaDir(vault.root), 'proposals', `${proposalId}.json`);
                if (proposalId.startsWith('.') || !(await fs.exists(file))) {
                    return jsonRes({ code: 'wiki.proposal.not_found', message: `No proposal '${proposalId}'` }, 404);
                }
                let proposal: WikiProposal;
                try {
                    proposal = JSON.parse(await fs.readFile(file)) as WikiProposal;
                } catch {
                    return jsonRes(
                        { code: 'wiki.proposal.invalid', message: `Proposal '${proposalId}' is malformed` },
                        422,
                    );
                }
                const validation = await validateWikiProposal({
                    vaultRoot: vault.root,
                    contentDir: vault.contentDir,
                    proposal,
                    persist: false,
                    fileSystem: fs,
                });
                return jsonRes({
                    vaultId: vault.id,
                    proposalId: proposal.proposalId,
                    inputId: proposal.inputId,
                    valid: validation.valid,
                    errors: validation.errors,
                    diffs: validation.diffs,
                    changes: proposal.changes.map((c) => ({ path: c.path, content: c.content })),
                });
            }

            return jsonRes({ code: 'wiki.route.unknown', message: 'Unknown wiki Board route' }, 404);
        },
    };
}
