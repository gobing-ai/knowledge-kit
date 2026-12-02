import { resolveLink, type VaultIndex, type VaultPageEntry } from './graph';

/**
 * Bounded wiki neighborhoods (0480 R1, ADR-048/063).
 *
 * The canonical graph already lives in `graph.ts` (`resolveLink`, `byPath`, `backlinks`); this module
 * only PROJECTS a root page's directed neighborhood out to two hops, with hard caps and a
 * deterministic order. It reads the index, never the vault: no fs, no shell, no write.
 *
 * WHY not reuse `context.ts#neighborsOf`: that helper is undirected, page-only, unbounded and carries
 * no edges or diagnostics, and it feeds `packContext`/eval callers — widening it there would change
 * retrieval behavior for a UI concern.
 */

/** One node in a neighborhood; `distance` is the BFS hop count from the root. */
export interface GraphNeighborhoodNode {
    path: string;
    title: string;
    distance: 0 | 1 | 2;
}

/** One directed edge between two SELECTED nodes. */
export interface GraphNeighborhoodEdge {
    from: string;
    to: string;
}

/** A link on a selected page that resolves to nothing — shown, never silently dropped. */
export interface GraphNeighborhoodDiagnostic {
    from: string;
    target: string;
    line: number;
    code: 'unresolved';
}

/** The bounded neighborhood projection. */
export interface GraphNeighborhood {
    root: string;
    depth: 0 | 1 | 2;
    nodes: GraphNeighborhoodNode[];
    edges: GraphNeighborhoodEdge[];
    truncated: { nodes: boolean; edges: boolean };
    diagnostics: GraphNeighborhoodDiagnostic[];
}

/** Hard node cap: a reader can scan this many, and the payload stays small. */
export const GRAPH_NEIGHBORHOOD_MAX_NODES = 50;
/** Hard edge cap, independent of the node cap (a dense hub can exceed one without the other). */
export const GRAPH_NEIGHBORHOOD_MAX_EDGES = 200;

/** The same comparator `rankPages` uses, so tie-breaks match the rest of the reader. */
const byPath = (a: string, b: string): number => a.localeCompare(b);

/**
 * Project the directed neighborhood of `rootPath`.
 *
 * @param options.depth 0–2 (default 1). The library CLAMPS nothing: callers validate, so a route can
 *   answer `400` for `3` instead of silently serving depth 2.
 * @returns `undefined` when `rootPath` is not an indexed page — the caller's 404, not an empty graph.
 */
export function buildGraphNeighborhood(
    index: VaultIndex,
    rootPath: string,
    options: { depth?: number } = {},
): GraphNeighborhood | undefined {
    const root = index.byPath?.get(rootPath);
    if (root === undefined) return undefined;
    const depth = options.depth ?? 1;

    const selected = new Map<string, GraphNeighborhoodNode>([
        [root.path, { path: root.path, title: root.frontmatter.title, distance: 0 }],
    ]);
    // `pending` holds the paths that still may not exist in the index (backlinks name paths directly).
    let frontier: VaultPageEntry[] = [root];
    let truncatedNodes = false;

    for (let hop = 1; hop <= depth; hop += 1) {
        // Collect the whole ring before selecting any of it, so the ring is sorted as a unit.
        const ring = new Set<string>();
        for (const page of frontier) {
            for (const link of page.links) {
                const target = resolveLink(index, link, page.path);
                if (target !== undefined && target.path !== page.path && !selected.has(target.path)) {
                    ring.add(target.path);
                }
            }
            for (const backPath of index.backlinks?.get(page.path) ?? []) {
                if (backPath !== page.path && !selected.has(backPath)) ring.add(backPath);
            }
        }
        const ordered = [...ring].sort(byPath);
        const next: VaultPageEntry[] = [];
        for (const path of ordered) {
            if (selected.size >= GRAPH_NEIGHBORHOOD_MAX_NODES) {
                // Something remained unselected: the cap is honest only if it is reported.
                truncatedNodes = true;
                break;
            }
            const page = index.byPath?.get(path);
            if (page === undefined) continue;
            selected.set(path, { path: page.path, title: page.frontmatter.title, distance: hop as 1 | 2 });
            next.push(page);
        }
        if (next.length === 0) break;
        frontier = next;
    }

    const nodes = [...selected.values()].sort((a, b) =>
        a.distance === b.distance ? byPath(a.path, b.path) : a.distance - b.distance,
    );

    const edges = collectEdges(index, selected, nodes);
    const diagnostics = collectDiagnostics(index, selected, nodes);

    return {
        root: root.path,
        depth: clampDepth(depth),
        nodes,
        edges: edges.items,
        truncated: { nodes: truncatedNodes, edges: edges.truncated },
        diagnostics,
    };
}

/** The projection reports the depth it actually walked (0–2). */
function clampDepth(depth: number): 0 | 1 | 2 {
    return depth === 0 ? 0 : depth >= 2 ? 2 : 1;
}

/**
 * Every resolved outgoing link whose both ends are selected, deduped and sorted, capped at
 * {@link GRAPH_NEIGHBORHOOD_MAX_EDGES}.
 *
 * Direction is what the ring walk throws away, so it is recovered here from the selected pages'
 * own links rather than from the BFS.
 */
function collectEdges(
    index: VaultIndex,
    selected: Map<string, GraphNeighborhoodNode>,
    nodes: readonly GraphNeighborhoodNode[],
): { items: GraphNeighborhoodEdge[]; truncated: boolean } {
    const keys = new Set<string>();
    for (const node of nodes) {
        const page = index.byPath?.get(node.path);
        if (page === undefined) continue;
        for (const link of page.links) {
            const target = resolveLink(index, link, page.path);
            if (target === undefined || target.path === page.path) continue;
            if (!selected.has(target.path)) continue;
            keys.add(`${page.path}\u0000${target.path}`);
        }
    }
    const all = [...keys]
        .map((key) => {
            const [from = '', to = ''] = key.split('\u0000');
            return { from, to };
        })
        .sort((a, b) => (a.from === b.from ? byPath(a.to, b.to) : byPath(a.from, b.from)));
    return { items: all.slice(0, GRAPH_NEIGHBORHOOD_MAX_EDGES), truncated: all.length > GRAPH_NEIGHBORHOOD_MAX_EDGES };
}

/**
 * Unresolved links on the SELECTED pages, deduped by `from` + `target` and sorted.
 *
 * Line numbers are file-relative (the index already offsets them past the frontmatter), so a reader
 * can open the page and point at the line that needs fixing.
 */
function collectDiagnostics(
    index: VaultIndex,
    selected: Map<string, GraphNeighborhoodNode>,
    nodes: readonly GraphNeighborhoodNode[],
): GraphNeighborhoodDiagnostic[] {
    const seen = new Set<string>();
    const diagnostics: GraphNeighborhoodDiagnostic[] = [];
    for (const node of nodes) {
        if (!selected.has(node.path)) continue;
        const page = index.byPath?.get(node.path);
        if (page === undefined) continue;
        for (const link of page.links) {
            if (resolveLink(index, link, page.path) !== undefined) continue;
            const key = `${page.path}\u0000${link.target}`;
            if (seen.has(key)) continue;
            seen.add(key);
            diagnostics.push({ from: page.path, target: link.target, line: link.line, code: 'unresolved' });
        }
    }
    return diagnostics.sort((a, b) => (a.from === b.from ? byPath(a.target, b.target) : byPath(a.from, b.from)));
}
