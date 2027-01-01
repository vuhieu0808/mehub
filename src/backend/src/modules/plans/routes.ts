import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const planKindSchema = z.enum(["task", "event"]);
const planStatusSchema = z.enum(["todo", "in_progress", "done"]);
const isoDateSchema = z.string().datetime({ offset: true });

const tagsSchema = z
  .array(z.string())
  .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
  .refine((arr) => arr.length <= 20, "Tối đa 20 thẻ")
  .refine((arr) => arr.every((s) => s.length <= 40), "Mỗi thẻ tối đa 40 ký tự")
  .default([]);

const createPlanSchema = z.object({
  kind: planKindSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  priority: z.number().int().min(1).max(4).default(3),
  status: planStatusSchema.default("todo"),
  allDay: z.boolean().default(false),
  startAt: isoDateSchema.nullable().optional(),
  endAt: isoDateSchema.nullable().optional(),
  dueAt: isoDateSchema.nullable().optional(),
  tags: tagsSchema,
  noteId: z.string().uuid().nullable().optional(),
});

const patchPlanSchema = createPlanSchema.partial();

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const listPlansQuerySchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  includeOverdue: z.enum(["true", "false"]).optional(),
  includeUnscheduled: z.enum(["true", "false"]).optional(),
  kind: planKindSchema.optional(),
  priority: z.string().optional(),
  status: z.enum(["todo", "in_progress", "done", "active"]).optional(),
  tag: z.string().optional(),
  noteId: z.string().uuid().optional(),
  q: z.string().optional(),
});

interface PlanRow {
  id: string;
  kind: "task" | "event";
  title: string;
  description: string | null;
  priority: number;
  status: "todo" | "in_progress" | "done";
  all_day: boolean;
  start_at: string | Date | null;
  end_at: string | Date | null;
  due_at: string | Date | null;
  tags: string[] | null;
  note_id?: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string;
function toIso(value: string | Date | null): string | null;
function toIso(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function mapPlan(row: PlanRow) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    description: row.description ?? null,
    priority: row.priority as 1 | 2 | 3 | 4,
    status: row.status,
    allDay: row.all_day,
    startAt: toIso(row.start_at),
    endAt: toIso(row.end_at),
    dueAt: toIso(row.due_at),
    tags: row.tags ?? [],
    noteId: row.note_id ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function parsePriorityList(raw: string | undefined): number[] | null {
  if (!raw?.trim()) return [];
  const parts = raw.split(",").map((s) => s.trim());
  const out: number[] = [];
  for (const p of parts) {
    if (!/^[1-4]$/.test(p)) return null;
    const num = Number(p);
    if (!out.includes(num)) out.push(num);
  }
  return out;
}

function normalizeAndValidatePlan(input: {
  kind: "task" | "event";
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
}):
  | { ok: true; startAt: string | null; endAt: string | null; dueAt: string | null }
  | { ok: false; message: string } {
  if (input.kind === "event") {
    if (!input.startAt) {
      return { ok: false, message: "Sự kiện bắt buộc phải có thời gian bắt đầu." };
    }
    if (input.endAt && Date.parse(input.endAt) < Date.parse(input.startAt)) {
      return { ok: false, message: "Thời gian kết thúc không được nhỏ hơn thời gian bắt đầu." };
    }
    return { ok: true, startAt: input.startAt, endAt: input.endAt, dueAt: null };
  }
  return { ok: true, startAt: null, endAt: null, dueAt: input.dueAt };
}

export function registerPlanRoutes(
  app: FastifyInstance,
  db: DbClient,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
) {
  app.get("/api/plans", { preHandler: requireAuth }, async (request, reply) => {
    const queryParsed = listPlansQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }
    const query = queryParsed.data;
    const priorities = parsePriorityList(query.priority);
    if (priorities === null) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }

    const params: unknown[] = [request.authUser!.id];
    const conditions = ["user_id = $1"];

    if (query.kind) {
      params.push(query.kind);
      conditions.push(`kind = $${params.length}`);
    }
    if (priorities.length > 0) {
      params.push(priorities);
      conditions.push(`priority = ANY($${params.length}::smallint[])`);
    }
    if (query.status === "active") {
      conditions.push(`status IN ('todo', 'in_progress')`);
    } else if (query.status) {
      params.push(query.status);
      conditions.push(`status = $${params.length}`);
    }
    if (query.tag?.trim()) {
      params.push(query.tag.trim());
      conditions.push(`$${params.length} = ANY(tags)`);
    }
    if (query.noteId) {
      params.push(query.noteId);
      conditions.push(`note_id = $${params.length}`);
    }
    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(
        `(title ILIKE $${params.length} OR COALESCE(description, '') ILIKE $${params.length})`
      );
    }

    const includeOverdue = query.includeOverdue === "true";
    const includeUnscheduled = query.includeUnscheduled === "true";

    if (query.from || query.to) {
      const rangeBranches: string[] = [];
      if (query.from && query.to) {
        params.push(query.from);
        const fromIdx = params.length;
        params.push(query.to);
        const toIdx = params.length;
        rangeBranches.push(
          `(kind = 'event' AND start_at <= $${toIdx} AND COALESCE(end_at, start_at) >= $${fromIdx})`
        );
        rangeBranches.push(
          `(kind = 'task' AND due_at IS NOT NULL AND due_at >= $${fromIdx} AND due_at <= $${toIdx})`
        );
        if (includeOverdue) {
          rangeBranches.push(
            `(kind = 'task' AND status <> 'done' AND due_at IS NOT NULL AND due_at < $${fromIdx})`
          );
        }
      } else if (query.from) {
        params.push(query.from);
        const fromIdx = params.length;
        rangeBranches.push(`(kind = 'event' AND COALESCE(end_at, start_at) >= $${fromIdx})`);
        rangeBranches.push(`(kind = 'task' AND due_at IS NOT NULL AND due_at >= $${fromIdx})`);
        if (includeOverdue) {
          rangeBranches.push(
            `(kind = 'task' AND status <> 'done' AND due_at IS NOT NULL AND due_at < $${fromIdx})`
          );
        }
      } else if (query.to) {
        params.push(query.to);
        const toIdx = params.length;
        rangeBranches.push(`(kind = 'event' AND start_at <= $${toIdx})`);
        rangeBranches.push(`(kind = 'task' AND due_at IS NOT NULL AND due_at <= $${toIdx})`);
        if (includeOverdue) {
          rangeBranches.push(
            `(kind = 'task' AND status <> 'done' AND due_at IS NOT NULL AND due_at < now())`
          );
        }
      }
      if (includeUnscheduled) {
        rangeBranches.push(`(kind = 'task' AND due_at IS NULL)`);
      }
      if (rangeBranches.length > 0) {
        conditions.push(`(${rangeBranches.join(" OR ")})`);
      }
    } else if (!includeUnscheduled) {
      conditions.push(`(kind = 'event' OR due_at IS NOT NULL)`);
    }

    const res = await db.query<PlanRow>(
      `SELECT * FROM plans
       WHERE ${conditions.join(" AND ")}
       ORDER BY (status = 'done') ASC, priority ASC, COALESCE(due_at, start_at) ASC NULLS LAST, created_at DESC`,
      params
    );
    return { plans: res.rows.map(mapPlan) };
  });

  app.post("/api/plans", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createPlanSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const normalized = normalizeAndValidatePlan({
      kind: parsed.data.kind,
      startAt: parsed.data.startAt ?? null,
      endAt: parsed.data.endAt ?? null,
      dueAt: parsed.data.dueAt ?? null,
    });
    if (!normalized.ok) {
      return reply.code(400).send({ error: "INVALID_INPUT", message: normalized.message });
    }
    const res = await db.query<PlanRow>(
      `INSERT INTO plans (user_id, kind, title, description, priority, status, all_day, start_at, end_at, due_at, tags, note_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        request.authUser!.id,
        parsed.data.kind,
        parsed.data.title.trim(),
        parsed.data.description?.trim() ? parsed.data.description.trim() : null,
        parsed.data.priority,
        parsed.data.status,
        parsed.data.allDay,
        normalized.startAt,
        normalized.endAt,
        normalized.dueAt,
        parsed.data.tags,
        parsed.data.noteId ?? null,
      ]
    );
    return reply.code(201).send({ plan: mapPlan(res.rows[0]) });
  });

  app.patch("/api/plans/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const parsed = patchPlanSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_INPUT", details: parsed.error.flatten() });
    }
    const existingRes = await db.query<PlanRow>(
      `SELECT * FROM plans WHERE id = $1 AND user_id = $2`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    const current = existingRes.rows[0];
    if (!current) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }

    const nextKind = parsed.data.kind ?? current.kind;
    const nextStartAt =
      parsed.data.startAt !== undefined ? parsed.data.startAt : toIso(current.start_at);
    const nextEndAt =
      parsed.data.endAt !== undefined ? parsed.data.endAt : toIso(current.end_at);
    const nextDueAt =
      parsed.data.dueAt !== undefined ? parsed.data.dueAt : toIso(current.due_at);

    const normalized = normalizeAndValidatePlan({
      kind: nextKind,
      startAt: nextStartAt,
      endAt: nextEndAt,
      dueAt: nextDueAt,
    });
    if (!normalized.ok) {
      return reply.code(400).send({ error: "INVALID_INPUT", message: normalized.message });
    }

    const nextTitle = parsed.data.title !== undefined ? parsed.data.title.trim() : current.title;
    const nextDescription =
      parsed.data.description !== undefined
        ? parsed.data.description?.trim()
          ? parsed.data.description.trim()
          : null
        : current.description;

    const res = await db.query<PlanRow>(
      `UPDATE plans SET
         kind = $1,
         title = $2,
         description = $3,
         priority = $4,
         status = $5,
         all_day = $6,
         start_at = $7,
         end_at = $8,
         due_at = $9,
         tags = $10,
         updated_at = now()
       WHERE id = $11 AND user_id = $12
       RETURNING *`,
      [
        nextKind,
        nextTitle,
        nextDescription,
        parsed.data.priority ?? current.priority,
        parsed.data.status ?? current.status,
        parsed.data.allDay ?? current.all_day,
        normalized.startAt,
        normalized.endAt,
        normalized.dueAt,
        parsed.data.tags ?? current.tags ?? [],
        paramsParsed.data.id,
        request.authUser!.id,
      ]
    );
    return { plan: mapPlan(res.rows[0]) };
  });

  app.delete("/api/plans/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const res = await db.query<{ id: string }>(
      `DELETE FROM plans WHERE id = $1 AND user_id = $2 RETURNING id`,
      [paramsParsed.data.id, request.authUser!.id]
    );
    if (!res.rowCount) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    return reply.code(204).send();
  });
}
