import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Bounded wiki neighborhood view (0480 R1/R2, ADR-048/063).
 *
 * Two surfaces over ONE projection, both keyboard-reachable:
 * - an SVG ring map: root at the centre, one concentric ring per BFS hop. It is `aria-hidden` and
 *   holds no focusable node, so it can never become a keyboard trap or a second navigation model.
 * - an accessible adjacency list: real `<ul>` per node with `Open` / `Recenter` buttons, which is
 *   the navigation surface. A pointer user can click the same two controls in the list, so the two
 *   inputs reach exactly the same pages.
 *
 * No layout package, no animation, no client-side graph computation: the server returns the bounded
 * neighborhood, and this file only draws it.
 */

/** Matches the library's frozen contract (`packages/kk-wiki/src/neighborhood.ts`). */
export interface GraphNeighborhood {
    root: string;
    depth: 0 | 1 | 2;
    nodes: { path: string; title: string; distance: 0 | 1 | 2 }[];
    edges: { from: string; to: string }[];
    truncated: { nodes: boolean; edges: boolean };
    diagnostics: { from: string; target: string; line: number; code: 'unresolved' }[];
}

/** Where the component reads the projection from; `moduleApiRoot()` owns the gateway prefix. */
export interface GraphSource {
    vaultId: string;
    moduleApiRoot: string;
}

const SVG_SIZE = 360;
const CENTER = SVG_SIZE / 2;
const RING_RADIUS = [0, 110, 168];

/** Ring positions: index-within-ring around a circle, deterministic for a given neighborhood. */
export function ringPositions(neighborhood: GraphNeighborhood): Map<string, { x: number; y: number }> {
    const positions = new Map<string, { x: number; y: number }>();
    for (const depth of [0, 1, 2] as const) {
        const ring = neighborhood.nodes.filter((node) => node.distance === depth);
        ring.forEach((node, index) => {
            if (depth === 0) {
                positions.set(node.path, { x: CENTER, y: CENTER });
                return;
            }
            const angle = (2 * Math.PI * index) / Math.max(ring.length, 1) - Math.PI / 2;
            const radius = RING_RADIUS[depth] ?? RING_RADIUS[2] ?? 168;
            positions.set(node.path, {
                x: CENTER + radius * Math.cos(angle),
                y: CENTER + radius * Math.sin(angle),
            });
        });
    }
    return positions;
}

/** `GET …/graph?path=&depth=` — the one read this view performs. */
export async function fetchNeighborhood(
    source: GraphSource,
    path: string,
    depth: 0 | 1 | 2,
): Promise<GraphNeighborhood> {
    const url = `${source.moduleApiRoot}/api/wiki/vaults/${encodeURIComponent(source.vaultId)}/graph?path=${encodeURIComponent(path)}&depth=${depth}`;
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
        throw new Error(`${body.code ?? `graph request failed (${res.status})`}: ${body.message ?? ''}`.trim());
    }
    return (await res.json()) as GraphNeighborhood;
}

/** Render the neighborhood of `rootPath`, if one is selected. */
export function WikiGraphPanel({
    source,
    rootPath,
    onOpen,
    onRecenter,
}: {
    source: GraphSource;
    /** The page currently open in the reader; `null` renders nothing. */
    rootPath: string | null;
    /** Open a canonical page path (the reader's own `openPage`). */
    onOpen: (path: string) => void;
    /** Make a node the new root, keeping the page itself open. */
    onRecenter: (path: string) => void;
}) {
    const [depth, setDepth] = useState<0 | 1 | 2>(1);
    const [root, setRoot] = useState<string | null>(rootPath);
    // The projection and the request it belongs to are one value. A neighborhood that does not
    // match the requested root/depth is stale: drawing it under the new root label showed the
    // previous page's neighbors after Open/Recenter, which also fed the e2e races on 2026-12-06.
    const [loaded, setLoaded] = useState<{ path: string; depth: 0 | 1 | 2; value: GraphNeighborhood | null } | null>(
        null,
    );
    const [error, setError] = useState<string | null>(null);

    // Following the reader: opening another page makes that page the graph's root.
    useEffect(() => {
        setRoot(rootPath);
    }, [rootPath]);

    const load = useCallback(
        async (path: string, nextDepth: 0 | 1 | 2, signal: { cancelled: boolean }) => {
            setError(null);
            try {
                const next = await fetchNeighborhood(source, path, nextDepth);
                if (!signal.cancelled) setLoaded({ path, depth: nextDepth, value: next });
            } catch (cause) {
                if (!signal.cancelled) {
                    setLoaded({ path, depth: nextDepth, value: null });
                    setError(cause instanceof Error ? cause.message : String(cause));
                }
            }
        },
        [source],
    );

    useEffect(() => {
        if (root === null) {
            setLoaded(null);
            return;
        }
        const signal = { cancelled: false };
        void load(root, depth, signal);
        return () => {
            signal.cancelled = true;
        };
    }, [depth, load, root]);

    const settled = loaded !== null && loaded.path === root && loaded.depth === depth;
    const neighborhood = settled ? loaded.value : null;
    // Derived, not stored: the loading state has to cover the whole in-flight window, including the
    // frame between the root label changing and the fetch starting. A `setLoading(true)` inside the
    // effect leaves that frame showing the previous neighborhood as if it were the new one.
    const loading = root !== null && !settled;

    const positions = useMemo(() => (neighborhood === null ? new Map() : ringPositions(neighborhood)), [neighborhood]);
    const adjacency = useMemo(() => {
        if (neighborhood === null) return new Map<string, { incoming: string[]; outgoing: string[] }>();
        const map = new Map<string, { incoming: string[]; outgoing: string[] }>();
        for (const node of neighborhood.nodes) map.set(node.path, { incoming: [], outgoing: [] });
        for (const edge of neighborhood.edges) {
            map.get(edge.from)?.outgoing.push(edge.to);
            map.get(edge.to)?.incoming.push(edge.from);
        }
        return map;
    }, [neighborhood]);

    if (root === null) return null;

    const depthLabel = (value: 0 | 1 | 2) => (value === 0 ? 'this page' : `${value} hop${value === 1 ? '' : 's'}`);

    return (
        <section className="kk-board-wiki-graph" aria-label="Wiki neighborhood" data-testid="wiki-graph">
            <header className="kk-board-wiki-graph-header">
                <h3>Neighborhood</h3>
                <label htmlFor="kk-wiki-graph-depth">Depth</label>
                <select
                    id="kk-wiki-graph-depth"
                    value={depth}
                    onChange={(event) =>
                        setDepth(Number(event.target.value) === 0 ? 0 : Number(event.target.value) === 2 ? 2 : 1)
                    }
                >
                    <option value={0}>{depthLabel(0)}</option>
                    <option value={1}>{depthLabel(1)}</option>
                    <option value={2}>{depthLabel(2)}</option>
                </select>
                <span className="kk-board-state" data-testid="wiki-graph-root">
                    root: {root}
                </span>
            </header>

            {loading && <p aria-busy="true">Loading neighborhood…</p>}
            {!loading && error !== null && (
                <div role="alert" className="kk-board-error" data-testid="wiki-graph-error">
                    {error}
                </div>
            )}

            {neighborhood !== null && neighborhood.nodes.length === 1 && (
                <p data-testid="wiki-graph-empty">This page has no resolved neighbors at this depth.</p>
            )}

            {neighborhood !== null && neighborhood.diagnostics.length > 0 && (
                <p className="kk-board-state" data-testid="wiki-graph-diagnostics">
                    {neighborhood.diagnostics.length} unresolved reference
                    {neighborhood.diagnostics.length === 1 ? '' : 's'}
                </p>
            )}

            {neighborhood !== null && neighborhood.nodes.length > 1 && (
                <>
                    {(neighborhood.truncated.nodes || neighborhood.truncated.edges) && (
                        <p className="kk-board-state" data-testid="wiki-graph-truncated">
                            Showing a bounded view: {neighborhood.nodes.length} nodes
                            {neighborhood.truncated.nodes ? ' · nodes truncated' : ''}
                            {neighborhood.truncated.edges ? ' · edges truncated' : ''}
                        </p>
                    )}
                    <svg
                        aria-hidden="true"
                        focusable="false"
                        viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
                        width={SVG_SIZE}
                        height={SVG_SIZE}
                        className="kk-board-wiki-graph-map"
                    >
                        {[1, 2]
                            .filter((ring) => neighborhood.nodes.some((node) => node.distance === ring))
                            .map((ring) => (
                                <circle
                                    key={`ring-${ring}`}
                                    cx={CENTER}
                                    cy={CENTER}
                                    r={RING_RADIUS[ring] ?? 168}
                                    fill="none"
                                    stroke="#cbd5e1"
                                    strokeDasharray="4 4"
                                />
                            ))}
                        {neighborhood.edges.map((edge) => {
                            const from = positions.get(edge.from);
                            const to = positions.get(edge.to);
                            if (from === undefined || to === undefined) return null;
                            return (
                                <line
                                    key={`edge-${edge.from}->${edge.to}`}
                                    x1={from.x}
                                    y1={from.y}
                                    x2={to.x}
                                    y2={to.y}
                                    stroke="#94a3b8"
                                    strokeWidth={1}
                                />
                            );
                        })}
                        {neighborhood.nodes.map((node) => {
                            const point = positions.get(node.path);
                            if (point === undefined) return null;
                            // The root is a distinct SHAPE, not only a distinct colour.
                            return node.distance === 0 ? (
                                <rect
                                    key={node.path}
                                    x={point.x - 7}
                                    y={point.y - 7}
                                    width={14}
                                    height={14}
                                    fill="#1d4ed8"
                                />
                            ) : (
                                <circle key={node.path} cx={point.x} cy={point.y} r={5} fill="#475569" />
                            );
                        })}
                    </svg>

                    <section aria-label="Neighborhood adjacency" data-testid="wiki-graph-adjacency">
                        {neighborhood.nodes.map((node) => {
                            const links = adjacency.get(node.path);
                            return (
                                <div key={node.path} className="kk-board-wiki-graph-node" data-path={node.path}>
                                    <p>
                                        <strong>{node.title}</strong>{' '}
                                        <span className="kk-board-state">
                                            {node.path} · {depthLabel(node.distance)}
                                        </span>
                                    </p>
                                    <button type="button" onClick={() => onOpen(node.path)}>
                                        Open
                                    </button>{' '}
                                    <button type="button" onClick={() => onRecenter(node.path)}>
                                        Recenter
                                    </button>
                                    <ul aria-label={`Neighbors of ${node.title}`}>
                                        {(links?.outgoing ?? []).map((target) => (
                                            <li key={`out-${target}`}>→ {target}</li>
                                        ))}
                                        {(links?.incoming ?? []).map((source) => (
                                            <li key={`in-${source}`}>← {source}</li>
                                        ))}
                                    </ul>
                                </div>
                            );
                        })}
                    </section>
                </>
            )}
        </section>
    );
}
