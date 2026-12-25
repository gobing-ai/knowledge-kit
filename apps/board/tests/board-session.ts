/**
 * Spur refuses uncredentialed `/api/*` calls (`server.auth.localApi: require`), so suites that serve a
 * real Board carry a throwaway operator token: {@link BOARD_AUTH_ENV} for the server, {@link boardFetch}
 * for direct calls, and {@link signIn} for the browser, which holds the session cookie an operator would.
 */
import { randomUUID } from 'node:crypto';
import type { BrowserContext } from 'playwright';

const TOKEN = randomUUID();

/** Server environment naming and holding the suite's own operator token. */
export const BOARD_AUTH_ENV = { SPUR_AUTH_TOKEN_ENV: 'KK_BOARD_TEST_TOKEN', KK_BOARD_TEST_TOKEN: TOKEN };

/** `fetch` with the suite's operator credential. */
export function boardFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${TOKEN}`);
    return fetch(url, { ...init, headers });
}

/** Exchange the token for Spur's session cookie at `server` and store it for each browser origin. */
export async function signIn(context: BrowserContext, server: string, origins: string[] = [server]): Promise<void> {
    const response = await fetch(`${server}/api/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: TOKEN }),
    });
    // Spur up to 0.4.78 has no session route and serves `/api/*` openly: there is nothing to sign in to.
    // The anonymous read keeps a moved route on a Spur that does enforce auth a loud failure.
    if (response.status === 404 && (await fetch(`${server}/api/project`)).ok) return;
    const [pair = ''] = (response.headers.get('set-cookie') ?? '').split(';');
    const at = pair.indexOf('=');
    if (response.status !== 204 || at < 1) throw new Error(`Board sign-in answered ${response.status}`);
    const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
    await context.addCookies(origins.map((url) => ({ name, value, url, httpOnly: true, sameSite: 'Strict' as const })));
}
