/**
 * linkedin-pub real-DOM fixture tests (task 0437 R3 / AC3; task 0572 AC1/AC2).
 *
 * `tests/fixtures/linkedin-pub-dom-runner.ts` drives the PRODUCTION `LinkedinBrowserTransport` in a
 * subprocess against headless Chromium serving the feed shape measured live on 2026-11-25, on the
 * real https://www.linkedin.com origin with every other request aborted. The fake-page suite cannot
 * observe this: it answers every selector in the list with 1.
 *
 * Failures enumerated before the fix (fail-first, run against HEAD 29a2fc21):
 *  1. a hidden duplicate `<button>Start a post</button>` resolves first (attached, not visible) and
 *     the trigger click hangs 30 s, then fails with no stage — `hidden-duplicate` failed, now posts;
 *  2. a trigger that opens nothing must refuse at `composer`, retryable, with the probe counts;
 *  3. the composer outside any `[role=dialog]` must still resolve, type, read back and post.
 *
 * Probe and measurement failure modes enumerated before the 0572 fix:
 *  1. preview never lands — the refusal must carry a bounded `metadata.mediaProbe` listing visible
 *     dialogs, file inputs, media-node counts and allow-listed control labels, holding no post text,
 *     account name, image URL or unknown control label;
 *  2. the probe itself throws — the same refusal returns with only the `unavailable` error code;
 *  3. the probe exceeds its 2 s budget — the same refusal returns with only `timeout`;
 *  4. a measured step is confirmed — samples for `before`/`during`/`end`, refused at
 *     `measurement-stop` with effect none, Post never clicked, browser closed;
 *  5. a measured step is refused — refused at `image-upload` with effect none, samples for all three
 *     phases, Post never clicked, browser closed.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { LinkedinDomFacts } from './fixtures/linkedin-pub-dom-runner';
import { POST_URL, PRIVATE_MARKERS } from './fixtures/linkedin-pub-dom-runner';

const RUNNER_PATH = join(import.meta.dir, 'fixtures', 'linkedin-pub-dom-runner.ts');

function run(scenario: string, env: NodeJS.ProcessEnv = process.env) {
    return Bun.spawnSync([process.execPath, RUNNER_PATH, scenario], { env, stdout: 'pipe', stderr: 'pipe' });
}

function facts(scenario: string): LinkedinDomFacts {
    const proc = run(scenario);
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    const lines = proc.stdout.toString().trim().split('\n');
    return JSON.parse(lines[lines.length - 1] ?? '') as LinkedinDomFacts;
}

describe('linkedin-pub real-DOM fixture (offline, 0437 R3)', () => {
    test('a missing Chromium fails loud with the recovery hint, never a silent skip', () => {
        const proc = run('recorded', { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/kk-no-browsers' });
        expect(proc.exitCode).toBe(1);
        expect(proc.stderr.toString()).toContain('bunx playwright install chromium');
    }, 60_000);

    test('AC3 — the recorded feed opens the composer, reads back the text and confirms the fresh post', () => {
        const result = facts('recorded');
        expect(result).toMatchObject({ ok: true, url: POST_URL, id: '7400000000000000001', launches: 2 });
    }, 120_000);

    test('AC3 — a hidden duplicate trigger never swallows the click (H1)', () => {
        expect(facts('hidden-duplicate')).toMatchObject({ ok: true, url: POST_URL });
    }, 120_000);

    test('AC3 — the pre-recon trigger shape fails at stage composer, retryable, with the probe counts', () => {
        const result = facts('pre-recon');
        expect(result).toMatchObject({ ok: false, stage: 'composer', effect: 'none' });
        expect(result.probe?.trigger).toBe('button:has-text("Start a post")');
        expect(result.probe?.triggerMatches).toBe(1);
        expect(Object.values(result.probe?.candidates ?? {}).every((n) => n === 0)).toBe(true);
        expect(result.error).toStartWith('linkedin composer did not open after the share box');
    }, 120_000);
});

type ProbeFrame = {
    host: string;
    main: boolean;
    composerFound: boolean;
    layers: Array<{
        role: string;
        containsComposer: boolean;
        media: { img: number; video: number; canvas: number; background: number; blob: number };
    }>;
    fileInputs: Array<{ accept: string; files: number; inComposer: boolean; inDialog: boolean }>;
    media: { img: number; video: number; canvas: number; background: number; blob: number };
    shadowHosts: number;
    controls: Record<string, number>;
    unknownControls: number;
};

type ProbeResult = { schemaVersion: number; frames?: ProbeFrame[]; framesOmitted?: number; error?: string };

function markerLeak(probe: unknown): string[] {
    const json = JSON.stringify(probe);
    return Object.values(PRIVATE_MARKERS).filter((marker) => json.includes(marker));
}

describe('linkedin-pub media probe and measurement (task 0572 AC1/AC2)', () => {
    test('AC1 — a refused image step records a bounded page probe without private content', () => {
        const result = facts('preview-never-lands');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none' });
        expect(result.error).toStartWith('linkedin composer preview never reached 1 media nodes');
        const probe = result.mediaProbe as ProbeResult;
        expect(probe.schemaVersion).toBe(1);
        expect(JSON.stringify(probe).length).toBeLessThanOrEqual(8_192);
        expect(markerLeak(probe)).toEqual([]);
        const frame = probe.frames?.[0];
        expect(frame).toBeDefined();
        expect(frame).toMatchObject({ host: 'www.linkedin.com', main: true, composerFound: true });
        const layer = frame?.layers.find((entry) => entry.role === 'dialog');
        expect(layer).toBeDefined();
        expect(layer?.containsComposer).toBe(true);
        expect(layer?.media.canvas).toBe(1);
        expect(frame?.media.background).toBeGreaterThanOrEqual(1);
        const input = frame?.fileInputs[0];
        expect(input).toBeDefined();
        expect(input?.accept.length).toBeLessThanOrEqual(80);
        expect(input?.accept).toStartWith('image/png');
        expect(input?.files).toBe(1);
        expect(input?.inDialog).toBe(true);
        expect(frame?.shadowHosts).toBe(1);
        expect(frame?.controls['Add media']).toBe(1);
        expect(frame?.controls['Upload from computer']).toBe(1);
        expect(frame?.controls.Next).toBe(1);
        expect(frame?.controls.Done).toBe(1);
        expect(frame?.controls.Post).toBe(1);
        expect(frame?.unknownControls).toBeGreaterThanOrEqual(1);
    }, 120_000);

    test('AC1 — a probe that throws returns the same refusal with only the unavailable code', () => {
        const result = facts('probe-throws');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none' });
        expect(result.error).toStartWith('linkedin composer preview never reached 1 media nodes');
        expect(result.mediaProbe).toEqual({ schemaVersion: 1, error: 'unavailable' });
        expect(markerLeak(result.mediaProbe)).toEqual([]);
    }, 120_000);

    test('AC1 — a probe that exceeds its time budget returns the same refusal with only timeout', () => {
        const result = facts('probe-timeout');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none' });
        expect(result.error).toStartWith('linkedin composer preview never reached 1 media nodes');
        expect(result.mediaProbe).toEqual({ schemaVersion: 1, error: 'timeout' });
    }, 120_000);

    test('AC2 — a measured, confirmed image step stops before Post with before/during/end samples', () => {
        const result = facts('measure-confirmed');
        expect(result).toMatchObject({
            ok: false,
            stage: 'measurement-stop',
            effect: 'none',
            postClicks: 0,
            openContexts: 0,
        });
        const phases = (result.samples ?? []).map((sample) => sample.phase);
        expect(phases).toContain('before');
        expect(phases).toContain('during');
        expect(phases).toContain('end');
        expect((result.samples ?? []).every((sample) => sample.probe !== null)).toBe(true);
        expect(result.error).toContain('measurement stopped');
    }, 120_000);

    test('AC2 — a measured, refused image step refuses at image-upload with samples and zero Post clicks', () => {
        const result = facts('measure-refused');
        expect(result).toMatchObject({
            ok: false,
            stage: 'image-upload',
            effect: 'none',
            postClicks: 0,
            openContexts: 0,
        });
        const phases = (result.samples ?? []).map((sample) => sample.phase);
        expect(phases).toContain('before');
        expect(phases).toContain('during');
        expect(phases).toContain('end');
        expect(result.mediaProbe).toBeDefined();
    }, 120_000);
});

describe('linkedin-pub measured image repair (task 0573 AC1–AC3)', () => {
    test('AC1 — the measured composer completes the media editor and publishes with the image', () => {
        const result = facts('measured-image');
        expect(result).toMatchObject({
            ok: true,
            url: POST_URL,
            id: '7400000000000000001',
            postClicks: 1,
            postWithImage: true,
            openContexts: 0,
        });
    }, 120_000);

    test('AC1 — a media editor that renders after the file is set is still completed', () => {
        const result = facts('late-media-editor');
        expect(result).toMatchObject({ ok: true, url: POST_URL, postClicks: 1, postWithImage: true });
    }, 120_000);

    test('AC2 — an image that never appears refuses at image-upload with effect none and zero Post clicks', () => {
        const result = facts('image-preview-never-appears');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none', postClicks: 0 });
        expect(result.error).toContain('media editor confirm control never enabled');
        expect(result.mediaProbe).toBeDefined();
    }, 120_000);

    test('AC2 — a media editor that never closes refuses at image-upload with effect none and zero Post clicks', () => {
        const result = facts('media-editor-never-closes');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none', postClicks: 0 });
        expect(result.error).toContain('media editor did not close');
        expect(result.mediaProbe).toBeDefined();
    }, 120_000);

    test('AC3 — feed images loading inside another visible dialog never confirm the upload', () => {
        const result = facts('feed-images-dialog');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none', postClicks: 0 });
        expect(result.error).toStartWith('linkedin composer preview never reached');
    }, 120_000);

    test('AC3 — feed images loading with no visible dialog never confirm the upload', () => {
        const result = facts('feed-images-no-dialog');
        expect(result).toMatchObject({ ok: false, stage: 'image-upload', effect: 'none', postClicks: 0 });
        expect(result.error).toStartWith('linkedin composer preview never reached');
    }, 120_000);
});
