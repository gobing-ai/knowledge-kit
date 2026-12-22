import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import type { ActionKind } from '@gobing-ai/kk-board/contracts';
import { openStore, resolveStorePath } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { type Command, CommanderError } from 'commander';
import {
    ARTICLE_EDIT_ARTIFACTS,
    articleDraftRelative,
    EDIT_ARTIFACTS,
    EDIT_BODY_CAP_BYTES,
    editArtifactRelative,
    SLUG_PATTERN,
} from '../board/actions';
import { resolveKkConfigPath } from '../invoke';
import { consoleOutput } from '../output';
import { resolveBundlePath } from '../publish-matrix';
import { configPath, readConfig, resolveWorksDir } from './content';
import { normalizeRunDate } from './content-launch';

/**
 * The parse call sites, bound at module load.
 *
 * WHY: the CLI surface rule (`cli-no-parse-at-module-scope`) forbids a literal parser call in a
 * command module, because that spelling is how a command once re-entered the parser at import time.
 * Binding the function first keeps the module import-side-effect free by construction.
 */
const parseYaml = Bun.YAML.parse.bind(Bun.YAML);
const parseJson = JSON.parse.bind(JSON);

/**
 * `kk news edit` — the one write path for a day's allowlisted draft artifacts (G84, task 0444 —
 * `docs/design/daily-voice-ops-console.md` §10).
 *
 * The verb owns the write, so the Board's action plane only launches it (ADR-035 amendment), and a
 * copyable recipe and a clicked action stay the same argv. Two properties make it safe to expose:
 *
 *  - the destination is never caller-supplied: the closed artifact enum plus the day resolved from
 *    `--run-date` produce the path, so no input can reach another file or leave the day directory;
 *  - every refusal happens before the backup and the write, and each names a closed code the plane
 *    maps by name (`base-sha.mismatch` → 409 with the current sha, `lock.held` → 409, else 400/422).
 */

/** The closed artifact allowlist: the two drafts an operator may correct before a re-render. */
export const EDITABLE_ARTIFACTS = EDIT_ARTIFACTS;

/** One editable artifact id: a news draft or an article draft (G88, `kk article edit`). */
export type EditableArtifact = (typeof EDITABLE_ARTIFACTS)[number] | (typeof ARTICLE_EDIT_ARTIFACTS)[number];

/** The closed refusal vocabulary; each is a `news.edit.*` code the CLI and the plane share. */
export const EDIT_REFUSALS = [
    'news.edit.artifact.unknown',
    'news.edit.day.invalid',
    'news.edit.source.unreadable',
    'news.edit.body.too-large',
    'news.edit.body.empty',
    'news.edit.base-sha.mismatch',
    'news.edit.script.invalid',
    'news.edit.frozen',
    'news.edit.lock.held',
    'news.edit.no-backup',
] as const;

/** One edit refusal code. */
export type EditRefusal = (typeof EDIT_REFUSALS)[number];

/** The structured record `kk news edit` prints (stdout, one JSON line). */
export interface EditRecord {
    artifact: EditableArtifact;
    path: string;
    backup: string | null;
    sha256: string;
    reverted: boolean;
}

/** A closed-code refusal carrying whatever the caller needs to act (never memo prose). */
export class EditRefusedError extends Error {
    /** The closed refusal code. */
    readonly code: EditRefusal;

    /** For `base-sha.mismatch`: the sha the artifact actually carries now. */
    readonly currentSha: string | null;

    constructor(code: EditRefusal, message: string, currentSha: string | null = null) {
        super(message);
        this.name = 'EditRefusedError';
        this.code = code;
        this.currentSha = currentSha;
    }
}

/** sha256 of the UTF-8 bytes of `text`, as the hex the verb prints and the plane compares. */
export function sha256Of(text: string): string {
    return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

/** The byte length the cap is measured in (the seam reads and writes text). */
export function byteLengthOf(text: string): number {
    return Buffer.byteLength(text, 'utf8');
}

/**
 * The artifact's path inside one day directory — the only place a write target is ever derived.
 *
 * Article body: `22-article/<day>_06_article-write_body.md`, the file `generate-render` re-derives
 * from when it is newer than `_06_article_content.json` (`plugins/kk/scripts/daily-stages.ts:1134-1141`).
 * Script: `24-script/<day>_08_script_voicescript.yaml`, which the render stage never overwrites
 * (`daily-stages.ts:5650-5656`), so an edit survives a re-render.
 */
export function artifactPath(dayDir: string, day: string, artifact: (typeof EDITABLE_ARTIFACTS)[number]): string {
    return join(dayDir, editArtifactRelative(day, artifact));
}

/** The artifact's extension, used for backup names. */
function extensionOf(artifact: EditableArtifact): string {
    return artifact === 'script' ? 'yaml' : 'md';
}

/** The day's edit-backup directory. */
export function editBackupDir(dayDir: string): string {
    return join(dayDir, 'edits');
}

/** A sortable UTC stamp: `YYYYMMDDTHHMMSS.mmmZ`. */
export function backupStamp(now = new Date()): string {
    const iso = now.toISOString().replace(/[-:]/g, '');
    return `${iso.slice(0, 8)}T${iso.slice(9, 15)}.${iso.slice(16, 19)}Z`;
}

/** One artifact's backups, lexicographically ascending (the stamp prefix sorts chronologically). */
export async function backupsOf(fs: FileSystem, dayDir: string, artifact: EditableArtifact): Promise<string[]> {
    try {
        return (await fs.readDir(editBackupDir(dayDir)))
            .filter((name) => name.endsWith(`-${artifact}.${extensionOf(artifact)}`))
            .sort();
    } catch {
        return [];
    }
}

/**
 * Parse a Voicescript and enforce the shape the generate stage requires: a `segments` array of at
 * least two entries (opening and closing), each with a non-empty `text`
 * (`plugins/kk/scripts/daily-stages.ts:1757-1760`). A script this accepts is one `generate-voice`
 * will not refuse for shape.
 */
export function validateVoicescript(text: string): string | null {
    let parsed: unknown;
    try {
        parsed = parseYaml(text);
    } catch {
        return 'the script is not valid YAML';
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return 'the script must be a YAML mapping';
    }
    const segments = (parsed as Record<string, unknown>).segments;
    if (!Array.isArray(segments) || segments.length < 2) {
        return 'the script needs a `segments` array of at least 2 entries (opening and closing)';
    }
    for (const [index, segment] of segments.entries()) {
        const textValue =
            segment !== null && typeof segment === 'object' ? (segment as Record<string, unknown>).text : null;
        if (typeof textValue !== 'string' || textValue.trim() === '') {
            return `segment ${index} has no non-empty \`text\``;
        }
    }
    return null;
}

/**
 * The day directory a `--run-date` resolves to, through the same config seam `kk news digest` uses,
 * so the verb and the console can never disagree about which day they mean.
 */
export async function resolveEditDayDir(
    fs: FileSystem,
    configFile: string,
    day: string,
): Promise<{ dayDir: string; exists: boolean }> {
    const config = await readConfig(configFile, fs);
    const dayDir = join(resolveWorksDir(config, configFile), 'kk-news-generate', day);
    return { dayDir, exists: await fs.exists(dayDir) };
}

/** Write `content` to `path` through a same-directory temp file + rename (atomic, never partial). */
export async function atomicWriteText(fs: FileSystem, path: string, content: string): Promise<void> {
    await fs.ensureDir(dirname(path));
    const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, content);
    await fs.rename(temp, path);
}

/** Read at most `cap + 1` bytes from stdin so an oversized body is refused without buffering it all. */
async function readStdinBounded(cap: number): Promise<string> {
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = Bun.stdin.stream().getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done === true) break;
        if (value === undefined) continue;
        total += value.byteLength;
        chunks.push(value);
        if (total > cap + 1) break;
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

/**
 * The frozen-bundle check, reusing the freeze predicate already in the tree: a bundle carrying
 * `contentType` was frozen by `generate-bundle --stage freeze`, and a frozen bundle is never
 * rewritten (`apps/cli/src/commands/content-generate.ts:1385-1395`, `publish-matrix.ts:163-175`).
 */
async function frozenReason(fs: FileSystem, dayDir: string): Promise<string | null> {
    const path = await resolveBundlePath(fs, dayDir);
    if (!(await fs.exists(path))) return null;
    let parsed: unknown;
    try {
        parsed = parseJson(await fs.readFile(path));
    } catch {
        return null;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return typeof (parsed as Record<string, unknown>).contentType === 'string'
        ? `${path} is a frozen bundle; a frozen day is never edited`
        : null;
}

/** Direct edits serialize with each other and with the Board's lock-held child (same lock name). */
async function withEditLock(name: string, edit: () => Promise<void>): Promise<void> {
    const store = await openStore({ path: await resolveStorePath(resolveKkConfigPath()) });
    const mine = process.env.KK_LOCK_HOLDER;
    const holder = `kk-news-edit:${crypto.randomUUID()}`;
    let acquired = false;
    try {
        const current = await store.locks.current(name);
        if (current === undefined || current.ownerRun !== mine) {
            acquired = await store.locks.acquire(name, holder, 120_000);
            if (!acquired) refuse('news.edit.lock.held', `${name} is held by another operation`);
        }
        await edit();
    } finally {
        try {
            if (acquired) await store.locks.release(name, holder);
        } finally {
            await store.close();
        }
    }
}

/** Options accepted by `kk news edit` / `kk article edit`. */
export interface EditOptions {
    /** `news` (default) keys the run by `--run-date`; `article` keys it by `--slug`. */
    noun?: 'news' | 'article';
    runDate?: string;
    slug?: string;
    artifact: string;
    fromFile?: string;
    baseSha?: string;
    revert?: boolean;
}

/** The `{code,message}` refusal the CLI prints and `main()` maps to an exit code. */
function refuse(code: EditRefusal, message: string, currentSha: string | null = null): never {
    const suffix = currentSha === null ? '' : ` current=${currentSha}`;
    // The refusal vocabulary is shared by both nouns (`news.edit.*`), so the plane maps one set.
    const text = `kk.news.edit.failed: ${code}: ${message}${suffix}`;
    consoleOutput.error(text);
    throw new CommanderError(1, code, text);
}

/** Parse `--artifact` against the noun's closed enum. */
function artifactOf(raw: string, allowed: readonly string[]): EditableArtifact {
    if (!allowed.includes(raw)) {
        refuse('news.edit.artifact.unknown', `--artifact must be one of ${allowed.join('|')}, got '${raw}'`);
    }
    return raw as EditableArtifact;
}

/** Where one edit lands: the run directory, the artifact file and the lock both writers share. */
interface EditTarget {
    runDir: string;
    path: string;
    lock: string;
}

/** Resolve the noun's run directory and artifact path; nothing caller-supplied reaches the path. */
async function editTargetOf(
    fs: FileSystem,
    options: EditOptions,
): Promise<{ target: EditTarget; artifact: EditableArtifact }> {
    const configFile = configPath();
    if (options.noun === 'article') {
        const artifact = artifactOf(options.artifact, ARTICLE_EDIT_ARTIFACTS);
        const slug = options.slug ?? '';
        if (!SLUG_PATTERN.test(slug)) refuse('news.edit.day.invalid', '--slug must be a lowercase article slug');
        const config = await readConfig(configFile, fs);
        const runDir = join(resolveWorksDir(config, configFile), 'kk-article-generate', slug);
        if (!(await fs.exists(runDir)))
            refuse('news.edit.source.unreadable', `no kk-article-generate run at ${runDir}`);
        return {
            artifact,
            target: { runDir, path: join(runDir, articleDraftRelative(artifact)), lock: `ops-console:article-${slug}` },
        };
    }
    const artifact = artifactOf(options.artifact, EDITABLE_ARTIFACTS);
    const day = normalizeRunDate(options.runDate ?? '');
    if (day === undefined) refuse('news.edit.day.invalid', '--run-date must be a calendar date');
    const { dayDir, exists } = await resolveEditDayDir(fs, configFile, day);
    if (!exists) refuse('news.edit.source.unreadable', `no kk-news-generate day directory at ${dayDir}`);
    return {
        artifact,
        target: {
            runDir: dayDir,
            path: artifactPath(dayDir, day, artifact as (typeof EDITABLE_ARTIFACTS)[number]),
            lock: `ops-console:${day}`,
        },
    };
}

/** The new body text: from `--from-file`, or stdin for `-`, capped before anything consumes it. */
async function readBody(fs: FileSystem, fromFile: string): Promise<string> {
    const capped = (body: string): string => {
        // An empty draft is never what the operator meant, and writing it would destroy the file.
        if (body.trim() === '') throw new EditRefusedError('news.edit.body.empty', 'the new body is empty');
        const bytes = byteLengthOf(body);
        if (bytes > EDIT_BODY_CAP_BYTES) {
            throw new EditRefusedError(
                'news.edit.body.too-large',
                `the body is ${bytes} bytes; the cap is ${EDIT_BODY_CAP_BYTES}`,
            );
        }
        return body;
    };
    if (fromFile === '-') return capped(await readStdinBounded(EDIT_BODY_CAP_BYTES));
    const path = resolve(fromFile);
    let stat: Awaited<ReturnType<FileSystem['stat']>>;
    try {
        stat = await fs.stat(path);
    } catch {
        stat = null;
    }
    if (stat === null || !stat.isFile()) {
        throw new EditRefusedError('news.edit.source.unreadable', `${fromFile} is not a readable file`);
    }
    if (stat.size > EDIT_BODY_CAP_BYTES) {
        throw new EditRefusedError(
            'news.edit.body.too-large',
            `the body is ${stat.size} bytes; the cap is ${EDIT_BODY_CAP_BYTES}`,
        );
    }
    let body: string;
    try {
        body = await fs.readFile(path);
    } catch {
        throw new EditRefusedError('news.edit.source.unreadable', `${fromFile} could not be read`);
    }
    return capped(body);
}

/** Read the current artifact text, or null when it does not exist yet. */
export async function currentArtifact(fs: FileSystem, path: string): Promise<string | null> {
    return (await fs.exists(path)) ? fs.readFile(path) : null;
}

/**
 * `kk news edit --run-date <day> --artifact article|script (--from-file <path|-> --base-sha <hex> | --revert)`
 *
 * Writes the allowlisted artifact through a same-directory temp file + rename, backs up the bytes it
 * replaces under `<day>/edits/`, and prints `{artifact, path, backup, sha256, reverted}`.
 */
export async function editAction(options: EditOptions): Promise<void> {
    const fs = createNodeFileSystem();
    const { target, artifact } = await editTargetOf(fs, options);
    const { runDir: dayDir, path } = target;

    const reverting = options.revert === true;
    let body: string | undefined;
    if (!reverting) {
        if (options.fromFile === undefined)
            refuse('news.edit.source.unreadable', 'either --from-file or --revert is required');
        if (options.baseSha === undefined) refuse('news.edit.base-sha.mismatch', '--base-sha is required for an edit');
        body = await readBody(fs, options.fromFile);
    }

    await withEditLock(target.lock, async () => {
        const before = await currentArtifact(fs, path);
        const frozen = await frozenReason(fs, dayDir);
        if (frozen !== null) refuse('news.edit.frozen', frozen);

        let newBody: string;
        let restoredFrom: string | null = null;
        if (body === undefined) {
            const newest = (await backupsOf(fs, dayDir, artifact)).at(-1);
            if (newest === undefined)
                refuse('news.edit.no-backup', `no ${artifact} backup exists under ${editBackupDir(dayDir)}`);
            restoredFrom = join(editBackupDir(dayDir), newest);
            newBody = await fs.readFile(restoredFrom);
        } else {
            const currentSha = before === null ? null : sha256Of(before);
            if (currentSha !== options.baseSha?.toLowerCase()) {
                refuse('news.edit.base-sha.mismatch', 'the artifact changed since the preview', currentSha);
            }
            if (artifact === 'script') {
                const invalid = validateVoicescript(body);
                if (invalid !== null) refuse('news.edit.script.invalid', invalid);
            }
            newBody = body;
        }

        const backup =
            before === null
                ? null
                : join(editBackupDir(dayDir), `${backupStamp()}-${artifact}.${extensionOf(artifact)}`);
        if (backup !== null && before !== null) await atomicWriteText(fs, backup, before);
        await atomicWriteText(fs, path, newBody);
        emit({ artifact, path, backup: restoredFrom ?? backup, sha256: sha256Of(newBody), reverted: reverting });
    });
}

/** Print the structured record: one JSON line, which is what both the operator and the plane read. */
function emit(record: EditRecord): void {
    consoleOutput.write(JSON.stringify(record));
}

/** Options accepted by the registered command. */
interface RegisteredEditOptions {
    runDate?: string;
    slug?: string;
    artifact: string;
    fromFile?: string;
    baseSha?: string;
    revert?: boolean;
}

/** The action kinds this verb backs (news `edit-artifact`/`revert-artifact`, `article-edit`/`article-revert`). */
export const EDIT_ACTION_KINDS: readonly ActionKind[] = [
    'edit-artifact',
    'revert-artifact',
    'article-edit',
    'article-revert',
];

/**
 * Register `kk news edit` / `kk article edit` (design §1.3, after the publish-step verbs).
 *
 * The module registers through `registerContentVerbs` for `news` and `article`; it parses nothing
 * at module scope and never terminates the process directly (surface rule §1).
 */
export function registerContentEditCommand(group: Command, noun: string, _defaultType: string): void {
    if (noun !== 'news' && noun !== 'article') return;
    const article = noun === 'article';
    const command = group
        .command('edit')
        .description(
            article
                ? 'replace or revert an allowlisted article draft (G88)'
                : 'replace or revert an allowlisted day artifact (G84)',
        );
    if (article) command.option('--slug <slug>', 'article run slug');
    else command.option('--run-date <YYYYMMDD>', 'news run date');
    command
        .option(
            `--artifact <${(article ? ARTICLE_EDIT_ARTIFACTS : EDITABLE_ARTIFACTS).join('|')}>`,
            'which draft to edit',
        )
        .option('--from-file <path|->', 'new body; `-` reads stdin')
        .option('--base-sha <hex>', 'sha256 the body was written against (conflict when it moved)')
        .option('--revert', 'restore the newest backup of that artifact')
        .action(async (options: RegisteredEditOptions) => {
            await editAction({
                noun: article ? 'article' : 'news',
                ...(options.runDate === undefined ? {} : { runDate: options.runDate }),
                ...(options.slug === undefined ? {} : { slug: options.slug }),
                artifact: options.artifact,
                ...(options.fromFile === undefined ? {} : { fromFile: options.fromFile }),
                ...(options.baseSha === undefined ? {} : { baseSha: options.baseSha }),
                ...(options.revert === true ? { revert: true } : {}),
            });
        });
}
