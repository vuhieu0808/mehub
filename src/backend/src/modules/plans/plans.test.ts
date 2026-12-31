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
        let rows = plans.filter((p) => p.user_id === params[0]);

        const kindMatch = sql.match(/kind = \$(\d+)/);
        if (kindMatch) {
          const kind = String(params[Number(kindMatch[1]) - 1]);
          rows = rows.filter((p) => p.kind === kind);
        }

        const priorityMatch = sql.match(/priority = any\(\$(\d+)::smallint\[\]\)/);
        if (priorityMatch) {
          const list = params[Number(priorityMatch[1]) - 1] as number[];
          rows = rows.filter((p) => list.includes(p.priority));
        }

        if (sql.includes("status in ('todo', 'in_progress')")) {
          rows = rows.filter((p) => p.status === "todo" || p.status === "in_progress");
        } else {
          const statusMatch = sql.match(/status = \$(\d+)/);
          if (statusMatch) {
            const status = String(params[Number(statusMatch[1]) - 1]);
            rows = rows.filter((p) => p.status === status);
          }
        }

        const tagMatch = sql.match(/\$(\d+) = any\(tags\)/);
        if (tagMatch) {
          const tag = String(params[Number(tagMatch[1]) - 1]);
          rows = rows.filter((p) => p.tags.includes(tag));
        }

        const qMatch = sql.match(/title ilike \$(\d+)/);
        if (qMatch) {
          const pattern = String(params[Number(qMatch[1]) - 1]).slice(1, -1).toLowerCase();
          rows = rows.filter(
            (p) =>
              p.title.toLowerCase().includes(pattern) ||
              (p.description ?? "").toLowerCase().includes(pattern)
          );
        }

        const bothRangeMatch = sql.match(
          /kind = 'event' and start_at <= \$(\d+) and coalesce\(end_at, start_at\) >= \$(\d+)/
        );
        const fromOnlyMatch =
          !bothRangeMatch && sql.match(/kind = 'event' and coalesce\(end_at, start_at\) >= \$(\d+)/);
        const toOnlyMatch = !bothRangeMatch && sql.match(/kind = 'event' and start_at <= \$(\d+)/);
        const includeOverdue = sql.includes("status <> 'done' and due_at is not null and due_at <");
        const includeUnscheduled = sql.includes("kind = 'task' and due_at is null");

        if (bothRangeMatch) {
          const toMs = Date.parse(String(params[Number(bothRangeMatch[1]) - 1]));
          const fromMs = Date.parse(String(params[Number(bothRangeMatch[2]) - 1]));
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              const s = Date.parse(p.start_at);
              const e = Date.parse(p.end_at ?? p.start_at);
              return s <= toMs && e >= fromMs;
            }
            if (p.kind === "task") {
              if (p.due_at) {
                const d = Date.parse(p.due_at);
                if (d >= fromMs && d <= toMs) return true;
                if (includeOverdue && p.status !== "done" && d < fromMs) return true;
                return false;
              }
              return includeUnscheduled;
            }
            return false;
          });
        } else if (fromOnlyMatch) {
          const fromMs = Date.parse(String(params[Number(fromOnlyMatch[1]) - 1]));
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              return Date.parse(p.end_at ?? p.start_at) >= fromMs;
            }
            if (p.kind === "task") {
              if (p.due_at) {
                const d = Date.parse(p.due_at);
                if (d >= fromMs) return true;
                if (includeOverdue && p.status !== "done" && d < fromMs) return true;
                return false;
              }
              return includeUnscheduled;
            }
            return false;
          });
        } else if (toOnlyMatch) {
          const toMs = Date.parse(String(params[Number(toOnlyMatch[1]) - 1]));
          rows = rows.filter((p) => {
            if (p.kind === "event" && p.start_at) {
              return Date.parse(p.start_at) <= toMs;
            }
            if (p.kind === "task") {
              if (p.due_at) return Date.parse(p.due_at) <= toMs;
              return includeUnscheduled;
            }
            return false;
          });
        } else if (sql.includes("(kind = 'event' or due_at is not null)")) {
          rows = rows.filter((p) => p.kind === "event" || p.due_at !== null);
        }

        rows = rows.sort((a, b) => {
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
  it("validates event startAt and endAt >= startAt on POST and PATCH", async () => {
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

    const validEvent = await app.inject({
      method: "POST",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: "event",
        title: "Workshop",
        startAt: "2026-12-31T10:00:00.000Z",
        endAt: "2026-12-31T11:00:00.000Z",
      },
    });
    expect(validEvent.statusCode).toBe(201);
    const eventId = validEvent.json().plan.id;

    const clearStartOnPatch = await app.inject({
      method: "PATCH",
      url: `/api/plans/${eventId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { startAt: null },
    });
    expect(clearStartOnPatch.statusCode).toBe(400);

    const reversedOnPatch = await app.inject({
      method: "PATCH",
      url: `/api/plans/${eventId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { endAt: "2026-12-31T09:00:00.000Z" },
    });
    expect(reversedOnPatch.statusCode).toBe(400);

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

    const sortedAfterDone = await app.inject({
      method: "GET",
      url: "/api/plans",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(sortedAfterDone.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Standup",
      "Low",
      "Urgent",
    ]);

    const delB = await app.inject({
      method: "DELETE",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delB.statusCode).toBe(404);

    const delA = await app.inject({
      method: "DELETE",
      url: `/api/plans/${urgentId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delA.statusCode).toBe(204);

    await app.close();
  });

  it("filters by from/to range, includeOverdue, includeUnscheduled, and priority=1,2", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const createItem = (payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: "/api/plans",
        headers: { authorization: `Bearer ${tokenA}` },
        payload,
      });

    await createItem({
      kind: "task",
      title: "Overdue Open",
      priority: 1,
      status: "todo",
      dueAt: "2026-12-20T09:00:00.000Z",
    });
    await createItem({
      kind: "task",
      title: "Overdue Done",
      priority: 1,
      status: "done",
      dueAt: "2026-12-20T09:00:00.000Z",
    });
    await createItem({
      kind: "task",
      title: "In Range P2",
      priority: 2,
      dueAt: "2026-12-26T10:00:00.000Z",
    });
    await createItem({
      kind: "task",
      title: "Out Of Range Future",
      priority: 1,
      dueAt: "2027-01-10T10:00:00.000Z",
    });
    await createItem({
      kind: "task",
      title: "Unscheduled P3",
      priority: 3,
      dueAt: null,
    });
    await createItem({
      kind: "event",
      title: "Multi-day Overlap Event",
      priority: 2,
      startAt: "2026-12-23T08:00:00.000Z",
      endAt: "2026-12-27T18:00:00.000Z",
    });

    const from = encodeURIComponent("2026-12-25T00:00:00.000Z");
    const to = encodeURIComponent("2026-12-31T23:59:59.000Z");

    const rangeOnly = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(rangeOnly.statusCode).toBe(200);
    expect(rangeOnly.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Multi-day Overlap Event",
      "In Range P2",
    ]);

    const rangeWithOverdueAndUnscheduled = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}&includeOverdue=true&includeUnscheduled=true`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(rangeWithOverdueAndUnscheduled.statusCode).toBe(200);
    expect(
      rangeWithOverdueAndUnscheduled.json().plans.map((p: { title: string }) => p.title)
    ).toEqual([
      "Overdue Open",
      "Multi-day Overlap Event",
      "In Range P2",
      "Unscheduled P3",
    ]);

    const priorityFiltered = await app.inject({
      method: "GET",
      url: `/api/plans?from=${from}&to=${to}&includeOverdue=true&includeUnscheduled=true&priority=1,2`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(priorityFiltered.statusCode).toBe(200);
    expect(priorityFiltered.json().plans.map((p: { title: string }) => p.title)).toEqual([
      "Overdue Open",
      "Multi-day Overlap Event",
      "In Range P2",
    ]);

    await app.close();
  });

  it("rejects invalid priority query, invalid range query, and invalid UUID", async () => {
    const app = await buildApp({ db: createDb(), env });
    const tokenA = signAccessToken({ id: "u1", role: "member" }, env);

    const badPriority = await app.inject({
      method: "GET",
      url: "/api/plans?priority=9",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badPriority.statusCode).toBe(400);

    const badPriorityList = await app.inject({
      method: "GET",
      url: "/api/plans?priority=1,5",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badPriorityList.statusCode).toBe(400);

    const badFromDate = await app.inject({
      method: "GET",
      url: "/api/plans?from=not-a-date",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badFromDate.statusCode).toBe(400);

    const badId = await app.inject({
      method: "DELETE",
      url: "/api/plans/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(badId.statusCode).toBe(400);

    const badPatchId = await app.inject({
      method: "PATCH",
      url: "/api/plans/not-a-uuid",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { status: "done" },
    });
    expect(badPatchId.statusCode).toBe(400);

    await app.close();
  });
});
