import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const httpUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  }, "URL must use http or https");

const createLinkSchema = z.object({
  url: httpUrlSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
});

const patchLinkSchema = createLinkSchema.partial();

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const listLinksQuerySchema = z.object({
  q: z.string().optional(),
  tag: z.string().optional(),
});

interface LinkRow {
  id: string;
  url: string;
  title: string;
  description: string | null;
  tags: string[] | null;
  created_at: string;
  updated_at: string;
}

function mapLink(row: LinkRow) {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    description: row.description,
    tags: row.tags ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function registerLinkRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/links", { preHandler: requireAuth }, async (request, reply) => {
    const queryParsed = listLinksQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }
    const query = queryParsed.data;
    const params: unknown[] = [request.authUser!.id];
    const conditions = ["user_id = $1"];

    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(
        `(title ILIKE $${params.length} OR url ILIKE $${params.length} OR COALESCE(description,'') ILIKE $${params.length})`
      );
    }
    if (query.tag?.trim()) {
      params.push(query.tag.trim());
      conditions.push(`$${params.length} = ANY(tags)`);
    }

    const res = await db.query<LinkRow>(
      `SELECT * FROM links WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC`,
      params
    );
    return { links: res.rows.map(mapLink) };
  });

  app.post("/api/links", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createLinkSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const res = await db.query<LinkRow>(
      `INSERT INTO links (user_id, url, title, description, tags)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        request.authUser!.id,
        parsed.data.url,
        parsed.data.title.trim(),
        parsed.data.description ?? null,
        parsed.data.tags,
      ]
    );
    return reply.code(201).send({ link: mapLink(res.rows[0]) });
  });

  app.patch("/api/links/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const parsed = patchLinkSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const res = await db.query<LinkRow>(
      `UPDATE links SET
         url = COALESCE($1, url),
         title = COALESCE($2, title),
         description = COALESCE($3, description),
         tags = COALESCE($4, tags),
         updated_at = now()
       WHERE id = $5 AND user_id = $6
       RETURNING *`,
      [
        parsed.data.url ?? null,
        parsed.data.title?.trim() ?? null,
        parsed.data.description ?? null,
        parsed.data.tags ?? null,
        id,
        request.authUser!.id,
      ]
    );
    if (!res.rows[0]) return reply.code(404).send({ error: "NOT_FOUND" });
    return { link: mapLink(res.rows[0]) };
  });

  app.delete("/api/links/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const { id } = paramsParsed.data;
    const res = await db.query<{ id: string }>(
      `DELETE FROM links WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, request.authUser!.id]
    );
    if (!res.rowCount) return reply.code(404).send({ error: "NOT_FOUND" });
    return reply.code(204).send();
  });
}
