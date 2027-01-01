import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const planKindSchema = z.enum(["task", "event"]);
const planStatusSchema = z.enum(["todo", "in_progress", "done"]);
const isoDateSchema = z.string().datetime({ offset: true });
const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recurrenceScopeSchema = z.enum(["this", "following", "all"]);

const recurrenceRuleSchema = z
  .object({
    freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(365),
    byWeekdays: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .transform((arr) => Array.from(new Set(arr)).sort((a, b) => a - b))
      .optional(),
    monthlyMode: z.enum(["dayOfMonth", "nthWeekday"]).optional(),
    endType: z.enum(["never", "on", "after"]),
    endDate: dateKeySchema.optional(),
    endCount: z.number().int().min(1).max(999).optional(),
  })
  .superRefine((rule, ctx) => {
    if (rule.endType === "on" && !rule.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "endDate là bắt buộc khi endType là 'on'.",
        path: ["endDate"],
      });
    }
    if (rule.endType === "after" && rule.endCount === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "endCount là bắt buộc khi endType là 'after'.",
        path: ["endCount"],
      });
    }
  });

type RecurrenceRule = z.infer<typeof recurrenceRuleSchema>;

const tagsSchema = z
  .array(z.string())
  .transform((arr) => arr.map((s) => s.trim()).filter(Boolean))
  .refine((arr) => arr.length <= 20, "Tối đa 20 thẻ")
  .refine((arr) => arr.every((s) => s.length <= 40), "Mỗi thẻ tối đa 40 ký tự")
  .default([]);

const createPlanSchema = z.object({
  kind: planKindSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(100000).nullable().optional(),
  priority: z.number().int().min(1).max(4).default(3),
  status: planStatusSchema.default("todo"),
  allDay: z.boolean().default(false),
  startAt: isoDateSchema.nullable().optional(),
  endAt: isoDateSchema.nullable().optional(),
  dueAt: isoDateSchema.nullable().optional(),
  tags: tagsSchema,
  recurrence: recurrenceRuleSchema.nullable().optional(),
  itemId: z.string().uuid().nullable().optional(),
  noteId: z.string().uuid().nullable().optional(),
});

const patchPlanSchema = createPlanSchema.partial().extend({
  scope: recurrenceScopeSchema.optional(),
  occurrenceDateKey: dateKeySchema.optional(),
});

const deletePlanQuerySchema = z.object({
  scope: recurrenceScopeSchema.optional(),
  occurrenceDateKey: dateKeySchema.optional(),
});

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
  itemId: z.string().uuid().optional(),
  noteId: z.string().uuid().optional(),
  q: z.string().optional(),
});

interface ItemRow {
  id: string;
  title: string;
  body: string;
  created_at: string | Date;
  updated_at: string | Date;
}

interface PlanMetaRow {
  id: string;
  item_id: string;
  kind: "task" | "event";
  priority: number;
  status: "todo" | "in_progress" | "done";
  all_day: boolean;
  start_at: string | Date | null;
  end_at: string | Date | null;
  due_at: string | Date | null;
  tags: string[] | null;
  recurrence: RecurrenceRule | null;
  excluded_dates: string[] | null;
  series_id: string | null;
  original_date_key: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface PlanRow extends PlanMetaRow {
  title: string;
  body: string;
}

const PLAN_META_COLS =
  "id, item_id, kind, priority, status, all_day, start_at, end_at, due_at, tags, recurrence, excluded_dates, series_id, original_date_key, created_at, updated_at";
const PLAN_SELECT_COLS =
  "p.id, p.item_id, p.kind, p.priority, p.status, p.all_day, p.start_at, p.end_at, p.due_at, p.tags, p.recurrence, p.excluded_dates, p.series_id, p.original_date_key, p.created_at, i.title, i.body, i.updated_at";

function toIso(value: string | Date): string;
function toIso(value: string | Date | null): string | null;
function toIso(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function toUtcDateKey(value: string | Date | null): string | null {
  if (!value) return null;
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function mapPlan(row: PlanRow) {
  return {
    id: row.id,
    itemId: row.item_id,
    noteId: row.item_id,
    kind: row.kind,
    title: row.title,
    description: row.body || null,
    priority: row.priority as 1 | 2 | 3 | 4,
    status: row.status,
    allDay: row.all_day,
    startAt: toIso(row.start_at),
    endAt: toIso(row.end_at),
    dueAt: toIso(row.due_at),
    tags: row.tags ?? [],
    recurrence: row.recurrence ?? null,
    excludedDates: row.excluded_dates ?? [],
    seriesId: row.series_id ?? null,
    originalDateKey: row.original_date_key ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

async function cleanupOrphanItems(db: DbClient, itemIds: string[]) {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  for (const itemId of uniqueIds) {
    await db.query(
      `DELETE FROM items
       WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM notes WHERE item_id = $1)
         AND NOT EXISTS (SELECT 1 FROM plans WHERE item_id = $1)`,
      [itemId]
    );
  }
}

async function fetchPlanById(db: DbClient, id: string, userId: string): Promise<PlanRow | null> {
  const res = await db.query<PlanRow>(
    `SELECT ${PLAN_SELECT_COLS}
     FROM plans p
     JOIN items i ON i.id = p.item_id
     WHERE p.id = $1 AND p.user_id = $2`,
    [id, userId]
  );
  return res.rows[0] ?? null;
}

function serializeRecurrence(rule: RecurrenceRule | null): string | null {
  return rule ? JSON.stringify(rule) : null;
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
    const conditions = ["p.user_id = $1"];

    if (query.kind) {
      params.push(query.kind);
      conditions.push(`p.kind = $${params.length}`);
    }
    if (priorities.length > 0) {
      params.push(priorities);
      conditions.push(`p.priority = ANY($${params.length}::smallint[])`);
    }
    if (query.status === "active") {
      conditions.push(`p.status IN ('todo', 'in_progress')`);
    } else if (query.status) {
      params.push(query.status);
      conditions.push(`p.status = $${params.length}`);
    }
    if (query.tag?.trim()) {
      params.push(query.tag.trim());
      conditions.push(`$${params.length} = ANY(p.tags)`);
    }
    const filterItemId = query.itemId ?? query.noteId;
    if (filterItemId) {
      params.push(filterItemId);
      conditions.push(`p.item_id = $${params.length}`);
    }
    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(
        `(i.title ILIKE $${params.length} OR i.body ILIKE $${params.length})`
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
          `(p.kind = 'event' AND p.start_at <= $${toIdx} AND COALESCE(p.end_at, p.start_at) >= $${fromIdx})`
        );
        rangeBranches.push(
          `(p.kind = 'task' AND p.due_at IS NOT NULL AND p.due_at >= $${fromIdx} AND p.due_at <= $${toIdx})`
        );
        if (includeOverdue) {
          rangeBranches.push(
            `(p.kind = 'task' AND p.status <> 'done' AND p.due_at IS NOT NULL AND p.due_at < $${fromIdx})`
          );
        }
      } else if (query.from) {
        params.push(query.from);
        const fromIdx = params.length;
        rangeBranches.push(`(p.kind = 'event' AND COALESCE(p.end_at, p.start_at) >= $${fromIdx})`);
        rangeBranches.push(`(p.kind = 'task' AND p.due_at IS NOT NULL AND p.due_at >= $${fromIdx})`);
        if (includeOverdue) {
          rangeBranches.push(
            `(p.kind = 'task' AND p.status <> 'done' AND p.due_at IS NOT NULL AND p.due_at < $${fromIdx})`
          );
        }
      } else if (query.to) {
        params.push(query.to);
        const toIdx = params.length;
        rangeBranches.push(`(p.kind = 'event' AND p.start_at <= $${toIdx})`);
        rangeBranches.push(`(p.kind = 'task' AND p.due_at IS NOT NULL AND p.due_at <= $${toIdx})`);
        if (includeOverdue) {
          rangeBranches.push(
            `(p.kind = 'task' AND p.status <> 'done' AND p.due_at IS NOT NULL AND p.due_at < now())`
          );
        }
      }
      if (includeUnscheduled) {
        rangeBranches.push(`(p.kind = 'task' AND p.due_at IS NULL)`);
      }
      if (rangeBranches.length > 0) {
        conditions.push(`(${rangeBranches.join(" OR ")})`);
      }
    } else if (!includeUnscheduled) {
      conditions.push(`(p.kind = 'event' OR p.due_at IS NOT NULL)`);
    }

    const res = await db.query<PlanRow>(
      `SELECT ${PLAN_SELECT_COLS}
       FROM plans p
       JOIN items i ON i.id = p.item_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY (p.status = 'done') ASC, p.priority ASC, COALESCE(p.due_at, p.start_at) ASC NULLS LAST, p.created_at DESC`,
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

    const recurrence = parsed.data.recurrence ?? null;
    if (parsed.data.kind === "task" && normalized.dueAt === null && recurrence !== null) {
      return reply.code(400).send({
        error: "INVALID_INPUT",
        message: "Công việc chưa có ngày không thể đặt lặp lại.",
      });
    }

    const linkedItemId = parsed.data.itemId ?? parsed.data.noteId ?? null;
    let itemRow: ItemRow;

    if (linkedItemId) {
      const itemRes = await db.query<ItemRow>(
        `SELECT id, title, body, created_at, updated_at FROM items WHERE id = $1 AND user_id = $2`,
        [linkedItemId, request.authUser!.id]
      );
      if (!itemRes.rows[0]) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      itemRow = itemRes.rows[0];
    } else {
      const itemRes = await db.query<ItemRow>(
        `INSERT INTO items (user_id, title, body)
         VALUES ($1, $2, $3)
         RETURNING id, title, body, created_at, updated_at`,
        [
          request.authUser!.id,
          parsed.data.title.trim(),
          parsed.data.description?.trim() ?? "",
        ]
      );
      itemRow = itemRes.rows[0];
    }

    const res = await db.query<PlanMetaRow>(
      `INSERT INTO plans (user_id, item_id, kind, priority, status, all_day, start_at, end_at, due_at, tags, recurrence, excluded_dates, series_id, original_date_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, '{}', NULL, NULL)
       RETURNING ${PLAN_META_COLS}`,
      [
        request.authUser!.id,
        itemRow.id,
        parsed.data.kind,
        parsed.data.priority,
        parsed.data.status,
        parsed.data.allDay,
        normalized.startAt,
        normalized.endAt,
        normalized.dueAt,
        parsed.data.tags,
        serializeRecurrence(recurrence),
      ]
    );
    const planRow = res.rows[0];
    return reply.code(201).send({
      plan: mapPlan({
        ...planRow,
        title: itemRow.title,
        body: itemRow.body,
        updated_at: itemRow.updated_at,
      }),
    });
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
    const userId = request.authUser!.id;
    const current = await fetchPlanById(db, paramsParsed.data.id, userId);
    if (!current) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }

    const { scope, occurrenceDateKey } = parsed.data;

    async function applyInPlaceUpdate(target: PlanRow, forcedRecurrence?: RecurrenceRule | null) {
      const nextKind = parsed.data!.kind ?? target.kind;
      const nextStartAt =
        parsed.data!.startAt !== undefined ? parsed.data!.startAt : toIso(target.start_at);
      const nextEndAt =
        parsed.data!.endAt !== undefined ? parsed.data!.endAt : toIso(target.end_at);
      const nextDueAt =
        parsed.data!.dueAt !== undefined ? parsed.data!.dueAt : toIso(target.due_at);
      const nextRecurrence =
        forcedRecurrence !== undefined
          ? forcedRecurrence
          : parsed.data!.recurrence !== undefined
            ? parsed.data!.recurrence
            : target.recurrence;

      const normalized = normalizeAndValidatePlan({
        kind: nextKind,
        startAt: nextStartAt,
        endAt: nextEndAt,
        dueAt: nextDueAt,
      });
      if (!normalized.ok) {
        return { error: normalized.message as string };
      }
      if (nextKind === "task" && normalized.dueAt === null && nextRecurrence !== null) {
        return { error: "Công việc chưa có ngày không thể đặt lặp lại." };
      }

      let title = target.title;
      let body = target.body;
      let updatedAt = target.updated_at;

      if (parsed.data!.title !== undefined || parsed.data!.description !== undefined) {
        const nextTitle =
          parsed.data!.title !== undefined ? parsed.data!.title.trim() : target.title;
        const nextBody =
          parsed.data!.description !== undefined
            ? parsed.data!.description?.trim() ?? ""
            : target.body;
        const itemRes = await db.query<ItemRow>(
          `UPDATE items SET
             title = $1,
             body = $2,
             updated_at = now()
           WHERE id = $3 AND user_id = $4
           RETURNING id, title, body, created_at, updated_at`,
          [nextTitle, nextBody, target.item_id, userId]
        );
        if (itemRes.rows[0]) {
          title = itemRes.rows[0].title;
          body = itemRes.rows[0].body;
          updatedAt = itemRes.rows[0].updated_at;
        }
      }

      const res = await db.query<PlanMetaRow>(
        `UPDATE plans SET
           kind = $1,
           priority = $2,
           status = $3,
           all_day = $4,
           start_at = $5,
           end_at = $6,
           due_at = $7,
           tags = $8,
           recurrence = $9::jsonb,
           updated_at = now()
         WHERE id = $10 AND user_id = $11
         RETURNING ${PLAN_META_COLS}`,
        [
          nextKind,
          parsed.data!.priority ?? target.priority,
          parsed.data!.status ?? target.status,
          parsed.data!.allDay ?? target.all_day,
          normalized.startAt,
          normalized.endAt,
          normalized.dueAt,
          parsed.data!.tags ?? target.tags ?? [],
          serializeRecurrence(nextRecurrence),
          target.id,
          userId,
        ]
      );
      return {
        plan: mapPlan({
          ...res.rows[0],
          title,
          body,
          updated_at: updatedAt,
        }),
      };
    }

    if (!scope || (!current.recurrence && !current.series_id)) {
      const outcome = await applyInPlaceUpdate(current);
      if ("error" in outcome) {
        return reply.code(400).send({ error: "INVALID_INPUT", message: outcome.error });
      }
      return { plan: outcome.plan };
    }

    if (scope === "this") {
      if (!occurrenceDateKey) {
        return reply.code(400).send({
          error: "INVALID_INPUT",
          message: "occurrenceDateKey là bắt buộc khi scope là 'this'.",
        });
      }
      const masterId = current.series_id ?? current.id;
      const existingOverrideRes = await db.query<PlanRow>(
        `SELECT ${PLAN_SELECT_COLS}
         FROM plans p
         JOIN items i ON i.id = p.item_id
         WHERE p.user_id = $1 AND p.series_id = $2 AND p.original_date_key = $3`,
        [userId, masterId, occurrenceDateKey]
      );
      if (existingOverrideRes.rows[0]) {
        const outcome = await applyInPlaceUpdate(existingOverrideRes.rows[0], null);
        if ("error" in outcome) {
          return reply.code(400).send({ error: "INVALID_INPUT", message: outcome.error });
        }
        return { plan: outcome.plan };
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

      const nextTitle =
        parsed.data.title !== undefined ? parsed.data.title.trim() : current.title;
      const nextBody =
        parsed.data.description !== undefined
          ? parsed.data.description?.trim() ?? ""
          : current.body;

      const itemRes = await db.query<ItemRow>(
        `INSERT INTO items (user_id, title, body)
         VALUES ($1, $2, $3)
         RETURNING id, title, body, created_at, updated_at`,
        [userId, nextTitle, nextBody]
      );
      const newItem = itemRes.rows[0];

      const overrideRes = await db.query<PlanMetaRow>(
        `INSERT INTO plans (user_id, item_id, kind, priority, status, all_day, start_at, end_at, due_at, tags, recurrence, excluded_dates, series_id, original_date_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, '{}', $11, $12)
         RETURNING ${PLAN_META_COLS}`,
        [
          userId,
          newItem.id,
          nextKind,
          parsed.data.priority ?? current.priority,
          parsed.data.status ?? current.status,
          parsed.data.allDay ?? current.all_day,
          normalized.startAt,
          normalized.endAt,
          normalized.dueAt,
          parsed.data.tags ?? current.tags ?? [],
          masterId,
          occurrenceDateKey,
        ]
      );
      return {
        plan: mapPlan({
          ...overrideRes.rows[0],
          title: newItem.title,
          body: newItem.body,
          updated_at: newItem.updated_at,
        }),
      };
    }

    if (scope === "following") {
      if (!occurrenceDateKey) {
        return reply.code(400).send({
          error: "INVALID_INPUT",
          message: "occurrenceDateKey là bắt buộc khi scope là 'following'.",
        });
      }
      const masterId = current.series_id ?? current.id;
      const master = masterId === current.id ? current : await fetchPlanById(db, masterId, userId);
      if (!master) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }

      const prevDayKey = addDaysToDateKey(occurrenceDateKey, -1);
      const masterStartKey = toUtcDateKey(master.kind === "task" ? master.due_at : master.start_at);

      if (masterStartKey && occurrenceDateKey <= masterStartKey) {
        const deletedOverrides = await db.query<{ item_id: string }>(
          `DELETE FROM plans WHERE user_id = $1 AND series_id = $2 AND original_date_key >= $3 RETURNING item_id`,
          [userId, master.id, occurrenceDateKey]
        );
        const outcome = await applyInPlaceUpdate(master);
        if ("error" in outcome) {
          return reply.code(400).send({ error: "INVALID_INPUT", message: outcome.error });
        }
        await cleanupOrphanItems(
          db,
          deletedOverrides.rows.map((r) => r.item_id)
        );
        return { plan: outcome.plan };
      }

      const nextKind = parsed.data.kind ?? master.kind;
      const nextStartAt =
        parsed.data.startAt !== undefined ? parsed.data.startAt : toIso(master.start_at);
      const nextEndAt =
        parsed.data.endAt !== undefined ? parsed.data.endAt : toIso(master.end_at);
      const nextDueAt =
        parsed.data.dueAt !== undefined ? parsed.data.dueAt : toIso(master.due_at);
      const nextRecurrence =
        parsed.data.recurrence !== undefined ? parsed.data.recurrence : master.recurrence;

      const normalized = normalizeAndValidatePlan({
        kind: nextKind,
        startAt: nextStartAt,
        endAt: nextEndAt,
        dueAt: nextDueAt,
      });
      if (!normalized.ok) {
        return reply.code(400).send({ error: "INVALID_INPUT", message: normalized.message });
      }
      if (nextKind === "task" && normalized.dueAt === null && nextRecurrence !== null) {
        return reply.code(400).send({
          error: "INVALID_INPUT",
          message: "Công việc chưa có ngày không thể đặt lặp lại.",
        });
      }

      const trimmedRecurrence: RecurrenceRule | null = master.recurrence
        ? { ...master.recurrence, endType: "on", endDate: prevDayKey }
        : null;
      const prunedExcluded = (master.excluded_dates ?? []).filter((d) => d < occurrenceDateKey);

      await db.query(
        `UPDATE plans SET recurrence = $1::jsonb, excluded_dates = $2, updated_at = now() WHERE id = $3 AND user_id = $4`,
        [serializeRecurrence(trimmedRecurrence), prunedExcluded, master.id, userId]
      );

      const deletedOverrides = await db.query<{ item_id: string }>(
        `DELETE FROM plans WHERE user_id = $1 AND series_id = $2 AND original_date_key >= $3 RETURNING item_id`,
        [userId, master.id, occurrenceDateKey]
      );
      await cleanupOrphanItems(
        db,
        deletedOverrides.rows.map((r) => r.item_id)
      );

      const nextTitle = parsed.data.title !== undefined ? parsed.data.title.trim() : master.title;
      const nextBody =
        parsed.data.description !== undefined
          ? parsed.data.description?.trim() ?? ""
          : master.body;

      const itemRes = await db.query<ItemRow>(
        `INSERT INTO items (user_id, title, body)
         VALUES ($1, $2, $3)
         RETURNING id, title, body, created_at, updated_at`,
        [userId, nextTitle, nextBody]
      );
      const newItem = itemRes.rows[0];

      const newMasterRes = await db.query<PlanMetaRow>(
        `INSERT INTO plans (user_id, item_id, kind, priority, status, all_day, start_at, end_at, due_at, tags, recurrence, excluded_dates, series_id, original_date_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, '{}', NULL, NULL)
         RETURNING ${PLAN_META_COLS}`,
        [
          userId,
          newItem.id,
          nextKind,
          parsed.data.priority ?? master.priority,
          parsed.data.status ?? master.status,
          parsed.data.allDay ?? master.all_day,
          normalized.startAt,
          normalized.endAt,
          normalized.dueAt,
          parsed.data.tags ?? master.tags ?? [],
          serializeRecurrence(nextRecurrence),
        ]
      );
      return {
        plan: mapPlan({
          ...newMasterRes.rows[0],
          title: newItem.title,
          body: newItem.body,
          updated_at: newItem.updated_at,
        }),
      };
    }

    // scope === "all"
    const masterId = current.series_id ?? current.id;
    const master = masterId === current.id ? current : await fetchPlanById(db, masterId, userId);
    if (!master) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    const outcome = await applyInPlaceUpdate(master);
    if ("error" in outcome) {
      return reply.code(400).send({ error: "INVALID_INPUT", message: outcome.error });
    }
    return { plan: outcome.plan };
  });

  app.delete("/api/plans/:id", { preHandler: requireAuth }, async (request, reply) => {
    const paramsParsed = idParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }
    const queryParsed = deletePlanQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }
    const userId = request.authUser!.id;
    const { scope, occurrenceDateKey } = queryParsed.data;

    if (scope === "this") {
      if (!occurrenceDateKey) {
        return reply.code(400).send({
          error: "INVALID_INPUT",
          message: "occurrenceDateKey là bắt buộc khi scope là 'this'.",
        });
      }
      const current = await fetchPlanById(db, paramsParsed.data.id, userId);
      if (!current) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      const masterId = current.series_id ?? current.id;
      await db.query(
        `UPDATE plans
         SET excluded_dates = array_append(excluded_dates, $1), updated_at = now()
         WHERE id = $2 AND user_id = $3 AND NOT ($1 = ANY(excluded_dates))`,
        [occurrenceDateKey, masterId, userId]
      );
      const deletedOverrides = await db.query<{ item_id: string }>(
        `DELETE FROM plans WHERE user_id = $1 AND series_id = $2 AND original_date_key = $3 RETURNING item_id`,
        [userId, masterId, occurrenceDateKey]
      );
      await cleanupOrphanItems(
        db,
        deletedOverrides.rows.map((r) => r.item_id)
      );
      return reply.code(204).send();
    }

    if (scope === "following") {
      if (!occurrenceDateKey) {
        return reply.code(400).send({
          error: "INVALID_INPUT",
          message: "occurrenceDateKey là bắt buộc khi scope là 'following'.",
        });
      }
      const current = await fetchPlanById(db, paramsParsed.data.id, userId);
      if (!current) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      const masterId = current.series_id ?? current.id;
      const master = masterId === current.id ? current : await fetchPlanById(db, masterId, userId);
      if (!master) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      const masterStartKey = toUtcDateKey(master.kind === "task" ? master.due_at : master.start_at);
      if (masterStartKey && occurrenceDateKey <= masterStartKey) {
        const overrideItems = await db.query<{ item_id: string }>(
          `SELECT item_id FROM plans WHERE user_id = $1 AND series_id = $2`,
          [userId, master.id]
        );
        const deletedMaster = await db.query<{ item_id: string }>(
          `DELETE FROM plans WHERE id = $1 AND user_id = $2 RETURNING item_id`,
          [master.id, userId]
        );
        await cleanupOrphanItems(db, [
          ...deletedMaster.rows.map((r) => r.item_id),
          ...overrideItems.rows.map((r) => r.item_id),
        ]);
        return reply.code(204).send();
      }

      const prevDayKey = addDaysToDateKey(occurrenceDateKey, -1);
      const trimmedRecurrence: RecurrenceRule | null = master.recurrence
        ? { ...master.recurrence, endType: "on", endDate: prevDayKey }
        : null;
      const prunedExcluded = (master.excluded_dates ?? []).filter((d) => d < occurrenceDateKey);

      await db.query(
        `UPDATE plans SET recurrence = $1::jsonb, excluded_dates = $2, updated_at = now() WHERE id = $3 AND user_id = $4`,
        [serializeRecurrence(trimmedRecurrence), prunedExcluded, master.id, userId]
      );
      const deletedOverrides = await db.query<{ item_id: string }>(
        `DELETE FROM plans WHERE user_id = $1 AND series_id = $2 AND original_date_key >= $3 RETURNING item_id`,
        [userId, master.id, occurrenceDateKey]
      );
      await cleanupOrphanItems(
        db,
        deletedOverrides.rows.map((r) => r.item_id)
      );
      return reply.code(204).send();
    }

    // scope === "all" or no scope
    let targetId = paramsParsed.data.id;
    let overrideItemIds: string[] = [];
    if (scope === "all") {
      const current = await fetchPlanById(db, paramsParsed.data.id, userId);
      if (!current) {
        return reply.code(404).send({ error: "NOT_FOUND" });
      }
      targetId = current.series_id ?? current.id;
      const overrideItems = await db.query<{ item_id: string }>(
        `SELECT item_id FROM plans WHERE user_id = $1 AND series_id = $2`,
        [userId, targetId]
      );
      overrideItemIds = overrideItems.rows.map((r) => r.item_id);
    }

    const res = await db.query<{ item_id: string }>(
      `DELETE FROM plans WHERE id = $1 AND user_id = $2 RETURNING item_id`,
      [targetId, userId]
    );
    if (!res.rowCount) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    await cleanupOrphanItems(db, [
      ...res.rows.map((r) => r.item_id),
      ...overrideItemIds,
    ]);
    return reply.code(204).send();
  });
}
