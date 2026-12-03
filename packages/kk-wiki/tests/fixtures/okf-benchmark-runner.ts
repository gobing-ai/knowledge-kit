import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { listRawSnapshotPaths, snapshotTokens } from '../../src/gc';
import { buildVaultIndex, resolveLink, type VaultIndex, type VaultPageEntry } from '../../src/graph';
import { formatRelativeMdLink } from '../../src/link';
import { lintPages } from '../../src/lint';
import { renderPage, resolveSlug } from '../../src/page';

/**
 * Deterministic 200-page migrated-OKF vault benchmark (task 0491, docs/design/kk-wiki-okf-default.md §6).
 *
 * Seeded generator: the same seed always yields the same page graph, so the recorded latencies are
 * comparable between runs on one machine. It records measured wall-clock numbers only — no baseline
 * comparison and no latency threshold, which would be flaky in CI.
 */

/** Artifact written to `<out>/benchmark.json`. */
export interface OkfBenchmarkArtifact {
    schemaVersion: 1;
    pageCount: number;
    linkCount: number;
    findings: number;
    buildVaultIndexMs: number;
    lintPagesMs: number;
    resolveLinksMs: number;
    runs: 5;
    environment: { bun: string; platform: string; arch: string };
    generatedAt: string;
}

const PAGE_COUNT = 200;
const SNAPSHOT_COUNT = 50;
const LINKS_PER_PAGE = 5;
const RUNS = 5;

/** Deterministic LCG: same seed, same vault, every run. */
function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x1_0000_0000;
    };
}

interface GeneratedPage {
    path: string;
    title: string;
    snapshotId: string;
}

/** Snapshot file relative to `rawDir`. */
function snapshotFile(index: number): string {
    return `url/snapshot-${String(index).padStart(3, '0')}.md`;
}

/** Vault-relative snapshot path, the form a migrated `sources[].uri` carries. */
function snapshotUri(index: number): string {
    return `raw/${snapshotFile(index)}`;
}

function generatePages(): GeneratedPage[] {
    const next = seededRandom(67);
    const folders = ['concepts', 'concepts', 'entities', 'sources'];
    const pages: GeneratedPage[] = [];
    for (let i = 0; i < PAGE_COUNT; i += 1) {
        const folder = folders[i % folders.length] ?? 'concepts';
        const title = `${folder === 'sources' ? 'Source' : folder === 'entities' ? 'Entity' : 'Concept'} ${String(i).padStart(3, '0')}`;
        const snapshotIndex = Math.floor(next() * SNAPSHOT_COUNT);
        pages.push({
            path: `${folder}/${resolveSlug(title)}.md`,
            title,
            snapshotId: `snapshot-${String(snapshotIndex).padStart(3, '0')}`,
        });
    }
    return pages;
}

/** Write the seeded vault under `contentDir`, plus its raw snapshots under `rawDir`. */
function writeVault(contentDir: string, rawDir: string, pages: GeneratedPage[]): void {
    for (let i = 0; i < SNAPSHOT_COUNT; i += 1) {
        const path = join(rawDir, snapshotFile(i));
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(
            path,
            `---\ntitle: Snapshot ${String(i).padStart(3, '0')}\nsource_type: url\nsource_uri: https://example.com/${i}\ningested_at: 2026-11-01T00:00:00Z\n---\n\nSnapshot body ${i}.\n`,
        );
    }
    for (const [index, page] of pages.entries()) {
        const links: string[] = [];
        for (let k = 1; k <= LINKS_PER_PAGE; k += 1) {
            const target = pages[(index * 7 + k * 13) % pages.length];
            if (target === undefined || target.path === page.path) continue;
            links.push(formatRelativeMdLink(page.path, target.path, target.title));
        }
        const file = join(contentDir, page.path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(
            file,
            renderPage({
                path: page.path,
                frontmatter: {
                    title: page.title,
                    type: 'concept',
                    tags: ['benchmark'],
                    sources: [
                        {
                            id: page.snapshotId,
                            uri: snapshotUri(Number(page.snapshotId.split('-')[1])),
                            snapshotId: page.snapshotId,
                        },
                    ],
                    merged_from: [],
                    updated_at: '2026-11-02',
                },
                body: `# ${page.title}\n\nSynthetic migrated-OKF page.\n\n- ${links.join('\n- ')}\n`,
            }),
        );
    }
    const indexLinks = pages.map((page) => `- [${page.title}](${posix.relative('.', page.path)})`).join('\n');
    writeFileSync(join(contentDir, 'index.md'), `# Benchmark Index\n\n${indexLinks}\n`);
}

function median(samples: number[]): number {
    const sorted = [...samples].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : (sorted[middle] ?? 0);
}

function resolveAllLinks(index: VaultIndex): number {
    let resolved = 0;
    for (const page of index.pages as VaultPageEntry[]) {
        for (const link of page.links) {
            if (resolveLink(index, link, page.path) !== undefined) resolved += 1;
        }
    }
    return resolved;
}

export async function runBenchmark(outDir: string): Promise<OkfBenchmarkArtifact> {
    const workspace = mkdtempSync(join(tmpdir(), 'kk-okf-benchmark-'));
    const contentDir = join(workspace, 'content');
    const rawDir = join(workspace, 'raw');
    const pages = generatePages();
    writeVault(contentDir, rawDir, pages);
    try {
        const buildSamples: number[] = [];
        let index = await buildVaultIndex(contentDir);
        for (let run = 0; run < RUNS; run += 1) {
            const started = performance.now();
            index = await buildVaultIndex(contentDir);
            buildSamples.push(performance.now() - started);
        }
        const snapshots = snapshotTokens(await listRawSnapshotPaths(rawDir, createNodeFileSystem()), workspace);

        const lintSamples: number[] = [];
        let findings = lintPages(index, snapshots);
        for (let run = 0; run < RUNS; run += 1) {
            const started = performance.now();
            findings = lintPages(index, snapshots);
            lintSamples.push(performance.now() - started);
        }

        const resolveSamples: number[] = [];
        for (let run = 0; run < RUNS; run += 1) {
            const started = performance.now();
            resolveAllLinks(index);
            resolveSamples.push(performance.now() - started);
        }

        const artifact: OkfBenchmarkArtifact = {
            schemaVersion: 1,
            pageCount: index.pages.length,
            linkCount: index.pages.reduce((total, page) => total + page.links.length, 0),
            findings: findings.length,
            buildVaultIndexMs: median(buildSamples),
            lintPagesMs: median(lintSamples),
            resolveLinksMs: median(resolveSamples),
            runs: RUNS,
            environment: { bun: Bun.version, platform: process.platform, arch: process.arch },
            generatedAt: new Date().toISOString(),
        };
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, 'benchmark.json'), `${JSON.stringify(artifact, null, 2)}\n`);
        return artifact;
    } finally {
        rmSync(workspace, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const idx = process.argv.indexOf('--out');
    const outDir = idx >= 0 ? process.argv[idx + 1] : undefined;
    if (outDir === undefined) {
        console.error('Usage: bun okf-benchmark-runner.ts --out <dir>');
        process.exit(2);
    }
    const artifact = await runBenchmark(outDir);
    console.log(JSON.stringify(artifact));
}
