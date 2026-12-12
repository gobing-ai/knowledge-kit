import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BudgetLock } from '../src/ccu-ledger';

/**
 * Fixture daily work dir for the video-gen fast tier: the same artifact layout a real daily run
 * leaves behind, so input resolution is exercised against the production paths, not a re-invented one.
 */

/** One materialised fake daily run. */
export interface FixtureRun {
    workDir: string;
    runDate: string;
    audioPath: string;
    coverPath: string;
    planPath: string;
    cardPath?: string;
}

const PLAN_ITEMS = [
    { id: 'n1', lead: 'OpenAI 发布新一代推理模型，延迟降低三成。', insight: '成本仍是门槛。' },
    { id: 'n2', lead: '国产开源权重模型登上排行榜首。' },
];

/** Write a daily run into a fresh temp work dir; options let a test break one artifact at a time. */
export function makeFixtureRun(
    options: {
        runDate?: string;
        withCards?: boolean;
        withPrepContent?: boolean;
        withCover?: boolean;
        withPlan?: boolean;
        audioInVoiceContent?: boolean;
    } = {},
): FixtureRun {
    const runDate = options.runDate ?? '20261126';
    // `<works>/<run>`: the parent is the works root, which is where the CCU ledger lives
    // (`resolveLedgerPath`), so each fixture keeps its own budget history.
    const workDir = join(mkdtempSync(join(tmpdir(), 'kk-video-gen-')), 'run');
    mkdirSync(workDir, { recursive: true });
    const audioPath = join(workDir, `${runDate}_episode.wav`);
    writeFileSync(audioPath, 'RIFF');

    const coverPath = join(workDir, '23-cover', `${runDate}_07_cover_cover.png`);
    if (options.withCover !== false) {
        mkdirSync(join(workDir, '23-cover'), { recursive: true });
        writeFileSync(coverPath, 'PNG');
    }

    const planPath = join(workDir, '24-script', `${runDate}_08_script-write_plan.json`);
    if (options.withPlan !== false) {
        mkdirSync(join(workDir, '24-script'), { recursive: true });
        writeFileSync(
            planPath,
            JSON.stringify({
                version: 1,
                intro: 'intro',
                outro: 'outro',
                items: PLAN_ITEMS,
                cover: { headline: 'AI 日报 1126' },
                tags: ['ai', 'daily'],
            }),
        );
    }

    if (options.withPrepContent !== false) {
        mkdirSync(join(workDir, '31-publish'), { recursive: true });
        writeFileSync(
            join(workDir, '31-publish', `${runDate}_13_publish-prep_content.json`),
            JSON.stringify({ format: 'audio', metadata: { audioFile: audioPath } }),
        );
    }
    if (options.audioInVoiceContent === true) {
        mkdirSync(join(workDir, '30-audio'), { recursive: true });
        writeFileSync(
            join(workDir, '30-audio', `${runDate}_11_generate_content.json`),
            JSON.stringify({ format: 'audio', metadata: { audioPath } }),
        );
    }

    let cardPath: string | undefined;
    if (options.withCards === true) {
        cardPath = join(workDir, '25-xhs', 'card-1.png');
        mkdirSync(join(workDir, '25-xhs'), { recursive: true });
        writeFileSync(cardPath, 'PNG');
        writeFileSync(
            join(workDir, '25-xhs', 'content.json'),
            JSON.stringify({ metadata: { images: [{ path: cardPath }] } }),
        );
    }

    return {
        workDir,
        runDate,
        audioPath,
        coverPath,
        planPath,
        ...(cardPath === undefined ? {} : { cardPath }),
    };
}

/**
 * A standalone (non-news) brief plus the media files it names: the shape a brief author writes, with
 * every path already absolute so the parser's own resolution is a no-op here.
 */
export function makeStandaloneBrief(
    options: {
        durationTargetSec?: number;
        hook?: { startSec: number; endSec: number };
        visualMode?: 'editorial' | 'avatar' | 'hybrid-pip';
        presenterWindows?: { startSec: number; endSec: number }[];
    } = {},
): import('../src/request').ExplicitVideoRequest {
    const root = mkdtempSync(join(tmpdir(), 'kk-video-brief-'));
    const audioPath = join(root, 'audio.wav');
    const coverPath = join(root, 'cover.png');
    const cardPath = join(root, 'card.png');
    writeFileSync(audioPath, 'RIFF');
    writeFileSync(coverPath, 'PNG');
    writeFileSync(cardPath, 'PNG');
    const outputDir = join(root, 'out');
    mkdirSync(outputDir, { recursive: true });
    const visualMode = options.visualMode ?? 'editorial';
    return {
        inputKind: 'explicit',
        title: 'A short reel',
        audioPath,
        imagePaths: [coverPath, cardPath],
        // A presenter mode needs the operator's portrait; the cover stands in for it here.
        ...(visualMode === 'editorial' ? {} : { hostPortraitPath: coverPath }),
        outputDir,
        visualMode,
        durationTargetSec: options.durationTargetSec ?? 20,
        ...(options.hook === undefined ? {} : { hook: options.hook }),
        ...(options.presenterWindows === undefined ? {} : { presenterWindows: options.presenterWindows }),
        presentation: { captionStyle: 'off', brandLabel: 'KK' },
    };
}

/** A request payload matching {@link FixtureRun}. */
export function fixtureRequest(run: FixtureRun, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { workDir: run.workDir, runDate: run.runDate, visualMode: 'editorial', ...overrides };
}

/** The `Doc[]` envelope `kk executor run` validates a generator's `--in` against. */
export function docListInput(request: Record<string, unknown>): Record<string, unknown>[] {
    return [{ id: 'video-gen-request', body: '', metadata: request }];
}

/**
 * In-memory admission claim for the fast tier: one owner per lock name, released on demand. Shared
 * across two runners it models the cross-process `kk lock` claim without spawning the CLI.
 */
export function fakeBudgetLock(store = new Map<string, string>()): { store: Map<string, string>; lock: BudgetLock } {
    return {
        store,
        lock: {
            acquire: async ({ name, owner }) => {
                const holder = store.get(name);
                if (holder !== undefined && holder !== owner) return { acquired: false, holder };
                store.set(name, owner);
                return { acquired: true };
            },
            release: async ({ name, owner }) => (store.get(name) === owner ? store.delete(name) : false),
        },
    };
}
