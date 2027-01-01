import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const ALLOWED_GROUP_COLORS = [
  "bg-sky-700",
  "bg-indigo-500",
  "bg-emerald-500",
  "bg-amber-400",
  "bg-orange-500",
  "bg-rose-400",
  "bg-pink-400",
  "bg-slate-400",
] as const;

const groupNameSchema = z.string().trim().min(1).max(40);
const groupColorSchema = z.enum(ALLOWED_GROUP_COLORS);

const createGroupSchema = z.object({
  name: groupNameSchema,
  color: groupColorSchema.default("bg-slate-400"),
});

const batchGroupsSchema = z.object({
  groups: z
    .array(
      z.object({
        name: groupNameSchema,
        color: groupColorSchema.default("bg-slate-400"),
      })
    )
    .min(1)
    .max(50),
});

const patchGroupSchema = z
  .object({
    name: groupNameSchema.optional(),
    color: groupColorSchema.optional(),
  })
  .refine((d) => d.name !== undefined || d.color !== undefined, {
    message: "Cần ít nhất một trường để cập nhật.",
  });

const reorderGroupsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

interface PlanGroupRow {
  id: string;
  name: string;
  color: string;
  position: number;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapGroup(row: PlanGroupRow) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    position: row.position,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

async function listUserGroups(db: DbClient, userId: string) {
  const res = await db.query<PlanGroupRow>(
    `SELECT id, name, color, position, created_at, updated_at
     FROM plan_groups
     WHERE user_id = $1
     ORDER BY position ASC, created_at ASC`,
    [userId]
  );
  return res.rows.map(mapGroup);
}

export function registerPlanGroupRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/plan-groups", { preHandler: requireAuth }, async (request) => {
    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.post("/api/plan-groups", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    try {
      const res = await db.query<PlanGroupRow>(
        `INSERT INTO plan_groups (user_id, name, color, position)
         VALUES (
           $1,
           $2,
           $3,
           COALESCE((SELECT MAX(position) + 1 FROM plan_groups WHERE user_id = $1), 0)
         )
         RETURNING id, name, color, position, created_at, updated_at`,
        [request.authUser!.id, parsed.data.name, parsed.data.color]
      );
      return reply.code(201).send({ group: mapGroup(res.rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.code(409).send({ error: "DUPLICATE_NAME", message: "Tên nhóm đã tồn tại." });
      }
      throw err;
    }
  });

  app.post("/api/plan-groups/batch", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = batchGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const deduped: Array<{ name: string; color: string }> = [];
    const seen = new Set<string>();
    for (const g of parsed.data.groups) {
      if (seen.has(g.name)) continue;
      seen.add(g.name);
      deduped.push(g);
    }

    const names = deduped.map((g) => g.name);
    const colors = deduped.map((g) => g.color);
    const positions = deduped.map((_, i) => i);

    await db.query(
      `INSERT INTO plan_groups (user_id, name, color, position)
       SELECT $1, g.name, g.color, g.position
       FROM unnest($2::text[], $3::text[], $4::int[]) AS g(name, color, position)
       ON CONFLICT (user_id, name) DO NOTHING`,
      [request.authUser!.id, names, colors, positions]
    );

    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.patch("/api/plan-groups/reorder", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = reorderGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    await db.query(
      `UPDATE plan_groups AS pg
       SET position = ord.pos - 1, updated_at = now()
       FROM unnest($2::uuid[]) WITH ORDINALITY AS ord(id, pos)
       WHERE pg.id = ord.id AND pg.user_id = $1`,
      [request.authUser!.id, parsed.data.ids]
    );

    const groups = await listUserGroups(db, request.authUser!.id);
    return { groups };
  });

  app.patch("/api/plan-groups/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const parsed = patchGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }

    const existingRes = await db.query<PlanGroupRow>(
      `SELECT id, name, color, position, created_at, updated_at
       FROM plan_groups
       WHERE id = $1 AND user_id = $2`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    const current = existingRes.rows[0];
    if (!current) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }

    const nextName = parsed.data.name ?? current.name;
    const nextColor = parsed.data.color ?? current.color;

    try {
      const res = await db.query<PlanGroupRow>(
        `WITH renamed AS (
           UPDATE plan_groups
           SET name = $1, color = $2, updated_at = now()
           WHERE id = $3 AND user_id = $4
           RETURNING id, name, color, position, created_at, updated_at
         ),
         updated_plans AS (
           UPDATE plans
           SET tags = CASE
             WHEN array_length(tags, 1) > 1 THEN ARRAY[$1]::text[] || tags[2:array_length(tags, 1)]
             ELSE ARRAY[$1]::text[]
           END,
           updated_at = now()
           WHERE user_id = $4 AND $5 <> $1 AND tags[1] = $5 AND EXISTS (SELECT 1 FROM renamed)
         )
         SELECT id, name, color, position, created_at, updated_at FROM renamed`,
        [nextName, nextColor, paramsParsed.data.id, request.authUser!.id, current.name]
      );
      return { group: mapGroup(res.rows[0]) };
    } catch (err) {
      if (isUniqueViolation(err)) {
        return reply.code(409).send({ error: "DUPLICATE_NAME", message: "Tên nhóm đã tồn tại." });
      }
      throw err;
    }
  });

  app.delete("/api/plan-groups/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const res = await db.query<{ id: string }>(
      `WITH deleted AS (
         DELETE FROM plan_groups
         WHERE id = $1 AND user_id = $2
         RETURNING id, name
       ),
       updated_plans AS (
         UPDATE plans
         SET tags = array_remove(tags, (SELECT name FROM deleted)),
             updated_at = now()
         WHERE user_id = $2
           AND EXISTS (SELECT 1 FROM deleted)
           AND (SELECT name FROM deleted) = ANY(tags)
       )
       SELECT id FROM deleted`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    if (!res.rowCount) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    return reply.code(204).send();
  });
}
