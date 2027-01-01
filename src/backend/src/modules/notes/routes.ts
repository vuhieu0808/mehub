import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const createNoteSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(100000),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  isPinned: z.boolean().default(false),
});

const patchNoteSchema = createNoteSchema.partial();

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const listNotesQuerySchema = z.object({
  q: z.string().optional(),
  tag: z.string().optional(),
});

interface ItemRow {
  id: string;
  title: string;
  body: string;
  created_at: string | Date;
  updated_at: string | Date;
}

interface NoteMetaRow {
  item_id: string;
  tags: string[] | null;
  is_pinned: boolean;
}

interface NoteRow {
  item_id: string;
  title: string;
  body: string;
  tags: string[] | null;
  is_pinned: boolean;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapNote(row: NoteRow) {
  return {
    id: row.item_id,
    itemId: row.item_id,
    title: row.title,
    content: row.body,
    tags: row.tags ?? [],
    isPinned: row.is_pinned,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function registerNoteRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/notes", { preHandler: requireAuth }, async (request, reply) => {
    const queryParsed = listNotesQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }
    const query = queryParsed.data;
    const params: unknown[] = [request.authUser!.id];
    const conditions = ["n.user_id = $1"];

    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(`(i.title ILIKE $${params.length} OR i.body ILIKE $${params.length})`);
    }
    if (query.tag?.trim()) {
      params.push(query.tag.trim());
      conditions.push(`$${params.length} = ANY(n.tags)`);
    }

    const res = await db.query<NoteRow>(
      `SELECT n.item_id, n.tags, n.is_pinned, i.title, i.body, i.created_at, i.updated_at
       FROM notes n
       JOIN items i ON i.id = n.item_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY n.is_pinned DESC, i.updated_at DESC`,
      params
    );
    return { notes: res.rows.map(mapNote) };
  });

  app.post("/api/notes", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const itemRes = await db.query<ItemRow>(
      `INSERT INTO items (user_id, title, body)
       VALUES ($1, $2, $3)
       RETURNING id, title, body, created_at, updated_at`,
      [request.authUser!.id, parsed.data.title.trim(), parsed.data.content]
    );
    const item = itemRes.rows[0];
    const noteRes = await db.query<NoteMetaRow>(
      `INSERT INTO notes (item_id, user_id, tags, is_pinned)
       VALUES ($1, $2, $3, $4)
       RETURNING item_id, tags, is_pinned`,
      [item.id, request.authUser!.id, parsed.data.tags, parsed.data.isPinned]
    );
    const note = noteRes.rows[0];
    return reply.code(201).send({
      note: mapNote({
        item_id: note.item_id,
        title: item.title,
        body: item.body,
        tags: note.tags,
        is_pinned: note.is_pinned,
        created_at: item.created_at,
        updated_at: item.updated_at,
      }),
    });
  });

  app.patch("/api/notes/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const parsed = patchNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const existingRes = await db.query<NoteRow>(
      `SELECT n.item_id, n.tags, n.is_pinned, i.title, i.body, i.created_at, i.updated_at
       FROM notes n
       JOIN items i ON i.id = n.item_id
       WHERE n.item_id = $1 AND n.user_id = $2`,
      [id, request.authUser!.id]
    );
    const existing = existingRes.rows[0];
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });

    let title = existing.title;
    let body = existing.body;
    let createdAt = existing.created_at;
    let updatedAt = existing.updated_at;

    if (parsed.data.title !== undefined || parsed.data.content !== undefined) {
      const itemRes = await db.query<ItemRow>(
        `UPDATE items SET
           title = COALESCE($1, title),
           body = COALESCE($2, body),
           updated_at = now()
         WHERE id = $3 AND user_id = $4
         RETURNING id, title, body, created_at, updated_at`,
        [
          parsed.data.title?.trim() ?? null,
          parsed.data.content ?? null,
          id,
          request.authUser!.id,
        ]
      );
      if (itemRes.rows[0]) {
        title = itemRes.rows[0].title;
        body = itemRes.rows[0].body;
        createdAt = itemRes.rows[0].created_at;
        updatedAt = itemRes.rows[0].updated_at;
      }
    }

    const noteRes = await db.query<NoteMetaRow>(
      `UPDATE notes SET
         tags = COALESCE($1, tags),
         is_pinned = COALESCE($2, is_pinned),
         updated_at = now()
       WHERE item_id = $3 AND user_id = $4
       RETURNING item_id, tags, is_pinned`,
      [
        parsed.data.tags ?? null,
        parsed.data.isPinned ?? null,
        id,
        request.authUser!.id,
      ]
    );
    const note = noteRes.rows[0];
    return {
      note: mapNote({
        item_id: note.item_id,
        title,
        body,
        tags: note.tags,
        is_pinned: note.is_pinned,
        created_at: createdAt,
        updated_at: updatedAt,
      }),
    };
  });

  app.delete("/api/notes/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const res = await db.query<{ item_id: string }>(
      `DELETE FROM notes WHERE item_id = $1 AND user_id = $2 RETURNING item_id`,
      [id, request.authUser!.id]
    );
    if (!res.rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    await db.query(
      `DELETE FROM items WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM plans WHERE item_id = $1)`,
      [res.rows[0].item_id]
    );
    return reply.code(204).send();
  });
}
