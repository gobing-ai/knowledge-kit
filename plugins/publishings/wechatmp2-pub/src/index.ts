import { parseArgs } from 'node:util';
import { type Content, ContentSchema, type Result, ResultSchema } from '@gobing-ai/kk-core';
import {
    FakeFileCliTransport,
    type PublishTransport,
    type PublishTransportPayload,
    resolveBrowserProfileDir,
} from '@gobing-ai/publish-harness';
import { waitUntil } from '@gobing-ai/publish-harness/browser';
import { BrowserProfileMissingError } from '@gobing-ai/ts-browser-automation';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';
import {
    checkWechatSession,
    defaultOpenConsole,
    isConsoleReady,
    type OpenConsole,
    type OpenedConsole,
    type WechatmpTransportOptions,
} from '@gobing-ai/wechatmp-pub';
import { readDraftBaseline } from '@gobing-ai/wechatmp-pub/flow';
import {
    TARGET as PROFILE_TARGET,
    resolveWechatmpOperation,
    validateModeInput,
    WECHATMP_OPERATIONS,
} from '@gobing-ai/wechatmp-pub/modes';
import { POLL_MS, STEP_TIMEOUT_MS, sanitizeSessionEvidence } from '@gobing-ai/wechatmp-pub/page';
import { PLUGIN_TARGET, runModeV2 } from './flow';

export const CHANNEL = PLUGIN_TARGET;

const CONSOLE_READY_TIMEOUT_MS = 30_000;
const SUBMIT_SETTLE_MS = 1_500;
const DRAFT_SIGNAL_TIMEOUT_MS = 15_000;
const SUBMIT_ATTEMPTS = 2;

function refuse(error: string): Result {
    return ResultSchema.parse({
        ok: false,
        target: PLUGIN_TARGET,
        error: sanitizeSessionEvidence(error),
        metadata: { itcDelivery: { schemaVersion: 1, effect: 'none' } },
    });
}

function fail(error: string): Result {
    return ResultSchema.parse({ ok: false, target: PLUGIN_TARGET, error: sanitizeSessionEvidence(error) });
}

type BrowserDriverName = 'script' | 'agent';

export class Wechatmp2BrowserTransport implements PublishTransport {
    readonly kind = 'browser';
    readonly driver: BrowserDriverName;
    private readonly openPage: OpenConsole;
    private readonly checkSession: (profileDir: string) => Promise<void>;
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

    async publish(payload: PublishTransportPayload): Promise<Result> {
        const { content, options } = payload;
        if (this.driver !== 'script') {
            return refuse(
                `unsupported driver '${this.driver}' for ${PLUGIN_TARGET}: the console modes (${WECHATMP_OPERATIONS.join(', ')}) require the script driver (Playwright setInputFiles)`,
            );
        }

        const requested = resolveWechatmpOperation(options, content);
        if (requested.error !== undefined) return refuse(requested.error);

        const validation = await validateModeInput(requested.operation, content);
        if (validation.error !== undefined) return refuse(validation.error);

        const profileDir = resolveBrowserProfileDir(PROFILE_TARGET, process.env.WECHATMP_PROFILE_DIR);
        const publishStatus = content.metadata?.publishStatus === 'public' ? 'public' : 'draft';

        try {
            await this.checkSession(profileDir);
        } catch (error: unknown) {
            const why =
                error instanceof BrowserProfileMissingError
                    ? 'no saved console profile — log in once via `bun src/profile-check.ts login`'
                    : `console session preflight failed (${error instanceof Error ? error.message : String(error)})`;
            return refuse(`${PLUGIN_TARGET}: ${why}`);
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
                    `no authenticated ${PLUGIN_TARGET} console within ${this.consoleReadyTimeoutMs}ms — the preflight passed but the console did not report a session route (profile ${profileDir})`,
                );
            } else {
                const title = typeof content.title === 'string' ? content.title.trim() : '';
                const draftBaseline =
                    publishStatus === 'draft' ? await readDraftBaseline(opened.page, title) : { stamp: null };

                result = await runModeV2(validation.input, {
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
                    if (isConsoleReady(opened.page)) await opened.persistSession();
                } catch {
                    echoError(`${PLUGIN_TARGET}: authenticated session snapshot failed; publication result preserved`);
                }
            }
            try {
                await opened.close();
            } catch {
                echoError(`${PLUGIN_TARGET}: browser context close failed; publication result preserved`);
            }
        }
        return result;
    }
}

export function getPublishTransport(driver: BrowserDriverName = 'script'): PublishTransport {
    if (process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT === 'fake') return new FakeFileCliTransport();
    return new Wechatmp2BrowserTransport({ driver });
}

export async function processPublishIO(inPath: string, outPath: string, transport?: PublishTransport): Promise<void> {
    const fs = createNodeFileSystem();
    const raw = JSON.parse(await fs.readFile(inPath)) as Record<string, unknown>;
    const content: Content = ContentSchema.parse(raw);
    const provided = raw.options;
    const options =
        provided !== undefined && typeof provided === 'object' && provided !== null && !Array.isArray(provided)
            ? { target: PLUGIN_TARGET, ...(provided as Record<string, unknown>) }
            : { target: PLUGIN_TARGET };
    const result = await (transport ?? getPublishTransport()).publish({ content, options });
    await fs.writeFile(outPath, JSON.stringify(ResultSchema.parse(result), null, 2));
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
    const { values } = parseArgs({
        args: argv,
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
        echoError(`${PLUGIN_TARGET} failed: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
