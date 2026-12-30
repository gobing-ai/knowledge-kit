/**
 * Agent-mode durable generation jobs (B81 / 0590, ADR-076, design `generation-jobs-over-mcp.md` §3.4).
 *
 * MCP tools call `kk job … --agent`: the request is built here, every path stays under
 * `<works root>/external-jobs/`, and refusals reach the agent as readable JSON (`status: refused`).
 * Stored keys are prefixed `agent:` so operator mode can refuse them and status/cancel stay scoped.
 */
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { findVoiceEngine, loadVoiceEngines } from '../../../plugins/kk/scripts/voice-engines';
import { configPath, expandHome, readConfig } from './commands/content';
import { type ImageRouteUse, resolveImageRoute } from './image-routes';
import { cancelJob, JOB_KINDS, type JobDeps, type JobKind, JobUsageError, statusJob, submitJob } from './job';
import { resolveStagesScript } from './stage';

/** Options passed from the `kk job … --agent` CLI surface. */
export interface AgentJobOptions {
    kind?: string;
    key?: string;
    jobId?: string;
    text?: string;
    engine?: string;
    voice?: string;
    route?: string;
    format?: string;
    audioJob?: string;
    imageJob?: string;
}

const AGENT_PREFIX = 'agent:';
const AGENT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
/** Image formats offered to an agent: shipped presets that work with `job: free`. */
export const AGENT_IMAGE_FORMATS = ['free', 'xhs-card'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function agentKey(key: string | undefined): string {
    if (key === undefined || !AGENT_KEY_PATTERN.test(key)) {
        throw new JobUsageError('job_submit needs a key of 1-64 letters, digits, dot, colon, dash or underscore');
    }
    return key;
}

function requireText(text: string | undefined): string {
    if (text === undefined || text.length < 1 || text.length > 1024) {
        throw new JobUsageError('job_submit text must be 1 to 1024 characters');
    }
    return text;
}

function refuseExtra(options: AgentJobOptions, allowed: readonly string[]): void {
    const present: Array<[string, string | undefined]> = [
        ['engine', options.engine],
        ['voice', options.voice],
        ['route', options.route],
        ['format', options.format],
        ['audio_job', options.audioJob],
        ['image_job', options.imageJob],
    ];
    for (const [name, value] of present) {
        if (value !== undefined && !allowed.includes(name)) {
            throw new JobUsageError(`parameter '${name}' does not apply to a '${options.kind}' job`);
        }
    }
}

/** The configured works_dir; `--agent` needs it absolute or the slot/cap store is not machine-wide. */
async function agentWorksDir(): Promise<string> {
    const fs = createNodeFileSystem();
    const config = await readConfig(configPath(), fs);
    const raw = typeof config.works_dir === 'string' ? expandHome(config.works_dir.trim()) : '';
    if (raw === '' || !isAbsolute(raw)) {
        throw new JobUsageError(
            '--agent needs an absolute works_dir in kk config (the local-model slot and spending cap store depend on it)',
        );
    }
    return resolve(raw);
}

/** Agent output path depends only on the key (a repeated submit compares the output path). */
export function agentOutputPath(worksDir: string, callerKey: string): string {
    const hash16 = createHash('sha256').update(callerKey).digest('hex').slice(0, 16);
    return join(worksDir, 'external-jobs', `agent-${hash16}`, 'content.json');
}

/** Resolve and validate the engine name/alias through the voice registry; returns its canonical entry. */
function resolveAgentEngine(engine: string | undefined) {
    if (engine === undefined || engine.trim() === '') {
        throw new JobUsageError('a voice job needs engine');
    }
    const file = join(dirname(resolveStagesScript()), 'voice-engines.json');
    let registry: ReturnType<typeof loadVoiceEngines>;
    try {
        registry = loadVoiceEngines(file);
    } catch (error) {
        throw new JobUsageError((error as Error).message);
    }
    const entry = findVoiceEngine(registry, engine);
    if (entry === undefined) throw new JobUsageError(`unknown voice engine '${engine}'`);
    return entry;
}

/** Env var each engine uses to point at a non-shipped profile file (B81 / 0590 R4). */
const PROFILE_ENV: Readonly<Record<string, string>> = {
    gemini: 'GEMINI_TTS_PROFILES',
    voxcpm: 'VOXCPM_PROFILES_PATH',
    'vibe-voice': 'VIBEVOICE_PROFILES_PATH',
    omnivoice: 'OMNIVOICE_PROFILE_REGISTRY',
};

/** Config-supplied env block for a plugin (`plugins.generations.<plugin>.env`). */
function configPluginEnv(config: unknown, plugin: string): Record<string, string> {
    if (!isRecord(config)) return {};
    const plugins = isRecord(config.plugins) ? config.plugins : {};
    const generations = isRecord(plugins.generations) ? plugins.generations : {};
    const entry = isRecord(generations[plugin]) ? generations[plugin] : {};
    const env = isRecord(entry.env) ? entry.env : {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) if (typeof value === 'string') out[key] = value;
    return out;
}

type ProfileEntry = Record<string, unknown>;

function profileEntryOf(parsed: unknown, voice: string): ProfileEntry | undefined {
    if (!isRecord(parsed)) return undefined;
    if (Array.isArray(parsed.profiles)) {
        for (const item of parsed.profiles) {
            if (!isRecord(item)) continue;
            if (item.name === voice || item.id === voice) return item;
        }
        return undefined;
    }
    const entry = parsed[voice];
    return isRecord(entry) ? entry : undefined;
}

/** Stock-allowed entry: equals the shipped entry, and is `instruct` or `prompt` with no reference audio. */
function stockAllowed(entry: ProfileEntry | undefined): boolean {
    if (entry === undefined) return false;
    const instruct = typeof entry.instruct === 'string' && entry.instruct.trim() !== '';
    const prompt = typeof entry.prompt === 'string' && entry.prompt.trim() !== '';
    if (!instruct && !prompt) return false;
    for (const key of ['ref_audio', 'ref_text', 'reference', 'referenceAudio', 'referenceImages', 'cached_prompt']) {
        const value = entry[key];
        if (value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)) {
            return false;
        }
    }
    return true;
}

/** Read `jobs.cloned_voices`; every entry must be a string. */
function clonedVoices(config: unknown): string[] {
    if (!isRecord(config)) return [];
    const jobs = isRecord(config.jobs) ? config.jobs : {};
    const raw = jobs.cloned_voices;
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || !raw.every((entry) => typeof entry === 'string' && entry.trim() !== '')) {
        throw new JobUsageError('jobs.cloned_voices must be a list of voice profile names');
    }
    return raw as string[];
}

/** Read a profile file through the FileSystem seam; missing or malformed files read as undefined. */
async function readProfileFile(path: string): Promise<unknown> {
    try {
        return JSON.parse(await createNodeFileSystem().readFile(path)) as unknown;
    } catch {
        return undefined;
    }
}

/** Canonical (symlink-free) absolute path via the FileSystem seam, lexical fallback when absent. */
async function canonicalPath(path: string): Promise<string> {
    const seam = createNodeFileSystem();
    if (seam.realPath !== undefined) return resolve(seam.realPath(path));
    return path;
}

/**
 * R4: check a voice profile against the file the engine will really load and the shipped file.
 * A voice needs no permission only when the effective entry equals the shipped entry and that
 * entry is `instruct` or `prompt` with no reference audio; everything else (every Gemini/Voicebox
 * profile, every operator-added one) needs a line in `jobs.cloned_voices`.
 */
export async function assertVoicePermitted(args: {
    engine: string;
    plugin: string;
    voice: string;
    config: unknown;
    env?: Record<string, string | undefined>;
}): Promise<void> {
    const env = args.env ?? process.env;
    const configEnv = configPluginEnv(args.config, args.plugin);
    const stagesDir = dirname(resolveStagesScript());
    const shippedPath = join(stagesDir, '..', '..', 'generations', args.plugin, 'profiles.json');
    const shipped = await readProfileFile(shippedPath);
    const envVar = PROFILE_ENV[args.engine];
    const configuredPath = envVar === undefined ? undefined : (env[envVar] ?? configEnv[envVar]);
    const effectivePath =
        configuredPath !== undefined && configuredPath.trim() !== ''
            ? resolve(expandHome(configuredPath.trim()))
            : shippedPath;
    const effective = await readProfileFile(effectivePath);
    const effectiveEntry = profileEntryOf(effective, args.voice);
    const shippedEntry = profileEntryOf(shipped, args.voice);
    const allowedByStock =
        effectiveEntry !== undefined &&
        shippedEntry !== undefined &&
        JSON.stringify(effectiveEntry) === JSON.stringify(shippedEntry) &&
        stockAllowed(shippedEntry);
    if (allowedByStock) return;
    const permitted = clonedVoices(args.config);
    if (permitted.includes(args.voice)) {
        // A listed name still needs to exist somewhere: the effective file may be a server-side
        // registry (voicebox) with no shipped file, so presence in either file or listing suffices
        // only when the engine has no local profile file. Unknown local names stay refused.
        if (effectiveEntry !== undefined || shippedEntry !== undefined || effective === undefined) return;
        throw new JobUsageError(
            `unknown voice '${args.voice}' for engine '${args.engine}'; check the name before listing it in jobs.cloned_voices`,
        );
    }
    throw new JobUsageError(
        `voice '${args.voice}' for engine '${args.engine}' is not a permitted stock voice; add it to jobs.cloned_voices to allow it`,
    );
}

/** Build the voice request: one Doc whose body is a VoiceScript that names only the profile. */
function voiceRequest(text: string, voice: string): string {
    const script = JSON.stringify({ segments: [{ text, profile: voice }] });
    return JSON.stringify([{ id: 'agent-voice', title: 'agent voice job', body: script }]);
}

/** Build the image request: one Doc with the text as body and a free job spec (route injected at submit). */
function imageRequest(text: string, format: string): string {
    return JSON.stringify([
        { id: 'agent-image', title: 'agent image job', body: text, metadata: { imageGen: { job: 'free', format } } },
    ]);
}

/** Resolve one finished agent job's content path and check it stays inside `external-jobs/`. */
async function finishedAgentArtifact(
    worksDir: string,
    kind: 'voice' | 'image',
    jobId: string | undefined,
    pick: (metadata: Record<string, unknown>) => unknown,
): Promise<string> {
    if (jobId === undefined || jobId.trim() === '') {
        throw new JobUsageError(`a video job needs ${kind === 'voice' ? 'audio_job' : 'image_job'}`);
    }
    const store = await openStore({ path: join(worksDir, 'kk.db') });
    let row: Awaited<ReturnType<typeof store.externalJobs.findByJobId>>;
    try {
        row = await store.externalJobs.findByJobId(jobId);
    } finally {
        await store.close();
    }
    if (row === undefined || row.kind !== kind) {
        throw new JobUsageError(`${kind}_job '${jobId}' is not a known ${kind} job`);
    }
    if (!row.key.startsWith(AGENT_PREFIX)) {
        throw new JobUsageError(`${kind}_job '${jobId}' was not created in agent mode`);
    }
    if (row.state !== 'succeeded') {
        throw new JobUsageError(`${kind}_job '${jobId}' is not finished (state: ${row.state})`);
    }
    let contentPath = row.outputPath;
    if (row.outputsJson !== null) {
        try {
            const parsed = JSON.parse(row.outputsJson) as Record<string, unknown>;
            if (typeof parsed.content_path === 'string' && parsed.content_path !== '')
                contentPath = parsed.content_path;
        } catch {
            // fall back to the stored output path
        }
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(await createNodeFileSystem().readFile(contentPath)) as unknown;
    } catch {
        throw new JobUsageError(`${kind}_job '${jobId}' content is unreadable`);
    }
    const metadata = isRecord(parsed) && isRecord(parsed.metadata) ? parsed.metadata : {};
    const rawPath = pick(metadata);
    if (typeof rawPath !== 'string' || rawPath.trim() === '') {
        throw new JobUsageError(`${kind}_job '${jobId}' content carries no artifact path`);
    }
    let realPath: string;
    try {
        realPath = await canonicalPath(rawPath);
    } catch {
        throw new JobUsageError(`${kind}_job '${jobId}' artifact is missing`);
    }
    const externalJobs = await canonicalPath(join(worksDir, 'external-jobs'));
    const relativeToJobs = relative(externalJobs, realPath);
    if (relativeToJobs === '' || relativeToJobs.startsWith('..') || isAbsolute(relativeToJobs)) {
        throw new JobUsageError(`${kind}_job '${jobId}' artifact resolves outside external-jobs`);
    }
    return realPath;
}

/** Write a video brief and run the existing `video-prepare` stage to produce the request. */
async function prepareAgentVideoRequest(args: {
    agentDir: string;
    text: string;
    audioPath: string;
    imagePath: string;
}): Promise<string> {
    const briefPath = join(args.agentDir, 'brief.yaml');
    const brief = {
        title: args.text.slice(0, 80) || 'agent video',
        description: args.text,
        audio: args.audioPath,
        images: [args.imagePath],
        format: 'editorial',
    };
    await createNodeFileSystem().ensureDir(args.agentDir);
    await createNodeFileSystem().writeFile(briefPath, JSON.stringify(brief, null, 2));
    const executor = new NodeProcessExecutor();
    const result = await executor.run({
        command: process.execPath,
        args: [resolveStagesScript(), 'video-prepare', briefPath, args.agentDir, 'video'],
        timeout: 120_000,
    });
    if (result.exitCode !== 0) {
        const reason = (result.stderr ?? '').trim().split('\n').slice(-1)[0] ?? `exit ${result.exitCode}`;
        throw new JobUsageError(`video brief could not be prepared: ${reason}`);
    }
    const requestPath = join(args.agentDir, 'video', 'request.json');
    if (!(await createNodeFileSystem().exists(requestPath))) {
        throw new JobUsageError('video brief preparation wrote no request');
    }
    return requestPath;
}

/** `kk job submit … --agent`: build the request, keep every path inside external-jobs, submit. */
export async function agentSubmit(
    options: AgentJobOptions,
    deps?: JobDeps,
): Promise<{ jobId: string; provider: string }> {
    const kind = options.kind as JobKind;
    if (options.kind === undefined || !(JOB_KINDS as readonly string[]).includes(kind)) {
        throw new JobUsageError(`unknown job kind '${String(options.kind)}' (known: ${JOB_KINDS.join(', ')})`);
    }
    const callerKey = agentKey(options.key);
    const text = requireText(options.text);
    const worksDir = await agentWorksDir();
    const agentDir = dirname(agentOutputPath(worksDir, callerKey));
    const outputPath = agentOutputPath(worksDir, callerKey);
    const fs = createNodeFileSystem();
    await fs.ensureDir(agentDir);
    const requestPath = join(agentDir, 'request.json');

    if (kind === 'voice') {
        refuseExtra(options, ['engine', 'voice']);
        const engine = resolveAgentEngine(options.engine);
        if (options.voice === undefined || options.voice.trim() === '') {
            throw new JobUsageError('a voice job needs voice');
        }
        const config = await readConfig(configPath(), fs);
        await assertVoicePermitted({ engine: engine.name, plugin: engine.plugin, voice: options.voice, config });
        await fs.writeFile(requestPath, voiceRequest(text, options.voice));
        return submitJob({
            kind,
            requestPath,
            outputPath,
            worksDir,
            key: `${AGENT_PREFIX}${callerKey}`,
            engine: engine.name,
            agent: true,
            ...(deps === undefined ? {} : { deps }),
        });
    }
    if (kind === 'image') {
        refuseExtra(options, ['route', 'format']);
        const route = options.route;
        if (route === undefined || !(['cover', 'card', 'figure', 'desk'] as readonly string[]).includes(route)) {
            throw new JobUsageError(`an image job needs route (cover, card, figure or desk), got '${String(route)}'`);
        }
        // Validate the route exists in the config before writing anything; no provider keys leak.
        const config = await readConfig(configPath(), fs);
        try {
            resolveImageRoute(route as ImageRouteUse, config);
        } catch (error) {
            throw new JobUsageError((error as Error).message);
        }
        const format = options.format ?? 'free';
        if (!(AGENT_IMAGE_FORMATS as readonly string[]).includes(format)) {
            throw new JobUsageError(`image format must be one of ${AGENT_IMAGE_FORMATS.join('|')}, got '${format}'`);
        }
        await fs.writeFile(requestPath, imageRequest(text, format));
        return submitJob({
            kind,
            requestPath,
            outputPath,
            worksDir,
            key: `${AGENT_PREFIX}${callerKey}`,
            route,
            agent: true,
            ...(deps === undefined ? {} : { deps }),
        });
    }
    // video-gen: only the editorial format with the local renderer and one finished image job.
    refuseExtra(options, ['format', 'audio_job', 'image_job']);
    if (options.format !== undefined && options.format !== 'editorial') {
        throw new JobUsageError(`a video job supports only the editorial format, got '${options.format}'`);
    }
    const audioPath = await finishedAgentArtifact(
        worksDir,
        'voice',
        options.audioJob,
        (metadata) => metadata.audioPath,
    );
    const imagePath = await finishedAgentArtifact(worksDir, 'image', options.imageJob, (metadata) => {
        const images = metadata.images;
        const first = Array.isArray(images) ? images[0] : undefined;
        return isRecord(first) ? first.path : undefined;
    });
    const preparedRequest = await prepareAgentVideoRequest({ agentDir, text, audioPath, imagePath });
    return submitJob({
        kind,
        requestPath: preparedRequest,
        outputPath,
        worksDir,
        key: `${AGENT_PREFIX}${callerKey}`,
        agent: true,
        ...(deps === undefined ? {} : { deps }),
    });
}

async function requireAgentJobRow(worksDir: string, kind: JobKind, jobId: string) {
    const store = await openStore({ path: join(worksDir, 'kk.db') });
    try {
        const row = await store.externalJobs.findByJobId(jobId);
        if (row === undefined || row.kind !== kind || !row.key.startsWith(AGENT_PREFIX)) {
            throw new JobUsageError(`unknown agent ${kind} job '${jobId}'`);
        }
        return row;
    } finally {
        await store.close();
    }
}

function agentJobIds(options: AgentJobOptions): { kind: JobKind; jobId: string } {
    const kind = options.kind as JobKind;
    if (options.kind === undefined || !(JOB_KINDS as readonly string[]).includes(kind)) {
        throw new JobUsageError(`unknown job kind '${String(options.kind)}' (known: ${JOB_KINDS.join(', ')})`);
    }
    if (options.jobId === undefined || options.jobId.trim() === '') {
        throw new JobUsageError('job_status/job_cancel need job_id');
    }
    return { kind, jobId: options.jobId.trim() };
}

/** `kk job status … --agent`: only agent-mode jobs are visible. */
export async function agentStatus(options: AgentJobOptions, deps?: JobDeps): Promise<Record<string, unknown>> {
    const { kind, jobId } = agentJobIds(options);
    const worksDir = await agentWorksDir();
    await requireAgentJobRow(worksDir, kind, jobId);
    return (await statusJob({ kind, jobId, worksDir, ...(deps === undefined ? {} : { deps }) })) as unknown as Record<
        string,
        unknown
    >;
}

/** `kk job cancel … --agent`: only agent-mode jobs are cancellable. */
export async function agentCancel(options: AgentJobOptions, deps?: JobDeps): Promise<Record<string, unknown>> {
    const { kind, jobId } = agentJobIds(options);
    const worksDir = await agentWorksDir();
    await requireAgentJobRow(worksDir, kind, jobId);
    return (await cancelJob({ kind, jobId, worksDir, ...(deps === undefined ? {} : { deps }) })) as unknown as Record<
        string,
        unknown
    >;
}
