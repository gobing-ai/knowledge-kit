/**
 * Failure-first contract for the video-gen test environment resolver (`videoGenTestEnv`).
 *
 * Failure matrix:
 * 1. a valid local venv must be selected as an absolute UV_PROJECT_ENVIRONMENT;
 * 2. a linked worktree with no local venv must reuse a compatible provisioned primary venv;
 * 3. a caller-set UV_PROJECT_ENVIRONMENT (including an empty string) must win unchanged;
 * 4. an incomplete local venv, a broken python symlink, a mismatched lock/manifest,
 *    missing/unreadable files, missing git metadata or an unusual common-dir layout must
 *    yield no candidate — the variable stays absent rather than pointing at a broken root;
 * 5. the input env object and the parent process environment must stay unchanged.
 */
import { afterEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { videoGenTestEnv } from './video-gen-env';

const VIDEO_REL = join('plugins', 'generations', 'video-gen');
const tempRoots: string[] = [];

afterEach(() => {
    while (tempRoots.length > 0) {
        const dir = tempRoots.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempRoots.push(dir);
    // macOS tmpdir is a symlink (/var -> /private/var); git reports the real path.
    return realpathSync(dir);
}

function writeManifests(repoRoot: string, lock = 'lock-v1', toml = 'toml-v1'): void {
    const dir = join(repoRoot, VIDEO_REL);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'pyproject.toml'), toml);
    writeFileSync(join(dir, 'uv.lock'), lock);
}

function provisionVenv(repoRoot: string): string {
    const venv = join(repoRoot, VIDEO_REL, '.venv');
    mkdirSync(join(venv, 'bin'), { recursive: true });
    writeFileSync(join(venv, 'pyvenv.cfg'), 'home = /usr/bin\n');
    writeFileSync(join(venv, 'bin', 'python'), '#!/bin/sh\nexit 0\n');
    return venv;
}

function git(cwd: string, args: string[]): void {
    const result = spawnSync('git', args, { cwd, encoding: 'utf-8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
}

/** Real git metadata: a primary checkout plus a linked worktree sharing its `.git`. */
function primaryAndLinked(): { primary: string; linked: string } {
    const parent = tempDir('kk-video-env-');
    const primary = join(parent, 'primary');
    mkdirSync(primary, { recursive: true });
    writeManifests(primary);
    writeFileSync(join(primary, 'README.md'), 'fixture\n');
    git(primary, ['init', '-q']);
    git(primary, ['add', '.']);
    git(primary, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', 'commit', '-q', '-m', 'init']);
    const linked = join(parent, 'linked');
    git(primary, ['worktree', 'add', '-q', linked, '-b', 'sp/fixture']);
    return { primary, linked };
}

describe('videoGenTestEnv', () => {
    it('selects a provisioned venv at the given root as an absolute path', () => {
        const root = tempDir('kk-video-env-local-');
        writeManifests(root);
        const venv = provisionVenv(root);
        const input: Record<string, string | undefined> = { PATH: 'x' };
        const env = videoGenTestEnv(root, input);
        expect(env.UV_PROJECT_ENVIRONMENT).toBe(venv);
        expect(env.PATH).toBe('x');
        expect('UV_PROJECT_ENVIRONMENT' in input).toBe(false);
    });

    it('falls back to a compatible primary checkout venv from a linked worktree', () => {
        const { primary, linked } = primaryAndLinked();
        const primaryVenv = provisionVenv(primary);
        expect(videoGenTestEnv(linked, {}).UV_PROJECT_ENVIRONMENT).toBe(primaryVenv);
    });

    it('keeps a caller-set value unchanged, including an empty string', () => {
        const { primary, linked } = primaryAndLinked();
        provisionVenv(primary);
        const custom = videoGenTestEnv(linked, { UV_PROJECT_ENVIRONMENT: '/custom/venv', KK: '1' });
        expect(custom.UV_PROJECT_ENVIRONMENT).toBe('/custom/venv');
        expect(custom.KK).toBe('1');
        expect(videoGenTestEnv(linked, { UV_PROJECT_ENVIRONMENT: '' }).UV_PROJECT_ENVIRONMENT).toBe('');
    });

    it('leaves the variable absent when no candidate exists anywhere', () => {
        const { linked } = primaryAndLinked();
        const env = videoGenTestEnv(linked, { PATH: 'x', UV_PROJECT_ENVIRONMENT: undefined });
        expect('UV_PROJECT_ENVIRONMENT' in env).toBe(false);
        expect(env.PATH).toBe('x');
    });

    it('ignores an incomplete local venv and uses a compatible primary instead', () => {
        const { primary, linked } = primaryAndLinked();
        const primaryVenv = provisionVenv(primary);
        const localVenv = join(linked, VIDEO_REL, '.venv');
        mkdirSync(localVenv, { recursive: true });
        writeFileSync(join(localVenv, 'pyvenv.cfg'), 'home = /usr/bin\n');
        expect(videoGenTestEnv(linked, {}).UV_PROJECT_ENVIRONMENT).toBe(primaryVenv);
    });

    it('ignores a local venv whose bin/python is a broken symlink', () => {
        const root = tempDir('kk-video-env-broken-');
        writeManifests(root);
        const venv = provisionVenv(root);
        rmSync(join(venv, 'bin', 'python'));
        symlinkSync(join(root, 'missing-python'), join(venv, 'bin', 'python'));
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(root, {})).toBe(false);
    });

    it('ignores a local venv whose python or config is a directory', () => {
        const root = tempDir('kk-video-env-directory-');
        const venv = provisionVenv(root);
        rmSync(join(venv, 'bin', 'python'));
        mkdirSync(join(venv, 'bin', 'python'));
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(root, {})).toBe(false);
        rmSync(join(venv, 'bin', 'python'), { recursive: true });
        writeFileSync(join(venv, 'bin', 'python'), '#!/bin/sh\nexit 0\n');
        rmSync(join(venv, 'pyvenv.cfg'));
        mkdirSync(join(venv, 'pyvenv.cfg'));
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(root, {})).toBe(false);
    });

    it('rejects a primary venv when uv.lock or pyproject.toml differs or is unreadable', () => {
        const { primary, linked } = primaryAndLinked();
        provisionVenv(primary);
        writeManifests(linked, 'lock-v2', 'toml-v1');
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(linked, {})).toBe(false);
        writeManifests(linked, 'lock-v1', 'toml-v2');
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(linked, {})).toBe(false);
        rmSync(join(primary, VIDEO_REL, 'uv.lock'));
        writeManifests(linked, 'lock-v1', 'toml-v1');
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(linked, {})).toBe(false);
    });

    it('treats missing git metadata as no candidate', () => {
        const root = tempDir('kk-video-env-nogit-');
        writeManifests(root);
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(root, {})).toBe(false);
    });

    it('rejects an unusual common-dir layout even when its parent holds a matching venv', () => {
        const parent = tempDir('kk-video-env-unusual-');
        const root = join(parent, 'checkout');
        mkdirSync(root, { recursive: true });
        writeManifests(root);
        writeManifests(parent);
        const parentVenv = provisionVenv(parent);
        git(root, ['init', '-q', `--separate-git-dir=${join(parent, 'git-data')}`]);
        const env = videoGenTestEnv(root, {});
        expect(env.UV_PROJECT_ENVIRONMENT).not.toBe(parentVenv);
        expect('UV_PROJECT_ENVIRONMENT' in env).toBe(false);
    });

    it('rejects a bare common directory named .git even with a matching parent venv', () => {
        const { primary, linked } = primaryAndLinked();
        provisionVenv(primary);
        git(primary, ['config', 'core.bare', 'true']);
        expect('UV_PROJECT_ENVIRONMENT' in videoGenTestEnv(linked, {})).toBe(false);
    });

    it('does not mutate the parent environment or leak into an unrelated child', () => {
        const root = tempDir('kk-video-env-parent-');
        writeManifests(root);
        const venv = provisionVenv(root);
        const prev = process.env.UV_PROJECT_ENVIRONMENT;
        const baseEnv: Record<string, string | undefined> = { ...process.env };
        delete baseEnv.UV_PROJECT_ENVIRONMENT;
        const env = videoGenTestEnv(root, baseEnv);
        expect(env.UV_PROJECT_ENVIRONMENT).toBe(venv);
        expect('UV_PROJECT_ENVIRONMENT' in baseEnv).toBe(false);
        expect(process.env.UV_PROJECT_ENVIRONMENT).toBe(prev);
        const child = spawnSync(
            process.execPath,
            ['-e', 'process.stdout.write(String(process.env.UV_PROJECT_ENVIRONMENT ?? "unset"))'],
            { env: { ...baseEnv }, encoding: 'utf-8' },
        );
        expect(child.stdout).toBe('unset');
    });
});
