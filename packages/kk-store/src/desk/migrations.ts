import type { KkMigration } from '../migrations';

/**
 * The kk-desk workbench schema (ADR-069, ADR-042).
 *
 * A SECOND SQLite file (`<works_dir>/kk-desk/desk.db`), never `.works/kk.db`: interactive editor and
 * chat churn must not share a write lock with the collector's ingestion store. The DDL is frozen
 * here rather than derived from `defineTable` builders because desk.db is disposable workbench
 * state with no back-compat obligation — one `CREATE TABLE IF NOT EXISTS` per table is the whole
 * contract.
 *
 * WHY the store package and not `apps/cli/src/desk/`: the repo's `raw-sql-only-in-kk-store` and
 * `ts-db-only-in-kk-store` rules (ADR-030) confine SQL and the ts-db adapter to this package, so
 * every app-side desk module reaches persistence through {@link openDeskStore}.
 */
export const DESK_MIGRATIONS: readonly KkMigration[] = [
    {
        id: '0001_desk_init',
        sql: `CREATE TABLE IF NOT EXISTS "items" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "items_slug" ON "items" ("slug");
CREATE TABLE IF NOT EXISTS "productions" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL DEFAULT 'queued',
  "output_json" text,
  "error" text,
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "productions_item" ON "productions" ("item_id");
CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "item_id" text NOT NULL,
  "role" text NOT NULL,
  "body" text NOT NULL,
  "patch_json" text,
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "chat_messages_item" ON "chat_messages" ("item_id");
CREATE TABLE IF NOT EXISTS "metrics" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "metrics_identity" ON "metrics" ("platform", "item_id", "day");
CREATE TABLE IF NOT EXISTS "undo_log" (
  "seq" integer PRIMARY KEY AUTOINCREMENT,
  "item_id" text NOT NULL,
  "field" text NOT NULL,
  "before_json" text,
  "after_json" text NOT NULL,
  "created_at" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "undo_log_item" ON "undo_log" ("item_id", "seq");
`,
    },
    {
        // 0495: the AI baseline the human edits are measured against (edit-ratio rule learning) and
        // the hashes of the last local export (tamper check / backup decision).
        id: '0002_desk_authoring',
        sql: `ALTER TABLE "items" ADD COLUMN "ai_body" text;
ALTER TABLE "items" ADD COLUMN "saved_hashes_json" text;
`,
    },
    {
        // 0501 (G862): opt-in script-storyboard productions. `mode` keeps the default article
        // pipeline untouched (every existing row reads 'article'), `characters` is the locked visual
        // sheet every shot prompt is prefixed with, and `shots_json` is the ordered shot list.
        id: '0003_desk_storyboard',
        sql: `ALTER TABLE "productions" ADD COLUMN "mode" text NOT NULL DEFAULT 'article';
ALTER TABLE "productions" ADD COLUMN "characters" text;
ALTER TABLE "productions" ADD COLUMN "shots_json" text;
`,
    },
    {
        // 0503 (G863): imported social accounts and their posts. `(platform, external_id)` is the
        // dedupe identity, so re-importing a post is an upsert, never a duplicate row. `source`
        // separates cumulative imported counters from additive manual/CSV rows (see learn.ts).
        id: '0004_desk_accounts',
        sql: `CREATE TABLE IF NOT EXISTS "accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "platform" text NOT NULL,
  "handle" text NOT NULL,
  "importer" text NOT NULL DEFAULT 'manual',
  "created_at" integer NOT NULL DEFAULT 0,
  "updated_at" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "accounts_identity" ON "accounts" ("platform", "handle");
CREATE TABLE IF NOT EXISTS "account_posts" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "account_posts_identity" ON "account_posts" ("platform", "external_id");
CREATE INDEX IF NOT EXISTS "account_posts_account" ON "account_posts" ("account_id");
`,
    },
];
