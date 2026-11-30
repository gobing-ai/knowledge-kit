/**
 * Durable channel console session (2026-11-26, operator decision: mirror `wechatmp-pub`'s 0371
 * storageState capture).
 *
 * WHY: the site console session does not survive our own launches. Measured 2026-11-26 — a
 * scanned login verified, `Default/Cookies` held two live `channels.weixin.qq.com` cookies, and two
 * to three minutes later the next launch refused readiness with the cookie rows gone. Every publish
 * therefore needed a fresh QR scan, and one scan bought a single row.
 *
 * The session artifact is a `storageState` snapshot beside the profile (`storage-state.json`):
 * captured right after an authenticated login, re-injected into every later context before the
 * first navigation. A missing snapshot is not an error — a profile that already carries a live
 * cookie store (the state before this change, and a fresh `login`) still works — but a corrupt one
 * is reported, never silently ignored.
 */
import { randomUUID } from 'node:crypto';
import type { BrowserLauncher } from '@gobing-ai/ts-browser-automation';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';
import type { BrowserContext, Page } from 'playwright';
import { BotError } from './bot';
import { chmod, createExclusiveFile } from './bot-fs';

/** Where the captured console session lives inside its profile directory. */
export function channelStorageStatePath(profileDir: string): string {
    return `${profileDir}/storage-state.json`;
}

/** How long the console gets to finish its post-auth `Set-Cookie` burst before the snapshot. */
export const DEFAULT_CHANNEL_STATE_SETTLE_MS = 3_000;

/**
 * What `Storage.clearDataForOrigin` removes when the caller names no subset (0465→0466 R5.1). The
 * browser-wide cache/cookie clears are deliberately absent: a scoped reset must never wipe another
 * site's session out of the same profile.
 */
export const DEFAULT_SCOPED_STORAGE_TYPES = 'cookies,local_storage,session_storage,cache_storage,service_workers';

interface SavedState {
    cookies?: Parameters<BrowserContext['addCookies']>[0];
    origins?: { origin?: string; localStorage?: { name: string; value: string }[] }[];
}

/** Reads the snapshot; `undefined` when absent, `throw`-free on a corrupt file (reported by caller). */
async function readSavedState(profileDir: string): Promise<{ state?: SavedState; corrupt: boolean }> {
    const fs = createNodeFileSystem();
    const file = channelStorageStatePath(profileDir);
    try {
        if (!(await fs.exists(file))) return { corrupt: false };
        return { state: JSON.parse(await fs.readFile(file)) as SavedState, corrupt: false };
    } catch {
        return { corrupt: true };
    }
}

/**
 * Capture the authenticated browser state without ever exposing a half-written file: the temporary
 * file sits beside the target so the final rename is atomic on the profile filesystem, and cleanup
 * is best-effort so it can never mask the storageState or rename failure.
 */
export async function persistChannelSessionState(
    context: { storageState(options: { path: string }): Promise<unknown> },
    profileDir: string,
): Promise<void> {
    const target = channelStorageStatePath(profileDir);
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

/**
 * Replays the saved cookies and origin storage into a fresh context. Expired saved cookies are
 * skipped (a stale snapshot must not shadow the profile's own newer cookies), and anything the
 * profile already holds wins, so this can never downgrade a live session.
 *
 * The page argument is used only for the localStorage replay: Playwright restores origin storage on
 * a page, and the console reads its token from there.
 */
export async function restoreChannelSessionState(
    context: BrowserContext,
    page: Page | undefined,
    profileDir: string,
): Promise<{ restored: boolean; skippedExpired: number; shadowed: number }> {
    const { state, corrupt } = await readSavedState(profileDir);
    if (corrupt) {
        throw new Error(`the channel saved session state is unreadable (${channelStorageStatePath(profileDir)})`);
    }
    const saved = state?.cookies ?? [];
    if (saved.length === 0) return { restored: false, skippedExpired: 0, shadowed: 0 };
    // A real Playwright context always exposes both; a test double may not, and a snapshot must never
    // turn that into a failure the caller misreads as an expired session.
    if (typeof context.cookies !== 'function' || typeof context.addCookies !== 'function') {
        return { restored: false, skippedExpired: 0, shadowed: 0 };
    }
    const nowSeconds = Date.now() / 1000;
    const current = await context.cookies().catch(() => []);
    const alive = saved.filter(
        (cookie) => cookie.expires === undefined || cookie.expires === -1 || cookie.expires > nowSeconds,
    );
    const skippedExpired = saved.length - alive.length;
    const held = new Set(current.map((cookie) => `${cookie.domain}|${cookie.name}`));
    const shadowed = alive.filter((cookie) => held.has(`${cookie.domain}|${cookie.name}`)).length;
    const inject = alive.filter((cookie) => !held.has(`${cookie.domain}|${cookie.name}`));
    if (inject.length > 0) await context.addCookies(inject);
    if (page !== undefined) {
        for (const entry of state?.origins ?? []) {
            if (entry.origin === undefined || (entry.localStorage ?? []).length === 0) continue;
            await page
                .evaluate(
                    ({ origin, items }: { origin: string; items: { name: string; value: string }[] }) => {
                        // Runs in the page: `window` is the browser's, not Bun's.
                        const page = globalThis as unknown as {
                            location: { origin: string };
                            localStorage: { setItem(name: string, value: string): void };
                        };
                        if (page.location.origin !== origin) return;
                        for (const item of items) page.localStorage.setItem(item.name, item.value);
                    },
                    { origin: entry.origin, items: entry.localStorage ?? [] },
                )
                .catch(() => undefined);
        }
    }
    return { restored: inject.length > 0, skippedExpired, shadowed };
}

/**
 * A launcher that re-injects the saved session into every context it opens, before the caller
 * navigates. Both the publish flow and `runProfileCli` go through this, so the preflight, the
 * publish window and the CLI `check` all see one session; a profile with no snapshot is untouched.
 */
export function stateRestoringLauncher(base: BrowserLauncher): BrowserLauncher {
    return {
        async launch(request) {
            const context = await base.launch(request);
            try {
                // A launcher's context is a real Playwright context; `pages()` is read defensively so
                // a test double without it still exercises the restore path.
                const pages = typeof context.pages === 'function' ? context.pages() : [];
                const page = pages[0];
                const outcome = await restoreChannelSessionState(context, page, request.profileDir);
                if (outcome.skippedExpired > 0 || outcome.shadowed > 0) {
                    // Bounded, name-free: the operator sees WHY the snapshot was not replayed whole.
                    echoError(
                        `channel session: replayed ${outcome.restored ? 'a' : 'no'} saved session (${outcome.skippedExpired} expired, ${outcome.shadowed} shadowed by the profile)`,
                    );
                }
            } catch (error: unknown) {
                await Promise.resolve()
                    .then(() => context.close())
                    .catch(() => undefined);
                throw error;
            }
            return context;
        },
    };
}

/** Minimal CDP session surface a scoped clear needs (Playwright's `CDPSession` satisfies it). */
interface CdpSessionLike {
    send(method: string, params?: Record<string, unknown>): Promise<unknown>;
    detach?(): Promise<void>;
}

/** One scoped reset: an origin's storage, one cookie, or both (0466 R5.1). */
export interface ScopedStateClearRequest {
    /** Origin (`scheme://host[:port]`) whose storage is cleared. Query/path are refused as a scope. */
    origin?: string;
    /** `Storage.clearDataForOrigin` subset; default {@link DEFAULT_SCOPED_STORAGE_TYPES}. */
    storageTypes?: string;
    /**
     * One cookie to delete. `name` is required and `domain` or `url` must accompany it: without a
     * scope CDP would match the name across every site in the profile.
     */
    cookie?: { name: string; domain?: string; path?: string; url?: string };
}

/** What a scoped reset actually acted on. */
export interface ScopedStateClearResult {
    /** Normalized origin whose storage was cleared. */
    clearedOrigin?: string;
    /** Cookie name that was deleted. */
    clearedCookie?: string;
}

/** Origin-only URL normalization: a path, query or credential is not a scoped-reset scope. */
function normalizeClearOrigin(value: string): string {
    let parsed: URL;
    try {
        parsed = new URL(value.trim());
    } catch {
        throw new BotError('usage', 'origin must be an absolute http(s) origin (scheme://host[:port])');
    }
    if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.username !== '' ||
        parsed.password !== ''
    ) {
        throw new BotError('usage', 'origin must be an absolute http(s) origin (scheme://host[:port])');
    }
    if (parsed.origin !== value.trim().replace(/\/$/, '')) {
        throw new BotError('usage', 'origin must be an absolute http(s) origin (scheme://host[:port])');
    }
    return parsed.origin;
}

/** Open one CDP session for the page a scoped clear drives; a non-CDP double is a `browser` failure. */
async function openScopedClearSession(context: BrowserContext, page: Page): Promise<CdpSessionLike> {
    const candidate = context as unknown as { newCDPSession?: (target: Page) => Promise<CdpSessionLike> };
    if (typeof candidate.newCDPSession !== 'function') {
        throw new BotError('browser', 'scoped state clearing needs a CDP-capable browser context');
    }
    try {
        return await candidate.newCDPSession(page);
    } catch {
        throw new BotError('browser', 'could not open a CDP session to clear scoped browser state');
    }
}

/**
 * Clear ONE origin's storage and/or ONE cookie instead of the whole profile jar (0466 R5.1).
 *
 * The verbs are `Storage.clearDataForOrigin` and `Network.deleteCookies` only: the browser-wide
 * `Network.clearBrowserCookies` / `Network.clearBrowserCache` are deliberately never sent, because
 * clearing a single site must not sign the operator out of the others sharing the profile. The
 * caller names the scope; an unscoped request is a usage error rather than a silent full reset.
 * `cdp.detach()` always runs, so a throw never leaves a session attached to the page.
 */
export async function clearScopedBrowserState(
    context: BrowserContext,
    scope: ScopedStateClearRequest,
): Promise<ScopedStateClearResult> {
    if (scope.origin === undefined && scope.cookie === undefined) {
        throw new BotError(
            'usage',
            'scoped state clearing needs an origin or a cookie — a whole-profile reset is never exposed here',
        );
    }
    const origin = scope.origin === undefined ? undefined : normalizeClearOrigin(scope.origin);
    if (scope.cookie !== undefined) {
        if (typeof scope.cookie.name !== 'string' || scope.cookie.name.trim() === '') {
            throw new BotError('usage', 'cookie.name must be a non-empty string');
        }
        // Name alone matches the cookie on every site the profile holds: require a scope.
        if (scope.cookie.domain === undefined && scope.cookie.url === undefined) {
            throw new BotError('usage', 'a cookie clear needs a domain or a url, never a bare name');
        }
    }
    const pages = typeof context.pages === 'function' ? context.pages() : [];
    const page = pages[0] ?? (await context.newPage());
    const cdp = await openScopedClearSession(context, page);
    try {
        if (origin !== undefined) {
            await cdp.send('Storage.clearDataForOrigin', {
                origin,
                storageTypes: scope.storageTypes ?? DEFAULT_SCOPED_STORAGE_TYPES,
            });
        }
        if (scope.cookie !== undefined) {
            await cdp.send('Network.deleteCookies', {
                name: scope.cookie.name,
                ...(scope.cookie.domain === undefined ? {} : { domain: scope.cookie.domain }),
                ...(scope.cookie.path === undefined ? {} : { path: scope.cookie.path }),
                ...(scope.cookie.url === undefined ? {} : { url: scope.cookie.url }),
            });
        }
    } finally {
        await cdp.detach?.().catch(() => undefined);
    }
    return {
        ...(origin === undefined ? {} : { clearedOrigin: origin }),
        ...(scope.cookie === undefined ? {} : { clearedCookie: scope.cookie.name }),
    };
}
