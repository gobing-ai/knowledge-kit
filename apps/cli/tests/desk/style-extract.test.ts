import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { writeDeskStyles } from '../../src/desk/config';
import {
    composeVoicePrompt,
    extractStyleFromSamples,
    extractStyleFromUrl,
    resolveStyleCard,
    VOICE_REFERENCE_MAX,
} from '../../src/desk/style-extract';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

const CARD = {
    id: 'desk-style',
    name: 'Desk style',
    locale: 'zh-CN' as const,
    tone: 'terse',
    directives: ['no preamble'],
    builtin: false,
};

describe('composeVoicePrompt', () => {
    it('layers the card, then the active rules, then a bounded data-framed reference', () => {
        const { prompt, referenceChars } = composeVoicePrompt(
            CARD,
            [
                { text: 'avoid em dashes', active: true },
                { text: 'inactive rule', active: false },
            ],
            'sample '.repeat(2000),
        );
        expect(prompt).toContain('## Style: Desk style (zh-CN)');
        expect(prompt).toContain('Tone: terse');
        expect(prompt).toContain('- no preamble');
        expect(prompt).toContain('avoid em dashes');
        expect(prompt).not.toContain('inactive rule');
        expect(prompt).toContain('<reference>');
        expect(prompt).toContain('DATA');
        expect(referenceChars).toBe(VOICE_REFERENCE_MAX);
    });

    it('omits both optional layers when there is nothing to add', () => {
        const { prompt, referenceChars } = composeVoicePrompt({ ...CARD, directives: [] }, [], '   ');
        expect(prompt).not.toContain('<reference>');
        expect(prompt).not.toContain('Active writing rules');
        expect(referenceChars).toBe(0);
    });
});

describe('extractStyleFromSamples', () => {
    it('stores a new operator card next to the shipped presets', async () => {
        const env = await openEnv();
        const card = await extractStyleFromSamples(['my own prose', 'more of it'], {
            fs,
            configPath: env.configPath,
            runners: { extract: async () => ({ name: 'My Voice', tone: 'warm', directives: ['short sentences'] }) },
        });
        expect(card.id).toBe('custom-my-voice');
        expect(card.builtin).toBe(false);
        const resolved = await resolveStyleCard(fs, env.configPath, card.id);
        expect(resolved?.tone).toBe('warm');
    });

    it('replaces a card with the same id instead of duplicating it', async () => {
        const env = await openEnv();
        await writeDeskStyles(fs, env.configPath, [{ ...CARD, id: 'same-id' }]);
        await extractStyleFromSamples(['prose'], {
            fs,
            configPath: env.configPath,
            runners: { extract: async () => ({ id: 'same-id', name: 'x', tone: 'new tone' }) },
        });
        const resolved = await resolveStyleCard(fs, env.configPath, 'same-id');
        expect(resolved?.tone).toBe('new tone');
    });

    it('refuses empty samples and a malformed extraction', async () => {
        const env = await openEnv();
        await expect(
            extractStyleFromSamples(['  '], { fs, configPath: env.configPath, runners: { extract: async () => ({}) } }),
        ).rejects.toThrow(/non-empty sample/);
        await expect(
            extractStyleFromSamples(['prose'], {
                fs,
                configPath: env.configPath,
                runners: { extract: async () => ({ nothing: true }) },
            }),
        ).rejects.toThrow(/kk\.desk\.style\.invalid/);
    });
});

describe('extractStyleFromUrl', () => {
    it('harvests a public page and extracts from its text', async () => {
        const env = await openEnv();
        const card = await extractStyleFromUrl('https://example.com/post', {
            fs,
            configPath: env.configPath,
            runners: {
                extract: async ({ samples }) => ({ name: `From ${samples[0]?.slice(0, 6)}`, tone: 'dry' }),
            },
            fetchImpl: async () =>
                new Response('<html><body><p>Harvested prose here</p></body></html>', {
                    status: 200,
                    headers: { 'content-type': 'text/html' },
                }),
        });
        expect(card.tone).toBe('dry');
        expect(card.id).toContain('custom-');
        expect(await fs.exists(join(env.configPath.replace(/config\.yaml$/, 'desk'), 'styles.json'))).toBe(true);
    });

    it('refuses a private URL before any fetch', async () => {
        const env = await openEnv();
        let fetched = false;
        await expect(
            extractStyleFromUrl('http://169.254.169.254/latest', {
                fs,
                configPath: env.configPath,
                runners: { extract: async () => ({}) },
                fetchImpl: async () => {
                    fetched = true;
                    return new Response('x');
                },
            }),
        ).rejects.toThrow(/kk\.desk\.url\.blocked/);
        expect(fetched).toBe(false);
    });
});

describe('resolveStyleCard', () => {
    it('finds a shipped preset and reports an unknown id', async () => {
        const env = await openEnv();
        expect((await resolveStyleCard(fs, env.configPath, 'en-opinion'))?.name).toBe('Opinionated take');
        expect(await resolveStyleCard(fs, env.configPath, 'nope')).toBeUndefined();
    });
});
