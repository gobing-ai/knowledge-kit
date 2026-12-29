import { VIDEO_RENDER_PROVIDERS } from '@gobing-ai/kk-core';
import { z } from 'zod';
import { canonicalPlatformId, isCanonicalPlatformId } from './channels';

/**
 * The kk-desk mutation surface — the ONLY shapes `/api/desk/*` accepts (ADR-069 R3/R12).
 *
 * Every POST body is parsed by one of these schemas before any handler sees it: a body with an
 * unknown key, a wrong type or a value outside its domain is refused with 400 and never reaches
 * the store. Path/command/vault style keys are structurally impossible here, which is what keeps
 * the action plane from becoming an arbitrary file or process API.
 */

/** Largest POST body the desk action plane reads. */
export const MAX_DESK_BODY_BYTES = 512 * 1024;

/**
 * One canonical platform id (G867 R1): a manifest-derived slug, with the legacy `wechat` alias
 * normalized to `wechatmp` so rows written before the manifests were canonical stay valid.
 */
export const DeskPlatformIdSchema = z
    .string()
    .min(1)
    .max(120)
    .refine((value) => isCanonicalPlatformId(value), {
        message: 'platform must be a canonical publish-plugin id (lowercase slug, e.g. wechatmp, xhs, x)',
    })
    .transform((value) => canonicalPlatformId(value));

/** Statuses an item may hold (the Pipeline column identity). */
export const DESK_ITEM_STATUSES = ['idea', 'drafting', 'review', 'ready', 'published', 'archived'] as const;

/** Production kinds the workbench can queue. */
export const DESK_PRODUCTION_KINDS = ['illustration', 'cover', 'draft', 'style-extract'] as const;

const Slugish = z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'Slug must contain only letters, digits, dots, underscores, or hyphens')
    .refine((value) => !value.includes('..'), 'Slug must not contain parent-directory traversal');
const Textish = z.string().max(200_000);

/** One `desk-idea/v1` reference: a `.works/kk.db` collect item, a URL, or another desk item. */
export const DeskRefSchema = z
    .object({
        kind: z.enum(['collect', 'url', 'item']),
        itemId: z.string().min(1).optional(),
        url: z.string().min(1).max(2048).optional(),
        title: z.string().max(500).optional(),
    })
    .strict();

/** The six `output_type` values the desk knows (mirrors `DESK_OUTPUT_TYPES`). */
export const DESK_OUTPUT_TYPES_SCHEMA = ['article', 'image', 'storyboard', 'song', 'podcast', 'video'] as const;

/** The `image` job branches an `outputType: 'image'` production understands. */
export const DeskImageJobSchema = z
    .object({
        kind: z.enum(['cover', 'illustration', 'cards', 'free']).default('cover'),
        prompt: z.string().min(1).max(4000).optional(),
        format: z.string().min(1).max(80).optional(),
        style: z.string().min(1).max(80).optional(),
        count: z.number().int().min(1).max(4).optional(),
    })
    .strict();

/** The item patch whitelist — mirrors `DeskItemPatch`, minus `slug` (identity is not patchable). */
export const DeskItemPatchSchema = z
    .object({
        title: z.string().max(500).optional(),
        body: Textish.optional(),
        status: z.enum(DESK_ITEM_STATUSES).optional(),
        stage: z.string().max(60).nullable().optional(),
        tags: z.array(z.string().min(1).max(60)).max(40).optional(),
        cover: z.record(z.string(), z.unknown()).nullable().optional(),
        voiceCardId: z.string().max(120).nullable().optional(),
        /** The chosen format and template (0513). */
        outputType: z.enum(DESK_OUTPUT_TYPES_SCHEMA).optional(),
        templateId: z.string().min(1).max(120).nullable().optional(),
        refs: z.array(DeskRefSchema).max(60).optional(),
        targetChannels: z.array(z.string().min(1).max(60)).max(30).optional(),
        scheduledAt: z.string().max(40).nullable().optional(),
        publishedAt: z.string().max(40).nullable().optional(),
    })
    .strict();

/** One `ops` mutation, discriminated by `op`. */
/** `ops rule.upsert` / `style.upsert` — create when no id is given, edit in place otherwise. */
export const DeskWritingRuleUpsertSchema = z
    .object({
        op: z.literal('rule.upsert'),
        id: z.string().min(1).max(120).optional(),
        text: z.string().min(1).max(2000),
        active: z.boolean(),
    })
    .strict();

/** `ops rule.delete` — remove one stored rule by id. */
export const DeskWritingRuleDeleteSchema = z
    .object({ op: z.literal('rule.delete'), id: z.string().min(1).max(120) })
    .strict();

/** `ops style.upsert` — create or edit one operator style card (shipped cards stay immutable). */
export const DeskStyleCardUpsertSchema = z
    .object({
        op: z.literal('style.upsert'),
        id: z.string().min(1).max(120).optional(),
        name: z.string().min(1).max(120),
        locale: z.enum(['zh-CN', 'en']),
        tone: z.string().min(1).max(200),
        directives: z.array(z.string().min(1).max(300)).max(20),
    })
    .strict();

/** `ops style.delete` — remove one operator style card by id. */
export const DeskStyleCardDeleteSchema = z
    .object({ op: z.literal('style.delete'), id: z.string().min(1).max(120) })
    .strict();

/**
 * The `ops` mutation union: every item/production/metric/rule/style operation the action plane
 * accepts, discriminated on `op` (each member is a strict object).
 */
export const DeskOpSchema = z.discriminatedUnion('op', [
    z
        .object({
            op: z.literal('item.create'),
            title: z.string().max(500).optional(),
            body: Textish.optional(),
            tags: z.array(z.string().min(1).max(60)).max(40).optional(),
            slug: Slugish.optional(),
            outputType: z.enum(DESK_OUTPUT_TYPES_SCHEMA).optional(),
            templateId: z.string().min(1).max(120).optional(),
            refs: z.array(DeskRefSchema).max(60).optional(),
            targetChannels: z.array(z.string().min(1).max(60)).max(30).optional(),
            scheduledAt: z.string().max(40).nullable().optional(),
        })
        .strict(),
    z.object({ op: z.literal('item.update'), id: z.string().min(1), patch: DeskItemPatchSchema }).strict(),
    z.object({ op: z.literal('item.delete'), id: z.string().min(1) }).strict(),
    z
        .object({
            op: z.literal('item.chat'),
            id: z.string().min(1),
            message: z.string().min(1).max(20_000),
            /** The passage the operator highlighted, when the turn is a surgical revision. */
            quote: z.string().max(20_000).optional(),
        })
        .strict(),
    z
        .object({
            op: z.literal('production.start'),
            id: z.string().min(1),
            kind: z.enum(DESK_PRODUCTION_KINDS),
        })
        .strict(),
    z
        .object({
            op: z.literal('metric.upsert'),
            itemId: z.string().min(1).optional(),
            platform: DeskPlatformIdSchema,
            day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            views: z.number().int().min(0).optional(),
            likes: z.number().int().min(0).optional(),
            comments: z.number().int().min(0).optional(),
            shares: z.number().int().min(0).optional(),
        })
        .strict(),
    DeskWritingRuleUpsertSchema,
    DeskWritingRuleDeleteSchema,
    DeskStyleCardUpsertSchema,
    DeskStyleCardDeleteSchema,
]);

/** `POST /api/desk/undo` — revert one field edit (the entry the UI shows, or the newest). */
export const DeskUndoSchema = z.object({ id: z.string().min(1), seq: z.number().int().positive().optional() }).strict();

/** `POST /api/desk/capture-url` — harvest a public URL into an idea. */
export const DeskCaptureUrlSchema = z
    .object({
        url: z.string().min(1).max(2048),
        title: z.string().max(500).optional(),
        outputType: z.enum(DESK_OUTPUT_TYPES_SCHEMA).optional(),
        templateId: z.string().min(1).max(120).optional(),
    })
    .strict();

/** `POST /api/desk/upload` — a base64 media upload bound to an item. */
export const DeskUploadSchema = z
    .object({
        id: z.string().min(1),
        name: z.string().min(1).max(200),
        kind: z.enum(['image', 'audio', 'text']),
        dataBase64: z.string().min(1),
    })
    .strict();

/** The largest pasted reference text the desk accepts (the prompt layer caps it again at 6000). */
export const VOICE_REFERENCE_MAX_INPUT = 50_000;

/** `POST /api/desk/produce` — start a plan-first production run. */
export const DeskProduceSchema = z
    .object({
        id: z.string().min(1),
        /** Style card id from the merged catalog; omitted means "no style layer". */
        styleId: z.string().min(1).max(120).optional(),
        /** Raw reference text the operator pasted as sample material. */
        reference: z.string().max(VOICE_REFERENCE_MAX_INPUT).optional(),
        /** Optional production mode; defaults to the item's own `output_type`. */
        mode: z.enum(['article', 'script-storyboard', 'image']).optional(),
        /** The `image` production job (only meaningful when `mode`/item type is `image`). */
        imageJob: DeskImageJobSchema.optional(),
        /** Target shot count when `mode` is `script-storyboard`. */
        shots: z.number().int().min(0).max(20).optional(),
        concurrency: z.number().int().min(1).max(3).optional(),
    })
    .strict();

/** `POST /api/desk/produce/regen` — regenerate the cover, one figure (`anchor`) or one storyboard shot (`index`). */
export const DeskRegenSchema = z
    .object({
        id: z.string().min(1),
        target: z.enum(['figure', 'shot', 'cover', 'asset']).default('figure'),
        /** The figure anchor (`target: 'figure'`). */
        anchor: z.string().min(1).max(200).optional(),
        /** The shot number (`target: 'shot'`). */
        index: z.number().int().positive().max(99).optional(),
        /** The rendered asset filename (`target: 'asset'`). */
        filename: z.string().min(1).max(200).optional(),
        /** Override prompt for a regenerated cover or asset (`target: 'cover' | 'asset'`). */
        prompt: z.string().min(1).max(4000).optional(),
        /** Preset overrides for a regenerated cover or asset (`target: 'cover' | 'asset'`). */
        format: z.string().min(1).max(80).optional(),
        style: z.string().min(1).max(80).optional(),
    })
    .strict();

/** `POST /api/desk/revise` — one scoped Studio chat turn. */
export const DeskReviseSchema = z
    .object({
        id: z.string().min(1),
        message: z.string().min(1).max(20_000),
        quote: z.string().max(20_000).optional(),
    })
    .strict();

/** `POST /api/desk/export` — write the local Markdown bundle. */
export const DeskExportSchema = z.object({ id: z.string().min(1) }).strict();

/** `POST /api/desk/produce/cancel` — cancel any running production for an item. */
export const DeskProduceCancelSchema = z.object({ id: z.string().min(1) }).strict();

/** `POST /api/desk/style/extract` — learn a style card from a public URL or pasted samples. */
export const DeskStyleExtractSchema = z
    .object({
        url: z.string().min(1).max(2048).optional(),
        samples: z.array(z.string().min(1).max(50_000)).max(5).optional(),
        locale: z.enum(['zh-CN', 'en']).optional(),
    })
    .strict();

/** `POST /api/desk/insights/import` — import the insights CSV. */
export const DeskInsightsImportSchema = z.object({ csv: z.string().min(1).max(200_000) }).strict();

/** `POST /api/desk/quality` — run the voice/quality/safety judges. */
export const DeskQualitySchema = z.object({ id: z.string().min(1) }).strict();

/** `POST /api/desk/runs/:runId/continue` — resume a paused Spur workflow run (G866 R5). */
export const DeskRunContinueSchema = z
    .object({
        /** The confirmation answer a `hitl.confirm` gate reads. */
        answer: z.enum(['yes', 'no', 'cancel']).optional(),
        /** Free-text answer for an input gate (the escalation contract). */
        answerText: z.string().min(1).max(4000).optional(),
    })
    .strict()
    .refine((payload) => payload.answer !== undefined || payload.answerText !== undefined, {
        message: 'an answer or an answerText is required to resume a run',
    });

/** `POST /api/desk/runs/:runId/retry` — resend only `effect: 'none'` failed publish targets (G87 R3). */
export const DeskRunRetrySchema = z.object({ target: z.string().min(1).max(120).optional() }).strict();

/** `POST /api/desk/freeze` — write the immutable publish bundle. */
export const DeskFreezeSchema = z
    .object({ id: z.string().min(1), locales: z.array(z.string().min(2).max(20)).max(6).optional() })
    .strict();

/** `POST /api/desk/publish` — launch the shared publish workflow (rehearsal unless a mode says otherwise). */
export const DeskPublishSchema = z
    .object({
        id: z.string().min(1),
        preset: z.string().min(1).max(80).optional(),
        channels: z.string().max(400).optional(),
        /** Rehearsal (`dummy`), draft, or live send; `live: true` stays the legacy live spelling. */
        mode: z.enum(['dummy', 'draft', 'live']).optional(),
        live: z.boolean().optional(),
    })
    .strict();

/** `POST /api/desk/generate` — launch the item's long-running generation workflow (G866 R4/R1 0559). */
export const DeskGenerateSchema = z
    .object({
        id: z.string().min(1),
        /** Strict per-format pre-launch parameters (`kk-music`, `kk-solo-podcast`, `kk-video-generate`). */
        params: z
            .object({
                format: z.string().min(1).max(60).optional(),
                theme: z.string().min(1).max(200).optional(),
                directions: z.number().int().min(1).max(6).optional(),
                deliveryProfile: z.string().min(1).max(60).optional(),
                dryRun: z.boolean().optional(),
                voiceProfile: z.string().min(1).max(120).optional(),
                language: z.enum(['zh-CN', 'en', 'ja']).optional(),
                targetDurationMin: z.number().int().min(1).max(90).optional(),
                briefFile: z.string().min(1).max(1000).optional(),
                runtimeFile: z.string().min(1).max(1000).optional(),
            })
            .strict()
            .optional(),
    })
    .strict();

/** `POST /api/desk/storyboard/promote-video` — materialize a `kk-video-generate` brief.yaml (0559 R1). */
export const DeskPromoteVideoSchema = z
    .object({
        id: z.string().min(1),
        audioPath: z.string().min(1).max(1000),
        format: z.enum(['editorial', 'avatar', 'hybrid-pip']).default('editorial'),
        style: z.enum(['neutral', 'daily-ai', 'salty-pilot']).default('neutral'),
        provider: z.enum(VIDEO_RENDER_PROVIDERS).optional(),
        allowEditorialFallback: z.boolean().optional(),
        createVideoItem: z.boolean().default(false),
    })
    .strict();

/** `POST /api/desk/accounts/connect` — register an account for sync. */
export const DeskAccountConnectSchema = z
    .object({
        platform: DeskPlatformIdSchema,
        handle: z.string().min(1).max(120),
        /** `bot-readback` (default) or server-configured `external-cli`. */
        importer: z.enum(['bot-readback', 'external-cli']).default('bot-readback'),
    })
    .strict();

/** `POST /api/desk/accounts/refresh` — sync one registered account now. */
export const DeskAccountRefreshSchema = z.object({ accountId: z.string().min(1) }).strict();

/** `POST /api/desk/accounts/extract-style` — feed an account's top posts into style extraction. */
export const DeskAccountExtractStyleSchema = z
    .object({ accountId: z.string().min(1), limit: z.number().int().min(1).max(20).optional() })
    .strict();

/** `POST /api/desk/readback` — replace `readback.json` sources, or Test Probe candidate sources only. */
export const DeskReadbackUpdateSchema = z
    .object({
        botProfiles: z.record(z.string().min(1).max(120), z.string().min(1).max(120)).optional(),
        plans: z.record(z.string().min(1).max(120), z.string().min(1).max(1000)).optional(),
        endpoints: z.record(z.string().min(1).max(120), z.string().min(1).max(2048)).optional(),
        /** Per-platform schedule cadence label (`readback.json` `cadence` map, display only). */
        cadence: z.record(z.string().min(1).max(120), z.string().min(1).max(60)).optional(),
        /** Answer the probe against the candidate sources without writing `readback.json`. */
        probeOnly: z.boolean().optional(),
        /** Narrow the probe to one platform; omitted probes every configured platform. */
        platform: DeskPlatformIdSchema.optional(),
    })
    .strict();

/** `POST /api/desk/insights/sync` — one account, or every connected account in a Bot Fetch run. */
export const DeskInsightsSyncSchema = z
    .object({
        all: z.boolean().optional(),
        platform: DeskPlatformIdSchema.optional(),
        handle: z.string().min(1).max(120).optional(),
    })
    .strict();

/** A parsed `ops` mutation. */
export type DeskOp = z.infer<typeof DeskOpSchema>;
