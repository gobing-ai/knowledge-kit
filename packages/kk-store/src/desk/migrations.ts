import type { KkMigration } from '../migrations';

/**
 * The kk-desk workbench schema (ADR-069, ADR-042).
 *
 * A SECOND SQLite file (`<works_dir>/kk-desk/desk.db`), never `.works/kk.db`: interactive editor and
 * chat churn must not share a write lock with the collector's ingestion store. Every table and index
 * is `desk_`-prefixed and journaled in `__kk_desk_migrations` (never the store's own names or
 * journal), so a later fold into `kk.db` (G869) collides on nothing. The DDL is frozen here rather
 * than derived from `defineTable` builders because desk.db is disposable workbench state with no
 * back-compat obligation — one `CREATE TABLE IF NOT EXISTS` per table is the whole contract.
 *
 * WHY the store package and not `apps/cli/src/desk/`: the repo's `raw-sql-only-in-kk-store` and
 * `ts-db-only-in-kk-store` rules (ADR-030) confine SQL and the ts-db adapter to this package, so
 * every app-side desk module reaches persistence through {@link openDeskStore}.
 */
export const DESK_MIGRATIONS: readonly KkMigration[] = [
    {
        id: '0001_desk_init',
        sql: `CREATE TABLE IF NOT EXISTS "desk_items" (
  "id" text PRIMARY KEY NOT NULL,
  "slug" text NOT NULL,
  "title" text NOT NULL DEFAULT '',
  "body" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'idea',
  "stage" text,
  "tags_json" text NOT NULL DEFAULT '[]',
  "cover_json" text,
  "voice_card_id" text,
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "desk_items_slug" ON "desk_items" ("slug");
CREATE TABLE IF NOT EXISTS "desk_productions" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL DEFAULT 'queued',
  "output_json" text,
  "error" text,
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "desk_productions_item" ON "desk_productions" ("item_id");
CREATE TABLE IF NOT EXISTS "desk_chat_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL,
  "role" text NOT NULL,
  "body" text NOT NULL,
  "patch_json" text,
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "desk_chat_messages_item" ON "desk_chat_messages" ("item_id");
CREATE TABLE IF NOT EXISTS "desk_metrics" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL DEFAULT '',
  "platform" text NOT NULL,
  "day" text NOT NULL,
  "views" integer NOT NULL DEFAULT 0,
  "likes" integer NOT NULL DEFAULT 0,
  "comments" integer NOT NULL DEFAULT 0,
  "shares" integer NOT NULL DEFAULT 0,
  "source" text NOT NULL DEFAULT 'manual',
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "desk_metrics_identity" ON "desk_metrics" ("platform", "item_id", "day");
CREATE TABLE IF NOT EXISTS "desk_undo_log" (
  "seq" integer PRIMARY KEY AUTOINCREMENT,
  "item_id" text NOT NULL,
  "field" text NOT NULL,
  "before_json" text,
  "after_json" text NOT NULL,
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "desk_undo_log_item" ON "desk_undo_log" ("item_id", "seq");
`,
    },
    {
        // 0495: the AI baseline the human edits are measured against (edit-ratio rule learning) and
        // the hashes of the last local export (tamper check / backup decision).
        id: '0002_desk_authoring',
        sql: `ALTER TABLE "desk_items" ADD COLUMN "ai_body" text;
ALTER TABLE "desk_items" ADD COLUMN "saved_hashes_json" text;
`,
    },
    {
        // 0501 (G862): opt-in script-storyboard productions. `mode` keeps the default article
        // pipeline untouched (every existing row reads 'article'), `characters` is the locked visual
        // sheet every shot prompt is prefixed with, and `shots_json` is the ordered shot list.
        id: '0003_desk_storyboard',
        sql: `ALTER TABLE "desk_productions" ADD COLUMN "mode" text NOT NULL DEFAULT 'article';
ALTER TABLE "desk_productions" ADD COLUMN "characters" text;
ALTER TABLE "desk_productions" ADD COLUMN "shots_json" text;
`,
    },
    {
        // 0503 (G863): imported social accounts and their posts. `(platform, external_id)` is the
        // dedupe identity, so re-importing a post is an upsert, never a duplicate row. `source`
        // separates cumulative imported counters from additive manual/CSV rows (see learn.ts).
        id: '0004_desk_accounts',
        sql: `CREATE TABLE IF NOT EXISTS "desk_accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "platform" text NOT NULL,
  "handle" text NOT NULL,
  "importer" text NOT NULL DEFAULT 'manual',
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "desk_accounts_identity" ON "desk_accounts" ("platform", "handle");
CREATE TABLE IF NOT EXISTS "desk_account_posts" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL,
  "platform" text NOT NULL,
  "external_id" text NOT NULL,
  "title" text NOT NULL DEFAULT '',
  "body" text NOT NULL DEFAULT '',
  "url" text,
  "published_at" text,
  "views" integer NOT NULL DEFAULT 0,
  "likes" integer NOT NULL DEFAULT 0,
  "comments" integer NOT NULL DEFAULT 0,
  "shares" integer NOT NULL DEFAULT 0,
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "desk_account_posts_identity" ON "desk_account_posts" ("platform", "external_id");
CREATE INDEX IF NOT EXISTS "desk_account_posts_account" ON "desk_account_posts" ("account_id");
`,
    },
    {
        // 0510 (G865): the multi-format, durable-Markdown columns (ADR-069 amendment).
        // `source_path`/`source_hash` bind a row to its canonical `desk-idea/v1` Markdown file under
        // `desk.root`; `output_type`/`template_id`/`refs_json` carry the format choice (0513);
        // `target_channels_json`/`scheduled_at`/`published_at` carry the publishing plan.
        id: '0005_desk_multiformat',
        sql: `ALTER TABLE "desk_items" ADD COLUMN "output_type" text NOT NULL DEFAULT 'article';
ALTER TABLE "desk_items" ADD COLUMN "template_id" text;
ALTER TABLE "desk_items" ADD COLUMN "source_path" text;
ALTER TABLE "desk_items" ADD COLUMN "source_hash" text;
ALTER TABLE "desk_items" ADD COLUMN "refs_json" text NOT NULL DEFAULT '[]';
ALTER TABLE "desk_items" ADD COLUMN "target_channels_json" text NOT NULL DEFAULT '[]';
ALTER TABLE "desk_items" ADD COLUMN "scheduled_at" text;
ALTER TABLE "desk_items" ADD COLUMN "published_at" text;
ALTER TABLE "desk_productions" ADD COLUMN "workflow_run_id" text;
CREATE INDEX IF NOT EXISTS "desk_items_source_path" ON "desk_items" ("source_path");
`,
    },
    {
        // G866 R4: `0005_desk_multiformat` already added `desk_productions.workflow_run_id`; the
        // async launch needs to resolve the production FROM a run id (the continue route's tracked-run
        // check), so this migration adds only that lookup index.
        id: '0006_desk_workflow_runs',
        sql: `CREATE INDEX IF NOT EXISTS "desk_productions_workflow_run" ON "desk_productions" ("workflow_run_id");
`,
    },
    {
        // 0561 R1: the legacy desk.db half of the same column (`0006_desk_post_comments` on kk.db),
        // so a standalone desk.db and a merged store converge on one schema.
        id: '0007_desk_post_comments',
        sql: `ALTER TABLE "desk_account_posts" ADD COLUMN "comments_json" text NOT NULL DEFAULT '[]';
`,
    },
];
