/**
 * The voice engine registry reader (B9 / task 0574).
 *
 * `voice-engines.json` sits beside this module so the stage runner (which may import only builtins
 * and same-directory siblings) and the CLI can share one source of voice engine facts. The path is
 * always an argument: a `import.meta.dir` anchored read would be inlined as the build checkout's
 * path in the CLI bundle (`apps/cli/src/package-root.ts`).
 *
 * Node builtins only — this file is loaded from the installed package, not just a checkout.
 */
import { readFileSync } from 'node:fs';

/** One measured speech rate with the episode evidence it came from. */
export interface VoiceRate {
    charsPerSecond: number;
    evidence?: string;
}

/** The batch-manifest wiring of an engine that synthesises sections in one worker. */
export interface VoiceEngineBatch {
    env: string;
    manifest: string;
    label: string;
}

/** One voice engine entry, normalised (aliases always present). */
export interface VoiceEngine {
    name: string;
    aliases: string[];
    plugin: string;
    rates: { fit: VoiceRate; ceiling: VoiceRate };
    /** True when the engine loads a heavy local model (B81 0578); a missing value defaults to true. */
    local: boolean;
    /** Package-relative profile file this engine ships, when it ships one. */
    profiles?: string;
    batch?: VoiceEngineBatch;
}

/** The whole registry file. */
export interface VoiceEngineRegistry {
    floorRate: VoiceRate;
    engines: VoiceEngine[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim() !== '';
}

function rateFrom(value: unknown, label: string, file: string): VoiceRate {
    if (!isRecord(value)) throw new Error(`${file}: ${label} must be an object with charsPerSecond`);
    const rate = value.charsPerSecond;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
        throw new Error(`${file}: ${label}.charsPerSecond must be a positive finite number`);
    }
    return value.evidence === undefined
        ? { charsPerSecond: rate }
        : { charsPerSecond: rate, evidence: String(value.evidence) };
}

/**
 * Read and validate the voice engine registry synchronously.
 *
 * Throws an `Error` naming the file path and the problem when the file is unreadable, not JSON,
 * empty, or carries missing, malformed or duplicate names/aliases/rates.
 */
export function loadVoiceEngines(file: string): VoiceEngineRegistry {
    let raw: string;
    try {
        raw = readFileSync(file, 'utf-8');
    } catch (error) {
        throw new Error(`${file}: voice engine registry is unreadable: ${(error as Error).message}`);
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw) as unknown;
    } catch (error) {
        throw new Error(`${file}: voice engine registry is not valid JSON: ${(error as Error).message}`);
    }
    if (!isRecord(parsed)) throw new Error(`${file}: voice engine registry must be a JSON object`);
    const floorRate = rateFrom(parsed.floorRate, 'floorRate', file);
    if (!Array.isArray(parsed.engines) || parsed.engines.length === 0) {
        throw new Error(`${file}: engines must be a non-empty array`);
    }
    const seen = new Map<string, string>();
    const engines: VoiceEngine[] = [];
    for (const [index, entry] of parsed.engines.entries()) {
        const label = `engines[${index}]`;
        if (!isRecord(entry)) throw new Error(`${file}: ${label} must be an object`);
        if (!nonEmptyString(entry.name)) throw new Error(`${file}: ${label}.name must be a non-empty string`);
        if (!nonEmptyString(entry.plugin)) throw new Error(`${file}: ${label}.plugin must be a non-empty string`);
        const aliasesRaw = entry.aliases === undefined ? [] : entry.aliases;
        if (!Array.isArray(aliasesRaw) || !aliasesRaw.every(nonEmptyString)) {
            throw new Error(`${file}: ${label}.aliases must be an array of non-empty strings`);
        }
        const aliases = [...aliasesRaw];
        for (const name of [entry.name, ...aliases]) {
            const owner = seen.get(name);
            if (owner !== undefined) {
                throw new Error(`${file}: duplicate voice engine name or alias '${name}' (${owner} and ${label})`);
            }
            seen.set(name, label);
        }
        if (!isRecord(entry.rates)) throw new Error(`${file}: ${label}.rates must be an object`);
        const rates = {
            fit: rateFrom(entry.rates.fit, `${label}.rates.fit`, file),
            ceiling: rateFrom(entry.rates.ceiling, `${label}.rates.ceiling`, file),
        };
        let local = true;
        if (entry.local !== undefined) {
            if (typeof entry.local !== 'boolean') {
                throw new Error(`${file}: ${label}.local must be a boolean when present`);
            }
            local = entry.local;
        }
        let profiles: string | undefined;
        if (entry.profiles !== undefined) {
            if (!nonEmptyString(entry.profiles)) {
                throw new Error(`${file}: ${label}.profiles must be a non-empty string when present`);
            }
            profiles = entry.profiles;
        }
        let batch: VoiceEngineBatch | undefined;
        if (entry.batch !== undefined) {
            if (
                !isRecord(entry.batch) ||
                !nonEmptyString(entry.batch.env) ||
                !nonEmptyString(entry.batch.manifest) ||
                !nonEmptyString(entry.batch.label)
            ) {
                throw new Error(`${file}: ${label}.batch must carry env, manifest and label strings`);
            }
            batch = { env: entry.batch.env, manifest: entry.batch.manifest, label: entry.batch.label };
        }
        engines.push({
            name: entry.name,
            aliases,
            plugin: entry.plugin,
            rates,
            local,
            ...(profiles === undefined ? {} : { profiles }),
            ...(batch === undefined ? {} : { batch }),
        });
    }
    return { floorRate, engines };
}

/** The engine answering to a canonical name or one of its aliases, or undefined. */
export function findVoiceEngine(registry: VoiceEngineRegistry, nameOrAlias: string): VoiceEngine | undefined {
    return registry.engines.find((engine) => engine.name === nameOrAlias || engine.aliases.includes(nameOrAlias));
}

/** Every accepted name and alias, engines in file order (each engine's name before its aliases). */
export function voiceEngineNames(registry: VoiceEngineRegistry): string[] {
    return registry.engines.flatMap((engine) => [engine.name, ...engine.aliases]);
}
