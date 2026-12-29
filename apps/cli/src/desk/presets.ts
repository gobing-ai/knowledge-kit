import { join } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { loadVoiceEngines } from '../../../../plugins/kk/scripts/voice-engines';

/**
 * The read-only preset catalog behind `GET /api/desk/presets` (G868 R5).
 *
 * The desk does not own presets: image, music and video presets are YAML files shipped inside their
 * generator plugins (with a user overlay under `~/.config/kk/`), and voice profiles are named entries
 * inside TTS registries. This module projects what is on disk, in a fixed low → high order, so the
 * Styles tab can browse all four families without importing a plugin (a plugin import would drag its
 * runtime — Playwright, ffmpeg wrappers — into the Board API bundle).
 *
 * Absence is the normal case on a fresh workstation: an unreadable or missing root is an EMPTY family,
 * never an error, and one malformed registry is skipped rather than failing the catalog.
 */

/** The four preset families the Styles tab browses. */
export const PRESET_FAMILIES = ['image', 'voice', 'music', 'video'] as const;

/** One preset family id. */
export type PresetFamily = (typeof PRESET_FAMILIES)[number];

/** One browsable preset: its name, where it came from, and the file that holds it. */
export interface PresetEntry {
    name: string;
    source: 'shipped' | 'user';
    file: string;
}

/** All four families, each already name-deduped with the user copy winning. */
export type PresetCatalog = Record<PresetFamily, PresetEntry[]>;

/**
 * Where each YAML family lives.
 *
 * Shipped roots are repo/package-relative (they resolve against the resolved package root); user roots
 * are home-relative and only matter when present. Both lists are read in order, so a user file
 * replaces the shipped preset of the same name.
 */
const YAML_ROOTS: Readonly<Record<'image' | 'music' | 'video', { shipped: string[]; user: string[] }>> = {
    image: {
        shipped: ['plugins/generations/image-gen/presets/formats', 'plugins/generations/image-gen/presets/styles'],
        user: ['.config/kk/image-presets/formats', '.config/kk/image-presets/styles'],
    },
    music: {
        shipped: ['plugins/generations/music-gen/presets/formats', 'plugins/generations/music-gen/presets/themes'],
        user: ['.config/kk/music-presets/formats', '.config/kk/music-presets/themes'],
    },
    video: {
        shipped: ['plugins/generations/video-gen/presets/formats', 'plugins/generations/video-gen/presets/styles'],
        user: ['.config/kk/video-presets/formats', '.config/kk/video-presets/styles'],
    },
};

/** Voice profile files: each engine's `profiles` entry in the shipped registry; user files live here. */
const VOICE_REGISTRY_REL = ['plugins', 'kk', 'scripts', 'voice-engines.json'];
const VOICE_USER_DIR = '.config/kk/voices';

/** Preset files carry one of these suffixes; anything else in a preset directory is ignored. */
const PRESET_EXTENSIONS = ['.yaml', '.yml', '.json'] as const;

/** Options for {@link collectPresets}. */
export interface CollectPresetsOptions {
    /** Resolved package/repo root the shipped presets live under. */
    packageRoot: string;
    /** The operator's home directory (user overlays). */
    home: string;
    fs: FileSystem;
}

/** Strip a preset file's extension — the name the preset answers to. */
function stemOf(file: string): string {
    const base = file.split('/').pop() ?? file;
    for (const extension of PRESET_EXTENSIONS) {
        if (base.toLowerCase().endsWith(extension)) return base.slice(0, -extension.length);
    }
    return base;
}

/** List one directory as presets; a missing directory is empty. */
async function listYamlRoot(dir: string, source: PresetEntry['source'], fs: FileSystem): Promise<PresetEntry[]> {
    let names: string[];
    try {
        names = await fs.readDir(dir);
    } catch {
        return [];
    }
    return names
        .filter((name) => PRESET_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension)))
        .sort((left, right) => left.localeCompare(right))
        .map((name) => ({ name: stemOf(name), source, file: join(dir, name) }));
}

/** Merge one family low → high: a later entry with the same name replaces the earlier one. */
function overlay(base: readonly PresetEntry[], over: readonly PresetEntry[]): PresetEntry[] {
    const byName = new Map<string, PresetEntry>();
    for (const entry of base) byName.set(entry.name, entry);
    for (const entry of over) byName.set(entry.name, entry);
    return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** The profile files the shipped voice engine registry names (an unreadable registry is no shipped profiles). */
function shippedVoiceProfiles(packageRoot: string): string[] {
    try {
        const registry = loadVoiceEngines(join(packageRoot, ...VOICE_REGISTRY_REL));
        return registry.engines.flatMap((engine) => (engine.profiles === undefined ? [] : [engine.profiles]));
    } catch {
        return [];
    }
}

/**
 * Read one voice registry into presets; malformed JSON is skipped.
 *
 * Two shapes ship: a top-level name map (`{name: settings}`) and a `profiles` array whose entries
 * carry a `name` (`{profiles: [{id, name, ...}]}`). Both list their profile names.
 */
async function voiceRegistry(file: string, source: PresetEntry['source'], fs: FileSystem): Promise<PresetEntry[]> {
    if (!(await fs.exists(file))) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(await fs.readFile(file));
    } catch {
        return [];
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const record = parsed as Record<string, unknown>;
    const names = Array.isArray(record.profiles)
        ? record.profiles
              .map((entry) =>
                  entry !== null && typeof entry === 'object' ? (entry as Record<string, unknown>).name : undefined,
              )
              .filter((name): name is string => typeof name === 'string' && name !== '')
        : Object.keys(record);
    return [...new Set(names)].sort((left, right) => left.localeCompare(right)).map((name) => ({ name, source, file }));
}

/**
 * Build the whole catalog.
 *
 * Reads only directories and registry files: no plugin is imported, no provider is contacted, and
 * every family degrades to `[]` when its roots are absent.
 */
export async function collectPresets(options: CollectPresetsOptions): Promise<PresetCatalog> {
    const { packageRoot, home, fs } = options;
    const catalog: PresetCatalog = { image: [], voice: [], music: [], video: [] };

    for (const family of ['image', 'music', 'video'] as const) {
        const roots = YAML_ROOTS[family];
        const shipped: PresetEntry[] = [];
        for (const relative of roots.shipped) {
            shipped.push(...(await listYamlRoot(join(packageRoot, relative), 'shipped', fs)));
        }
        const user: PresetEntry[] = [];
        for (const relative of roots.user) {
            user.push(...(await listYamlRoot(join(home, relative), 'user', fs)));
        }
        catalog[family] = overlay(shipped, user);
    }

    const shippedVoice: PresetEntry[] = [];
    for (const relative of shippedVoiceProfiles(packageRoot)) {
        shippedVoice.push(...(await voiceRegistry(join(packageRoot, relative), 'shipped', fs)));
    }
    const userVoice: PresetEntry[] = [];
    const voiceDir = join(home, VOICE_USER_DIR);
    try {
        const names = await fs.readDir(voiceDir);
        for (const name of names.filter((entry) => entry.endsWith('-profiles.json')).sort()) {
            userVoice.push(...(await voiceRegistry(join(voiceDir, name), 'user', fs)));
        }
    } catch {
        // No user voice root: the shipped registries are the whole catalog.
    }
    catalog.voice = overlay(shippedVoice, userVoice);

    return catalog;
}
