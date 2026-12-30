# Plans (Calendar & Timeline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a unified **Kế hoạch (Plans)** module to MeHub supporting tasks (with due dates) and events (with start/end times), P1–P4 priority levels with overdue highlighting, a vertical Agenda Timeline view, and a Vietnam-standard Month Calendar view (`T2 → CN`).

**Architecture:** One PostgreSQL table `plans` stores both `task` and `event` items scoped to `user_id`, exposed via Fastify REST endpoints under `/api/plans` with Zod validation. The React frontend uses zero calendar dependencies—pure TypeScript date helpers (`Intl.DateTimeFormat('vi-VN')`) and focused components styled with MeHub's existing Liquid Glass CSS utilities.

**Tech Stack:** Node.js, Fastify 5, PostgreSQL (`pg`), Zod, Vitest, React 19, TypeScript, Tailwind CSS v4, `lucide-react`.

**Spec:** [`docs/superpowers/specs/2026-12-31-plans-calendar-design.md`](../specs/2026-12-31-plans-calendar-design.md)

## Global Constraints

- Zero new npm dependencies in frontend or backend.
- Keep everything inside `src/frontend/src/` (single codebase for Web, Capacitor APK, and Tauri Desktop).
- Reuse existing Liquid Glass tokens: `glass-surface`, `glass-chrome`, `glass-control`, `glass-pill-active`, `glass-btn-primary`.
- All day-bucketing (`Quá hạn`, `Hôm nay`, `Ngày mai`, month grid cells) uses the device's **local timezone**.
- `allDay = true` tasks are NOT overdue until the end of their local calendar day (`23:59:59.999`).
- Priority levels: `1` = `P1` Khẩn cấp (`rose-500`), `2` = `P2` Cao (`amber-500`), `3` = `P3` Trung bình (`sky-500`), `4` = `P4` Thấp (`slate-400`).
- Follow existing backend convention: `registerPlanRoutes(app, db, requireAuth)`, always scope queries to `request.authUser!.id`.
- Mobile bottom nav must fit 4 tabs cleanly on `360px` viewports (`grid-cols-4`).

---

### Task 1: Database Schema & Backend `/api/plans` Routes + Tests

**Files:**
- Modify: `src/backend/src/db/schema.sql`
- Create: `src/backend/src/modules/plans/routes.ts`
- Modify: `src/backend/src/app.ts`
- Test: `src/backend/src/modules/plans/plans.test.ts`

**Interfaces:**
- Produces:
  - SQL table `plans` with columns: `id`, `user_id`, `kind`, `title`, `description`, `priority`, `status`, `all_day`, `start_at`, `end_at`, `due_at`, `tags`, `created_at`, `updated_at`.
  - Function `registerPlanRoutes(app: FastifyInstance, db: DbClient, requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>): void`
  - Endpoints:
    - `GET /api/plans?from=&to=&includeOverdue=&includeUnscheduled=&kind=&priority=&status=&tag=&q=` → `{ plans: PlanItem[] }`
    - `POST /api/plans` → `201 { plan: PlanItem }`
    - `PATCH /api/plans/:id` → `200 { plan: PlanItem }`
    - `DELETE /api/plans/:id` → `204`

- [ ] **Step 1: Write the failing test `src/backend/src/modules/plans/plans.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { parseEnv } from "../../config/env.js";
import type { DbClient } from "../../db/pool.js";
import { signAccessToken } from "../auth/tokens.js";

const env = parseEnv({
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
});

interface MockPlan {
  id: string;
  user_id: unknown;
  kind: "task" | "event";
  title: string;
  description: string | null;
  priority: number;
  status: "todo" | "in_progress" | "done";
  all_day: boolean;
  start_at: string | null;
  end_at: string | null;
  due_at: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

function createDb(): DbClient {
  const users = [
    { id: "u1", email: "a@test.local", display_name: "A", role: "member", is_active: true },
    { id: "u2", email: "b@test.local", display_name: "B", role: "member", is_active: true },
  ];
  const plans: MockPlan[] = [];

  return {
    async query<T>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim().toLowerCase();
      if (sql.includes("from users where id = $1")) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.startsWith("insert into plans")) {
        const id = `30000000-0000-0000-0000-${String(plans.length + 1).padStart(12, "0")}`;
        const now = new Date().toISOString();
        const row: MockPlan = {
          id,
          user_id: params[0],
          kind: params[1] as "task" | "event",
          title: String(params[2]),
          description: params[3] !== null ? String(params[3]) : null,
          priority: Number(params[4]),
          status: params[5] as "todo" | "in_progress" | "done",
          all_day: Boolean(params[6]),
          start_at: params[7] !== null ? String(params[7]) : null,
          end_at: params[8] !== null ? String(params[8]) : null,
          due_at: params[9] !== null ? String(params[9]) : null,
          tags: (params[10] as string[]) ?? [],
          created_at: now,
          updated_at: now,
        };
        plans.push(row);
        return { rows: [row] as T[], rowCount: 1 };
      }
      if (sql.startsWith("select * from plans where id = $1 and user_id = $2")) {
        const found = plans.filter((p) => p.id === params[0] && p.user_id === params[1]);
        return { rows: found as T[], rowCount: found.length };
      }
      if (sql.startsWith("select * from plans where user_id = $1")) {
        const rows = plans
          .filter((p) => p.user_id === params[0])
          .sort((a, b) => {
            const doneDiff = Number(a.status === "done") - Number(b.status === "done");
            if (doneDiff !== 0) return doneDiff;
            if (a.priority !== b.priority) return a.priority - b.priority;
            const ta = a.due_at ?? a.start_at;
            const tb = b.due_at ?? b.start_at;
            if (ta && tb) return ta.localeCompare(tb);
            if (ta) return -1;
            if (tb) return 1;
            return b.created_at.localeCompare(a.created_at);
          });
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (sql.startsWith("update plans set")) {
        const plan = plans.find((p) => p.id === params[10] && p.user_id === params[11]);
        if (!plan) return { rows: [] as T[], rowCount: 0 };
        plan.kind = params[0] as "task" | "event";
        plan.title = String(params[1]);
        plan.description = params[2] !== null ? String(params[2]) : null;
        plan.priority = Number(params[3]);
        plan.status = params[4] as "todo" | "in_progress" | "done";
        plan.all_day = Boolean(params[5]);
        plan.start_at = params[6] !== null ? String(params[6]) : null;
        plan.end_at = params[7] !== null ? String(params[7]) : null;
        plan.due_at = params[8] !== null ? String(params[8]) : null;
        plan.tags = (params[9] as string[]) ?? [];
        plan.updated_at = new Date().toISOString();
        return { rows: [plan] as T[], rowCount: 1 };
      }
      if (sql.startsWith("delete from plans where id = $1 and user_id = $2")) {
        const idx = plans.findIndex((p) => p.id === params[0] && p.user_id === params[1]);
        if (idx === -1) return { rows: [] as T[], rowCount: 0 };
        plans.splice(idx, 1);
        return { rows: [{ id: params[0] }] as T[], rowCount: 1 };
      }
      throw new Error(`Unhandled query: ${sql}`);
    },
  };
}

describe("plans routes", () => {
  it("validates event startAt and endAt >= startAt", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const missingStart = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { kind: "event", title: "Meeting" },
    });
    expect(missingStart.statusCode).toBe(400);

    const reversedRange = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Meeting",
        startAt: "2026-12-31T10:00:00.000Z",
        endAt: "2026-12-31T09:00:00.000Z",
      },
    });
    expect(reversedRange.statusCode).toBe(400);

    await app.close();
  });

  it("supports CRUD, status toggle, sorting, and user isolation", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);
    const tokenB = signAccessToken({ id: "u2", role: "member" }, env);

    const taskLow = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { kind: "task", title: "Low", priority: 4, dueAt: "2026-12-31T08:00:00.000Z" },
    });
    expect(taskLow.statusCode).toBe(201);

    const taskUrgent = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "task",
        title: "Urgent",
        priority: 1,
        dueAt: "2026-12-31T12:00:00.000Z",
        tags: ["work"],
      },
    });
    expect(taskUrgent.statusCode).toBe(201);
    const urgentId = taskUrgent.json().plan.id;

    const eventRes = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Standup",
        priority: 2,
        startAt: "2026-12-31T09:00:00.000Z",
        endAt: "2026-12-31T09:30:00.000Z",
      },
    });
    expect(eventRes.statusCode).toBe(201);

    const listA = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Urgent",
      "Standup",
      "Low",
    ]);

    const listB = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(listB.json().plans).toEqual([]);

    const patchB = await app.inject({
      method: "PATCH",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { status: "done" },
    });
    expect(patchB.statusCode).toBe(404);

    const patchA = await app.inject({
      method: "PATCH",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { status: "done" },
    });
    expect(patchA.statusCode).toBe(200);
    expect(patchA.json().plan.status).toBe("done");

    const delA = await app.inject({
      method: "DELETE",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delA.statusCode).toBe(204);

    await app.close();
  });

  it("rejects invalid priority query and invalid UUID", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const badPriority = await app.inject({
      method: "GET",
      url: "/api/plans?priority=9",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badPriority.statusCode).toBe(400);

    const badId = await app.inject({
      method: "DELETE",
      url: "/api/plans/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badId.statusCode).toBe(400);

    await app.close();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd src/backend && npm test -- src/modules/plans/plans.test.ts`
Expected: FAIL (404 / routes not registered yet).

- [ ] **Step 3: Add `plans` table to `src/backend/src/db/schema.sql`**

Append to the end of `src/backend/src/db/schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'event')),
  title TEXT NOT NULL,
  description TEXT,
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
CREATE INDEX IF NOT EXISTS idx_plans_user_id ON plans(user_id);
CREATE INDEX IF NOT EXISTS idx_plans_user_start ON plans(user_id, start_at);
CREATE INDEX IF NOT EXISTS idx_plans_user_due ON plans(user_id, due_at);
```

- [ ] **Step 4: Implement `src/backend/src/modules/plans/routes.ts` and register in `src/backend/src/app.ts`**

Create `src/backend/src/modules/plans/routes.ts`:

```ts
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DbClient } from "../../db/pool.js";

const planKindSchema = z.enum(["task", "event"]);
const planStatusSchema = z.enum(["todo", "in_progress", "done"]);
const isoDateSchema = z.string().datetime({ offset: true });

const tagsSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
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
  start_at: string | null;
  end_at: string | null;
  due_at: string | null;
  tags: string[] | null;
  created_at: string;
  updated_at: string;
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
    startAt: row.start_at,
    endAt: row.end_at,
    dueAt: row.due_at,
    tags: row.tags ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
}): { ok: true; startAt: string | null; endAt: string | null; dueAt: string | null } | { ok: false; message: string } {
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
    if (query.q?.trim()) {
      params.push(`%${query.q.trim()}%`);
      conditions.push(`(title ILIKE $${params.length} OR COALESCE(description, '') ILIKE $${params.length})`);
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
          rangeBranches.push(`(kind = 'task' AND status <> 'done' AND due_at IS NOT NULL AND due_at < $${fromIdx})`);
        }
      } else if (query.from) {
        params.push(query.from);
        const fromIdx = params.length;
        rangeBranches.push(`(kind = 'event' AND COALESCE(end_at, start_at) >= $${fromIdx})`);
        rangeBranches.push(`(kind = 'task' AND due_at IS NOT NULL AND due_at >= $${fromIdx})`);
        if (includeOverdue) {
          rangeBranches.push(`(kind = 'task' AND status <> 'done' AND due_at IS NOT NULL AND due_at < $${fromIdx})`);
        }
      } else if (query.to) {
        params.push(query.to);
        const toIdx = params.length;
        rangeBranches.push(`(kind = 'event' AND start_at <= $${toIdx})`);
        rangeBranches.push(`(kind = 'task' AND due_at IS NOT NULL AND due_at <= $${toIdx})`);
      }
      if (includeUnscheduled) {
        rangeBranches.push(`(kind = 'task' AND due_at IS NULL)`);
      }
      if (rangeBranches.length > 0) {
        conditions.push(`(${rangeBranches.join(" OR ")})`);
      }
    } else if (!includeUnscheduled && query.includeUnscheduled === "false") {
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
      `INSERT INTO plans (user_id, kind, title, description, priority, status, all_day, start_at, end_at, due_at, tags)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
      parsed.data.startAt !== undefined ? parsed.data.startAt : current.start_at;
    const nextEndAt = parsed.data.endAt !== undefined ? parsed.data.endAt : current.end_at;
    const nextDueAt = parsed.data.dueAt !== undefined ? parsed.data.dueAt : current.due_at;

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
```

Register in `src/backend/src/app.ts`:

```ts
import { registerPlanRoutes } from "./modules/plans/routes.js";
// inside buildApp, right after registerLinkRoutes(app, db, requireAuth);
registerPlanRoutes(app, db, requireAuth);
```

- [ ] **Step 5: Run backend tests to verify they pass**

Run: `cd src/backend && npm test`
Expected: ALL tests pass (including `plans.test.ts`).

- [ ] **Step 6: Commit**

```bash
git add src/backend/src/db/schema.sql src/backend/src/modules/plans/routes.ts src/backend/src/modules/plans/plans.test.ts src/backend/src/app.ts
git commit -m "feat(backend): add plans schema, REST routes, and tests"
```

---

### Task 2: Frontend Types, Priority Config & Date Utilities

**Files:**
- Modify: `src/frontend/src/lib/types.ts`
- Create: `src/frontend/src/features/plans/priority.ts`
- Create: `src/frontend/src/features/plans/dateUtils.ts`

**Interfaces:**
- Produces:
  - Types in `lib/types.ts`: `PlanKind`, `PlanPriority`, `PlanStatus`, `PlanItem`.
  - `priority.ts`: `PRIORITY_META`, `PRIORITY_LIST`.
  - `dateUtils.ts`: `toLocalDateKey`, `fromLocalDateKey`, `startOfLocalDay`, `endOfLocalDay`, `buildMonthGrid`, `formatMonthTitle`, `formatDayHeading`, `formatShortTime`, `formatPlanWhen`, `isPlanOverdue`, `planOccursOnDateKey`, `comparePlans`, `groupPlansForTimeline`, `toDatetimeLocalValue`, `fromDatetimeLocalValue`.

- [ ] **Step 1: Add plan types to `src/frontend/src/lib/types.ts`**

Append:

```ts
export type PlanKind = "task" | "event";
export type PlanPriority = 1 | 2 | 3 | 4;
export type PlanStatus = "todo" | "in_progress" | "done";

export interface PlanItem {
  id: string;
  kind: PlanKind;
  title: string;
  description: string | null;
  priority: PlanPriority;
  status: PlanStatus;
  allDay: boolean;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}
```

- [ ] **Step 2: Create `src/frontend/src/features/plans/priority.ts`**

```ts
import type { PlanPriority } from "../../lib/types";

export interface PriorityMeta {
  value: PlanPriority;
  code: string;
  label: string;
  shortLabel: string;
  borderClass: string;
  dotClass: string;
  badgeClass: string;
  ringClass: string;
  chipClass: string;
  buttonActiveClass: string;
}

export const PRIORITY_META: Record<PlanPriority, PriorityMeta> = {
  1: {
    value: 1,
    code: "P1",
    label: "Khẩn cấp",
    shortLabel: "Khẩn",
    borderClass: "border-l-[3px] border-l-rose-500",
    dotClass: "bg-rose-500",
    badgeClass: "bg-rose-500/15 text-rose-700 border-rose-500/25",
    ringClass: "border-rose-500 text-rose-600",
    chipClass: "bg-rose-500/15 text-rose-800 border border-rose-500/20",
    buttonActiveClass: "bg-rose-500/20 text-rose-800 border-rose-500/50",
  },
  2: {
    value: 2,
    code: "P2",
    label: "Cao",
    shortLabel: "Cao",
    borderClass: "border-l-[3px] border-l-amber-500",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-800 border-amber-500/25",
    ringClass: "border-amber-500 text-amber-600",
    chipClass: "bg-amber-500/15 text-amber-900 border border-amber-500/20",
    buttonActiveClass: "bg-amber-500/20 text-amber-900 border-amber-500/50",
  },
  3: {
    value: 3,
    code: "P3",
    label: "Trung bình",
    shortLabel: "TB",
    borderClass: "border-l-[3px] border-l-sky-500",
    dotClass: "bg-sky-500",
    badgeClass: "bg-sky-500/15 text-sky-800 border-sky-500/25",
    ringClass: "border-sky-500 text-sky-600",
    chipClass: "bg-sky-500/15 text-sky-900 border border-sky-500/20",
    buttonActiveClass: "bg-sky-500/20 text-sky-900 border-sky-500/50",
  },
  4: {
    value: 4,
    code: "P4",
    label: "Thấp",
    shortLabel: "Thấp",
    borderClass: "border-l-[2px] border-l-slate-400",
    dotClass: "bg-slate-400",
    badgeClass: "bg-slate-500/12 text-slate-700 border-slate-400/25",
    ringClass: "border-slate-400 text-slate-600",
    chipClass: "bg-slate-500/12 text-slate-800 border border-slate-400/20",
    buttonActiveClass: "bg-slate-500/20 text-slate-900 border-slate-500/40",
  },
};

export const PRIORITY_LIST: PriorityMeta[] = [
  PRIORITY_META[1],
  PRIORITY_META[2],
  PRIORITY_META[3],
  PRIORITY_META[4],
];
```

- [ ] **Step 3: Create `src/frontend/src/features/plans/dateUtils.ts`**

```ts
import type { PlanItem } from "../../lib/types";

export interface CalendarCell {
  date: Date;
  key: string;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface TimelineGroup {
  id: string;
  label: string;
  dateKey?: string;
  tone: "overdue" | "today" | "default" | "unscheduled";
  items: PlanItem[];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function fromLocalDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function buildMonthGrid(year: number, monthIndex: number, now = new Date()): CalendarCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Monday-first index (T2 = 0 ... CN = 6)
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - mondayOffset);
  const todayKey = toLocalDateKey(now);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = addDays(gridStart, i);
    const key = toLocalDateKey(date);
    cells.push({
      date,
      key,
      inCurrentMonth: date.getMonth() === monthIndex && date.getFullYear() === year,
      isToday: key === todayKey,
    });
  }
  return cells;
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  return `Tháng ${monthIndex + 1}, ${year}`;
}

export function formatDayHeading(date: Date): string {
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(date);
  const dayMonth = `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatPlanWhen(plan: PlanItem): string {
  if (plan.kind === "task") {
    if (!plan.dueAt) return "Chưa xếp lịch";
    const d = new Date(plan.dueAt);
    if (Number.isNaN(d.getTime())) return "";
    const datePart = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
    return plan.allDay ? `Cả ngày · ${datePart}` : `Hạn ${formatShortTime(plan.dueAt)} · ${datePart}`;
  }
  if (!plan.startAt) return "";
  const start = new Date(plan.startAt);
  const startDate = `${pad2(start.getDate())}/${pad2(start.getMonth() + 1)}`;
  if (plan.allDay) {
    if (plan.endAt) {
      const end = new Date(plan.endAt);
      const endDate = `${pad2(end.getDate())}/${pad2(end.getMonth() + 1)}`;
      if (endDate !== startDate) return `Cả ngày · ${startDate} – ${endDate}`;
    }
    return `Cả ngày · ${startDate}`;
  }
  const startTime = formatShortTime(plan.startAt);
  if (plan.endAt) {
    const end = new Date(plan.endAt);
    const endDate = `${pad2(end.getDate())}/${pad2(end.getMonth() + 1)}`;
    const endTime = formatShortTime(plan.endAt);
    if (endDate !== startDate) {
      return `${startTime} ${startDate} – ${endTime} ${endDate}`;
    }
    return `${startTime} – ${endTime}`;
  }
  return startTime;
}

export function isPlanOverdue(plan: PlanItem, now = new Date()): boolean {
  if (plan.kind !== "task" || plan.status === "done" || !plan.dueAt) return false;
  const due = new Date(plan.dueAt);
  if (Number.isNaN(due.getTime())) return false;
  if (plan.allDay) {
    return now.getTime() > endOfLocalDay(due).getTime();
  }
  return now.getTime() > due.getTime();
}

export function planOccursOnDateKey(plan: PlanItem, dateKey: string): boolean {
  if (plan.kind === "task") {
    if (!plan.dueAt) return false;
    return toLocalDateKey(new Date(plan.dueAt)) === dateKey;
  }
  if (!plan.startAt) return false;
  const startKey = toLocalDateKey(new Date(plan.startAt));
  const endKey = plan.endAt ? toLocalDateKey(new Date(plan.endAt)) : startKey;
  return dateKey >= startKey && dateKey <= endKey;
}

export function comparePlans(a: PlanItem, b: PlanItem): number {
  const doneDiff = Number(a.status === "done") - Number(b.status === "done");
  if (doneDiff !== 0) return doneDiff;
  if (a.priority !== b.priority) return a.priority - b.priority;
  const ta = a.kind === "task" ? a.dueAt : a.startAt;
  const tb = b.kind === "task" ? b.dueAt : b.startAt;
  if (ta && tb) return Date.parse(ta) - Date.parse(tb);
  if (ta) return -1;
  if (tb) return 1;
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

export function groupPlansForTimeline(plans: PlanItem[], now = new Date()): TimelineGroup[] {
  const todayStart = startOfLocalDay(now);
  const todayKey = toLocalDateKey(todayStart);
  const tomorrowKey = toLocalDateKey(addDays(todayStart, 1));
  const next7EndKey = toLocalDateKey(addDays(todayStart, 7));

  const overdue: PlanItem[] = [];
  const today: PlanItem[] = [];
  const tomorrow: PlanItem[] = [];
  const nextDaysMap = new Map<string, PlanItem[]>();
  const later: PlanItem[] = [];
  const unscheduled: PlanItem[] = [];

  for (const plan of plans) {
    if (plan.kind === "task" && !plan.dueAt) {
      unscheduled.push(plan);
      continue;
    }
    if (isPlanOverdue(plan, now)) {
      overdue.push(plan);
      continue;
    }
    const anchorIso = plan.kind === "task" ? plan.dueAt : plan.startAt;
    if (!anchorIso) {
      unscheduled.push(plan);
      continue;
    }
    const anchorDate = new Date(anchorIso);
    const key = toLocalDateKey(anchorDate);
    if (key === todayKey) {
      today.push(plan);
    } else if (key === tomorrowKey) {
      tomorrow.push(plan);
    } else if (key > tomorrowKey && key <= next7EndKey) {
      const bucket = nextDaysMap.get(key) ?? [];
      bucket.push(plan);
      nextDaysMap.set(key, bucket);
    } else if (key > next7EndKey) {
      later.push(plan);
    } else {
      // Past events or completed past tasks still group into their day under "Sau đó" isn't right; skip unless done today
      today.push(plan);
    }
  }

  const groups: TimelineGroup[] = [];
  if (overdue.length > 0) {
    groups.push({ id: "overdue", label: "Quá hạn", tone: "overdue", items: overdue.sort(comparePlans) });
  }
  groups.push({
    id: "today",
    label: `Hôm nay · ${formatDayHeading(todayStart)}`,
    dateKey: todayKey,
    tone: "today",
    items: today.sort(comparePlans),
  });
  if (tomorrow.length > 0) {
    groups.push({
      id: "tomorrow",
      label: `Ngày mai · ${formatDayHeading(addDays(todayStart, 1))}`,
      dateKey: tomorrowKey,
      tone: "default",
      items: tomorrow.sort(comparePlans),
    });
  }
  for (const key of Array.from(nextDaysMap.keys()).sort()) {
    groups.push({
      id: `day-${key}`,
      label: formatDayHeading(fromLocalDateKey(key)),
      dateKey: key,
      tone: "default",
      items: (nextDaysMap.get(key) ?? []).sort(comparePlans),
    });
  }
  if (later.length > 0) {
    groups.push({ id: "later", label: "Sau đó", tone: "default", items: later.sort(comparePlans) });
  }
  if (unscheduled.length > 0) {
    groups.push({
      id: "unscheduled",
      label: "Chưa xếp lịch",
      tone: "unscheduled",
      items: unscheduled.sort(comparePlans),
    });
  }
  return groups;
}

export function toDatetimeLocalValue(iso: string | null, defaultDateKey?: string): string {
  const date = iso ? new Date(iso) : defaultDateKey ? fromLocalDateKey(defaultDateKey) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  if (!iso) {
    date.setHours(9, 0, 0, 0);
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function toDateOnlyValue(iso: string | null, defaultDateKey?: string): string {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return toLocalDateKey(d);
  }
  return defaultDateKey ?? toLocalDateKey(new Date());
}

export function fromDatetimeLocalValue(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function fromDateOnlyValue(value: string): string | null {
  if (!value.trim()) return null;
  const d = fromLocalDateKey(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
```

- [ ] **Step 4: Type-check frontend**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/frontend/src/lib/types.ts src/frontend/src/features/plans/priority.ts src/frontend/src/features/plans/dateUtils.ts
git commit -m "feat(frontend): add plan types, priority tokens, and date helpers"
```

---

### Task 3: Frontend `PlanCard.tsx` and `PlanModal.tsx`

**Files:**
- Create: `src/frontend/src/features/plans/PlanCard.tsx`
- Create: `src/frontend/src/features/plans/PlanModal.tsx`

**Interfaces:**
- Consumes: `PlanItem`, `PlanKind`, `PlanPriority`, `PlanStatus` from `lib/types.ts`; `PRIORITY_META`, `PRIORITY_LIST` from `priority.ts`; `formatPlanWhen`, `isPlanOverdue`, `toDatetimeLocalValue`, `toDateOnlyValue`, `fromDatetimeLocalValue`, `fromDateOnlyValue` from `dateUtils.ts`.
- Produces:
  - `PlanCard({ plan, onToggleDone, onEdit, onDelete, compact? })`
  - `PlanModal({ open, initialPlan, defaultDateKey, saving, error, onClose, onSave })` with `PlanFormPayload`.

- [ ] **Step 1: Create `src/frontend/src/features/plans/PlanCard.tsx`**

```tsx
import { AlertCircle, CalendarClock, Check, Clock, Pencil, Trash2 } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import { formatPlanWhen, isPlanOverdue } from "./dateUtils";
import { PRIORITY_META } from "./priority";

interface PlanCardProps {
  plan: PlanItem;
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
}

export function PlanCard({ plan, onToggleDone, onEdit, onDelete }: PlanCardProps) {
  const meta = PRIORITY_META[plan.priority];
  const isDone = plan.status === "done";
  const overdue = isPlanOverdue(plan);
  const whenLabel = formatPlanWhen(plan);

  return (
    <article
      className={`glass-surface group flex items-start gap-3 rounded-2xl px-3.5 py-3 transition ${meta.borderClass} ${
        isDone ? "opacity-55" : ""
      }`}
    >
      {plan.kind === "task" ? (
        <button
          type="button"
          onClick={() => onToggleDone(plan)}
          aria-label={isDone ? `Đánh dấu chưa xong: ${plan.title}` : `Đánh dấu hoàn thành: ${plan.title}`}
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
            isDone
              ? "border-emerald-500 bg-emerald-500 text-white"
              : `${meta.ringClass} bg-white/55 hover:bg-white/85`
          }`}
        >
          {isDone && <Check className="h-3 w-3 stroke-[3]" />}
        </button>
      ) : (
        <div
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${meta.badgeClass}`}
          title="Sự kiện"
        >
          <Clock className="h-3 w-3" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3
            className={`text-sm font-semibold text-slate-900 ${
              isDone ? "line-through text-slate-600" : ""
            }`}
          >
            {plan.title}
          </h3>
          <span
            className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${meta.badgeClass}`}
          >
            {meta.code}
          </span>
          {overdue && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-rose-700">
              <AlertCircle className="h-2.5 w-2.5" />
              Quá hạn
            </span>
          )}
          {plan.status === "in_progress" && !isDone && (
            <span className="inline-flex items-center rounded-full border border-sky-500/25 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-800">
              Đang làm
            </span>
          )}
        </div>

        {plan.description && (
          <p className="mt-1 line-clamp-2 text-xs text-slate-600">{plan.description}</p>
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
          {whenLabel && (
            <span className={`inline-flex items-center gap-1 ${overdue ? "font-medium text-rose-700" : ""}`}>
              <CalendarClock className="h-3 w-3" />
              {whenLabel}
            </span>
          )}
          {plan.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-white/60 bg-white/45 px-2 py-0.5 text-[10px] font-medium text-slate-700"
            >
              #{tag}
            </span>
          ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 opacity-85 transition md:opacity-0 md:group-hover:opacity-100">
        <button
          type="button"
          onClick={() => onEdit(plan)}
          aria-label={`Sửa ${plan.title}`}
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:text-sky-700"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(plan)}
          aria-label={`Xóa ${plan.title}`}
          className="glass-control flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:text-rose-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}
```

- [ ] **Step 2: Create `src/frontend/src/features/plans/PlanModal.tsx`**

```tsx
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import type { PlanItem, PlanKind, PlanPriority, PlanStatus } from "../../lib/types";
import {
  fromDateOnlyValue,
  fromDatetimeLocalValue,
  toDateOnlyValue,
  toDatetimeLocalValue,
} from "./dateUtils";
import { PRIORITY_LIST } from "./priority";

export interface PlanFormPayload {
  kind: PlanKind;
  title: string;
  description: string | null;
  priority: PlanPriority;
  status: PlanStatus;
  allDay: boolean;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  tags: string[];
}

interface PlanModalProps {
  open: boolean;
  initialPlan: PlanItem | null;
  defaultDateKey: string;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: PlanFormPayload) => Promise<void>;
}

function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(",")) {
    const t = part.trim();
    if (t && !seen.has(t)) seen.add(t);
  }
  return Array.from(seen).slice(0, 20);
}

export function PlanModal({
  open,
  initialPlan,
  defaultDateKey,
  saving,
  error,
  onClose,
  onSave,
}: PlanModalProps) {
  const [kind, setKind] = useState<PlanKind>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<PlanPriority>(3);
  const [status, setStatus] = useState<PlanStatus>("todo");
  const [allDay, setAllDay] = useState(false);
  const [dueInput, setDueInput] = useState("");
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (initialPlan) {
      setKind(initialPlan.kind);
      setTitle(initialPlan.title);
      setDescription(initialPlan.description ?? "");
      setPriority(initialPlan.priority);
      setStatus(initialPlan.status);
      setAllDay(initialPlan.allDay);
      setDueInput(
        initialPlan.dueAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.dueAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.dueAt, defaultDateKey)
          : ""
      );
      setStartInput(
        initialPlan.startAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.startAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.startAt, defaultDateKey)
          : toDatetimeLocalValue(null, defaultDateKey)
      );
      setEndInput(
        initialPlan.endAt
          ? initialPlan.allDay
            ? toDateOnlyValue(initialPlan.endAt, defaultDateKey)
            : toDatetimeLocalValue(initialPlan.endAt, defaultDateKey)
          : ""
      );
      setTagsInput(initialPlan.tags.join(", "));
    } else {
      setKind("task");
      setTitle("");
      setDescription("");
      setPriority(3);
      setStatus("todo");
      setAllDay(false);
      setDueInput(toDatetimeLocalValue(null, defaultDateKey));
      setStartInput(toDatetimeLocalValue(null, defaultDateKey));
      setEndInput("");
      setTagsInput("");
    }
  }, [open, initialPlan, defaultDateKey]);

  if (!open) return null;

  function handleAllDayChange(next: boolean) {
    setAllDay(next);
    if (next) {
      setDueInput((prev) => (prev ? prev.slice(0, 10) : ""));
      setStartInput((prev) => (prev ? prev.slice(0, 10) : defaultDateKey));
      setEndInput((prev) => (prev ? prev.slice(0, 10) : ""));
    } else {
      setDueInput((prev) => (prev ? `${prev.slice(0, 10)}T09:00` : ""));
      setStartInput((prev) => (prev ? `${prev.slice(0, 10)}T09:00` : `${defaultDateKey}T09:00`));
      setEndInput((prev) => (prev ? `${prev.slice(0, 10)}T10:00` : ""));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!title.trim()) {
      setLocalError("Vui lòng nhập tiêu đề kế hoạch.");
      return;
    }

    const toIso = allDay ? fromDateOnlyValue : fromDatetimeLocalValue;
    const payload: PlanFormPayload = {
      kind,
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priority,
      status,
      allDay,
      startAt: kind === "event" ? toIso(startInput) : null,
      endAt: kind === "event" && endInput ? toIso(endInput) : null,
      dueAt: kind === "task" && dueInput ? toIso(dueInput) : null,
      tags: parseTags(tagsInput),
    };

    if (kind === "event" && !payload.startAt) {
      setLocalError("Sự kiện bắt buộc phải có thời gian bắt đầu.");
      return;
    }
    if (
      kind === "event" &&
      payload.startAt &&
      payload.endAt &&
      Date.parse(payload.endAt) < Date.parse(payload.startAt)
    ) {
      setLocalError("Thời gian kết thúc phải sau hoặc bằng thời gian bắt đầu.");
      return;
    }

    await onSave(payload);
  }

  const displayError = localError || error;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/25 p-3 backdrop-blur-sm md:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-modal-title"
        className="glass-surface max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[28px] p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="plan-modal-title" className="text-base font-semibold text-slate-900">
            {initialPlan ? "Chỉnh sửa kế hoạch" : "Thêm kế hoạch mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {/* Kind segmented control */}
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/60 bg-white/40 p-1">
            {(["task", "event"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  kind === k ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
                }`}
              >
                {k === "task" ? "Công việc (Task)" : "Sự kiện (Event)"}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Tiêu đề *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={kind === "task" ? "Ví dụ: Nộp báo cáo đồ án" : "Ví dụ: Họp nhóm dự án"}
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-400 focus:bg-white/80"
              autoFocus
            />
          </div>

          {/* Priority quick buttons */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Mức độ ưu tiên</label>
            <div className="grid grid-cols-4 gap-1.5">
              {PRIORITY_LIST.map((p) => {
                const active = priority === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setPriority(p.value)}
                    className={`flex flex-col items-center gap-0.5 rounded-2xl border px-2 py-2 text-[11px] font-semibold transition ${
                      active
                        ? p.buttonActiveClass
                        : "border-white/60 bg-white/45 text-slate-700 hover:bg-white/70"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                    <span>{p.code} · {p.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* All day toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/60 bg-white/40 px-3.5 py-2">
            <span className="text-xs font-medium text-slate-800">Cả ngày (không cần giờ cụ thể)</span>
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => handleAllDayChange(e.target.checked)}
              className="h-4 w-4 accent-sky-600"
            />
          </label>

          {/* Date/Time fields */}
          {kind === "task" ? (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">Hạn chót (để trống = chưa xếp lịch)</label>
                {dueInput && (
                  <button
                    type="button"
                    onClick={() => setDueInput("")}
                    className="text-[11px] font-medium text-sky-700 hover:underline"
                  >
                    Xóa hạn
                  </button>
                )}
              </div>
              <input
                type={allDay ? "date" : "datetime-local"}
                value={dueInput}
                onChange={(e) => setDueInput(e.target.value)}
                className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Bắt đầu *</label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  className="w-full rounded-2xl border border-white/60 bg-white/60 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kết thúc</label>
                <input
                  type={allDay ? "date" : "datetime-local"}
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  className="w-full rounded-2xl border border-white/60 bg-white/60 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
                />
              </div>
            </div>
          )}

          {/* Status */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Trạng thái</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PlanStatus)}
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            >
              <option value="todo">Chưa làm</option>
              <option value="in_progress">Đang làm</option>
              <option value="done">Đã xong</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Mô tả</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Ghi chú ngắn gọn, địa điểm, đường dẫn họp…"
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Thẻ (cách nhau bằng dấu phẩy)</label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="học tập, công việc, cá nhân"
              className="w-full rounded-2xl border border-white/60 bg-white/60 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-400"
            />
          </div>

          {displayError && (
            <p className="rounded-2xl border border-rose-500/25 bg-rose-500/12 px-3 py-2 text-xs font-medium text-rose-700">
              {displayError}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="glass-control flex-1 rounded-2xl px-4 py-2.5 text-sm font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="glass-btn-primary inline-flex flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{initialPlan ? "Lưu thay đổi" : "Tạo kế hoạch"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Type-check frontend**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/plans/PlanCard.tsx src/frontend/src/features/plans/PlanModal.tsx
git commit -m "feat(frontend): add PlanCard and PlanModal components"
```

---

### Task 4: Frontend `PlansTimeline.tsx` and `PlansMonthGrid.tsx`

**Files:**
- Create: `src/frontend/src/features/plans/PlansTimeline.tsx`
- Create: `src/frontend/src/features/plans/PlansMonthGrid.tsx`

**Interfaces:**
- Consumes: `PlanItem`, `PlanCard`, `PRIORITY_META`, `buildMonthGrid`, `comparePlans`, `formatDayHeading`, `formatMonthTitle`, `fromLocalDateKey`, `groupPlansForTimeline`, `planOccursOnDateKey`.
- Produces:
  - `PlansTimeline({ plans, onToggleDone, onEdit, onDelete, onQuickAdd })`
  - `PlansMonthGrid({ year, monthIndex, selectedDateKey, plans, onPrevMonth, onNextMonth, onJumpToday, onSelectDate, onToggleDone, onEdit, onDelete, onQuickAdd })`

- [ ] **Step 1: Create `src/frontend/src/features/plans/PlansTimeline.tsx`**

```tsx
import { useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import { groupPlansForTimeline } from "./dateUtils";
import { PlanCard } from "./PlanCard";

interface PlansTimelineProps {
  plans: PlanItem[];
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey?: string) => void;
}

export function PlansTimeline({
  plans,
  onToggleDone,
  onEdit,
  onDelete,
  onQuickAdd,
}: PlansTimelineProps) {
  const [unscheduledOpen, setUnscheduledOpen] = useState(true);
  const groups = groupPlansForTimeline(plans);

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const isToday = group.tone === "today";
        const isOverdue = group.tone === "overdue";
        const isUnscheduled = group.tone === "unscheduled";

        const p1Count = group.items.filter((i) => i.priority === 1 && i.status !== "done").length;
        const eventCount = group.items.filter((i) => i.kind === "event").length;
        const taskItems = group.items.filter((i) => i.kind === "task");
        const taskDone = taskItems.filter((i) => i.status === "done").length;

        return (
          <section
            key={group.id}
            className={`rounded-[24px] p-3.5 ${
              isOverdue
                ? "border border-rose-500/25 bg-rose-500/8"
                : "glass-surface"
            }`}
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isUnscheduled ? (
                  <button
                    type="button"
                    onClick={() => setUnscheduledOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-slate-900"
                  >
                    {unscheduledOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-600" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-600" />
                    )}
                    <span>{group.label}</span>
                  </button>
                ) : (
                  <h2
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                      isOverdue ? "text-rose-700" : "text-slate-900"
                    }`}
                  >
                    {isOverdue && <AlertCircle className="h-4 w-4" />}
                    <span>{group.label}</span>
                  </h2>
                )}

                <span className="rounded-full bg-white/55 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {group.items.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                {isToday && (
                  <>
                    {p1Count > 0 && (
                      <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700">
                        {p1Count} P1
                      </span>
                    )}
                    {eventCount > 0 && <span>{eventCount} sự kiện</span>}
                    {taskItems.length > 0 && (
                      <span>
                        {taskDone}/{taskItems.length} xong
                      </span>
                    )}
                  </>
                )}
                {group.dateKey && (
                  <button
                    type="button"
                    onClick={() => onQuickAdd(group.dateKey)}
                    className="glass-control inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-sky-700"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm</span>
                  </button>
                )}
              </div>
            </div>

            {isUnscheduled && !unscheduledOpen ? null : group.items.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/60 bg-white/25 px-3 py-4 text-center text-xs text-slate-600">
                Hôm nay chưa có kế hoạch nào.
              </p>
            ) : (
              <div className="space-y-2">
                {group.items.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    onToggleDone={onToggleDone}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Create `src/frontend/src/features/plans/PlansMonthGrid.tsx`**

```tsx
import { useMemo } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { PlanItem } from "../../lib/types";
import {
  buildMonthGrid,
  comparePlans,
  formatDayHeading,
  formatMonthTitle,
  fromLocalDateKey,
  planOccursOnDateKey,
} from "./dateUtils";
import { PlanCard } from "./PlanCard";
import { PRIORITY_META } from "./priority";

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface PlansMonthGridProps {
  year: number;
  monthIndex: number;
  selectedDateKey: string;
  plans: PlanItem[];
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDate: (dateKey: string) => void;
  onToggleDone: (plan: PlanItem) => void;
  onEdit: (plan: PlanItem) => void;
  onDelete: (plan: PlanItem) => void;
  onQuickAdd: (dateKey: string) => void;
}

export function PlansMonthGrid({
  year,
  monthIndex,
  selectedDateKey,
  plans,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDate,
  onToggleDone,
  onEdit,
  onDelete,
  onQuickAdd,
}: PlansMonthGridProps) {
  const cells = useMemo(() => buildMonthGrid(year, monthIndex), [year, monthIndex]);

  const plansByDay = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const cell of cells) {
      const items = plans.filter((p) => planOccursOnDateKey(p, cell.key)).sort(comparePlans);
      if (items.length > 0) map.set(cell.key, items);
    }
    return map;
  }, [cells, plans]);

  const selectedItems = plansByDay.get(selectedDateKey) ?? [];

  return (
    <div className="space-y-4">
      <div className="glass-surface rounded-[28px] p-3 sm:p-4">
        {/* Month navigation header */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrevMonth}
              aria-label="Tháng trước"
              className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="min-w-[128px] text-center text-sm font-semibold text-slate-900 sm:text-base">
              {formatMonthTitle(year, monthIndex)}
            </h2>
            <button
              type="button"
              onClick={onNextMonth}
              aria-label="Tháng sau"
              className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onJumpToday}
            className="glass-control rounded-full px-3 py-1.5 text-xs font-semibold text-sky-800"
          >
            Hôm nay
          </button>
        </div>

        {/* Weekday headers */}
        <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-600">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        {/* 6x7 day grid */}
        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell) => {
            const items = plansByDay.get(cell.key) ?? [];
            const isSelected = cell.key === selectedDateKey;
            const overflowDesktop = Math.max(0, items.length - 3);
            const overflowMobile = Math.max(0, items.length - 4);

            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => onSelectDate(cell.key)}
                className={`flex min-h-[54px] flex-col items-stretch rounded-2xl border p-1.5 text-left transition sm:min-h-[86px] sm:p-2 ${
                  isSelected
                    ? "border-sky-500/70 bg-white/75 shadow-[0_4px_14px_-4px_rgba(2,132,199,0.3)]"
                    : cell.inCurrentMonth
                      ? "border-white/50 bg-white/35 hover:bg-white/55"
                      : "border-transparent bg-white/15 opacity-50 hover:opacity-75"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${
                      cell.isToday
                        ? "bg-sky-500 text-white"
                        : "text-slate-800"
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                </div>

                {/* Mobile: compact priority dots */}
                {items.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 sm:hidden">
                    {items.slice(0, 4).map((p) => (
                      <span
                        key={p.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          p.status === "done" ? "bg-emerald-400/70" : PRIORITY_META[p.priority].dotClass
                        }`}
                      />
                    ))}
                    {overflowMobile > 0 && (
                      <span className="text-[9px] font-semibold text-slate-600">+{overflowMobile}</span>
                    )}
                  </div>
                )}

                {/* Desktop: up to 3 compact priority chips */}
                {items.length > 0 && (
                  <div className="mt-1 hidden space-y-0.5 sm:block">
                    {items.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className={`truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight ${
                          p.status === "done"
                            ? "bg-slate-400/15 text-slate-500 line-through"
                            : PRIORITY_META[p.priority].chipClass
                        }`}
                      >
                        {p.title}
                      </div>
                    ))}
                    {overflowDesktop > 0 && (
                      <div className="px-1 text-[10px] font-semibold text-slate-600">
                        +{overflowDesktop} nữa
                      </div>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected day detail panel */}
      <section className="glass-surface rounded-[24px] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {formatDayHeading(fromLocalDateKey(selectedDateKey))}
            </h3>
            <p className="text-xs text-slate-600">
              {selectedItems.length === 0
                ? "Không có kế hoạch trong ngày này"
                : `${selectedItems.length} mục (sắp xếp theo mức ưu tiên)`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onQuickAdd(selectedDateKey)}
            className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm vào ngày này</span>
          </button>
        </div>

        {selectedItems.length > 0 && (
          <div className="space-y-2">
            {selectedItems.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                onToggleDone={onToggleDone}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 3: Type-check frontend**

Run: `cd src/frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add src/frontend/src/features/plans/PlansTimeline.tsx src/frontend/src/features/plans/PlansMonthGrid.tsx
git commit -m "feat(frontend): add PlansTimeline and PlansMonthGrid views"
```

---

### Task 5: `PlansView.tsx`, Navigation Integration in `App.tsx`, Docs & Verification

**Files:**
- Create: `src/frontend/src/features/plans/PlansView.tsx`
- Modify: `src/frontend/src/app/App.tsx`
- Modify: `docs/superpowers/plans/README.md`

**Interfaces:**
- Consumes: `apiFetch`, `ApiError`, `PlansTimeline`, `PlansMonthGrid`, `PlanModal`, `PlanFormPayload`, `buildMonthGrid`, `startOfLocalDay`, `endOfLocalDay`, `toLocalDateKey`.
- Produces: Complete **Kế hoạch** tab wired into `App.tsx` desktop rail and mobile bottom nav (`grid-cols-4`).

- [ ] **Step 1: Create `src/frontend/src/features/plans/PlansView.tsx`**

```tsx
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ListTodo, Loader2, Plus, Search, X } from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import type { PlanItem, PlanKind } from "../../lib/types";
import { buildMonthGrid, endOfLocalDay, startOfLocalDay, toLocalDateKey } from "./dateUtils";
import { PlanModal, type PlanFormPayload } from "./PlanModal";
import { PlansMonthGrid } from "./PlansMonthGrid";
import { PlansTimeline } from "./PlansTimeline";

type ViewMode = "timeline" | "month";
type QuickFilter = "all" | "active" | "high" | "done";

function mapPlanError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === "NOT_FOUND") return "Không tìm thấy kế hoạch hoặc đã bị xóa.";
    if (err.code === "INVALID_INPUT") return err.message || "Thông tin kế hoạch không hợp lệ.";
    return err.message || fallback;
  }
  return fallback;
}

export function PlansView() {
  const now = new Date();
  const [mode, setMode] = useState<ViewMode>("timeline");
  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex, setMonthIndex] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState(() => toLocalDateKey(now));

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [kindFilter, setKindFilter] = useState<PlanKind | "all">("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [modalDateKey, setModalDateKey] = useState(() => toLocalDateKey(now));
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (mode === "timeline") {
        params.set("includeOverdue", "true");
        params.set("includeUnscheduled", "true");
      } else {
        const cells = buildMonthGrid(year, monthIndex);
        params.set("from", startOfLocalDay(cells[0].date).toISOString());
        params.set("to", endOfLocalDay(cells[cells.length - 1].date).toISOString());
      }
      if (kindFilter !== "all") params.set("kind", kindFilter);
      if (quickFilter === "active") params.set("status", "active");
      if (quickFilter === "done") params.set("status", "done");
      if (quickFilter === "high") params.set("priority", "1,2");
      if (tagFilter) params.set("tag", tagFilter);
      if (query.trim()) params.set("q", query.trim());

      const data = await apiFetch<{ plans: PlanItem[] }>(`/api/plans?${params.toString()}`);
      setPlans(data.plans);
    } catch (err) {
      setError(mapPlanError(err, "Không thể tải danh sách kế hoạch."));
    } finally {
      setLoading(false);
    }
  }, [mode, year, monthIndex, kindFilter, quickFilter, tagFilter, query]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of plans) {
      for (const t of p.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [plans]);

  function openCreateModal(dateKey?: string) {
    setEditingPlan(null);
    setModalError(null);
    setModalDateKey(dateKey ?? selectedDateKey);
    setModalOpen(true);
  }

  function openEditModal(plan: PlanItem) {
    setEditingPlan(plan);
    setModalError(null);
    setModalDateKey(selectedDateKey);
    setModalOpen(true);
  }

  async function handleSave(payload: PlanFormPayload) {
    setSaving(true);
    setModalError(null);
    try {
      if (editingPlan) {
        const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${editingPlan.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setPlans((prev) => prev.map((p) => (p.id === res.plan.id ? res.plan : p)));
      } else {
        await apiFetch<{ plan: PlanItem }>("/api/plans", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        await loadPlans();
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(mapPlanError(err, "Không thể lưu kế hoạch."));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleDone(plan: PlanItem) {
    const nextStatus = plan.status === "done" ? "todo" : "done";
    const previous = plans;
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? { ...p, status: nextStatus } : p)));
    try {
      const res = await apiFetch<{ plan: PlanItem }>(`/api/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setPlans((prev) => prev.map((p) => (p.id === res.plan.id ? res.plan : p)));
    } catch (err) {
      setPlans(previous);
      setError(mapPlanError(err, "Không thể cập nhật trạng thái."));
    }
  }

  async function handleDelete(plan: PlanItem) {
    const previous = plans;
    setPlans((prev) => prev.filter((p) => p.id !== plan.id));
    try {
      await apiFetch<void>(`/api/plans/${plan.id}`, { method: "DELETE" });
    } catch (err) {
      setPlans(previous);
      setError(mapPlanError(err, "Không thể xóa kế hoạch."));
    }
  }

  function handlePrevMonth() {
    if (monthIndex === 0) {
      setYear((y) => y - 1);
      setMonthIndex(11);
    } else {
      setMonthIndex((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (monthIndex === 11) {
      setYear((y) => y + 1);
      setMonthIndex(0);
    } else {
      setMonthIndex((m) => m + 1);
    }
  }

  function handleJumpToday() {
    const t = new Date();
    setYear(t.getFullYear());
    setMonthIndex(t.getMonth());
    setSelectedDateKey(toLocalDateKey(t));
  }

  function clearFilters() {
    setQuery("");
    setQuickFilter("all");
    setKindFilter("all");
    setTagFilter(null);
  }

  const hasFilters = Boolean(
    query.trim() || quickFilter !== "all" || kindFilter !== "all" || tagFilter
  );

  return (
    <div className="space-y-4">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="glass-chrome inline-flex items-center gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => setMode("timeline")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "timeline" ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
            }`}
          >
            <ListTodo className="h-3.5 w-3.5" />
            <span>Dòng thời gian</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("month")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "month" ? "glass-pill-active" : "text-slate-700 hover:bg-white/40"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>Lịch tháng</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          className="glass-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>Thêm</span>
        </button>
      </div>

      {/* Search & quick filter row */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm kế hoạch theo tiêu đề hoặc mô tả…"
            className="glass-control w-full rounded-full py-2 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-500 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Xóa từ khóa"
              className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-500 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ["all", "Tất cả"],
              ["active", "Cần làm"],
              ["high", "P1–P2"],
              ["done", "Đã xong"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setQuickFilter(key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                quickFilter === key ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="mx-1 h-4 w-px shrink-0 bg-slate-400/30" />

          {(
            [
              ["all", "Mọi loại"],
              ["task", "Công việc"],
              ["event", "Sự kiện"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setKindFilter(key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                kindFilter === key ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              {label}
            </button>
          ))}

          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                tagFilter === tag ? "glass-pill-active" : "glass-control text-slate-700"
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/25 bg-rose-500/12 px-4 py-2.5 text-xs font-medium text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadPlans()}
            className="rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-white"
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass-surface flex items-center justify-center gap-2 rounded-[28px] py-12 text-sm text-slate-700">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Đang tải kế hoạch…</span>
        </div>
      ) : plans.length === 0 && hasFilters ? (
        <div className="glass-surface flex flex-col items-center gap-3 rounded-[28px] py-12 text-center">
          <p className="text-sm text-slate-700">Không có kế hoạch nào khớp bộ lọc hiện tại.</p>
          <button
            type="button"
            onClick={clearFilters}
            className="glass-control rounded-full px-4 py-2 text-xs font-semibold text-slate-800"
          >
            Xóa bộ lọc
          </button>
        </div>
      ) : mode === "timeline" ? (
        <PlansTimeline
          plans={plans}
          onToggleDone={(p) => void handleToggleDone(p)}
          onEdit={openEditModal}
          onDelete={(p) => void handleDelete(p)}
          onQuickAdd={openCreateModal}
        />
      ) : (
        <PlansMonthGrid
          year={year}
          monthIndex={monthIndex}
          selectedDateKey={selectedDateKey}
          plans={plans}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onJumpToday={handleJumpToday}
          onSelectDate={setSelectedDateKey}
          onToggleDone={(p) => void handleToggleDone(p)}
          onEdit={openEditModal}
          onDelete={(p) => void handleDelete(p)}
          onQuickAdd={openCreateModal}
        />
      )}

      <PlanModal
        open={modalOpen}
        initialPlan={editingPlan}
        defaultDateKey={modalDateKey}
        saving={saving}
        error={modalError}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
      />
    </div>
  );
}
```

- [ ] **Step 2: Register the `plans` tab in `src/frontend/src/app/App.tsx`**

1. Import `CalendarDays` from `lucide-react` and `PlansView` from `../features/plans/PlansView`.
2. Update `type TabKey = "files" | "notes" | "links" | "plans";`
3. Add entry to `TABS`:
```ts
  {
    key: "plans",
    label: "Kế hoạch",
    description: "Quản lý công việc và lịch trình theo dòng thời gian và tháng.",
    icon: CalendarDays,
  },
```
4. Render `<PlansView />` when `activeTab === "plans"`.
5. Update mobile bottom nav class from `grid-cols-3` to `grid-cols-4` and use `text-[11px]` so all 4 labels fit cleanly on `360px` screens.

- [ ] **Step 3: Update `docs/superpowers/plans/README.md`**

Add entry for `2026-12-31-plans-calendar.md`.

- [ ] **Step 4: Run full verification (backend tests + frontend production build)**

Run: `cd src/backend && npm test && cd ../frontend && npm run build`
Expected: All backend tests pass; TypeScript and Vite production build succeed with exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/frontend/src/features/plans/PlansView.tsx src/frontend/src/app/App.tsx docs/superpowers/plans/README.md
git commit -m "feat(frontend): integrate PlansView tab into App navigation"
```
