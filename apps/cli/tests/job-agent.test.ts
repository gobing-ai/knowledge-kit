/**
 * B81 / 0590 — agent-mode building blocks:
 * 1. the output path depends only on the caller key (`agent-<first 16 hex>`);
 * 2. a stock `instruct`/`prompt` entry with no reference audio needs no permission; every Gemini
 *    entry, reference-audio clone, operator-added name or unknown name needs `jobs.cloned_voices`,
 *    and the refusal names that setting;
 * 3. the permission check reads the effective profile file the engine will load (env or config).
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { agentCancel, agentOutputPath, agentStatus, agentSubmit, assertVoicePermitted } from '../src/job-agent';

const dirs: string[] = [];
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('job-agent (0590)', () => {
    it('derives one deterministic output path per key under external-jobs', () => {
        const first = agentOutputPath('/works', 'my-key');
        expect(first).toBe(agentOutputPath('/works', 'my-key'));
        expect(first).toMatch(/\/works\/external-jobs\/agent-[0-9a-f]{16}\/content\.json$/);
        expect(agentOutputPath('/works', 'other-key')).not.toBe(first);
    });

    it('permits a stock instruct/prompt entry without reference audio and refuses everything else', async () => {
        // omni-voice-gen ships sample-narrator (instruct, no reference audio): stock allowed.
        await expect(
            assertVoicePermitted({
                engine: 'omnivoice',
                plugin: 'omni-voice-gen',
                voice: 'sample-narrator',
                config: {},
                env: {},
            }),
        ).resolves.toBeUndefined();
        // sample-clone carries reference audio: needs jobs.cloned_voices, and the message names it.
        await expect(
            assertVoicePermitted({
                engine: 'omnivoice',
                plugin: 'omni-voice-gen',
                voice: 'sample-clone',
                config: {},
                env: {},
            }),
        ).rejects.toThrow(/jobs\.cloned_voices/);
        await expect(
            assertVoicePermitted({
                engine: 'omnivoice',
                plugin: 'omni-voice-gen',
                voice: 'sample-clone',
                config: { jobs: { cloned_voices: ['sample-clone'] } },
                env: {},
            }),
        ).resolves.toBeUndefined();
        // Every Gemini profile needs permission (robin-news is a replicated-voice slot, not stock).
        await expect(
            assertVoicePermitted({ engine: 'gemini', plugin: 'gemini-tts', voice: 'robin-news', config: {}, env: {} }),
        ).rejects.toThrow(/jobs\.cloned_voices/);
        await expect(
            assertVoicePermitted({
                engine: 'gemini',
                plugin: 'gemini-tts',
                voice: 'robin-news',
                config: { jobs: { cloned_voices: ['robin-news'] } },
                env: {},
            }),
        ).resolves.toBeUndefined();

        // Operator-added profile in the effective file (env override) needs permission too.
        const dir = mkdtempSync(join(tmpdir(), 'kk-agent-voice-'));
        dirs.push(dir);
        mkdirSync(dir, { recursive: true });
        const file = join(dir, 'profiles.json');
        writeFileSync(file, JSON.stringify({ mine: { instruct: 'custom voice', ref_audio: '' } }));
        await expect(
            assertVoicePermitted({
                engine: 'omnivoice',
                plugin: 'omni-voice-gen',
                voice: 'mine',
                config: {},
                env: { OMNIVOICE_PROFILE_REGISTRY: file },
            }),
        ).rejects.toThrow(/jobs\.cloned_voices/);
        // Unknown name is refused and still names the setting.
        await expect(
            assertVoicePermitted({
                engine: 'omnivoice',
                plugin: 'omni-voice-gen',
                voice: 'does-not-exist',
                config: {},
                env: {},
            }),
        ).rejects.toThrow(/jobs\.cloned_voices/);
        // Config-supplied profile path is read too, and a listed operator-added voice is permitted.
        const config = {
            plugins: { generations: { 'omni-voice-gen': { env: { OMNIVOICE_PROFILE_REGISTRY: file } } } },
            jobs: { cloned_voices: ['mine'] },
        };
        await expect(
            assertVoicePermitted({ engine: 'omnivoice', plugin: 'omni-voice-gen', voice: 'mine', config, env: {} }),
        ).resolves.toBeUndefined();
        // Voicebox profiles have no shipped file; they always need permission.
        await expect(
            assertVoicePermitted({ engine: 'voicebox', plugin: 'voice-gen', voice: 'robin', config, env: {} }),
        ).rejects.toThrow(/jobs\.cloned_voices/);
    });
});

describe('job-agent in-process submission/status/cancel (0590)', () => {
    it('builds requests under external-jobs, covers refusals, and scopes status/cancel to agent jobs', async () => {
        const works = realpathSync(mkdtempSync(join(tmpdir(), 'kk-agent-inproc-')));
        dirs.push(works);
        const configFile = join(works, 'config.yaml');
        writeFileSync(
            configFile,
            [
                `works_dir: ${works}`,
                'image_routes:',
                '  cover:',
                '    provider: minimax',
                '    model: image-01',
                '    fallback: [google]',
                'jobs:',
                '  cloned_voices: [robin-news]',
                '  spend:',
                '    cap_usd_30d: 5',
                '    voice_usd_per_1k_chars: { gemini: 0.05 }',
                '    image_usd: { minimax: 0.02, google: 0.05 }',
                '',
            ].join('\n'),
        );
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        const deps = { spawnSupervisor: () => process.pid };
        const refuses = async (options: Parameters<typeof agentSubmit>[0], pattern: RegExp) => {
            await expect(agentSubmit(options, deps)).rejects.toThrow(pattern);
        };
        try {
            // --agent refusal branches.
            await refuses({ kind: 'nope', key: 'k', text: 't' }, /unknown job kind/);
            await refuses({ kind: 'voice', key: '', text: 't' }, /job_submit needs a key/);
            await refuses({ kind: 'voice', key: 'k', text: '' }, /1 to 1024/);
            await refuses({ kind: 'voice', key: 'k', text: 'x'.repeat(1025) }, /1 to 1024/);
            await refuses(
                { kind: 'voice', key: 'k', text: 't', voice: 'sample-narrator', route: 'cover' },
                /does not apply/,
            );
            await refuses(
                { kind: 'voice', key: 'k', text: 't', engine: 'nope', voice: 'sample-narrator' },
                /unknown voice engine|unknown/,
            );
            await refuses({ kind: 'voice', key: 'k', text: 't', engine: 'omnivoice' }, /needs voice/);
            await refuses(
                { kind: 'voice', key: 'k', text: 't', engine: 'omnivoice', voice: 'nope' },
                /jobs\.cloned_voices/,
            );
            await refuses({ kind: 'image', key: 'k', text: 't' }, /needs route/);
            await refuses({ kind: 'image', key: 'k', text: 't', route: 'card', format: 'bad' }, /image format/);
            await refuses({ kind: 'video-gen', key: 'k', text: 't', format: 'free' }, /editorial/);
            await refuses(
                { kind: 'video-gen', key: 'k', text: 't', audioJob: 'missing', imageJob: 'b' },
                /known voice job/,
            );
            await refuses({ kind: 'image', key: 'k', text: 't', route: 'card', engine: 'x' }, /does not apply/);

            // Voice (stock) and image (route) submissions build their request under external-jobs.
            const voice = await agentSubmit(
                { kind: 'voice', key: 'unit-voice', text: 'unit text', engine: 'omnivoice', voice: 'sample-narrator' },
                deps,
            );
            expect(voice.jobId.startsWith('voice-')).toBe(true);
            const image = await agentSubmit(
                { kind: 'image', key: 'unit-image', text: 'unit image', route: 'cover' },
                deps,
            );
            expect(image.jobId.startsWith('image-')).toBe(true);

            const store = await openStore({ path: join(works, 'kk.db') });
            const voiceRow = await store.externalJobs.findByJobId(voice.jobId);
            const imageRow = await store.externalJobs.findByJobId(image.jobId);
            if (voiceRow === undefined || imageRow === undefined) throw new Error('rows missing');
            // Not finished yet: a video job names finished jobs only.
            await refuses(
                {
                    kind: 'video-gen',
                    key: 'unit-video-pending',
                    text: 't',
                    audioJob: voice.jobId,
                    imageJob: image.jobId,
                },
                /not finished/,
            );
            // Mark both finished with artifact contents inside external-jobs.
            const voiceOut = join(dirname(voiceRow.requestPath), '..', '..', 'agent-done-voice.wav');
            const imageOut = join(dirname(imageRow.requestPath), '..', '..', 'agent-done-image.png');
            writeFileSync(voiceOut, 'RIFF');
            writeFileSync(imageOut, 'png');
            const voiceContent = join(dirname(voiceRow.requestPath), '..', '..', 'agent-done-voice.json');
            const imageContent = join(dirname(imageRow.requestPath), '..', '..', 'agent-done-image.json');
            writeFileSync(voiceContent, JSON.stringify({ metadata: { audioPath: voiceOut } }));
            writeFileSync(imageContent, JSON.stringify({ metadata: { images: [{ path: imageOut }] } }));
            await store.externalJobs.finish(voice.jobId, 'succeeded', {
                outputsJson: JSON.stringify({ content_path: voiceContent }),
            });
            await store.externalJobs.finish(image.jobId, 'succeeded', {
                outputsJson: JSON.stringify({ content_path: imageContent }),
            });
            // An operator (non-agent) job is refused by status/cancel and by video artifacts.
            await store.externalJobs.elect({
                key: 'operator-key',
                jobId: 'voice-operator',
                kind: 'voice',
                requestPath: join(works, 'op-req.json'),
                requestHash: 'sha256:op',
                outputPath: join(works, 'op-out.json'),
                worksRoot: works,
                supervisorToken: 't',
                deadlineAt: Date.now() + 1000,
                now: Date.now(),
            });
            await store.externalJobs.finish('voice-operator', 'succeeded', {
                outputsJson: JSON.stringify({ content_path: voiceContent }),
            });
            await expect(agentStatus({ kind: 'voice', jobId: 'voice-operator' })).rejects.toThrow(/unknown agent/);
            await expect(agentCancel({ kind: 'voice', jobId: 'voice-operator' })).rejects.toThrow(/unknown agent/);
            await refuses(
                {
                    kind: 'video-gen',
                    key: 'unit-video-op',
                    text: 't',
                    audioJob: 'voice-operator',
                    imageJob: image.jobId,
                },
                /not created in agent mode/,
            );
            // Unknown job, unknown kind, missing job id, and missing artifact metadata branches.
            await expect(agentStatus({ kind: 'voice', jobId: 'nope' })).rejects.toThrow(/unknown agent/);
            await expect(agentStatus({ kind: 'nope', jobId: 'x' })).rejects.toThrow(/unknown job kind/);
            await expect(agentStatus({ kind: 'voice' })).rejects.toThrow(/job_id/);
            writeFileSync(voiceContent, JSON.stringify({ metadata: {} }));
            await refuses(
                {
                    kind: 'video-gen',
                    key: 'unit-video-meta',
                    text: 't',
                    audioJob: voice.jobId,
                    imageJob: image.jobId,
                },
                /no artifact path/,
            );
            writeFileSync(voiceContent, JSON.stringify({ metadata: { audioPath: '/etc/passwd' } }));
            await refuses(
                {
                    kind: 'video-gen',
                    key: 'unit-video-escape',
                    text: 't',
                    audioJob: voice.jobId,
                    imageJob: image.jobId,
                },
                /outside external-jobs/,
            );
            // Restore a valid artifact and run the full video path through video-prepare.
            writeFileSync(voiceContent, JSON.stringify({ metadata: { audioPath: voiceOut } }));
            const video = await agentSubmit(
                {
                    kind: 'video-gen',
                    key: 'unit-video',
                    text: 'editorial short',
                    audioJob: voice.jobId,
                    imageJob: image.jobId,
                },
                deps,
            );
            expect(video.jobId.startsWith('vg-')).toBe(true);
            // Agent status and cancel work on agent jobs; cancel on a terminal row is a JSON no-op.
            const status = await agentStatus({ kind: 'voice', jobId: voice.jobId });
            expect(status.state).toBe('succeeded');
            const cancelled = await agentCancel({ kind: 'voice', jobId: voice.jobId });
            expect(cancelled.cancelled).toBe(false);
            await store.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 60_000);
});
