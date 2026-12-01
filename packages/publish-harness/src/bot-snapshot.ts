import type { BrowserContext, Frame, Page } from 'playwright';
import { BotError } from './bot';

/**
 * Structured page snapshots and frame-scoped element refs (0467, feature A25).
 *
 * An agent that must act on an authenticated page needs a bounded, deterministic description of what
 * is on it, plus a way to name one node again a moment later. Playwright's `ariaSnapshot()` gives the
 * first half but no stable identity: it has no `backendNodeId`, so nothing survives the next render.
 * This module keeps the identity CDP already has — `(frameId, backendNodeId, documentId)` — and
 * exposes it as a numeric ref, which is why it needs no custom Chromium build and works for
 * cross-origin (OOPIF) iframes: each frame gets its own CDP session, and the AX tree of that session
 * is the frame's own.
 *
 * Boundaries (task Design): every cap is enforced (nodes, bytes, frame depth), a ref whose document
 * was replaced fails closed instead of guessing, and every CDP session is detached in `finally`.
 * `./bot` supplies the failure type only — this module never imports `./browser`, so a channel plugin
 * can use snapshots without pulling in the publish rails.
 */

/** Parsed numeric ref, e.g. `3`. */
export type SnapshotRef = number;

/** Identity a ref binds to: one DOM node in one document of one frame. */
export interface SnapshotRefIdentity {
    /** CDP frame id (unique per frame, stable across that frame's documents). */
    frameId: string;
    /** CDP `backendNodeId` — the DOM node id the browser keeps across sessions. */
    backendNodeId: number;
    /** Frame document identity (`frameId:loaderId`): a navigation replaces the loader, so it replaces this. */
    documentId: string;
}

/** One captured node: what the caller reads, and the identity a ref resolves through. */
export interface SnapshotNode extends SnapshotRefIdentity {
    /** Deterministic numeric ref, stable across snapshots while the identity is unchanged. */
    ref: SnapshotRef;
    /** Accessibility role (`button`, `textbox`, …). */
    role: string;
    /** Accessible name, whitespace-collapsed and capped; empty when the node has none. */
    name: string;
    /** Current value for inputs, when the AX tree reports one. */
    value?: string;
    /** Frame nesting depth: `0` is the main frame. */
    frameDepth: number;
}

/** Options for {@link captureStructuredSnapshot}. */
export interface SnapshotOptions {
    /** Node ceiling across every frame (default 2000). */
    maxNodes?: number;
    /** Text ceiling in bytes, measured on the rendered snapshot (default 256 KiB). */
    maxBytes?: number;
    /** Deepest frame level to traverse; the main frame is depth 0 (default 4). */
    maxFrameDepth?: number;
    /** Registry to keep refs stable across snapshots; a fresh one is used when omitted. */
    registry?: PageRefRegistry;
}

/** One captured snapshot. */
export interface SnapshotResult {
    /** Compact tree text: one line per node, a `[frame …]` header per frame. */
    text: string;
    /** Every kept node, in text order. */
    nodes: SnapshotNode[];
    /** Registry refs were allocated from (pass it back to keep them stable). */
    registry: PageRefRegistry;
    /** Frames visited, including the main frame. */
    frameCount: number;
    /** `true` when a cap cut the snapshot short. */
    truncated: boolean;
    /** `text` length in bytes. */
    byteLength: number;
}

const DEFAULT_MAX_NODES = 2_000;
const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_MAX_FRAME_DEPTH = 4;
/** One accessible name is a label, not a document: cap it before it eats the byte budget. */
const MAX_NAME_LENGTH = 120;
/** Roles that carry no addressable element (or only their text, which their parent already shows). */
const SKIPPED_ROLES = new Set(['none', 'presentation', 'generic', 'RootWebArea', 'StaticText', 'InlineTextBox']);

/** Minimal CDP surface a snapshot needs (Playwright's `CDPSession` satisfies it). */
interface SnapshotCdpSession {
    send(method: string, params?: Record<string, unknown>): Promise<unknown>;
    detach?(): Promise<void>;
}

/** The `Page.getFrameTree` payload this module reads (recursive: `childFrames` nests). */
interface CdpFrameTree {
    frame?: { id?: unknown; loaderId?: unknown; url?: unknown; parentId?: unknown };
    childFrames?: CdpFrameTree[];
}

interface FrameTreePayload {
    frameTree?: CdpFrameTree;
}

/** The `Accessibility.getFullAXTree` shape this module reads. */
interface AxValue {
    value?: unknown;
}

interface AxNode {
    ignored?: boolean;
    role?: AxValue;
    name?: AxValue;
    value?: AxValue;
    backendDOMNodeId?: unknown;
}

interface AxTreePayload {
    nodes?: AxNode[];
}

/** The `DOM.getBoxModel` payload this module reads. */
interface BoxModelPayload {
    model?: { content?: unknown };
}

/** Bidirectional ref ⇄ identity map with monotonic allocation. */
export class RefMap {
    private readonly byRef = new Map<SnapshotRef, SnapshotRefIdentity>();
    private readonly byIdentity = new Map<string, SnapshotRef>();
    private next = 1;

    /**
     * Allocate (or reuse) the ref for `identity`. A known identity always returns its first ref, so a
     * stable page keeps its numbering across snapshots; a new one takes the next number, and a number
     * is never recycled — a stale ref would otherwise silently address a different element.
     */
    add(identity: SnapshotRefIdentity): SnapshotRef {
        const key = identityKey(identity);
        const existing = this.byIdentity.get(key);
        if (existing !== undefined) return existing;
        const ref = this.next;
        this.next += 1;
        this.byRef.set(ref, identity);
        this.byIdentity.set(key, ref);
        return ref;
    }

    /** The identity a ref points at, or `undefined` when it was never allocated or was dropped. */
    get(ref: SnapshotRef): SnapshotRefIdentity | undefined {
        return this.byRef.get(ref);
    }

    /** The ref an identity already owns, or `undefined`. */
    refOf(identity: SnapshotRefIdentity): SnapshotRef | undefined {
        return this.byIdentity.get(identityKey(identity));
    }

    /** Drop one ref. Returns `true` when it existed. */
    delete(ref: SnapshotRef): boolean {
        const identity = this.byRef.get(ref);
        if (identity === undefined) return false;
        this.byRef.delete(ref);
        this.byIdentity.delete(identityKey(identity));
        return true;
    }

    /** Drop every ref. Allocation keeps counting up, so old numbers stay dead. */
    clear(): void {
        this.byRef.clear();
        this.byIdentity.clear();
    }

    /** Live ref count. */
    get size(): number {
        return this.byRef.size;
    }

    /** Every live `[ref, identity]` pair, ref-ascending (deterministic for assertions and reports). */
    entries(): Array<[SnapshotRef, SnapshotRefIdentity]> {
        return [...this.byRef.entries()].sort(([left], [right]) => left - right);
    }
}

function identityKey(identity: SnapshotRefIdentity): string {
    return `${identity.frameId}|${identity.documentId}|${identity.backendNodeId}`;
}

/**
 * Ref registry for one page: a {@link RefMap} plus the staleness rule. A ref is only valid while its
 * document is still the document the frame shows, so every snapshot retires the refs whose
 * `documentId` it did not observe — a navigation therefore invalidates exactly the frames it replaced.
 */
export class PageRefRegistry {
    private readonly refs: RefMap;
    private readonly frames = new Map<string, Frame>();

    /** Wrap an existing map (tests/advanced callers), or start empty. */
    constructor(refs: RefMap = new RefMap()) {
        this.refs = refs;
    }

    /** Allocate (or reuse) the ref for `identity`. */
    register(identity: SnapshotRefIdentity): SnapshotRef {
        return this.refs.add(identity);
    }

    /** The identity a ref points at, or `undefined` when unknown or stale. */
    get(ref: SnapshotRef): SnapshotRefIdentity | undefined {
        return this.refs.get(ref);
    }

    /**
     * Remember which live frame a CDP frame id names. `Frame` exposes no public id, so the snapshot
     * records it while it already holds both, and resolution can then open the right frame session
     * without re-probing every frame.
     */
    recordFrame(frameId: string, frame: Frame): void {
        this.frames.set(frameId, frame);
    }

    /** The live frame last recorded for `frameId`, or `undefined` after a fresh page/registry. */
    frameFor(frameId: string): Frame | undefined {
        return this.frames.get(frameId);
    }

    /**
     * Retire every ref whose `documentId` is not in `observed` (the documents the latest snapshot
     * actually saw). Returns how many were retired, so a caller can report a navigation.
     */
    retainDocuments(observed: Iterable<string>): number {
        const keep = new Set(observed);
        let retired = 0;
        for (const [ref, identity] of this.refs.entries()) {
            if (keep.has(identity.documentId)) continue;
            this.refs.delete(ref);
            retired += 1;
        }
        return retired;
    }

    /** Live ref count. */
    get size(): number {
        return this.refs.size;
    }

    /** Drop every ref (a new page, or a caller that wants fresh numbering). */
    clear(): void {
        this.refs.clear();
        this.frames.clear();
    }
}

/**
 * Parse a caller- or model-written ref into its number. Accepts `@3`, `ref=3`, `e3` and `3`, and
 * nothing else: a silent `NaN` or a guess here would address the wrong element, so an unparseable
 * value is a usage error naming the accepted forms.
 */
export function parseRef(input: string | number): SnapshotRef {
    if (typeof input === 'number') {
        if (!Number.isInteger(input) || input <= 0) {
            throw new BotError('usage', 'ref must be a positive integer');
        }
        return input;
    }
    const match = /^\s*(?:@|ref\s*=\s*|e)?\s*(\d+)\s*$/i.exec(input);
    const value = match?.[1];
    if (value === undefined || Number(value) <= 0) {
        throw new BotError('usage', 'ref must look like @3, ref=3, e3 or 3');
    }
    return Number(value);
}

function asString(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function collapse(text: string, limit = MAX_NAME_LENGTH): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length <= limit ? flat : `${flat.slice(0, limit - 1)}…`;
}

/** Origin+pathname of a frame URL: a query can carry a grant, and the snapshot is printed. */
function safeFrameUrl(url: string): string {
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    } catch {
        return 'about:blank';
    }
}

/** Frame nesting depth, counted from the main frame. */
function frameDepth(frame: Frame): number {
    let depth = 0;
    let current = frame.parentFrame();
    while (current !== null) {
        depth += 1;
        current = current.parentFrame();
    }
    return depth;
}

/**
 * One frame's CDP access. A site-isolated (OOPIF) frame owns a session; a same-process iframe shares
 * its ancestor's renderer, where Playwright refuses `newCDPSession` ("this frame does not have a
 * separate CDP session"), so its AX tree is read from that ancestor with `frameId` scoping.
 */
interface FrameAccess {
    session: SnapshotCdpSession;
    coordinateFrame: Frame;
    frameId: string;
    loaderId: string;
    /** The frame id to scope `Accessibility.getFullAXTree` by (absent when the session is the frame's). */
    axFrameId?: string;
}

/** Which sessions one capture created (they are detached at the end) and reuses per frame. */
interface SessionCache {
    readonly owned: SnapshotCdpSession[];
    readonly byFrame: Map<Frame, Promise<SnapshotCdpSession | undefined>>;
}

function newSessionCache(): SessionCache {
    return { owned: [], byFrame: new Map() };
}

async function detachAll(cache: SessionCache): Promise<void> {
    for (const session of cache.owned.splice(0)) {
        await session.detach?.().catch(() => undefined);
    }
    cache.byFrame.clear();
}

/** The frame's own CDP session when it has one (an OOPIF); `undefined` when it shares its parent's. */
async function ownSession(
    context: BrowserContext,
    frame: Frame,
    cache: SessionCache,
): Promise<SnapshotCdpSession | undefined> {
    const cached = cache.byFrame.get(frame);
    if (cached !== undefined) return await cached;
    const attempt = (async (): Promise<SnapshotCdpSession | undefined> => {
        const candidate = context as unknown as { newCDPSession?: (target: Frame) => Promise<SnapshotCdpSession> };
        if (typeof candidate.newCDPSession !== 'function') return undefined;
        try {
            const session = await candidate.newCDPSession(frame);
            cache.owned.push(session);
            return session;
        } catch {
            // Same renderer process as an ancestor: there is nothing to attach to.
            return undefined;
        }
    })();
    cache.byFrame.set(frame, attempt);
    return await attempt;
}

/** The child of `tree` that names `frame`, matched by sibling position and validated by URL. */
function locateChild(tree: CdpFrameTree | undefined, frame: Frame): CdpFrameTree | undefined {
    const children = tree?.childFrames ?? [];
    const parent = frame.parentFrame();
    const index =
        parent === null || typeof parent.childFrames !== 'function' ? -1 : parent.childFrames().indexOf(frame);
    const byPosition = index >= 0 ? children[index] : undefined;
    if (byPosition !== undefined && asString(byPosition.frame?.url) === frame.url()) return byPosition;
    // Positions disagreed (the two trees enumerate differently): only an unambiguous URL may decide.
    const byUrl = children.filter((child) => asString(child.frame?.url) === frame.url());
    return byUrl.length === 1 ? byUrl[0] : undefined;
}

/**
 * Read one frame's CDP frame id and document identity (0467 R3.1). The frame's own session is the
 * OOPIF case; otherwise the nearest ancestor with a session reads this frame's tree, and the AX read
 * is scoped by the frame id located there.
 */
async function frameAccess(context: BrowserContext, frame: Frame, cache: SessionCache): Promise<FrameAccess> {
    const candidate = context as unknown as { newCDPSession?: unknown };
    if (typeof candidate.newCDPSession !== 'function') {
        throw new BotError('browser', 'structured snapshots need a CDP-capable browser context');
    }
    const own = await ownSession(context, frame, cache);
    if (own !== undefined) {
        const tree = (await own.send('Page.getFrameTree')) as FrameTreePayload;
        const frameId = asString(tree.frameTree?.frame?.id);
        if (frameId === '') throw new BotError('browser', 'a frame reported no CDP frame id');
        return { session: own, coordinateFrame: frame, frameId, loaderId: asString(tree.frameTree?.frame?.loaderId) };
    }
    const chain: Frame[] = [];
    for (let current: Frame | null = frame; current !== null; current = current.parentFrame()) chain.unshift(current);
    // Nearest ancestor first: its tree is the smallest one that still contains this frame.
    for (let index = chain.length - 2; index >= 0; index -= 1) {
        const host = chain[index];
        if (host === undefined) continue;
        const session = await ownSession(context, host, cache);
        if (session === undefined) continue;
        let node: CdpFrameTree | undefined = ((await session.send('Page.getFrameTree')) as FrameTreePayload).frameTree;
        for (const step of chain.slice(index + 1)) {
            node = node === undefined ? undefined : locateChild(node, step);
        }
        if (node === undefined) continue;
        const frameId = asString(node.frame?.id);
        if (frameId === '') continue;
        return {
            session,
            coordinateFrame: host,
            frameId,
            loaderId: asString(node.frame?.loaderId),
            axFrameId: frameId,
        };
    }
    throw new BotError('browser', 'could not read one frame of this page through CDP');
}

/**
 * Capture a bounded, deterministic snapshot of `page` and every iframe down to `maxFrameDepth`
 * (0467 R1.1/R3.1).
 *
 * Each frame is read through its OWN CDP session, which is what makes cross-origin (OOPIF) iframes
 * work: their document lives in another renderer, so the top-level session cannot see it. Refs are
 * allocated by the registry in traversal order, so the same unmodified page produces the same
 * numbering twice, and an unchanged element keeps its ref even as the surrounding page changes.
 * Every cap is a hard stop: `truncated` reports that the text is not the whole page.
 */
export async function captureStructuredSnapshot(page: Page, options: SnapshotOptions = {}): Promise<SnapshotResult> {
    const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const maxFrameDepth = options.maxFrameDepth ?? DEFAULT_MAX_FRAME_DEPTH;
    const registry = options.registry ?? new PageRefRegistry();
    const context = page.context();
    const frames = page.frames();
    const lines: string[] = [];
    const nodes: SnapshotNode[] = [];
    const documents = new Set<string>();
    const cache = newSessionCache();
    // `used` is the cap accounting (each line plus its separator); the returned size is the real one.
    let used = 0;
    let truncated = false;
    let frameCount = 0;

    try {
        for (const frame of frames) {
            const depth = frameDepth(frame);
            if (depth > maxFrameDepth) continue;
            frameCount += 1;
            const access = await frameAccess(context, frame, cache);
            // `loaderId` is the document identity CDP already tracks: a navigation replaces it, which
            // is exactly the moment a ref into the old document stops meaning anything.
            const documentId = `${access.frameId}:${access.loaderId}`;
            documents.add(documentId);
            registry.recordFrame(access.frameId, frame);
            // Fail fast on a frame with no document instead of emitting refs to nothing.
            await access.session.send('DOM.getDocument', { depth: 0 });
            const ax = (await access.session.send(
                'Accessibility.getFullAXTree',
                access.axFrameId === undefined ? {} : { frameId: access.axFrameId },
            )) as AxTreePayload;

            const header = `[frame ${depth}] ${safeFrameUrl(frame.url())}`;
            if (ax.nodes !== undefined && ax.nodes.length > 0 && !truncated) {
                if (used + Buffer.byteLength(header) + 1 > maxBytes) {
                    truncated = true;
                } else {
                    lines.push(header);
                    used += Buffer.byteLength(header) + 1;
                }
            }

            for (const node of ax.nodes ?? []) {
                if (truncated) break;
                if (nodes.length >= maxNodes) {
                    truncated = true;
                    break;
                }
                if (node.ignored === true) continue;
                const backendNodeId = asNumber(node.backendDOMNodeId);
                if (backendNodeId === undefined) continue;
                const role = asString(node.role?.value);
                if (role === '' || SKIPPED_ROLES.has(role)) continue;
                const name = collapse(asString(node.name?.value));
                const rawValue = asString(node.value?.value);
                const value = rawValue === '' ? undefined : collapse(rawValue);
                const identity: SnapshotRefIdentity = { frameId: access.frameId, backendNodeId, documentId };
                const ref = registry.register(identity);
                const indent = '  '.repeat(depth);
                const suffix = value === undefined ? '' : ` = "${value}"`;
                const line = `${indent}${ref} ${role}${name === '' ? '' : ` "${name}"`}${suffix}`;
                if (used + Buffer.byteLength(line) + 1 > maxBytes) {
                    truncated = true;
                    break;
                }
                lines.push(line);
                used += Buffer.byteLength(line) + 1;
                nodes.push({
                    ...identity,
                    ref,
                    role,
                    name,
                    ...(value === undefined ? {} : { value }),
                    frameDepth: depth,
                });
            }
        }
    } finally {
        await detachAll(cache);
    }

    // A snapshot is also the proof of which documents still exist: retire everything else.
    registry.retainDocuments(documents);
    const text = lines.join('\n');
    return {
        text,
        nodes,
        registry,
        frameCount,
        truncated,
        byteLength: Buffer.byteLength(text),
    };
}

/** A ref resolved against the live page. */
export interface ResolvedSnapshotRef {
    ref: SnapshotRef;
    frameId: string;
    documentId: string;
    backendNodeId: number;
    /** The frame the element lives in (an OOPIF included). */
    frame: Frame;
    /**
     * Page-level coordinates of the element's centre, or `null` when it has no box (detached or
     * `display: none`). Frame nesting offsets are already added, so a plain `page.mouse.click(x, y)`
     * lands on it — the same coordinate contract {@link findShadowControl} uses.
     */
    center: { x: number; y: number } | null;
}

/** Options for {@link resolveSnapshotRef}. */
export interface ResolveSnapshotRefOptions {
    /** Registry the ref was allocated from; a ref not registered here cannot be resolved. */
    registry: PageRefRegistry;
}

/** Session-root offset: Playwright iframe boxes already use main-frame viewport coordinates. */
async function frameOffset(frame: Frame): Promise<{ x: number; y: number }> {
    if (frame.parentFrame() === null) return { x: 0, y: 0 };
    const element = await frame.frameElement();
    if (element === null) throw new BotError('browser', 'could not locate the iframe element');
    try {
        const box = await element.boundingBox();
        if (box === null) throw new BotError('browser', 'iframe has no visible box');
        return { x: box.x, y: box.y };
    } finally {
        await element.dispose().catch(() => undefined);
    }
}

/**
 * Resolve a snapshot ref to the live element it names (0467 R2.1/R3.1).
 *
 * The ref is only as good as its document: a frame that navigated since the snapshot has a new
 * `loaderId`, so the stored identity no longer addresses anything and the call fails closed with a
 * `browser` error instead of handing back a node from the wrong document. Resolution runs on the
 * element's OWN frame session (OOPIF included) and that session is detached before returning; what
 * survives is the frame-scoped coordinate a caller can click.
 */
export async function resolveSnapshotRef(
    page: Page,
    ref: SnapshotRef | string,
    options: ResolveSnapshotRefOptions,
): Promise<ResolvedSnapshotRef> {
    const wanted = parseRef(ref);
    const identity = options.registry.get(wanted);
    if (identity === undefined) {
        throw new BotError(
            'usage',
            `ref ${wanted} is unknown or stale — capture a new snapshot and use one of its refs`,
        );
    }
    const target = options.registry.frameFor(identity.frameId);
    if (target === undefined) {
        throw new BotError(
            'usage',
            `ref ${wanted} belongs to a frame this registry does not know — capture a new snapshot and use one of its refs`,
        );
    }
    const cache = newSessionCache();
    try {
        const access = await frameAccess(page.context(), target, cache);
        if (access.frameId !== identity.frameId || `${access.frameId}:${access.loaderId}` !== identity.documentId) {
            throw new BotError(
                'browser',
                `ref ${wanted} is stale — the frame navigated since the snapshot; capture a new one`,
            );
        }
        try {
            await access.session.send('DOM.resolveNode', { backendNodeId: identity.backendNodeId });
        } catch {
            throw new BotError('browser', `ref ${wanted} no longer addresses a live element`);
        }
        const offset = await frameOffset(access.coordinateFrame);
        const center = await elementCenter(access.session, identity.backendNodeId, offset);
        return {
            ref: wanted,
            frameId: identity.frameId,
            documentId: identity.documentId,
            backendNodeId: identity.backendNodeId,
            frame: target,
            center,
        };
    } finally {
        await detachAll(cache);
    }
}

/** Element centre inside its frame, shifted by the frame's own nesting offset. */
async function elementCenter(
    session: SnapshotCdpSession,
    backendNodeId: number,
    offset: { x: number; y: number },
): Promise<{ x: number; y: number } | null> {
    let payload: BoxModelPayload;
    try {
        payload = (await session.send('DOM.getBoxModel', { backendNodeId })) as BoxModelPayload;
    } catch {
        return null;
    }
    const quad = payload.model?.content;
    if (!Array.isArray(quad) || quad.length < 8) return null;
    const numbers = quad.map((value) => (typeof value === 'number' ? value : Number.NaN));
    const [x1 = 0, y1 = 0, x3 = 0, , , y4 = 0] = numbers;
    if (![x1, y1, x3, y4].every((value) => Number.isFinite(value))) return null;
    return { x: Math.round((x1 + x3) / 2 + offset.x), y: Math.round((y1 + y4) / 2 + offset.y) };
}
