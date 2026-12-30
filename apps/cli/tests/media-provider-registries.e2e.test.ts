/**
 * B9 — media provider registries end-to-end proof (task 0584: voice engine registry half).
 *
 * The proof starts the real CLI entry and the real stage script in a temporary HOME/config/works
 * layout with stub voice plugins that record each request:
 *
 *  - every engine name and its aliases reach their plugin through the stage (`daily-generate`);
 *  - the CLI `--engine` flag accepts names and aliases, passes the canonical name on, and still
 *    exits 2 for an unknown engine;
 *  - a registry copy with one added engine is accepted by the CLI, the Board resolver, capture and
 *    the stages without another source edit;
 *  - a missing, malformed or duplicate-name registry exits non-zero naming the path and problem,
 *    while `kk --help` and commands that use no engine still work;
 *  - Media Desk lists the shipped profile names of every engine whose registry entry names a
 *    profile file, for both profile shapes, with user files winning.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { VIDEO_RENDER_PROVIDERS } from '@gobing-ai/kk-core';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { processGeneratorIO } from '../../../plugins/generations/image-gen/src/index';
import type { ImageProvider } from '../../../plugins/generations/image-gen/src/providers/types';
import {
    loadVoiceEngines,
    type VoiceEngineRegistry,
    voiceEngineNames,
} from '../../../plugins/kk/scripts/voice-engines';
import { resolveArgv } from '../src/board/actions';
import { parseSetting } from '../src/board/capture';
import { resolveNewsSettings } from '../src/commands/content-generate';
import { collectPresets } from '../src/desk/presets';
import { DeskPromoteVideoSchema } from '../src/desk/schemas';
import { ImageRoutesConfigError, parseImageRoutes, resolveImageRoute } from '../src/image-routes';

const REPO = resolve(import.meta.dir, '../../..');
const REPO_SCRIPTS = join(REPO, 'plugins/kk/scripts');
const REGISTRY_NAME = 'voice-engines.json';
const DATE = '20261113';
const ENGINE_PLUGINS = ['voxcpm-tts', 'gemini-tts', 'omni-voice-gen', 'voice-gen', 'vibe-voice-tts'] as const;
const FS = createNodeFileSystem();

const roots: string[] = [];
afterAll(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const STUB_PLUGIN = (name: string): string => `import { appendFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const arg = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? (args[index + 1] ?? '') : '';
};
const out = arg('--out');
if (process.env.KK_STUB_LOG) {
    appendFileSync(process.env.KK_STUB_LOG, JSON.stringify({ plugin: ${JSON.stringify(name)}, inPath: arg('--in'), outPath: out, omnivoiceSpeed: process.env.OMNIVOICE_SPEED }) + '\\n');
}
writeFileSync(
    out,
    JSON.stringify({
        title: 'stub episode',
        format: 'audio',
        body: 'stub',
        metadata: { generator: 'kk:${name}', audioPath: out.replace(/\\.json$/, '.wav') },
    }),
);
`;

interface VoiceFixture {
    root: string;
    bin: string;
    pkg: string;
    scripts: string;
    plugins: string;
    works: string;
    home: string;
    config: string;
    log: string;
}

function writeStubPlugin(plugins: string, name: string): void {
    const dir = join(plugins, 'generations', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        join(dir, 'plugin.json'),
        JSON.stringify({ name, kind: 'generator', entry: 'entry.ts', version: '0.0.1' }),
    );
    writeFileSync(join(dir, 'entry.ts'), STUB_PLUGIN(name));
}

function makeFixture(mutate?: (registry: unknown) => void): VoiceFixture {
    const root = mkdtempSync(join(tmpdir(), 'kk-b9-e2e-'));
    roots.push(root);
    const bin = join(root, 'bin');
    const pkg = join(root, 'pkg');
    const plugins = join(root, 'plugins');
    const works = join(root, 'works');
    const home = join(root, 'home');
    const scripts = join(pkg, 'apps/cli/plugins/kk/scripts');
    mkdirSync(bin, { recursive: true });
    mkdirSync(join(pkg, 'apps/cli/src'), { recursive: true });
    mkdirSync(join(plugins, 'generations'), { recursive: true });
    mkdirSync(works, { recursive: true });
    mkdirSync(home, { recursive: true });
    mkdirSync(scripts, { recursive: true });
    // The fixture package root carries the shipped kk assets (skills, workflow YAMLs).
    symlinkSync(join(REPO, 'plugins/kk'), join(plugins, 'kk'));
    // The real stage scripts, copied so a test can edit its registry copy.
    cpSync(REPO_SCRIPTS, scripts, { recursive: true });
    if (mutate) {
        const registryPath = join(scripts, REGISTRY_NAME);
        const parsed = JSON.parse(readFileSync(registryPath, 'utf-8')) as unknown;
        mutate(parsed);
        writeFileSync(registryPath, JSON.stringify(parsed, null, 4));
    }
    for (const name of ENGINE_PLUGINS) writeStubPlugin(plugins, name);

    const wrapper = join(pkg, 'apps/cli/src/index.ts');
    writeFileSync(
        wrapper,
        `import { main } from ${JSON.stringify(join(REPO, 'apps/cli/src/main.ts'))};\nprocess.exit(await main(['bun', import.meta.path, ...Bun.argv.slice(2)]));\n`,
    );
    const kk = join(bin, 'kk');
    writeFileSync(kk, `#!/usr/bin/env bash\nexec "${process.execPath}" "${wrapper}" "$@"\n`);
    chmodSync(kk, 0o755);

    const config = join(root, 'config.yaml');
    writeFileSync(
        config,
        [`works_dir: ${works}`, 'workflows:', '  kk-news-generate:', `    plugins_path: ${plugins}`, ''].join('\n'),
    );
    const log = join(root, 'requests.log');
    writeFileSync(log, '');
    return { root, bin, pkg, scripts, plugins, works, home, config, log };
}

function fixtureEnv(fixture: VoiceFixture, extra: Record<string, string> = {}): Record<string, string> {
    const env: Record<string, string> = {
        ...(process.env as Record<string, string>),
        PATH: `${fixture.bin}:${process.env.PATH ?? ''}`,
        HOME: fixture.home,
        KK_CONFIG: fixture.config,
        KK_STUB_LOG: fixture.log,
        ...extra,
    };
    delete env.KK_WORKS_DIR;
    delete env.KK_PLUGIN_PATH;
    delete env.SPUR_WORKFLOW_RUN_ACTIVE;
    delete env.SPUR_EXPECTED_DEFINITION_DIGEST;
    delete env.VOICE_GEN_MP3;
    delete env.OMNIVOICE_SPEED;
    return env;
}

function writeAudioDocs(workDir: string, date = DATE): void {
    mkdirSync(join(workDir, '30-audio'), { recursive: true });
    const docs = [
        {
            id: 'doc-1',
            title: 'Story',
            body: 'Hello world from the daily news episode.',
            sourceUri: 'https://example.com/1',
        },
    ];
    writeFileSync(join(workDir, '30-audio', `${date}_10_wrap-docs_docs.json`), JSON.stringify(docs));
}

function runStage(
    fixture: VoiceFixture,
    args: string[],
    env: Record<string, string> = {},
): { status: number; stdout: string; stderr: string } {
    const proc = Bun.spawnSync([process.execPath, join(fixture.scripts, 'kk-workflow-stages.ts'), ...args], {
        cwd: fixture.root,
        env: fixtureEnv(fixture, env),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        status: proc.exitCode ?? 1,
        stdout: proc.stdout?.toString() ?? '',
        stderr: proc.stderr?.toString() ?? '',
    };
}

function runCli(fixture: VoiceFixture, args: string[]): { status: number; stdout: string; stderr: string } {
    const proc = Bun.spawnSync([process.execPath, join(fixture.pkg, 'apps/cli/src/index.ts'), ...args], {
        cwd: fixture.root,
        env: fixtureEnv(fixture),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        status: proc.exitCode ?? 1,
        stdout: proc.stdout?.toString() ?? '',
        stderr: proc.stderr?.toString() ?? '',
    };
}

function requests(log: string): Array<{ plugin: string; inPath: string; outPath: string }> {
    return readFileSync(log, 'utf-8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as { plugin: string; inPath: string; outPath: string });
}

function generateArgs(fixture: VoiceFixture, workDir: string, driver: string, extra: { min?: string } = {}): string[] {
    return ['daily-generate', workDir, DATE, fixture.plugins, 'false', driver, '', '20', extra.min ?? '0'];
}

function voiceWorkDir(fixture: VoiceFixture, name = 'voice'): string {
    return join(fixture.works, 'kk-news-generate', `20261113-${name}`);
}

/** A minimal run directory the CLI verbs can resolve (run date written by `prepare`). */
function cliWorkDir(fixture: VoiceFixture, name: string): string {
    const dir = voiceWorkDir(fixture, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'run-date.txt'), `${DATE}\n`);
    return dir;
}

describe('B9/0584 — voice engine registry end-to-end', () => {
    it('R1 — every engine name and alias reaches its plugin through the stage', () => {
        const cases: Array<[string, string]> = [
            ['voxcpm', 'voxcpm-tts'],
            ['gemini', 'gemini-tts'],
            ['omnivoice', 'omni-voice-gen'],
            ['ominivoice', 'omni-voice-gen'],
            ['voicebox', 'voice-gen'],
            ['vibe-voice', 'vibe-voice-tts'],
            ['vibevoice', 'vibe-voice-tts'],
        ];
        const fixture = makeFixture();
        for (const [driver, plugin] of cases) {
            writeFileSync(fixture.log, '');
            const workDir = voiceWorkDir(fixture, `stage-${driver}`);
            writeAudioDocs(workDir, DATE);
            const result = runStage(fixture, generateArgs(fixture, workDir, driver));
            expect(result.status, `${driver}: ${result.stderr}`).toBe(0);
            const seen = requests(fixture.log);
            expect(seen.at(-1)?.plugin, driver).toBe(plugin);
            const contentPath = join(workDir, '30-audio', `${DATE}_11_generate_content.json`);
            expect(existsSync(contentPath)).toBe(true);
            const content = JSON.parse(readFileSync(contentPath, 'utf-8')) as { metadata?: { generator?: string } };
            expect(content.metadata?.generator, driver).toBe(`kk:${plugin}`);
        }
    });

    it('R1 — the CLI --engine flag accepts names and aliases, passes the canonical name, and refuses an unknown one with exit 2', () => {
        const fixture = makeFixture();
        const workDir = cliWorkDir(fixture, 'cli');
        writeAudioDocs(workDir, DATE);
        mkdirSync(join(workDir, '24-script'), { recursive: true });
        writeFileSync(
            join(workDir, '24-script', `${DATE}_08_script_voicescript.yaml`),
            `version: 1\nsegments:\n  - text: "${'字'.repeat(2700)}"\n  - text: "${'字'.repeat(2700)}"\n`,
        );
        const alias = runCli(fixture, ['news', 'generate-voice', '--work-dir', workDir, '--engine', 'ominivoice']);
        // The alias reaches its plugin. Only the canonical name `omnivoice` sets this default speed, so
        // it proves the CLI resolved the alias; later steps of the minimal workspace may still fail.
        expect(alias.status, alias.stderr).not.toBe(2);
        expect(requests(fixture.log)[0], alias.stderr).toMatchObject({
            plugin: 'omni-voice-gen',
            omnivoiceSpeed: '1.06',
        });

        const unknown = runCli(fixture, ['news', 'generate-voice', '--work-dir', workDir, '--engine', 'elevenlabs']);
        expect(unknown.status).toBe(2);
        expect(unknown.stderr).toContain('--engine must be one of');
    });

    it('R1 — Board action and capture accept the aliases from the registry list', () => {
        const registry = loadVoiceEngines(join(REPO_SCRIPTS, REGISTRY_NAME));
        const names = voiceEngineNames(registry);
        expect(names).toContain('ominivoice');
        expect(names).toContain('vibevoice');
        const action = resolveArgv(
            'rerender-step',
            { day: DATE, dayDir: `/works/kk-news-generate/${DATE}`, step: 'voice', engine: 'ominivoice' },
            names,
        );
        expect(action.argv).toEqual([
            'kk',
            'news',
            'generate-voice',
            '--work-dir',
            `/works/kk-news-generate/${DATE}`,
            '--engine',
            'ominivoice',
        ]);
        expect(parseSetting('kk-news-generate', 'vdriver=ominivoice', names)).toEqual({
            key: 'vdriver',
            value: 'ominivoice',
        });
        expect(parseSetting('kk-news-generate', 'vdriver=vibevoice', names)).toEqual({
            key: 'vdriver',
            value: 'vibevoice',
        });
        expect(() => parseSetting('kk-news-generate', 'vdriver=elevenlabs', names)).toThrow();
        expect(() => parseSetting('kk-news-generate', 'vdriver=gemini')).toThrow();
    });

    it('R2 — a registry copy with one added engine is accepted by the CLI, Board and stages', () => {
        const fixture = makeFixture((registry) => {
            const parsed = registry as VoiceEngineRegistry;
            parsed.engines.push({
                name: 'kazoo',
                aliases: ['kazoom'],
                plugin: 'kazoo-tts',
                local: true,
                profiles: 'plugins/generations/kazoo-tts/profiles.json',
                rates: {
                    fit: { charsPerSecond: 5.5 },
                    ceiling: { charsPerSecond: 5.7 },
                },
            });
        });
        writeStubPlugin(fixture.plugins, 'kazoo-tts');
        const names = voiceEngineNames(loadVoiceEngines(join(fixture.scripts, REGISTRY_NAME)));
        expect(names).toContain('kazoom');

        // Stage accepts the added engine and its alias.
        for (const driver of ['kazoo', 'kazoom']) {
            writeFileSync(fixture.log, '');
            const workDir = voiceWorkDir(fixture, `added-${driver}`);
            writeAudioDocs(workDir, DATE);
            const result = runStage(fixture, generateArgs(fixture, workDir, driver));
            expect(result.status, `${driver}: ${result.stderr}`).toBe(0);
            expect(requests(fixture.log).at(-1)?.plugin, driver).toBe('kazoo-tts');
        }

        // The CLI reads the same registry copy.
        const workDir = cliWorkDir(fixture, 'added-cli');
        const cli = runCli(fixture, ['news', 'generate-voice', '--work-dir', workDir, '--engine', 'kazoom']);
        expect(cli.status).not.toBe(2);
        expect(cli.stderr).not.toContain('--engine must be one of');

        // Board resolver and capture accept the added name from the same list.
        const action = resolveArgv(
            'rerender-step',
            { day: DATE, dayDir: `/works/kk-news-generate/${DATE}`, step: 'voice', engine: 'kazoom' },
            names,
        );
        expect(action.argv).toContain('kazoom');
        expect(parseSetting('kk-news-generate', 'vdriver=kazoo', names)).toEqual({ key: 'vdriver', value: 'kazoo' });

        // Media Desk lists the added engine's owned profile file names.
        const packageRoot = join(fixture.root, 'presets-pkg');
        mkdirSync(join(packageRoot, 'plugins/kk/scripts'), { recursive: true });
        mkdirSync(join(packageRoot, 'plugins/generations/kazoo-tts'), { recursive: true });
        writeFileSync(
            join(packageRoot, 'plugins/kk/scripts', REGISTRY_NAME),
            readFileSync(join(fixture.scripts, REGISTRY_NAME)),
        );
        writeFileSync(
            join(packageRoot, 'plugins/generations/kazoo-tts/profiles.json'),
            JSON.stringify({ profiles: [{ id: 'k1', name: 'kazoo-voice' }] }),
        );
        return collectPresets({ packageRoot, home: fixture.home, fs: FS }).then((catalog) => {
            expect(catalog.voice.map((entry) => entry.name)).toContain('kazoo-voice');
        });
    });

    it('R5 — a missing, malformed or duplicate-name registry exits non-zero naming the path and problem; --help still works', async () => {
        const fixture = makeFixture();
        const registryPath = join(fixture.scripts, REGISTRY_NAME);
        const workDir = voiceWorkDir(fixture, 'broken');
        writeAudioDocs(workDir, DATE);
        const cliDir = cliWorkDir(fixture, 'broken-cli');

        // Missing registry: the stage exits 1 naming the path.
        rmSync(registryPath, { force: true });
        const missing = runStage(fixture, generateArgs(fixture, workDir, 'voicebox'));
        expect(missing.status).toBe(1);
        expect(missing.stderr).toContain(registryPath);
        expect(missing.stderr).toContain('unreadable');
        expect(requests(fixture.log)).toEqual([]);

        // Commands that use no engine still work while the registry is broken.
        const help = runCli(fixture, ['--help']);
        expect(help.status).toBe(0);
        const engineHelp = runCli(fixture, ['news', 'generate-voice', '--help']);
        expect(engineHelp.status).toBe(0);

        // The CLI engine path exits 1 naming the path (not 2).
        const cliBroken = runCli(fixture, ['news', 'generate-voice', '--work-dir', cliDir, '--engine', 'voxcpm']);
        expect(cliBroken.status).toBe(1);
        expect(cliBroken.stderr).toContain(registryPath);

        // Malformed JSON.
        writeFileSync(registryPath, '{ not json');
        const malformed = runStage(fixture, generateArgs(fixture, workDir, 'voicebox'));
        expect(malformed.status).toBe(1);
        expect(malformed.stderr).toContain(registryPath);
        expect(malformed.stderr).toContain('not valid JSON');

        // Duplicate names/aliases.
        const valid = JSON.parse(readFileSync(join(REPO_SCRIPTS, REGISTRY_NAME), 'utf-8')) as VoiceEngineRegistry;
        const firstEngine = valid.engines[0];
        if (firstEngine === undefined) throw new Error('the shipped registry carries no engine');
        const duplicate: VoiceEngineRegistry = {
            ...valid,
            engines: [...valid.engines, { ...firstEngine, name: 'ominivoice', aliases: [] }],
        };
        writeFileSync(registryPath, JSON.stringify(duplicate));
        const dup = runStage(fixture, generateArgs(fixture, workDir, 'voicebox'));
        expect(dup.status).toBe(1);
        expect(dup.stderr).toContain(registryPath);
        expect(dup.stderr).toContain('duplicate');
        expect(requests(fixture.log)).toEqual([]);

        // Media Desk keeps showing user files when the shipped registry is unreadable.
        const packageRoot = join(fixture.root, 'broken-presets');
        mkdirSync(join(packageRoot, 'plugins/kk/scripts'), { recursive: true });
        writeFileSync(join(packageRoot, 'plugins/kk/scripts', REGISTRY_NAME), '{ not json');
        mkdirSync(join(fixture.home, '.config/kk/voices'), { recursive: true });
        writeFileSync(
            join(fixture.home, '.config/kk/voices/mine-profiles.json'),
            JSON.stringify({ profiles: [{ id: 'm', name: 'my-voice' }] }),
        );
        const catalog = await collectPresets({ packageRoot, home: fixture.home, fs: FS });
        expect(catalog.voice.map((entry) => entry.name)).toEqual(['my-voice']);
        expect(catalog.voice[0]?.source).toBe('user');
    });

    it('R3 — the floor and fit rates come from the registry with today’s values', () => {
        const registry = loadVoiceEngines(join(REPO_SCRIPTS, REGISTRY_NAME));
        expect(registry.floorRate.charsPerSecond).toBe(6.0);
        const rateOf = (name: string) => registry.engines.find((engine) => engine.name === name)?.rates;
        expect(rateOf('voxcpm')?.fit.charsPerSecond).toBe(5.2);
        expect(rateOf('voxcpm')?.ceiling.charsPerSecond).toBe(5.6);
        expect(rateOf('gemini')?.fit.charsPerSecond).toBe(4.95);
        expect(rateOf('gemini')?.ceiling.charsPerSecond).toBe(5.4);
        expect(rateOf('omnivoice')?.fit.charsPerSecond).toBe(5.6);
        expect(rateOf('voicebox')?.fit.charsPerSecond).toBe(5.6);
        expect(rateOf('vibe-voice')?.fit.charsPerSecond).toBe(5.2);
        expect(rateOf('vibe-voice')?.ceiling.charsPerSecond).toBe(5.6);

        // The stage's pre-spend floor uses floorRate 6.0: 4,600 chars at 6/s = 774.7 s < 13 min.
        const fixture = makeFixture();
        const tooThin = voiceWorkDir(fixture, 'floor-refuse');
        writeAudioDocs(tooThin, DATE);
        mkdirSync(join(tooThin, '24-script'), { recursive: true });
        writeFileSync(
            join(tooThin, '24-script', `${DATE}_08_script_voicescript.yaml`),
            `version: 1\nsegments:\n  - text: "${'字'.repeat(4600)}"\n`,
        );
        writeFileSync(fixture.log, '');
        const refused = runStage(fixture, generateArgs(fixture, tooThin, 'voicebox', { min: '13' }));
        // The refusal is recorded (no TTS spend): the stage exits 0 and logs the floor decision.
        expect(refused.status, refused.stderr).toBe(0);
        expect(refused.stderr).toContain('4600 chars at 6/s');
        expect(requests(fixture.log)).toEqual([]);

        // 4,700 chars clears the 13-min floor and reaches synthesis.
        writeFileSync(fixture.log, '');
        const enough = voiceWorkDir(fixture, 'floor-pass');
        writeAudioDocs(enough, DATE);
        mkdirSync(join(enough, '24-script'), { recursive: true });
        writeFileSync(
            join(enough, '24-script', `${DATE}_08_script_voicescript.yaml`),
            `version: 1\nsegments:\n  - text: "${'字'.repeat(4700)}"\n`,
        );
        const passed = runStage(fixture, generateArgs(fixture, enough, 'voicebox', { min: '13' }));
        expect(passed.status, passed.stderr).toBe(0);
        expect(requests(fixture.log).at(-1)?.plugin).toBe('voice-gen');
    });

    it('R6 — Media Desk lists the shipped profile names of every engine with a profile file, both shapes', async () => {
        const emptyHome = mkdtempSync(join(tmpdir(), 'kk-b9-home-empty-'));
        roots.push(emptyHome);
        const catalog = await collectPresets({ packageRoot: REPO, home: emptyHome, fs: FS });
        const names = catalog.voice.map((entry) => entry.name);
        // Both shapes: a top-level name map (gemini-tts) and a `profiles` array (voxcpm/vibe-voice).
        expect(names).toEqual(['robin-news', 'sample-clone', 'sample-narrator', 'sample-prompt']);
        // The voxcpm `profiles` array must never be reported as a preset named `profiles`.
        expect(names).not.toContain('profiles');
        expect(catalog.voice.every((entry) => entry.source === 'shipped')).toBe(true);

        // A user file goes through the same reader (both shapes) and wins the name.
        const home = mkdtempSync(join(tmpdir(), 'kk-b9-home-'));
        roots.push(home);
        mkdirSync(join(home, '.config/kk/voices'), { recursive: true });
        writeFileSync(
            join(home, '.config/kk/voices/user-profiles.json'),
            JSON.stringify({
                profiles: [
                    { id: 'r', name: 'robin-news' },
                    { id: 'm', name: 'mine-voice' },
                ],
            }),
        );
        const withUser = await collectPresets({ packageRoot: REPO, home, fs: FS });
        expect(withUser.voice.find((entry) => entry.name === 'robin-news')?.source).toBe('user');
        expect(withUser.voice.some((entry) => entry.name === 'mine-voice' && entry.source === 'user')).toBe(true);
    });
});

describe('B9/0585 — image provider routes end-to-end', () => {
    it('R1/R3 — image_routes decides provider/model/fallback per use; bad blocks exit 2 naming the key', () => {
        const routeConfig = (image_routes: unknown, workflows?: Record<string, unknown>): Record<string, unknown> => ({
            ...(workflows === undefined ? {} : { workflows }),
            image_routes,
        });

        // Each use sends its route's values.
        const routes = parseImageRoutes(
            routeConfig({
                cover: { provider: 'openai', model: 'gpt-image-2', fallback: ['google'] },
                card: { provider: 'minimax', model: 'image-01' },
                figure: { provider: 'google' },
                desk: { provider: 'openai', fallback: ['google'] },
            }) as never,
        );
        expect(routes.cover).toEqual({ provider: 'openai', model: 'gpt-image-2', fallback: 'google' });
        expect(routes.card).toEqual({ provider: 'minimax', model: 'image-01', fallback: '' });
        expect(routes.figure).toEqual({ provider: 'google', model: '', fallback: '' });
        expect(routes.desk).toEqual({ provider: 'openai', model: '', fallback: 'google' });

        const config = routeConfig({
            cover: { provider: 'openai', model: 'gpt-image-2' },
            card: { provider: 'google', fallback: true },
            figure: { provider: 'google', model: 'gemini-3-pro-image' },
            desk: { provider: 'minimax' },
        });
        const settings = resolveNewsSettings(config as never);
        expect([settings.cover_provider, settings.cover_model, settings.cover_fallback]).toEqual([
            'openai',
            'gpt-image-2',
            '',
        ]);
        expect([settings.xhs_provider, settings.xhs_model, settings.xhs_fallback]).toEqual(['google', '', 'true']);
        expect(resolveImageRoute('figure', config as never)).toEqual({
            provider: 'google',
            model: 'gemini-3-pro-image',
            fallback: '',
        });
        expect(resolveImageRoute('desk', config as never)).toEqual({ provider: 'minimax', model: '', fallback: '' });
        expect(resolveImageRoute('desk', routeConfig(undefined) as never)).toBeUndefined();

        // Bad blocks name the offending key.
        const bad = [
            [{ banner: { provider: 'minimax' } }, 'image_routes.banner'],
            [{ cover: { provider: 'unknown-provider' } }, 'image_routes.cover.provider'],
            [{ cover: { provider: 'minimax', quality: '2k' } }, 'image_routes.cover.quality'],
            [{ cover: 'minimax' }, 'image_routes.cover'],
            [{ cover: { provider: 'minimax', fallback: false } }, 'image_routes.cover.fallback'],
            [{ card: { provider: 'minimax', fallback: ['nope'] } }, 'image_routes.card.fallback'],
            [{ cover: { provider: 'minimax', model: 'bad model; rm -rf /' } }, 'image_routes.cover.model'],
            [{ figure: { provider: 'minimax', model: '' } }, 'image_routes.figure.model'],
        ] as const;
        for (const [image_routes, key] of bad) {
            let caught: unknown;
            try {
                parseImageRoutes(routeConfig(image_routes) as never);
            } catch (error) {
                caught = error;
            }
            expect(caught, key).toBeInstanceOf(ImageRoutesConfigError);
            expect((caught as ImageRoutesConfigError).message, key).toContain(key);
        }

        // A bad block exits 2 from the CLI before launch, naming the key.
        const fixture = makeFixture();
        writeFileSync(
            fixture.config,
            [
                `works_dir: ${fixture.works}`,
                'workflows:',
                '  kk-news-generate:',
                `    plugins_path: ${fixture.plugins}`,
                'image_routes:',
                '  cover:',
                '    provider: unknown-provider',
                '',
            ].join('\n'),
        );
        const workDir = cliWorkDir(fixture, 'image-bad-route');
        const cli = runCli(fixture, ['news', 'generate-voice', '--work-dir', workDir, '--engine', 'voxcpm']);
        expect(cli.status).toBe(2);
        expect(cli.stderr).toContain('image_routes.cover.provider');
    });

    it('R2 — existing settings win over routes by key presence, and the default run is unchanged', () => {
        const withBlock = (block: Record<string, unknown>, routes?: Record<string, unknown>) => ({
            workflows: { 'kk-news-generate': block },
            ...(routes === undefined ? {} : { image_routes: routes }),
        });
        const route = {
            cover: { provider: 'openai', model: 'gpt-image-2', fallback: ['google'] },
            card: { provider: 'openai', model: 'gpt-image-2' },
        };
        // Provider key present: the route is ignored and the block merges over today's defaults.
        const providerWins = resolveNewsSettings(withBlock({ cover_provider: 'google' }, route) as never);
        expect([providerWins.cover_provider, providerWins.cover_model, providerWins.cover_fallback]).toEqual([
            'google',
            'image-01',
            '',
        ]);
        // A model-only key replaces that field of the route; an empty-string fallback is set.
        const modelOnly = resolveNewsSettings(withBlock({ cover_model: 'image-99' }, route) as never);
        expect([modelOnly.cover_provider, modelOnly.cover_model, modelOnly.cover_fallback]).toEqual([
            'openai',
            'image-99',
            'google',
        ]);
        const emptyFallback = resolveNewsSettings(withBlock({ xhs_fallback: '' }, route) as never);
        expect([emptyFallback.xhs_provider, emptyFallback.xhs_fallback]).toEqual(['openai', '']);
        // Card route without fallback: no fallback; the default `true` only when unset.
        const cardRoute = resolveNewsSettings(withBlock({}, route) as never);
        expect(cardRoute.xhs_fallback).toBe('');
        const cardDefault = resolveNewsSettings(withBlock({}) as never);
        expect([cardDefault.xhs_provider, cardDefault.xhs_model, cardDefault.xhs_fallback]).toEqual([
            'minimax',
            'image-01',
            'true',
        ]);
        // No routes set: every setting is today's default.
        const baseline = resolveNewsSettings({ workflows: { 'kk-news-generate': {} } } as never);
        expect(baseline.cover_provider).toBe('minimax');
        expect(baseline.cover_model).toBe('image-01');
        expect(baseline.cover_fallback).toBe('');
        expect(baseline.xhs_provider).toBe('minimax');
        expect(baseline.xhs_model).toBe('image-01');
        expect(baseline.xhs_fallback).toBe('true');
        expect(resolveImageRoute('figure', withBlock({}) as never)).toEqual({
            provider: 'minimax',
            model: 'image-01',
            fallback: '',
        });
        // H3-local cover carries over to figures only.
        expect(resolveImageRoute('figure', withBlock({ cover_provider: 'h3-local' }) as never)).toEqual({
            provider: 'h3-local',
            model: 'h3',
            fallback: '',
        });
        expect(resolveImageRoute('figure', withBlock({ cover_provider: 'google' }) as never)).toEqual({
            provider: 'minimax',
            model: 'image-01',
            fallback: '',
        });
        // h3-local is pinned to model h3 with no fallback.
        const pinned = resolveNewsSettings(
            withBlock({}, { cover: { provider: 'h3-local', model: 'minimax-model', fallback: ['google'] } }) as never,
        );
        expect([pinned.cover_provider, pinned.cover_model, pinned.cover_fallback]).toEqual(['h3-local', 'h3', '']);
    });

    it('R4 — image-gen itself forces h3-local to model h3 with no fallback, whoever chose it', async () => {
        const tmp = mkdtempSync(join(tmpdir(), 'kk-b9-h3-'));
        roots.push(tmp);
        const saved = {
            HOME: process.env.HOME,
            KNOWLEDGE_KIT_PROJECT_ROOT: process.env.KNOWLEDGE_KIT_PROJECT_ROOT,
            KK_IMAGE_PRESET_PATH: process.env.KK_IMAGE_PRESET_PATH,
            KK_IMAGE_DRY_RUN: process.env.KK_IMAGE_DRY_RUN,
            KK_IMAGE_MAX_IMAGES: process.env.KK_IMAGE_MAX_IMAGES,
            IMAGE_GEN_PROVIDER: process.env.IMAGE_GEN_PROVIDER,
        };
        process.env.HOME = tmp;
        process.env.KNOWLEDGE_KIT_PROJECT_ROOT = join(tmp, 'absent-project');
        process.env.KK_IMAGE_PRESET_PATH = '';
        delete process.env.KK_IMAGE_DRY_RUN;
        delete process.env.KK_IMAGE_MAX_IMAGES;
        try {
            const png = Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
                'base64',
            );
            const requests: Array<{ model?: string }> = [];
            const h3: ImageProvider = {
                name: 'h3-local',
                defaultModel: () => 'h3',
                isAvailable: () => true,
                supportsReferenceImages: () => true,
                validate: () => undefined,
                generate: async (req) => {
                    requests.push({ model: req.model });
                    return { bytes: new Uint8Array(png), extension: 'png', provider: 'h3-local', model: req.model };
                },
            };
            const created: string[] = [];
            const opts = {
                providerResolver: () => h3,
                createProvider: (name: string): ImageProvider => {
                    created.push(name);
                    throw new Error(`fallback candidate consulted: ${name}`);
                },
            };

            // Request names another model and a fallback list: image-gen pins the model and drops it.
            const inPath = join(tmp, 'in.json');
            const outPath = join(tmp, 'out.json');
            writeFileSync(
                inPath,
                JSON.stringify([
                    {
                        id: 'd',
                        title: 't',
                        body: 'a red bicycle',
                        format: 'markdown',
                        references: [],
                        metadata: {
                            imageGen: {
                                job: 'cover',
                                provider: 'h3-local',
                                model: 'minimax-model',
                                fallback: ['minimax'],
                                format: 'daily-news-podcast-cover',
                            },
                        },
                    },
                ]),
            );
            await processGeneratorIO(inPath, outPath, opts);
            expect(requests.map((r) => r.model)).toEqual(['h3']);
            expect(created).toEqual([]);
            const content = JSON.parse(readFileSync(outPath, 'utf-8')) as {
                metadata?: { images?: Array<{ provider?: string; model?: string }> };
            };
            expect(content.metadata?.images?.[0]?.provider).toBe('h3-local');
            expect(content.metadata?.images?.[0]?.model).toBe('h3');

            // h3-local chosen through IMAGE_GEN_PROVIDER: the pin keys on the resolved primary.
            process.env.IMAGE_GEN_PROVIDER = 'h3-local';
            requests.length = 0;
            try {
                writeFileSync(
                    inPath,
                    JSON.stringify([
                        {
                            id: 'd',
                            title: 't',
                            body: 'a red bicycle',
                            format: 'markdown',
                            references: [],
                            metadata: {
                                imageGen: {
                                    job: 'cover',
                                    model: 'minimax-model',
                                    fallback: ['google'],
                                    format: 'daily-news-podcast-cover',
                                },
                            },
                        },
                    ]),
                );
                await processGeneratorIO(inPath, outPath, opts);
                expect(requests.map((r) => r.model)).toEqual(['h3']);
                expect(created).toEqual([]);
            } finally {
                delete process.env.IMAGE_GEN_PROVIDER;
            }
        } finally {
            for (const [key, value] of Object.entries(saved)) {
                if (value === undefined) delete (process.env as Record<string, string | undefined>)[key];
                else process.env[key] = value;
            }
        }
    });

    it('R5 — the H3 budget counts the resolved figure provider and refuses only because of the route', () => {
        const fixture = makeFixture();
        writeFileSync(
            fixture.config,
            [
                `works_dir: ${fixture.works}`,
                'workflows:',
                '  kk-news-generate:',
                `    plugins_path: ${fixture.plugins}`,
                'image_routes:',
                '  figure:',
                '    provider: h3-local',
                '',
            ].join('\n'),
        );
        const routed = runCli(fixture, [
            'news',
            'generate',
            '--run-date',
            DATE,
            '--inline-illustrations',
            '--timeout-ms',
            '1',
        ]);
        expect(routed.status).toBe(5);
        expect(routed.stderr).toContain('H3 budget: 1276s');
        expect(routed.stderr).toContain('Reduce images or extend --timeout-ms');

        // Without the figure route today's defaults apply: no h3 figure budget at all.
        writeFileSync(
            fixture.config,
            [
                `works_dir: ${fixture.works}`,
                'workflows:',
                '  kk-news-generate:',
                `    plugins_path: ${fixture.plugins}`,
                '',
            ].join('\n'),
        );
        const baseline = runCli(fixture, [
            'news',
            'generate',
            '--run-date',
            DATE,
            '--inline-illustrations',
            '--timeout-ms',
            '1',
        ]);
        expect(baseline.stderr).not.toContain('H3 budget');
    });
});

describe('B9/0586 — one video provider list for every surface', () => {
    it('R2 — kk-core, schema, CLI desk schema, video-gen and the Board read the same five names', async () => {
        const subpath = await import('@gobing-ai/kk-core/video-providers');
        const core = await import('@gobing-ai/kk-core');
        expect(VIDEO_RENDER_PROVIDERS).toEqual([
            'local-ken-burns',
            'wan21-i2v',
            'comfyui-minimax-h3',
            'musetalk',
            'echomimic-v2',
        ]);
        expect(subpath.VIDEO_RENDER_PROVIDERS).toEqual(VIDEO_RENDER_PROVIDERS);
        expect(core.VIDEO_RENDER_PROVIDERS).toEqual(VIDEO_RENDER_PROVIDERS);
        expect(core.VideoRenderProviderSchema.options).toEqual([...VIDEO_RENDER_PROVIDERS]);

        // CLI Media Desk schema accepts every shared name and refuses an unshipped one.
        for (const name of VIDEO_RENDER_PROVIDERS) {
            expect(
                DeskPromoteVideoSchema.safeParse({ id: 'item-1', audioPath: '/w/take.wav', provider: name }).success,
            ).toBe(true);
        }
        expect(
            DeskPromoteVideoSchema.safeParse({ id: 'item-1', audioPath: '/w/take.wav', provider: 'unknown-provider' })
                .success,
        ).toBe(false);

        // video-gen's request/brief lists and behavior table derive from the shared names.
        const videoRequest = await import('../../../plugins/generations/video-gen/src/request');
        const brief = await import('../../../plugins/generations/video-gen/src/brief');
        const table = await import('../../../plugins/generations/video-gen/src/provider-table');
        expect(videoRequest.SHIPPED_PROVIDERS).toEqual(VIDEO_RENDER_PROVIDERS);
        expect(videoRequest.EDITORIAL_PROVIDERS).toEqual(['local-ken-burns', 'wan21-i2v', 'comfyui-minimax-h3']);
        expect(videoRequest.AVATAR_PROVIDERS).toEqual(['musetalk', 'echomimic-v2']);
        expect(Object.keys(table.VIDEO_PROVIDERS)).toEqual([...VIDEO_RENDER_PROVIDERS]);
        for (const name of VIDEO_RENDER_PROVIDERS) {
            expect(brief.VideoRuntimeSchema.safeParse({ provider: name }).success).toBe(true);
        }
        expect(brief.VideoRuntimeSchema.safeParse({ provider: 'unknown-provider' }).success).toBe(false);

        // The Board storyboard uses the shared subpath list, never a local copy.
        const boardSource = readFileSync(join(REPO, 'apps/board/src/desk/studio-storyboard.tsx'), 'utf-8');
        expect(boardSource).toContain("from '@gobing-ai/kk-core/video-providers'");
        expect(boardSource).not.toContain("['local-ken-burns', 'wan21-i2v'");
        expect(readFileSync(join(REPO, 'apps/board/package.json'), 'utf-8')).toContain('"@gobing-ai/kk-core"');
    });
});
