import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { discoverAllPlugins } from '@gobing-ai/kk-core';
import { loadPublishPreset } from '../src/publish-core';
import { BundleSchema } from '../src/publish-matrix';

const REPO = resolve(import.meta.dir, '../../..');
const STAGE = join(REPO, 'plugins/kk/scripts/kk-workflow-stages.ts');
const DESK_PRESETS = ['desk-podcast', 'desk-video', 'desk-music'] as const;

function tempWorkDir(): string {
    return realpathSync(mkdtempSync(join(tmpdir(), 'kk-freeze-')));
}

function sha256(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

/** Write one Content JSON variant and return its repo-relative-ish path inside the work dir. */
function writeContent(workDir: string, relative: string, content: Record<string, unknown>): string {
    const path = join(workDir, relative);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`);
    return relative;
}

function runFreeze(args: readonly string[]) {
    const result = Bun.spawnSync({
        cmd: ['bun', STAGE, 'freeze-bundle', ...args],
        cwd: REPO,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        status: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
    };
}

describe('desk publish presets (G866 R2)', () => {
    it('ships desk-podcast, desk-video and desk-music referencing declared plugin profiles', async () => {
        const { plugins } = discoverAllPlugins();
        const byName = new Map(plugins.map((plugin) => [plugin.name, plugin]));
        for (const name of DESK_PRESETS) {
            const { preset, digest } = await loadPublishPreset(name, {
                projectRoot: '/tmp/no-kk-project',
                packageRoot: REPO,
            });
            expect(preset.name, name).toBe(name);
            expect(digest, name).toMatch(/^[0-9a-f]{64}$/);
            for (const target of preset.targets) {
                const plugin = byName.get(target.plugin);
                const publishing = plugin?.publishing;
                expect(publishing, `${name}:${target.plugin}`).toBeDefined();
                if (publishing === undefined) continue;
                const profile = target.profile ?? publishing.defaultProfile;
                expect(publishing.profiles[profile], `${name}:${target.plugin}/${profile}`).toBeDefined();
            }
        }
    });

    it('names the design-doc targets for each format', async () => {
        const load = (name: string) =>
            loadPublishPreset(name, { projectRoot: '/tmp/no-kk-project', packageRoot: REPO });
        const podcast = await load('desk-podcast');
        expect(podcast.preset.targets.map((target) => target.plugin)).toEqual([
            'podcast-pub',
            'surfdash-pub',
            'xiaoyuzhou-pub',
        ]);
        const video = await load('desk-video');
        expect(video.preset.targets.map((target) => target.plugin)).toEqual([
            'youtube-pub',
            'bilibili-pub',
            'shipinhao-pub',
        ]);
        const music = await load('desk-music');
        expect(music.preset.targets.map((target) => target.plugin)).toEqual(['surfdash-pub', 'bilibili-pub']);
    });
});

describe('workflow freeze stages (G866 R2)', () => {
    const cases = [
        {
            file: 'plugins/kk/workflows/kk-solo-podcast.yaml',
            call: `kk stage run freeze-bundle "\${vars.work_dir}" podcast -`,
            from: 'duration-check',
        },
        {
            file: 'plugins/kk/workflows/kk-video-generate.yaml',
            call: `kk stage run freeze-bundle "\${vars.run_dir}" video "\${vars.__runId}"`,
            from: 'verify',
        },
        {
            file: 'plugins/kk/workflows/kk-music.yaml',
            call: `kk stage run freeze-bundle "\${vars.run_dir}" song "\${vars.__runId}"`,
            from: 'finalize',
        },
    ] as const;

    for (const entry of cases) {
        it(`declares a freeze hop between ${entry.from} and done in ${entry.file.split('/').pop()}`, () => {
            const yaml = readFileSync(join(REPO, entry.file), 'utf8');
            expect(yaml).toContain('  - id: freeze\n');
            expect(yaml).toContain(entry.call);
            expect(yaml).toContain(`  - from: ${entry.from}\n    to: freeze`);
            expect(yaml).toContain('  - from: freeze\n    to: done');
        });
    }
});

describe('freeze-bundle stage (G866 R2)', () => {
    it('writes a BundleSchema-valid bundle whose digests match the variant bytes', () => {
        const workDir = tempWorkDir();
        writeContent(workDir, '4-audio/content.json', {
            title: 'Episode 1',
            body: 'shownotes',
            format: 'markdown',
            metadata: { audioPath: '4-audio/episode.mp3' },
        });
        const result = runFreeze([workDir, 'podcast', 'run-1', 'podcast=4-audio/content.json']);
        expect(result.stderr, result.stderr).not.toContain('freeze-bundle:');
        expect(result.status).toBe(0);

        const bundlePath = join(workDir, '4-publish/bundle.json');
        const raw = readFileSync(bundlePath, 'utf8');
        const bundle = BundleSchema.parse(JSON.parse(raw));
        expect(bundle.contentType).toBe('podcast');
        expect(bundle.runId).toBe('run-1');
        expect(bundle.variants.podcast?.path).toBe('../4-audio/content.json');
        expect(bundle.variants.podcast?.sha256).toBe(
            sha256(readFileSync(join(workDir, '4-audio/content.json'), 'utf8')),
        );
    });

    it('refreezes to a different digest when a variant is edited (immutability)', () => {
        const workDir = tempWorkDir();
        const relative = 'content.json';
        writeContent(workDir, relative, { title: 'Take', body: 'original', format: 'audio', metadata: {} });
        expect(runFreeze([workDir, 'song', 'run-2', `song=${relative}`]).status).toBe(0);
        const first = BundleSchema.parse(JSON.parse(readFileSync(join(workDir, '4-publish/bundle.json'), 'utf8')));
        writeContent(workDir, relative, { title: 'Take', body: 'edited', format: 'audio', metadata: {} });
        expect(runFreeze([workDir, 'song', 'run-2', `song=${relative}`]).status).toBe(0);
        const second = BundleSchema.parse(JSON.parse(readFileSync(join(workDir, '4-publish/bundle.json'), 'utf8')));
        expect(second.variants.song?.sha256).not.toBe(first.variants.song?.sha256);
        expect(second.variants.song?.sha256).toBe(sha256(readFileSync(join(workDir, relative), 'utf8')));
    });

    it('refuses a variant that is not a Content payload or is missing', () => {
        const workDir = tempWorkDir();
        writeFileSync(join(workDir, 'not-content.json'), '{"nobody":true}\n');
        const refused = runFreeze([workDir, 'video', 'run-3', 'video=not-content.json']);
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('freeze-bundle:');
        const missing = runFreeze([workDir, 'video', 'run-3', 'video=absent.json']);
        expect(missing.status).toBe(1);
        expect(missing.stderr).toContain('freeze-bundle:');
    });

    it('freezes several variants of one bundle', () => {
        const workDir = tempWorkDir();
        writeContent(workDir, 'content.json', { title: 'T', body: 'b', format: 'video', metadata: {} });
        writeContent(workDir, 'content.zh.json', { title: 'T', body: '中', format: 'video', metadata: {} });
        expect(runFreeze([workDir, 'video', 'run-4', 'video=content.json', 'zh-video=content.zh.json']).status).toBe(0);
        const bundle = BundleSchema.parse(JSON.parse(readFileSync(join(workDir, '4-publish/bundle.json'), 'utf8')));
        expect(Object.keys(bundle.variants).sort()).toEqual(['video', 'zh-video']);
    });
});
