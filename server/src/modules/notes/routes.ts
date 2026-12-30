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

interface NoteRow {
  id: string;
  title: string;
  content: string;
  tags: string[] | null;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

function mapNote(row: NoteRow) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tags: row.tags ?? [],
    isPinned: row.is_pinned,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    const conditions = ["user_id = $1"];

    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(`(title ILIKE $${params.length} OR content ILIKE $${params.length})`);
    }
    if (query.tag?.trim()) {
      params.push(query.tag.trim());
      conditions.push(`$${params.length} = ANY(tags)`);
    }

    const res = await db.query<NoteRow>(
      `SELECT * FROM notes WHERE ${conditions.join(" AND ")} ORDER BY is_pinned DESC, updated_at DESC`,
      params
    );
    return { notes: res.rows.map(mapNote) };
  });

  app.post("/api/notes", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createNoteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const res = await db.query<NoteRow>(
      `INSERT INTO notes (user_id, title, content, tags, is_pinned)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        request.authUser!.id,
        parsed.data.title.trim(),
        parsed.data.content,
        parsed.data.tags,
        parsed.data.isPinned,
      ]
    );
    return reply.code(201).send({ note: mapNote(res.rows[0]) });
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
    const res = await db.query<NoteRow>(
      `UPDATE notes SET
         title = COALESCE($1, title),
         content = COALESCE($2, content),
         tags = COALESCE($3, tags),
         is_pinned = COALESCE($4, is_pinned),
         updated_at = now()
       WHERE id = $5 AND user_id = $6
       RETURNING *`,
      [
        parsed.data.title?.trim() ?? null,
        parsed.data.content ?? null,
        parsed.data.tags ?? null,
        parsed.data.isPinned ?? null,
        id,
        request.authUser!.id,
      ]
    );
    if (!res.rows[0]) return reply.code(404).send({ error: "NOT_FOUND" });
    return { note: mapNote(res.rows[0]) };
  });

  app.delete("/api/notes/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const res = await db.query<{ id: string }>(
      `DELETE FROM notes WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, request.authUser!.id]
    );
    if (!res.rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });
}
