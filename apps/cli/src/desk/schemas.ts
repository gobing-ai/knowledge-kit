import { z } from 'zod';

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

/** Statuses an item may hold (the Pipeline column identity). */
export const DESK_ITEM_STATUSES = ['idea', 'drafting', 'review', 'ready', 'published', 'archived'] as const;

/** Production kinds the workbench can queue. */
export const DESK_PRODUCTION_KINDS = ['illustration', 'cover', 'draft', 'style-extract'] as const;

const Slugish = z.string().min(1).max(120);
const Textish = z.string().max(200_000);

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
    })
    .strict();

/** One `ops` mutation, discriminated by `op`. */
export const DeskOpSchema = z.discriminatedUnion('op', [
    z
        .object({
            op: z.literal('item.create'),
            title: z.string().max(500).optional(),
            body: Textish.optional(),
            tags: z.array(z.string().min(1).max(60)).max(40).optional(),
            slug: Slugish.optional(),
        })
        .strict(),
    z.object({ op: z.literal('item.update'), id: z.string().min(1), patch: DeskItemPatchSchema }).strict(),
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
            platform: z.enum(['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual']),
            day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            views: z.number().int().min(0).optional(),
            likes: z.number().int().min(0).optional(),
            comments: z.number().int().min(0).optional(),
            shares: z.number().int().min(0).optional(),
        })
        .strict(),
]);

/** `POST /api/desk/undo` — revert one field edit (the entry the UI shows, or the newest). */
export const DeskUndoSchema = z.object({ id: z.string().min(1), seq: z.number().int().positive().optional() }).strict();

/** `POST /api/desk/capture-url` — harvest a public URL into an idea. */
export const DeskCaptureUrlSchema = z
    .object({ url: z.string().min(1).max(2048), title: z.string().max(500).optional() })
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

/** A parsed `ops` mutation. */
export type DeskOp = z.infer<typeof DeskOpSchema>;
