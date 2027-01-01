import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { createPool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface LegacyPlanRow {
  id: string;
  user_id: string;
  note_id: string | null;
  kind: string;
  title: string;
  description: string | null;
  priority: number;
  status: string;
  all_day: boolean;
  start_at: Date | string | null;
  end_at: Date | string | null;
  due_at: Date | string | null;
  tags: string[];
  created_at: Date | string;
  updated_at: Date | string;
}

async function migrateLegacySchema(client: pg.PoolClient) {
  const legacyNotesCheck = await client.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'notes'
       AND column_name = 'title'`
  );

  if (!legacyNotesCheck.rowCount) {
    return;
  }

  console.log("Legacy schema detected; migrating notes and plans to shared items...");

  await client.query(`
    CREATE TABLE IF NOT EXISTS items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await client.query(`
    INSERT INTO items (id, user_id, title, body, created_at, updated_at)
    SELECT id, user_id, title, content, created_at, updated_at
    FROM notes
    ON CONFLICT (id) DO NOTHING
  `);

  await client.query(`ALTER TABLE notes RENAME TO notes_legacy`);

  await client.query(`
    CREATE TABLE notes (
      item_id UUID PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tags TEXT[] NOT NULL DEFAULT '{}',
      is_pinned BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await client.query(`
    INSERT INTO notes (item_id, user_id, tags, is_pinned, created_at, updated_at)
    SELECT id, user_id, tags, is_pinned, created_at, updated_at
    FROM notes_legacy
    ON CONFLICT (item_id) DO NOTHING
  `);

  const plansTableCheck = await client.query(
    `SELECT 1
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'plans'`
  );

  if (plansTableCheck.rowCount) {
    const planNoteIdCheck = await client.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'plans'
         AND column_name = 'note_id'`
    );
    const hasNoteId = Boolean(planNoteIdCheck.rowCount);

    await client.query(`ALTER TABLE plans RENAME TO plans_legacy`);

    await client.query(`
      CREATE TABLE plans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('task', 'event')),
        priority SMALLINT NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4),
        status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
        all_day BOOLEAN NOT NULL DEFAULT false,
        start_at TIMESTAMPTZ,
        end_at TIMESTAMPTZ,
        due_at TIMESTAMPTZ,
        tags TEXT[] NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CHECK (end_at IS NULL OR start_at IS NULL OR end_at >= start_at),
        CHECK (kind <> 'event' OR start_at IS NOT NULL)
      );
    `);

    const noteIdExpr = hasNoteId ? "note_id" : "NULL::uuid AS note_id";
    const legacyPlans = await client.query<LegacyPlanRow>(
      `SELECT id, user_id, ${noteIdExpr}, kind, title, description, priority, status,
              all_day, start_at, end_at, due_at, tags, created_at, updated_at
       FROM plans_legacy`
    );

    for (const plan of legacyPlans.rows) {
      let itemId: string | null = null;

      if (plan.note_id) {
        const existingItem = await client.query<{ id: string }>(
          `SELECT id FROM items WHERE id = $1`,
          [plan.note_id]
        );
        if (existingItem.rowCount) {
          itemId = existingItem.rows[0].id;
        }
      }

      if (!itemId) {
        const insertedItem = await client.query<{ id: string }>(
          `INSERT INTO items (user_id, title, body, created_at, updated_at)
           VALUES ($1, $2, COALESCE($3, ''), $4, $5)
           RETURNING id`,
          [plan.user_id, plan.title, plan.description, plan.created_at, plan.updated_at]
        );
        itemId = insertedItem.rows[0].id;
      }

      await client.query(
        `INSERT INTO plans (
           id, item_id, user_id, kind, priority, status,
           all_day, start_at, end_at, due_at, tags, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          plan.id,
          itemId,
          plan.user_id,
          plan.kind,
          plan.priority,
          plan.status,
          plan.all_day,
          plan.start_at,
          plan.end_at,
          plan.due_at,
          plan.tags,
          plan.created_at,
          plan.updated_at,
        ]
      );
    }

    await client.query(`DROP TABLE plans_legacy`);
  }

  await client.query(`DROP TABLE notes_legacy`);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");

  const sql = await readFile(path.join(__dirname, "schema.sql"), "utf8");
  const pool = createPool(databaseUrl);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await migrateLegacySchema(client);
    await client.query(sql);
    await client.query("COMMIT");
    console.log("Migration completed.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
