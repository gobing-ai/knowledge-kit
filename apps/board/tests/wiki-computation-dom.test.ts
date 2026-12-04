import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';
import { createWikiBoardReader } from '../../cli/src/board/wiki';
import { createWikiBoardComputations } from '../../cli/src/board/wiki-computations';

/**
 * I5 / 0488 AC1 — the attested-computation reader flow driven in a real Chromium
 * (`docs/design/kk-wiki-attested-computation.md` §8.6, the frozen `wiki-computation-dom` observation).
 *
 * The REAL `WikiBoardPage` bundle talks to the REAL `createWikiBoardReader` + guarded
 * `createWikiBoardComputations` handlers over two temporary vaults, and every confirmed action spawns
 * the freshly BUILT `apps/cli/dist/index.js` (no runner stub, no mocked attestation). Only the Spur
 * Board shell is replaced by a static host page, served both standalone and under a gateway prefix.
 *
 * Failure list written before the code:
 * 1. browsing, searching or opening the computation page launches the CLI (autorun) or writes evidence;
 * 2. recorded human metadata, execution admission and run proof collapse into one "verified" state;
 * 3. the UI preview/confirm never reaches the built CLI, or confirm runs without a preview token;
 * 4. a value above 2^53 is rounded (float conversion) on its way to the DOM;
 * 5. a revoked admission still shows the computed number instead of diagnostics;
 * 6. a replayed token, a missing X-KK-Action header, a missing Origin or an oversized body is accepted;
 * 7. vault B shows vault A's admission or runs (configured-vault isolation);
 * 8. the gateway prefix routes the reader to the unprefixed API;
 * 9. keyboard activation cannot drive the action controls, or a CJK title is mangled;
 * 10. any action changes the canonical page bytes.
 *
 * `KK_UPDATE_BOARD_EVIDENCE=1` rewrites the committed artifacts; otherwise the run asserts they exist.
 */

const REPO = resolve(import.meta.dir, '../../..');
const BUILT_CLI = join(REPO, 'apps/cli/dist/index.js');
const ARTIFACTS = join(REPO, 'apps/board/tests/artifacts/wiki-computation');
const HOST_ENTRY = join(REPO, 'apps/board/tests/fixtures/wiki-graph-host.tsx');
/** Each confirm spawns the built CLI (run + attest), which does not fit bun's default budget. */
const TEST_TIMEOUT = 120_000;
const PAGE_PATH = 'metrics/big.md';
const GATEWAY = '/proj-gw';
/** `COMPUTATION_RUNTIME` in kk-wiki; this workspace does not depend on that package. */
const RUNTIME = 'kk-builtin-v1';

const tempDirs: string[] = [];
let browser: Browser | null = null;
let pageHandle: Page | null = null;
let server: ReturnType<typeof Bun.serve> | null = null;
let origin = '';
const vaults: { id: string; name: string; root: string; contentDir: string }[] = [];
const canonicalBytes = new Map<string, string>();
const observed: Record<string, unknown> = {};
const failedReads: string[] = [];

function browserPage(): Page {
    if (pageHandle === null) throw new Error('browser page is not mounted');
    return pageHandle;
}

function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    tempDirs.push(dir);
    return dir;
}

function sha256File(path: string): string {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Files under the vault's computation evidence dir — empty until an explicit confirmed action. */
function computationFiles(root: string): string[] {
    const dir = join(root, '.kk', 'wiki', 'computations');
    if (!existsSync(dir)) return [];
    const out: string[] = [];
    const walk = (d: string): void => {
        for (const entry of readdirSync(d, { withFileTypes: true })) {
            const full = join(d, entry.name);
            if (entry.isDirectory()) walk(full);
            else out.push(full);
        }
    };
    walk(dir);
    return out.sort();
}

function stageVault(id: string, name: string, title: string, bigAmount: string): void {
    const root = tempDir(`kk-wiki-comp-dom-${id}-`);
    const contentDir = join(root, 'content');
    mkdirSync(join(contentDir, 'metrics'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    // Captured through the built CLI, the same binary every confirmed action spawns.
    const rows = {
        rows: [
            { region: 'us', amount: bigAmount },
            { region: 'us', amount: '0.25' },
            { region: 'eu', amount: '1.00' },
        ],
    };
    const captured = spawnSync(
        'bun',
        [BUILT_CLI, 'wiki', 'capture', '--type', 'text', '--json', JSON.stringify(rows)],
        {
            encoding: 'utf-8',
            env: { ...process.env, KK_WIKI_ROOT: root, KK_WIKI_RAW: join(root, 'raw'), KK_WIKI_CONTENT: contentDir },
        },
    );
    if (captured.status !== 0) throw new Error(`wiki capture failed: ${captured.stderr}`);
    const cap = JSON.parse(captured.stdout) as { inputId: string };
    const md = [
        '---',
        `title: ${title}`,
        'type: Attested Computation',
        `runtime: ${RUNTIME}`,
        'status: stable',
        'stale_after: 2099-01-01T00:00:00Z',
        'verified: 2026-12-01',
        'executor:',
        '  resource: kk:wiki/executor/builtin-v1',
        'attester:',
        '  resource: kk:wiki/attester/replay-v1',
        'sources:',
        '  - id: ledger',
        `    uri: kk://wiki/inputs/${cap.inputId}`,
        'parameters:',
        '  - name: region',
        '    type: string',
        '---',
        '',
        '# Computation',
        '',
        '```json',
        JSON.stringify(
            {
                operation: 'sum',
                source: 'ledger',
                field: 'amount',
                scale: 2,
                unit: 'USD',
                where: { field: 'region', parameter: 'region' },
            },
            null,
            2,
        ),
        '```',
        '',
    ].join('\n');
    const pageFile = join(contentDir, PAGE_PATH);
    writeFileSync(pageFile, md, 'utf8');
    canonicalBytes.set(id, sha256File(pageFile));
    vaults.push({ id, name, root, contentDir });
}

function hostHtml(): string {
    return [
        '<!doctype html>',
        '<html lang="zh-CN"><head><meta charset="utf-8" />',
        '<title>wiki computation fixture</title></head>',
        '<body><div id="root"></div><script type="module" src="/host.js"></script></body></html>',
    ].join('\n');
}

async function openComputationPage(term: string, title: string): Promise<void> {
    const page = browserPage();
    await page.getByRole('searchbox', { name: /search wiki pages/i }).fill(term);
    await page.locator('nav[aria-label="Wiki pages"] button', { hasText: title }).first().click();
    await page.getByTestId('wiki-computation-panel').waitFor({ timeout: 15_000 });
    // Run history loads asynchronously after the panel mounts.
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null, undefined, {
        timeout: 15_000,
    });
}

async function previewAndConfirm(button: string, action: string): Promise<void> {
    const page = browserPage();
    await page.getByRole('button', { name: button }).click();
    await page.getByTestId('comp-preview-box').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: `Confirm ${action}` }).click();
    await page
        .getByRole('status')
        .filter({ hasText: `Completed ${action}.` })
        .waitFor({ timeout: 90_000 });
}

/** POST from inside the page so the browser itself supplies Origin/Host — the real request shape. */
async function pagePost(path: string, body: string, headers: Record<string, string>): Promise<number> {
    return browserPage().evaluate(
        async ({ url, payload, hdrs }) => (await fetch(url, { method: 'POST', headers: hdrs, body: payload })).status,
        { url: `${origin}/api/modules/kk-wiki${path}`, payload: body, hdrs: headers },
    );
}

beforeAll(async () => {
    if (!existsSync(BUILT_CLI)) throw new Error(`built CLI missing at ${BUILT_CLI}; run \`bun run build\` first`);
    stageVault('v1', 'Vault One', '大额精确合计 Big Exact Total', '9007199254740993.00');
    stageVault('v2', 'Vault Two', 'Second Vault Total', '50.00');

    const project = tempDir('kk-wiki-comp-dom-host-');
    const built = await Bun.build({
        entrypoints: [HOST_ENTRY],
        outdir: join(project, 'dist'),
        target: 'browser',
        format: 'esm',
        define: { 'process.env.NODE_ENV': '"production"' },
    });
    if (!built.success) throw new Error(`host bundle failed: ${built.logs.map(String).join('\n')}`);
    const bundle = readFileSync(join(project, 'dist', 'wiki-graph-host.js'), 'utf-8');

    // The server binds first so the trusted Board origin is known before the guarded handler exists.
    let handlers: {
        reader: ReturnType<typeof createWikiBoardReader>;
        computations: ReturnType<typeof createWikiBoardComputations>;
    } | null = null;
    server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            const path = url.pathname.startsWith(`${GATEWAY}/`) ? url.pathname.slice(GATEWAY.length) : url.pathname;
            if (path === '/' || path.startsWith('/board/')) {
                return new Response(hostHtml(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
            }
            if (path === '/host.js') {
                return new Response(bundle, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
            }
            if (path.startsWith('/api/modules/kk-wiki/api/wiki/') && handlers !== null) {
                const inner = new URL(request.url);
                inner.pathname = path.replace('/api/modules/kk-wiki', '');
                const forwarded = new Request(inner, request);
                const answer =
                    (await handlers.computations.handleRequest(forwarded)) ??
                    (await handlers.reader.handleRequest(forwarded));
                if (answer !== null) {
                    observed.gatewayHit ||= url.pathname.startsWith(`${GATEWAY}/`);
                    return answer;
                }
            }
            return new Response('not found', { status: 404 });
        },
    });
    origin = `http://127.0.0.1:${server.port}`;
    handlers = {
        reader: createWikiBoardReader({ vaults }),
        computations: createWikiBoardComputations({
            vaults,
            allowActions: true,
            boardOrigin: origin,
            cliEntryPath: BUILT_CLI,
        }),
    };
    browser = await chromium.launch();
    pageHandle = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
    // Reader GETs must never fail: a computation page is not graph-indexed, so the reader must not ask for it.
    pageHandle.on('response', (response) => {
        if (response.request().method() === 'GET' && response.status() >= 400) failedReads.push(response.url());
    });
}, TEST_TIMEOUT);

afterAll(async () => {
    await pageHandle?.close();
    await browser?.close();
    server?.stop(true);
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('wiki attested computation reader in Chromium (I5 0488 AC1)', () => {
    it(
        'renders the imported computation with separate trust states and triggers no computation on read',
        async () => {
            const page = browserPage();
            await page.goto(origin, { waitUntil: 'networkidle' });
            await page.getByLabel('Vault').selectOption('v1');
            await openComputationPage('Big', '大额精确合计');

            // CJK title survives as readable text.
            expect(await page.locator('nav[aria-label="Wiki pages"]').innerText()).toContain('大额精确合计');
            const review = await page.getByTestId('comp-definition-review').innerText();
            expect(review).toContain('recorded metadata only (not execution proof)');
            expect(await page.getByTestId('comp-admission-state').innerText()).toContain('unadmitted');
            await page.getByTestId('comp-runs-empty').waitFor();
            // Run & Check is not offered before admission.
            expect(await page.getByRole('button', { name: 'Preview Run & Check' }).isDisabled()).toBe(true);

            // Zero autorun: list, search and detail wrote no computation evidence in either vault.
            for (const vault of vaults) expect(computationFiles(vault.root)).toEqual([]);
            observed.autorunFilesOnRead = vaults.reduce((n, v) => n + computationFiles(v.root).length, 0);
        },
        TEST_TIMEOUT,
    );

    it(
        'admits via keyboard, runs and checks through the built CLI, and shows the exact >2^53 value',
        async () => {
            const page = browserPage();
            // Keyboard activation of the preview control.
            const admit = page.getByRole('button', { name: 'Preview Admit' });
            await admit.focus();
            await page.keyboard.press('Enter');
            await page.getByTestId('comp-preview-box').waitFor({ timeout: 15_000 });
            await page.getByRole('button', { name: 'Confirm admit' }).click();
            await page.getByRole('status').filter({ hasText: 'Completed admit.' }).waitFor({ timeout: 90_000 });
            // "admitted" also matches the stale "unadmitted", and the status lands before the detail refresh.
            await page.getByTestId('comp-admission-state').filter({ hasText: 'epoch 1' }).waitFor({ timeout: 15_000 });
            expect(await page.getByTestId('comp-admission-state').innerText()).toContain('epoch 1');

            await page.getByLabel('Parameters (JSON)').fill('{"region":"us"}');
            await previewAndConfirm('Preview Run & Check', 'run-and-check');
            const run = page.locator('[data-testid="comp-runs-list"] li').first();
            await run.waitFor({ timeout: 15_000 });
            const runText = await run.innerText();
            expect(runText).toContain('Proof: pass');
            expect(runText).toContain('Eligibility: eligible');
            // 9007199254740993.00 + 0.25 — a float would print 9007199254740992 or 9007199254740994.
            expect(runText).toContain('Computed value: 9007199254740993.25 USD');
            observed.exactValue = '9007199254740993.25 USD';
            // Recorded human metadata is still not execution proof after a passing run.
            expect(await page.getByTestId('comp-definition-review').innerText()).toContain('recorded metadata only');
            if (process.env.KK_UPDATE_BOARD_EVIDENCE === '1') {
                mkdirSync(ARTIFACTS, { recursive: true });
                await page.screenshot({ path: join(ARTIFACTS, 'computation-eligible.png'), fullPage: true });
            }
        },
        TEST_TIMEOUT,
    );

    it(
        'refuses replayed, header-less, origin-less and oversized browser actions without launching',
        async () => {
            const before = computationFiles(vaults[0]?.root ?? '').length;
            const headers = { 'content-type': 'application/json', 'x-kk-action': '1' };
            const previewPath = '/api/wiki/vaults/v1/computations/actions/preview';
            const confirmPath = '/api/wiki/vaults/v1/computations/actions/confirm';

            // A preview token is single-use: the first confirm consumes it, the replay is refused.
            const tokenBody = await browserPage().evaluate(
                async ({ url, payload, hdrs }) =>
                    (await (await fetch(url, { method: 'POST', headers: hdrs, body: payload })).json()) as {
                        token: string;
                    },
                {
                    url: `${origin}/api/modules/kk-wiki${previewPath}`,
                    payload: JSON.stringify({ action: 'admit', pagePath: PAGE_PATH }),
                    hdrs: headers,
                },
            );
            // Consume it against the wrong vault (a refusal that still burns the token), then replay.
            const wrongVault = await pagePost(
                '/api/wiki/vaults/v2/computations/actions/confirm',
                JSON.stringify({ token: tokenBody.token }),
                headers,
            );
            const replay = await pagePost(confirmPath, JSON.stringify({ token: tokenBody.token }), headers);
            const noHeader = await pagePost(previewPath, JSON.stringify({ action: 'admit', pagePath: PAGE_PATH }), {
                'content-type': 'application/json',
            });
            const oversized = await pagePost(
                previewPath,
                JSON.stringify({ action: 'admit', pagePath: PAGE_PATH, pad: 'x'.repeat(16 * 1024) }),
                headers,
            );
            // A browser always sends Origin on POST; a non-browser client without one must be refused too.
            const noOrigin = (
                await fetch(`${origin}/api/modules/kk-wiki${previewPath}`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ action: 'admit', pagePath: PAGE_PATH }),
                })
            ).status;

            expect(wrongVault).toBe(409);
            expect(replay).toBe(409);
            expect(noHeader).toBe(403);
            expect(oversized).toBe(413);
            expect(noOrigin).toBe(403);
            expect(computationFiles(vaults[0]?.root ?? '').length).toBe(before);
            observed.refusals = { wrongVault, replay, noHeader, oversized, noOrigin };
        },
        TEST_TIMEOUT,
    );

    it(
        'withholds the number with diagnostics after revocation',
        async () => {
            const page = browserPage();
            await previewAndConfirm('Preview Revoke', 'revoke');
            const run = page.locator('[data-testid="comp-runs-list"] li').first();
            await page.waitForFunction(
                () =>
                    (document.querySelector('[data-testid="comp-runs-list"] li')?.textContent ?? '').includes(
                        'ineligible',
                    ),
                undefined,
                { timeout: 15_000 },
            );
            const runText = await run.innerText();
            expect(runText).toContain('Proof: pass');
            expect(runText).toContain('Value withheld — diagnostics:');
            expect(runText).not.toContain('9007199254740993.25');
            expect(await page.getByTestId('comp-admission-state').innerText()).not.toMatch(/^admitted/);
            observed.revokedWithheld = true;
            if (process.env.KK_UPDATE_BOARD_EVIDENCE === '1') {
                await page.screenshot({ path: join(ARTIFACTS, 'computation-revoked.png'), fullPage: true });
            }
        },
        TEST_TIMEOUT,
    );

    it(
        'keeps vault two isolated and routes the gateway prefix to its own API',
        async () => {
            const page = browserPage();
            await page.goto(`${origin}${GATEWAY}/board/kk-wiki`, { waitUntil: 'networkidle' });
            await page.getByLabel('Vault').selectOption('v2');
            await openComputationPage('Second', 'Second Vault Total');
            expect(await page.getByTestId('comp-admission-state').innerText()).toContain('unadmitted');
            await page.getByTestId('comp-runs-empty').waitFor();
            expect(computationFiles(vaults[1]?.root ?? '')).toEqual([]);
            expect(observed.gatewayHit).toBe(true);
            expect(failedReads).toEqual([]);

            // No action changed a canonical page byte.
            for (const vault of vaults) {
                expect(sha256File(join(vault.contentDir, PAGE_PATH))).toBe(canonicalBytes.get(vault.id) ?? 'missing');
            }
            observed.canonicalBytesUnchanged = true;
        },
        TEST_TIMEOUT,
    );

    it(
        'commits the evidence artifacts for this run',
        () => {
            const transcript = {
                schemaVersion: 1,
                fixture: 'wiki-computation-dom',
                feature: 'I5',
                task: '0488',
                cli: 'apps/cli/dist/index.js (built)',
                exactValue: observed.exactValue,
                autorunFilesOnRead: observed.autorunFilesOnRead,
                refusals: observed.refusals,
                revokedWithheld: observed.revokedWithheld,
                vaultIsolation: true,
                gatewayPrefix: GATEWAY,
                canonicalBytesUnchanged: observed.canonicalBytesUnchanged,
                checks: [
                    'no CLI evidence written by list/search/detail (zero autorun)',
                    'recorded metadata, admission and run proof rendered separately',
                    'keyboard Enter drives Preview Admit; confirm reaches the built CLI',
                    'run-and-check shows exact 9007199254740993.25 USD (> 2^53)',
                    'replayed/wrong-vault token 409, missing header 403, missing Origin 403, oversized 413',
                    'revocation withholds the number and shows diagnostics',
                    'vault two isolated under the gateway prefix',
                    'canonical page bytes unchanged',
                ],
            };
            if (process.env.KK_UPDATE_BOARD_EVIDENCE === '1') {
                mkdirSync(ARTIFACTS, { recursive: true });
                writeFileSync(join(ARTIFACTS, 'evidence.json'), `${JSON.stringify(transcript, null, 2)}\n`);
            }
            const evidence = JSON.parse(readFileSync(join(ARTIFACTS, 'evidence.json'), 'utf-8')) as {
                exactValue: string;
                checks: string[];
                refusals: Record<string, number>;
            };
            expect(evidence.exactValue).toBe(transcript.exactValue as string);
            expect(evidence.refusals).toEqual(transcript.refusals as Record<string, number>);
            expect(evidence.checks).toEqual(transcript.checks);
            expect(readdirSync(ARTIFACTS).sort()).toEqual([
                'computation-eligible.png',
                'computation-revoked.png',
                'evidence.json',
            ]);
        },
        TEST_TIMEOUT,
    );
});
