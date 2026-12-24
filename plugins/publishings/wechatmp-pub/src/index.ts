import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { type Content, ContentSchema, type Result, ResultSchema } from '@gobing-ai/kk-core';
import {
    FakeFileCliTransport,
    type PublishTransport,
    type PublishTransportPayload,
    resolveBrowserProfileDir,
} from '@gobing-ai/publish-harness';
import type { ChannelBrowserConfig } from '@gobing-ai/publish-harness/browser';
import {
    chmod,
    createExclusiveFile,
    kkBrowserLauncher,
    refuseOnLoginPage,
    runProfileCli,
    saveVerifiedSession,
    waitUntil,
} from '@gobing-ai/publish-harness/browser';
import {
    type BrowserLauncher,
    BrowserProfileMissingError,
    openPersistentBrowser,
} from '@gobing-ai/ts-browser-automation';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';
import type { BrowserContext, Cookie, Page } from 'playwright';
import { markdownToWechatHtml, readDraftBaseline, runMode } from './flow';
import {
    CONSOLE_HOME_FRAGMENT,
    CONSOLE_URL,
    readConsoleToken,
    resolveWechatmpOperation,
    TARGET,
    validateModeInput,
    WECHATMP_OPERATIONS,
} from './modes';
import {
    type OpenConsole,
    type OpenedConsole,
    POLL_MS,
    STEP_TIMEOUT_MS,
    sanitizeSessionEvidence,
    wrapPlaywrightContext,
} from './page';

/**
 * The wechatmp publish CHANNEL (ADR-029, ADR-026): one plugin, four mode `operations`.
 *
 * This module owns what is channel-level — the profile dir, the session preflight (ADR-026: the
 * preflight plus the draft default ARE the automation guard, so no ADR-025 cap is ported), the
 * ADR-029 operation dispatch and pre-browser validation, the browser launch seam and the
 * `Content → Result` mapping. The modes themselves (entry, artifacts, selectors, save/publish flow)
 * live in `./modes`, `./flow` and `./enrich`.
 */

export const CHANNEL = TARGET;
export type { ModeInput, WechatmpOperation } from './modes';
export type { OpenConsole, OpenedConsole, WechatLocator, WechatPage } from './page';
export { wrapPlaywrightPage } from './page';
export { CONSOLE_URL, markdownToWechatHtml, runMode, WECHATMP_OPERATIONS };

/** Console readiness deadline: the headless-visit scale, not the 180s interactive login wait. */
const CONSOLE_READY_TIMEOUT_MS = 30_000;
/** Interactive QR-scan wait, shared by the CLI's `login` verb and the programmatic entry (0216). */
export const LOGIN_TIMEOUT_MS = 180_000;
/** Post-auth settle before the storage-state snapshot: the console finishes its Set-Cookies here. */
const POST_AUTH_SETTLE_MS = 10_000;
/** Settle before the save click: the editor must have registered the paste before it can be saved. */
const SUBMIT_SETTLE_MS = 1_500;
/** The observed-draft-signal window after a save click (the pre-ADR-029 toast deadline was 15s). */
const DRAFT_SIGNAL_TIMEOUT_MS = 15_000;
/** The save click is retried — the console can drop one that lands while the editor is settling. */
const SUBMIT_ATTEMPTS = 2;

/** The reserved delivery evidence `apps/cli/src/itc-publish.ts` reads: no content reached the channel yet. */
function noEffect(): { itcDelivery: { schemaVersion: 1; effect: 'none' } } {
    return { itcDelivery: { schemaVersion: 1, effect: 'none' } };
}

function fail(error: string): Result {
    return ResultSchema.parse({ ok: false, target: TARGET, error: sanitizeSessionEvidence(error) });
}

/**
 * A refusal before this run composed or submitted anything (driver/operation/validation/session).
 * Without the marker the send loop records the failure as `effect: unknown`, which makes a bounded
 * `--retry` refuse it forever — the 2026-11-12 daily window lost every channel this way.
 */
function refuse(error: string): Result {
    return ResultSchema.parse({
        ok: false,
        target: TARGET,
        error: sanitizeSessionEvidence(error),
        metadata: noEffect(),
    });
}

/** Console home readiness: an authenticated route carries the session token (discovery §1/§9-W9). */
export function isConsoleReady(page: { url(): string }): boolean {
    return readConsoleToken(page.url()) !== undefined || page.url().includes(CONSOLE_HOME_FRAGMENT);
}

/**
 * The recorded login signal for this channel (ADR-026): an authenticated session lands on
 * `/cgi-bin/home`. Body text is unusable — `登录` also appears on a live console, which
 * false-negatived a successful login (W9) — so the URL is the only safe read.
 */
export function isWechatLoggedIn(page: { url(): string }): boolean {
    return page.url().includes(CONSOLE_HOME_FRAGMENT);
}

/**
 * A live session leaves the site root for `/cgi-bin/home`; a signed-out one stays there on the QR code
 * or on a login path. Provisional: the redirect is recorded for live sessions, the signed-out URL is not.
 */
export function isWechatLoginPage(url: string): boolean {
    if (!URL.canParse(url)) return false;
    const { origin, pathname } = new URL(url);
    return origin === new URL(CONSOLE_URL).origin && (pathname === '/' || /login/i.test(pathname));
}

export type SessionCheck = (profileDir: string) => Promise<void>;

/** Cookies captured at login time — mp.weixin.qq.com grant cookies do not survive a Chromium restart
 * (the store drops them despite 4-day expiries), but the server session does, so we re-inject. */
export function storageStatePath(profileDir: string): string {
    return `${profileDir}/storage-state.json`;
}

/**
 * Persist a positively authenticated browser state without exposing a partially-written state
 * file to the next launch. The temporary file stays beside the target so the final rename is
 * atomic on the profile filesystem; cleanup is deliberately best-effort and never masks the
 * storageState/rename error.
 */
export async function persistWechatSessionState(
    context: { storageState(options: { path: string }): Promise<unknown> },
    profileDir: string,
): Promise<void> {
    const target = storageStatePath(profileDir);
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
    const fs = createNodeFileSystem();
    let reserved = false;
    try {
        createExclusiveFile(temporary);
        reserved = true;
        await context.storageState({ path: temporary });
        chmod(temporary, 0o600);
        await fs.rename(temporary, target);
    } finally {
        if (reserved) {
            await Promise.resolve()
                .then(() => fs.deleteFile(temporary))
                .catch(() => undefined);
        }
    }
}

/** Headless session preflight: throws (incl. BrowserProfileMissingError) when the profile cannot drive the console.
 * 0216: `headless: false` probes headed only and `timeoutMs` overrides the ready deadline. */
export async function checkWechatSession(
    profileDir: string,
    opts: { headless?: boolean; timeoutMs?: number } = {},
): Promise<void> {
    const { page, context } = await openWithState(profileDir, opts.headless ?? true);
    const deadline = Date.now() + (opts.timeoutMs ?? CONSOLE_READY_TIMEOUT_MS);
    try {
        await pollLogin(page, opts.timeoutMs);
        await saveVerifiedSession(wechatSessionConfig, { context, page, profileDir }, deadline - Date.now());
    } finally {
        await context.close();
    }
}

async function pollLogin(page: Page, timeoutMs?: number): Promise<void> {
    const deadline = timeoutMs ?? CONSOLE_READY_TIMEOUT_MS;
    const isReady = refuseOnLoginPage(isConsoleReady, deadline, isWechatLoginPage);
    const ready = await waitUntil(() => isReady(page), deadline, 1000);
    if (ready) return;
    throw new Error(
        `Authentication was not confirmed within ${deadline}ms — the saved session state has ` +
            'likely expired: re-run `bun src/profile-check.ts login` to sign in again.',
    );
}

/** Headed one-time login through the shared profile CLI: open the console, wait for the QR scan to
 *  land on `/cgi-bin/home`, let the console finish its post-auth Set-Cookies, then capture the
 *  durable storageState file — mp.weixin.qq.com grant cookies do not survive a Chromium restart, so
 *  the saved state (not the profile cookie store) is the session artifact the publish flow
 *  re-injects. A programmatic entry over the same `runProfileCli` path the CLI uses (0371), kept
 *  because the publish flow and tests call it; it throws on refusal where the CLI returns a code. */
export async function openWechatLogin(opts: { profileDir: string; timeoutMs?: number }): Promise<void> {
    const argv = ['login', '--profile', opts.profileDir];
    if (opts.timeoutMs !== undefined) argv.push('--timeout', String(Math.round(opts.timeoutMs)));
    const lines: string[] = [];
    const code = await runProfileCli(wechatSessionConfig, argv, {
        launcher: wechatBrowserLauncher,
        stdout: (line) => void lines.push(line),
    });
    if (code === 0) return;
    const failure = lines.find((line) => line.includes('profile login failed: '));
    throw new Error(
        failure === undefined ? 'wechatmp login failed' : failure.replace(/^.*profile login failed: /, '').trim(),
    );
}

/** Launch, inject the saved login cookies, and land on the console (or `url`). Caller owns closing the context. */
async function openWithState(
    profileDir: string,
    headless: boolean,
    url: string = CONSOLE_URL,
): Promise<{ page: Page; context: BrowserContext }> {
    const context = await openPersistentBrowser({ profileDir, headless, launcher: kkBrowserLauncher });
    try {
        const page = context.pages()[0] ?? (await context.newPage());
        await restoreWechatSessionState(context, page, profileDir);
        await page.goto(url);
        return { page, context };
    } catch (error: unknown) {
        await context.close();
        throw error;
    }
}

/**
 * Identity of one cookie inside a browser store: the trio the browser itself keys on. Values are
 * never compared, printed or returned — only used as the payload of an `addCookies` call.
 */
function cookieIdentity(cookie: { name: string; domain?: string; path?: string }): string {
    return `${cookie.domain ?? ''}\u0000${cookie.path ?? '/'}\u0000${cookie.name}`;
}

/** `true` while the browser would still send it (Playwright reports a session cookie as `expires: -1`). */
function isLiveCookie(cookie: { expires?: number }, nowMs: number): boolean {
    return cookie.expires === undefined || cookie.expires <= 0 || cookie.expires * 1000 > nowMs;
}

/**
 * What a restore may actually inject (0436 R2, AC2). The saved `storage-state.json` is a fallback
 * for what the profile's own store LOST, never an override of what it still holds:
 *
 * 1. a saved cookie the profile still holds live is dropped — the 2026-11-24 measurement was
 *    exactly this shape (state dated 11-23 17:33, profile `wxuin` fresh from a 21:03 sign-in), and
 *    replaying the older snapshot over the live one is what made every later `check` refuse a
 *    session the browser actually had;
 * 2. a saved cookie that has itself expired is dropped — it can only produce a signed-out console;
 * 3. everything else is injected, which is the reason the file exists: mp.weixin.qq.com grant
 *    cookies do not survive a Chromium restart although the store keeps the session id.
 *
 * Counts come back so the operator gets one bounded line; names and values never do.
 */
export function selectRestoreCookies(
    saved: readonly Cookie[],
    profile: readonly Cookie[],
    nowMs: number = Date.now(),
): { inject: Cookie[]; shadowed: number; expired: number } {
    const live = new Set(profile.filter((cookie) => isLiveCookie(cookie, nowMs)).map(cookieIdentity));
    const inject: Cookie[] = [];
    let shadowed = 0;
    let expired = 0;
    for (const cookie of saved) {
        if (!isLiveCookie(cookie, nowMs)) {
            expired += 1;
            continue;
        }
        if (live.has(cookieIdentity(cookie))) {
            shadowed += 1;
            continue;
        }
        inject.push(cookie);
    }
    return { inject, shadowed, expired };
}

/**
 * Re-inject the durable login captured at login time onto a freshly launched context. A missing or
 * corrupt `storage-state.json` refuses with `BrowserProfileMissingError` — nothing is fabricated.
 *
 * `addCookies` alone is NOT the session: the captured state also carries localStorage for
 * mp.weixin.qq.com (its `origins` half), and discarding it lands the console on its login page even
 * though every cookie was accepted — observed live 2026-10-05, where `check` reported OK while the
 * flow sat on a QR page. Replay each origin's storage before the caller navigates.
 *
 * 0436 R2: only the cookies {@link selectRestoreCookies} selects are replayed, so a state file older
 * than the profile's own cookies can no longer mask a fresh console session. An unreadable jar is
 * treated as empty — the saved state is then the only source, which is the pre-0436 behaviour.
 */
export async function restoreWechatSessionState(
    context: BrowserContext,
    page: Page,
    profileDir: string,
): Promise<void> {
    const stateFile = storageStatePath(profileDir);
    let state:
        | { cookies?: Cookie[]; origins?: { origin?: string; localStorage?: { name: string; value: string }[] }[] }
        | undefined;
    try {
        state = JSON.parse(await createNodeFileSystem().readFile(stateFile));
    } catch {
        state = undefined; // absent or corrupt session state — reported below
    }
    const cookies = state?.cookies;
    if (!cookies || cookies.length === 0) {
        throw new BrowserProfileMissingError(
            `no saved console session state (${stateFile}) — run \`bun src/profile-check.ts login\` once`,
        );
    }
    const profileCookies = await context.cookies().catch(() => [] as Cookie[]);
    const selection = selectRestoreCookies(cookies, profileCookies);
    if (selection.shadowed > 0 || selection.expired > 0) {
        // Bounded and name-free: the operator sees WHY the snapshot was not replayed in full.
        echoError(
            `wechatmp-pub: kept ${selection.shadowed} session cookie(s) from the profile itself and skipped ` +
                `${selection.expired} expired saved cookie(s) — the saved state is older than this profile`,
        );
    }
    if (selection.inject.length > 0) await context.addCookies(selection.inject);
    for (const entry of state?.origins ?? []) {
        const items = entry.localStorage ?? [];
        if (entry.origin === undefined || entry.origin.length === 0 || items.length === 0) continue;
        await page.goto(entry.origin).catch(() => undefined);
        await page
            .evaluate(
                // A string expression, not a callback: this plugin's tsconfig has no DOM lib.
                '(pairs) => { for (const pair of pairs) { window.localStorage.setItem(pair.name, pair.value); } }',
                items,
            )
            .catch(() => undefined);
    }
}

/**
 * This channel's launcher: upstream's persistent-profile opener driven by kk's stealth launcher
 * (the same seam the publish flow opens with), so one launch path serves the flow and the CLI.
 */
export const wechatBrowserLauncher: BrowserLauncher = {
    launch: (request) =>
        openPersistentBrowser({
            profileDir: request.profileDir,
            headless: request.headless,
            launcher: kkBrowserLauncher,
        }),
};

/**
 * The channel's shared profile-session config (0371): `login` and `open` run through
 * `runProfileCli`, and the hooks are what keep the durable storage-state artifact alive on that
 * path — capture on the page the readiness predicate accepted, re-inject before `open` navigates.
 */
export const wechatSessionConfig: ChannelBrowserConfig = {
    channel: CHANNEL,
    homeUrl: CONSOLE_URL,
    loginTimeoutMs: LOGIN_TIMEOUT_MS,
    isAuthenticated: (page) => isConsoleReady(page),
    isLoginPage: isWechatLoginPage,
    sessionState: {
        onAuthenticated: async ({ context, page, profileDir }) => {
            // Settle first: let the console finish its post-auth Set-Cookies before the snapshot.
            await page.waitForTimeout(POST_AUTH_SETTLE_MS);
            try {
                await persistWechatSessionState(context, profileDir);
            } catch {
                // Storage-state errors can contain cookie values. Keep the operator surface
                // actionable without relaying an exception that may include session material.
                throw new Error('wechatmp authenticated session snapshot failed');
            }
        },
        onOpen: ({ context, page, profileDir }) => restoreWechatSessionState(context, page, profileDir),
    },
};

/**
 * Default launcher: the console home wrapped as the `OpenConsole` seam (entry page + the sibling
 * pages a creation-type click opens). Headless works end-to-end for the draft flow (probed
 * 2026-09-29), so no window is popped — the preflight is what keeps a sessionless run from even
 * trying.
 */
export async function defaultOpenConsole(profileDir: string): Promise<OpenedConsole> {
    // Headless is the unattended default (ADR-026). `WECHATMP_HEADLESS=false` is the operator repro
    // switch: the 音频 upload dialog's progress text is rendered by the console, and a headed pass is
    // the only way to see what it actually shows when the upload never reads 100% (2026-11-23).
    const { page, context } = await openWithState(profileDir, process.env.WECHATMP_HEADLESS !== 'false');
    return {
        ...wrapPlaywrightContext(context, page),
        persistSession: () => persistWechatSessionState(context, profileDir),
    };
}

type BrowserDriverName = 'script' | 'agent';

export interface WechatmpTransportOptions {
    /** ADR-029 dispatch: the console modes need the Playwright script driver. */
    driver?: BrowserDriverName;
    openPage?: OpenConsole;
    checkSession?: SessionCheck;
    /** Deadline for the console to read ready after launch (default 30s). */
    consoleReadyTimeoutMs?: number;
    stepTimeoutMs?: number;
    /** Re-poll interval for observed-signal waits (default 500ms); tests pass 0-5ms. */
    pollMs?: number;
    submitSettleMs?: number;
    /** How long an observed draft signal is waited for after a save click (default 15s). */
    draftTimeoutMs?: number;
    submitAttempts?: number;
}

export class WechatmpBrowserTransport implements PublishTransport {
    readonly kind = 'browser';
    readonly driver: BrowserDriverName;
    private readonly openPage: OpenConsole;
    private readonly checkSession: SessionCheck;
    private readonly consoleReadyTimeoutMs: number;
    private readonly stepTimeoutMs: number;
    private readonly pollMs: number;
    private readonly submitSettleMs: number;
    private readonly draftTimeoutMs: number;
    private readonly submitAttempts: number;

    constructor(options: WechatmpTransportOptions = {}) {
        this.driver = options.driver ?? 'script';
        this.openPage = options.openPage ?? defaultOpenConsole;
        this.checkSession = options.checkSession ?? ((profileDir) => checkWechatSession(profileDir));
        this.consoleReadyTimeoutMs = options.consoleReadyTimeoutMs ?? CONSOLE_READY_TIMEOUT_MS;
        this.stepTimeoutMs = options.stepTimeoutMs ?? STEP_TIMEOUT_MS;
        this.pollMs = options.pollMs ?? POLL_MS;
        this.submitSettleMs = options.submitSettleMs ?? SUBMIT_SETTLE_MS;
        this.draftTimeoutMs = options.draftTimeoutMs ?? DRAFT_SIGNAL_TIMEOUT_MS;
        this.submitAttempts = options.submitAttempts ?? SUBMIT_ATTEMPTS;
    }

    /**
     * Publish through the console. Everything decidable without a browser is decided first (driver,
     * operation, artifacts, field limits, publishStatus, session), so an impossible or misrouted run
     * never opens — let alone touches — a real console.
     */
    async publish(payload: PublishTransportPayload): Promise<Result> {
        const { content, options } = payload;
        if (this.driver !== 'script') {
            return refuse(
                `unsupported driver '${this.driver}' for ${TARGET}: the console modes (${WECHATMP_OPERATIONS.join(', ')}) require the script driver (Playwright setInputFiles)`,
            );
        }
        // ADR-029 dispatch: an undeclared operation is refused by name before a browser is launched
        // or a profile is resolved, so a misrouted run cannot open a session it will not use.
        const requested = resolveWechatmpOperation(options, content);
        if (requested.error !== undefined) return refuse(requested.error);

        // Mode validation: a missing artifact (which the 视频/播客 media modal would otherwise hide
        // the save bar for), an over-limit field or an unknown publishStatus all fail here.
        const validation = await validateModeInput(requested.operation, content);
        if (validation.error !== undefined) return refuse(validation.error);

        const profileDir = resolveBrowserProfileDir(TARGET, process.env.WECHATMP_PROFILE_DIR);
        const publishStatus = content.metadata?.publishStatus === 'public' ? 'public' : 'draft';

        // ADR-026 rail: a headless preflight refuses a sessionless run fast, so no console visit is
        // ever attempted with a dead session (and the draft default is this channel's guard).
        try {
            await this.checkSession(profileDir);
        } catch (error: unknown) {
            const why =
                error instanceof BrowserProfileMissingError
                    ? 'no saved console profile — log in once via `bun src/profile-check.ts login`'
                    : `console session preflight failed (${error instanceof Error ? error.message : String(error)})`;
            // Non-blocking contract (mirrors xhs-pub): a sessionless run refuses fast and stays
            // draftless — it must never open a login wall inside an unattended run.
            return refuse(`${TARGET}-pub: ${why}`);
        }

        let opened: OpenedConsole;
        try {
            opened = await this.openPage(profileDir);
        } catch (error: unknown) {
            return refuse(error instanceof Error ? error.message : String(error));
        }
        let result: Result;
        try {
            const ready = await waitUntil(
                () => Promise.resolve(isConsoleReady(opened.page)),
                this.consoleReadyTimeoutMs,
            );
            if (!ready) {
                result = fail(
                    `no authenticated ${TARGET} console within ${this.consoleReadyTimeoutMs}ms — the preflight passed but the console did not report a session route (profile ${profileDir})`,
                );
            } else {
                // The 草稿箱 baseline is read before the editor opens: MP auto-saves continuously, so a
                // row that already carried a stamp says nothing about this run's save (discovery §5.1).
                const title = typeof content.title === 'string' ? content.title.trim() : '';
                const draftBaseline =
                    publishStatus === 'draft' ? await readDraftBaseline(opened.page, title) : { stamp: null };

                result = await runMode(validation.input, {
                    entry: opened.page,
                    pages: opened.pages,
                    newPage: opened.newPage,
                    content,
                    publishStatus,
                    profileDir,
                    driver: this.driver,
                    stepTimeoutMs: this.stepTimeoutMs,
                    pollMs: this.pollMs,
                    submitSettleMs: this.submitSettleMs,
                    draftTimeoutMs: this.draftTimeoutMs,
                    submitAttempts: this.submitAttempts,
                    draftBaseline,
                });
            }
        } catch (error: unknown) {
            result = fail(error instanceof Error ? error.message : String(error));
        } finally {
            if (opened.persistSession !== undefined) {
                try {
                    // A positive authenticated route is the only evidence that rotating state is
                    // safe to persist. Read-only preflight uses openWithState directly and never
                    // receives this callback.
                    if (isConsoleReady(opened.page)) await opened.persistSession();
                } catch {
                    // Storage-state errors can contain cookie values; the publication result is
                    // already determined and must survive this best-effort session refresh.
                    echoError('wechatmp-pub: authenticated session snapshot failed; publication result preserved');
                }
            }
            try {
                await opened.close();
            } catch {
                // Context shutdown is not publication evidence. Never turn an already determined
                // Result into a retryable throw, and never relay browser diagnostics verbatim.
                echoError('wechatmp-pub: browser context close failed; publication result preserved');
            }
        }
        return result;
    }
}

export function getPublishTransport(driver: BrowserDriverName = 'script'): PublishTransport {
    if (process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT === 'fake') return new FakeFileCliTransport();
    return new WechatmpBrowserTransport({ driver });
}

/**
 * `--in`/`--out` IO. A top-level `options` object in the input file is forwarded, which is how a
 * caller selects the ADR-029 operation (`options.operation`) without touching `Content`.
 */
export async function processPublishIO(inPath: string, outPath: string, transport?: PublishTransport): Promise<void> {
    const fs = createNodeFileSystem();
    const raw = JSON.parse(await fs.readFile(inPath)) as Record<string, unknown>;
    const content: Content = ContentSchema.parse(raw);
    const provided = raw.options;
    const options =
        provided !== undefined && typeof provided === 'object' && provided !== null && !Array.isArray(provided)
            ? { target: TARGET, ...(provided as Record<string, unknown>) }
            : { target: TARGET };
    const result = await (transport ?? getPublishTransport()).publish({ content, options });
    await fs.writeFile(outPath, JSON.stringify(ResultSchema.parse(result), null, 2));
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
    const { values } = parseArgs({
        argv,
        options: {
            in: { type: 'string' },
            out: { type: 'string' },
        },
    });
    if (!values.in || !values.out) {
        echoError('Missing required arguments: --in <content.json> --out <result.json>');
        return 1;
    }
    try {
        await processPublishIO(values.in, values.out);
        return 0;
    } catch (error: unknown) {
        echoError(`wechatmp-pub failed: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
