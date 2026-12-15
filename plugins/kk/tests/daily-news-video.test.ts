import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 0551 R1 / AC1 — the daily-news-video skill owns the five-stage short-video procedure, both format
 * budgets, the measured generators/TTS/publish handoff surfaces and its relative references.
 */
const SKILL_DIR = join(import.meta.dir, '..', 'skills', 'daily-news-video');
const SKILL = join(SKILL_DIR, 'SKILL.md');
const WALKTHROUGH = join(SKILL_DIR, 'references', 'walkthrough.md');
const HANDOFFS = join(SKILL_DIR, 'references', 'channel-handoffs.md');

const skill = readFileSync(SKILL, 'utf-8');
const walkthrough = readFileSync(WALKTHROUGH, 'utf-8');
const handoffs = readFileSync(HANDOFFS, 'utf-8');

describe('daily-news-video skill (0551 R1)', () => {
    it('provides four directly parseable media files before invoking synth', () => {
        const media = [...walkthrough.matchAll(/```json\n([^\x60]+)\n```/g)]
            .map((match) => match[1] ?? '')
            .filter((block) => block.includes('"style": "daily-ai"'));
        expect(media).toHaveLength(4);
        for (const block of media) expect(JSON.parse(block).style).toBe('daily-ai');
        expect(walkthrough.indexOf('Prepare the media')).toBeGreaterThan(0);
        expect(walkthrough.indexOf('Prepare the media')).toBeLessThan(walkthrough.indexOf('daily-short-cli.ts synth'));
    });

    it('declares the skill, its CLI requirements and its relative references', () => {
        expect(skill).toContain('name: daily-news-video');
        expect(skill).toContain('requires: [cli:kk, cli:spur, local-fs]');
        expect(skill).toContain('references/walkthrough.md');
        expect(skill).toContain('references/channel-handoffs.md');
        expect(existsSync(WALKTHROUGH)).toBe(true);
        expect(existsSync(HANDOFFS)).toBe(true);
    });

    it('documents the five stages and the tested planner/synth/compose/render interfaces', () => {
        for (const stage of [
            '### 1. Plan the short',
            '### 2. Budget and author the script',
            '### 3. Synthesize and gate the voiceover',
            '### 4. Supply brief media separately from the runtime provider/GPU',
            '### 5. Compose, render and verify',
        ]) {
            expect(skill).toContain(stage);
        }
        expect(skill).toContain('daily-short-cli.ts plan');
        expect(skill).toContain('daily-short-cli.ts synth');
        expect(skill).toContain('kk executor run voxcpm-tts');
        expect(skill).toContain('kk stage run video-prepare');
        expect(skill).toContain('kk executor run video-gen --in <root>/request.json --out <root>/content.json');
        expect(skill).toContain('kk stage run video-verify');
        // Managed path documented beside the manual executor path (no workflow edit here).
        expect(skill).toContain('kk job submit');
        expect(skill).toContain('job.await');
        expect(skill).toContain('spur workflow run plugins/kk/workflows/kk-video-generate.yaml');
    });

    it('states the 5.6 chars/s budget formula, count convention and both budget windows', () => {
        expect(skill).toContain('5.6');
        expect(skill).toContain('non-whitespace, non-punctuation Unicode code points');
        expect(skill).toContain('35–45s');
        expect(skill).toContain('190–240');
        expect(skill).toContain('15–18s');
        expect(skill).toContain('85–100');
        for (const mode of ['editorial', 'hybrid-pip', 'avatar-stitched', 'avatar-single']) {
            expect(skill).toContain(`\`${mode}\``);
        }
        expect(skill).toContain('source_review');
        expect(skill).toContain('default_profile: robin-news');
        expect(skill).toContain('metadata.qc.passed');
    });

    it('ends with all three safe handoffs, explicit approval and no retry of uncertain saves', () => {
        for (const channel of ['Xiaohongshu', 'Shipinhao', 'YouTube Shorts']) {
            expect(skill).toContain(channel);
        }
        expect(skill).toContain('metadata.video');
        expect(skill).toContain('≤20 UTF-16 units');
        expect(skill).toContain('metadata.videoPath');
        expect(skill).toContain('3k × 4k');
        expect(skill).toContain('/platform/post/draftListManager');
        expect(skill).toContain('--preflight');
        expect(skill).toContain('chmod 600');
        expect(skill).toContain('explicit operator approval before any remote action');
        expect(skill).toContain('Never retry an uncertain save');
        // The CTA is verified visibly, separately from the media receipt.
        expect(skill).toContain('完整节目播客 · 请搜索「咸话咸说」');
    });

    it('reproduces both budgets and all five stages in the walkthrough with fixture outputs', () => {
        expect(walkthrough).toContain('video-gen-request');
        expect(walkthrough).toContain('stdout summary');
        expect(handoffs).toContain('accepts `private`, `unlisted` or `public`');
        expect(walkthrough).toContain('20261215_03_plan_plan.json');
        expect(walkthrough).toContain('20261215_08_script-write_plan.json');
        expect(walkthrough).toContain('"targetChars":224');
        expect(walkthrough).toContain('"targetChars":92');
        expect(walkthrough).toContain('is withheld (status "withheld")');
        expect(walkthrough).toContain('missing support for admitted source ID(s): n9');
        expect(walkthrough).toContain('synthesized WAV is 19.07s; mode "avatar-single" needs 15–18s');
        expect(walkthrough).toContain('"durationSec":40.992');
        expect(walkthrough).toContain('"durationSec":17.71');
        expect(walkthrough).toContain('"status": "PASS"');
        expect(walkthrough).toContain('non_zh-cn []');
        expect(walkthrough).toContain('colab:');
        expect(walkthrough).toContain('timeoutMs: 2400000');
    });

    it('documents the channel payloads, preflight outputs and fixture-transport proofs', () => {
        // The installer translates literal kk: names to skill aliases, even in fenced JSON.
        const payloads = [...handoffs.matchAll(/```json\n([\s\S]*?)\n```/g)];
        expect(payloads).toHaveLength(2);
        for (const [, json] of payloads) {
            expect(json).not.toContain('kk:video-gen');
            expect(JSON.parse(json ?? '').metadata.generator).toBe('kk:video-gen');
        }
        expect(handoffs).toContain('video@xhs-pub.content.json');
        expect(handoffs).toContain('video@shipinhao-pub.content.json');
        expect(handoffs).toContain('video@youtube-pub.content.json');
        expect(handoffs).toContain('youtube-pub preflight ready: OAuth2 credentials configured');
        expect(handoffs).toContain('--preflight cannot be combined with --in/--out');
        expect(handoffs).toContain('is mode 644; it must be 600');
        expect(handoffs).toContain('draft-receipt');
        expect(handoffs).toContain('4 pass, 0 fail');
        expect(handoffs).toContain('16 pass, 0 fail');
        expect(handoffs).toContain('26 pass, 0 fail');
    });
});
