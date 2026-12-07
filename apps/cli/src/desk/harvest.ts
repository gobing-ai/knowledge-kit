import { lookup } from 'node:dns/promises';
import { validateInboxUrl } from '../board/wiki-actions';

/** Default DNS resolver for the SSRF guard: resolves all A/AAAA records for a host. */
export async function resolvePublicHostAddresses(host: string): Promise<string[]> {
    const records = await lookup(host, { all: true });
    return records.map((entry) => entry.address);
}

/**
 * URL harvesting for kk-desk (ADR-069 R12): SSRF-safe outbound fetch with a size, time and redirect
 * budget.
 *
 * The private-target policy is the wiki inbox's `validateInboxUrl`, reused rather than re-derived —
 * one SSRF rule for every kk URL intake. What this module adds is the part the inbox did not need:
 * every REDIRECT hop is re-validated, because a public host is free to point at 169.254.169.254.
 */

/** Bytes of decoded text a harvest may return before it is truncated. */
export const DESK_HARVEST_MAX_BYTES = 2 * 1024 * 1024;
/** Wall-clock budget for one harvest, redirects included. */
export const DESK_HARVEST_TIMEOUT_MS = 15_000;
/** Redirect hops followed before the harvest fails. */
export const DESK_HARVEST_MAX_REDIRECTS = 3;

/** Injectable seams — tests never touch DNS or the network. */
export interface HarvestDeps {
    /** DNS resolver used by the SSRF guard; the Board passes `resolveHostAddresses`. */
    resolveDns?: (host: string) => Promise<string[]>;
    /** fetch implementation; defaults to the global. */
    fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

/** One harvested page, already reduced to text. */
export interface HarvestResult {
    /** The final URL after redirects (each hop SSRF-checked). */
    url: string;
    contentType: string;
    text: string;
    bytes: number;
    truncated: boolean;
}

/**
 * Validate a URL against the public-target policy, returning the normalized URL.
 *
 * @param rawUrl - the candidate URL.
 * @param resolveDns - resolver for the A/AAAA check; omitted means literal-host checks only.
 * @throws when the scheme is not http(s) or the host resolves to a private/loopback address.
 */
export async function assertPublicUrl(
    rawUrl: string,
    resolveDns?: (host: string) => Promise<string[]>,
): Promise<string> {
    const check = await validateInboxUrl(rawUrl, resolveDns);
    if (!check.ok) throw new Error(`kk.desk.url.blocked: ${check.error}`);
    return check.url;
}

/** Reduce an HTML document to readable text: drop script/style bodies, then tags, then collapse blanks. */
export function htmlToText(html: string): string {
    return (
        html
            .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
            .replace(/<!--[\s\S]*?-->/g, ' ')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|section|article|h[1-6]|li|tr)>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/[ \t]+/g, ' ')
            // A stripped tag leaves a space next to the newline it produced; drop it so a paragraph
            // break never renders as an indented line.
            .replace(/[ \t]*\n[ \t]*/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
    );
}

/**
 * Fetch a public URL as text under a size, time and redirect budget.
 *
 * Redirects are followed MANUALLY: each `Location` is re-validated by {@link assertPublicUrl}
 * before the next request, so a redirect cannot smuggle the fetch past the SSRF policy.
 *
 * @param rawUrl - the candidate URL.
 * @param deps - resolver and fetch seams.
 */
export async function harvestPublicUrl(rawUrl: string, deps: HarvestDeps = {}): Promise<HarvestResult> {
    // The bare `fetch` reference (never a call) is the repo's sanctioned seam default: the call site
    // goes through `fetchImpl`, so `no-direct-fetch` keeps outbound HTTP behind an injectable seam.
    const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> = deps.fetchImpl ?? fetch;
    let current = await assertPublicUrl(rawUrl, deps.resolveDns);
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), DESK_HARVEST_TIMEOUT_MS);
    try {
        for (let hop = 0; hop <= DESK_HARVEST_MAX_REDIRECTS; hop += 1) {
            const response = await fetchImpl(current, {
                redirect: 'manual',
                signal: controller.signal,
                headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9' },
            });
            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('location');
                if (location === null) throw new Error(`kk.desk.url.redirect: ${current} sent no Location`);
                if (hop === DESK_HARVEST_MAX_REDIRECTS) {
                    throw new Error(`kk.desk.url.redirect: more than ${DESK_HARVEST_MAX_REDIRECTS} hops`);
                }
                current = await assertPublicUrl(new URL(location, current).toString(), deps.resolveDns);
                continue;
            }
            if (!response.ok) throw new Error(`kk.desk.url.status: ${current} answered ${response.status}`);
            const contentType = response.headers.get('content-type') ?? '';
            const raw = await readCapped(response, DESK_HARVEST_MAX_BYTES);
            const decoded = decodeBytes(raw.bytes, contentType);
            const text = contentType.includes('html') ? htmlToText(decoded) : decoded.trim();
            return { url: current, contentType, text, bytes: raw.bytes.length, truncated: raw.truncated };
        }
        throw new Error(`kk.desk.url.redirect: more than ${DESK_HARVEST_MAX_REDIRECTS} hops`);
    } finally {
        clearTimeout(deadline);
    }
}

/** Character set named by a `content-type` header, defaulting to UTF-8. */
function charsetOf(contentType: string): string {
    const match = /charset=([^;]+)/i.exec(contentType);
    const charset = match?.[1]?.trim().toLowerCase();
    return charset === undefined || charset === '' ? 'utf-8' : charset;
}

/** Decode harvested bytes with the declared charset, falling back to UTF-8 when the label is unknown. */
function decodeBytes(bytes: Uint8Array, contentType: string): string {
    const label = charsetOf(contentType) as ConstructorParameters<typeof TextDecoder>[0];
    try {
        return new TextDecoder(label, { fatal: false }).decode(bytes);
    } catch {
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
}

async function readCapped(response: Response, maxBytes: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
    if (response.body === null) return { bytes: new Uint8Array(0), truncated: false };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value === undefined) continue;
        const remaining = maxBytes - total;
        if (value.byteLength >= remaining) {
            chunks.push(value.subarray(0, remaining));
            total = maxBytes;
            truncated = true;
            await reader.cancel();
            break;
        }
        chunks.push(value);
        total += value.byteLength;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return { bytes, truncated };
}
