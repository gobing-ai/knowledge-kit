import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

// AC1/AC2 (task 0428): the MCP registration surface Spur's embedded server reads at
// `plugins/<namespace>/{mcp-tools.yaml,workflows/*.yaml}`. This suite mirrors the upstream argv
// builder instead of importing it (spur is a global tool, not a dependency of this repo) and
// spawns every declared tool for real, so a check-written manifest cannot pass.
const repoRoot = resolve(import.meta.dir, '../../..');
const cliEntry = join(repoRoot, 'apps/cli/src/index.ts');
const manifestPath = join(repoRoot, 'plugins/kk/mcp-tools.yaml');
const workflowsDir = join(repoRoot, 'plugins/kk/workflows');

const EXPOSED_WORKFLOWS = ['kk-collect', 'kk-smart-seo', 'kk-storm-research'] as const;

/** Vars a workflow must never expose to an MCP client: paths, plugin selection, engine internals. */
const FORBIDDEN_WORKFLOW_VARS = new Set([
    'work_dir',
    'input_file',
    'plugins_path',
    'render_script',
    'ingestion_plugin',
    'generator_plugin',
    'stamp',
]);

type ParamSpec = { type: string; enum?: unknown[]; required?: boolean };
type ManifestTool = {
    name: string;
    description: string;
    annotations: Record<string, boolean>;
    params?: Record<string, ParamSpec>;
    command: string[];
    args?: Record<string, string[]>;
    output?: string;
    timeoutMs?: number;
};

/** Arguments that satisfy each declared param on a seeded temp project. */
const TEST_VALUES: Record<string, string | number | boolean> = {
    days: 1,
    prompt: 'retrieval',
    limit: 10,
    topic: 'Alpha',
    depth: 1,
    key: 'probe',
    text: 'probe text',
    job_id: 'job-1',
};

function valueFor(name: string, spec: ParamSpec): string {
    if (spec.type === 'boolean') return 'true';
    const declared = TEST_VALUES[name] ?? spec.enum?.[0] ?? (spec.type === 'number' ? 1 : 'probe');
    return String(declared);
}

/** Mirror of the upstream builder: fixed argv, then each fragment in params declaration order. */
function buildArgv(tool: ManifestTool): string[] {
    const argv = [...tool.command];
    for (const [name, spec] of Object.entries(tool.params ?? {})) {
        const fragments = tool.args?.[name];
        if (fragments === undefined) continue;
        const value = valueFor(name, spec);
        for (const fragment of fragments) {
            // Boolean params appear only as presence fragments; everything else carries one whole
            // `{value}` element (an embedded `--days={value}` is refused upstream).
            if (spec.type === 'boolean') argv.push(fragment);
            else argv.push(fragment === '{value}' ? value : fragment.replace('{value}', value));
        }
    }
    return argv;
}

function spawnTool(argv: string[], cwd: string, env: Record<string, string>) {
    return Bun.spawn(argv, { cwd, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
    return new Response(stream).text();
}

async function withSeed(fn: (dir: string) => Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'kk-mcp-manifest-'));
    try {
        const home = join(dir, 'home');
        const vault = join(dir, 'vault/content');
        mkdirSync(home, { recursive: true });
        mkdirSync(vault, { recursive: true });
        writeFileSync(join(vault, 'alpha.md'), '# Alpha\n\nalpha body about retrieval\n');
        writeFileSync(join(vault, 'beta.md'), '# Beta\n\nbeta body linking [[Alpha]]\n');
        await fn(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const manifest = Bun.YAML.parse(await Bun.file(manifestPath).text()) as {
    schema_version: number;
    tools: ManifestTool[];
};

describe('mcp-tools.yaml manifest (0428 R1 / AC1)', () => {
    it('declares exactly the four read-only tools and the three job tools with their annotations', () => {
        expect(manifest.schema_version).toBe(1);
        expect(manifest.tools.map((tool) => tool.name)).toEqual([
            'plugin_status',
            'store_stats',
            'wiki_query',
            'wiki_context',
            'job_submit',
            'job_status',
            'job_cancel',
        ]);
        // No publishing verb is exposed.
        expect(manifest.tools.some((tool) => /publish|publish/.test(tool.name))).toBe(false);
        const effects: Record<string, { effect?: string; annotations: Record<string, boolean>; timeoutMs?: number }> = {
            plugin_status: { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
            store_stats: { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
            wiki_query: { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
            wiki_context: { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
            job_submit: {
                effect: 'write',
                annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
                timeoutMs: 30000,
            },
            job_status: {
                effect: 'read',
                annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
                timeoutMs: 30000,
            },
            job_cancel: {
                effect: 'write',
                annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
                timeoutMs: 120000,
            },
        };
        for (const tool of manifest.tools) {
            const expected = effects[tool.name];
            if (expected === undefined) throw new Error(`no expected entry for ${tool.name}`);
            expect(tool.annotations).toEqual(expected.annotations);
            expect((tool as unknown as { effect?: string }).effect).toBe(expected.effect);
            expect(tool.timeoutMs).toBe(expected.timeoutMs);
            expect(tool.output).toBe('json');
            // The strict upstream schema rejects both keys, so their presence is a build break.
            expect(tool as unknown as Record<string, unknown>).not.toHaveProperty('inputSchema');
            expect(tool as unknown as Record<string, unknown>).not.toHaveProperty('shell');
            expect(tool.command.slice(0, 2)).toEqual(['bun', 'apps/cli/src/index.ts']);
            expect(tool.command.at(-1)).toBe('--json');
        }
    });

    it('never embeds {value} inside a larger argv element', () => {
        for (const tool of manifest.tools) {
            for (const fragments of Object.values(tool.args ?? {})) {
                for (const fragment of fragments) {
                    if (fragment.includes('{value}')) expect(fragment).toBe('{value}');
                }
            }
        }
    });

    it('runs every tool to exit 0 with parseable JSON', async () => {
        await withSeed(async (dir) => {
            const env = { HOME: join(dir, 'home'), KK_WIKI_ROOT: join(dir, 'vault') };
            const migrate = spawnTool(['bun', cliEntry, 'store', 'migrate'], dir, env);
            expect(await migrate.exited).toBe(0);

            for (const tool of manifest.tools) {
                const argv = buildArgv(tool);
                argv[1] = cliEntry;
                const child = spawnTool(argv, dir, env);
                const [stdout, stderr, exitCode] = await Promise.all([
                    readAll(child.stdout),
                    readAll(child.stderr),
                    child.exited,
                ]);
                expect({ tool: tool.name, exitCode, stderr: stderr.slice(0, 400) }).toEqual({
                    tool: tool.name,
                    exitCode: 0,
                    stderr: expect.any(String),
                });
                expect(() => JSON.parse(stdout)).not.toThrow();
            }
        });
    }, 60_000);

    it('writes the seeded store and vault into the temp project, not the checkout', async () => {
        // Guards the seeding itself: a tool that silently read the repo's own .works/kk.db or
        // vault would pass the exit-0 assertions above while proving nothing about isolation.
        await withSeed(async (dir) => {
            const env = { HOME: join(dir, 'home'), KK_WIKI_ROOT: join(dir, 'vault') };
            const migrate = spawnTool(['bun', cliEntry, 'store', 'migrate'], dir, env);
            await migrate.exited;
            const stats = manifest.tools.find((tool) => tool.name === 'store_stats');
            if (stats === undefined) throw new Error('store_stats tool is missing');
            const argv = buildArgv(stats);
            argv[1] = cliEntry;
            const child = spawnTool(argv, dir, env);
            const stdout = await readAll(child.stdout);
            await child.exited;
            const parsed = JSON.parse(stdout) as Record<string, unknown>;
            expect(Object.keys(parsed).sort()).toEqual(['byDay', 'bySource', 'days']);
            expect(parsed.days).toBe(TEST_VALUES.days);
        });
    }, 60_000);
});

describe('workflow MCP opt-ins (0428 R2 / AC2)', () => {
    async function readWorkflow(name: string) {
        return Bun.YAML.parse(await Bun.file(join(workflowsDir, `${name}.yaml`)).text()) as {
            vars?: Record<string, string>;
            metadata?: { mcp?: { expose?: boolean; params?: Record<string, ParamSpec> } };
        };
    }

    it('exposes exactly the three opted-in workflows', async () => {
        const exposed: string[] = [];
        for await (const file of new Bun.Glob('plugins/kk/workflows/*.yaml').scan({ cwd: repoRoot })) {
            const workflow = (await readWorkflow(basename(file, '.yaml'))) as {
                metadata?: { mcp?: { expose?: boolean } };
            };
            if (workflow.metadata?.mcp?.expose === true) exposed.push(basename(file, '.yaml'));
        }
        expect(exposed.sort()).toEqual([...EXPOSED_WORKFLOWS].sort());
    });

    for (const name of EXPOSED_WORKFLOWS) {
        it(`${name} declares only safe, existing vars`, async () => {
            const workflow = await readWorkflow(name);
            const mcp = workflow.metadata?.mcp;
            expect(mcp?.expose).toBe(true);
            expect(mcp).not.toHaveProperty('annotations');
            expect(Object.keys(mcp?.params ?? {}).length).toBeGreaterThan(0);
            for (const [key, spec] of Object.entries(mcp?.params ?? {})) {
                // A param the workflow never reads would be accepted by the tool surface and
                // silently ignored at run time.
                expect(Object.keys(workflow.vars ?? {})).toContain(key);
                expect(FORBIDDEN_WORKFLOW_VARS.has(key) || key.startsWith('__')).toBe(false);
                expect(['string', 'number', 'boolean']).toContain(spec.type);
                // The workflow params schema is strict and has no `default` key.
                expect(Object.keys(spec).sort()).not.toContain('default');
            }
        });
    }
});
