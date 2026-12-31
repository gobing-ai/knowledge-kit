import type { ResearchDetail, ResearchPage, ResearchStatus, ResearchSummary } from '../contracts';
import { boardBasePath, type FetchLike } from '../shared/api';

/** Options for {@link createResearchClient}. */
export interface ResearchClientOptions {
    boardOrigin: string;
    pathname?: string;
    fetchImpl?: FetchLike;
}

/** Result of submitting a new research request via `POST /api/research/requests`. */
export interface ResearchSubmitResult {
    ok: boolean;
    status: number;
    summary?: ResearchSummary;
    code?: string;
    message?: string;
}

/** Client for the `kk-research` module API, preserving any gateway project prefix. */
export interface ResearchClient {
    baseUrl: string;
    listRequests: (input?: {
        q?: string;
        status?: ResearchStatus | '';
        cursor?: string | null;
        signal?: AbortSignal;
    }) => Promise<ResearchPage>;
    getRequest: (id: string, signal?: AbortSignal) => Promise<ResearchDetail>;
    submitRequest: (input: { requestId: string; question: string }) => Promise<ResearchSubmitResult>;
}

/** Whether a research status has reached a terminal state and polling should stop. */
export function isTerminalResearchStatus(status: ResearchStatus): boolean {
    return status === 'complete' || status === 'failed' || status === 'incomplete';
}

/** Allow only absolute HTTP(S) links without embedded credentials. */
export function isSafeWebUrl(raw: string | null): boolean {
    if (raw === null || raw.trim() === '') return false;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
        return parsed.username === '' && parsed.password === '';
    } catch {
        return false;
    }
}

/** Build a same-origin client for `/api/modules/kk-research/api/research`. */
export function createResearchClient(options: ResearchClientOptions): ResearchClient {
    const origin = new URL(options.boardOrigin).origin;
    const prefix = boardBasePath(options.pathname ?? '');
    const baseUrl = `${origin}${prefix}/api/modules/kk-research/api/research`;
    const doFetch: FetchLike = options.fetchImpl ?? fetch;

    async function listRequests(
        input: { q?: string; status?: ResearchStatus | ''; cursor?: string | null; signal?: AbortSignal } = {},
    ): Promise<ResearchPage> {
        const params = new URLSearchParams();
        if (input.q !== undefined && input.q.trim() !== '') params.set('q', input.q.trim());
        if (input.status !== undefined && input.status !== '') params.set('status', input.status);
        if (input.cursor !== undefined && input.cursor !== null && input.cursor !== '') {
            params.set('cursor', input.cursor);
        }
        const qs = params.toString();
        const url = `${baseUrl}/requests${qs === '' ? '' : `?${qs}`}`;
        const response = await doFetch(url, {
            headers: { accept: 'application/json' },
            ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
        if (!response.ok) {
            throw new Error(`Failed to load research history (${response.status}).`);
        }
        return (await response.json()) as ResearchPage;
    }

    async function getRequest(id: string, signal?: AbortSignal): Promise<ResearchDetail> {
        const url = `${baseUrl}/requests/${encodeURIComponent(id)}`;
        const response = await doFetch(url, {
            headers: { accept: 'application/json' },
            ...(signal === undefined ? {} : { signal }),
        });
        if (!response.ok) {
            throw new Error(`Failed to load research request (${response.status}).`);
        }
        return (await response.json()) as ResearchDetail;
    }

    async function submitRequest(input: { requestId: string; question: string }): Promise<ResearchSubmitResult> {
        const url = `${baseUrl}/requests`;
        const response = await doFetch(url, {
            method: 'POST',
            headers: {
                accept: 'application/json',
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                requestId: input.requestId,
                question: input.question,
            }),
        });
        const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        if (response.status === 200 || response.status === 202) {
            return {
                ok: true,
                status: response.status,
                summary: body as unknown as ResearchSummary,
            };
        }
        return {
            ok: false,
            status: response.status,
            code: typeof body?.code === 'string' ? body.code : 'research.submit.failed',
            message:
                typeof body?.message === 'string' ? body.message : `Request failed with status ${response.status}.`,
        };
    }

    return {
        baseUrl,
        listRequests,
        getRequest,
        submitRequest,
    };
}
